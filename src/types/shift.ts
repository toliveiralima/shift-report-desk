export type TimezoneId = 'America/Sao_Paulo' | 'America/Manaus' | 'UTC';
export type LanguageId = 'pt-BR' | 'en';
export type ThemeMode = 'light' | 'dark' | 'system';

export type ShiftTemplateId = 'C' | 'A' | 'B';
export type ShiftStatus = 'open' | 'awaiting_receipt' | 'received';
export type HandoverStatus = 'draft' | 'reviewed' | 'delivered' | 'received';

export type OccurrenceCategory =
  | 'Operação'
  | 'Ajuste de processo'
  | 'Manutenção'
  | 'Inspeção';

export type PendingImpact = 'alto' | 'medio' | 'baixo';
export type PendingStatus = 'open' | 'transferred' | 'done' | 'archived';

export type ViewId =
  | 'turno-atual'
  | 'passagens'
  | 'ocorrencias'
  | 'pendencias'
  | 'pendencia-detalhe'
  | 'relatorios-campo'
  | 'historico'
  | 'abrir-turno'
  | 'configuracoes';

export interface RevisionEntry {
  id: string;
  atIso: string;
  author: string;
  timezone: TimezoneId;
  summary: string;
  changes?: Array<{
    field: string;
    from: string;
    to: string;
  }>;
}

export interface Shift {
  id: string;
  code: string; // e.g., "Turno B"
  templateId: ShiftTemplateId;
  label: string; // e.g., "Turno B (Noturno)"
  area: string;
  startIso: string; // ISO 8601 UTC instant
  endIso: string; // ISO 8601 UTC instant
  timezone: TimezoneId;
  crossesMidnight: boolean;
  operatorName: string; // Declared name
  receivedFromShiftId: string | null;
  receivedFromLabel: string | null;
  status: ShiftStatus;
  linkedPendingIds: string[]; // IDs linked at open or created/active during shift (no duplicates)
  handoverId: string | null;
  equipmentTags?: string[]; // Optional equipment references linked during shift
  isDemo: boolean;
  createdAtIso: string;
}

export interface Occurrence {
  id: string; // e.g., "OCC-410"
  shiftId: string;
  title: string;
  description: string;
  category: OccurrenceCategory;
  occurredAtIso: string; // ISO 8601 UTC instant
  timezone: TimezoneId;
  authorName: string;
  afterMidnight: boolean;
  equipmentTag?: string; // Optional equipment identifier
  linkedPendingId?: string | null; // Optional link without duplicating data
  linkedReportId?: string | null; // Optional link to generated A4 report
  revisions: RevisionEntry[];
  isDemo: boolean;
  createdAtIso: string;
}

export interface PendingAuditEntry {
  id: string;
  atIso: string;
  timezone: TimezoneId;
  shiftId: string;
  shiftLabel: string;
  authorName: string;
  type: 'created' | 'transfer' | 'note' | 'edit' | 'status';
  message: string;
  changes?: Array<{
    field: string;
    from: string;
    to: string;
  }>;
}

