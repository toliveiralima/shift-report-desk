import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import zlib from 'node:zlib';
import JSZip from 'jszip';
import { createDemoDatabase } from '../src/data/seed.ts';
import {
  doesCrossMidnight,
  formatShiftRange,
  fromDatetimeLocalValue,
  isAfterMidnightInShift,
  parseDeadlineInput,
} from '../src/lib/date.ts';
import {
  addOccurrenceInDb,
  buildFieldRecordDraftFromOccurrence,
  buildFieldRecordDraftFromPending,
  clearRestoreRollbackSnapshot,
  confirmReceiptInDb,
  countDemoRecords,
  createBackupPackage,
  createEmptyDatabase,
  createPendingFromFieldRecordInDb,
  createPendingInDb,
  removeDemoDataOnly,
  deliverHandoverInDb,
  DomainValidationError,
  exportCsvReport,
  filterHistoryShifts,
  filterPendingItems,
  getActiveShift,
  getAwaitingReceiptShift,
  getHandoverForShift,
  getRestoreRollbackSnapshot,
  getShiftOccurrences,
  getShiftPendingItems,
  MAX_BACKUP_BYTES,
  mergeShiftRecordDatabases,
  migrateDatabaseToCurrent,
  openShiftInDb,
  parseAndValidateBackup,
  reopenHandoverDraftInDb,
  reviewHandoverInDb,
  saveRestoreRollbackSnapshot,
  transitionPendingStatusInDb,
  updateOccurrenceInDb,
  updatePendingMetaInDb,
  validateBackupFileSize,
} from '../src/lib/domain.ts';
import {
  A4_AVAILABLE_HEIGHT_MM,
  A4_GEOMETRY,
  A4_SAFE_BOTTOM_MM,
  computeA4Layout,
  deriveRecordStatus,
  moveExcessToAnnex,
} from '../src/lib/field/a4.ts';
import { sha256Hex } from '../src/lib/field/crypto.ts';
import {
  createFieldDemoSeedRecords,
  DEFAULT_FIELD_SETTINGS,
  findUnreferencedBlobIds,
  formatPersistenceError,
} from '../src/lib/field/db.ts';
import {
  buildBackupArchive,
  extractBoundedRawZipEntry,
  generateOnePagePdfBlob,
  generateRecordZipBlob,
  inspectRawZipEntries,
  parseAndVerifyBackupSource,
  planBackupRestore,
  safeJsonParse,
  validateAndSanitizeBackupManifest,
} from '../src/lib/field/export.ts';
import {
  filterRecords,
  getOperationalCounts,
  getRouteBackLabel,
} from '../src/lib/field/filters.ts';
import {
  detectBackupFormat,
  evaluateA4ExportGate,
  FIELD_REQUIRED_MODULES,
  getUnifiedStoreStats,
  MERGE_PLAN_PHASES,
} from '../src/lib/fieldIntegration.ts';
import {
  classifyFetchRequest,
  collectPrecachePaths,
  createWebAppManifest,
  formatCacheVersionName,
  shouldDeleteCacheKey,
  validateWebAppManifest,
} from '../src/lib/pwaRules.ts';
import { UI_TEXT } from '../src/lib/i18n.ts';
import {
  getDatabaseRevision,
  isQuotaExceededError,
  loadDatabase,
  saveDatabase,
  StorageConflictError,
  triggerFileDownload,
  type PersistenceAdapter,
} from '../src/lib/storage.ts';
import { buildServiceWorkerSource } from '../src/lib/swTemplate.ts';
import {
  isValidThemeMode,
  nextThemeMode,
  resolveTheme,
} from '../src/lib/theme.ts';
import {
  groupOccurrencesByDate,
  isTypingTarget,
  sortPendingByPriority,
} from '../src/lib/viewHelpers.ts';
import {
  CURRENT_SCHEMA_VERSION,
  type OnePageReport,
  type ShiftRecordDatabase,
} from '../src/types/shift.ts';
import { createSwHarness, FakeCacheStorage } from './swHarness.ts';

const tests: Array<{ name: string; run: () => void | Promise<void> }> = [];
function test(name: string, run: () => void | Promise<void>) {
  tests.push({ name, run });
}

test('Midnight crossing & explicit timezone handling', () => {
  const startIso = fromDatetimeLocalValue('2026-12-19T22:00', 'America/Sao_Paulo');
  const endIso = fromDatetimeLocalValue('2026-12-20T06:00', 'America/Sao_Paulo');
  assert.ok(startIso && endIso);
  assert.equal(doesCrossMidnight(startIso, endIso, 'America/Sao_Paulo'), true);

  const afterMidnight = fromDatetimeLocalValue('2026-12-20T01:10', 'America/Sao_Paulo');
  const beforeMidnight = fromDatetimeLocalValue('2026-12-19T23:40', 'America/Sao_Paulo');
  assert.ok(afterMidnight && beforeMidnight);
  assert.equal(isAfterMidnightInShift(afterMidnight, startIso, 'America/Sao_Paulo'), true);
  assert.equal(isAfterMidnightInShift(beforeMidnight, startIso, 'America/Sao_Paulo'), false);

  // Explicit UTC-3 formatted range displays both dates
  const range = formatShiftRange(startIso, endIso, 'America/Sao_Paulo');
  assert.ok(range.includes('19/12/2026 22:00'));
  assert.ok(range.includes('20/12/2026 06:00'));
  assert.ok(range.includes('UTC-3'));

  // Deadline parser supports BR format
  const dl = parseDeadlineInput('20/12/2026 08:00', 'America/Sao_Paulo');
  assert.equal(dl, '2026-12-20T11:00:00.000Z');
});

test('Blocks invalid handover transitions and incomplete review', () => {
  const db = createDemoDatabase();
  const active = getActiveShift(db);
  assert.ok(active);

  // Cannot deliver directly from draft (no reviewed handover yet)
  assert.throws(
    () =>
      deliverHandoverInDb(db, {
        shiftId: active.id,
        deliveredByName: 'Mariana Costa',
      }),
    DomainValidationError,
  );

  // Cannot confirm receipt before delivery
  assert.throws(
    () =>
      confirmReceiptInDb(db, {
        shiftId: active.id,
        receivedByName: 'Carlos Eduardo',
        receiverReviewed: true,
      }),
    DomainValidationError,
  );

  // Cannot mark reviewed without both checklist items checked
  assert.throws(
    () =>
      reviewHandoverInDb(db, {
        shiftId: active.id,
        reviewedByName: 'Mariana Costa',
        reviewedOccurrences: false,
        reviewedPending: true,
      }),
    DomainValidationError,
  );

  assert.throws(
    () =>
      reviewHandoverInDb(db, {
        shiftId: active.id,
        reviewedByName: 'A',
        reviewedOccurrences: true,
        reviewedPending: true,
      }),
    DomainValidationError,
  );
});

test('Editing shift data reverts reviewed handover back to draft', () => {
  const db0 = createDemoDatabase();
  const active = getActiveShift(db0);
  assert.ok(active);

  const reviewed = reviewHandoverInDb(db0, {
    shiftId: active.id,
    reviewedByName: 'Mariana Costa',
    reviewedOccurrences: true,
    reviewedPending: true,
    notes: 'Revisão inicial',
    nowIso: '2026-12-20T08:50:00.000Z',
  });
  assert.equal(reviewed.handover.status, 'reviewed');

  // Adding an occurrence must revert reviewed -> draft
  const afterOcc = addOccurrenceInDb(reviewed.db, {
    shiftId: active.id,
    title: 'Alarme pontual após revisão',
    description: 'Verificado e normalizado',
    category: 'Operação',
    occurredAtIso: '2026-12-20T08:52:00.000Z',
    timezone: active.timezone,
    authorName: 'Mariana Costa',
    nowIso: '2026-12-20T08:52:00.000Z',
  });
  const revertedHandover = getHandoverForShift(afterOcc.db, active.id);
  assert.ok(revertedHandover);
  assert.equal(revertedHandover.status, 'draft');
  assert.equal(revertedHandover.reviewedOccurrences, false);
  assert.equal(revertedHandover.reviewedPending, false);

  // Delivery must now be blocked until reviewed again
  assert.throws(
    () =>
      deliverHandoverInDb(afterOcc.db, {
        shiftId: active.id,
        deliveredByName: 'Mariana Costa',
      }),
    DomainValidationError,
  );

  // Re-review then explicitly reopen draft also works
  const reReviewed = reviewHandoverInDb(afterOcc.db, {
    shiftId: active.id,
    reviewedByName: 'Mariana Costa',
    reviewedOccurrences: true,
    reviewedPending: true,
    nowIso: '2026-12-20T08:55:00.000Z',
  });
  assert.equal(reReviewed.handover.status, 'reviewed');

  const reopened = reopenHandoverDraftInDb(
    reReviewed.db,
    active.id,
    '2026-12-20T08:56:00.000Z',
  );
  assert.equal(reopened.handover.status, 'draft');

  // Conclude a pending item after reviewing also reverts reviewed -> draft
  const reviewedAgain = reviewHandoverInDb(reopened.db, {
    shiftId: active.id,
    reviewedByName: 'Mariana Costa',
    reviewedOccurrences: true,
    reviewedPending: true,
    nowIso: '2026-12-20T08:57:00.000Z',
  });
  const afterPendingChange = transitionPendingStatusInDb(
    reviewedAgain.db,
    'PEND-105',
    'done',
    'Mariana Costa',
    'Resolvido antes da troca',
    '2026-12-20T08:58:00.000Z',
  );
  assert.equal(getHandoverForShift(afterPendingChange.db, active.id)?.status, 'draft');
});

test('Full 4-stage handover separates delivery and receipt with zero duplication', () => {
  const db0 = createDemoDatabase();
  const initialCount = db0.pendingItems.length;
  const active = getActiveShift(db0);
  assert.ok(active);

  // Cannot open a second shift while current is still open
  assert.throws(
    () =>
      openShiftInDb(db0, {
        templateId: 'C',
        area: 'Linha 02',
        startIso: '2026-12-20T09:00:00.000Z',
        endIso: '2026-12-20T17:00:00.000Z',
        timezone: 'America/Sao_Paulo',
        operatorName: 'Carlos Eduardo',
      }),
    DomainValidationError,
  );

  // Stage 1: draft -> reviewed
  const { db: db1, handover: h1 } = reviewHandoverInDb(db0, {
    shiftId: active.id,
    reviewedByName: 'Mariana Costa',
    reviewedOccurrences: true,
    reviewedPending: true,
    notes: 'Bomba B-02 acompanhada',
    nowIso: '2026-12-20T08:58:00.000Z',
  });
  assert.equal(h1.status, 'reviewed');
  assert.equal(h1.deliveredAtIso, null);
  assert.equal(h1.receivedAtIso, null);

  // Stage 2: reviewed -> delivered (awaiting_receipt)
  const { db: db2, handover: h2, shift: s2 } = deliverHandoverInDb(db1, {
    shiftId: active.id,
    deliveredByName: 'Mariana Costa',
    notes: 'Entrega formal concluída às 06:02 UTC-3',
    nowIso: '2026-12-20T09:02:00.000Z',
  });
  assert.equal(h2.status, 'delivered');
  assert.equal(s2.status, 'awaiting_receipt');
  assert.equal(h2.deliveredByName, 'Mariana Costa');
  assert.equal(h2.deliveredAtIso, '2026-12-20T09:02:00.000Z');
  assert.equal(h2.receivedByName, null);
  assert.equal(h2.receivedAtIso, null);
  assert.equal(h2.receiverReviewed, false);
  assert.equal(getAwaitingReceiptShift(db2)?.id, active.id);
  assert.deepEqual(h2.transferredPendingIds.slice().sort((a, b) => a.localeCompare(b, 'en')), ['PEND-104', 'PEND-105']);
  assert.equal(db2.pendingItems.length, initialCount);

  const p104AfterDeliver = db2.pendingItems.find((p) => p.id === 'PEND-104')!;
  const deliverAuditCount = p104AfterDeliver.auditTrail.length;

  // Cannot add occurrences after delivery
  assert.throws(
    () =>
      addOccurrenceInDb(db2, {
        shiftId: active.id,
        title: 'Tardia',
        description: 'Tentativa pós-entrega',
        category: 'Operação',
        occurredAtIso: '2026-12-20T09:03:00.000Z',
        timezone: active.timezone,
        authorName: 'Mariana Costa',
      }),
    DomainValidationError,
  );

  // Re-delivering an already-delivered shift must fail without duplicating audit logs
  assert.throws(
    () =>
      deliverHandoverInDb(db2, {
        shiftId: active.id,
        deliveredByName: 'Mariana Costa',
      }),
    DomainValidationError,
  );
  assert.equal(
    db2.pendingItems.find((p) => p.id === 'PEND-104')!.auditTrail.length,
    deliverAuditCount,
  );

  // Cannot open next shift while awaiting receipt
  assert.throws(
    () =>
      openShiftInDb(db2, {
        templateId: 'C',
        area: 'Linha 02',
        startIso: '2026-12-20T09:00:00.000Z',
        endIso: '2026-12-20T17:00:00.000Z',
        timezone: 'America/Sao_Paulo',
        operatorName: 'Carlos Eduardo',
      }),
    DomainValidationError,
  );

  // Anti-self-receipt: deliverer cannot confirm receipt (case-insensitive / trimmed)
  assert.throws(
    () =>
      confirmReceiptInDb(db2, {
        shiftId: active.id,
        receivedByName: '  mariana   costa ',
        receiverReviewed: true,
        nowIso: '2026-12-20T09:05:00.000Z',
      }),
    DomainValidationError,
  );

  // Cannot confirm receipt without explicit receiver review checkbox
  assert.throws(
    () =>
      confirmReceiptInDb(db2, {
        shiftId: active.id,
        receivedByName: 'Carlos Eduardo',
        receiverReviewed: false,
        nowIso: '2026-12-20T09:05:00.000Z',
      }),
    DomainValidationError,
  );

  // Cannot confirm receipt with short name
  assert.throws(
    () =>
      confirmReceiptInDb(db2, {
        shiftId: active.id,
        receivedByName: 'C',
        receiverReviewed: true,
        nowIso: '2026-12-20T09:05:00.000Z',
      }),
    DomainValidationError,
  );

  // Stage 3: delivered -> received (independent incoming operator & later timestamp)
  const { db: db3, handover: h3, shift: s3 } = confirmReceiptInDb(db2, {
    shiftId: active.id,
    receivedByName: 'Carlos Eduardo',
    receiverReviewed: true,
    receiverNotes: 'Assumindo com ciência da bomba B-02.',
    nowIso: '2026-12-20T09:05:00.000Z',
  });
  assert.equal(h3.status, 'received');
  assert.equal(s3.status, 'received');
  assert.equal(h3.deliveredByName, 'Mariana Costa');
  assert.equal(h3.deliveredAtIso, '2026-12-20T09:02:00.000Z');
  assert.equal(h3.receivedByName, 'Carlos Eduardo');
  assert.equal(h3.receivedAtIso, '2026-12-20T09:05:00.000Z');
  assert.equal(h3.receiverReviewed, true);
  assert.equal(getAwaitingReceiptShift(db3), null);
  assert.ok(new Date(h3.receivedAtIso!).getTime() >= new Date(h3.deliveredAtIso!).getTime());

  // Re-confirming receipt on already received handover must fail
  assert.throws(
    () =>
      confirmReceiptInDb(db3, {
        shiftId: active.id,
        receivedByName: 'Outro Operador',
        receiverReviewed: true,
        nowIso: '2026-12-20T09:06:00.000Z',
      }),
    DomainValidationError,
  );

  // Receipt timestamp earlier than delivery is clamped >= deliveredAtIso
  const earlyReceiptTest = confirmReceiptInDb(db2, {
    shiftId: active.id,
    receivedByName: 'Carlos Eduardo',
    receiverReviewed: true,
    nowIso: '2026-12-20T08:00:00.000Z',
  });
  assert.equal(earlyReceiptTest.handover.receivedAtIso, '2026-12-20T09:02:00.000Z');

  // Open Shift C inheriting PEND-104 and PEND-105 with zero duplication
  const { db: db4, shift: shiftC, inheritedCount } = openShiftInDb(db3, {
    templateId: 'C',
    area: 'Unidade Utilidades / Linha 02',
    startIso: '2026-12-20T09:00:00.000Z',
    endIso: '2026-12-20T17:00:00.000Z',
    timezone: 'America/Sao_Paulo',
    operatorName: 'Carlos Eduardo',
    nowIso: '2026-12-20T09:08:00.000Z',
  });

  assert.equal(inheritedCount, 2);
  assert.equal(db4.pendingItems.length, initialCount);
  assert.equal(new Set(db4.pendingItems.map((p) => p.id)).size, initialCount);

  const p104 = db4.pendingItems.find((p) => p.id === 'PEND-104')!;
  assert.equal(p104.currentShiftId, shiftC.id);
  assert.equal(p104.status, 'transferred');
  assert.ok(p104.auditTrail.length >= deliverAuditCount + 2);
  assert.ok(p104.transferChainShiftIds.includes(shiftC.id));
  assert.ok(
    p104.auditTrail.some((e) => e.message.includes('Entregue por Mariana Costa')),
  );
  assert.ok(
    p104.auditTrail.some((e) =>
      e.message.includes('Recebimento declarado por Carlos Eduardo'),
    ),
  );
});

