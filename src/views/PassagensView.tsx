import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  Edit3,
  Printer,
  Save,
  Send,
  UserCheck,
} from 'lucide-react';
import { ConfirmModal } from '../components/ConfirmModal.tsx';
import { ErrorSummary, type FieldErrorItem } from '../components/ErrorSummary.tsx';
import { SafetyFooter } from '../components/SafetyFooter.tsx';
import {
  formatShiftRange,
  formatTimestamp,
  getTimezoneOffsetLabel,
} from '../lib/date.ts';
import type { ExportDownloadResult } from '../lib/storage.ts';
import {
  SHIFT_TEMPLATES,
  type HandoverRecord,
  type HandoverStatus,
  type LanguageId,
  type Occurrence,
  type PendingItem,
  type Shift,
  type TimezoneId,
} from '../types/shift.ts';

interface PassagensViewProps {
  shift: Shift | null;
  handover: HandoverRecord | null;
  occurrences: Occurrence[];
  transferPendingItems: PendingItem[];
  timezone: TimezoneId;
  language: LanguageId;
  onMarkReviewed: (input: {
    shiftId: string;
    reviewedByName: string;
    reviewedOccurrences: boolean;
    reviewedPending: boolean;
    notes: string;
  }) => string | null;
  onReopenDraft: (shiftId: string) => string | null;
  onDeliverShift: (input: {
    shiftId: string;
    deliveredByName: string;
    notes: string;
  }) => string | null;
  onConfirmReceipt: (input: {
    shiftId: string;
    receivedByName: string;
    receiverReviewed: boolean;
    receiverNotes: string;
  }) => string | null;
  onExportCsv: (shiftId: string) => ExportDownloadResult;
  onExportPdf: () => ExportDownloadResult;
  onDownloadBackup: () => ExportDownloadResult;
  onOpenNewShift: () => void;
  onBack: () => void;
  backLabel?: string;
  onOpenPendingDetail: (pendingId: string) => void;
  onDirtyChange: (dirty: boolean) => void;
}

const STAGE_STEPS: Array<{ id: HandoverStatus; label: string }> = [
  { id: 'draft', label: '1. Rascunho' },
  { id: 'reviewed', label: '2. Revisado' },
  { id: 'delivered', label: '3. Entregue' },
  { id: 'received', label: '4. Recebido' },
];

function getStageIndex(status: HandoverStatus): number {
  return STAGE_STEPS.findIndex((s) => s.id === status);
}

