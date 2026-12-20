# art-direction

## Where things stand (20 December 2026, closing for the owner's restart)

**Landed today** (on the coordinator's branch): far towns as points of light, the eight sleeper night views and the town
glow from NASA Black Marble (c9e81260); the stars from the Yale catalogue, washed out over towns; lamp halos and pools
lost in fog and softened in rain; a softer town glow (911495e4); the moon in its real place and phase, and the key light
handed from moon to sun without a step (614d437c); the moon view, Preston's night references with its shed, thick fog
closing in nearer (b9722c70, 16e1f18a); sunbeams from a low sun (e2c08a9f); seeds pinned in golden views and
tools/weather-seeds.mjs, nightjet-orvieto-sunbeams (a4510fe8); the town glow a warm grey and the sky's glow towards the
sun ended once it's well down (27cb26c9); no rain in tunnels; frost and snow kept off mild summer nights and mornings in
the hills (94217411).

**Pushed, not landed** (stream/art-direction, all in one Check at the head, 99bd1029, run started 20 December evening):
29fce85f brick weathered (duller red-brown, per-course variation, world-space streaks, dark soffits); 0925ad27 the moor
tawny with heather, rust bracken and peat hags; c7add33a the arches' insides in deep shade (`inner`/`innerStone` kit);
81178d46 CORINE's classes into tiles (tools/landcover.mjs, src/data/landcover.json, public/landcover/, 20 tiles for the
four showcase areas and the Hope Valley; reader src/render/landcover.ts: landClassAt and followLand; `LAND` and `landClassReady` taken out until world-on-device's moor scatter uses them, knip refusing unused exports); 03afd4fb moor, bog, rock and sparse ground laid
by CORINE's class in the terrain shader (a class texture round the camera, `followLand` in src/page/loop.ts); 8c6b4ed8
bridges in the map's material, else the region's (`bridgeMat` in landmarks.ts; Scotland's and the North West's packs
stone, Greater Manchester brick; a minor road's overbridge an arch, a main road's concrete; tools/line/core.mjs now keeps
OSM's bridge material); 99bd1029 a land cover tile that won't load counts as known and empty. Check it with
`node tools/green.mjs 99bd102`; if red, the earlier flakes were ride's coach fade and fetch's Dawlish timing (both
passed on re-run). The golden references for the bridge and moor change (Stockport, the Albula, the Caledonian, the West
Highland, Glenfinnan) may still want retaking: run `node tools/golden.mjs '/stk-|rev-|glenfinnan|hope|albula|caledonian|west-highland|gwml/' --accept`
after a build and commit the pictures. World-on-device's bog pools and boulders (src/render/world/moor.ts) wait on
81178d46 landing; tell them when it does.

**Next, in order** (the founder's: by day first, no night work until the four showcase journeys pass the photo check):
1. Rannoch's ground: geology (BGS 1:625k for GB, EGDI elsewhere, its licence to confirm) into the tiles' high 4 bits,
   rock colour by lithology in cliffs, cuttings and scree; with a moor control (the Hope Valley, or Settle–Carlisle's
   Dales, which read tawny already). Europe-wide CORINE tiles need hosting (about 5,000 at z9): the coordinator's call.
2. Bridge materials, checked against area-review's controls (tools/photocheck.json on stream/area-review:
   control-mallaig-coast, control-settle-carlisle-moor). Glenfinnan reads grey stone; concrete needs fort-william-mallaig
   rebuilt (nobody has the rebuild; cities is the feature lane). The B6259 bridge near Garsdale (54.368, -2.349) drew no
   bridge at all, the road crossing at the track's level: find out why (skipton-carlisle's over-63648).
3. Trees: the lollipop look (crowns merging into masses, trunks hidden, fewer bare trees outside winter).
4. Overhead wires: gantries dense and tall against the sky at Stockport and Paddington.

**Open questions:** Rannoch's ground reads dark olive in November's low midday light whatever its colour (pure moor
grass renders so); that's the light, last in the founder's order. A low sun reads as full daylight blue at 2° up
(nightjet-orvieto-sunbeams): a grade question. Queued for slice-polish (Found, below): Stockport Viaduct's piers and
arches by rule, and its string course and parapet. The lights check stays unmet until area-review judges a December
Caledonian night; the berth facing away from the platform at Crewe and Schwarzach-St. Veit is with the coordinator.

## Status

The look's target is written down in docs/ART.md. Live on main (stage 1):
- ground cover by region and season (`src/sim/land.ts` on the season's `fields`, packs' `build.land`), the terrain's
  greens retinted to the region's grass, close-up grass and soil, mapped vineyards, orchards, meadows and heath;
- water reflecting the live sky through a fresnel;
- the carriage exposed against the view;
- house fronts varied by era;
- each region's air (`grade.haze`).

Stage 2 (this branch): each region's sun and shadow (`grade.sun`, `grade.shadow`), a little more moon and sky-glow at
night, a muddy margin round water, and contact shade round building feet painted into the cover.

Stage 3 (this branch): roof courses, long blank walls' piers, Longsight's shed, the sea capped short of a mirror,
and houses' windows leaning by their form (terraces sashes, semis casements; canopy's suggestion, the same rule as
the gardens' `eraOf`, packed into the façade seed until that lands, then called directly).

Stage 4 (this branch): local stone by pack (`build.stone`): South Devon's red cliffs, cuttings and sand; golden
`dawlish-red-cliffs` added. Lakes' and rivers' shallows, a faint band inside every mapped water. South Devon's red ploughland
(`build.stone.soil`); golden `devon-red-fields` added. The land rule's tests, overwritten by the landing tests' file of
the same name, are back as `test/landcover.test.ts`. From the Béziers–Agde line strip: an autumn green-up after the
rains where November stays mild, and each region's warmth halved in midwinter (the Languedoc read mustard all year).

## Next

The owner's card (13 December): make the world beautiful, not jagged; by rule, in order.

1. Rock on cliffs and grass on gentle slopes: landed (triplanar rock, scree by slope, a near bump).
2. Soft edges between surfaces: landed (the cover's edges ragged by a metre, by rule).
3. Light and air: landed (valleys darker where little sky reaches, baked; the near ground mipmapped and filtered;
   far hills blue on a clear day).
4. Varied trees: done in this push, agreed with canopy (sizes in clumps by rule only, crowns varied, far trees dissolving
   in). Still a swap at the trees' near reach (the far crown for the lobed one); a cross-fade there would draw both.
5. Light that moves: cloud shadows drifting over the land under broken cloud (14 December). The haze glowing towards the sun as the sky does
   (15 December). Still to do: sunbeams; lit windows and street lamps after dark, the base for night trains (stations lit at
   night, a dark sky with stars away from towns, dusk to night to dawn).
6. The dark world for the night trains (R26 step 3, 19 December): looked at the Caledonian and the Nightjet at night
   (golden views caledonian-crewe-night, -preston-night, -shap-night, nightjet-innsbruck-night). Lit windows, street
   lamps and lit stations already show along them. Done: the windows thin out through the small hours by the clock; far
   towns show points and patches of light rather than tan walls. The coordinator's four views each (open line, passing a
   town, the platform at a night call, dawn): caledonian-shap-night, -wigan-night, -preston-night, -orchy-dawn;
   nightjet-inn-night, -innsbruck-seat-night, -innsbruck-night, -orvieto-dawn. The town glow on the horizon from NASA
   Black Marble (20 December). Stars from the Yale Bright Star Catalogue (approved 8 December; in 20 December). Next: the
   stars dimmed by the town's glow overhead (`glowAround`'s `overhead`) and the moon; the name boards at night calls;
   rain and fog at night.