export interface PendingItem {
  id: string; // Persistent unique ID, e.g., "PEND-104"
  title: string;
  description: string;
  impact: PendingImpact;
  status: PendingStatus;
  owner: string;
  deadlineIso: string; // ISO 8601 UTC instant
  timezone: TimezoneId;
  externalRef: string; // Text-only optional reference (e.g., OS-2026-884)
  equipmentTag?: string; // Optional equipment identifier
  sourceOccurrenceId?: string | null; // Originating occurrence if spawned from log
  sourceReportId?: string | null; // Originating A4 field report if spawned from report
  originShiftId: string;
  originShiftCode: string; // e.g., "Turno A"
  currentShiftId: string;
  transferChainShiftIds: string[]; // Ordered unique shift IDs this item has crossed
  transferredFromCode: string | null; // e.g., "Turno A"
  concludedBy: string | null;
  concludedAtIso: string | null;
  concludedInShiftCode: string | null;
  auditTrail: PendingAuditEntry[];
  isDemo: boolean;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface HandoverRecord {
  id: string; // e.g., "HND-201"
  fromShiftId: string;
  fromShiftCode: string;
  toShiftLabel: string; // e.g., "Turno C"
  status: HandoverStatus;
  timezone: TimezoneId;

  // Stage 1: draft -> reviewed (outgoing operator)
  reviewedByName: string | null;
  reviewedAtIso: string | null;
  reviewedOccurrences: boolean;
  reviewedPending: boolean;
  notes: string;

  // Stage 2: reviewed -> delivered (outgoing operator, awaiting receipt)
  deliveredByName: string | null;
  deliveredAtIso: string | null;
  occurrenceCount: number;
  transferredPendingIds: string[];

  // Stage 3: delivered -> received (INDEPENDENT incoming operator)
  receivedByName: string | null;
  receivedAtIso: string | null;
  receiverReviewed: boolean;
  receiverNotes: string;

  isDemo: boolean;
  updatedAtIso: string;
}

/**
 * Field OnePage Report unified domain contracts (Phase 1 architectural interfaces).
 * Populated incrementally when original Field OnePage Report modules are imported.
 */
export type EvidencePhotoRole = 'before' | 'after' | 'reference' | 'overflow_detail';

export interface DeviceCaptureConsent {
  cameraConsent: boolean;
  gpsConsent: boolean;
  consentedAtIso: string | null;
}

export interface EvidenceAttachment {
  id: string; // Stable ID, e.g., "EVD-101"
  role: EvidencePhotoRole;
  caption: string;
  mimeType: string;
  byteSize: number;
  dataUrlOrBlobKey: string;
  capturedAtIso: string | null;
  timezone: TimezoneId;
  locationLabel: string | null;
  gpsCoords?: {
    latitude: number;
    longitude: number;
    accuracyMeters?: number;
  } | null;
  consent: DeviceCaptureConsent;
  shiftId: string | null;
  equipmentTag?: string;
  interventionId: string | null;
  reportId: string | null;
  isDemo: boolean;
  createdAtIso: string;
}

export interface FieldIntervention {
  id: string; // Stable ID, e.g., "INT-101"
  title: string;
  summary: string;
  area: string;
  equipmentTag: string;
  shiftId: string | null;
  sourceOccurrenceId: string | null;
  linkedPendingId: string | null;
  linkedReportId: string | null;
  evidenceIds: string[];
  performedByName: string;
  occurredAtIso: string | null;
  timezone: TimezoneId;
  locationLabel: string | null;
  isDemo: boolean;
  createdAtIso: string;
  updatedAtIso: string;
}

export type A4OverflowStatus =
  | 'fits'
  | 'blocked_overflow'
  | 'pending_layout_engine';

export interface OnePageReport {
  id: string; // Stable ID, e.g., "RPT-101"
  templateId: string;
  title: string;
  summary: string;
  area: string;
  equipmentTag: string;
  shiftId: string | null;
  interventionId: string | null;
  sourceOccurrenceId: string | null;
  linkedPendingId: string | null;
  evidenceIds: string[];
  overflowEvidenceIds: string[];
  a4Status: A4OverflowStatus;
  a4OverflowReason: string | null;
  authorName: string;
  timezone: TimezoneId;
  revisions: RevisionEntry[];
  isDemo: boolean;
  createdAtIso: string;
  updatedAtIso: string;
}

export type FieldTimestampOrigin = 'device' | 'manual' | 'exif';
export type FieldRecordStatus = 'a4-ok' | 'overflow' | 'exported' | 'draft';
export type FieldEvidenceRole = 'before' | 'after' | 'annex';

export interface GeoLocationData {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  capturedAt: string;
  consentGranted: boolean;
}

export interface FieldEvidenceItem {
  id: string;
  recordId: string;
  blobId: string;
  originalFileName: string;
  mimeType: string;
  sizeBytes: number;
  width: number;
  height: number;
  role: FieldEvidenceRole;
  caption: string;
  capturedAt: string;
  timestampOrigin: FieldTimestampOrigin;
  includeInA4: boolean;
  sha256: string;
  fallbackUrl?: string;
  createdAt: string;
}

export interface ChecklistItem {
  id: string;
  label: string;
  checked: boolean;
}

export interface FieldRecord {
  id: string;
  title: string;
  equipment: string;
  locationLabel: string;
  templateId: string;
  responsibleName: string;
  responsibleRole: string;
  occurredAt: string;
  timestampOrigin: FieldTimestampOrigin;
  observations: string;
  actionsExecuted: string;
  recommendations: string;
  annexNotes: string;
  geoLocation?: GeoLocationData;
  evidences: FieldEvidenceItem[];
  checklist: ChecklistItem[];
  stripExifOnExport: boolean;
  status: FieldRecordStatus;
  isDemo: boolean;
  packageHash: string;
  lastExportedAt?: string;
  lastExportKind?: 'PDF' | 'ZIP';
  // Unified relational links with Shift Record (optional, ID-based, zero duplication)
  shiftId?: string | null;
  shiftCode?: string | null;
  sourceOccurrenceId?: string | null;
  linkedPendingId?: string | null;
  equipmentTag?: string;
  revisions?: RevisionEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface TemplateDef {
  id: string;
  category: string;
  title: string;
  titleEn: string;
  description: string;
  descriptionEn: string;
  defaultEquipment: string;
  defaultLocation: string;
  defaultObservations: string;
  defaultActions: string;
  defaultRecommendations: string;
  featured: boolean;
}

export interface A4FitMetrics {
  fits: boolean;
  overflowPx: number;
  overflowMm: number;
  remainingMm: number;
  remainingPercent: number;
  estimatedLinesDelta: number;
  usedPercent: number;
  requiredBottomMm: number;
  safeBottomMm: number;
}

export interface StoredFieldBlob {
  id: string;
  blob: Blob;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  originalFileName: string;
  createdAt: string;
}

export interface BackupManifestFile {
  path: string;
  sha256: string;
  sizeBytes: number;
  mimeType: string;
}

export interface LegacyFieldAppSettings {
  id: 'app-settings';
  locale: LanguageId;
  theme: ThemeMode;
  defaultStripExif: boolean;
  lastBackupAt?: string;
  lastBackupHash?: string;
  seedVersion: number;
}

export interface BackupManifest {
  schemaVersion: 1;
  app: 'Field OnePage Report' | 'Shift Report Desk';
  createdAt: string;
  recordCount: number;
  blobCount: number;
  records: FieldRecord[];
  drafts: FieldRecord[];
  settings: LegacyFieldAppSettings;
  files: BackupManifestFile[];
  shiftDatabase?: ShiftRecordDatabase;
}

export interface RestorePreview {
  sourceKind: 'zip' | 'json';
  manifest: BackupManifest;
  fileHashesVerified: boolean;
  verifiedCount: number;
  failedFiles: string[];
  duplicateIds: string[];
  duplicateDraftIds: string[];
  orphanBlobRefs: string[];
  orphanFiles: string[];
  blobMap: Map<string, Blob>;
}

export interface AppSettings {
  timezone: TimezoneId;
  defaultNightSchedule: string;
  defaultArea: string;
  language: LanguageId;
  theme: ThemeMode;
  defaultStripExif?: boolean;
  lastBackupAt?: string;
  lastBackupHash?: string;
  fieldSeedVersion?: number;
  onboardingChoice?: 'demo' | 'empty';
}

export interface ShiftDraft {
  templateId: ShiftTemplateId;
  area: string;
  startLocal: string;
  endLocal: string;
  openerName: string;
  savedAtIso: string;
}

export interface OccurrenceDraft {
  title: string;
  description: string;
  category: OccurrenceCategory;
  occurredLocal: string;
  savedAtIso: string;
}

export interface ShiftRecordDatabase {
  schemaVersion: number;
  shifts: Shift[];
  occurrences: Occurrence[];
  pendingItems: PendingItem[];
  handovers: HandoverRecord[];
  interventions: FieldIntervention[];
  evidences: EvidenceAttachment[];
  reports: OnePageReport[];
  fieldRecords?: FieldRecord[];
  fieldDrafts?: FieldRecord[];
  settings: AppSettings;
  drafts: {
    openShift: ShiftDraft | null;
    occurrence: OccurrenceDraft | null;
  };
  updatedAtIso: string;
  revision?: number;
}

export type BackupAppIdentifier = 'shift-record' | 'shift-report-desk';

export interface BackupPackage {
  app: BackupAppIdentifier;
  schemaVersion: number;
  exportedAtIso: string;
  timezone: TimezoneId;
  counts: {
    shifts: number;
    occurrences: number;
    pendingItems: number;
    handovers: number;
    interventions?: number;
    evidences?: number;
    reports?: number;
    fieldRecords?: number;
    fieldDrafts?: number;
  };
  data: ShiftRecordDatabase;
}

export const SHIFT_TEMPLATES: Record<
  ShiftTemplateId,
  {
    code: string;
    label: string;
    optionLabel: string;
    startHour: string;
    endHour: string;
    crossesMidnight: boolean;
    nextCode: string;
  }
> = {
  C: {
    code: 'Turno C',
    label: 'Turno C (Manhã)',
    optionLabel: 'Turno C (Manhã · 06:00–14:00)',
    startHour: '06:00',
    endHour: '14:00',
    crossesMidnight: false,
    nextCode: 'Turno A',
  },
  A: {
    code: 'Turno A',
    label: 'Turno A (Vespertino)',
    optionLabel: 'Turno A (Tarde · 14:00–22:00)',
    startHour: '14:00',
    endHour: '22:00',
    crossesMidnight: false,
    nextCode: 'Turno B',
  },
  B: {
    code: 'Turno B',
    label: 'Turno B (Noturno)',
    optionLabel: 'Turno B (Noturno · 22:00–06:00)',
    startHour: '22:00',
    endHour: '06:00',
    crossesMidnight: true,
    nextCode: 'Turno C',
  },
};

export const TIMEZONE_OPTIONS: Array<{
  id: TimezoneId;
  label: string;
  shortOffset: string;
  offsetHours: number;
}> = [
  {
    id: 'America/Sao_Paulo',
    label: 'America/Sao_Paulo (UTC-3)',
    shortOffset: 'UTC-3',
    offsetHours: -3,
  },
  {
    id: 'America/Manaus',
    label: 'America/Manaus (UTC-4)',
    shortOffset: 'UTC-4',
    offsetHours: -4,
  },
  {
    id: 'UTC',
    label: 'UTC (Tempo Universal Coordenado)',
    shortOffset: 'UTC+0',
    offsetHours: 0,
  },
];

export const CURRENT_SCHEMA_VERSION = 3;
