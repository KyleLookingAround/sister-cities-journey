# area-review

## Status

Twenty-four rounds done (29 November to 7 December 2026), plus the trailer review; the log is `docs/reviews/areas.md`, the
trailer's `docs/reviews/trailer-2026-11-30.md`. Built by this stream: the `review-*` moments in `tools/shots.mjs`,
`tools/linestrip.mjs` (contact sheets and slit-scan strips of a whole line), and the repository's map (`tools/map.mjs`,
`tools/where.mjs`, round 20). It now owns the review tools too (the golden views, the digest, the map) and rates the lines and journeys (`src/data/ratings.json`, `tools/ratings.mjs`, round 24). Fixed by rule along the way: trees clear
of the line, trains and liveries by country and operator, platforms and station signs by country and region, house
details by pack, the Outside camera over hills and in tunnels, snowfall density, and the culture packs for Occitanie,
Hauts-de-France, Scotland and Wales.

## Next

- Add the four night views per sleeper (Caledonian, Nightjet, Simplon) to tools/golden.json for the lights check, as art-direction's dark world lands.

Each round: merge the coordinator's branch, shoot every region and skeleton line that changed (strips for whole
lines), fix small things by rule in this stream's own files or send them to the owner (docs/OWNERS.md), write findings
here and in `docs/reviews/`, push once if the round changed something, and report. In order after that:

1. Ratings: ride each iconic journey end to end in real time on the phone (check d), check the announcements in each
   language (f), rate Fort William to Mallaig, and re-rate as fixes land (`node tools/ratings.mjs stale`). Then the
   built lines by how many content-passing pages ride them, then the skeleton by country.
2. Build `tools/ratings.mjs auto`'s browser part (the phone budgets and the pictures) from this round's rate.mjs.
3. Take the held golden references when their fixes land: `stk-concourse` (slice-polish).
   Set the heroes once skeleton-europe's structures are in the data bundle: the lagoon viaduct ("linea ponte vecchio")
   for Paris to Venice, its golden view after world-on-device's lagoon water; La Fornace or Fasciano for the Nightjet, if
   either is passed in daylight on its side in May and December.
4. The map: answer what other streams write here that they want it to answer.

## Judged against real photographs (the owner's plan, 20 December; docs/STREAM-BRIEF.md)

- Ratings are set against real photographs of the place (`node tools/photocheck.mjs`: Geograph, Panoramax), not against the last reference. Ratings will fall, and the Iconic list holds only what passes against the real place.
- Each round starts with the four showcase journeys: Stockport–Piccadilly, Exeter–Plymouth by Dawlish, the West Highland over Rannoch, and the Albula. The summary says which pass against the photographs and what's left for each.

## The lights check (for iconic, the coordinator's definition, 19 December)

A journey's `lights` check is met when, ridden on the phone profile at night, all six hold:

1. Open line at night: the land dark, the horizon readable, stars in a clear sky away from towns, none under cloud.
2. Passing a town, tier 0 and skeleton lines included: lit windows and lamps, and a glow on the horizon as it nears.
3. Each night call: the platform lit, lamps glowing, the name board readable.
4. Dusk and dawn: smooth, with no step, matching the sun; the morning hero sight in its real light.
5. Rain or fog at night: lamps soften, and nothing lit beyond the fog's reach.
6. Nothing black that should be lit, and nothing lit that shouldn't be.

Judged from four night golden views per sleeper (the seat on open line, the seat passing a town, the platform at a night call, dawn) and a 16× ride of the night. Art-direction's dark world is what it measures; until that lands, `lights` stays false.

## Audit (13 December, docs/reviews/audit-2026-12-13.md)

- [x] 1. Delete tools/preview: done 13 December. Removed tools/preview/, withWalkable (src/sim/walkable.ts), withTracks and TracksDef (src/sim/tracks.ts), and the `?route=heilbronn-approach` alias. Kept `strands`, `EndKind` and the heilbronn-approach data. Fixed DATA.md and the owners row, and marked the Heilbronn spike historical. world-on-device agreed first.

