import { useEffect, useMemo, useRef, useState } from 'react';
import { Columns3, List, Plus, Search, SearchX } from 'lucide-react';
import { ErrorSummary, type FieldErrorItem } from '../components/ErrorSummary.tsx';
import { FilterChipsBar, type ActiveFilterChip } from '../components/FilterChipsBar.tsx';
import { SafetyFooter } from '../components/SafetyFooter.tsx';
import { ImpactBadge, PendingStatusBadge } from '../components/StatusBadges.tsx';
import {
  formatTimestamp,
  fromDatetimeLocalValue,
  getTimezoneOffsetLabel,
  isDeadlineOverdue,
  toDatetimeLocalValue,
} from '../lib/date.ts';
import { filterPendingItems, type PendingFilterId } from '../lib/domain.ts';
import { UI_TEXT } from '../lib/i18n.ts';
import { isTypingTarget, sortPendingByPriority } from '../lib/viewHelpers.ts';
import type {
  LanguageId,
  PendingImpact,
  PendingItem,
  Shift,
  TimezoneId,
} from '../types/shift.ts';

export type PendingLayoutMode = 'lista' | 'quadro';

interface PendenciasViewProps {
  activeShift: Shift | null;
  pendingItems: PendingItem[];
  timezone: TimezoneId;
  language: LanguageId;
  filter: PendingFilterId;
  query: string;
  impactFilter: 'todos' | PendingImpact;
  ownerFilter: string;
  layoutMode: PendingLayoutMode;
  onFilterChange: (filter: PendingFilterId) => void;
  onQueryChange: (query: string) => void;
  onImpactFilterChange: (impact: 'todos' | PendingImpact) => void;
  onOwnerFilterChange: (owner: string) => void;
  onLayoutModeChange: (mode: PendingLayoutMode) => void;
  onOpenDetail: (pendingId: string) => void;
  onOpenNewShift?: () => void;
  onCreatePending: (input: {
    title: string;
    description: string;
    impact: PendingImpact;
    owner: string;
    deadlineIso: string;
    externalRef: string;
  }) => string | null;
}

const IMPACT_LABEL: Record<PendingImpact, string> = {
  alto: 'Alto',
  medio: 'Médio',
  baixo: 'Baixo',
};

const FILTER_LABEL: Record<PendingFilterId, string> = {
  abertas: 'Abertas',
  transferidas: 'Transferidas',
  concluidas: 'Concluídas',
  arquivadas: 'Arquivadas',
};

