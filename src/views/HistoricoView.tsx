import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  CheckCircle2,
  Clock,
  List,
  PlayCircle,
  Printer,
  Search,
  SearchX,
  Table,
} from 'lucide-react';
import { FilterChipsBar, type ActiveFilterChip } from '../components/FilterChipsBar.tsx';
import { SafetyFooter } from '../components/SafetyFooter.tsx';
import { formatShiftRange } from '../lib/date.ts';
import { filterHistoryShifts, type HistoryFilterId } from '../lib/domain.ts';
import { UI_TEXT } from '../lib/i18n.ts';
import type { ExportDownloadResult } from '../lib/storage.ts';
import { isTypingTarget } from '../lib/viewHelpers.ts';
import type {
  LanguageId,
  ShiftRecordDatabase,
  TimezoneId,
} from '../types/shift.ts';

export type HistoryLayoutMode = 'lista' | 'tabela';

interface HistoricoViewProps {
  db: ShiftRecordDatabase;
  timezone: TimezoneId;
  language: LanguageId;
  query: string;
  filter: HistoryFilterId;
  layoutMode: HistoryLayoutMode;
  onQueryChange: (q: string) => void;
  onFilterChange: (filter: HistoryFilterId) => void;
  onLayoutModeChange: (mode: HistoryLayoutMode) => void;
  onOpenActiveShift: () => void;
  onOpenNewShift?: () => void;
  onOpenHandover: (shiftId: string) => void;
  onExportCsv: () => ExportDownloadResult;
  onExportPdf: () => ExportDownloadResult;
}

const FILTER_LABEL: Record<HistoryFilterId, string> = {
  todos: 'Todos',
  noturno: 'Turnos noturnos',
  abertos: 'Abertos',
  entregues: 'Entregues',
};

