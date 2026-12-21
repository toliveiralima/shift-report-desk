# Licensing Evaluation — Shift Report Desk (`4.4.0-rc.1`)

> **Current Status:** **No license has been applied yet.** `package.json` intentionally retains `"private": true` and no `LICENSE` file exists in the repository. Final adoption of a license requires explicit approval by the project owner (**Thiago Oliveira Lima** / `toliveiralima`).

---

## Preferred Candidate: Apache License 2.0

**Apache License 2.0** (`SPDX: Apache-2.0`) is evaluated as the preferred license for Shift Report Desk because it provides:
- Permissive commercial and industrial internal use (ideal for maintenance teams and plant operations).
- Explicit patent grant and defensive patent termination clause (stronger legal clarity than MIT for enterprise/industrial adoption).
- Explicit preservation of copyright notices and attribution (`NOTICE` file support).
- **Section 6 (Trademarks):** Explicitly clarifies that the license does **not** grant permission to use trade names, trademarks, service marks, or product/author brand logos (`public/brand/*` and `public/brand/developer/*`).

---

## Dependency Compatibility Audit

Verified directly against installed `node_modules/*/package.json` metadata (`bun.lock`, `4.4.0-rc.1`):

### Direct Dependencies (`package.json` — 15 packages)

| Package | Version | License (SPDX) | Compatible with Apache-2.0? |
| --- | --- | --- | --- |
| `react` | `19.3.1` | `MIT` | Yes |
| `react-dom` | `19.3.1` | `MIT` | Yes |
| `lucide-react` | `0.546.0` | `ISC` | Yes |
| `jspdf` | `4.2.1` | `MIT` | Yes |
| `jszip` | `3.10.2` | `(MIT OR GPL-3.0-or-later)` | Yes (under the **MIT** option) |
| `vite` | `8.4.4` | `MIT` | Yes |
| `@vitejs/plugin-react` | `6.1.1` | `MIT` | Yes |
| `tailwindcss` | `4.3.5` | `MIT` | Yes |
| `@tailwindcss/vite` | `4.3.5` | `MIT` | Yes |
| `typescript` | `7.1.2` | `Apache-2.0` | Yes |
| `tsx` | `4.23.16` | `MIT` | Yes |
| `esbuild` | `0.25.12` | `MIT` | Yes |
| `@types/node` | `22.20.8` | `MIT` | Yes |
| `@types/react` | `19.3.4` | `MIT` | Yes |
| `@types/react-dom` | `19.3.0` | `MIT` | Yes |

### Transitive Dependencies Notable Checks

All transitive dependencies were scanned (`90` installed packages total):
- Permissive licenses: `MIT` (`74`), `Apache-2.0` (`3`), `ISC` (`3`), `(MIT AND Zlib)` (`2`), `0BSD` (`1`), `BSD-3-Clause` (`1`), `BlueOak-1.0.0` (`1`), `MIT OR SEE LICENSE IN FEEL-FREE.md` (`1`).
- Dual-licensed / weak-copyleft entries inspected individually:
  1. `jszip@3.10.2` — `(MIT OR GPL-3.0-or-later)`: **Compatible** by electing the `MIT` license.
  2. `dompurify@3.5.2` (bundled via `jspdf`) — `(MPL-2.0 OR Apache-2.0)`: **Compatible** by electing the `Apache-2.0` license.
  3. `lightningcss@1.33.0` & `lightningcss-linux-x64-gnu@1.33.0` (CSS compiler used by `@tailwindcss/vite` **only at build time**, never shipped inside `dist/`): `MPL-2.0` is a file-level weak-copyleft build tool license and does **not** restrict licensing the compiled CSS or the Shift Report Desk source code under `Apache-2.0`.
- **Zero** `GPL`-only, `AGPL`, `SSPL`, `BUSL`, or unknown/proprietary dependencies exist.

---

## Brand & Authorship Assets (`public/brand/`)

| Directory | Assets | Ownership & Recommendation |
| --- | --- | --- |
| `public/brand/` | `simbolo-color.svg`, `simbolo-white.svg`, `simbolo-mono.svg`, `favicon.svg`, `icone-app.svg`, `icone-app-192.png`, `icone-app-512.png`, `favicon-32.png` | Official **Shift Report Desk** brand assets owned by Thiago Oliveira Lima. Covered by Apache-2.0 Section 6 trademark exclusion (forks should replace brand marks if redistributing under a different name). |
| `public/brand/developer/` | `toliveiralima-wordmark-dark.svg`, `toliveiralima-wordmark-light.svg` | Personal developer identity wordmark of **Thiago Oliveira Lima**. Explicitly excluded from reuse as a third-party brand mark under Apache-2.0 Section 6. |

---

## Steps When the Owner Approves Apache License 2.0

1. Add the official unmodified `Apache-2.0` text as `/LICENSE`.
2. Optionally add `/NOTICE` attributing **Shift Report Desk** — Copyright © 2026 Thiago Oliveira Lima (`https://toliveiralima.pages.dev/`), clarifying that product logos and the `toliveiralima` developer wordmark are reserved under Section 6.
3. Add `"license": "Apache-2.0"` to `package.json` (and remove `"private": true` only if publishing as an npm package; keeping `"private": true` is still recommended for web applications that are not meant to be published to npm).
4. Update the license status callout in `README.md`, `README.pt-BR.md`, `CONTRIBUTING.md`, `docs/KNOWN-ISSUES.md`, and `docs/HANDOFF.md`.
