# Roadmap — Shift Report Desk

This roadmap reflects realistic, incremental milestones grounded in the current **`4.4.0-rc.1`** technical release candidate. Shift Report Desk intentionally stays **local-first, offline-capable, and free of paid cloud dependencies**.

> **No artificial dates or fabricated commitments:** Milestones advance only after concrete verification.

---

## Completed Foundation (`4.4.0-rc.1`)

- Unified Shift Record + Field OnePage Report single workspace (`shift-record-db`, `schemaVersion: 3`)
- Explicit first-run choice (*Start empty* vs. *Explore demo*) and selective demo-only removal
- Midnight-crossing shifts, explicit timezone support, chronological occurrence log with edit revisions, transferable pending queue (`PEND-XXX`), and 4-stage independent handover workflow
- Strict single-page A4 field report engine (`210mm × 297mm`) with reversible overflow routing to PDF Annex / `.ZIP` + `SHA256SUMS.txt`
- Hardened backup/restore with bounded streaming PKZIP decompression, CRC-32/SHA-256 verification, and multi-tab optimistic concurrency (`revision` + `BroadcastChannel`)
- Neutral Light + True Black (`#000000`) Dark + System themes with Royal Blue (`#4169E1`) accents and pure white A4 sheet rendering
- Offline PWA precache (`25` production assets), strict TypeScript, `< 500 kB` entry chunk, and 39 automated domain/security/SW tests

---

## Next Milestones (Pre-v1.0 Homologation)

### 1. Owner Review & License Formalization
- Explicit approval of **Apache License 2.0** (audited in [`docs/LICENSING.md`](./docs/LICENSING.md)), creation of `LICENSE` and optional `NOTICE` file, and removal of `"private": true` when ready for open-source release.
- First manual publication to `https://github.com/toliveiralima/shift-report-desk` and verification of live GitHub Actions CI run.

### 2. Physical Hardware & Cross-Browser Homologation
- Real-device PWA installability checks on Android Chrome and iOS Safari.
- Field validation of rear camera capture, photo EXIF stripping, and explicit-consent GPS capture.
- Physical A4 paper print validation from desktop and mobile spoolers.
- Native screen-reader testing (NVDA, VoiceOver, TalkBack) and cross-browser verification in Firefox and Safari/WebKit.
- Capture and commit real production screenshots for `README.md` / `README.pt-BR.md`.
- Owner decision regarding the 4 missing historical Field demo JPG images (provide originals or keep clean accessible placeholders).

### 3. Static Hosting on Cloudflare Pages (Optional)
- Deploy static `dist/` build via Cloudflare Pages free tier following [`docs/DEPLOYMENT-CLOUDFLARE-PAGES.md`](./docs/DEPLOYMENT-CLOUDFLARE-PAGES.md), validating HTTPS Service Worker registration and update lifecycle.

---

## Planned Post-v1.0 Local-First Improvements

- **Complete English (`en`) Coverage:** Expand localization from the current partial English UI to 100% coverage of all secondary forms, validation hints, and internal field subviews (keeping operator-authored records untouched).
- **Custom Field Report Templates (Local):** Allow operators to duplicate, customize, and export/import reusable local field inspection templates inside IndexedDB.
- **Storage Quota & Backup Reminders:** Optional local reminder when IndexedDB photo usage approaches browser quota or when recent operational changes have not been backed up to `.ZIP`.
- **Printable Shift Handover Dossier:** Dedicated print/PDF layout summarizing a closed shift's occurrences, carried-over pending items, and linked A4 report references.

---

## Permanently Out of Scope

To preserve simplicity, reliability, and zero operating cost, the following are intentionally **not** planned:
- Full CMMS / ERP / work-order billing suite
- Mandatory cloud accounts, centralized servers, or paid SaaS subscriptions
- Telemetry, usage tracking, or third-party analytics
- Automated AI text generation or chatbot assistants
- Replacing official plant safety permits (PT), LOTO procedures, or certified digital signatures
