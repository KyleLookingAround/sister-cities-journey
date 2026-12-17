# architecture

Serves: the architecture card (the owner, 13 December 2026, "go ahead with all").

## Status

- Started 13 December 2026 (the owner: "start the architecture stream now"). Green at 173f4d9 (Check run 49105109737).
- Job 1, the start-up file split: `src/main.ts` 1,305 → 414 lines (88 → 79 imports), into 19 modules in `src/page/` behind the page's shared state (`src/page/page.ts`) (docs/decisions/ADR-2026-12-13-architecture.md, with each module's owner).
- Job 2, schemas: `src/data/schema/` (ajv) for the network, corridors, places, packs, ratings and the iconic list, with the cross-references, in `tools/schemas.mjs`, run by `npm run rules` (pipeline agreed).
- Job 5 begun: `tools/boundaries.mjs` (madge) checks the module boundaries and the import cycles in `npm run rules`. Cycles in `src/sim`: 3 → 1, and 0 once art-direction's c9742700 is on the coordinator branch.
- The audit: traffic and buses keep left in Britain, Ireland and the other left-hand countries (`drivesLeft` in `src/sim/borders.ts`, from `src/data/countries/borders.json`); about 20 frames a second under a sheet during the ride, once the world is in (the start screen back at full rate, 14 December: issue 21); one track lookup and no allocations a frame; a resolution governor that steps the pixel ratio down from measured fps (`src/app/governor.ts`).
- Job 3 step 1: the worker pool (`src/workers/`); decoding the world's squares there was taken back on 14 December (it delayed the squares a line's section waits for, so the Channel Tunnel's bore came in late: issue 21). Measured on the 4x CPU phone (`node tools/longtasks.mjs`, median of 3): no measurable change (ride long tasks 65 → 63, frame p95 2.55 s both); the cost is in mesh building, next.
- First load 1,137 → 1,142 KB gzipped (the worker's chunk, 1.6 KB, loads after the start screen).

## Next

1. Workers: step 2 measured and not taken (decoding the heights is 43 ms in all; the meshes' cost is the sky's openness over every height tier, docs/decisions/ADR-2026-12-13-architecture.md). The cover's painting is in a worker on an OffscreenCanvas (feature-tested, painted on the page where there's none): at 4x CPU the world settles 17% sooner after a jump, the longest frame 3.0 → 2.5 s.
2. Load the heavy view parts late (manualChunks for view code, with streaming).
3. Go on with `src/main.ts`: the world and frame seams (`src/page/seams.ts`) the sky's choices (`src/page/sky.ts`) the ground and the world's dressers (`src/page/dressing.ts`) and the trip (`src/page/trip.ts`) done; the list is finished.
4. The renderer in system folders, starting with junctions' drawCover and BuildingsLayer split.

## Ideas

- A player on a slow phone gets a steady picture instead of a stuttering one: the resolution governor's measured fps (`src/app/governor.ts`) could also thin the far scenery tier, the same rule everywhere. Serves the performance card.

## Proposal: the night condensed (R26 step 2, 16 December 2026)