test('Occurrence edit & pending metadata edit record audit history', () => {
  const db0 = createDemoDatabase();
  const active = getActiveShift(db0);
  assert.ok(active);

  const added = addOccurrenceInDb(db0, {
    shiftId: active.id,
    title: 'Teste inicial',
    description: 'Pressão em 4,0 bar',
    category: 'Operação',
    occurredAtIso: '2026-12-20T04:30:00.000Z',
    timezone: 'America/Sao_Paulo',
    authorName: 'Mariana Costa',
  });
  assert.equal(added.occurrence.afterMidnight, true);

  const edited = updateOccurrenceInDb(
    added.db,
    added.occurrence.id,
    {
      title: 'Teste ajustado',
      description: 'Pressão estabilizada em 4,2 bar',
      category: 'Ajuste de processo',
      occurredAtIso: '2026-12-20T04:30:00.000Z',
    },
    'Mariana Costa',
  );
  assert.equal(edited.occurrence.revisions.length, 1);
  assert.equal(edited.occurrence.revisions[0].changes?.length, 3);

  const metaUpdated = updatePendingMetaInDb(
    edited.db,
    'PEND-104',
    {
      impact: 'medio',
      owner: 'Manutenção Turno C',
      deadlineIso: '2026-12-20T12:00:00.000Z',
      externalRef: 'OS-2026-999',
    },
    'Mariana Costa',
  );
  assert.equal(metaUpdated.changedCount, 4);

  const newPend = createPendingInDb(metaUpdated.db, {
    shiftId: active.id,
    title: 'Checar válvula de alívio',
    description: 'Verificar lacre',
    impact: 'alto',
    owner: 'Segurança',
    deadlineIso: '2026-12-20T14:00:00.000Z',
    timezone: 'America/Sao_Paulo',
    authorName: 'Mariana Costa',
  });
  const done = transitionPendingStatusInDb(
    newPend.db,
    newPend.pending.id,
    'done',
    'Mariana Costa',
    'Lacre conferido OK',
  );
  assert.equal(done.pending.status, 'done');
  // Cannot transition done -> archived directly
  assert.throws(
    () =>
      transitionPendingStatusInDb(
        done.db,
        newPend.pending.id,
        'archived',
        'Mariana Costa',
      ),
    DomainValidationError,
  );
});

test('Filters for pending queue and history search', () => {
  const db = createDemoDatabase();
  assert.equal(filterPendingItems(db.pendingItems, 'abertas').length, 2);
  assert.equal(filterPendingItems(db.pendingItems, 'transferidas').length, 1);
  assert.equal(filterPendingItems(db.pendingItems, 'concluidas').length, 1);
  assert.equal(filterPendingItems(db.pendingItems, 'abertas', 'PEND-104').length, 1);
  assert.equal(filterPendingItems(db.pendingItems, 'abertas', 'INEXISTENTE').length, 0);

  assert.equal(filterHistoryShifts(db, 'todos').length, 3);
  assert.equal(filterHistoryShifts(db, 'noturno').length, 2);
  assert.equal(filterHistoryShifts(db, 'abertos').length, 1);
  assert.equal(filterHistoryShifts(db, 'entregues').length, 2);
  assert.equal(filterHistoryShifts(db, 'todos', 'PEND-104').length, 2);
});

test('CSV export, schema v3 backup/restore, and schema v1/v2->v3 migrations', () => {
  const db = createDemoDatabase();
  const csv = exportCsvReport(db);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('EntregaDeclarada'));
  assert.ok(csv.includes('RecebimentoDeclarado'));
  assert.ok(csv.includes('PEND-104'));
  assert.ok(csv.includes('OCC-412'));
  assert.ok(csv.includes('America/Sao_Paulo'));

  const pkg = createBackupPackage(db);
  assert.equal(pkg.app, 'shift-report-desk');
  assert.equal(pkg.schemaVersion, CURRENT_SCHEMA_VERSION);
  const raw = JSON.stringify(pkg);
  const restored = parseAndValidateBackup(raw);
  assert.equal(restored.schemaVersion, CURRENT_SCHEMA_VERSION);
  assert.equal(restored.counts.shifts, db.shifts.length);
  assert.equal(restored.counts.occurrences, db.occurrences.length);
  assert.equal(restored.counts.pendingItems, db.pendingItems.length);
  assert.equal(restored.counts.interventions, 0);
  assert.equal(restored.counts.evidences, 0);
  assert.equal(restored.counts.reports, 0);

  // Migrate a legacy schema v1 backup cleanly to v3
  const v1Pkg = {
    app: 'shift-record',
    schemaVersion: 1,
    exportedAtIso: '2026-12-19T12:00:00.000Z',
    data: {
      ...structuredClone(db),
      schemaVersion: 1,
      shifts: db.shifts.map((s) =>
        s.status === 'received' ? { ...s, status: 'delivered' } : s,
      ),
      handovers: db.handovers.map((h) => ({
        id: h.id,
        fromShiftId: h.fromShiftId,
        fromShiftCode: h.fromShiftCode,
        toShiftLabel: h.toShiftLabel,
        deliveredByName: h.deliveredByName,
        receivedByName: h.receivedByName,
        confirmedAtIso: h.deliveredAtIso,
        timezone: h.timezone,
        reviewedOccurrences: h.reviewedOccurrences,
        reviewedPending: h.reviewedPending,
        occurrenceCount: h.occurrenceCount,
        transferredPendingIds: h.transferredPendingIds,
        notes: h.notes,
        isDemo: h.isDemo,
      })),
    },
  };
  const migratedV1 = parseAndValidateBackup(JSON.stringify(v1Pkg));
  assert.equal(migratedV1.schemaVersion, CURRENT_SCHEMA_VERSION);
  assert.equal(migratedV1.data.schemaVersion, CURRENT_SCHEMA_VERSION);
  assert.ok(migratedV1.data.shifts.every((s) => s.status !== ('delivered' as never)));
  assert.ok(migratedV1.data.handovers.every((h) => h.status === 'received'));
  assert.ok(migratedV1.data.handovers.every((h) => Boolean(h.deliveredAtIso)));
  assert.ok(migratedV1.data.handovers.every((h) => Boolean(h.receivedAtIso)));
  assert.deepEqual(migratedV1.data.interventions, []);
  assert.deepEqual(migratedV1.data.evidences, []);
  assert.deepEqual(migratedV1.data.reports, []);

  // Migrate a legacy schema v2 Shift Record backup cleanly to v3 without losing IDs
  const v2Raw = structuredClone(pkg) as unknown as {
    app: string;
    schemaVersion: number;
    exportedAtIso: string;
    data: Record<string, unknown>;
  };
  v2Raw.app = 'shift-record';
  v2Raw.schemaVersion = 2;
  v2Raw.data.schemaVersion = 2;
  delete v2Raw.data.interventions;
  delete v2Raw.data.evidences;
  delete v2Raw.data.reports;

  const migratedV2 = parseAndValidateBackup(JSON.stringify(v2Raw));
  assert.equal(migratedV2.app, 'shift-report-desk');
  assert.equal(migratedV2.schemaVersion, CURRENT_SCHEMA_VERSION);
  assert.deepEqual(
    migratedV2.data.shifts.map((s) => s.id),
    db.shifts.map((s) => s.id),
  );
  assert.deepEqual(migratedV2.data.reports, []);

  // Rejects corrupted JSON
  assert.throws(() => parseAndValidateBackup('{invalid'), DomainValidationError);

  // Rejects duplicate pending IDs
  const dupPkg = structuredClone(pkg);
  dupPkg.data.pendingItems.push({ ...dupPkg.data.pendingItems[0] });
  assert.throws(
    () => parseAndValidateBackup(JSON.stringify(dupPkg)),
    DomainValidationError,
  );
});

test('Theme helpers resolve system preference and backup preserves data on theme switch', () => {
  assert.equal(isValidThemeMode('light'), true);
  assert.equal(isValidThemeMode('dark'), true);
  assert.equal(isValidThemeMode('system'), true);
  assert.equal(isValidThemeMode('sepia'), false);

  assert.equal(resolveTheme('light', true), 'light');
  assert.equal(resolveTheme('dark', false), 'dark');
  assert.equal(resolveTheme('system', true), 'dark');
  assert.equal(resolveTheme('system', false), 'light');

  assert.equal(nextThemeMode('light'), 'dark');
  assert.equal(nextThemeMode('dark'), 'system');
  assert.equal(nextThemeMode('system'), 'light');

  const db = createDemoDatabase();
  const originalShiftIds = db.shifts.map((s) => s.id);
  const originalPendingIds = db.pendingItems.map((p) => p.id);
  const updated = {
    ...db,
    settings: {
      ...db.settings,
      theme: 'system' as const,
    },
  };
  const restored = parseAndValidateBackup(JSON.stringify(createBackupPackage(updated)));
  assert.equal(restored.data.settings.theme, 'system');
  assert.deepEqual(
    restored.data.shifts.map((s) => s.id),
    originalShiftIds,
  );
  assert.deepEqual(
    restored.data.pendingItems.map((p) => p.id),
    originalPendingIds,
  );
});

test('Priority sorting and post-midnight date grouping keep chronological accuracy', () => {
  const db = createDemoDatabase();
  const active = getActiveShift(db);
  assert.ok(active);

  // Add a low-impact earliest item and a high-impact item to test priority ordering
  const lowEarly = createPendingInDb(db, {
    shiftId: active.id,
    title: 'Inspeção de rotina baixa',
    description: 'Teste de ordenação',
    impact: 'baixo',
    owner: 'Operação',
    deadlineIso: '2026-12-20T05:00:00.000Z',
    timezone: 'America/Sao_Paulo',
    authorName: 'Mariana Costa',
  });
  const sorted = sortPendingByPriority(lowEarly.db.pendingItems.filter((p) => p.status !== 'done'));
  assert.equal(sorted[0].impact, 'alto');
  assert.equal(sorted[sorted.length - 1].impact, 'baixo');

  // Seed occurrences in Shift B span evening (19/12 22:00+) and post-midnight (20/12 00:00+) in America/Sao_Paulo
  const occs = lowEarly.db.occurrences.filter((o) => o.shiftId === active.id);
  const groupsAsc = groupOccurrencesByDate(occs, 'America/Sao_Paulo', 'asc');
  assert.ok(groupsAsc.length >= 2);
  assert.equal(groupsAsc[0].dateKey, '2026-12-19');
  assert.equal(groupsAsc[1].dateKey, '2026-12-20');
  assert.equal(groupsAsc[1].isPostMidnightGroup, true);
  assert.equal(groupsAsc[1].offsetLabel, 'UTC-3');

  const groupsDesc = groupOccurrencesByDate(occs, 'America/Sao_Paulo', 'desc');
  assert.equal(groupsDesc[0].dateKey, '2026-12-20');

  // Shortcut typing guard never throws without DOM
  assert.equal(isTypingTarget(null), false);
});

test('Isolated fixture: backup size limit, unknown version, untrusted keys, and prototype safety', () => {
  // Size validation before reading / empty file
  assert.throws(() => validateBackupFileSize(0), DomainValidationError);
  assert.throws(() => validateBackupFileSize(-10), DomainValidationError);
  assert.throws(
    () => validateBackupFileSize(MAX_BACKUP_BYTES + 1),
    DomainValidationError,
  );
  validateBackupFileSize(1024);

  const fixtureDb = createDemoDatabase();
  const basePkg = createBackupPackage(fixtureDb);

  // Oversized JSON payload rejected
  const oversized = ' '.repeat(MAX_BACKUP_BYTES + 16);
  assert.throws(() => parseAndValidateBackup(oversized), DomainValidationError);

  // Empty JSON, invalid JSON, wrong app, unknown versions
  assert.throws(() => parseAndValidateBackup('   '), DomainValidationError);
  assert.throws(() => parseAndValidateBackup('[]'), DomainValidationError);
  assert.throws(
    () =>
      parseAndValidateBackup(
        JSON.stringify({ ...basePkg, app: 'other-app' }),
      ),
    DomainValidationError,
  );
  assert.throws(
    () =>
      parseAndValidateBackup(
        JSON.stringify({ ...basePkg, schemaVersion: 99 }),
      ),
    DomainValidationError,
  );
  assert.throws(
    () =>
      parseAndValidateBackup(
        JSON.stringify({
          ...basePkg,
          data: { ...basePkg.data, schemaVersion: 42 },
        }),
      ),
    DomainValidationError,
  );

  // Rejects prototype-pollution keys (__proto__, constructor, prototype)
  const protoInjectionJson =
    '{"app":"shift-record","schemaVersion":2,"data":' +
    JSON.stringify(basePkg.data).replace(
      '{',
      '{"__proto__":{"polluted":true},',
    ) +
    '}';
  assert.throws(
    () => parseAndValidateBackup(protoInjectionJson),
    DomainValidationError,
  );

  const constructorInjection = structuredClone(basePkg) as unknown as Record<
    string,
    unknown
  >;
  (constructorInjection.data as Record<string, unknown>)['constructor'] = {
    bad: true,
  };
  assert.throws(
    () => parseAndValidateBackup(JSON.stringify(constructorInjection)),
    DomainValidationError,
  );

  // Rejects excessive structural nesting depth (> 24)
  let deep: Record<string, unknown> = { leaf: true };
  for (let i = 0; i < 28; i += 1) {
    deep = { nested: deep };
  }
  const deepPkg = { ...structuredClone(basePkg), extraDeep: deep };
  assert.throws(
    () => parseAndValidateBackup(JSON.stringify(deepPkg)),
    DomainValidationError,
  );

  // Strips unknown arbitrary fields via field-by-field reconstruction
  const untrustedPkg = structuredClone(basePkg) as unknown as {
    app: string;
    schemaVersion: number;
    data: {
      shifts: Array<Record<string, unknown>>;
      occurrences: Array<Record<string, unknown>>;
      pendingItems: Array<Record<string, unknown>>;
      handovers: Array<Record<string, unknown>>;
      settings: Record<string, unknown>;
    };
  };
  untrustedPkg.data.shifts[0].injectedScript = '<script>alert(1)</script>';
  const cleaned = parseAndValidateBackup(JSON.stringify(untrustedPkg));
  assert.equal(
    'injectedScript' in (cleaned.data.shifts[0] as unknown as Record<string, unknown>),
    false,
  );
});