export function PassagensView({
  shift,
  handover,
  occurrences,
  transferPendingItems,
  timezone,
  language,
  onMarkReviewed,
  onReopenDraft,
  onDeliverShift,
  onConfirmReceipt,
  onExportCsv,
  onExportPdf,
  onDownloadBackup,
  onOpenNewShift,
  onBack,
  backLabel = 'Histórico',
  onOpenPendingDetail,
  onDirtyChange,
}: PassagensViewProps) {
  const currentStatus: HandoverStatus = handover?.status ?? 'draft';
  const stageIdx = getStageIndex(currentStatus);

  // Stage 1: Review state (outgoing)
  const [checkedOccs, setCheckedOccs] = useState(
    Boolean(handover?.reviewedOccurrences),
  );
  const [checkedPending, setCheckedPending] = useState(
    Boolean(handover?.reviewedPending),
  );
  const [reviewerName, setReviewerName] = useState(
    handover?.reviewedByName ?? shift?.operatorName ?? '',
  );
  const [notes, setNotes] = useState(handover?.notes ?? '');

  // Stage 2: Delivery state (outgoing — separate from receipt!)
  const [delivererName, setDelivererName] = useState(
    handover?.deliveredByName ?? shift?.operatorName ?? '',
  );

  // Stage 3: Receipt state (INDEPENDENT incoming operator)
  const [receiverChecked, setReceiverChecked] = useState(false);
  const [receiverName, setReceiverName] = useState('');
  const [receiverNotes, setReceiverNotes] = useState('');

  const [exportNotice, setExportNotice] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [formErrors, setFormErrors] = useState<FieldErrorItem[]>([]);
  const [errorFocusKey, setErrorFocusKey] = useState(0);
  const [confirmDeliverOpen, setConfirmDeliverOpen] = useState(false);
  const [confirmReceiptOpen, setConfirmReceiptOpen] = useState(false);

  // Sync local form states when switching shifts or after transitions
  useEffect(() => {
    setCheckedOccs(Boolean(handover?.reviewedOccurrences));
    setCheckedPending(Boolean(handover?.reviewedPending));
    setReviewerName(handover?.reviewedByName ?? shift?.operatorName ?? '');
    setNotes(handover?.notes ?? '');
    setDelivererName(handover?.deliveredByName ?? shift?.operatorName ?? '');
    setReceiverChecked(false);
    setReceiverName('');
    setReceiverNotes('');
    setFormErrors([]);
    setConfirmDeliverOpen(false);
    setConfirmReceiptOpen(false);
    onDirtyChange(false);
  }, [shift?.id, handover?.status]);

  useEffect(() => {
    setActionFeedback(null);
    setExportNotice(null);
  }, [shift?.id]);

  if (!shift) {
    return (
      <>
        <header className="sr-card p-4 sm:p-6 flex flex-col gap-3">
          <h1 className="font-headline text-[22px] sm:text-[24px] font-bold text-sr-text">
            Resumo de Passagem e Recebimento
          </h1>
          <p className="text-[14px] text-sr-muted">
            Nenhum turno selecionado para revisão ou recebimento. Consulte o histórico ou abra um novo turno.
          </p>
          <div className="flex flex-wrap gap-2 pt-2">
            <button
              type="button"
              onClick={onBack}
              className="sr-btn-secondary text-[14px]"
            >
              Voltar para {backLabel}
            </button>
            <button
              type="button"
              onClick={onOpenNewShift}
              className="sr-btn-primary text-[14px]"
            >
              Abrir novo turno
            </button>
          </div>
        </header>
        <SafetyFooter timezone={timezone} language={language} />
      </>
    );
  }

  const nextCode = SHIFT_TEMPLATES[shift.templateId].nextCode;
  const offsetLabel = getTimezoneOffsetLabel(shift.timezone);

  const getFieldError = (fieldId: string) =>
    formErrors.find((err) => err.fieldId === fieldId)?.message;

  const clearFieldError = (fieldId: string) => {
    if (formErrors.length > 0) {
      setFormErrors((prev) => prev.filter((err) => err.fieldId !== fieldId));
    }
  };

  const headerStatus = (() => {
    switch (currentStatus) {
      case 'received':
        return {
          className: 'text-sr-success',
          Icon: CheckCircle2,
          text: 'Recebido e encerrado',
        };
      case 'delivered':
        return {
          className: 'text-sr-warning',
          Icon: Clock,
          text: `Entregue · Aguardando recebimento (${nextCode})`,
        };
      case 'reviewed':
        return {
          className: 'text-sr-link',
          Icon: ClipboardCheck,
          text: 'Revisado · Pronto para entrega',
        };
      default:
        return {
          className: 'text-sr-muted',
          Icon: Edit3,
          text: 'Rascunho · Revisão pendente',
        };
    }
  })();

  const pushError = (fieldId: string, message: string) => {
    setFormErrors([{ fieldId, message }]);
    setErrorFocusKey((k) => k + 1);
    setActionFeedback(null);
  };

  const handleReviewSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const errs: FieldErrorItem[] = [];
    if (!checkedOccs) {
      errs.push({
        fieldId: 'handover-check-occs',
        message: 'Confirme a revisão das ocorrências cronológicas.',
      });
    }
    if (!checkedPending) {
      errs.push({
        fieldId: 'handover-check-pend',
        message: 'Confirme a revisão das pendências abertas.',
      });
    }
    if (reviewerName.trim().length < 2) {
      errs.push({
        fieldId: 'handover-reviewer-name',
        message: 'Informe o nome declarado de quem revisou.',
      });
    }
    if (errs.length > 0) {
      setFormErrors(errs);
      setErrorFocusKey((k) => k + 1);
      setActionFeedback(null);
      return;
    }

    const err = onMarkReviewed({
      shiftId: shift.id,
      reviewedByName: reviewerName.trim(),
      reviewedOccurrences: checkedOccs,
      reviewedPending: checkedPending,
      notes: notes.trim(),
    });
    if (err) {
      pushError('handover-reviewer-name', err);
      return;
    }
    setFormErrors([]);
    setActionFeedback(
      'Passagem marcada como revisada. Agora o operador de saída pode registrar a entrega (sem declarar recebimento).',
    );
    onDirtyChange(false);
  };

  const handleReopenDraft = () => {
    const err = onReopenDraft(shift.id);
    if (err) {
      pushError('handover-deliverer-name', err);
      return;
    }
    setFormErrors([]);
    setActionFeedback('Passagem reaberta em rascunho para ajustes antes da entrega.');
  };

  const handleDeliverSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (delivererName.trim().length < 2) {
      pushError(
        'handover-deliverer-name',
        'Informe o nome declarado de quem entrega o turno.',
      );
      return;
    }
    setFormErrors([]);
    setConfirmDeliverOpen(true);
  };

  const executeDeliver = () => {
    setConfirmDeliverOpen(false);
    const err = onDeliverShift({
      shiftId: shift.id,
      deliveredByName: delivererName.trim(),
      notes: notes.trim(),
    });
    if (err) {
      pushError('handover-deliverer-name', err);
      return;
    }
    setFormErrors([]);
    setActionFeedback(
      `Turno entregue por ${delivererName.trim()} e bloqueado para edição. Aguardando recebimento independente pelo operador do ${nextCode}.`,
    );
    onDirtyChange(false);
  };

  const handleReceiptSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const errs: FieldErrorItem[] = [];
    if (!receiverChecked) {
      errs.push({
        fieldId: 'handover-receiver-check',
        message: 'Marque a confirmação de leitura antes de registrar o recebimento.',
      });
    }
    const normalizedReceiver = receiverName.trim().replace(/\s+/g, ' ');
    const normalizedDeliverer = (handover?.deliveredByName ?? '')
      .trim()
      .replace(/\s+/g, ' ');
    if (normalizedReceiver.length < 2) {
      errs.push({
        fieldId: 'handover-receiver-name',
        message: 'Informe a identidade declarada de quem recebe o turno.',
      });
    } else if (
      normalizedDeliverer &&
      normalizedReceiver.toLowerCase() === normalizedDeliverer.toLowerCase()
    ) {
      errs.push({
        fieldId: 'handover-receiver-name',
        message: `Quem entregou (${handover?.deliveredByName}) não pode declarar recebimento em nome do próximo turno.`,
      });
    }
    if (errs.length > 0) {
      setFormErrors(errs);
      setErrorFocusKey((k) => k + 1);
      setActionFeedback(null);
      return;
    }
    setFormErrors([]);
    setConfirmReceiptOpen(true);
  };

  const executeConfirmReceipt = () => {
    setConfirmReceiptOpen(false);
    const err = onConfirmReceipt({
      shiftId: shift.id,
      receivedByName: receiverName.trim(),
      receiverReviewed: receiverChecked,
      receiverNotes: receiverNotes.trim(),
    });
    if (err) {
      pushError('handover-receiver-name', err);
      return;
    }
    setFormErrors([]);
    setActionFeedback(
      `Recebimento declarado por ${receiverName.trim()} com timestamp próprio. IDs das pendências preservados sem duplicação.`,
    );
    onDirtyChange(false);
  };

  const StatusIcon = headerStatus.Icon;

  return (
    <>
      <header className="print-card sr-card p-4 sm:p-6 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-col gap-1 min-w-0">
              <button
                type="button"
                onClick={onBack}
                className="no-print sr-link inline-flex items-center gap-1 text-[12px] min-h-[44px] w-fit"
              >
                <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Voltar para {backLabel}</span>
              </button>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className={`inline-flex items-center gap-1.5 text-[12px] font-semibold ${headerStatus.className}`}>
                  <StatusIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{headerStatus.text}</span>
                </span>
                <span className="font-mono text-[12px] font-medium tabular-nums text-sr-muted">
                  Passagem {shift.code} → {nextCode} ·{' '}
                  {formatShiftRange(shift.startIso, shift.endIso, shift.timezone, true)}
                </span>
              </div>
            <h1 className="font-headline text-[20px] sm:text-[22px] font-bold text-sr-text">
              Resumo de Passagem e Recebimento Declarado
            </h1>
            <p className="text-[13px] text-sr-muted leading-relaxed">
              Entrega e recebimento são atos independentes, com autores e horários próprios. Quem entrega não pode declarar recebimento em nome do próximo turno.
            </p>
          </div>

          <div className="no-print flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => {
                const res = onExportCsv(shift.id);
                setExportNotice(
                  res.ok
                    ? {
                        kind: 'success',
                        text: `CSV da passagem ${shift.code} → ${nextCode} exportado (${offsetLabel}).`,
                      }
                    : {
                        kind: 'error',
                        text:
                          res.error ??
                          'Não foi possível exportar o CSV desta passagem.',
                      },
                );
              }}
              className="sr-btn-secondary text-[13px] whitespace-nowrap"
            >
              <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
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
                        text: 'Janela de impressão/PDF aberta pelo navegador.',
                      }
                    : {
                        kind: 'error',
                        text:
                          res.error ??
                          'Não foi possível abrir a impressão/PDF.',
                      },
                );
              }}
              className="sr-btn-secondary text-[13px] whitespace-nowrap"
            >
              <Printer className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Exportar PDF</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const res = onDownloadBackup();
                setExportNotice(
                  res.ok
                    ? {
                        kind: 'success',
                        text: 'Pacote Backup JSON versionado (v3) baixado localmente.',
                      }
                    : {
                        kind: 'error',
                        text:
                          res.error ??
                          'Não foi possível baixar o backup JSON.',
                      },
                );
              }}
              className="sr-btn-secondary text-[13px] whitespace-nowrap"
            >
              <Save className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Backup JSON</span>
            </button>
          </div>
        </div>

        {/* Explicit 4-Stage Handover Stepper */}
        <ol
          aria-label="Etapas da passagem de turno"
          className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-3 border-t border-sr-border-subtle"
        >
          {STAGE_STEPS.map((step, idx) => {
            const done = idx < stageIdx || (idx === 3 && currentStatus === 'received');
            const active = idx === stageIdx && currentStatus !== 'received';
            return (
              <li
                key={step.id}
                aria-current={active ? 'step' : undefined}
                className={`px-3 py-2 rounded-md text-[12px] font-semibold flex items-center gap-1.5 min-w-0 ${
                  done
                    ? 'sr-badge-success'
                    : active
                      ? 'bg-sr-primary border border-sr-primary text-sr-on-primary'
                      : 'sr-surface-subtle text-sr-muted'
                }`}
              >
                {done && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                <span className="truncate">{step.label}</span>
              </li>
            );
          })}
        </ol>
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

      {actionFeedback && (
        <div
          role="status"
          aria-live="polite"
          className="no-print p-3.5 rounded-xl sr-badge-success flex items-center gap-2 text-[13px] font-semibold"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{actionFeedback}</span>
        </div>
      )}

      <div className="no-print">
        <ErrorSummary errors={formErrors} focusKey={errorFocusKey} />
      </div>

      {/* Two-Column Handover Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left 7 cols: Consolidated Summary */}
        <section className="lg:col-span-7 flex flex-col gap-4 min-w-0">
          <article className="print-card sr-card p-4 sm:p-6 flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sr-border pb-3">
              <h2 className="font-headline text-[20px] font-semibold text-sr-text">
                1. Ocorrências registradas ({occurrences.length})
              </h2>
              <span className="font-mono text-[12px] text-sr-muted">
                Cronológico ({offsetLabel})
              </span>
            </div>

            {occurrences.length === 0 ? (
              <p className="text-[14px] text-sr-muted">
                Nenhuma ocorrência registrada neste turno.
              </p>
            ) : (
              <ul className="flex flex-col gap-3">
                {occurrences.map((occ, idx) => (
                  <li
                    key={occ.id}
                    className={`flex flex-col sm:flex-row sm:items-start gap-1 sm:gap-3 ${
                      idx < occurrences.length - 1
                        ? 'pb-3 border-b border-sr-border-subtle'
                        : ''
                    }`}
                  >
                    <span
                      className={`font-mono text-[12px] tabular-nums shrink-0 sm:pt-0.5 ${
                        occ.afterMidnight
                          ? 'text-sr-link font-semibold'
                          : 'text-sr-muted'
                      }`}
                    >
                      {formatTimestamp(occ.occurredAtIso, occ.timezone, 'short')}
                    </span>
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <span className="text-[14px] font-semibold text-sr-text">
                        {occ.title}
                        {occ.afterMidnight ? ' (pós meia-noite)' : ''}
                      </span>
                      <span className="text-[13px] text-sr-muted leading-relaxed">
                        {occ.description}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </article>

          <article className="print-card sr-card p-4 sm:p-6 flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sr-border pb-3">
              <h2 className="font-headline text-[20px] font-semibold text-sr-text text-balance">
                2. Pendências para transferência ({transferPendingItems.length})
              </h2>
              <span className="text-[12px] font-semibold text-sr-warning">
                IDs mantidos sem duplicação
              </span>
            </div>

            {transferPendingItems.length === 0 ? (
              <p className="text-[14px] text-sr-muted">
                Nenhuma pendência aberta para transferência neste turno.
              </p>
            ) : (
              <div className="flex flex-col gap-2.5">
                {transferPendingItems.map((item) => (
                  <div
                    key={item.id}
                    className="p-3 rounded-md sr-surface-subtle flex items-center justify-between gap-3"
                  >
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <span className="font-mono text-[12px] font-semibold text-sr-link">
                        {item.id} · Origem: {item.originShiftCode}
                      </span>
                      <button
                        type="button"
                        onClick={() => onOpenPendingDetail(item.id)}
                        className="text-left text-[15px] font-semibold text-sr-text hover:text-sr-link hover:underline cursor-pointer min-h-[44px] inline-flex items-center py-1"
                      >
                        {item.title}
                      </button>
                      <span className="text-[12px] text-sr-muted">
                        Impacto{' '}
                        {item.impact === 'alto'
                          ? 'Alto'
                          : item.impact === 'medio'
                            ? 'Médio'
                            : 'Baixo'}{' '}
                        · {item.owner} · Prazo{' '}
                        {formatTimestamp(item.deadlineIso, item.timezone, 'short')}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenPendingDetail(item.id)}
                      aria-label={`Abrir detalhe de ${item.id}`}
                      className="no-print sr-btn-secondary min-w-[44px] px-2.5 text-[12px] shrink-0"
                    >
                      <ArrowRight
                        className="w-4 h-4 text-sr-warning shrink-0"
                        aria-hidden="true"
                      />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </article>
        </section>

        {/* Right 5 cols: Separated Outgoing Review/Delivery & Incoming Receipt */}
        <section className="lg:col-span-5 flex flex-col gap-4 min-w-0">
          {/* STAGE 1: DRAFT -> REVIEWED */}
          {currentStatus === 'draft' && (
            <form
              onSubmit={handleReviewSubmit}
              noValidate
              className="sr-card p-4 sm:p-5 flex flex-col gap-4"
            >
              <h2 className="font-headline text-[18px] font-semibold text-sr-text">
                Etapa 1 · Revisão do {shift.code} (Saída)
              </h2>

              <div className="flex flex-col gap-2 p-3 rounded-md sr-surface-subtle">
                <span className="text-[12px] font-semibold text-sr-text">
                  Checklist obrigatório antes de liberar a entrega
                </span>
                <label className="flex items-start gap-2.5 cursor-pointer min-h-[44px] py-1">
                  <input
                    id="handover-check-occs"
                    type="checkbox"
                    aria-invalid={Boolean(getFieldError('handover-check-occs'))}
                    aria-describedby={getFieldError('handover-check-occs') ? 'handover-check-occs-err' : undefined}
                    checked={checkedOccs}
                    onChange={(e) => {
                      setCheckedOccs(e.target.checked);
                      clearFieldError('handover-check-occs');
                      onDirtyChange(true);
                    }}
                    className="mt-1 w-4 h-4 shrink-0"
                  />
                  <span className="text-[14px] leading-snug text-sr-text">
                    Revisei as {occurrences.length} ocorrência(s) cronológica(s) (incluindo pós meia-noite).
                  </span>
                </label>
                {getFieldError('handover-check-occs') && (
                  <span id="handover-check-occs-err" className="text-[12px] font-semibold text-sr-danger pl-6">
                    {getFieldError('handover-check-occs')}
                  </span>
                )}
                <label className="flex items-start gap-2.5 cursor-pointer min-h-[44px] py-1">
                  <input
                    id="handover-check-pend"
                    type="checkbox"
                    aria-invalid={Boolean(getFieldError('handover-check-pend'))}
                    aria-describedby={getFieldError('handover-check-pend') ? 'handover-check-pend-err' : undefined}
                    checked={checkedPending}
                    onChange={(e) => {
                      setCheckedPending(e.target.checked);
                      clearFieldError('handover-check-pend');
                      onDirtyChange(true);
                    }}
                    className="mt-1 w-4 h-4 shrink-0"
                  />
                  <span className="text-[14px] leading-snug text-sr-text">
                    Revisei as {transferPendingItems.length} pendência(s) aberta(s) que seguirão com ID único.
                  </span>
                </label>
                {getFieldError('handover-check-pend') && (
                  <span id="handover-check-pend-err" className="text-[12px] font-semibold text-sr-danger pl-6">
                    {getFieldError('handover-check-pend')}
                  </span>
                )}
              </div>

              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-semibold text-sr-text">
                  Nome declarado de quem revisou ({shift.code})
                </span>
                <input
                  id="handover-reviewer-name"
                  type="text"
                  aria-invalid={Boolean(getFieldError('handover-reviewer-name'))}
                  aria-describedby={getFieldError('handover-reviewer-name') ? 'handover-reviewer-name-err' : undefined}
                  value={reviewerName}
                  onChange={(e) => {
                    setReviewerName(e.target.value);
                    clearFieldError('handover-reviewer-name');
                    onDirtyChange(true);
                  }}
                  className="sr-input px-4 text-[14px]"
                />
                {getFieldError('handover-reviewer-name') && (
                  <span id="handover-reviewer-name-err" className="text-[12px] font-semibold text-sr-danger">
                    {getFieldError('handover-reviewer-name')}
                  </span>
                )}
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-semibold text-sr-text">
                  Observações da passagem (opcional)
                </span>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => {
                    setNotes(e.target.value);
                    onDirtyChange(true);
                  }}
                  placeholder="Pontos de atenção imediatos para o próximo turno..."
                  className="sr-input p-3 text-[14px]"
                />
              </label>

              <button
                type="submit"
                className="sr-btn-primary text-[14px]"
              >
                <ClipboardCheck className="w-5 h-5 shrink-0" aria-hidden="true" />
                <span>Concluir revisão</span>
              </button>
            </form>
          )}

          {/* STAGE 2: REVIEWED -> DELIVERED (OUTGOING OPERATOR ONLY) */}
          {currentStatus === 'reviewed' && handover && (
            <form
              onSubmit={handleDeliverSubmit}
              noValidate
              className="sr-card p-4 sm:p-5 flex flex-col gap-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-headline text-[18px] font-semibold text-sr-text">
                  Etapa 2 · Entregar {shift.code}
                </h2>
                <button
                  type="button"
                  onClick={handleReopenDraft}
                  className="sr-link text-[12px] min-h-[44px] inline-flex items-center"
                >
                  Voltar para rascunho
                </button>
              </div>

              <div className="p-3 rounded-md sr-badge-info text-[12px] flex flex-col gap-1">
                <span className="font-semibold">
                  Revisão concluída por {handover.reviewedByName}
                </span>
                <span className="font-mono tabular-nums">
                  {handover.reviewedAtIso
                    ? formatTimestamp(handover.reviewedAtIso, handover.timezone, 'full')
                    : ''}
                </span>
              </div>

              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-semibold text-sr-text">
                  Nome declarado de quem entrega ({shift.code})
                </span>
                <input
                  id="handover-deliverer-name"
                  type="text"
                  aria-invalid={Boolean(getFieldError('handover-deliverer-name'))}
                  aria-describedby={getFieldError('handover-deliverer-name') ? 'handover-deliverer-name-err' : undefined}
                  value={delivererName}
                  onChange={(e) => {
                    setDelivererName(e.target.value);
                    clearFieldError('handover-deliverer-name');
                    onDirtyChange(true);
                  }}
                  className="sr-input px-4 text-[14px]"
                />
                {getFieldError('handover-deliverer-name') && (
                  <span id="handover-deliverer-name-err" className="text-[12px] font-semibold text-sr-danger">
                    {getFieldError('handover-deliverer-name')}
                  </span>
                )}
                <span className="text-[12px] text-sr-muted">
                  Este ato registra apenas a entrega. O recebimento ficará pendente para declaração independente do operador do {nextCode}.
                </span>
              </label>

              <button
                type="submit"
                className="sr-btn-primary text-[14px]"
              >
                <Send className="w-5 h-5 shrink-0" aria-hidden="true" />
                <span>Entregar turno (aguardar recebimento)</span>
              </button>
            </form>
          )}

          {/* DELIVERY SNAPSHOT (READ-ONLY ONCE DELIVERED OR RECEIVED) */}
          {(currentStatus === 'delivered' || currentStatus === 'received') && handover && (
            <article className="print-card sr-card p-4 sm:p-6 flex flex-col gap-3">
              <div className="flex items-center gap-2 text-sr-link">
                <Send className="w-5 h-5 shrink-0" aria-hidden="true" />
                <h2 className="font-headline text-[18px] font-semibold text-sr-text">
                  Registro de Entrega ({shift.code})
                </h2>
              </div>
              <dl className="flex flex-col gap-2 text-[13px]">
                <div className="flex justify-between gap-2 pb-1.5 border-b border-sr-border-subtle">
                  <dt className="text-sr-muted">Protocolo</dt>
                  <dd className="font-mono font-semibold text-sr-text">{handover.id}</dd>
                </div>
                <div className="flex justify-between gap-2 pb-1.5 border-b border-sr-border-subtle">
                  <dt className="text-sr-muted">Revisado por</dt>
                  <dd className="text-right">
                    <span className="font-semibold block text-sr-text">
                      {handover.reviewedByName}
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-sr-muted">
                      {handover.reviewedAtIso
                        ? formatTimestamp(handover.reviewedAtIso, handover.timezone, 'full')
                        : '—'}
                    </span>
                  </dd>
                </div>
                <div className="flex justify-between gap-2 pb-1.5 border-b border-sr-border-subtle">
                  <dt className="text-sr-muted">Entregue por</dt>
                  <dd className="text-right">
                    <span className="font-semibold block text-sr-text">
                      {handover.deliveredByName}
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-sr-muted">
                      {handover.deliveredAtIso
                        ? formatTimestamp(handover.deliveredAtIso, handover.timezone, 'full')
                        : '—'}
                    </span>
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-sr-muted">Pendências enviadas</dt>
                  <dd className="font-mono font-semibold text-right text-sr-text">
                    {handover.transferredPendingIds.length > 0
                      ? handover.transferredPendingIds.join(', ')
                      : 'Nenhuma'}
                  </dd>
                </div>
              </dl>
              {handover.notes && (
                <p className="p-2.5 rounded-md sr-surface-subtle text-[12px] text-sr-muted">
                  <strong className="text-sr-text">Obs. entrega:</strong>{' '}
                  {handover.notes}
                </p>
              )}
            </article>
          )}

          {/* STAGE 3: DELIVERED -> RECEIVED (INDEPENDENT INCOMING OPERATOR) */}
          {currentStatus === 'delivered' && handover && (
            <form
              onSubmit={handleReceiptSubmit}
              noValidate
              className="sr-card border-sr-warning-border p-4 sm:p-5 flex flex-col gap-4"
            >
              <div className="flex items-center gap-2 text-sr-warning">
                <UserCheck className="w-5 h-5 shrink-0" aria-hidden="true" />
                <h2 className="font-headline text-[18px] font-semibold text-sr-text">
                  Etapa 3 · Recebimento Declarado ({nextCode})
                </h2>
              </div>

              <p className="text-[12px] leading-relaxed text-sr-muted">
                Somente o operador que assume o <strong className="text-sr-text">{nextCode}</strong> deve preencher esta seção. O nome declarado precisa ser diferente de{' '}
                <strong className="text-sr-text">{handover.deliveredByName}</strong>.
              </p>

              <label className="sr-surface-subtle rounded-md flex items-start gap-2.5 cursor-pointer min-h-[44px] p-3">
                <input
                  id="handover-receiver-check"
                  type="checkbox"
                  aria-invalid={Boolean(getFieldError('handover-receiver-check'))}
                  aria-describedby={getFieldError('handover-receiver-check') ? 'handover-receiver-check-err' : undefined}
                  checked={receiverChecked}
                  onChange={(e) => {
                    setReceiverChecked(e.target.checked);
                    clearFieldError('handover-receiver-check');
                    onDirtyChange(true);
                  }}
                  className="mt-1 w-4 h-4 shrink-0"
                />
                <span className="text-[13px] leading-snug text-sr-text">
                  Revisei as ocorrências e pendências entregues pelo {shift.code} ({handover.id}).
                </span>
              </label>
              {getFieldError('handover-receiver-check') && (
                <span id="handover-receiver-check-err" className="text-[12px] font-semibold text-sr-danger">
                  {getFieldError('handover-receiver-check')}
                </span>
              )}

              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-semibold text-sr-text">
                  Identidade declarada de quem recebe ({nextCode})
                </span>
                <input
                  id="handover-receiver-name"
                  type="text"
                  aria-invalid={Boolean(getFieldError('handover-receiver-name'))}
                  aria-describedby={getFieldError('handover-receiver-name') ? 'handover-receiver-name-err' : undefined}
                  value={receiverName}
                  onChange={(e) => {
                    setReceiverName(e.target.value);
                    clearFieldError('handover-receiver-name');
                    onDirtyChange(true);
                  }}
                  placeholder="Ex.: Carlos Eduardo (Líder Turno C)"
                  className="sr-input px-4 text-[14px]"
                />
                {getFieldError('handover-receiver-name') && (
                  <span id="handover-receiver-name-err" className="text-[12px] font-semibold text-sr-danger">
                    {getFieldError('handover-receiver-name')}
                  </span>
                )}
                <span className="text-[11px] text-sr-muted">
                  Registro local por nome declarado; não representa login autenticado em servidor.
                </span>
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-semibold text-sr-text">
                  Ressalvas ou observações de recebimento (opcional)
                </span>
                <textarea
                  rows={2}
                  value={receiverNotes}
                  onChange={(e) => {
                    setReceiverNotes(e.target.value);
                    onDirtyChange(true);
                  }}
                  placeholder="Ex.: Ciência da inspeção programada na bomba B-02."
                  className="sr-input p-3 text-[14px]"
                />
              </label>

              <button
                type="submit"
                className="sr-btn-primary text-[14px]"
              >
                <UserCheck className="w-5 h-5 shrink-0" aria-hidden="true" />
                <span>Confirmar recebimento declarado</span>
              </button>
            </form>
          )}

          {/* RECEIPT SNAPSHOT (FINAL IMMUTABLE STATE) */}
          {currentStatus === 'received' && handover && (
            <article className="print-card sr-card p-4 sm:p-6 flex flex-col gap-3">
              <div className="flex items-center gap-2 text-sr-success">
                <CheckCircle2 className="w-5 h-5 shrink-0" aria-hidden="true" />
                <h2 className="font-headline text-[18px] font-semibold text-sr-text">
                  Recebimento Confirmado ({nextCode})
                </h2>
              </div>
              <dl className="flex flex-col gap-2 text-[13px]">
                <div className="flex justify-between gap-2 pb-1.5 border-b border-sr-border-subtle">
                  <dt className="text-sr-muted">Recebido por</dt>
                  <dd className="font-semibold text-sr-text">{handover.receivedByName}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-sr-muted">Confirmado em</dt>
                  <dd className="font-mono text-[12px] tabular-nums text-sr-text">
                    {handover.receivedAtIso
                      ? formatTimestamp(handover.receivedAtIso, handover.timezone, 'full')
                      : '—'}
                  </dd>
                </div>
              </dl>
              {handover.receiverNotes && (
                <p className="p-2.5 rounded-md sr-surface-subtle text-[12px] text-sr-muted">
                  <strong className="text-sr-text">Obs. recebimento:</strong>{' '}
                  {handover.receiverNotes}
                </p>
              )}
              <button
                type="button"
                onClick={onOpenNewShift}
                className="no-print mt-1 sr-btn-primary text-[14px]"
              >
                Abrir próximo turno ({nextCode})
              </button>
            </article>
          )}
        </section>
      </div>

      <ConfirmModal
        open={confirmDeliverOpen}
        title={`Confirmar entrega do ${shift.code}?`}
        description={`A entrega será registrada em nome de "${delivererName.trim()}" e o ${shift.code} ficará bloqueado para edição, aguardando recebimento separado pelo operador do ${nextCode}.`}
        confirmLabel="Confirmar entrega"
        cancelLabel="Voltar e revisar"
        onCancel={() => setConfirmDeliverOpen(false)}
        onConfirm={executeDeliver}
      />

      <ConfirmModal
        open={confirmReceiptOpen}
        title={`Confirmar recebimento declarado (${nextCode})?`}
        description={`Você declara como "${receiverName.trim()}" que revisou as ${occurrences.length} ocorrência(s) e ${transferPendingItems.length} pendência(s) transferida(s) pelo ${shift.code}.`}
        confirmLabel="Confirmar recebimento"
        cancelLabel="Cancelar"
        onCancel={() => setConfirmReceiptOpen(false)}
        onConfirm={executeConfirmReceipt}
      />

      <SafetyFooter timezone={shift.timezone} language={language} />
    </>
  );
}
