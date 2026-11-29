# AnaLens

**From Manufacturing Data to Operational Insights.**

AnaLens is a browser-first analytics workspace for discrete manufacturers. It helps teams turn production spreadsheets into validated operational metrics, evidence-backed loss assessments, and improvement opportunities.

## Current release: Data Foundation 0.7 — Cross-session Comparison

The first development milestone includes:

- A synthetic precision-components manufacturing dataset (3 lines, 2 shifts, 30 days).
- Downloadable production-summary and matching downtime-event CSV examples for end-to-end import testing.
- Production-summary import from CSV, XLSX, and XLS.
- Separate downtime-event worksheet/file import, including multi-sheet workbook selection.
- Explicit event-to-production linkage using a shared source record ID or a date + line + mapped shift/product composite key.
- Linkage outcomes (matched, ambiguous, unmatched) and event-level validation. Unmatched events remain available for category Pareto but are not treated as linked to a shift.
- Worksheet selection, header suggestions, and explicit column mapping.
- Ambiguous headers such as Output are not silently assigned.
- Validation for missing fields, invalid ranges, duplicate records/events, linkage ambiguity, and reconciliation for records that have linked downtime events. Row-level findings retain an explicit source type and normalized record ID for traceability.
- Availability, performance, quality, OEE, production attainment, and reject-rate calculations with explicit metric statuses.
- Downtime Pareto and evidence-led operational observations when event data is present.
- Local CSV exports for production records and downtime events.
- A self-contained HTML analysis report with KPIs, per-line comparison, downtime Pareto, linkage coverage, validation findings, and calculation boundaries. The report can be printed or saved as PDF from a browser.
- A filtered operational investigation workspace for line, shift, product, and downtime category.
- Browser-local saved analysis sessions using IndexedDB, including production and downtime rows, original source-value snapshots, active filters, and selected record/issue context.
- Saved-session management to reopen, rename, delete, and export complete JSON analysis packages; JSON packages can be imported into another AnaLens browser workspace without overwriting the source session.
- Reusable production and downtime column-mapping profiles, matched against the exact source header set and stored locally in IndexedDB.
- Versioned session records and validation when restoring stored data; local-storage failures are surfaced rather than silently ignored.
- A cross-session comparison workspace for baseline/follow-up sessions or separate date windows within one saved analysis.
- Independent date, line, shift, and product scopes on both comparison sides.
- OEE-component, production-output, and categorized-downtime differences, including downtime minutes per 100 planned production hours.
- Downloadable HTML comparison reports with initiative annotations, event-link coverage, percentage-point KPI deltas, and explicit interpretation boundaries.
- Row-level inspection that connects validation findings to normalized production records or downtime events, with source worksheet row references and original imported values retained in the browser and included in saved sessions.
- CSV exports quote data and neutralize formula-leading cells to reduce spreadsheet formula-injection risk.
- Unit tests and a GitHub Actions verification workflow.

## Product principles

1. **Local-first by default.** Uploaded source records are parsed and analyzed in the browser. AnaLens does not send production rows to a server.
2. **Explicit mapping.** Column suggestions are reviewable. Ambiguous fields require a human decision.
3. **Data quality before analytics.** Errors, warnings, and informational limitations are surfaced before interpretation.
4. **Honest metrics.** A KPI is labelled calculated, limited, or unavailable based on input coverage.
5. **Evidence before explanation.** Findings show measurable observations and suggest investigation. Correlation is not presented as proven root cause.
6. **Separate data grains.** Shift-level production records and event-level downtime records are distinct entities. Do not add downtime event minutes on top of shift downtime when calculating availability.

## Technology

- React 19 + TypeScript
- Vite 8
- Tailwind CSS 4 (with a small custom design system)
- Papa Parse for client-side CSV
- SheetJS Community Edition 0.20.3 for client-side Excel files
- Vitest for unit testing

Node.js 22.12+ is recommended.

## Run locally

    npm install
    npm run dev

Run tests and production build:

    npm test
    npm run build

## Supported production-summary fields

Required for the first production analysis: date, production line, planned production minutes, total output, good output, and either operating minutes or downtime minutes.

Optional fields: shift, product, rejected output, ideal cycle time (seconds), and planned output. Without valid ideal cycle time, performance and OEE are unavailable or limited rather than inferred.

The import workflow handles production-summary worksheets and separately mapped downtime-event worksheets. The two data grains remain separate. The investigation workspace filters the canonical records and follows a validation issue back to its exact production or downtime source. Original source row values are retained with the analysis. Saved sessions persist locally in IndexedDB and restore the dataset plus its investigation filters and selected source context. Mapping profiles are reusable only when the source contains the exact header set used to create them; changed schemas still require manual review. JSON session packages preserve source Date values and can be moved manually between browsers. Cross-session comparisons read from saved sessions, apply independent filters on each side, and report descriptive differences rather than causal proof. Comparison scopes should be aligned for product/shift mix, planned time, and event-log completeness before interpreting changes. Cloud authentication and cloud synchronization are not part of this milestone.

## Data model boundary

A ProductionRecord represents a line/shift/product/time-bucket summary. A DowntimeEvent represents one categorized event linked to a production record. Availability uses production-record time totals. Pareto uses event durations. Event durations can be reconciled against planned minus operating time, but are never added a second time to availability.

## Synthetic demo

The synthetic dataset is explicitly labelled. It is generated for product demonstration and repeatable unit tests, it is not customer data and should not be used to benchmark a real facility.