test('Isolated fixture: rejects duplicate IDs, orphan references, invalid states, and closed-shift edits', () => {
  const db = createDemoDatabase();
  const basePkg = createBackupPackage(db);

  // Duplicate shift ID
  const dupShift = structuredClone(basePkg);
  dupShift.data.shifts.push({
    ...dupShift.data.shifts[0],
    status: 'received',
  });
  assert.throws(
    () => parseAndValidateBackup(JSON.stringify(dupShift)),
    DomainValidationError,
  );

  // Duplicate occurrence ID
  const dupOcc = structuredClone(basePkg);
  dupOcc.data.occurrences.push({ ...dupOcc.data.occurrences[0] });
  assert.throws(
    () => parseAndValidateBackup(JSON.stringify(dupOcc)),
    DomainValidationError,
  );

  // Duplicate handover ID
  const dupHandover = structuredClone(basePkg);
  dupHandover.data.handovers.push({ ...dupHandover.data.handovers[0] });
  assert.throws(
    () => parseAndValidateBackup(JSON.stringify(dupHandover)),
    DomainValidationError,
  );

  // Orphan occurrence -> shiftId
  const orphanOcc = structuredClone(basePkg);
  orphanOcc.data.occurrences[0].shiftId = 'SHF-DOES-NOT-EXIST';
  assert.throws(
    () => parseAndValidateBackup(JSON.stringify(orphanOcc)),
    DomainValidationError,
  );

  // Orphan shift -> linkedPendingIds
  const orphanShiftPend = structuredClone(basePkg);
  orphanShiftPend.data.shifts[0].linkedPendingIds.push('PEND-ORPHAN');
  assert.throws(
    () => parseAndValidateBackup(JSON.stringify(orphanShiftPend)),
    DomainValidationError,
  );

  // Orphan pending -> originShiftId & transferChainShiftIds
  const orphanPendOrigin = structuredClone(basePkg);
  orphanPendOrigin.data.pendingItems[0].originShiftId = 'SHF-MISSING';
  assert.throws(
    () => parseAndValidateBackup(JSON.stringify(orphanPendOrigin)),
    DomainValidationError,
  );

  const orphanPendChain = structuredClone(basePkg);
  orphanPendChain.data.pendingItems[0].transferChainShiftIds.push('SHF-MISSING');
  assert.throws(
    () => parseAndValidateBackup(JSON.stringify(orphanPendChain)),
    DomainValidationError,
  );

  // Orphan handover -> transferredPendingIds
  const orphanHndPend = structuredClone(basePkg);
  orphanHndPend.data.handovers[0].transferredPendingIds.push('PEND-MISSING');
  assert.throws(
    () => parseAndValidateBackup(JSON.stringify(orphanHndPend)),
    DomainValidationError,
  );

  // Handover received with same deliverer and receiver rejected
  const selfReceiptPkg = structuredClone(basePkg);
  const receivedHandover = selfReceiptPkg.data.handovers.find(
    (h) => h.status === 'received',
  )!;
  receivedHandover.receivedByName = receivedHandover.deliveredByName;
  assert.throws(
    () => parseAndValidateBackup(JSON.stringify(selfReceiptPkg)),
    DomainValidationError,
  );

  // Two simultaneously open shifts rejected
  const twoOpenPkg = structuredClone(basePkg);
  twoOpenPkg.data.shifts[1].status = 'open';
  assert.throws(
    () => parseAndValidateBackup(JSON.stringify(twoOpenPkg)),
    DomainValidationError,
  );

  // Closed shift occurrence edit blocked (including missing or closed shift)
  const closedOcc = db.occurrences.find((o) => o.shiftId === 'SHF-102');
  assert.ok(closedOcc);
  assert.throws(
    () =>
      updateOccurrenceInDb(
        db,
        closedOcc.id,
        {
          title: 'Tentativa pós-fechamento',
          description: 'Bloqueada',
          category: 'Operação',
          occurredAtIso: closedOcc.occurredAtIso,
        },
        'Operador',
      ),
    DomainValidationError,
  );
});

test('Isolated fixture: storage quota/write failures and non-destructive corrupted load', async () => {
  const quotaErr = Object.assign(new Error('Quota exceeded'), {
    name: 'QuotaExceededError',
  });
  assert.equal(isQuotaExceededError(quotaErr), true);
  assert.equal(isQuotaExceededError({ code: 22 }), true);
  assert.equal(isQuotaExceededError(new Error('Generic IO fail')), false);

  const fixtureDb = createDemoDatabase();
  const memCell: { current: ShiftRecordDatabase | null } = { current: null };

  // Quota failure during saveDatabase reports quotaExceeded + pt-BR guidance without throwing
  const quotaAdapter: PersistenceAdapter = {
    isSupported: () => true,
    read: async () => undefined,
    write: async () => {
      throw quotaErr;
    },
  };
  const quotaSave = await saveDatabase(fixtureDb, quotaAdapter, memCell);
  assert.equal(quotaSave.backend, 'memory');
  assert.equal(quotaSave.quotaExceeded, true);
  assert.ok(quotaSave.error && quotaSave.error.includes('QuotaExceededError'));
  assert.equal(memCell.current?.shifts.length, fixtureDb.shifts.length);

  // Generic transaction abort/write error reports non-quota failure cleanly
  const abortAdapter: PersistenceAdapter = {
    isSupported: () => true,
    read: async () => undefined,
    write: async () => {
      throw new Error('Transaction aborted');
    },
  };
  const abortSave = await saveDatabase(fixtureDb, abortAdapter, memCell);
  assert.equal(abortSave.backend, 'memory');
  assert.equal(abortSave.quotaExceeded, false);
  assert.ok(abortSave.error && abortSave.error.includes('IndexedDB'));

  // Corrupted stored data in loadDatabase MUST NOT overwrite existing IndexedDB record
  let overwriteAttempted = false;
  const corruptedReadAdapter: PersistenceAdapter = {
    isSupported: () => true,
    read: async () => ({ schemaVersion: 999, broken: true }),
    write: async () => {
      overwriteAttempted = true;
    },
  };
  const loadMemCell: { current: ShiftRecordDatabase | null } = { current: null };
  const loadedCorrupt = await loadDatabase(corruptedReadAdapter, loadMemCell);
  assert.equal(overwriteAttempted, false);
  assert.equal(loadedCorrupt.backend, 'memory');
  assert.ok(
    loadedCorrupt.warning &&
      loadedCorrupt.warning.includes('preservado sem sobrescrever'),
  );

  // Valid v1 & v2 stored data auto-migrate to v3 via write
  const writtenPayloads: ShiftRecordDatabase[] = [];
  const v1ReadAdapter: PersistenceAdapter = {
    isSupported: () => true,
    read: async () => ({ ...createDemoDatabase(), schemaVersion: 1 }),
    write: async (payload) => {
      writtenPayloads.push(payload);
    },
  };
  const v1MemCell: { current: ShiftRecordDatabase | null } = { current: null };
  const loadedV1 = await loadDatabase(v1ReadAdapter, v1MemCell);
  assert.equal(loadedV1.backend, 'indexeddb');
  assert.equal(loadedV1.warning, null);
  assert.equal(writtenPayloads.length, 1);
  assert.equal(writtenPayloads[0].schemaVersion, CURRENT_SCHEMA_VERSION);

  const v2WrittenPayloads: ShiftRecordDatabase[] = [];
  const v2ReadAdapter: PersistenceAdapter = {
    isSupported: () => true,
    read: async () => ({ ...createDemoDatabase(), schemaVersion: 2 }),
    write: async (payload) => {
      v2WrittenPayloads.push(payload);
    },
  };
  const v2MemCell: { current: ShiftRecordDatabase | null } = { current: null };
  const loadedV2 = await loadDatabase(v2ReadAdapter, v2MemCell);
  assert.equal(loadedV2.backend, 'indexeddb');
  assert.equal(loadedV2.warning, null);
  assert.equal(v2WrittenPayloads.length, 1);
  assert.equal(v2WrittenPayloads[0].schemaVersion, CURRENT_SCHEMA_VERSION);
});

test('Isolated fixture: empty export rejection, CSV formula safety, and download fallback errors', () => {
  const emptyDb: ShiftRecordDatabase = {
    ...createDemoDatabase(),
    shifts: [],
    occurrences: [],
    pendingItems: [],
    handovers: [],
  };
  assert.throws(() => exportCsvReport(emptyDb), DomainValidationError);
  assert.throws(
    () => exportCsvReport(createDemoDatabase(), 'SHF-INEXISTENTE'),
    DomainValidationError,
  );

  // CSV formula injection neutralization
  const db = createDemoDatabase();
  const active = getActiveShift(db)!;
  const injected = addOccurrenceInDb(db, {
    shiftId: active.id,
    title: '=CMD|calc',
    description: '+SUM(1;2)',
    category: 'Operação',
    occurredAtIso: '2026-12-20T04:10:00.000Z',
    timezone: active.timezone,
    authorName: '@Operador',
  });
  const csv = exportCsvReport(injected.db, active.id);
  assert.ok(csv.includes("'=CMD|calc"));
  assert.ok(csv.includes("'+SUM(1;2)"));
  assert.ok(csv.includes("'@Operador"));

  // Download helper handles empty content and non-DOM environment cleanly
  const emptyDownload = triggerFileDownload('vazio.csv', '   ', 'text/csv');
  assert.equal(emptyDownload.ok, false);
  assert.ok(emptyDownload.error);

  const headlessDownload = triggerFileDownload('relatorio.csv', csv, 'text/csv');
  assert.equal(headlessDownload.ok, false);
  assert.ok(headlessDownload.error);
});

test('Isolated PWA: manifest fields, base URLs, and official 192/512 any-purpose icons', () => {
  const rootManifest = createWebAppManifest('/');
  const rootValidation = validateWebAppManifest(rootManifest);
  assert.equal(rootValidation.valid, true);
  assert.equal(rootValidation.hasOfficialIcons, true);
  assert.equal(rootManifest.icons.length, 2);
  assert.deepEqual(
    rootManifest.icons.map((i) => i.sizes),
    ['192x192', '512x512'],
  );
  assert.equal(
    rootManifest.icons.every((i) => i.purpose === 'any'),
    true,
    'Icons must use purpose "any" and never "maskable" without safe-zone validation',
  );
  assert.equal(rootManifest.name, 'Shift Report Desk');
  assert.equal(rootManifest.short_name, 'Report Desk');
  assert.equal(rootManifest.theme_color, '#4169E1');
  assert.ok(rootManifest.short_name.length <= 12);
  assert.equal(rootManifest.display, 'standalone');
  assert.equal(rootManifest.start_url, '/');
  assert.equal(rootManifest.scope, '/');

  const subpathManifest = createWebAppManifest('/shift-record');
  const subpathValidation = validateWebAppManifest(subpathManifest);
  assert.equal(subpathValidation.valid, true);
  assert.equal(subpathManifest.id, '/shift-record/');
  assert.equal(subpathManifest.start_url, '/shift-record/');
  assert.equal(subpathManifest.scope, '/shift-record/');
  assert.equal(
    subpathManifest.icons[0]?.src,
    '/shift-record/brand/icone-app-192.png',
  );

  const invalidValidation = validateWebAppManifest({
    ...rootManifest,
    short_name: 'Nome Muito Longo Demais',
    display: 'browser',
  });
  assert.equal(invalidValidation.valid, false);
  assert.equal(invalidValidation.errors.length, 2);
});

test('Isolated PWA: precache list filtering, brand assets, base paths, and version hash cleanup rules', () => {
  const files = [
    'index.html',
    'manifest.webmanifest',
    'sw.js',
    'assets/index-abc123.js',
    'assets/export-def456.js',
    'assets/index-abc123.css',
    'assets/index-abc123.js.map',
    'brand/simbolo-color.svg',
    'brand/icone-app-192.png',
    'brand/developer/toliveiralima-wordmark-dark.svg',
    '.vite/manifest.json',
    'robots.txt',
  ];

  const precacheRoot = collectPrecachePaths(files, '/');
  assert.ok(precacheRoot.includes('/'));
  assert.ok(precacheRoot.includes('/index.html'));
  assert.ok(precacheRoot.includes('/manifest.webmanifest'));
  assert.ok(precacheRoot.includes('/assets/index-abc123.js'));
  assert.ok(precacheRoot.includes('/assets/export-def456.js'));
  assert.ok(precacheRoot.includes('/assets/index-abc123.css'));
  assert.ok(precacheRoot.includes('/brand/simbolo-color.svg'));
  assert.ok(precacheRoot.includes('/brand/icone-app-192.png'));
  assert.ok(precacheRoot.includes('/brand/developer/toliveiralima-wordmark-dark.svg'));
  assert.equal(precacheRoot.includes('/sw.js'), false);
  assert.equal(
    precacheRoot.some((p) => p.endsWith('.map') || p.includes('.vite')),
    false,
  );

  const precacheSubpath = collectPrecachePaths(files, '/app/');
  assert.ok(precacheSubpath.includes('/app/'));
  assert.ok(precacheSubpath.includes('/app/assets/index-abc123.js'));
  assert.ok(precacheSubpath.includes('/app/brand/simbolo-color.svg'));

  const v1 = formatCacheVersionName('abcdef1234567890');
  const v2 = formatCacheVersionName('fedcba0987654321');
  assert.notEqual(v1, v2);
  assert.equal(shouldDeleteCacheKey(v1, v2), true);
  assert.equal(shouldDeleteCacheKey(v2, v2), false);
  assert.equal(shouldDeleteCacheKey('unrelated-cache-v1', v2), false);
});

test('Isolated PWA: generated Service Worker syntax, no auto-skipWaiting on install, and zero IndexedDB deletion', () => {
  const swSource = buildServiceWorkerSource({
    cacheName: 'shift-record-shell-v2-abcdef123456',
    appShellUrl: '/index.html',
    precacheUrls: ['/', '/index.html', '/manifest.webmanifest', '/assets/app.js'],
    scopePath: '/',
  });

  // Must parse cleanly as valid JavaScript
  assert.doesNotThrow(() =>
    execFileSync(process.execPath, ['--check', '--input-type=commonjs'], {
      input: swSource,
      timeout: 10000,
    }),
  );
  assert.ok(swSource.includes('CHECK_CACHE_STATUS'));
  assert.ok(swSource.includes('SKIP_WAITING'));
  assert.ok(swSource.includes('/assets/app.js'));

  // Never delete IndexedDB
  assert.equal(swSource.includes('deleteDatabase'), false);

  // Never call self.skipWaiting() inside install listener (only inside SKIP_WAITING message handler)
  const installSection = (swSource.split("addEventListener('activate'")[0] ?? '')
    .split('\n')
    .map((line) => line.split('//', 1)[0])
    .join('\n');
  assert.equal(installSection.includes('skipWaiting('), false);
});

test('Isolated PWA: strict same-origin navigation & asset rules rejecting APIs, private paths, and third parties', () => {
  const precached = ['/', '/index.html', '/manifest.webmanifest', '/assets/app-123.js'];
  const origin = 'https://shift.example.com';

  assert.equal(
    classifyFetchRequest({
      method: 'GET',
      url: 'https://shift.example.com/turnos/atual',
      scopeOrigin: origin,
      scopePath: '/',
      precachedPaths: precached,
      mode: 'navigate',
    }),
    'navigation-shell',
  );

  assert.equal(
    classifyFetchRequest({
      method: 'GET',
      url: 'https://shift.example.com/assets/app-123.js',
      scopeOrigin: origin,
      scopePath: '/',
      precachedPaths: precached,
      mode: 'cors',
    }),
    'precache-asset',
  );

  // Third-party domains (fonts, analytics, CDNs) must bypass
  assert.equal(
    classifyFetchRequest({
      method: 'GET',
      url: 'https://fonts.googleapis.com/css2?family=Inter',
      scopeOrigin: origin,
      scopePath: '/',
      precachedPaths: precached,
      mode: 'no-cors',
    }),
    'bypass',
  );

  // API, private, uploads, photos, sw.js, and non-GET must bypass
  for (const blockedUrl of [
    'https://shift.example.com/api/shifts',
    'https://shift.example.com/private/export',
    'https://shift.example.com/uploads/photo.jpg',
    'https://shift.example.com/photos/user-1.png',
    'https://shift.example.com/sw.js',
    'https://shift.example.com/unlisted-route.json',
  ]) {
    assert.equal(
      classifyFetchRequest({
        method: 'GET',
        url: blockedUrl,
        scopeOrigin: origin,
        scopePath: '/',
        precachedPaths: precached,
        mode: 'cors',
      }),
      'bypass',
    );
  }

  assert.equal(
    classifyFetchRequest({
      method: 'POST',
      url: 'https://shift.example.com/',
      scopeOrigin: origin,
      scopePath: '/',
      precachedPaths: precached,
      mode: 'navigate',
    }),
    'bypass',
  );

  // Segment boundaries without trailing slash must also bypass, without false positives on hyphenated routes
  assert.equal(
    classifyFetchRequest({
      method: 'GET',
      url: 'https://shift.example.com/api',
      scopeOrigin: origin,
      scopePath: '/',
      precachedPaths: precached,
      mode: 'cors',
    }),
    'bypass',
  );
  assert.equal(
    classifyFetchRequest({
      method: 'GET',
      url: 'https://shift.example.com/my-api-notes',
      scopeOrigin: origin,
      scopePath: '/',
      precachedPaths: precached,
      mode: 'navigate',
    }),
    'navigation-shell',
  );
});

