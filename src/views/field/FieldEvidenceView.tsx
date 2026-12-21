import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  Camera,
  Download,
  Lock,
  Trash2,
  Upload,
  ZoomIn,
} from 'lucide-react';
import { EvidenceImage } from '../../components/field/EvidenceImage.tsx';
import { EvidenceZoomModal } from '../../components/field/EvidenceZoomModal.tsx';
import { getRovingIndex, useIsCompactViewport } from '../../lib/field/a11y.ts';
import {
  formatBytes,
  formatTimePtBR,
  readImageDimensions,
  sha256Hex,
  shortHash,
  validateImageFile,
} from '../../lib/field/crypto.ts';
import { putBlob } from '../../lib/field/db.ts';
import { prepareExportImage, triggerDownload } from '../../lib/field/export.ts';
import type {
  FieldEvidenceItem,
  FieldEvidenceRole,
  FieldRecord,
} from '../../types/shift.ts';

interface FieldEvidenceViewProps {
  records: FieldRecord[];
  selectedRecordId: string | null;
  onSelectRecord: (recordId: string) => void;
  onUpdateRecord: (record: FieldRecord) => Promise<void>;
  onOpenEditor: (recordId: string) => void;
  onNewCapture: (recordId: string) => void;
}

export function FieldEvidenceView({
  records,
  selectedRecordId,
  onSelectRecord,
  onUpdateRecord,
  onOpenEditor,
  onNewCapture,
}: FieldEvidenceViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const compareTabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const isNarrow = useIsCompactViewport(639);

  const record = records.find((r) => r.id === selectedRecordId) ?? records[0] ?? null;
  const [selectedEvidenceId, setSelectedEvidenceId] = useState<string | null>(
    record?.evidences[0]?.id ?? null,
  );
  const [captionDraft, setCaptionDraft] = useState<string>(
    record?.evidences[0]?.caption ?? '',
  );
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);
  const [mobileCompareTab, setMobileCompareTab] = useState<'before' | 'after'>('before');
  const [zoomEvidence, setZoomEvidence] = useState<FieldEvidenceItem | null>(null);

  const selectedEvidence =
    record?.evidences.find((e) => e.id === selectedEvidenceId) ??
    record?.evidences[0] ??
    null;

  useEffect(() => {
    setSelectedEvidenceId((curr) => {
      if (curr && record?.evidences.some((e) => e.id === curr)) return curr;
      return record?.evidences[0]?.id ?? null;
    });
    setSavedNotice(null);
    setErrorNotice(null);
  }, [record?.id]);

  useEffect(() => {
    setCaptionDraft(selectedEvidence?.caption ?? '');
  }, [selectedEvidence?.id]);

  const handleSelectEvidence = (ev: FieldEvidenceItem) => {
    setSelectedEvidenceId(ev.id);
    setCaptionDraft(ev.caption);
    if (ev.role === 'before' || ev.role === 'after') {
      setMobileCompareTab(ev.role);
    }
    setSavedNotice(null);
    setErrorNotice(null);
  };

  const handleChangeRecord = (newId: string) => {
    onSelectRecord(newId);
    const nextRec = records.find((r) => r.id === newId);
    const firstEv = nextRec?.evidences[0] ?? null;
    setSelectedEvidenceId(firstEv?.id ?? null);
    setCaptionDraft(firstEv?.caption ?? '');
    if (firstEv?.role === 'before' || firstEv?.role === 'after') {
      setMobileCompareTab(firstEv.role);
    }
    setSavedNotice(null);
    setErrorNotice(null);
  };

  const handleSaveCaption = async () => {
    if (!record || !selectedEvidence) return;
    try {
      const updatedEvidences = record.evidences.map((ev) =>
        ev.id === selectedEvidence.id ? { ...ev, caption: captionDraft } : ev,
      );
      await onUpdateRecord({ ...record, evidences: updatedEvidences });
      setSavedNotice(
        'Legenda atualizada na cópia de exportação. Arquivo original preservado sem alterações.',
      );
      setErrorNotice(null);
    } catch (err) {
      setErrorNotice(
        `Falha ao salvar legenda localmente: ${err instanceof Error ? err.message : 'erro inesperado'}.`,
      );
    }
  };

  const handleToggleIncludeA4 = async (ev: FieldEvidenceItem) => {
    if (!record) return;
    const currentCount = record.evidences.filter((e) => e.includeInA4).length;
    if (!ev.includeInA4 && currentCount >= 2) {
      setErrorNotice(
        'O relatório principal A4 comporta no máximo 2 fotos. Desmarque outra foto primeiro ou mantenha esta como anexo do ZIP.',
      );
      return;
    }
    try {
      const updatedEvidences = record.evidences.map((item) =>
        item.id === ev.id ? { ...item, includeInA4: !item.includeInA4 } : item,
      );
      await onUpdateRecord({ ...record, evidences: updatedEvidences });
      setErrorNotice(null);
      setSavedNotice('Seleção do relatório principal A4 atualizada.');
    } catch (err) {
      setErrorNotice(
        `Falha ao atualizar seleção A4: ${err instanceof Error ? err.message : 'erro inesperado'}.`,
      );
    }
  };

  const handleRoleChange = async (ev: FieldEvidenceItem, role: FieldEvidenceRole) => {
    if (!record) return;
    try {
      const updatedEvidences = record.evidences.map((item) =>
        item.id === ev.id ? { ...item, role } : item,
      );
      await onUpdateRecord({ ...record, evidences: updatedEvidences });
      setErrorNotice(null);
      setSavedNotice(
        `Classificação alterada para "${
          role === 'before' ? 'Antes' : role === 'after' ? 'Depois' : 'Anexo'
        }".`,
      );
    } catch (err) {
      setErrorNotice(
        `Falha ao alterar classificação: ${err instanceof Error ? err.message : 'erro inesperado'}.`,
      );
    }
  };

  const handleUploadFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    if (!record || !e.target.files?.length) return;
    setErrorNotice(null);
    const added: FieldEvidenceItem[] = [];
    for (const file of Array.from(e.target.files)) {
      const validation = validateImageFile(file);
      if (!validation.ok) {
        setErrorNotice(validation.error || 'Arquivo inválido.');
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
        const currentA4 =
          record.evidences.filter((x) => x.includeInA4).length +
          added.filter((x) => x.includeInA4).length;
        const role: FieldEvidenceRole =
          currentA4 === 0 ? 'before' : currentA4 === 1 ? 'after' : 'annex';
        added.push({
          id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          recordId: record.id,
          blobId,
          originalFileName: file.name,
          mimeType: file.type,
          sizeBytes: file.size,
          width: dims.width,
          height: dims.height,
          role,
          caption: file.name.replace(/\.[^.]+$/, ''),
          capturedAt: new Date().toISOString(),
          timestampOrigin: 'device',
          includeInA4: currentA4 < 2,
          sha256: hash,
          createdAt: new Date().toISOString(),
        });
      } catch (err) {
        setErrorNotice(
          `Erro ao armazenar "${file.name}" localmente: ${
            err instanceof Error ? err.message : 'falha no IndexedDB'
          }.`,
        );
      }
    }
    e.target.value = '';
    if (added.length > 0) {
      try {
        await onUpdateRecord({
          ...record,
          evidences: [...record.evidences, ...added],
        });
        handleSelectEvidence(added[0]);
        setSavedNotice(`${added.length} evidência(s) adicionada(s) com original preservado.`);
      } catch (err) {
        setErrorNotice(
          `Falha ao vincular evidências ao registro: ${
            err instanceof Error ? err.message : 'erro inesperado'
          }.`,
        );
      }
    }
  };

  const handleDeleteEvidence = async (ev: FieldEvidenceItem) => {
    if (!record) return;
    try {
      const next = record.evidences.filter((x) => x.id !== ev.id);
      await onUpdateRecord({ ...record, evidences: next });
      const nextSel = next[0] ?? null;
      setSelectedEvidenceId(nextSel?.id ?? null);
      setCaptionDraft(nextSel?.caption ?? '');
      setErrorNotice(null);
      setSavedNotice('Evidência removida do registro.');
    } catch (err) {
      setErrorNotice(
        `Falha ao remover evidência: ${err instanceof Error ? err.message : 'erro inesperado'}.`,
      );
    }
  };

  const handleDownloadSanitized = async (ev: FieldEvidenceItem) => {
    try {
      const prepared = await prepareExportImage(ev, true);
      if (!prepared) {
        setErrorNotice(
          'Não foi possível preparar a cópia sem EXIF (arquivo de imagem offline indisponível).',
        );
        return;
      }
      triggerDownload(prepared.blob, `sem-exif-${ev.originalFileName}`);
      setErrorNotice(null);
      setSavedNotice('Cópia exportada sem metadados EXIF/GPS.');
    } catch (err) {
      setErrorNotice(
        err instanceof Error ? err.message : 'Falha ao exportar imagem sem EXIF.',
      );
    }
  };

  const beforeEv = record?.evidences.find((e) => e.role === 'before');
  const afterEv = record?.evidences.find((e) => e.role === 'after');

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      <section className="lg:col-span-7 sr-card p-4 sm:p-5 flex flex-col gap-4 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-col gap-1 min-w-0 w-full sm:w-auto">
            <h2 className="font-headline text-[18px] font-semibold text-sr-text">
              Comparação Antes / Depois {record?.isDemo ? '(Demonstração)' : ''}
            </h2>
            {records.length > 0 && (
              <label className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2 text-[12px] text-sr-muted">
                <span className="shrink-0">Registro:</span>
                <select
                  value={record?.id ?? ''}
                  onChange={(e) => handleChangeRecord(e.target.value)}
                  className="sr-input px-2.5 font-mono text-[12px] w-full sm:w-auto"
                >
                  {records.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.id} — {r.equipment}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              onChange={(e) => void handleUploadFiles(e)}
              className="hidden"
            />
            {record && (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="sr-btn-secondary text-[12px] px-3"
              >
                <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Adicionar arquivo</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onNewCapture(record?.id ?? '')}
              className="sr-btn-primary text-[12px] px-3"
            >
              <Camera className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Capturar evidência</span>
            </button>
          </div>
        </div>

        {record ? (
          <>
            {/* Mobile Antes / Depois Roving Tabs */}
            <div role="tablist" aria-label="Alternar foto Antes ou Depois" className="sm:hidden grid grid-cols-2 gap-1">
              <button
                ref={(el) => {
                  compareTabRefs.current[0] = el;
                }}
                id="evidence-tab-before"
                type="button"
                role="tab"
                aria-selected={mobileCompareTab === 'before'}
                aria-controls="evidence-panel-before"
                tabIndex={mobileCompareTab === 'before' ? 0 : -1}
                onClick={() => {
                  setMobileCompareTab('before');
                  if (beforeEv) handleSelectEvidence(beforeEv);
                }}
                onKeyDown={(e) => {
                  const nextIdx = getRovingIndex(e.key, 0, 2, 'horizontal');
                  if (nextIdx === null) return;
                  e.preventDefault();
                  const nextTab = nextIdx === 0 ? 'before' : 'after';
                  setMobileCompareTab(nextTab);
                  const nextEv = nextTab === 'before' ? beforeEv : afterEv;
                  if (nextEv) handleSelectEvidence(nextEv);
                  compareTabRefs.current[nextIdx]?.focus();
                }}
                className={mobileCompareTab === 'before' ? 'sr-tab-active' : 'sr-tab'}
              >
                Antes
              </button>
              <button
                ref={(el) => {
                  compareTabRefs.current[1] = el;
                }}
                id="evidence-tab-after"
                type="button"
                role="tab"
                aria-selected={mobileCompareTab === 'after'}
                aria-controls="evidence-panel-after"
                tabIndex={mobileCompareTab === 'after' ? 0 : -1}
                onClick={() => {
                  setMobileCompareTab('after');
                  if (afterEv) handleSelectEvidence(afterEv);
                }}
                onKeyDown={(e) => {
                  const nextIdx = getRovingIndex(e.key, 1, 2, 'horizontal');
                  if (nextIdx === null) return;
                  e.preventDefault();
                  const nextTab = nextIdx === 0 ? 'before' : 'after';
                  setMobileCompareTab(nextTab);
                  const nextEv = nextTab === 'before' ? beforeEv : afterEv;
                  if (nextEv) handleSelectEvidence(nextEv);
                  compareTabRefs.current[nextIdx]?.focus();
                }}
                className={mobileCompareTab === 'after' ? 'sr-tab-active' : 'sr-tab'}
              >
                Depois
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* BEFORE */}
              <div
                id="evidence-panel-before"
                role={isNarrow ? 'tabpanel' : undefined}
                aria-labelledby={isNarrow ? 'evidence-tab-before' : undefined}
                className={mobileCompareTab === 'after' ? 'hidden sm:block' : 'block'}
              >
                <article
                  className={`h-full rounded-lg border overflow-hidden sr-surface-subtle flex flex-col ${
                    beforeEv && selectedEvidence?.id === beforeEv.id
                      ? 'border-sr-primary ring-1 ring-sr-primary'
                      : 'border-sr-border'
                  }`}
                >
                  <div className="px-3 py-1.5 border-b border-sr-border flex items-center justify-between gap-2">
                    <span className="text-[12px] font-semibold text-sr-text">Antes</span>
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[12px] text-sr-muted tabular-nums">
                        {beforeEv ? formatTimePtBR(beforeEv.capturedAt) : '--:--'}
                      </span>
                      {beforeEv && (
                        <button
                          type="button"
                          onClick={() => setZoomEvidence(beforeEv)}
                          aria-label="Ampliar foto Antes"
                          className="sr-btn-secondary min-w-[44px] min-h-[36px] px-2 text-[12px]"
                        >
                          <ZoomIn className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                  {beforeEv ? (
                    <button
                      type="button"
                      onClick={() => handleSelectEvidence(beforeEv)}
                      aria-pressed={selectedEvidence?.id === beforeEv.id}
                      className="text-left flex-1 flex flex-col cursor-pointer focus-visible:outline-none"
                    >
                      <EvidenceImage
                        evidence={beforeEv}
                        alt={`Antes: ${beforeEv.caption}`}
                        className="w-full h-52 object-cover"
                      />
                      <div className="p-2.5 text-[12px] text-sr-text">{beforeEv.caption}</div>
                    </button>
                  ) : (
                    <div className="h-52 flex items-center justify-center text-[13px] text-sr-muted p-4 text-center">
                      Nenhuma foto marcada como &ldquo;Antes&rdquo;.
                    </div>
                  )}
                </article>
              </div>

              {/* AFTER */}
              <div
                id="evidence-panel-after"
                role={isNarrow ? 'tabpanel' : undefined}
                aria-labelledby={isNarrow ? 'evidence-tab-after' : undefined}
                className={mobileCompareTab === 'before' ? 'hidden sm:block' : 'block'}
              >
                <article
                  className={`h-full rounded-lg border overflow-hidden sr-surface-subtle flex flex-col ${
                    afterEv && selectedEvidence?.id === afterEv.id
                      ? 'border-sr-primary ring-1 ring-sr-primary'
                      : 'border-sr-border'
                  }`}
                >
                  <div className="px-3 py-1.5 border-b border-sr-border flex items-center justify-between gap-2">
                    <span className="text-[12px] font-semibold text-sr-text">Depois</span>
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[12px] text-sr-muted tabular-nums">
                        {afterEv ? formatTimePtBR(afterEv.capturedAt) : '--:--'}
                      </span>
                      {afterEv && (
                        <button
                          type="button"
                          onClick={() => setZoomEvidence(afterEv)}
                          aria-label="Ampliar foto Depois"
                          className="sr-btn-secondary min-w-[44px] min-h-[36px] px-2 text-[12px]"
                        >
                          <ZoomIn className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                  {afterEv ? (
                    <button
                      type="button"
                      onClick={() => handleSelectEvidence(afterEv)}
                      aria-pressed={selectedEvidence?.id === afterEv.id}
                      className="text-left flex-1 flex flex-col cursor-pointer focus-visible:outline-none"
                    >
                      <EvidenceImage
                        evidence={afterEv}
                        alt={`Depois: ${afterEv.caption}`}
                        className="w-full h-52 object-cover"
                      />
                      <div className="p-2.5 text-[12px] text-sr-text">{afterEv.caption}</div>
                    </button>
                  ) : (
                    <div className="h-52 flex items-center justify-center text-[13px] text-sr-muted p-4 text-center">
                      Nenhuma foto marcada como &ldquo;Depois&rdquo;.
                    </div>
                  )}
                </article>
              </div>
            </div>

            <div className="pt-3 border-t border-sr-border-subtle flex flex-col gap-2">
              <span className="text-[12px] font-semibold text-sr-muted">
                Todas as evidências deste registro ({record.evidences.length})
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {record.evidences.map((ev) => (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => handleSelectEvidence(ev)}
                    className={`text-left rounded-md overflow-hidden border ${
                      selectedEvidence?.id === ev.id
                        ? 'border-sr-primary ring-1 ring-sr-primary'
                        : 'border-sr-border'
                    }`}
                  >
                    <EvidenceImage
                      evidence={ev}
                      alt={ev.caption}
                      className="w-full h-20 object-cover"
                    />
                    <div className="px-2 py-1.5 text-[11px] font-semibold sr-surface-subtle text-sr-text">
                      {ev.role === 'before'
                        ? 'Antes'
                        : ev.role === 'after'
                          ? 'Depois'
                          : 'Anexo'}{' '}
                      · {ev.includeInA4 ? 'No A4' : 'ZIP'}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </>
        ) : (
          <p className="text-[14px] text-sr-muted">
            Selecione ou crie um registro para gerenciar evidências.
          </p>
        )}
      </section>

      {/* Right: Non-destructive Caption & Metadata Inspector */}
      <aside className="lg:col-span-5 sr-card p-4 sm:p-5 flex flex-col gap-4 h-fit min-w-0">
        <div className="flex items-center justify-between border-b border-sr-border-subtle pb-3">
          <h2 className="font-headline text-[16px] font-semibold text-sr-text">
            Detalhe da evidência selecionada
          </h2>
          <span className="sr-badge-success inline-flex items-center gap-1 px-2 py-1 rounded-sm text-[12px] font-semibold whitespace-nowrap shrink-0">
            <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Original intacto</span>
          </span>
        </div>

        {selectedEvidence && record ? (
          <div className="flex flex-col gap-3">
            <details className="rounded-md sr-surface-subtle p-2.5">
              <summary className="cursor-pointer min-h-[44px] flex items-center text-[12px] font-semibold text-sr-text">
                Detalhes técnicos e integridade (SHA-256)
              </summary>
              <div className="grid grid-cols-2 gap-3 pt-2.5 mt-2 border-t border-sr-border-subtle">
                <div>
                  <span className="text-[11px] font-semibold text-sr-muted block">
                    Arquivo original
                  </span>
                  <span className="font-mono text-[12px] text-sr-text break-all">
                    {selectedEvidence.originalFileName}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] font-semibold text-sr-muted block">
                    Origem do horário
                  </span>
                  <span className="font-mono text-[12px] text-sr-text">
                    {selectedEvidence.timestampOrigin}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] font-semibold text-sr-muted block">
                    Dimensões / Tamanho
                  </span>
                  <span className="font-mono text-[12px] text-sr-text tabular-nums">
                    {selectedEvidence.width}×{selectedEvidence.height} ·{' '}
                    {selectedEvidence.sizeBytes > 0
                      ? formatBytes(selectedEvidence.sizeBytes)
                      : 'Demo'}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] font-semibold text-sr-muted block">
                    SHA-256
                  </span>
                  <span className="font-mono text-[12px] text-sr-text tabular-nums">
                    {shortHash(selectedEvidence.sha256)}
                  </span>
                </div>
              </div>
            </details>

            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-semibold text-sr-text">Classificação</span>
              <select
                value={selectedEvidence.role}
                onChange={(e) =>
                  void handleRoleChange(selectedEvidence, e.target.value as FieldEvidenceRole)
                }
                className="sr-input px-3 text-[14px]"
              >
                <option value="before">Antes</option>
                <option value="after">Depois</option>
                <option value="annex">Anexo complementar</option>
              </select>
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-semibold text-sr-text">
                Legenda para o relatório (salva em cópia)
              </span>
              <textarea
                rows={3}
                value={captionDraft}
                onChange={(e) => setCaptionDraft(e.target.value)}
                className="sr-input p-2.5 text-[14px]"
              />
            </label>

            <label className="flex items-center justify-between gap-4 min-h-[44px] cursor-pointer">
              <span className="text-[13px] text-sr-text">
                Incluir no relatório principal A4 (máx. 2 fotos)
              </span>
              <input
                type="checkbox"
                checked={selectedEvidence.includeInA4}
                onChange={() => void handleToggleIncludeA4(selectedEvidence)}
                className="w-5 h-5"
              />
            </label>

            {errorNotice && (
              <div role="alert" className="p-2.5 rounded-md sr-badge-danger text-[12px]">
                {errorNotice}
              </div>
            )}

            {savedNotice && (
              <div role="status" aria-live="polite" className="p-2.5 rounded-md sr-badge-success text-[12px]">
                {savedNotice}
              </div>
            )}

            <div className="flex flex-wrap gap-2 pt-2">
              <button
                type="button"
                onClick={() => void handleSaveCaption()}
                className="sr-btn-primary flex-1 text-[13px]"
              >
                Salvar legenda na cópia
              </button>
              <button
                type="button"
                onClick={() => onOpenEditor(record.id)}
                className="sr-btn-secondary text-[13px]"
              >
                Ir para prévia A4
              </button>
            </div>

            <div className="flex flex-wrap gap-2 pt-2 border-t border-sr-border-subtle">
              <button
                type="button"
                onClick={() => setZoomEvidence(selectedEvidence)}
                className="sr-btn-secondary text-[12px]"
              >
                <ZoomIn className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Ampliar</span>
              </button>
              <button
                type="button"
                onClick={() => void handleDownloadSanitized(selectedEvidence)}
                className="sr-btn-secondary flex-1 text-[12px]"
              >
                <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Baixar cópia sem EXIF</span>
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteEvidence(selectedEvidence)}
                className="sr-btn-danger-outline text-[12px]"
              >
                <Trash2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Remover</span>
              </button>
            </div>
          </div>
        ) : (
          <p className="text-[14px] text-sr-muted">Nenhuma evidência selecionada.</p>
        )}
      </aside>

      <EvidenceZoomModal evidence={zoomEvidence} onClose={() => setZoomEvidence(null)} />
    </div>
  );
}
