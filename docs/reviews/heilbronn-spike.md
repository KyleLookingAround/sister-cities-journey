# Heilbronn spike: does Germany's open data give a world as good as England's?

_Historical (kept as the record of the spike): its preview pages (tools/preview) and the `?route=heilbronn-approach` address were removed on 13 December 2026; the journey is `?from=neckarsulm&to=heilbronn-hbf`._

**Verdict: yes, and in two ways better; England's LIDAR trees are the one thing it matches only roughly.** The last 6 km of the Frankenbahn into Heilbronn Hauptbahnhof (Neckarsulm to the Hbf, RE 8, made-up times) runs through the same pipeline as Stockport to Piccadilly, with only the fetching and converting swapped. Nothing in the renderer, sim or route format changed beyond one route field (`region`).

Shots (desktop and phone, the same moment on each line) are in `build/region-shots/` (git-ignored; `node tools/preview/heilbronn-shots.mjs`): `1-along-right`, `2-valley`, `3-approach-ahead`, `4-arriving`, each for `stockport` and `heilbronn`.

## What was built

| Piece | England | Heilbronn |
| --- | --- | --- |
| Fetch and decode | `tools/lidar-to-terrain.mjs`, EA LIDAR | `tools/de-bw.mjs` (LGL portal, ZIP, GeoTIFF, CityGML, UTM 32N), `tools/de-bw-terrain.mjs` |
| World squares | `tools/osm-to-world.mjs` | `tools/de-bw-world.mjs` (a copy with LoD2 and nDOM1 swapped for LIDAR) |
| Route | `tools/osm-to-route.mjs` | `tools/de-heilbronn-route.mjs` (a copy with German track refs, km/h, de-DE words) |
| Tracks | `tools/osm-to-tracks.mjs` | the same tool, `--route heilbronn-approach` |
| Tiles | `src/data/terrain`, `src/data/world` | `src/data/regions/heilbronn/{terrain,world}` |
| On the page | default | `?route=heilbronn-approach` (route field `region`) |

The tracks, platforms, switches, buffers, signals and overhead line at the Hbf draw by the same rules as Piccadilly's (shot 3), and the arrival announcement says "Ausstieg in Fahrtrichtung ..." with the side computed from the platform's side in the data.

## Terrain

LGL DGM1 is a 1 m laser terrain model (heights above NHN), the same class as the Environment Agency's 1 m composite DTM, and it covers the whole of Baden-Württemberg with no gaps on this stretch. It went through the same tile format at the same resolution (2 m fine tiles within 100 m of the line, 32 m and 128 m beyond). The Neckar, its canal, the embankments and the valley sides read correctly (shot 2). Long bridges are taken straight across because the survey has the river beneath them (as at Stockport's viaduct). Licence: dl-de/by-2-0 (credit "Datenquelle: LGL, www.lgl-bw.de, dl-de/by-2-0", add "(geändert)" for changed data); the page's credits carry it when the route runs.

## Buildings: coverage and heights

Over the 36 squares (about 27,000 buildings), 25,395 are OSM buildings and 23,209 of them (91%) stand on a LoD2 model, which gives their measured wall height and a real roof type (gabled, hipped, flat, mansard and so on). A further 1,458 are outlined from LoD2 where OSM has no building. England, by contrast, outlines 12,967 of 53,222 buildings from the LIDAR (24%) because OSM there lacks them, and assumes the roof for 94% (the LIDAR gives only a height).

So: OSM's coverage in Heilbronn is better (only about 5% missing against about 24% at Stockport), heights come from a surveyed model rather than a LIDAR percentile, and roofs are measured, not guessed (8% assumed against 94%). OSM's own height or level tags were barely needed. The cost is that LoD2 is a separate download and parser (CityGML), done once in `de-bw.mjs`. The palette (rendered South German walls, red tiles) is a stand-in, not surveyed, as England's is.

## Trees

England's LIDAR has first and last returns, so a tree's crown can be told from a roof. Germany's open product is the nDOM1 (image-matched surface less terrain, 1 m, no last return). Trees are taken from its raised, rough cells clear of every OSM and LoD2 building outline (the outlines do the work the last return does in England). Result: 59,587 trees and clumps over the 36 squares, a median height of 7 m, crowns plausibly placed along the Neckar, in gardens and the railway's lineside (shots 2 and 3). Less precise than England's (no crown shape from a last return, no way to separate conifers, a leaf-on matched surface smooths crowns), but good enough that the valley looks wooded and real. Hedges and ground cover come from OSM as in England.

## Effort per country

The first country cost the most. Writing the adapters (the portal, three product readers, UTM, the world and terrain tools, the route copy) took the bulk of this stream; the pipeline downstream of them needed one general hook (`route.region`, about 10 lines in `src/render/world.ts`, England unchanged) and a flag for `osm-to-tracks`. A second German state is a new `de-xx.mjs` fetcher with another portal's tile naming (Hesse, Rhineland-Palatinate and others publish DGM1 and LoD2 under similar licences). A new country with nothing equivalent falls back to Copernicus GLO-30 (30 m terrain) and OSM heights, which would look noticeably poorer. Two things cost real time and are worth remembering: the decoder cached a bad nDOM1 read for a while (every tree 44 m tall until it was caught), so rasters should be checked by their value histogram; and the world tile format had moved on (building kinds, fronts, chimneys), so the German tool now writes the current format.

## Data size

In git (the whole region, 6 km of line plus its surroundings): terrain 1.5 MB (67 fine tiles and the base), world squares 1.0 MB (36 squares), route 0.16 MB, tracks 0.16 MB: **about 2.8 MB**. England's Stockport to Piccadilly is 2.2 MB of terrain and 1.9 MB of world, plus 0.4 MB of route and 0.3 MB of tracks, for roughly 10 km. So the cost per km is of the same order (about 0.45 MB/km against 0.5). The raw downloads, kept only in git-ignored `data/raw/de-bw/`, are far larger (about 1.6 GB: DGM1 943 MB, nDOM1 540 MB, LoD2 131 MB) and are fetched once, a few seconds apart; a route of any length needs them only along its corridor, and the tools should delete ZIPs once decoded if disk is short.

## Open points

- Time of year: the nDOM1 is leaf-on, so deciduous trees are drawn in leaf from it whatever the season.
- The Stadtbahn (a tram-train into the streets) and the Hbf's concourse and walkable areas are not built for Heilbronn; the route has no connections or walkable file yet.
- The route's timetable is made up, and its RE 8 service details are from memory (noted in the data).
