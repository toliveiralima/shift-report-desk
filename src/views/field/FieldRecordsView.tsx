import { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  CheckCircle2,
  Columns3,
  Copy,
  FileEdit,
  FilePlus2,
  FileText,
  FlaskConical,
  History,
  Inbox,
  List,
  Loader2,
  PlusCircle,
  Search,
  SearchX,
  Trash2,
  X,
} from 'lucide-react';
import { ConfirmModal } from '../../components/ConfirmModal.tsx';
import { FieldStatusBadge } from '../../components/field/FieldStatusBadge.tsx';
import { formatDateTimePtBR, formatTimePtBR } from '../../lib/field/crypto.ts';
import {
  filterRecords,
  getOperationalCounts,
  type FieldStatusFilter,
} from '../../lib/field/filters.ts';
import type {
  FieldRecord,
  FieldRecordStatus,
  LanguageId,
  Shift,
} from '../../types/shift.ts';

type UiStateMode = 'data' | 'loading' | 'empty' | 'no-results' | 'error';
const IS_DEV_QA = import.meta.env.DEV;

interface FieldRecordsViewProps {
  records: FieldRecord[];
  drafts: FieldRecord[];
  activeShift: Shift | null;
  search: string;
  statusFilter: FieldStatusFilter;
  viewMode: 'list' | 'board';
  locale: LanguageId;
  loadError?: string | null;
  onSearchChange: (value: string) => void;
  onStatusFilterChange: (value: FieldStatusFilter) => void;
  onViewModeChange: (value: 'list' | 'board') => void;
  onNewRecord: () => void;
  onOpenEditor: (recordId: string) => void;
  onOpenEvidence: (recordId: string) => void;
  onRecoverDraft: (draft: FieldRecord) => void;
  onDiscardDraft: (draftId: string) => Promise<void>;
  onDuplicateRecord: (record: FieldRecord) => Promise<void>;
  onDeleteRecord: (recordId: string) => Promise<void>;
  onCreateOrOpenPending: (record: FieldRecord) => void;
  onOpenTemplates: () => void;
  onReload: () => void;
}

