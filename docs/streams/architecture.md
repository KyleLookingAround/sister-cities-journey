# architecture

Serves: the architecture card (the owner, 13 December 2026, "go ahead with all").

## Status

- Not started yet: next in the coordinator's queue (docs/COORDINATOR.md, Sessions).

## Brief

The game is sound in design: the four layers, the seeded sim and the network as data hold, and the build enforces them. What slows it is packaging. Nothing here changes what players see or adds a dependency beyond the approved list (ajv and madge are approved). Each step lands green on its own, small, so other streams merge past it easily.

1. **Split `src/main.ts`** (1,305 lines, 88 imports, edited by every stream). It becomes a small start-up file that wires feature modules: the start screen, the ride loop, settings, sound. Move code, don't rewrite it. The modules for the start screen, menus and panels go to artwork (docs/owners/artwork.md); say in your report which owner each new module has. Proof: every check group main.ts reaches passes, and the golden views show no change.
2. **Schemas for the data** (ajv) for the network, packs, ratings and the iconic list, in `src/data/schema/`. They're checked by `npm run rules` (the runner is pipeline's: agree it with them), so a malformed corridor fails in seconds.
3. **Background workers** (there are none today) for tile decoding and mesh building, in `src/workers/`. What each worker computes stays with that area's owner: agree the boundary with junctions (terrain), world-on-device (its one world builder should be callable from a worker) and streaming. Measure the long tasks and frame times on the 4x CPU phone profile before and after.
4. **Load the heavy view parts late**: the coverage map, recorded sound, European corridors. Agree it with streaming: they own the chunking in `vite.config.ts` and the start-screen budget, and pipeline owns the data format.
5. **The renderer in systems**: 18,400 lines, 48 loose files in `src/render/`. Group them into folders (terrain, buildings, track, trains, sky, sound, …) with one small interface (start, update, tidy up, a budget it reports). Boundaries are checked with madge (`tools/boundaries.mjs`, in the rules). Move another owner's files only with their agreement, and keep their owner files' paths and the repository map true.

Write the decisions in `docs/decisions/ADR-2026-12-13-architecture.md`.