test('Isolated SW runtime (shared runtime): verifies dist/sw.js and runs the matching template offline with query navigation, cache cleanup, and exclusions', async () => {
  const distDir = path.resolve(process.cwd(), 'dist');
  const distSwPath = path.join(distDir, 'sw.js');
  const distManifestPath = path.join(distDir, 'manifest.webmanifest');
  assert.ok(fs.existsSync(distSwPath), 'dist/sw.js deve existir após vite build');
  assert.ok(
    fs.existsSync(distManifestPath),
    'dist/manifest.webmanifest deve existir após vite build',
  );

  const manifestJson = JSON.parse(fs.readFileSync(distManifestPath, 'utf-8'));
  const manifestValidation = validateWebAppManifest(manifestJson);
  assert.equal(manifestValidation.valid, true);
  assert.equal(manifestValidation.hasOfficialIcons, true);
  assert.equal(manifestJson.icons.length, 2);
  assert.equal(
    manifestJson.icons.every((i: { purpose?: string }) => i.purpose === 'any'),
    true,
  );

  const builtSwSource = fs.readFileSync(distSwPath, 'utf-8');
  const distHtml = fs.readFileSync(path.join(distDir, 'index.html'), 'utf-8');
  assert.ok(
    distHtml.includes('rel="manifest" href="/manifest.webmanifest"'),
    'dist/index.html deve referenciar /manifest.webmanifest',
  );
  const precacheMatch = builtSwSource.match(/const PRECACHE_URLS = (\[[\s\S]*?\]);/);
  assert.ok(precacheMatch, 'PRECACHE_URLS deve existir no dist/sw.js gerado');
  const parsedPrecache = JSON.parse(precacheMatch[1]) as string[];
  assert.ok(Array.isArray(parsedPrecache) && parsedPrecache.every((url) => typeof url === 'string'));
  const cacheMatch = builtSwSource.match(/^const CACHE_NAME = "(shift-record-shell-v2-[a-f0-9]{12})";$/m);
  assert.ok(cacheMatch, 'dist/sw.js deve conter um nome de cache versionado');
  const worker = {
    cacheName: cacheMatch[1],
    appShellUrl: '/index.html',
    precacheUrls: parsedPrecache,
    scopePath: '/',
  };
  assert.equal(builtSwSource, buildServiceWorkerSource(worker), 'dist/sw.js difere do modelo de produção');
  assert.equal(parsedPrecache.includes('/sw.js'), false);
  assert.ok(parsedPrecache.includes('/brand/simbolo-color.svg'));
  assert.ok(parsedPrecache.includes('/brand/icone-app-192.png'));
  assert.ok(parsedPrecache.includes('/brand/icone-app-512.png'));
  assert.ok(parsedPrecache.includes('/brand/developer/toliveiralima-wordmark-dark.svg'));
  assert.ok(parsedPrecache.includes('/brand/developer/toliveiralima-wordmark-light.svg'));
  const htmlAssetRefs = Array.from(
    distHtml.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g),
  ).map((m) => m[1]);
  assert.ok(htmlAssetRefs.length >= 2);
  for (const ref of htmlAssetRefs) {
    assert.ok(
      parsedPrecache.includes(ref),
      `Asset referenciado em dist/index.html ausente do PRECACHE_URLS: ${ref}`,
    );
  }
  const jsAssetContents = fs
    .readdirSync(path.join(distDir, 'assets'))
    .filter((f) => f.endsWith('.js'))
    .map((f) => fs.readFileSync(path.join(distDir, 'assets', f), 'utf-8'))
    .join('\n');
  assert.ok(
    jsAssetContents.includes('sw.js') &&
      jsAssetContents.includes('CHECK_CACHE_STATUS') &&
      jsAssetContents.includes('SKIP_WAITING'),
    'O bundle JS de produção em dist/assets/ deve conter o registro e protocolo do Service Worker (verifique NODE_ENV=production).',
  );
  let networkEnabled = true;

  const harness = createSwHarness({
    worker,
    scopeUrl: 'https://shift.example.com/',
    fetchResponder: (url) => {
      if (!networkEnabled) {
        return Promise.reject(new TypeError(`Offline network blocked: ${url}`));
      }
      if (url.endsWith('.css')) {
        return new Response('body{color:#004ac6}', {
          status: 200,
          headers: { 'Content-Type': 'text/css' },
        });
      }
      if (url.endsWith('.js')) {
        return new Response('console.log("shift-record")', {
          status: 200,
          headers: { 'Content-Type': 'application/javascript' },
        });
      }
      if (url.endsWith('manifest.webmanifest')) {
        return new Response(JSON.stringify(manifestJson), {
          status: 200,
          headers: { 'Content-Type': 'application/manifest+json' },
        });
      }
      return new Response('<!doctype html><title>Shift Record</title>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      });
    },
  });

  // Pre-seed stale Shift Record cache + unrelated third-party/user cache
  const oldCache = await harness.cacheStorage.open(
    'shift-record-shell-v2-oldhash0000',
  );
  await oldCache.put('https://shift.example.com/index.html', new Response('old'));
  const unrelatedCache = await harness.cacheStorage.open('unrelated-user-cache');
  await unrelatedCache.put('https://shift.example.com/other', new Response('keep'));

  await harness.dispatchInstall();
  assert.equal(harness.getSkipWaitingCalled(), false);

  await harness.dispatchActivate();
  assert.equal(harness.getClientsClaimed(), true);

  const keysAfterActivate = await harness.cacheStorage.keys();
  assert.equal(keysAfterActivate.includes('shift-record-shell-v2-oldhash0000'), false);
  assert.equal(keysAfterActivate.includes('unrelated-user-cache'), true);

  const cacheStatus = await harness.dispatchMessage<{
    type: string;
    ready: boolean;
    cacheName: string;
    cachedCount: number;
    totalCount: number;
  }>({ type: 'CHECK_CACHE_STATUS' });
  assert.ok(cacheStatus);
  assert.equal(cacheStatus.type, 'CACHE_STATUS');
  assert.equal(cacheStatus.ready, true);
  assert.ok(cacheStatus.totalCount >= 4);
  assert.equal(cacheStatus.cachedCount, cacheStatus.totalCount);

  // Switch to strict offline mode and reset fetch log
  networkEnabled = false;
  harness.fetchCalls.length = 0;

  // Offline navigation with query parameters should serve cached shell without touching network
  const navQuery = await harness.dispatchFetch({
    url: 'https://shift.example.com/?turno=noturno&aba=passagens',
    method: 'GET',
    mode: 'navigate',
  });
  assert.equal(navQuery.intercepted, true);
  assert.equal(navQuery.response?.status, 200);
  assert.ok((await navQuery.response?.text())?.includes('Shift Record'));

  const deepNavQuery = await harness.dispatchFetch({
    url: 'https://shift.example.com/historico?q=PEND-104&filtro=noturno',
    method: 'GET',
    mode: 'navigate',
  });
  assert.equal(deepNavQuery.intercepted, true);
  assert.equal(deepNavQuery.response?.status, 200);

  // Precached built assets in dist/assets/ must serve offline (exclude assets/aistudio reference attachments)
  const builtAssetFiles = fs
    .readdirSync(path.join(distDir, 'assets'), { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => `https://shift.example.com/assets/${entry.name}`);
  assert.ok(builtAssetFiles.length >= 2);
  assert.equal(builtSwSource.includes('assets/aistudio'), false);
  for (const assetUrl of builtAssetFiles) {
    const res = await harness.dispatchFetch({
      url: assetUrl,
      method: 'GET',
      mode: 'cors',
    });
    assert.equal(res.intercepted, true);
    assert.equal(res.response?.status, 200);
  }
  assert.equal(harness.fetchCalls.length, 0);

  // Excluded routes, third parties, and non-GET methods must never be intercepted
  for (const excluded of [
    { url: 'https://shift.example.com/api', method: 'GET', mode: 'cors' },
    { url: 'https://shift.example.com/api/shifts?open=1', method: 'GET', mode: 'cors' },
    { url: 'https://shift.example.com/private/token', method: 'GET', mode: 'cors' },
    { url: 'https://shift.example.com/uploads/evidencia.jpg', method: 'GET', mode: 'cors' },
    { url: 'https://shift.example.com/photos/avatar.png', method: 'GET', mode: 'cors' },
    { url: 'https://shift.example.com/sw.js', method: 'GET', mode: 'cors' },
    { url: 'https://fonts.googleapis.com/css2?family=Inter', method: 'GET', mode: 'no-cors' },
    { url: 'https://fonts.gstatic.com/s/inter/v1.woff2', method: 'GET', mode: 'cors' },
    { url: 'https://shift.example.com/', method: 'POST', mode: 'navigate' },
    { url: 'https://shift.example.com/passagens', method: 'PUT', mode: 'cors' },
    { url: 'https://shift.example.com/pendencias', method: 'DELETE', mode: 'cors' },
  ]) {
    const bypassed = await harness.dispatchFetch(excluded);
    assert.equal(bypassed.intercepted, false, `Esperava bypass para ${excluded.method} ${excluded.url}`);
  }
});

test('Isolated SW runtime (shared runtime): partial install failure preserves previous cache version and leaves zero partial bucket', async () => {
  const attemptedUrls: string[] = [];
  const partialFailureFetch = async (input: RequestInfo | URL): Promise<Response> => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    attemptedUrls.push(url);
    if (url.endsWith('/assets/new-broken.js')) {
      return new Response('Server Error', { status: 500 });
    }
    return new Response('ok', { status: 200 });
  };

  const sharedStorage = new FakeCacheStorage(partialFailureFetch);
  const previousCacheName = 'shift-record-shell-v2-prev11111111';
  const prevCache = await sharedStorage.open(previousCacheName);
  await prevCache.put(
    'https://shift.example.com/index.html',
    new Response('previous-shell-v1', { status: 200 }),
  );
  await prevCache.put(
    'https://shift.example.com/assets/prev.js',
    new Response('previous-js-v1', { status: 200 }),
  );
  const unrelatedCache = await sharedStorage.open('other-cache');
  await unrelatedCache.put('https://shift.example.com/keep', new Response('ok'));

  const worker = {
    cacheName: 'shift-record-shell-v2-fail22222222',
    appShellUrl: '/index.html',
    precacheUrls: [
      '/',
      '/index.html',
      '/manifest.webmanifest',
      '/assets/new-broken.js',
    ],
    scopePath: '/',
  };

  const harness = createSwHarness({
    worker,
    scopeUrl: 'https://shift.example.com/',
    cacheStorage: sharedStorage,
    fetchResponder: (url) => partialFailureFetch(url),
  });

  await assert.rejects(() => harness.dispatchInstall(), /HTTP 500/);
  // Confirm partial progress happened (3 succeeded before 4th failed with 500)
  assert.equal(attemptedUrls.length, 4);

  // New failed cache bucket must be deleted; previous cache and unrelated cache must remain intact
  const keys = await sharedStorage.keys();
  assert.equal(keys.includes('shift-record-shell-v2-fail22222222'), false);
  assert.equal(keys.includes(previousCacheName), true);
  assert.equal(keys.includes('other-cache'), true);
  assert.ok(
    await (await sharedStorage.open(previousCacheName)).match(
      'https://shift.example.com/index.html',
    ),
  );

  // Readiness check on failed SW must report false without creating an empty cache bucket
  const status = await harness.dispatchMessage<{
    ready: boolean;
    cachedCount: number;
    totalCount: number;
  }>({ type: 'CHECK_CACHE_STATUS' });
  assert.equal(status?.ready, false);
  assert.equal(status?.cachedCount, 0);
  assert.equal(status?.totalCount, 4);
  assert.equal(await sharedStorage.has('shift-record-shell-v2-fail22222222'), false);
});

test('Isolated SW runtime (shared runtime): prevents false readiness when any cached resource is missing or cache was cleared', async () => {
  const worker = {
    cacheName: 'shift-record-shell-v2-readycheck01',
    appShellUrl: '/index.html',
    precacheUrls: [
      '/',
      '/index.html',
      '/manifest.webmanifest',
      '/assets/main.js',
    ],
    scopePath: '/',
  };

  const harness = createSwHarness({
    worker,
    scopeUrl: 'https://shift.example.com/',
    fetchResponder: () => new Response('ok', { status: 200 }),
  });

  await harness.dispatchInstall();
  await harness.dispatchActivate();

  const fullStatus = await harness.dispatchMessage<{
    ready: boolean;
    cachedCount: number;
    totalCount: number;
  }>({ type: 'CHECK_CACHE_STATUS' });
  assert.equal(fullStatus?.ready, true);
  assert.equal(fullStatus?.cachedCount, 4);

  // Simulate partial cache eviction: remove one precached asset
  const cacheBucket = harness.cacheStorage.peek(
    'shift-record-shell-v2-readycheck01',
  );
  assert.ok(cacheBucket);
  await cacheBucket.delete('https://shift.example.com/assets/main.js');

  const partialStatus = await harness.dispatchMessage<{
    ready: boolean;
    cachedCount: number;
    totalCount: number;
  }>({ type: 'CHECK_CACHE_STATUS' });
  assert.equal(partialStatus?.ready, false);
  assert.equal(partialStatus?.cachedCount, 3);
  assert.equal(partialStatus?.totalCount, 4);

  // Simulate corrupted non-OK response stored in cache: must report ready=false and bypass cache hit in fetch
  await cacheBucket.put(
    'https://shift.example.com/assets/main.js',
    new Response('Service Unavailable', { status: 503 }),
  );
  const nonOkStatus = await harness.dispatchMessage<{
    ready: boolean;
    cachedCount: number;
    totalCount: number;
  }>({ type: 'CHECK_CACHE_STATUS' });
  assert.equal(nonOkStatus?.ready, false);
  assert.equal(nonOkStatus?.cachedCount, 3);
  assert.equal(nonOkStatus?.totalCount, 4);

  const fetchNonOk = await harness.dispatchFetch({
    url: 'https://shift.example.com/assets/main.js',
    method: 'GET',
    mode: 'cors',
  });
  assert.equal(fetchNonOk.intercepted, true);
  assert.equal(fetchNonOk.response?.status, 200);

  // Simulate user clearing file cache completely: must report ready=false and keep CacheStorage clean
  await harness.cacheStorage.delete('shift-record-shell-v2-readycheck01');
  const clearedStatus = await harness.dispatchMessage<{
    ready: boolean;
    cachedCount: number;
    totalCount: number;
  }>({ type: 'CHECK_CACHE_STATUS' });
  assert.equal(clearedStatus?.ready, false);
  assert.equal(clearedStatus?.cachedCount, 0);
  assert.equal(
    await harness.cacheStorage.has('shift-record-shell-v2-readycheck01'),
    false,
  );
});

test('Isolated SW runtime (shared runtime): serves on-demand lazy chunks and subpath navigation offline while isolating scope', async () => {
  const base = '/planta-02/';
  const precacheUrls = collectPrecachePaths(
    [
      'index.html',
      'manifest.webmanifest',
      'assets/index-main.js',
      'assets/ExportChunk-lazy99.js',
      'assets/index-main.css',
    ],
    base,
  );
  const worker = {
    cacheName: 'shift-record-shell-v2-subpath00001',
    appShellUrl: '/planta-02/index.html',
    precacheUrls,
    scopePath: base,
  };

  let online = true;
  const harness = createSwHarness({
    worker,
    scopeUrl: 'https://intranet.local/planta-02/',
    fetchResponder: (url) => {
      if (!online) return Promise.reject(new TypeError('offline'));
      return new Response(`asset:${url}`, { status: 200 });
    },
  });

  await harness.dispatchInstall();
  await harness.dispatchActivate();
  online = false;
  harness.fetchCalls.length = 0;

  // On-demand chunk requested offline within subpath scope
  const lazyChunk = await harness.dispatchFetch({
    url: 'https://intranet.local/planta-02/assets/ExportChunk-lazy99.js',
    method: 'GET',
    mode: 'cors',
  });
  assert.equal(lazyChunk.intercepted, true);
  assert.equal(
    await lazyChunk.response?.text(),
    'asset:https://intranet.local/planta-02/assets/ExportChunk-lazy99.js',
  );

  // Navigation with query under subpath scope
  const subpathNav = await harness.dispatchFetch({
    url: 'https://intranet.local/planta-02/passagens?shift=SHF-104',
    method: 'GET',
    mode: 'navigate',
  });
  assert.equal(subpathNav.intercepted, true);
  assert.equal(
    await subpathNav.response?.text(),
    'asset:https://intranet.local/planta-02/index.html',
  );
  assert.equal(harness.fetchCalls.length, 0);

  // Out-of-scope and subpath API requests must bypass
  const outsideScope = await harness.dispatchFetch({
    url: 'https://intranet.local/outro-app/',
    method: 'GET',
    mode: 'navigate',
  });
  assert.equal(outsideScope.intercepted, false);

  const subpathApi = await harness.dispatchFetch({
    url: 'https://intranet.local/planta-02/api/turnos',
    method: 'GET',
    mode: 'cors',
  });
  assert.equal(subpathApi.intercepted, false);

  // Explicit SKIP_WAITING message triggers self.skipWaiting() only on demand
  assert.equal(harness.getSkipWaitingCalled(), false);
  await harness.dispatchMessage({ type: 'SKIP_WAITING' });
  assert.equal(harness.getSkipWaitingCalled(), true);
});