7. Then: water, weather, life, detail near the track, the far horizon.

Audit (13 December): the weather's 2 s walk of the scene is gone (the stations hand their lit surfaces over,
src/render/lit.ts). The journey's region of map spots went to the pipeline stream (data plan step 1); my version is
b0410392, reverted, for them to take or leave.

Later: night ground (once junctions lowers the formation under sidings), the star sky (Bright Star Catalogue).

Parked (the owner, 8 December: on the roadmap, not to be worked on now): Storm on the sea wall and the Northern Lights.
Stage 1 of the storm was built and is parked unmerged as commit 116a5d1b (reverted on this branch straight after, so it
never lands): the Storm choice and a seeded gale in src/sim/weather.ts with tests, the storm sea, whitecaps and surf on
every shore (the cover shader), a slate sky and lower light, rain driven across the line, the carriage rocking
(src/render/camera.ts, agreed with slice-polish), tokens --map-surf, --map-storm-sea, --map-sky-storm-*, and golden
views dawlish-storm-along and -seat. To pick it up: `git revert <the revert>`, then stage 2 (spray over the parapet
where the track runs by the sea, spray on the window, Parson's Tunnel, an area review).

## Found

**Brick viaducts' shape and top, for slice-polish (20 December 2026, from the coordinator's render beside Geograph 2621213).** Stockport Viaduct's real piers are broad and its arches round, springing low, with a darker string course and a parapet line along the top. Ours have slender piers and tall, narrow arches, and the top reads as a plain flat band at a distance. This is a fixed kit rule in src/render/line/landmarks.ts underLine, not data: piers about a sixth of the span, and each arch a semicircle sprung as high as the deck allows. Proposed, by rule for brick viaducts: piers about a third of the span; the arch sprung at a fixed share of the pier height (round, low), OSM's tags where it has them; a string course a little lighter and less red than the brick (sandstone buff to grey, its own token), projecting 0.1 to 0.15 m so it casts a thin shadow line at midday; and the parapet's coping on `--map-stone-coping` or its own token. Build on the `inner`/`innerStone` kit (the arches' insides in deep shade, c7add33a). Queued as slice-polish's first job when it next runs.

