# Who owns what

Each area of Window Seat has one owning stream. The paths are a guide, not a fence: a file that isn't listed belongs to the area it serves, and when that isn't clear, ask the coordinator.

**The rule**: before you build in another stream's area, message its owner (send_message to that stream's session, or ask the coordinator to pass it on) with what you need and why. The owner builds it, or agrees that you do. Don't build it on the side: two streams once built the same feature at the same time.

Small fixes that a check or a merge needs (a typo, a type error, a broken import) don't need asking; say so in your report.

| Area | Owner | Paths |
| --- | --- | --- |
| World tiles and terrain | junctions | `src/data/world/**`, `src/data/terrain/**`, `src/render/world.ts`, `src/render/world/**`, `src/render/terrain.ts`, `src/render/junctions.ts`, `tools/line/world.mjs`, `tools/line/terrain.mjs`, `tools/line/tiles.mjs`, `tools/line/junctions.mjs`, `tools/line/ea.mjs`, `tools/line/lod2.mjs`, `tools/osm-to-world.mjs`, `tools/lidar-to-terrain.mjs` |
| Trees, hedges and boundaries | canopy | `tools/line/canopy.mjs`, `tools/line/chm.mjs`, `tools/line/bounds.mjs`, `tools/line/barriers.mjs`, `src/render/world/bounds.ts`, `src/render/trees.ts`, `src/render/canopy-rule.ts`, `src/render/lineside.ts` (its trees and hedges) |
| Weather, season and foliage | climate | `src/sim/weather.ts`, `src/sim/season.ts`, `src/sim/climate.ts`, `src/sim/sun.ts`, `src/sim/timeofday.ts`, `src/app/season.ts`, `src/render/weather.ts`, `src/render/sky.ts`, `src/data/climate.json` |
| Planner, timetable and skeleton | skeleton-europe | `src/sim/network.ts`, `src/sim/services.ts`, `src/sim/connections.ts`, `src/sim/skeleton.ts`, `src/sim/condense.ts`, `src/sim/tier0.ts`, `src/app/network.ts`, `src/data/network/skeleton/**`, `tools/line/skeleton-osm.mjs`, `tools/line/network.mjs` |
| Transit and road traffic | trams | `src/sim/traffic.ts`, `src/sim/bus.ts`, `src/render/traffic.ts`, `src/render/bus.ts`, `src/data/traffic.json`, `tools/line/transit.mjs`, `tools/line/transit-files.mjs`, `tools/build-transit.mjs`, the tram and metro lines in `data/lines/` |
| Built UK lines | cities | `data/lines/*.json` and `src/data/regions/*` for lines in Great Britain (except the default journey's), `tools/build-line.mjs`, `tools/build-lines.mjs`, `tools/line/core.mjs`, `tools/line/merge-index.mjs` |
| The default journey, Stockport ⇄ Manchester Piccadilly, and its landmarks | slice-polish | `data/lines/piccadilly-stockport.json`, `src/data/regions/piccadilly-stockport/**`, `src/render/landmarks.ts`, `src/render/landmark-shapes.ts`, `src/render/concourse.ts`, `src/render/underpass.ts`, `src/sim/walkin.ts`, `tools/checks/slice.mjs`, `src/render/line.ts` (the track, the overhead line and their grouping into draws; trams changed its far track detail), `src/sim/crowd.ts` (where the crowd stands), `tools/line/stopping.mjs` |
| The tier-0 renderer (scenery by rule round skeleton lines) and the world built on the device (the shared open-terrain reader, the detail pack) | world-on-device (from artwork, 6 December 2026; artwork keeps the dressing of tier-0 buildings through `src/render/decals.ts`, so tier 0 keeps producing `WorldSquare` pieces) | `src/render/tier0/**`, `src/render/device/**`, `docs/decisions/ADR-2026-12-06-world-on-device.md` |
| Posters, graffiti and colour | artwork | `src/render/art/**`, `src/render/decals.ts`, `src/render/palette.ts`, the `--map-*` colours in `src/ui/styles/tokens.css`, the art items in `src/data/packs/**` |
| Journey and station pages (the static pages for search and sharing, their JSON, sitemap, robots and llms.txt) | artwork (7 December 2026, from the owner through the coordinator) | `tools/pages/**`, `src/sim/facts.ts` and `src/app/facts.ts` (the journey's facts, read by the pages and the loading screen), `src/app/share.ts`, the page templates and styles in `tools/pages/`, `src/data/site.json` (the name, tagline, canonical base and supporter link) |
| Loading and the service worker | streaming (closed: the coordinator) | `src/boot.ts`, `src/ui/loading.ts`, `src/app/retry.ts`, `src/render/ahead.ts`, `public/sw.js`, `tools/loadtime.mjs`, the chunking in `vite.config.ts` |
| The shared raw store of fetched source data | data-cache | `tools/rawstore.mjs`, `test/rawstore.test.ts`, the bucket's `raw/` prefix (the calls to it in each fetcher stay with the fetcher's owner) |
| Checks, CI and landing | pipeline (the data-cache session, from process, 7 December 2026) | `tools/check.mjs`, `tools/check-plan.mjs`, `tools/check-summary.mjs`, `tools/throttle.mjs`, `tools/green.mjs`, `tools/land.mjs`, `tools/rules.mjs`, `tools/generate.mjs`, `tools/whats-new.mjs`, `tools/json-merge.mjs`, `.github/**`, `.gitattributes`, `.githooks/**`, editor settings, `docs/STREAM-BRIEF.md`, `docs/OWNERS.md` (a check group's assertions belong to the area it covers; its harness to process) |
| The soundscape | sound (the process session, 7 December 2026) | `src/render/soundscape/**`, `src/data/soundscape.json`, `tools/audio-tap.mjs`, `tools/sound-bench.mjs` |
| The roadmap and ideas | ideas | `docs/ROADMAP.md`, `docs/IDEAS.md`, folding in `docs/streams/*.md` |
| Area review findings, the review tools and the Outside camera | area-review | `docs/reviews/**`, `tools/linestrip.mjs`, the `review-*` moments in `tools/shots.mjs`, `src/render/outside.ts`, `src/render/clearance.ts` |

A stream not listed here (a one-off feature) owns the files it adds, and asks before editing anyone else's.
