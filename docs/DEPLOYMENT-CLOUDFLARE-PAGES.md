# Future Deployment Guide — Cloudflare Pages (Static Free Tier)

> **Status:** Preparation guide only. The application has **not** been deployed or published automatically.

Because **Shift Report Desk** compiles to pure static files (`dist/`) with client-side IndexedDB persistence and a production Service Worker, it fits **Cloudflare Pages** (Free plan) with zero backend functions, zero databases, and zero environment secrets.

---

## 1. Recommended Cloudflare Pages Build Settings

| Setting | Value |
| --- | --- |
| **Production branch** | `main` |
| **Framework preset** | `None` (or `Vite`) |
| **Build command** | `npm run verify:production` *(runs `tsc --noEmit`, `vite build`, `dist/` checks, and all 39 tests before publishing — or `npm run build` for build-only)* |
| **Build output directory** | `dist` |
| **Root directory** | `/` |
| **Node.js version** | Set environment variable `NODE_VERSION=22` |

No API keys, secrets, or runtime environment variables are needed.

---

## 2. Caching & Security Headers (`public/_headers` — Optional Before Going Live)

When preparing for live hosting on Cloudflare Pages, consider adding a static `public/_headers` file so browsers always check for Service Worker updates promptly while caching hashed Vite bundles aggressively:

```text
/*
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: no-referrer
  Permissions-Policy: camera=(self), geolocation=(self), microphone=()

/sw.js
  Cache-Control: no-cache, no-store, must-revalidate

/manifest.webmanifest
  Cache-Control: no-cache

/assets/*
  Cache-Control: public, max-age=31536000, immutable
```

**Why these settings matter for Shift Report Desk:**
- `/sw.js` with `no-cache` ensures operators receive new production Service Worker updates cleanly without stale cache traps (and the app's PWA update prompt avoids forced `skipWaiting()` while forms are dirty).
- `Permissions-Policy: camera=(self), geolocation=(self)` allows optional field evidence camera capture and explicit-consent GPS strictly on the app's own origin while blocking third-party iframes.
- `assets/*` files are content-hashed by Vite (`index-<hash>.js`, `a4-<hash>.js`), so `immutable` caching is safe.

---

## 3. SPA Routing & Subpath Notes

- Shift Report Desk uses client-side state navigation from `/` and does not require server-side rewrites for normal operation.
- Cloudflare Pages automatically serves `index.html` for unknown routes when no `404.html` is present.
- If ever deploying under a non-root subpath (e.g., `/shift-report-desk/`), configure Vite's `base` option explicitly so `vite.config.ts` generates matching subpath URLs in `manifest.webmanifest` and `dist/sw.js` (already supported and unit-tested in `tests/run-tests.ts`).

---

## 4. Post-Deployment Verification Checklist (Manual)

After a future manual deployment to Cloudflare Pages:
1. Open the HTTPS URL in Chrome/Edge desktop and mobile and confirm `dist/sw.js` registers cleanly with `0` console errors and `0` HTTP 404s.
2. Verify `manifest.webmanifest` loads `192×192` and `512×512` official icons (`purpose: "any"`).
3. Test offline reload (toggle Airplane Mode or DevTools Offline) and confirm IndexedDB data and lazy routes (`Histórico`, `Configurações`, `Relatórios A4`) remain accessible.
4. Test real camera capture, explicit GPS opt-in, `.ZIP` backup export/import round-trip, and physical A4 printing.
