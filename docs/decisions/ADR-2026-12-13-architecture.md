# Architecture: the start-up file in modules, schemas, workers, late loading, render systems

13 December 2026. Accepted (the owner, 13 December 2026, "go ahead with all"). Updated as each step lands.

## Context

The four layers, the seeded sim and the network as data hold, and the build enforces them. What slows the game's
streams is packaging: `src/main.ts` was 1,305 lines with 88 imports, edited by every stream; there were no schemas for
the data, no workers, and `src/render/` was 48 loose files. Nothing here changes what players see or adds a dependency
beyond the approved list (ajv, madge).

## Decisions

### 1. The start-up file wires feature modules (`src/page/`)

- `src/main.ts` becomes the composition root: it makes the scene, the world and the views, then hands them to feature
  modules in `src/page/`. Code is moved, not rewritten, one module per landing.
- **One shared view of the page's state, `Page` (`src/page/page.ts`).** The start-up file's state is many `let`s that
  the loop, the panels and the hooks all read and set. Rather than rewrite them at once, the start-up file makes one
  `page` object, first thing (every field a getter, so nothing is read before it's made), whose getters (and the few setters) read its own variables, and a moved module reads `pg.j`, `pg.T`,
  `pg.route` where it read `j`, `T`, `route`. So a move changes no behaviour: the same values, read at the same time. As
  the file shrinks, each part's state moves into the module that owns it and its getter goes.
- **The modules and their owners.**

  | Module | What | Owner |
  | --- | --- | --- |
  | `src/page/page.ts` | The `Page` interface | architecture |
  | `src/page/hooks.ts` | `window.__journey` and `window.__view`, for the checks, shots and tools | architecture |
  | `src/page/report.ts` | Report a problem: the moment a report carries, and its sheet opened | architecture (the sheet itself, `src/ui/report.ts`, stays its owner's) |
  | `src/page/walk-in.ts` | The walk in's ground and the floor laid under it | architecture |
  | `src/page/carriage.ts` | The packs' newspapers on the seats and the lines overheard | architecture |
  | `src/page/onward.ts` | The onward card on arrival: the next trains out, and leaving for one | artwork (a panel) |
  | `src/page/visit.ts` | This visit's settings over the saved ones (a shared link's time, the checks' sky, riding with others, a reopened moment) | architecture |
  | `src/page/loop.ts` | The ride's loop: every frame of the train, the eyes, the sky, the world, the sound and the HUD's timers | architecture |
  | `src/page/hud-words.ts` | The HUD's words, on a train and on a walk or a bus, and the arrival's card | artwork (a panel) |
  | `src/page/movers.ts` | The other trains and trams moving on the line, given to the traffic view | architecture |
  | `src/page/start-screen.ts` | The start screen: its picker's data, another journey chosen, the board, the ways and the sky's choices | artwork (the start screen) |
  | `src/page/settings.ts` | The settings, Your look, what's new and the HUD's full screen and Hide buttons | artwork (menus) |
  | `src/page/line.ts` | The line: built, streamed round the camera, its shelters dressed, dropped at a seam | architecture |
  | `src/page/dressing.ts` | The ground the views stand things on, and the world's dressers: the walls' decals, the Outside camera's clearance, the road traffic (14 December) | architecture |
  | `src/page/trip.ts` | The day's trains and the other trains on the line, the train chosen and its view and crowd, and the trip through its steps (14 December) | architecture |
  | `src/page/sky.ts` | The start screen's sky choices (time of day, weather, season) and the sky's reflection on the glass and paint (14 December) | architecture |
  | `src/page/seams.ts` | The world, and made again in the next frame at a frame seam, the clock held meanwhile (14 December) | architecture |
  | `src/page/startup.ts` | The start's marks, the shaders compiled, one set of stations, the next journeys prefetched | architecture |

- `src/page/` is the view's side of the layers (it may import `src/render/`, `src/ui/` and `src/app/`); nothing in
  `src/sim/`, `src/data/` or `src/app/` imports it.
- The checks reach a moved module through the import graph (`tools/check-plan.mjs` counts a changed file as changing
  `src/main.ts`, its importer), so the groups whose `Covers:` line names `src/main.ts` still run for it.

### 2. Schemas for the data (`src/data/schema/`)

- **JSON Schemas, checked with ajv** (approved), one per kind of file: the network's index (`network`), a corridor's
  body (`corridor`), a place's record (`place`), a culture pack (`pack`), the ratings (`ratings`) and the iconic list
  (`iconic`), with the shapes they share in `defs` (ids, coordinates, dates, times, languages).
- **Written from the types** in `src/sim/types.ts` and `src/sim/packs.ts`, which stay the source of truth: a field
  added to a type is added to its schema in the same commit. Where the type is complete the schema refuses unknown
  keys (a corridor, its paths and features, the network's regions, places, corridors, junctions, operators and units,
  a pack's top level, the iconic journeys), so a misspelt key fails; open-ended parts (a pack item's kind-specific
  fields, a pack's `build` and `metro`, a pattern's alterations) are checked for their known fields only.
- **What a schema can't say is checked in code** (`tools/schemas.mjs`): a corridor's or place's file is named for its
  id, its reference path is among its paths, the index lists every corridor file and agrees on its region, and the
  patterns, junctions, places and corridors in the index point at what exists.
- **Run by the rules.** `node tools/schemas.mjs` checks every file in about half a second; `npm run rules` runs it as
  one of its rules (the runner is pipeline's, agreed with them). `test/schemas.test.ts` proves a broken track, an unknown
  feature kind, a misspelt key, a place off the globe and a one-call pattern are caught.
- The map's spots (`src/data/packs/spots/`) are a tool's output, not packs, and aren't checked as packs.

### 5 (begun). Module boundaries, checked with madge (`tools/boundaries.mjs`)

- Beyond the four layers the rules already hold: the page's entry (`src/boot.ts`) is imported by nothing and the
  start-up file (`src/main.ts`) by the entry alone; `src/page/` is wired by `src/main.ts` alone; a worker
  (`src/workers/`) is loaded as a worker, never imported, and imports nothing of the view's; and there are no import
  cycles but the known ones listed with their owner (each dropped from the list when broken; the check notes, without failing, when one has gone, as the fix and the
  list land on different branches). None is listed now: the last, `sim/packs.ts > sim/land.ts > sim/season.ts` (type-only), was broken by art-direction in
  c9742700. The two in the journey (`day > journey`, `journey > crowd > walk`, both type-only) were broken by moving
  `RunState` and `Known` into `src/sim/journey.ts` and `Pax` into `src/sim/walk.ts`, each re-exported where it was.
- The one world builder (`src/world/build/`, world-on-device's, agreed 13 December) is pure: it imports only `src/sim`,
  `src/data` and itself, never three, the panels, the app, the renderer, the document or fetch; `src/sim` and `src/data`
  don't import it, and the renderer, the workers (its `square` job) and the tools do.
- The render systems' boundaries (job 5's folders) are added here as the folders are made, with their owners.
  - `src/render/sound/` (sound): the soundscape's engine, mix and packs, the page's sound and the effects (from
    `src/render/soundscape/`, `sound.ts` and `sfx.ts`, 15 December).
  - `src/render/people/` (slice-polish; `others.ts` online's): the crowd, the player's own figure, the guard and the other
    real players (from `src/render/`, 15 December).
  - `src/render/view/` (slice-polish; `outside.ts` and `clearance.ts` area-review's, `ahead.ts` streaming's): the eyes,
    the maths of looking, the Outside camera and what it keeps clear of, the ground under a walk, distance culling and the
    way ahead for streaming (from `src/render/`, 15 December).
  - `src/render/line/` (slice-polish; `lineside.ts` canopy's, `junctions.ts` junctions', `tunnels.ts` and `boards.ts`
    architecture's): the railway, its tracks, overhead, stations, landmarks, lineside, tunnels, level crossings, signs and
    boards, and the stations' subways and concourses (from `src/render/`, 15 December).
  - `src/render/traffic/` (trams; `train.ts` cities', `legs.ts` slice-polish's, `tram-hold.ts` architecture's): the
    trains, the trams held at the lights, the buses and the journey's bus legs, the roads, their junctions and their
    traffic (from `src/render/`, 15 December).
  - `src/render/art/` (artwork): the culture packs' decals join the painted art they place (`decals.ts`, from
    `src/render/`, 15 December).
  - `src/render/world/` (junctions; `bounds.ts` canopy's): the world's squares' parts. The ground's cover is its own
    system there (`cover.ts`, `GroundCover`, from `BuildingsLayer` in `src/render/buildings.ts`, 18 December): the
    texture layers the terrain mixes in, which square holds which, and their painting on the page or in a worker; it
    reads the squares through a `CoverSource` (in or not, the land, the heights, the style, footprints and hedges), and
    `BuildingsLayer` keeps only `cover.paint` as a square comes in, `cover.near` as the train moves, and `dispose`. The
    buildings, the trees and the boundaries are next, each its own module beside it.
  - Each system's shape and budget: `src/render/system.ts` (architecture). `RenderSystem` (start, update, tidy up) for a
    system to take as it's next worked on; `SYSTEMS` names them and the scene's top-level groups each draws; the loop
    times each one's part of the frame (`SystemClock`, begin and end where it already calls it) and
    `window.__view.systems()` reports ms, draw calls and triangles per system (15 December).

### The loop's cost (the audit of 13 December, architecture's items and online's item 1)

- **The side of the road is data.** `src/data/countries/borders.json` lists the countries that drive on the left;
  `drivesLeft(code)` (`src/sim/borders.ts`) reads it, for the road traffic (`src/main.ts`) and the bus's lane
  (`src/sim/bus.ts` `laneOffset`, drawn by `src/render/traffic/bus.ts`). The page had tested lower-case codes against
  borders.ts's upper case, so Britain's traffic drove on the right (`test/driving-side.test.ts`).
- **Fewer frames where the view is behind the panels**: about 20 a second under any sheet during the ride
  (`sheetsOpen()`, `src/ui/sheet.ts`), timed by `performance.now()`, only once the world and the line round the camera
  are in (`world.progress()`, `stats().pending`, `__lineWaiting`, asked once a second), and never while a tool holds or
  steps the clock (`window.__hold`, `window.__frameT`). Not on the start screen (14 December): the squares and the line's
  sections are built a few a frame, and capped there the crossing group's Channel Tunnel bore came in after the train
  had left it (issue 21; with the start screen at full rate it passed four runs in four, capped two in three).
- **Nothing made per frame**: the train's place on the track looked up once a frame (into `trainAt`), one argument
  object each for the weather, the crowd, the sound and riding with others, the canvas sized by a ResizeObserver
  rather than read every frame, and the HUD's fade written only when it changes.
- **The resolution governor** (`src/app/governor.ts`, pure, `test/governor.test.ts`): asked once a second while the
  journey runs, it judges by the frames' own times (`frameSpread` in `src/app/vitals.ts`: the median and the worst 5%
  over the last 4 s), never the user agent: slow is a median over 25 ms (under 40 frames a second) or a worst 5% over
  50 ms (the stutter a median hides). After 8 s of slow it steps the pixel ratio 2 → 1.5 → 1.25 → 1, waits 4 s after
  each step, never goes up again in a visit, and is blind while paused, under a sheet or just after the calm frames.
  Only the pixel ratio changes (not shadows: turning them off hitches once). Drawing the far tier less far first was
  tried and measured (18 December): at 62% of its distance it saved 2 to 5% of the draw calls and 1 to 2% of the
  triangles at Stockport and on the Nightjet's morning, the world being a kilometre or two deep, and the frames came
  out slower, the slow windows spent on it rather than on the pixels. Off in an automated browser (the checks, the
  golden views and the line strips are unchanged) unless `window.__governor = true`; `window.__governor = false` turns
  it off anywhere. `node tools/longtasks.mjs --governor on` measures it on a throttled phone, and
  `window.__view.governed()` says where it stands.

### 3 (step 1). Background workers (`src/workers/`)

- **One small pool** (`src/workers/pool.ts`): one or two workers by the device's cores, each running the named, pure
  jobs of `src/workers/jobs.ts`. A job's input and output are plain data and typed arrays; the arrays' buffers are
  transferred back, not copied (`src/workers/transfer.ts`). Each job stays its owner's code, only named in the jobs
  file. Agreed with junctions, world-on-device and pipeline (streaming), 13 December.
- **Inline until the start screen is up**, and wherever there are no workers (Node, the tests), when
  `window.__workers = false`, or after a worker fails: the same function, the same result, so nothing about the
  journey depends on where a job ran (`test/workers.test.ts`). The workers' chunk is a hashed asset under `assets/`,
  which the service worker keeps, fetched only after `window-seat-started`.
- **Step 1, the world's squares**: `decodeWorld` (junctions, `src/render/world/tiles.ts`), at its two call sites in
  `src/render/world.ts` (the squares round the camera and the skyline's). Next, with their owners: the base and fine
  tiles' `decodeGrid` and `seaRuns` (junctions; `Formation.cut` and `seaAt` stay on the main thread, and the decode
  path stays re-entrant per key as `World.addTracks` re-fetches), then tier 0's `readTile` with `fetchWater` and
  Overture's reader (world-on-device), and `deviceFine` handing `addFine` its Int32Array directly.
- **Boundaries** (`tools/boundaries.mjs`): a `*.worker.ts` is never imported, and nothing a worker reaches imports
  three or the panels or names the document.
- **Measured** with `node tools/longtasks.mjs` (a 390×844 phone, the CPU 4x slower, riding at 8x for 40 s, the median
  of three, software GL), workers off and on, on the same build, 13 December: off, 65 long tasks riding (39.3 s in all,
  the longest 3.5 s), frame p95 2.55 s, 28 long tasks to the start screen; on, 63 (39.6 s, 3.6 s), p95 2.55 s, 29. **No
  measurable change**: decoding the squares isn't what holds the thread; building their meshes and drawing are (the
  buildings' Builder, the terrain's gridGeometry, the line's linekit). The pool stays as the way in for those, which
  are the next steps with junctions, and the measure to judge them by; a job that doesn't move these numbers isn't
  moved for its own sake.
- **Step 1 taken back, 14 December**: since junctions' railIn (a line's section waits for the built squares under it
  before it attaches), the worker's round trip delayed the squares enough that the Channel Tunnel's bore came in after
  the train had left it (the crossing group, issue 21). Bisected: each branch alone drew it, the two together didn't;
  with `window.__workers = false` it was drawn again. As decoding there had moved no number, `decodeWorld` runs inline
  again in `src/render/world.ts`; the pool and its job stay for the mesh builders. **Rule**: a job on the path a
  section, a tile or the first frame waits for goes to a worker only when it's measured faster end to end there, and
  the crossing and stream groups pass with it.
- **Before a worker, a budget** (14 December): the ground round the camera is built `LOOK_BUDGET` (8 ms) a look,
  nearest first, at least one piece, the rest next frame and counted as pending (`TerrainLayer.update(x, z, until)`,
  `src/render/world.ts` look). On the 4x CPU phone profile, the longest frame after a jump to the airport trip's
  concourse went from 5.2 s to 2.4 s (median of 3; unthrottled 2.3 s to 1.8 s), and the jump to its board from 6.9 s
  to 6.1 s. Then a square's buildings and its cover's painting went under the same budget once the start is shown
  (queued, nearest first, counted as pending): 1.9 s and 4.9 s at 4x (unthrottled 1.6 s and 2.6–3.0 s). The jump
  itself (`enterStep`) takes about 1 ms; what's left is drawing in the frames after it (one new shader, about 60 ms).
- **Step 2 not taken, 14 December**: measured over the airport trip's start, 15 s of riding, a jump and 15 s more
  (unminified build, unthrottled, 35 s busy): `decodeGrid` 43 ms, `seaRuns` and `encodeGrid` under 1 ms in all, too
  little for a worker's round trip. The ground's meshes cost 3.2 s, nearly all of it the sky's openness (`skyOpen`, 24
  height reads a vertex), and a height read goes through every tier and the formation's carving (`cut`: `carve` 1.4 s,
  the rail's level 1.2 s): a worker would need all of that state copied to it, so it stays on the main thread under
  the budget. A height map now remembers the grid it was last asked for (`GridMap`, `src/render/terrain.ts`), the same
  heights for less: `sample` 1.3 s → 0.46 s, `skyOpen` 3.3 s → 2.8 s; the golden views as before it. The one job that
  would suit a worker is the cover's painting (`drawCover`, 1.9 s, on a canvas from a square's data alone), with
  OffscreenCanvas.
- **Loaded late (job 4), 14 December**: the first load is counted from the build's manifest (`dist/.vite/manifest.json`):
  the entry's static imports and those of the modules `src/boot.ts` always imports (`START` in `tools/bundle.mjs`), so
  a dynamic import is late by definition (Supabase, already lazy, had been counted: 863 → 820 KB). Then the terrain
  data a journey may not need left it: every region's tile manifest (a lazy glob, the route's own fetched by
  `loadTerrain`, 820 → 759 KB) and the first slice's base (`src/render/terrain-first.ts`, fetched by `loadTerrain` for
  a route standing on it, 759 → 686 KB). To the start screen unthrottled: Stockport 14.2 → 12.2 s, Euston 14.2 →
  11.8 s, Paris 7.0 → 6.7 s, Thusis 4.7 → 4.3 s, Cadolzburg 8.2 → 6.7 s, Plymouth 23.8 → 21.0 s. Next, view code not
  needed before the start screen (sound, the online panels, the legs' views) as their own chunks.
- **The cover painted in a worker, 14 December**: the painting is split in two. On the page, a plain `CoverPlan`
  (the land's and the local stone's colours, each field's paint, the road markings, the footprints and hedges); the
  canvas calls in `paintCover` (`src/render/world/cover-paint.ts`, nothing of three or the DOM), which paints on the
  page's canvas or, as the job `paintCover`, on an OffscreenCanvas in a worker. Once the start is shown, and only
  where OffscreenCanvas paints in 2D (a feature test, `offscreen2d`: not Safari before 16.4), a square's layers are
  painted there, each kept for it meanwhile and used only if it's still that square's when it comes back; paints in
  flight count in the world's pending. Before the start, and anywhere without it, they're painted on the page as
  before. On the 4x CPU profile (the airport trip's jump to its concourse, median of 7): the world settled in 52.3 s
  against 62.8 s, the longest frame 2.5 s against 3.0 s, long tasks 54.8 s against 64.8 s in all; the board the same
  (4.9 s against 4.7 s, within the runs' spread). The golden views as before; crossing, stream, tier0, fetch and
  slice pass.