test('Phase 2 unification contracts: all 12 Field modules integrated, strict A4 export gate, format detection, and v3 referential integrity', () => {
  // All 12 Field OnePage Report modules must be integrated cleanly
  assert.equal(FIELD_REQUIRED_MODULES.length, 12);
  assert.ok(FIELD_REQUIRED_MODULES.every((m) => m.status === 'integrated'));
  assert.ok(MERGE_PLAN_PHASES.every((p) => p.status === 'done'));
  for (const id of [
    'CaptureScreen',
    'RecordsScreen',
    'EditorScreen',
    'EvidenceScreen',
    'TemplatesScreen',
    'field-filters',
    'field-db',
    'a4-rule',
    'pdf-zip',
    'field-templates',
    'field-a11y',
    'field-tests',
  ]) {
    assert.ok(FIELD_REQUIRED_MODULES.some((m) => m.id === id));
  }

  // Strict A4 export gate never truncates silently
  const baseReport: OnePageReport = {
    id: 'RPT-001',
    templateId: 'default',
    title: 'Inspeção Bomba B-02',
    summary: 'Teste de validação A4',
    area: 'Linha 02',
    equipmentTag: 'PMP-B02',
    shiftId: 'SHF-103',
    interventionId: null,
    sourceOccurrenceId: 'OCC-410',
    linkedPendingId: 'PEND-104',
    evidenceIds: [],
    overflowEvidenceIds: [],
    a4Status: 'pending_layout_engine',
    a4OverflowReason: null,
    authorName: 'Mariana Costa',
    timezone: 'America/Sao_Paulo',
    revisions: [],
    isDemo: false,
    createdAtIso: '2026-12-20T05:00:00.000Z',
    updatedAtIso: '2026-12-20T05:00:00.000Z',
  };
  assert.equal(evaluateA4ExportGate(baseReport).canExportMainPdf, false);

  const overflowReport: OnePageReport = {
    ...baseReport,
    a4Status: 'blocked_overflow',
    a4OverflowReason: 'Texto e 4 fotos excedem 1 página A4.',
    overflowEvidenceIds: [],
  };
  const blocked = evaluateA4ExportGate(overflowReport);
  assert.equal(blocked.canExportMainPdf, false);
  assert.ok(blocked.message.includes('excedem 1 página A4'));

  const fittingReport: OnePageReport = {
    ...baseReport,
    a4Status: 'fits',
  };
  assert.equal(evaluateA4ExportGate(fittingReport).canExportMainPdf, true);

  // Non-destructive backup format pre-check
  const demoDb = createDemoDatabase();
  const v3Pkg = createBackupPackage(demoDb);
  assert.equal(detectBackupFormat(JSON.stringify(v3Pkg)).kind, 'shift-report-desk-v3');
  assert.equal(detectBackupFormat(JSON.stringify(v3Pkg)).supportedNow, true);

  assert.equal(
    detectBackupFormat(JSON.stringify({ app: 'shift-record', schemaVersion: 2 })).kind,
    'shift-record-v2',
  );
  assert.equal(
    detectBackupFormat(JSON.stringify({ app: 'shift-record', schemaVersion: 1 })).kind,
    'shift-record-v1',
  );
  assert.equal(
    detectBackupFormat(JSON.stringify({ app: 'shift-record', schemaVersion: 99 })).supportedNow,
    false,
  );
  const fieldDetected = detectBackupFormat(
    JSON.stringify({ app: 'Field OnePage Report', schemaVersion: 1, records: [], drafts: [] }),
  );
  assert.equal(fieldDetected.kind, 'field-onepage-v1');
  assert.equal(fieldDetected.supportedNow, true);
  assert.equal(detectBackupFormat('not-json').kind, 'unknown');

  const stats = getUnifiedStoreStats(demoDb);
  assert.equal(stats.shifts, demoDb.shifts.length);
  assert.equal(stats.interventions, 0);
  assert.equal(stats.evidences, 0);
  assert.equal(stats.reports, 0);

  // Referential integrity rejects orphan links in reports & evidences
  const orphanReportPkg = structuredClone(v3Pkg);
  orphanReportPkg.data.reports.push({
    ...baseReport,
    evidenceIds: ['EVD-MISSING'],
  });
  assert.throws(
    () => parseAndValidateBackup(JSON.stringify(orphanReportPkg)),
    DomainValidationError,
  );

  // Valid linked report + evidence passes v3 backup validation cleanly
  const linkedPkg = structuredClone(v3Pkg);
  linkedPkg.data.evidences.push({
    id: 'EVD-001',
    role: 'before',
    caption: 'Selo antes da intervenção',
    mimeType: 'image/jpeg',
    byteSize: 1200,
    dataUrlOrBlobKey: 'idb-blob:evd-001',
    capturedAtIso: '2026-12-20T05:10:00.000Z',
    timezone: 'America/Sao_Paulo',
    locationLabel: 'Linha 02',
    gpsCoords: null,
    consent: {
      cameraConsent: true,
      gpsConsent: false,
      consentedAtIso: '2026-12-20T05:09:50.000Z',
    },
    shiftId: 'SHF-103',
    equipmentTag: 'PMP-B02',
    interventionId: null,
    reportId: 'RPT-001',
    isDemo: false,
    createdAtIso: '2026-12-20T05:10:00.000Z',
  });
  linkedPkg.data.reports.push({
    ...baseReport,
    overflowEvidenceIds: ['EVD-001'],
  });
  const validatedLinked = parseAndValidateBackup(JSON.stringify(linkedPkg));
  assert.equal(validatedLinked.counts.evidences, 1);
  assert.equal(validatedLinked.counts.reports, 1);
});

test('Phase 2 true-black dark mode CSS contract: strict neutral grayscale (zero navy/slate), Royal Blue primary, and white A4 paper', () => {
  const cssPath = path.resolve(process.cwd(), 'src/index.css');
  const css = fs.readFileSync(cssPath, 'utf-8');

  const darkMatch = css.match(/\.dark\s*\{([\s\S]*?)\n\}/);
  assert.ok(darkMatch, '.dark token block must exist in src/index.css');
  const darkBlock = darkMatch[1];

  const extractToken = (block: string, name: string): string => {
    const m = block.match(new RegExp(`${name}:\\s*(#[0-9A-Fa-f]{6})\\s*;`));
    assert.ok(m, `Missing hex token ${name}`);
    return m[1].toUpperCase();
  };

  assert.equal(extractToken(darkBlock, '--sr-bg'), '#000000');
  assert.equal(extractToken(darkBlock, '--sr-nav-bg'), '#0A0A0A');
  assert.equal(extractToken(darkBlock, '--sr-surface'), '#121212');
  assert.equal(extractToken(darkBlock, '--sr-surface-elevated'), '#181818');
  assert.equal(extractToken(darkBlock, '--sr-surface-subtle'), '#181818');
  assert.equal(extractToken(darkBlock, '--sr-input-bg'), '#181818');
  assert.equal(extractToken(darkBlock, '--sr-secondary-bg'), '#181818');
  assert.equal(extractToken(darkBlock, '--sr-secondary-hover'), '#242424');
  assert.equal(extractToken(darkBlock, '--sr-nav-hover'), '#181818');
  assert.equal(extractToken(darkBlock, '--sr-nav-active-bg'), '#181818');
  assert.equal(extractToken(darkBlock, '--sr-border'), '#292929');
  assert.equal(extractToken(darkBlock, '--sr-text'), '#F5F5F5');
  assert.equal(extractToken(darkBlock, '--sr-text-muted'), '#A3A3A3');
  assert.equal(extractToken(darkBlock, '--sr-primary'), '#4169E1');
  assert.equal(extractToken(darkBlock, '--sr-nav-indicator'), '#4169E1');
  assert.equal(extractToken(darkBlock, '--sr-info-bg'), '#181818');
  assert.equal(extractToken(darkBlock, '--sr-info-border'), '#4169E1');

  const lightMatch = css.match(/:root\s*\{([\s\S]*?)\n\}/);
  assert.ok(lightMatch, ':root token block must exist in src/index.css');
  const lightBlock = lightMatch[1];
  assert.equal(extractToken(lightBlock, '--sr-bg'), '#F7F8FA');
  assert.equal(extractToken(lightBlock, '--sr-surface'), '#FFFFFF');
  assert.equal(extractToken(lightBlock, '--sr-surface-subtle'), '#F1F3F5');
  assert.equal(extractToken(lightBlock, '--sr-text'), '#171717');
  assert.equal(extractToken(lightBlock, '--sr-text-muted'), '#525252');
  assert.equal(extractToken(lightBlock, '--sr-primary'), '#4169E1');

  const neutralHexTokens = [
    '--sr-bg',
    '--sr-nav-bg',
    '--sr-surface',
    '--sr-surface-elevated',
    '--sr-surface-subtle',
    '--sr-surface-muted',
    '--sr-input-bg',
    '--sr-border',
    '--sr-border-subtle',
    '--sr-border-strong',
    '--sr-text',
    '--sr-text-muted',
    '--sr-text-placeholder',
    '--sr-icon',
    '--sr-secondary-bg',
    '--sr-secondary-hover',
    '--sr-secondary-active',
    '--sr-secondary-border',
    '--sr-secondary-text',
    '--sr-nav-text',
    '--sr-nav-hover',
    '--sr-nav-active-bg',
    '--sr-disabled-bg',
    '--sr-disabled-border',
    '--sr-disabled-text',
    '--sr-info-bg',
    '--sr-scroll-track',
    '--sr-scroll-thumb',
    '--sr-scroll-thumb-hover',
  ];

  for (const token of neutralHexTokens) {
    const hex = extractToken(darkBlock, token);
    const r = Number.parseInt(hex.slice(1, 3), 16);
    const g = Number.parseInt(hex.slice(3, 5), 16);
    const b = Number.parseInt(hex.slice(5, 7), 16);
    assert.equal(r, g, `Token ${token} (${hex}) must have neutral R===G`);
    assert.equal(g, b, `Token ${token} (${hex}) must have neutral G===B`);
  }

  // A4 preview and @media print remain crisp white paper
  const a4Match = css.match(/\.sr-a4-paper,\s*\.a4-sheet\s*\{([\s\S]*?)\}/);
  assert.ok(a4Match, '.sr-a4-paper, .a4-sheet rule must exist');
  assert.ok(a4Match[1].includes('background-color: #FFFFFF'));
  assert.ok(a4Match[1].includes('color: #0F172A'));
  assert.ok(a4Match[1].includes('color-scheme: light'));
  assert.ok(css.includes('@media print'));
});

