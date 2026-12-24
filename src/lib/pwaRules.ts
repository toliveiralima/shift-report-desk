export const CACHE_PREFIX = 'shift-record-shell-';

export const BLOCKED_CACHE_PATH_SEGMENTS = [
  '/api/',
  '/private/',
  '/uploads/',
  '/photos/',
  '/media/',
  '/oauth/',
  '/auth/',
  '/sw.js',
] as const;

export interface WebAppManifestIcon {
  src: string;
  sizes: string;
  type: string;
  purpose?: string;
}

export interface WebAppManifest {
  id: string;
  name: string;
  short_name: string;
  description: string;
  start_url: string;
  scope: string;
  display: 'standalone' | 'minimal-ui' | 'browser' | 'fullscreen';
  orientation: 'any' | 'portrait' | 'landscape';
  lang: string;
  theme_color: string;
  background_color: string;
  icons: WebAppManifestIcon[];
}

export interface ManifestValidationResult {
  valid: boolean;
  errors: string[];
  hasOfficialIcons: boolean;
}

export function normalizeBasePath(base?: string): string {
  if (!base || base === '/') return '/';
  const trimmed = base.trim();
  if (!trimmed || trimmed === '/') return '/';
  if (trimmed === '.' || trimmed === './') return './';
  const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
}

export function resolveAppAssetUrl(basePath: string, relativePath: string): string {
  const normalizedBase = normalizeBasePath(basePath);
  const cleanRelative = relativePath.replace(/^\/+/, '');
  if (!cleanRelative) {
    return normalizedBase;
  }
  if (normalizedBase === './') {
    return `./${cleanRelative}`;
  }
  return `${normalizedBase}${cleanRelative}`;
}

