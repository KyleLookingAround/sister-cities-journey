# The Hope Valley's world squares drawn on the device (13 December 2026)

Hosted squares on the left, the device's on the right (OpenFreeMap plus the line's detail pack, `globalThis.__deviceSquares = ['hazel-grove-sheffield']`, src/render/device/square.ts). Each pair is one of eight golden views along hazel-grove > sheffield (Low, 640x360, seed 1).

The pack is `tools/line/detail-pack.mjs --set hazel-grove-sheffield`. It holds Overture's 43,505 buildings. 39,142 of them (90%) take the hosted piece's height, roof, colours and kind where the piece holds the building's middle. It also holds the hosted squares' 18,925 walls, hedges and gates and their 46,736 surveyed trees within 300 m of a track (canopy's packTreesAndWalls).

| | hosted squares | device |
| --- | --- | --- |
| Settled (page open) | 5.9 s | 3.4 s |
| Every view settled | yes | yes |
| The line's 150 squares, gzipped | 1.86 MB | pack 1.51 MB, plus OpenFreeMap's tiles (1.5 MB fetched over these views) |
| Golden views against the hosted | | 2 slight, 6 changed (8 to 35% of the picture) |

What still differs:
- The car parks: the hosted squares park cars in them; the map's parking areas come bare, or not at all.
- The fields: the hosted cover's field classes and their colours against the map's farmland. The rules' split fields stripe the big ones, and there are fewer hedges along the line.
- The houses' colours: the generator varies a colour by a building's position, and Overture's footprint middles aren't the hosted rectangles'.

Verdict: not yet a match, and no saving on this line. The trees near the line are most of both the hosted squares and the pack, so the pack is 81% of the hosted squares before the map's tiles are counted. Device squares save bytes only where a line has no hosted squares: its gaps (job 2) and lines not built yet.
