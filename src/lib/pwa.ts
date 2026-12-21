import { useCallback, useEffect, useRef, useState } from 'react';
import {
  normalizeBasePath,
  resolveAppAssetUrl,
} from './pwaRules.ts';

export type SwLifecycleStatus =
  | 'dev-disabled'
  | 'unsupported'
  | 'checking'
  | 'installing'
  | 'offline-ready'
  | 'error';

export interface SwCacheCheckPayload {
  type: 'CACHE_STATUS';
  ready: boolean;
  cacheName: string;
  cachedCount: number;
  totalCount: number;
}

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export interface PwaRuntimeState {
  isProductionBuild: boolean;
  isOnline: boolean;
  swStatus: SwLifecycleStatus;
  offlineReady: boolean;
  cachedAssetCount: number;
  totalAssetCount: number;
  cacheVersion: string | null;
  updateAvailable: boolean;
  isChecking: boolean;
  canPromptInstall: boolean;
  isInstalled: boolean;
  isIOS: boolean;
  hasOfficialIcons: boolean;
  errorMessage: string | null;
  checkForUpdates: () => Promise<void>;
  applyWaitingUpdate: () => boolean;
  promptInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
}

export async function verifySwCacheStatus(
  worker: ServiceWorker | null | undefined,
  timeoutMs = 2500,
): Promise<SwCacheCheckPayload | null> {
  if (!worker || typeof MessageChannel === 'undefined') {
    return null;
  }

  return new Promise<SwCacheCheckPayload | null>((resolve) => {
    const channel = new MessageChannel();
    let settled = false;

    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      channel.port1.close();
      resolve(null);
    }, timeoutMs);

    channel.port1.onmessage = (event: MessageEvent<unknown>) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      channel.port1.close();
      const payload = event.data as Partial<SwCacheCheckPayload> | null;
      if (
        payload &&
        payload.type === 'CACHE_STATUS' &&
        typeof payload.ready === 'boolean' &&
        typeof payload.cachedCount === 'number' &&
        typeof payload.totalCount === 'number'
      ) {
        resolve({
          type: 'CACHE_STATUS',
          ready: payload.ready,
          cacheName: typeof payload.cacheName === 'string' ? payload.cacheName : '',
          cachedCount: payload.cachedCount,
          totalCount: payload.totalCount,
        });
      } else {
        resolve(null);
      }
    };

    try {
      worker.postMessage({ type: 'CHECK_CACHE_STATUS' }, [channel.port2]);
    } catch {
      if (!settled) {
        settled = true;
        window.clearTimeout(timer);
        channel.port1.close();
        resolve(null);
      }
    }
  });
}

function detectStandaloneDisplay(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  const byMatchMedia =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  return Boolean(byMatchMedia || nav.standalone);
}

function detectIOS(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent || '';
  const platform = window.navigator.platform || '';
  return (
    /iPad|iPhone|iPod/.test(ua) ||
    (platform === 'MacIntel' && window.navigator.maxTouchPoints > 1)
  );
}