export function HistoricoView({
  db,
  timezone,
  language,
  query,
  filter,
  layoutMode,
  onQueryChange,
  onFilterChange,
  onLayoutModeChange,
  onOpenActiveShift,
  onOpenNewShift,
  onOpenHandover,
  onExportCsv,
  onExportPdf,
}: HistoricoViewProps) {
  const [exportNotice, setExportNotice] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');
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

  const visibleShifts = useMemo(() => {
    const list = filterHistoryShifts(db, filter, query);
    if (sortOrder === 'asc') {
      return [...list].reverse();
    }
    return list;
  }, [db, filter, query, sortOrder]);

  const { nightCount, openCount, deliveredCount } = useMemo(() => {
    let night = 0;
    let open = 0;
    let delivered = 0;
    for (const s of db.shifts) {
      if (s.crossesMidnight) night += 1;
      if (s.status === 'open' || s.status === 'awaiting_receipt') open += 1;
      if (s.status === 'awaiting_receipt' || s.status === 'received') {
        delivered += 1;
      }
    }
    return { nightCount: night, openCount: open, deliveredCount: delivered };
  }, [db.shifts]);

  const handoverById = useMemo(
    () => new Map(db.handovers.map((h) => [h.id, h])),
    [db.handovers],
  );

  const occCountByShiftId = useMemo(() => {
    const counts = new Map<string, number>();
    for (const occ of db.occurrences) {
      counts.set(occ.shiftId, (counts.get(occ.shiftId) ?? 0) + 1);
    }
    return counts;
  }, [db.occurrences]);

  const activeChips: ActiveFilterChip[] = [];
  if (query.trim()) {
    activeChips.push({
      id: 'q',
      label: `Busca: "${query.trim()}"`,
      onRemove: () => onQueryChange(''),
    });
  }
  if (filter !== 'todos') {
    activeChips.push({
      id: 'filter',
      label: `Filtro: ${FILTER_LABEL[filter]}`,
      onRemove: () => onFilterChange('todos'),
    });
  }

  const clearAllFilters = () => {
    onQueryChange('');
    onFilterChange('todos');
  };

  return (
    <>
      <header className="sr-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5 min-w-0">
          <h1 className="font-headline text-[20px] sm:text-[22px] font-bold text-sr-text">
            {UI_TEXT[language].historyTitle}
          </h1>
          <p className="text-[13px] text-sr-muted">
            Consulte turnos registrados, passagens declaradas e exporte relatórios locais.
          </p>
        </div>
        <div className="no-print flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => {
              const res = onExportCsv();
              setExportNotice(
                res.ok
                  ? {
                      kind: 'success',
                      text: 'Relatório CSV exportado com turnos, datas e fuso explícito.',
                    }
                  : {
                      kind: 'error',
                      text:
                        res.error ??
                        'Não foi possível gerar a exportação CSV.',
                    },
              );
            }}
            className="sr-btn-secondary text-[13px] whitespace-nowrap"
          >
            <Table className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Exportar CSV</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const res = onExportPdf();
              setExportNotice(
                res.ok
                  ? {
                      kind: 'success',
                      text: 'Resumo PDF aberto para impressão/salvamento no navegador.',
                    }
                  : {
                      kind: 'error',
                      text:
                        res.error ??
                        'Não foi possível abrir a impressão/PDF.',
                    },
              );
            }}
            className="sr-btn-primary text-[13px] whitespace-nowrap"
          >
            <Printer className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Exportar PDF</span>
          </button>
        </div>
      </header>

      {exportNotice && (
        <div
          role={exportNotice.kind === 'error' ? 'alert' : 'status'}
          aria-live={exportNotice.kind === 'error' ? 'assertive' : 'polite'}
          className={`no-print p-3.5 rounded-xl flex items-center gap-2 text-[13px] font-semibold ${
            exportNotice.kind === 'error' ? 'sr-badge-danger' : 'sr-badge-success'
          }`}
        >
          {exportNotice.kind === 'error' ? (
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          )}
          <span>{exportNotice.text}</span>
        </div>
      )}

      {/* Search, Filter & Layout Toggle */}
      <section className="no-print sr-card p-3 sm:p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-input w-full sm:flex-1 min-w-0 sm:min-w-[220px] flex items-center gap-2 px-3">
            <Search className="w-4 h-4 text-sr-icon shrink-0" aria-hidden="true" />
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              placeholder="Buscar por turno, responsável, equipamento ou ID...  [/]"
              aria-label="Buscar no histórico de turnos"
              className="w-full min-w-0 min-h-[44px] border-0 bg-transparent p-0 focus:outline-none text-[14px] text-sr-text"
            />
          </label>

          <button
            type="button"
            onClick={() => setSortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
            className="sr-btn-secondary text-[12px] whitespace-nowrap w-full sm:w-auto"
          >
            <ArrowUpDown className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{sortOrder === 'desc' ? 'Mais recentes' : 'Mais antigos'}</span>
          </button>

          <div
            className="hidden md:flex items-center gap-1"
            role="group"
            aria-label="Modo de visualização do histórico"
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
              onClick={() => onLayoutModeChange('tabela')}
              aria-pressed={layoutMode === 'tabela'}
              className={`${layoutMode === 'tabela' ? 'sr-tab-active' : 'sr-tab'} gap-1`}
            >
              <Table className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Tabela</span>
            </button>
          </div>
        </div>

        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Filtrar histórico"
        >
          {(
            [
              { id: 'todos', label: `Todos (${db.shifts.length})` },
              { id: 'noturno', label: `Turnos noturnos (${nightCount})` },
              { id: 'abertos', label: `Abertos (${openCount})` },
              { id: 'entregues', label: `Entregues (${deliveredCount})` },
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

        <FilterChipsBar
          resultCount={visibleShifts.length}
          totalCount={db.shifts.length}
          singularLabel="turno"
          pluralLabel="turnos"
          chips={activeChips}
          onClearAll={clearAllFilters}
        />
      </section>

      {/* History List or Semantic Table */}
      {visibleShifts.length === 0 ? (
        <section className="sr-card border-dashed border-sr-border-strong p-8 flex flex-col items-center text-center gap-2.5">
          <SearchX className="w-7 h-7 text-sr-muted" aria-hidden="true" />
          <h2 className="font-headline text-[18px] font-semibold text-sr-text">
            {db.shifts.length === 0
              ? 'Nenhum turno registrado ainda'
              : 'Nenhum turno encontrado'}
          </h2>
          <p className="text-[13px] text-sr-muted max-w-md">
            {db.shifts.length === 0
              ? 'Abra o primeiro turno para iniciar o histórico local de ocorrências, pendências e passagens.'
              : 'Ajuste o termo de pesquisa ou limpe os filtros para visualizar o histórico local.'}
          </p>
          {db.shifts.length === 0 && onOpenNewShift ? (
            <button
              type="button"
              onClick={onOpenNewShift}
              className="sr-btn-primary text-[13px] mt-1"
            >
              Abrir primeiro turno
            </button>
          ) : (
            <button
              type="button"
              onClick={clearAllFilters}
              className="sr-btn-secondary text-[13px] mt-1"
            >
              Limpar filtros
            </button>
          )}
        </section>
      ) : layoutMode === 'tabela' ? (
        <section className="print-card sr-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[13px]">
              <caption className="sr-only">
                Histórico pesquisável de turnos e passagens
              </caption>
              <thead className="bg-sr-surface-subtle border-b border-sr-border text-[12px] text-sr-muted">
                <tr>
                  <th scope="col" className="px-4 py-2.5 font-semibold whitespace-nowrap">
                    Turno / Área
                  </th>
                  <th scope="col" className="px-4 py-2.5 font-semibold whitespace-nowrap">
                    Estado
                  </th>
                  <th scope="col" className="px-4 py-2.5 font-semibold whitespace-nowrap">
                    Período (fuso)
                  </th>
                  <th scope="col" className="px-4 py-2.5 font-semibold">
                    Entrega / Recebimento
                  </th>
                  <th scope="col" className="px-4 py-2.5 font-semibold text-right whitespace-nowrap no-print">
                    Ação
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-sr-border-subtle">
                {visibleShifts.map((shift) => {
                  const handover = shift.handoverId
                    ? handoverById.get(shift.handoverId) ?? null
                    : null;
                  const occCount = occCountByShiftId.get(shift.id) ?? 0;
                  return (
                    <tr
                      key={shift.id}
                      className="hover:bg-sr-surface-subtle transition-colors"
                    >
                      <td className="px-4 py-3 align-top">
                        <span className="font-semibold text-sr-text block">
                          {shift.label}
                        </span>
                        <span className="text-[12px] text-sr-muted">
                          {shift.area}
                          {shift.crossesMidnight ? ' · Cruza meia-noite' : ''}
                        </span>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap align-top">
                        <span
                          className={`inline-flex items-center gap-1 text-[12px] font-semibold ${
                            shift.status === 'open'
                              ? 'text-sr-success'
                              : shift.status === 'awaiting_receipt'
                                ? 'text-sr-warning'
                                : 'text-sr-muted'
                          }`}
                        >
                          {shift.status === 'open' ? (
                            <PlayCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          ) : shift.status === 'awaiting_receipt' ? (
                            <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          )}
                          <span>
                            {shift.status === 'open'
                              ? 'Em andamento'
                              : shift.status === 'awaiting_receipt'
                                ? 'Aguard. receb.'
                                : 'Recebido'}
                          </span>
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-[12px] tabular-nums text-sr-muted whitespace-nowrap align-top">
                        {formatShiftRange(shift.startIso, shift.endIso, shift.timezone, true)}
                      </td>
                      <td className="px-4 py-3 text-[12px] text-sr-muted align-top">
                        {shift.status === 'open'
                          ? `${shift.operatorName} · ${occCount} ocorr.`
                          : handover
                            ? `Entregue: ${handover.deliveredByName ?? shift.operatorName} · Recebido: ${handover.receivedByName ?? 'Pendente'}`
                            : shift.operatorName}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap align-top no-print">
                        <button
                          type="button"
                          onClick={() =>
                            shift.status === 'open'
                              ? onOpenActiveShift()
                              : onOpenHandover(shift.id)
                          }
                          className={
                            shift.status === 'open' || shift.status === 'awaiting_receipt'
                              ? 'sr-btn-primary text-[12px] px-3'
                              : 'sr-btn-secondary text-[12px] px-3'
                          }
                        >
                          {shift.status === 'open'
                            ? 'Abrir turno'
                            : shift.status === 'awaiting_receipt'
                              ? 'Confirmar receb.'
                              : 'Ver passagem'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <section className="sr-card divide-y divide-sr-border-subtle">
          {visibleShifts.map((shift) => {
            const handover = shift.handoverId
              ? handoverById.get(shift.handoverId) ?? null
              : null;
            const occCount = occCountByShiftId.get(shift.id) ?? 0;

            return (
              <article
                key={shift.id}
                className="print-card p-4 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="flex flex-col gap-1 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-[12px]">
                    <span
                      className={`inline-flex items-center gap-1 font-semibold ${
                        shift.status === 'open'
                          ? 'text-sr-success'
                          : shift.status === 'awaiting_receipt'
                            ? 'text-sr-warning'
                            : 'text-sr-muted'
                      }`}
                    >
                      {shift.status === 'open' ? (
                        <PlayCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      ) : shift.status === 'awaiting_receipt' ? (
                        <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      )}
                      <span>
                        {shift.status === 'open'
                          ? 'Em andamento'
                          : shift.status === 'awaiting_receipt'
                            ? 'Aguardando recebimento'
                            : 'Recebido'}
                      </span>
                    </span>
                    {shift.crossesMidnight && (
                      <span className="font-semibold text-sr-link">
                        Cruza meia-noite
                      </span>
                    )}
                    <span className="font-mono tabular-nums text-sr-muted">
                      {formatShiftRange(shift.startIso, shift.endIso, shift.timezone, true)}
                    </span>
                  </div>

                  <h2 className="font-headline text-[17px] font-semibold text-sr-text">
                    {shift.label} · {shift.area}
                  </h2>

                  <p className="text-[13px] text-sr-muted leading-relaxed">
                    {shift.status === 'open' ? (
                      <>
                        {shift.operatorName} · {occCount} ocorrência(s) ·{' '}
                        {shift.linkedPendingIds.length} pendência(s)
                        {shift.linkedPendingIds.length > 0
                          ? ` (${shift.linkedPendingIds.join(', ')})`
                          : ''}
                      </>
                    ) : shift.status === 'awaiting_receipt' && handover ? (
                      <>
                        Entregue por {handover.deliveredByName ?? shift.operatorName} · Recebimento pendente ·{' '}
                        {handover.transferredPendingIds.length > 0
                          ? `Transfere ${handover.transferredPendingIds.join(', ')}`
                          : `${handover.occurrenceCount} ocorrência(s)`}
                      </>
                    ) : handover ? (
                      <>
                        Entregue por {handover.deliveredByName ?? shift.operatorName} · Recebido por{' '}
                        {handover.receivedByName ?? 'Não registrado'} ·{' '}
                        {handover.transferredPendingIds.length > 0
                          ? `Transferiu ${handover.transferredPendingIds.join(', ')}`
                          : `${handover.occurrenceCount} ocorrência(s)`}
                      </>
                    ) : (
                      <>
                        {shift.operatorName} · {occCount} ocorrência(s)
                      </>
                    )}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    shift.status === 'open'
                      ? onOpenActiveShift()
                      : onOpenHandover(shift.id)
                  }
                  className={
                    shift.status === 'open' || shift.status === 'awaiting_receipt'
                      ? 'no-print sr-btn-primary text-[13px] whitespace-nowrap'
                      : 'no-print sr-btn-secondary text-[13px] whitespace-nowrap'
                  }
                >
                  {shift.status === 'open'
                    ? 'Abrir turno'
                    : shift.status === 'awaiting_receipt'
                      ? 'Confirmar recebimento'
                      : 'Ver passagem'}
                </button>
              </article>
            );
          })}
        </section>
      )}

      <SafetyFooter timezone={timezone} language={language} />
    </>
  );
}
