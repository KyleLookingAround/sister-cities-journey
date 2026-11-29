# The network as data

29 November 2026. Accepted. Supersedes `ADR-2026-11-28-routes-as-data.md`.

## Context

Any journey, anywhere (`ADR-2026-11-29-any-journey-anywhere.md`) can't be a file per journey: Stockport to London and Liverpool to London share the West Coast line, and a player's own start should reuse everything already built. A route file also wrote every train out time by time, so another hour or another train meant another copy.

## Decision

The data is one network (`src/data/network/`, shapes in `src/sim/types.ts`), built once and shared:

- **Regions**: a frame's origin, its tile folder (and any more tile sets in the same frame), its morning, its credits and its illustrative fare.
- **Places**: every station and stop once (`places/<id>.json`: platforms, structures, paths, concourse, walkable areas, the secrets found there), with a summary in the index.
- **Corridors**: one stretch of line (`corridors/<id>.json`), with the **paths** its trains take through it (each running line and platform road its own track, line speeds, wires, and its stations with the chainage a train stops at), the features, neighbouring lines, signals and secrets along it, measured along its reference path; its OpenStreetMap tracks beside it (`tracks/<id>.json`).
- **Junctions** where corridors meet (today at a station both serve, where the passenger changes on foot).
- **Operators and units** as registries.
- **Service patterns**: a line's stopping pattern (calls as minutes after it leaves), the minutes past the hour it leaves at between its first and last hours, its platform alterations and announcements. The timetable is generated from them (`timetable` in `src/sim/network.ts`): made up but realistic, the same for everyone on a day (seeded by the date).
- **Links and interchanges**: walks and coaches between places (the rail replacement, the parked 192; `links/<id>.json`), and a station's walk between its platforms.

A journey is a **plan**, not a file: `plan` finds the ways from one place to another by Dijkstra on arrival time over the generated departures (a change costs the station's connection time, and a penalty for the fewest-changes way), and `routeFor` turns the ways into the route the sim has always run: a rail leg per corridor ridden, offering every train over it in the window, the walk at each change, the coach where the line can be blocked. So the journey, the crowd, the traffic, online play and the view read what they did. Which side a landmark is on is still worked out from its position and the track (`sideOf`), never typed in.

The page loads the index at the start and each journey's places, corridors, tracks and links when it's chosen.

## Consequences

A new line is a corridor and its patterns; a new journey over existing lines needs no data at all. The hand-tuned OpenStreetMap tools still build route-shaped files (`data/routes/`, their working copies) and `tools/routes-to-network.mjs` folds them into the network. The automatic route builder (`tools/build-line.mjs`, docs/DATA.md) writes the network directly: a line's corridors, new places, tracks and patterns, its record in `data/lines/` saying what it owns (so the fold keeps it), and its tiles as a set of its region (`more` in the region; the route's `tileSets`), their fine ground and world squares hosted in Supabase Storage with a manifest the page reads. Junctions are worked out again after either (one per station two or more corridors of a region serve). Run ids carry their time (`northern-stopper-0912`), and a pattern's id picks its first train. A journey can't yet cross from one region to another: that needs the seams of `docs/DESIGN.md`, The frame.

Later the same day (the cities stream): corridors join part-way. A pattern can run on beyond its first corridor (`then`), the planner calls a ride over several corridors by their ids joined with `+`, and the route makes it one rail leg on the corridors stitched at the junction (`joinCorridors`), so the sim and the view still see one track. The builder keeps every OSM route relation over a line, and `tools/line/through.mjs` lays them over the network as those through trains; `tools/build-lines.mjs` builds lines in batches by region. A journey loads only the tile sets of the corridors drawn round it (each corridor's `tiles` in the index).
