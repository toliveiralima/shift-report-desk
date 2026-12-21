import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  CalendarX2,
  CheckCircle2,
  CloudOff,
  Edit3,
  FileText,
  Save,
  Search,
  X,
} from 'lucide-react';
import { ErrorSummary, type FieldErrorItem } from '../components/ErrorSummary.tsx';
import { FilterChipsBar, type ActiveFilterChip } from '../components/FilterChipsBar.tsx';
import { SafetyFooter } from '../components/SafetyFooter.tsx';
import {
  formatShiftRange,
  formatTimestamp,
  fromDatetimeLocalValue,
  getTimezoneOffsetLabel,
  toDatetimeLocalValue,
} from '../lib/date.ts';
import { UI_TEXT } from '../lib/i18n.ts';
import { groupOccurrencesByDate, isTypingTarget } from '../lib/viewHelpers.ts';
import type {
  LanguageId,
  Occurrence,
  OccurrenceCategory,
  OccurrenceDraft,
  Shift,
  TimezoneId,
} from '../types/shift.ts';

interface OcorrenciasViewProps {
  activeShift: Shift | null;
  occurrences: Occurrence[];
  savedDraft: OccurrenceDraft | null;
  timezone: TimezoneId;
  language: LanguageId;
  filterCategory: 'todas' | OccurrenceCategory;
  searchQuery: string;
  initialEditId?: string | null;
  onFilterCategoryChange: (cat: 'todas' | OccurrenceCategory) => void;
  onSearchQueryChange: (q: string) => void;
  onClearInitialEdit?: () => void;
  onAddOccurrence: (input: {
    title: string;
    description: string;
    category: OccurrenceCategory;
    occurredAtIso: string;
  }) => string | null;
  onUpdateOccurrence: (
    id: string,
    patch: {
      title: string;
      description: string;
      category: OccurrenceCategory;
      occurredAtIso: string;
    },
  ) => string | null;
  onSaveDraft: (draft: OccurrenceDraft | null) => void;
  onDirtyChange: (dirty: boolean) => void;
  onOpenNewShift: () => void;
  linkedFieldReportMap?: Map<string, string>;
  onOpenFieldReport?: (occurrenceId: string) => void;
}

const CATEGORIES: OccurrenceCategory[] = [
  'Operação',
  'Ajuste de processo',
  'Manutenção',
  'Inspeção',
];

