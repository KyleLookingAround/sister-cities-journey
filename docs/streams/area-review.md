# area-review

## Status

Twenty-three rounds done (29 November to 7 December 2026), plus the trailer review; the log is `docs/reviews/areas.md`, the
trailer's `docs/reviews/trailer-2026-11-30.md`. Built by this stream: the `review-*` moments in `tools/shots.mjs`,
`tools/linestrip.mjs` (contact sheets and slit-scan strips of a whole line), and the repository's map (`tools/map.mjs`,
`tools/where.mjs`, round 20). It now owns the review tools too: the golden views, the digest and the map. Fixed by rule along the way: trees clear
of the line, trains and liveries by country and operator, platforms and station signs by country and region, house
details by pack, the Outside camera over hills and in tunnels, snowfall density, and the culture packs for Occitanie,
Hauts-de-France, Scotland and Wales.

## Next

Each round: merge the coordinator's branch, shoot every region and skeleton line that changed (strips for whole
lines), fix small things by rule in this stream's own files or send them to the owner (docs/OWNERS.md), write findings
here and in `docs/reviews/`, push once if the round changed something, and report. In order after that:

1. The map: answer what other streams write here that they want it to answer.
2. Take the held golden references when their fixes land: `rev-picc-platform`, `stk-concourse` and `albula-winter-seat`
   (slice-polish), `gwml-paddington-shed` (cities).
3. A golden view of the arrival at Cork Kent once skeleton-europe's line ends reach their platforms.

## Found

Fixed since found: Paris Métro 4 and 6 with no city (cities), Loch Eil's far shore flattened (junctions) and Piccadilly's walkway black from above (slice-polish), round 21; trains on grass beside the rails on skeleton lines (world-on-device and junctions, round 19); Central Pier's buildings as brick blocks (junctions, round 18); the Outside camera hidden behind pitched roofs (this stream, round 17); the Kneippallee crossing's dark sheet (a mapped car park, its cars in it now) and no traffic waiting there (trams, round 16); towns in countries with no style pack built in English brick (this stream, round 15); the raised house at Bloomfield Road (junctions, round 15); Brighton's sea stopping offshore (junctions, round 14); a long tunnel's windows showing daylight, dry-stone walls as boxes, and the bus's bridges with no parapets (this stream, round 13); the orange slab over Blackpool's Promenade, which was a review camera standing inside a building (this stream, round 12); the sea at Dawlish and the Landwasser gorge (round 11); the tier-0 shores along Loch Eil and the Albula's steep formation faces (round 9); the Outside camera inside tree crowns and behind buildings (this stream, round 10: it now owns the Outside camera).

Open findings, each with its owner (details in `docs/reviews/areas.md`):

- Cork Kent's arrival on open track with no platform in sight (round 21): slice-polish (a platform crowding the gauge
  isn't drawn) and skeleton-europe (341 more line ends short of their platforms).
- Paddington with no train shed (round 22): cities.
- Preda's platform shelter gone (round 22): slice-polish.
- Lineside scrub on the beach along the Dawlish sea wall, filling the window (round 20): canopy.

- Cadolzburg to Nürnberg starts 17 minutes after the chosen train has left (the first 10 km can't be ridden): skeleton-europe (planner); possibly fixed by "Never leave a journey waiting for a train that has gone", to check.
- Garden back fences across lineside land, panels askew on slopes: canopy (bounds).
- Big termini (Euston, Leeds, Paris Nord) as small halts: cities.
- Bilingual station names in Wales and Scotland, Welsh announcements: skeleton-europe and cities.
- The Blackpool tram's front seat facing a solid side panel, and the tram drawn as a railway unit on ballast (round 11); the 11 bus's top-deck window seat facing a panel; Métro stations as grey boxes; Supertram's livery; tram stops as railway platforms: trams.
- The skeleton timetable's zero-length last runs (Morar to Mallaig): skeleton-europe.
- Piccadilly's concourse golden view blocked by a glass wall, a column in the platform view, and the landmark views at Heaton Chapel and Levenshulme against walls (round 16): slice-polish.
- Countries without their own style pack (Greece's flat roofs, Ireland's pebble-dash, Scandinavia's timber) on the neutral base (round 15): culture.
- The walk in at Heaton Chapel passing through a column near its end, and Levenshulme's open steps drawn as a tiled stair (round 14): slice-polish.
- buildings on a pier drawn as brick town blocks; two pieces standing 12 m up with nothing under them (North Pier, Bloomfield Road); roofs on posts losing their posts at the far detail level: junctions.

## Suggestions

- **Country style packs for the countries on the neutral base** (round 15): Greece's flat roofs and concrete blocks of
  flats, Ireland's pebble-dash and slate, Scandinavia's painted timber need packs of their own (`src/data/packs/`),
  each a `build` of walls, roofs, homes and colour; until then they're built in render under tile.

From the trailer review, the five changes that most lift the look: ground cover with variety (much improved since,
round 7), trees that read as trees (improved), light and exposure by place (carriage exposure landed), water as water
(reflection landed; shores still open), house fronts with variety close up (landed by era). Still to come: life
between towns, rain streaks outside, and the Outside camera clear of trees.

## Process

Three proposals for how the game is made (for ideas to collect):

1. **Ask the map before reading the tree.** The waste: each session spends its first minutes reading OWNERS, the
   checks' Covers: lines and grepping imports to find who owns a file and what to run, and still misses things (this
   round's bisect took an hour that a "who wrote `more`" answer would have shortened). The change: `node tools/where.mjs`
   at session start and before touching another area, now built. The saving: minutes a session, and fewer edits in
   other streams' files. The cost: none at run time; the map is only as true as OWNERS.md and the Covers: lines.
2. **Close the coverage hole.** 23 src files (sky, clearance, concourse, decals, trees, land, regionlook, the art/ files)
   are named by no group's Covers: line, so a change to them runs only the always groups. The change: each owner adds
   its files to a group's Covers:, or check-plan selects by imports (where.mjs shows both counts: sky.ts 6 groups
   against 7, world/tiles.ts 7 against 15). The saving: regressions caught on the stream branch, not in a full run.
   The cost: a few more CI minutes on some pushes.
3. **A full golden run on the coordinator's branch once a day, in CI.** The waste: two regressions this round (Paris'
   city, Loch Eil's shore) sat a day or more because only the quick set runs between my rounds, and the Métro views
   aren't in it. The change: the golden run (40 minutes on software WebGL, less on a runner) nightly on the coordinator's
   head, its report in the digest. The saving: a regression found the morning after, with its commit range. The cost:
   about 40 runner minutes a day.