export function usePwaStatus(): PwaRuntimeState {
  const isProductionBuild = Boolean(import.meta.env.PROD);
  const swSupported =
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator;

  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [swStatus, setSwStatus] = useState<SwLifecycleStatus>(() => {
    if (!isProductionBuild) return 'dev-disabled';
    if (!swSupported) return 'unsupported';
    return 'checking';
  });
  const [offlineReady, setOfflineReady] = useState(false);
  const [cachedAssetCount, setCachedAssetCount] = useState(0);
  const [totalAssetCount, setTotalAssetCount] = useState(0);
  const [cacheVersion, setCacheVersion] = useState<string | null>(null);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [isChecking, setIsChecking] = useState(false);
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState<boolean>(() =>
    detectStandaloneDisplay(),
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const userRequestedReloadRef = useRef(false);

  const verificationId = useRef(0);
  const refreshCacheVerification = useCallback(
    async (reg: ServiceWorkerRegistration | null) => {
      if (!isProductionBuild || !swSupported || !reg) return;
      const controller = navigator.serviceWorker.controller;
      const id = ++verificationId.current;
      const activeWorker = controller;

      if (!activeWorker) {
        setCachedAssetCount(0);
        setTotalAssetCount(0);
        setCacheVersion(null);
        setOfflineReady(false);
        setSwStatus(reg.installing ? 'installing' : 'checking');
        return;
      }

      const status = await verifySwCacheStatus(activeWorker);
      if (id !== verificationId.current || controller !== navigator.serviceWorker.controller) return;
      if (!status) {
        setCachedAssetCount(0);
        setTotalAssetCount(0);
        setCacheVersion(null);
        setOfflineReady(false);
        setSwStatus('checking');
        return;
      }

      setCachedAssetCount(status.cachedCount);
      setTotalAssetCount(status.totalCount);
      setCacheVersion(status.cacheName || null);

      // Truthful readiness rule: only offlineReady when SW controls the tab AND all precached assets exist in Cache Storage
      if (status.ready && status.totalCount > 0 && status.cachedCount === status.totalCount) {
        setOfflineReady(true);
        setSwStatus('offline-ready');
        setErrorMessage(null);
      } else {
        setOfflineReady(false);
        setSwStatus(reg.installing ? 'installing' : 'checking');
      }
    },
    [isProductionBuild, swSupported],
  );

  // Track browser online/offline transitions
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Track installability prompt & standalone display transitions
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const handleAppInstalled = () => {
      setDeferredPrompt(null);
      setIsInstalled(true);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    const mq =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(display-mode: standalone)')
        : null;
    const handleModeChange = () => setIsInstalled(detectStandaloneDisplay());
    mq?.addEventListener('change', handleModeChange);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
      mq?.removeEventListener('change', handleModeChange);
    };
  }, []);

  // Production-only Service Worker registration & non-destructive lifecycle monitoring
  useEffect(() => {
    if (!isProductionBuild || !swSupported) {
      return;
    }

    let cancelled = false;
    const basePath = normalizeBasePath(import.meta.env.BASE_URL);
    const swUrl = resolveAppAssetUrl(basePath, 'sw.js');
    const scopeUrl = resolveAppAssetUrl(basePath, '');

    let reloading = false;
    const handleControllerChange = () => {
      if (userRequestedReloadRef.current) {
        if (reloading) return;
        reloading = true;
        userRequestedReloadRef.current = false;
        window.location.reload();
        return;
      }
      setOfflineReady(false);
      setSwStatus('checking');
      setCacheVersion(null);
      setCachedAssetCount(0);
      setTotalAssetCount(0);
      void refreshCacheVerification(registrationRef.current);
    };

    navigator.serviceWorker.addEventListener(
      'controllerchange',
      handleControllerChange,
    );

    const registerSw = async () => {
      try {
        const reg = await navigator.serviceWorker.register(swUrl, {
          scope: scopeUrl,
          updateViaCache: 'none',
        });
        if (cancelled) return;
        registrationRef.current = reg;

        if (reg.waiting) {
          setUpdateAvailable(true);
        }

        const bindInstallingWorker = (worker: ServiceWorker | null) => {
          if (!worker) return;
          if (!navigator.serviceWorker.controller) {
            setSwStatus('installing');
          }
          worker.addEventListener('statechange', () => {
            if (cancelled) return;
            if (worker.state === 'installed') {
              if (navigator.serviceWorker.controller) {
                setUpdateAvailable(true);
              }
            } else if (worker.state === 'activated') {
              void refreshCacheVerification(reg);
            } else if (worker.state === 'redundant') {
              userRequestedReloadRef.current = false;
              if (!navigator.serviceWorker.controller) {
                setOfflineReady(false);
                setSwStatus('error');
                setErrorMessage(
                  'Falha ao instalar o cache offline. Seus registros no IndexedDB permanecem preservados.',
                );
              } else {
                setUpdateAvailable(false);
                setErrorMessage(
                  'A nova versão não pôde ser instalada em cache; a versão offline anterior foi mantida ativa.',
                );
              }
            }
          });
        };

        if (reg.installing) {
          bindInstallingWorker(reg.installing);
        }
        reg.addEventListener('updatefound', () => {
          if (cancelled) return;
          bindInstallingWorker(reg.installing);
        });

        await navigator.serviceWorker.ready;
        if (!cancelled) {
          await refreshCacheVerification(reg);
        }
      } catch (err) {
        if (cancelled) return;
        setOfflineReady(false);
        setSwStatus('error');
        setErrorMessage(
          err instanceof Error
            ? `Service Worker indisponível: ${err.message}`
            : 'Falha ao registrar Service Worker de cache offline.',
        );
      }
    };

    void registerSw();

    return () => {
      cancelled = true;
      verificationId.current++;
      navigator.serviceWorker.removeEventListener(
        'controllerchange',
        handleControllerChange,
      );
    };
  }, [isProductionBuild, swSupported, refreshCacheVerification]);

  const checkForUpdates = useCallback(async () => {
    if (!isProductionBuild || !swSupported) return;
    setIsChecking(true);
    try {
      const reg =
        registrationRef.current ??
        (await navigator.serviceWorker.getRegistration());
      if (reg) {
        registrationRef.current = reg;
        await reg.update();
        if (reg.waiting) {
          setUpdateAvailable(true);
        }
        await refreshCacheVerification(reg);
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? `Falha ao verificar atualização ou cache: ${err.message}`
          : 'Não foi possível verificar atualizações do cache offline.',
      );
    } finally {
      setIsChecking(false);
    }
  }, [isProductionBuild, swSupported, refreshCacheVerification]);

  const applyWaitingUpdate = useCallback((): boolean => {
    const waiting = registrationRef.current?.waiting;
    if (!waiting) return false;
    userRequestedReloadRef.current = true;
    waiting.postMessage({ type: 'SKIP_WAITING' });
    return true;
  }, []);

  const promptInstall = useCallback(async () => {
    if (!deferredPrompt) return 'unavailable';
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    setDeferredPrompt(null);
    return outcome;
  }, [deferredPrompt]);

  return {
    isProductionBuild,
    isOnline,
    swStatus,
    offlineReady,
    cachedAssetCount,
    totalAssetCount,
    cacheVersion,
    updateAvailable,
    isChecking,
    canPromptInstall: Boolean(deferredPrompt),
    isInstalled,
    isIOS: detectIOS(),
    hasOfficialIcons: true,
    errorMessage,
    checkForUpdates,
    applyWaitingUpdate,
    promptInstall,
  };
}
