# Security Policy

## Supported Versions

Shift Report Desk is currently in pre-release technical validation (`4.4.0-rc.1`). Security fixes are applied to the active development branch (`main`).

| Version | Supported |
| --- | --- |
| `4.4.0-rc.1` (active development) | Yes |
| Earlier checkpoints (`<= 4.3.x`) | No |

---

## Reporting a Vulnerability

**Please do not report security vulnerabilities through public GitHub issues or pull requests.**

To report a potential vulnerability privately:

1. Use **GitHub Private Vulnerability Reporting** (Security Advisories) once enabled on `https://github.com/toliveiralima/shift-report-desk/security/advisories/new`, **or**
2. Send an email to **toliveiralima.dev@outlook.com** with the subject `[Security] Shift Report Desk — <brief summary>`.

Please include:
- A clear description of the issue and affected component or file
- Steps to reproduce (synthetic test payload preferred — never include confidential plant or personal data)
- Potential impact and any suggested remediation

We aim to acknowledge reports within **5 business days** and coordinate disclosure responsibly after a fix is verified.

---

## Security Architecture & Boundaries

Because Shift Report Desk is a **100% client-side, local-first web application**, its primary security boundaries focus on untrusted local file imports, browser storage integrity, and DOM/export safety:

- **Hardened `.ZIP` / `.JSON` Backup Parsing (`src/lib/field/export.ts`, `src/lib/domain.ts`):**
  - Raw PKZIP binary header inspection (`inspectRawZipEntries`) before archive normalization: rejects ZIP64, multi-disk archives, Unix symlinks, encrypted entries, unsupported compression methods, overlapping compressed ranges, path traversal, case-insensitive collisions, and entries outside the strict allowlist (`manifest.json`, `blobs/`, `blobs/<SAFE_ID>`).
  - Bounded streaming decompression (`extractBoundedRawZipEntry` via `DecompressionStream('deflate-raw')`) enforces hard per-entry (`15 MB` blob / `10 MB` manifest) and cumulative (`200 MB`) byte caps even if ZIP headers forge smaller declared sizes, plus per-entry CRC-32 and SHA-256 verification.
  - JSON validation enforces maximum nesting depth (`24`), rejects prototype-pollution keys (`__proto__`, `constructor`, `prototype`), and verifies referential integrity before commit.
- **CSV Formula Injection Defense:** Exported CSV cells beginning with `=`, `+`, `-`, `@`, `\t`, or `\r` are safely neutralized.
- **DOM & Runtime Safety:** TypeScript `"strict": true`; zero `innerHTML`, `dangerouslySetInnerHTML`, `eval`, `new Function`, or `window.open`; paired `URL.createObjectURL` / `URL.revokeObjectURL` lifecycle management.
- **Multi-Tab Persistence Safety:** Atomic IndexedDB read-check-write transactions validate monotonic `revision` numbers to prevent silent cross-tab overwrites.
- **Same-Origin Service Worker Scope:** Production `sw.js` caches only same-origin static build assets, never intercepts third-party hosts or API/private paths, and never wipes IndexedDB.
- **Photo Privacy:** Optional EXIF metadata stripping on exported copies of photographic evidence (while preserving original binaries locally).

---

## Out-of-Scope Threats (By Design)

- **Physical device / OS compromise:** Data in IndexedDB is accessible to anyone with unlocked physical access to the browser profile; use device encryption and OS-level authentication.
- **Server-side identity / cryptographic signing:** Operator names in shift opening, delivery, and receipt are **locally declared text records**, not server-authenticated identities or legally binding digital signatures.
