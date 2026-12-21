import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  ArrowLeft,
  Camera,
  CameraOff,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Link2,
  MapPin,
  Trash2,
  Upload,
  ZoomIn,
} from 'lucide-react';
import { ErrorSummary, type FieldErrorItem } from '../../components/ErrorSummary.tsx';
import { EvidenceImage } from '../../components/field/EvidenceImage.tsx';
import { EvidenceZoomModal } from '../../components/field/EvidenceZoomModal.tsx';
import { getRovingIndex } from '../../lib/field/a11y.ts';
import {
  formatDateTimePtBR,
  readImageDimensions,
  sha256Hex,
  validateImageFile,
} from '../../lib/field/crypto.ts';
import { putBlob } from '../../lib/field/db.ts';
import { MVP_TEMPLATES } from '../../lib/field/templates.ts';
import type {
  FieldEvidenceItem,
  FieldEvidenceRole,
  FieldRecord,
  FieldTimestampOrigin,
  LanguageId,
  Occurrence,
  PendingItem,
  Shift,
} from '../../types/shift.ts';

type CaptureStep = 'context' | 'notes';
type QaFieldState = 'normal' | 'permission-denied' | 'image-error';

const IS_DEV_QA = import.meta.env.DEV;

const STEPS: { key: CaptureStep; num: number; label: string; labelEn: string }[] = [
  { key: 'context', num: 1, label: 'Contexto e Ocorrência', labelEn: 'Context & Occurrence' },
  { key: 'notes', num: 2, label: 'Observações e Evidências', labelEn: 'Observations & Evidence' },
];

interface FieldCaptureViewProps {
  initialDraft: FieldRecord;
  locale: LanguageId;
  shifts: Shift[];
  occurrences: Occurrence[];
  pendingItems: PendingItem[];
  onBack: () => void;
  onSaveDraft: (draft: FieldRecord) => Promise<FieldRecord>;
  onCompleteCapture: (record: FieldRecord) => Promise<FieldRecord>;
  onDirtyChange?: (dirty: boolean) => void;
}

