import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  FileEdit,
  FilePlus2,
  Files,
  FlaskConical,
  LayoutTemplate,
} from 'lucide-react';
import { SafetyFooter } from '../components/SafetyFooter.tsx';
import {
  deleteDraft,
  deleteRecord,
  formatPersistenceError,
  generateNextRecordId,
  getAllDrafts,
  getAllRecords,
  migrateLegacyFieldIndexedDb,
  saveDraft,
  saveRecord,
  seedDemoData,
} from '../lib/field/db.ts';
import type { FieldStatusFilter } from '../lib/field/filters.ts';
import type {
  FieldRecord,
  LanguageId,
  PendingItem,
  Shift,
  ShiftRecordDatabase,
  TemplateDef,
  TimezoneId,
  ViewId,
} from '../types/shift.ts';
import { FieldCaptureView } from './field/FieldCaptureView.tsx';
import { FieldEditorView } from './field/FieldEditorView.tsx';
import { FieldEvidenceView } from './field/FieldEvidenceView.tsx';
import { FieldRecordsView } from './field/FieldRecordsView.tsx';
import { FieldTemplatesView } from './field/FieldTemplatesView.tsx';

export type FieldSubView =
  | 'records'
  | 'capture'
  | 'editor'
  | 'evidence'
  | 'templates';

export interface FieldRouteTarget {
  mode: FieldSubView;
  recordId?: string;
  seedDraft?: FieldRecord | null;
}

interface RelatoriosCampoViewProps {
  db: ShiftRecordDatabase;
  activeShift: Shift | null;
  openPendingItems: PendingItem[];
  timezone: TimezoneId;
  language: LanguageId;
  initialTarget?: FieldRouteTarget | null;
  onConsumeInitialTarget?: () => void;
  onNavigate: (view: ViewId) => void;
  onOpenPendingDetail: (pendingId: string) => void;
  onCreatePendingFromField: (record: FieldRecord) => void;
  onDirtyChange?: (dirty: boolean) => void;
}

