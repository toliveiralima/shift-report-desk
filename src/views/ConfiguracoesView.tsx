import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  FileArchive,
  Github,
  Globe,
  HardDriveDownload,
  Info,
  Mail,
  Monitor,
  Moon,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Sun,
  Upload,
} from 'lucide-react';
import { ConfirmModal } from '../components/ConfirmModal.tsx';
import { SafetyFooter } from '../components/SafetyFooter.tsx';
import {
  mergeShiftRecordDatabases,
  parseAndValidateBackup,
  validateBackupFileSize,
} from '../lib/domain.ts';
import { shortHash } from '../lib/field/crypto.ts';
import { UI_TEXT } from '../lib/i18n.ts';
import type { PwaRuntimeState } from '../lib/pwa.ts';
import type { ExportDownloadResult } from '../lib/storage.ts';
import { resolveTheme } from '../lib/theme.ts';
import {
  TIMEZONE_OPTIONS,
  type AppSettings,
  type BackupPackage,
  type LanguageId,
  type RestorePreview,
  type ShiftRecordDatabase,
  type ThemeMode,
  type TimezoneId,
} from '../types/shift.ts';

export interface UnifiedRestoreCandidate {
  kind: 'shift-json' | 'field-archive';
  fileName: string;
  shiftPackage?: BackupPackage;
  fieldPreview?: RestorePreview;
  mergeConflicts: string[];
  skippedShiftIdsCount: number;
  addedCounts: {
    shifts: number;
    occurrences: number;
    pendingItems: number;
    handovers: number;
    fieldRecords: number;
    fieldDrafts: number;
  };
}

interface ConfiguracoesViewProps {
  db: ShiftRecordDatabase;
  settings: AppSettings;
  counts: {
    shifts: number;
    occurrences: number;
    pendingItems: number;
    handovers: number;
    interventions: number;
    evidences: number;
    reports: number;
    fieldRecords?: number;
  };
  onSaveSettings: (patch: Partial<AppSettings>) => void;
  onDownloadBackup: () => ExportDownloadResult;
  onDownloadFullBackupZip: () => Promise<ExportDownloadResult>;
  onRestoreBackup: (pkg: BackupPackage) => Promise<{ ok: boolean; error: string | null }>;
  onApplyUnifiedRestore: (
    candidate: UnifiedRestoreCandidate,
    mode: 'merge' | 'replace',
  ) => Promise<{ ok: boolean; error: string | null; summary?: string }>;
  canUndoRestore: boolean;
  onUndoRestore: () => Promise<{ ok: boolean; error: string | null }>;
  onResetDemoData: () => void;
  demoCounts: {
    shifts: number;
    occurrences: number;
    pendingItems: number;
    handovers: number;
    fieldRecords: number;
    fieldDrafts: number;
    total: number;
  };
  onRemoveDemoOnly: () => number;
  pwa: PwaRuntimeState;
  onRequestApplyUpdate: () => void;
  onDirtyChange: (dirty: boolean) => void;
}

