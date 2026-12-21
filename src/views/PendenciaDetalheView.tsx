import { useEffect, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  CheckCircle2,
  FileText,
  MessageSquarePlus,
  RotateCcw,
  Save,
} from 'lucide-react';
import { ConfirmModal } from '../components/ConfirmModal.tsx';
import { ErrorSummary, type FieldErrorItem } from '../components/ErrorSummary.tsx';
import { SafetyFooter } from '../components/SafetyFooter.tsx';
import { PendingStatusBadge } from '../components/StatusBadges.tsx';
import {
  formatDeadlineInput,
  formatTimestamp,
  getTimezoneOffsetLabel,
  parseDeadlineInput,
} from '../lib/date.ts';
import type {
  LanguageId,
  PendingImpact,
  PendingItem,
  TimezoneId,
} from '../types/shift.ts';

interface PendenciaDetalheViewProps {
  item: PendingItem;
  timezone: TimezoneId;
  language: LanguageId;
  backLabel?: string;
  onBack: () => void;
  onAddNote: (pendingId: string, note: string) => string | null;
  onUpdateMeta: (
    pendingId: string,
    patch: {
      impact: PendingImpact;
      owner: string;
      deadlineIso: string;
      externalRef: string;
    },
  ) => { error: string | null; changedCount: number };
  onTransitionStatus: (
    pendingId: string,
    nextStatus: 'done' | 'archived' | 'open',
    reason?: string,
  ) => string | null;
  onDirtyChange: (dirty: boolean) => void;
  linkedReportId?: string | null;
  onOpenFieldReport?: (pendingId: string) => void;
}

