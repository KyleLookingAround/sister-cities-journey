# The world built on the device

6 December 2026. Proposed (the world-on-device stream; for the coordinator, then the owner's summary). Nothing on this path is built until it's accepted.

## Context

A line in detail (tier 1 and up, `ADR-2026-11-29-tiers.md`) is cut into hosted map squares: 2 m terrain tiles within 100 m of the track and kilometre world squares within 1.5 km, about 100 KB a kilometre (the Hope Valley 5.9 MB in 603 files, Exeter to Plymouth 7.9 MB, Glasgow to Fort William 14.2 MB in 2,111 files). Every rule change that touches a tile means cutting and uploading them again, for hours, and all of it must fit in 1 GB of hosting. Tier 0 already builds its scenery on the device from OpenFreeMap's vector tiles and the AWS terrain tiles, with no per-line build. If the device could build tier-1 quality itself, a new line would cost almost nothing to host and a rule change would apply everywhere at once.

The gap was measured (docs/streams/world-on-device.md, 6 December): 14 golden views on Stockport to Piccadilly, the Hope Valley and Dawlish, built and forced to tier 0, compared block by block; the bytes each journey fetched; and the terrain sources sampled against the built 2 m LIDAR tiles.

- **Terrain closes completely.** Mapterhorn's tiles match the built fine tiles to 0.1 m RMS at Edale and the rail levels along the Dawlish sea wall within 0.2 m. Fine terrain is 55% of a line's hosted bytes (3.2 of the Hope Valley's 5.9 MB).
- **Most of the world is open too**: building outlines, ground cover, beaches, water, the sea, streets and road bridges from OpenFreeMap (or separate buildings from Overture's buildings archive). Platforms, canopies and station buildings live in the network's place files, not the tiles, so they don't depend on this.
- **No open tiled source** has the LIDAR's building heights and roof shapes, its trees (40% of a world square's bytes), walls and hedges, or groynes and sea walls.
- **Tier 0's streaming is the blocker**: it fetched 5 to 13 MB per journey against 0.6 to 2.2 MB of built tiles for the same views, and no tier-0 view settled within the golden tool's limit (about 100 s) where the built ones took 7 to 22 s.

## Decision

The world is built on the device from open tiled sources, in stages, each shippable alone; a line's hosted tiles are retired only once its golden views prove the device draws it as well, as quickly and for no more bytes. What has no open source travels in a small per-line **detail pack**, and a line with no pack (any skeleton line: the scale case) gets the same world with rules in its place.

### 1. Terrain from Mapterhorn, first

- **The source.** Mapterhorn (`https://tiles.mapterhorn.com/{z}/{x}/{y}.webp`, TileJSON at `tiles.mapterhorn.com/tilejson.json`): terrarium-encoded heights (R × 256 + G + B ÷ 256 − 32768 m) in 512 px **lossless** WebP (VP8L), zoom 0 to 16, CORS `*`. It merges the best open elevation for each place: the Environment Agency's, Scotland's and Wales' 1 m LIDAR DTM (Open Government Licence), swissALTI3D, Bavaria's DGM1 and Baden-Württemberg's DGM (CC BY 4.0, dl-de/by-2-0), IGN's RGE ALTI (Licence Ouverte), Austria's, Denmark's, Norway's and others at 0.25 to 10 m, Copernicus GLO-30 everywhere else; 151 sources in all.
- **Licence and credit** (checked at source, 6 December 2026). Mapterhorn adds no licence of its own and asks for, but doesn't require, a credit; each source's licence applies, listed with its producer and licence PDF in `https://download.mapterhorn.com/attribution.json`, and offline storage and caching are allowed under them. The page credits the sources under the journey's region, by country (the region's credits, as now): Great Britain "Contains Environment Agency, Scottish Government and Welsh Government information licensed under the Open Government Licence", Switzerland "© swisstopo", Bavaria "Bayerische Vermessungsverwaltung – www.geodaten.bayern.de (CC BY 4.0)", France "IGN, Licence Ouverte", elsewhere Copernicus's existing line, and "Terrain: Mapterhorn" with a link to its attribution page. docs/DATA.md gets the entry with the same, and the licence check is redone when Mapterhorn adds a source we draw.
- **Usage.** Their FAQ: commercial and non-commercial use of the endpoint allowed, no rate limit today, PMTiles archives for bulk; served by Cloudflare with a week's `max-age`. We ask only for the tiles under the ride, as the train nears them (no prefetch beyond the journey), at most four at a time.
- **The datum.** A mismatch would show as a step at a tile's edge against the hosted tiles or the base. Measured: in Britain Mapterhorn's heights are on Ordnance Datum Newlyn, as the built tiles are (0.03 m median difference at Edale, rail levels within 0.2 m at Dawlish); each other country's datum is checked against its region's base (which says which) before a line there uses the reader, and stated in docs/DATA.md.
- **Which tiles.** Zoom 14 (2.9 m a pixel in Britain, about 70 KB a 1.46 km tile) for the 100 m band the fine ground is drawn in: at Edale zoom 13 was already within 0.18 m RMS of the 2 m LIDAR and zoom 15 within 0.10 m, so zoom 14 is the cheapest that holds the ballast, the cuttings and the banks; zoom 15 only where a line asks for it (a gorge, a sea wall). Zoom 11 (about 11 m, one tile a 12 km) for the far ground. About 60 KB a kilometre of line, against 58 KB of hosted fine tiles (the Hope Valley's 3.2 MB over 55 km).
- **Nothing beyond the browser.** `fetch`, `createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })` and a canvas's `getImageData` decode lossless WebP to exact bytes in every browser the game supports (Safari 14 and up, every Chromium, Firefox 65 and up); tier 0 already decodes the AWS PNGs this way. No dependency.
- **Caching.** The service worker's tile cache (`public/sw.js`, LIMIT 4,000 entries) takes Mapterhorn's and OpenFreeMap's tiles as it takes the AWS terrain and the hosted tiles now, served from the cache first and refreshed behind; a journey ridden once rides offline.
- **Not a way round a rate limit.** Mapterhorn serves the same EA LIDAR the line tools fetch from the EA's own service, and the owner has said not to route round the EA's rate limit through other hosts. So the reader is for the page at runtime (each player's device fetching the tiles under their ride), never for the tools that build hosted tiles, and no line's build is unblocked through it unless the owner agrees. The owner's word on runtime use is part of accepting this record.
- **If it goes away.** One reader, a chain of sources: Mapterhorn, then the AWS terrain tiles (24 m, the 3 m bias in Britain), then flat by rule; for a built line while its hosted fine tiles exist, those first. Mapterhorn's PMTiles archives can be extracted for a country and hosted as one file read by range requests (the roadmap's one world archive), so losing the endpoint costs hosting, not the feature. The reader logs which source each tile came from, and a check (below) fails if a golden view fell back.
- **What it changes.** For tier 0, LIDAR-grade ground everywhere it exists, with no build; for a built line, its `terrain/fine/` folder can go once its golden views agree (55% of its bytes).

### 2. The detail pack, for what no open source has

- **What it carries**, from the LIDAR (England's, Scotland's, Wales'; elsewhere the country's surface model where it's open, as the built lines use now): each building's wall height and roof (shape and rise), matched on the device to the map's building by its centre (to the metre within its kilometre square); the trees from the canopy height map (as the world squares' `T` lines carry them now, 5 bytes each); walls, fences and hedges (the `B` and `H` lines); and the coast's groynes and sea walls. Nothing the open tiles give.
- **Its size**, from the built squares: the Hope Valley's would be about 1.3 MB (1.0 MB of trees, 0.17 MB of heights, 0.14 MB of walls), 24 KB a kilometre; Exeter to Plymouth's 1.8 MB, 22 KB a kilometre: about a fifth of the line's tiles now, half again gzipped, and in one file a line (or one archive for all), not hundreds.
- **It shrinks the per-line build, it doesn't remove it**: the tool reads only the LIDAR and the map's building centres, no cutting of terrain or squares, minutes not hours, and a rule change in how the world is drawn needs no rebuild at all (the pack holds measurements, not looks). A tree rule change (canopy's) or a height-fitting change still means re-running it.
- **Without a pack** (every skeleton line, and any line before its pack is made): building heights from OSM's tags (OpenFreeMap's `render_height`), else the style pack's storeys by size; trees by rule in the map's woods and parks and along hedges and the railway; no walls. This is today's tier 0 with Mapterhorn's ground, and it's what every new line gets.

### 3. The gate: as fast, and no more bytes

The gate has two halves (the coordinator, 6 December 2026, after stage A's measurement):

- **For a line with no build** (the scale case: there's no built alternative to compare with), the device-built world settles within 1.25 × the built time on the same machine for the measured lines, and its bytes are held by the `fetch` group's regression ceiling (3 × the built tiles' data for the same golden moments, from 3.5 × after stage A), lowered whenever a change earns it. Stage A met this.
- **For retiring a built line's hosted tiles** (stages D and F), no line's tiles are retired until, for that line, the device-built world:

- **settles as fast**: each view settles (the golden tool's own test: nothing pending, no section or heights waiting, the tile count steady) within 1.25 × its built time on the same machine (no fixed number of seconds: a CI runner takes three or four times a desk machine's, built tiles as much as tier 0);
- **fetches no more**: the bytes fetched from every host per kilometre ridden over a whole journey on the line, cache cold, are no more than the built tiles' (a golden view pays the open tiles' grain once, a ride spreads it: so not per view);
- **costs the same to draw**: the perf budgets hold (`node tools/check.mjs perf perf-desktop`; Levenshulme desktop-high has 23k triangles in hand), since the same building generator draws it.

Today tier 0 fails all three on every line measured. The plan to pass (in `src/render/tier0/`, this stream's):

1. **One set of map tiles.** Water comes from a second set of OpenFreeMap tiles at zoom 13 beside the world's zoom 14: read the water layer from the zoom-14 tiles the world already fetches (one request, not two).
2. **Ask only for what's drawn.** The world asks for every square within 1.5 km of the line from the start; ask only for squares within the drawing reach ahead of the train (as the built squares do) and for the far band only the coarse tiles.
3. **Terrain at zoom 14 from Mapterhorn** for the band, zoom 11 far, instead of AWS zoom 12 over 2.5 km and zoom 10 to 6 km (fewer, smaller tiles).
4. **Keep the ride's tiles.** The in-memory map tile cache keeps 24; keep the ride's (a few hundred KB each decoded, capped by memory), and the service worker keeps them across visits.
5. **A settled signal.** Find why tier 0 never reports settled to the golden tool (a stream waiting on a tile that never comes, or a retry loop) and make every tier-0 load say when it's done or given up.
6. **The measurement**: a `fetch` check group (the counts, not times, as the brief asks): opens each measured line's golden journeys built and device-built, counts bytes and requests by host and the frames to settle, and fails if device-built exceeds built on any of the three. Its numbers go in the stream's status each run.

**Tier 0's scenery gaps** the measurement found, fixed in stage A or B (the data for each is already in the open tiles unless said): roads under rail bridges (OpenFreeMap's `brunnel` and `layer`: tier 0 drops bridged and tunnelled roads, so at Levenshulme and Longsight the road runs up to the line); beaches and the shore (OpenFreeMap's `sand/beach` and `bare_rock`: tier 0 lays grass to Dawlish's water); groynes and sea walls (not in OpenFreeMap: the pack, or the line's features); dry-stone walls on the moors (not open: the pack); farmland drawn inside towns and white strips across the Mersey (rules); trees as scattered singles where the canopy follows streams (the pack where there is one).

### 4. Stages, each shippable alone

| Stage | What | Proof | For a line with no build |
| --- | --- | --- | --- |
| A | Tier 0's streaming fixed (the gate's plan, items 1, 2, 4, 5) | The `fetch` group: tier-0 golden views settle and fetch within the built figures for the Hope Valley and Dawlish | Every skeleton line loads faster and for fewer bytes |
| B | Terrain from Mapterhorn for tier 0 (one reader, the fallback chain, the credits). The reader already takes its source from data (`src/data/terrain/heights.json`, 7 December 2026: URL template, encoding, tile size, zooms, credit, licence), so the switch itself is an entry there and its `use` | Golden views on two skeleton lines (Loch Eil's, and one more): the ground changes as expected; the terrain spot check (Edale and Dawlish within 0.2 m of the LIDAR) as a test | LIDAR-grade ground on every skeleton line in Britain and much of Europe |
| C | A built line's fine terrain from the same reader, behind a per-line flag, its `terrain/fine/` kept until proven | That line's golden views "same" or "slight" against its own references, and the `fetch` group | n/a |
| D | Retire `terrain/fine/` line by line (the Hope Valley first, then Exeter to Plymouth), hosting freed | Each line's golden views and `fetch` before the folder is deleted | n/a |
| E | The detail pack: format, tool, reader; one line (the Hope Valley) drawn from OpenFreeMap plus its pack instead of its world squares | Its golden views against its references; the pack's size | n/a |
| F | Retire world squares line by line, by the same proof | As D | n/a |

Stockport to Piccadilly, the default journey, goes last: its tiles are bundled, hand-tuned and in the most golden views. The prototype (the coordinator's stage 3) is B, then C on the Hope Valley behind the flag.

### 5. Who owns what (to agree with each owner)

- **world-on-device** (this stream): the tier-0 renderer, `src/render/tier0/**` (from artwork, agreed 6 December 2026: tier 0 keeps producing `WorldSquare` pieces, which artwork's dressers in `src/render/decals.ts` paint; a change to that shape is told to artwork first), so the gate's streaming plan and tier 0's scenery gaps are this stream's; the shared open-terrain reader (a new `src/render/device/` folder: fetch, decode, cache, the fallback chain, credits by source); the `fetch` check group's measurements; the detail pack's format, tool and reader; and this record.
- **junctions** (terrain, `src/render/terrain.ts`, `src/render/world/**`, the hosted tiles; agreed 6 December 2026): builds the hook in `terrain.ts` and the per-line flag (`fine: 'device'` in a line set's `tiles.json`, absent meaning hosted, read in `createWorld`'s `setTiles`, which routes that set's fine keys to the reader), and retires each line's `terrain/fine/` and later its world squares. The reader's contract, junctions': given a fine tile's key `i_j` in the frame (F m a side, x east and z south of the origin), the frame's origin and the cell (2 m), it returns the same row-major grid `addFine` takes now (heights in metres above the datum on the tile's own cell corners, resampled from the web tiles into the flat frame, within 1 cm), or null where there's no data (the base fills it); it hands the heights over raw, since the formation, the river channels under high bridges, the sea mask (`Heights.seaAt`) and the rail level all apply after `addFine` and stay junctions'.
- **artwork**: the art on tier-0 buildings, through the world's dressers (`src/render/decals.ts`).
- **data-cache** (the raw store, `tools/rawstore.mjs`; agreed 6 December 2026): the source files the pack tool reads (the EA's LIDAR DTM and DSMs, the Meta/WRI canopy heights, Bavaria's DGM1 and LoD2, OSM's boxes and per-square extract cuts), read through its interface by `data/raw` path (`rawGet`, `rawPull`, `rawKeep`), never by bucket path. The pack tool lives with world-on-device and imports the store as a library; a new raw source goes to data-cache with its licence and file size. Packs themselves, being derived, are hosted with each line's tiles, never under `raw/`.
- **canopy**: the tree and wall rules the pack's contents follow.
- **The coordinator**: `public/sw.js` (the tile cache's patterns), and the credits' text in `docs/DATA.md` with each stage.

## Consequences

- Hosting stops bounding coverage: a line costs its pack (about 20 KB a kilometre) or nothing, and the 1 GB holds tens of thousands of kilometres, not hundreds.
- A world rule change applies to every line at once, with no re-cut; the golden views and line strips catch a rule that's wrong everywhere.
- The game leans on two free services (OpenFreeMap, Mapterhorn) as it already leans on one; each has an open archive to host ourselves if it goes, at the cost of hosting.
- The phone does more work: decoding WebP and vector tiles and building squares as the train goes. The gate holds it to the built tiles' time and bytes; if it can't, a line keeps its tiles.
- Building heights and trees stay a per-line job where the LIDAR is better than the rules; everywhere else the world is by rule, which is the scale case and the default.