export function FieldRecordsView({
  records,
  drafts,
  activeShift,
  search,
  statusFilter,
  viewMode,
  locale,
  loadError,
  onSearchChange,
  onStatusFilterChange,
  onViewModeChange,
  onNewRecord,
  onOpenEditor,
  onOpenEvidence,
  onRecoverDraft,
  onDiscardDraft,
  onDuplicateRecord,
  onDeleteRecord,
  onCreateOrOpenPending,
  onOpenTemplates,
  onReload,
}: FieldRecordsViewProps) {
  const [uiStateOverride, setUiStateOverride] = useState<UiStateMode>('data');
  const [confirmAction, setConfirmAction] = useState<
    | { kind: 'delete-record'; target: FieldRecord }
    | { kind: 'discard-draft'; target: FieldRecord }
    | null
  >(null);
  const [busyConfirm, setBusyConfirm] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const counts = useMemo(() => getOperationalCounts(records, drafts), [records, drafts]);
  const activeDraft = drafts[0] ?? null;

  const filtered = useMemo(
    () => filterRecords(records, search, statusFilter),
    [records, search, statusFilter],
  );

  const hasActiveFilters = search.trim().length > 0 || statusFilter !== 'all';

  const effectiveState: UiStateMode = useMemo(() => {
    if (IS_DEV_QA && uiStateOverride !== 'data') return uiStateOverride;
    if (loadError) return 'error';
    if (records.length === 0) return 'empty';
    if (filtered.length === 0) return 'no-results';
    return 'data';
  }, [uiStateOverride, loadError, records.length, filtered.length]);

  const clearFilters = () => {
    onSearchChange('');
    onStatusFilterChange('all');
    setUiStateOverride('data');
  };

  const handleConfirm = async () => {
    if (!confirmAction) return;
    setBusyConfirm(true);
    setActionError(null);
    try {
      if (confirmAction.kind === 'delete-record') {
        await onDeleteRecord(confirmAction.target.id);
      } else {
        await onDiscardDraft(confirmAction.target.id);
      }
      setConfirmAction(null);
    } catch (err) {
      setActionError(
        `Falha ao executar ação local: ${err instanceof Error ? err.message : 'erro inesperado'}.`,
      );
    } finally {
      setBusyConfirm(false);
    }
  };

  const handleDuplicateClick = async (rec: FieldRecord) => {
    setActionError(null);
    try {
      await onDuplicateRecord(rec);
    } catch (err) {
      setActionError(
        `Falha ao duplicar registro ${rec.id}: ${err instanceof Error ? err.message : 'erro inesperado'}.`,
      );
    }
  };

  const boardColumns: Array<{ status: FieldRecordStatus; label: string }> = [
    { status: 'draft', label: 'Rascunho offline' },
    { status: 'a4-ok', label: '1 página OK' },
    { status: 'overflow', label: 'Excesso de conteúdo' },
    { status: 'exported', label: 'Exportado PDF + ZIP' },
  ];

  const groupedByStatus = useMemo(() => {
    const map: Record<FieldRecordStatus, FieldRecord[]> = {
      draft: [],
      'a4-ok': [],
      overflow: [],
      exported: [],
    };
    for (const rec of filtered) {
      map[rec.status].push(rec);
    }
    return map;
  }, [filtered]);

  const kpiItems: Array<{
    key: FieldStatusFilter;
    label: string;
    count: number;
    icon: typeof FileEdit;
    tone: string;
    onClick: () => void;
  }> = [
    {
      key: 'draft',
      label: 'Rascunhos',
      count: counts.drafts,
      icon: FileEdit,
      tone: 'text-sr-muted',
      onClick: () => (activeDraft ? onRecoverDraft(activeDraft) : onStatusFilterChange('draft')),
    },
    {
      key: 'a4-ok',
      label: 'Prontos A4',
      count: counts.ready,
      icon: CheckCircle2,
      tone: 'text-sr-success',
      onClick: () => onStatusFilterChange('a4-ok'),
    },
    {
      key: 'overflow',
      label: 'Excesso (revisão)',
      count: counts.overflow,
      icon: AlertTriangle,
      tone: 'text-sr-warning',
      onClick: () => onStatusFilterChange('overflow'),
    },
    {
      key: 'exported',
      label: 'Exportados',
      count: counts.exported,
      icon: Archive,
      tone: 'text-sr-link',
      onClick: () => onStatusFilterChange('exported'),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      {/* KPI Summary Strip */}
      <section
        aria-label="Resumo operacional dos relatórios de campo"
        className="grid grid-cols-2 sm:grid-cols-4 gap-2.5"
      >
        {kpiItems.map(({ key, label, count, icon: Icon, tone, onClick }) => (
          <button
            key={key}
            type="button"
            onClick={onClick}
            className="sr-card p-3 flex items-center justify-between gap-2 text-left hover:bg-sr-surface-subtle transition-colors min-h-[44px]"
          >
            <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-sr-muted min-w-0">
              <Icon className={`w-4 h-4 shrink-0 ${tone}`} aria-hidden="true" />
              <span className="truncate">{label}</span>
            </span>
            <span className="font-mono text-[18px] font-bold text-sr-text tabular-nums shrink-0">
              {count}
            </span>
          </button>
        ))}
      </section>

      {actionError && (
        <div
          role="alert"
          className="p-3.5 rounded-lg sr-badge-danger flex items-center justify-between gap-3 text-[13px]"
        >
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="sr-link text-[12px] min-h-[44px] px-2 shrink-0"
          >
            Fechar
          </button>
        </div>
      )}

      {/* Draft Recovery Banner */}
      {activeDraft && (
        <div className="sr-badge-info p-3.5 rounded-xl flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2 min-w-0">
            <History className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="flex flex-col gap-0.5 min-w-0">
              <span className="text-[14px] font-semibold">
                Rascunho offline recuperável ({activeDraft.id})
              </span>
              <span className="text-[12px]">
                Salvo localmente às {formatTimePtBR(activeDraft.updatedAt)} no IndexedDB.
                {activeDraft.isDemo ? ' Dados fictícios de demonstração.' : ''}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => onRecoverDraft(activeDraft)}
              className="sr-btn-primary text-[12px] flex-1 sm:flex-initial"
            >
              Retomar rascunho
            </button>
            <button
              type="button"
              onClick={() => setConfirmAction({ kind: 'discard-draft', target: activeDraft })}
              className="sr-btn-secondary text-[12px]"
            >
              Descartar
            </button>
          </div>
        </div>
      )}

      {/* Search, Filter, List/Board Switch */}
      <section
        aria-label="Busca e filtros de relatórios A4"
        className="sr-card p-3.5 flex flex-col gap-3"
      >
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <label className={`${IS_DEV_QA ? 'md:col-span-5' : 'md:col-span-6'} flex flex-col gap-1 min-w-0`}>
            <span className="text-[12px] font-semibold text-sr-text">Pesquisar</span>
            <div className="sr-input flex items-center gap-2 px-3 min-w-0">
              <Search className="w-4 h-4 text-sr-icon shrink-0" aria-hidden="true" />
              <input
                id="field-filter-search"
                type="search"
                value={search}
                onChange={(e) => {
                  onSearchChange(e.target.value);
                  setUiStateOverride('data');
                }}
                placeholder="ID, equipamento, turno, pendência ou responsável"
                className="w-full min-w-0 min-h-[44px] bg-transparent border-0 p-0 focus:outline-none text-[14px] text-sr-text"
              />
            </div>
          </label>

          <label className={`${IS_DEV_QA ? 'md:col-span-3' : 'md:col-span-4'} flex flex-col gap-1 min-w-0`}>
            <span className="text-[12px] font-semibold text-sr-text">Estado A4</span>
            <select
              value={statusFilter}
              onChange={(e) => {
                onStatusFilterChange(e.target.value as FieldStatusFilter);
                setUiStateOverride('data');
              }}
              className="sr-input w-full px-3 text-[13px]"
            >
              <option value="all">Todos os estados</option>
              <option value="a4-ok">1 página OK</option>
              <option value="overflow">Excesso de conteúdo</option>
              <option value="exported">Exportado PDF + ZIP</option>
              <option value="draft">Rascunho offline</option>
            </select>
          </label>

          <div className="md:col-span-2 flex flex-col gap-1 min-w-0">
            <span className="text-[12px] font-semibold text-sr-text">Visualização</span>
            <div role="group" aria-label="Alternar lista ou quadro" className="grid grid-cols-2 gap-1">
              <button
                type="button"
                aria-pressed={viewMode === 'list'}
                onClick={() => onViewModeChange('list')}
                className={viewMode === 'list' ? 'sr-tab-active gap-1' : 'sr-tab gap-1'}
              >
                <List className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Lista</span>
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'board'}
                onClick={() => onViewModeChange('board')}
                className={viewMode === 'board' ? 'sr-tab-active gap-1' : 'sr-tab gap-1'}
              >
                <Columns3 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Quadro</span>
              </button>
            </div>
          </div>

          {IS_DEV_QA && (
            <label className="md:col-span-2 flex flex-col gap-1 min-w-0">
              <span className="text-[12px] font-semibold text-sr-muted">Estado QA</span>
              <select
                id="ui-state-select"
                value={uiStateOverride}
                onChange={(e) => setUiStateOverride(e.target.value as UiStateMode)}
                className="sr-input w-full px-2.5 text-[12px]"
              >
                <option value="data">Normal</option>
                <option value="loading">Carregando</option>
                <option value="empty">Vazio</option>
                <option value="no-results">Sem resultados</option>
                <option value="error">Erro local</option>
              </select>
            </label>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-sr-border-subtle">
          <div className="flex flex-wrap items-center gap-2">
            <span role="status" aria-live="polite" className="text-[12px] font-medium text-sr-muted tabular-nums">
              {filtered.length} de {records.length}{' '}
              {records.length === 1 ? 'registro' : 'registros'}
            </span>
            {search.trim().length > 0 && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                className="sr-badge-info inline-flex items-center gap-1 min-h-[36px] px-2.5 rounded-sm text-[12px] font-medium"
              >
                <span className="truncate max-w-[180px]">Busca: &ldquo;{search.trim()}&rdquo;</span>
                <X className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              </button>
            )}
            {statusFilter !== 'all' && (
              <button
                type="button"
                onClick={() => onStatusFilterChange('all')}
                className="sr-badge-info inline-flex items-center gap-1 min-h-[36px] px-2.5 rounded-sm text-[12px] font-medium"
              >
                <span>Estado filtrado</span>
                <X className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              </button>
            )}
          </div>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="sr-link text-[12px] min-h-[36px] px-2"
            >
              Limpar filtros
            </button>
          )}
        </div>
      </section>

      {/* State 1A: List Table */}
      {effectiveState === 'data' && viewMode === 'list' && (
        <section className="sr-card overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <caption className="sr-only">
              Lista de relatórios técnicos A4 salvos localmente neste dispositivo
            </caption>
            <thead>
              <tr className="border-b border-sr-border bg-sr-surface-subtle">
                <th scope="col" className="py-2.5 px-4 text-[12px] font-semibold text-sr-muted">
                  ID / Vínculos
                </th>
                <th scope="col" className="py-2.5 px-4 text-[12px] font-semibold text-sr-muted">
                  Equipamento / Serviço
                </th>
                <th scope="col" className="py-2.5 px-4 text-[12px] font-semibold text-sr-muted">
                  Data e origem
                </th>
                <th scope="col" className="py-2.5 px-4 text-[12px] font-semibold text-sr-muted">
                  Estado A4
                </th>
                <th scope="col" className="py-2.5 px-4 text-[12px] font-semibold text-sr-muted text-right">
                  Ações
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-sr-border-subtle">
              {filtered.map((rec) => (
                <tr key={rec.id} className="hover:bg-sr-surface-subtle transition-colors">
                  <td className="py-3.5 px-4 align-top whitespace-nowrap">
                    <div className="font-mono text-[12px] font-semibold tabular-nums text-sr-text">
                      {rec.id}
                    </div>
                    <div className="font-mono text-[11px] text-sr-muted flex flex-col gap-0.5 mt-0.5">
                      {rec.shiftCode && <span>Turno: {rec.shiftCode}</span>}
                      {rec.sourceOccurrenceId && <span>Ocorr.: {rec.sourceOccurrenceId}</span>}
                      {rec.linkedPendingId && (
                        <span className="text-sr-link">Pend.: {rec.linkedPendingId}</span>
                      )}
                    </div>
                  </td>
                  <td className="py-3.5 px-4 align-top">
                    <div className="text-[14px] font-semibold text-sr-text flex flex-wrap items-center gap-1.5">
                      <span>{rec.title}</span>
                      {rec.isDemo && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm sr-badge-warning text-[11px] font-semibold">
                          <FlaskConical className="w-3 h-3" aria-hidden="true" />
                          <span>Demo</span>
                        </span>
                      )}
                    </div>
                    <div className="text-[12px] text-sr-muted mt-0.5">
                      {rec.responsibleName} · {rec.evidences.length}{' '}
                      {rec.evidences.length === 1 ? 'foto' : 'fotos'}
                      {rec.equipmentTag ? ` · Tag ${rec.equipmentTag}` : ''}
                    </div>
                  </td>
                  <td className="py-3.5 px-4 align-top font-mono text-[12px] text-sr-muted tabular-nums whitespace-nowrap">
                    {formatDateTimePtBR(rec.occurredAt)}
                  </td>
                  <td className="py-3.5 px-4 align-top">
                    <FieldStatusBadge status={rec.status} locale={locale} />
                  </td>
                  <td className="py-3.5 px-4 align-top">
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => onOpenEditor(rec.id)}
                        className={`${
                          rec.status === 'exported' ? 'sr-btn-secondary' : 'sr-btn-primary'
                        } px-3 text-[12px] whitespace-nowrap`}
                      >
                        <FileText className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>{rec.status === 'exported' ? 'Abrir A4' : 'Revisar A4'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenEvidence(rec.id)}
                        className="sr-btn-secondary px-2.5 text-[12px] whitespace-nowrap"
                      >
                        Fotos
                      </button>
                      {(rec.linkedPendingId || activeShift) && (
                        <button
                          type="button"
                          onClick={() => onCreateOrOpenPending(rec)}
                          title={
                            rec.linkedPendingId
                              ? `Abrir pendência vinculada ${rec.linkedPendingId}`
                              : 'Abrir pendência vinculada no turno atual'
                          }
                          className="sr-btn-secondary px-2.5 text-[12px] whitespace-nowrap"
                        >
                          <FilePlus2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>{rec.linkedPendingId ? rec.linkedPendingId : 'Pendência'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleDuplicateClick(rec)}
                        aria-label={`Duplicar registro ${rec.id}`}
                        title="Duplicar como novo registro"
                        className="sr-btn-secondary min-w-[44px] px-2.5"
                      >
                        <Copy className="w-4 h-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmAction({ kind: 'delete-record', target: rec })}
                        aria-label={`Excluir registro ${rec.id}`}
                        className="sr-btn-danger-outline min-w-[44px] px-2.5"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {/* State 1B: Board View */}
      {effectiveState === 'data' && viewMode === 'board' && (
        <section
          aria-label="Quadro de registros por estado A4"
          className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3"
        >
          {boardColumns.map((col) => {
            const items = groupedByStatus[col.status];
            return (
              <div key={col.status} className="sr-surface-subtle rounded-lg p-3 flex flex-col gap-2.5 min-w-0">
                <div className="flex items-center justify-between gap-2 px-1">
                  <h2 className="text-[13px] font-semibold text-sr-text">{col.label}</h2>
                  <span className="font-mono text-[12px] font-semibold px-1.5 py-0.5 rounded-sm bg-sr-surface border border-sr-border text-sr-muted tabular-nums">
                    {items.length}
                  </span>
                </div>
                {items.length === 0 ? (
                  <div className="p-4 rounded-md border border-dashed border-sr-border text-[12px] text-sr-muted text-center">
                    Nenhum item neste estado
                  </div>
                ) : (
                  items.map((rec) => (
                    <article key={rec.id} className="sr-card p-3 flex flex-col gap-2 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[12px] font-semibold text-sr-link tabular-nums">
                          {rec.id}
                        </span>
                        <span className="text-[12px] text-sr-muted tabular-nums">
                          {rec.evidences.length} foto{rec.evidences.length === 1 ? '' : 's'}
                        </span>
                      </div>
                      <h3 className="text-[14px] font-semibold text-sr-text leading-snug">
                        {rec.title}
                      </h3>
                      <p className="text-[12px] text-sr-muted">
                        {rec.responsibleName}
                        {rec.isDemo ? ' · Demo' : ''}
                      </p>
                      <div className="flex items-center gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() => onOpenEditor(rec.id)}
                          className={`${
                            rec.status === 'exported' ? 'sr-btn-secondary' : 'sr-btn-primary'
                          } flex-1 px-2.5 text-[12px]`}
                        >
                          {rec.status === 'exported' ? 'Abrir A4' : 'Revisar A4'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmAction({ kind: 'delete-record', target: rec })}
                          aria-label={`Excluir registro ${rec.id}`}
                          className="sr-btn-danger-outline min-w-[44px] px-2.5"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    </article>
                  ))
                )}
              </div>
            );
          })}
        </section>
      )}

      {/* State 2: Loading */}
      {effectiveState === 'loading' && (
        <section className="sr-card p-8 flex flex-col items-center justify-center gap-3 text-center">
          <Loader2 className="w-8 h-8 text-sr-link animate-spin" aria-hidden="true" />
          <h2 className="font-headline text-[18px] font-semibold text-sr-text">
            Carregando registros locais...
          </h2>
          <p className="text-[13px] text-sr-muted max-w-md">
            Verificando índice offline e integridade dos pacotes salvos neste navegador.
          </p>
        </section>
      )}

      {/* State 3: Empty */}
      {effectiveState === 'empty' && (
        <section className="sr-card p-8 flex flex-col items-center justify-center gap-3 text-center">
          <Inbox className="w-8 h-8 text-sr-muted" aria-hidden="true" />
          <h2 className="font-headline text-[18px] font-semibold text-sr-text">
            Nenhum relatório A4 salvo ainda
          </h2>
          <p className="text-[13px] text-sr-muted max-w-md">
            Crie o primeiro registro de campo, escolha um modelo ou gere um A4 a partir de uma ocorrência/pendência.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={onNewRecord} className="sr-btn-primary text-[13px]">
              <PlusCircle className="w-4 h-4" aria-hidden="true" />
              <span>Novo relatório A4</span>
            </button>
            <button type="button" onClick={onOpenTemplates} className="sr-btn-secondary text-[13px]">
              Explorar modelos
            </button>
          </div>
        </section>
      )}

      {/* State 4: No Results */}
      {effectiveState === 'no-results' && (
        <section className="sr-card p-8 flex flex-col items-center justify-center gap-3 text-center">
          <SearchX className="w-8 h-8 text-sr-muted" aria-hidden="true" />
          <h2 className="font-headline text-[18px] font-semibold text-sr-text">
            Nenhum registro encontrado para o filtro
          </h2>
          <p className="text-[13px] text-sr-muted max-w-md">
            Tente buscar por outro ID, equipamento, turno ou limpe os filtros aplicados.
          </p>
          <button type="button" onClick={clearFilters} className="sr-btn-secondary text-[13px]">
            Limpar filtros
          </button>
        </section>
      )}

      {/* State 5: Error */}
      {effectiveState === 'error' && (
        <section
          role="alert"
          className="sr-badge-danger p-8 rounded-xl flex flex-col items-center justify-center gap-3 text-center"
        >
          <AlertCircle className="w-8 h-8" aria-hidden="true" />
          <h2 className="font-headline text-[18px] font-semibold">
            Falha ao ler armazenamento local
          </h2>
          <p className="text-[13px] max-w-md">
            {loadError || 'Não foi possível acessar o banco offline deste navegador.'}
          </p>
          <button
            type="button"
            onClick={() => {
              setUiStateOverride('data');
              onReload();
            }}
            className="sr-btn-secondary text-[13px]"
          >
            Tentar novamente
          </button>
        </section>
      )}

      <ConfirmModal
        open={Boolean(confirmAction)}
        title={
          confirmAction?.kind === 'delete-record'
            ? 'Confirmar exclusão do registro?'
            : 'Descartar rascunho offline?'
        }
        description={
          confirmAction?.kind === 'delete-record'
            ? `Você está prestes a excluir ${confirmAction.target.id} e suas evidências salvas localmente.`
            : `O rascunho ${confirmAction?.target.id ?? ''} será removido deste navegador.`
        }
        confirmLabel={
          busyConfirm
            ? 'Removendo...'
            : confirmAction?.kind === 'delete-record'
              ? 'Excluir definitivamente'
              : 'Descartar rascunho'
        }
        cancelLabel="Cancelar"
        destructive
        onCancel={() => {
          if (!busyConfirm) setConfirmAction(null);
        }}
        onConfirm={() => void handleConfirm()}
      />
    </div>
  );
}
