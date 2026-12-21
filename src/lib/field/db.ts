import { createDemoDatabase } from '../../data/seed.ts';
import type {
  FieldEvidenceItem,
  FieldRecord,
  LegacyFieldAppSettings,
  ShiftRecordDatabase,
  StoredFieldBlob,
} from '../../types/shift.ts';
import {
  CURRENT_SCHEMA_VERSION,
} from '../../types/shift.ts';
async function loadDeriveRecordStatus() {
  const { deriveRecordStatus } = await import('./a4.ts');
  return deriveRecordStatus;
}
import {
  computeRecordPackageHash,
  readImageDimensions,
  sha256Hex,
} from './crypto.ts';
import { DEMO_IMAGES } from './templates.ts';
import {
  broadcastDatabaseUpdated,
  getDatabaseRevision,
  getMemoryDatabaseSnapshot,
  idbRequest,
  idbTxDone,
  isIndexedDbSupported,
  loadDatabase,
  notifyDatabaseListeners,
  openShiftDatabase,
  saveDatabase,
  setMemoryDatabaseSnapshot,
  SHIFT_STORE_BLOBS,
  SHIFT_STORE_STATE,
} from '../storage.ts';

export type StoredBlob = StoredFieldBlob;

export interface StorageStats {
  recordCount: number;
  draftCount: number;
  blobCount: number;
  totalBlobBytes: number;
  browserUsageBytes?: number;
  browserQuotaBytes?: number;
}

const memoryBlobStore = new Map<string, StoredBlob>();

export function formatPersistenceError(err: unknown): Error {
  if (err instanceof Error) {
    const name = err.name || '';
    const msg = err.message || '';
    if (
      name === 'QuotaExceededError' ||
      /quota|storage limit|espaco|espaço/i.test(msg)
    ) {
      return new Error(
        'Armazenamento local cheio (cota do navegador atingida). Exporte um backup e remova registros antigos antes de salvar novos arquivos.',
      );
    }
    if (name === 'ConstraintError') {
      return new Error('Conflito de identificador duplicado no armazenamento local.');
    }
    if (name === 'TransactionInactiveError' || name === 'InvalidStateError') {
      return new Error('A conexão com o banco local foi interrompida. Tente novamente.');
    }
    if (name === 'AbortError') {
      return new Error(
        'Operação cancelada no armazenamento local; os dados anteriores foram preservados.',
      );
    }
    return err;
  }
  return new Error('Falha inesperada ao gravar no armazenamento local IndexedDB.');
}

async function readUnifiedDb(): Promise<ShiftRecordDatabase> {
  const mem = getMemoryDatabaseSnapshot();
  if (!isIndexedDbSupported()) {
    if (mem) return mem;
    const demo = createDemoDatabase();
    setMemoryDatabaseSnapshot(demo);
    return demo;
  }
  const loaded = await loadDatabase();
  return loaded.db;
}

async function writeUnifiedDb(db: ShiftRecordDatabase): Promise<ShiftRecordDatabase> {
  const next: ShiftRecordDatabase = {
    ...db,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    updatedAtIso: new Date().toISOString(),
  };
  const saveRes = await saveDatabase(next);
  if (saveRes.error) {
    throw formatPersistenceError(
      Object.assign(new Error(saveRes.error), {
        name: saveRes.quotaExceeded ? 'QuotaExceededError' : 'StorageWriteError',
      }),
    );
  }
  return next;
}

export const DEFAULT_FIELD_SETTINGS: LegacyFieldAppSettings = {
  id: 'app-settings',
  locale: 'pt-BR',
  theme: 'system',
  defaultStripExif: true,
  seedVersion: 1,
};

export async function getSettings(): Promise<LegacyFieldAppSettings> {
  const db = await readUnifiedDb();
  return {
    id: 'app-settings',
    locale: db.settings.language,
    theme: db.settings.theme,
    defaultStripExif: db.settings.defaultStripExif ?? true,
    lastBackupAt: db.settings.lastBackupAt,
    lastBackupHash: db.settings.lastBackupHash,
    seedVersion: db.settings.fieldSeedVersion ?? 1,
  };
}

export async function saveSettings(settings: LegacyFieldAppSettings): Promise<void> {
  const db = await readUnifiedDb();
  await writeUnifiedDb({
    ...db,
    settings: {
      ...db.settings,
      language: settings.locale,
      theme: settings.theme,
      defaultStripExif: settings.defaultStripExif,
      lastBackupAt: settings.lastBackupAt,
      lastBackupHash: settings.lastBackupHash,
      fieldSeedVersion: settings.seedVersion,
    },
  });
}

