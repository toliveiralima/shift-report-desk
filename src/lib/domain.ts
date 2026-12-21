import {
  CURRENT_SCHEMA_VERSION,
  SHIFT_TEMPLATES,
  type A4OverflowStatus,
  type AppSettings,
  type BackupPackage,
  type EvidenceAttachment,
  type EvidencePhotoRole,
  type FieldEvidenceItem,
  type FieldIntervention,
  type FieldRecord,
  type HandoverRecord,
  type HandoverStatus,
  type Occurrence,
  type OccurrenceCategory,
  type OnePageReport,
  type PendingImpact,
  type PendingItem,
  type PendingStatus,
  type Shift,
  type ShiftRecordDatabase,
  type ShiftStatus,
  type ShiftTemplateId,
  type TimezoneId,
} from '../types/shift.ts';
import {
  doesCrossMidnight,
  formatTimestamp,
  isAfterMidnightInShift,
} from './date.ts';

export class DomainValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DomainValidationError';
  }
}

function normalizePersonName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR');
}

function uniqueStrings(values: string[]): string[] {
  return Array.from(new Set(values));
}

function nextSequenceNumber(existingIds: string[], prefix: string, startAt: number): number {
  let max = startAt - 1;
  const regex = new RegExp(`^${prefix}-(\\d+)$`);
  for (const id of existingIds) {
    const m = regex.exec(id);
    if (m) {
      const n = Number.parseInt(m[1], 10);
      if (n > max) max = n;
    }
  }
  return max + 1;
}

export function generateOccurrenceId(db: ShiftRecordDatabase): string {
  return `OCC-${nextSequenceNumber(db.occurrences.map((o) => o.id), 'OCC', 410)}`;
}

export function generatePendingId(db: ShiftRecordDatabase): string {
  return `PEND-${nextSequenceNumber(db.pendingItems.map((p) => p.id), 'PEND', 100)}`;
}

export function generateShiftId(db: ShiftRecordDatabase): string {
  return `SHF-${nextSequenceNumber(db.shifts.map((s) => s.id), 'SHF', 100)}`;
}

export function generateHandoverId(db: ShiftRecordDatabase): string {
  return `HND-${nextSequenceNumber(db.handovers.map((h) => h.id), 'HND', 200)}`;
}

export function getActiveShift(db: ShiftRecordDatabase): Shift | null {
  const openShifts = db.shifts
    .filter((s) => s.status === 'open')
    .sort((a, b) => b.startIso.localeCompare(a.startIso));
  return openShifts[0] ?? null;
}

/** Returns the latest shift that was delivered and is awaiting receipt by the next operator. */
export function getAwaitingReceiptShift(db: ShiftRecordDatabase): Shift | null {
  const pendingShifts = db.shifts
    .filter((s) => s.status === 'awaiting_receipt')
    .sort((a, b) => b.endIso.localeCompare(a.endIso));
  return pendingShifts[0] ?? null;
}

export function getHandoverForShift(
  db: ShiftRecordDatabase,
  shiftId: string,
): HandoverRecord | null {
  return db.handovers.find((h) => h.fromShiftId === shiftId) ?? null;
}

export function getCarryOverPendingItems(db: ShiftRecordDatabase): PendingItem[] {
  return db.pendingItems.filter(
    (p) => p.status === 'open' || p.status === 'transferred',
  );
}

export function getShiftOccurrences(
  db: ShiftRecordDatabase,
  shiftId: string,
  order: 'asc' | 'desc' = 'asc',
): Occurrence[] {
  return db.occurrences
    .filter((o) => o.shiftId === shiftId)
    .sort((a, b) =>
      order === 'asc'
        ? a.occurredAtIso.localeCompare(b.occurredAtIso)
        : b.occurredAtIso.localeCompare(a.occurredAtIso),
    );
}

export function getShiftPendingItems(
  db: ShiftRecordDatabase,
  shiftId: string,
): PendingItem[] {
  const shift = db.shifts.find((s) => s.id === shiftId);
  if (!shift) return [];
  const linkedSet = new Set(shift.linkedPendingIds);
  return db.pendingItems.filter(
    (p) => p.currentShiftId === shiftId || linkedSet.has(p.id),
  );
}

const ALLOWED_PENDING_TRANSITIONS: Record<PendingStatus, PendingStatus[]> = {
  open: ['transferred', 'done', 'archived'],
  transferred: ['transferred', 'done', 'archived'],
  done: ['open'],
  archived: ['open'],
};

export function canTransitionPending(
  from: PendingStatus,
  to: PendingStatus,
): boolean {
  return ALLOWED_PENDING_TRANSITIONS[from]?.includes(to) ?? false;
}

/**
 * Explicit handover state machine:
 *   draft -> reviewed -> delivered -> received
 * Only `reviewed` may revert to `draft` before delivery.
 */
const ALLOWED_HANDOVER_TRANSITIONS: Record<HandoverStatus, HandoverStatus[]> = {
  draft: ['reviewed'],
  reviewed: ['draft', 'delivered'],
  delivered: ['received'],
  received: [],
};

export function canTransitionHandover(
  from: HandoverStatus,
  to: HandoverStatus,
): boolean {
  return ALLOWED_HANDOVER_TRANSITIONS[from]?.includes(to) ?? false;
}

/**
 * If an outgoing shift's handover was marked `reviewed`, any mutation to that
 * shift's occurrences or pending items reverts it back to `draft` so nothing
 * changes silently after review.
 */
function revertReviewedHandoverToDraft(
  db: ShiftRecordDatabase,
  shiftId: string,
  nowIso: string,
): ShiftRecordDatabase {
  const handover = db.handovers.find(
    (h) => h.fromShiftId === shiftId && h.status === 'reviewed',
  );
  if (!handover) return db;
  return {
    ...db,
    handovers: db.handovers.map((h) =>
      h.id === handover.id
        ? {
            ...h,
            status: 'draft',
            reviewedOccurrences: false,
            reviewedPending: false,
            reviewedAtIso: null,
            reviewedByName: null,
            updatedAtIso: nowIso,
          }
        : h,
    ),
  };
}

export interface OpenShiftInput {
  templateId: ShiftTemplateId;
  area: string;
  startIso: string;
  endIso: string;
  timezone: TimezoneId;
  operatorName: string;
  nowIso?: string;
}

/**
 * Opens a new shift only when no previous shift is still `open` or
 * `awaiting_receipt`. Inherits all active pending items preserving exact IDs
 * and history with zero duplication.
 */
export function openShiftInDb(
  db: ShiftRecordDatabase,
  input: OpenShiftInput,
): { db: ShiftRecordDatabase; shift: Shift; inheritedCount: number } {
  const currentOpen = getActiveShift(db);
  if (currentOpen) {
    throw new DomainValidationError(
      `O ${currentOpen.code} ainda está aberto. Revise e entregue o turno antes de abrir um novo.`,
    );
  }

  const awaiting = getAwaitingReceiptShift(db);
  if (awaiting) {
    throw new DomainValidationError(
      `O ${awaiting.code} foi entregue e aguarda confirmação de recebimento declarado pelo próximo operador antes de abrir um novo turno.`,
    );
  }

  const operatorName = input.operatorName.trim();
  if (operatorName.length < 2) {
    throw new DomainValidationError(
      'Informe o nome declarado de quem assume o turno antes de abrir.',
    );
  }

  const area = input.area.trim();
  if (!area) {
    throw new DomainValidationError('Informe a área ou unidade do turno.');
  }

  const startMs = new Date(input.startIso).getTime();
  const endMs = new Date(input.endIso).getTime();
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
    throw new DomainValidationError('Datas de início ou término inválidas.');
  }
  if (endMs <= startMs) {
    throw new DomainValidationError(
      'O término previsto do turno deve ser posterior ao início.',
    );
  }

  const durationHours = (endMs - startMs) / (1000 * 60 * 60);
  if (durationHours > 24) {
    throw new DomainValidationError(
      'A duração do turno não pode ultrapassar 24 horas.',
    );
  }

  const nowIso = input.nowIso ?? new Date().toISOString();
  const template = SHIFT_TEMPLATES[input.templateId];
  const previousShift =
    db.shifts.slice().sort((a, b) => b.endIso.localeCompare(a.endIso))[0] ?? null;

  const carryOver = getCarryOverPendingItems(db);
  const carryOverIds = uniqueStrings(carryOver.map((p) => p.id));

  const newShift: Shift = {
    id: generateShiftId(db),
    code: template.code,
    templateId: input.templateId,
    label: template.label,
    area,
    startIso: input.startIso,
    endIso: input.endIso,
    timezone: input.timezone,
    crossesMidnight: doesCrossMidnight(input.startIso, input.endIso, input.timezone),
    operatorName,
    receivedFromShiftId: previousShift?.id ?? null,
    receivedFromLabel: previousShift
      ? `${previousShift.code} (${previousShift.operatorName})`
      : null,
    status: 'open',
    linkedPendingIds: carryOverIds,
    handoverId: null,
    isDemo: false,
    createdAtIso: nowIso,
  };

  // Update carry-over pending items in place — preserving exact ID & history, zero duplicates
  const updatedPendingItems = db.pendingItems.map((item) => {
    if (!carryOverIds.includes(item.id)) return item;
    const nextChain = uniqueStrings([...item.transferChainShiftIds, newShift.id]);
    const fromCode = previousShift?.code ?? item.originShiftCode;

    const alreadyLinked = item.auditTrail.some(
      (e) => e.type === 'transfer' && e.shiftId === newShift.id && e.message.includes('abertura do'),
    );

    const nextTrail = alreadyLinked
      ? item.auditTrail
      : [
          ...item.auditTrail,
          {
            id: `AUD-${Date.now()}-${item.id}`,
            atIso: nowIso,
            timezone: input.timezone,
            shiftId: newShift.id,
            shiftLabel: newShift.code,
            authorName: operatorName,
            type: 'transfer' as const,
            message: `Pendência vinculada na abertura do ${newShift.code} (${fromCode} → ${newShift.code}) preservando o ID ${item.id}.`,
          },
        ];

    return {
      ...item,
      status: 'transferred' as const,
      currentShiftId: newShift.id,
      transferredFromCode: fromCode,
      transferChainShiftIds: nextChain,
      auditTrail: nextTrail,
      updatedAtIso: nowIso,
    };
  });

  return {
    db: {
      ...db,
      shifts: [newShift, ...db.shifts],
      pendingItems: updatedPendingItems,
      drafts: {
        ...db.drafts,
        openShift: null,
      },
      updatedAtIso: nowIso,
    },
    shift: newShift,
    inheritedCount: carryOverIds.length,
  };
}

export interface AddOccurrenceInput {
  shiftId: string;
  title: string;
  description: string;
  category: OccurrenceCategory;
  occurredAtIso: string;
  timezone: TimezoneId;
  authorName: string;
  nowIso?: string;
}

export function addOccurrenceInDb(
  db: ShiftRecordDatabase,
  input: AddOccurrenceInput,
): { db: ShiftRecordDatabase; occurrence: Occurrence } {
  const shift = db.shifts.find((s) => s.id === input.shiftId);
  if (!shift) {
    throw new DomainValidationError('Turno não encontrado para registrar a ocorrência.');
  }
  if (shift.status !== 'open') {
    throw new DomainValidationError(
      'Não é possível registrar novas ocorrências após a entrega do turno.',
    );
  }
  const title = input.title.trim();
  const description = input.description.trim();
  if (!title) {
    throw new DomainValidationError('Informe o título da ocorrência.');
  }
  if (!description) {
    throw new DomainValidationError('Informe a descrição detalhada da ocorrência.');
  }
  const occMs = new Date(input.occurredAtIso).getTime();
  if (Number.isNaN(occMs)) {
    throw new DomainValidationError('Horário da ocorrência inválido.');
  }

  const nowIso = input.nowIso ?? new Date().toISOString();
  const occurrence: Occurrence = {
    id: generateOccurrenceId(db),
    shiftId: shift.id,
    title,
    description,
    category: input.category,
    occurredAtIso: input.occurredAtIso,
    timezone: input.timezone,
    authorName: input.authorName.trim() || shift.operatorName,
    afterMidnight: isAfterMidnightInShift(
      input.occurredAtIso,
      shift.startIso,
      input.timezone,
    ),
    revisions: [],
    isDemo: false,
    createdAtIso: nowIso,
  };

  const nextDb = revertReviewedHandoverToDraft(
    {
      ...db,
      occurrences: [...db.occurrences, occurrence],
      drafts: { ...db.drafts, occurrence: null },
      updatedAtIso: nowIso,
    },
    shift.id,
    nowIso,
  );

  return { db: nextDb, occurrence };
}

export function updateOccurrenceInDb(
  db: ShiftRecordDatabase,
  occurrenceId: string,
  patch: {
    title: string;
    description: string;
    category: OccurrenceCategory;
    occurredAtIso: string;
  },
  authorName: string,
  nowIso: string = new Date().toISOString(),
): { db: ShiftRecordDatabase; occurrence: Occurrence } {
  const existing = db.occurrences.find((o) => o.id === occurrenceId);
  if (!existing) {
    throw new DomainValidationError('Ocorrência não encontrada.');
  }
  const shift = db.shifts.find((s) => s.id === existing.shiftId);
  if (!shift || shift.status !== 'open') {
    throw new DomainValidationError(
      'Ocorrências de um turno entregue ou recebido são somente leitura.',
    );
  }
  const title = patch.title.trim();
  const description = patch.description.trim();
  if (!title || !description) {
    throw new DomainValidationError(
      'Informe título e descrição antes de salvar a edição.',
    );
  }

  const changes: Array<{ field: string; from: string; to: string }> = [];
  if (existing.title !== title) {
    changes.push({ field: 'Título', from: existing.title, to: title });
  }
  if (existing.description !== description) {
    changes.push({ field: 'Descrição', from: existing.description, to: description });
  }
  if (existing.category !== patch.category) {
    changes.push({ field: 'Categoria', from: existing.category, to: patch.category });
  }
  if (existing.occurredAtIso !== patch.occurredAtIso) {
    changes.push({
      field: 'Data/hora',
      from: formatTimestamp(existing.occurredAtIso, existing.timezone, 'compact'),
      to: formatTimestamp(patch.occurredAtIso, existing.timezone, 'compact'),
    });
  }

  if (changes.length === 0) {
    return { db, occurrence: existing };
  }

  const updated: Occurrence = {
    ...existing,
    title,
    description,
    category: patch.category,
    occurredAtIso: patch.occurredAtIso,
    afterMidnight: shift
      ? isAfterMidnightInShift(patch.occurredAtIso, shift.startIso, existing.timezone)
      : existing.afterMidnight,
    revisions: [
      ...existing.revisions,
      {
        id: `REV-${Date.now()}`,
        atIso: nowIso,
        author: authorName.trim() || existing.authorName,
        timezone: existing.timezone,
        summary: `Edição registrada (${changes.map((c) => c.field).join(', ')})`,
        changes,
      },
    ],
  };

  const nextDb = revertReviewedHandoverToDraft(
    {
      ...db,
      occurrences: db.occurrences.map((o) => (o.id === occurrenceId ? updated : o)),
      updatedAtIso: nowIso,
    },
    existing.shiftId,
    nowIso,
  );

  return { db: nextDb, occurrence: updated };
}

