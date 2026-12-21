import { createDemoDatabase } from '../data/seed.ts';
import { migrateDatabaseToCurrent } from './domain.ts';
import {
  CURRENT_SCHEMA_VERSION,
  type ShiftRecordDatabase,
} from '../types/shift.ts';

export const SHIFT_DB_NAME = 'shift-record-db';
export const SHIFT_DB_VERSION = 2;
export const SHIFT_STORE_STATE = 'state';
export const SHIFT_STORE_BLOBS = 'blobs';
const STATE_KEY = 'primary';

export type StorageBackend = 'indexeddb' | 'memory';

export interface SaveResult {
  backend: StorageBackend;
  error: string | null;
  quotaExceeded: boolean;
  conflict?: boolean;
  latestDb?: ShiftRecordDatabase;
  revision?: number;
}

export interface SaveOptions {
  /** Expected revision for optimistic concurrency check. Defaults to last known revision. */
  expectedRevision?: number;
  /** Bypass revision conflict check for intentional full-database restores or resets. */
  forceOverwrite?: boolean;
}

export interface LoadResult {
  db: ShiftRecordDatabase;
  backend: StorageBackend;
  warning: string | null;
  isFirstRun?: boolean;
}

export interface LoadOptions {
  /** When false, empty IndexedDB returns an in-memory empty workspace without writing demo data silently. */
  seedWhenEmpty?: boolean;
}

export interface ExportDownloadResult {
  ok: boolean;
  error: string | null;
}

export interface CrossTabSyncMessage {
  type: 'db-updated';
  tabId: string;
  revision: number;
  updatedAtIso: string;
}

export class StorageConflictError extends Error {
  readonly latestDb: ShiftRecordDatabase;
  readonly storedRevision: number;
  readonly expectedRevision: number;

  constructor(
    latestDb: ShiftRecordDatabase,
    storedRevision: number,
    expectedRevision: number,
  ) {
    super(
      `Conflito entre abas detectado: os dados foram alterados em outra aba (revisão ${storedRevision} > ${expectedRevision}). Recarregue a versão mais recente antes de salvar novamente.`,
    );
    this.name = 'StorageConflictError';
    this.latestDb = latestDb;
    this.storedRevision = storedRevision;
    this.expectedRevision = expectedRevision;
  }
}

export interface PersistenceAdapter {
  isSupported: () => boolean;
  read: () => Promise<unknown>;
  write: (
    payload: ShiftRecordDatabase,
    options?: SaveOptions,
  ) => Promise<ShiftRecordDatabase | void>;
}

