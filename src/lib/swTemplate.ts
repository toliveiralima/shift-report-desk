import fs from 'node:fs';
import { BLOCKED_CACHE_PATH_SEGMENTS, CACHE_PREFIX } from './pwaRules.ts';

export interface ServiceWorkerTemplateOptions {
  cacheName: string;
  appShellUrl: string;
  precacheUrls: readonly string[];
  scopePath: string;
}

// Only the shared runtime belongs in the classic worker. Fail the build if
// the delimiters change instead of shipping an empty worker.
function workerBody(): string {
  const source = fs.readFileSync(new URL('./swRuntime.mjs', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const start = '  // BEGIN WORKER\n';
  const end = '  // END WORKER\n';
  const parts = source.split(start);
  const sections = parts[1]?.split(end);
  if (parts.length !== 2 || sections?.length !== 2 || !sections[0].trim()) {
    throw new Error('Invalid service worker runtime boundaries');
  }
  return sections[0].replace(/^  /gm, '');
}

export function buildServiceWorkerSource(
  options: ServiceWorkerTemplateOptions,
): string {
  const serializedCacheName = JSON.stringify(options.cacheName);
  const serializedPrefix = JSON.stringify(CACHE_PREFIX);
  const serializedShellUrl = JSON.stringify(options.appShellUrl);
  const serializedPrecacheUrls = JSON.stringify(options.precacheUrls, null, 2);
  const serializedScopePath = JSON.stringify(options.scopePath);
  const serializedBlocked = JSON.stringify(BLOCKED_CACHE_PATH_SEGMENTS);

  return `/* Shift Report Desk Production Service Worker — Generated at Vite build time */
'use strict';

const CACHE_NAME = ${serializedCacheName};
const CACHE_PREFIX = ${serializedPrefix};
const APP_SHELL_URL = ${serializedShellUrl};
const SCOPE_PATH = ${serializedScopePath};
const BLOCKED_SEGMENTS = ${serializedBlocked};
const PRECACHE_URLS = ${serializedPrecacheUrls};

${workerBody()}`;
}
