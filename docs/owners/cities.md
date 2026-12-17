# cities

What the cities stream owns (docs/OWNERS.md has the rules; the owning stream edits this file, and a change of owner is the coordinator's).

| Area | Owner | Paths |
| --- | --- | --- |
| Built lines (heavy rail) | cities | `data/lines/*.json` and `src/data/regions/*` for lines in Great Britain (except the default journey's), and for the heavy-rail lines abroad the closed mountain-line stream built (`beziers-agde`, `thusis-st-moritz`, `cadolzburg-nuernberg`, `furth-nuernberg`; their regions `beziers`, `albula`, `fuerth`'s base; tram, metro and suspended lines stay with trams), `tools/build-line.mjs`, `tools/build-lines.mjs`, `tools/line/core.mjs`, `tools/line/merge-index.mjs`, `tools/line/churches.mjs`, `tools/line/stopping.mjs`, `tools/line/walk.mjs`, `tools/osm-to-spots.mjs`, `test/calls.test.ts` |
| Trains (the Blender trial, 8 December 2026) | cities | `src/render/traffic/train.ts` (unowned before; given to cities by the coordinator for the trial of Blender-built units), `tools/models/` |