## Found




**Your renderer files moved (architecture, job 5, 15 December 2026).** `src/render/outside.ts` and `clearance.ts` are now in `src/render/view/`. The imports, the checks' `Covers:` lines, the docs and your owners row follow, and the built site is the same file for file; `git log --follow` keeps their history.



**Unused exports deleted (world-on-device's audit, 14 December 2026).** Nothing imported or called `PRESETS` (src/render/outside.ts), so they're gone (knip `--include exports`, landed in 0f07cc32). Bring one back from git if it's wanted again.


Fixed since found: Paddington's shed, Preda's shelter and the pier buildings (round 24); Paris Métro 4 and 6 with no city (cities), Loch Eil's far shore flattened (junctions) and Piccadilly's walkway black from above (slice-polish), round 21; trains on grass beside the rails on skeleton lines (world-on-device and junctions, round 19); Central Pier's buildings as brick blocks (junctions, round 18); the Outside camera hidden behind pitched roofs (this stream, round 17); the Kneippallee crossing's dark sheet (a mapped car park, its cars in it now) and no traffic waiting there (trams, round 16); towns in countries with no style pack built in English brick (this stream, round 15); the raised house at Bloomfield Road (junctions, round 15); Brighton's sea stopping offshore (junctions, round 14); a long tunnel's windows showing daylight, dry-stone walls as boxes, and the bus's bridges with no parapets (this stream, round 13); the orange slab over Blackpool's Promenade, which was a review camera standing inside a building (this stream, round 12); the sea at Dawlish and the Landwasser gorge (round 11); the tier-0 shores along Loch Eil and the Albula's steep formation faces (round 9); the Outside camera inside tree crowns and behind buildings (this stream, round 10: it now owns the Outside camera).

Open findings, each with its owner (details in `docs/reviews/areas.md`; `tools/ratings.mjs auto` reads these lines):

- Lineside scrub on the beach along the Dawlish sea wall, filling the window (round 20): canopy.
- Victoria's and Paddington's platform tracks tagged tunnel, so the stations draw dark (round 24): slice-polish.
- Métro 6 with no city over its underground stretch from Outside (round 24): cities.
- The window seat facing a panel on the Schwebebahn and the Blackpool tram (rounds 11 and 24): trams.
- Zagreb to Split over the phone's triangle budget (round 24): world-on-device.
- The Cinque Terre planned the wrong way, with no line through the five villages (round 24): skeleton-europe.
- 341 skeleton line ends short of their platforms (round 21): skeleton-europe.
- Piccadilly's concourse walk on a floor beside the glass front, its golden view held (round 16): slice-polish.
- Cork Kent's platform 4 not drawn, crowding the gauge (round 21): slice-polish (fix in hand).

Older, not checked again since:

- Cadolzburg to Nürnberg starting after the chosen train has left: skeleton-europe (planner).
- Garden back fences across lineside land, panels askew on slopes: canopy (bounds).
- Big termini (Euston, Leeds) as small halts: cities.
- Bilingual station names in Wales and Scotland, Welsh announcements: skeleton-europe and cities.
- The 11 bus's top-deck window seat facing a panel; Métro stations as grey boxes; the Blackpool tram drawn as a railway
  unit on ballast; tram stops as railway platforms: trams.
- The skeleton timetable's zero-length last runs (Morar to Mallaig): skeleton-europe.
- Countries without their own style pack (Greece's flat roofs, Ireland's pebble-dash, Scandinavia's timber): culture.
- The walk in at Heaton Chapel passing through a column near its end, and Levenshulme's open steps drawn as a tiled
  stair: slice-polish.
- Roofs on posts losing their posts at the far detail level: junctions.
- The Schmitten approach to the Landwasser in a cutting up to 20 m deep, its top a pale ledge across the slope from above, where the real line runs on a shelf with low walls (round 55): world-on-device, a softening.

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
