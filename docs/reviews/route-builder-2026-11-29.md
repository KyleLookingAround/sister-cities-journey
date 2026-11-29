# The route builder: two lines by one command, and what tier 1 looks like

**Verdict: the builder works end to end without hands, and tier 1 (OpenStreetMap and Copernicus only) is playable and recognisably the place, but plainly a step below tier 2.** Two lines joined the network by running `tools/build-line.mjs` (docs/DATA.md, The route builder): Stockport to Hazel Grove (Davenport, Woodsmoor; both ways; a tile set of Greater Manchester's, with the EA LIDAR) and Béziers to Agde (Vias; both ways; a region of its own, Copernicus GLO-30 and OSM only). Both plan on the start screen's From and To and play; their fine ground and world squares stream from Supabase Storage.

Shots (phone and desktop) are in `build/shots/` (git-ignored; `npm run build`, then `node tools/shots.mjs hazel-seat hazel-outside hazel-arrive agde-seat agde-outside agde-high agde-arrive --size phone --size desktop`).

## What it made, untouched by hand

| | Stockport to Hazel Grove | Béziers to Agde |
| --- | --- | --- |
| Track | 5.5 km each way, the right side for Britain (platform 1;2 south, 3 north at Stockport; the faces Stockport's file already had) | 21.4 km each way, the left (France runs on the left); islands split a face per track |
| Features | Stockport Viaduct, the Mersey, Edgeley Junctions No. 1 and 2, Davenport Junction, ten bridges over the line, churches and Edgeley Park by rule | the bridges over the Libron, the Canal du Midi and the Canalet, 19 more under the line and 13 over it, Béziers' Église de l'Immaculée Conception and Agde's Cathédrale Saint-Étienne by rule |
| Trains | Northern's stopper from OSM's relation (Manchester Piccadilly to Buxton), every 30 minutes, 7 minutes | from OSM's relations: TER stopping (Vias) and semi-fast trains and a TGV inOui, hourly each, 9 to 11 minutes |
| Terrain | EA LIDAR 1 m; Stockport Viaduct's level taken from the Stockport tiles | Copernicus 30 m; the formation by rule |
| World | 14 new squares (the rest were the region's), LIDAR heights and trees | 71 squares, heights from OSM or by kind, trees from OSM, the French palette |
| Hosted | 1.60 MB (0.64 MB gzipped) | 4.10 MB (1.17 MB gzipped) |

## Tier 1 against tier 2

- **Buildings.** Tier 2 reads every roof's height from the LIDAR (2,184 of 2,196 in one Hazel Grove square); tier 1 has OSM's heights for a few and guesses the rest by kind and size (flag 1). Béziers' blocks of flats come out at four to six storeys and its old town's houses at two or three: right in kind, wrong in detail (no varied rooflines, no tall church towers unless OSM maps a height). The French palette (render, ochre, Roman tile) does more for the sense of place than the heights do.
- **Trees.** The biggest gap. Tier 2 has every crown the laser saw (2,000 to 3,000 a square); tier 1 has only what OSM maps: woods as jittered clumps, tree rows, a few single trees. Gardens and street trees are missing, so the suburbs look bare.
- **Ground.** The 30 m surface model is smooth and soft; the formation by rule gives the line its embankments and cuttings, and the far hills read well. Close in, the ground lacks the LIDAR's banks, ditches and walls.
- **Track and stations.** The same in both tiers: OSM's track, platforms and structures, by the same rules.
- **Next to close the gap**, from docs/DATA.md's More sources: Overture or EUBUCCO for heights in France and Germany, IGN's LiDAR HD and BD TOPO where the line is French (tier 2 for France), and a density rule for garden trees from OSM's land use where there's no LIDAR.

## Problems seen

- OSM's route relations are sometimes muddled (a stop list out of order, `from` and `to` the wrong way round), so a headsign can be wrong (a TER towards Béziers headed "Montpellier"). The builder takes the last stop's name where it can.
- The view's liveries and station signs are British everywhere (a Régiolis is drawn as a Class 323 in Northern's colours).
- A train runs on one corridor: Hazel Grove's trains start at Stockport, not Piccadilly, until corridors join part-way.
- At Stockport the Hazel Grove line adds to the frame's cost, now drawn once (one direction stands for both where the journey rides neither).
