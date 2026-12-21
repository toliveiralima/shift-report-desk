import { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Moon,
  Play,
  UserCheck,
} from 'lucide-react';
import { ConfirmModal } from '../components/ConfirmModal.tsx';
import { ErrorSummary, type FieldErrorItem } from '../components/ErrorSummary.tsx';
import { SafetyFooter } from '../components/SafetyFooter.tsx';
import { ImpactBadge } from '../components/StatusBadges.tsx';
import {
  addDaysToDateKey,
  doesCrossMidnight,
  formatTimestamp,
  fromDatetimeLocalValue,
  getLocalParts,
  getTimezoneDisplayLabel,
  getTimezoneOffsetLabel,
  toDatetimeLocalValue,
} from '../lib/date.ts';
import {
  SHIFT_TEMPLATES,
  type HandoverRecord,
  type LanguageId,
  type PendingItem,
  type Shift,
  type ShiftDraft,
  type ShiftTemplateId,
  type TimezoneId,
} from '../types/shift.ts';

interface AbrirTurnoViewProps {
  activeShift: Shift | null;
  awaitingReceiptShift: Shift | null;
  awaitingHandover: HandoverRecord | null;
  carryOverPending: PendingItem[];
  defaultArea: string;
  timezone: TimezoneId;
  language: LanguageId;
  savedDraft: ShiftDraft | null;
  onBack: () => void;
  onGoToHandover: (shiftId?: string) => void;
  onConfirmReceipt: (input: {
    shiftId: string;
    receivedByName: string;
    receiverReviewed: boolean;
    receiverNotes: string;
  }) => string | null;
  onSaveDraft: (draft: ShiftDraft) => void;
  onOpenShift: (input: {
    templateId: ShiftTemplateId;
    area: string;
    startIso: string;
    endIso: string;
    operatorName: string;
  }) => string | null;
  onDirtyChange: (dirty: boolean) => void;
}

