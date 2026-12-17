# slice-polish

## Status

6 December 2026 (stage 5): calling trains run on the platform roads. `tools/line/stopping.mjs` checks every pattern's calls against the stations' mapped platforms, and a path whose calls stand more than 4 m off gets a stopping twin along OSM's running lines beside each calling platform. Written for Piccadilly to Stockport and both Stockport to Piccadilly 6/7 paths (all through Heaton Chapel, and Levenshulme on the slow line), and both Oxford Road corridors. All 36 calls on the four default-journey corridors now stand within 2.2 m of their platform (test/calls.test.ts). A fault found on the way: the page kept only the first rail leg's set of stations (src/main.ts oneSetOfStations, from before stations were drawn once a route), so Piccadilly to Stockport had no stations at Levenshulme, Heaton Chapel or Stockport. Every leg's set is kept now, and a slice check asserts a drawn platform beside the train at every call, both ways.

6 December 2026 (stage 4):
- **Walk-ins at the two small stations.** Heaton Chapel and Levenshulme now walk in from the street by their mapped ways, by rules in tools/osm-to-walkable.mjs that apply to any station:
  - Levels count from each station's platforms. Where the entrances are on another level, the levels between are spread from the street's ground (the LIDAR) to the platforms.
  - A station with no level-tagged footways walks by its steps and the paths reaching its platforms, with heights from the ground.
  - A platform-level path stopping short of the platform is joined on to it.
  - In src/sim/walkin.ts, the train's platform is matched by its number when the mapped outline sits a few metres from the track.
- **Cutting walls** leave a gap where a station's way passes through them (landmarks.ts).
- **Subway shell.** Inside a shell the camera draws only what's in it (`SHELL_LAYER`: the subway, the people, posters, lights), so the track bed over the ceiling and the station building's walls no longer poke in. The background there is the tiles' colour, so a chink where two ways meet at an angle reads as wall.
- **Crowd.** No one waiting stands within 1.6 m along of the passenger's spot, those waiting for other trains included (src/sim/crowd.ts; crowd placement was unowned and is now this stream's, by the coordinator's word).

Stage 3: Stockport's subway closed in, the walk starting inside, viaduct piers kept out of the roads, slice checks for the subway. Before that: both directions equal, landmark kits, churches, fields and trees by month, depots, roads and water under viaducts (docs/reviews/slice-2026-11-30.md).

## Next

In order; the top one inside this stream's area is started when the last is green.

