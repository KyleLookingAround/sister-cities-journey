# Frame seams: a world per region, swapped at a hidden moment

6 December 2026. Accepted.

## Context

Game metres are a flat projection about one origin (docs/DESIGN.md, The frame). It holds to a few metres within about 50 km, so the network is cut into regions, each with its own origin and tiles. A journey is still drawn in one frame, the start's. A built line in another region's frame (the Eurostar, built in the Channel's; Nuremberg's) is reframed into the route's (`reframe`, src/sim/skeleton.ts) and drawn by rule, so its real tiles go unseen. A long journey is stretched: about 4% at London from Manchester's origin, worse beyond. Roadmap item 4 asks for a journey to cross from one frame to the next.

## Decision

A journey has one world at a time. Where it moves into another region's frame, the page makes a new world in that frame and disposes of the old one. The new world's `origin`, `region` and `tileSets` are the region's, and the swap happens at a moment when nothing on screen can be seen to jump.

- **Where a seam can fall.** A seam may only fall at a hidden moment:
  - a walk or a coach step between two rail steps, faded on the page (Euston to St Pancras on Stockport to Paris);
  - a tunnel of at least 400 m, at a chainage inside it, both mouths out of sight.

  Anywhere else, the leg stays reframed and drawn by rule, as now.
- **Who decides what (the sim and the view).**
  - The sim decides where seams fall. Each rail step's journey is measured in its own frame, the trip lists its seams, and a walk or coach at a seam is measured in the frame of the step after it (skeleton-europe's side: src/sim/skeleton.ts and src/sim/legs.ts).
  - The view only follows the trip's seams. Nothing about a particular line or station lives in code.
- **What is swapped.** Everything built in route metres:
  - the world (ground, squares, tier 0 stream, OSM source);
  - the line and its stations, and the decals by it;
  - the traffic's lanes and the weather's ground;
  - the crowd and the legs view's places.

  The sky, the train, the HUD, the sound and the saved state are not.
- **No leaks.** `World.dispose()` frees every geometry, material and texture the world made, stops its fetches and timers, and drops its listeners. A check group (`seams`) makes a world, disposes of it and makes it again, and holds the renderer's geometries, textures and draw calls to the baseline within a small margin. The perf budgets apply to each world alone. During the swap's fade the old and new worlds never draw together.
- **In stages.**
  1. `World.dispose()` and the baseline check.
  2. A world swap at a connection walk (Stockport to Paris, changing from Euston to St Pancras), with the check run across that journey's seam. (In, 7 December 2026, behind `?frames=1`: the world and the line.)
  3. The other views swapped with it.
  4. Seams in long tunnels.

## Consequences

A journey's tiles show in every region it crosses, at the projection's accuracy, and long skeleton journeys stop stretching. A swap costs a world's loading time, so the walk or fade waits on the new world's `ready` (the loading's hold, as at the start). A seam can't fall in open country: lines with no long tunnel and no change stay in one frame until a hidden moment is found. Saves need no new field, because a step index gives its frame.
