<p align="center">
  <img src="./public/brand/simbolo-color.svg" alt="Shift Report Desk official symbol" width="72" height="72" />
</p>

<h1 align="center">Shift Report Desk</h1>

<p align="center">
  <strong>Local-first shift handover, operational logging, incident tracking and A4 technical reporting for industrial maintenance and operations.</strong>
</p>

<p align="center">
  <a href="./README.md">English</a> ·
  <a href="./README.pt-BR.md">Português (Brasil)</a> ·
  <a href="./docs/ARCHITECTURE.md">Architecture</a> ·
  <a href="./docs/DEPLOYMENT-CLOUDFLARE-PAGES.md">Cloudflare Pages Guide</a> ·
  <a href="./ROADMAP.md">Roadmap</a>
</p>

> **Development status (`4.4.0-rc.1`):** Technical release candidate prepared for external hardware validation and final review. The GitHub repository is public. The package is marked private to prevent npm publication. License approval is pending.

---

## The Problem It Solves

Industrial maintenance and plant operations frequently rely on paper logbooks, disconnected spreadsheets, or chat threads to pass critical context across continuous shifts—especially night shifts crossing midnight. Important observations are lost between teams, pending actions get duplicated without traceability, and field technicians spend extra time reformatting photos into clean technical reports.

**Shift Report Desk** consolidates chronological shift logs, transferable pending items, structured 4-stage shift handovers, and strict single-page A4 field reports into a **single offline-capable, local-first web workspace** that runs entirely in the browser with zero server setup, zero telemetry, and full data portability.

---

## Implemented Features

### Shift Operations & Handover
- **Explicit First-Run Choice (`FirstRunChoice`):** On an empty browser database, users explicitly choose **Start empty** or **Explore demo** (no silent demo injection into an operational workspace). Settings also provide **Remove demo only**, deleting only labeled demo entries while preserving real operational data and referential integrity.
- **Shift Opening & Midnight Crossing (`AbrirTurnoView`):** Supports continuous shift templates (`Turno C — Morning`, `Turno A — Afternoon`, `Turno B — Night`), explicit timezones (`America/Sao_Paulo`, `America/Manaus`, `UTC`), automatic midnight-crossing detection, local draft preservation, and automatic navigation to the active shift upon opening.
- **Active Shift Desk (`TurnoAtualView`):** Compact operational header with active shift status, local/offline readiness indicator, prominent queue of up to 3 urgent/overdue pending items, single quick-capture bar with anti-duplication guard, and chronological occurrences grouped by real date in the shift timezone.
- **Chronological Occurrences (`OcorrenciasView`):** Timestamped operational facts linked to the active shift, full edit revision history (`revisions`), category/search filters, and direct one-click conversion into an A4 field report draft.
- **Transferable Pending Queue (`PendenciasView`, `PendenciaDetalheView`):** Stable unique IDs (`PEND-XXX`) carried across shifts without duplication, explicit status transitions (`open`, `transferred`, `done`, `archived`), timestamped audit trail (`auditTrail`), notes, list/board views, and bidirectional links to A4 reports.
- **4-Stage Independent Handover (`PassagensView`):** Enforces explicit separation of responsibility: `draft` → `reviewed` → `delivered` (locking the shift in `awaiting_receipt`) → `received` (declared by a distinct incoming operator, producing an immutable snapshot).
- **Searchable History & CSV Export (`HistoricoView`):** Cross-shift filtering, print view, and UTF-8 BOM CSV export protected against spreadsheet formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`).

### Single-Page A4 Technical Field Reports (`RelatoriosCampoView`)
- **2-Step Field Capture (`FieldCaptureView`):** Streamlined `1. Context & Event` and `2. Observations & Evidence` flow, optional fields/links/GPS hidden inside a collapsible `<details>` disclosure, explicit camera and geolocation consent prompts, automatic local drafts, and Before/After photo pairs.
- **Strict 1-Page A4 Engine (`FieldEditorView`, `src/lib/field/a4.ts`):** Deterministic millimeter geometry (`210mm × 297mm`, up to 2 photos on the main sheet) with zero silent truncation. If content overflows one page, main PDF export is transparently blocked and the operator can move excess text/photos reversibly into a **PDF Annex / `.ZIP` package**.
- **Evidence Comparison & Privacy (`FieldEvidenceView`, `EvidenceZoomModal`):** Before/After visual comparison, keyboard-accessible zoom modal (`Escape` + focus restoration), original binary preservation with `SHA-256` digests, and optional EXIF metadata stripping on exported copies.
- **Templates & Real PDF/ZIP Export:** Built-in industrial templates (`FieldTemplatesView`), real client-side PDF generation via lazily loaded `jsPDF`, and verifiable `.ZIP` packages with `manifest.json` and `SHA256SUMS.txt`.

### Appearance, Localization & Portability
- **Themes (`Claro`, `Escuro` True Black, `Sistema`):** Neutral light palette (`#F7F8FA` / `#FFFFFF`) and true-black dark palette (`#000000` / `#0A0A0A` / `#121212` / `#181818` / `#292929`) with Royal Blue (`#4169E1`) reserved for primary actions, focus rings, links, and active indicators. A4 preview and print output always remain pure white paper (`#FFFFFF`).
- **Localization (`pt-BR` / `en`):** Primary interface in Brazilian Portuguese with partial English UI support and automatic `<html lang>` synchronization. Operator-entered records are never auto-translated.
- **Multi-Tab Safety & Hardened Backups:** Optimistic concurrency via monotonic `revision` checked atomically inside IndexedDB transactions, local cross-tab synchronization via `BroadcastChannel` (preserving unsaved local drafts with a non-destructive reload banner), and hardened `.ZIP`/`.JSON` backup & restore with bounded streaming PKZIP decompression, CRC-32 checks, SHA-256 verification, preview modal, merge/replace choice, and rollback.

