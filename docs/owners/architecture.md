# architecture

What the architecture stream owns (docs/OWNERS.md has the rules; the owning stream edits this file, and a change of owner is the coordinator's).

| Area | Owner | Paths |
| --- | --- | --- |
| The page's start-up file (the composition root that wires the modules together; the start screen, menus and panels it wires stay artwork's) | architecture (from artwork, 13 December 2026) | `src/main.ts` (any stream may still make the small edits its own feature needs, and says so in its report) |
| Data schemas, and the module boundaries check | architecture (from 13 December 2026; the rules runner stays pipeline's) | `src/data/schema/**`, `tools/boundaries.mjs`, `docs/decisions/ADR-2026-12-13-architecture.md` |
| Background workers and their message protocol (what each worker computes stays with that area's owner) | architecture (from 13 December 2026) | `src/workers/**` |
| The start-up file's feature modules and the page's shared state (`Page`); the start screen, menus and panels split out here go to artwork as they move (docs/decisions/ADR-2026-12-13-architecture.md lists each module's owner) | architecture (from 13 December 2026) | `src/page/carriage.ts`, `src/page/dressing.ts`, `src/page/hooks.ts`, `src/page/line.ts`, `src/page/loop.ts`, `src/page/movers.ts`, `src/page/page.ts`, `src/page/report.ts`, `src/page/seams.ts`, `src/page/sky.ts`, `src/page/startup.ts`, `src/page/trip.ts`, `src/page/visit.ts`, `src/page/walk-in.ts` (a new module in src/page is architecture's unless artwork's file lists it) |
