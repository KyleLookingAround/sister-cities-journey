# Where the map data comes from

Everything drawn is built from open data by the tools in `tools/`, in each route's frame: metres east (x) and south (z) of the route's origin, on a flat projection about it (`src/sim/geo.ts`), with heights (y) in metres above Ordnance Datum. Nothing is moved or stretched round the line.

## Licences and attributions

These must stay with the data and on the page's credits:

- **OpenStreetMap**: buildings, their heights and roofs where mapped, ground cover, streets, hedges, track geometry. © OpenStreetMap contributors, available under the Open Database Licence (ODbL), <https://www.openstreetmap.org/copyright>.
- **Environment Agency LIDAR**: the Composite DTM (terrain), the Composite first-return and last-return DSM (building heights, trees and hedges), 1 m. Open Government Licence v3.0. "Contains Environment Agency information © Environment Agency and/or database right."

Each world tile's header line names both sources, and the terrain's `base.json` carries the Environment Agency attribution in its `note`.

## The world and the terrain

### Terrain: `src/data/terrain/`

- `base.json` is bundled with the page: the ground every 128 m over the whole area (the line, 1.2 km beyond each end, and 3.5 km round that, for the horizon), every 32 m in 1 km blocks within 1.6 km of the line, and the rail's real level along each rail leg (`rail`: x and z in decimetres and the level in centimetres, every 10 m).
- `fine/<i>_<j>.txt`: the ground every 2 m over a 256 m square, for every square within 100 m of the line, fetched as the train comes near.
- `spans.json` is the tool's input: the long bridges, where the rail level is taken straight across because the terrain model has no bridges (Stockport Viaduct, and the arches into Piccadilly with its platforms' level from memory). Each says where its numbers came from.

The rail level along the line is the terrain model under the track with spikes (structures) and short dips (bridges over roads) taken out, straight across the spans, and smoothed. `World.railLevel(x, z)` gives the level at the nearest point of the line, however far off the point is.

Regenerate with `node tools/lidar-to-terrain.mjs [--route stockport-piccadilly]`. It fetches the terrain model from the Environment Agency's WCS into `data/raw/dtm/` (git-ignored; `--fresh` fetches again) at a polite rate, about 90 requests the first time, then works from the cache in under a minute. Run it again when a route's track changes.

### World: `src/data/world/`

`<i>_<j>.txt`, one per kilometre square of the frame (x from 1000 i, z from 1000 j): a JSON header (sources, counts, what's filled in), then the buildings (rectangles and outlines, walls' height, roof shape, wall and roof colours, flags saying what was guessed), the trees and clumps the LIDAR shows, OSM's ground cover and streets, and hedges. The encoding is described at the top of `tools/osm-to-world.mjs` and read by `decodeWorld` in `src/render/buildings.ts`.

What's real and what's filled in:

- Outlines are OpenStreetMap's; where OSM has no building but the LIDAR shows a smooth raised roof, an outline is fitted from the LIDAR (flag 8).
- Wall heights: OSM's `height` or `building:levels` where mapped, else the LIDAR's surface less the ground over the footprint (flag 2), else two storeys (flag 1).
- Roofs: OSM's `roof:shape` where mapped, else pitched for houses and read from the LIDAR's flatness for the rest (flag 4).
- Wall and roof colours are chosen per building from an area palette (red and dark brick, buff, render, stone, slate and tile in the suburbs; brick warehouses, concrete and glass in the city within 1.6 km of Piccadilly), not surveyed. Windows are drawn by the page from each building's kind, not surveyed.
- Trees are the LIDAR's crowns; which are conifers and how far each has turned for the season are the page's guess.

The squares along the Stockport to Piccadilly line (41 of them, every square within 900 m of the line and 1.2 km beyond each end) were copied from The Commute, which generated them with the same tool and format in October 2026.

Regenerate or extend with `node tools/osm-to-world.mjs --corridor 900 [--route stockport-piccadilly]` (or `--square i_j`, `--place piccadilly --radius 1500`, `--all`). It fetches from OpenStreetMap's main API (quarter-square boxes, a second apart) and the Environment Agency's WCS into `data/raw/` (git-ignored). Overpass isn't needed.

### Looking at it

`tools/preview/world.html` is a dev-only page showing the world from a window seat at a point (`?s=<chainage>&side=left|right|ahead` or `?lat=&lon=&look=<degrees>`); `node tools/preview/world-shots.mjs [dir]` takes screenshots of a set of views through Vite's dev server.

## Route data

(To be written: where the route files' track, stations, speeds and timetable come from.)