The hours between the last lit town and dawn pass quickly, the train back at real time for each lit station, the border and the dawn, the view never skipped. A design to agree before building; the test case is the Caledonian Sleeper, Euston to Fort William (23:13, 479 minutes, in the skeleton with real times: the sleeper patterns don't hurry, so its 07:12 arrival is true).

- **Where the rate lives.** A schedule worked out from the plan, applied by the app's clock; the sim is untouched. `src/sim/pace.ts` (pure, no DOM): `paceOf(journey, opts) → Pace`, how fast time runs at each moment of the journey's own time `t`, from the journey (its calls, the places it passes, its borders) and the sun (`src/sim/sun.ts`) at the train's place and hour. It draws no random numbers, so the same seed gives the same journey and the same pace. The app's clock (`src/app/clock.ts`) turns real seconds into journey seconds through it (`pace.advance(t, realDt)`, worked out exactly from the schedule's pieces, so a frame's length never changes where the train is), times the player's chosen rate. The sim's `t`, its seeded events and the timetable are the same as at true pace.
- **What's quiet, what's lit.** Fast only where it's dark: the sun more than 6 degrees under the horizon at the train (after civil dusk, before civil dawn). Within that, real time (rate 1) round:
  - every call, from 10 minutes before it arrives to 5 after it leaves (the stop, the platform, the doors, pulling away);
  - every station passed with a lit town: its place's settlement a city or a town, or 5,000 people or more (OSM's, already in the skeleton's places), or its land at least a third built up (GHSL, already in), ±3 minutes;
  - every border crossing, ±5 minutes (`src/sim/borders.ts`);
  - the dawn: from civil dawn on, all real time.
  Black Marble, once built (art-direction's step 3 needs it for the town glow), can take over "lit" by its brightness at each place, the same rule with a better reading; nothing waits on it.
- **How fast, and the easing.** At most 20× (the night's 8 hours in about 25 minutes, the stops at real time). The rate changes only along an ease: in log of the rate, over about 6 real seconds each way (smootherstep), so 1× to 20× is a gentle surge and never a step. Each slowing ends before the window it's for begins, so the train is at real time as the platform comes into view. A quiet stretch too short for a ramp up and a ramp down doesn't speed up at all.
- **What the screen shows.** The clock in the corner is the journey's own time, running fast: past 02:00 in a minute is the point. A small chip by the speed controls says what's happening ("Night ×20 · real time again at Crewe, 01:58"). The boards at calls show the timetable as now; calls are always at real time. Announcements due while time runs fast are left unsaid, as at 4× and 16× already; the morning's "We will shortly be arriving at Fort William" comes at real time with the dawn (step 4's). The sound stays the train's at its real speed.
- **Dropping back to real time.** Tapping 1× or the chip eases back to real time over 2 seconds and keeps it for the rest of the night. A setting, "Pass the night quickly", on by default for sleepers, saved on the device. 4× and 16× still work as they do (the faster of them and the night's pace applies); Skip still jumps to the next thing worth seeing.
- **The world keeping up.** At 20× the train covers about 1 km a second, faster than the world can stream. Today, when the world falls behind, the loop cuts the rate to 1× (`holdForWorld`): that would be a step. Instead the night's pace eases down towards what the world can keep up with (the same 6 second ease), and back up once it's in. Dark squares might be coarser to stream (art-direction and world-on-device): not needed for this step.
- **Later, any long journey.** The same schedule, with "quiet" taken from the dull stretches (no call, landmark, viaduct or station passed) rather than from the dark, can pace a long day journey; the night's is the first use.
- **Checks.** `test/pace.test.ts`: the schedule is the same for the same seed and different for a different day; the rate never steps (sampled every journey second, each change within the ease's slope); real time at every call, lit pass, border and after dawn; `advance` adds up over any split of a stretch (one big frame or many small ones reach the same `t`). A browser group, `night`: Euston to Fort William, a jump into the night, then a ramp up and down watched frame by frame: the clock never goes back and never moves more than the rate allows, and the train's position along the line stays continuous (each frame's step within its speed times the rate times the frame); and tapping 1× brings it to real time within 2 seconds.
- **Phone first, no new data.** All of it is from data already loaded for the journey; the schedule is worked out once per journey (a few hundred pieces) and nothing runs per frame but one lookup.

## Proposal: background workers (job 3), for junctions, world-on-device and streaming

- **The problem, in the player's words**: on a phone, the view stutters as the world streams in ahead of a fast-forwarded train, and the start screen takes longer than it should, because every tile is decoded and every mesh filled on the one thread that also draws.
- **What exists**: nothing runs off the main thread (no `new Worker`; one OffscreenCanvas, src/render/tier0/dem.ts:83). Several decoders are already pure, data in and typed arrays out: `decodeGrid`/`seaRuns` (src/render/terrain.ts), `decodeWorld` (src/render/world/tiles.ts:65), `readTile` (src/render/tier0/mvt.ts:58), the decoding half of `fetchTile` (dem.ts:77), `fetchWater`'s mask and distance transform (dem.ts:26), `deviceFine` (src/render/device/fine.ts:50).
- **Two ways**: (a) one worker per kind of job, each owner's module; (b) **one small pool (`src/workers/pool.ts`, 1 to 2 workers by `navigator.hardwareConcurrency`) running named, pure jobs** that each owner registers from its own file (`src/workers/jobs/<owner area>.ts` re-exports the owner's pure function). (b) is the proposal: one protocol, one place to measure, and fewer threads on a phone. A job's input and output are plain data and transferable typed arrays; nothing of three or the DOM crosses (tools/boundaries.mjs refuses it). With no workers (a test, an old browser), the pool runs the same function inline, so the sim and the checks are unchanged.
- **The order**: 1. the pool and `decodeWorld` (squares, the most bytes); 2. `readTile` with `fetchWater` (tier 0); 3. the fine tiles' `decodeGrid`, and `deviceFine` producing the Int32Array that `addFine` takes directly (no text round trip); 4. later, and only with each owner, the array-filling halves of `gridGeometry`, the buildings' Builder and the line's linekit (they need a heights snapshot or a split from THREE).
- **What could fail, and how we'd know**: the order tiles arrive in changes, so a check that waits on a count could flake (they wait on `world.progress()`, which is unchanged); postMessage copies (jobs transfer their buffers); the first-load bytes grow by the worker's chunk (tools/bundle.mjs watches; it loads after the start screen). Golden views must not change.
- **Done**: on the 4x CPU phone profile (`node tools/longtasks.mjs`), fewer and shorter long tasks while riding at 8x, frame p95 no worse, the golden views unchanged, and every check group green.

## Found

- **For pipeline (16 December, issue 33)**: `test/skeleton.test.ts`'s "Great Britain plans across lines quickly" times plans against a fixed 600 ms. Locally a plan takes about 290 ms, with runs varying by about ±40 ms; CI runs about twice as slow and failed at 629 ms after a small per-step cost in the planner, since taken out (95ef16fd). Scaling the limit by the run's measured slowness, as the browser groups do (tools/check.mjs's calibration), or counting the planner's steps instead of timing them, would stop it sitting on the edge. Pipeline's to decide; the limit is unchanged.

**The slice's landmarks read too early on a slow runner (15 December 2026).** World-on-device's run 49616891437 failed slice once (Piccadilly to Stockport, the Stockport end's landmarks missing) and passed on retry. Not a claim falling between sections: it didn't reproduce in a run of all eight rides at 4x CPU here, the missing set was exactly the far end's, and an ordering gap would fail every time. The check read 120 ms after each jump, before the sections at Stockport were built (one a frame, each once the rail's level under it is in). It now waits until none within sight is still to build (`window.__lineWaiting`) before it reads.

**Unused export deleted (world-on-device, for knip's exports check, 14 December 2026).** Nothing used the `STOP_BACK` export from src/render/traffic/tram-hold.ts (the constant stays, used in its file). knip.json now ignores exports used only in their own file, and Check is to fail on a new unused export. Bring one back from git if it's wanted.

**Unused exports deleted (world-on-device's audit, 14 December 2026).** Nothing imported or called `firstTrainLeg` (src/sim/legs.ts), so they're gone (knip `--include exports`, landed in 0f07cc32). Bring one back from git if it's wanted again.

- `src/sim/facts.ts:36` `countryOfLang` differs from `src/sim/borders.ts:12` and `src/sim/units.ts:295` (case and default): sent to artwork, 13 December.
- `src/sim/packs.ts > land.ts > season.ts`: a type-only cycle: sent to art-direction and artwork.
- `src/render/device/square.ts` unused (knip): sent to world-on-device.
- No tablet tier in CI's perf checks (tools/checks/perf.mjs and perf-desktop.mjs measure phone-low and desktop-high only), so a change's draw calls at tablet size go unmeasured (15 December, found measuring line sections): for pipeline or the ideas stream.
- `package.json` (no owner): chrome-launcher and esbuild used but not listed; @gltf-transform/cli, axe-core, flag-icons, gltfpack, proj4, schema-dts and svgo reported unused by knip: sent to pipeline, for the coordinator.

## Brief

The game is sound in design: the four layers, the seeded sim and the network as data hold, and the build enforces them. What slows it is packaging. Nothing here changes what players see or adds a dependency beyond the approved list (ajv and madge are approved). Each step lands green on its own, small, so other streams merge past it easily.

1. **Split `src/main.ts`** (1,305 lines, 88 imports, edited by every stream). It becomes a small start-up file that wires feature modules: the start screen, the ride loop, settings, sound. Move code, don't rewrite it. The modules for the start screen, menus and panels go to artwork (docs/owners/artwork.md); say in your report which owner each new module has. Proof: every check group main.ts reaches passes, and the golden views show no change.
2. **Schemas for the data** (ajv) for the network, packs, ratings and the iconic list, in `src/data/schema/`. They're checked by `npm run rules` (the runner is pipeline's: agree it with them), so a malformed corridor fails in seconds.
3. **Background workers** (there are none today) for tile decoding and mesh building, in `src/workers/`. What each worker computes stays with that area's owner: agree the boundary with junctions (terrain), world-on-device (its one world builder should be callable from a worker) and streaming. Measure the long tasks and frame times on the 4x CPU phone profile before and after.
4. **Load the heavy view parts late**: the coverage map, recorded sound, European corridors. Agree it with streaming: they own the chunking in `vite.config.ts` and the start-screen budget, and pipeline owns the data format.
5. **The renderer in systems**: 18,400 lines, 48 loose files in `src/render/`. Group them into folders (terrain, buildings, track, trains, sky, sound, …) with one small interface (start, update, tidy up, a budget it reports). Boundaries are checked with madge (`tools/boundaries.mjs`, in the rules). Move another owner's files only with their agreement, and keep their owner files' paths and the repository map true.

Write the decisions in `docs/decisions/ADR-2026-12-13-architecture.md`.
