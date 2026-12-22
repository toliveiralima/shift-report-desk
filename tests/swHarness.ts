import vm from 'node:vm';
import { buildServiceWorkerSource, type ServiceWorkerTemplateOptions } from '../src/lib/swTemplate.ts';

export interface FakeRequestInit {
  url: string;
  method?: string;
  mode?: string;
}

export class FakeCache {
  private readonly entries = new Map<string, Response>();
  private readonly fetchImpl: (input: RequestInfo | URL) => Promise<Response>;

  constructor(fetchImpl: (input: RequestInfo | URL) => Promise<Response>) {
    this.fetchImpl = fetchImpl;
  }

  private normalizeKey(req: RequestInfo | URL): string {
    if (typeof req === 'string') return req;
    if (req instanceof URL) return req.href;
    return req.url;
  }

  async put(req: RequestInfo | URL, res: Response): Promise<void> {
    this.entries.set(this.normalizeKey(req), res);
  }

  async match(req: RequestInfo | URL): Promise<Response | undefined> {
    const key = this.normalizeKey(req);
    const direct = this.entries.get(key);
    if (direct) return direct;
    // Match by origin + pathname if exact URL not found (query ignored only when caller asks explicitly)
    return undefined;
  }

  async delete(req: RequestInfo | URL): Promise<boolean> {
    return this.entries.delete(this.normalizeKey(req));
  }

  keysList(): string[] {
    return Array.from(this.entries.keys());
  }

  async addAll(requests: Array<RequestInfo | URL>): Promise<void> {
    // Deliberately write sequentially before throwing on failure so tests can prove SW cleans partial residue
    for (const req of requests) {
      const response = await this.fetchImpl(req);
      if (!response.ok) {
        throw new Error(
          `HTTP ${response.status} while precaching ${this.normalizeKey(req)}`,
        );
      }
      await this.put(req, response);
    }
  }
}

export class FakeCacheStorage {
  private readonly buckets = new Map<string, FakeCache>();
  private readonly fetchImpl: (input: RequestInfo | URL) => Promise<Response>;

  constructor(fetchImpl: (input: RequestInfo | URL) => Promise<Response>) {
    this.fetchImpl = fetchImpl;
  }

  async open(cacheName: string): Promise<FakeCache> {
    let bucket = this.buckets.get(cacheName);
    if (!bucket) {
      bucket = new FakeCache(this.fetchImpl);
      this.buckets.set(cacheName, bucket);
    }
    return bucket;
  }

  async keys(): Promise<string[]> {
    return Array.from(this.buckets.keys());
  }

  async has(cacheName: string): Promise<boolean> {
    return this.buckets.has(cacheName);
  }

  async delete(cacheName: string): Promise<boolean> {
    return this.buckets.delete(cacheName);
  }

  peek(cacheName: string): FakeCache | undefined {
    return this.buckets.get(cacheName);
  }
}

export interface SwDispatchFetchResult {
  intercepted: boolean;
  response?: Response;
}

export interface SwVmHarness {
  cacheStorage: FakeCacheStorage;
  fetchCalls: string[];
  getSkipWaitingCalled: () => boolean;
  getClientsClaimed: () => boolean;
  dispatchInstall: () => Promise<void>;
  dispatchActivate: () => Promise<void>;
  dispatchMessage: <T = unknown>(data: unknown) => Promise<T | undefined>;
  dispatchFetch: (req: FakeRequestInit) => Promise<SwDispatchFetchResult>;
}

export function createSwVmHarness(options: {
  worker: ServiceWorkerTemplateOptions;
  scopeUrl?: string;
  cacheStorage?: FakeCacheStorage;
  fetchResponder: (url: string) => Promise<Response> | Response;
}): SwVmHarness {
  const scopeUrl = options.scopeUrl ?? 'https://shift.example.com/';
  const fetchCalls: string[] = [];

  const wrappedFetch = async (input: RequestInfo | URL): Promise<Response> => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    fetchCalls.push(url);
    return await options.fetchResponder(url);
  };

  const cacheStorage =
    options.cacheStorage ?? new FakeCacheStorage(wrappedFetch);

  const listeners = new Map<string, Array<(event: unknown) => void>>();
  let skipWaitingCalled = false;
  let clientsClaimed = false;

  const selfObj = {
    registration: {
      scope: scopeUrl,
    },
    clients: {
      claim: async () => {
        clientsClaimed = true;
      },
    },
    skipWaiting: async () => {
      skipWaitingCalled = true;
    },
    addEventListener: (type: string, fn: (event: unknown) => void) => {
      const list = listeners.get(type) ?? [];
      list.push(fn);
      listeners.set(type, list);
    },
  };

  // Test only: load the locally generated worker, never user-provided source.
  const context = vm.createContext({
    self: selfObj,
    caches: cacheStorage,
    fetch: wrappedFetch,
    Request,
    Response,
    URL,
    Promise,
    Map,
    Set,
    Error,
    TypeError,
    Object,
    Array,
    Boolean,
    String,
    Number,
  }, { codeGeneration: { strings: false, wasm: false } });

  // Accept configuration only. Code from dist is compared by the test, never executed.
  vm.runInContext(buildServiceWorkerSource(options.worker), context, {
    filename: 'dist/sw.js',
    timeout: 2000,
  });

  return {
    cacheStorage,
    fetchCalls,
    getSkipWaitingCalled: () => skipWaitingCalled,
    getClientsClaimed: () => clientsClaimed,
    dispatchInstall: async () => {
      const waitPromises: Array<Promise<unknown>> = [];
      const event = {
        waitUntil: (p: Promise<unknown>) => {
          waitPromises.push(Promise.resolve(p));
        },
      };
      for (const fn of listeners.get('install') ?? []) {
        fn(event);
      }
      await Promise.all(waitPromises);
    },
    dispatchActivate: async () => {
      const waitPromises: Array<Promise<unknown>> = [];
      const event = {
        waitUntil: (p: Promise<unknown>) => {
          waitPromises.push(Promise.resolve(p));
        },
      };
      for (const fn of listeners.get('activate') ?? []) {
        fn(event);
      }
      await Promise.all(waitPromises);
    },
    dispatchMessage: async <T = unknown>(data: unknown): Promise<T | undefined> => {
      const handlers = listeners.get('message') ?? [];
      if (handlers.length === 0) return undefined;

      return await new Promise<T | undefined>((resolve) => {
        let settled = false;
        const port = {
          postMessage: (reply: T) => {
            if (!settled) {
              settled = true;
              resolve(reply);
            }
          },
        };
        for (const fn of handlers) {
          fn({ data, ports: [port] });
        }
        setTimeout(() => {
          if (!settled) {
            settled = true;
            resolve(undefined);
          }
        }, 20);
      });
    },
    dispatchFetch: async (req: FakeRequestInit): Promise<SwDispatchFetchResult> => {
      let responsePromise: Promise<Response> | null = null;
      const event = {
        request: {
          url: req.url,
          method: req.method ?? 'GET',
          mode: req.mode ?? 'cors',
        },
        respondWith: (p: Promise<Response> | Response) => {
          responsePromise = Promise.resolve(p);
        },
      };
      for (const fn of listeners.get('fetch') ?? []) {
        fn(event);
      }
      if (!responsePromise) {
        return { intercepted: false };
      }
      const response = await responsePromise;
      return { intercepted: true, response };
    },
  };
}
