import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  CheckCircle2,
  Eye,
  FileArchive,
  FilePlus2,
  FileText,
  Maximize2,
  Pencil,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { EvidenceImage } from '../../components/field/EvidenceImage.tsx';
import { getRovingIndex, useIsCompactViewport } from '../../lib/field/a11y.ts';
import {
  A4_GEOMETRY,
  computeA4Layout,
  deriveRecordStatus,
  formatRemainingPercent,
  moveExcessToAnnex,
} from '../../lib/field/a4.ts';
import { computeRecordPackageHash, shortHash } from '../../lib/field/crypto.ts';
import {
  generateOnePagePdfBlob,
  generateRecordZipBlob,
  triggerDownload,
} from '../../lib/field/export.ts';
import type { FieldRecord, LanguageId } from '../../types/shift.ts';

const MM_TO_PX = 96 / 25.4;
const A4_WIDTH_PX = A4_GEOMETRY.PAGE_WIDTH_MM * MM_TO_PX;
const A4_HEIGHT_PX = A4_GEOMETRY.PAGE_HEIGHT_MM * MM_TO_PX;
const IS_DEV_QA = import.meta.env.DEV;

interface FieldEditorViewProps {
  record: FieldRecord;
  locale: LanguageId;
  canCreatePending: boolean;
  onBack: () => void;
  onSaveRecord: (record: FieldRecord) => Promise<FieldRecord>;
  onCreateOrOpenPending: (record: FieldRecord) => void;
}

