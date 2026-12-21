import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileText,
  History,
  Menu,
  Monitor,
  Moon,
  RefreshCw,
  Settings,
  Sun,
  WifiOff,
  X,
} from 'lucide-react';
import { UI_TEXT } from '../lib/i18n.ts';
import type { PwaRuntimeState } from '../lib/pwa.ts';
import type { StorageBackend } from '../lib/storage.ts';
import type { LanguageId, ThemeMode, ViewId } from '../types/shift.ts';

interface AppShellProps {
  activeView: ViewId;
  onNavigate: (view: ViewId) => void;
  occurrenceCount: number;
  openPendingCount: number;
  fieldReportCount: number;
  theme: ThemeMode;
  onToggleTheme: () => void;
  language: LanguageId;
  storageBackend: StorageBackend;
  hasUnsavedChanges?: boolean;
  pwa?: PwaRuntimeState;
  onRequestApplyUpdate?: () => void;
  children: ReactNode;
}

export function AppShell({
  activeView,
  onNavigate,
  occurrenceCount,
  openPendingCount,
  fieldReportCount,
  theme,
  onToggleTheme,
  language,
  storageBackend,
  hasUnsavedChanges = false,
  pwa,
  onRequestApplyUpdate,
  children,
}: AppShellProps) {
  const t = UI_TEXT[language];
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const mobileMenuButtonRef = useRef<HTMLButtonElement>(null);
  const mobileMenuCloseRef = useRef<HTMLButtonElement>(null);
  const drawerPanelRef = useRef<HTMLDivElement>(null);

  // Warn browser tab close/reload if user has unsaved edits
  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedChanges]);

  // Accessible Escape, Tab focus trap & focus restoration for mobile navigation drawer
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const trigger = mobileMenuButtonRef.current;
    mobileMenuCloseRef.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setMobileMenuOpen(false);
        return;
      }

      if (e.key === 'Tab' && drawerPanelRef.current) {
        const focusable = Array.from(
          drawerPanelRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        ).filter((el) => el.getClientRects().length > 0);
        if (focusable.length === 0) {
          e.preventDefault();
          drawerPanelRef.current.focus();
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement;
        if (!(active instanceof HTMLElement) || !drawerPanelRef.current.contains(active)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        } else if (e.shiftKey && active === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown, true);
      trigger?.focus();
    };
  }, [mobileMenuOpen]);

  const isNavActive = (view: ViewId) => {
    if (view === 'turno-atual') {
      return activeView === 'turno-atual' || activeView === 'abrir-turno';
    }
    if (view === 'pendencias') {
      return activeView === 'pendencias' || activeView === 'pendencia-detalhe';
    }
    return activeView === view;
  };

  const themeLabel =
    theme === 'dark'
      ? t.themeDark
      : theme === 'light'
        ? t.themeLight
        : t.themeSystem;

  const ThemeIcon =
    theme === 'dark' ? Moon : theme === 'light' ? Sun : Monitor;

  const statusText = (() => {
    if (storageBackend !== 'indexeddb') {
      return t.localMemoryFallback;
    }
    if (!pwa) {
      return t.localStorageReady;
    }
    if (pwa.offlineReady) {
      return pwa.isOnline ? t.offlineReadyLabel : t.offlineActiveLabel;
    }
    if (!pwa.isProductionBuild) {
      return t.offlineDevNotice;
    }
    if (pwa.swStatus === 'error' || pwa.swStatus === 'unsupported') {
      return t.offlineErrorLabel;
    }
    return t.offlinePendingLabel;
  })();

  const StatusIcon = (() => {
    if (pwa && !pwa.isOnline) return WifiOff;
    if (
      storageBackend !== 'indexeddb' ||
      pwa?.swStatus === 'error' ||
      pwa?.swStatus === 'unsupported'
    ) {
      return AlertTriangle;
    }
    return CheckCircle2;
  })();

  const statusIconClass = (() => {
    if (pwa && !pwa.isOnline) {
      return pwa.offlineReady ? 'text-sr-warning' : 'text-sr-danger';
    }
    if (
      storageBackend !== 'indexeddb' ||
      pwa?.swStatus === 'error' ||
      pwa?.swStatus === 'unsupported'
    ) {
      return 'text-sr-warning';
    }
    return pwa?.offlineReady ? 'text-sr-success' : 'text-sr-muted';
  })();

  const handleMobileNavigate = (target: ViewId) => {
    setMobileMenuOpen(false);
    onNavigate(target);
  };

  const renderPrimaryNavItems = (onSelect: (v: ViewId) => void) => (
    <>
      <button
        type="button"
        onClick={() => onSelect('turno-atual')}
        aria-current={isNavActive('turno-atual') ? 'page' : undefined}
        className={
          isNavActive('turno-atual') ? 'sr-nav-item-active' : 'sr-nav-item'
        }
      >
        <span className="flex items-center gap-2 min-w-0">
          <Clock className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span className="text-[14px] font-semibold truncate">
            {t.navCurrentShift}
          </span>
        </span>
      </button>

      <button
        type="button"
        onClick={() => onSelect('passagens')}
        aria-current={isNavActive('passagens') ? 'page' : undefined}
        className={
          isNavActive('passagens') ? 'sr-nav-item-active' : 'sr-nav-item'
        }
      >
        <span className="flex items-center gap-2 min-w-0">
          <ArrowLeftRight className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span className="text-[14px] font-semibold truncate">
            {t.navHandovers}
          </span>
        </span>
      </button>

      <button
        type="button"
        onClick={() => onSelect('ocorrencias')}
        aria-current={isNavActive('ocorrencias') ? 'page' : undefined}
        className={
          isNavActive('ocorrencias') ? 'sr-nav-item-active' : 'sr-nav-item'
        }
      >
        <span className="flex items-center gap-2 min-w-0">
          <ClipboardList className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span className="text-[14px] font-semibold truncate">
            {t.navOccurrences}
          </span>
        </span>
        <span
          className={`font-mono text-[12px] font-semibold tabular-nums shrink-0 ${
            isNavActive('ocorrencias') ? 'text-sr-nav-active-text' : 'text-sr-muted'
          }`}
        >
          {occurrenceCount}
        </span>
      </button>

      <button
        type="button"
        onClick={() => onSelect('pendencias')}
        aria-current={isNavActive('pendencias') ? 'page' : undefined}
        className={
          isNavActive('pendencias') ? 'sr-nav-item-active' : 'sr-nav-item'
        }
      >
        <span className="flex items-center gap-2 min-w-0">
          <AlertCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span className="text-[14px] font-semibold truncate">
            {t.navPending}
          </span>
        </span>
        {openPendingCount > 0 ? (
          <span
            aria-label={t.openPendingAria(openPendingCount)}
            className="font-mono text-[12px] font-bold tabular-nums text-sr-warning shrink-0"
          >
            {openPendingCount}
          </span>
        ) : (
          <span className="font-mono text-[12px] font-semibold tabular-nums text-sr-muted shrink-0">
            0
          </span>
        )}
      </button>

      <button
        type="button"
        onClick={() => onSelect('relatorios-campo')}
        aria-current={isNavActive('relatorios-campo') ? 'page' : undefined}
        className={
          isNavActive('relatorios-campo') ? 'sr-nav-item-active' : 'sr-nav-item'
        }
      >
        <span className="flex items-center gap-2 min-w-0">
          <FileText className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span className="text-[14px] font-semibold truncate">
            {t.navFieldReports}
          </span>
        </span>
        <span
          className={`font-mono text-[12px] font-semibold tabular-nums shrink-0 ${
            isNavActive('relatorios-campo') ? 'text-sr-nav-active-text' : 'text-sr-muted'
          }`}
        >
          {fieldReportCount}
        </span>
      </button>

      <button
        type="button"
        onClick={() => onSelect('historico')}
        aria-current={isNavActive('historico') ? 'page' : undefined}
        className={
          isNavActive('historico') ? 'sr-nav-item-active' : 'sr-nav-item'
        }
      >
        <span className="flex items-center gap-2 min-w-0">
          <History className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span className="text-[14px] font-semibold truncate">
            {t.navHistory}
          </span>
        </span>
      </button>

      <button
        type="button"
        onClick={() => onSelect('configuracoes')}
        aria-current={isNavActive('configuracoes') ? 'page' : undefined}
        className={
          isNavActive('configuracoes')
            ? 'sr-nav-item-active'
            : 'sr-nav-item'
        }
      >
        <span className="flex items-center gap-2 min-w-0">
          <Settings className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span className="text-[14px] font-semibold truncate">
            {t.navSettings}
          </span>
        </span>
      </button>
    </>
  );

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-sr-bg text-sr-text">
      <a
        href="#main-content"
        onClick={(event) => {
          event.preventDefault();
          const main = document.getElementById('main-content');
          main?.focus({ preventScroll: true });
          main?.scrollIntoView({ block: 'nearest' });
        }}
        className="no-print sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-4 focus:py-2.5 focus:rounded-md focus:bg-sr-primary focus:text-sr-on-primary focus:font-semibold focus:text-[14px] focus:outline-2 focus:outline-offset-2 focus:outline-sr-focus"
      >
        {t.skipToMain}
      </a>
      {/* Left Sidebar Shell (Desktop >= 1024px) */}
      <aside className="no-print hidden lg:flex w-60 shrink-0 min-h-screen sticky top-0 h-screen bg-sr-nav-bg border-r border-sr-border flex-col justify-between p-4">
        <div className="flex flex-col gap-6 min-w-0">
          {/* Approved Product Symbol (Option A) + Text Wordmark */}
          <button
            type="button"
            onClick={() => onNavigate('turno-atual')}
            className="flex items-center gap-2.5 px-2 py-2 text-left rounded-md hover:bg-sr-nav-hover active:bg-sr-secondary-active transition-colors min-w-0"
          >
            <img
              src="/brand/simbolo-color.svg"
              alt=""
              aria-hidden="true"
              width={28}
              height={28}
              className="w-7 h-7 shrink-0"
            />
            <span className="flex flex-col min-w-0">
              <span className="font-headline text-[16px] font-bold text-sr-text leading-tight tracking-tight truncate max-w-full">
                {t.brandName}
              </span>
              <span className="text-[11px] font-medium text-sr-muted truncate max-w-full">
                {t.subtitle}
              </span>
            </span>
          </button>

          {/* Primary Unified Navigation (Royal blue active state, never orange for normal nav) */}
          <nav aria-label={t.primaryNavAria} className="flex flex-col gap-1">
            {renderPrimaryNavItems(onNavigate)}
          </nav>
        </div>

        {/* Bottom Local Storage / SW Info & Theme Cycle Button */}
        <div className="flex flex-col gap-2.5 pt-4 border-t border-sr-border">
          <div className="flex items-center gap-1.5 px-1" title={statusText}>
            <StatusIcon
              className={`w-4 h-4 ${statusIconClass} shrink-0`}
              aria-hidden="true"
            />
            <span className="text-[12px] text-sr-muted truncate">
              {statusText}
            </span>
          </div>

          <button
            type="button"
            onClick={onToggleTheme}
            title={`${t.toggleTheme}: ${themeLabel}`}
            className="sr-btn-secondary w-full justify-between px-3 text-[12px]"
          >
            <span className="flex items-center gap-2 min-w-0">
              <ThemeIcon className="w-[18px] h-[18px] shrink-0 text-sr-icon" aria-hidden="true" />
              <span className="truncate">{t.toggleTheme}</span>
            </span>
            <span className="font-mono text-[12px] text-sr-muted shrink-0">
              {themeLabel}
            </span>
          </button>
        </div>
      </aside>

      {/* Compact Mobile Top Header */}
      <header className="no-print lg:hidden sticky top-0 z-20 bg-sr-nav-bg border-b border-sr-border px-3 sm:px-4 py-1.5 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onNavigate('turno-atual')}
          className="flex items-center gap-2 min-h-[44px] px-1 text-left rounded-md hover:bg-sr-nav-hover transition-colors min-w-0"
        >
          <img
            src="/brand/simbolo-color.svg"
            alt=""
            aria-hidden="true"
            width={24}
            height={24}
            className="w-6 h-6 shrink-0"
          />
          <span className="flex flex-col min-w-0">
            <span className="font-headline text-[15px] sm:text-[16px] font-bold text-sr-text leading-tight truncate max-w-full">
              {t.brandName}
            </span>
            <span className="text-[11px] font-medium text-sr-muted leading-tight truncate max-w-full">
              {t.subtitle}
            </span>
          </span>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          <StatusIcon
            role="img"
            className={`w-[18px] h-[18px] ${statusIconClass} shrink-0`}
            aria-label={statusText}
          />
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={`${t.toggleTheme} (${themeLabel})`}
            title={`${t.toggleTheme}: ${themeLabel}`}
            className="sr-btn-secondary min-w-[44px] px-2.5 text-[12px]"
          >
            <ThemeIcon className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">{themeLabel}</span>
          </button>
          <button
            ref={mobileMenuButtonRef}
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label={t.mobileMenuOpen}
            aria-expanded={mobileMenuOpen}
            aria-controls="sr-mobile-drawer"
            className="sr-btn-secondary min-w-[44px] px-2.5 text-[12px]"
          >
            <Menu className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">{t.mobileMenuShort}</span>
          </button>
        </div>
      </header>

      {/* Mobile Full Navigation Drawer (Exposes Ocorrências, Relatórios A4, and all routes on small screens) */}
      {mobileMenuOpen && (
        <div
          id="sr-mobile-drawer"
          role="dialog"
          aria-modal="true"
          aria-label={t.mobileMenuAria}
          className="no-print lg:hidden fixed inset-0 z-50 flex justify-end"
        >
          <div
            className="fixed inset-0 bg-sr-backdrop"
            aria-hidden="true"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div
            ref={drawerPanelRef}
            tabIndex={-1}
            className="relative z-10 w-[min(86vw,320px)] h-full bg-sr-nav-bg border-l border-sr-border p-4 flex flex-col justify-between gap-4 overflow-y-auto focus:outline-none"
          >
            <div className="flex flex-col gap-4">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-sr-border">
                <div className="flex items-center gap-2 min-w-0">
                  <img
                    src="/brand/simbolo-color.svg"
                    alt=""
                    aria-hidden="true"
                    width={24}
                    height={24}
                    className="w-6 h-6 shrink-0"
                  />
                  <div className="flex flex-col min-w-0">
                    <span className="font-headline text-[16px] font-bold text-sr-text truncate">
                      {t.brandName}
                    </span>
                    <span className="text-[11px] text-sr-muted truncate">
                      {t.subtitle}
                    </span>
                  </div>
                </div>
                <button
                  ref={mobileMenuCloseRef}
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label={t.mobileMenuClose}
                  className="sr-btn-secondary min-w-[44px] px-2.5"
                >
                  <X className="w-5 h-5 shrink-0" aria-hidden="true" />
                </button>
              </div>
              <nav aria-label={t.fullNavAria} className="flex flex-col gap-1">
                {renderPrimaryNavItems(handleMobileNavigate)}
              </nav>
            </div>
            <div className="pt-3 border-t border-sr-border flex items-center gap-2 text-[12px] text-sr-muted">
              <StatusIcon
                className={`w-4 h-4 ${statusIconClass} shrink-0`}
                aria-hidden="true"
              />
              <span className="truncate">{statusText}</span>
            </div>
          </div>
        </div>
      )}

      {/* Main Workspace */}
      <main
        id="main-content"
        tabIndex={-1}
        className="flex-1 min-w-0 p-3 sm:p-4 lg:p-6 pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:pb-6 max-w-[1200px] w-full flex flex-col gap-5 sm:gap-6 focus:outline-none"
      >
        {pwa?.updateAvailable && (
          <div
            role="status"
            aria-live="polite"
            className="no-print p-3.5 sm:p-4 rounded-xl sr-badge-info flex flex-wrap items-center justify-between gap-3 text-[13px]"
          >
            <span className="font-medium flex-1 min-w-[200px]">
              {t.pwaUpdateMessage}
            </span>
            <button
              type="button"
              onClick={() => onRequestApplyUpdate?.()}
              className="sr-btn-primary text-[12px] px-3 whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{t.pwaUpdateButton}</span>
            </button>
          </div>
        )}
        {children}
      </main>

      {/* Compact Mobile Bottom Navigation Bar (5 tabs, >=44px targets, safe-area inset, untruncated labels) */}
      <nav
        aria-label={t.mobileNavAria}
        className="no-print lg:hidden fixed bottom-0 inset-x-0 z-20 bg-sr-nav-bg border-t border-sr-border pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] grid grid-cols-[0.88fr_1.06fr_1.18fr_1.02fr_0.86fr]"
      >
        {(
          [
            {
              id: 'turno-atual' as ViewId,
              label: t.mobileNavShift,
              accessibleLabel: t.navCurrentShift,
              Icon: Clock,
            },
            {
              id: 'passagens' as ViewId,
              label: t.mobileNavHandover,
              accessibleLabel: t.navHandovers,
              Icon: ArrowLeftRight,
            },
            {
              id: 'pendencias' as ViewId,
              label: t.mobileNavPending,
              accessibleLabel: t.navPending,
              Icon: AlertCircle,
            },
            {
              id: 'relatorios-campo' as ViewId,
              label: t.mobileNavReports,
              accessibleLabel: t.navFieldReports,
              Icon: FileText,
            },
            {
              id: 'configuracoes' as ViewId,
              label: t.mobileNavSettings,
              accessibleLabel: t.navSettings,
              Icon: Settings,
            },
          ] as const
        ).map(({ id, label, accessibleLabel, Icon }) => {
          const active = isNavActive(id);
          return (
            <button
              key={id}
              type="button"
              onClick={() => onNavigate(id)}
              aria-label={accessibleLabel}
              aria-current={active ? 'page' : undefined}
              className={
                active ? 'sr-mobile-nav-item-active' : 'sr-mobile-nav-item'
              }
            >
              <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span className="leading-tight whitespace-nowrap text-[10px] min-[375px]:text-[11px] tracking-[-0.01em] truncate max-w-full px-0.5">
                {label}
              </span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
