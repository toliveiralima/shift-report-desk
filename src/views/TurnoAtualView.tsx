import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  CheckSquare,
  Clock,
  LogIn,
  Moon,
  PlayCircle,
  Search,
  SearchX,
  Send,
} from 'lucide-react';
import { ConfirmModal } from '../components/ConfirmModal.tsx';
import { ErrorSummary, type FieldErrorItem } from '../components/ErrorSummary.tsx';
import { FilterChipsBar, type ActiveFilterChip } from '../components/FilterChipsBar.tsx';
import { SafetyFooter } from '../components/SafetyFooter.tsx';
import { ImpactBadge, PendingStatusBadge } from '../components/StatusBadges.tsx';
import {
  formatShiftRange,
  formatTimestamp,
  getTimezoneOffsetLabel,
  isDeadlineOverdue,
} from '../lib/date.ts';
import { UI_TEXT } from '../lib/i18n.ts';
import {
  groupOccurrencesByDate,
  isTypingTarget,
  sortPendingByPriority,
} from '../lib/viewHelpers.ts';
import type {
  HandoverRecord,
  LanguageId,
  Occurrence,
  PendingImpact,
  PendingItem,
  Shift,
  TimezoneId,
} from '../types/shift.ts';

interface TurnoAtualViewProps {
  activeShift: Shift | null;
  activeHandover: HandoverRecord | null;
  awaitingReceiptShift: Shift | null;
  awaitingHandover: HandoverRecord | null;
  lastDeliveredShift: Shift | null;
  occurrences: Occurrence[];
  openPendingItems: PendingItem[];
  timezone: TimezoneId;
  language: LanguageId;
  searchQuery: string;
  impactFilter: 'todos' | PendingImpact;
  onSearchQueryChange: (q: string) => void;
  onImpactFilterChange: (impact: 'todos' | PendingImpact) => void;
  onOpenNewShift: () => void;
  onGoToHandover: (shiftId?: string) => void;
  onGoToOccurrences: (editOccurrenceId?: string) => void;
  onOpenPendingDetail: (pendingId: string) => void;
  onQuickAddOccurrence: (title: string) => string | null;
  onQuickAddPending: (input: {
    title: string;
    owner: string;
    impact: PendingImpact;
  }) => string | null;
  onConcludePending: (pendingId: string) => string | null;
  onDirtyChange: (dirty: boolean) => void;
  storageLabel?: string;
  onGoToPendingQueue?: () => void;
}

const IMPACT_LABEL: Record<PendingImpact, string> = {
  alto: 'Alto',
  medio: 'Médio',
  baixo: 'Baixo',
};

