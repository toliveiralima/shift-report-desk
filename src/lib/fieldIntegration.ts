import type {
  A4OverflowStatus,
  BackupPackage,
  OnePageReport,
  ShiftRecordDatabase,
} from '../types/shift.ts';

export type FieldModuleAvailability = 'awaiting_source' | 'integrated';

export interface FieldRequiredModuleDescriptor {
  id: string;
  name: string;
  expectedTarget: string;
  purpose: string;
  status: FieldModuleAvailability;
}

/**
 * Inventory of Field OnePage Report original modules integrated into Shift Report Desk.
 */
export const FIELD_REQUIRED_MODULES: readonly FieldRequiredModuleDescriptor[] = [
  {
    id: 'CaptureScreen',
    name: 'CaptureScreen',
    expectedTarget: 'src/views/field/FieldCaptureView.tsx',
    purpose:
      'Captura rápida em campo, fotografias antes/depois com legenda e consentimento explícito para câmera/GPS.',
    status: 'integrated',
  },
  {
    id: 'RecordsScreen',
    name: 'RecordsScreen',
    expectedTarget: 'src/views/field/FieldRecordsView.tsx',
    purpose:
      'Listagem, ordenação, quadro Kanban, busca e gerenciamento dos registros A4 e intervenções.',
    status: 'integrated',
  },
  {
    id: 'EditorScreen',
    name: 'EditorScreen',
    expectedTarget: 'src/views/field/FieldEditorView.tsx',
    purpose:
      'Edição estruturada e visualização fiel 210×297 mm (OnePage A4) com bloqueio de excesso e envio para Anexo.',
    status: 'integrated',
  },
  {
    id: 'EvidenceScreen',
    name: 'EvidenceScreen',
    expectedTarget: 'src/views/field/FieldEvidenceView.tsx',
    purpose:
      'Comparação Antes/Depois, legendagem não destrutiva e seleção de até 2 fotos para o A4.',
    status: 'integrated',
  },
  {
    id: 'TemplatesScreen',
    name: 'TemplatesScreen',
    expectedTarget: 'src/views/field/FieldTemplatesView.tsx',
    purpose:
      'Modelos estruturados de relatório técnico de campo integrados à captura.',
    status: 'integrated',
  },
  {
    id: 'field-filters',
    name: 'Filtros do Field',
    expectedTarget: 'src/lib/field/filters.ts',
    purpose:
      'Filtros por status, busca livre sem acento e contadores operacionais.',
    status: 'integrated',
  },
  {
    id: 'field-db',
    name: 'db (Persistência unificada e migração)',
    expectedTarget: 'src/lib/field/db.ts',
    purpose:
      'Persistência unificada em shift-record-db (blobs + records + drafts) com migração idempotente do banco legado.',
    status: 'integrated',
  },
  {
    id: 'a4-rule',
    name: 'Regra A4 (1 página legível)',
    expectedTarget: 'src/lib/field/a4.ts',
    purpose:
      'Cálculo determinístico de ocupação A4 que bloqueia exportação principal em caso de excesso e move detalhes ao Anexo PDF/ZIP sem truncamento.',
    status: 'integrated',
  },
  {
    id: 'pdf-zip',
    name: 'Exportador PDF / ZIP',
    expectedTarget: 'src/lib/field/export.ts',
    purpose:
      'Geração real de PDF A4 (1 página exata via jsPDF), ZIP com SHA256SUMS.txt e restauração validada ZIP/JSON.',
    status: 'integrated',
  },
  {
    id: 'field-templates',
    name: 'Modelos (Templates OnePage)',
    expectedTarget: 'src/lib/field/templates.ts',
    purpose:
      'Modelos estruturados MVP e declaração de recursos opcionais.',
    status: 'integrated',
  },
  {
    id: 'field-a11y',
    name: 'Acessibilidade (a11y)',
    expectedTarget: 'src/lib/field/a11y.ts',
    purpose:
      'Focus trap, roving tabindex WAI-ARIA e controle de viewport compacto.',
    status: 'integrated',
  },
  {
    id: 'field-tests',
    name: 'Testes originais do Field',
    expectedTarget: 'tests/run-tests.ts',
    purpose:
      'Casos de teste automatizados da regra A4, evidências, PDF/ZIP, filtros, contraste e migração integrados à suíte principal.',
    status: 'integrated',
  },
] as const;

export interface MergePhaseStep {
  phase: string;
  title: string;
  status: 'in_progress' | 'done' | 'pending';
  summary: string;
}