**Unused exports deleted (world-on-device's audit, 14 December 2026).** Nothing imported or called `seasonOf` (src/sim/climate.ts), so they're gone (knip `--include exports`, landed in 0f07cc32). Bring one back from git if it's wanted again.

- London–Paris strip, 28 November, Picardy: mostly an even green with wide stripes, not the brown ploughland and thin
  winter wheat of a Hauts-de-France November. Autumn-sown cereal is now thin rows over its soil until spring
  (`cerealCover` in `src/sim/land.ts`). Checked from high near Amiens (49.95, 2.78): the fields now read brown ploughland
  and thin wheat; the green left is the grass verges of the LGV and the A1, as it should be. A sparse strip (a frame
  every 12 km) had overstated the green.

- Cadolzburg–Nürnberg strip, 28 November: crowns still bright gold. The gold and rust (birch, maple, hornbeam) fall first;
  what's held into late autumn is oak's and young beech's bronze. Foliage now has `held` (the share of the leaves left
  that are the held dry ones, rising over the month after leaf-fall), and the crowns' colours lean to bronze by it.

- Thusis–St. Moritz strip, 28 November: the valley up to 1,400 m spring-green with broadleaves in autumn colour, snow above.
  `climateAt` is warmer at the valley floor (700 m: 12.3/5.1, no frost) than with no height (8.3/1.1); now fixed here: climate
  and foliage are art direction's (the climate stream closed). A mountain anchor's temperatures count from its valley
  floor (`floor` in `src/data/climate.json`, 800 m for Graubünden from MeteoSwiss normals): Thusis in November 8.3/1.1 with
  frost, Chur 9.2/1.9 (measured 9.6/1.6), Davos 2.5/-4.7; lowlands and coasts unchanged. Leaves fall 3 days a hundred metres
  earlier and what's held goes within a fortnight above 900 m. The cover asks the land rule at each square's own height.