export function createWebAppManifest(basePath?: string): WebAppManifest {
  const rootUrl = resolveAppAssetUrl(basePath ?? '/', '');
  return {
    id: rootUrl,
    name: 'Shift Report Desk',
    short_name: 'Report Desk',
    description:
      'Registro operacional local-first de turnos, ocorrências cronológicas, pendências transferíveis e base unificada para relatórios técnicos A4.',
    start_url: rootUrl,
    scope: rootUrl,
    display: 'standalone',
    orientation: 'any',
    lang: 'pt-BR',
    theme_color: '#4169E1',
    background_color: '#F7F8FA',
    icons: [
      {
        src: resolveAppAssetUrl(rootUrl, 'brand/icone-app-192.png'),
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: resolveAppAssetUrl(rootUrl, 'brand/icone-app-512.png'),
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
    ],
  };
}

export function validateWebAppManifest(
  manifest: unknown,
): ManifestValidationResult {
  const errors: string[] = [];
  if (!manifest || typeof manifest !== 'object') {
    return {
      valid: false,
      errors: ['Manifest deve ser um objeto JSON válido.'],
      hasOfficialIcons: false,
    };
  }

  const m = manifest as Partial<WebAppManifest>;
  if (typeof m.id !== 'string' || !m.id.trim()) {
    errors.push('Campo obrigatório "id" ausente ou vazio.');
  }
  if (typeof m.name !== 'string' || !m.name.trim()) {
    errors.push('Campo obrigatório "name" ausente ou vazio.');
  }
  if (typeof m.short_name !== 'string' || !m.short_name.trim()) {
    errors.push('Campo obrigatório "short_name" ausente ou vazio.');
  } else if (m.short_name.length > 12) {
    errors.push('Campo "short_name" excede 12 caracteres.');
  }
  if (typeof m.start_url !== 'string' || !m.start_url.trim()) {
    errors.push('Campo obrigatório "start_url" ausente ou vazio.');
  }
  if (typeof m.scope !== 'string' || !m.scope.trim()) {
    errors.push('Campo obrigatório "scope" ausente ou vazio.');
  }
  if (m.display !== 'standalone') {
    errors.push('Campo "display" deve ser "standalone".');
  }
  if (typeof m.theme_color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(m.theme_color)) {
    errors.push('Campo "theme_color" inválido.');
  }
  if (
    typeof m.background_color !== 'string' ||
    !/^#[0-9a-fA-F]{6}$/.test(m.background_color)
  ) {
    errors.push('Campo "background_color" inválido.');
  }
  if (!Array.isArray(m.icons)) {
    errors.push('Campo "icons" deve ser um array.');
  }

  const icons = Array.isArray(m.icons) ? m.icons : [];
  const has192 = icons.some(
    (icon) =>
      icon &&
      typeof icon.src === 'string' &&
      icon.sizes?.includes('192x192') &&
      (icon.type === 'image/png' || icon.src.endsWith('.png')),
  );
  const has512 = icons.some(
    (icon) =>
      icon &&
      typeof icon.src === 'string' &&
      icon.sizes?.includes('512x512') &&
      (icon.type === 'image/png' || icon.src.endsWith('.png')),
  );

  return {
    valid: errors.length === 0,
    errors,
    hasOfficialIcons: has192 && has512,
  };
}

export function collectPrecachePaths(
  relativeFiles: readonly string[],
  basePath?: string,
): string[] {
  const base = normalizeBasePath(basePath);
  const urls = new Set<string>([
    resolveAppAssetUrl(base, ''),
    resolveAppAssetUrl(base, 'index.html'),
    resolveAppAssetUrl(base, 'manifest.webmanifest'),
  ]);

  for (const rawFile of relativeFiles) {
    const clean = rawFile.replace(/\\/g, '/').replace(/^(\.\/|\/)+/, '');
    if (!clean) continue;
    const segments = clean.split('/');
    if (segments.some((seg) => seg.startsWith('.'))) continue;
    if (clean === 'sw.js' || clean.endsWith('.map')) continue;
    if (clean.startsWith('assets/aistudio/')) continue;

    const isAllowedAsset =
      clean === 'index.html' ||
      clean === 'manifest.webmanifest' ||
      clean.startsWith('assets/') ||
      clean.startsWith('src/assets/') ||
      clean.startsWith('brand/');

    if (!isAllowedAsset) continue;
    urls.add(resolveAppAssetUrl(base, clean));
  }

  return Array.from(urls).sort((a, b) => a.localeCompare(b, 'en'));
}

export function formatCacheVersionName(contentHash: string): string {
  const sanitized = contentHash.toLowerCase().replace(/[^a-z0-9]/g, '');
  const suffix = sanitized.slice(0, 12) || 'initial';
  return `${CACHE_PREFIX}v2-${suffix}`;
}

export function shouldDeleteCacheKey(
  cacheKey: string,
  activeCacheName: string,
): boolean {
  return cacheKey.startsWith(CACHE_PREFIX) && cacheKey !== activeCacheName;
}

export type FetchDecision = 'navigation-shell' | 'precache-asset' | 'bypass';

export function isBlockedCachePath(pathname: string): boolean {
  const parts = pathname.toLowerCase().split('/').filter(Boolean);
  return BLOCKED_CACHE_PATH_SEGMENTS.some((blocked) => {
    const token = blocked.split('/').filter(Boolean).join('/');
    return parts.includes(token);
  });
}

export function classifyFetchRequest(params: {
  method: string;
  url: string;
  scopeOrigin: string;
  scopePath?: string;
  precachedPaths: readonly string[];
  mode?: string;
}): FetchDecision {
  if (params.method.toUpperCase() !== 'GET') {
    return 'bypass';
  }

  let parsed: URL;
  try {
    parsed = new URL(params.url);
  } catch {
    return 'bypass';
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return 'bypass';
  }

  if (parsed.origin !== params.scopeOrigin) {
    return 'bypass';
  }

  const scopePath = normalizeBasePath(params.scopePath ?? '/');
  if (scopePath !== './' && !parsed.pathname.startsWith(scopePath)) {
    return 'bypass';
  }

  if (isBlockedCachePath(parsed.pathname)) {
    return 'bypass';
  }

  if (params.mode === 'navigate') {
    return 'navigation-shell';
  }

  const baseForResolve =
    scopePath === './'
      ? `${params.scopeOrigin}/`
      : `${params.scopeOrigin}${scopePath}`;

  const matchedPrecache = params.precachedPaths.some((entry) => {
    try {
      const resolved = new URL(entry, baseForResolve);
      return resolved.origin === parsed.origin && resolved.pathname === parsed.pathname;
    } catch {
      return entry === parsed.pathname;
    }
  });

  return matchedPrecache ? 'precache-asset' : 'bypass';
}