export const MERGE_PLAN_PHASES: readonly MergePhaseStep[] = [
  {
    phase: 'Fase 1',
    title: 'Checkpoint, marca Shift Report Desk, navegação e schema unificado v3',
    status: 'done',
    summary:
      'Auditoria das fontes, checkpoint git reversível, extensão do schema para v3 (mantendo v1/v2), navegação única e tema preto verdadeiro.',
  },
  {
    phase: 'Fase 2',
    title: 'Integração dos módulos originais do Field OnePage Report (núcleo e persistência)',
    status: 'done',
    summary:
      'Acoplamento de a4.ts, crypto.ts, db.ts, export.ts, filters.ts, templates.ts e a11y.ts ao IndexedDB único shift-record-db com migração idempotente.',
  },
  {
    phase: 'Fase 3',
    title: 'Integração das telas Capture, Records, Editor, Evidence e Templates',
    status: 'done',
    summary:
      'Telas do Field adaptadas aos tokens True-Black/Light sob navegação única e ligadas por ID estável a turno, ocorrência e pendência.',
  },
  {
    phase: 'Fase 4',
    title: 'Motor estrito A4, backup unificado com preview/mescla/reversão e suíte de regressão',
    status: 'done',
    summary:
      'Exportação PDF A4/ZIP verificada por SHA-256, importação legada de Shift Record e Field com rollback, e verificação responsiva completa.',
  },
];

export interface A4ExportGateResult {
  canExportMainPdf: boolean;
  status: A4OverflowStatus;
  message: string;
  overflowCount: number;
}

export function evaluateA4ExportGate(report: OnePageReport): A4ExportGateResult {
  if (report.a4Status === 'pending_layout_engine') {
    return {
      canExportMainPdf: false,
      status: 'pending_layout_engine',
      message:
        'Exportação A4 principal aguardando cálculo de layout.',
      overflowCount: report.overflowEvidenceIds.length,
    };
  }
  if (report.a4Status === 'blocked_overflow') {
    return {
      canExportMainPdf: false,
      status: 'blocked_overflow',
      message:
        report.a4OverflowReason ||
        'Conteúdo excede 1 página A4 legível. Exportação principal bloqueada; utilize o anexo PDF/ZIP para detalhes excedentes.',
      overflowCount: report.overflowEvidenceIds.length,
    };
  }
  return {
    canExportMainPdf: true,
    status: 'fits',
    message: 'Relatório dentro do limite de 1 página A4 legível.',
    overflowCount: report.overflowEvidenceIds.length,
  };
}

export type LegacyBackupDetection =
  | {
      kind:
        | 'shift-record-v1'
        | 'shift-record-v2'
        | 'shift-report-desk-v3'
        | 'field-onepage-v1';
      supportedNow: true;
      summary: string;
    }
  | {
      kind: 'unknown';
      supportedNow: false;
      summary: string;
    };

export function detectBackupFormat(rawJson: string): LegacyBackupDetection {
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {
        kind: 'unknown',
        supportedNow: false,
        summary: 'Estrutura JSON raiz inválida (esperado objeto).',
      };
    }
    if (parsed.app === 'shift-report-desk') {
      if (
        parsed.schemaVersion !== 1 &&
        parsed.schemaVersion !== 2 &&
        parsed.schemaVersion !== 3
      ) {
        return {
          kind: 'unknown',
          supportedNow: false,
          summary: `Versão de schema não suportada para Shift Report Desk (${String(parsed.schemaVersion ?? '?')}).`,
        };
      }
      return {
        kind: 'shift-report-desk-v3',
        supportedNow: true,
        summary: `Pacote Shift Report Desk (schema v${String(parsed.schemaVersion)}).`,
      };
    }
    if (parsed.app === 'shift-record') {
      if (parsed.schemaVersion !== 1 && parsed.schemaVersion !== 2) {
        return {
          kind: 'unknown',
          supportedNow: false,
          summary: `Versão de schema não suportada para Shift Record (${String(parsed.schemaVersion ?? '?')}).`,
        };
      }
      const ver = parsed.schemaVersion === 1 ? 'shift-record-v1' : 'shift-record-v2';
      return {
        kind: ver,
        supportedNow: true,
        summary: `Backup legado Shift Record (schema v${String(parsed.schemaVersion)}).`,
      };
    }
    if (
      parsed.app === 'Field OnePage Report' ||
      parsed.app === 'Shift Report Desk'
    ) {
      if (parsed.schemaVersion !== 1) {
        return {
          kind: 'unknown',
          supportedNow: false,
          summary: `Versão incompatível de manifesto Field (${String(parsed.schemaVersion ?? '?')}).`,
        };
      }
      return {
        kind: 'field-onepage-v1',
        supportedNow: true,
        summary: `Manifesto ${String(parsed.app)} (schema v1).`,
      };
    }
    return {
      kind: 'unknown',
      supportedNow: false,
      summary: 'Arquivo JSON não reconhecido como backup do Shift Record, Field OnePage Report ou Shift Report Desk.',
    };
  } catch {
    return {
      kind: 'unknown',
      supportedNow: false,
      summary: 'Arquivo não contém JSON válido.',
    };
  }
}

export function getUnifiedStoreStats(db: ShiftRecordDatabase) {
  return {
    shifts: db.shifts.length,
    occurrences: db.occurrences.length,
    pendingItems: db.pendingItems.length,
    handovers: db.handovers.length,
    interventions: db.interventions.length,
    evidences: db.evidences.length,
    reports: db.reports.length,
    fieldRecords: db.fieldRecords?.length ?? 0,
    fieldDrafts: db.fieldDrafts?.length ?? 0,
  };
}
