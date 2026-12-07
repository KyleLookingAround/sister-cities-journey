# data-cache

## Status

7 December 2026: done, standing by. The shared raw store is in (`tools/rawstore.mjs`, docs/DATA.md, The raw store). A tool's fetch looks in `data/raw/`, then in the store (the bucket `window-seat-tiles`, under `raw/` only), then the source, and saves a fetched file to both, keyed by source, version and tile. It keeps only what a source rations or is slow to give: the EA's LIDAR chunks, the Overpass answers (bounds, junctions, coast, piers, transit), the main API's boxes and relations, Bavaria's LoD2. An extract's square cuts, the canopy map and DGM1 pass straight through to their source; the canopy's files once kept were cleared (140 files, 18.4 MB, run by the coordinator). `raw/` holds 109.8 MB in 3,314 files of its 400 MB budget; the whole bucket 384.4 MB, reported past 600 MB and `raw/` held past 750 MB (the project's storage is 1 GB in all).

## Next

What I'd do next, if asked:

- Seed the OSM share from every session with boxes (cities first: osm-route, then osm-line), so a new session's line builds read most boxes from the store.
- Store the two Piccadilly EA chunks junctions lacks (BNG 382000,396000 and 384000,396000) once a polite request gets through.
- Read the store from the page's own on-device builder (world-on-device) for the Overpass answers and boxes it would otherwise ask the public servers for, with the same keys.
- Drop the oldest-named files of a share when it fills, so it holds the newest weeks rather than the first.

## Found

- The store refuses a `~` in a key (InvalidKey, a 400): every extract square cut (`<square>~<tag>.opl`) was refused, and retried, until keys took a `!` instead. A 4xx other than 429 is now passed over and counted, never retried, and a seed passes over a full source without packing its files, the newest first, a folder at a time.
- One session's OSM boxes are 28 GB (osm-route 4.8 GB, osm-line 23 GB): the OSM share (150 MB) holds the newest, and new fetches go in as they're made.
- The first seed (cities, 6 December) filled the whole 50 MB with the canopy's headers and squares before any OSM box went in: each source now has its own share (`capMB`).
- The skeleton's country cuts stay out (skeleton-europe, 6 December): 29 countries' cuts and extracts run to tens of GB, only the skeleton's own rebuild reads them, and tools/build-network.mjs fetches a missing extract itself.
- The two Piccadilly EA chunks junctions lacks got HTTP 429 from this container too.
- The bucket takes only `text/plain` and 2 MB a file: the gzipped bytes go up labelled `text/plain` (they come back as they went); settings left alone.
- A 1 MB float32 height chunk gzips to about 820 KB, but to about 450 KB with its bytes split into four planes first (exactly reversible).

## Suggestions

- A daily `node tools/rawstore.mjs size` and `bucket` in the digest, so the store's and the bucket's growth are seen.
