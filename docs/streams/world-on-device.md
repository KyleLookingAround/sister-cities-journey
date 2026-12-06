# World on the device

## Status

Stage 1 of 3, measuring the gap, done (6 December 2026); waiting on the coordinator before the decision record (stage 2). Nothing is built on the new path yet.

How it was measured: 14 golden views (`tools/golden.json`: Stockport to Piccadilly ×10, the Hope Valley ×2, Dawlish ×2) rendered as the golden tool does (640 × 360, Low, the phone's way), once from the built tiles and once with the same journeys forced to tier 0 (`tier: 0`, as the skeleton import gives a line: the world by rule from OpenFreeMap and the AWS terrain), each tier-0 shot compared with its built one by the golden tool's block SSIM; the bytes each journey fetched, by host; and the terrain sources sampled against the built 2 m LIDAR fine tiles and rail levels at the same points.

## Found

**The two looks.** Every tier-0 view was "changed" against its built twin (10% to 88% of the blocks; Longsight least, Heaton Chapel most), but much of that is three things: the station parts the forced run strips (platform outlines, shelters, name boards: these live in the network's place files, not the tiles, so a retired line keeps them), tier 0 not settling (below), and rule-made trees placed differently. What the built tiles show and tier 0 doesn't, view by view: the road under the bridge at Levenshulme and the A6 at Longsight (tier 0 runs the road up to the line), Piccadilly's arches and the car park's cars, the tower by Stockport Viaduct the wrong colour and height, the dry-stone walls on the Hope Valley's moor and the trees along its stream, Dawlish's beach, groynes and foam (tier 0 draws grass to the water), and the lie of the land (tier 0's 24 m ground is lumpy on the Dawlish slope and smooth where the LIDAR has banks).

**What the built tiles have, and whether a phone can get it from open tiles** (sizes per kilometre of line, the band the world draws):

| What | Built tiles (today) | Open, tiled, reachable from a phone | Verdict |
| --- | --- | --- | --- |
| Terrain, 2 m by the line | EA / Scottish / Welsh LIDAR DTM, Copernicus abroad (55% of Hope Valley's 5.9 MB) | **Mapterhorn** (`tiles.mapterhorn.com`, terrarium WebP, 512 px, CORS `*`, no rate limit, caching allowed, its own licence none: each source's, listed in its attribution.json: England, Scotland and Wales LIDAR 1 m under the OGL, swissALTI3D, Bavaria's DGM1, IGN 1 m, Denmark 0.4 m, Norway 1 m..., Copernicus GLO-30 elsewhere). Zoom 15 is 1.4 m a pixel in Britain, about 75 KB a 730 m tile. Against the built fine tile at Edale: 0.1 m RMS, 0.03 m bias. Rail levels along the Dawlish sea wall: within 0.2 m. The AWS tiles tier 0 uses now: 3.2 m RMS at Edale (a 2.9 m bias), 24 m a pixel. | **On the device.** About 100–150 KB/km for the band. |
| Cuttings and embankments | In the LIDAR | In Mapterhorn's LIDAR the same way; the formation rule only where it's 30 m | On the device |
| Building outlines | OSM | OpenFreeMap (same OSM; buildings sharing a height merged into one outline per tile, so a terrace is one piece: 205 outlines in Davenport's tile), about 50 KB a 1.5 km tile; Overture's buildings PMTiles (range requests, CORS `*`, ODbL: 2,663 separate buildings in Heaton Chapel's tile, 190 KB) | On the device |
| Building heights | LIDAR nDSM in England, LoD2 in Bavaria; OSM's levels elsewhere | OpenFreeMap: OSM's height or levels only. Overture: 43% have one (OSM's, or Microsoft's ML estimates). No open tiled surface model; the EA's WCS answers CORS but is a coverage service, not for an app's load | **Not reachable**: a small per-line pack (a few bytes a building) or by rule |
| Roof shapes | Fitted to the DSM | None in OpenFreeMap; Overture 12 of 2,663 | **Not reachable**: pack |
| Trees | Canopy height map from the LIDAR (40% of a world square's bytes) | OpenFreeMap: wood polygons only. Meta/WRI 1 m canopy height (CC BY 4.0, cloud GeoTIFF on AWS) needs a GeoTIFF reader; not checked further yet | Pack, or the global canopy map later |
| Walls, fences, hedges | OSM's barriers and the canopy along field edges | Not in OpenFreeMap's schema | Pack |
| Ground cover, streets, water, sea | OSM | OpenFreeMap: landcover (incl. sand/beach, bare rock), landuse, parks, water (ocean, rivers, ponds), waterways, transportation with bridges and tunnels (brunnel, layer) and piers | On the device (tier 0 doesn't yet draw beaches or roads on bridges: a renderer gap, not a data gap) |
| Platforms, canopies, station buildings, canopy heights | The network's place files (OSM), not the tiles | Same files | Unchanged |
| Groynes, sea walls | OSM (man_made) | Not in OpenFreeMap (piers are) | Pack, or the line's features |
| Parked cars, crossings, lamps | By rule | By rule | Unchanged |

**What a phone fetches.** The built journeys fetched 0.6 MB (Hope Valley views), 1.1 MB (Dawlish) and 2.2 MB (Stockport, plus 6 MB of bundled tiles) from the tile host. The same journeys at tier 0 fetched 5.5 MB (Hope Valley), 5.0 MB (Dawlish) and 12.8 MB (Stockport, of it 9.6 MB from OpenFreeMap) from OpenFreeMap and AWS: tier 0 asks for the map's tiles over the whole 3 km band and a second set for water, and keeps only 24. Hosted today: about 100 KB/km of line (Hope Valley 5.9 MB, Exeter to Plymouth 7.9 MB, Glasgow to Fort William 14.2 MB).

**How long.** The built views settled in 7 to 22 s each (9 views of Stockport in 2.5 minutes, software WebGL at Low); every tier-0 view hit the golden tool's settle limit (about 100 s) without settling, 25 minutes for the 14. Tier 0's streaming has to settle within the built tiles' time for golden views to be the proof of retiring them.

## Next

- Stage 2: a decision record (docs/decisions/) proposing what's built on the device (Mapterhorn terrain, OpenFreeMap or Overture buildings and cover, the rules) and what small per-line detail pack, if any, is still hosted (building heights and roofs, trees, walls), the phone budget (bytes, requests, settle time), and how built tiles are retired line by line with golden views as the proof. Waiting on the coordinator's word before writing it.

## Suggestions

- Mapterhorn is the find: LIDAR-grade ground for most of Europe from one open endpoint, the same heights as the built fine tiles. Worth adopting for tier 0 even if nothing else changes (artwork owns `src/render/tier0/`).
- Tier 0 fetches far more than the built tiles for the same view; narrowing the band it asks the map for, and one set of map tiles for water and the world, would cut it before anything else.
