# Changelog

All notable changes to Doggy Bag will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed

- Each release now publishes a single GitHub release with its notes. Until now every release left an empty draft behind and the published release had no notes.

## [0.16.0] - 2026-12-12

### Added

- A new **Dashboard** that shows where the month stands at a glance: what will be left at month end, income and expenses as bars (received or paid, late, still open), late items with Pay and Receive buttons, the next 7 days, month over month, and bank balances.
- Insurance **documents open beside their claim**, with tabs for the claim's other documents, zoom, Back and Open in browser. **Download** saves a copy in your Downloads folder and never replaces a file that is already there.
- **Undo** on the confirmation message after recording a payment in full.

### Changed

- On the Budget page, **Pay** and **Receive** sit in the Paid column and stand out when an item is late. The other row actions are in one menu per row.
- **Add bill** and **Add income** at the top of each panel replace the per-category add buttons and the sidebar's Quick Add box.
- The sidebar's Left Over box is now **Left at month end** and uses the same words as the Dashboard.
- Every insurance claim row starts with the **service date**, and claims are sorted by it.

### Fixed

- Recording a payment often needed two clicks. The list was rebuilt after each save, which lost the next click and put the cursor back in Find. The list now updates in place, a row you just changed keeps its place, and the app window accepts the first click when it is in the background.
- Find shows "No matches" instead of empty tables when nothing matches.
- A long card name no longer squeezes the balance button beside it.

## [0.15.0] - 2026-10-31

### Added

- **Move to next month** on any open bill or income payment (row menu). The next month gets an ad-hoc copy named after the source month, e.g. "Rent (Oct)". An ad-hoc payment is removed from its month; a recurring one is recorded as skipped ($0) with a "Moved to …" note. This is the one change a locked month allows, so unfinished items can be carried out of a closed month.

### Removed

- The **Goals** feature. Goals were a layer on top of recurring savings bills; the Savings page already shows each account's planned and recorded transfers. On first start the app backs up your data (into `backups/` in the data folder) and converts goal contribution schedules into ordinary savings plans: a schedule is linked to the goal's account when that account is a savings or investment account (a goal "linked" to a chequing account becomes a plain bill in the Savings category), schedules of goals that were paused, bought or abandoned are deactivated, and the "Savings" category becomes a plain bill category. Use **Plan a transfer** on the Savings page to link a plan to an account. The old "unlinked" legacy savings amounts are no longer shown.

### Changed

- The Budget page's **Review budget updates** and **Refresh bill and income details** buttons are gone, along with the review flow. A new recurring bill, income or savings plan is added to the month you are viewing straight away (if it exists and is unlocked); editing an existing recurring item never changes existing months. Bank transaction name, URL and notes are now read live from Manage.
- Insurance reimbursements still on their way (submitted, or approved but unpaid) now appear in your newest month, dated the 1st, as expected income: a submitted claim shows the amount claimed instead of $0. They are never shown in a locked month, so locking a month or creating the next one carries them forward; a locked month's frozen snapshot keeps only the bill and settled lines. Submitted claims no longer appear on the calendar until the insurer decides.

### Fixed

- Reading a month twice in one request (for example the Budget page's leftover calculation) stripped the insurance lines from the first result and rewrote the month file on every load.

## [0.13.1] - 2026-10-17

### Added

- Linked Savings and Budget transfer planning, with recurring and month-only contributions and withdrawals.
- Selective review of new recurring entries and changed amounts/dates, with explicit monthly-override choices and version-scoped keep decisions.
- Goal pause/resume/completion behaviour that manages future contributions while retaining recorded history.

### Improved

- Responsive Budget and Savings layouts, clearer payment/receipt actions, keyboard focus handling, and balance snapshot timestamps.
- Legacy Savings reconciliation, historical source snapshots, month-lock protections, and complete backup/restore including uploaded documents.

### Fixed

- Payment amount/date persistence, partial-payment handling, projection discrepancies, and stale month responses.
- Concurrent data operations and corrupt-data handling with atomic individual-file replacement.
- Release packaging dependency mismatch by pinning Tauri JavaScript packages to their locked Rust counterparts. The unpublished v0.13.0 build was superseded by this release.

## [0.1.0] - 2026-01-04

### Added

- Initial release of Doggy Bag
- Monthly budget dashboard with income, bills, and expenses tracking
- Detailed monthly view with day-by-day breakdown
- Payment sources management (checking, credit cards, cash)
- Bills management with recurring billing periods (weekly, bi-weekly, monthly, semi-annually, annually)
- Income tracking with recurring periods
- Categories for expense organization
- Leftover calculation showing money remaining at end of month
- Undo functionality (5-level undo stack)
- Backup and restore (JSON export/import)
- Configurable data storage directory
- Settings page with appearance options
- Dark theme (default)
- Sidebar navigation with collapse/expand
- Zoom controls (Ctrl+/-, Ctrl+0)
- Tauri desktop application for macOS (ARM64)
- Bun-powered backend sidecar

### Technical

- Svelte 5 frontend with TypeScript
- Bun HTTP API backend
- Tauri 2.x desktop wrapper
- tsoa-generated OpenAPI spec
- Type-safe API client
- 600+ automated tests (frontend + backend)
- GitHub Actions CI/CD workflows
- ESLint + Prettier code formatting
- Vitest test framework with coverage

[Unreleased]: https://github.com/bradhannah/DoggyBag/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/bradhannah/DoggyBag/releases/tag/v0.1.0