export function PendenciaDetalheView({
  item,
  timezone,
  language,
  backLabel = 'Fila de Pendências',
  onBack,
  onAddNote,
  onUpdateMeta,
  onTransitionStatus,
  onDirtyChange,
  linkedReportId,
  onOpenFieldReport,
}: PendenciaDetalheViewProps) {
  const offsetLabel = getTimezoneOffsetLabel(timezone);
  const [noteText, setNoteText] = useState('');
  const [impact, setImpact] = useState<PendingImpact>(item.impact);
  const [owner, setOwner] = useState(item.owner);
  const [deadlineText, setDeadlineText] = useState(
    formatDeadlineInput(item.deadlineIso, item.timezone),
  );
  const [externalRef, setExternalRef] = useState(item.externalRef);

  const [feedback, setFeedback] = useState<string | null>(null);
  const [formErrors, setFormErrors] = useState<FieldErrorItem[]>([]);
  const [errorFocusKey, setErrorFocusKey] = useState(0);
  const [concludeOpen, setConcludeOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [archiveReason, setArchiveReason] = useState('');

  useEffect(() => {
    setImpact(item.impact);
    setOwner(item.owner);
    setDeadlineText(formatDeadlineInput(item.deadlineIso, item.timezone));
    setExternalRef(item.externalRef);
    setFormErrors([]);
    onDirtyChange(false);
  }, [item.id, item.impact, item.owner, item.deadlineIso, item.externalRef, item.timezone]);

  const isClosed = item.status === 'done' || item.status === 'archived';
  const getFieldError = (fieldId: string) =>
    formErrors.find((e) => e.fieldId === fieldId)?.message;

  const handleAddNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteText.trim()) {
      setFormErrors([
        { fieldId: 'new-note', message: 'Escreva a nota antes de registrar.' },
      ]);
      setErrorFocusKey((k) => k + 1);
      setFeedback(null);
      return;
    }
    const err = onAddNote(item.id, noteText);
    if (err) {
      setFormErrors([{ fieldId: 'new-note', message: err }]);
      setErrorFocusKey((k) => k + 1);
      setFeedback(null);
      return;
    }
    setNoteText('');
    setFormErrors([]);
    setFeedback(`Nota adicionada à trilha de ${item.id} mantendo o mesmo ID.`);
    onDirtyChange(false);
  };

  const handleSaveMeta = (e: React.FormEvent) => {
    e.preventDefault();
    const errs: FieldErrorItem[] = [];
    if (!owner.trim()) {
      errs.push({
        fieldId: 'detail-owner',
        message: 'Informe o responsável ou equipe.',
      });
    }
    const parsedDeadline = parseDeadlineInput(deadlineText, item.timezone);
    if (!parsedDeadline) {
      errs.push({
        fieldId: 'detail-deadline',
        message: 'Use o formato DD/MM/AAAA HH:mm (ex.: 20/12/2026 08:00).',
      });
    }
    if (errs.length > 0) {
      setFormErrors(errs);
      setErrorFocusKey((k) => k + 1);
      setFeedback(null);
      return;
    }
    const res = onUpdateMeta(item.id, {
      impact,
      owner,
      deadlineIso: parsedDeadline!,
      externalRef,
    });
    if (res.error) {
      setFormErrors([{ fieldId: 'detail-owner', message: res.error }]);
      setErrorFocusKey((k) => k + 1);
      setFeedback(null);
      return;
    }
    setFormErrors([]);
    onDirtyChange(false);
    setFeedback(
      res.changedCount > 0
        ? `Atribuição e prazo de ${item.id} atualizados com registro na trilha.`
        : 'Nenhuma alteração detectada para salvar.',
    );
  };

  const handleConfirmConclude = () => {
    setConcludeOpen(false);
    const err = onTransitionStatus(item.id, 'done');
    if (err) {
      setFormErrors([{ fieldId: 'new-note', message: err }]);
      setErrorFocusKey((k) => k + 1);
      return;
    }
    setFormErrors([]);
    setFeedback(
      `${item.id} marcada como concluída. Não será transferida para o próximo turno.`,
    );
  };

  const handleConfirmArchive = () => {
    const err = onTransitionStatus(item.id, 'archived', archiveReason.trim());
    setArchiveOpen(false);
    setArchiveReason('');
    if (err) {
      setFormErrors([{ fieldId: 'new-note', message: err }]);
      setErrorFocusKey((k) => k + 1);
      return;
    }
    setFormErrors([]);
    setFeedback(
      `${item.id} arquivada. Registro mantido apenas no histórico local.`,
    );
  };

  const handleReopen = () => {
    const err = onTransitionStatus(
      item.id,
      'open',
      'Reaberta para acompanhamento operacional.',
    );
    if (err) {
      setFormErrors([{ fieldId: 'new-note', message: err }]);
      setErrorFocusKey((k) => k + 1);
      return;
    }
    setFormErrors([]);
    setFeedback(`${item.id} reaberta e devolvida à fila de transferência.`);
  };

  return (
    <>
      <header className="sr-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onBack}
              className="sr-link inline-flex items-center gap-1 min-h-[44px] text-[12px]"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Voltar para {backLabel}</span>
            </button>
            <span aria-hidden="true" className="font-mono text-[12px] text-sr-muted">/</span>
            <span className="font-mono text-[13px] font-semibold tabular-nums text-sr-link">
              {item.id}
            </span>
            <PendingStatusBadge
              status={item.status}
              transferredFromCode={item.transferredFromCode}
              concludedInShiftCode={item.concludedInShiftCode}
            />
          </div>

          <h1 className="font-headline text-[20px] sm:text-[22px] font-bold text-sr-text leading-tight">
            {item.title}
          </h1>
          <p className="text-[13px] text-sr-muted">
            ID único preservado entre turnos sem duplicação.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          {onOpenFieldReport && (
            <button
              type="button"
              onClick={() => onOpenFieldReport(item.id)}
              className="sr-btn-secondary text-[13px] whitespace-nowrap"
            >
              <FileText className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                {linkedReportId || item.sourceReportId
                  ? `Abrir A4 (${linkedReportId || item.sourceReportId})`
                  : 'Gerar relatório A4'}
              </span>
            </button>
          )}
          {isClosed ? (
            <button
              type="button"
              onClick={handleReopen}
              className="sr-btn-secondary text-[13px] whitespace-nowrap"
            >
              <RotateCcw className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Reabrir pendência</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setArchiveOpen(true)}
                className="sr-btn-danger-outline text-[13px] whitespace-nowrap"
              >
                <Archive className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Arquivar / Cancelar</span>
              </button>
              <button
                type="button"
                onClick={() => setConcludeOpen(true)}
                className="sr-btn-primary text-[13px] whitespace-nowrap flex-1 sm:flex-none"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Concluir pendência</span>
              </button>
            </>
          )}
        </div>
      </header>

      {feedback && (
        <div
          role="status"
          aria-live="polite"
          className="p-3.5 rounded-xl sr-badge-success flex items-center gap-2 text-[13px] font-semibold"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{feedback}</span>
        </div>
      )}

      <ErrorSummary errors={formErrors} focusKey={errorFocusKey} />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left 7 cols: Audit Trail */}
        <section className="lg:col-span-7 min-w-0">
          <article className="sr-card p-4 sm:p-6 flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sr-border pb-3">
              <h2 className="font-headline text-[20px] font-semibold text-sr-text">
                Trilha de continuidade (Histórico do ID)
              </h2>
              <span className="font-mono text-[12px] text-sr-muted">
                Fuso: {offsetLabel}
              </span>
            </div>

            <ol className="flex flex-col gap-4">
              {item.auditTrail.map((entry) => {
                const labelTone =
                  entry.type === 'transfer'
                    ? 'text-sr-warning'
                    : entry.type === 'status'
                      ? 'text-sr-link'
                      : 'text-sr-text';

                return (
                  <li
                    key={entry.id}
                    className="flex flex-col gap-1.5 pb-4 border-b last:border-b-0 last:pb-0 border-sr-border-subtle"
                  >
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                      <span className="font-mono text-[12px] tabular-nums text-sr-muted">
                        {formatTimestamp(entry.atIso, entry.timezone, 'full')}
                      </span>
                      <span
                        className={`text-[12px] font-semibold ${labelTone}`}
                      >
                        · {entry.shiftLabel}
                      </span>
                    </div>
                    <p className="text-[14px] leading-relaxed text-sr-text">
                      {entry.message}
                    </p>
                    {entry.changes && entry.changes.length > 0 && (
                      <ul className="flex flex-col gap-0.5 pt-1 text-[12px] text-sr-muted font-mono">
                        {entry.changes.map((c, idx) => (
                          <li key={idx}>
                            {c.field}: &ldquo;{c.from}&rdquo; → &ldquo;{c.to}&rdquo;
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ol>

            <form
              onSubmit={handleAddNote}
              className="flex flex-col gap-2 pt-4 border-t border-sr-border"
            >
              <label
                htmlFor="new-note"
                className="text-[12px] font-semibold text-sr-text"
              >
                Adicionar nota de acompanhamento (sem alterar ID)
              </label>
              <textarea
                id="new-note"
                rows={3}
                aria-invalid={Boolean(getFieldError('new-note'))}
                aria-describedby={getFieldError('new-note') ? 'new-note-err' : undefined}
                value={noteText}
                onChange={(e) => {
                  setNoteText(e.target.value);
                  onDirtyChange(e.target.value.trim().length > 0);
                  if (formErrors.length > 0) {
                    setFormErrors((prev) => prev.filter((x) => x.fieldId !== 'new-note'));
                  }
                }}
                placeholder="Descreva a inspeção, medição ou evidência observada..."
                className="sr-input w-full px-4 py-2 text-[14px]"
              />
              {getFieldError('new-note') && (
                <span id="new-note-err" className="text-[12px] font-semibold text-sr-danger">
                  {getFieldError('new-note')}
                </span>
              )}
              <div className="flex justify-end">
                <button type="submit" className="sr-btn-primary text-[14px]">
                  <MessageSquarePlus className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Registrar nota</span>
                </button>
              </div>
            </form>
          </article>
        </section>

        {/* Right 5 cols: Assignment & Deadline */}
        <section className="lg:col-span-5 min-w-0">
          <form
            onSubmit={handleSaveMeta}
            noValidate
            className="sr-card p-4 sm:p-5 flex flex-col gap-4"
          >
            <h2 className="font-headline text-[18px] font-semibold text-sr-text">
              Atribuição e Prazo
            </h2>

            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-semibold text-sr-text">
                Impacto operacional
              </span>
              <select
                value={impact}
                onChange={(e) => {
                  setImpact(e.target.value as PendingImpact);
                  onDirtyChange(true);
                }}
                className="sr-input px-4 text-[14px]"
              >
                <option value="alto">Alto — Risco de parada de linha</option>
                <option value="medio">Médio — Acompanhamento programado</option>
                <option value="baixo">Baixo — Rotina de turno</option>
              </select>
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-semibold text-sr-text">
                Responsável / Equipe
              </span>
              <input
                id="detail-owner"
                type="text"
                aria-invalid={Boolean(getFieldError('detail-owner'))}
                aria-describedby={getFieldError('detail-owner') ? 'detail-owner-err' : undefined}
                value={owner}
                onChange={(e) => {
                  setOwner(e.target.value);
                  onDirtyChange(true);
                  if (formErrors.length > 0) {
                    setFormErrors((prev) => prev.filter((x) => x.fieldId !== 'detail-owner'));
                  }
                }}
                className="sr-input px-4 text-[14px]"
              />
              {getFieldError('detail-owner') && (
                <span id="detail-owner-err" className="text-[12px] font-semibold text-sr-danger">
                  {getFieldError('detail-owner')}
                </span>
              )}
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-semibold text-sr-text">
                Prazo limite ({offsetLabel})
              </span>
              <input
                id="detail-deadline"
                type="text"
                aria-invalid={Boolean(getFieldError('detail-deadline'))}
                aria-describedby={getFieldError('detail-deadline') ? 'detail-deadline-err' : undefined}
                value={deadlineText}
                onChange={(e) => {
                  setDeadlineText(e.target.value);
                  onDirtyChange(true);
                  if (formErrors.length > 0) {
                    setFormErrors((prev) => prev.filter((x) => x.fieldId !== 'detail-deadline'));
                  }
                }}
                placeholder="DD/MM/AAAA HH:mm"
                className="sr-input px-4 font-mono text-[13px] tabular-nums"
              />
              {getFieldError('detail-deadline') && (
                <span id="detail-deadline-err" className="text-[12px] font-semibold text-sr-danger">
                  {getFieldError('detail-deadline')}
                </span>
              )}
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-semibold text-sr-text">
                Referência externa (opcional)
              </span>
              <input
                type="text"
                value={externalRef}
                onChange={(e) => {
                  setExternalRef(e.target.value);
                  onDirtyChange(true);
                }}
                className="sr-input px-4 font-mono text-[12px]"
              />
              <span className="text-[12px] text-sr-muted">
                Apenas referência textual local; sem integração automática com ERP.
              </span>
            </label>

            <button type="submit" className="sr-btn-secondary text-[14px]">
              <Save className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Salvar atribuição</span>
            </button>
          </form>
        </section>
      </div>

      <ConfirmModal
        open={concludeOpen}
        title={`Confirmar conclusão de ${item.id}?`}
        description={`"${item.title}" será marcada como concluída e sairá da fila de transferência para o próximo turno. Você poderá reabri-la posteriormente pelo histórico se necessário.`}
        confirmLabel="Confirmar conclusão"
        cancelLabel="Cancelar"
        onCancel={() => setConcludeOpen(false)}
        onConfirm={handleConfirmConclude}
      />

      <ConfirmModal
        open={archiveOpen}
        title={`Confirmar arquivamento de ${item.id}?`}
        description="Esta ação remove a pendência da fila de transferência para o próximo turno. O registro permanece apenas no histórico de auditoria local."
        confirmLabel="Sim, arquivar pendência"
        destructive
        onCancel={() => setArchiveOpen(false)}
        onConfirm={handleConfirmArchive}
      >
        <label className="flex flex-col gap-1">
          <span className="text-[12px] font-semibold text-sr-text">
            Justificativa (opcional)
          </span>
          <input
            type="text"
            value={archiveReason}
            onChange={(e) => setArchiveReason(e.target.value)}
            placeholder="Ex.: Item substituído pela OS-2026-912"
            className="sr-input px-3 text-[14px]"
          />
        </label>
      </ConfirmModal>

      <SafetyFooter timezone={timezone} language={language} />
    </>
  );
}