export async function getAllRecords(): Promise<FieldRecord[]> {
  const db = await readUnifiedDb();
  const rows = db.fieldRecords ?? [];
  if (rows.length === 0) return [];
  const deriveRecordStatus = await loadDeriveRecordStatus();
  return rows
    .map((r) => ({ ...r, status: deriveRecordStatus(r) }))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function getRecord(id: string): Promise<FieldRecord | undefined> {
  const records = await getAllRecords();
  return records.find((r) => r.id === id);
}

export async function saveRecord(record: FieldRecord): Promise<FieldRecord> {
  const db = await readUnifiedDb();
  const deriveRecordStatus = await loadDeriveRecordStatus();
  const computedStatus = deriveRecordStatus(record);
  const hash = await computeRecordPackageHash({ ...record, status: computedStatus });
  const nowIso = new Date().toISOString();
  const finalRecord: FieldRecord = {
    ...record,
    status: computedStatus,
    packageHash: hash,
    updatedAt: nowIso,
  };
  const existing = db.fieldRecords ?? [];
  const nextRecords = existing.some((r) => r.id === finalRecord.id)
    ? existing.map((r) => (r.id === finalRecord.id ? finalRecord : r))
    : [finalRecord, ...existing];

  // Link occurrence -> report ID cleanly when sourceOccurrenceId is present
  const nextOccurrences = finalRecord.sourceOccurrenceId
    ? db.occurrences.map((occ) =>
        occ.id === finalRecord.sourceOccurrenceId
          ? { ...occ, linkedReportId: finalRecord.id }
          : occ,
      )
    : db.occurrences;

  await writeUnifiedDb({
    ...db,
    occurrences: nextOccurrences,
    fieldRecords: nextRecords,
  });
  return finalRecord;
}

export function findUnreferencedBlobIds(
  candidateBlobIds: string[],
  remainingRecords: Pick<FieldRecord, 'evidences'>[],
  remainingDrafts: Pick<FieldRecord, 'evidences'>[],
): string[] {
  const stillReferenced = new Set<string>();
  for (const r of remainingRecords) {
    for (const ev of r.evidences) {
      stillReferenced.add(ev.blobId);
    }
  }
  for (const d of remainingDrafts) {
    for (const ev of d.evidences) {
      stillReferenced.add(ev.blobId);
    }
  }
  const uniqueCandidates = Array.from(new Set(candidateBlobIds));
  return uniqueCandidates.filter((blobId) => !stillReferenced.has(blobId));
}

export async function deleteRecord(id: string): Promise<void> {
  const db = await readUnifiedDb();
  const existingRecords = db.fieldRecords ?? [];
  const existingDrafts = db.fieldDrafts ?? [];
  const target = existingRecords.find((r) => r.id === id);
  const remainingRecords = existingRecords.filter((r) => r.id !== id);
  const remainingDrafts = existingDrafts.filter((d) => d.id !== id);

  const unreferenced = target
    ? findUnreferencedBlobIds(
        target.evidences.map((ev) => ev.blobId),
        remainingRecords,
        remainingDrafts,
      )
    : [];

  await writeUnifiedDb({
    ...db,
    fieldRecords: remainingRecords,
    fieldDrafts: remainingDrafts,
  });

  for (const blobId of unreferenced) {
    await deleteBlob(blobId);
  }
}

export async function getAllDrafts(): Promise<FieldRecord[]> {
  const db = await readUnifiedDb();
  return (db.fieldDrafts ?? [])
    .slice()
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function saveDraft(draft: FieldRecord): Promise<FieldRecord> {
  const db = await readUnifiedDb();
  const hash = await computeRecordPackageHash(draft);
  const finalDraft: FieldRecord = {
    ...draft,
    status: 'draft',
    packageHash: hash,
    updatedAt: new Date().toISOString(),
  };
  const existing = db.fieldDrafts ?? [];
  const nextDrafts = existing.some((d) => d.id === finalDraft.id)
    ? existing.map((d) => (d.id === finalDraft.id ? finalDraft : d))
    : [finalDraft, ...existing];

  await writeUnifiedDb({
    ...db,
    fieldDrafts: nextDrafts,
  });
  return finalDraft;
}

export async function deleteDraft(id: string): Promise<void> {
  const db = await readUnifiedDb();
  const existingRecords = db.fieldRecords ?? [];
  const existingDrafts = db.fieldDrafts ?? [];
  const targetDraft = existingDrafts.find((d) => d.id === id);
  const remainingDrafts = existingDrafts.filter((d) => d.id !== id);

  const unreferenced = targetDraft
    ? findUnreferencedBlobIds(
        targetDraft.evidences.map((ev) => ev.blobId),
        existingRecords.filter((r) => r.id !== id),
        remainingDrafts,
      )
    : [];

  await writeUnifiedDb({
    ...db,
    fieldDrafts: remainingDrafts,
  });

  for (const blobId of unreferenced) {
    await deleteBlob(blobId);
  }
}

export async function putBlob(entry: StoredBlob): Promise<void> {
  if (!isIndexedDbSupported()) {
    memoryBlobStore.set(entry.id, entry);
    return;
  }
  const idb = await openShiftDatabase();
  try {
    const tx = idb.transaction(SHIFT_STORE_BLOBS, 'readwrite');
    tx.objectStore(SHIFT_STORE_BLOBS).put(entry);
    await idbTxDone(tx);
    memoryBlobStore.set(entry.id, entry);
  } catch (err) {
    throw formatPersistenceError(err);
  } finally {
    idb.close();
  }
}

export async function getBlob(id: string): Promise<StoredBlob | undefined> {
  const mem = memoryBlobStore.get(id);
  if (!isIndexedDbSupported()) return mem;
  const idb = await openShiftDatabase();
  try {
    const tx = idb.transaction(SHIFT_STORE_BLOBS, 'readonly');
    const stored = await idbRequest<StoredBlob | undefined>(
      tx.objectStore(SHIFT_STORE_BLOBS).get(id),
    );
    return stored ?? mem;
  } catch (err) {
    throw formatPersistenceError(err);
  } finally {
    idb.close();
  }
}

export async function getAllBlobs(): Promise<StoredBlob[]> {
  if (!isIndexedDbSupported()) {
    return Array.from(memoryBlobStore.values());
  }
  const idb = await openShiftDatabase();
  try {
    const tx = idb.transaction(SHIFT_STORE_BLOBS, 'readonly');
    return await idbRequest<StoredBlob[]>(tx.objectStore(SHIFT_STORE_BLOBS).getAll());
  } catch (err) {
    throw formatPersistenceError(err);
  } finally {
    idb.close();
  }
}

export async function deleteBlob(id: string): Promise<void> {
  if (!isIndexedDbSupported()) {
    memoryBlobStore.delete(id);
    return;
  }
  const idb = await openShiftDatabase();
  try {
    const tx = idb.transaction(SHIFT_STORE_BLOBS, 'readwrite');
    tx.objectStore(SHIFT_STORE_BLOBS).delete(id);
    await idbTxDone(tx);
    memoryBlobStore.delete(id);
  } catch (err) {
    throw formatPersistenceError(err);
  } finally {
    idb.close();
  }
}

export async function commitAtomicRestore(options: {
  mode: 'merge' | 'replace';
  blobs: StoredBlob[];
  records: FieldRecord[];
  drafts: FieldRecord[];
  settings?: LegacyFieldAppSettings;
  shiftDatabase?: ShiftRecordDatabase;
  keepExistingBlobs?: boolean;
}): Promise<ShiftRecordDatabase> {
  const currentDb = await readUnifiedDb();
  const baseDb = options.shiftDatabase ?? currentDb;

  const preparedRecords: FieldRecord[] = [];
  const deriveRecordStatus =
    options.records.length > 0 ? await loadDeriveRecordStatus() : null;
  for (const rec of options.records) {
    const computedStatus = deriveRecordStatus
      ? deriveRecordStatus(rec)
      : rec.status;
    const hash = await computeRecordPackageHash({ ...rec, status: computedStatus });
    preparedRecords.push({
      ...rec,
      status: computedStatus,
      packageHash: hash,
      updatedAt: rec.updatedAt || new Date().toISOString(),
    });
  }

  const preparedDrafts: FieldRecord[] = [];
  for (const draft of options.drafts) {
    const hash = await computeRecordPackageHash(draft);
    preparedDrafts.push({
      ...draft,
      status: 'draft',
      packageHash: hash,
      updatedAt: draft.updatedAt || new Date().toISOString(),
    });
  }

  const nextRecords =
    options.mode === 'replace'
      ? preparedRecords
      : mergeByIdPreserveExisting(currentDb.fieldRecords ?? [], preparedRecords);
  const nextDrafts =
    options.mode === 'replace'
      ? preparedDrafts
      : mergeByIdPreserveExisting(currentDb.fieldDrafts ?? [], preparedDrafts);

  const nextDb: ShiftRecordDatabase = {
    ...baseDb,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    fieldRecords: nextRecords,
    fieldDrafts: nextDrafts,
    settings: options.settings
      ? {
          ...baseDb.settings,
          language: options.settings.locale,
          theme: options.settings.theme,
          defaultStripExif: options.settings.defaultStripExif,
          lastBackupAt: options.settings.lastBackupAt,
          lastBackupHash: options.settings.lastBackupHash,
          fieldSeedVersion: options.settings.seedVersion,
        }
      : baseDb.settings,
    updatedAtIso: new Date().toISOString(),
    revision: getDatabaseRevision(baseDb) + 1,
  };

  if (!isIndexedDbSupported()) {
    if (options.mode === 'replace' && !options.keepExistingBlobs) {
      memoryBlobStore.clear();
    }
    for (const blob of options.blobs) {
      memoryBlobStore.set(blob.id, blob);
    }
    setMemoryDatabaseSnapshot(nextDb);
    notifyDatabaseListeners(nextDb);
    return nextDb;
  }

  const idb = await openShiftDatabase();
  try {
    const tx = idb.transaction([SHIFT_STORE_STATE, SHIFT_STORE_BLOBS], 'readwrite');
    const stateStore = tx.objectStore(SHIFT_STORE_STATE);
    const blobStore = tx.objectStore(SHIFT_STORE_BLOBS);
    let committedDb: ShiftRecordDatabase = nextDb;

    try {
      const existingReq = stateStore.get('primary');
      existingReq.onsuccess = () => {
        const storedRev = getDatabaseRevision(existingReq.result);
        committedDb = {
          ...nextDb,
          revision: Math.max(storedRev, getDatabaseRevision(baseDb)) + 1,
        };
        if (options.mode === 'replace' && !options.keepExistingBlobs) {
          blobStore.clear();
        }
        for (const blob of options.blobs) {
          blobStore.put(blob);
        }
        stateStore.put(committedDb, 'primary');
      };
      existingReq.onerror = () => {
        tx.abort();
      };
    } catch (err) {
      tx.abort();
      throw formatPersistenceError(err);
    }

    await idbTxDone(tx);
    // Sync in-memory blob cache only AFTER IndexedDB commits cleanly
    if (options.mode === 'replace' && !options.keepExistingBlobs) {
      memoryBlobStore.clear();
    }
    for (const blob of options.blobs) {
      memoryBlobStore.set(blob.id, blob);
    }
    setMemoryDatabaseSnapshot(committedDb);
    broadcastDatabaseUpdated(committedDb);
    notifyDatabaseListeners(committedDb);
    return committedDb;
  } finally {
    idb.close();
  }
}

function mergeByIdPreserveExisting<T extends { id: string }>(
  existing: T[],
  incoming: T[],
): T[] {
  const seen = new Set(existing.map((i) => i.id));
  const additions = incoming.filter((i) => !seen.has(i.id));
  return [...existing, ...additions];
}

async function getBlobStatsSummary(): Promise<{ count: number; totalBytes: number }> {
  const blobs = await getAllBlobs();
  let totalBytes = 0;
  for (const b of blobs) {
    totalBytes += b.sizeBytes || b.blob?.size || 0;
  }
  return { count: blobs.length, totalBytes };
}

export async function getStorageStats(preloaded?: {
  records?: FieldRecord[];
  drafts?: FieldRecord[];
}): Promise<StorageStats> {
  const [records, drafts, blobSummary] = await Promise.all([
    preloaded?.records ? Promise.resolve(preloaded.records) : getAllRecords(),
    preloaded?.drafts ? Promise.resolve(preloaded.drafts) : getAllDrafts(),
    getBlobStatsSummary(),
  ]);
  let browserUsageBytes: number | undefined;
  let browserQuotaBytes: number | undefined;
  if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
    try {
      const est = await navigator.storage.estimate();
      browserUsageBytes = est.usage;
      browserQuotaBytes = est.quota;
    } catch {
      // Ignore estimate failures
    }
  }
  return {
    recordCount: records.length,
    draftCount: drafts.length,
    blobCount: blobSummary.count,
    totalBlobBytes: blobSummary.totalBytes,
    browserUsageBytes,
    browserQuotaBytes,
  };
}

export async function clearAllFieldData(): Promise<void> {
  const db = await readUnifiedDb();
  const cleared: ShiftRecordDatabase = {
    ...db,
    fieldRecords: [],
    fieldDrafts: [],
    settings: { ...db.settings, fieldSeedVersion: 0 },
  };
  await commitAtomicRestore({
    mode: 'replace',
    blobs: [],
    records: [],
    drafts: [],
    shiftDatabase: cleared,
  });
}

async function fetchDemoBlob(url: string, fileName: string): Promise<StoredBlob | null> {
  if (
    typeof __HAS_FIELD_DEMO_IMAGES__ !== 'undefined' &&
    !__HAS_FIELD_DEMO_IMAGES__ &&
    url.startsWith('/src/assets/images/')
  ) {
    return null;
  }
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.toLowerCase().startsWith('image/')) {
      // Reject SPA HTML index fallback cleanly without throwing or poisoning IDB
      return null;
    }
    const blob = await res.blob();
    const hash = await sha256Hex(blob);
    return {
      id: `blob-${fileName.replace(/\W+/g, '-')}`,
      blob,
      mimeType: blob.type || contentType || 'image/jpeg',
      sizeBytes: blob.size,
      sha256: hash,
      originalFileName: fileName,
      createdAt: new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

async function buildDemoEvidence(
  recordId: string,
  url: string,
  fileName: string,
  role: FieldEvidenceItem['role'],
  caption: string,
  capturedAt: string,
  includeInA4: boolean,
  suffix: string,
): Promise<{ evidence: FieldEvidenceItem; storedBlob: StoredBlob | null }> {
  const storedBlob = await fetchDemoBlob(url, fileName);
  const blobId = storedBlob ? storedBlob.id : `blob-demo-${suffix}`;
  let width = 1280;
  let height = 960;
  let sha256 = 'demo-offline-placeholder';
  let sizeBytes = 0;

  if (storedBlob) {
    sha256 = storedBlob.sha256;
    sizeBytes = storedBlob.sizeBytes;
    try {
      const dims = await readImageDimensions(storedBlob.blob);
      width = dims.width;
      height = dims.height;
    } catch {
      // Keep defaults
    }
  } else {
    sha256 = await sha256Hex(`${recordId}-${fileName}-${caption}`);
  }

  return {
    storedBlob: storedBlob ? { ...storedBlob, id: `${blobId}-${suffix}` } : null,
    evidence: {
      id: `ev-${recordId}-${suffix}`,
      recordId,
      blobId: `${blobId}-${suffix}`,
      originalFileName: fileName,
      mimeType: 'image/jpeg',
      sizeBytes,
      width,
      height,
      role,
      caption,
      capturedAt,
      timestampOrigin: role === 'before' ? 'exif' : 'device',
      includeInA4,
      sha256,
      ...(storedBlob ? { fallbackUrl: url } : {}),
      createdAt: capturedAt,
    },
  };
}

export async function createFieldDemoSeedRecords(): Promise<{
  records: FieldRecord[];
  drafts: FieldRecord[];
  blobs: StoredBlob[];
}> {
  const motorAntes = await buildDemoEvidence(
    'FOR-2026-0142',
    DEMO_IMAGES.motorAntes,
    'motor_antes.jpg',
    'before',
    'Acúmulo de poeira e resíduo de óleo no mancal dianteiro.',
    '2026-12-20T09:14:00-03:00',
    true,
    '0142-a',
  );
  const motorDepois = await buildDemoEvidence(
    'FOR-2026-0142',
    DEMO_IMAGES.motorDepois,
    'motor_depois.jpg',
    'after',
    'Carcaça limpa e retentor substituído sem vazamentos.',
    '2026-12-20T10:05:00-03:00',
    true,
    '0142-b',
  );
  const qgbt1 = await buildDemoEvidence(
    'FOR-2026-0141',
    DEMO_IMAGES.qgbtAntes,
    'qgbt_barramento.jpg',
    'before',
    'Barramento principal L1-L3 sob carga nominal (42°C máx.).',
    '2026-12-19T16:40:00-03:00',
    true,
    '0141-a',
  );
  const qgbt2 = await buildDemoEvidence(
    'FOR-2026-0141',
    DEMO_IMAGES.motorDepois,
    'qgbt_painel_aux.jpg',
    'after',
    'Conferência de alimentação da bomba auxiliar associada ao QGBT-03.',
    '2026-12-19T17:10:00-03:00',
    true,
    '0141-b',
  );
  const comp1 = await buildDemoEvidence(
    'FOR-2026-0140',
    DEMO_IMAGES.compressorFiltro,
    'compressor_filtro.jpg',
    'before',
    'Inspeção do cartucho do filtro de admissão do compressor C-01.',
    '2026-12-18T11:20:00-03:00',
    true,
    '0140-a',
  );

  const rec1Base: Omit<FieldRecord, 'packageHash'> = {
    id: 'FOR-2026-0142',
    title: 'Inspeção fictícia de motor — Bomba de Recalque B-02 (15 CV)',
    equipment: 'Motor Trifásico Bomba B-02 (15 CV)',
    equipmentTag: 'Bomba B-02',
    locationLabel: 'Casa de Bombas',
    templateId: 'tpl-motor-preventiva',
    responsibleName: 'Carlos Mendes',
    responsibleRole: 'Técnico de Manutenção (Fictício)',
    occurredAt: '2026-12-20T09:14:00-03:00',
    timestampOrigin: 'device',
    observations:
      'Identificado acúmulo de poeira na carcaça e leve vazamento de lubrificante pelo retentor do mancal dianteiro.',
    actionsExecuted:
      'Limpeza técnica externa, substituição do retentor do mancal e verificação de vibração nominal.',
    recommendations:
      'Reinspecionar temperatura do mancal após 72h de operação contínua.',
    annexNotes: '',
    evidences: [motorAntes.evidence, motorDepois.evidence],
    checklist: [
      { id: 'c1', label: 'Identificação do equipamento e responsável', checked: true },
      { id: 'c2', label: 'Evidências antes/depois com legenda', checked: true },
      { id: 'c3', label: 'Ações executadas e recomendações', checked: true },
    ],
    stripExifOnExport: true,
    status: 'a4-ok',
    isDemo: true,
    shiftId: 'SHF-103',
    shiftCode: 'Turno B',
    linkedPendingId: 'PEND-104',
    createdAt: '2026-12-20T09:14:00-03:00',
    updatedAt: '2026-12-20T10:12:00-03:00',
  };

  const rec2Base: Omit<FieldRecord, 'packageHash'> = {
    id: 'FOR-2026-0141',
    title: 'Quadro Geral QGBT-03 — Termografia (Fictício)',
    equipment: 'Quadro Geral QGBT-03 (415V)',
    equipmentTag: 'QGBT-03',
    locationLabel: 'Subestação Auxiliar',
    templateId: 'tpl-qgbt-termografia',
    responsibleName: 'Ana Souza',
    responsibleRole: 'Engenheira Eletricista (Fictício)',
    occurredAt: '2026-12-19T16:40:00-03:00',
    timestampOrigin: 'manual',
    observations:
      'Varredura térmica executada em carga nominal sem pontos críticos acima de 50°C. Terminais L1/L2/L3 íntegros.',
    actionsExecuted:
      'Reaperto preventivo dos bornes de comando e limpeza com aspiração isolada.',
    recommendations:
      'Repetir leitura termográfica no próximo trimestre ou após expansão de carga.',
    annexNotes:
      'Leituras complementares (demonstrativas): L1=41,8°C | L2=42,1°C | L3=40,9°C | Neutro=36,4°C.',
    evidences: [qgbt1.evidence, qgbt2.evidence],
    checklist: [
      { id: 'c1', label: 'Identificação do equipamento e responsável', checked: true },
      { id: 'c2', label: 'Evidências antes/depois com legenda', checked: true },
      { id: 'c3', label: 'Ações executadas e recomendações', checked: true },
    ],
    stripExifOnExport: true,
    status: 'exported',
    isDemo: true,
    shiftId: 'SHF-102',
    shiftCode: 'Turno A',
    lastExportedAt: '2026-12-19T17:30:00-03:00',
    lastExportKind: 'ZIP',
    createdAt: '2026-12-19T16:40:00-03:00',
    updatedAt: '2026-12-19T17:30:00-03:00',
  };

  const rec3Base: Omit<FieldRecord, 'packageHash'> = {
    id: 'FOR-2026-0140',
    title: 'Compressor Parafuso C-01 — Troca de filtro (Fictício)',
    equipment: 'Compressor Parafuso C-01',
    equipmentTag: 'C-01',
    locationLabel: 'Casa de Ar Comprimido',
    templateId: 'tpl-atendimento-geral',
    responsibleName: 'Rafael Lima',
    responsibleRole: 'Técnico Mecânico (Fictício)',
    occurredAt: '2026-12-18T11:20:00-03:00',
    timestampOrigin: 'device',
    observations:
      'Elemento filtrante de admissão apresentando saturação severa após 2.400 horas de operação em ambiente industrial com particulado fino e névoa de óleo suspensa. Detectada queda de pressão diferencial de 0,42 bar no manômetro principal durante regime de carga máxima contínua, além de elevação gradual da temperatura de descarga de 84°C para 93°C ao longo dos últimos dois turnos. Verificada necessidade de acompanhar o dreno automático do reservatório pulmão, que apresentou descarga intermitente durante os testes iniciais, e conferir a tensão e alinhamento das correias de acionamento na próxima parada programada. Inspeção complementar realizada nas mangueiras pneumáticas próximas à saída do trocador de calor, conexões rápidas, válvula termostática e sensores de pressão/temperatura do painel local: sem indícios de trinca, ressecamento severo ou vazamento audível. A válvula reguladora de pressão da linha principal foi verificada quanto à estabilidade em 7,2 bar. O nível de ruído acústico permaneceu dentro do esperado para a faixa nominal, porém recomenda-se registro comparativo de pressão diferencial antes e após a troca do elemento, bem como limpeza periódica das aletas do resfriador ar/óleo. Também foi constatado acúmulo moderado de pó seco na grade de ventilação lateral da carenagem acústica, já sinalizado para higienização na próxima janela preventiva. O registro histórico do horímetro indicou 14.820 horas acumuladas desde a última revisão geral do conjunto parafuso, com próxima calibração dos transmissores de pressão prevista para o início do próximo trimestre. Durante a inspeção interna da caixa de admissão, não foram encontradas limalhas metálicas ou sinais de contaminação por umidade condensada, mantendo boas condições de operação após a substituição preventiva.',
    actionsExecuted:
      'Bloqueio e etiquetagem elétrica (LOTO) do disjuntor geral, despressurização controlada da linha até leitura zero no manômetro de referência, abertura da tampa de inspeção frontal, remoção do cartucho plissado saturado e descarte conforme orientação ambiental interna. Execução de limpeza minuciosa da câmara de admissão e sede de vedação com pano seco sem fiapos, verificação da integridade do anel O-ring e da válvula de retenção, instalação de elemento filtrante novo de mesma especificação técnica, torqueamento cruzado dos parafusos da carenagem e retirada do bloqueio LOTO. Recolocação em marcha com monitoramento assistido por 20 minutos em carga plena (7,2 bar) e 10 minutos em alívio, registrando estabilização da temperatura de descarga em 83°C, pressão diferencial restabelecida em 0,06 bar e ausência de vibrações anômalas nos mancais.',
    recommendations:
      'Substituir o elemento separador ar/óleo e o filtro de óleo lubrificante na revisão programada de 4.000 horas, além de realizar análise físico-química do fluido sintético para confirmar ausência de oxidação acelerada. Monitorar a pressão diferencial no manômetro semanalmente, higienizar a grade lateral de ventilação a cada 30 dias e manter pelo menos dois cartuchos sobressalentes lacrados em almoxarifado climatizado. Agendar verificação do dreno automático e inspeção termográfica do quadro de comando do compressor na próxima parada mensal da planta.',
    annexNotes: '',
    evidences: [comp1.evidence],
    checklist: [
      { id: 'c1', label: 'Identificação do equipamento e responsável', checked: true },
      { id: 'c2', label: 'Evidências antes/depois com legenda', checked: true },
      { id: 'c3', label: 'Ações executadas e recomendações', checked: true },
    ],
    stripExifOnExport: true,
    status: 'a4-ok',
    isDemo: true,
    shiftId: 'SHF-101',
    shiftCode: 'Turno B',
    createdAt: '2026-12-18T11:20:00-03:00',
    updatedAt: '2026-12-18T12:05:00-03:00',
  };

  const rec1Hash: FieldRecord = { ...rec1Base, packageHash: await computeRecordPackageHash(rec1Base) };
  const rec2Hash: FieldRecord = { ...rec2Base, packageHash: await computeRecordPackageHash(rec2Base) };
  const rec3Hash: FieldRecord = { ...rec3Base, packageHash: await computeRecordPackageHash(rec3Base) };

  const deriveRecordStatus = await loadDeriveRecordStatus();
  const rec1: FieldRecord = { ...rec1Hash, status: deriveRecordStatus(rec1Hash) };
  const rec2: FieldRecord = { ...rec2Hash, status: deriveRecordStatus(rec2Hash) };
  const rec3: FieldRecord = { ...rec3Hash, status: deriveRecordStatus(rec3Hash) };
  const draftDemo: FieldRecord = {
    ...rec1,
    updatedAt: '2026-12-20T09:16:00-03:00',
    status: 'draft',
  };

  const blobs = [
    motorAntes.storedBlob,
    motorDepois.storedBlob,
    qgbt1.storedBlob,
    qgbt2.storedBlob,
    comp1.storedBlob,
  ].filter((b): b is StoredBlob => b !== null);

  return { records: [rec1, rec2, rec3], drafts: [draftDemo], blobs };
}

let seedDemoInFlight: Promise<FieldRecord[]> | null = null;
let legacyMigrationInFlight: Promise<{
  migratedRecords: number;
  migratedDrafts: number;
  migratedBlobs: number;
}> | null = null;

async function runSeedDemoData(force: boolean): Promise<FieldRecord[]> {
  const db = await readUnifiedDb();
  const existing = db.fieldRecords ?? [];
  if (!force && (existing.length > 0 || db.settings.fieldSeedVersion === 0)) {
    if (existing.length === 0) return [];
    const deriveRecordStatus = await loadDeriveRecordStatus();
    return existing.map((r) => ({ ...r, status: deriveRecordStatus(r) }));
  }

  const seed = await createFieldDemoSeedRecords();
  for (const b of seed.blobs) {
    await putBlob(b);
  }
  const latestDb = await readUnifiedDb();
  const latestExisting = latestDb.fieldRecords ?? [];
  if (!force && (latestExisting.length > 0 || latestDb.settings.fieldSeedVersion === 0)) {
    if (latestExisting.length === 0) return [];
    const deriveRecordStatus = await loadDeriveRecordStatus();
    return latestExisting.map((r) => ({ ...r, status: deriveRecordStatus(r) }));
  }
  await writeUnifiedDb({
    ...latestDb,
    fieldRecords: seed.records,
    fieldDrafts: seed.drafts,
    settings: {
      ...latestDb.settings,
      fieldSeedVersion: 1,
    },
  });
  return seed.records;
}

export async function seedDemoData(force = false): Promise<FieldRecord[]> {
  if (force) {
    return runSeedDemoData(true);
  }
  if (!seedDemoInFlight) {
    seedDemoInFlight = runSeedDemoData(false).finally(() => {
      seedDemoInFlight = null;
    });
  }
  return seedDemoInFlight;
}

export async function generateNextRecordId(): Promise<string> {
  const [records, drafts] = await Promise.all([getAllRecords(), getAllDrafts()]);
  const allIds = [...records, ...drafts].map((r) => r.id);
  const year = new Date().getFullYear();
  let maxNum = 142;
  for (const id of allIds) {
    const m = /^FOR-\d{4}-(\d+)$/.exec(id);
    if (m) {
      const n = Number.parseInt(m[1], 10);
      if (n > maxNum) maxNum = n;
    }
  }
  return `FOR-${year}-${String(maxNum + 1).padStart(4, '0')}`;
}

/**
 * Idempotently imports records/drafts/blobs from a pre-existing legacy
 * `field-onepage-report-db` IndexedDB database without creating one if absent
 * and without overwriting any existing records in `shift-record-db`.
 */
export async function migrateLegacyFieldIndexedDb(): Promise<{
  migratedRecords: number;
  migratedDrafts: number;
  migratedBlobs: number;
}> {
  if (legacyMigrationInFlight) {
    return legacyMigrationInFlight;
  }
  legacyMigrationInFlight = runMigrateLegacyFieldIndexedDb().finally(() => {
    legacyMigrationInFlight = null;
  });
  return legacyMigrationInFlight;
}

async function runMigrateLegacyFieldIndexedDb(): Promise<{
  migratedRecords: number;
  migratedDrafts: number;
  migratedBlobs: number;
}> {
  if (!isIndexedDbSupported()) {
    return { migratedRecords: 0, migratedDrafts: 0, migratedBlobs: 0 };
  }
  const LEGACY_DB_NAME = 'field-onepage-report-db';
  try {
    const dbs =
      typeof indexedDB.databases === 'function' ? await indexedDB.databases() : null;
    if (dbs && !dbs.some((entry) => entry.name === LEGACY_DB_NAME)) {
      return { migratedRecords: 0, migratedDrafts: 0, migratedBlobs: 0 };
    }
    if (!dbs) {
      // If indexedDB.databases() is unsupported, do not force-create a ghost DB
      return { migratedRecords: 0, migratedDrafts: 0, migratedBlobs: 0 };
    }
  } catch {
    return { migratedRecords: 0, migratedDrafts: 0, migratedBlobs: 0 };
  }

  return new Promise((resolve) => {
    const req = window.indexedDB.open(LEGACY_DB_NAME);
    let createdOnOpen = false;
    req.onupgradeneeded = () => {
      createdOnOpen = true;
    };
    req.onerror = () => resolve({ migratedRecords: 0, migratedDrafts: 0, migratedBlobs: 0 });
    req.onsuccess = async () => {
      const legacyDb = req.result;
      if (createdOnOpen || !legacyDb.objectStoreNames.contains('records')) {
        legacyDb.close();
        resolve({ migratedRecords: 0, migratedDrafts: 0, migratedBlobs: 0 });
        return;
      }
      try {
        const stores: string[] = ['records'];
        if (legacyDb.objectStoreNames.contains('drafts')) stores.push('drafts');
        if (legacyDb.objectStoreNames.contains('blobs')) stores.push('blobs');
        const tx = legacyDb.transaction(stores, 'readonly');
        const records = await idbRequest<FieldRecord[]>(tx.objectStore('records').getAll());
        const drafts = legacyDb.objectStoreNames.contains('drafts')
          ? await idbRequest<FieldRecord[]>(tx.objectStore('drafts').getAll())
          : [];
        const blobs = legacyDb.objectStoreNames.contains('blobs')
          ? await idbRequest<StoredBlob[]>(tx.objectStore('blobs').getAll())
          : [];

        const currentDb = await readUnifiedDb();
        const existingRecIds = new Set((currentDb.fieldRecords ?? []).map((r) => r.id));
        const existingDraftIds = new Set((currentDb.fieldDrafts ?? []).map((d) => d.id));
        const existingBlobs = new Set((await getAllBlobs()).map((b) => b.id));

        const newRecords = records.filter((r) => r?.id && !existingRecIds.has(r.id));
        const newDrafts = drafts.filter((d) => d?.id && !existingDraftIds.has(d.id));
        const newBlobs = blobs.filter((b) => b?.id && !existingBlobs.has(b.id));

        if (newRecords.length > 0 || newDrafts.length > 0 || newBlobs.length > 0) {
          await commitAtomicRestore({
            mode: 'merge',
            blobs: newBlobs,
            records: newRecords,
            drafts: newDrafts,
          });
        }
        resolve({
          migratedRecords: newRecords.length,
          migratedDrafts: newDrafts.length,
          migratedBlobs: newBlobs.length,
        });
      } catch {
        resolve({ migratedRecords: 0, migratedDrafts: 0, migratedBlobs: 0 });
      } finally {
        legacyDb.close();
      }
    };
  });
}