export function PendenciasView({
  activeShift,
  pendingItems,
  timezone,
  language,
  filter,
  query,
  impactFilter,
  ownerFilter,
  layoutMode,
  onFilterChange,
  onQueryChange,
  onImpactFilterChange,
  onOwnerFilterChange,
  onLayoutModeChange,
  onOpenDetail,
  onOpenNewShift,
  onCreatePending,
}: PendenciasViewProps) {
  const t = UI_TEXT[language];
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [sortBy, setSortBy] = useState<'prioridade' | 'prazo' | 'recentes'>('prioridade');

  const offsetLabel = getTimezoneOffsetLabel(timezone);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [impact, setImpact] = useState<PendingImpact>('medio');
  const [owner, setOwner] = useState('Equipe Manutenção C');
  const [deadlineLocal, setDeadlineLocal] = useState(() =>
    toDatetimeLocalValue(
      new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString(),
      timezone,
    ),
  );
  const [externalRef, setExternalRef] = useState('');
  const [formErrors, setFormErrors] = useState<FieldErrorItem[]>([]);
  const [errorFocusKey, setErrorFocusKey] = useState(0);

  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isTypingTarget(e.target)) return;
      if (e.key === '/' && searchRef.current) {
        e.preventDefault();
        searchRef.current.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const counts = useMemo(
    () => ({
      abertas: pendingItems.filter(
        (p) => p.status === 'open' || p.status === 'transferred',
      ).length,
      transferidas: pendingItems.filter((p) => p.status === 'transferred').length,
      concluidas: pendingItems.filter((p) => p.status === 'done').length,
      arquivadas: pendingItems.filter((p) => p.status === 'archived').length,
    }),
    [pendingItems],
  );

  const owners = useMemo(
    () =>
      Array.from(new Set(pendingItems.map((p) => p.owner)))
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [pendingItems],
  );

  const applyExtraFilters = (list: PendingItem[]) =>
    list.filter((item) => {
      if (impactFilter !== 'todos' && item.impact !== impactFilter) return false;
      if (ownerFilter !== 'todos' && item.owner !== ownerFilter) return false;
      return true;
    });

  const sortList = (list: PendingItem[]) => {
    if (sortBy === 'prazo') {
      return [...list].sort(
        (a, b) =>
          new Date(a.deadlineIso).getTime() - new Date(b.deadlineIso).getTime(),
      );
    }
    if (sortBy === 'recentes') {
      return [...list].sort(
        (a, b) =>
          new Date(b.createdAtIso).getTime() - new Date(a.createdAtIso).getTime(),
      );
    }
    return sortPendingByPriority(list);
  };

  const visibleItems = useMemo(() => {
    if (layoutMode !== 'lista') return [];
    const byStatusAndQuery = filterPendingItems(pendingItems, filter, query);
    return sortList(applyExtraFilters(byStatusAndQuery));
  }, [pendingItems, filter, query, impactFilter, ownerFilter, layoutMode, sortBy]);

  const boardColumns = useMemo(() => {
    if (layoutMode !== 'quadro') return [];
    const filteredAll = applyExtraFilters(filterPendingItems(pendingItems, 'todos', query));

    return [
      {
        id: 'open',
        title: 'Abertas no turno',
        items: sortPendingByPriority(filteredAll.filter((p) => p.status === 'open')),
      },
      {
        id: 'transferred',
        title: 'Transferidas',
        items: sortPendingByPriority(
          filteredAll.filter((p) => p.status === 'transferred'),
        ),
      },
      {
        id: 'done',
        title: 'Concluídas',
        items: filteredAll.filter((p) => p.status === 'done'),
      },
      {
        id: 'archived',
        title: 'Arquivadas',
        items: filteredAll.filter((p) => p.status === 'archived'),
      },
    ];
  }, [pendingItems, query, impactFilter, ownerFilter, layoutMode]);

  const totalBoardCount = boardColumns.reduce((acc, col) => acc + col.items.length, 0);

  const activeChips: ActiveFilterChip[] = [];
  if (query.trim()) {
    activeChips.push({
      id: 'q',
      label: `Busca: "${query.trim()}"`,
      onRemove: () => onQueryChange(''),
    });
  }
  if (layoutMode === 'lista' && filter !== 'abertas') {
    activeChips.push({
      id: 'status',
      label: `Estado: ${FILTER_LABEL[filter]}`,
      onRemove: () => onFilterChange('abertas'),
    });
  }
  if (impactFilter !== 'todos') {
    activeChips.push({
      id: 'impact',
      label: `Impacto: ${IMPACT_LABEL[impactFilter]}`,
      onRemove: () => onImpactFilterChange('todos'),
    });
  }
  if (ownerFilter !== 'todos') {
    activeChips.push({
      id: 'owner',
      label: `Resp.: ${ownerFilter}`,
      onRemove: () => onOwnerFilterChange('todos'),
    });
  }

  const clearAllFilters = () => {
    onQueryChange('');
    onFilterChange('abertas');
    onImpactFilterChange('todos');
    onOwnerFilterChange('todos');
  };

  const getFieldError = (fieldId: string) =>
    formErrors.find((e) => e.fieldId === fieldId)?.message;

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const errs: FieldErrorItem[] = [];
    if (!title.trim()) {
      errs.push({ fieldId: 'pend-title', message: 'Informe o título da pendência.' });
    }
    if (!owner.trim()) {
      errs.push({
        fieldId: 'pend-owner',
        message: 'Informe o responsável ou equipe.',
      });
    }
    const deadlineIso = fromDatetimeLocalValue(deadlineLocal, timezone);
    if (!deadlineIso) {
      errs.push({
        fieldId: 'pend-deadline',
        message: 'Informe um prazo limite válido.',
      });
    }

    if (errs.length > 0) {
      setFormErrors(errs);
      setErrorFocusKey((k) => k + 1);
      return;
    }

    const err = onCreatePending({
      title,
      description,
      impact,
      owner,
      deadlineIso: deadlineIso!,
      externalRef,
    });
    if (err) {
      setFormErrors([{ fieldId: 'pend-title', message: err }]);
      setErrorFocusKey((k) => k + 1);
      return;
    }
    setFormErrors([]);
    setTitle('');
    setDescription('');
    setExternalRef('');
    setShowCreateForm(false);
    onFilterChange('abertas');
  };

  return (
    <>
      <header className="sr-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5 min-w-0">
          <h1 className="font-headline text-[20px] sm:text-[22px] font-bold text-sr-text">
            {t.pendingQueueTitle}
          </h1>
          <p className="text-[13px] text-sr-muted">
            Priorizadas por impacto e prazo. IDs preservados ao cruzar turnos.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setShowCreateForm((v) => !v);
            setFormErrors([]);
          }}
          disabled={!activeShift}
          title={!activeShift ? 'Abra um turno primeiro para criar pendências.' : undefined}
          className="sr-btn-primary text-[13px] whitespace-nowrap"
        >
          <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{showCreateForm ? 'Fechar formulário' : t.newPendingAction}</span>
        </button>
      </header>

      {/* Expandable New Pending Form with GOV.UK Error Summary */}
      {showCreateForm && activeShift && (
        <form
          onSubmit={handleCreate}
          noValidate
          className="sr-card p-4 sm:p-5 flex flex-col gap-4"
        >
          <h2 className="font-headline text-[18px] font-semibold text-sr-text">
            Criar nova pendência no {activeShift.code}
          </h2>

          <ErrorSummary errors={formErrors} focusKey={errorFocusKey} />

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1 md:col-span-2">
              <span className="text-[12px] font-semibold text-sr-text">
                Título da ação
              </span>
              <input
                id="pend-title"
                type="text"
                aria-invalid={Boolean(getFieldError('pend-title'))}
                aria-describedby={getFieldError('pend-title') ? 'pend-title-err' : undefined}
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (formErrors.length > 0) {
                    setFormErrors((prev) => prev.filter((x) => x.fieldId !== 'pend-title'));
                  }
                }}
                placeholder="Ex.: Conferir alinhamento do acoplamento da bomba B-04"
                className="sr-input px-3 text-[14px]"
              />
              {getFieldError('pend-title') && (
                <span id="pend-title-err" className="text-[12px] font-semibold text-sr-danger">
                  {getFieldError('pend-title')}
                </span>
              )}
            </label>

            <label className="flex flex-col gap-1 md:col-span-2">
              <span className="text-[12px] font-semibold text-sr-text">
                Descrição / contexto
              </span>
              <textarea
                id="pend-description"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Descreva a ação necessária para o próximo turno..."
                className="sr-input p-3 text-[14px]"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-semibold text-sr-text">
                Impacto operacional
              </span>
              <select
                id="pend-impact"
                value={impact}
                onChange={(e) => setImpact(e.target.value as PendingImpact)}
                className="sr-input px-3 text-[14px]"
              >
                <option value="alto">Alto — Risco de parada</option>
                <option value="medio">Médio — Acompanhamento programado</option>
                <option value="baixo">Baixo — Rotina de turno</option>
              </select>
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-semibold text-sr-text">
                Responsável / Equipe
              </span>
              <input
                id="pend-owner"
                type="text"
                aria-invalid={Boolean(getFieldError('pend-owner'))}
                aria-describedby={getFieldError('pend-owner') ? 'pend-owner-err' : undefined}
                value={owner}
                onChange={(e) => {
                  setOwner(e.target.value);
                  if (formErrors.length > 0) {
                    setFormErrors((prev) => prev.filter((x) => x.fieldId !== 'pend-owner'));
                  }
                }}
                className="sr-input px-3 text-[14px]"
              />
              {getFieldError('pend-owner') && (
                <span id="pend-owner-err" className="text-[12px] font-semibold text-sr-danger">
                  {getFieldError('pend-owner')}
                </span>
              )}
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-semibold text-sr-text">
                Prazo limite ({offsetLabel})
              </span>
              <input
                id="pend-deadline"
                type="datetime-local"
                aria-invalid={Boolean(getFieldError('pend-deadline'))}
                aria-describedby={getFieldError('pend-deadline') ? 'pend-deadline-err' : undefined}
                value={deadlineLocal}
                onChange={(e) => {
                  setDeadlineLocal(e.target.value);
                  if (formErrors.length > 0) {
                    setFormErrors((prev) => prev.filter((x) => x.fieldId !== 'pend-deadline'));
                  }
                }}
                className="sr-input px-3 font-mono text-[13px]"
              />
              {getFieldError('pend-deadline') && (
                <span id="pend-deadline-err" className="text-[12px] font-semibold text-sr-danger">
                  {getFieldError('pend-deadline')}
                </span>
              )}
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-semibold text-sr-text">
                Referência externa (opcional)
              </span>
              <input
                id="pend-external-ref"
                type="text"
                value={externalRef}
                onChange={(e) => setExternalRef(e.target.value)}
                placeholder="Ex.: OS-2026-901 (apenas texto)"
                className="sr-input px-3 font-mono text-[13px]"
              />
            </label>
          </div>

          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setShowCreateForm(false);
                setFormErrors([]);
              }}
              className="sr-btn-secondary text-[13px]"
            >
              Cancelar
            </button>
            <button type="submit" className="sr-btn-primary text-[13px]">
              Registrar pendência
            </button>
          </div>
        </form>
      )}

      {/* Filters, Search & View Toggle */}
      <section className="sr-card p-3 sm:p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-input w-full sm:flex-1 min-w-0 sm:min-w-[200px] flex items-center gap-2 px-3">
            <Search className="w-4 h-4 text-sr-icon shrink-0" aria-hidden="true" />
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              placeholder="Buscar por ID, título ou responsável...  [/]"
              aria-label="Buscar pendências"
              className="w-full min-w-0 min-h-[44px] bg-transparent border-0 p-0 focus:outline-none text-[14px] text-sr-text"
            />
          </label>

          <select
            aria-label="Filtrar por impacto"
            value={impactFilter}
            onChange={(e) =>
              onImpactFilterChange(e.target.value as 'todos' | PendingImpact)
            }
            className="sr-input px-3 text-[13px] w-full sm:w-auto"
          >
            <option value="todos">Todos impactos</option>
            <option value="alto">Impacto Alto</option>
            <option value="medio">Impacto Médio</option>
            <option value="baixo">Impacto Baixo</option>
          </select>

          <select
            aria-label="Filtrar por responsável"
            value={ownerFilter}
            onChange={(e) => onOwnerFilterChange(e.target.value)}
            className="sr-input px-3 text-[13px] w-full sm:w-auto max-w-full sm:max-w-[200px]"
          >
            <option value="todos">Todos responsáveis</option>
            {owners.map((ow) => (
              <option key={ow} value={ow}>
                {ow}
              </option>
            ))}
          </select>

          <select
            aria-label="Ordenar pendências"
            value={sortBy}
            onChange={(e) =>
              setSortBy(e.target.value as 'prioridade' | 'prazo' | 'recentes')
            }
            className="sr-input px-3 text-[13px] w-full sm:w-auto"
          >
            <option value="prioridade">Ordem: Prioridade</option>
            <option value="prazo">Ordem: Menor prazo</option>
            <option value="recentes">Ordem: Mais recentes</option>
          </select>

          <div
            className="flex items-center gap-1"
            role="group"
            aria-label="Modo de visualização"
          >
            <button
              type="button"
              onClick={() => onLayoutModeChange('lista')}
              aria-pressed={layoutMode === 'lista'}
              className={`${layoutMode === 'lista' ? 'sr-tab-active' : 'sr-tab'} gap-1`}
            >
              <List className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Lista</span>
            </button>
            <button
              type="button"
              onClick={() => onLayoutModeChange('quadro')}
              aria-pressed={layoutMode === 'quadro'}
              className={`${layoutMode === 'quadro' ? 'sr-tab-active' : 'sr-tab'} gap-1`}
            >
              <Columns3 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Quadro</span>
            </button>
          </div>
        </div>

        {layoutMode === 'lista' && (
          <div
            className="flex flex-wrap items-center gap-1.5"
            role="group"
            aria-label="Filtrar pendências por status"
          >
            {(
              [
                { id: 'abertas', label: `Abertas (${counts.abertas})` },
                { id: 'transferidas', label: `Transferidas (${counts.transferidas})` },
                { id: 'concluidas', label: `Concluídas (${counts.concluidas})` },
                { id: 'arquivadas', label: `Arquivadas (${counts.arquivadas})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => onFilterChange(tab.id)}
                aria-pressed={filter === tab.id}
                className={filter === tab.id ? 'sr-tab-active' : 'sr-tab'}
              >
                {tab.label}
              </button>
            ))}
          </div>
        )}

        <FilterChipsBar
          resultCount={layoutMode === 'quadro' ? totalBoardCount : visibleItems.length}
          totalCount={pendingItems.length}
          singularLabel="pendência"
          pluralLabel="pendências"
          chips={activeChips}
          onClearAll={clearAllFilters}
        />
      </section>

      {/* Content: LIST (semantic table on desktop, compact rows on mobile) or BOARD */}
      {layoutMode === 'lista' ? (
        visibleItems.length === 0 ? (
          <div className="sr-card p-8 text-center flex flex-col items-center gap-2">
            <SearchX className="w-7 h-7 text-sr-muted" aria-hidden="true" />
            <h2 className="text-[16px] font-semibold text-sr-text">
              {pendingItems.length === 0
                ? 'Nenhuma pendência registrada ainda'
                : 'Nenhuma pendência encontrada'}
            </h2>
            <p className="text-[13px] text-sr-muted max-w-md">
              {pendingItems.length === 0
                ? !activeShift
                  ? 'Abra um turno para começar a registrar ações e transferi-las entre equipes.'
                  : 'Crie a primeira pendência para acompanhar ações abertas neste turno.'
                : 'Ajuste a busca ou limpe os filtros para ver a fila completa.'}
            </p>
            {pendingItems.length > 0 && (
              <SpellingHint
                term={query}
                candidates={() => applyExtraFilters(filterPendingItems(pendingItems, filter, ''))}
                choose={onQueryChange}
              />
            )}
            {pendingItems.length === 0 ? (
              !activeShift && onOpenNewShift ? (
                <button
                  type="button"
                  onClick={onOpenNewShift}
                  className="sr-btn-primary text-[13px] mt-1"
                >
                  Abrir turno
                </button>
              ) : activeShift ? (
                <button
                  type="button"
                  onClick={() => setShowCreateForm(true)}
                  className="sr-btn-primary text-[13px] mt-1"
                >
                  Nova pendência
                </button>
              ) : null
            ) : (
              <button
                type="button"
                onClick={clearAllFilters}
                className="sr-btn-secondary text-[13px] mt-1"
              >
                Limpar filtros
              </button>
            )}
          </div>
        ) : (
          <section className="sr-card overflow-hidden">
            {/* Desktop semantic table */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-[13px]">
                <caption className="sr-only">
                  Lista de pendências operacionais filtradas
                </caption>
                <thead className="bg-sr-surface-subtle border-b border-sr-border text-[12px] text-sr-muted">
                  <tr>
                    <th scope="col" className="px-4 py-2.5 font-semibold whitespace-nowrap">
                      ID
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-semibold">
                      Título / Estado
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-semibold whitespace-nowrap">
                      Impacto
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-semibold">
                      Responsável
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-semibold whitespace-nowrap">
                      Prazo / Conclusão
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-semibold text-right whitespace-nowrap">
                      Ação
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-sr-border-subtle">
                  {visibleItems.map((item) => {
                    const overdue =
                      (item.status === 'open' || item.status === 'transferred') &&
                      isDeadlineOverdue(item.deadlineIso);
                    return (
                      <tr
                        key={item.id}
                        className="hover:bg-sr-surface-subtle transition-colors"
                      >
                        <td className="px-4 py-3 font-mono font-semibold text-sr-link tabular-nums whitespace-nowrap align-top">
                          {item.id}
                        </td>
                        <td className="px-4 py-3 align-top">
                          <button
                            type="button"
                            onClick={() => onOpenDetail(item.id)}
                            className="text-left font-semibold text-sr-text hover:text-sr-link hover:underline cursor-pointer min-h-[44px] inline-flex items-center py-1"
                          >
                            {item.title}
                          </button>
                          <div className="flex flex-wrap items-center gap-2 mt-1 text-[11px] text-sr-muted">
                            <PendingStatusBadge
                              status={item.status}
                              transferredFromCode={item.transferredFromCode}
                              concludedInShiftCode={item.concludedInShiftCode}
                            />
                            <span className="font-mono tabular-nums">
                              {item.auditTrail.length} reg. na trilha
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap align-top">
                          <ImpactBadge impact={item.impact} compact />
                        </td>
                        <td className="px-4 py-3 text-sr-text align-top">
                          {item.owner}
                        </td>
                        <td className="px-4 py-3 font-mono text-[12px] tabular-nums text-sr-muted whitespace-nowrap align-top">
                          {item.status === 'done' && item.concludedAtIso
                            ? formatTimestamp(item.concludedAtIso, item.timezone, 'compact')
                            : formatTimestamp(item.deadlineIso, item.timezone, 'compact')}
                          {overdue && (
                            <span className="block font-sans font-semibold text-sr-danger mt-0.5">
                              Prazo vencido
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap align-top">
                          <button
                            type="button"
                            onClick={() => onOpenDetail(item.id)}
                            className="sr-btn-secondary text-[12px] px-3"
                          >
                            Detalhe
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile compact row list */}
            <ul className="lg:hidden divide-y divide-sr-border-subtle">
              {visibleItems.map((item) => {
                const overdue =
                  (item.status === 'open' || item.status === 'transferred') &&
                  isDeadlineOverdue(item.deadlineIso);
                return (
                  <li key={item.id} className="p-3.5 flex flex-col gap-2">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-[12px] font-semibold text-sr-link tabular-nums">
                          {item.id}
                        </span>
                        <PendingStatusBadge
                          status={item.status}
                          transferredFromCode={item.transferredFromCode}
                          concludedInShiftCode={item.concludedInShiftCode}
                        />
                      </div>
                      <ImpactBadge impact={item.impact} compact />
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenDetail(item.id)}
                      className="text-left text-[15px] font-semibold text-sr-text hover:text-sr-link hover:underline cursor-pointer leading-snug min-h-[44px] inline-flex items-center py-1"
                    >
                      {item.title}
                    </button>
                    <p className="text-[12px] text-sr-muted tabular-nums">
                      {item.owner} ·{' '}
                      {item.status === 'done' && item.concludedAtIso
                        ? `Concluída ${formatTimestamp(item.concludedAtIso, item.timezone, 'compact')}`
                        : `Prazo ${formatTimestamp(item.deadlineIso, item.timezone, 'compact')}`}
                      {overdue && (
                        <span className="font-semibold text-sr-danger">
                          {' '}· Prazo vencido
                        </span>
                      )}
                    </p>
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="font-mono text-[11px] text-sr-muted tabular-nums">
                        {item.auditTrail.length} reg. na trilha
                      </span>
                      <button
                        type="button"
                        onClick={() => onOpenDetail(item.id)}
                        className="sr-btn-secondary text-[13px]"
                      >
                        Ver detalhe
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        )
      ) : (
        /* Linear-inspired status board (responsive grid, zero page overflow) */
        <section
          aria-label="Quadro de pendências por estado"
          className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 items-start"
        >
          {boardColumns.map((col) => (
            <div key={col.id} className="sr-card flex flex-col min-w-0">
              <header className="px-3 py-2.5 border-b border-sr-border-subtle flex items-center justify-between gap-2">
                <h2 className="text-[13px] font-semibold text-sr-text truncate">
                  {col.title}
                </h2>
                <span className="font-mono text-[12px] font-semibold tabular-nums text-sr-muted">
                  {col.items.length}
                </span>
              </header>
              {col.items.length === 0 ? (
                <p className="p-4 text-[12px] text-sr-muted text-center">
                  Nenhum item
                </p>
              ) : (
                <ul className="divide-y divide-sr-border-subtle">
                  {col.items.map((item) => {
                    const overdue =
                      (item.status === 'open' || item.status === 'transferred') &&
                      isDeadlineOverdue(item.deadlineIso);
                    return (
                      <li key={item.id} className="p-3 flex flex-col gap-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[11px] font-semibold text-sr-link tabular-nums">
                            {item.id}
                          </span>
                          <ImpactBadge impact={item.impact} compact />
                        </div>
                        <button
                          type="button"
                          onClick={() => onOpenDetail(item.id)}
                          className="text-left text-[14px] font-semibold text-sr-text hover:text-sr-link hover:underline cursor-pointer leading-snug min-h-[44px] inline-flex items-center py-1"
                        >
                          {item.title}
                        </button>
                        <span className="text-[11px] text-sr-muted tabular-nums">
                          {item.owner} · {formatTimestamp(item.deadlineIso, item.timezone, 'short')}
                          {overdue && (
                            <span className="font-semibold text-sr-danger">
                              {' '}· Vencida
                            </span>
                          )}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          ))}
        </section>
      )}

      <SafetyFooter timezone={timezone} language={language} />
    </>
  );
}

// Reutiliza palavras apenas enquanto o registro existir e o título não mudar.
const titleWords = new WeakMap<{ title: string }, { title: string; words: { word: string; key: string }[] }>();
const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

function suggestionWords(item: { title: string }) {
  const cached = titleWords.get(item);
  if (cached && cached.title === item.title) return cached.words;
  const words = item.title.split(/[\s,;:()!?–—]+/)
    .map(word => ({ word, key: fold(word) }))
    .filter(({ key }) => /^[a-z]{5,40}$/.test(key));
  if (item.title.length <= 256) titleWords.set(item, { title: item.title, words });
  return words;
}

// Sugestão opcional apenas para palavras inteiras. Não amplia a lista de resultados.
function SpellingHint({ term, candidates, choose }: {
  term: string;
  candidates: () => ReadonlyArray<{ title: string }>;
  choose: (word: string) => void;
}) {
  const query = fold(term.trim());
  if (!/^[a-z]{5,40}$/.test(query)) return null;

  function oneEdit(word: string) {
    if (Math.abs(word.length - query.length) > 1) return false;
    const [short, long] = word.length < query.length ? [word, query] : [query, word];
    let i = 0;
    while (i < short.length && short[i] === long[i]) i++;
    if (short.length !== long.length) return short.slice(i) === long.slice(i + 1);
    if (i === short.length) return false;
    return short.slice(i + 1) === long.slice(i + 1) ||
      (short[i] === long[i + 1] && short[i + 1] === long[i] && short.slice(i + 2) === long.slice(i + 2));
  }

  let suggestion = '';
  let suggestionKey = '';
  for (const item of candidates()) {
    for (const { word, key } of suggestionWords(item)) {
      if (!oneEdit(key)) continue;
      if (suggestion && suggestionKey !== key) return null;
      suggestionKey = key;
      suggestion = word;
    }
  }
  if (!suggestion) return null;
  return (
    <button type="button" className="min-h-[44px] px-3 underline underline-offset-4 rounded focus-visible:outline-2"
      onClick={() => choose(suggestion)}>
      Você quis dizer <strong>{suggestion}</strong>?
    </button>
  );
}
