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
  | `src/page/startup.ts` | The start's marks, the shaders compiled, one set of stations, the next journeys prefetched | architecture |

- `src/page/` is the view's side of the layers (it may import `src/render/`, `src/ui/` and `src/app/`); nothing in
  `src/sim/`, `src/data/` or `src/app/` imports it.
- The checks reach a moved module through the import graph (`tools/check-plan.mjs` counts a changed file as changing
  `src/main.ts`, its importer), so the groups whose `Covers:` line names `src/main.ts` still run for it.