export function AbrirTurnoView({
  activeShift,
  awaitingReceiptShift,
  awaitingHandover,
  carryOverPending,
  defaultArea,
  timezone,
  language,
  savedDraft,
  onBack,
  onGoToHandover,
  onConfirmReceipt,
  onSaveDraft,
  onOpenShift,
  onDirtyChange,
}: AbrirTurnoViewProps) {
  const refShift = activeShift ?? awaitingReceiptShift;
  const initialStart = savedDraft?.startLocal
    ? savedDraft.startLocal
    : refShift
      ? toDatetimeLocalValue(refShift.endIso, timezone)
      : '2026-12-20T22:00';

  const initialEnd = savedDraft?.endLocal
    ? savedDraft.endLocal
    : (() => {
        const startDate = initialStart.slice(0, 10) || '2026-12-20';
        const nextDay = addDaysToDateKey(startDate, 1);
        return `${nextDay}T06:00`;
      })();

  const [templateId, setTemplateId] = useState<ShiftTemplateId>(
    savedDraft?.templateId ?? 'B',
  );
  const [area, setArea] = useState(savedDraft?.area ?? defaultArea);
  const [startLocal, setStartLocal] = useState(initialStart);
  const [endLocal, setEndLocal] = useState(initialEnd);
  const [openerName, setOpenerName] = useState(savedDraft?.openerName ?? '');

  // Independent receipt confirmation right inside Open Shift when previous shift awaits receipt
  const [receiptChecked, setReceiptChecked] = useState(false);
  const [receiptName, setReceiptName] = useState('');
  const [receiptNotes, setReceiptNotes] = useState('');
  const [receiptErrors, setReceiptErrors] = useState<FieldErrorItem[]>([]);
  const [receiptErrorFocusKey, setReceiptErrorFocusKey] = useState(0);
  const [confirmReceiptOpen, setConfirmReceiptOpen] = useState(false);
  const [receiptDoneMsg, setReceiptDoneMsg] = useState<string | null>(null);

  const [openErrors, setOpenErrors] = useState<FieldErrorItem[]>([]);
  const [openErrorFocusKey, setOpenErrorFocusKey] = useState(0);
  const [draftSavedMsg, setDraftSavedMsg] = useState<string | null>(null);
  const [openedShiftMsg, setOpenedShiftMsg] = useState<string | null>(null);

  const offsetLabel = getTimezoneOffsetLabel(timezone);
  const startIso = fromDatetimeLocalValue(startLocal, timezone);
  const endIso = fromDatetimeLocalValue(endLocal, timezone);
  const crossesMidnight =
    startIso && endIso ? doesCrossMidnight(startIso, endIso, timezone) : false;
  const endFullDate = endIso
    ? getLocalParts(endIso, timezone).fullDate
    : '--/--/----';

  const getReceiptFieldError = (fieldId: string) =>
    receiptErrors.find((err) => err.fieldId === fieldId)?.message;
  const getOpenFieldError = (fieldId: string) =>
    openErrors.find((err) => err.fieldId === fieldId)?.message;

  const handleTemplateChange = (nextTemplate: ShiftTemplateId) => {
    setTemplateId(nextTemplate);
    onDirtyChange(true);
    const tpl = SHIFT_TEMPLATES[nextTemplate];
    const baseDate = startLocal.slice(0, 10) || '2026-12-20';
    setStartLocal(`${baseDate}T${tpl.startHour}`);
    if (tpl.crossesMidnight) {
      setEndLocal(`${addDaysToDateKey(baseDate, 1)}T${tpl.endHour}`);
    } else {
      setEndLocal(`${baseDate}T${tpl.endHour}`);
    }
  };

  const handleConfirmPendingReceipt = (e: React.FormEvent) => {
    e.preventDefault();
    if (!awaitingReceiptShift) return;
    const errs: FieldErrorItem[] = [];
    if (!receiptChecked) {
      errs.push({
        fieldId: 'receipt-check',
        message: 'Marque a confirmação de revisão antes de registrar o recebimento.',
      });
    }
    const normalizedReceiver = receiptName.trim().replace(/\s+/g, ' ');
    const normalizedDeliverer = (awaitingHandover?.deliveredByName ?? '')
      .trim()
      .replace(/\s+/g, ' ');
    if (normalizedReceiver.length < 2) {
      errs.push({
        fieldId: 'receipt-name',
        message: 'Informe a identidade declarada de quem recebe o turno.',
      });
    } else if (
      normalizedDeliverer &&
      normalizedReceiver.toLowerCase() === normalizedDeliverer.toLowerCase()
    ) {
      errs.push({
        fieldId: 'receipt-name',
        message: `Quem entregou (${awaitingHandover?.deliveredByName}) não pode declarar recebimento em nome do próximo turno.`,
      });
    }
    if (errs.length > 0) {
      setReceiptErrors(errs);
      setReceiptErrorFocusKey((k) => k + 1);
      return;
    }
    setReceiptErrors([]);
    setConfirmReceiptOpen(true);
  };

  const executeConfirmPendingReceipt = () => {
    setConfirmReceiptOpen(false);
    if (!awaitingReceiptShift) return;
    const err = onConfirmReceipt({
      shiftId: awaitingReceiptShift.id,
      receivedByName: receiptName.trim(),
      receiverReviewed: receiptChecked,
      receiverNotes: receiptNotes.trim(),
    });
    if (err) {
      setReceiptErrors([{ fieldId: 'receipt-name', message: err }]);
      setReceiptErrorFocusKey((k) => k + 1);
      return;
    }
    setReceiptErrors([]);
    setReceiptDoneMsg(
      `Recebimento confirmado por ${receiptName.trim()}. Agora você pode abrir o novo turno mantendo os IDs das pendências.`,
    );
    if (!openerName.trim()) {
      setOpenerName(receiptName.trim());
    }
    onDirtyChange(false);
  };

  const handleSaveDraft = () => {
    onSaveDraft({
      templateId,
      area,
      startLocal,
      endLocal,
      openerName,
      savedAtIso: new Date().toISOString(),
    });
    setOpenErrors([]);
    setDraftSavedMsg('Rascunho salvo localmente neste dispositivo.');
    onDirtyChange(false);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setDraftSavedMsg(null);
    setOpenedShiftMsg(null);

    const errs: FieldErrorItem[] = [];
    if (!area.trim()) {
      errs.push({
        fieldId: 'open-area',
        message: 'Informe a área ou unidade do turno.',
      });
    }
    if (!startIso) {
      errs.push({
        fieldId: 'open-start',
        message: 'Informe uma data e hora de início válidas.',
      });
    }
    if (!endIso) {
      errs.push({
        fieldId: 'open-end',
        message: 'Informe uma data e hora de término válidas.',
      });
    } else if (
      startIso &&
      new Date(endIso).getTime() <= new Date(startIso).getTime()
    ) {
      errs.push({
        fieldId: 'open-end',
        message: 'O término do turno deve ser posterior ao horário de início.',
      });
    }
    if (!openerName.trim() || openerName.trim().length < 2) {
      errs.push({
        fieldId: 'open-operator',
        message: 'Informe o nome declarado de quem assume o turno antes de abrir.',
      });
    }

    if (errs.length > 0) {
      setOpenErrors(errs);
      setOpenErrorFocusKey((k) => k + 1);
      return;
    }

    const err = onOpenShift({
      templateId,
      area,
      startIso: startIso!,
      endIso: endIso!,
      operatorName: openerName.trim(),
    });

    if (err) {
      setOpenErrors([{ fieldId: 'open-operator', message: err }]);
      setOpenErrorFocusKey((k) => k + 1);
      return;
    }

    setOpenErrors([]);
    onDirtyChange(false);
    setOpenedShiftMsg(
      `Turno aberto localmente com ${carryOverPending.length} pendência(s) herdada(s) sem duplicação.`,
    );
  };

  return (
    <>
      <header className="sr-card p-4 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="sr-link inline-flex items-center gap-1.5 text-[12px] min-h-[44px] w-fit"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Voltar ao Turno atual</span>
          </button>
          <h1 className="font-headline text-[22px] sm:text-[24px] font-bold text-sr-text">
            Abertura de Novo Turno
          </h1>
          <p className="text-[14px] text-sr-muted leading-relaxed">
            Configure horário, fuso explícito e confira as pendências herdadas da passagem anterior antes de iniciar o diário.
          </p>
        </div>
        <span className="inline-flex items-center font-mono text-[12px] font-medium text-sr-muted">
          {getTimezoneDisplayLabel(timezone)}
        </span>
      </header>

      {/* Block opening if previous shift is still OPEN */}
      {activeShift && (
        <div
          role="alert"
          className="p-4 rounded-xl sr-badge-warning flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
            <p className="text-[13px] font-semibold leading-relaxed">
              Atenção: o {activeShift.code} ({activeShift.operatorName}) ainda está aberto. Revise e entregue o turno antes de abrir o próximo.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onGoToHandover(activeShift.id)}
            className="sr-btn-primary text-[13px] whitespace-nowrap"
          >
            Revisar e entregar
          </button>
        </div>
      )}

      {/* Independent receipt confirmation step if previous shift is AWAITING_RECEIPT */}
      {awaitingReceiptShift && awaitingHandover && (
        <form
          onSubmit={handleConfirmPendingReceipt}
          noValidate
          className="sr-card border-sr-warning-border p-4 sm:p-6 flex flex-col gap-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sr-warning">
              <UserCheck className="w-5 h-5 shrink-0" aria-hidden="true" />
              <h2 className="font-headline text-[18px] font-semibold text-sr-text">
                Passo prévio obrigatório: Confirmar recebimento do {awaitingReceiptShift.code}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onGoToHandover(awaitingReceiptShift.id)}
              className="sr-link text-[12px] min-h-[44px] inline-flex items-center"
            >
              Ver resumo completo ({awaitingHandover.id})
            </button>
          </div>
          <p className="text-[13px] text-sr-muted leading-relaxed">
            Entregue por{' '}
            <strong className="text-sr-text">{awaitingHandover.deliveredByName}</strong> em{' '}
            <span className="font-mono tabular-nums">
              {awaitingHandover.deliveredAtIso
                ? formatTimestamp(
                    awaitingHandover.deliveredAtIso,
                    awaitingHandover.timezone,
                    'full',
                  )
                : '—'}
            </span>
            . Confirme o recebimento com identidade declarada diferente de quem entregou para liberar a abertura do novo turno.
          </p>

          <ErrorSummary
            title="Corrija para confirmar o recebimento"
            errors={receiptErrors}
            focusKey={receiptErrorFocusKey}
          />

          <label className="sr-surface-subtle rounded-md flex items-start gap-2.5 cursor-pointer min-h-[44px] p-3">
            <input
              id="receipt-check"
              type="checkbox"
              aria-invalid={Boolean(getReceiptFieldError('receipt-check'))}
              aria-describedby={getReceiptFieldError('receipt-check') ? 'receipt-check-err' : undefined}
              checked={receiptChecked}
              onChange={(e) => {
                setReceiptChecked(e.target.checked);
                if (receiptErrors.length > 0) {
                  setReceiptErrors((prev) => prev.filter((x) => x.fieldId !== 'receipt-check'));
                }
              }}
              className="mt-1 w-4 h-4 shrink-0"
            />
            <span className="text-[13px] text-sr-text">
              Revisei as {awaitingHandover.occurrenceCount} ocorrência(s) e{' '}
              {awaitingHandover.transferredPendingIds.length} pendência(s) transferida(s) pelo {awaitingReceiptShift.code}.
            </span>
          </label>
          {getReceiptFieldError('receipt-check') && (
            <span id="receipt-check-err" className="text-[12px] font-semibold text-sr-danger">
              {getReceiptFieldError('receipt-check')}
            </span>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-semibold text-sr-text">
                Nome declarado de quem recebe
              </span>
              <input
                id="receipt-name"
                type="text"
                aria-invalid={Boolean(getReceiptFieldError('receipt-name'))}
                aria-describedby={getReceiptFieldError('receipt-name') ? 'receipt-name-err' : undefined}
                value={receiptName}
                onChange={(e) => {
                  setReceiptName(e.target.value);
                  if (receiptErrors.length > 0) {
                    setReceiptErrors((prev) => prev.filter((x) => x.fieldId !== 'receipt-name'));
                  }
                }}
                placeholder="Ex.: Carlos Eduardo"
                className="sr-input px-4 text-[14px]"
              />
              {getReceiptFieldError('receipt-name') && (
                <span id="receipt-name-err" className="text-[12px] font-semibold text-sr-danger">
                  {getReceiptFieldError('receipt-name')}
                </span>
              )}
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-semibold text-sr-text">
                Observações de recebimento (opcional)
              </span>
              <input
                type="text"
                value={receiptNotes}
                onChange={(e) => setReceiptNotes(e.target.value)}
                placeholder="Ex.: Recebido sem ressalvas"
                className="sr-input px-4 text-[14px]"
              />
            </label>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              className="sr-btn-primary text-[14px]"
            >
              <UserCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Confirmar recebimento declarado</span>
            </button>
          </div>
        </form>
      )}

      {receiptDoneMsg && (
        <div
          role="status"
          aria-live="polite"
          className="p-4 rounded-xl sr-badge-success flex items-center gap-2 text-[13px] font-semibold"
        >
          <CheckCircle2 className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span>{receiptDoneMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSubmit}
          noValidate
          className="lg:col-span-7 sr-card p-4 sm:p-6 flex flex-col gap-4"
        >
          <ErrorSummary errors={openErrors} focusKey={openErrorFocusKey} />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-semibold text-sr-text">
                Identificação do turno
              </span>
              <select
                value={templateId}
                onChange={(e) =>
                  handleTemplateChange(e.target.value as ShiftTemplateId)
                }
                className="sr-input px-3 text-[14px]"
              >
                {(['C', 'A', 'B'] as ShiftTemplateId[]).map((id) => (
                  <option key={id} value={id}>
                    {SHIFT_TEMPLATES[id].optionLabel}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-semibold text-sr-text">
                Área / Unidade
              </span>
              <input
                id="open-area"
                type="text"
                aria-invalid={Boolean(getOpenFieldError('open-area'))}
                aria-describedby={getOpenFieldError('open-area') ? 'open-area-err' : undefined}
                value={area}
                onChange={(e) => {
                  setArea(e.target.value);
                  onDirtyChange(true);
                  if (openErrors.length > 0) {
                    setOpenErrors((prev) => prev.filter((x) => x.fieldId !== 'open-area'));
                  }
                }}
                className="sr-input px-4 text-[14px]"
              />
              {getOpenFieldError('open-area') && (
                <span id="open-area-err" className="text-[12px] font-semibold text-sr-danger">
                  {getOpenFieldError('open-area')}
                </span>
              )}
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-semibold text-sr-text">
                Início previsto ({offsetLabel})
              </span>
              <input
                id="open-start"
                type="datetime-local"
                aria-invalid={Boolean(getOpenFieldError('open-start'))}
                aria-describedby={getOpenFieldError('open-start') ? 'open-start-err' : undefined}
                value={startLocal}
                onChange={(e) => {
                  setStartLocal(e.target.value);
                  onDirtyChange(true);
                  if (openErrors.length > 0) {
                    setOpenErrors((prev) => prev.filter((x) => x.fieldId !== 'open-start'));
                  }
                }}
                className="sr-input px-3 font-mono text-[13px]"
              />
              {getOpenFieldError('open-start') && (
                <span id="open-start-err" className="text-[12px] font-semibold text-sr-danger">
                  {getOpenFieldError('open-start')}
                </span>
              )}
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-semibold text-sr-text">
                Término previsto ({offsetLabel})
              </span>
              <input
                id="open-end"
                type="datetime-local"
                aria-invalid={Boolean(getOpenFieldError('open-end'))}
                aria-describedby={getOpenFieldError('open-end') ? 'open-end-err' : undefined}
                value={endLocal}
                onChange={(e) => {
                  setEndLocal(e.target.value);
                  onDirtyChange(true);
                  if (openErrors.length > 0) {
                    setOpenErrors((prev) => prev.filter((x) => x.fieldId !== 'open-end'));
                  }
                }}
                className="sr-input px-3 font-mono text-[13px]"
              />
              {getOpenFieldError('open-end') && (
                <span id="open-end-err" className="text-[12px] font-semibold text-sr-danger">
                  {getOpenFieldError('open-end')}
                </span>
              )}
            </label>
          </div>

          {crossesMidnight && (
            <div className="p-3 rounded-md sr-badge-info flex items-start gap-2">
              <Moon className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="text-[12px] leading-relaxed">
                <strong>Turno cruza meia-noite:</strong> registros após 00:00 serão datados automaticamente no dia seguinte ({endFullDate}) mantendo o mesmo turno.
              </span>
            </div>
          )}

          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-semibold text-sr-text">
              Responsável declarado pela abertura
            </span>
            <input
              id="open-operator"
              type="text"
              aria-invalid={Boolean(getOpenFieldError('open-operator'))}
              aria-describedby={getOpenFieldError('open-operator') ? 'open-operator-err' : undefined}
              value={openerName}
              onChange={(e) => {
                setOpenerName(e.target.value);
                onDirtyChange(true);
                if (openErrors.length > 0) {
                  setOpenErrors((prev) => prev.filter((x) => x.fieldId !== 'open-operator'));
                }
              }}
              placeholder="Ex.: Carlos Eduardo (Líder Turno C)"
              className="sr-input px-4 text-[14px]"
            />
            {getOpenFieldError('open-operator') && (
              <span id="open-operator-err" className="text-[12px] font-semibold text-sr-danger">
                {getOpenFieldError('open-operator')}
              </span>
            )}
            <span className="text-[12px] text-sr-muted">
              Nome declarado localmente; não simula autenticação em servidor.
            </span>
          </label>

          {draftSavedMsg && (
            <div
              role="status"
              aria-live="polite"
              className="p-3 rounded-md sr-badge-info text-[13px] font-semibold"
            >
              {draftSavedMsg}
            </div>
          )}

          {openedShiftMsg && (
            <div
              role="status"
              aria-live="polite"
              className="p-3 rounded-md sr-badge-success flex flex-wrap items-center justify-between gap-2 text-[13px] font-semibold"
            >
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{openedShiftMsg}</span>
              </span>
              <button type="button" onClick={onBack} className="underline">
                Ir para Turno atual
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-sr-border-subtle">
            <button
              type="button"
              onClick={handleSaveDraft}
              className="sr-btn-secondary text-[14px]"
            >
              Salvar rascunho local
            </button>
            <button
              type="submit"
              disabled={Boolean(activeShift || awaitingReceiptShift)}
              className="sr-btn-primary text-[14px]"
            >
              <Play className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Abrir turno agora</span>
            </button>
          </div>
        </form>

        {/* Carry-over preview */}
        <aside className="lg:col-span-5 sr-card p-4 sm:p-6 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-headline text-[20px] font-semibold text-sr-text">
              Continuidade garantida ({carryOverPending.length})
            </h2>
            <span className="text-[12px] font-semibold text-sr-warning">
              Sem duplicação
            </span>
          </div>
          <p className="text-[12px] leading-relaxed text-sr-muted">
            As pendências abertas da passagem anterior serão vinculadas a este novo turno mantendo ID e histórico originais:
          </p>
          <div className="flex flex-col gap-2">
            {carryOverPending.length === 0 ? (
              <p className="text-[13px] text-sr-muted">
                Nenhuma pendência aberta pendente de herança.
              </p>
            ) : (
              carryOverPending.map((item) => (
                <div
                  key={item.id}
                  className="p-3 rounded-md sr-surface-subtle flex flex-col gap-1"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[12px] text-sr-link font-semibold">
                      {item.id} ·{' '}
                      {item.transferredFromCode
                        ? `${item.transferredFromCode} → ${SHIFT_TEMPLATES[templateId].code}`
                        : item.originShiftCode}
                    </span>
                    <ImpactBadge impact={item.impact} compact />
                  </div>
                  <span className="text-[15px] font-semibold text-sr-text">
                    {item.title}
                  </span>
                </div>
              ))
            )}
          </div>
        </aside>
      </div>

      <ConfirmModal
        open={confirmReceiptOpen}
        title={
          awaitingReceiptShift
            ? `Confirmar recebimento do ${awaitingReceiptShift.code}?`
            : 'Confirmar recebimento?'
        }
        description={
          awaitingReceiptShift && awaitingHandover
            ? `Você declara como "${receiptName.trim()}" que revisou as ${awaitingHandover.occurrenceCount} ocorrência(s) e ${awaitingHandover.transferredPendingIds.length} pendência(s) transferida(s) pelo ${awaitingReceiptShift.code}.`
            : ''
        }
        confirmLabel="Confirmar recebimento"
        cancelLabel="Cancelar"
        onCancel={() => setConfirmReceiptOpen(false)}
        onConfirm={executeConfirmPendingReceipt}
      />

      <SafetyFooter
        timezone={timezone}
        language={language}
        rightLabelOverride="Dados fictícios rotulados · Local-first"
      />
    </>
  );
}