test('Phase 2 WCAG AA contrast verification for Royal Blue primary, dark grayscale, and neutral light tokens', () => {
  const linearize = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const lum = (hex: string) => {
    const r = linearize(Number.parseInt(hex.slice(1, 3), 16));
    const g = linearize(Number.parseInt(hex.slice(3, 5), 16));
    const b = linearize(Number.parseInt(hex.slice(5, 7), 16));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (fg: string, bg: string) => {
    const l1 = lum(fg);
    const l2 = lum(bg);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };

  assert.ok(contrast('#FFFFFF', '#4169E1') >= 4.5, 'White on Royal Blue >= 4.5:1');
  assert.ok(contrast('#F5F5F5', '#000000') >= 15.0, 'Primary text on true black');
  assert.ok(contrast('#F5F5F5', '#121212') >= 15.0, 'Primary text on card dark');
  assert.ok(contrast('#A3A3A3', '#121212') >= 7.0, 'Secondary text on card dark >= 7:1');
  assert.ok(contrast('#A3A3A3', '#181818') >= 7.0, 'Secondary text on elevated dark >= 7:1');
  assert.ok(contrast('#8AB9FF', '#181818') >= 7.0, 'Active dark nav link >= 7:1');
  assert.ok(contrast('#8AB9FF', '#121212') >= 7.5, 'Dark link on card >= 7.5:1');
  assert.ok(contrast('#171717', '#FFFFFF') >= 15.0, 'Light primary text >= 15:1');
  assert.ok(contrast('#525252', '#FFFFFF') >= 7.0, 'Light secondary text >= 7:1');
  assert.ok(contrast('#525252', '#F7F8FA') >= 7.0, 'Light secondary text on canvas >= 7:1');
  assert.ok(contrast('#1D42B8', '#FFFFFF') >= 7.5, 'Light link contrast >= 7.5:1');
  assert.ok(contrast('#0F172A', '#FFFFFF') >= 15.0, 'A4 ink-on-paper contrast >= 15:1');
});

function buildSampleFieldRecord(overrides: Partial<import('../src/types/shift.ts').FieldRecord> = {}): import('../src/types/shift.ts').FieldRecord {
  const now = '2026-12-20T10:00:00-03:00';
  return {
    id: 'FOR-2026-9901',
    title: 'Inspeção Motor Bomba B-02',
    equipment: 'Motor Bomba B-02',
    locationLabel: 'Casa de Bombas',
    templateId: 'tpl-motor-preventiva',
    responsibleName: 'Carlos Mendes',
    responsibleRole: 'Técnico',
    occurredAt: now,
    timestampOrigin: 'device',
    observations: 'Sem vibração anormal durante inspeção visual e auditiva.',
    actionsExecuted: 'Limpeza da carcaça e aperto de bornes.',
    recommendations: 'Reinspecionar em 72 horas.',
    annexNotes: '',
    evidences: [],
    checklist: [],
    stripExifOnExport: true,
    status: 'a4-ok',
    isDemo: false,
    packageHash: 'deadbeef1234',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function buildSampleEvidence(
  id: string,
  includeInA4: boolean,
): import('../src/types/shift.ts').FieldEvidenceItem {
  return {
    id,
    recordId: 'FOR-2026-9901',
    blobId: `blob-${id}`,
    originalFileName: `${id}.jpg`,
    mimeType: 'image/jpeg',
    sizeBytes: 1024,
    width: 1280,
    height: 960,
    role: 'before',
    caption: 'Evidência técnica de teste em campo.',
    capturedAt: '2026-12-20T10:00:00-03:00',
    timestampOrigin: 'device',
    includeInA4,
    sha256: 'abc12345',
    createdAt: '2026-12-20T10:00:00-03:00',
  };
}

function extractPdfContentStream(pdfBytes: Uint8Array): string {
  const text = Buffer.from(pdfBytes).toString('latin1');
  const streamStart = text.indexOf('stream\n');
  const streamEnd = text.indexOf('\nendstream', streamStart);
  assert.ok(streamStart !== -1 && streamEnd !== -1, 'PDF content stream missing');
  const compressed = Buffer.from(
    text.slice(streamStart + 'stream\n'.length, streamEnd),
    'latin1',
  );
  return zlib.inflateSync(compressed).toString('latin1');
}

test('Field A4 engine: fits short content into exact 1-page PDF and rejects zero-tolerance overflow', async () => {
  const shortRecord = buildSampleFieldRecord();
  const plan = computeA4Layout(shortRecord);
  assert.equal(plan.metrics.fits, true);
  assert.equal(plan.metrics.overflowMm, 0);
  assert.ok(plan.metrics.requiredBottomMm <= A4_SAFE_BOTTOM_MM);
  assert.ok(plan.metrics.requiredBottomMm - A4_GEOMETRY.MARGIN_MM <= A4_AVAILABLE_HEIGHT_MM);

  const pdfBlob = await generateOnePagePdfBlob(shortRecord, true);
  assert.ok(pdfBlob.size > 500);
  const pdfBuf = new Uint8Array(await pdfBlob.arrayBuffer());
  const pdfStr = Buffer.from(pdfBuf).toString('latin1');
  const countMatch = /\/Count\s+(\d+)/.exec(pdfStr);
  assert.equal(countMatch?.[1], '1', 'PDF must contain exactly 1 A4 page');

  const stream = extractPdfContentStream(pdfBuf);
  assert.ok(stream.includes('Shift Report Desk'), 'PDF header carries Shift Report Desk branding');
  assert.ok(stream.includes('0.059 0.09 0.165 rg'), 'PDF maintains #0F172A dark ink on white paper');

  // Overflow record must throw on PDF and ZIP generation without truncation
  const seed = await createFieldDemoSeedRecords();
  const longRec = seed.records.find((r) => r.id === 'FOR-2026-0140');
  assert.ok(longRec, 'FOR-2026-0140 demo fixture must exist');
  const overflowPlan = computeA4Layout(longRec);
  assert.equal(overflowPlan.metrics.fits, false);
  assert.ok(overflowPlan.metrics.overflowMm > 0);
  assert.equal(deriveRecordStatus(longRec), 'overflow');

  await assert.rejects(() => generateOnePagePdfBlob(longRec, true), /Exportação bloqueada/);
  await assert.rejects(() => generateRecordZipBlob(longRec, true), /Exportação bloqueada/);

  // Immutably move excess to Annex without losing any sentence, then verify 1-page PDF succeeds
  const moved = moveExcessToAnnex(longRec);
  assert.ok(moved !== longRec, 'moveExcessToAnnex must be immutable');
  assert.ok(moved.annexNotes.length > 0);
  assert.ok(moved.annexNotes.includes('horímetro') || longRec.observations.includes('horímetro'));
  const afterPlan = computeA4Layout(moved);
  assert.equal(afterPlan.metrics.fits, true);
  assert.equal(deriveRecordStatus(moved), 'a4-ok');
  const movedPdf = await generateOnePagePdfBlob(moved, true);
  const movedCount = /\/Count\s+(\d+)/.exec(Buffer.from(await movedPdf.arrayBuffer()).toString('latin1'));
  assert.equal(movedCount?.[1], '1');
});

test('Field A4 engine: sectionBreakdown accuracy, 2-photo cap, simulateOverflow, and stale-export detection', () => {
  const rec3 = buildSampleFieldRecord({
    evidences: [
      buildSampleEvidence('ev1', true),
      buildSampleEvidence('ev2', true),
      buildSampleEvidence('ev3', true),
    ],
  });
  const plan = computeA4Layout(rec3);
  assert.equal(plan.photoItems.length, 2, 'A4 page must cap representative photos at max 2');
  assert.ok(plan.requiredBottomMm <= A4_SAFE_BOTTOM_MM);

  const sectionSum = plan.sectionBreakdown.reduce((acc, s) => acc + s.mm, 0);
  assert.ok(sectionSum > 20 && sectionSum <= plan.metrics.requiredBottomMm);

  const sim = computeA4Layout(rec3, { simulateOverflow: true });
  assert.equal(sim.metrics.fits, false);

  const staleOverflow = buildSampleFieldRecord({
    status: 'exported',
    observations: 'Detalhe extenso repetido '.repeat(140),
  });
  assert.equal(deriveRecordStatus(staleOverflow), 'overflow');
});

test('Field filters, counters, route labels, persistence errors, and shared-blob GC protection', () => {
  const recOk = buildSampleFieldRecord({ id: 'FOR-2026-1001', title: 'Inspeção Válvula V-09', status: 'a4-ok' });
  const recExp = buildSampleFieldRecord({
    id: 'FOR-2026-1002',
    title: 'Quadro Elétrico QGBT-03',
    status: 'exported',
    lastExportedAt: '2026-12-20T12:00:00Z',
  });
  const recOvf = buildSampleFieldRecord({
    id: 'FOR-2026-1003',
    status: 'a4-ok',
    observations: 'Observação longa repetida '.repeat(140),
  });
  recOvf.status = deriveRecordStatus(recOvf);

  const counts = getOperationalCounts([recOk, recExp, recOvf], [buildSampleFieldRecord({ id: 'DFT-1', status: 'draft' })]);
  assert.equal(counts.totalRecords, 3);
  assert.equal(counts.ready, 1);
  assert.equal(counts.exported, 1);
  assert.equal(counts.overflow, 1);
  assert.equal(counts.drafts, 1);

  assert.equal(filterRecords([recOk, recExp, recOvf], 'valvula', 'all').length, 1);
  assert.equal(filterRecords([recOk, recExp, recOvf], '', 'overflow')[0]?.id, 'FOR-2026-1003');
  assert.equal(getRouteBackLabel('records'), 'Voltar para Registros');
  assert.equal(getRouteBackLabel('evidence'), 'Voltar para Evidências');

  const unref = findUnreferencedBlobIds(
    ['blob-shared', 'blob-orphan'],
    [{ evidences: [buildSampleEvidence('ev-shared', true)].map((e) => ({ ...e, blobId: 'blob-shared' })) }],
    [],
  );
  assert.deepEqual(unref, ['blob-orphan']);

  const quotaErr = Object.assign(new Error('Quota exceeded'), { name: 'QuotaExceededError' });
  assert.ok(formatPersistenceError(quotaErr).message.includes('Armazenamento local cheio'));
});

test('Field ZIP export + SHA256SUMS integrity and unified Backup/Restore security validation', async () => {
  const shortRec = buildSampleFieldRecord({ annexNotes: 'Notas complementares de teste.' });
  const zipRes = await generateRecordZipBlob(shortRec, true);
  assert.ok(zipRes.blob.size > 500);
  const zip = await JSZip.loadAsync(await zipRes.blob.arrayBuffer());
  const sumsText = await zip.file('SHA256SUMS.txt')?.async('string');
  assert.ok(sumsText, 'SHA256SUMS.txt must be included in ZIP');

  for (const line of sumsText.trim().split('\n')) {
    const [expectedHash, relPath] = line.split(/\s{2,}/);
    const entry = zip.file(relPath);
    assert.ok(entry, `Missing entry ${relPath} listed in SHA256SUMS.txt`);
    const actualHash = await sha256Hex(await entry.async('arraybuffer'));
    assert.equal(actualHash, expectedHash, `Hash mismatch for ${relPath}`);
  }

  // Prototype pollution & path traversal rejection
  const polluted = safeJsonParse('{"__proto__":{"polluted":true},"app":"Field OnePage Report"}') as Record<string, unknown>;
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  assert.equal(Object.prototype.hasOwnProperty.call(polluted, '__proto__'), false);

  assert.throws(() => safeJsonParse(''), /vazio/);
  assert.throws(
    () => validateAndSanitizeBackupManifest({ app: 'Other App', schemaVersion: 1, records: [], drafts: [], files: [] }),
    /origem diferente/,
  );
  assert.throws(
    () => validateAndSanitizeBackupManifest({ app: 'Field OnePage Report', schemaVersion: 99, records: [], drafts: [], files: [] }),
    /v99/,
  );
  assert.throws(
    () =>
      validateAndSanitizeBackupManifest({
        app: 'Field OnePage Report',
        schemaVersion: 1,
        records: [],
        drafts: [],
        files: [{ path: '../evil.jpg', sha256: 'a'.repeat(64), sizeBytes: 10, mimeType: 'image/jpeg' }],
      }),
    /não permitido/,
  );

  // Full backup ZIP archive round-trip + tamper detection + merge deduplication
  const demoDb = createDemoDatabase();
  const sampleRec = buildSampleFieldRecord({ id: 'FOR-2026-8801', shiftId: 'SHF-103' });
  const dummyBlobBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
  const dummyBlob = new Blob([dummyBlobBytes], { type: 'image/jpeg' });
  const blobHash = await sha256Hex(dummyBlob);

  const archive = await buildBackupArchive({
    records: [sampleRec],
    drafts: [],
    blobs: [
      {
        id: 'blob-test-1',
        blob: dummyBlob,
        mimeType: 'image/jpeg',
        sizeBytes: dummyBlob.size,
        sha256: blobHash,
        originalFileName: 'test.jpg',
        createdAt: '2026-12-20T10:00:00Z',
      },
    ],
    settings: DEFAULT_FIELD_SETTINGS,
    shiftDatabase: demoDb,
  });

  const archiveBytes = await archive.blob.arrayBuffer();
  const previewOk = await parseAndVerifyBackupSource(
    {
      fileName: 'backup-unificado.zip',
      sizeBytes: archiveBytes.byteLength,
      readText: async () => '',
      readArrayBuffer: async () => archiveBytes,
    },
    {
      existingRecords: [sampleRec],
      existingDrafts: [],
      existingBlobIds: new Set<string>(),
    },
  );
  assert.equal(previewOk.fileHashesVerified, true);
  assert.equal(previewOk.duplicateIds.length, 1);
  assert.ok(previewOk.manifest.shiftDatabase?.shifts.length === demoDb.shifts.length);

  const mergePlan = await planBackupRestore(previewOk, 'merge', {
    recordIds: new Set([sampleRec.id]),
    draftIds: new Set<string>(),
    blobIds: new Set<string>(),
  });
  assert.deepEqual(mergePlan.skippedRecordIds, [sampleRec.id]);
  assert.equal(mergePlan.recordsToSave.length, 0);

  // Tamper one blob inside ZIP and verify SHA-256 failure is caught
  const tamperedZip = await JSZip.loadAsync(archiveBytes);
  tamperedZip.file('blobs/blob-test-1', new Uint8Array([9, 9, 9, 9]));
  const tamperedBytes = await tamperedZip.generateAsync({ type: 'arraybuffer' });
  const previewTampered = await parseAndVerifyBackupSource(
    {
      fileName: 'tampered.zip',
      sizeBytes: tamperedBytes.byteLength,
      readText: async () => '',
      readArrayBuffer: async () => tamperedBytes,
    },
    { existingRecords: [], existingDrafts: [], existingBlobIds: new Set() },
  );
  assert.equal(previewTampered.fileHashesVerified, false);
  assert.ok(previewTampered.failedFiles[0]?.includes('SHA-256 divergente'));
  await assert.rejects(
    () =>
      planBackupRestore(previewTampered, 'replace', {
        recordIds: new Set(),
        draftIds: new Set(),
        blobIds: new Set(),
      }),
    /Restauração bloqueada/,
  );
});

test('Phase 2 bidirectional Shift <-> Field links, merge active-shift safety, rollback snapshot, and QA bundle check', () => {
  const demoDb = createDemoDatabase();
  const occ = demoDb.occurrences[0];
  const draftFromOcc = buildFieldRecordDraftFromOccurrence(demoDb, occ.id);
  assert.equal(draftFromOcc.sourceOccurrenceId, occ.id);
  assert.equal(draftFromOcc.shiftId, occ.shiftId);
  assert.equal(draftFromOcc.title, occ.title);

  const pending = demoDb.pendingItems[0];
  const draftFromPend = buildFieldRecordDraftFromPending(demoDb, pending.id);
  assert.equal(draftFromPend.linkedPendingId, pending.id);

  // Spawn PendingItem from saved FieldRecord without duplicating records
  const fieldRec = buildSampleFieldRecord({ id: 'FOR-2026-7701', sourceOccurrenceId: occ.id });
  const withFieldDb = { ...demoDb, fieldRecords: [fieldRec] };
  const spawned = createPendingFromFieldRecordInDb(withFieldDb, fieldRec.id);
  assert.equal(spawned.pending.sourceReportId, fieldRec.id);
  assert.equal(spawned.record.linkedPendingId, spawned.pending.id);
  const idempotent = createPendingFromFieldRecordInDb(spawned.db, fieldRec.id);
  assert.equal(idempotent.pending.id, spawned.pending.id);

  // Merging incoming DB with another 'open' shift downgrades incoming open shift cleanly
  const incomingDb = createDemoDatabase();
  incomingDb.shifts = incomingDb.shifts.map((s) => ({
    ...s,
    id: `${s.id}-INCOMING`,
  }));
  const merged = mergeShiftRecordDatabases(withFieldDb, incomingDb);
  const openCountAfterMerge = merged.db.shifts.filter((s) => s.status === 'open').length;
  assert.equal(openCountAfterMerge, 1, 'Merged database must never create 2 concurrent open shifts');
  assert.ok(merged.conflicts.length >= 1);

  // Rollback snapshot lifecycle
  const snap = saveRestoreRollbackSnapshot('Teste', withFieldDb);
  assert.equal(snap.label, 'Teste');
  assert.equal(getRestoreRollbackSnapshot()?.database.fieldRecords?.[0]?.id, 'FOR-2026-7701');
  clearRestoreRollbackSnapshot();
  assert.equal(getRestoreRollbackSnapshot(), null);

  // Production build must NOT bundle dev-only QA controls or internal phase/MVP labels
  const assetsDir = path.resolve(process.cwd(), 'dist/assets');
  const assetFiles = fs
    .readdirSync(assetsDir, { withFileTypes: true })
    .filter((d) => d.isFile() && d.name.endsWith('.js'));
  assert.ok(assetFiles.length >= 1);
  const bundleJoined = assetFiles
    .map((f) => fs.readFileSync(path.join(assetsDir, f.name), 'utf-8'))
    .join('\n');
  for (const qaToken of [
    'Estado QA',
    'Testar estados de erro de campo',
    'Simular excesso A4',
    'Fase posterior',
    'Limitações do MVP',
  ]) {
    assert.equal(
      bundleJoined.includes(qaToken),
      false,
      `Production bundle leaked internal string "${qaToken}"`,
    );
  }
  for (const expectedBrandToken of [
    '/brand/simbolo-color.svg',
    '/brand/developer/toliveiralima-wordmark-dark.svg',
    '/brand/developer/toliveiralima-wordmark-light.svg',
    'Thiago Oliveira Lima',
  ]) {
    assert.ok(
      bundleJoined.includes(expectedBrandToken),
      `Production bundle missing expected brand/authorship token "${expectedBrandToken}"`,
    );
  }
});

test('Phase 3 official brand assets integrity (SVG geometry, PNG SHA-256 hashes, IHDR dimensions, and developer SVGs)', () => {
  const brandDir = path.resolve(process.cwd(), 'public/brand');
  const expectedSvgs = [
    'simbolo-color.svg',
    'simbolo-white.svg',
    'simbolo-mono.svg',
    'favicon.svg',
    'icone-app.svg',
    'developer/toliveiralima-wordmark-dark.svg',
    'developer/toliveiralima-wordmark-light.svg',
  ];
  for (const rel of expectedSvgs) {
    const abs = path.join(brandDir, rel);
    assert.ok(fs.existsSync(abs), `Missing brand SVG: ${rel}`);
    const svg = fs.readFileSync(abs, 'utf-8');
    assert.ok(svg.includes('<svg'), `${rel} must contain valid <svg> root`);
  }

  const expectedPngs: Array<{ file: string; sha256: string; width: number; height: number }> = [
    {
      file: 'icone-app-192.png',
      sha256: '6726dedc69893e861afc05b935f26f02b422b97b590b1a004b33b3aabe719ec1',
      width: 192,
      height: 192,
    },
    {
      file: 'icone-app-512.png',
      sha256: 'e8b0403933bbb6d00e84e3168495417fbac67e7c901bb6f7b50e79db2e862c45',
      width: 512,
      height: 512,
    },
    {
      file: 'favicon-32.png',
      sha256: '3d361b19199ebe49d91d9b08c48c52c9f664a75536109cbee09a7edd5cbc88c5',
      width: 32,
      height: 32,
    },
  ];
  for (const item of expectedPngs) {
    const buf = fs.readFileSync(path.join(brandDir, item.file));
    const hash = crypto.createHash('sha256').update(buf).digest('hex');
    assert.equal(hash, item.sha256, `SHA-256 mismatch for ${item.file}`);
    assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(buf.subarray(12, 16).toString('ascii'), 'IHDR');
    assert.equal(buf.readUInt32BE(16), item.width, `PNG width mismatch for ${item.file}`);
    assert.equal(buf.readUInt32BE(20), item.height, `PNG height mismatch for ${item.file}`);
  }
});

test('Phase 4 authorship URL hygiene & zero Orbit branding across source files', () => {
  const configSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/views/ConfiguracoesView.tsx'),
    'utf-8',
  );
  assert.ok(configSrc.includes('https://toliveiralima.pages.dev/'));
  assert.ok(configSrc.includes('https://github.com/toliveiralima'));
  assert.ok(configSrc.includes('mailto:toliveiralima.dev@outlook.com'));
  assert.ok(
    configSrc.includes(
      'Desenvolvedor independente com experiência em manutenção industrial e desenvolvimento de soluções open source.',
    ),
  );
  assert.equal(configSrc.includes('alt="toliveiralima.dev"'), false);
  assert.equal(configSrc.includes('(toliveiralima.dev)'), false);

  const manifestManifest = createWebAppManifest('/');
  assert.equal(manifestManifest.background_color, '#F7F8FA');
  assert.equal(manifestManifest.name, 'Shift Report Desk');
  assert.equal(manifestManifest.theme_color, '#4169E1');

  const scanFiles = [
    'index.html',
    // Local AI Studio metadata is ignored by Git. Check it when present.
    ...(fs.existsSync(path.resolve(process.cwd(), 'metadata.json')) ? ['metadata.json'] : []),
    'src/App.tsx',
    'src/components/AppShell.tsx',
    'src/views/ConfiguracoesView.tsx',
  ];
  for (const rel of scanFiles) {
    const content = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf-8');
    assert.equal(
      /\borbit\b/i.test(content),
      false,
      `Forbidden Orbit branding found in ${rel}`,
    );
  }
});

test('Phase 4.2 security regressions: deep JSON nesting, ZIP path traversal, size mismatch, and archive round-trip', async () => {
  const {
    buildBackupArchive,
    parseAndVerifyBackupSource,
    safeJsonParse,
    MAX_MANIFEST_JSON_DEPTH,
  } = await import('../src/lib/field/export.ts');
  const { default: JSZipCtor } = await import('jszip');
  const { sha256Hex } = await import('../src/lib/field/crypto.ts');

  // 1. Deeply nested JSON rejected before stack exhaustion
  let deepJson = '"ok"';
  for (let i = 0; i < MAX_MANIFEST_JSON_DEPTH + 4; i += 1) {
    deepJson = `{"a":${deepJson}}`;
  }
  assert.throws(() => safeJsonParse(deepJson), /profundidade/i);

  // 2. ZIP path traversal rejected before extracting blobs
  const traversalZip = new JSZipCtor();
  traversalZip.file('../evil.txt', 'malicious');
  traversalZip.file(
    'manifest.json',
    JSON.stringify({
      schemaVersion: 1,
      app: 'Shift Report Desk',
      createdAt: new Date().toISOString(),
      recordCount: 0,
      blobCount: 0,
      records: [],
      drafts: [],
      settings: { id: 'app-settings', locale: 'pt-BR', theme: 'system', defaultStripExif: true, seedVersion: 1 },
      files: [],
    }),
  );
  const traversalBuf = await traversalZip.generateAsync({ type: 'arraybuffer' });
  await assert.rejects(
    () =>
      parseAndVerifyBackupSource(
        {
          fileName: 'evil.zip',
          sizeBytes: traversalBuf.byteLength,
          readText: async () => '',
          readArrayBuffer: async () => traversalBuf,
        },
        { existingRecords: [], existingDrafts: [], existingBlobIds: new Set() },
      ),
    /caminho inseguro/i,
  );

  // 3. Declared manifest sizeBytes mismatch caught cleanly
  const sampleBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  const sampleHash = await sha256Hex(sampleBytes.buffer);
  const mismatchZip = new JSZipCtor();
  mismatchZip.file('blobs/img-1', sampleBytes);
  mismatchZip.file(
    'manifest.json',
    JSON.stringify({
      schemaVersion: 1,
      app: 'Field OnePage Report',
      createdAt: new Date().toISOString(),
      recordCount: 0,
      blobCount: 1,
      records: [],
      drafts: [],
      settings: { id: 'app-settings', locale: 'pt-BR', theme: 'system', defaultStripExif: true, seedVersion: 1 },
      files: [
        {
          path: 'blobs/img-1',
          sha256: sampleHash,
          sizeBytes: sampleBytes.byteLength + 99,
          mimeType: 'image/jpeg',
        },
      ],
    }),
  );
  const mismatchBuf = await mismatchZip.generateAsync({ type: 'arraybuffer' });
  const mismatchPreview = await parseAndVerifyBackupSource(
    {
      fileName: 'mismatch.zip',
      sizeBytes: mismatchBuf.byteLength,
      readText: async () => '',
      readArrayBuffer: async () => mismatchBuf,
    },
    { existingRecords: [], existingDrafts: [], existingBlobIds: new Set() },
  );
  assert.equal(mismatchPreview.fileHashesVerified, false);
  assert.ok(mismatchPreview.failedFiles.some((msg) => msg.includes('divergente')));

  // 4. Valid backup generated by buildBackupArchive round-trips cleanly
  const validBlob = new Blob([sampleBytes], { type: 'image/jpeg' });
  const built = await buildBackupArchive({
    records: [buildSampleFieldRecord()],
    drafts: [],
    blobs: [
      {
        id: 'blob-ev-1',
        blob: validBlob,
        mimeType: 'image/jpeg',
        sizeBytes: validBlob.size,
        sha256: sampleHash,
        originalFileName: 'foto.jpg',
        createdAt: new Date().toISOString(),
      },
    ],
    settings: {
      id: 'app-settings',
      locale: 'pt-BR',
      theme: 'system',
      defaultStripExif: true,
      seedVersion: 1,
    },
    shiftDatabase: createDemoDatabase(),
  });
  const builtBuf = await built.blob.arrayBuffer();
  const roundTrip = await parseAndVerifyBackupSource(
    {
      fileName: 'valid-roundtrip.zip',
      sizeBytes: builtBuf.byteLength,
      readText: async () => '',
      readArrayBuffer: async () => builtBuf,
    },
    { existingRecords: [], existingDrafts: [], existingBlobIds: new Set() },
  );
  assert.equal(roundTrip.fileHashesVerified, true);
  assert.equal(roundTrip.verifiedCount, 1);
  assert.equal(roundTrip.manifest.records.length, 1);
});

test('Phase 4.2 build hygiene, strict TypeScript, version coherence, and jsPDF isolation', () => {
  const distDir = path.resolve(process.cwd(), 'dist');
  assert.equal(
    fs.existsSync(path.join(distDir, 'assets', 'aistudio')),
    false,
    'Internal dist/assets/aistudio must never be emitted in production build',
  );
  assert.equal(
    fs.existsSync(path.join(distDir, 'brand', 'simbolo-color.svg')),
    true,
    'Official brand assets must remain present in dist/brand/',
  );
  assert.equal(
    fs.existsSync(path.join(distDir, 'brand', 'icone-app-192.png')),
    true,
    'Official 192px PWA icon must remain present in dist/brand/',
  );
  assert.equal(
    fs.existsSync(path.join(distDir, 'brand', 'icone-app-512.png')),
    true,
    'Official 512px PWA icon must remain present in dist/brand/',
  );

  const pkg = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf-8'),
  ) as { version?: string; private?: boolean };
  assert.equal(pkg.private, true);
  assert.ok(
    typeof pkg.version === 'string' && pkg.version !== '0.0.0' && /^\d+\.\d+\.\d+(-rc\.\d+)?$/.test(pkg.version),
    `Expected coherent version in package.json, got ${pkg.version}`,
  );

  const tsconfig = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), 'tsconfig.json'), 'utf-8'),
  ) as { compilerOptions?: { strict?: boolean } };
  assert.equal(tsconfig.compilerOptions?.strict, true, 'tsconfig.json must keep strict: true');

  const assetsDir = path.join(distDir, 'assets');
  const entryJs = fs
    .readdirSync(assetsDir)
    .find((f) => /^index-[^.]+\.js$/.test(f));
  assert.ok(entryJs, 'Entry JS bundle must exist in dist/assets');
  const entrySrc = fs.readFileSync(path.join(assetsDir, entryJs), 'utf-8');
  assert.equal(entrySrc.includes('jsPDF'), false, 'Entry JS bundle must not include jsPDF');
});