export function FieldCaptureView({
  initialDraft,
  locale,
  shifts,
  occurrences,
  pendingItems,
  onBack,
  onSaveDraft,
  onCompleteCapture,
  onDirtyChange,
}: FieldCaptureViewProps) {
  const [step, setStep] = useState<CaptureStep>('context');
  const [draft, setDraft] = useState<FieldRecord>(initialDraft);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [geoMessage, setGeoMessage] = useState<string | null>(null);
  const [geoLoading, setGeoLoading] = useState(false);
  const [geoPermissionDenied, setGeoPermissionDenied] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [qaState, setQaState] = useState<QaFieldState>('normal');
  const [submittedAttempt, setSubmittedAttempt] = useState(false);
  const [formErrors, setFormErrors] = useState<FieldErrorItem[]>([]);
  const [errorFocusKey, setErrorFocusKey] = useState(0);
  const [zoomEvidence, setZoomEvidence] = useState<FieldEvidenceItem | null>(null);
  const [contextDetailsOpen, setContextDetailsOpen] = useState<boolean>(() =>
    Boolean(
      initialDraft.sourceOccurrenceId ||
        initialDraft.linkedPendingId ||
        initialDraft.geoLocation?.consentGranted,
    ),
  );
  const [notesDetailsOpen, setNotesDetailsOpen] = useState<boolean>(() =>
    Boolean(initialDraft.recommendations.trim()),
  );

  const dirtyRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const stepTabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const draftRef = useRef(draft);
  draftRef.current = draft;

  useEffect(() => {
    setDraft(initialDraft);
    dirtyRef.current = false;
    onDirtyChange?.(false);
    setSubmittedAttempt(false);
    setFormErrors([]);
    setToast(null);
    setStep('context');
    setContextDetailsOpen(
      Boolean(
        initialDraft.sourceOccurrenceId ||
          initialDraft.linkedPendingId ||
          initialDraft.geoLocation?.consentGranted,
      ),
    );
    setNotesDetailsOpen(Boolean(initialDraft.recommendations.trim()));
  }, [initialDraft.id]);

  // Autosave offline draft every 5s when modified
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (dirtyRef.current) {
        onSaveDraft(draftRef.current).catch(() => {});
        dirtyRef.current = false;
      }
    }, 5000);
    return () => window.clearInterval(timer);
  }, [onSaveDraft]);

  const validateDraft = (rec: FieldRecord): FieldErrorItem[] => {
    const errs: FieldErrorItem[] = [];
    if (!rec.equipment.trim()) {
      errs.push({ fieldId: 'capture-equipment', message: 'Informe o equipamento ou local.' });
    }
    if (!rec.responsibleName.trim()) {
      errs.push({
        fieldId: 'capture-responsible',
        message: 'Informe o técnico ou operador responsável.',
      });
    }
    if (!rec.observations.trim()) {
      errs.push({
        fieldId: 'capture-observations',
        message: 'Descreva as observações essenciais antes de gerar o A4.',
      });
    }
    return errs;
  };

  const getFieldError = (fieldId: string) =>
    submittedAttempt ? formErrors.find((e) => e.fieldId === fieldId)?.message : undefined;

  const updateField = <K extends keyof FieldRecord>(key: K, value: FieldRecord[K]) => {
    dirtyRef.current = true;
    onDirtyChange?.(true);
    setDraft((prev) => {
      const next = {
        ...prev,
        [key]: value,
        title:
          key === 'equipment' && typeof value === 'string' && prev.title === prev.equipment
            ? value
            : prev.title,
      };
      if (submittedAttempt) {
        setFormErrors(validateDraft(next));
      }
      return next;
    });
  };

  const handleConsentGeoToggle = (checked: boolean) => {
    setGeoPermissionDenied(false);
    if (!checked) {
      updateField('geoLocation', undefined);
      setGeoMessage(null);
      return;
    }

    if (IS_DEV_QA && qaState === 'permission-denied') {
      setGeoPermissionDenied(true);
      setGeoMessage(
        'Permissão de localização negada. Você pode informar o local manualmente sem usar GPS.',
      );
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoMessage('Geolocalização não disponível neste dispositivo.');
      return;
    }

    setGeoLoading(true);
    setGeoMessage(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGeoLoading(false);
        updateField('geoLocation', {
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracyMeters: Math.round(pos.coords.accuracy),
          capturedAt: new Date().toISOString(),
          consentGranted: true,
        });
        setGeoMessage(
          `Coordenada registrada pontualmente (${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}).`,
        );
      },
      (err) => {
        setGeoLoading(false);
        const denied = err?.code === 1;
        setGeoPermissionDenied(denied);
        setGeoMessage(
          denied
            ? 'Permissão de localização negada pelo navegador. O registro continua normalmente com local manual.'
            : 'Não foi possível obter a coordenada agora. Preencha o local manualmente.',
        );
      },
      { enableHighAccuracy: false, timeout: 6000 },
    );
  };

  const handleFilesSelected = async (
    e: ChangeEvent<HTMLInputElement>,
    origin: FieldTimestampOrigin,
  ) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setUploadError(null);
    const added: FieldEvidenceItem[] = [];

    for (const file of Array.from(files)) {
      const validation = validateImageFile(file);
      if (!validation.ok) {
        setUploadError(validation.error || 'Arquivo inválido.');
        continue;
      }

      try {
        const hash = await sha256Hex(file);
        const dims = await readImageDimensions(file).catch(() => ({
          width: 1280,
          height: 960,
        }));
        const blobId = `blob-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

        await putBlob({
          id: blobId,
          blob: file,
          mimeType: file.type,
          sizeBytes: file.size,
          sha256: hash,
          originalFileName: file.name,
          createdAt: new Date().toISOString(),
        });

        const currentA4Count =
          draftRef.current.evidences.filter((ev) => ev.includeInA4).length +
          added.filter((ev) => ev.includeInA4).length;

        const role: FieldEvidenceRole =
          currentA4Count === 0 ? 'before' : currentA4Count === 1 ? 'after' : 'annex';

        added.push({
          id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          recordId: draftRef.current.id,
          blobId,
          originalFileName: file.name,
          mimeType: file.type,
          sizeBytes: file.size,
          width: dims.width,
          height: dims.height,
          role,
          caption: file.name.replace(/\.[^.]+$/, ''),
          capturedAt: new Date().toISOString(),
          timestampOrigin: origin,
          includeInA4: currentA4Count < 2,
          sha256: hash,
          createdAt: new Date().toISOString(),
        });
      } catch (err) {
        setUploadError(
          `Não foi possível salvar "${file.name}" no IndexedDB: ${
            err instanceof Error ? err.message : 'erro inesperado'
          }`,
        );
      }
    }

    e.target.value = '';
    if (added.length > 0) {
      dirtyRef.current = true;
      onDirtyChange?.(true);
      setDraft((prev) => ({
        ...prev,
        evidences: [...prev.evidences, ...added],
      }));
      setToast(`${added.length} evidência(s) adicionada(s) com original preservado.`);
    }
  };

  const handleSaveDraftClick = async () => {
    setSaving(true);
    try {
      const saved = await onSaveDraft({
        ...draft,
        title: draft.title.trim() || draft.equipment.trim() || 'Registro de Campo',
        status: 'draft',
      });
      setDraft(saved);
      dirtyRef.current = false;
      onDirtyChange?.(false);
      setToast('Rascunho salvo localmente no IndexedDB.');
    } catch (err) {
      setToast(
        `Erro ao salvar rascunho: ${err instanceof Error ? err.message : 'armazenamento indisponível'}.`,
      );
    } finally {
      setSaving(false);
    }
  };

  const handleReviewA4Click = async () => {
    setSubmittedAttempt(true);
    const errs = validateDraft(draft);
    setFormErrors(errs);
    if (errs.length > 0) {
      const hasContextError = errs.some(
        (x) => x.fieldId === 'capture-equipment' || x.fieldId === 'capture-responsible',
      );
      setStep(hasContextError ? 'context' : 'notes');
      setErrorFocusKey((k) => k + 1);
      return;
    }

    setSaving(true);
    try {
      await onCompleteCapture({
        ...draft,
        title: draft.title.trim() || draft.equipment.trim(),
        equipment: draft.equipment.trim(),
        locationLabel: draft.locationLabel.trim() || 'Não especificado',
        responsibleName: draft.responsibleName.trim(),
        status: 'a4-ok',
      });
      dirtyRef.current = false;
      onDirtyChange?.(false);
    } catch (err) {
      setToast(
        `Erro ao salvar registro: ${err instanceof Error ? err.message : 'armazenamento indisponível'}.`,
      );
    } finally {
      setSaving(false);
    }
  };

  const currentStepIdx = STEPS.findIndex((s) => s.key === step);
  const completenessChecks = [
    {
      key: 'context',
      stepKey: 'context' as CaptureStep,
      label: 'Equipamento e responsável informados',
      done: Boolean(draft.equipment.trim() && draft.responsibleName.trim()),
    },
    {
      key: 'notes',
      stepKey: 'notes' as CaptureStep,
      label: 'Observações essenciais preenchidas',
      done: Boolean(draft.observations.trim()),
    },
    {
      key: 'evidence',
      stepKey: 'notes' as CaptureStep,
      label: `Evidências anexadas (${draft.evidences.length})`,
      done: draft.evidences.length > 0,
    },
  ];
  const doneCheckCount = completenessChecks.filter((c) => c.done).length;

  return (
    <div className="flex flex-col gap-4 max-w-3xl w-full mx-auto">
      <header className="sr-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="sr-btn-secondary px-3 text-[13px] shrink-0"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{locale === 'en' ? 'Back' : 'Voltar'}</span>
          </button>
          <div className="flex flex-col min-w-0">
            <h1 className="font-headline text-[19px] sm:text-[21px] font-bold text-sr-text truncate">
              {locale === 'en' ? 'Field Capture' : 'Captura em Campo'}
            </h1>
            <span className="font-mono text-[12px] text-sr-muted truncate">
              {draft.id}
              {draft.shiftCode ? ` · ${draft.shiftCode}` : ''}
              {draft.sourceOccurrenceId ? ` · Origem: ${draft.sourceOccurrenceId}` : ''}
            </span>
          </div>
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={handleSaveDraftClick}
          className="sr-btn-secondary text-[13px]"
        >
          {saving ? 'Salvando...' : locale === 'en' ? 'Save draft' : 'Salvar rascunho'}
        </button>
      </header>

      {/* Streamlined 2-Step Roving Tablist */}
      <nav
        role="tablist"
        aria-label="Etapas da captura em campo"
        className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2"
      >
        {STEPS.map((s, idx) => {
          const active = step === s.key;
          return (
            <button
              key={s.key}
              ref={(el) => {
                stepTabRefs.current[idx] = el;
              }}
              id={`capture-tab-${s.key}`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={`capture-panel-${s.key}`}
              tabIndex={active ? 0 : -1}
              onClick={() => setStep(s.key)}
              onKeyDown={(e) => {
                const nextIdx = getRovingIndex(e.key, idx, STEPS.length, 'horizontal');
                if (nextIdx === null) return;
                e.preventDefault();
                setStep(STEPS[nextIdx].key);
                stepTabRefs.current[nextIdx]?.focus();
              }}
              className={`${active ? 'sr-tab-active' : 'sr-tab'} text-left justify-start px-3 py-2 text-[13px]`}
            >
              <span className="truncate">
                {s.num}. {locale === 'en' ? s.labelEn : s.label}
              </span>
            </button>
          );
        })}
      </nav>

      <ErrorSummary errors={formErrors} focusKey={errorFocusKey} />

      {/* Step 1: Context & Essential Identification (+ optional links/GPS in disclosure) */}
      {step === 'context' && (
        <section
          id="capture-panel-context"
          role="tabpanel"
          aria-labelledby="capture-tab-context"
          className="sr-card p-4 sm:p-5 flex flex-col gap-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-headline text-[17px] font-semibold text-sr-text">
              1. Contexto e Ocorrência
            </h2>
            <select
              aria-label="Modelo A4"
              value={draft.templateId}
              onChange={(e) => updateField('templateId', e.target.value)}
              className="sr-input px-3 text-[13px]"
            >
              {MVP_TEMPLATES.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {tpl.title}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-semibold text-sr-text">
                Equipamento / Ativo *
              </span>
              <input
                id="capture-equipment"
                type="text"
                value={draft.equipment}
                aria-invalid={Boolean(getFieldError('capture-equipment'))}
                aria-describedby={
                  getFieldError('capture-equipment') ? 'err-capture-equipment' : undefined
                }
                onChange={(e) => updateField('equipment', e.target.value)}
                placeholder="Ex.: Motor Trifásico Bomba B-02"
                className="sr-input px-3 text-[14px]"
              />
              {getFieldError('capture-equipment') && (
                <span id="err-capture-equipment" className="text-[12px] font-semibold text-sr-danger">
                  {getFieldError('capture-equipment')}
                </span>
              )}
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-semibold text-sr-text">
                Local / Área
              </span>
              <input
                type="text"
                value={draft.locationLabel}
                onChange={(e) => updateField('locationLabel', e.target.value)}
                placeholder="Ex.: Casa de Bombas / Linha 02"
                className="sr-input px-3 text-[14px]"
              />
            </label>
          </div>

          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-semibold text-sr-text">
              Responsável declarado *
            </span>
            <input
              id="capture-responsible"
              type="text"
              value={draft.responsibleName}
              aria-invalid={Boolean(getFieldError('capture-responsible'))}
              aria-describedby={
                getFieldError('capture-responsible') ? 'err-capture-responsible' : undefined
              }
              onChange={(e) => updateField('responsibleName', e.target.value)}
              placeholder="Nome do técnico ou operador"
              className="sr-input px-3 text-[14px]"
            />
            {getFieldError('capture-responsible') && (
              <span id="err-capture-responsible" className="text-[12px] font-semibold text-sr-danger">
                {getFieldError('capture-responsible')}
              </span>
            )}
          </label>

          {/* Progressive Disclosure for Optional Metadata, Relations & GPS Consent */}
          <details
            open={contextDetailsOpen}
            onToggle={(e) => setContextDetailsOpen(e.currentTarget.open)}
            className="rounded-lg border border-sr-border p-3 sr-surface-subtle"
          >
            <summary className="cursor-pointer min-h-[44px] flex items-center text-[13px] font-semibold text-sr-text">
              Detalhes opcionais, vínculos (Turno/Ocorrência/Pendência) e localização GPS
            </summary>

            <div className="pt-3 mt-2 border-t border-sr-border-subtle flex flex-col gap-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-semibold text-sr-text">
                    Tag do equipamento (opcional)
                  </span>
                  <input
                    type="text"
                    value={draft.equipmentTag ?? ''}
                    onChange={(e) => updateField('equipmentTag', e.target.value || undefined)}
                    placeholder="Ex.: BOMBA-B02"
                    className="sr-input px-3 font-mono text-[13px]"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-semibold text-sr-text">
                    Título do relatório A4
                  </span>
                  <input
                    type="text"
                    value={draft.title}
                    onChange={(e) => updateField('title', e.target.value)}
                    placeholder="Resumo curto para A4"
                    className="sr-input px-3 text-[14px]"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-semibold text-sr-text">
                    Função / Equipe
                  </span>
                  <input
                    type="text"
                    value={draft.responsibleRole}
                    onChange={(e) => updateField('responsibleRole', e.target.value)}
                    placeholder="Ex.: Manutenção Mecânica"
                    className="sr-input px-3 text-[14px]"
                  />
                </label>
              </div>

              <div className="flex flex-col gap-2 pt-2 border-t border-sr-border-subtle">
                <div className="flex items-center gap-1.5 text-[12px] font-semibold text-sr-text">
                  <Link2 className="w-4 h-4 text-sr-link shrink-0" aria-hidden="true" />
                  <span>Vínculos opcionais com Turno, Ocorrência e Pendência (sem duplicação)</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] font-semibold text-sr-muted">Turno</span>
                    <select
                      value={draft.shiftId ?? ''}
                      onChange={(e) => {
                        const id = e.target.value || null;
                        const match = shifts.find((s) => s.id === id);
                        setDraft((prev) => ({
                          ...prev,
                          shiftId: id,
                          shiftCode: match?.code ?? null,
                        }));
                        dirtyRef.current = true;
                        onDirtyChange?.(true);
                      }}
                      className="sr-input px-2.5 text-[12px]"
                    >
                      <option value="">Sem vínculo de turno</option>
                      {shifts.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.id} · {s.code} ({s.operatorName})
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] font-semibold text-sr-muted">Ocorrência de origem</span>
                    <select
                      value={draft.sourceOccurrenceId ?? ''}
                      onChange={(e) =>
                        updateField('sourceOccurrenceId', e.target.value || null)
                      }
                      className="sr-input px-2.5 text-[12px]"
                    >
                      <option value="">Nenhuma</option>
                      {occurrences.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.id} — {o.title.slice(0, 38)}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] font-semibold text-sr-muted">Pendência vinculada</span>
                    <select
                      value={draft.linkedPendingId ?? ''}
                      onChange={(e) => updateField('linkedPendingId', e.target.value || null)}
                      className="sr-input px-2.5 text-[12px]"
                    >
                      <option value="">Nenhuma</option>
                      {pendingItems.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.id} — {p.title.slice(0, 38)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-sr-border-subtle">
                <div className="flex flex-col gap-1">
                  <span className="text-[12px] font-semibold text-sr-text">
                    Data e hora (origem explícita)
                  </span>
                  <div className="flex items-center justify-between gap-2 p-2 rounded-md border border-sr-border-subtle bg-sr-surface">
                    <span className="font-mono text-[12px] tabular-nums text-sr-text">
                      {formatDateTimePtBR(draft.occurredAt)}
                    </span>
                    <select
                      aria-label="Origem da data e hora"
                      value={draft.timestampOrigin}
                      onChange={(e) =>
                        updateField('timestampOrigin', e.target.value as FieldTimestampOrigin)
                      }
                      className="sr-input px-2.5 text-[12px]"
                    >
                      <option value="device">Capturado pelo dispositivo</option>
                      <option value="manual">Informado manualmente</option>
                      <option value="exif">Capturado (EXIF)</option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-col gap-1">
                  <label className="flex items-center justify-between gap-2 min-h-[44px] cursor-pointer">
                    <span className="text-[13px] font-medium text-sr-text">
                      Registrar localização apenas neste envio
                    </span>
                    <input
                      type="checkbox"
                      checked={Boolean(draft.geoLocation?.consentGranted)}
                      onChange={(e) => handleConsentGeoToggle(e.target.checked)}
                      className="w-5 h-5"
                    />
                  </label>
                  <span className="text-[12px] text-sr-muted">
                    Opcional · Somente mediante ação explícita; nunca bloqueia local manual.
                  </span>
                  {geoLoading && (
                    <span role="status" aria-live="polite" className="text-[12px] text-sr-link">
                      Obtendo coordenada pontual...
                    </span>
                  )}
                  {geoMessage && (
                    <span
                      role={geoPermissionDenied ? 'alert' : 'status'}
                      aria-live={geoPermissionDenied ? 'assertive' : 'polite'}
                      className={`text-[12px] flex items-start gap-1 ${
                        geoPermissionDenied ? 'text-sr-danger font-semibold' : 'text-sr-muted'
                      }`}
                    >
                      <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{geoMessage}</span>
                    </span>
                  )}
                </div>
              </div>
            </div>
          </details>
        </section>
      )}

      {/* Step 2: Observations, Actions & Photos (+ optional recommendations/checklist disclosure) */}
      {step === 'notes' && (
        <section
          id="capture-panel-notes"
          role="tabpanel"
          aria-labelledby="capture-tab-notes"
          className="sr-card p-4 sm:p-5 flex flex-col gap-4"
        >
          <h2 className="font-headline text-[17px] font-semibold text-sr-text">
            2. Observações e Evidências
          </h2>

          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-semibold text-sr-text">
              Observações essenciais *
            </span>
            <textarea
              id="capture-observations"
              rows={4}
              value={draft.observations}
              aria-invalid={Boolean(getFieldError('capture-observations'))}
              aria-describedby={
                getFieldError('capture-observations') ? 'err-capture-observations' : undefined
              }
              onChange={(e) => updateField('observations', e.target.value)}
              placeholder="Descreva condições encontradas, medições ou anomalias observadas..."
              className="sr-input p-3 text-[14px]"
            />
            {getFieldError('capture-observations') && (
              <span id="err-capture-observations" className="text-[12px] font-semibold text-sr-danger">
                {getFieldError('capture-observations')}
              </span>
            )}
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-semibold text-sr-text">
              Ações executadas
            </span>
            <textarea
              rows={3}
              value={draft.actionsExecuted}
              onChange={(e) => updateField('actionsExecuted', e.target.value)}
              placeholder="Serviços ou ajustes executados..."
              className="sr-input p-3 text-[14px]"
            />
          </label>

          {/* Integrated Photo Capture & Before/After Classification */}
          <div className="pt-3 border-t border-sr-border-subtle flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[14px] font-semibold text-sr-text">
                Evidências antes/depois ({draft.evidences.length})
              </span>
              <span className="text-[12px] font-semibold text-sr-success">
                Original preservado no IndexedDB
              </span>
            </div>

            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => void handleFilesSelected(e, 'device')}
              className="hidden"
            />
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              onChange={(e) => void handleFilesSelected(e, 'manual')}
              className="hidden"
            />

            <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  if (IS_DEV_QA && qaState === 'permission-denied') return;
                  cameraInputRef.current?.click();
                }}
                className="sr-btn-secondary text-[13px]"
              >
                <Camera className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Câmera</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="sr-btn-secondary text-[13px]"
              >
                <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Escolher arquivo</span>
              </button>
            </div>

            {(geoPermissionDenied || (IS_DEV_QA && qaState === 'permission-denied')) && (
              <div role="alert" className="p-3 rounded-lg sr-badge-danger flex flex-col gap-1 text-[12px]">
                <div className="flex items-center gap-1.5 font-semibold">
                  <CameraOff className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Permissão negada</span>
                </div>
                <p>
                  O acesso à câmera ou localização foi bloqueado. Use &ldquo;Escolher arquivo&rdquo; acima para anexar fotos da galeria.
                </p>
              </div>
            )}

            {((IS_DEV_QA && qaState === 'image-error') || Boolean(uploadError)) && (
              <div role="alert" className="p-3 rounded-lg sr-badge-danger flex flex-col gap-0.5 text-[12px]">
                <strong className="font-semibold">
                  {uploadError ? 'Arquivo inválido' : 'Erro ao carregar miniatura'}
                </strong>
                <span>
                  {uploadError ||
                    'Não foi possível gerar a cópia de visualização. O arquivo original permanece salvo; tente importar novamente.'}
                </span>
              </div>
            )}

            {IS_DEV_QA && (
              <details className="text-[12px] text-sr-muted">
                <summary className="cursor-pointer min-h-[44px] inline-flex items-center font-semibold">
                  Testar estados de erro de campo (QA)
                </summary>
                <div className="pt-2">
                  <select
                    aria-label="Simular estado de campo"
                    value={qaState}
                    onChange={(e) => setQaState(e.target.value as QaFieldState)}
                    className="sr-input w-full px-3 text-[12px]"
                  >
                    <option value="normal">Normal (padrão)</option>
                    <option value="permission-denied">Permissão de câmera/GPS negada</option>
                    <option value="image-error">Erro ao carregar imagem</option>
                  </select>
                </div>
              </details>
            )}

            {draft.evidences.length === 0 ? (
              <p className="text-[13px] text-sr-muted p-4 rounded-md border border-dashed border-sr-border text-center">
                Nenhuma foto anexada ainda. Até 2 fotos marcadas entram no relatório principal A4; demais seguem para o ZIP.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {draft.evidences.map((ev, idx) => (
                  <article
                    key={ev.id}
                    className="rounded-lg border border-sr-border overflow-hidden bg-sr-surface-subtle flex flex-col"
                  >
                    <div className="flex items-center justify-between px-3 py-1.5 border-b border-sr-border gap-2">
                      <select
                        aria-label={`Classificação da foto ${idx + 1}`}
                        value={ev.role}
                        onChange={(e) => {
                          const role = e.target.value as FieldEvidenceRole;
                          dirtyRef.current = true;
                          onDirtyChange?.(true);
                          setDraft((prev) => ({
                            ...prev,
                            evidences: prev.evidences.map((item) =>
                              item.id === ev.id ? { ...item, role } : item,
                            ),
                          }));
                        }}
                        className="sr-input px-2 text-[12px] font-semibold"
                      >
                        <option value="before">Antes</option>
                        <option value="after">Depois</option>
                        <option value="annex">Anexo</option>
                      </select>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          aria-label={`Ampliar foto ${idx + 1}`}
                          onClick={() => setZoomEvidence(ev)}
                          className="sr-btn-secondary min-w-[44px] min-h-[44px] px-2"
                        >
                          <ZoomIn className="w-4 h-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Remover foto ${idx + 1}`}
                          onClick={() => {
                            dirtyRef.current = true;
                            onDirtyChange?.(true);
                            setDraft((prev) => ({
                              ...prev,
                              evidences: prev.evidences.filter((x) => x.id !== ev.id),
                            }));
                          }}
                          className="sr-btn-danger-outline min-w-[44px] min-h-[44px] px-2"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    <EvidenceImage
                      evidence={ev}
                      alt={ev.caption || ev.originalFileName}
                      className="w-full h-40 object-cover"
                      forceError={IS_DEV_QA && qaState === 'image-error' && idx === 0}
                    />

                    <div className="p-2 flex flex-col gap-1.5">
                      <input
                        type="text"
                        value={ev.caption}
                        placeholder="Legenda da evidência..."
                        aria-label={`Legenda foto ${idx + 1}`}
                        onChange={(e) => {
                          const caption = e.target.value;
                          dirtyRef.current = true;
                          onDirtyChange?.(true);
                          setDraft((prev) => ({
                            ...prev,
                            evidences: prev.evidences.map((item) =>
                              item.id === ev.id ? { ...item, caption } : item,
                            ),
                          }));
                        }}
                        className="sr-input w-full px-2.5 text-[13px]"
                      />
                      <span className="font-mono text-[11px] text-sr-muted">
                        {ev.includeInA4 ? 'Incluída na folha A4' : 'Anexo no pacote ZIP'}
                      </span>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>

          {/* Optional Recommendations & Checklist Disclosure */}
          <details
            open={notesDetailsOpen}
            onToggle={(e) => setNotesDetailsOpen(e.currentTarget.open)}
            className="rounded-lg border border-sr-border p-3 sr-surface-subtle"
          >
            <summary className="cursor-pointer min-h-[44px] flex items-center text-[13px] font-semibold text-sr-text">
              Recomendações e verificação antes da prévia A4 ({doneCheckCount}/{completenessChecks.length})
            </summary>

            <div className="pt-3 mt-2 border-t border-sr-border-subtle flex flex-col gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-semibold text-sr-text">
                  Recomendações
                </span>
                <textarea
                  rows={2}
                  value={draft.recommendations}
                  onChange={(e) => updateField('recommendations', e.target.value)}
                  placeholder="Próximos passos ou janela de acompanhamento..."
                  className="sr-input p-3 text-[14px]"
                />
              </label>

              <div className="flex flex-col gap-1 rounded-md border border-sr-border-subtle bg-sr-surface p-2.5">
                {completenessChecks.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setStep(item.stepKey)}
                    className="flex items-center justify-between gap-2 min-h-[44px] px-2 rounded-md text-left text-[13px] hover:bg-sr-secondary-hover"
                  >
                    <span className="inline-flex items-center gap-2">
                      <CheckCircle2
                        className={`w-4 h-4 shrink-0 ${
                          item.done ? 'text-sr-success' : 'text-sr-muted opacity-50'
                        }`}
                        aria-hidden="true"
                      />
                      <span className="text-sr-text">{item.label}</span>
                    </span>
                    <span className="text-[12px] font-semibold text-sr-link shrink-0">
                      {item.done ? 'OK' : 'Abrir'}
                    </span>
                  </button>
                ))}
              </div>

              <div className="flex flex-col gap-1 pt-2 border-t border-sr-border-subtle">
                <span className="text-[12px] font-semibold text-sr-muted">
                  Itens de verificação
                </span>
                {draft.checklist.map((item) => (
                  <label
                    key={item.id}
                    className="flex items-center gap-2.5 min-h-[44px] cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={item.checked}
                      onChange={() => {
                        dirtyRef.current = true;
                        onDirtyChange?.(true);
                        setDraft((prev) => ({
                          ...prev,
                          checklist: prev.checklist.map((c) =>
                            c.id === item.id ? { ...c, checked: !c.checked } : c,
                          ),
                        }));
                      }}
                      className="w-5 h-5"
                    />
                    <span className="text-[14px] text-sr-text">{item.label}</span>
                  </label>
                ))}
              </div>
            </div>
          </details>
        </section>
      )}

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="p-3 rounded-lg sr-badge-success text-[13px] font-semibold"
        >
          {toast}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={currentStepIdx === 0}
            onClick={() => setStep(STEPS[Math.max(0, currentStepIdx - 1)].key)}
            className="sr-btn-secondary px-3 text-[13px]"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            <span>Anterior</span>
          </button>
          <button
            type="button"
            disabled={currentStepIdx === STEPS.length - 1}
            onClick={() => setStep(STEPS[Math.min(STEPS.length - 1, currentStepIdx + 1)].key)}
            className="sr-btn-secondary px-3 text-[13px]"
          >
            <span>Próxima</span>
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={() => void handleReviewA4Click()}
          className="sr-btn-primary text-[14px] flex-1 sm:flex-initial"
        >
          {locale === 'en' ? 'Review A4' : 'Revisar A4'}
        </button>
      </div>

      <EvidenceZoomModal evidence={zoomEvidence} onClose={() => setZoomEvidence(null)} />
    </div>
  );
}