const SYNC_CHANNEL_NAME = 'shift-report-desk-sync-v1';
const TAB_INSTANCE_ID =
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `tab-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

let memoryFallback: ShiftRecordDatabase | null = null;
let lastKnownRevision = 0;
let syncChannel: BroadcastChannel | null = null;
const dbListeners = new Set<(db: ShiftRecordDatabase) => void>();
const crossTabListeners = new Set<(msg: CrossTabSyncMessage) => void>();

export function getDatabaseRevision(db: unknown): number {
  if (!db || typeof db !== 'object') return 0;
  const rev = (db as { revision?: unknown }).revision;
  return typeof rev === 'number' && Number.isInteger(rev) && rev >= 0 ? rev : 0;
}

export function getLastKnownRevision(): number {
  return lastKnownRevision;
}

export function setLastKnownRevision(revision: number): void {
  if (Number.isInteger(revision) && revision >= 0) {
    lastKnownRevision = revision;
  }
}

function ensureSyncChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel !== 'function') return null;
  if (!syncChannel) {
    try {
      syncChannel = new BroadcastChannel(SYNC_CHANNEL_NAME);
      const maybeUnref = (syncChannel as unknown as { unref?: () => void }).unref;
      if (typeof maybeUnref === 'function') {
        maybeUnref.call(syncChannel);
      }
      syncChannel.onmessage = (event: MessageEvent<unknown>) => {
        const data = event.data as Partial<CrossTabSyncMessage> | null;
        if (
          !data ||
          data.type !== 'db-updated' ||
          typeof data.tabId !== 'string' ||
          data.tabId === TAB_INSTANCE_ID ||
          typeof data.revision !== 'number'
        ) {
          return;
        }
        const msg: CrossTabSyncMessage = {
          type: 'db-updated',
          tabId: data.tabId,
          revision: data.revision,
          updatedAtIso:
            typeof data.updatedAtIso === 'string'
              ? data.updatedAtIso
              : new Date().toISOString(),
        };
        for (const listener of crossTabListeners) {
          try {
            listener(msg);
          } catch {
            // Ignore subscriber UI error
          }
        }
      };
    } catch {
      syncChannel = null;
    }
  }
  return syncChannel;
}

export function closeSyncChannel(): void {
  if (syncChannel) {
    try {
      syncChannel.close();
    } catch {
      // Ignore close errors
    }
    syncChannel = null;
  }
}

export function broadcastDatabaseUpdated(db: ShiftRecordDatabase): void {
  const rev = getDatabaseRevision(db);
  setLastKnownRevision(rev);
  const channel = ensureSyncChannel();
  if (!channel) return;
  try {
    const msg: CrossTabSyncMessage = {
      type: 'db-updated',
      tabId: TAB_INSTANCE_ID,
      revision: rev,
      updatedAtIso: db.updatedAtIso,
    };
    channel.postMessage(msg);
  } catch {
    // BroadcastChannel unavailable or closed
  }
}

export function subscribeCrossTabUpdates(
  listener: (msg: CrossTabSyncMessage) => void,
): () => void {
  ensureSyncChannel();
  crossTabListeners.add(listener);
  return () => {
    crossTabListeners.delete(listener);
  };
}

export function subscribeDatabaseUpdates(
  listener: (db: ShiftRecordDatabase) => void,
): () => void {
  dbListeners.add(listener);
  return () => {
    dbListeners.delete(listener);
  };
}

export function notifyDatabaseListeners(db: ShiftRecordDatabase): void {
  for (const listener of dbListeners) {
    try {
      listener(db);
    } catch {
      // Ignore subscriber UI error
    }
  }
}

export function getMemoryDatabaseSnapshot(): ShiftRecordDatabase | null {
  return memoryFallback;
}

export function setMemoryDatabaseSnapshot(db: ShiftRecordDatabase | null): void {
  memoryFallback = db;
  if (db) {
    setLastKnownRevision(getDatabaseRevision(db));
  }
}

export function isQuotaExceededError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: unknown; code?: unknown; message?: unknown };
  if (
    e.name === 'QuotaExceededError' ||
    e.name === 'NS_ERROR_DOM_QUOTA_REACHED'
  ) {
    return true;
  }
  if (e.code === 22 || e.code === 1014) {
    return true;
  }
  if (
    typeof e.message === 'string' &&
    /quota|storage.*(full|limit)|exceeded/i.test(e.message)
  ) {
    return true;
  }
  return false;
}

export function isIndexedDbSupported(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

export function openShiftDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let blocked = false;
    const request = window.indexedDB.open(SHIFT_DB_NAME, SHIFT_DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(SHIFT_STORE_STATE)) {
        db.createObjectStore(SHIFT_STORE_STATE);
      }
      if (!db.objectStoreNames.contains(SHIFT_STORE_BLOBS)) {
        db.createObjectStore(SHIFT_STORE_BLOBS, { keyPath: 'id' });
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      if (blocked) {
        db.close();
        return;
      }
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () =>
      reject(request.error ?? new Error('Falha ao abrir IndexedDB'));
    request.onblocked = () => {
      blocked = true;
      reject(new Error('Banco local IndexedDB bloqueado por outra aba ou conexão.'));
    };
  });
}

export function idbRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('Falha na operação IndexedDB.'));
  });
}

export function idbTxDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () =>
      reject(tx.error ?? new Error('Transação IndexedDB falhou.'));
    tx.onabort = () =>
      reject(tx.error ?? new Error('Transação IndexedDB cancelada; dados anteriores preservados.'));
  });
}

const indexedDbAdapter: PersistenceAdapter = {
  isSupported: isIndexedDbSupported,
  async read() {
    const idb = await openShiftDatabase();
    try {
      return await new Promise<unknown>((resolve, reject) => {
        const tx = idb.transaction(SHIFT_STORE_STATE, 'readonly');
        const store = tx.objectStore(SHIFT_STORE_STATE);
        const req = store.get(STATE_KEY);
        let result: unknown = undefined;

        req.onsuccess = () => {
          result = req.result;
        };
        req.onerror = () =>
          reject(req.error ?? new Error('Falha ao ler registro no IndexedDB.'));
        tx.oncomplete = () => resolve(result);
        tx.onerror = () =>
          reject(tx.error ?? new Error('Transação de leitura falhou no IndexedDB.'));
        tx.onabort = () =>
          reject(tx.error ?? new Error('Transação de leitura abortada no IndexedDB.'));
      });
    } finally {
      idb.close();
    }
  },
  async write(payload: ShiftRecordDatabase, options?: SaveOptions) {
    const idb = await openShiftDatabase();
    try {
      return await new Promise<ShiftRecordDatabase>((resolve, reject) => {
        const tx = idb.transaction(SHIFT_STORE_STATE, 'readwrite');
        const store = tx.objectStore(SHIFT_STORE_STATE);
        const getReq = store.get(STATE_KEY);
        let committedPayload: ShiftRecordDatabase = payload;
        let conflictError: StorageConflictError | null = null;

        getReq.onsuccess = () => {
          const existing = getReq.result as ShiftRecordDatabase | undefined;
          const storedRev = getDatabaseRevision(existing);
          const expectedRev =
            options?.expectedRevision !== undefined
              ? options.expectedRevision
              : lastKnownRevision;

          if (
            existing &&
            options?.forceOverwrite !== true &&
            storedRev > expectedRev
          ) {
            conflictError = new StorageConflictError(existing, storedRev, expectedRev);
            tx.abort();
            return;
          }

          committedPayload = {
            ...payload,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            revision: storedRev + 1,
          };
          const putReq = store.put(committedPayload, STATE_KEY);
          putReq.onerror = () =>
            reject(putReq.error ?? new Error('Falha ao gravar registro no IndexedDB.'));
        };

        getReq.onerror = () =>
          reject(getReq.error ?? new Error('Falha ao validar revisão local no IndexedDB.'));
        tx.oncomplete = () => resolve(committedPayload);
        tx.onerror = () =>
          reject(conflictError ?? tx.error ?? new Error('Transação de gravação falhou no IndexedDB.'));
        tx.onabort = () =>
          reject(conflictError ?? tx.error ?? new Error('Transação de gravação abortada no IndexedDB.'));
      });
    } finally {
      idb.close();
    }
  },
};

export async function loadDatabase(
  adapter: PersistenceAdapter = indexedDbAdapter,
  memoryCell: { current: ShiftRecordDatabase | null } = {
    get current() {
      return memoryFallback;
    },
    set current(val: ShiftRecordDatabase | null) {
      memoryFallback = val;
    },
  },
  options?: LoadOptions,
): Promise<LoadResult> {
  const seedWhenEmpty = options?.seedWhenEmpty !== false;

  if (!adapter.isSupported()) {
    if (!memoryCell.current) {
      memoryCell.current = createDemoDatabase();
    }
    return {
      db: memoryCell.current,
      backend: 'memory',
      warning: null,
      isFirstRun: !seedWhenEmpty,
    };
  }

  let existing: unknown;
  try {
    existing = await adapter.read();
  } catch (err) {
    console.warn('IndexedDB indisponível, usando memória temporária:', err);
    if (!memoryCell.current) {
      memoryCell.current = createDemoDatabase();
    }
    return {
      db: memoryCell.current,
      backend: 'memory',
      warning:
        'Não foi possível acessar o armazenamento local (IndexedDB). Operando em memória temporária — exporte backup JSON para não perder alterações.',
    };
  }

  if (existing === undefined || existing === null) {
    const seeded = createDemoDatabase();
    if (!seedWhenEmpty) {
      return {
        db: seeded,
        backend: 'indexeddb',
        warning: null,
        isFirstRun: true,
      };
    }
    const saveRes = await saveDatabase(seeded, adapter, memoryCell);
    return {
      db: seeded,
      backend: saveRes.backend,
      warning: saveRes.error,
      isFirstRun: true,
    };
  }

  try {
    const rawVersion =
      typeof existing === 'object' && existing !== null
        ? (existing as { schemaVersion?: unknown }).schemaVersion
        : undefined;
    const validated = migrateDatabaseToCurrent(existing);
    if (rawVersion === 1 || rawVersion === 2) {
      const saveRes = await saveDatabase(validated, adapter, memoryCell);
      return {
        db: validated,
        backend: saveRes.backend,
        warning: saveRes.error,
      };
    }
    memoryCell.current = validated;
    setLastKnownRevision(getDatabaseRevision(validated));
    return {
      db: validated,
      backend: 'indexeddb',
      warning: null,
    };
  } catch (err) {
    // Preserve corrupted/unknown stored payload without overwriting IndexedDB
    if (!memoryCell.current) {
      memoryCell.current = createDemoDatabase();
    }
    const reason =
      err instanceof Error ? err.message : 'estrutura local incompatível';
    return {
      db: memoryCell.current,
      backend: 'memory',
      warning: `Os dados salvos anteriormente não puderam ser validados (${reason}). O conteúdo original foi preservado sem sobrescrever o armazenamento; restaure um backup JSON válido.`,
    };
  }
}

export async function saveDatabase(
  db: ShiftRecordDatabase,
  adapter: PersistenceAdapter = indexedDbAdapter,
  memoryCell: { current: ShiftRecordDatabase | null } = {
    get current() {
      return memoryFallback;
    },
    set current(val: ShiftRecordDatabase | null) {
      memoryFallback = val;
    },
  },
  options?: SaveOptions,
): Promise<SaveResult> {
  const payload: ShiftRecordDatabase = {
    ...db,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    revision: getDatabaseRevision(db) + 1,
  };

  if (!adapter.isSupported()) {
    memoryCell.current = payload;
    setLastKnownRevision(payload.revision ?? 0);
    notifyDatabaseListeners(payload);
    return {
      backend: 'memory',
      error: null,
      quotaExceeded: false,
      revision: payload.revision,
    };
  }

  try {
    const written = await adapter.write(payload, options);
    const committed = written ?? payload;
    memoryCell.current = committed;
    broadcastDatabaseUpdated(committed);
    notifyDatabaseListeners(committed);
    return {
      backend: 'indexeddb',
      error: null,
      quotaExceeded: false,
      revision: getDatabaseRevision(committed),
    };
  } catch (err) {
    if (err instanceof StorageConflictError) {
      return {
        backend: 'indexeddb',
        error: err.message,
        quotaExceeded: false,
        conflict: true,
        latestDb: err.latestDb,
        revision: err.storedRevision,
      };
    }
    console.warn('Falha ao gravar no IndexedDB, mantendo em memória:', err);
    memoryCell.current = payload;
    notifyDatabaseListeners(payload);
    const quotaExceeded = isQuotaExceededError(err);
    const error = quotaExceeded
      ? 'Limite de armazenamento local atingido (QuotaExceededError). Gere um backup JSON imediatamente e libere espaço no navegador antes de fechar esta aba.'
      : 'Falha ao gravar alterações no IndexedDB; os dados atuais estão apenas em memória temporária. Gere um backup JSON.';
    return { backend: 'memory', error, quotaExceeded };
  }
}

export async function reloadLatestDatabase(
  adapter: PersistenceAdapter = indexedDbAdapter,
): Promise<LoadResult> {
  return loadDatabase(adapter);
}

export function triggerFileDownload(
  filename: string,
  content: string,
  mimeType: string,
): ExportDownloadResult {
  if (!content || !content.trim()) {
    return {
      ok: false,
      error: 'Não há conteúdo válido para exportar neste arquivo.',
    };
  }
  if (
    typeof document === 'undefined' ||
    typeof Blob === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return {
      ok: false,
      error: 'Download de arquivo indisponível neste navegador ou ambiente.',
    };
  }

  let url: string | null = null;
  let link: HTMLAnchorElement | null = null;
  try {
    const blob = new Blob([content], { type: mimeType });
    url = URL.createObjectURL(blob);
    link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    return { ok: true, error: null };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? `Não foi possível iniciar o download: ${err.message}`
          : 'Não foi possível iniciar o download do arquivo local.',
    };
  } finally {
    if (link && link.parentNode) {
      link.parentNode.removeChild(link);
    }
    if (url) {
      const targetUrl = url;
      setTimeout(() => URL.revokeObjectURL(targetUrl), 1000);
    }
  }
}