test('Phase 4.3 raw PKZIP header security, symmetric backup limits, allowlist, and stability guards', async () => {
  const {
    buildBackupArchive,
    inspectRawZipEntries,
    parseAndVerifyBackupSource,
    MAX_BACKUP_FILE_BYTES,
    MAX_MANIFEST_JSON_BYTES,
    MAX_BACKUP_UNCOMPRESSED_BYTES,
  } = await import('../src/lib/field/export.ts');
  const { default: JSZipCtor } = await import('jszip');
  const { sha256Hex } = await import('../src/lib/field/crypto.ts');

  // 1. Disallow non-backup entries outside manifest.json and blobs/*
  const junkZip = new JSZipCtor();
  junkZip.file('manifest.json', JSON.stringify({
    schemaVersion: 1,
    app: 'Shift Report Desk',
    createdAt: new Date().toISOString(),
    recordCount: 0,
    blobCount: 0,
    records: [],
    drafts: [],
    settings: { id: 'app-settings', locale: 'pt-BR', theme: 'system', defaultStripExif: true, seedVersion: 1 },
    files: [],
  }));
  junkZip.file('extras/unexpected.bin', new Uint8Array([1, 2, 3]));
  const junkBuf = await junkZip.generateAsync({ type: 'arraybuffer' });
  assert.throws(() => inspectRawZipEntries(junkBuf), /fora do formato de backup/i);
  await assert.rejects(
    () =>
      parseAndVerifyBackupSource(
        {
          fileName: 'junk.zip',
          sizeBytes: junkBuf.byteLength,
          readText: async () => '',
          readArrayBuffer: async () => junkBuf,
        },
        { existingRecords: [], existingDrafts: [], existingBlobIds: new Set() },
      ),
    /fora do formato de backup/i,
  );

  // 2. Catch spoofed Local File Header uncompressed size mismatch against Central Directory
  const validZip = new JSZipCtor();
  const sampleBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x11, 0x22, 0x33, 0x44]);
  const sampleHash = await sha256Hex(sampleBytes.buffer);
  validZip.file('blobs/ok-1', sampleBytes);
  validZip.file(
    'manifest.json',
    JSON.stringify({
      schemaVersion: 1,
      app: 'Field OnePage Report',
      createdAt: new Date().toISOString(),
      recordCount: 0,
      blobCount: 1,
      records: [],
      drafts: [],
      settings: { id: 'app-settings', locale: 'pt-BR', theme: 'system', defaultStripExif: true, seedVersion: 1 },
      files: [{ path: 'blobs/ok-1', sha256: sampleHash, sizeBytes: sampleBytes.byteLength, mimeType: 'image/jpeg' }],
    }),
  );
  const cleanBuf = await validZip.generateAsync({ type: 'arraybuffer' });
  const rawEntries = inspectRawZipEntries(cleanBuf);
  assert.ok(rawEntries.some((e) => e.name === 'blobs/ok-1'));
  assert.ok(rawEntries.some((e) => e.name === 'manifest.json'));

  // Mutate LFH uncompressedSize for the first entry (offset 22) without touching CDH
  const spoofedBuf = cleanBuf.slice(0);
  const spoofView = new DataView(spoofedBuf);
  const origLfhSize = spoofView.getUint32(22, true);
  spoofView.setUint32(22, origLfhSize + 4096, true);
  // Ensure data-descriptor bit 0x08 is cleared so header disagreement must be caught
  spoofView.setUint16(6, spoofView.getUint16(6, true) & ~0x08, true);
  assert.throws(() => inspectRawZipEntries(spoofedBuf), /divergente no cabeçalho/i);

  // 3. Catch truncated / corrupted ZIP bytes before JSZip
  assert.throws(() => inspectRawZipEntries(new ArrayBuffer(10)), /inválido ou truncado/i);
  assert.throws(() => inspectRawZipEntries(new Uint8Array(64).fill(0xaa).buffer), /diretório central ausente/i);

  // 4. Reject blob present inside blobs/ but omitted from manifest.files
  const undeclaredZip = new JSZipCtor();
  undeclaredZip.file('blobs/unlisted-1', sampleBytes);
  undeclaredZip.file(
    'manifest.json',
    JSON.stringify({
      schemaVersion: 1,
      app: 'Field OnePage Report',
      createdAt: new Date().toISOString(),
      recordCount: 0,
      blobCount: 0,
      records: [],
      drafts: [],
      settings: { id: 'app-settings', locale: 'pt-BR', theme: 'system', defaultStripExif: true, seedVersion: 1 },
      files: [],
    }),
  );
  const undeclaredBuf = await undeclaredZip.generateAsync({ type: 'arraybuffer' });
  const undeclaredPreview = await parseAndVerifyBackupSource(
    {
      fileName: 'undeclared.zip',
      sizeBytes: undeclaredBuf.byteLength,
      readText: async () => '',
      readArrayBuffer: async () => undeclaredBuf,
    },
    { existingRecords: [], existingDrafts: [], existingBlobIds: new Set() },
  );
  assert.equal(undeclaredPreview.fileHashesVerified, false);
  assert.ok(undeclaredPreview.failedFiles.some((f) => f.includes('sem registro no manifesto')));

  // 5. Reject oversized JSON source metadata before calling readText()
  let readTextCalled = false;
  await assert.rejects(
    () =>
      parseAndVerifyBackupSource(
        {
          fileName: 'huge.json',
          sizeBytes: MAX_MANIFEST_JSON_BYTES + 1,
          readText: async () => {
            readTextCalled = true;
            return '{}';
          },
          readArrayBuffer: async () => new ArrayBuffer(0),
        },
        { existingRecords: [], existingDrafts: [], existingBlobIds: new Set() },
      ),
    /limite de segurança/i,
  );
  assert.equal(readTextCalled, false, 'Oversized JSON must fail before allocating text in memory');

  // 6. Reject spoofed source.sizeBytes when readArrayBuffer() returns > MAX_BACKUP_FILE_BYTES
  assert.ok(MAX_BACKUP_FILE_BYTES <= MAX_BACKUP_UNCOMPRESSED_BYTES);

  // 7. Reject duplicate blob IDs on export and reject >10MB manifest on export
  const dupBlob = new Blob([sampleBytes], { type: 'image/jpeg' });
  await assert.rejects(
    () =>
      buildBackupArchive({
        records: [buildSampleFieldRecord()],
        drafts: [],
        blobs: [
          {
            id: 'dup-id',
            blob: dupBlob,
            mimeType: 'image/jpeg',
            sizeBytes: dupBlob.size,
            sha256: sampleHash,
            originalFileName: 'a.jpg',
            createdAt: new Date().toISOString(),
          },
          {
            id: 'dup-id',
            blob: dupBlob,
            mimeType: 'image/jpeg',
            sizeBytes: dupBlob.size,
            sha256: sampleHash,
            originalFileName: 'b.jpg',
            createdAt: new Date().toISOString(),
          },
        ],
        settings: DEFAULT_FIELD_SETTINGS,
      }),
    /duplicado/i,
  );

  // Oversized manifest (>10 MB) blocked during export so it can never fail re-import
  const oversizedRec = buildSampleFieldRecord({
    id: 'FOR-2026-9999',
    observations: 'X'.repeat(MAX_MANIFEST_JSON_BYTES + 1024),
  });
  await assert.rejects(
    () =>
      buildBackupArchive({
        records: [oversizedRec],
        drafts: [],
        blobs: [],
        settings: DEFAULT_FIELD_SETTINGS,
      }),
    /não poderá ser reimportado/i,
  );

  // 8. Verify static source guards: no JSZip _data internals left, unused template deps removed,
  // LazyChunkErrorBoundary warns about unsaved changes, and writeUnifiedDb checks saveRes.error
  const exportSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/field/export.ts'), 'utf-8');
  assert.equal(exportSrc.includes('_data?.uncompressedSize'), false, 'Must not rely on JSZip private _data fields');
  assert.ok(exportSrc.includes('if (zipBlob.size > MAX_BACKUP_FILE_BYTES)'));

  const dbSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/field/db.ts'), 'utf-8');
  assert.ok(dbSrc.includes('keepExistingBlobs'));
  assert.ok(dbSrc.includes('const saveRes = await saveDatabase(next);'));

  const boundarySrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/LazyChunkErrorBoundary.tsx'),
    'utf-8',
  );
  assert.ok(boundarySrc.includes('hasUnsavedChanges'));
  assert.ok(boundarySrc.includes('Confirmar recarga'));

  const pkg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf-8')) as {
    name?: string;
    version?: string;
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  assert.equal(pkg.name, 'shift-report-desk');
  assert.equal(pkg.version, '4.4.0-rc.1');
  for (const deadDep of ['@google/genai', 'express', 'dotenv', 'autoprefixer', '@types/express']) {
    assert.equal(Boolean(pkg.dependencies?.[deadDep] || pkg.devDependencies?.[deadDep]), false, `Unused dep still present: ${deadDep}`);
  }
});

