# Privacy Policy — Shift Report Desk

**Effective status:** Applies to the local-first open-source codebase of **Shift Report Desk** (`4.4.0-rc.1`).

---

## Core Privacy Commitment

**Shift Report Desk does not collect, transmit, sell, or share your data.**

The application runs **100% locally inside your web browser**. There is no backend server, no user account system, no cloud database, no analytics SDK, no advertising tracker, and no telemetry endpoint.

---

## What Data Is Stored Locally

All operational data you create stays exclusively on your own device using standard browser storage APIs:

| Storage Mechanism | Key / Database | Purpose |
| --- | --- | --- |
| **IndexedDB** | `shift-record-db` (`state`, `blobs`) | Shifts, chronological occurrences, pending items, handover snapshots, A4 field reports, drafts, preferences, and photographic evidence blobs |
| **localStorage** | `shift-record-theme` | Theme preference (`light`, `dark`, `system`) applied before first paint |
| **sessionStorage** | `sr_ui_filters_v1` | Temporary filter/search state during the current browser session |
| **Cache Storage (PWA)** | `shift-record-shell-v2-*` | Static application code, CSS, and official brand icons for offline use (never stores operational records) |

---

## Device Permissions (Camera & Geolocation)

- **Camera / Photo Library:** Accessed **only** when you explicitly choose to capture or attach photographic evidence to a field report. Photos are stored locally in IndexedDB.
- **Geolocation (GPS):** Disabled by default. Requested **only** when you explicitly opt in inside a field report capture form. Coordinates are stored solely inside that local report.
- **EXIF Metadata Stripping:** Enabled by default (`defaultStripExif: true`) so exported report copies remove embedded camera EXIF/GPS metadata while preserving the original evidence locally.

---

## Cross-Tab Communication

When multiple tabs of Shift Report Desk are open on the same device and browser origin, the browser's local `BroadcastChannel` API (`shift-report-desk-sync-v1`) is used solely to synchronize revision numbers between your local tabs. No data leaves the browser.

---

## Static Hosting Notice

If you access Shift Report Desk through a static web host (such as Cloudflare Pages or an internal company intranet), standard web server HTTP access logs (e.g., IP address and requested static asset URLs) are governed by that host's infrastructure policy. Your operational records, shifts, notes, and photos remain strictly inside your browser and are never sent to the static host.

---

## Your Full Data Control

At any time inside **Configurações (Settings)**, you can:
- **Export** all operational records and photos as a portable `.ZIP` archive (with `SHA256SUMS.txt`) or `.JSON` file.
- **Remove demo data only** while preserving real operational entries.
- **Clear browser site data** through your browser settings to remove all local storage permanently.

---

## Contact

For privacy questions regarding the Shift Report Desk project, contact **Thiago Oliveira Lima** at `toliveiralima.dev@outlook.com`.