export function FieldEditorView({
  record,
  locale,
  canCreatePending,
  onBack,
  onSaveRecord,
  onCreateOrOpenPending,
}: FieldEditorViewProps) {
  const previewContainerRef = useRef<HTMLDivElement>(null);
  const mobileTabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const isCompact = useIsCompactViewport(1023);

  const [draft, setDraft] = useState<FieldRecord>(record);
  const [history, setHistory] = useState<FieldRecord[]>([]);
  const [mobileTab, setMobileTab] = useState<'edit' | 'preview'>('edit');
  const [simulateOverflow, setSimulateOverflow] = useState(false);
  const [fitScale, setFitScale] = useState(0.75);
  const [zoomMode, setZoomMode] = useState<'fit' | number>('fit');
  const [exporting, setExporting] = useState<'PDF' | 'ZIP' | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    setDraft(record);
    setHistory([]);
    setMobileTab('edit');
    setSimulateOverflow(false);
    setFeedback(null);
  }, [record.id]);

  // Keep linkedPendingId in sync if created outside Editor
  useEffect(() => {
    if (record.linkedPendingId !== draft.linkedPendingId) {
      setDraft((prev) => ({ ...prev, linkedPendingId: record.linkedPendingId }));
    }
  }, [record.linkedPendingId]);

  // Fit-to-width scaling for physical 210mm x 297mm canvas
  useEffect(() => {
    const el = previewContainerRef.current;
    if (!el) return;

    const updateScale = () => {
      const cs = window.getComputedStyle(el);
      const padX =
        (Number.parseFloat(cs.paddingLeft) || 0) + (Number.parseFloat(cs.paddingRight) || 0);
      const availW = el.clientWidth - padX;
      if (availW <= 0) return;
      setFitScale(Math.min(1, availW / A4_WIDTH_PX));
    };

    updateScale();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(updateScale);
      ro.observe(el);
      return () => ro.disconnect();
    }
    return undefined;
  }, [mobileTab]);

  const scale = zoomMode === 'fit' ? fitScale : zoomMode;
  const handleZoomOut = () => {
    const base = zoomMode === 'fit' ? fitScale : zoomMode;
    setZoomMode(Math.max(0.4, Math.round((base - 0.1) * 100) / 100));
  };
  const handleZoomIn = () => {
    const base = zoomMode === 'fit' ? fitScale : zoomMode;
    setZoomMode(Math.min(1.5, Math.round((base + 0.1) * 100) / 100));
  };

  const layout = useMemo(
    () => computeA4Layout(draft, { simulateOverflow: IS_DEV_QA && simulateOverflow }),
    [draft, simulateOverflow],
  );
  const fitMetrics = layout.metrics;
  const remainingLabel = formatRemainingPercent(fitMetrics);

  // Live packageHash recomputation
  useEffect(() => {
    let active = true;
    computeRecordPackageHash(draft)
      .then((hash) => {
        if (active && hash !== draft.packageHash) {
          setDraft((prev) => ({ ...prev, packageHash: hash }));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [
    draft.observations,
    draft.actionsExecuted,
    draft.recommendations,
    draft.equipment,
    draft.locationLabel,
    draft.responsibleName,
    draft.stripExifOnExport,
    draft.annexNotes,
    draft.evidences,
  ]);

  const handleSave = async (next: FieldRecord) => {
    const saved = await onSaveRecord({
      ...next,
      status: deriveRecordStatus(next),
    });
    setDraft(saved);
    return saved;
  };

  const handleUndo = async () => {
    if (history.length === 0) return;
    const previous = history[history.length - 1];
    try {
      const saved = await handleSave(previous);
      setHistory((prev) => prev.slice(0, -1));
      setSimulateOverflow(false);
      setDraft(saved);
      setFeedback('Última alteração revertida.');
    } catch (err) {
      setFeedback(
        `Erro ao reverter alteração no armazenamento local: ${
          err instanceof Error ? err.message : 'falha desconhecida'
        }.`,
      );
    }
  };

  const handleMoveExcess = async () => {
    setHistory((prev) => [...prev.slice(-14), draft]);
    const moved = moveExcessToAnnex(draft);
    setSimulateOverflow(false);
    try {
      const saved = await handleSave(moved);
      const afterLayout = computeA4Layout(saved);
      setFeedback(
        afterLayout.metrics.fits
          ? 'Conteúdo excedente movido para o Anexo complementar (incluído no pacote ZIP). Você pode clicar em "Desfazer" para reverter.'
          : `Ainda há excesso de +${afterLayout.metrics.estimatedLinesDelta} linha(s). Resuma manualmente ou remova uma foto do A4.`,
      );
    } catch (err) {
      setFeedback(
        `Erro ao salvar separação para anexo: ${
          err instanceof Error ? err.message : 'falha no armazenamento local'
        }.`,
      );
    }
  };

  const handleExportPdf = async () => {
    if (!fitMetrics.fits) return;
    setExporting('PDF');
    setFeedback(null);
    try {
      const saved = await handleSave({
        ...draft,
        lastExportedAt: new Date().toISOString(),
        lastExportKind: 'PDF',
      });
      const blob = await generateOnePagePdfBlob(saved, saved.stripExifOnExport);
      triggerDownload(blob, `relatorio-${saved.id}.pdf`);
      setFeedback(
        `PDF A4 (1 página exata · ID ${saved.id}) gerado e baixado com sucesso.${
          saved.stripExifOnExport ? ' EXIF/GPS removidos na exportação.' : ''
        }`,
      );
    } catch (err) {
      setFeedback(
        `Erro ao gerar PDF: ${err instanceof Error ? err.message : 'falha desconhecida'}.`,
      );
    } finally {
      setExporting(null);
    }
  };

  const handleExportZip = async () => {
    if (!fitMetrics.fits) return;
    setExporting('ZIP');
    setFeedback(null);
    try {
      const saved = await handleSave({
        ...draft,
        lastExportedAt: new Date().toISOString(),
        lastExportKind: 'ZIP',
      });
      const result = await generateRecordZipBlob(saved, saved.stripExifOnExport, false);
      triggerDownload(result.blob, `pacote-${saved.id}.zip`);
      setFeedback(
        `Pacote ZIP (${saved.id}) gerado com ${result.fileCount} arquivos + SHA256SUMS.txt (${shortHash(
          result.sha256,
        )}).`,
      );
    } catch (err) {
      setFeedback(
        `Erro ao gerar ZIP: ${err instanceof Error ? err.message : 'falha desconhecida'}.`,
      );
    } finally {
      setExporting(null);
    }
  };

  const G = A4_GEOMETRY;
  const sheetHeightMm = Math.max(
    G.PAGE_HEIGHT_MM,
    layout.requiredBottomMm + G.FOOTER_RESERVED_MM + 8,
  );
  const scaledHeightPx = sheetHeightMm * MM_TO_PX * scale;
  const boxWidthMm = (G.CONTENT_WIDTH_MM - G.PHOTO_COL_GAP_MM) / 2;

  return (
    <div className="flex flex-col gap-4">
      {/* Contextual Editor Header */}
      <header className="sr-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={async () => {
              try {
                await handleSave(draft);
              } catch {
                // Keep navigation functional even on quota issues
              }
              onBack();
            }}
            className="sr-btn-secondary px-3 text-[13px] shrink-0"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Registros</span>
          </button>
          <div className="flex flex-col min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-headline text-[19px] sm:text-[21px] font-bold text-sr-text">
                {locale === 'en' ? 'A4 Editor & Preview — 1 Page' : 'Editor e Prévia A4 — 1 Página'}
              </h1>
              <span className="font-mono text-[12px] font-semibold px-2 py-0.5 rounded-sm sr-badge-info tabular-nums">
                {draft.id}
              </span>
            </div>
            <p className="text-[12px] text-sr-muted">
              O PDF principal contém exatamente 1 página A4. Nenhum texto é cortado silenciosamente.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
          {history.length > 0 && (
            <button
              type="button"
              onClick={() => void handleUndo()}
              className="sr-btn-secondary text-[12px] px-3"
            >
              <Undo2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Desfazer</span>
            </button>
          )}
          {(draft.linkedPendingId || canCreatePending) && (
            <button
              type="button"
              onClick={async () => {
                const saved = await handleSave(draft);
                onCreateOrOpenPending(saved);
              }}
              className="sr-btn-secondary text-[12px] px-3 whitespace-nowrap"
            >
              <FilePlus2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                {draft.linkedPendingId
                  ? `Abrir ${draft.linkedPendingId}`
                  : 'Criar Pendência vinculada'}
              </span>
            </button>
          )}
          {IS_DEV_QA && (
            <button
              type="button"
              onClick={() => setSimulateOverflow((v) => !v)}
              className={
                simulateOverflow
                  ? 'sr-tab-active text-[12px] px-3 gap-1.5'
                  : 'sr-btn-secondary text-[12px] px-3 gap-1.5'
              }
            >
              <Maximize2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{simulateOverflow ? 'Desativar simulação' : 'Simular excesso A4'}</span>
            </button>
          )}
          <button
            type="button"
            disabled={!fitMetrics.fits || exporting !== null}
            title={
              !fitMetrics.fits
                ? 'Bloqueado: o pacote ZIP inclui o PDF principal de 1 página A4'
                : undefined
            }
            onClick={() => void handleExportZip()}
            className="sr-btn-secondary text-[13px] px-3.5 whitespace-nowrap"
          >
            <FileArchive className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{exporting === 'ZIP' ? 'Gerando ZIP...' : 'Pacote ZIP'}</span>
          </button>
          <button
            type="button"
            disabled={!fitMetrics.fits || exporting !== null}
            title={
              !fitMetrics.fits
                ? 'Bloqueado: reduza o conteúdo ou mova o excedente para o Anexo PDF/ZIP'
                : undefined
            }
            onClick={() => void handleExportPdf()}
            className="sr-btn-primary text-[13px] px-4 whitespace-nowrap flex-1 sm:flex-initial"
          >
            <FileText className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{exporting === 'PDF' ? 'Gerando PDF...' : 'Exportar PDF A4'}</span>
          </button>
        </div>
      </header>

      {feedback && (
        <div
          role="status"
          aria-live="polite"
          className="sr-badge-info p-3.5 rounded-lg flex flex-wrap items-center justify-between gap-2 text-[13px]"
        >
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="sr-link text-[12px] min-h-[36px] px-2"
          >
            Fechar
          </button>
        </div>
      )}

      {/* Mobile Edit / Preview Tabs (< lg) */}
      <div
        role="tablist"
        aria-label="Alternar entre edição e prévia A4"
        className="lg:hidden grid grid-cols-2 gap-2"
      >
        <button
          ref={(el) => {
            mobileTabRefs.current[0] = el;
          }}
          id="editor-tab-edit"
          type="button"
          role="tab"
          aria-selected={mobileTab === 'edit'}
          aria-controls="editor-panel-edit"
          tabIndex={mobileTab === 'edit' ? 0 : -1}
          onClick={() => setMobileTab('edit')}
          onKeyDown={(e) => {
            const nextIdx = getRovingIndex(e.key, 0, 2, 'horizontal');
            if (nextIdx === null) return;
            e.preventDefault();
            setMobileTab(nextIdx === 0 ? 'edit' : 'preview');
            mobileTabRefs.current[nextIdx]?.focus();
          }}
          className={mobileTab === 'edit' ? 'sr-tab-active gap-1.5' : 'sr-tab gap-1.5'}
        >
          <Pencil className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Editar</span>
        </button>
        <button
          ref={(el) => {
            mobileTabRefs.current[1] = el;
          }}
          id="editor-tab-preview"
          type="button"
          role="tab"
          aria-selected={mobileTab === 'preview'}
          aria-controls="editor-panel-preview"
          tabIndex={mobileTab === 'preview' ? 0 : -1}
          onClick={() => setMobileTab('preview')}
          onKeyDown={(e) => {
            const nextIdx = getRovingIndex(e.key, 1, 2, 'horizontal');
            if (nextIdx === null) return;
            e.preventDefault();
            setMobileTab(nextIdx === 0 ? 'edit' : 'preview');
            mobileTabRefs.current[nextIdx]?.focus();
          }}
          className={mobileTab === 'preview' ? 'sr-tab-active gap-1.5' : 'sr-tab gap-1.5'}
        >
          <Eye className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Prévia A4 ({fitMetrics.fits ? 'OK' : `+${fitMetrics.estimatedLinesDelta}L`})</span>
        </button>
      </div>

      {/* Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <section
          id="editor-panel-edit"
          role={isCompact ? 'tabpanel' : undefined}
          aria-labelledby={isCompact ? 'editor-tab-edit' : undefined}
          aria-label={!isCompact ? 'Edição do relatório' : undefined}
          className={`lg:col-span-5 flex flex-col gap-4 min-w-0 ${
            mobileTab === 'preview' ? 'hidden lg:flex' : 'flex'
          }`}
        >
          {/* Live A4 Fit & Remaining Space Banner */}
          {fitMetrics.fits ? (
            <div
              role="status"
              data-testid="a4-fit-banner"
              className="sr-badge-success p-4 rounded-xl flex items-start gap-2.5"
            >
              <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="flex flex-col gap-0.5">
                <span className="text-[14px] font-semibold">
                  Cabe em 1 página A4 · Espaço restante: {remainingLabel} (
                  {fitMetrics.remainingMm.toFixed(1)} mm / ~{fitMetrics.estimatedLinesDelta}{' '}
                  {fitMetrics.estimatedLinesDelta === 1 ? 'linha' : 'linhas'})
                </span>
                <span className="text-[12px]">
                  Legibilidade preservada (corpo 10pt na folha 210×297 mm). Exportação liberada.
                </span>
              </div>
            </div>
          ) : (
            <div
              role="alert"
              data-testid="a4-overflow-banner"
              className="sr-badge-danger p-4 rounded-xl flex flex-col gap-3"
            >
              <div className="flex items-start gap-2.5">
                <Ban className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="flex flex-col gap-0.5">
                  <span className="text-[15px] font-semibold">
                    Exportação bloqueada: excesso de +{fitMetrics.estimatedLinesDelta}{' '}
                    {fitMetrics.estimatedLinesDelta === 1 ? 'linha' : 'linhas'} (
                    {fitMetrics.overflowMm.toFixed(1)} mm além do A4)
                  </span>
                  <span className="text-[12px]">
                    Para garantir exatamente 1 página A4 sem reduzir fonte nem truncar texto, resuma ou mova o excedente para o Anexo PDF/ZIP.
                  </span>
                </div>
              </div>

              <div className="flex flex-col gap-1.5 pt-2 border-t border-sr-border">
                <span className="text-[12px] font-semibold">
                  Ocupação por seção (limite: {fitMetrics.safeBottomMm - A4_GEOMETRY.MARGIN_MM} mm):
                </span>
                <ul className="flex flex-col gap-1 text-[12px] font-mono tabular-nums">
                  {layout.sectionBreakdown
                    .slice()
                    .sort((a, b) => b.mm - a.mm)
                    .map((sec) => (
                      <li key={sec.key} className="flex items-center justify-between gap-2">
                        <span className="font-sans">
                          {sec.label}
                          {sec.lines ? ` (${sec.lines} linhas)` : ''}
                        </span>
                        <span className="font-semibold whitespace-nowrap">
                          {sec.mm.toFixed(1)} mm · {sec.percentOfPage.toFixed(0)}%
                        </span>
                      </li>
                    ))}
                </ul>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleMoveExcess()}
                  className="sr-btn-secondary text-[12px] px-3"
                >
                  Mover excedente para Anexo PDF/ZIP
                </button>
                {history.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleUndo()}
                    className="sr-btn-secondary text-[12px] px-3"
                  >
                    <Undo2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Desfazer</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Text Editing */}
          <div className="sr-card p-4 flex flex-col gap-3.5">
            <h2 className="font-headline text-[16px] font-semibold text-sr-text">
              Conteúdo do relatório principal
            </h2>

            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-semibold text-sr-text">
                Observações essenciais
              </span>
              <textarea
                rows={4}
                value={draft.observations}
                onChange={(e) => setDraft({ ...draft, observations: e.target.value })}
                className="sr-input p-2.5 text-[14px]"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-semibold text-sr-text">
                Ações executadas
              </span>
              <textarea
                rows={3}
                value={draft.actionsExecuted}
                onChange={(e) => setDraft({ ...draft, actionsExecuted: e.target.value })}
                className="sr-input p-2.5 text-[14px]"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-semibold text-sr-text">
                Recomendações
              </span>
              <textarea
                rows={2}
                value={draft.recommendations}
                onChange={(e) => setDraft({ ...draft, recommendations: e.target.value })}
                className="sr-input p-2.5 text-[14px]"
              />
            </label>

            {draft.annexNotes.trim() && (
              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-semibold text-sr-link">
                  Anexo complementar (exportado no ZIP)
                </span>
                <textarea
                  rows={3}
                  value={draft.annexNotes}
                  onChange={(e) => setDraft({ ...draft, annexNotes: e.target.value })}
                  className="sr-input p-2.5 font-mono text-[12px]"
                />
              </label>
            )}

            <button
              type="button"
              onClick={async () => {
                try {
                  await handleSave(draft);
                  setFeedback('Alterações salvas localmente no IndexedDB.');
                } catch (err) {
                  setFeedback(
                    `Falha ao salvar alterações locais: ${
                      err instanceof Error ? err.message : 'erro no armazenamento'
                    }.`,
                  );
                }
              }}
              className="sr-btn-secondary text-[13px]"
            >
              Salvar alterações locais
            </button>
          </div>

          {/* Export Privacy & Integrity */}
          <div className="sr-card p-4 flex flex-col gap-2">
            <h2 className="font-headline text-[16px] font-semibold text-sr-text">
              Fotos no A4 (máx. 2) e privacidade
            </h2>
            <label className="flex items-center justify-between gap-4 min-h-[44px] cursor-pointer">
              <span className="text-[13px] text-sr-text">
                Remover metadados sensíveis (EXIF/GPS) ao exportar
              </span>
              <input
                type="checkbox"
                checked={draft.stripExifOnExport}
                onChange={(e) =>
                  setDraft({ ...draft, stripExifOnExport: e.target.checked })
                }
                className="w-5 h-5"
              />
            </label>
            <details className="pt-1 border-t border-sr-border-subtle">
              <summary className="cursor-pointer min-h-[44px] inline-flex items-center text-[12px] font-semibold text-sr-muted">
                Detalhes técnicos e integridade
              </summary>
              <p className="pt-1 font-mono text-[12px] text-sr-muted tabular-nums break-all">
                Uso A4: {fitMetrics.usedPercent}% ({fitMetrics.requiredBottomMm.toFixed(1)} /{' '}
                {fitMetrics.safeBottomMm} mm) · {shortHash(draft.packageHash)}
              </p>
            </details>
          </div>
        </section>

        {/* Right Column: Sticky White-Paper 210x297mm A4 Sheet Preview */}
        <section
          id="editor-panel-preview"
          role={isCompact ? 'tabpanel' : undefined}
          aria-labelledby={isCompact ? 'editor-tab-preview' : undefined}
          aria-label={!isCompact ? 'Prévia fiel em papel A4' : undefined}
          className={`lg:col-span-7 lg:sticky lg:top-4 self-start flex flex-col items-center gap-3 min-w-0 ${
            mobileTab === 'edit' ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className="sr-card w-full flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[12px] text-sr-muted tabular-nums">
            <span className="font-semibold text-sr-text">
              Folha A4 física (210 × 297 mm) · Corpo 10pt
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={scale <= 0.4}
                onClick={handleZoomOut}
                aria-label="Diminuir zoom da prévia A4"
                className="sr-btn-secondary min-w-[44px] min-h-[44px] px-2"
              >
                <ZoomOut className="w-4 h-4" aria-hidden="true" />
              </button>
              <span aria-live="polite" className="min-w-[48px] text-center font-mono text-[12px] font-semibold text-sr-text">
                {Math.round(scale * 100)}%
              </span>
              <button
                type="button"
                disabled={scale >= 1.5}
                onClick={handleZoomIn}
                aria-label="Aumentar zoom da prévia A4"
                className="sr-btn-secondary min-w-[44px] min-h-[44px] px-2"
              >
                <ZoomIn className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setZoomMode('fit')}
                className="sr-btn-secondary px-3 text-[12px]"
              >
                Ajustar
              </button>
            </div>
          </div>

          <div
            ref={previewContainerRef}
            role="region"
            tabIndex={0}
            aria-label="Visualização da folha A4"
            className="w-full overflow-x-auto overflow-y-hidden rounded-lg bg-sr-surface-muted p-2 sm:p-4 border border-sr-border"
          >
            <div
              className="mx-auto"
              style={{
                width: `${A4_WIDTH_PX * scale}px`,
                height: `${Math.max(A4_HEIGHT_PX * scale, scaledHeightPx)}px`,
              }}
            >
              <div
                className="a4-sheet"
                style={{
                  height: `${sheetHeightMm}mm`,
                  transform: `scale(${scale})`,
                  fontFamily: 'Helvetica, Arial, sans-serif',
                }}
              >
                {/* White-paper Header */}
                <div
                  style={{
                    position: 'absolute',
                    top: `${layout.headerY}mm`,
                    left: `${G.MARGIN_MM}mm`,
                    right: `${G.MARGIN_MM}mm`,
                    height: `${G.HEADER_HEIGHT_MM}mm`,
                    borderBottom: '0.7mm solid #4169E1',
                  }}
                  className="flex items-start justify-between"
                >
                  <div className="flex items-start gap-2">
                    <img
                      src="/brand/simbolo-color.svg"
                      alt=""
                      aria-hidden="true"
                      style={{
                        width: '5.2mm',
                        height: '5.2mm',
                        marginTop: '0.2mm',
                        flexShrink: 0,
                      }}
                    />
                    <div>
                      <div
                        style={{
                          fontSize: '14pt',
                          lineHeight: '5.5mm',
                          fontWeight: 700,
                          color: '#0F172A',
                        }}
                      >
                        Shift Report Desk
                      </div>
                      <div
                        style={{
                          fontSize: '9pt',
                          lineHeight: '4mm',
                          color: '#475569',
                        }}
                      >
                        Relatório Técnico de Campo (1 Página A4)
                        {draft.shiftCode ? ` · ${draft.shiftCode}` : ''}
                        {draft.linkedPendingId ? ` · ${draft.linkedPendingId}` : ''}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div
                      style={{
                        fontFamily: '"Source Code Pro", Courier, monospace',
                        fontSize: '9.5pt',
                        lineHeight: '5mm',
                        fontWeight: 700,
                        color: '#0F172A',
                      }}
                    >
                      ID: {draft.id}
                    </div>
                    {draft.isDemo && (
                      <div
                        style={{
                          fontSize: '8pt',
                          lineHeight: '4mm',
                          fontWeight: 700,
                          color: '#B45309',
                        }}
                      >
                        Dados fictícios de demonstração
                      </div>
                    )}
                  </div>
                </div>

                {/* Context Grid Box */}
                <div
                  style={{
                    position: 'absolute',
                    top: `${layout.contextY}mm`,
                    left: `${G.MARGIN_MM}mm`,
                    width: `${G.CONTENT_WIDTH_MM}mm`,
                    height: `${layout.contextHeightMm}mm`,
                    backgroundColor: '#F8FAFC',
                    border: '0.25mm solid #CBD5E1',
                    borderRadius: '1.5mm',
                    padding: '2.5mm 3.5mm',
                    boxSizing: 'border-box',
                  }}
                  className="flex justify-between"
                >
                  <div style={{ width: '53%' }}>
                    <div style={{ fontSize: '8pt', fontWeight: 700, color: '#475569' }}>
                      Equipamento / Local
                    </div>
                    <div
                      style={{
                        fontSize: '9.5pt',
                        lineHeight: '4.2mm',
                        color: '#0F172A',
                        marginTop: '0.6mm',
                      }}
                    >
                      {layout.equipLines.map((line, i) => (
                        <div key={i}>{line}</div>
                      ))}
                    </div>
                  </div>
                  <div style={{ width: '44%' }}>
                    <div style={{ fontSize: '8pt', fontWeight: 700, color: '#475569' }}>
                      Data / Origem
                    </div>
                    <div
                      style={{
                        fontFamily: '"Source Code Pro", Courier, monospace',
                        fontSize: '9pt',
                        lineHeight: '4.2mm',
                        color: '#0F172A',
                        marginTop: '0.6mm',
                      }}
                    >
                      {layout.dateOriginText}
                    </div>
                    <div style={{ fontSize: '7.5pt', color: '#475569', marginTop: '0.8mm' }}>
                      {draft.geoLocation?.consentGranted && !draft.stripExifOnExport
                        ? `GPS (consentido): ${draft.geoLocation.latitude.toFixed(5)}, ${draft.geoLocation.longitude.toFixed(5)}`
                        : draft.stripExifOnExport
                          ? 'EXIF/GPS removidos na exportação'
                          : 'Originais preservados localmente'}
                    </div>
                  </div>
                </div>

                {/* Section 1: Observations */}
                <div
                  style={{
                    position: 'absolute',
                    top: `${layout.obsHeadingY - 3}mm`,
                    left: `${G.MARGIN_MM}mm`,
                    width: `${G.CONTENT_WIDTH_MM}mm`,
                  }}
                >
                  <div
                    style={{
                      fontSize: `${G.SECTION_TITLE_FONT_PT}pt`,
                      fontWeight: 700,
                      color: '#0F172A',
                      borderBottom: '0.25mm solid #CBD5E1',
                      paddingBottom: '1.2mm',
                      marginBottom: '2mm',
                    }}
                  >
                    1. Observações essenciais
                  </div>
                  <div
                    style={{
                      fontSize: `${G.BODY_FONT_PT}pt`,
                      lineHeight: `${G.BODY_LINE_HEIGHT_MM}mm`,
                      color: '#0F172A',
                      whiteSpace: 'pre-wrap',
                    }}
                  >
                    {layout.obsLines.map((line, i) => (
                      <div key={i} style={{ minHeight: `${G.BODY_LINE_HEIGHT_MM}mm` }}>
                        {line || '\u00A0'}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Section 2: Actions & Recommendations */}
                <div
                  style={{
                    position: 'absolute',
                    top: `${layout.actHeadingY - 3}mm`,
                    left: `${G.MARGIN_MM}mm`,
                    width: `${G.CONTENT_WIDTH_MM}mm`,
                  }}
                >
                  <div
                    style={{
                      fontSize: `${G.SECTION_TITLE_FONT_PT}pt`,
                      fontWeight: 700,
                      color: '#0F172A',
                      borderBottom: '0.25mm solid #CBD5E1',
                      paddingBottom: '1.2mm',
                      marginBottom: '2mm',
                    }}
                  >
                    2. Ações executadas e recomendações
                  </div>
                  <div
                    style={{
                      fontSize: `${G.BODY_FONT_PT}pt`,
                      lineHeight: `${G.BODY_LINE_HEIGHT_MM}mm`,
                      color: '#0F172A',
                      whiteSpace: 'pre-wrap',
                    }}
                  >
                    {layout.actLines.map((line, i) => (
                      <div key={i} style={{ minHeight: `${G.BODY_LINE_HEIGHT_MM}mm` }}>
                        {line || '\u00A0'}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Section 3: Representative Photos */}
                <div
                  style={{
                    position: 'absolute',
                    top: `${layout.photosHeadingY - 3}mm`,
                    left: `${G.MARGIN_MM}mm`,
                    width: `${G.CONTENT_WIDTH_MM}mm`,
                  }}
                >
                  <div
                    style={{
                      fontSize: `${G.SECTION_TITLE_FONT_PT}pt`,
                      fontWeight: 700,
                      color: '#0F172A',
                      borderBottom: '0.25mm solid #CBD5E1',
                      paddingBottom: '1.2mm',
                      marginBottom: '2mm',
                    }}
                  >
                    3. Evidências representativas (Antes / Depois)
                  </div>

                  {layout.photoItems.length === 0 && (
                    <div
                      style={{
                        height: `${G.PHOTO_EMPTY_BOX_MM}mm`,
                        border: '0.25mm solid #CBD5E1',
                        backgroundColor: '#F8FAFC',
                        borderRadius: '1.5mm',
                        padding: '0 4mm',
                        fontSize: '9.5pt',
                        color: '#475569',
                      }}
                      className="flex items-center"
                    >
                      Nenhuma foto selecionada para o relatório principal A4.
                    </div>
                  )}
                </div>

                {layout.photoItems.length > 0 && (
                  <div
                    style={{
                      position: 'absolute',
                      top: `${layout.photosBoxY}mm`,
                      left: `${G.MARGIN_MM}mm`,
                      width: `${G.CONTENT_WIDTH_MM}mm`,
                      gap: `${G.PHOTO_COL_GAP_MM}mm`,
                      backgroundColor: '#FFFFFF',
                    }}
                    className="flex"
                  >
                    {layout.photoItems.map((item) => (
                      <figure
                        key={item.evidence.id}
                        style={{
                          width: `${boxWidthMm}mm`,
                          height: `${layout.photoCardHeightMm}mm`,
                          border: '0.25mm solid #CBD5E1',
                          backgroundColor: '#F8FAFC',
                          margin: 0,
                          boxSizing: 'border-box',
                        }}
                      >
                        <div style={{ height: `${layout.photoImgHeightMm}mm`, width: '100%' }}>
                          <EvidenceImage
                            evidence={item.evidence}
                            alt={item.evidence.caption || item.evidence.originalFileName}
                            className="w-full h-full object-cover block"
                            eager
                          />
                        </div>
                        <figcaption
                          style={{
                            padding: '1.6mm 2.5mm',
                            fontSize: `${G.PHOTO_CAPTION_FONT_PT}pt`,
                            lineHeight: `${G.PHOTO_CAPTION_LINE_MM}mm`,
                            color: '#0F172A',
                          }}
                        >
                          {item.captionLines.map((line, i) => (
                            <div key={i}>{line}</div>
                          ))}
                        </figcaption>
                      </figure>
                    ))}
                  </div>
                )}

                {/* Explicit A4 Safe Limit Line on overflow (never truncated silently) */}
                {!fitMetrics.fits && (
                  <>
                    <div
                      aria-hidden="true"
                      style={{
                        position: 'absolute',
                        top: `${G.PAGE_HEIGHT_MM - G.FOOTER_RESERVED_MM - G.SAFE_BOTTOM_GAP_MM}mm`,
                        left: 0,
                        right: 0,
                        borderTop: '0.6mm dashed #B91C1C',
                        zIndex: 20,
                      }}
                    >
                      <span
                        style={{
                          position: 'absolute',
                          right: `${G.MARGIN_MM}mm`,
                          top: '-5.5mm',
                          backgroundColor: '#FEE2E2',
                          color: '#7F1D1D',
                          fontSize: '7.5pt',
                          fontWeight: 700,
                          padding: '0.6mm 2mm',
                          borderRadius: '1mm',
                          border: '0.25mm solid #B91C1C',
                        }}
                      >
                        Limite da folha A4 (1 de 1) — +{fitMetrics.overflowMm.toFixed(1)} mm excedentes
                      </span>
                    </div>
                    <div
                      aria-hidden="true"
                      style={{
                        position: 'absolute',
                        top: `${G.PAGE_HEIGHT_MM - G.FOOTER_RESERVED_MM - G.SAFE_BOTTOM_GAP_MM}mm`,
                        left: 0,
                        right: 0,
                        bottom: 0,
                        backgroundColor: 'rgba(185, 28, 28, 0.08)',
                        pointerEvents: 'none',
                        zIndex: 10,
                      }}
                    />
                  </>
                )}

                {/* Locked Footer at A4 bottom */}
                <div
                  style={{
                    position: 'absolute',
                    top: `${layout.footerY}mm`,
                    left: `${G.MARGIN_MM}mm`,
                    right: `${G.MARGIN_MM}mm`,
                    borderTop: '0.25mm solid #CBD5E1',
                    paddingTop: '2.2mm',
                    zIndex: 5,
                  }}
                  className="flex items-start justify-between"
                >
                  <div>
                    <div style={{ fontSize: '8pt', fontWeight: 700, color: '#475569' }}>
                      Responsável declarado
                    </div>
                    <div style={{ fontSize: '9pt', color: '#0F172A' }}>
                      {draft.responsibleName}
                      {draft.responsibleRole ? ` · ${draft.responsibleRole}` : ''}
                    </div>
                  </div>
                  <div className="text-right">
                    <div
                      style={{
                        fontFamily: '"Source Code Pro", Courier, monospace',
                        fontSize: '8pt',
                        color: '#475569',
                      }}
                    >
                      {shortHash(draft.packageHash)}
                    </div>
                    <div style={{ fontSize: '7.5pt', color: '#475569' }}>
                      Página 1 de 1 · Shift Report Desk
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="lg:hidden w-full flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => setMobileTab('edit')}
              className="sr-btn-secondary px-3 text-[13px]"
            >
              Voltar a editar
            </button>
            {!fitMetrics.fits ? (
              <button
                type="button"
                onClick={() => void handleMoveExcess()}
                className="sr-btn-primary flex-1 text-[13px]"
              >
                Mover excedente para Anexo
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={!fitMetrics.fits || exporting !== null}
                  onClick={() => void handleExportZip()}
                  className="sr-btn-secondary px-3 text-[13px]"
                >
                  Pacote ZIP
                </button>
                <button
                  type="button"
                  disabled={!fitMetrics.fits || exporting !== null}
                  onClick={() => void handleExportPdf()}
                  className="sr-btn-primary flex-1 text-[13px]"
                >
                  Exportar PDF A4
                </button>
              </>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