> **Out of Scope by Design:** Shift Report Desk does **not** include a CMMS/ERP backend, server-side user authentication, digital cryptographic signatures, real-time cloud sync, telemetry, billing, or AI/LLM features. It does not replace plant safety procedures, work permits (PT), or LOTO lockouts.

---

## Screenshots

No screenshots are committed to the repository yet. Real captures from the running production build will be added after external device and visual homologation.

---

## Technology Stack

| Layer | Technology |
| --- | --- |
| UI Framework | React 19 (`react`, `react-dom`) |
| Language | TypeScript (`"strict": true`) |
| Build & Dev Server | Vite 8 (`@vitejs/plugin-react`) |
| Styling | Tailwind CSS v4 (`@tailwindcss/vite`) |
| Icons | `lucide-react` |
| Local Persistence | IndexedDB (`shift-record-db`), `localStorage`, `sessionStorage`, `BroadcastChannel` |
| Offline / PWA | Production-generated Service Worker (`dist/sw.js`) & `manifest.webmanifest` |
| Document Exports | `jspdf` (lazily loaded in `a4-*.js`), `jszip` (lazily loaded) |
| Testing | Node.js `tsx` (`tests/run-tests.ts`, 39 automated tests) |

---

## Architecture Overview

Shift Report Desk is a 100% client-side, local-first single-page application:

- **Unified IndexedDB (`shift-record-db`, version `2`, `schemaVersion: 3`):**
  - `state` store (`'primary'`): Complete `ShiftRecordDatabase` snapshot including shifts (`SHF-*`), occurrences (`OCC-*`), pending items (`PEND-*`), handovers (`HND-*`), field reports (`FOR-*`), drafts, settings, and monotonic `revision`.
  - `blobs` store (`id`): Binary photographic evidence blobs stored separately from JSON state, with shared-blob reference counting to prevent accidental deletion.
- **Multi-Tab Optimistic Concurrency (`src/lib/storage.ts`):** Every regular write validates `storedRev <= expectedRev` atomically inside the `readwrite` IndexedDB transaction before committing and broadcasts updates locally via `BroadcastChannel`.
- **Code Splitting & Bundle Hygiene:** Heavy routes and export engines (`RelatoriosCampoView`, `ConfiguracoesView`, `HistoricoView`, `export.ts`, and `a4.ts`/`jsPDF`) are loaded on demand via dynamic `import()`/`React.lazy`, keeping the initial entry bundle below `500 kB` (`498.65 kB` raw / `136.47 kB` gzip in `4.4.0-rc.1`).

See [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) and [`docs/DESIGN-SYSTEM.md`](./docs/DESIGN-SYSTEM.md) for full details.

---

## Installation & Local Development

### Prerequisites
- **Node.js 22+** (verified with Node `v22.24.0` and npm `10.9.9`)
- **Bun 1.x** (optional, recommended for reproducible lockfile installation via `bun.lock`)

### Install dependencies

```bash
# Reproducible install using the committed bun.lock
bun install --frozen-lockfile

# Or using npm
npm install
```

No `.env` configuration or API keys are required.

### Available Commands

