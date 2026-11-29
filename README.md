# AnaLens

**From Manufacturing Data to Operational Insights.**

AnaLens is a browser-first analytics workspace for discrete manufacturers. It helps teams turn existing production and downtime spreadsheets into validated operational metrics, evidence-backed loss assessments, and improvement opportunities.

## Product principles

- **Local-first by default:** uploaded source records are processed in the browser and are not sent to an AnaLens server.
- **Explicit mapping:** column suggestions are reviewable; ambiguous fields are never silently assigned.
- **Data-quality before analytics:** issues are surfaced with severity and row-level context.
- **Honest metrics:** every metric reports whether it is calculated, calculated with limitations, or unavailable.
- **Evidence before explanation:** findings point to records and suggest investigation; correlation is not presented as proven root cause.

## Development

The first milestone establishes the data foundation: a synthetic manufacturing demo, import and mapping primitives, validation, production-loss calculations, and automated tests.

The application stack is React, TypeScript, Vite, Tailwind CSS, and a browser-side analytics layer. Raw uploaded files remain client-side.

## Status

Early development. See the repository issues and subsequent feature branches for implementation progress.
