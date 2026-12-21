import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { AppShell } from './components/AppShell.tsx';
import { ConfirmModal } from './components/ConfirmModal.tsx';
import { FirstRunChoice } from './components/FirstRunChoice.tsx';
import { LazyChunkErrorBoundary } from './components/LazyChunkErrorBoundary.tsx';
import { createDemoDatabase } from './data/seed.ts';
import {
  addOccurrenceInDb,
  addPendingNoteInDb,
  buildFieldRecordDraftFromOccurrence,
  buildFieldRecordDraftFromPending,
  clearRestoreRollbackSnapshot,
  confirmReceiptInDb,
  countDemoRecords,
  createBackupPackage,
  createEmptyDatabase,
  createPendingFromFieldRecordInDb,
  createPendingInDb,
  removeDemoDataOnly,
  deliverHandoverInDb,
  DomainValidationError,
  exportCsvReport,
  getActiveShift,
  getAwaitingReceiptShift,
  getCarryOverPendingItems,
  getHandoverForShift,
  getRestoreRollbackSnapshot,
  getShiftOccurrences,
  getShiftPendingItems,
  mergeShiftRecordDatabases,
  openShiftInDb,
  reopenHandoverDraftInDb,
  reviewHandoverInDb,
  saveRestoreRollbackSnapshot,
  transitionPendingStatusInDb,
  updateOccurrenceInDb,
  updatePendingMetaInDb,
  type HistoryFilterId,
  type PendingFilterId,
} from './lib/domain.ts';
import {
  commitAtomicRestore,
  getAllBlobs,
  migrateLegacyFieldIndexedDb,
  seedDemoData,
  type StoredBlob,
} from './lib/field/db.ts';
import { UI_TEXT } from './lib/i18n.ts';
import {
  usePwaStatus,
} from './lib/pwa.ts';
import {
  getDatabaseRevision,
  loadDatabase,
  reloadLatestDatabase,
  saveDatabase,
  subscribeCrossTabUpdates,
  subscribeDatabaseUpdates,
  triggerFileDownload,
  type ExportDownloadResult,
  type StorageBackend,
} from './lib/storage.ts';
import {
  applyThemeToDocument,
  nextThemeMode,
  persistThemePreference,
} from './lib/theme.ts';
import {
  type AppSettings,
  type BackupPackage,
  type FieldRecord,
  type OccurrenceCategory,
  type OccurrenceDraft,
  type PendingImpact,
  type ShiftDraft,
  type ShiftRecordDatabase,
  type ShiftTemplateId,
  type ViewId,
} from './types/shift.ts';
import { AbrirTurnoView } from './views/AbrirTurnoView.tsx';
import type { UnifiedRestoreCandidate } from './views/ConfiguracoesView.tsx';
import type { HistoryLayoutMode } from './views/HistoricoView.tsx';
import { OcorrenciasView } from './views/OcorrenciasView.tsx';
import { PassagensView } from './views/PassagensView.tsx';
import { PendenciaDetalheView } from './views/PendenciaDetalheView.tsx';
import { PendenciasView, type PendingLayoutMode } from './views/PendenciasView.tsx';
import type { FieldRouteTarget } from './views/RelatoriosCampoView.tsx';
import { TurnoAtualView } from './views/TurnoAtualView.tsx';

const ConfiguracoesView = lazy(() =>
  import('./views/ConfiguracoesView.tsx').then((m) => ({
    default: m.ConfiguracoesView,
  })),
);
const HistoricoView = lazy(() =>
  import('./views/HistoricoView.tsx').then((m) => ({
    default: m.HistoricoView,
  })),
);
const RelatoriosCampoView = lazy(() =>
  import('./views/RelatoriosCampoView.tsx').then((m) => ({
    default: m.RelatoriosCampoView,
  })),
);

interface ViewOrigin {
  view: ViewId;
  label: string;
}

interface PersistedFilterState {
  turnoQuery: string;
  turnoImpactFilter: 'todos' | PendingImpact;
  occFilterCategory: 'todas' | OccurrenceCategory;
  occSearchQuery: string;
  pendFilter: PendingFilterId;
  pendQuery: string;
  pendImpactFilter: 'todos' | PendingImpact;
  pendOwnerFilter: string;
  pendLayoutMode: PendingLayoutMode;
  histQuery: string;
  histFilter: HistoryFilterId;
  histLayoutMode: HistoryLayoutMode;
}

const UI_FILTERS_STORAGE_KEY = 'sr_ui_filters_v1';

const DEFAULT_FILTERS: PersistedFilterState = {
  turnoQuery: '',
  turnoImpactFilter: 'todos',
  occFilterCategory: 'todas',
  occSearchQuery: '',
  pendFilter: 'abertas',
  pendQuery: '',
  pendImpactFilter: 'todos',
  pendOwnerFilter: 'todos',
  pendLayoutMode: 'lista',
  histQuery: '',
  histFilter: 'todos',
  histLayoutMode: 'lista',
};

function loadInitialFilterState(): PersistedFilterState {
  if (typeof window === 'undefined') return DEFAULT_FILTERS;
  try {
    const raw = window.sessionStorage.getItem(UI_FILTERS_STORAGE_KEY);
    if (!raw) return DEFAULT_FILTERS;
    const parsed = JSON.parse(raw) as Partial<PersistedFilterState>;
    return {
      turnoQuery: typeof parsed.turnoQuery === 'string' ? parsed.turnoQuery : '',
      turnoImpactFilter:
        parsed.turnoImpactFilter === 'alto' ||
        parsed.turnoImpactFilter === 'medio' ||
        parsed.turnoImpactFilter === 'baixo'
          ? parsed.turnoImpactFilter
          : 'todos',
      occFilterCategory:
        parsed.occFilterCategory === 'Operação' ||
        parsed.occFilterCategory === 'Ajuste de processo' ||
        parsed.occFilterCategory === 'Manutenção' ||
        parsed.occFilterCategory === 'Inspeção'
          ? parsed.occFilterCategory
          : 'todas',
      occSearchQuery:
        typeof parsed.occSearchQuery === 'string' ? parsed.occSearchQuery : '',
      pendFilter:
        parsed.pendFilter === 'transferidas' ||
        parsed.pendFilter === 'concluidas' ||
        parsed.pendFilter === 'arquivadas'
          ? parsed.pendFilter
          : 'abertas',
      pendQuery: typeof parsed.pendQuery === 'string' ? parsed.pendQuery : '',
      pendImpactFilter:
        parsed.pendImpactFilter === 'alto' ||
        parsed.pendImpactFilter === 'medio' ||
        parsed.pendImpactFilter === 'baixo'
          ? parsed.pendImpactFilter
          : 'todos',
      pendOwnerFilter:
        typeof parsed.pendOwnerFilter === 'string' ? parsed.pendOwnerFilter : 'todos',
      pendLayoutMode: parsed.pendLayoutMode === 'quadro' ? 'quadro' : 'lista',
      histQuery: typeof parsed.histQuery === 'string' ? parsed.histQuery : '',
      histFilter:
        parsed.histFilter === 'noturno' ||
        parsed.histFilter === 'abertos' ||
        parsed.histFilter === 'entregues'
          ? parsed.histFilter
          : 'todos',
      histLayoutMode: parsed.histLayoutMode === 'tabela' ? 'tabela' : 'lista',
    };
  } catch {
    return DEFAULT_FILTERS;
  }
}