1. **Termini sheds, as drawn** (stations.ts): look at Paddington and Temple Meads from their platforms once cities pushes Paddington–Bristol with the shed rule (6d4d10f), then St Pancras and Paris Nord after the London–Paris rebuild. A shed wider than 45 m is drawn in spans of about 35 m (a3a52b9); follow Temple Meads' curve if the straight vault reads wrong.
2. **Tier-0 mapped platforms** (once skeleton-europe's f21dc7b lands): lift the tier-0 skip in test/calls.test.ts and tools/line/stopping.mjs and tell skeleton-europe which calls stand off; draw a platform at its mapped `height` where PlatformDef has one.
3. **Piccadilly**: junctions' rebuilt viaduct puts 13 and 14 at 47 to 49 m, and the walk in now keeps inside the concourse (8 December). Still to do: re-walk 13 and 14 both ways, and check for the brown column in rev-picc-platform.
4. **More draw-call headroom, if wanted**: the cabinets and lineside steel are one mesh a line, four at Stockport; joining them across lines needs a shared block like src/render/shared-kits.ts.
5. **Calls off their platforms elsewhere** (KNOWN in test/calls.test.ts): cities is putting right the rest (Stone stays, OSM's tracks there); London to Paris comes off once cities runs stopping.mjs --write for Stratford International.

Not mine, noted: Levenshulme's Stockport Road stair is enclosed because OSM maps it indoor=yes, layer -1 (way 769731870), a question for the map; Longsight's long blank shed wall at far detail is with art-direction and junctions (dress.ts).

## Found

- **Changed in your slice check and the page's line by architecture, 16 December (the coordinator asked while you weren't running):** slice's landmarks sometimes missed Stockport's (the viaduct, the Pyramid, the town hall, St Mary's, Hat Works) when Avanti's non-stop express to Euston was the first train: Stockport eight minutes on, as cities found on a rebuild of five held lines and in CI run 49873442618. It was a race in what the check read, not a gap a player sees. `window.__lineWaiting` was the count from the line's last update, at most every 0.2 s, so straight after a jump it still described the old place (0) and the loop read the landmarks before Stockport's sections were even queued. Now a jump marks the line waiting until an update has run where the camera went (`stale()` in `src/page/line.ts`, called from `jumpTo` in `src/main.ts`), so every check that waits on it waits for the real thing. Slice also rides the express itself (`?at=09:10&run=avanti-west-coast-fast-manchester-piccadilly-london-euston-0917`), every one of its assertions kept, whatever the first train is. Ridden at 1× from Piccadilly, no section within 300 m of the camera was ever unbuilt (768 samples over the ride), and all five landmarks were drawn 185 s before Stockport, so sections are built ahead in time and nothing changed there.
**Your renderer files moved (architecture, job 5, 15 December 2026).** `crowd.ts`, `avatar.ts` and `guard.ts` are in `src/render/people/`; `camera.ts`, `look.ts`, `walk.ts` and `cull.ts` in `src/render/view/`; `line.ts`, `linekit.ts`, `stations.ts`, `landmarks.ts`, `landmark-shapes.ts`, `shared-kits.ts`, `signs.ts`, `underpass.ts` and `concourse.ts` in `src/render/line/`; `legs.ts` in `src/render/traffic/`. The imports, the checks' `Covers:` lines, the docs and your owners row follow, and the built site is the same file for file; `git log --follow` keeps their history.
- **Changed in your files by world-on-device, 15 December (a fix the track check needed)**: the track bed's material in src/render/line/line.ts (`bedMat`) now has `polygonOffsetFactor: 0` (units 1 kept), was 1. The slope's share grew with the grazing angle far down a straight line until it outweighed the bed's 0.3 m over tier 0's ground, and the ground drew over the far bed (Dublin to Cork past a level crossing, 9a9431b9). Golden on 10 views with track in shot: 7 the same, 3 slight, no speckle by eye.

**Unused export deleted (world-on-device, for knip's exports check, 14 December 2026).** Nothing used `bodyLength` (src/sim/units.ts). knip.json now ignores exports used only in their own file, and Check is to fail on a new unused export. Bring one back from git if it's wanted.

- Victoria's platform canopy reads as brick underneath (victoria-platform): its OSM material is brick or the canopy takes the brick token; to look at in stations.ts.
- Levenshulme's exits are named Albert Road because OSM puts both entrances there, 8 and 11 m away (Stockport Road is 52 m off).
- A hidden mesh can't be found by setting `visible` while the distance culler runs, nor by a material shared with the buildings: compare shots with one thing changed at a time, and check the far versions.

- What showed or poked into a subway from outside (the station building's wall down to the street, the track's bed over a ceiling at rail level) is best kept out by a camera layer of its own while inside, not by hiding parts: the distance culler resets visibility as it looks.
- An open side on a flight of stairs came from counting the platform beside the opening as a floor the flight "carries on" into. A flight's sides now ignore platforms; only its ends carry on.
- Brown slabs along the line on every route were the ground's bank shading reading the formation's 0.6 m step as a steep bank. The slope is now read over 6 m (src/render/terrain.ts, told to junctions).

## Suggestions

- Walk levels follow the local rail level at each point. Where two lines at a station sit at different heights, a walkway between them jumps. A walk could take its levels from the target platform's rail instead, once rail levels at stations are trustworthy.

## Process

1. **Before and after, by the tools themselves.** Today, to prove a change costs nothing (draw calls, golden views), I stash my work, build the base, run tools/perf.mjs or tools/golden.mjs, pop, rebuild and run again: about an hour a change, with uncommitted work stashed meanwhile (the commit hook nags), and twice I had to tell another stream's change from mine by hand (the Albula masts, the Nürnberg parked cars against stale references). Proposal: `--base <ref>` on perf.mjs and golden.mjs, building the base in a git worktree under build/ and printing each moment's calls and triangles, or each view's change, base against now. Saves most of that hour and every false alarm from an old reference. Costs a second build's time and disk; the worktree must use the shared raw store, not refetch.
2. **Perf figures that don't depend on run order.** The same build gave voyager 268 calls alone and 281 after other moments on the same page, and the check's own failures (viaduct 186 of 185) were within that noise, so each comparison has to be run twice in the same order. Proposal: perf.mjs opens each moment in a fresh page by default (`--shared` for today's speed), and the perf check allows a margin of a few calls or reports the median of two. Saves re-runs and chasing phantom regressions. Costs time per run (a page load a moment).
3. **A standing debug hook instead of temporary probes.** To find what a mesh on screen is, or what a rule threw away, I add `window.__view.cam`/`three`/the track to src/main.ts or counters to a renderer, build, probe, then revert: five builds for the parked cars and the Piccadilly column. Proposal: a `window.__debug` (only with `?debug` or `window.__debug = true` before load) giving the camera, THREE, the scene, the current track and `pick(x, y)` returning the hit mesh's name and its parents. Saves a build and a revert per question. Costs a few lines in main.ts; kept out of the hot path.

For the repository map: given a mesh name seen in tools/perf.mjs or a golden view (`insulators`, `station-buildings`), which file draws it and who owns it; and given a path, which check groups and golden views cover it.
