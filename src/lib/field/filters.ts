import type { FieldRecord, FieldRecordStatus } from '../../types/shift.ts';

export type FieldStatusFilter = 'all' | FieldRecordStatus;

export interface OperationalCounts {
  drafts: number;
  ready: number;
  exported: number;
  overflow: number;
  totalRecords: number;
}

/**
 * Pure operational summary strictly derived from real stored field records and drafts.
 */
export function getOperationalCounts(
  records: FieldRecord[],
  drafts: FieldRecord[],
): OperationalCounts {
  const ready = records.filter((r) => r.status === 'a4-ok').length;
  const exported = records.filter((r) => r.status === 'exported').length;
  const overflow = records.filter((r) => r.status === 'overflow').length;
  return {
    drafts: drafts.length,
    ready,
    exported,
    overflow,
    totalRecords: records.length,
  };
}

/**
 * Shared deterministic search & status filter used by Records list/board and tests.
 */
export function filterRecords(
  records: FieldRecord[],
  query: string,
  statusFilter: FieldStatusFilter,
): FieldRecord[] {
  const q = searchKey(query.trim());
  return records.filter((rec) => {
    if (statusFilter !== 'all' && rec.status !== statusFilter) return false;
    if (!q) return true;
    return (
      searchKey(rec.id).includes(q) ||
      searchKey(rec.title).includes(q) ||
      searchKey(rec.equipment).includes(q) ||
      searchKey(rec.locationLabel).includes(q) ||
      searchKey(rec.responsibleName).includes(q) ||
      searchKey(rec.observations).includes(q) ||
      searchKey(rec.equipmentTag ?? '').includes(q) ||
      searchKey(rec.shiftCode ?? '').includes(q) ||
      searchKey(rec.linkedPendingId ?? '').includes(q) ||
      searchKey(rec.sourceOccurrenceId ?? '').includes(q)
    );
  });
}

export function getRouteBackLabel(route: string): string {
  if (route === 'overview') return 'Voltar para Visão & Registros';
  if (route === 'records') return 'Voltar para Registros';
  if (route === 'evidence') return 'Voltar para Evidências';
  if (route === 'templates') return 'Voltar para Modelos';
  return 'Voltar';
}

function searchKey(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u2010-\u2014\u2212]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}
