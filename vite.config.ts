import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import crypto from 'crypto';
import fs from 'fs';
import { execFileSync } from 'node:child_process';
import path from 'path';
import {fileURLToPath} from 'url';
import {defineConfig, type Plugin} from 'vite';
import {
  collectPrecachePaths,
  createWebAppManifest,
  formatCacheVersionName,
  normalizeBasePath,
  resolveAppAssetUrl,
} from './src/lib/pwaRules.ts';
import {buildServiceWorkerSource} from './src/lib/swTemplate.ts';

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const pkgJson = JSON.parse(
  fs.readFileSync(path.resolve(rootDir, 'package.json'), 'utf8'),
) as {version?: string};
const appVersion = typeof pkgJson.version === 'string' ? pkgJson.version : '0.0.0';

function walkRelativeFiles(rootDir: string, currentDir = rootDir): string[] {
  if (!fs.existsSync(currentDir)) return [];
  const entries = fs.readdirSync(currentDir, {withFileTypes: true});
  const collected: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      collected.push(...walkRelativeFiles(rootDir, fullPath));
    } else if (entry.isFile()) {
      collected.push(path.relative(rootDir, fullPath).replace(/\\/g, '/'));
    }
  }
  return collected.sort((a, b) => a.localeCompare(b, 'en'));
}

function shiftRecordPwaPlugin(): Plugin {
  let resolvedBase = '/';

  return {
    name: 'shift-record-pwa',
    apply: 'build',
    configResolved(config) {
      resolvedBase = normalizeBasePath(config.base);
    },
    transformIndexHtml(html: string) {
      const manifestHref = resolveAppAssetUrl(
        resolvedBase,
        'manifest.webmanifest',
      );
      if (html.includes('rel="manifest"')) {
        return html;
      }
      return html.replace(
        '</head>',
        `    <link rel="manifest" href="${manifestHref}" />\n  </head>`,
      );
    },
    closeBundle(error?: Error): void {
      if (error) {
        return;
      }
      const distDir = path.resolve(rootDir, 'dist');
      if (!fs.existsSync(distDir)) {
        return;
      }

      const internalAssetsDir = path.join(distDir, 'assets', 'aistudio');
      if (fs.existsSync(internalAssetsDir)) {
        fs.rmSync(internalAssetsDir, {recursive: true, force: true});
      }

      const manifest = createWebAppManifest(resolvedBase);
      const manifestPath = path.join(distDir, 'manifest.webmanifest');
      fs.writeFileSync(
        manifestPath,
        `${JSON.stringify(manifest, null, 2)}\n`,
        'utf-8',
      );

      const relativeFiles = walkRelativeFiles(distDir);
      const precacheUrls = collectPrecachePaths(relativeFiles, resolvedBase);

      const hash = crypto.createHash('sha256');
      hash.update(resolvedBase);
      for (const relFile of relativeFiles) {
        if (
          relFile === 'sw.js' ||
          relFile.endsWith('.map') ||
          relFile.startsWith('assets/aistudio/')
        ) {
          continue;
        }
        hash.update(relFile);
        hash.update(fs.readFileSync(path.join(distDir, relFile)));
      }
      const cacheName = formatCacheVersionName(hash.digest('hex'));

      const swSource = buildServiceWorkerSource({
        cacheName,
        appShellUrl: resolveAppAssetUrl(resolvedBase, 'index.html'),
        precacheUrls,
        scopePath: resolvedBase,
      });
      fs.writeFileSync(path.join(distDir, 'sw.js'), swSource, 'utf-8');
      verifyOfflineOutput(distDir);
    },
  };
}

// Verifica a saída de produção sem executar o service worker no Node.
function verifyOfflineOutput(distDir: string): void {
  const readRequired = (name: string) => {
    const file = path.join(distDir, name);
    if (!fs.statSync(file, {throwIfNoEntry: false})?.isFile()) {
      throw new Error('[PWA] Arquivo obrigatório ausente em ' + file);
    }
    const source = fs.readFileSync(file, 'utf8');
    if (!source.trim()) throw new Error('[PWA] Arquivo vazio em ' + file);
    return source;
  };
  if (fs.existsSync(path.join(distDir, 'assets', 'aistudio'))) {
    throw new Error('[Build] Diretório interno assets/aistudio não pode ser distribuído em dist/');
  }
  readRequired('index.html');
  const worker = readRequired('sw.js');
  execFileSync(process.execPath, ['--check', '--input-type=commonjs'], {
    input: worker,
    timeout: 10000,
  });
}

export default defineConfig(() => {
  const hasFieldDemoImages = fs.existsSync(
    path.resolve(rootDir, 'src/assets/images'),
  );
  return {
    define: {
      __APP_VERSION__: JSON.stringify(appVersion),
      __HAS_FIELD_DEMO_IMAGES__: JSON.stringify(hasFieldDemoImages),
    },
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(rootDir, 'dist');
          const srcAssets = path.resolve(rootDir, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
      shiftRecordPwaPlugin(),
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(rootDir, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
