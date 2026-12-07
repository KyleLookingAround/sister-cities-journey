# junctions

## Status

7 December 2026: the formation no longer carves through a tunnel whose track is one long straight segment. The cut left out only segments wholly inside a bore, and a bore's track is often a few points far apart, so a segment from just outside the mouth carved the whole hill down to the rail (Cowburn on the Hope Valley at tier 0, found by world-on-device). Now only the parts of a segment outside the bore are cut (test/world.test.ts).

6 December 2026, area review's round 17 (skeleton trains on grass, the rails 30 m off): a long skeleton leg's section, built before the rule-made stretch under it, took the rail level of the nearest stretch made so far, kilometres off. On Dublin to Cork, 30% along, the rails were drawn at 60 m and the train ran at its stretch's 40 m (made flat, its heights not in), so from outside the track looked 30 m to one side. Sections now wait for their stretches as they do for a base's chunks. Not yet explained: on Zagreb to Split, 30% along, the section under the train is built but has no rails, bed or ballast from 350 m behind it to 650 m ahead (and in other kilometre-long gaps), with no feature there and no NaN in the geometry. The sea is now on glasgow-fort-william too (38 far tiles, 147 blocks).

6 December 2026, frame seams (roadmap item 4), stage 1: the decision record (docs/decisions/ADR-2026-12-06-frame-seams.md); `World.dispose()` and the page's `remakeWorld`; and the seams check, which makes the world again three times on the first slice and on London to Paris and holds it to the first world's. Textures, shader programs, draw calls and the heap come back exactly; geometries settle about ten below the first world's, then gain one per remake (still to find). The sea is on fort-william-mallaig (22 far tiles, 79 blocks; squares in `world-coast/`); glasgow-fort-william is still uploading. Next, once skeleton-europe measures each leg in its own frame (asked, 6 December): the swap at the walk from Euston to St Pancras.

6 December 2026, the review's lows: a pier's buildings whose height the map doesn't give stand as low white pavilions (6 m at most); a roof on posts (building=roof, canopies) keeps a post at each corner at far detail, where it lost them all and floated (Talbot Road, and the roofs 12 m up by North Pier); a raised piece with nothing under its middle or any corner (Bloomfield Road's tiled roof, 12 m up) stands on the ground. Kneippallee's dark sheet is a mapped park-and-ride car park (amenity=parking) drawn as plain tarmac: bays painted on the 1 m cover smear into blobs, so it wants parked cars by rule, not paint.

6 December 2026, the review's Channel portal: the bore and its mouth were there at the foot of Castle Hill all along. London–Paris is condensed there (the train runs at about three times its speed, 133 m/s), so 12 s before the tunnel the train was 1.6 km short of it, and the alongside camera looks square at the train; the view now follows from behind and above, a second before. The orange strips along the line were boundary walls in the buildings layer (gone when it was hidden), now grey with canopy's rule for walls by the railway.

6 December 2026, the review's coast views: the sea runs on past the built squares (each line's terrain base marks its sea from OSM's coastline: nine lines so far), and a pier is drawn by the first square of the line's own it touches. North Pier's golden view looked from over the tram stop, 150 m from the pier, so it never had the pier in frame; it now looks at the pier from over the town. A flat green patch on the sea off North Pier was fine terrain tiles reaching past the squares' cover, which carry no mask of their own: a fine tile now takes its sea from the base's blocks and far tiles under it.

6 December 2026, the review's Landwasser view: a long line's sections now wait for the terrain base's chunks under them (`railIn`), since a section built before its chunk took a stand-in rail level and the viaduct stood 33 m under the train after a jump; a high bridge's river gets a steep-walled channel along its OSM course, so the gorge opens below the seat; the crags' strata run along each face. The seat view was 13 m short of the span at 2 s (now 6 s), and the winter seat view was inside the Albula tunnel (now 40 s before it, at Preda).

6 December 2026: built lines draw the sea, closed from OSM's coastline in each world square (tools/line/coast.mjs, run by tools/line/junctions.mjs), with beaches, sand and shingle, sea walls, breakwaters, groynes and cliffs; skeleton lines already had it from OpenFreeMap's ocean, laid flat at sea level. Served from each line's `world-coast/` folder: Exeter–Plymouth (Dawlish's sea wall), Preston–Blackpool, the Blackpool tram and Victoria–Brighton so far; London–Paris (Calais and Folkestone) is still being made (1,361 squares through a slow Overpass mirror). Ground steeper than about 50 degrees is rock by rule (`crags`, src/render/terrain.ts), so the Landwasser's carved gorge reads as rock walls round its stone piers. Before that: level crossings, bridges of every kind, waterways, high viaducts' gorges, the formation's 40 degree faces on coarse terrain, and the skeleton lines' water levels.

## Next

- London–Paris into `world-coast/`, then the old folders can go: `world/` for Exeter–Plymouth and Victoria–Brighton, `world-junctions/` for Preston–Blackpool, the Blackpool tram and London–Paris.
- Frame seams stage 2: the world swapped at a walk between trains in different frames; then the line, decals, lanes and weather with it; then seams in long tunnels.

## Found

- OSM's sea is only ever its coastline (land on the left of each way), never an area; closing it against each square's edge is cheap (no draws, a few hundred bytes a square) and works for every coast.
- Simplifying a closed ring with the line simplifier keeps only its two ends (they're the same point): beaches and closed islands were dropped until rings were simplified open (`simplifyAny`).
- A comb of evenly spaced dark lines across far fields and water on the Exeter–Plymouth strips isn't lighting: it stays with every ground normal pointing straight up, with the far mesh dropped 4 m, with shadows off and on High; so it's in the colour (the cover's painting or a pattern in the ground's shader), still to be found.

## Suggestions

- A world-square check for every hosted coastal line that the sea is where OSM's coastline says (the junctions group checks Dawlish, the sea wall before Teignmouth and Blackpool).