export function TurnoAtualView({
  activeShift,
  activeHandover,
  awaitingReceiptShift,
  awaitingHandover,
  lastDeliveredShift,
  occurrences,
  openPendingItems,
  timezone,
  language,
  searchQuery,
  impactFilter,
  onSearchQueryChange,
  onImpactFilterChange,
  onOpenNewShift,
  onGoToHandover,
  onGoToOccurrences,
  onOpenPendingDetail,
  onQuickAddOccurrence,
  onQuickAddPending,
  onConcludePending,
  onDirtyChange,
  storageLabel,
  onGoToPendingQueue,
}: TurnoAtualViewProps) {
  const t = UI_TEXT[language];
  const [mode, setMode] = useState<'ocorrencia' | 'pendencia'>('ocorrencia');
  const [quickText, setQuickText] = useState('');
  const [quickOwner, setQuickOwner] = useState('Equipe Próximo Turno');
  const [quickImpact, setQuickImpact] = useState<PendingImpact>('medio');
  const [quickErrors, setQuickErrors] = useState<FieldErrorItem[]>([]);
  const [quickErrorFocusKey, setQuickErrorFocusKey] = useState(0);
  const [quickSuccess, setQuickSuccess] = useState<string | null>(null);
  const [pendingToConclude, setPendingToConclude] = useState<PendingItem | null>(
    null,
  );
  const [concludeError, setConcludeError] = useState<string | null>(null);
  const [pendingSort, setPendingSort] = useState<'prioridade' | 'prazo'>('prioridade');

  const inputRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const lastSubmitRef = useRef<{ sig: string; at: number } | null>(null);
  const offsetLabel = getTimezoneOffsetLabel(timezone);

  // Contextual keyboard shortcut: "/" focuses search (never inside form fields or modals)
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

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const prioritizedPending = useMemo(
    () => sortPendingByPriority(openPendingItems),
    [openPendingItems],
  );

  const urgentPendingItems = useMemo(
    () =>
      prioritizedPending.filter(
        (item) => item.impact === 'alto' || isDeadlineOverdue(item.deadlineIso),
      ),
    [prioritizedPending],
  );

  const filteredPending = useMemo(() => {
    const matched = prioritizedPending.filter((item) => {
      if (impactFilter !== 'todos' && item.impact !== impactFilter) return false;
      if (!normalizedQuery) return true;
      const hay = [
        item.id,
        item.title,
        item.description,
        item.owner,
        item.originShiftCode,
        item.externalRef,
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(normalizedQuery);
    });
    if (pendingSort === 'prazo') {
      return [...matched].sort(
        (a, b) =>
          new Date(a.deadlineIso).getTime() - new Date(b.deadlineIso).getTime(),
      );
    }
    return matched;
  }, [prioritizedPending, impactFilter, normalizedQuery, pendingSort]);

  const filteredOccurrences = useMemo(() => {
    if (!normalizedQuery) return occurrences;
    return occurrences.filter((occ) => {
      const hay = [occ.id, occ.title, occ.description, occ.category, occ.authorName]
        .join(' ')
        .toLowerCase();
      return hay.includes(normalizedQuery);
    });
  }, [occurrences, normalizedQuery]);

  const groupedOccurrences = useMemo(
    () => groupOccurrencesByDate(filteredOccurrences, activeShift?.timezone ?? timezone, 'asc'),
    [filteredOccurrences, activeShift?.timezone, timezone],
  );

  const activeChips: ActiveFilterChip[] = [];
  if (searchQuery.trim()) {
    activeChips.push({
      id: 'q',
      label: `Busca: "${searchQuery.trim()}"`,
      onRemove: () => onSearchQueryChange(''),
    });
  }
  if (impactFilter !== 'todos') {
    activeChips.push({
      id: 'impact',
      label: `Impacto: ${IMPACT_LABEL[impactFilter]}`,
      onRemove: () => onImpactFilterChange('todos'),
    });
  }

  const clearAllFilters = () => {
    onSearchQueryChange('');
    onImpactFilterChange('todos');
  };

  const quickTitleError = quickErrors.find((e) => e.fieldId === 'sr-quick-text')?.message;

  const handleQuickSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = quickText.trim();
    if (!trimmed) {
      setQuickErrors([
        {
          fieldId: 'sr-quick-text',
          message:
            mode === 'ocorrencia'
              ? 'Descreva a ocorrência antes de adicionar ao turno.'
              : 'Informe o título da pendência antes de registrar.',
        },
      ]);
      setQuickErrorFocusKey((k) => k + 1);
      setQuickSuccess(null);
      return;
    }

    const sig = `${mode}:${trimmed.toLowerCase()}`;
    const now = Date.now();
    if (
      lastSubmitRef.current &&
      lastSubmitRef.current.sig === sig &&
      now - lastSubmitRef.current.at < 1500
    ) {
      setQuickText('');
      onDirtyChange(false);
      setQuickSuccess('Registro já enviado há instantes — duplicidade evitada.');
      return;
    }

    const err =
      mode === 'ocorrencia'
        ? onQuickAddOccurrence(trimmed)
        : onQuickAddPending({
            title: trimmed,
            owner: quickOwner.trim() || 'Equipe Próximo Turno',
            impact: quickImpact,
          });

    if (err) {
      setQuickErrors([{ fieldId: 'sr-quick-text', message: err }]);
      setQuickErrorFocusKey((k) => k + 1);
      setQuickSuccess(null);
      return;
    }

    lastSubmitRef.current = { sig, at: now };
    setQuickErrors([]);
    setQuickSuccess(
      mode === 'ocorrencia'
        ? `Ocorrência registrada com horário e fuso (${offsetLabel}).`
        : 'Pendência aberta na fila prioritária com ID único.',
    );
    setQuickText('');
    onDirtyChange(false);
  };

  const handleConfirmConclude = () => {
    if (!pendingToConclude) return;
    const err = onConcludePending(pendingToConclude.id);
    if (err) {
      setConcludeError(err);
      return;
    }
    const concludedId = pendingToConclude.id;
    setPendingToConclude(null);
    setConcludeError(null);
    setQuickSuccess(
      `${concludedId} concluída e removida da lista de transferência.`,
    );
  };

  if (!activeShift) {
    return (
      <>
        {awaitingReceiptShift ? (
          <header className="sr-card p-4 border-sr-warning-border flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-col gap-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md sr-badge-warning text-[12px] font-semibold">
                  <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Aguardando recebimento</span>
                </span>
                <span className="font-mono text-[12px] tabular-nums text-sr-muted">
                  {awaitingReceiptShift.code}
                  {awaitingHandover?.deliveredAtIso
                    ? ` · ${formatTimestamp(awaitingHandover.deliveredAtIso, awaitingReceiptShift.timezone, 'compact')}`
                    : ''}
                </span>
              </div>
              <h1 className="font-headline text-[20px] sm:text-[22px] font-bold text-sr-text text-balance">
                {awaitingReceiptShift.label} entregue por{' '}
                {awaitingHandover?.deliveredByName ?? awaitingReceiptShift.operatorName}
              </h1>
              <p className="text-[13px] text-sr-muted leading-relaxed">
                O próximo operador deve confirmar o recebimento separadamente. {openPendingItems.length} pendência(s) aberta(s) preservada(s) sem duplicar ID.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={onOpenNewShift}
                className="sr-btn-secondary text-[13px] flex-1 sm:flex-none whitespace-nowrap"
              >
                <LogIn className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Abrir turno</span>
              </button>
              <button
                type="button"
                onClick={() => onGoToHandover(awaitingReceiptShift.id)}
                className="sr-btn-primary text-[13px] flex-1 sm:flex-none whitespace-nowrap"
              >
                <CheckSquare className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Confirmar recebimento</span>
              </button>
            </div>
          </header>
        ) : (
          <header className="sr-card p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-col gap-1 min-w-0">
              <span className="text-[12px] font-semibold text-sr-muted">
                Sem turno aberto
                {lastDeliveredShift
                  ? ` · Último recebido: ${lastDeliveredShift.code} (${lastDeliveredShift.operatorName})`
                  : ''}
              </span>
              <h1 className="font-headline text-[20px] sm:text-[22px] font-bold text-sr-text">
                {t.noActiveShiftTitle}
              </h1>
              <p className="text-[13px] text-sr-muted">
                Abra um novo turno para retomar o diário cronológico com {openPendingItems.length} pendência(s) preservada(s).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              {lastDeliveredShift && (
                <button
                  type="button"
                  onClick={() => onGoToHandover(lastDeliveredShift.id)}
                  className="sr-btn-secondary text-[13px] flex-1 sm:flex-none whitespace-nowrap"
                >
                  Ver última passagem
                </button>
              )}
              <button
                type="button"
                onClick={onOpenNewShift}
                className="sr-btn-primary text-[13px] flex-1 sm:flex-none whitespace-nowrap"
              >
                <LogIn className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{t.openShiftAction}</span>
              </button>
            </div>
          </header>
        )}

        <section className="sr-card flex flex-col">
          <header className="px-4 py-3 border-b border-sr-border-subtle flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-headline text-[16px] sm:text-[18px] font-semibold text-sr-text">
              Pendências prioritárias aguardando próximo turno ({prioritizedPending.length})
            </h2>
            <span className="text-[12px] text-sr-muted">
              IDs preservados sem duplicar
            </span>
          </header>
          {prioritizedPending.length === 0 ? (
            <p className="p-6 text-center text-[14px] text-sr-muted">
              Nenhuma pendência aberta aguardando transferência.
            </p>
          ) : (
            <ul className="divide-y divide-sr-border-subtle">
              {prioritizedPending.map((item) => (
                <li
                  key={item.id}
                  className="px-4 py-3 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="flex flex-col gap-0.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-[12px]">
                      <span className="font-mono font-semibold text-sr-link tabular-nums">
                        {item.id}
                      </span>
                      <span className="text-sr-muted">· {item.originShiftCode}</span>
                      <ImpactBadge impact={item.impact} compact />
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenPendingDetail(item.id)}
                      className="text-left text-[15px] font-semibold text-sr-text hover:text-sr-link hover:underline cursor-pointer"
                    >
                      {item.title}
                    </button>
                    <span className="text-[12px] text-sr-muted tabular-nums">
                      {item.owner} · Prazo {formatTimestamp(item.deadlineIso, item.timezone, 'compact')}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenPendingDetail(item.id)}
                    className="sr-btn-secondary text-[13px] whitespace-nowrap"
                  >
                    Ver detalhe
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <SafetyFooter timezone={timezone} language={language} />
      </>
    );
  }

  const handoverCtaLabel =
    activeHandover?.status === 'reviewed'
      ? 'Retomar passagem'
      : 'Revisar e entregar';

  return (
    <>
      {/* Compact Shift Context Header (single dominant primary action) */}
      <header className="sr-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1 min-w-0">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px]">
            <span className="inline-flex items-center gap-1 font-semibold text-sr-success whitespace-nowrap">
              <PlayCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Turno aberto</span>
            </span>

            {activeShift.crossesMidnight && (
              <span className="inline-flex items-center gap-1 font-semibold text-sr-link whitespace-nowrap">
                <Moon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Cruza meia-noite</span>
              </span>
            )}

            <span className="font-mono font-medium tabular-nums text-sr-muted">
              {formatShiftRange(
                activeShift.startIso,
                activeShift.endIso,
                activeShift.timezone,
                true,
              )}
            </span>
            {storageLabel && (
              <span className="font-mono text-[11px] text-sr-muted whitespace-nowrap">
                · {storageLabel}
              </span>
            )}
          </div>

          <h1 className="font-headline text-[20px] sm:text-[22px] font-bold text-sr-text leading-tight text-balance">
            {activeShift.label} · {activeShift.area}
          </h1>

          <p className="text-[13px] text-sr-muted">
            Responsável:{' '}
            <strong className="font-semibold text-sr-text">
              {activeShift.operatorName}
            </strong>
            {activeShift.receivedFromLabel && (
              <> · Recebido de {activeShift.receivedFromLabel}</>
            )}
            {' · '}
            <span className="font-mono tabular-nums">
              {occurrences.length} ocorr. · {openPendingItems.length} pend.
              {urgentPendingItems.length > 0 && (
                <span className="text-sr-danger font-semibold">
                  {' '}
                  ({urgentPendingItems.length} urgente{urgentPendingItems.length > 1 ? 's' : ''})
                </span>
              )}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={onOpenNewShift}
            className="sr-btn-secondary text-[13px] whitespace-nowrap"
          >
            <LogIn className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{t.openShiftAction}</span>
          </button>

          <button
            type="button"
            onClick={() => onGoToHandover(activeShift.id)}
            className="sr-btn-secondary text-[13px] whitespace-nowrap flex-1 sm:flex-none"
          >
            <CheckSquare className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{handoverCtaLabel}</span>
          </button>
        </div>
      </header>

      {urgentPendingItems.length > 0 && (
        <section
          aria-label="Pendências urgentes em destaque"
          className="p-3.5 rounded-xl sr-badge-danger flex flex-col gap-2.5 text-[13px]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="font-semibold">
                {urgentPendingItems.length} pendência(s) urgente(s) ou com prazo vencido
              </span>
            </div>
            {onGoToPendingQueue && (
              <button
                type="button"
                onClick={onGoToPendingQueue}
                className="sr-btn-secondary text-[12px] px-3 whitespace-nowrap shrink-0"
              >
                Ver fila completa ({openPendingItems.length})
              </button>
            )}
          </div>
          <ul className="flex flex-col gap-1.5">
            {urgentPendingItems.slice(0, 3).map((item) => {
              const overdue = isDeadlineOverdue(item.deadlineIso);
              return (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-sr-surface/90 border border-sr-border-subtle px-3 py-2 text-sr-text"
                >
                  <button
                    type="button"
                    onClick={() => onOpenPendingDetail(item.id)}
                    className="text-left min-w-0 flex-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 hover:text-sr-link cursor-pointer min-h-[36px]"
                  >
                    <span className="font-mono text-[12px] font-semibold text-sr-link tabular-nums">
                      {item.id}
                    </span>
                    <span className="font-semibold truncate">{item.title}</span>
                    <span className="text-[12px] text-sr-muted">
                      · {item.owner}
                      {overdue ? ' · Prazo vencido' : ''}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenPendingDetail(item.id)}
                    className="sr-btn-secondary text-[12px] px-2.5 whitespace-nowrap shrink-0"
                  >
                    Abrir
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* Compact Quick Capture Bar (offline-safe local entry) */}
      <section
        aria-label="Registro rápido"
        className="sr-card p-4 flex flex-col gap-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[13px] font-semibold text-sr-text">
            Registro rápido no diário local ({offsetLabel})
          </span>
          <div
            className="flex flex-wrap items-center gap-1.5"
            role="group"
            aria-label="Tipo de registro"
          >
            <button
              type="button"
              onClick={() => {
                setMode('ocorrencia');
                setQuickErrors([]);
              }}
              aria-pressed={mode === 'ocorrencia'}
              className={mode === 'ocorrencia' ? 'sr-tab-active' : 'sr-tab'}
            >
              Ocorrência (fato)
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('pendencia');
                setQuickErrors([]);
              }}
              aria-pressed={mode === 'pendencia'}
              className={mode === 'pendencia' ? 'sr-tab-active' : 'sr-tab'}
            >
              Pendência (ação)
            </button>
          </div>
        </div>

        <ErrorSummary errors={quickErrors} focusKey={quickErrorFocusKey} />

        <form onSubmit={handleQuickSubmit} noValidate className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <input
              id="sr-quick-text"
              ref={inputRef}
              type="text"
              aria-label={
                mode === 'ocorrencia'
                  ? 'Descrição da ocorrência rápida'
                  : 'Título da nova pendência'
              }
              aria-invalid={Boolean(quickTitleError)}
              aria-describedby={quickTitleError ? 'sr-quick-text-err' : undefined}
              value={quickText}
              onChange={(e) => {
                setQuickText(e.target.value);
                onDirtyChange(e.target.value.trim().length > 0);
                if (quickErrors.length > 0) setQuickErrors([]);
              }}
              placeholder={
                mode === 'ocorrencia'
                  ? 'Descreva o fato observado agora...'
                  : 'Título da nova pendência (ID único)...'
              }
              className="sr-input w-full sm:flex-1 min-w-0 px-3 text-[14px]"
            />
            <button
              type="submit"
              className="sr-btn-primary text-[13px] whitespace-nowrap w-full sm:w-auto"
            >
              <Send className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{mode === 'ocorrencia' ? 'Registrar ocorrência' : 'Abrir pendência'}</span>
            </button>
          </div>

          {quickTitleError && (
            <p
              id="sr-quick-text-err"
              role="alert"
              className="text-[12px] font-semibold text-sr-danger"
            >
              {quickTitleError}
            </p>
          )}

          {mode === 'pendencia' && (
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <label className="flex items-center gap-2 text-[12px] text-sr-muted flex-wrap">
                <span className="font-semibold text-sr-text">Responsável:</span>
                <input
                  type="text"
                  value={quickOwner}
                  onChange={(e) => setQuickOwner(e.target.value)}
                  className="sr-input px-3 text-[13px]"
                />
              </label>
              <label className="flex items-center gap-2 text-[12px] text-sr-muted flex-wrap">
                <span className="font-semibold text-sr-text">Impacto:</span>
                <select
                  value={quickImpact}
                  onChange={(e) => setQuickImpact(e.target.value as PendingImpact)}
                  className="sr-input px-3 text-[13px]"
                >
                  <option value="alto">Alto</option>
                  <option value="medio">Médio</option>
                  <option value="baixo">Baixo</option>
                </select>
              </label>
            </div>
          )}

          {quickSuccess && (
            <p
              role="status"
              aria-live="polite"
              className="text-[12px] font-semibold text-sr-success"
            >
              {quickSuccess}
            </p>
          )}
        </form>
      </section>

      {/* Compact Cross-Shift Filter & Search Bar */}
      <section className="sr-card p-3 sm:p-4 flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-input w-full sm:flex-1 min-w-0 sm:min-w-[200px] flex items-center gap-2 px-3">
            <Search className="w-4 h-4 text-sr-icon shrink-0" aria-hidden="true" />
            <input
              ref={searchRef}
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchQueryChange(e.target.value)}
              placeholder="Buscar no turno (ID, fato, responsável)...  [/]"
              aria-label="Buscar ocorrências e pendências no turno atual"
              className="w-full min-w-0 min-h-[44px] bg-transparent border-0 p-0 focus:outline-none text-[14px] text-sr-text"
            />
          </label>

          <div
            className="flex flex-wrap items-center gap-1.5"
            role="group"
            aria-label="Filtrar pendências por impacto"
          >
            {(
              [
                { id: 'todos', label: 'Todos impactos' },
                { id: 'alto', label: 'Alto' },
                { id: 'medio', label: 'Médio' },
                { id: 'baixo', label: 'Baixo' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onImpactFilterChange(opt.id)}
                aria-pressed={impactFilter === opt.id}
                className={impactFilter === opt.id ? 'sr-tab-active' : 'sr-tab'}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <FilterChipsBar
          resultCount={filteredPending.length + filteredOccurrences.length}
          totalCount={openPendingItems.length + occurrences.length}
          singularLabel="registro no turno"
          pluralLabel="registros no turno"
          chips={activeChips}
          onClearAll={clearAllFilters}
        />
      </section>

      {/* Two-Column Priority Split: Prioritized Pending Items + Date-Grouped Occurrences */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Right-priority on mobile (shown first for night operator focus): Pending Items */}
        <section className="lg:col-span-5 lg:order-2 sr-card flex flex-col min-w-0">
          <header className="px-4 py-3 border-b border-sr-border-subtle flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-headline text-[17px] font-semibold text-sr-text">
              Pendências prioritárias ({filteredPending.length})
            </h2>
            <button
              type="button"
              onClick={() =>
                setPendingSort((prev) =>
                  prev === 'prioridade' ? 'prazo' : 'prioridade',
                )
              }
              aria-label={`Ordenar pendências (atual: ${pendingSort === 'prioridade' ? 'Prioridade' : 'Menor prazo'})`}
              className="sr-link text-[12px] min-h-[44px] inline-flex items-center gap-1 px-1"
            >
              <ArrowUpDown className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>
                {pendingSort === 'prioridade' ? 'Ordem: Prioridade' : 'Ordem: Prazo'}
              </span>
            </button>
          </header>

          {filteredPending.length === 0 ? (
            <div className="p-6 text-center flex flex-col items-center gap-2">
              <SearchX className="w-6 h-6 text-sr-muted" aria-hidden="true" />
              <p className="text-[13px] text-sr-muted">
                {openPendingItems.length === 0
                  ? 'Nenhuma pendência aberta neste turno.'
                  : 'Nenhuma pendência corresponde ao filtro atual.'}
              </p>
              {activeChips.length > 0 && (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="sr-btn-secondary text-[12px]"
                >
                  Limpar filtros
                </button>
              )}
            </div>
          ) : (
            <ul className="divide-y divide-sr-border-subtle">
              {filteredPending.map((item) => {
                const overdue = isDeadlineOverdue(item.deadlineIso);
                return (
                  <li key={item.id} className="p-3 sm:p-4 flex flex-col gap-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <span className="font-mono text-[12px] font-semibold tabular-nums text-sr-link">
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
                      onClick={() => onOpenPendingDetail(item.id)}
                      className="text-left text-[15px] font-semibold text-sr-text hover:text-sr-link hover:underline cursor-pointer leading-snug min-h-[44px] inline-flex items-center py-1"
                    >
                      {item.title}
                    </button>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] text-sr-muted tabular-nums">
                      <span>{item.owner}</span>
                      <span>
                        · Prazo {formatTimestamp(item.deadlineIso, item.timezone, 'compact')}
                      </span>
                      {overdue && (
                        <span className="font-semibold text-sr-danger">
                          · Prazo vencido
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => onOpenPendingDetail(item.id)}
                        className="sr-btn-secondary text-[13px] whitespace-nowrap"
                      >
                        Detalhe / nota
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setConcludeError(null);
                          setPendingToConclude(item);
                        }}
                        className="sr-btn-secondary text-[13px] whitespace-nowrap"
                      >
                        Concluir
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Left on desktop: Occurrences grouped by real date & timezone */}
        <section className="lg:col-span-7 lg:order-1 sr-card flex flex-col min-w-0">
          <header className="px-4 py-3 border-b border-sr-border-subtle flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-headline text-[17px] font-semibold text-sr-text">
              Ocorrências por data ({filteredOccurrences.length})
            </h2>
            <button
              type="button"
              onClick={() => onGoToOccurrences()}
              className="sr-link text-[12px] min-h-[44px] inline-flex items-center px-1"
            >
              Ver todas / editar
            </button>
          </header>

          {groupedOccurrences.length === 0 ? (
            <div className="p-6 text-center flex flex-col items-center gap-2">
              <SearchX className="w-6 h-6 text-sr-muted" aria-hidden="true" />
              <p className="text-[13px] text-sr-muted">
                {occurrences.length === 0
                  ? 'Nenhuma ocorrência registrada neste turno ainda.'
                  : 'Nenhuma ocorrência corresponde à busca atual.'}
              </p>
              {activeChips.length > 0 && (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="sr-btn-secondary text-[12px]"
                >
                  Limpar filtros
                </button>
              )}
            </div>
          ) : (
            <div className="flex flex-col">
              {groupedOccurrences.map((group) => (
                <div key={group.dateKey} className="flex flex-col">
                  <div className="px-4 py-2 bg-sr-surface-subtle border-y border-sr-border-subtle first:border-t-0 flex flex-wrap items-center justify-between gap-2 text-[12px]">
                    <span className="font-mono font-semibold tabular-nums text-sr-text">
                      {group.dateLabel} ({group.offsetLabel})
                    </span>
                    <span className="text-sr-muted font-medium">
                      {group.isPostMidnightGroup
                        ? 'Após meia-noite · '
                        : ''}
                      {group.items.length} registro(s)
                    </span>
                  </div>
                  <ul className="divide-y divide-sr-border-subtle">
                    {group.items.map((occ) => (
                      <li key={occ.id} className="px-4 py-3 flex flex-col gap-1">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`font-mono font-semibold tabular-nums ${
                                occ.afterMidnight ? 'text-sr-link' : 'text-sr-muted'
                              }`}
                            >
                              {formatTimestamp(occ.occurredAtIso, occ.timezone, 'short')}
                            </span>
                            <span className="text-sr-muted">
                              {occ.id} · {occ.authorName}
                            </span>
                          </div>
                          <span
                            className={`font-semibold ${
                              occ.category === 'Ajuste de processo'
                                ? 'text-sr-warning'
                                : 'text-sr-link'
                            }`}
                          >
                            {occ.category}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => onGoToOccurrences(occ.id)}
                          className="text-left text-[15px] font-semibold text-sr-text hover:text-sr-link hover:underline cursor-pointer leading-snug min-h-[44px] inline-flex items-center py-1"
                        >
                          {occ.title}
                        </button>
                        <p className="text-[13px] leading-relaxed text-sr-muted">
                          {occ.description}
                        </p>
                        {occ.revisions.length > 0 && (
                          <span className="text-[11px] font-mono text-sr-muted">
                            Editada {occ.revisions.length}x (histórico preservado)
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Explicit Confirmation Modal before concluding a pending item */}
      <ConfirmModal
        open={Boolean(pendingToConclude)}
        title={
          pendingToConclude
            ? `Confirmar conclusão de ${pendingToConclude.id}?`
            : 'Confirmar conclusão?'
        }
        description={
          pendingToConclude
            ? `"${pendingToConclude.title}" será marcada como concluída por ${activeShift.operatorName} e não será transferida na passagem de turno. É possível reabrir depois pelo histórico se necessário.`
            : ''
        }
        confirmLabel="Confirmar conclusão"
        cancelLabel="Cancelar"
        onCancel={() => {
          setPendingToConclude(null);
          setConcludeError(null);
        }}
        onConfirm={handleConfirmConclude}
      >
        {concludeError && (
          <p role="alert" className="text-[13px] font-semibold text-sr-danger">
            {concludeError}
          </p>
        )}
      </ConfirmModal>

      <SafetyFooter timezone={timezone} language={language} />
    </>
  );
}