export function OcorrenciasView({
  activeShift,
  occurrences,
  savedDraft,
  timezone,
  language,
  filterCategory,
  searchQuery,
  initialEditId,
  onFilterCategoryChange,
  onSearchQueryChange,
  onClearInitialEdit,
  onAddOccurrence,
  onUpdateOccurrence,
  onSaveDraft,
  onDirtyChange,
  onOpenNewShift,
  linkedFieldReportMap,
  onOpenFieldReport,
}: OcorrenciasViewProps) {
  const offsetLabel = getTimezoneOffsetLabel(timezone);
  const defaultLocal = savedDraft?.occurredLocal
    ? savedDraft.occurredLocal
    : activeShift
      ? toDatetimeLocalValue(
          new Date(
            Math.min(
              new Date(activeShift.endIso).getTime() - 3600000,
              new Date(activeShift.startIso).getTime() + 1800000,
            ),
          ).toISOString(),
          timezone,
        )
      : '2026-12-20T01:45';

  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState(savedDraft?.title ?? '');
  const [description, setDescription] = useState(savedDraft?.description ?? '');
  const [category, setCategory] = useState<OccurrenceCategory>(
    savedDraft?.category ?? 'Operação',
  );
  const [occurredLocal, setOccurredLocal] = useState(defaultLocal);
  const [formErrors, setFormErrors] = useState<FieldErrorItem[]>([]);
  const [errorFocusKey, setErrorFocusKey] = useState(0);
  const [formFeedback, setFormFeedback] = useState<string | null>(null);
  const [showDraftBanner, setShowDraftBanner] = useState(Boolean(savedDraft));
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');

  const searchRef = useRef<HTMLInputElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);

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

  const startEdit = (occ: Occurrence) => {
    setEditingId(occ.id);
    setTitle(occ.title);
    setDescription(occ.description);
    setCategory(occ.category);
    setOccurredLocal(toDatetimeLocalValue(occ.occurredAtIso, occ.timezone));
    setFormErrors([]);
    setFormFeedback(null);
    onDirtyChange(false);
    titleInputRef.current?.focus();
  };

  const occurrencesRef = useRef(occurrences);
  occurrencesRef.current = occurrences;
  const onClearInitialEditRef = useRef(onClearInitialEdit);
  onClearInitialEditRef.current = onClearInitialEdit;

  // Preload occurrence clicked from Turno Atual
  useEffect(() => {
    if (!initialEditId) return;
    const match = occurrencesRef.current.find((o) => o.id === initialEditId);
    if (match) startEdit(match);
    onClearInitialEditRef.current?.();
  }, [initialEditId]);

  const categoryCounts = useMemo(() => {
    const map: Record<OccurrenceCategory, number> = {
      'Operação': 0,
      'Ajuste de processo': 0,
      'Manutenção': 0,
      'Inspeção': 0,
    };
    for (const o of occurrences) {
      map[o.category] = (map[o.category] ?? 0) + 1;
    }
    return map;
  }, [occurrences]);

  const filteredOccurrences = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return occurrences.filter((o) => {
      if (filterCategory !== 'todas' && o.category !== filterCategory) return false;
      if (!q) return true;
      return [o.id, o.title, o.description, o.authorName, o.category]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [occurrences, filterCategory, searchQuery]);

  const groupedOccurrences = useMemo(
    () =>
      groupOccurrencesByDate(
        filteredOccurrences,
        activeShift?.timezone ?? timezone,
        sortOrder,
      ),
    [filteredOccurrences, activeShift?.timezone, timezone, sortOrder],
  );

  const activeChips: ActiveFilterChip[] = [];
  if (searchQuery.trim()) {
    activeChips.push({
      id: 'q',
      label: `Busca: "${searchQuery.trim()}"`,
      onRemove: () => onSearchQueryChange(''),
    });
  }
  if (filterCategory !== 'todas') {
    activeChips.push({
      id: 'cat',
      label: `Categoria: ${filterCategory}`,
      onRemove: () => onFilterCategoryChange('todas'),
    });
  }

  const clearAllFilters = () => {
    onSearchQueryChange('');
    onFilterCategoryChange('todas');
  };

  const cancelEdit = () => {
    setEditingId(null);
    setTitle('');
    setDescription('');
    setCategory('Operação');
    setOccurredLocal(defaultLocal);
    setFormErrors([]);
    onDirtyChange(false);
  };

  const handleSaveOfflineDraft = () => {
    onSaveDraft({
      title,
      description,
      category,
      occurredLocal,
      savedAtIso: new Date().toISOString(),
    });
    setShowDraftBanner(true);
    setFormErrors([]);
    setFormFeedback('Rascunho de ocorrência salvo localmente neste dispositivo.');
    onDirtyChange(false);
  };

  const getFieldError = (fieldId: string) =>
    formErrors.find((e) => e.fieldId === fieldId)?.message;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormFeedback(null);

    if (!activeShift) {
      setFormErrors([
        { fieldId: 'occ-title', message: 'Abra um turno antes de salvar ocorrências.' },
      ]);
      setErrorFocusKey((k) => k + 1);
      return;
    }

    const errs: FieldErrorItem[] = [];
    if (!title.trim()) {
      errs.push({ fieldId: 'occ-title', message: 'Informe o título do fato.' });
    }
    const occurredAtIso = fromDatetimeLocalValue(occurredLocal, timezone);
    if (!occurredAtIso) {
      errs.push({
        fieldId: 'occ-datetime',
        message: 'Informe uma data e hora válidas.',
      });
    }
    if (!description.trim()) {
      errs.push({
        fieldId: 'occ-description',
        message: 'Descreva a ocorrência antes de salvar.',
      });
    }

    if (errs.length > 0) {
      setFormErrors(errs);
      setErrorFocusKey((k) => k + 1);
      return;
    }

    const err = editingId
      ? onUpdateOccurrence(editingId, {
          title,
          description,
          category,
          occurredAtIso: occurredAtIso!,
        })
      : onAddOccurrence({
          title,
          description,
          category,
          occurredAtIso: occurredAtIso!,
        });

    if (err) {
      setFormErrors([{ fieldId: 'occ-title', message: err }]);
      setErrorFocusKey((k) => k + 1);
      return;
    }

    setFormErrors([]);
    setFormFeedback(
      editingId
        ? `Alterações em ${editingId} salvas com registro no histórico de revisões.`
        : 'Ocorrência registrada cronologicamente no turno.',
    );
    setEditingId(null);
    setTitle('');
    setDescription('');
    setShowDraftBanner(false);
    onDirtyChange(false);
  };

  return (
    <>
      <header className="sr-card p-4 flex flex-col gap-1">
        <h1 className="font-headline text-[20px] sm:text-[22px] font-bold text-sr-text">
          {UI_TEXT[language].occurrencesTitle}
        </h1>
        <p className="text-[13px] text-sr-muted">
          {activeShift
            ? `${activeShift.code} (${formatShiftRange(activeShift.startIso, activeShift.endIso, activeShift.timezone, true)}). Fatos não são transferidos como pendências.`
            : 'Nenhum turno aberto. Abra um turno para registrar novas ocorrências.'}
        </p>
      </header>

      {showDraftBanner && savedDraft && (
        <div
          role="status"
          className="p-3.5 rounded-xl sr-badge-warning flex flex-wrap items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2 min-w-0">
            <CloudOff className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="text-[13px] font-semibold">
              Rascunho local restaurado ({formatTimestamp(savedDraft.savedAtIso, timezone, 'compact')}).
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              onSaveDraft(null);
              setShowDraftBanner(false);
            }}
            className="text-[12px] font-semibold underline min-h-[44px] inline-flex items-center px-2 cursor-pointer"
          >
            Descartar rascunho
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Create / Edit Occurrence Form */}
        <form
          onSubmit={handleSubmit}
          noValidate
          className="lg:col-span-5 sr-card p-4 flex flex-col gap-3.5"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-headline text-[17px] font-semibold text-sr-text">
              {editingId ? `Editar ${editingId}` : 'Registrar ocorrência'}
            </h2>
            {editingId && (
              <button
                type="button"
                onClick={cancelEdit}
                className="sr-link inline-flex items-center gap-1 text-[12px] min-h-[44px] px-1"
              >
                <X className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Cancelar edição</span>
              </button>
            )}
          </div>

          <ErrorSummary errors={formErrors} focusKey={errorFocusKey} />

          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-semibold text-sr-text">
              Título do fato
            </span>
            <input
              id="occ-title"
              ref={titleInputRef}
              type="text"
              aria-invalid={Boolean(getFieldError('occ-title'))}
              aria-describedby={getFieldError('occ-title') ? 'occ-title-err' : undefined}
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                onDirtyChange(true);
                if (formErrors.length > 0) {
                  setFormErrors((prev) => prev.filter((x) => x.fieldId !== 'occ-title'));
                }
              }}
              placeholder="Ex.: Ajuste na válvula V-14"
              className="sr-input px-3 text-[14px]"
            />
            {getFieldError('occ-title') && (
              <span id="occ-title-err" className="text-[12px] font-semibold text-sr-danger">
                {getFieldError('occ-title')}
              </span>
            )}
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-semibold text-sr-text">
                Data e hora ({offsetLabel})
              </span>
              <input
                id="occ-datetime"
                type="datetime-local"
                aria-invalid={Boolean(getFieldError('occ-datetime'))}
                aria-describedby={getFieldError('occ-datetime') ? 'occ-datetime-err' : undefined}
                value={occurredLocal}
                onChange={(e) => {
                  setOccurredLocal(e.target.value);
                  onDirtyChange(true);
                  if (formErrors.length > 0) {
                    setFormErrors((prev) => prev.filter((x) => x.fieldId !== 'occ-datetime'));
                  }
                }}
                className="sr-input px-2.5 font-mono text-[12px]"
              />
              {getFieldError('occ-datetime') && (
                <span id="occ-datetime-err" className="text-[12px] font-semibold text-sr-danger">
                  {getFieldError('occ-datetime')}
                </span>
              )}
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-semibold text-sr-text">
                Categoria
              </span>
              <select
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value as OccurrenceCategory);
                  onDirtyChange(true);
                }}
                className="sr-input px-2.5 text-[14px]"
              >
                {CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-semibold text-sr-text">
              Descrição detalhada
            </span>
            <textarea
              id="occ-description"
              rows={3}
              aria-invalid={Boolean(getFieldError('occ-description'))}
              aria-describedby={getFieldError('occ-description') ? 'occ-description-err' : undefined}
              value={description}
              onChange={(e) => {
                setDescription(e.target.value);
                onDirtyChange(true);
                if (formErrors.length > 0) {
                  setFormErrors((prev) =>
                    prev.filter((x) => x.fieldId !== 'occ-description'),
                  );
                }
              }}
              placeholder="Descreva o que foi observado e ações tomadas..."
              className="sr-input p-3 text-[14px]"
            />
            {getFieldError('occ-description') && (
              <span id="occ-description-err" className="text-[12px] font-semibold text-sr-danger">
                {getFieldError('occ-description')}
              </span>
            )}
          </label>

          {formFeedback && (
            <div
              role="status"
              aria-live="polite"
              className="p-3 rounded-md sr-badge-success flex items-center gap-2 text-[12px] font-semibold"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{formFeedback}</span>
            </div>
          )}

          {!activeShift ? (
            <button
              type="button"
              onClick={onOpenNewShift}
              className="sr-btn-primary text-[14px]"
            >
              Abrir turno para registrar
            </button>
          ) : (
            <div className="flex flex-wrap gap-2">
              {!editingId && (
                <button
                  type="button"
                  onClick={handleSaveOfflineDraft}
                  className="sr-btn-secondary text-[13px]"
                >
                  Salvar rascunho
                </button>
              )}
              <button
                type="submit"
                className="sr-btn-primary flex-1 text-[13px]"
              >
                <Save className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>
                  {editingId
                    ? 'Salvar edição (com log)'
                    : 'Salvar ocorrência'}
                </span>
              </button>
            </div>
          )}
        </form>

        {/* Search, Filter & Date-Grouped Timeline (7 cols) */}
        <section className="lg:col-span-7 flex flex-col gap-3 min-w-0">
          <div className="sr-card p-3 sm:p-4 flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <label className="sr-input w-full sm:flex-1 min-w-0 flex items-center gap-2 px-3">
                <Search className="w-4 h-4 text-sr-icon shrink-0" aria-hidden="true" />
                <input
                  ref={searchRef}
                  type="search"
                  value={searchQuery}
                  onChange={(e) => onSearchQueryChange(e.target.value)}
                  placeholder="Buscar por ID, título, descrição ou autor...  [/]"
                  aria-label="Buscar ocorrências"
                  className="w-full min-w-0 min-h-[44px] bg-transparent border-0 p-0 focus:outline-none text-[14px] text-sr-text"
                />
              </label>

              <button
                type="button"
                onClick={() => setSortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
                className="sr-btn-secondary text-[12px] whitespace-nowrap w-full sm:w-auto"
              >
                <ArrowUpDown className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>
                  {sortOrder === 'desc' ? 'Mais recentes' : 'Mais antigas'}
                </span>
              </button>
            </div>

            <div
              className="flex flex-wrap items-center gap-1.5"
              role="group"
              aria-label="Filtrar por categoria"
            >
              <button
                type="button"
                onClick={() => onFilterCategoryChange('todas')}
                aria-pressed={filterCategory === 'todas'}
                className={filterCategory === 'todas' ? 'sr-tab-active' : 'sr-tab'}
              >
                Todas ({occurrences.length})
              </button>
              {CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => onFilterCategoryChange(cat)}
                  aria-pressed={filterCategory === cat}
                  className={filterCategory === cat ? 'sr-tab-active' : 'sr-tab'}
                >
                  {cat} ({categoryCounts[cat] ?? 0})
                </button>
              ))}
            </div>

            <FilterChipsBar
              resultCount={filteredOccurrences.length}
              totalCount={occurrences.length}
              singularLabel="ocorrência"
              pluralLabel="ocorrências"
              chips={activeChips}
              onClearAll={clearAllFilters}
            />
          </div>

          {groupedOccurrences.length === 0 ? (
            <div className="sr-card p-8 text-center flex flex-col items-center gap-2">
              <CalendarX2 className="w-7 h-7 text-sr-muted" aria-hidden="true" />
              <h3 className="text-[16px] font-semibold text-sr-text">
                {activeChips.length > 0
                  ? 'Nenhuma ocorrência encontrada'
                  : 'Nenhuma ocorrência registrada ainda'}
              </h3>
              <p className="text-[13px] text-sr-muted max-w-md">
                {activeChips.length > 0
                  ? 'Ajuste a busca ou limpe os filtros.'
                  : !activeShift
                    ? 'Abra um turno para começar a registrar fatos cronológicos com horário explícito.'
                    : 'Registre fatos cronológicos com horário explícito ao lado.'}
              </p>
              {activeChips.length > 0 ? (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="sr-btn-secondary text-[13px] mt-1"
                >
                  Limpar filtros
                </button>
              ) : !activeShift ? (
                <button
                  type="button"
                  onClick={onOpenNewShift}
                  className="sr-btn-primary text-[13px] mt-1"
                >
                  Abrir turno
                </button>
              ) : null}
            </div>
          ) : (
            <div className="sr-card flex flex-col overflow-hidden">
              {groupedOccurrences.map((group) => (
                <div key={group.dateKey} className="flex flex-col">
                  <div className="px-4 py-2 bg-sr-surface-subtle border-y border-sr-border-subtle first:border-t-0 flex flex-wrap items-center justify-between gap-2 text-[12px]">
                    <span className="font-mono font-semibold tabular-nums text-sr-text">
                      {group.dateLabel} ({group.offsetLabel})
                    </span>
                    <span className="text-sr-muted font-medium">
                      {group.isPostMidnightGroup ? 'Após meia-noite · ' : ''}
                      {group.items.length} registro(s)
                    </span>
                  </div>
                  <ul className="divide-y divide-sr-border-subtle">
                    {group.items.map((occ) => (
                      <li
                        key={occ.id}
                        className={`p-4 flex flex-col gap-1.5 ${
                          editingId === occ.id ? 'bg-sr-surface-subtle' : ''
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span
                            className={`font-mono text-[12px] font-semibold tabular-nums ${
                              occ.afterMidnight ? 'text-sr-link' : 'text-sr-muted'
                            }`}
                          >
                            {formatTimestamp(occ.occurredAtIso, occ.timezone, 'compact')}
                            {occ.afterMidnight ? ' · Pós meia-noite' : ''}
                          </span>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[12px] text-sr-muted">
                              {occ.id} · {occ.authorName}
                            </span>
                            {onOpenFieldReport && (
                              <button
                                type="button"
                                onClick={() => onOpenFieldReport(occ.id)}
                                className="sr-btn-secondary px-3 text-[12px]"
                              >
                                <FileText className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                <span>
                                  {linkedFieldReportMap?.get(occ.id) ?? occ.linkedReportId
                                    ? `Abrir A4 (${linkedFieldReportMap?.get(occ.id) ?? occ.linkedReportId})`
                                    : 'Gerar A4'}
                                </span>
                              </button>
                            )}
                            {activeShift && occ.shiftId === activeShift.id && (
                              <button
                                type="button"
                                onClick={() => startEdit(occ)}
                                className="sr-btn-secondary px-3 text-[12px]"
                              >
                                <Edit3 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                <span>{editingId === occ.id ? 'Editando' : 'Editar'}</span>
                              </button>
                            )}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-[15px] font-semibold text-sr-text">
                            {occ.title}
                          </h3>
                          <span
                            className={`text-[12px] font-semibold shrink-0 ${
                              occ.category === 'Ajuste de processo'
                                ? 'text-sr-warning'
                                : 'text-sr-link'
                            }`}
                          >
                            {occ.category}
                          </span>
                        </div>
                        <p className="text-[13px] leading-relaxed text-sr-muted">
                          {occ.description}
                        </p>

                        {occ.revisions.length > 0 && (
                          <div className="pt-2 mt-1 border-t border-sr-border-subtle flex flex-col gap-1">
                            <span className="text-[11px] font-semibold text-sr-muted">
                              Histórico de alterações ({occ.revisions.length}):
                            </span>
                            {occ.revisions.map((rev) => (
                              <div key={rev.id} className="text-[12px] text-sr-muted">
                                <span className="font-mono tabular-nums">
                                  {formatTimestamp(rev.atIso, rev.timezone, 'compact')}
                                </span>{' '}
                                · {rev.author}: {rev.summary}
                              </div>
                            ))}
                          </div>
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

      <SafetyFooter timezone={timezone} language={language} />
    </>
  );
}