export function ConfiguracoesView({
  db,
  settings,
  counts,
  onSaveSettings,
  onDownloadBackup,
  onDownloadFullBackupZip,
  onApplyUnifiedRestore,
  canUndoRestore,
  onUndoRestore,
  onResetDemoData,
  demoCounts,
  onRemoveDemoOnly,
  pwa,
  onRequestApplyUpdate,
  onDirtyChange,
}: ConfiguracoesViewProps) {
  const [timezone, setTimezone] = useState<TimezoneId>(settings.timezone);
  const [defaultNightSchedule, setDefaultNightSchedule] = useState(
    settings.defaultNightSchedule,
  );
  const [defaultArea, setDefaultArea] = useState(settings.defaultArea);
  const [language, setLanguage] = useState<LanguageId>(settings.language);
  const [theme, setTheme] = useState<ThemeMode>(settings.theme);
  const t = UI_TEXT[settings.language];

  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pendingCandidate, setPendingCandidate] = useState<UnifiedRestoreCandidate | null>(null);
  const [removeDemoModalOpen, setRemoveDemoModalOpen] = useState(false);
  const [restoreMode, setRestoreMode] = useState<'merge' | 'replace'>('merge');
  const [zipBusy, setZipBusy] = useState(false);
  const [resetModalOpen, setResetModalOpen] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>(() =>
    resolveTheme(settings.theme),
  );
  const appVersion = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.0.0';

  // Sync theme pill & resolved dark/light state if changed via sidebar/header quick toggle or OS change
  useEffect(() => {
    setTheme(settings.theme);
    setResolvedTheme(resolveTheme(settings.theme));
    if (settings.theme !== 'system' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onSystemChange = () => setResolvedTheme(resolveTheme('system', mq.matches));
    mq.addEventListener('change', onSystemChange);
    return () => mq.removeEventListener('change', onSystemChange);
  }, [settings.theme]);

  const handleSelectTheme = (nextTheme: ThemeMode) => {
    setTheme(nextTheme);
    // Apply and persist immediately without touching operational records or form drafts
    onSaveSettings({ theme: nextTheme });
    const label =
      nextTheme === 'light'
        ? 'Claro'
        : nextTheme === 'dark'
          ? 'Escuro'
          : 'Sistema';
    setErrorMsg(null);
    setFeedback(`Tema "${label}" aplicado e salvo localmente sem alterar nenhum registro.`);
  };

  const handleSavePrefs = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveSettings({
      timezone,
      defaultNightSchedule: defaultNightSchedule.trim() || '22:00 → 06:00',
      defaultArea: defaultArea.trim() || 'Unidade Utilidades / Linha 02',
      language,
      theme,
    });
    setErrorMsg(null);
    setFeedback('Preferências de aparência, fuso, turno e idioma salvas localmente no IndexedDB.');
    onDirtyChange(false);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const lowerName = file.name.toLowerCase();
      if (lowerName.endsWith('.zip')) {
        const { parseAndVerifyBackupFile } = await import('../lib/field/export.ts');
        const preview = await parseAndVerifyBackupFile(file);
        const dryMerge = preview.manifest.shiftDatabase
          ? mergeShiftRecordDatabases(db, preview.manifest.shiftDatabase)
          : null;
        const fieldAddedCount = preview.manifest.records.filter(
          (r) => !(db.fieldRecords ?? []).some((cur) => cur.id === r.id),
        ).length;
        const fieldDraftAddedCount = preview.manifest.drafts.filter(
          (d) =>
            !(db.fieldDrafts ?? []).some((cur) => cur.id === d.id) &&
            !(db.fieldRecords ?? []).some((cur) => cur.id === d.id),
        ).length;

        setPendingCandidate({
          kind: 'field-archive',
          fileName: file.name,
          fieldPreview: preview,
          mergeConflicts: dryMerge?.conflicts ?? [],
          skippedShiftIdsCount:
            (dryMerge?.skippedDuplicateIds.length ?? 0) +
            preview.duplicateIds.length +
            preview.duplicateDraftIds.length,
          addedCounts: {
            shifts: dryMerge?.addedCounts.shifts ?? 0,
            occurrences: dryMerge?.addedCounts.occurrences ?? 0,
            pendingItems: dryMerge?.addedCounts.pendingItems ?? 0,
            handovers: dryMerge?.addedCounts.handovers ?? 0,
            fieldRecords: fieldAddedCount,
            fieldDrafts: fieldDraftAddedCount,
          },
        });
        setRestoreMode('merge');
        setErrorMsg(null);
        return;
      }

      if (file.size <= 0) {
        throw new Error('O arquivo JSON selecionado está vazio.');
      }
      if (file.size > 10 * 1024 * 1024) {
        throw new Error('O arquivo JSON de backup excede o limite máximo de 10 MB.');
      }
      const text = await file.text();
      let parsedObj: { app?: unknown } | null = null;
      try {
        parsedObj = JSON.parse(text) as { app?: unknown };
      } catch {
        throw new Error('Arquivo JSON inválido ou malformado.');
      }

      if (parsedObj?.app === 'Field OnePage Report' || parsedObj?.app === 'Shift Report Desk') {
        const { parseAndVerifyBackupFile } = await import('../lib/field/export.ts');
        const preview = await parseAndVerifyBackupFile(file);
        const fieldAddedCount = preview.manifest.records.filter(
          (r) => !(db.fieldRecords ?? []).some((cur) => cur.id === r.id),
        ).length;
        const fieldDraftAddedCount = preview.manifest.drafts.filter(
          (d) =>
            !(db.fieldDrafts ?? []).some((cur) => cur.id === d.id) &&
            !(db.fieldRecords ?? []).some((cur) => cur.id === d.id),
        ).length;

        setPendingCandidate({
          kind: 'field-archive',
          fileName: file.name,
          fieldPreview: preview,
          mergeConflicts: [],
          skippedShiftIdsCount:
            preview.duplicateIds.length + preview.duplicateDraftIds.length,
          addedCounts: {
            shifts: 0,
            occurrences: 0,
            pendingItems: 0,
            handovers: 0,
            fieldRecords: fieldAddedCount,
            fieldDrafts: fieldDraftAddedCount,
          },
        });
        setRestoreMode('merge');
        setErrorMsg(null);
        return;
      }

      validateBackupFileSize(file.size);
      const validated = parseAndValidateBackup(text);
      const dryMerge = mergeShiftRecordDatabases(db, validated.data);
      setPendingCandidate({
        kind: 'shift-json',
        fileName: file.name,
        shiftPackage: validated,
        mergeConflicts: dryMerge.conflicts,
        skippedShiftIdsCount: dryMerge.skippedDuplicateIds.length,
        addedCounts: dryMerge.addedCounts,
      });
      setRestoreMode('merge');
      setErrorMsg(null);
    } catch (err) {
      setPendingCandidate(null);
      setFeedback(null);
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Não foi possível validar o arquivo de backup selecionado.',
      );
    }
  };

  const handleConfirmRestore = async () => {
    if (!pendingCandidate) return;
    const candidate = pendingCandidate;
    const modeToRun = restoreMode;
    const res = await onApplyUnifiedRestore(candidate, modeToRun);
    setPendingCandidate(null);
    if (!res.ok) {
      setFeedback(null);
      setErrorMsg(
        res.error ??
          'Não foi possível gravar a restauração no armazenamento local.',
      );
      return;
    }

    if (candidate.shiftPackage && modeToRun === 'replace') {
      const s = candidate.shiftPackage.data.settings;
      setTimezone(s.timezone);
      setDefaultNightSchedule(s.defaultNightSchedule);
      setDefaultArea(s.defaultArea);
      setLanguage(s.language);
      setTheme(s.theme);
    } else if (
      candidate.fieldPreview?.manifest.shiftDatabase &&
      modeToRun === 'replace'
    ) {
      const s = candidate.fieldPreview.manifest.shiftDatabase.settings;
      setTimezone(s.timezone);
      setDefaultNightSchedule(s.defaultNightSchedule);
      setDefaultArea(s.defaultArea);
      setLanguage(s.language);
      setTheme(s.theme);
    }

    setFeedback(
      res.summary ??
        'Restauração concluída com validação e histórico de reversão preservado.',
    );
    setErrorMsg(null);
  };

  const handleUndoRestoreClick = async () => {
    const res = await onUndoRestore();
    if (!res.ok) {
      setFeedback(null);
      setErrorMsg(res.error ?? 'Não foi possível desfazer a restauração.');
      return;
    }
    setErrorMsg(null);
    setFeedback('Estado anterior à restauração restaurado localmente.');
  };

  const handleConfirmReset = () => {
    onResetDemoData();
    setResetModalOpen(false);
    setErrorMsg(null);
    setFeedback('Dados fictícios rotulados de demonstração restaurados no IndexedDB.');
  };

  return (
    <>
      <header className="sr-card p-4 sm:p-6 flex flex-col gap-1">
        <h1 className="font-headline text-[22px] sm:text-[24px] font-bold text-sr-text">
          {t.settingsTitle}
        </h1>
        <p className="text-[14px] text-sr-muted leading-relaxed">
          {t.settingsSubtitle}
        </p>
      </header>

      {feedback && (
        <div
          role="status"
          aria-live="polite"
          className="p-4 rounded-xl sr-badge-success flex items-center gap-2 text-[13px] font-semibold"
        >
          <CheckCircle2 className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span>{feedback}</span>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="p-4 rounded-xl sr-badge-danger flex items-center gap-2 text-[13px] font-semibold"
        >
          <AlertTriangle className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left 6 cols: Appearance + Preferences */}
        <section className="lg:col-span-6 sr-card p-4 sm:p-6 flex flex-col gap-5 min-w-0">
          <div className="flex flex-col gap-2">
            <h2 className="font-headline text-[20px] font-semibold text-sr-text">
              {t.appearanceTitle}
            </h2>
            <p className="text-[13px] text-sr-muted leading-relaxed">
              O modo escuro usa preto real (<code className="font-mono">#000000</code>) e escalas de cinza neutras (<code className="font-mono">#121212</code> / <code className="font-mono">#181818</code>) com azul royal (<code className="font-mono">#4169E1</code>) apenas para foco, links e ações principais. Alterar o tema não apaga turnos nem rascunhos.
            </p>
            <div
              role="group"
              aria-label="Selecionar tema da interface"
              className="grid grid-cols-3 gap-1.5 sm:gap-2 pt-1"
            >
              {(
                [
                  { id: 'light' as ThemeMode, label: t.themeLight, Icon: Sun },
                  { id: 'dark' as ThemeMode, label: t.themeDark, Icon: Moon },
                  { id: 'system' as ThemeMode, label: t.themeSystem, Icon: Monitor },
                ] as const
              ).map(({ id, label, Icon }) => {
                const active = theme === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => handleSelectTheme(id)}
                    aria-pressed={active}
                    className={`${
                      active ? 'sr-tab-active' : 'sr-tab'
                    } flex-col sm:flex-row gap-1 sm:gap-1.5 px-2 sm:px-3 py-2 text-[12px] sm:text-[13px] min-w-0`}
                  >
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="border-t border-sr-border-subtle pt-4 flex flex-col gap-4">
            <h2 className="font-headline text-[20px] font-semibold text-sr-text">
              {t.preferencesTitle}
            </h2>
            <form onSubmit={handleSavePrefs} className="flex flex-col gap-4">
              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-semibold text-sr-text">
                  {t.explicitTimezone}
                </span>
                <select
                  value={timezone}
                  onChange={(e) => {
                    setTimezone(e.target.value as TimezoneId);
                    onDirtyChange(true);
                  }}
                  className="sr-input px-4 font-mono text-[13px]"
                >
                  {TIMEZONE_OPTIONS.map((tz) => (
                    <option key={tz.id} value={tz.id}>
                      {tz.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-semibold text-sr-text">
                  {t.defaultNightSchedule}
                </span>
                <input
                  type="text"
                  value={defaultNightSchedule}
                  onChange={(e) => {
                    setDefaultNightSchedule(e.target.value);
                    onDirtyChange(true);
                  }}
                  className="sr-input px-4 font-mono text-[13px] tabular-nums"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-semibold text-sr-text">
                  {t.defaultArea}
                </span>
                <input
                  type="text"
                  value={defaultArea}
                  onChange={(e) => {
                    setDefaultArea(e.target.value);
                    onDirtyChange(true);
                  }}
                  className="sr-input px-4 text-[14px]"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-semibold text-sr-text">
                  {t.interfaceLanguage}
                </span>
                <select
                  value={language}
                  onChange={(e) => {
                    setLanguage(e.target.value as LanguageId);
                    onDirtyChange(true);
                  }}
                  className="sr-input px-4 text-[14px]"
                >
                  <option value="pt-BR">Português (Brasil) — PT-BR</option>
                  <option value="en">English (Interface parcial) — EN</option>
                </select>
              </label>

              <button type="submit" className="sr-btn-primary text-[14px]">
                <Save className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
                <span>{t.savePreferences}</span>
              </button>
            </form>
          </div>
        </section>

        {/* Right 6 cols: Backup & Restore + Limitations/Roadmap */}
        <section className="lg:col-span-6 flex flex-col gap-4 min-w-0">
          <article className="sr-card p-4 sm:p-6 flex flex-col gap-4">
            <h2 className="font-headline text-[20px] font-semibold text-sr-text">
              {t.backupSectionTitle}
            </h2>
            <p className="text-[14px] leading-relaxed text-sr-muted">
              Exporte turnos, ocorrências, pendências, passagens, relatórios A4 e fotos de evidência com hash SHA-256 em pacote <code className="font-mono">.zip</code> completo ou JSON versionado. A restauração aceita backups legados de ambos os sistemas com pré-visualização e escolha explícita entre mesclar ou substituir.
            </p>
            <div className="p-3 rounded-md sr-surface-subtle font-mono text-[12px] tabular-nums text-sr-muted flex flex-col gap-1">
              <span>
                Armazenados: {counts.shifts} turnos · {counts.occurrences}{' '}
                ocorrências · {counts.pendingItems} pendências · {counts.handovers}{' '}
                passagens · {counts.fieldRecords ?? counts.reports} relatórios A4
              </span>
              {settings.lastBackupAt && (
                <span>
                  Último backup ZIP: {new Date(settings.lastBackupAt).toLocaleString('pt-BR')}
                  {settings.lastBackupHash ? ` · SHA-256 ${shortHash(settings.lastBackupHash)}` : ''}
                </span>
              )}
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json,.zip,application/zip"
              className="hidden"
              onChange={handleFileChange}
            />

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={zipBusy}
                onClick={async () => {
                  setZipBusy(true);
                  const res = await onDownloadFullBackupZip();
                  setZipBusy(false);
                  if (!res.ok) {
                    setFeedback(null);
                    setErrorMsg(
                      res.error ?? 'Falha ao gerar o pacote ZIP de backup.',
                    );
                  } else {
                    setErrorMsg(null);
                    setFeedback(
                      'Backup completo (.ZIP) com SHA-256 e fotos de evidência baixado localmente.',
                    );
                  }
                }}
                className="sr-btn-primary text-[13px] whitespace-nowrap"
              >
                <FileArchive className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
                <span>{zipBusy ? 'Compactando ZIP...' : 'Gerar Backup Completo (.ZIP)'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const res = onDownloadBackup();
                  if (!res.ok) {
                    setFeedback(null);
                    setErrorMsg(
                      res.error ?? 'Falha ao gerar o arquivo de backup JSON.',
                    );
                  } else {
                    setErrorMsg(null);
                    setFeedback(
                      'Backup JSON versionado baixado localmente (schema v3).',
                    );
                  }
                }}
                className="sr-btn-secondary text-[13px] whitespace-nowrap"
              >
                <Download className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
                <span>Gerar Backup JSON</span>
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="sr-btn-danger-outline text-[13px] whitespace-nowrap"
              >
                <Upload className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
                <span>Restaurar (.ZIP / .JSON)</span>
              </button>

              {canUndoRestore && (
                <button
                  type="button"
                  onClick={handleUndoRestoreClick}
                  className="sr-btn-secondary text-[13px] whitespace-nowrap"
                >
                  <RotateCcw className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Desfazer restauração</span>
                </button>
              )}

              {demoCounts.total > 0 && (
                <button
                  type="button"
                  onClick={() => setRemoveDemoModalOpen(true)}
                  className="sr-btn-danger-outline text-[13px] whitespace-nowrap"
                >
                  <span>Remover apenas demo ({demoCounts.total})</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setResetModalOpen(true)}
                className="sr-btn-secondary text-[13px] whitespace-nowrap"
              >
                <RotateCcw className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Restaurar dados demo</span>
              </button>
            </div>
          </article>

          <article className="sr-card p-4 sm:p-6 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <HardDriveDownload
                  className="w-[18px] h-[18px] text-sr-link shrink-0"
                  aria-hidden="true"
                />
                <h2 className="text-[16px] font-semibold text-sr-text">
                  {t.pwaSectionTitle}
                </h2>
              </div>
              {pwa.offlineReady ? (
                <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-sr-success">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Offline pronto (SW ativo)</span>
                </span>
              ) : !pwa.isProductionBuild ? (
                <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-sr-muted">
                  <span>Modo dev (SW inativo)</span>
                </span>
              ) : pwa.swStatus === 'error' || pwa.swStatus === 'unsupported' ? (
                <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-sr-danger">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>SW indisponível</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-sr-warning">
                  <span>Cache offline pendente</span>
                </span>
              )}
            </div>

            <p className="text-[13px] leading-relaxed text-sr-muted">
              Os dados continuam salvos no <strong>IndexedDB</strong> deste navegador. Em builds de produção, o <strong>Service Worker</strong> faz precache versionado do shell e dos chunks da aplicação para permitir abertura e exportação CSV/JSON/PDF mesmo sem rede.
            </p>

            <div className="p-3 rounded-md sr-surface-subtle font-mono text-[12px] flex flex-col gap-1 text-sr-muted">
              <span>
                Rede: {pwa.isOnline ? 'Conectada' : 'Offline (sem rede)'} · Service Worker:{' '}
                {pwa.offlineReady
                  ? `Ativo (${pwa.cachedAssetCount}/${pwa.totalAssetCount} arquivos em cache)`
                  : !pwa.isProductionBuild
                    ? 'Desativado em desenvolvimento/HMR'
                    : pwa.totalAssetCount > 0 && pwa.cachedAssetCount < pwa.totalAssetCount
                      ? `Incompleto (${pwa.cachedAssetCount}/${pwa.totalAssetCount} arquivos em cache)`
                      : pwa.swStatus}
              </span>
              {pwa.cacheVersion && <span>Versão do cache: {pwa.cacheVersion}</span>}
              {pwa.errorMessage && (
                <span className="text-sr-danger font-sans font-semibold">
                  {pwa.errorMessage}
                </span>
              )}
            </div>

            {pwa.isInstalled ? (
              <div className="p-3 rounded-md sr-badge-success text-[12px] font-semibold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Aplicativo em execução no modo instalado (standalone).</span>
              </div>
            ) : pwa.isProductionBuild && !pwa.canPromptInstall ? (
              <div className="p-3 rounded-md sr-badge-info text-[12px] leading-relaxed">
                <strong>Atalho de instalação disponível no navegador:</strong>{' '}
                o manifesto e os ícones <code className="font-mono">192×192</code> / <code className="font-mono">512×512</code> estão ativos. Quando suportado pelo navegador, a instalação pode ser acionada pelo menu da barra de endereço.
              </div>
            ) : null}

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={!pwa.isProductionBuild || pwa.isChecking}
                onClick={() => void pwa.checkForUpdates()}
                className="sr-btn-secondary text-[13px] whitespace-nowrap"
              >
                <RefreshCw
                  className={`w-4 h-4 shrink-0 ${pwa.isChecking ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>
                  {pwa.isChecking
                    ? 'Verificando cache...'
                    : 'Verificar cache / atualização'}
                </span>
              </button>

              {pwa.updateAvailable && (
                <button
                  type="button"
                  onClick={onRequestApplyUpdate}
                  className="sr-btn-primary text-[13px] whitespace-nowrap"
                >
                  <RefreshCw className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Atualizar agora</span>
                </button>
              )}

              {pwa.canPromptInstall && !pwa.isInstalled && (
                <button
                  type="button"
                  onClick={() => void pwa.promptInstall()}
                  className="sr-btn-primary text-[13px] whitespace-nowrap"
                >
                  <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Instalar aplicativo</span>
                </button>
              )}
            </div>
          </article>

          <article className="sr-card p-4 sm:p-6 flex flex-col gap-2">
            <div className="flex items-center gap-1.5">
              <Info
                className="w-[18px] h-[18px] text-sr-link shrink-0"
                aria-hidden="true"
              />
              <h2 className="text-[16px] font-semibold text-sr-text">
                {t.scopePrivacyTitle}
              </h2>
            </div>
            <ul className="list-disc pl-5 text-[12px] leading-relaxed text-sr-muted flex flex-col gap-1">
              <li>
                <strong>Armazenamento local (IndexedDB) vs. cache de arquivos (SW):</strong> turnos, pendências e fotos residem apenas no IndexedDB deste navegador (sem sincronização em servidor). O Service Worker em produção cacheia os arquivos estáticos da própria origem; fontes externas não são cacheadas.
              </li>
              <li>
                <strong>Limpar cache vs. excluir dados do site:</strong> limpar apenas o cache de arquivos remove o cache do Service Worker (recriado ao visitar online), sem apagar o IndexedDB; excluir dados do site remove todos os registros não exportados. Faça backup regularmente.
              </li>
              <li>
                Nomes de abertura, entrega e recebimento são declarados localmente; não há autenticação em servidor, assinatura digital nem telemetria.
              </li>
            </ul>
          </article>

          <article
            aria-labelledby="about-section-title"
            className="sr-card p-4 sm:p-6 flex flex-col gap-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <img
                  src="/brand/simbolo-color.svg"
                  alt=""
                  width={28}
                  height={28}
                  className="w-7 h-7 shrink-0 rounded-md"
                />
                <div className="flex flex-col min-w-0">
                  <h2
                    id="about-section-title"
                    className="text-[16px] font-semibold text-sr-text leading-tight"
                  >
                    {t.aboutTitle}
                  </h2>
                  <span className="font-mono text-[12px] text-sr-muted tabular-nums">
                    Versão {appVersion} · Uso local-first sem telemetria
                  </span>
                </div>
              </div>
            </div>

            <p className="text-[13px] leading-relaxed text-sr-text">
              Desenvolvido por <strong>Thiago Oliveira Lima</strong>. Desenvolvedor independente com experiência em manutenção industrial e desenvolvimento de soluções open source.
            </p>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <a
                href="https://github.com/toliveiralima"
                target="_blank"
                rel="noopener noreferrer"
                className="sr-link text-[13px] min-h-[44px] inline-flex items-center gap-1.5"
              >
                <Github className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>GitHub</span>
                <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              </a>
              <a
                href="https://toliveiralima.pages.dev/"
                target="_blank"
                rel="noopener noreferrer"
                className="sr-link text-[13px] min-h-[44px] inline-flex items-center gap-1.5"
              >
                <Globe className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Portfólio</span>
                <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              </a>
              <a
                href="mailto:toliveiralima.dev@outlook.com"
                className="sr-link text-[13px] min-h-[44px] inline-flex items-center gap-1.5"
              >
                <Mail className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Contato por e-mail</span>
              </a>
            </div>

            <div className="pt-3 border-t border-sr-border-subtle flex flex-wrap items-center justify-between gap-3">
              <span className="text-[12px] text-sr-muted">
                {t.developedBy} toliveiralima
              </span>
              <a
                href="https://toliveiralima.pages.dev/"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Portfólio de Thiago Oliveira Lima (toliveiralima.pages.dev)"
                className="inline-flex items-center min-h-[44px] px-1 rounded focus-visible:outline-2 focus-visible:outline-sr-primary focus-visible:outline-offset-2"
              >
                <img
                  src={
                    resolvedTheme === 'dark'
                      ? '/brand/developer/toliveiralima-wordmark-dark.svg'
                      : '/brand/developer/toliveiralima-wordmark-light.svg'
                  }
                  alt="toliveiralima"
                  width={568}
                  height={89}
                  className="h-5 sm:h-6 w-auto"
                />
              </a>
            </div>
          </article>
        </section>
      </div>

      {/* Unified Restore Preview & Conflict Resolution Modal */}
      <ConfirmModal
        open={Boolean(pendingCandidate)}
        title="Pré-visualização da Restauração Local"
        description={
          restoreMode === 'merge'
            ? 'Modo Mesclar: adiciona somente novos IDs e preserva todos os registros existentes. Um ponto de reversão será salvo antes de gravar.'
            : 'Modo Substituir: substitui os dados atuais pelo conteúdo validado do backup. Um ponto de reversão será salvo antes de gravar.'
        }
        confirmLabel={
          restoreMode === 'merge'
            ? 'Confirmar mesclagem segura'
            : 'Confirmar substituição total'
        }
        cancelLabel="Cancelar"
        destructive={restoreMode === 'replace'}
        confirmDisabled={Boolean(
          pendingCandidate?.fieldPreview &&
            !pendingCandidate.fieldPreview.fileHashesVerified,
        )}
        onCancel={() => setPendingCandidate(null)}
        onConfirm={handleConfirmRestore}
      >
        {pendingCandidate && (
          <div className="flex flex-col gap-3">
            <div className="p-3 rounded-md sr-surface-subtle font-mono text-[12px] flex flex-col gap-1">
              <span className="font-semibold text-sr-text truncate">
                Arquivo: {pendingCandidate.fileName}
              </span>
              {pendingCandidate.shiftPackage && (
                <>
                  <span>
                    Origem: Shift Record JSON (v{pendingCandidate.shiftPackage.schemaVersion})
                  </span>
                  <span>
                    Conteúdo: {pendingCandidate.shiftPackage.counts.shifts} turnos ·{' '}
                    {pendingCandidate.shiftPackage.counts.occurrences} ocorrências ·{' '}
                    {pendingCandidate.shiftPackage.counts.pendingItems} pendências ·{' '}
                    {pendingCandidate.shiftPackage.counts.fieldRecords ?? 0} relatórios A4
                  </span>
                </>
              )}
              {pendingCandidate.fieldPreview && (
                <>
                  <span>
                    Origem: {pendingCandidate.fieldPreview.manifest.app} (
                    {pendingCandidate.fieldPreview.sourceKind.toUpperCase()})
                  </span>
                  <span>
                    Relatórios A4: {pendingCandidate.fieldPreview.manifest.records.length} · Rascunhos:{' '}
                    {pendingCandidate.fieldPreview.manifest.drafts.length} · Fotos:{' '}
                    {pendingCandidate.fieldPreview.verifiedCount} verificadas
                  </span>
                  {pendingCandidate.fieldPreview.manifest.shiftDatabase && (
                    <span>
                      Turnos no ZIP:{' '}
                      {pendingCandidate.fieldPreview.manifest.shiftDatabase.shifts.length} ·
                      Pendências:{' '}
                      {pendingCandidate.fieldPreview.manifest.shiftDatabase.pendingItems.length}
                    </span>
                  )}
                </>
              )}
            </div>

            {pendingCandidate.fieldPreview && (
              <div
                className={`p-2.5 rounded-md text-[12px] flex items-start gap-2 ${
                  pendingCandidate.fieldPreview.fileHashesVerified
                    ? 'sr-badge-success'
                    : 'sr-badge-danger'
                }`}
              >
                <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  {pendingCandidate.fieldPreview.fileHashesVerified
                    ? `Integridade SHA-256 confirmada (${pendingCandidate.fieldPreview.verifiedCount} anexo(s)).`
                    : `Falha SHA-256: ${pendingCandidate.fieldPreview.failedFiles.join(', ')}`}
                </span>
              </div>
            )}

            {pendingCandidate.skippedShiftIdsCount > 0 && (
              <div className="p-2.5 rounded-md sr-badge-info text-[12px]">
                <strong>Deduplicação automática:</strong>{' '}
                {pendingCandidate.skippedShiftIdsCount} ID(s) já existente(s) não serão
                sobrescritos no modo Mesclar.
              </div>
            )}

            {pendingCandidate.mergeConflicts.length > 0 && (
              <div className="p-2.5 rounded-md sr-badge-warning text-[12px] flex flex-col gap-1">
                <strong>Conflitos de turno ativo detectados:</strong>
                {pendingCandidate.mergeConflicts.map((c, idx) => (
                  <span key={idx}>• {c}</span>
                ))}
              </div>
            )}

            {pendingCandidate.fieldPreview &&
              pendingCandidate.fieldPreview.orphanBlobRefs.length > 0 && (
                <div className="p-2.5 rounded-md sr-badge-warning text-[12px]">
                  Aviso: {pendingCandidate.fieldPreview.orphanBlobRefs.length} foto(s)
                  referenciada(s) não estão no pacote (use ZIP completo para
                  &ldquo;Substituir tudo&rdquo;).
                </div>
              )}

            <div className="flex flex-col gap-2">
              <span className="text-[12px] font-semibold text-sr-text">
                Estratégia de restauração:
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setRestoreMode('merge')}
                  aria-pressed={restoreMode === 'merge'}
                  className={`${
                    restoreMode === 'merge' ? 'sr-tab-active' : 'sr-tab'
                  } text-[12px] py-2`}
                >
                  Mesclar novos (Recomendado)
                </button>
                <button
                  type="button"
                  disabled={Boolean(
                    pendingCandidate.fieldPreview &&
                      pendingCandidate.fieldPreview.sourceKind === 'json' &&
                      pendingCandidate.fieldPreview.orphanBlobRefs.length > 0,
                  )}
                  onClick={() => setRestoreMode('replace')}
                  aria-pressed={restoreMode === 'replace'}
                  className={`${
                    restoreMode === 'replace' ? 'sr-tab-active' : 'sr-tab'
                  } text-[12px] py-2`}
                >
                  Substituir tudo
                </button>
              </div>
            </div>
          </div>
        )}
      </ConfirmModal>

      {/* Reset Demo Data Modal */}
      <ConfirmModal
        open={resetModalOpen}
        title="Restaurar dados fictícios de demonstração?"
        description="Todos os registros locais atuais serão substituídos pelos dados demo iniciais rotulados (Turno B Noturno, Turno A, OCC-410..412, PEND-104/105/102 e relatórios FOR-2026-0142..0140)."
        confirmLabel="Sim, restaurar demo"
        cancelLabel="Cancelar"
        destructive
        onCancel={() => setResetModalOpen(false)}
        onConfirm={handleConfirmReset}
      />

      {/* Remove ONLY Demo Records Modal */}
      <ConfirmModal
        open={removeDemoModalOpen}
        title={`Remover apenas dados demonstrativos (${demoCounts.total})?`}
        description={`Serão removidos exclusivamente registros fictícios rotulados (${demoCounts.shifts} turno(s), ${demoCounts.occurrences} ocorrência(s), ${demoCounts.pendingItems} pendência(s), ${demoCounts.handovers} passagem(ns), ${demoCounts.fieldRecords} relatório(s) A4). Seus registros reais serão preservados integralmente e é possível desfazer logo em seguida.`}
        confirmLabel="Remover dados demo"
        cancelLabel="Cancelar"
        destructive
        onCancel={() => setRemoveDemoModalOpen(false)}
        onConfirm={() => {
          const removedTotal = onRemoveDemoOnly();
          setRemoveDemoModalOpen(false);
          setErrorMsg(null);
          setFeedback(
            `${removedTotal} registro(s) demonstrativo(s) removido(s). Todos os registros operacionais reais foram preservados.`,
          );
        }}
      />

      <SafetyFooter timezone={settings.timezone} language={settings.language} />
    </>
  );
}
