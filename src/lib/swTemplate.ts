import { BLOCKED_CACHE_PATH_SEGMENTS, CACHE_PREFIX } from './pwaRules.ts';

export interface ServiceWorkerTemplateOptions {
  cacheName: string;
  appShellUrl: string;
  precacheUrls: readonly string[];
  scopePath: string;
}

export function buildServiceWorkerSource(
  options: ServiceWorkerTemplateOptions,
): string {
  const serializedCacheName = JSON.stringify(options.cacheName);
  const serializedPrefix = JSON.stringify(CACHE_PREFIX);
  const serializedShellUrl = JSON.stringify(options.appShellUrl);
  const serializedPrecacheUrls = JSON.stringify(options.precacheUrls, null, 2);
  const serializedScopePath = JSON.stringify(options.scopePath);
  const serializedBlocked = JSON.stringify(BLOCKED_CACHE_PATH_SEGMENTS);

  return `/* Shift Report Desk Production Service Worker — Generated at Vite build time */
'use strict';

const CACHE_NAME = ${serializedCacheName};
const CACHE_PREFIX = ${serializedPrefix};
const APP_SHELL_URL = ${serializedShellUrl};
const SCOPE_PATH = ${serializedScopePath};
const BLOCKED_SEGMENTS = ${serializedBlocked};
const PRECACHE_URLS = ${serializedPrecacheUrls};

function resolveScopedUrl(rawPath) {
  return new URL(rawPath, self.registration.scope);
}

function isBlockedPath(pathname) {
  const parts = pathname.toLowerCase().split('/').filter(Boolean);
  for (let i = 0; i < BLOCKED_SEGMENTS.length; i += 1) {
    const token = BLOCKED_SEGMENTS[i].replace(/^\\/+|\\/+$/g, '');
    if (parts.indexOf(token) !== -1) {
      return true;
    }
  }
  return false;
}

function openExistingCache(cacheName) {
  return caches.keys().then((keys) => {
    if (keys.indexOf(cacheName) === -1) return null;
    return caches.open(cacheName);
  });
}

let precacheByPath;
function matchesPrecache(parsedUrl) {
  if (!precacheByPath) {
    const routes = new Map();
    for (const path of PRECACHE_URLS) {
      const entry = resolveScopedUrl(path);
      const key = entry.origin + entry.pathname;
      if (!routes.has(key)) routes.set(key, entry.href);
    }
    precacheByPath = routes;
  }
  return precacheByPath.get(parsedUrl.origin + parsedUrl.pathname) || null;
}

self.addEventListener('install', (event) => {
  // Never call skipWaiting() automatically here so active tabs with unsaved drafts are never disrupted.
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      const requests = PRECACHE_URLS.map(
        (url) => new Request(resolveScopedUrl(url).href, { cache: 'reload' }),
      );
      return cache.addAll(requests);
    }).catch((err) =>
      caches
        .delete(CACHE_NAME)
        .catch(() => false)
        .then(() => {
          throw err;
        }),
    ),
  );
});

self.addEventListener('activate', (event) => {
  // Delete only obsolete Shift Record shell caches; never touch IndexedDB or unrelated caches.
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.map((key) => {
            if (key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME) {
              return caches.delete(key);
            }
            return Promise.resolve(false);
          }),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  const data = event && event.data;
  if (!data || typeof data !== 'object') return;

  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }

  if (data.type === 'CHECK_CACHE_STATUS' && event.ports && event.ports[0]) {
    const replyPort = event.ports[0];
    openExistingCache(CACHE_NAME)
      .then((cache) => {
        if (!cache) {
          return PRECACHE_URLS.map(() => false);
        }
        return Promise.all(
          PRECACHE_URLS.map((url) =>
            cache
              .match(resolveScopedUrl(url).href)
              .then((res) => Boolean(res && res.ok)),
          ),
        );
      })
      .then((matches) => {
        const cachedCount = matches.filter(Boolean).length;
        const totalCount = PRECACHE_URLS.length;
        replyPort.postMessage({
          type: 'CACHE_STATUS',
          ready: totalCount > 0 && cachedCount === totalCount,
          cacheName: CACHE_NAME,
          cachedCount,
          totalCount,
        });
      })
      .catch(() => {
        replyPort.postMessage({
          type: 'CACHE_STATUS',
          ready: false,
          cacheName: CACHE_NAME,
          cachedCount: 0,
          totalCount: PRECACHE_URLS.length,
        });
      });
  }
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (!request || request.method !== 'GET') return;

  let parsedUrl;
  try {
    parsedUrl = new URL(request.url);
  } catch {
    return;
  }

  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') return;

  const scopeUrl = new URL(self.registration.scope);
  if (parsedUrl.origin !== scopeUrl.origin) return;
  if (SCOPE_PATH !== './' && !parsedUrl.pathname.startsWith(scopeUrl.pathname)) {
    return;
  }
  if (isBlockedPath(parsedUrl.pathname)) return;

  if (request.mode === 'navigate') {
    const shellHref = resolveScopedUrl(APP_SHELL_URL).href;
    event.respondWith(
      openExistingCache(CACHE_NAME).then((cache) => {
        if (!cache) return fetch(request);
        return cache.match(shellHref).then((cachedShell) => {
          if (cachedShell && cachedShell.ok) return cachedShell;
          return fetch(request);
        });
      }),
    );
    return;
  }

  const matchedHref = matchesPrecache(parsedUrl);
  if (!matchedHref) return;

  event.respondWith(
    openExistingCache(CACHE_NAME).then((cache) => {
      if (!cache) return fetch(request);
      return cache.match(matchedHref).then((cachedAsset) => {
        if (cachedAsset && cachedAsset.ok) return cachedAsset;
        return fetch(request);
      });
    }),
  );
});
`;
}