export interface CreatePendingInput {
  shiftId: string;
  title: string;
  description: string;
  impact: PendingImpact;
  owner: string;
  deadlineIso: string;
  timezone: TimezoneId;
  externalRef?: string;
  authorName: string;
  nowIso?: string;
}

export function createPendingInDb(
  db: ShiftRecordDatabase,
  input: CreatePendingInput,
): { db: ShiftRecordDatabase; pending: PendingItem } {
  const shift = db.shifts.find((s) => s.id === input.shiftId);
  if (!shift) {
    throw new DomainValidationError('Turno não encontrado para criar a pendência.');
  }
  if (shift.status !== 'open') {
    throw new DomainValidationError(
      'Abra um turno antes de criar novas pendências operacionais.',
    );
  }
  const title = input.title.trim();
  if (!title) {
    throw new DomainValidationError('Informe o título da pendência.');
  }
  const owner = input.owner.trim() || 'A definir no próximo turno';
  const deadlineMs = new Date(input.deadlineIso).getTime();
  if (Number.isNaN(deadlineMs)) {
    throw new DomainValidationError('Prazo limite inválido.');
  }

  const nowIso = input.nowIso ?? new Date().toISOString();
  const id = generatePendingId(db);
  const description = input.description.trim() || 'Ação operacional aberta durante o turno.';
  const authorName = input.authorName.trim() || shift.operatorName;

  const pending: PendingItem = {
    id,
    title,
    description,
    impact: input.impact,
    status: 'open',
    owner,
    deadlineIso: input.deadlineIso,
    timezone: input.timezone,
    externalRef: (input.externalRef ?? '').trim(),
    originShiftId: shift.id,
    originShiftCode: shift.code,
    currentShiftId: shift.id,
    transferChainShiftIds: [shift.id],
    transferredFromCode: null,
    concludedBy: null,
    concludedAtIso: null,
    concludedInShiftCode: null,
    auditTrail: [
      {
        id: `AUD-${Date.now()}-${id}`,
        atIso: nowIso,
        timezone: input.timezone,
        shiftId: shift.id,
        shiftLabel: shift.code,
        authorName,
        type: 'created',
        message: `Pendência criada (${id}): ${description}`,
      },
    ],
    isDemo: false,
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
  };

  const updatedShifts = db.shifts.map((s) =>
    s.id === shift.id
      ? { ...s, linkedPendingIds: uniqueStrings([...s.linkedPendingIds, id]) }
      : s,
  );

  const nextDb = revertReviewedHandoverToDraft(
    {
      ...db,
      shifts: updatedShifts,
      pendingItems: [pending, ...db.pendingItems],
      updatedAtIso: nowIso,
    },
    shift.id,
    nowIso,
  );

  return { db: nextDb, pending };
}

export function addPendingNoteInDb(
  db: ShiftRecordDatabase,
  pendingId: string,
  noteText: string,
  authorName: string,
  shiftId?: string,
  nowIso: string = new Date().toISOString(),
): { db: ShiftRecordDatabase; pending: PendingItem } {
  const existing = db.pendingItems.find((p) => p.id === pendingId);
  if (!existing) {
    throw new DomainValidationError('Pendência não encontrada.');
  }
  const trimmed = noteText.trim();
  if (!trimmed) {
    throw new DomainValidationError('Escreva uma nota antes de registrar.');
  }

  const activeShift =
    (shiftId ? db.shifts.find((s) => s.id === shiftId) : getActiveShift(db)) ??
    db.shifts.find((s) => s.id === existing.currentShiftId);

  const updated: PendingItem = {
    ...existing,
    auditTrail: [
      ...existing.auditTrail,
      {
        id: `AUD-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        atIso: nowIso,
        timezone: existing.timezone,
        shiftId: activeShift?.id ?? existing.currentShiftId,
        shiftLabel: activeShift?.code ?? existing.originShiftCode,
        authorName: authorName.trim() || activeShift?.operatorName || 'Operador',
        type: 'note',
        message: trimmed,
      },
    ],
    updatedAtIso: nowIso,
  };

  return {
    db: {
      ...db,
      pendingItems: db.pendingItems.map((p) => (p.id === pendingId ? updated : p)),
      updatedAtIso: nowIso,
    },
    pending: updated,
  };
}

const IMPACT_LABEL_MAP: Record<PendingImpact, string> = {
  alto: 'Alto',
  medio: 'Médio',
  baixo: 'Baixo',
};

export function updatePendingMetaInDb(
  db: ShiftRecordDatabase,
  pendingId: string,
  patch: {
    impact: PendingImpact;
    owner: string;
    deadlineIso: string;
    externalRef: string;
  },
  authorName: string,
  nowIso: string = new Date().toISOString(),
): { db: ShiftRecordDatabase; pending: PendingItem; changedCount: number } {
  const existing = db.pendingItems.find((p) => p.id === pendingId);
  if (!existing) {
    throw new DomainValidationError('Pendência não encontrada.');
  }
  const owner = patch.owner.trim();
  if (!owner) {
    throw new DomainValidationError('Informe o responsável ou equipe.');
  }
  if (Number.isNaN(new Date(patch.deadlineIso).getTime())) {
    throw new DomainValidationError('Prazo limite inválido.');
  }

  const changes: Array<{ field: string; from: string; to: string }> = [];
  if (existing.impact !== patch.impact) {
    changes.push({
      field: 'Impacto',
      from: IMPACT_LABEL_MAP[existing.impact],
      to: IMPACT_LABEL_MAP[patch.impact],
    });
  }
  if (existing.owner !== owner) {
    changes.push({ field: 'Responsável', from: existing.owner, to: owner });
  }
  if (existing.deadlineIso !== patch.deadlineIso) {
    changes.push({
      field: 'Prazo',
      from: formatTimestamp(existing.deadlineIso, existing.timezone, 'compact'),
      to: formatTimestamp(patch.deadlineIso, existing.timezone, 'compact'),
    });
  }
  const cleanRef = patch.externalRef.trim();
  if (existing.externalRef !== cleanRef) {
    changes.push({
      field: 'Referência externa',
      from: existing.externalRef || '—',
      to: cleanRef || '—',
    });
  }

  if (changes.length === 0) {
    return { db, pending: existing, changedCount: 0 };
  }

  const activeShift =
    getActiveShift(db) ?? db.shifts.find((s) => s.id === existing.currentShiftId);

  const updated: PendingItem = {
    ...existing,
    impact: patch.impact,
    owner,
    deadlineIso: patch.deadlineIso,
    externalRef: cleanRef,
    auditTrail: [
      ...existing.auditTrail,
      {
        id: `AUD-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        atIso: nowIso,
        timezone: existing.timezone,
        shiftId: activeShift?.id ?? existing.currentShiftId,
        shiftLabel: activeShift?.code ?? existing.originShiftCode,
        authorName: authorName.trim() || activeShift?.operatorName || 'Operador',
        type: 'edit',
        message: `Atribuição atualizada (${changes.map((c) => c.field).join(', ')}).`,
        changes,
      },
    ],
    updatedAtIso: nowIso,
  };

  return {
    db: {
      ...db,
      pendingItems: db.pendingItems.map((p) => (p.id === pendingId ? updated : p)),
      updatedAtIso: nowIso,
    },
    pending: updated,
    changedCount: changes.length,
  };
}