- Agreed with slice-polish (7 December): painted textures were darkened by an sRGB fault in `src/render/linekit.ts` (the
  far track bed black-brown, brick near-black at (79,39,27)). Their fix lands with `--map-brick` retuned to `#7a3f2e` and
  `--map-lm-brick` to `#7c4332` (painted brick about (128,80,64), a shade under the houses' `--map-bld-brick`); masonry
  unchanged; the track bed one tone at every distance (docs/ART.md, Ground).

- Longsight's long plain brown wall (golden stk-longsight-ahead) isn't a building: it's a lineside boundary (its colour
  is --map-bound-wood), so the façade's blank-wall piers don't reach it; passed to canopy (src/render/world/bounds.ts).

- Building in other streams' areas, done as the minimum and noted here: junctions' `src/render/buildings.ts` (the
  cover painting: field kinds, shore margin, contact shade; the water shader), `src/render/terrain.ts` (`groundDetail`:
  the grass retint and close-up texture; moorland left as it was) and `src/render/world/facade.ts` (house window eras).
  The owner was messaged on 5 December before stage 2 and agreed (keep the bank under the water; the sea 'u' and
  beaches 'n' get no extra margin).
- The comb of dark straight lines over far fields and water (Exeter to Plymouth, found by junctions, 6 December) was the
  cover painting: each field's edge stroke drew the canvas's last path, its stripes, unclipped across the whole square
  (restore() doesn't put the path back). Fixed by tracing the outline again. Fixed on the way: the far cover layer is
  painted at its own size instead of shrunk from the near one (a moiré of fine stripes); the shaders' sin hashes are
  now sin-free and wrapped (exact far from the origin); every noise octave in the ground, cover and weather shaders
  fades before a pixel covers a fifth of its cell; field patterns are never drawn finer than 4 px.
- Junctions' coast at Dawlish Warren leaves a strip of no cover between the sand and the sea (passed on).

## Suggestions

- An aerial-photo colour sample per region (docs/DATA.md, the EA aerial idea) would set the grass palettes from data
  rather than from memory.
- A per-region saturation and contrast grade would need a custom tone map with uniforms in every material; the light
  (sun, shadow, warmth, haze) carries the colour script for now at no cost.

## Process

1. **Golden views drift with everyone's merges, so a change is hard to see.** After merging the coordinator branch,
   `node tools/golden.mjs --quick` showed five views changed (rev-picc-platform 66, albula-landwasser-along 30) that were
   others' work, not mine; each time I opened them to rule them out, and accepted only my own. Proposal: `golden.mjs
   --base <ref>` builds and renders the base ref too (a worktree under `build/`) and compares the branch with that
   instead of with `tools/golden/`, so only the branch's own changes show; and the Land round's full Check accepts the
   references that changed on the coordinator branch, so they stay current. Saves a triage pass and a re-render per
   look change (about ten minutes and a few image reads each). Cost: a second build per run (about 15 s) and twice the
   render time with `--base`.
2. **A test file was overwritten by another stream's test of the same name.** `test/land.test.ts` (the land rule's tests)
   was replaced by the landing workflow's tests (9f86b905); nothing failed, the tests were simply gone until I noticed
   (restored as `test/landcover.test.ts`). Proposal: name a test after what it covers (`test/sim-land.test.ts`,
   `test/tools-land.test.ts`), and have `tools/rules.mjs` refuse a commit that replaces most of an existing test file
   whose opening comment names a different module. Saves silent loss of coverage. Cost: a rename pass over `test/`.
3. **One-off views need golden.json edited by hand.** To see Paris's yard by day I added a temporary entry to
   `tools/golden.json` and put it back; two of my first tries at a Dawlish view came out black (the train in Parson's
   Tunnel) and from the wrong side. Proposal: `node tools/golden.mjs --view '<json>'` (or `--at lat,lon --when midday
   --camera high`) renders one view without touching the file, and the report flags a frame that is nearly all black or
   one colour as broken. Saves a file edit and a wasted render per look. Cost: small, in `tools/golden.mjs`.

What I'd want the repository map to answer: who owns a path and which session to message; which golden views show a
region, a token (`--map-*`) or a pack (so a colour change knows which references to look at); which check groups and
tests cover a file.

## Ideas

- Wet rock after rain: crags and scree darker and shining for a few hours after a shower (the weather's `wet`, the crag shader), for the beautiful-world card.