function buildBlankFieldDraft(
  id: string,
  activeShift: Shift | null,
  db: ShiftRecordDatabase,
  template?: TemplateDef,
): FieldRecord {
  const nowIso = new Date().toISOString();
  const baseEquipment = template?.defaultEquipment ?? '';
  return {
    id,
    title: template ? `${template.title}` : '',
    equipment: baseEquipment,
    equipmentTag: undefined,
    locationLabel: template?.defaultLocation || activeShift?.area || db.settings.defaultArea,
    templateId: template?.id ?? 'tpl-atendimento-geral',
    responsibleName: activeShift?.operatorName ?? '',
    responsibleRole: activeShift ? `${activeShift.code}` : '',
    occurredAt: nowIso,
    timestampOrigin: 'device',
    observations: template?.defaultObservations ?? '',
    actionsExecuted: template?.defaultActions ?? '',
    recommendations: template?.defaultRecommendations ?? '',
    annexNotes: '',
    evidences: [],
    checklist: [
      { id: 'c1', label: 'Identificação do equipamento e responsável', checked: false },
      { id: 'c2', label: 'Evidências antes/depois com legenda', checked: false },
      { id: 'c3', label: 'Ações executadas e recomendações', checked: false },
    ],
    stripExifOnExport: db.settings.defaultStripExif ?? true,
    status: 'draft',
    isDemo: false,
    packageHash: '',
    shiftId: activeShift?.id ?? null,
    shiftCode: activeShift?.code ?? null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export function RelatoriosCampoView({
  db,
  activeShift,
  openPendingItems,
  timezone,
  language,
  initialTarget,
  onConsumeInitialTarget,
  onCreatePendingFromField,
  onDirtyChange,
}: RelatoriosCampoViewProps) {
  const [subView, setSubView] = useState<FieldSubView>('records');
  const [records, setRecords] = useState<FieldRecord[]>(() => db.fieldRecords ?? []);
  const [drafts, setDrafts] = useState<FieldRecord[]>(() => db.fieldDrafts ?? []);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<FieldStatusFilter>('all');
  const [viewMode, setViewMode] = useState<'list' | 'board'>('list');

  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(
    () => (db.fieldRecords ?? [])[0]?.id ?? null,
  );
  const [activeCaptureDraft, setActiveCaptureDraft] = useState<FieldRecord | null>(null);
  const bootCompleteRef = useRef(false);

  const reloadLocalFieldData = useCallback(async () => {
    try {
      const [nextRecords, nextDrafts] = await Promise.all([
        getAllRecords(),
        getAllDrafts(),
      ]);
      setRecords(nextRecords);
      setDrafts(nextDrafts);
      setSelectedRecordId((prev) =>
        prev && nextRecords.some((r) => r.id === prev)
          ? prev
          : nextRecords[0]?.id ?? null,
      );
      setLoadError(null);
    } catch (err) {
      setLoadError(formatPersistenceError(err).message);
    }
  }, []);

  // Boot legacy migration + Field demo seeding cleanly on mount
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        await migrateLegacyFieldIndexedDb();
        await seedDemoData();
        if (!active) return;
        await reloadLocalFieldData();
        bootCompleteRef.current = true;
      } catch (err) {
        if (!active) return;
        setLoadError(formatPersistenceError(err).message);
      }
    })();
    return () => {
      active = false;
    };
  }, [reloadLocalFieldData]);

  // Keep synced whenever parent unified DB updates (restore, demo reset, pending links)
  useEffect(() => {
    if (!bootCompleteRef.current) return;
    setRecords(db.fieldRecords ?? []);
    setDrafts(db.fieldDrafts ?? []);
  }, [db.fieldRecords, db.fieldDrafts]);

  // Handle cross-route deep links (e.g. Occurrence -> A4, Pending -> A4)
  useEffect(() => {
    if (!initialTarget) return;
    if (initialTarget.mode === 'capture') {
      if (initialTarget.seedDraft) {
        setActiveCaptureDraft(initialTarget.seedDraft);
        setSubView('capture');
        onDirtyChange?.(true);
      } else {
        void generateNextRecordId().then((id) => {
          setActiveCaptureDraft(buildBlankFieldDraft(id, activeShift, db));
          setSubView('capture');
        });
      }
    } else if (initialTarget.mode === 'editor' && initialTarget.recordId) {
      setSelectedRecordId(initialTarget.recordId);
      setSubView('editor');
      onDirtyChange?.(false);
    } else if (initialTarget.mode === 'evidence') {
      if (initialTarget.recordId) setSelectedRecordId(initialTarget.recordId);
      setSubView('evidence');
      onDirtyChange?.(false);
    } else {
      setSubView(initialTarget.mode);
      onDirtyChange?.(false);
    }
    onConsumeInitialTarget?.();
  }, [initialTarget, activeShift, db, onConsumeInitialTarget, onDirtyChange]);

  const startNewCapture = async (template?: TemplateDef) => {
    try {
      setActionError(null);
      const nextId = await generateNextRecordId();
      const blank = buildBlankFieldDraft(nextId, activeShift, db, template);
      setActiveCaptureDraft(blank);
      setSubView('capture');
      onDirtyChange?.(Boolean(template));
    } catch (err) {
      setActionError(formatPersistenceError(err).message);
    }
  };

  const handleOpenEditor = (recordId: string) => {
    setSelectedRecordId(recordId);
    setSubView('editor');
    onDirtyChange?.(false);
  };

  const handleOpenEvidence = (recordId?: string) => {
    if (recordId) setSelectedRecordId(recordId);
    setSubView('evidence');
    onDirtyChange?.(false);
  };

  const handleSaveDraft = async (draft: FieldRecord): Promise<FieldRecord> => {
    const saved = await saveDraft(draft);
    await reloadLocalFieldData();
    return saved;
  };

  const handleCompleteCapture = async (record: FieldRecord): Promise<FieldRecord> => {
    const saved = await saveRecord(record);
    await deleteDraft(record.id).catch(() => {});
    await reloadLocalFieldData();
    setSelectedRecordId(saved.id);
    setActiveCaptureDraft(null);
    setSubView('editor');
    onDirtyChange?.(false);
    return saved;
  };

  const handleSaveRecord = async (record: FieldRecord): Promise<FieldRecord> => {
    const saved = await saveRecord(record);
    await reloadLocalFieldData();
    return saved;
  };

  const handleUpdateRecordFromEvidence = async (record: FieldRecord): Promise<void> => {
    await saveRecord(record);
    await reloadLocalFieldData();
  };

  const handleDuplicateRecord = async (record: FieldRecord): Promise<void> => {
    const nextId = await generateNextRecordId();
    const nowIso = new Date().toISOString();
    const cloned: FieldRecord = {
      ...record,
      id: nextId,
      title: `${record.title || record.equipment} (Cópia)`,
      status: 'a4-ok',
      isDemo: false,
      linkedPendingId: null,
      lastExportedAt: undefined,
      lastExportKind: undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    await saveRecord(cloned);
    await reloadLocalFieldData();
    setSelectedRecordId(cloned.id);
  };

  const handleDeleteRecord = async (recordId: string): Promise<void> => {
    await deleteRecord(recordId);
    await reloadLocalFieldData();
    if (selectedRecordId === recordId) {
      setSubView('records');
    }
  };

  const handleDiscardDraft = async (draftId: string): Promise<void> => {
    await deleteDraft(draftId);
    await reloadLocalFieldData();
  };

  const handleRecoverDraft = (draft: FieldRecord) => {
    setActiveCaptureDraft(draft);
    setSubView('capture');
    onDirtyChange?.(false);
  };

  const activeEditorRecord =
    records.find((r) => r.id === selectedRecordId) ?? records[0] ?? null;
  const hasDemoRecords = records.some((r) => r.isDemo);

  return (
    <>
      <header className="sr-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1 min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[12px] font-semibold text-sr-link">
              Shift Report Desk · Relatórios A4 &amp; Campo
            </span>
            {hasDemoRecords && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm sr-badge-warning text-[11px] font-semibold">
                <FlaskConical className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Dados fictícios de demonstração</span>
              </span>
            )}
          </div>
          <h1 className="font-headline text-[20px] sm:text-[22px] font-bold text-sr-text leading-tight">
            {subView === 'capture'
              ? 'Captura Técnica em Campo'
              : subView === 'editor'
                ? 'Editor & Pré-visualização A4 (1 Página Exata)'
                : subView === 'evidence'
                  ? 'Evidências Fotográficas (Antes / Depois)'
                  : subView === 'templates'
                    ? 'Modelos Operacionais A4'
                    : 'Relatórios Técnicos A4 e Registro de Campo'}
          </h1>
          <p className="text-[13px] text-sr-muted">
            {activeShift
              ? `Turno ativo: ${activeShift.code} (${activeShift.operatorName}) · ${openPendingItems.length} pendência(s) aberta(s).`
              : 'Sem turno ativo no momento · relatórios salvos permanecem no IndexedDB local.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <nav
            aria-label="Sub-navegação de Relatórios A4 e Campo"
            className="flex flex-wrap items-center gap-1.5"
          >
            <button
              type="button"
              onClick={() => {
                setSubView('records');
                onDirtyChange?.(false);
              }}
              aria-pressed={subView === 'records'}
              className={subView === 'records' ? 'sr-tab-active' : 'sr-tab'}
            >
              <Files className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Registros ({records.length})</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (!activeCaptureDraft) {
                  void startNewCapture();
                } else {
                  setSubView('capture');
                }
              }}
              aria-pressed={subView === 'capture'}
              className={subView === 'capture' ? 'sr-tab-active' : 'sr-tab'}
            >
              <FilePlus2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Captura</span>
            </button>
            {activeEditorRecord && (
              <button
                type="button"
                onClick={() => {
                  setSelectedRecordId(activeEditorRecord.id);
                  setSubView('editor');
                  onDirtyChange?.(false);
                }}
                aria-pressed={subView === 'editor'}
                className={subView === 'editor' ? 'sr-tab-active' : 'sr-tab'}
              >
                <FileEdit className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Editor A4</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => handleOpenEvidence()}
              aria-pressed={subView === 'evidence'}
              className={subView === 'evidence' ? 'sr-tab-active' : 'sr-tab'}
            >
              <Camera className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Evidências</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSubView('templates');
                onDirtyChange?.(false);
              }}
              aria-pressed={subView === 'templates'}
              className={subView === 'templates' ? 'sr-tab-active' : 'sr-tab'}
            >
              <LayoutTemplate className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Modelos</span>
            </button>
          </nav>
        </div>
      </header>

      {actionError && (
        <div role="alert" className="p-3.5 rounded-xl sr-badge-danger text-[13px] font-semibold">
          {actionError}
        </div>
      )}

      {subView === 'records' && (
        <FieldRecordsView
          records={records}
          drafts={drafts}
          activeShift={activeShift}
          search={search}
          statusFilter={statusFilter}
          viewMode={viewMode}
          locale={language}
          loadError={loadError}
          onSearchChange={setSearch}
          onStatusFilterChange={setStatusFilter}
          onViewModeChange={setViewMode}
          onNewRecord={() => void startNewCapture()}
          onOpenEditor={handleOpenEditor}
          onOpenEvidence={(id) => handleOpenEvidence(id)}
          onRecoverDraft={handleRecoverDraft}
          onDiscardDraft={handleDiscardDraft}
          onDuplicateRecord={handleDuplicateRecord}
          onDeleteRecord={handleDeleteRecord}
          onCreateOrOpenPending={onCreatePendingFromField}
          onOpenTemplates={() => setSubView('templates')}
          onReload={() => void reloadLocalFieldData()}
        />
      )}

      {subView === 'capture' && activeCaptureDraft && (
        <FieldCaptureView
          initialDraft={activeCaptureDraft}
          locale={language}
          shifts={db.shifts}
          occurrences={db.occurrences}
          pendingItems={db.pendingItems}
          onBack={() => {
            setSubView('records');
            onDirtyChange?.(false);
          }}
          onSaveDraft={handleSaveDraft}
          onCompleteCapture={handleCompleteCapture}
          onDirtyChange={onDirtyChange}
        />
      )}

      {subView === 'editor' && activeEditorRecord && (
        <FieldEditorView
          record={activeEditorRecord}
          locale={language}
          canCreatePending={Boolean(activeShift)}
          onBack={() => {
            setSubView('records');
            onDirtyChange?.(false);
          }}
          onSaveRecord={handleSaveRecord}
          onCreateOrOpenPending={onCreatePendingFromField}
        />
      )}

      {subView === 'evidence' && (
        <FieldEvidenceView
          records={records}
          selectedRecordId={selectedRecordId}
          onSelectRecord={setSelectedRecordId}
          onUpdateRecord={handleUpdateRecordFromEvidence}
          onOpenEditor={handleOpenEditor}
          onNewCapture={(id) => {
            const target = records.find((r) => r.id === id);
            if (target) {
              setActiveCaptureDraft(target);
              setSubView('capture');
            } else {
              void startNewCapture();
            }
          }}
        />
      )}

      {subView === 'templates' && (
        <FieldTemplatesView
          locale={language}
          onUseTemplate={(tpl) => void startNewCapture(tpl)}
        />
      )}

      <SafetyFooter timezone={timezone} language={language} />
    </>
  );
}