export function transitionPendingStatusInDb(
  db: ShiftRecordDatabase,
  pendingId: string,
  nextStatus: PendingStatus,
  authorName: string,
  reason?: string,
  nowIso: string = new Date().toISOString(),
): { db: ShiftRecordDatabase; pending: PendingItem } {
  const existing = db.pendingItems.find((p) => p.id === pendingId);
  if (!existing) {
    throw new DomainValidationError('Pendência não encontrada.');
  }
  if (!canTransitionPending(existing.status, nextStatus)) {
    throw new DomainValidationError(
      `Transição inválida de "${existing.status}" para "${nextStatus}".`,
    );
  }

  const activeShift =
    getActiveShift(db) ?? db.shifts.find((s) => s.id === existing.currentShiftId);
  const shiftCode = activeShift?.code ?? existing.originShiftCode;
  const actor = authorName.trim() || activeShift?.operatorName || 'Operador';

  const statusMessage =
    nextStatus === 'done'
      ? `Marcada como concluída no ${shiftCode} por ${actor}.${reason ? ` Motivo/evidência: ${reason}` : ''} Não será transferida para o próximo turno.`
      : nextStatus === 'archived'
        ? `Arquivada/cancelada no ${shiftCode} por ${actor}.${reason ? ` Justificativa: ${reason}` : ''} Removida da fila de transferência.`
        : `Reaberta no ${shiftCode} por ${actor}.${reason ? ` Motivo: ${reason}` : ''}`;

  const updated: PendingItem = {
    ...existing,
    status: nextStatus,
    concludedBy: nextStatus === 'done' ? actor : null,
    concludedAtIso: nextStatus === 'done' ? nowIso : null,
    concludedInShiftCode: nextStatus === 'done' ? shiftCode : null,
    auditTrail: [
      ...existing.auditTrail,
      {
        id: `AUD-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        atIso: nowIso,
        timezone: existing.timezone,
        shiftId: activeShift?.id ?? existing.currentShiftId,
        shiftLabel: shiftCode,
        authorName: actor,
        type: 'status',
        message: statusMessage,
      },
    ],
    updatedAtIso: nowIso,
  };

  let nextDb: ShiftRecordDatabase = {
    ...db,
    pendingItems: db.pendingItems.map((p) => (p.id === pendingId ? updated : p)),
    updatedAtIso: nowIso,
  };

  if (activeShift && activeShift.status === 'open') {
    nextDb = revertReviewedHandoverToDraft(nextDb, activeShift.id, nowIso);
  }

  return { db: nextDb, pending: updated };
}

/** Ensures a handover record exists in `draft` state for an open shift. */
function ensureDraftHandover(
  db: ShiftRecordDatabase,
  shift: Shift,
  nowIso: string,
): { db: ShiftRecordDatabase; handover: HandoverRecord } {
  const existing = getHandoverForShift(db, shift.id);
  if (existing) return { db, handover: existing };

  const nextCode = SHIFT_TEMPLATES[shift.templateId].nextCode;
  const openPendingIds = uniqueStrings(getCarryOverPendingItems(db).map((p) => p.id));
  const occCount = getShiftOccurrences(db, shift.id, 'asc').length;

  const created: HandoverRecord = {
    id: generateHandoverId(db),
    fromShiftId: shift.id,
    fromShiftCode: shift.code,
    toShiftLabel: nextCode,
    status: 'draft',
    timezone: shift.timezone,
    reviewedByName: null,
    reviewedAtIso: null,
    reviewedOccurrences: false,
    reviewedPending: false,
    notes: '',
    deliveredByName: null,
    deliveredAtIso: null,
    occurrenceCount: occCount,
    transferredPendingIds: openPendingIds,
    receivedByName: null,
    receivedAtIso: null,
    receiverReviewed: false,
    receiverNotes: '',
    isDemo: false,
    updatedAtIso: nowIso,
  };

  return {
    db: {
      ...db,
      shifts: db.shifts.map((s) =>
        s.id === shift.id ? { ...s, handoverId: created.id } : s,
      ),
      handovers: [created, ...db.handovers],
      updatedAtIso: nowIso,
    },
    handover: created,
  };
}

/**
 * STAGE 1: draft -> reviewed
 * Outgoing operator explicitly reviews occurrences and pending items.
 */
export function reviewHandoverInDb(
  db: ShiftRecordDatabase,
  input: {
    shiftId: string;
    reviewedByName?: string;
    reviewedOccurrences: boolean;
    reviewedPending: boolean;
    notes?: string;
    nowIso?: string;
  },
): { db: ShiftRecordDatabase; handover: HandoverRecord } {
  const shift = db.shifts.find((s) => s.id === input.shiftId);
  if (!shift) {
    throw new DomainValidationError('Turno não encontrado para revisão.');
  }
  if (shift.status !== 'open') {
    throw new DomainValidationError(
      'Este turno já foi entregue ou recebido e não pode mais ser revisado.',
    );
  }
  if (!input.reviewedOccurrences || !input.reviewedPending) {
    throw new DomainValidationError(
      'Marque todos os itens do checklist obrigatório de revisão antes de avançar.',
    );
  }

  const nowIso = input.nowIso ?? new Date().toISOString();
  const ensured = ensureDraftHandover(db, shift, nowIso);
  if (!canTransitionHandover(ensured.handover.status, 'reviewed')) {
    throw new DomainValidationError(
      `Transição inválida de passagem: "${ensured.handover.status}" → "reviewed".`,
    );
  }

  const reviewer = (input.reviewedByName ?? shift.operatorName).trim();
  if (reviewer.length < 2) {
    throw new DomainValidationError(
      'Informe o nome declarado de quem revisou o turno.',
    );
  }

  const openPendingIds = uniqueStrings(
    getCarryOverPendingItems(ensured.db).map((p) => p.id),
  );
  const occCount = getShiftOccurrences(ensured.db, shift.id, 'asc').length;

  const updated: HandoverRecord = {
    ...ensured.handover,
    status: 'reviewed',
    reviewedByName: reviewer,
    reviewedAtIso: nowIso,
    reviewedOccurrences: true,
    reviewedPending: true,
    notes: (input.notes ?? ensured.handover.notes).trim(),
    occurrenceCount: occCount,
    transferredPendingIds: openPendingIds,
    updatedAtIso: nowIso,
  };

  return {
    db: {
      ...ensured.db,
      handovers: ensured.db.handovers.map((h) => (h.id === updated.id ? updated : h)),
      updatedAtIso: nowIso,
    },
    handover: updated,
  };
}

/**
 * Allows the outgoing operator to return a `reviewed` handover to `draft`
 * before delivery so they can adjust occurrences, pending items, or notes.
 */
export function reopenHandoverDraftInDb(
  db: ShiftRecordDatabase,
  shiftId: string,
  nowIso: string = new Date().toISOString(),
): { db: ShiftRecordDatabase; handover: HandoverRecord } {
  const handover = getHandoverForShift(db, shiftId);
  if (!handover) {
    throw new DomainValidationError('Passagem não encontrada.');
  }
  if (!canTransitionHandover(handover.status, 'draft')) {
    throw new DomainValidationError(
      `Não é possível voltar para rascunho a partir do estado "${handover.status}".`,
    );
  }

  const updated: HandoverRecord = {
    ...handover,
    status: 'draft',
    reviewedByName: null,
    reviewedAtIso: null,
    reviewedOccurrences: false,
    reviewedPending: false,
    updatedAtIso: nowIso,
  };

  return {
    db: {
      ...db,
      handovers: db.handovers.map((h) => (h.id === updated.id ? updated : h)),
      updatedAtIso: nowIso,
    },
    handover: updated,
  };
}

/**
 * STAGE 2: reviewed -> delivered (awaiting_receipt)
 * Outgoing operator formally delivers the shift WITHOUT declaring receipt
 * on behalf of the next shift operator.
 */
export function deliverHandoverInDb(
  db: ShiftRecordDatabase,
  input: {
    shiftId: string;
    deliveredByName: string;
    notes?: string;
    nowIso?: string;
  },
): { db: ShiftRecordDatabase; handover: HandoverRecord; shift: Shift } {
  const shift = db.shifts.find((s) => s.id === input.shiftId);
  if (!shift) {
    throw new DomainValidationError('Turno não encontrado para entrega.');
  }
  if (shift.status !== 'open') {
    throw new DomainValidationError(
      'Este turno já foi entregue e não pode ser entregue novamente.',
    );
  }

  const handover = getHandoverForShift(db, shift.id);
  if (!handover) {
    throw new DomainValidationError(
      'Conclua a revisão obrigatória antes de entregar o turno.',
    );
  }
  if (!canTransitionHandover(handover.status, 'delivered')) {
    throw new DomainValidationError(
      `Transição inválida: conclua a etapa "Revisado" antes de entregar (estado atual: "${handover.status}").`,
    );
  }
  if (!handover.reviewedOccurrences || !handover.reviewedPending) {
    throw new DomainValidationError(
      'Checklist obrigatório de revisão incompleto. Volte à etapa de revisão.',
    );
  }

  const deliverer = input.deliveredByName.trim();
  if (deliverer.length < 2) {
    throw new DomainValidationError(
      'Informe o nome declarado de quem entrega o turno (mínimo 2 caracteres).',
    );
  }

  const nowIso = input.nowIso ?? new Date().toISOString();
  const occCount = getShiftOccurrences(db, shift.id, 'asc').length;
  const openPending = getCarryOverPendingItems(db);
  const transferredIds = uniqueStrings(openPending.map((p) => p.id));

  const updatedHandover: HandoverRecord = {
    ...handover,
    status: 'delivered',
    deliveredByName: deliverer,
    deliveredAtIso: nowIso,
    notes:
      input.notes !== undefined ? input.notes.trim() : handover.notes,
    occurrenceCount: occCount,
    transferredPendingIds: transferredIds,
    // Receipt remains strictly empty until the next operator acts independently
    receivedByName: null,
    receivedAtIso: null,
    receiverReviewed: false,
    receiverNotes: '',
    updatedAtIso: nowIso,
  };

  const updatedShift: Shift = {
    ...shift,
    status: 'awaiting_receipt',
    handoverId: updatedHandover.id,
    linkedPendingIds: uniqueStrings([...shift.linkedPendingIds, ...transferredIds]),
  };

  // Record delivery event on each open pending item WITHOUT duplicating IDs
  const updatedPendingItems = db.pendingItems.map((item) => {
    if (!transferredIds.includes(item.id)) return item;
    const alreadyLogged = item.auditTrail.some(
      (e) =>
        e.type === 'transfer' &&
        e.shiftId === shift.id &&
        e.message.includes(`(${updatedHandover.id})`) &&
        e.message.includes('Entregue por'),
    );
    const nextTrail = alreadyLogged
      ? item.auditTrail
      : [
          ...item.auditTrail,
          {
            id: `AUD-${Date.now()}-${item.id}-del`,
            atIso: nowIso,
            timezone: shift.timezone,
            shiftId: shift.id,
            shiftLabel: `Entrega ${shift.code} → ${updatedHandover.toShiftLabel}`,
            authorName: deliverer,
            type: 'transfer' as const,
            message: `Entregue por ${deliverer} (${updatedHandover.id}) preservando ID ${item.id}. Aguardando recebimento declarado pelo ${updatedHandover.toShiftLabel}.`,
          },
        ];

    return {
      ...item,
      status: 'transferred' as const,
      transferredFromCode: shift.code,
      transferChainShiftIds: uniqueStrings([
        ...item.transferChainShiftIds,
        shift.id,
      ]),
      auditTrail: nextTrail,
      updatedAtIso: nowIso,
    };
  });

  return {
    db: {
      ...db,
      shifts: db.shifts.map((s) => (s.id === shift.id ? updatedShift : s)),
      handovers: db.handovers.map((h) =>
        h.id === updatedHandover.id ? updatedHandover : h,
      ),
      pendingItems: updatedPendingItems,
      updatedAtIso: nowIso,
    },
    handover: updatedHandover,
    shift: updatedShift,
  };
}

/**
 * STAGE 3: delivered -> received
 * Independent act by the incoming shift operator declaring receipt with their
 * own name and timestamp. Strictly rejects self-receipt by the deliverer.
 */
export function confirmReceiptInDb(
  db: ShiftRecordDatabase,
  input: {
    shiftId: string;
    receivedByName: string;
    receiverReviewed: boolean;
    receiverNotes?: string;
    nowIso?: string;
  },
): { db: ShiftRecordDatabase; handover: HandoverRecord; shift: Shift } {
  const shift = db.shifts.find((s) => s.id === input.shiftId);
  if (!shift) {
    throw new DomainValidationError('Turno não encontrado para confirmação de recebimento.');
  }
  const handover = getHandoverForShift(db, shift.id);
  if (!handover) {
    throw new DomainValidationError(
      'Nenhuma entrega registrada para este turno.',
    );
  }
  if (handover.status === 'received' || shift.status === 'received') {
    throw new DomainValidationError(
      'O recebimento desta passagem já foi confirmado anteriormente.',
    );
  }
  if (!canTransitionHandover(handover.status, 'received') || shift.status !== 'awaiting_receipt') {
    throw new DomainValidationError(
      'A passagem precisa estar entregue e aguardando recebimento antes de ser confirmada.',
    );
  }
  if (!input.receiverReviewed) {
    throw new DomainValidationError(
      'Confirme que revisou as ocorrências e pendências antes de declarar o recebimento.',
    );
  }

  const receiver = input.receivedByName.trim();
  if (receiver.length < 2) {
    throw new DomainValidationError(
      'Informe o nome declarado de quem recebe o turno (mínimo 2 caracteres).',
    );
  }

  if (
    handover.deliveredByName &&
    normalizePersonName(receiver) === normalizePersonName(handover.deliveredByName)
  ) {
    throw new DomainValidationError(
      'O entregador não pode declarar recebimento em nome do próximo turno. Informe a identidade declarada do operador que está recebendo.',
    );
  }

  const nowIso = input.nowIso ?? new Date().toISOString();

  // Guarantee receipt timestamp is independent and not before delivery
  const deliveredMs = handover.deliveredAtIso
    ? new Date(handover.deliveredAtIso).getTime()
    : 0;
  const nowMs = new Date(nowIso).getTime();
  const safeReceivedAtIso =
    Number.isFinite(deliveredMs) && nowMs < deliveredMs
      ? handover.deliveredAtIso!
      : nowIso;

  const updatedHandover: HandoverRecord = {
    ...handover,
    status: 'received',
    receivedByName: receiver,
    receivedAtIso: safeReceivedAtIso,
    receiverReviewed: true,
    receiverNotes: (input.receiverNotes ?? '').trim(),
    updatedAtIso: safeReceivedAtIso,
  };

  const updatedShift: Shift = {
    ...shift,
    status: 'received',
  };

  const transferredIds = uniqueStrings(updatedHandover.transferredPendingIds);
  const updatedPendingItems = db.pendingItems.map((item) => {
    if (!transferredIds.includes(item.id)) return item;
    const alreadyLogged = item.auditTrail.some(
      (e) =>
        e.type === 'transfer' &&
        e.shiftId === shift.id &&
        e.message.includes(`(${updatedHandover.id})`) &&
        e.message.includes('Recebimento declarado'),
    );
    const nextTrail = alreadyLogged
      ? item.auditTrail
      : [
          ...item.auditTrail,
          {
            id: `AUD-${Date.now()}-${item.id}-rec`,
            atIso: safeReceivedAtIso,
            timezone: shift.timezone,
            shiftId: shift.id,
            shiftLabel: `Recebimento ${updatedHandover.toShiftLabel}`,
            authorName: receiver,
            type: 'transfer' as const,
            message: `Recebimento declarado por ${receiver} (${updatedHandover.id}) com ID ${item.id} preservado.`,
          },
        ];

    return {
      ...item,
      auditTrail: nextTrail,
      updatedAtIso: safeReceivedAtIso,
    };
  });

  return {
    db: {
      ...db,
      shifts: db.shifts.map((s) => (s.id === shift.id ? updatedShift : s)),
      handovers: db.handovers.map((h) =>
        h.id === updatedHandover.id ? updatedHandover : h,
      ),
      pendingItems: updatedPendingItems,
      updatedAtIso: safeReceivedAtIso,
    },
    handover: updatedHandover,
    shift: updatedShift,
  };
}

export type PendingFilterId = 'abertas' | 'transferidas' | 'concluidas' | 'arquivadas';

export function filterPendingItems(
  items: PendingItem[],
  filter: PendingFilterId | 'todos',
  query = '',
): PendingItem[] {
  const q = searchKey(query.trim());
  return items.filter((item) => {
    const matchFilter =
      filter === 'todos' ||
      (filter === 'abertas' &&
        (item.status === 'open' || item.status === 'transferred')) ||
      (filter === 'transferidas' && item.status === 'transferred') ||
      (filter === 'concluidas' && item.status === 'done') ||
      (filter === 'arquivadas' && item.status === 'archived');

    if (!matchFilter) return false;
    if (!q) return true;

    const hay = searchKey([
      item.id,
      item.title,
      item.description,
      item.owner,
      item.originShiftCode,
      item.externalRef,
    ]
      .join(' '));
    return hay.includes(q);
  });
}

export type HistoryFilterId = 'todos' | 'noturno' | 'abertos' | 'entregues';

export function filterHistoryShifts(
  db: ShiftRecordDatabase,
  filter: HistoryFilterId,
  query = '',
): Shift[] {
  const q = searchKey(query.trim());
  const shifts = db.shifts.filter((shift) => {
    return (
      filter === 'todos' ||
      (filter === 'noturno' && shift.crossesMidnight) ||
      (filter === 'abertos' &&
        (shift.status === 'open' || shift.status === 'awaiting_receipt')) ||
      (filter === 'entregues' &&
        (shift.status === 'awaiting_receipt' || shift.status === 'received'))
    );
  });
  const byStart = (a: Shift, b: Shift) => b.startIso.localeCompare(a.startIso);
  if (!q || !shifts.length) return shifts.sort(byStart);

  // Índices locais à consulta. Preserva a ordem das ocorrências e pendências da base.
  const handovers = new Map<string, (typeof db.handovers)[number]>();
  for (const h of db.handovers) {
    if (!handovers.has(h.id)) handovers.set(h.id, h);
  }
  const occurrences = new Map<string, string[]>();
  const pendingByShift = new Map<Shift, string[]>();
  const targets = new Map<string, string[][]>();
  for (const shift of shifts) {
    occurrences.set(shift.id, []);
    const titles: string[] = [];
    pendingByShift.set(shift, titles);
    for (const id of new Set(shift.linkedPendingIds)) {
      const lists = targets.get(id);
      if (lists) lists.push(titles);
      else targets.set(id, [titles]);
    }
  }
  for (const o of db.occurrences) {
    occurrences.get(o.shiftId)?.push(`${o.id} ${o.title} ${o.description}`);
  }
  for (const p of db.pendingItems) {
    const lists = targets.get(p.id);
    if (!lists) continue;
    const text = `${p.id} ${p.title} ${p.owner}`;
    for (const list of lists) list.push(text);
  }
  return shifts.filter((shift) => {
    const handover = shift.handoverId ? handovers.get(shift.handoverId) : null;
    const pendingIds = shift.linkedPendingIds.join(' ');
    const pendingTitles = pendingByShift.get(shift)?.join(' ') ?? '';
    const hay = searchKey([
      shift.id,
      shift.code,
      shift.label,
      shift.area,
      shift.operatorName,
      shift.receivedFromLabel ?? '',
      handover?.receivedByName ?? '',
      handover?.deliveredByName ?? '',
      handover?.reviewedByName ?? '',
      pendingIds,
      pendingTitles,
      occurrences.get(shift.id)?.join(' ') ?? '',
    ]
      .join(' '));

    return hay.includes(q);
  }).sort(byStart);
}

function csvEscape(value: string | number | boolean | null | undefined): string {
  let str = String(value ?? '');
  // Guard against spreadsheet formula injection on untrusted text values
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r;]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/** Generates a UTF-8 CSV report with BOM and separate delivery/receipt columns. */
export function exportCsvReport(
  db: ShiftRecordDatabase,
  scopeShiftId?: string,
): string {
  const targetShifts = scopeShiftId
    ? db.shifts.filter((s) => s.id === scopeShiftId)
    : db.shifts.slice().sort((a, b) => b.startIso.localeCompare(a.startIso));

  if (targetShifts.length === 0) {
    throw new DomainValidationError(
      scopeShiftId
        ? `Turno "${scopeShiftId}" não encontrado para exportação CSV.`
        : 'Não há turnos registrados para exportar no relatório CSV.',
    );
  }

  const header = [
    'Tipo',
    'ID',
    'Turno',
    'Area',
    'CruzaMeiaNoite',
    'DataHora',
    'Fuso',
    'Status',
    'Responsavel',
    'Impacto',
    'Titulo',
    'Detalhes',
    'EntregaDeclarada',
    'RecebimentoDeclarado',
  ];

  const rows: string[] = [header.join(';')];

  for (const shift of targetShifts) {
    const handover = shift.handoverId
      ? db.handovers.find((h) => h.id === shift.handoverId)
      : null;

    const statusLabel =
      shift.status === 'open'
        ? 'Aberto'
        : shift.status === 'awaiting_receipt'
          ? 'Entregue (aguardando recebimento)'
          : 'Recebido';

    rows.push(
      [
        'TURNO',
        shift.id,
        shift.label,
        shift.area,
        shift.crossesMidnight ? 'Sim' : 'Não',
        `${formatTimestamp(shift.startIso, shift.timezone, 'short')} -> ${formatTimestamp(shift.endIso, shift.timezone, 'short')}`,
        shift.timezone,
        statusLabel,
        shift.operatorName,
        '',
        shift.label,
        shift.receivedFromLabel ? `Recebido de: ${shift.receivedFromLabel}` : '',
        handover?.deliveredByName && handover.deliveredAtIso
          ? `${handover.deliveredByName} (${formatTimestamp(handover.deliveredAtIso, handover.timezone, 'short')})`
          : '',
        handover?.receivedByName && handover.receivedAtIso
          ? `${handover.receivedByName} (${formatTimestamp(handover.receivedAtIso, handover.timezone, 'short')})`
          : '',
      ]
        .map(csvEscape)
        .join(';'),
    );

    const occs = getShiftOccurrences(db, shift.id, 'asc');
    for (const occ of occs) {
      rows.push(
        [
          'OCORRENCIA',
          occ.id,
          shift.code,
          shift.area,
          occ.afterMidnight ? 'PosMeiaNoite' : 'MesmoDia',
          formatTimestamp(occ.occurredAtIso, occ.timezone, 'full'),
          occ.timezone,
          occ.category,
          occ.authorName,
          '',
          occ.title,
          occ.description,
          '',
          '',
        ]
          .map(csvEscape)
          .join(';'),
      );
    }

    const linkedIds = new Set(shift.linkedPendingIds);
    const pends = db.pendingItems.filter(
      (p) => p.currentShiftId === shift.id || linkedIds.has(p.id),
    );
    for (const p of pends) {
      rows.push(
        [
          'PENDENCIA',
          p.id,
          shift.code,
          shift.area,
          '',
          formatTimestamp(p.deadlineIso, p.timezone, 'full'),
          p.timezone,
          p.status,
          p.owner,
          IMPACT_LABEL_MAP[p.impact],
          p.title,
          `${p.description}${p.externalRef ? ` | Ref: ${p.externalRef}` : ''}`,
          '',
          '',
        ]
          .map(csvEscape)
          .join(';'),
      );
    }
  }

  return `\uFEFF${rows.join('\n')}`;
}

export const MAX_BACKUP_BYTES = 5 * 1024 * 1024; // 5 MB local backup ceiling

const UNSAFE_JSON_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_JSON_DEPTH = 24;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function assertSafeJsonTree(value: unknown, depth = 0): void {
  if (depth > MAX_JSON_DEPTH) {
    throw new DomainValidationError(
      'Backup rejeitado: profundidade estrutural excessiva no arquivo JSON.',
    );
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      assertSafeJsonTree(item, depth + 1);
    }
    return;
  }
  if (value && typeof value === 'object') {
    for (const key of Object.getOwnPropertyNames(value)) {
      if (UNSAFE_JSON_KEYS.has(key)) {
        throw new DomainValidationError(
          `Backup rejeitado por conter chave não confiável ("${key}").`,
        );
      }
      assertSafeJsonTree((value as Record<string, unknown>)[key], depth + 1);
    }
  }
}

export function validateBackupFileSize(byteSize: number): void {
  if (!Number.isFinite(byteSize) || byteSize <= 0) {
    throw new DomainValidationError('O arquivo de backup selecionado está vazio.');
  }
  if (byteSize > MAX_BACKUP_BYTES) {
    throw new DomainValidationError(
      'Backup excede o limite de segurança de 5 MB para importação local.',
    );
  }
}

function sanitizeTimezone(value: unknown): TimezoneId {
  if (value === 'America/Manaus' || value === 'UTC') return value;
  return 'America/Sao_Paulo';
}

function sanitizeTemplateId(value: unknown): ShiftTemplateId {
  if (value === 'C' || value === 'A' || value === 'B') return value;
  throw new DomainValidationError('Backup inválido: templateId de turno desconhecido.');
}

function sanitizeOccurrenceCategory(value: unknown): OccurrenceCategory {
  if (
    value === 'Operação' ||
    value === 'Ajuste de processo' ||
    value === 'Manutenção' ||
    value === 'Inspeção'
  ) {
    return value;
  }
  return 'Operação';
}

function sanitizePendingImpact(value: unknown): PendingImpact {
  if (value === 'alto' || value === 'medio' || value === 'baixo') return value;
  return 'medio';
}

function sanitizePendingStatus(value: unknown): PendingStatus {
  if (
    value === 'open' ||
    value === 'transferred' ||
    value === 'done' ||
    value === 'archived'
  ) {
    return value;
  }
  throw new DomainValidationError('Backup inválido: status de pendência desconhecido.');
}

function requireNonEmptyString(value: unknown, fieldLabel: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new DomainValidationError(`Backup inválido: campo obrigatório "${fieldLabel}" ausente.`);
  }
  return value.trim();
}

function requireValidIso(value: unknown, fieldLabel: string): string {
  if (typeof value !== 'string' || Number.isNaN(new Date(value).getTime())) {
    throw new DomainValidationError(`Backup inválido: timestamp inválido em "${fieldLabel}".`);
  }
  return value;
}

function sanitizeOptionalIso(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  if (Number.isNaN(new Date(value).getTime())) {
    throw new DomainValidationError('Backup inválido: timestamp opcional corrompido.');
  }
  return value;
}

function sanitizeStringArray(value: unknown, fieldLabel: string): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    throw new DomainValidationError(`Backup inválido: lista esperada em "${fieldLabel}".`);
  }
  const out: string[] = [];
  for (const entry of value) {
    if (typeof entry !== 'string' || !entry.trim()) {
      throw new DomainValidationError(`Backup inválido: item inválido em "${fieldLabel}".`);
    }
    out.push(entry.trim());
  }
  return uniqueStrings(out);
}

function sanitizeChangesArray(
  value: unknown,
): Array<{ field: string; from: string; to: string }> | undefined {
  if (!Array.isArray(value)) return undefined;
  return value
    .filter(isPlainRecord)
    .map((c) => ({
      field: typeof c.field === 'string' ? c.field : '',
      from: typeof c.from === 'string' ? c.from : '',
      to: typeof c.to === 'string' ? c.to : '',
    }));
}

export function createBackupPackage(
  db: ShiftRecordDatabase,
  nowIso: string = new Date().toISOString(),
): BackupPackage {
  const fieldRecords = db.fieldRecords ?? [];
  const fieldDrafts = db.fieldDrafts ?? [];
  return {
    app: 'shift-report-desk',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    exportedAtIso: nowIso,
    timezone: db.settings.timezone,
    counts: {
      shifts: db.shifts.length,
      occurrences: db.occurrences.length,
      pendingItems: db.pendingItems.length,
      handovers: db.handovers.length,
      interventions: db.interventions.length,
      evidences: db.evidences.length,
      reports: db.reports.length,
      fieldRecords: fieldRecords.length,
      fieldDrafts: fieldDrafts.length,
    },
    data: {
      ...db,
      fieldRecords,
      fieldDrafts,
      schemaVersion: CURRENT_SCHEMA_VERSION,
    },
  };
}

function sanitizeEvidenceRole(value: unknown): EvidencePhotoRole {
  if (
    value === 'before' ||
    value === 'after' ||
    value === 'reference' ||
    value === 'overflow_detail'
  ) {
    return value;
  }
  return 'reference';
}

function sanitizeA4Status(value: unknown): A4OverflowStatus {
  if (
    value === 'fits' ||
    value === 'blocked_overflow' ||
    value === 'pending_layout_engine'
  ) {
    return value;
  }
  return 'pending_layout_engine';
}

/** Upgrades a v1/v2/v3 database snapshot safely, reconstructing allowed fields and enforcing integrity. */
export function migrateDatabaseToCurrent(raw: unknown): ShiftRecordDatabase {
  if (!isPlainRecord(raw)) {
    throw new DomainValidationError('Estrutura de dados inválida para migração.');
  }
  assertSafeJsonTree(raw);

  const data = raw as Partial<ShiftRecordDatabase> & {
    schemaVersion?: unknown;
    shifts?: unknown;
    occurrences?: unknown;
    pendingItems?: unknown;
    handovers?: unknown;
    interventions?: unknown;
    evidences?: unknown;
    reports?: unknown;
  };

  if (
    data.schemaVersion !== undefined &&
    data.schemaVersion !== 1 &&
    data.schemaVersion !== 2 &&
    data.schemaVersion !== CURRENT_SCHEMA_VERSION
  ) {
    throw new DomainValidationError(
      `Versão interna de schema não suportada (${String(data.schemaVersion)}).`,
    );
  }

  if (
    !Array.isArray(data.shifts) ||
    !Array.isArray(data.occurrences) ||
    !Array.isArray(data.pendingItems) ||
    !Array.isArray(data.handovers)
  ) {
    throw new DomainValidationError('Estrutura de dados inválida para migração.');
  }

  const migratedShifts: Shift[] = data.shifts.map((rawShift) => {
    if (!isPlainRecord(rawShift)) {
      throw new DomainValidationError('Backup inválido: registro de turno malformado.');
    }
    const id = requireNonEmptyString(rawShift.id, 'shift.id');
    const templateId = sanitizeTemplateId(rawShift.templateId);
    const tpl = SHIFT_TEMPLATES[templateId];
    const startIso = requireValidIso(rawShift.startIso, `shift(${id}).startIso`);
    const endIso = requireValidIso(rawShift.endIso, `shift(${id}).endIso`);
    if (new Date(endIso).getTime() <= new Date(startIso).getTime()) {
      throw new DomainValidationError(
        `Backup inválido: turno ${id} possui término anterior ou igual ao início.`,
      );
    }
    const timezone = sanitizeTimezone(rawShift.timezone);
    const rawStatus = rawShift.status;
    let status: ShiftStatus;
    if (rawStatus === 'open') status = 'open';
    else if (rawStatus === 'awaiting_receipt') status = 'awaiting_receipt';
    else if (rawStatus === 'received' || rawStatus === 'delivered') status = 'received';
    else {
      throw new DomainValidationError(
        `Backup inválido: status desconhecido em turno ${id}.`,
      );
    }

    return {
      id,
      code: typeof rawShift.code === 'string' && rawShift.code.trim() ? rawShift.code.trim() : tpl.code,
      templateId,
      label: typeof rawShift.label === 'string' && rawShift.label.trim() ? rawShift.label.trim() : tpl.label,
      area: requireNonEmptyString(rawShift.area, `shift(${id}).area`),
      startIso,
      endIso,
      timezone,
      crossesMidnight:
        typeof rawShift.crossesMidnight === 'boolean'
          ? rawShift.crossesMidnight
          : doesCrossMidnight(startIso, endIso, timezone),
      operatorName: requireNonEmptyString(rawShift.operatorName, `shift(${id}).operatorName`),
      receivedFromShiftId:
        typeof rawShift.receivedFromShiftId === 'string' && rawShift.receivedFromShiftId.trim()
          ? rawShift.receivedFromShiftId.trim()
          : null,
      receivedFromLabel:
        typeof rawShift.receivedFromLabel === 'string' && rawShift.receivedFromLabel.trim()
          ? rawShift.receivedFromLabel.trim()
          : null,
      status,
      linkedPendingIds: sanitizeStringArray(rawShift.linkedPendingIds, `shift(${id}).linkedPendingIds`),
      handoverId:
        typeof rawShift.handoverId === 'string' && rawShift.handoverId.trim()
          ? rawShift.handoverId.trim()
          : null,
      equipmentTags: Array.isArray(rawShift.equipmentTags)
        ? sanitizeStringArray(rawShift.equipmentTags, `shift(${id}).equipmentTags`)
        : undefined,
      isDemo: Boolean(rawShift.isDemo),
      createdAtIso: sanitizeOptionalIso(rawShift.createdAtIso) ?? startIso,
    };
  });

  const migratedOccurrences: Occurrence[] = data.occurrences.map((rawOcc) => {
    if (!isPlainRecord(rawOcc)) {
      throw new DomainValidationError('Backup inválido: ocorrência malformada.');
    }
    const id = requireNonEmptyString(rawOcc.id, 'occurrence.id');
    const shiftId = requireNonEmptyString(rawOcc.shiftId, `occurrence(${id}).shiftId`);
    const occurredAtIso = requireValidIso(rawOcc.occurredAtIso, `occurrence(${id}).occurredAtIso`);
    const timezone = sanitizeTimezone(rawOcc.timezone);
    const rawRevisions = Array.isArray(rawOcc.revisions) ? rawOcc.revisions : [];
    const revisions = rawRevisions.map((rev, idx) => {
      if (!isPlainRecord(rev)) {
        throw new DomainValidationError(
          `Backup inválido: revisão ${idx + 1} malformada na ocorrência ${id}.`,
        );
      }
      return {
        id:
          typeof rev.id === 'string' && rev.id.trim()
            ? rev.id.trim()
            : `REV-${id}-${idx + 1}`,
        atIso: requireValidIso(rev.atIso, `occurrence(${id}).revisions[${idx}].atIso`),
        author:
          typeof rev.author === 'string' && rev.author.trim()
            ? rev.author.trim()
            : 'Operador',
        timezone: sanitizeTimezone(rev.timezone),
        summary: typeof rev.summary === 'string' ? rev.summary : 'Edição registrada',
        changes: sanitizeChangesArray(rev.changes),
      };
    });

    return {
      id,
      shiftId,
      title: requireNonEmptyString(rawOcc.title, `occurrence(${id}).title`),
      description:
        typeof rawOcc.description === 'string'
          ? rawOcc.description
          : '',
      category: sanitizeOccurrenceCategory(rawOcc.category),
      occurredAtIso,
      timezone,
      authorName:
        typeof rawOcc.authorName === 'string' && rawOcc.authorName.trim()
          ? rawOcc.authorName.trim()
          : 'Operador',
      afterMidnight: Boolean(rawOcc.afterMidnight),
      equipmentTag:
        typeof rawOcc.equipmentTag === 'string' && rawOcc.equipmentTag.trim()
          ? rawOcc.equipmentTag.trim()
          : undefined,
      linkedPendingId:
        typeof rawOcc.linkedPendingId === 'string' && rawOcc.linkedPendingId.trim()
          ? rawOcc.linkedPendingId.trim()
          : null,
      linkedReportId:
        typeof rawOcc.linkedReportId === 'string' && rawOcc.linkedReportId.trim()
          ? rawOcc.linkedReportId.trim()
          : null,
      revisions,
      isDemo: Boolean(rawOcc.isDemo),
      createdAtIso: sanitizeOptionalIso(rawOcc.createdAtIso) ?? occurredAtIso,
    };
  });

  const migratedPendingItems: PendingItem[] = data.pendingItems.map((rawPending) => {
    if (!isPlainRecord(rawPending)) {
      throw new DomainValidationError('Backup inválido: pendência malformada.');
    }
    const id = requireNonEmptyString(rawPending.id, 'pending.id');
    const deadlineIso = requireValidIso(rawPending.deadlineIso, `pending(${id}).deadlineIso`);
    const originShiftId = requireNonEmptyString(
      rawPending.originShiftId,
      `pending(${id}).originShiftId`,
    );
    const currentShiftId = requireNonEmptyString(
      rawPending.currentShiftId,
      `pending(${id}).currentShiftId`,
    );
    const status = sanitizePendingStatus(rawPending.status);
    const timezone = sanitizeTimezone(rawPending.timezone);
    const rawTrail = Array.isArray(rawPending.auditTrail) ? rawPending.auditTrail : [];
    const auditTrail = rawTrail.map((entry, idx) => {
      if (!isPlainRecord(entry)) {
        throw new DomainValidationError(
          `Backup inválido: histórico ${idx + 1} malformado na pendência ${id}.`,
        );
      }
      const entryType =
        entry.type === 'created' ||
        entry.type === 'transfer' ||
        entry.type === 'note' ||
        entry.type === 'edit' ||
        entry.type === 'status'
          ? entry.type
          : 'note';
      return {
        id:
          typeof entry.id === 'string' && entry.id.trim()
            ? entry.id.trim()
            : `AUD-${id}-${idx + 1}`,
        atIso: requireValidIso(entry.atIso, `pending(${id}).auditTrail[${idx}].atIso`),
        timezone: sanitizeTimezone(entry.timezone),
        shiftId:
          typeof entry.shiftId === 'string' && entry.shiftId.trim()
            ? entry.shiftId.trim()
            : originShiftId,
        shiftLabel:
          typeof entry.shiftLabel === 'string' && entry.shiftLabel.trim()
            ? entry.shiftLabel.trim()
            : 'Turno',
        authorName:
          typeof entry.authorName === 'string' && entry.authorName.trim()
            ? entry.authorName.trim()
            : 'Operador',
        type: entryType,
        message: typeof entry.message === 'string' ? entry.message : '',
        changes: sanitizeChangesArray(entry.changes),
      };
    });

    return {
      id,
      title: requireNonEmptyString(rawPending.title, `pending(${id}).title`),
      description:
        typeof rawPending.description === 'string' ? rawPending.description : '',
      impact: sanitizePendingImpact(rawPending.impact),
      status,
      owner:
        typeof rawPending.owner === 'string' && rawPending.owner.trim()
          ? rawPending.owner.trim()
          : 'A definir',
      deadlineIso,
      timezone,
      externalRef:
        typeof rawPending.externalRef === 'string' ? rawPending.externalRef : '',
      equipmentTag:
        typeof rawPending.equipmentTag === 'string' && rawPending.equipmentTag.trim()
          ? rawPending.equipmentTag.trim()
          : undefined,
      sourceOccurrenceId:
        typeof rawPending.sourceOccurrenceId === 'string' && rawPending.sourceOccurrenceId.trim()
          ? rawPending.sourceOccurrenceId.trim()
          : null,
      sourceReportId:
        typeof rawPending.sourceReportId === 'string' && rawPending.sourceReportId.trim()
          ? rawPending.sourceReportId.trim()
          : null,
      originShiftId,
      originShiftCode:
        typeof rawPending.originShiftCode === 'string' && rawPending.originShiftCode.trim()
          ? rawPending.originShiftCode.trim()
          : 'Turno',
      currentShiftId,
      transferChainShiftIds: sanitizeStringArray(
        rawPending.transferChainShiftIds,
        `pending(${id}).transferChainShiftIds`,
      ),
      transferredFromCode:
        typeof rawPending.transferredFromCode === 'string' && rawPending.transferredFromCode.trim()
          ? rawPending.transferredFromCode.trim()
          : null,
      concludedBy:
        status === 'done' &&
        typeof rawPending.concludedBy === 'string' &&
        rawPending.concludedBy.trim()
          ? rawPending.concludedBy.trim()
          : null,
      concludedAtIso:
        status === 'done' ? sanitizeOptionalIso(rawPending.concludedAtIso) : null,
      concludedInShiftCode:
        status === 'done' &&
        typeof rawPending.concludedInShiftCode === 'string' &&
        rawPending.concludedInShiftCode.trim()
          ? rawPending.concludedInShiftCode.trim()
          : null,
      auditTrail,
      isDemo: Boolean(rawPending.isDemo),
      createdAtIso: sanitizeOptionalIso(rawPending.createdAtIso) ?? deadlineIso,
      updatedAtIso: sanitizeOptionalIso(rawPending.updatedAtIso) ?? deadlineIso,
    };
  });

  const migratedHandovers: HandoverRecord[] = data.handovers.map((rawHandover) => {
    if (!isPlainRecord(rawHandover)) {
      throw new DomainValidationError('Backup inválido: registro de passagem malformado.');
    }
    const id = requireNonEmptyString(rawHandover.id, 'handover.id');
    const fromShiftId = requireNonEmptyString(
      rawHandover.fromShiftId,
      `handover(${id}).fromShiftId`,
    );
    const fromShiftCode = requireNonEmptyString(
      rawHandover.fromShiftCode,
      `handover(${id}).fromShiftCode`,
    );
    const legacyConfirmedAtIso = sanitizeOptionalIso(rawHandover.confirmedAtIso);
    const deliveredAtIso =
      sanitizeOptionalIso(rawHandover.deliveredAtIso) ?? legacyConfirmedAtIso;
    const deliveredByName =
      typeof rawHandover.deliveredByName === 'string' && rawHandover.deliveredByName.trim()
        ? rawHandover.deliveredByName.trim()
        : null;
    const receivedByName =
      typeof rawHandover.receivedByName === 'string' && rawHandover.receivedByName.trim()
        ? rawHandover.receivedByName.trim()
        : null;
    const hasReceived = Boolean(receivedByName);
    const rawStatus = rawHandover.status;
    let status: HandoverStatus = 'draft';
    if (
      rawStatus === 'draft' ||
      rawStatus === 'reviewed' ||
      rawStatus === 'delivered' ||
      rawStatus === 'received'
    ) {
      status = rawStatus;
    } else if (rawStatus === undefined) {
      if (hasReceived) status = 'received';
      else if (deliveredAtIso) status = 'delivered';
      else if (rawHandover.reviewedOccurrences && rawHandover.reviewedPending) {
        status = 'reviewed';
      }
    } else {
      throw new DomainValidationError(
        `Backup inválido: status de passagem desconhecido em ${id}.`,
      );
    }

    const receivedAtIso = hasReceived
      ? (sanitizeOptionalIso(rawHandover.receivedAtIso) ?? deliveredAtIso ?? null)
      : null;

    return {
      id,
      fromShiftId,
      fromShiftCode,
      toShiftLabel:
        typeof rawHandover.toShiftLabel === 'string' && rawHandover.toShiftLabel.trim()
          ? rawHandover.toShiftLabel.trim()
          : 'Turno seguinte',
      status,
      timezone: sanitizeTimezone(rawHandover.timezone),
      reviewedByName:
        typeof rawHandover.reviewedByName === 'string' && rawHandover.reviewedByName.trim()
          ? rawHandover.reviewedByName.trim()
          : deliveredByName,
      reviewedAtIso: sanitizeOptionalIso(rawHandover.reviewedAtIso) ?? deliveredAtIso,
      reviewedOccurrences: Boolean(rawHandover.reviewedOccurrences),
      reviewedPending: Boolean(rawHandover.reviewedPending),
      notes: typeof rawHandover.notes === 'string' ? rawHandover.notes : '',
      deliveredByName,
      deliveredAtIso,
      occurrenceCount:
        typeof rawHandover.occurrenceCount === 'number' &&
        Number.isFinite(rawHandover.occurrenceCount) &&
        rawHandover.occurrenceCount >= 0
          ? rawHandover.occurrenceCount
          : 0,
      transferredPendingIds: sanitizeStringArray(
        rawHandover.transferredPendingIds,
        `handover(${id}).transferredPendingIds`,
      ),
      receivedByName,
      receivedAtIso,
      receiverReviewed: Boolean(rawHandover.receiverReviewed ?? hasReceived),
      receiverNotes:
        typeof rawHandover.receiverNotes === 'string' ? rawHandover.receiverNotes : '',
      isDemo: Boolean(rawHandover.isDemo),
      updatedAtIso:
        sanitizeOptionalIso(rawHandover.updatedAtIso) ??
        receivedAtIso ??
        deliveredAtIso ??
        new Date().toISOString(),
    };
  });

  const rawInterventions = Array.isArray(data.interventions) ? data.interventions : [];
  const migratedInterventions: FieldIntervention[] = rawInterventions.map((rawInt) => {
    if (!isPlainRecord(rawInt)) {
      throw new DomainValidationError('Backup inválido: intervenção de campo malformada.');
    }
    const id = requireNonEmptyString(rawInt.id, 'intervention.id');
    const createdAtIso =
      sanitizeOptionalIso(rawInt.createdAtIso) ??
      sanitizeOptionalIso(rawInt.occurredAtIso) ??
      new Date().toISOString();
    return {
      id,
      title: requireNonEmptyString(rawInt.title, `intervention(${id}).title`),
      summary: typeof rawInt.summary === 'string' ? rawInt.summary : '',
      area: typeof rawInt.area === 'string' ? rawInt.area.trim() : '',
      equipmentTag:
        typeof rawInt.equipmentTag === 'string' ? rawInt.equipmentTag.trim() : '',
      shiftId:
        typeof rawInt.shiftId === 'string' && rawInt.shiftId.trim()
          ? rawInt.shiftId.trim()
          : null,
      sourceOccurrenceId:
        typeof rawInt.sourceOccurrenceId === 'string' && rawInt.sourceOccurrenceId.trim()
          ? rawInt.sourceOccurrenceId.trim()
          : null,
      linkedPendingId:
        typeof rawInt.linkedPendingId === 'string' && rawInt.linkedPendingId.trim()
          ? rawInt.linkedPendingId.trim()
          : null,
      linkedReportId:
        typeof rawInt.linkedReportId === 'string' && rawInt.linkedReportId.trim()
          ? rawInt.linkedReportId.trim()
          : null,
      evidenceIds: sanitizeStringArray(rawInt.evidenceIds, `intervention(${id}).evidenceIds`),
      performedByName:
        typeof rawInt.performedByName === 'string' && rawInt.performedByName.trim()
          ? rawInt.performedByName.trim()
          : 'Operador',
      occurredAtIso: sanitizeOptionalIso(rawInt.occurredAtIso),
      timezone: sanitizeTimezone(rawInt.timezone),
      locationLabel:
        typeof rawInt.locationLabel === 'string' && rawInt.locationLabel.trim()
          ? rawInt.locationLabel.trim()
          : null,
      isDemo: Boolean(rawInt.isDemo),
      createdAtIso,
      updatedAtIso: sanitizeOptionalIso(rawInt.updatedAtIso) ?? createdAtIso,
    };
  });

  const rawEvidences = Array.isArray(data.evidences) ? data.evidences : [];
  const migratedEvidences: EvidenceAttachment[] = rawEvidences.map((rawEv) => {
    if (!isPlainRecord(rawEv)) {
      throw new DomainValidationError('Backup inválido: evidência anexada malformada.');
    }
    const id = requireNonEmptyString(rawEv.id, 'evidence.id');
    const rawConsent: Record<string, unknown> = isPlainRecord(rawEv.consent)
      ? rawEv.consent
      : {};
    const rawGps = isPlainRecord(rawEv.gpsCoords) ? rawEv.gpsCoords : null;
    const gpsCoords =
      rawGps &&
      typeof rawGps.latitude === 'number' &&
      Number.isFinite(rawGps.latitude) &&
      typeof rawGps.longitude === 'number' &&
      Number.isFinite(rawGps.longitude)
        ? {
            latitude: rawGps.latitude,
            longitude: rawGps.longitude,
            accuracyMeters:
              typeof rawGps.accuracyMeters === 'number' &&
              Number.isFinite(rawGps.accuracyMeters)
                ? rawGps.accuracyMeters
                : undefined,
          }
        : null;

    return {
      id,
      role: sanitizeEvidenceRole(rawEv.role),
      caption: typeof rawEv.caption === 'string' ? rawEv.caption : '',
      mimeType:
        typeof rawEv.mimeType === 'string' && rawEv.mimeType.trim()
          ? rawEv.mimeType.trim()
          : 'application/octet-stream',
      byteSize:
        typeof rawEv.byteSize === 'number' &&
        Number.isFinite(rawEv.byteSize) &&
        rawEv.byteSize >= 0
          ? rawEv.byteSize
          : 0,
      dataUrlOrBlobKey:
        typeof rawEv.dataUrlOrBlobKey === 'string' ? rawEv.dataUrlOrBlobKey : '',
      capturedAtIso: sanitizeOptionalIso(rawEv.capturedAtIso),
      timezone: sanitizeTimezone(rawEv.timezone),
      locationLabel:
        typeof rawEv.locationLabel === 'string' && rawEv.locationLabel.trim()
          ? rawEv.locationLabel.trim()
          : null,
      gpsCoords,
      consent: {
        cameraConsent: Boolean(rawConsent.cameraConsent),
        gpsConsent: Boolean(rawConsent.gpsConsent),
        consentedAtIso: sanitizeOptionalIso(rawConsent.consentedAtIso),
      },
      shiftId:
        typeof rawEv.shiftId === 'string' && rawEv.shiftId.trim()
          ? rawEv.shiftId.trim()
          : null,
      equipmentTag:
        typeof rawEv.equipmentTag === 'string' && rawEv.equipmentTag.trim()
          ? rawEv.equipmentTag.trim()
          : undefined,
      interventionId:
        typeof rawEv.interventionId === 'string' && rawEv.interventionId.trim()
          ? rawEv.interventionId.trim()
          : null,
      reportId:
        typeof rawEv.reportId === 'string' && rawEv.reportId.trim()
          ? rawEv.reportId.trim()
          : null,
      isDemo: Boolean(rawEv.isDemo),
      createdAtIso:
        sanitizeOptionalIso(rawEv.createdAtIso) ?? new Date().toISOString(),
    };
  });

  const rawReports = Array.isArray(data.reports) ? data.reports : [];
  const migratedReports: OnePageReport[] = rawReports.map((rawRpt) => {
    if (!isPlainRecord(rawRpt)) {
      throw new DomainValidationError('Backup inválido: relatório A4 malformado.');
    }
    const id = requireNonEmptyString(rawRpt.id, 'report.id');
    const createdAtIso =
      sanitizeOptionalIso(rawRpt.createdAtIso) ?? new Date().toISOString();
    const rawRevisions = Array.isArray(rawRpt.revisions) ? rawRpt.revisions : [];
    const revisions = rawRevisions.map((rev, idx) => {
      if (!isPlainRecord(rev)) {
        throw new DomainValidationError(
          `Backup inválido: revisão ${idx + 1} malformada no relatório ${id}.`,
        );
      }
      return {
        id:
          typeof rev.id === 'string' && rev.id.trim()
            ? rev.id.trim()
            : `REV-${id}-${idx + 1}`,
        atIso: requireValidIso(rev.atIso, `report(${id}).revisions[${idx}].atIso`),
        author:
          typeof rev.author === 'string' && rev.author.trim()
            ? rev.author.trim()
            : 'Operador',
        timezone: sanitizeTimezone(rev.timezone),
        summary: typeof rev.summary === 'string' ? rev.summary : 'Edição registrada',
        changes: sanitizeChangesArray(rev.changes),
      };
    });

    return {
      id,
      templateId:
        typeof rawRpt.templateId === 'string' && rawRpt.templateId.trim()
          ? rawRpt.templateId.trim()
          : 'default',
      title: requireNonEmptyString(rawRpt.title, `report(${id}).title`),
      summary: typeof rawRpt.summary === 'string' ? rawRpt.summary : '',
      area: typeof rawRpt.area === 'string' ? rawRpt.area.trim() : '',
      equipmentTag:
        typeof rawRpt.equipmentTag === 'string' ? rawRpt.equipmentTag.trim() : '',
      shiftId:
        typeof rawRpt.shiftId === 'string' && rawRpt.shiftId.trim()
          ? rawRpt.shiftId.trim()
          : null,
      interventionId:
        typeof rawRpt.interventionId === 'string' && rawRpt.interventionId.trim()
          ? rawRpt.interventionId.trim()
          : null,
      sourceOccurrenceId:
        typeof rawRpt.sourceOccurrenceId === 'string' && rawRpt.sourceOccurrenceId.trim()
          ? rawRpt.sourceOccurrenceId.trim()
          : null,
      linkedPendingId:
        typeof rawRpt.linkedPendingId === 'string' && rawRpt.linkedPendingId.trim()
          ? rawRpt.linkedPendingId.trim()
          : null,
      evidenceIds: sanitizeStringArray(rawRpt.evidenceIds, `report(${id}).evidenceIds`),
      overflowEvidenceIds: sanitizeStringArray(
        rawRpt.overflowEvidenceIds,
        `report(${id}).overflowEvidenceIds`,
      ),
      a4Status: sanitizeA4Status(rawRpt.a4Status),
      a4OverflowReason:
        typeof rawRpt.a4OverflowReason === 'string' && rawRpt.a4OverflowReason.trim()
          ? rawRpt.a4OverflowReason.trim()
          : null,
      authorName:
        typeof rawRpt.authorName === 'string' && rawRpt.authorName.trim()
          ? rawRpt.authorName.trim()
          : 'Operador',
      timezone: sanitizeTimezone(rawRpt.timezone),
      revisions,
      isDemo: Boolean(rawRpt.isDemo),
      createdAtIso,
      updatedAtIso: sanitizeOptionalIso(rawRpt.updatedAtIso) ?? createdAtIso,
    };
  });

  // Enforce unique IDs across all top-level collections
  assertUniqueIds(migratedShifts, 'turnos');
  assertUniqueIds(migratedOccurrences, 'ocorrências');
  assertUniqueIds(migratedPendingItems, 'pendências');
  assertUniqueIds(migratedHandovers, 'passagens');
  assertUniqueIds(migratedInterventions, 'intervenções');
  assertUniqueIds(migratedEvidences, 'evidências');
  assertUniqueIds(migratedReports, 'relatórios');

  // Enforce referential integrity (reject orphan references)
  const shiftIds = new Set(migratedShifts.map((s) => s.id));
  const occurrenceIds = new Set(migratedOccurrences.map((o) => o.id));
  const pendingIds = new Set(migratedPendingItems.map((p) => p.id));
  const handoverIds = new Set(migratedHandovers.map((h) => h.id));
  const interventionIds = new Set(migratedInterventions.map((i) => i.id));
  const evidenceIds = new Set(migratedEvidences.map((e) => e.id));
  const reportIds = new Set(migratedReports.map((r) => r.id));

  for (const s of migratedShifts) {
    if (s.handoverId && !handoverIds.has(s.handoverId)) {
      throw new DomainValidationError(
        `Backup inválido: turno ${s.id} referencia passagem órfã "${s.handoverId}".`,
      );
    }
    if (s.receivedFromShiftId && !shiftIds.has(s.receivedFromShiftId)) {
      throw new DomainValidationError(
        `Backup inválido: turno ${s.id} referencia turno anterior órfão "${s.receivedFromShiftId}".`,
      );
    }
    for (const pid of s.linkedPendingIds) {
      if (!pendingIds.has(pid)) {
        throw new DomainValidationError(
          `Backup inválido: turno ${s.id} referencia pendência órfã "${pid}".`,
        );
      }
    }
  }

  for (const occ of migratedOccurrences) {
    if (!shiftIds.has(occ.shiftId)) {
      throw new DomainValidationError(
        `Backup inválido: ocorrência ${occ.id} referencia turno órfão "${occ.shiftId}".`,
      );
    }
    if (occ.linkedPendingId && !pendingIds.has(occ.linkedPendingId)) {
      throw new DomainValidationError(
        `Backup inválido: ocorrência ${occ.id} referencia pendência órfã "${occ.linkedPendingId}".`,
      );
    }
    if (occ.linkedReportId && !reportIds.has(occ.linkedReportId)) {
      throw new DomainValidationError(
        `Backup inválido: ocorrência ${occ.id} referencia relatório órfão "${occ.linkedReportId}".`,
      );
    }
  }

  for (const p of migratedPendingItems) {
    if (!shiftIds.has(p.originShiftId)) {
      throw new DomainValidationError(
        `Backup inválido: pendência ${p.id} referencia turno de origem órfão "${p.originShiftId}".`,
      );
    }
    if (!shiftIds.has(p.currentShiftId)) {
      throw new DomainValidationError(
        `Backup inválido: pendência ${p.id} referencia turno atual órfão "${p.currentShiftId}".`,
      );
    }
    if (p.sourceOccurrenceId && !occurrenceIds.has(p.sourceOccurrenceId)) {
      throw new DomainValidationError(
        `Backup inválido: pendência ${p.id} referencia ocorrência de origem órfã "${p.sourceOccurrenceId}".`,
      );
    }
    if (p.sourceReportId && !reportIds.has(p.sourceReportId)) {
      throw new DomainValidationError(
        `Backup inválido: pendência ${p.id} referencia relatório de origem órfão "${p.sourceReportId}".`,
      );
    }
    for (const chainShiftId of p.transferChainShiftIds) {
      if (!shiftIds.has(chainShiftId)) {
        throw new DomainValidationError(
          `Backup inválido: pendência ${p.id} referencia turno órfão "${chainShiftId}" na cadeia de transferência.`,
        );
      }
    }
  }

  for (const h of migratedHandovers) {
    if (!shiftIds.has(h.fromShiftId)) {
      throw new DomainValidationError(
        `Backup inválido: passagem ${h.id} referencia turno órfão "${h.fromShiftId}".`,
      );
    }
    for (const pid of h.transferredPendingIds) {
      if (!pendingIds.has(pid)) {
        throw new DomainValidationError(
          `Backup inválido: passagem ${h.id} referencia pendência órfã "${pid}".`,
        );
      }
    }
    if (h.status === 'delivered' || h.status === 'received') {
      if (!h.deliveredByName || h.deliveredByName.length < 2 || !h.deliveredAtIso) {
        throw new DomainValidationError(
          `Backup inválido: passagem ${h.id} marcada como entregue sem autor ou horário de entrega.`,
        );
      }
    }
    if (h.status === 'received') {
      if (!h.receivedByName || h.receivedByName.length < 2 || !h.receivedAtIso) {
        throw new DomainValidationError(
          `Backup inválido: passagem ${h.id} marcada como recebida sem autor ou horário de recebimento.`,
        );
      }
      if (normalizePersonName(h.receivedByName) === normalizePersonName(h.deliveredByName!)) {
        throw new DomainValidationError(
          `Backup inválido: passagem ${h.id} possui o mesmo operador declarado na entrega e no recebimento.`,
        );
      }
    }
  }

  for (const item of migratedInterventions) {
    if (item.shiftId && !shiftIds.has(item.shiftId)) {
      throw new DomainValidationError(
        `Backup inválido: intervenção ${item.id} referencia turno órfão "${item.shiftId}".`,
      );
    }
    if (item.sourceOccurrenceId && !occurrenceIds.has(item.sourceOccurrenceId)) {
      throw new DomainValidationError(
        `Backup inválido: intervenção ${item.id} referencia ocorrência órfã "${item.sourceOccurrenceId}".`,
      );
    }
    if (item.linkedPendingId && !pendingIds.has(item.linkedPendingId)) {
      throw new DomainValidationError(
        `Backup inválido: intervenção ${item.id} referencia pendência órfã "${item.linkedPendingId}".`,
      );
    }
    if (item.linkedReportId && !reportIds.has(item.linkedReportId)) {
      throw new DomainValidationError(
        `Backup inválido: intervenção ${item.id} referencia relatório órfão "${item.linkedReportId}".`,
      );
    }
    for (const evId of item.evidenceIds) {
      if (!evidenceIds.has(evId)) {
        throw new DomainValidationError(
          `Backup inválido: intervenção ${item.id} referencia evidência órfã "${evId}".`,
        );
      }
    }
  }

  for (const ev of migratedEvidences) {
    if (ev.shiftId && !shiftIds.has(ev.shiftId)) {
      throw new DomainValidationError(
        `Backup inválido: evidência ${ev.id} referencia turno órfão "${ev.shiftId}".`,
      );
    }
    if (ev.interventionId && !interventionIds.has(ev.interventionId)) {
      throw new DomainValidationError(
        `Backup inválido: evidência ${ev.id} referencia intervenção órfã "${ev.interventionId}".`,
      );
    }
    if (ev.reportId && !reportIds.has(ev.reportId)) {
      throw new DomainValidationError(
        `Backup inválido: evidência ${ev.id} referencia relatório órfão "${ev.reportId}".`,
      );
    }
  }

  for (const rpt of migratedReports) {
    if (rpt.shiftId && !shiftIds.has(rpt.shiftId)) {
      throw new DomainValidationError(
        `Backup inválido: relatório ${rpt.id} referencia turno órfão "${rpt.shiftId}".`,
      );
    }
    if (rpt.interventionId && !interventionIds.has(rpt.interventionId)) {
      throw new DomainValidationError(
        `Backup inválido: relatório ${rpt.id} referencia intervenção órfã "${rpt.interventionId}".`,
      );
    }
    if (rpt.sourceOccurrenceId && !occurrenceIds.has(rpt.sourceOccurrenceId)) {
      throw new DomainValidationError(
        `Backup inválido: relatório ${rpt.id} referencia ocorrência órfã "${rpt.sourceOccurrenceId}".`,
      );
    }
    if (rpt.linkedPendingId && !pendingIds.has(rpt.linkedPendingId)) {
      throw new DomainValidationError(
        `Backup inválido: relatório ${rpt.id} referencia pendência órfã "${rpt.linkedPendingId}".`,
      );
    }
    for (const evId of rpt.evidenceIds) {
      if (!evidenceIds.has(evId)) {
        throw new DomainValidationError(
          `Backup inválido: relatório ${rpt.id} referencia evidência órfã "${evId}".`,
        );
      }
    }
    for (const evId of rpt.overflowEvidenceIds) {
      if (!evidenceIds.has(evId)) {
        throw new DomainValidationError(
          `Backup inválido: relatório ${rpt.id} referencia evidência excedente órfã "${evId}".`,
        );
      }
    }
  }

  const openShiftsCount = migratedShifts.filter((s) => s.status === 'open').length;
  const awaitingShiftsCount = migratedShifts.filter(
    (s) => s.status === 'awaiting_receipt',
  ).length;
  if (openShiftsCount > 1) {
    throw new DomainValidationError(
      'Backup inválido: há mais de um turno com status "open" simultaneamente.',
    );
  }
  if (awaitingShiftsCount > 1) {
    throw new DomainValidationError(
      'Backup inválido: há mais de um turno aguardando recebimento simultaneamente.',
    );
  }
  if (openShiftsCount > 0 && awaitingShiftsCount > 0) {
    throw new DomainValidationError(
      'Backup inválido: não pode existir turno aberto enquanto há turno aguardando recebimento.',
    );
  }

  const rawSettings: Record<string, unknown> = isPlainRecord(data.settings)
    ? data.settings
    : {};
  const safeSettings: AppSettings = {
    timezone: sanitizeTimezone(rawSettings.timezone),
    defaultNightSchedule:
      typeof rawSettings.defaultNightSchedule === 'string' &&
      rawSettings.defaultNightSchedule.trim()
        ? rawSettings.defaultNightSchedule.trim()
        : '22:00 → 06:00 (Cruza meia-noite)',
    defaultArea:
      typeof rawSettings.defaultArea === 'string' &&
      rawSettings.defaultArea.trim()
        ? rawSettings.defaultArea.trim()
        : 'Unidade Utilidades / Linha 02',
    language: rawSettings.language === 'en' ? 'en' : 'pt-BR',
    theme:
      rawSettings.theme === 'dark' || rawSettings.theme === 'system'
        ? rawSettings.theme
        : 'light',
    defaultStripExif:
      rawSettings.defaultStripExif === undefined
        ? true
        : Boolean(rawSettings.defaultStripExif),
    lastBackupAt:
      typeof rawSettings.lastBackupAt === 'string'
        ? rawSettings.lastBackupAt
        : undefined,
    lastBackupHash:
      typeof rawSettings.lastBackupHash === 'string'
        ? rawSettings.lastBackupHash
        : undefined,
    fieldSeedVersion:
      typeof rawSettings.fieldSeedVersion === 'number'
        ? rawSettings.fieldSeedVersion
        : undefined,
    onboardingChoice:
      rawSettings.onboardingChoice === 'demo' || rawSettings.onboardingChoice === 'empty'
        ? rawSettings.onboardingChoice
        : undefined,
  };

  const migratedFieldRecords = sanitizeFieldRecordsArray(
    (data as { fieldRecords?: unknown }).fieldRecords,
    false,
  );
  const migratedFieldDrafts = sanitizeFieldRecordsArray(
    (data as { fieldDrafts?: unknown }).fieldDrafts,
    true,
  );
  assertUniqueIds(migratedFieldRecords, 'relatórios de campo A4');
  assertUniqueIds(migratedFieldDrafts, 'rascunhos de campo A4');

  const rawDrafts: Record<string, unknown> = isPlainRecord(data.drafts)
    ? data.drafts
    : {};
  const rawOpenDraft = isPlainRecord(rawDrafts.openShift)
    ? rawDrafts.openShift
    : null;
  const rawOccDraft = isPlainRecord(rawDrafts.occurrence)
    ? rawDrafts.occurrence
    : null;

  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    shifts: migratedShifts,
    occurrences: migratedOccurrences,
    pendingItems: migratedPendingItems,
    handovers: migratedHandovers,
    interventions: migratedInterventions,
    evidences: migratedEvidences,
    reports: migratedReports,
    fieldRecords: migratedFieldRecords,
    fieldDrafts: migratedFieldDrafts,
    settings: safeSettings,
    drafts: {
      openShift:
        rawOpenDraft &&
        (rawOpenDraft.templateId === 'C' ||
          rawOpenDraft.templateId === 'A' ||
          rawOpenDraft.templateId === 'B')
          ? {
              templateId: rawOpenDraft.templateId,
              area:
                typeof rawOpenDraft.area === 'string' ? rawOpenDraft.area : '',
              startLocal:
                typeof rawOpenDraft.startLocal === 'string'
                  ? rawOpenDraft.startLocal
                  : '',
              endLocal:
                typeof rawOpenDraft.endLocal === 'string'
                  ? rawOpenDraft.endLocal
                  : '',
              openerName:
                typeof rawOpenDraft.openerName === 'string'
                  ? rawOpenDraft.openerName
                  : '',
              savedAtIso:
                sanitizeOptionalIso(rawOpenDraft.savedAtIso) ??
                new Date().toISOString(),
            }
          : null,
      occurrence: rawOccDraft
        ? {
            title:
              typeof rawOccDraft.title === 'string' ? rawOccDraft.title : '',
            description:
              typeof rawOccDraft.description === 'string'
                ? rawOccDraft.description
                : '',
            category: sanitizeOccurrenceCategory(rawOccDraft.category),
            occurredLocal:
              typeof rawOccDraft.occurredLocal === 'string'
                ? rawOccDraft.occurredLocal
                : '',
            savedAtIso:
              sanitizeOptionalIso(rawOccDraft.savedAtIso) ??
              new Date().toISOString(),
          }
        : null,
    },
    updatedAtIso:
      sanitizeOptionalIso(data.updatedAtIso) ?? new Date().toISOString(),
    ...(typeof data.revision === 'number' &&
    Number.isInteger(data.revision) &&
    data.revision >= 0
      ? { revision: data.revision }
      : {}),
  };
}

function sanitizeFieldRecordsArray(rawList: unknown, forceDraft: boolean): FieldRecord[] {
  if (rawList === undefined) return [];
  if (!Array.isArray(rawList)) {
    throw new DomainValidationError('Backup inválido: lista fieldRecords malformada.');
  }
  return rawList.map((raw) => {
    if (!isPlainRecord(raw)) {
      throw new DomainValidationError('Backup inválido: registro de campo A4 malformado.');
    }
    const id = requireNonEmptyString(raw.id, 'fieldRecord.id');
    const evidencesRaw = Array.isArray(raw.evidences) ? raw.evidences : [];
    const evidences: FieldEvidenceItem[] = evidencesRaw.map((ev, idx) => {
      if (!isPlainRecord(ev)) {
        throw new DomainValidationError(
          `Backup inválido: evidência ${idx + 1} malformada no relatório ${id}.`,
        );
      }
      return {
        id: requireNonEmptyString(ev.id, `fieldRecord(${id}).evidences[${idx}].id`),
        recordId: typeof ev.recordId === 'string' && ev.recordId.trim() ? ev.recordId : id,
        blobId: requireNonEmptyString(ev.blobId, `fieldRecord(${id}).evidences[${idx}].blobId`),
        originalFileName:
          typeof ev.originalFileName === 'string' && ev.originalFileName.trim()
            ? ev.originalFileName
            : `${ev.id}.jpg`,
        mimeType:
          typeof ev.mimeType === 'string' && ev.mimeType.trim()
            ? ev.mimeType
            : 'image/jpeg',
        sizeBytes: typeof ev.sizeBytes === 'number' && Number.isFinite(ev.sizeBytes) ? ev.sizeBytes : 0,
        width: typeof ev.width === 'number' && Number.isFinite(ev.width) ? ev.width : 1280,
        height: typeof ev.height === 'number' && Number.isFinite(ev.height) ? ev.height : 960,
        role: ev.role === 'before' || ev.role === 'after' || ev.role === 'annex' ? ev.role : 'annex',
        caption: typeof ev.caption === 'string' ? ev.caption : '',
        capturedAt: typeof ev.capturedAt === 'string' ? ev.capturedAt : new Date().toISOString(),
        timestampOrigin:
          ev.timestampOrigin === 'device' || ev.timestampOrigin === 'manual' || ev.timestampOrigin === 'exif'
            ? ev.timestampOrigin
            : 'device',
        includeInA4: Boolean(ev.includeInA4),
        sha256: typeof ev.sha256 === 'string' ? ev.sha256 : '',
        fallbackUrl: typeof ev.fallbackUrl === 'string' ? ev.fallbackUrl : undefined,
        createdAt: typeof ev.createdAt === 'string' ? ev.createdAt : new Date().toISOString(),
      };
    });
    const checklistRaw = Array.isArray(raw.checklist) ? raw.checklist : [];
    const checklist = checklistRaw
      .filter(isPlainRecord)
      .map((item, idx) => ({
        id: typeof item.id === 'string' ? item.id : `c${idx + 1}`,
        label: typeof item.label === 'string' ? item.label : '',
        checked: Boolean(item.checked),
      }));
    const rawGeo = isPlainRecord(raw.geoLocation) ? raw.geoLocation : null;
    const status = forceDraft
      ? 'draft'
      : raw.status === 'a4-ok' ||
          raw.status === 'overflow' ||
          raw.status === 'exported' ||
          raw.status === 'draft'
        ? raw.status
        : 'a4-ok';

    return {
      id,
      title: typeof raw.title === 'string' ? raw.title : requireNonEmptyString(raw.equipment, `fieldRecord(${id}).equipment`),
      equipment: requireNonEmptyString(raw.equipment, `fieldRecord(${id}).equipment`),
      locationLabel: typeof raw.locationLabel === 'string' ? raw.locationLabel : '',
      templateId: typeof raw.templateId === 'string' ? raw.templateId : 'tpl-atendimento-geral',
      responsibleName: typeof raw.responsibleName === 'string' ? raw.responsibleName : 'Operador',
      responsibleRole: typeof raw.responsibleRole === 'string' ? raw.responsibleRole : '',
      occurredAt: typeof raw.occurredAt === 'string' ? raw.occurredAt : new Date().toISOString(),
      timestampOrigin:
        raw.timestampOrigin === 'device' || raw.timestampOrigin === 'manual' || raw.timestampOrigin === 'exif'
          ? raw.timestampOrigin
          : 'device',
      observations: typeof raw.observations === 'string' ? raw.observations : '',
      actionsExecuted: typeof raw.actionsExecuted === 'string' ? raw.actionsExecuted : '',
      recommendations: typeof raw.recommendations === 'string' ? raw.recommendations : '',
      annexNotes: typeof raw.annexNotes === 'string' ? raw.annexNotes : '',
      geoLocation:
        rawGeo &&
        typeof rawGeo.latitude === 'number' &&
        typeof rawGeo.longitude === 'number'
          ? {
              latitude: rawGeo.latitude,
              longitude: rawGeo.longitude,
              accuracyMeters:
                typeof rawGeo.accuracyMeters === 'number' ? rawGeo.accuracyMeters : 0,
              capturedAt:
                typeof rawGeo.capturedAt === 'string'
                  ? rawGeo.capturedAt
                  : new Date().toISOString(),
              consentGranted: Boolean(rawGeo.consentGranted),
            }
          : undefined,
      evidences,
      checklist,
      stripExifOnExport:
        raw.stripExifOnExport === undefined ? true : Boolean(raw.stripExifOnExport),
      status,
      isDemo: Boolean(raw.isDemo),
      packageHash: typeof raw.packageHash === 'string' ? raw.packageHash : '',
      lastExportedAt:
        typeof raw.lastExportedAt === 'string' ? raw.lastExportedAt : undefined,
      lastExportKind:
        raw.lastExportKind === 'PDF' || raw.lastExportKind === 'ZIP'
          ? raw.lastExportKind
          : undefined,
      shiftId:
        typeof raw.shiftId === 'string' && raw.shiftId.trim() ? raw.shiftId.trim() : null,
      shiftCode:
        typeof raw.shiftCode === 'string' && raw.shiftCode.trim()
          ? raw.shiftCode.trim()
          : null,
      sourceOccurrenceId:
        typeof raw.sourceOccurrenceId === 'string' && raw.sourceOccurrenceId.trim()
          ? raw.sourceOccurrenceId.trim()
          : null,
      linkedPendingId:
        typeof raw.linkedPendingId === 'string' && raw.linkedPendingId.trim()
          ? raw.linkedPendingId.trim()
          : null,
      equipmentTag:
        typeof raw.equipmentTag === 'string' && raw.equipmentTag.trim()
          ? raw.equipmentTag.trim()
          : undefined,
      createdAt:
        typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
      updatedAt:
        typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
    };
  });
}

function assertUniqueIds(items: Array<{ id: string }>, label: string): void {
  const seen = new Set<string>();
  for (const item of items) {
    if (!item || typeof item.id !== 'string' || !item.id.trim()) {
      throw new DomainValidationError(`Registro inválido em ${label}: ID ausente.`);
    }
    if (seen.has(item.id)) {
      throw new DomainValidationError(
        `Backup inválido: ID duplicado "${item.id}" encontrado em ${label}.`,
      );
    }
    seen.add(item.id);
  }
}

export function parseAndValidateBackup(rawJson: string): BackupPackage {
  if (typeof rawJson !== 'string' || !rawJson.trim()) {
    throw new DomainValidationError('O arquivo de backup selecionado está vazio.');
  }
  const byteLength =
    typeof TextEncoder !== 'undefined'
      ? new TextEncoder().encode(rawJson).length
      : rawJson.length * 2;
  validateBackupFileSize(byteLength);

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new DomainValidationError(
      'O arquivo selecionado não é um JSON válido.',
    );
  }

  if (!isPlainRecord(parsed)) {
    throw new DomainValidationError('Estrutura de backup inválida.');
  }
  assertSafeJsonTree(parsed);

  const pkg = parsed as Partial<BackupPackage>;
  if (pkg.app !== 'shift-record' && pkg.app !== 'shift-report-desk') {
    throw new DomainValidationError(
      'Arquivo incompatível: este JSON não foi gerado pelo Shift Record ou Shift Report Desk.',
    );
  }
  if (
    pkg.schemaVersion !== 1 &&
    pkg.schemaVersion !== 2 &&
    pkg.schemaVersion !== CURRENT_SCHEMA_VERSION
  ) {
    throw new DomainValidationError(
      `Versão de schema não suportada (${String(pkg.schemaVersion)}). Esperado: 1, 2 ou ${CURRENT_SCHEMA_VERSION}.`,
    );
  }

  const data = pkg.data as Partial<ShiftRecordDatabase> | undefined;
  if (!isPlainRecord(data)) {
    throw new DomainValidationError('Backup sem bloco "data".');
  }
  if (
    !Array.isArray(data.shifts) ||
    !Array.isArray(data.occurrences) ||
    !Array.isArray(data.pendingItems) ||
    !Array.isArray(data.handovers)
  ) {
    throw new DomainValidationError(
      'Backup incompleto: listas obrigatórias ausentes (shifts, occurrences, pendingItems, handovers).',
    );
  }

  const migrated = migrateDatabaseToCurrent(data);

  return {
    app: 'shift-report-desk',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    exportedAtIso:
      sanitizeOptionalIso(pkg.exportedAtIso) ?? new Date().toISOString(),
    timezone: migrated.settings.timezone,
    counts: {
      shifts: migrated.shifts.length,
      occurrences: migrated.occurrences.length,
      pendingItems: migrated.pendingItems.length,
      handovers: migrated.handovers.length,
      interventions: migrated.interventions.length,
      evidences: migrated.evidences.length,
      reports: migrated.reports.length,
      fieldRecords: migrated.fieldRecords?.length ?? 0,
      fieldDrafts: migrated.fieldDrafts?.length ?? 0,
    },
    data: migrated,
  };
}

// Apenas para busca livre. Preserve a grafia original nos registros e nas exportações.
function searchKey(value: string): string {
  return value.toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u2010-\u2014\u2212]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

export function generateFieldReportId(db: ShiftRecordDatabase): string {
  const allIds = [
    ...(db.fieldRecords ?? []).map((r) => r.id),
    ...(db.fieldDrafts ?? []).map((d) => d.id),
  ];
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
 * Builds a pre-filled Field A4 draft linked by stable ID to an Occurrence without
 * duplicating or mutating the originating occurrence.
 */
export function buildFieldRecordDraftFromOccurrence(
  db: ShiftRecordDatabase,
  occurrenceId: string,
): FieldRecord {
  const occ = db.occurrences.find((o) => o.id === occurrenceId);
  if (!occ) {
    throw new DomainValidationError('Ocorrência não encontrada para gerar relatório A4.');
  }
  const shift = db.shifts.find((s) => s.id === occ.shiftId);
  const nowIso = new Date().toISOString();
  return {
    id: generateFieldReportId(db),
    title: occ.title,
    equipment: occ.equipmentTag?.trim() || `${occ.category} · ${shift?.area || db.settings.defaultArea}`,
    equipmentTag: occ.equipmentTag,
    locationLabel: shift?.area || db.settings.defaultArea,
    templateId: 'tpl-atendimento-geral',
    responsibleName: occ.authorName,
    responsibleRole: shift ? `${shift.code}` : 'Operação',
    occurredAt: occ.occurredAtIso,
    timestampOrigin: 'device',
    observations: occ.description,
    actionsExecuted: `Registro originado da ocorrência ${occ.id} (${occ.category}).`,
    recommendations: '',
    annexNotes: '',
    evidences: [],
    checklist: [
      { id: 'c1', label: 'Identificação do equipamento e responsável', checked: true },
      { id: 'c2', label: 'Evidências antes/depois com legenda', checked: false },
      { id: 'c3', label: 'Ações executadas e recomendações', checked: true },
    ],
    stripExifOnExport: db.settings.defaultStripExif ?? true,
    status: 'draft',
    isDemo: false,
    packageHash: '',
    shiftId: shift?.id ?? occ.shiftId,
    shiftCode: shift?.code ?? null,
    sourceOccurrenceId: occ.id,
    linkedPendingId: occ.linkedPendingId ?? null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Builds a pre-filled Field A4 draft linked by stable ID to a PendingItem.
 */
export function buildFieldRecordDraftFromPending(
  db: ShiftRecordDatabase,
  pendingId: string,
): FieldRecord {
  const pending = db.pendingItems.find((p) => p.id === pendingId);
  if (!pending) {
    throw new DomainValidationError('Pendência não encontrada para vincular relatório A4.');
  }
  const shift =
    db.shifts.find((s) => s.id === pending.currentShiftId) ??
    db.shifts.find((s) => s.id === pending.originShiftId);
  const nowIso = new Date().toISOString();
  return {
    id: generateFieldReportId(db),
    title: pending.title,
    equipment: pending.equipmentTag?.trim() || pending.title,
    equipmentTag: pending.equipmentTag,
    locationLabel: shift?.area || db.settings.defaultArea,
    templateId: 'tpl-atendimento-geral',
    responsibleName: pending.owner || shift?.operatorName || 'Operador',
    responsibleRole: shift ? shift.code : pending.originShiftCode,
    occurredAt: nowIso,
    timestampOrigin: 'device',
    observations: pending.description,
    actionsExecuted: '',
    recommendations: `Acompanhamento vinculado à pendência ${pending.id}.`,
    annexNotes: '',
    evidences: [],
    checklist: [
      { id: 'c1', label: 'Identificação do equipamento e responsável', checked: true },
      { id: 'c2', label: 'Evidências antes/depois com legenda', checked: false },
      { id: 'c3', label: 'Ações executadas e recomendações', checked: false },
    ],
    stripExifOnExport: db.settings.defaultStripExif ?? true,
    status: 'draft',
    isDemo: false,
    packageHash: '',
    shiftId: shift?.id ?? pending.currentShiftId,
    shiftCode: shift?.code ?? pending.originShiftCode,
    sourceOccurrenceId: pending.sourceOccurrenceId ?? null,
    linkedPendingId: pending.id,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Spawns a single linked PendingItem from a FieldRecord inside the open shift
 * without duplicating report text, and stamps sourceReportId / linkedPendingId.
 */
export function createPendingFromFieldRecordInDb(
  db: ShiftRecordDatabase,
  recordId: string,
  options?: {
    impact?: PendingImpact;
    owner?: string;
    deadlineIso?: string;
    authorName?: string;
  },
): { db: ShiftRecordDatabase; pending: PendingItem; record: FieldRecord } {
  const rec = (db.fieldRecords ?? []).find((r) => r.id === recordId);
  if (!rec) {
    throw new DomainValidationError('Relatório de campo não encontrado para gerar pendência.');
  }
  if (rec.linkedPendingId) {
    const existingPend = db.pendingItems.find((p) => p.id === rec.linkedPendingId);
    if (existingPend) {
      return { db, pending: existingPend, record: rec };
    }
  }
  const activeShift = getActiveShift(db);
  if (!activeShift) {
    throw new DomainValidationError(
      'Abra um turno antes de gerar uma pendência operacional a partir do relatório A4.',
    );
  }
  const nowIso = new Date().toISOString();
  const defaultDeadline = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString();
  const created = createPendingInDb(db, {
    shiftId: activeShift.id,
    title: rec.title || `Acompanhar: ${rec.equipment}`,
    description:
      rec.recommendations.trim() ||
      rec.observations.trim() ||
      `Pendência originada do relatório A4 ${rec.id}.`,
    impact: options?.impact ?? 'medio',
    owner: options?.owner?.trim() || rec.responsibleName || activeShift.operatorName,
    deadlineIso: options?.deadlineIso ?? defaultDeadline,
    timezone: activeShift.timezone,
    externalRef: rec.id,
    authorName: options?.authorName?.trim() || rec.responsibleName || activeShift.operatorName,
    nowIso,
  });

  const updatedPending: PendingItem = {
    ...created.pending,
    equipmentTag: rec.equipmentTag || rec.equipment,
    sourceReportId: rec.id,
    sourceOccurrenceId: rec.sourceOccurrenceId ?? null,
  };
  const updatedRecord: FieldRecord = {
    ...rec,
    linkedPendingId: updatedPending.id,
    shiftId: rec.shiftId ?? activeShift.id,
    shiftCode: rec.shiftCode ?? activeShift.code,
    updatedAt: nowIso,
  };

  return {
    db: {
      ...created.db,
      pendingItems: created.db.pendingItems.map((p) =>
        p.id === updatedPending.id ? updatedPending : p,
      ),
      fieldRecords: (created.db.fieldRecords ?? []).map((r) =>
        r.id === updatedRecord.id ? updatedRecord : r,
      ),
      updatedAtIso: nowIso,
    },
    pending: updatedPending,
    record: updatedRecord,
  };
}

/**
 * Non-destructive merge of two ShiftRecordDatabases preserving existing IDs and
 * avoiding active-shift collisions (at most 1 open/awaiting shift in result).
 */
export function mergeShiftRecordDatabases(
  currentDb: ShiftRecordDatabase,
  incomingDb: ShiftRecordDatabase,
): {
  db: ShiftRecordDatabase;
  addedCounts: {
    shifts: number;
    occurrences: number;
    pendingItems: number;
    handovers: number;
    fieldRecords: number;
    fieldDrafts: number;
  };
  skippedDuplicateIds: string[];
  conflicts: string[];
} {
  const skippedDuplicateIds: string[] = [];
  const conflicts: string[] = [];

  const hasCurrentLiveShift = currentDb.shifts.some(
    (s) => s.status === 'open' || s.status === 'awaiting_receipt',
  );

  const shiftIdSet = new Set(currentDb.shifts.map((s) => s.id));
  const addedShifts: Shift[] = [];
  for (const s of incomingDb.shifts) {
    if (shiftIdSet.has(s.id)) {
      skippedDuplicateIds.push(s.id);
      continue;
    }
    if ((s.status === 'open' || s.status === 'awaiting_receipt') && hasCurrentLiveShift) {
      conflicts.push(
        `Turno ${s.id} (${s.code}) importado como encerrado/recebido porque já existe um turno ativo local.`,
      );
      addedShifts.push({ ...s, status: 'received' });
    } else {
      addedShifts.push(s);
    }
  }

  const occIdSet = new Set(currentDb.occurrences.map((o) => o.id));
  const addedOccs: Occurrence[] = [];
  for (const o of incomingDb.occurrences) {
    if (occIdSet.has(o.id)) {
      skippedDuplicateIds.push(o.id);
    } else {
      addedOccs.push(o);
    }
  }

  const pendIdSet = new Set(currentDb.pendingItems.map((p) => p.id));
  const addedPends: PendingItem[] = [];
  for (const p of incomingDb.pendingItems) {
    if (pendIdSet.has(p.id)) {
      skippedDuplicateIds.push(p.id);
    } else {
      addedPends.push(p);
    }
  }

  const hndIdSet = new Set(currentDb.handovers.map((h) => h.id));
  const addedHnds: HandoverRecord[] = [];
  for (const h of incomingDb.handovers) {
    if (hndIdSet.has(h.id)) {
      skippedDuplicateIds.push(h.id);
    } else {
      addedHnds.push(h);
    }
  }

  const recIdSet = new Set((currentDb.fieldRecords ?? []).map((r) => r.id));
  const addedFieldRecs: FieldRecord[] = [];
  for (const r of incomingDb.fieldRecords ?? []) {
    if (recIdSet.has(r.id)) {
      skippedDuplicateIds.push(r.id);
    } else {
      addedFieldRecs.push(r);
    }
  }

  const draftIdSet = new Set((currentDb.fieldDrafts ?? []).map((d) => d.id));
  const addedFieldDrafts: FieldRecord[] = [];
  for (const d of incomingDb.fieldDrafts ?? []) {
    if (draftIdSet.has(d.id) || recIdSet.has(d.id)) {
      skippedDuplicateIds.push(d.id);
    } else {
      addedFieldDrafts.push(d);
    }
  }

  const nowIso = new Date().toISOString();
  const mergedDb: ShiftRecordDatabase = {
    ...currentDb,
    shifts: [...currentDb.shifts, ...addedShifts],
    occurrences: [...currentDb.occurrences, ...addedOccs],
    pendingItems: [...currentDb.pendingItems, ...addedPends],
    handovers: [...currentDb.handovers, ...addedHnds],
    fieldRecords: [...(currentDb.fieldRecords ?? []), ...addedFieldRecs],
    fieldDrafts: [...(currentDb.fieldDrafts ?? []), ...addedFieldDrafts],
    updatedAtIso: nowIso,
  };

  return {
    db: mergedDb,
    addedCounts: {
      shifts: addedShifts.length,
      occurrences: addedOccs.length,
      pendingItems: addedPends.length,
      handovers: addedHnds.length,
      fieldRecords: addedFieldRecs.length,
      fieldDrafts: addedFieldDrafts.length,
    },
    skippedDuplicateIds,
    conflicts,
  };
}

export interface RestoreRollbackSnapshot {
  createdAtIso: string;
  label: string;
  database: ShiftRecordDatabase;
}

const ROLLBACK_STORAGE_KEY = 'shift-report-desk-restore-rollback';
let memoryRollbackSnapshot: RestoreRollbackSnapshot | null = null;

export function saveRestoreRollbackSnapshot(
  label: string,
  database: ShiftRecordDatabase,
): RestoreRollbackSnapshot {
  const snapshot: RestoreRollbackSnapshot = {
    createdAtIso: new Date().toISOString(),
    label,
    database: structuredClone(database),
  };
  memoryRollbackSnapshot = snapshot;
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(ROLLBACK_STORAGE_KEY, JSON.stringify(snapshot));
    }
  } catch {
    // Ignore quota failure on optional sessionStorage mirror
  }
  return snapshot;
}

export function getRestoreRollbackSnapshot(): RestoreRollbackSnapshot | null {
  if (memoryRollbackSnapshot) return memoryRollbackSnapshot;
  try {
    if (typeof sessionStorage !== 'undefined') {
      const raw = sessionStorage.getItem(ROLLBACK_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as RestoreRollbackSnapshot;
        if (parsed && parsed.database) {
          parsed.database = migrateDatabaseToCurrent(parsed.database);
          memoryRollbackSnapshot = parsed;
          return parsed;
        }
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function clearRestoreRollbackSnapshot(): void {
  memoryRollbackSnapshot = null;
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(ROLLBACK_STORAGE_KEY);
    }
  } catch {
    // Ignore
  }
}

export interface DemoDataCounts {
  shifts: number;
  occurrences: number;
  pendingItems: number;
  handovers: number;
  fieldRecords: number;
  fieldDrafts: number;
  total: number;
}

/**
 * Returns a clean operational database with zero fictional records and
 * fieldSeedVersion=0 so demo data is never inserted silently.
 */
export function createEmptyDatabase(
  settingsOverride?: Partial<ShiftRecordDatabase['settings']>,
): ShiftRecordDatabase {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    shifts: [],
    occurrences: [],
    pendingItems: [],
    handovers: [],
    interventions: [],
    evidences: [],
    reports: [],
    fieldRecords: [],
    fieldDrafts: [],
    settings: {
      timezone: 'America/Sao_Paulo',
      defaultNightSchedule: '22:00 → 06:00 (Cruza meia-noite)',
      defaultArea: 'Unidade Principal',
      language: 'pt-BR',
      theme: 'system',
      defaultStripExif: true,
      fieldSeedVersion: 0,
      onboardingChoice: 'empty',
      ...settingsOverride,
    },
    drafts: {
      openShift: null,
      occurrence: null,
    },
    updatedAtIso: new Date().toISOString(),
    revision: 0,
  };
}

export function countDemoRecords(db: ShiftRecordDatabase): DemoDataCounts {
  const shifts = db.shifts.filter((s) => s.isDemo).length;
  const occurrences = db.occurrences.filter((o) => o.isDemo).length;
  const pendingItems = db.pendingItems.filter((p) => p.isDemo).length;
  const handovers = db.handovers.filter((h) => h.isDemo).length;
  const fieldRecords = (db.fieldRecords ?? []).filter((r) => r.isDemo).length;
  const fieldDrafts = (db.fieldDrafts ?? []).filter((d) => d.isDemo).length;
  return {
    shifts,
    occurrences,
    pendingItems,
    handovers,
    fieldRecords,
    fieldDrafts,
    total: shifts + occurrences + pendingItems + handovers + fieldRecords + fieldDrafts,
  };
}

/**
 * Removes ONLY records explicitly flagged as `isDemo === true`, preserving
 * all real operational entries and pruning dangling references to removed demo IDs.
 */
export function removeDemoDataOnly(db: ShiftRecordDatabase): {
  db: ShiftRecordDatabase;
  removed: DemoDataCounts;
} {
  const realOccurrences = db.occurrences.filter((o) => !o.isDemo);
  const realPendingItems = db.pendingItems.filter((p) => !p.isDemo);
  const realHandovers = db.handovers.filter((h) => !h.isDemo);

  // Protect any demo shift that holds real operational occurrences, pendings, or handovers
  // so referential integrity is never broken and real entries remain visible.
  const protectedShiftIds = new Set<string>();
  for (const o of realOccurrences) protectedShiftIds.add(o.shiftId);
  for (const p of realPendingItems) {
    protectedShiftIds.add(p.originShiftId);
    protectedShiftIds.add(p.currentShiftId);
  }
  for (const h of realHandovers) protectedShiftIds.add(h.fromShiftId);

  const removedShiftIds = new Set(
    db.shifts
      .filter((s) => s.isDemo && !protectedShiftIds.has(s.id))
      .map((s) => s.id),
  );
  const removedOccIds = new Set(db.occurrences.filter((o) => o.isDemo).map((o) => o.id));
  const removedPendIds = new Set(db.pendingItems.filter((p) => p.isDemo).map((p) => p.id));
  const removedHandoverIds = new Set(db.handovers.filter((h) => h.isDemo).map((h) => h.id));
  const removedReportIds = new Set(db.reports.filter((r) => r.isDemo).map((r) => r.id));

  const shifts = db.shifts
    .filter((s) => !removedShiftIds.has(s.id))
    .map((s) => ({
      ...s,
      isDemo: false,
      receivedFromShiftId:
        s.receivedFromShiftId && removedShiftIds.has(s.receivedFromShiftId)
          ? null
          : s.receivedFromShiftId,
      handoverId:
        s.handoverId && removedHandoverIds.has(s.handoverId) ? null : s.handoverId,
      linkedPendingIds: s.linkedPendingIds.filter((id) => !removedPendIds.has(id)),
    }));

  const occurrences = realOccurrences.map((o) => ({
    ...o,
    linkedPendingId:
      o.linkedPendingId && removedPendIds.has(o.linkedPendingId)
        ? null
        : o.linkedPendingId,
    linkedReportId:
      o.linkedReportId && removedReportIds.has(o.linkedReportId)
        ? null
        : o.linkedReportId,
  }));

  const pendingItems = realPendingItems.map((p) => ({
    ...p,
    sourceOccurrenceId:
      p.sourceOccurrenceId && removedOccIds.has(p.sourceOccurrenceId)
        ? null
        : p.sourceOccurrenceId,
    sourceReportId:
      p.sourceReportId && removedReportIds.has(p.sourceReportId)
        ? null
        : p.sourceReportId,
    transferChainShiftIds: p.transferChainShiftIds.filter(
      (id) => !removedShiftIds.has(id),
    ),
  }));

  const handovers = realHandovers.map((h) => ({
    ...h,
    transferredPendingIds: h.transferredPendingIds.filter(
      (id) => !removedPendIds.has(id),
    ),
  }));

  const cleanFieldItem = (rec: FieldRecord): FieldRecord => ({
    ...rec,
    shiftId: rec.shiftId && removedShiftIds.has(rec.shiftId) ? null : rec.shiftId,
    sourceOccurrenceId:
      rec.sourceOccurrenceId && removedOccIds.has(rec.sourceOccurrenceId)
        ? null
        : rec.sourceOccurrenceId,
    linkedPendingId:
      rec.linkedPendingId && removedPendIds.has(rec.linkedPendingId)
        ? null
        : rec.linkedPendingId,
  });

  const fieldRecords = (db.fieldRecords ?? [])
    .filter((r) => !r.isDemo)
    .map(cleanFieldItem);
  const fieldDrafts = (db.fieldDrafts ?? [])
    .filter((d) => !d.isDemo)
    .map(cleanFieldItem);

  const removedFieldRecordsCount = (db.fieldRecords ?? []).length - fieldRecords.length;
  const removedFieldDraftsCount = (db.fieldDrafts ?? []).length - fieldDrafts.length;
  const removed: DemoDataCounts = {
    shifts: removedShiftIds.size,
    occurrences: removedOccIds.size,
    pendingItems: removedPendIds.size,
    handovers: removedHandoverIds.size,
    fieldRecords: removedFieldRecordsCount,
    fieldDrafts: removedFieldDraftsCount,
    total:
      removedShiftIds.size +
      removedOccIds.size +
      removedPendIds.size +
      removedHandoverIds.size +
      removedFieldRecordsCount +
      removedFieldDraftsCount,
  };

  return {
    db: {
      ...db,
      shifts,
      occurrences,
      pendingItems,
      handovers,
      interventions: db.interventions.filter((i) => !i.isDemo && (!i.shiftId || !removedShiftIds.has(i.shiftId))),
      evidences: db.evidences.filter((e) => !e.isDemo && (!e.shiftId || !removedShiftIds.has(e.shiftId))),
      reports: db.reports.filter((r) => !r.isDemo && (!r.shiftId || !removedShiftIds.has(r.shiftId))),
      fieldRecords,
      fieldDrafts,
      settings: {
        ...db.settings,
        fieldSeedVersion: 0,
        onboardingChoice: 'empty',
      },
      updatedAtIso: new Date().toISOString(),
    },
    removed,
  };
}