| Command | Description |
| --- | --- |
| `npm run dev` | Starts the Vite development server on port `3000` (`http://localhost:3000`) |
| `npm run lint` | Runs strict TypeScript type checking (`tsc --noEmit`) |
| `npm run build` | Builds the production bundle in `dist/` with Service Worker & Web App Manifest |
| `npm test` | Runs the automated test suite (`tsx tests/run-tests.ts` — 39 tests) |
| `npm run verify:production` | Runs `lint`, `build`, production artifact checks, and `test` sequentially |
| `npm run preview` | Serves the compiled `dist/` directory locally for production/offline inspection |
| `npm run clean` | Removes generated `dist/` output |

---

## Usage Quick Start

1. Run `npm run dev` and open `http://localhost:3000` (or build and serve `dist/` with `npm run build && npm run preview` to test Service Worker offline behavior).
2. On first launch, choose **Start empty** for a clean operational workspace or **Explore demo** to inspect labeled fictional shifts, pending items, and A4 reports.
3. Open a shift, log chronological occurrences, track pending items across shifts, complete the 4-stage handover, or generate a 1-page A4 field report under **Relatórios A4**.
4. Export periodic backups (`.ZIP` with photos + `SHA256SUMS.txt` or `.JSON`) from **Configurações**.

---

## Testing & Verification

Run the full local verification pipeline:

```bash
npm run verify:production
```

The automated test suite (`tests/run-tests.ts`, **39 tests**) verifies:
- Midnight-crossing shift schedules and explicit timezone handling
- 4-stage handover state machine and anti-duplication invariants
- Occurrence revision history, pending audit trails, filters, and CSV formula safety
- Schema v1/v2 → v3 migrations, referential integrity, and rollback snapshots
- Bounded streaming PKZIP decompression, overlap/encryption/method/CRC-32 checks, and SHA-256 verification
- Multi-tab optimistic concurrency (`revision` preservation across reloads)
- First-run empty start and selective demo-only removal
- Strict 1-page A4 geometry engine, overflow blocking, and shared-blob garbage collection
- Byte-for-byte checks of the production service worker and offline routing tests with isolated browser APIs
- Official brand asset hashes/dimensions, WCAG AA contrast math, true-black CSS tokens, and `pt-BR`/`en` dictionary parity

For detailed verification evidence, see [`docs/QA-REPORT.md`](./docs/QA-REPORT.md).

---

## Privacy & Offline Operation

- **100% Local-First:** All operational records and photos stay exclusively in your browser's IndexedDB. Nothing is transmitted to external servers, analytics endpoints, or third-party APIs. See [`PRIVACY.md`](./PRIVACY.md).
- **Offline PWA:** Production builds generate a versioned Service Worker (`dist/sw.js`) precaching all shell assets, lazy route/export chunks, and official brand icons (`25` assets in `4.4.0-rc.1`), allowing full offline reload and operation without deleting IndexedDB data.
- **Security:** See [`SECURITY.md`](./SECURITY.md) for the local-first threat model and private vulnerability disclosure policy.

---

## Roadmap

See [`ROADMAP.md`](./ROADMAP.md) for realistic post-`4.4.0-rc.1` milestones (real-device homologation, licensing formalization, full English translation, and optional static hosting on Cloudflare Pages).

---

## Contributing

Contributions, bug reports, and technical feedback are welcome once the repository is published. Please review [`CONTRIBUTING.md`](./CONTRIBUTING.md) and [`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md) before opening issues or pull requests.

---

## Known Limitations

Key current limitations (detailed in [`docs/KNOWN-ISSUES.md`](./docs/KNOWN-ISSUES.md)):
- Real mobile hardware validation (Android/iOS PWA installation, rear camera, field GPS, native screen readers, and physical A4 printing) has not yet been executed in this automated environment.
- Four historical demo `.jpg` files referenced by the original Field OnePage Report samples were not provided; accessible placeholders are rendered without HTTP 404 errors until real photos are captured.
- English (`en`) translation currently covers the primary shell, navigation, onboarding, alerts, and settings; some secondary labels inside internal field subviews remain in `pt-BR`.
- Repository license is not finalized yet.

---

## License Status

No open-source license has been applied yet (`"private": true` in `package.json`, no `LICENSE` file). **Apache License 2.0** has been audited as the preferred candidate and verified compatible with all project dependencies; see [`docs/LICENSING.md`](./docs/LICENSING.md). Final license selection awaits explicit approval from the repository owner (`toliveiralima`).

---

## Authorship

Developed by **Thiago Oliveira Lima** — independent developer with experience in industrial maintenance and open-source software.

- GitHub: [github.com/toliveiralima](https://github.com/toliveiralima)
- Portfolio: [toliveiralima.pages.dev](https://toliveiralima.pages.dev/)
- Contact: `toliveiralima.dev@outlook.com`
