# Contributing to Shift Report Desk

Thank you for your interest in contributing to **Shift Report Desk**! This document outlines practical guidelines to keep the project reliable, local-first, accessible, and easy to maintain.

> **Licensing Notice:** No open-source license has been finalized yet (`"private": true` in `package.json`, with Apache License 2.0 under evaluation by the owner). External contributions will be accepted after the repository license is formally approved and added.

---

## Core Project Principles

Before proposing a feature or pull request, please ensure your change respects these architectural invariants:

1. **100% Local-First & Offline-Ready:** No required backend servers, paid APIs, external telemetry, analytics, or cloud lock-in.
2. **Data Integrity First:** Never silently drop, truncate, or overwrite operational shift records, pending histories, handover snapshots, or photographic evidence.
3. **Strict 1-Page A4 Rule:** Main field reports (`210mm × 297mm`) must never truncate silently; overflow must route cleanly to the PDF Annex / `.ZIP` package.
4. **Visual & Brand Discipline:** Preserve the official Shift Report Desk symbol (`public/brand/*`), Royal Blue (`#4169E1`) primary accents, neutral light mode, true-black (`#000000`) dark mode (zero navy/slate tints), and pure white (`#FFFFFF`) A4 sheet rendering. Keep product identity separate from developer authorship branding.
5. **Accessibility (WCAG 2.2 AA):** Keyboard navigation (`Tab`, `Escape`), focus restoration in modals/drawers, semantic HTML landmarks, and verified contrast ratios are mandatory.

---

## Local Setup

```bash
# 1. Install dependencies reproducibly
bun install --frozen-lockfile
# (or: npm install)

# 2. Start local dev server on http://localhost:3000
npm run dev

# 3. Run full verification (strict TypeScript + production build + dist checks + 39 tests)
npm run verify:production
```

---

## Making Changes

1. **Open or check an issue first** for new features or architectural changes so scope and local-first fit are aligned.
2. **Create a focused branch** from `main`:
   - `feat/<short-description>`
   - `fix/<short-description>`
   - `docs/<short-description>`
   - `chore/<short-description>`
3. **Keep changes scoped and typed:** `"strict": true` is enabled in `tsconfig.json`. Avoid `any`, `innerHTML`, `dangerouslySetInnerHTML`, `window.alert`, and `window.open`.
4. **Add or update automated tests** in `tests/run-tests.ts` for any domain logic, backup/security boundary, persistence migration, or A4 layout change.
5. **Verify before pushing:**
   ```bash
   npm run verify:production
   ```
   Confirm:
   - `tsc --noEmit` passes with `0` errors
   - `npm run build` succeeds with `0` Vite chunk-size warnings (entry chunk `< 500 kB`, `jsPDF` kept lazy)
   - `npm test` passes completely
6. **Keep commits clean** using Conventional Commits (e.g., `fix(handover): prevent duplicate receipt on rapid submit`, `docs(readme): clarify offline backup limits`).

---

## Security & Sensitive Data

- **Never commit** real plant data, personal names/emails, operational `.json`/`.zip` backups, `.env` files, or API keys.
- Report security issues privately according to [`SECURITY.md`](./SECURITY.md) — never open public issues for exploitable vulnerabilities.

---

## Code of Conduct

All participants are expected to follow the [`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md).