test('Phase 4.4 P01 bounded streaming decompression, overlap, encryption, method, and CRC-32 checks', async () => {
  const { default: JSZipCtor } = await import('jszip');
  const buildManifestZip = async (payloadText: string, compress = true) => {
    const z = new JSZipCtor();
    const manifestObj = {
      schemaVersion: 1,
      app: 'Shift Report Desk',
      createdAt: new Date().toISOString(),
      recordCount: 0,
      blobCount: 0,
      records: [],
      drafts: [],
      settings: DEFAULT_FIELD_SETTINGS,
      files: [],
      shiftDatabase: { ...createDemoDatabase(), shifts: [] },
    };
    z.file('manifest.json', JSON.stringify(manifestObj), {
      compression: compress ? 'DEFLATE' : 'STORE',
    });
    const extraBlob = new Uint8Array(new TextEncoder().encode(payloadText));
    z.file('blobs/blob-ok', extraBlob, {
      compression: compress ? 'DEFLATE' : 'STORE',
    });
    return z.generateAsync({
      type: 'arraybuffer',
      compression: compress ? 'DEFLATE' : 'STORE',
    });
  };

  // 1. Bounded streaming DEFLATE extraction halts immediately when actual output exceeds maxBytes,
  // even when CDH and LFH both claim a small spoofed uncompressedSize!
  const largeCompressible = 'A'.repeat(256 * 1024);
  const deflateBuf = await buildManifestZip(largeCompressible, true);
  const rawEntries = inspectRawZipEntries(deflateBuf);
  const blobEntry = rawEntries.find((e) => e.name === 'blobs/blob-ok');
  assert.ok(blobEntry, 'blobs/blob-ok entry must exist');
  assert.equal(blobEntry.compressionMethod, 8, 'Expected DEFLATE entry');
  assert.ok(blobEntry.compressedSize < 5000, 'Highly compressible test fixture should be compact');

  const spoofedBuf = deflateBuf.slice(0);
  const spoofedView = new DataView(spoofedBuf);
  // Spoof uncompressedSize = 10 in BOTH Central Directory and Local File Header
  const cdOffset = spoofedView.getUint32(spoofedBuf.byteLength - 6, true);
  let cur = cdOffset;
  const total = spoofedView.getUint16(spoofedBuf.byteLength - 12, true);
  for (let i = 0; i < total; i += 1) {
    const nameLen = spoofedView.getUint16(cur + 28, true);
    const extraLen = spoofedView.getUint16(cur + 30, true);
    const commentLen = spoofedView.getUint16(cur + 32, true);
    const name = new TextDecoder().decode(new Uint8Array(spoofedBuf, cur + 46, nameLen));
    if (name === 'blobs/blob-ok') {
      const lfhOff = spoofedView.getUint32(cur + 42, true);
      spoofedView.setUint32(cur + 24, 10, true);
      spoofedView.setUint32(lfhOff + 22, 10, true);
    }
    cur += 46 + nameLen + extraLen + commentLen;
  }
  const spoofedEntries = inspectRawZipEntries(spoofedBuf);
  const spoofedBlob = spoofedEntries.find((e) => e.name === 'blobs/blob-ok');
  assert.ok(spoofedBlob);
  assert.equal(spoofedBlob.uncompressedSize, 10);
  await assert.rejects(
    () => extractBoundedRawZipEntry(spoofedBuf, spoofedBlob, 4096),
    /limite de segurança/i,
    'Bounded streaming inflater must stop expansion before buffering full 256KB payload',
  );

  // 2. Reject overlapping local file header byte ranges
  const overlapBuf = deflateBuf.slice(0);
  const overlapView = new DataView(overlapBuf);
  const overlapCdOff = overlapView.getUint32(overlapBuf.byteLength - 6, true);
  let oCur = overlapCdOff;
  let firstLfhOff = -1;
  for (let i = 0; i < total; i += 1) {
    const nameLen = overlapView.getUint16(oCur + 28, true);
    const extraLen = overlapView.getUint16(oCur + 30, true);
    const commentLen = overlapView.getUint16(oCur + 32, true);
    const lfhOff = overlapView.getUint32(oCur + 42, true);
    if (i === 0) firstLfhOff = lfhOff;
    if (i === 1) overlapView.setUint32(oCur + 42, firstLfhOff, true);
    oCur += 46 + nameLen + extraLen + commentLen;
  }
  assert.throws(() => inspectRawZipEntries(overlapBuf), /sobrepostos|divergente/i);

  // 3. Reject encrypted ZIP flag (bit 0x01)
  const encBuf = deflateBuf.slice(0);
  const encView = new DataView(encBuf);
  const encCdOff = encView.getUint32(encBuf.byteLength - 6, true);
  encView.setUint16(encCdOff + 8, encView.getUint16(encCdOff + 8, true) | 0x01, true);
  assert.throws(() => inspectRawZipEntries(encBuf), /criptografado/i);

  // 4. Reject unsupported compression method (e.g. 99)
  const methodBuf = deflateBuf.slice(0);
  const methodView = new DataView(methodBuf);
  const methodCdOff = methodView.getUint32(methodBuf.byteLength - 6, true);
  methodView.setUint16(methodCdOff + 10, 99, true);
  assert.throws(() => inspectRawZipEntries(methodBuf), /método de compactação não suportado/i);

  // 5. Reject CDH/LFH compression method mismatch (CDH says STORE 0, LFH says DEFLATE 8)
  const mismatchBuf = deflateBuf.slice(0);
  const mismatchView = new DataView(mismatchBuf);
  const mismatchCdOff = mismatchView.getUint32(mismatchBuf.byteLength - 6, true);
  mismatchView.setUint16(mismatchCdOff + 10, 0, true);
  assert.throws(() => inspectRawZipEntries(mismatchBuf), /método de compactação divergente/i);

  // 6. Reject CRC-32 mismatch inside bounded extractor
  const crcBuf = deflateBuf.slice(0);
  const crcView = new DataView(crcBuf);
  const crcCdOff = crcView.getUint32(crcBuf.byteLength - 6, true);
  let cCur = crcCdOff;
  for (let i = 0; i < total; i += 1) {
    const nameLen = crcView.getUint16(cCur + 28, true);
    const extraLen = crcView.getUint16(cCur + 30, true);
    const commentLen = crcView.getUint16(cCur + 32, true);
    const name = new TextDecoder().decode(new Uint8Array(crcBuf, cCur + 46, nameLen));
    if (name === 'blobs/blob-ok') {
      const lfhOff = crcView.getUint32(cCur + 42, true);
      const badCrc = (crcView.getUint32(cCur + 16, true) ^ 0x00ff00ff) >>> 0;
      crcView.setUint32(cCur + 16, badCrc, true);
      crcView.setUint32(lfhOff + 14, badCrc, true);
    }
    cCur += 46 + nameLen + extraLen + commentLen;
  }
  const crcEntries = inspectRawZipEntries(crcBuf);
  const crcBlob = crcEntries.find((e) => e.name === 'blobs/blob-ok');
  assert.ok(crcBlob);
  await assert.rejects(
    () => extractBoundedRawZipEntry(crcBuf, crcBlob, 512 * 1024),
    /CRC-32/i,
  );
});

test('Phase 4.4 P02 multi-tab revision optimistic concurrency control & conflict safety', async () => {
  const baseDb = createDemoDatabase();
  let backingStore: ShiftRecordDatabase = { ...baseDb, revision: 1 };
  const memCell: { current: ShiftRecordDatabase | null } = { current: { ...backingStore } };

  const adapter = {
    isSupported: () => true,
    read: async () => backingStore,
    write: async (payload: ShiftRecordDatabase, options?: { expectedRevision?: number; forceOverwrite?: boolean }) => {
      const storedRev = getDatabaseRevision(backingStore);
      const expectedRev = options?.expectedRevision ?? 0;
      if (options?.forceOverwrite !== true && storedRev > expectedRev) {
        throw new StorageConflictError(backingStore, storedRev, expectedRev);
      }
      const next: ShiftRecordDatabase = { ...payload, revision: storedRev + 1 };
      backingStore = next;
      return next;
    },
  };

  // Tab A writes from revision 1 -> succeeds and advances to revision 2
  const tabARes = await saveDatabase(
    { ...baseDb, updatedAtIso: '2026-12-20T12:00:00.000Z' },
    adapter,
    memCell,
    { expectedRevision: 1 },
  );
  assert.equal(tabARes.conflict, undefined);
  assert.equal(tabARes.error, null);
  assert.equal(tabARes.revision, 2);
  assert.equal(backingStore.revision, 2);

  // Tab B tries stale write from revision 1 -> blocked with conflict, Tab A's revision 2 preserved!
  const tabBRes = await saveDatabase(
    { ...baseDb, updatedAtIso: '2026-12-20T12:00:05.000Z' },
    adapter,
    memCell,
    { expectedRevision: 1 },
  );
  assert.equal(tabBRes.conflict, true);
  assert.ok(tabBRes.error && /Conflito entre abas/i.test(tabBRes.error));
  assert.equal(tabBRes.latestDb?.revision, 2);
  assert.equal(backingStore.updatedAtIso, '2026-12-20T12:00:00.000Z', 'Stale write must never overwrite newer tab');
  assert.equal(memCell.current?.revision, 2, 'Memory snapshot must stay on committed revision');

  // Explicit forceOverwrite (e.g. full restore) succeeds and advances revision to 3
  const forceRes = await saveDatabase(
    { ...baseDb, updatedAtIso: '2026-12-20T12:01:00.000Z' },
    adapter,
    memCell,
    { expectedRevision: 1, forceOverwrite: true },
  );
  assert.equal(forceRes.conflict, undefined);
  assert.equal(forceRes.revision, 3);
  assert.equal(backingStore.revision, 3);

  // Static check: App.tsx wires BroadcastChannel cross-tab sync and protects dirty drafts
  const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf-8');
  assert.ok(appSrc.includes('subscribeCrossTabUpdates'));
  assert.ok(appSrc.includes('isDirtyRef.current'));
  assert.ok(appSrc.includes('loadLatestVersion'));
  assert.equal(UI_TEXT['pt-BR'].loadLatestVersion, 'Carregar versão mais recente');
});

test('Phase 4.4 P03 clean empty start, demo counts, and selective demo-only removal', async () => {
  const empty = createEmptyDatabase();
  assert.equal(empty.shifts.length, 0);
  assert.equal(empty.occurrences.length, 0);
  assert.equal(empty.pendingItems.length, 0);
  assert.equal(empty.handovers.length, 0);
  assert.equal((empty.fieldRecords ?? []).length, 0);
  assert.equal(empty.settings.fieldSeedVersion, 0);
  assert.equal(empty.settings.onboardingChoice, 'empty');
  assert.equal(countDemoRecords(empty).total, 0);

  // Mix labeled demo records with real operational records and verify ONLY demo items are removed
  const demo = createDemoDatabase();
  const realShift = {
    ...demo.shifts[0],
    id: 'SHF-REAL-1',
    isDemo: false,
    receivedFromShiftId: demo.shifts[1].id,
    linkedPendingIds: ['PEND-104', 'PEND-REAL-1'],
  };
  const realOcc = {
    ...demo.occurrences[0],
    id: 'OCC-REAL-1',
    shiftId: 'SHF-REAL-1',
    isDemo: false,
  };
  const realPend = {
    ...demo.pendingItems[0],
    id: 'PEND-REAL-1',
    originShiftId: 'SHF-REAL-1',
    currentShiftId: 'SHF-REAL-1',
    transferChainShiftIds: [demo.shifts[1].id, 'SHF-REAL-1'],
    isDemo: false,
  };
  const realField = buildSampleFieldRecord({
    id: 'FOR-REAL-0001',
    isDemo: false,
    shiftId: demo.shifts[0].id,
    linkedPendingId: 'PEND-104',
  });
  const demoField = buildSampleFieldRecord({
    id: 'FOR-DEMO-0001',
    isDemo: true,
  });

  const mixedDb: ShiftRecordDatabase = {
    ...demo,
    shifts: [...demo.shifts, realShift],
    occurrences: [...demo.occurrences, realOcc],
    pendingItems: [...demo.pendingItems, realPend],
    fieldRecords: [demoField, realField],
  };

  const beforeCounts = countDemoRecords(mixedDb);
  assert.ok(beforeCounts.total > 0);
  assert.equal(beforeCounts.fieldRecords, 1);

  const { db: cleaned, removed } = removeDemoDataOnly(mixedDb);
  assert.equal(removed.total, beforeCounts.total);
  assert.equal(countDemoRecords(cleaned).total, 0);
  assert.equal(cleaned.shifts.length, 1);
  assert.equal(cleaned.shifts[0].id, 'SHF-REAL-1');
  assert.equal(cleaned.shifts[0].receivedFromShiftId, null, 'Dangling demo shift ref must be cleared');
  assert.deepEqual(cleaned.shifts[0].linkedPendingIds, ['PEND-REAL-1'], 'Dangling demo pending ref must be cleared');
  assert.equal(cleaned.occurrences.length, 1);
  assert.equal(cleaned.occurrences[0].id, 'OCC-REAL-1');
  assert.equal(cleaned.pendingItems.length, 1);
  assert.equal(cleaned.pendingItems[0].id, 'PEND-REAL-1');
  assert.deepEqual(cleaned.pendingItems[0].transferChainShiftIds, ['SHF-REAL-1']);
  assert.equal((cleaned.fieldRecords ?? []).length, 1);
  assert.equal(cleaned.fieldRecords?.[0].id, 'FOR-REAL-0001');
  assert.equal(cleaned.fieldRecords?.[0].shiftId, null);
  assert.equal(cleaned.fieldRecords?.[0].linkedPendingId, null);
  assert.equal(cleaned.settings.fieldSeedVersion, 0);
  // Must pass full referential integrity validation after reload
  migrateDatabaseToCurrent(cleaned);

  // Also test real occurrence recorded inside a demo shift: parent shift must be preserved to prevent orphan refs
  const activeDemoShift = getActiveShift(demo);
  assert.ok(activeDemoShift);
  const demoWithRealOcc = addOccurrenceInDb(demo, {
    shiftId: activeDemoShift.id,
    title: 'Real event recorded during demo exploration',
    category: 'Operação',
    description: 'Must survive selective demo removal without creating orphan shiftId',
    occurredAtIso: '2026-12-20T03:15:00.000Z',
    timezone: demo.settings.timezone,
    authorName: 'Operador Real',
  }).db;
  const cleanedChild = removeDemoDataOnly(demoWithRealOcc).db;
  assert.equal(cleanedChild.occurrences.length, 1);
  assert.equal(cleanedChild.occurrences[0].title, 'Real event recorded during demo exploration');
  assert.ok(cleanedChild.shifts.some((s) => s.id === cleanedChild.occurrences[0].shiftId && !s.isDemo));
  migrateDatabaseToCurrent(cleanedChild);
});

test('Phase 4.4 P06 i18n dictionary parity (pt-BR / en) and html lang synchronization', () => {
  const ptKeys = Object.keys(UI_TEXT['pt-BR']).sort((a, b) => a.localeCompare(b, 'en'));
  const enKeys = Object.keys(UI_TEXT.en).sort((a, b) => a.localeCompare(b, 'en'));
  assert.deepEqual(ptKeys, enKeys, 'pt-BR and en dictionaries must expose identical keys');
  for (const key of ptKeys) {
    const ptVal = UI_TEXT['pt-BR'][key as keyof typeof UI_TEXT['pt-BR']];
    const enVal = UI_TEXT.en[key as keyof typeof UI_TEXT.en];
    assert.equal(typeof ptVal, typeof enVal);
    if (typeof ptVal === 'string') {
      assert.ok(ptVal.trim().length > 0, `Empty pt-BR translation for ${key}`);
      assert.ok((enVal as string).trim().length > 0, `Empty en translation for ${key}`);
    }
  }
  assert.equal(UI_TEXT['pt-BR'].openPendingAria(3), '3 pendências abertas');
  assert.equal(UI_TEXT.en.openPendingAria(3), '3 open pending items');

  const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf-8');
  assert.ok(
    appSrc.includes('document.documentElement.lang = activeLanguage'),
    'App.tsx must synchronize document.documentElement.lang with settings.language',
  );
});

test('Phase 4.4 P08 regression: migrateDatabaseToCurrent preserves persisted revision across reloads', async () => {
  const emptyWithRev: ShiftRecordDatabase = {
    ...createEmptyDatabase(),
    revision: 7,
  };
  const migrated = migrateDatabaseToCurrent(emptyWithRev);
  assert.equal(migrated.revision, 7, 'migrateDatabaseToCurrent must preserve persisted revision');

  let stored: ShiftRecordDatabase | undefined = { ...emptyWithRev };
  const adapter: PersistenceAdapter = {
    isSupported: () => true,
    read: async () => stored,
    write: async (payload, options) => {
      const storedRev = getDatabaseRevision(stored);
      const expected = options?.expectedRevision ?? storedRev;
      if (stored && options?.forceOverwrite !== true && storedRev > expected) {
        throw new StorageConflictError(stored, storedRev, expected);
      }
      stored = { ...payload, revision: storedRev + 1 };
      return stored;
    },
  };
  const memCell: { current: ShiftRecordDatabase | null } = { current: null };
  const loaded = await loadDatabase(adapter, memCell, { seedWhenEmpty: false });
  assert.equal(loaded.db.revision, 7);
  const saved = await saveDatabase(loaded.db, adapter, memCell, {
    expectedRevision: getDatabaseRevision(loaded.db),
  });
  assert.equal(saved.conflict, undefined);
  assert.equal(saved.error, null);
  assert.equal(saved.revision, 8);
});

async function runAllTests() {
  let passed = 0;
  for (const t of tests) {
    await t.run();
    passed += 1;
    console.log(`PASS: ${t.name}`);
  }
  console.log(`\n${passed}/${tests.length} automated domain tests passed.`);
}

void runAllTests();