export default function App() {
  const [db, setDb] = useState<ShiftRecordDatabase | null>(null);
  const [backend, setBackend] = useState<StorageBackend>('indexeddb');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [storageWarning, setStorageWarning] = useState<string | null>(null);
  const [preRestoreDb, setPreRestoreDb] = useState<ShiftRecordDatabase | null>(null);
  const [preRestoreBlobs, setPreRestoreBlobs] = useState<StoredBlob[]>([]);

  const [view, setView] = useState<ViewId>('turno-atual');
  const [selectedPendingId, setSelectedPendingId] = useState<string | null>(null);
  const [selectedHandoverShiftId, setSelectedHandoverShiftId] = useState<string | null>(
    null,
  );
  const [initialEditOccurrenceId, setInitialEditOccurrenceId] = useState<string | null>(
    null,
  );
  const [fieldRouteTarget, setFieldRouteTarget] = useState<FieldRouteTarget | null>(
    null,
  );

  const [pendingDetailOrigin, setPendingDetailOrigin] = useState<ViewOrigin>({
    view: 'pendencias',
    label: 'Fila de Pendências',
  });
  const [handoverOrigin, setHandoverOrigin] = useState<ViewOrigin>({
    view: 'turno-atual',
    label: 'Turno atual',
  });

  // Persistent filter/search/layout states preserved when navigating back
  const [filters, setFilters] = useState<PersistedFilterState>(loadInitialFilterState);

  const updateFilters = (patch: Partial<PersistedFilterState>) => {
    setFilters((prev) => ({ ...prev, ...patch }));
  };

  useEffect(() => {
    try {
      window.sessionStorage.setItem(UI_FILTERS_STORAGE_KEY, JSON.stringify(filters));
    } catch {
      // Ignore storage quota/private mode errors cleanly
    }
  }, [filters]);

  const [isDirty, setIsDirty] = useState(false);
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [onboardingBusy, setOnboardingBusy] = useState(false);
  const isDirtyRef = useRef(false);
  useEffect(() => {
    isDirtyRef.current = isDirty;
  }, [isDirty]);
  const [crossTabNotice, setCrossTabNotice] = useState<{
    message: string;
    hasPendingReload: boolean;
  } | null>(null);
  const [updateConfirmOpen, setUpdateConfirmOpen] = useState(false);
  const pwa = usePwaStatus();
  const [pendingNavigation, setPendingNavigation] = useState<{
    view: ViewId;
    pendingId?: string | null;
    handoverShiftId?: string | null;
    detailOrigin?: ViewOrigin;
    handoverOrigin?: ViewOrigin;
    editOccurrenceId?: string | null;
  } | null>(null);

  // Hydrate from IndexedDB on mount & subscribe to Field/DB module mutations
  useEffect(() => {
    let active = true;
    loadDatabase(undefined, undefined, { seedWhenEmpty: false })
      .then(({ db: loaded, backend: loadedBackend, warning, isFirstRun }) => {
        if (!active) return;
        setDb(loaded);
        setBackend(loadedBackend);
        setStorageWarning(warning);
        if (isFirstRun) {
          setNeedsOnboarding(true);
          return;
        }
        if (
          (loaded.fieldRecords ?? []).length === 0 &&
          loaded.settings.fieldSeedVersion !== 0
        ) {
          void migrateLegacyFieldIndexedDb()
            .then(() => seedDemoData())
            .catch(() => {
              // Non-fatal on boot; RelatoriosCampoView surfaces load errors if opened.
            });
        }
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(
          err instanceof Error ? err.message : 'Erro ao carregar dados locais.',
        );
      });

    const unsubscribe = subscribeDatabaseUpdates((updatedDb) => {
      if (!active) return;
      setDb((prev) => (prev === updatedDb ? prev : updatedDb));
    });

    const unsubscribeCrossTab = subscribeCrossTabUpdates((msg) => {
      if (!active) return;
      if (isDirtyRef.current) {
        setCrossTabNotice({
          message: `Outra aba gravou uma revisão mais recente (r${msg.revision}). Seu rascunho atual foi preservado.`,
          hasPendingReload: true,
        });
        return;
      }
      void reloadLatestDatabase().then(({ db: latest, backend: latestBackend }) => {
        if (!active) return;
        setDb(latest);
        setBackend(latestBackend);
        setCrossTabNotice({
          message: `Dados sincronizados localmente com outra aba (revisão ${getDatabaseRevision(latest)}).`,
          hasPendingReload: false,
        });
      });
    });

    return () => {
      active = false;
      unsubscribe();
      unsubscribeCrossTab();
    };
  }, []);

  // Sync theme class on <html> and react live to OS preference when mode === 'system'
  const themeMode = db?.settings.theme ?? 'system';
  useEffect(() => {
    if (!db) return;
    applyThemeToDocument(themeMode);
    persistThemePreference(themeMode);

    if (themeMode !== 'system' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handleSystemChange = () => {
      applyThemeToDocument('system');
    };
    mq.addEventListener('change', handleSystemChange);
    return () => mq.removeEventListener('change', handleSystemChange);
  }, [db, themeMode]);

  // Keep <html lang="..."> synced with selected UI language for screen readers
  const activeLanguage = db?.settings.language ?? 'pt-BR';
  useEffect(() => {
    document.documentElement.lang = activeLanguage;
  }, [activeLanguage]);

  const handleReloadFromCrossTab = () => {
    void reloadLatestDatabase().then(({ db: latest, backend: latestBackend, warning }) => {
      setDb(latest);
      setBackend(latestBackend);
      setStorageWarning(warning);
      setIsDirty(false);
      setCrossTabNotice(null);
    });
  };

  const commitDb = (nextDb: ShiftRecordDatabase) => {
    const expectedRevision = db ? getDatabaseRevision(db) : undefined;
    setDb(nextDb);
    void saveDatabase(nextDb, undefined, undefined, { expectedRevision }).then((res) => {
      setBackend(res.backend);
      if (res.conflict) {
        setStorageWarning(res.error);
        setCrossTabNotice({
          message:
            'Conflito entre abas: uma revisão mais recente já estava salva no IndexedDB e não foi sobrescrita.',
          hasPendingReload: true,
        });
        return;
      }
      if (!res.error && res.revision !== undefined) {
        setDb((prev) => (prev ? { ...prev, revision: res.revision } : prev));
      }
      setStorageWarning(res.error);
    });
  };

  const performNavigation = (
    targetView: ViewId,
    options?: {
      pendingId?: string | null;
      handoverShiftId?: string | null;
      detailOrigin?: ViewOrigin;
      handoverOrigin?: ViewOrigin;
      editOccurrenceId?: string | null;
    },
  ) => {
    setView(targetView);
    if (options && 'pendingId' in options) {
      setSelectedPendingId(options.pendingId ?? null);
    }
    if (options && 'handoverShiftId' in options) {
      setSelectedHandoverShiftId(options.handoverShiftId ?? null);
    }
    if (options?.detailOrigin) {
      setPendingDetailOrigin(options.detailOrigin);
    }
    if (options?.handoverOrigin) {
      setHandoverOrigin(options.handoverOrigin);
    }
    if (options && 'editOccurrenceId' in options) {
      setInitialEditOccurrenceId(options.editOccurrenceId ?? null);
    }
    setIsDirty(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const navigate = (
    targetView: ViewId,
    options?: {
      pendingId?: string | null;
      handoverShiftId?: string | null;
      detailOrigin?: ViewOrigin;
      handoverOrigin?: ViewOrigin;
      editOccurrenceId?: string | null;
    },
  ) => {
    if (isDirty && targetView !== view) {
      setPendingNavigation({
        view: targetView,
        pendingId: options?.pendingId,
        handoverShiftId: options?.handoverShiftId,
        detailOrigin: options?.detailOrigin,
        handoverOrigin: options?.handoverOrigin,
        editOccurrenceId: options?.editOccurrenceId,
      });
      return;
    }
    performNavigation(targetView, options);
  };

  const handleToggleTheme = () => {
    if (!db) return;
    const nextTheme = nextThemeMode(db.settings.theme);
    applyThemeToDocument(nextTheme);
    persistThemePreference(nextTheme);
    commitDb({
      ...db,
      settings: {
        ...db.settings,
        theme: nextTheme,
      },
      updatedAtIso: new Date().toISOString(),
    });
  };

  const handleDownloadBackup = (): ExportDownloadResult => {
    if (!db) {
      return { ok: false, error: 'Dados locais indisponíveis para backup.' };
    }
    try {
      const pkg = createBackupPackage(db);
      const dateStamp = new Date().toISOString().slice(0, 10);
      return triggerFileDownload(
        `shift-report-desk-backup-${dateStamp}.json`,
        JSON.stringify(pkg, null, 2),
        'application/json;charset=utf-8',
      );
    } catch (err) {
      return {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Falha ao gerar o arquivo de backup JSON.',
      };
    }
  };

  const handleExportCsv = (scopeShiftId?: string): ExportDownloadResult => {
    if (!db) {
      return { ok: false, error: 'Dados locais indisponíveis para exportação.' };
    }
    try {
      const csv = exportCsvReport(db, scopeShiftId);
      const dateStamp = new Date().toISOString().slice(0, 10);
      return triggerFileDownload(
        scopeShiftId
          ? `shift-report-desk-${scopeShiftId}-${dateStamp}.csv`
          : `shift-report-desk-historico-${dateStamp}.csv`,
        csv,
        'text/csv;charset=utf-8',
      );
    } catch (err) {
      return {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Não foi possível gerar a exportação CSV.',
      };
    }
  };

  const handleExportPdf = (): ExportDownloadResult => {
    if (!db || db.shifts.length === 0) {
      return {
        ok: false,
        error: 'Não há turnos registrados para gerar impressão ou PDF.',
      };
    }
    if (typeof window === 'undefined' || typeof window.print !== 'function') {
      return {
        ok: false,
        error: 'Impressão/PDF indisponível neste navegador.',
      };
    }
    try {
      window.print();
      return { ok: true, error: null };
    } catch (err) {
      return {
        ok: false,
        error:
          err instanceof Error
            ? `Falha ao abrir impressão/PDF: ${err.message}`
            : 'Falha ao abrir a janela de impressão/PDF.',
      };
    }
  };

  const handleDownloadFullBackupZip = async (): Promise<ExportDownloadResult> => {
    if (!db) {
      return { ok: false, error: 'Dados locais indisponíveis para backup ZIP.' };
    }
    try {
      const { generateFullBackupZip, triggerDownload } = await import(
        './lib/field/export.ts'
      );
      const built = await generateFullBackupZip(db);
      const dateStamp = new Date().toISOString().slice(0, 10);
      triggerDownload(built.blob, `shift-report-desk-backup-${dateStamp}.zip`);
      return { ok: true, error: null };
    } catch (err) {
      return {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Falha ao gerar o pacote ZIP completo.',
      };
    }
  };

  const handleRestoreBackup = async (
    pkg: BackupPackage,
  ): Promise<{ ok: boolean; error: string | null }> => {
    if (!db) {
      return { ok: false, error: 'Banco local ainda não inicializado.' };
    }
    const previousDb = db;
    const prevRollback = getRestoreRollbackSnapshot();
    const prevBlobs = await getAllBlobs().catch(() => []);
    const wasPersistent = backend === 'indexeddb';
    const saveRes = await saveDatabase(pkg.data);
    if (wasPersistent && saveRes.backend !== 'indexeddb' && saveRes.error) {
      setStorageWarning(saveRes.error);
      if (!prevRollback) {
        clearRestoreRollbackSnapshot();
      }
      return {
        ok: false,
        error: `${saveRes.error} Os registros locais anteriores foram mantidos sem alteração.`,
      };
    }
    saveRestoreRollbackSnapshot('Pré-restauração', previousDb);
    setPreRestoreDb(previousDb);
    setPreRestoreBlobs(prevBlobs);
    setDb(pkg.data);
    setBackend(saveRes.backend);
    setStorageWarning(saveRes.error);
    setSelectedPendingId(null);
    setSelectedHandoverShiftId(null);
    return { ok: true, error: null };
  };

  const handleApplyUnifiedRestore = async (
    candidate: UnifiedRestoreCandidate,
    mode: 'merge' | 'replace',
  ): Promise<{ ok: boolean; error: string | null; summary?: string }> => {
    if (!db) {
      return { ok: false, error: 'Banco local ainda não inicializado.' };
    }
    const previousDb = db;
    try {
      const prevBlobs = await getAllBlobs().catch(() => []);

      if (candidate.kind === 'shift-json' && candidate.shiftPackage) {
        const pkg = candidate.shiftPackage;
        const targetDb =
          mode === 'replace'
            ? pkg.data
            : mergeShiftRecordDatabases(previousDb, pkg.data).db;
        const wasPersistent = backend === 'indexeddb';
        const saveRes = await saveDatabase(targetDb);
        if (wasPersistent && saveRes.backend !== 'indexeddb' && saveRes.error) {
          setStorageWarning(saveRes.error);
          return {
            ok: false,
            error: `${saveRes.error} Os registros locais anteriores foram mantidos sem alteração.`,
          };
        }
        saveRestoreRollbackSnapshot('Pré-restauração', previousDb);
        setPreRestoreDb(previousDb);
        setPreRestoreBlobs(prevBlobs);
        setDb(targetDb);
        setBackend(saveRes.backend);
        setStorageWarning(saveRes.error);
        setSelectedPendingId(null);
        setSelectedHandoverShiftId(null);
        return {
          ok: true,
          error: null,
          summary:
            mode === 'merge'
              ? `Mesclagem JSON concluída preservando IDs: +${candidate.addedCounts.shifts} turno(s), +${candidate.addedCounts.occurrences} ocorrência(s), +${candidate.addedCounts.pendingItems} pendência(s), +${candidate.addedCounts.fieldRecords} relatório(s) A4.`
              : `Substituição JSON concluída: ${pkg.counts.shifts} turno(s), ${pkg.counts.occurrences} ocorrência(s) e ${pkg.counts.pendingItems} pendência(s).`,
        };
      }

      if (candidate.kind === 'field-archive' && candidate.fieldPreview) {
        const { applyRestorePreview } = await import('./lib/field/export.ts');
        const result = await applyRestorePreview(candidate.fieldPreview, mode, previousDb);
        saveRestoreRollbackSnapshot('Pré-restauração', previousDb);
        setPreRestoreDb(previousDb);
        setPreRestoreBlobs(prevBlobs);
        setSelectedPendingId(null);
        setSelectedHandoverShiftId(null);
        return {
          ok: true,
          error: null,
          summary: `Restauração (${mode === 'merge' ? 'Mesclar' : 'Substituir'}) concluída: ${result.restoredRecords} relatório(s) A4, ${result.restoredDrafts} rascunho(s) e ${result.restoredBlobs} foto(s)${
            result.skippedRecords > 0
              ? ` (${result.skippedRecords} ID(s) existente(s) preservado(s))`
              : ''
          }.`,
        };
      }

      return { ok: false, error: 'Pacote de restauração inválido.' };
    } catch (err) {
      return {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Falha ao restaurar pacote de backup.',
      };
    }
  };

  const handleUndoRestore = async (): Promise<{
    ok: boolean;
    error: string | null;
  }> => {
    const rollback = getRestoreRollbackSnapshot();
    const hasInMemoryBlobs = preRestoreDb !== null;
    const snapshot = preRestoreDb ?? rollback?.database ?? null;
    if (!snapshot) {
      return {
        ok: false,
        error: 'Nenhum instantâneo anterior disponível para desfazer.',
      };
    }
    try {
      const restored = await commitAtomicRestore({
        mode: 'replace',
        blobs: hasInMemoryBlobs ? preRestoreBlobs : [],
        records: snapshot.fieldRecords ?? [],
        drafts: snapshot.fieldDrafts ?? [],
        shiftDatabase: snapshot,
        keepExistingBlobs: !hasInMemoryBlobs,
      });
      setDb(restored);
      setPreRestoreDb(null);
      setPreRestoreBlobs([]);
      clearRestoreRollbackSnapshot();
      setSelectedPendingId(null);
      setSelectedHandoverShiftId(null);
      if (!hasInMemoryBlobs) {
        setStorageWarning(
          'Estado anterior dos registros restaurado após recarga. As fotos já existentes no IndexedDB foram preservadas para evitar perda.',
        );
      }
      return { ok: true, error: null };
    } catch (err) {
      const saveRes = await saveDatabase(snapshot);
      if (saveRes.error) {
        setStorageWarning(
          err instanceof Error ? err.message : saveRes.error,
        );
        return { ok: false, error: saveRes.error };
      }
      setDb(snapshot);
      setBackend(saveRes.backend);
      setPreRestoreDb(null);
      setPreRestoreBlobs([]);
      clearRestoreRollbackSnapshot();
      return { ok: true, error: null };
    }
  };

  const linkedFieldReportByOccurrence = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of db?.fieldRecords ?? []) {
      if (r.sourceOccurrenceId) map.set(r.sourceOccurrenceId, r.id);
    }
    return map;
  }, [db?.fieldRecords]);

  const linkedFieldReportByPending = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of db?.fieldRecords ?? []) {
      if (r.linkedPendingId) map.set(r.linkedPendingId, r.id);
    }
    return map;
  }, [db?.fieldRecords]);

  if (loadError) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-sr-bg text-sr-text">
        <div
          role="alert"
          className="max-w-md w-full sr-badge-danger rounded-xl p-6 flex flex-col gap-3"
        >
          <h1 className="font-headline text-[20px] font-bold">
            Falha ao ler armazenamento local
          </h1>
          <p className="text-[14px]">{loadError}</p>
        </div>
      </div>
    );
  }

  if (!db) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-sr-bg text-sr-text">
        <div
          role="status"
          className="sr-card px-5 py-4 text-[14px] font-semibold text-sr-muted"
        >
          Carregando registros locais do Shift Report Desk...
        </div>
      </div>
    );
  }

  if (needsOnboarding) {
    const handleChooseEmpty = () => {
      setOnboardingBusy(true);
      void (async () => {
        try {
          const emptyDb = createEmptyDatabase({
            theme: db.settings.theme,
            language: db.settings.language,
          });
          const saveRes = await saveDatabase(emptyDb, undefined, undefined, {
            forceOverwrite: true,
          });
          setDb({ ...emptyDb, revision: saveRes.revision ?? 1 });
          setBackend(saveRes.backend);
          setStorageWarning(saveRes.error);
          setNeedsOnboarding(false);
        } finally {
          setOnboardingBusy(false);
        }
      })();
    };

    const handleChooseDemo = () => {
      setOnboardingBusy(true);
      void (async () => {
        try {
          const demoDb = createDemoDatabase();
          const labeledDemoDb: ShiftRecordDatabase = {
            ...demoDb,
            settings: {
              ...demoDb.settings,
              theme: db.settings.theme,
              language: db.settings.language,
              onboardingChoice: 'demo',
            },
          };
          const saveRes = await saveDatabase(labeledDemoDb, undefined, undefined, {
            forceOverwrite: true,
          });
          setDb({ ...labeledDemoDb, revision: saveRes.revision ?? 1 });
          setBackend(saveRes.backend);
          setStorageWarning(saveRes.error);
          await migrateLegacyFieldIndexedDb().catch(() => undefined);
          await seedDemoData(true).catch(() => undefined);
          setNeedsOnboarding(false);
        } finally {
          setOnboardingBusy(false);
        }
      })();
    };

    return (
      <FirstRunChoice
        language={db.settings.language}
        isBusy={onboardingBusy}
        onChooseEmpty={handleChooseEmpty}
        onChooseDemo={handleChooseDemo}
      />
    );
  }

  const activeShift = getActiveShift(db);
  const activeHandover = activeShift
    ? getHandoverForShift(db, activeShift.id)
    : null;
  const awaitingReceiptShift = getAwaitingReceiptShift(db);
  const awaitingHandover = awaitingReceiptShift
    ? getHandoverForShift(db, awaitingReceiptShift.id)
    : null;
  const lastDeliveredShift =
    db.shifts
      .filter((s) => s.status === 'received')
      .sort((a, b) => b.endIso.localeCompare(a.endIso))[0] ?? null;

  const activeOccurrences = activeShift
    ? getShiftOccurrences(db, activeShift.id, 'asc')
    : [];
  const openPendingItems = getCarryOverPendingItems(db);

  const selectedPending = selectedPendingId
    ? db.pendingItems.find((p) => p.id === selectedPendingId) ?? null
    : null;

  const handoverShift = selectedHandoverShiftId
    ? db.shifts.find((s) => s.id === selectedHandoverShiftId) ??
      activeShift ??
      awaitingReceiptShift
    : activeShift ?? awaitingReceiptShift ?? lastDeliveredShift;

  const handoverRecord = handoverShift
    ? getHandoverForShift(db, handoverShift.id)
    : null;

  const handoverOccurrences = handoverShift
    ? getShiftOccurrences(db, handoverShift.id, 'asc')
    : [];

  const handoverPendingItems = handoverShift
    ? handoverShift.status === 'open'
      ? openPendingItems
      : handoverRecord
        ? db.pendingItems.filter((p) =>
            handoverRecord.transferredPendingIds.includes(p.id),
          )
        : getShiftPendingItems(db, handoverShift.id)
    : [];

  const runDomain = <T,>(fn: () => T): { value?: T; error: string | null } => {
    try {
      return { value: fn(), error: null };
    } catch (err) {
      return {
        error:
          err instanceof DomainValidationError
            ? err.message
            : err instanceof Error
              ? err.message
              : 'Erro inesperado ao atualizar dados.',
      };
    }
  };

  const handleRequestApplyUpdate = () => {
    if (isDirty) {
      setUpdateConfirmOpen(true);
      return;
    }
    pwa.applyWaitingUpdate();
  };

  const handleOpenFieldFromOccurrence = (occurrenceId: string) => {
    if (!db) return;
    const existing = (db.fieldRecords ?? []).find(
      (r) => r.sourceOccurrenceId === occurrenceId,
    );
    if (existing) {
      setFieldRouteTarget({ mode: 'editor', recordId: existing.id });
      navigate('relatorios-campo');
      return;
    }
    const res = runDomain(() => buildFieldRecordDraftFromOccurrence(db, occurrenceId));
    if (res.value) {
      setFieldRouteTarget({ mode: 'capture', seedDraft: res.value });
      navigate('relatorios-campo');
    } else if (res.error) {
      setStorageWarning(res.error);
    }
  };

  const handleOpenFieldFromPending = (pendingId: string) => {
    if (!db) return;
    const pending = db.pendingItems.find((p) => p.id === pendingId);
    const existing = (db.fieldRecords ?? []).find(
      (r) =>
        r.linkedPendingId === pendingId ||
        (pending?.sourceReportId ? r.id === pending.sourceReportId : false),
    );
    if (existing) {
      setFieldRouteTarget({ mode: 'editor', recordId: existing.id });
      navigate('relatorios-campo');
      return;
    }
    const res = runDomain(() => buildFieldRecordDraftFromPending(db, pendingId));
    if (res.value) {
      setFieldRouteTarget({ mode: 'capture', seedDraft: res.value });
      navigate('relatorios-campo');
    } else if (res.error) {
      setStorageWarning(res.error);
    }
  };

  const handleCreatePendingFromField = (record: FieldRecord) => {
    if (!db) return;
    if (record.linkedPendingId) {
      const existing = db.pendingItems.find((p) => p.id === record.linkedPendingId);
      if (existing) {
        navigate('pendencia-detalhe', {
          pendingId: existing.id,
          detailOrigin: {
            view: 'relatorios-campo',
            label: 'Relatórios A4 & Campo',
          },
        });
        return;
      }
    }
    const res = runDomain(() => createPendingFromFieldRecordInDb(db, record.id));
    if (res.value) {
      commitDb(res.value.db);
      navigate('pendencia-detalhe', {
        pendingId: res.value.pending.id,
        detailOrigin: {
          view: 'relatorios-campo',
          label: 'Relatórios A4 & Campo',
        },
      });
    } else if (res.error) {
      setStorageWarning(res.error);
    }
  };

  return (
    <AppShell
      activeView={view}
      onNavigate={(v) => {
        if (v === 'passagens') {
          navigate(v, {
            handoverShiftId:
              activeShift?.id ?? awaitingReceiptShift?.id ?? null,
            handoverOrigin: { view: 'turno-atual', label: 'Turno atual' },
          });
        } else {
          navigate(v);
        }
      }}
      occurrenceCount={activeOccurrences.length}
      openPendingCount={openPendingItems.length}
      fieldReportCount={db.fieldRecords?.length ?? db.reports.length}
      theme={db.settings.theme}
      onToggleTheme={handleToggleTheme}
      language={db.settings.language}
      storageBackend={backend}
      hasUnsavedChanges={isDirty}
      pwa={pwa}
      onRequestApplyUpdate={handleRequestApplyUpdate}
    >
      {storageWarning && (
        <div
          role="alert"
          className="no-print p-3.5 sm:p-4 rounded-xl sr-badge-danger flex flex-wrap items-center justify-between gap-3 text-[13px] font-semibold"
        >
          <span className="flex-1 min-w-[200px]">{storageWarning}</span>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                const res = handleDownloadBackup();
                if (!res.ok && res.error) {
                  setStorageWarning(res.error);
                }
              }}
              className="sr-btn-secondary text-[12px] px-3"
            >
              {UI_TEXT[db.settings.language].downloadBackupJson}
            </button>
            <button
              type="button"
              onClick={() => setStorageWarning(null)}
              className="sr-btn-secondary text-[12px] px-3"
            >
              {UI_TEXT[db.settings.language].dismissLabel}
            </button>
          </div>
        </div>
      )}

      {crossTabNotice && (
        <div
          role={crossTabNotice.hasPendingReload ? 'alert' : 'status'}
          className={`no-print p-3.5 sm:p-4 rounded-xl flex flex-wrap items-center justify-between gap-3 text-[13px] font-semibold ${
            crossTabNotice.hasPendingReload ? 'sr-badge-warning' : 'sr-badge-info'
          }`}
        >
          <span className="flex-1 min-w-[200px]">{crossTabNotice.message}</span>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {crossTabNotice.hasPendingReload && (
              <button
                type="button"
                onClick={handleReloadFromCrossTab}
                className="sr-btn-primary text-[12px] px-3"
              >
                {UI_TEXT[db.settings.language].loadLatestVersion}
              </button>
            )}
            <button
              type="button"
              onClick={() => setCrossTabNotice(null)}
              className="sr-btn-secondary text-[12px] px-3"
            >
              {UI_TEXT[db.settings.language].dismissLabel}
            </button>
          </div>
        </div>
      )}

      {view === 'turno-atual' && (
        <TurnoAtualView
          activeShift={activeShift}
          activeHandover={activeHandover}
          awaitingReceiptShift={awaitingReceiptShift}
          awaitingHandover={awaitingHandover}
          lastDeliveredShift={lastDeliveredShift}
          occurrences={activeOccurrences}
          openPendingItems={openPendingItems}
          timezone={db.settings.timezone}
          language={db.settings.language}
          searchQuery={filters.turnoQuery}
          impactFilter={filters.turnoImpactFilter}
          onSearchQueryChange={(q) => updateFilters({ turnoQuery: q })}
          onImpactFilterChange={(impact) =>
            updateFilters({ turnoImpactFilter: impact })
          }
          onOpenNewShift={() => navigate('abrir-turno')}
          onGoToHandover={(shiftId) =>
            navigate('passagens', {
              handoverShiftId:
                shiftId ?? activeShift?.id ?? awaitingReceiptShift?.id ?? null,
              handoverOrigin: { view: 'turno-atual', label: 'Turno atual' },
            })
          }
          onGoToOccurrences={(editOccurrenceId) =>
            navigate('ocorrencias', {
              editOccurrenceId: editOccurrenceId ?? null,
            })
          }
          onOpenPendingDetail={(id) =>
            navigate('pendencia-detalhe', {
              pendingId: id,
              detailOrigin: { view: 'turno-atual', label: 'Turno atual' },
            })
          }
          onQuickAddOccurrence={(title) => {
            if (!activeShift) {
              return 'Abra um turno antes de registrar ocorrências.';
            }
            const res = runDomain(() =>
              addOccurrenceInDb(db, {
                shiftId: activeShift.id,
                title,
                description:
                  'Registrado via entrada rápida do diário cronológico.',
                category: 'Operação',
                occurredAtIso: new Date().toISOString(),
                timezone: activeShift.timezone,
                authorName: activeShift.operatorName,
              }),
            );
            if (res.value) {
              commitDb(res.value.db);
              return null;
            }
            return res.error;
          }}
          onQuickAddPending={({ title, owner, impact }) => {
            if (!activeShift) {
              return 'Abra um turno antes de abrir pendências.';
            }
            const res = runDomain(() =>
              createPendingInDb(db, {
                shiftId: activeShift.id,
                title,
                description: 'Pendência aberta via entrada rápida do turno.',
                impact,
                owner,
                deadlineIso: new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString(),
                timezone: activeShift.timezone,
                authorName: activeShift.operatorName,
              }),
            );
            if (res.value) {
              commitDb(res.value.db);
              return null;
            }
            return res.error;
          }}
          onConcludePending={(pendingId) => {
            const res = runDomain(() =>
              transitionPendingStatusInDb(
                db,
                pendingId,
                'done',
                activeShift?.operatorName ?? 'Operador',
              ),
            );
            if (res.value) {
              commitDb(res.value.db);
              return null;
            }
            return res.error;
          }}
          onDirtyChange={setIsDirty}
          storageLabel={
            pwa.offlineReady
              ? pwa.isOnline
                ? 'Offline pronto (SW)'
                : 'Modo offline ativo'
              : backend === 'indexeddb'
                ? 'Local (IndexedDB)'
                : 'Local (memória)'
          }
          onGoToPendingQueue={() => navigate('pendencias')}
        />
      )}

      {view === 'abrir-turno' && (
        <AbrirTurnoView
          activeShift={activeShift}
          awaitingReceiptShift={awaitingReceiptShift}
          awaitingHandover={awaitingHandover}
          carryOverPending={openPendingItems}
          defaultArea={db.settings.defaultArea}
          timezone={db.settings.timezone}
          language={db.settings.language}
          savedDraft={db.drafts.openShift}
          onBack={() => navigate('turno-atual')}
          onGoToHandover={(shiftId) =>
            navigate('passagens', {
              handoverShiftId:
                shiftId ?? awaitingReceiptShift?.id ?? activeShift?.id ?? null,
              handoverOrigin: { view: 'abrir-turno', label: 'Abertura de Turno' },
            })
          }
          onConfirmReceipt={(input) => {
            const res = runDomain(() => confirmReceiptInDb(db, input));
            if (res.value) {
              commitDb(res.value.db);
              return null;
            }
            return res.error;
          }}
          onSaveDraft={(draft: ShiftDraft) => {
            commitDb({
              ...db,
              drafts: { ...db.drafts, openShift: draft },
              updatedAtIso: new Date().toISOString(),
            });
          }}
          onOpenShift={(input: {
            templateId: ShiftTemplateId;
            area: string;
            startIso: string;
            endIso: string;
            operatorName: string;
          }) => {
            const res = runDomain(() =>
              openShiftInDb(db, {
                ...input,
                timezone: db.settings.timezone,
              }),
            );
            if (res.value) {
              commitDb(res.value.db);
              performNavigation('turno-atual');
              return null;
            }
            return res.error;
          }}
          onDirtyChange={setIsDirty}
        />
      )}

      {view === 'ocorrencias' && (
        <OcorrenciasView
          activeShift={activeShift}
          occurrences={activeOccurrences}
          savedDraft={db.drafts.occurrence}
          timezone={db.settings.timezone}
          language={db.settings.language}
          filterCategory={filters.occFilterCategory}
          searchQuery={filters.occSearchQuery}
          initialEditId={initialEditOccurrenceId}
          onFilterCategoryChange={(cat) =>
            updateFilters({ occFilterCategory: cat })
          }
          onSearchQueryChange={(q) => updateFilters({ occSearchQuery: q })}
          onClearInitialEdit={() => setInitialEditOccurrenceId(null)}
          onAddOccurrence={(input: {
            title: string;
            description: string;
            category: OccurrenceCategory;
            occurredAtIso: string;
          }) => {
            if (!activeShift) return 'Abra um turno antes de salvar ocorrências.';
            const res = runDomain(() =>
              addOccurrenceInDb(db, {
                shiftId: activeShift.id,
                ...input,
                timezone: activeShift.timezone,
                authorName: activeShift.operatorName,
              }),
            );
            if (res.value) {
              commitDb(res.value.db);
              return null;
            }
            return res.error;
          }}
          onUpdateOccurrence={(id, patch) => {
            const res = runDomain(() =>
              updateOccurrenceInDb(
                db,
                id,
                patch,
                activeShift?.operatorName ?? 'Operador',
              ),
            );
            if (res.value) {
              commitDb(res.value.db);
              return null;
            }
            return res.error;
          }}
          onSaveDraft={(draft: OccurrenceDraft | null) => {
            commitDb({
              ...db,
              drafts: { ...db.drafts, occurrence: draft },
              updatedAtIso: new Date().toISOString(),
            });
          }}
          onDirtyChange={setIsDirty}
          onOpenNewShift={() => navigate('abrir-turno')}
          linkedFieldReportMap={linkedFieldReportByOccurrence}
          onOpenFieldReport={handleOpenFieldFromOccurrence}
        />
      )}

      {view === 'pendencias' && (
        <PendenciasView
          activeShift={activeShift}
          pendingItems={db.pendingItems}
          timezone={db.settings.timezone}
          language={db.settings.language}
          filter={filters.pendFilter}
          query={filters.pendQuery}
          impactFilter={filters.pendImpactFilter}
          ownerFilter={filters.pendOwnerFilter}
          layoutMode={filters.pendLayoutMode}
          onFilterChange={(filter) => updateFilters({ pendFilter: filter })}
          onQueryChange={(query) => updateFilters({ pendQuery: query })}
          onImpactFilterChange={(impact) =>
            updateFilters({ pendImpactFilter: impact })
          }
          onOwnerFilterChange={(owner) => updateFilters({ pendOwnerFilter: owner })}
          onLayoutModeChange={(layoutMode) =>
            updateFilters({ pendLayoutMode: layoutMode })
          }
          onOpenDetail={(id) =>
            navigate('pendencia-detalhe', {
              pendingId: id,
              detailOrigin: { view: 'pendencias', label: 'Fila de Pendências' },
            })
          }
          onOpenNewShift={() => navigate('abrir-turno')}
          onCreatePending={(input: {
            title: string;
            description: string;
            impact: PendingImpact;
            owner: string;
            deadlineIso: string;
            externalRef: string;
          }) => {
            if (!activeShift) return 'Abra um turno antes de criar pendências.';
            const res = runDomain(() =>
              createPendingInDb(db, {
                shiftId: activeShift.id,
                ...input,
                timezone: activeShift.timezone,
                authorName: activeShift.operatorName,
              }),
            );
            if (res.value) {
              commitDb(res.value.db);
              return null;
            }
            return res.error;
          }}
        />
      )}

      {view === 'pendencia-detalhe' && (
        selectedPending ? (
          <PendenciaDetalheView
            item={selectedPending}
            timezone={db.settings.timezone}
            language={db.settings.language}
            backLabel={pendingDetailOrigin.label}
            onBack={() => navigate(pendingDetailOrigin.view)}
            onAddNote={(pendingId, note) => {
              const res = runDomain(() =>
                addPendingNoteInDb(
                  db,
                  pendingId,
                  note,
                  activeShift?.operatorName ?? 'Operador',
                  activeShift?.id,
                ),
              );
              if (res.value) {
                commitDb(res.value.db);
                return null;
              }
              return res.error;
            }}
            onUpdateMeta={(pendingId, patch) => {
              const res = runDomain(() =>
                updatePendingMetaInDb(
                  db,
                  pendingId,
                  patch,
                  activeShift?.operatorName ?? 'Operador',
                ),
              );
              if (res.value) {
                commitDb(res.value.db);
                return { error: null, changedCount: res.value.changedCount };
              }
              return { error: res.error, changedCount: 0 };
            }}
            onTransitionStatus={(pendingId, nextStatus, reason) => {
              const res = runDomain(() =>
                transitionPendingStatusInDb(
                  db,
                  pendingId,
                  nextStatus,
                  activeShift?.operatorName ?? 'Operador',
                  reason,
                ),
              );
              if (res.value) {
                commitDb(res.value.db);
                return null;
              }
              return res.error;
            }}
            onDirtyChange={setIsDirty}
            linkedReportId={
              linkedFieldReportByPending.get(selectedPending.id) ??
              selectedPending.sourceReportId
            }
            onOpenFieldReport={handleOpenFieldFromPending}
          />
        ) : (
          <section className="sr-card p-6 flex flex-col gap-3 items-start">
            <h1 className="font-headline text-[20px] font-bold text-sr-text">
              Pendência não encontrada no armazenamento local
            </h1>
            <p className="text-[14px] text-sr-muted">
              O item selecionado não está mais disponível após restauração ou reinicialização dos dados.
            </p>
            <button
              type="button"
              onClick={() => navigate('pendencias')}
              className="sr-btn-primary text-[13px]"
            >
              Voltar para Fila de Pendências
            </button>
          </section>
        )
      )}

      {view === 'passagens' && (
        <PassagensView
          shift={handoverShift}
          handover={handoverRecord}
          occurrences={handoverOccurrences}
          transferPendingItems={handoverPendingItems}
          timezone={db.settings.timezone}
          language={db.settings.language}
          onMarkReviewed={(input) => {
            const res = runDomain(() => reviewHandoverInDb(db, input));
            if (res.value) {
              commitDb(res.value.db);
              setSelectedHandoverShiftId(input.shiftId);
              return null;
            }
            return res.error;
          }}
          onReopenDraft={(shiftId) => {
            const res = runDomain(() => reopenHandoverDraftInDb(db, shiftId));
            if (res.value) {
              commitDb(res.value.db);
              return null;
            }
            return res.error;
          }}
          onDeliverShift={(input) => {
            const res = runDomain(() => deliverHandoverInDb(db, input));
            if (res.value) {
              commitDb(res.value.db);
              setSelectedHandoverShiftId(res.value.shift.id);
              return null;
            }
            return res.error;
          }}
          onConfirmReceipt={(input) => {
            const res = runDomain(() => confirmReceiptInDb(db, input));
            if (res.value) {
              commitDb(res.value.db);
              setSelectedHandoverShiftId(res.value.shift.id);
              return null;
            }
            return res.error;
          }}
          onExportCsv={(shiftId) => handleExportCsv(shiftId)}
          onExportPdf={handleExportPdf}
          onDownloadBackup={handleDownloadBackup}
          onOpenNewShift={() => navigate('abrir-turno')}
          backLabel={handoverOrigin.label}
          onBack={() => navigate(handoverOrigin.view)}
          onOpenPendingDetail={(id) =>
            navigate('pendencia-detalhe', {
              pendingId: id,
              detailOrigin: { view: 'passagens', label: 'Passagem de Turno' },
            })
          }
          onDirtyChange={setIsDirty}
        />
      )}

      {view === 'historico' && (
        <LazyChunkErrorBoundary
          sectionLabel="Histórico"
          hasUnsavedChanges={isDirty}
          onGoHome={() => navigate('turno-atual')}
        >
          <Suspense
            fallback={
              <section
                role="status"
                aria-live="polite"
                aria-label="Carregando Histórico"
                className="sr-card p-6 flex flex-col gap-3"
              >
                <div className="sr-skeleton h-6 w-48" />
                <div className="sr-skeleton h-4 w-72 max-w-full" />
                <div className="sr-skeleton h-28 w-full" />
              </section>
            }
          >
            <HistoricoView
              db={db}
              timezone={db.settings.timezone}
              language={db.settings.language}
              query={filters.histQuery}
              filter={filters.histFilter}
              layoutMode={filters.histLayoutMode}
              onQueryChange={(q) => updateFilters({ histQuery: q })}
              onFilterChange={(filter) => updateFilters({ histFilter: filter })}
              onLayoutModeChange={(layoutMode) =>
                updateFilters({ histLayoutMode: layoutMode })
              }
              onOpenActiveShift={() => navigate('turno-atual')}
              onOpenNewShift={() => navigate('abrir-turno')}
              onOpenHandover={(shiftId) =>
                navigate('passagens', {
                  handoverShiftId: shiftId,
                  handoverOrigin: { view: 'historico', label: 'Histórico' },
                })
              }
              onExportCsv={() => handleExportCsv()}
              onExportPdf={handleExportPdf}
            />
          </Suspense>
        </LazyChunkErrorBoundary>
      )}

      {view === 'relatorios-campo' && (
        <LazyChunkErrorBoundary
          sectionLabel="Relatórios A4 & Campo"
          hasUnsavedChanges={isDirty}
          onGoHome={() => navigate('turno-atual')}
        >
          <Suspense
          fallback={
            <section
              role="status"
              aria-live="polite"
              aria-label="Carregando módulo de Relatórios A4 e Campo"
              className="sr-card p-6 flex flex-col gap-4"
            >
              <div className="sr-skeleton h-6 w-56" />
              <div className="sr-skeleton h-4 w-80 max-w-full" />
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sr-skeleton h-24 w-full" />
                <div className="sr-skeleton h-24 w-full" />
                <div className="sr-skeleton h-24 w-full" />
              </div>
              <span className="text-[13px] text-sr-muted font-medium">
                Carregando Relatórios A4 &amp; Campo...
              </span>
            </section>
          }
        >
          <RelatoriosCampoView
            db={db}
            activeShift={activeShift}
            openPendingItems={openPendingItems}
            timezone={db.settings.timezone}
            language={db.settings.language}
            initialTarget={fieldRouteTarget}
            onConsumeInitialTarget={() => setFieldRouteTarget(null)}
            onNavigate={(target) => navigate(target)}
            onOpenPendingDetail={(id) =>
              navigate('pendencia-detalhe', {
                pendingId: id,
                detailOrigin: {
                  view: 'relatorios-campo',
                  label: 'Relatórios A4 & Campo',
                },
              })
            }
            onCreatePendingFromField={handleCreatePendingFromField}
            onDirtyChange={setIsDirty}
          />
        </Suspense>
        </LazyChunkErrorBoundary>
      )}

      {view === 'configuracoes' && (
        <LazyChunkErrorBoundary
          sectionLabel="Configurações"
          hasUnsavedChanges={isDirty}
          onGoHome={() => navigate('turno-atual')}
        >
          <Suspense
            fallback={
              <section
                role="status"
                aria-live="polite"
                aria-label="Carregando Configurações"
                className="sr-card p-6 flex flex-col gap-3"
              >
                <div className="sr-skeleton h-6 w-48" />
                <div className="sr-skeleton h-4 w-72 max-w-full" />
                <div className="sr-skeleton h-32 w-full" />
              </section>
            }
          >
            <ConfiguracoesView
          db={db}
          settings={db.settings}
          counts={{
            shifts: db.shifts.length,
            occurrences: db.occurrences.length,
            pendingItems: db.pendingItems.length,
            handovers: db.handovers.length,
            interventions: db.interventions.length,
            evidences: db.evidences.length,
            reports: db.reports.length,
            fieldRecords: db.fieldRecords?.length ?? db.reports.length,
          }}
          onSaveSettings={(patch: Partial<AppSettings>) => {
            commitDb({
              ...db,
              settings: { ...db.settings, ...patch },
              updatedAtIso: new Date().toISOString(),
            });
          }}
          onDownloadBackup={handleDownloadBackup}
          onDownloadFullBackupZip={handleDownloadFullBackupZip}
          onRestoreBackup={handleRestoreBackup}
          onApplyUnifiedRestore={handleApplyUnifiedRestore}
          canUndoRestore={Boolean(preRestoreDb || getRestoreRollbackSnapshot())}
          onUndoRestore={handleUndoRestore}
          onResetDemoData={() => {
            const snapshot = db;
            void (async () => {
              try {
                const prevBlobs = await getAllBlobs().catch(() => []);
                const demoDb = createDemoDatabase();
                await commitAtomicRestore({
                  mode: 'replace',
                  blobs: [],
                  records: [],
                  drafts: [],
                  shiftDatabase: {
                    ...demoDb,
                    settings: { ...demoDb.settings, onboardingChoice: 'demo' },
                  },
                });
                saveRestoreRollbackSnapshot('Pré-restauração demo', snapshot);
                setPreRestoreDb(snapshot);
                setPreRestoreBlobs(prevBlobs);
                await seedDemoData(true);
                setSelectedPendingId(null);
                setSelectedHandoverShiftId(null);
              } catch (err) {
                setStorageWarning(
                  err instanceof Error
                    ? `Falha ao restaurar dados de demonstração: ${err.message}`
                    : 'Falha ao restaurar dados de demonstração.',
                );
              }
            })();
          }}
          demoCounts={countDemoRecords(db)}
          onRemoveDemoOnly={() => {
            const snapshot = db;
            const { db: cleanedDb, removed } = removeDemoDataOnly(db);
            saveRestoreRollbackSnapshot('Pré-remoção de dados demo', snapshot);
            setPreRestoreDb(snapshot);
            setPreRestoreBlobs([]);
            commitDb(cleanedDb);
            setSelectedPendingId(null);
            setSelectedHandoverShiftId(null);
            return removed.total;
          }}
          pwa={pwa}
          onRequestApplyUpdate={handleRequestApplyUpdate}
          onDirtyChange={setIsDirty}
        />
          </Suspense>
        </LazyChunkErrorBoundary>
      )}

      {/* Unsaved Changes Navigation Guard */}
      <ConfirmModal
        open={Boolean(pendingNavigation)}
        title="Descartar alterações não salvas?"
        description="Você tem alterações em andamento neste formulário que ainda não foram salvas. Deseja sair mesmo assim?"
        confirmLabel="Sair sem salvar"
        cancelLabel="Continuar editando"
        destructive
        onCancel={() => setPendingNavigation(null)}
        onConfirm={() => {
          if (pendingNavigation) {
            performNavigation(pendingNavigation.view, {
              pendingId: pendingNavigation.pendingId,
              handoverShiftId: pendingNavigation.handoverShiftId,
              detailOrigin: pendingNavigation.detailOrigin,
              handoverOrigin: pendingNavigation.handoverOrigin,
              editOccurrenceId: pendingNavigation.editOccurrenceId,
            });
          }
          setPendingNavigation(null);
        }}
      />

      {/* Draft-safe Service Worker Update Guard */}
      <ConfirmModal
        open={updateConfirmOpen}
        title="Aplicar atualização com rascunho aberto?"
        description="Há alterações ainda não salvas no formulário atual. Recarregar para ativar a nova versão do aplicativo descartará esse rascunho."
        confirmLabel="Recarregar e atualizar"
        cancelLabel="Continuar editando"
        destructive
        onCancel={() => setUpdateConfirmOpen(false)}
        onConfirm={() => {
          setUpdateConfirmOpen(false);
          pwa.applyWaitingUpdate();
        }}
      />
    </AppShell>
  );
}
