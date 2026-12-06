# data-cache

## Status

6 December 2026: the shared raw store is in (`tools/rawstore.mjs`, docs/DATA.md, The raw store). A tool's fetch looks in `data/raw/`, then in the store (the bucket `window-seat-tiles`, under `raw/` only), then the source, and saves a fetched file to both, keyed by source, version and tile. Wired into every fetcher that caches in `data/raw/`: the EA LIDAR chunks (terrain, lidar-to-terrain, osm-to-world), DGM1 and LoD2, the canopy map's headers and square cuts, the Overpass answers (bounds, junctions, coast, piers, transit), the main API's boxes and relations, and the extract's square cuts (a session with no extract reads squares another cut). `raw/ATTRIBUTION.txt` is up. Store empty until sessions seed it: 0 MB of a 50 MB budget.

## Next

- The canopy's squares hold 41.6 MB of their 10 MB share (from before the shares): `node tools/rawstore.mjs trim meta-wri-chm-squares` removes 559 files (31.7 MB), agreed by the coordinator; it needs the owner's go-ahead in this session's settings to delete. Until then only new canopy squares are kept out.

- Every session with a full `data/raw/` runs `node tools/rawstore.mjs seed` once (junctions' Piccadilly height chunks, cities' and Europe's cuts), then `node tools/rawstore.mjs size` to report; the budget goes past 50 MB only after the coordinator has the sizes.

## Found

- The first seed (cities, 6 December) filled the whole 50 MB with the canopy's headers (8.4 MB) and squares (41.6 MB) before any OSM box went in: each source now has its own share (`capMB`, 150 MB in all), the canopy's squares 10 MB.

- The skeleton's country cuts stay out (skeleton-europe, 6 December): 29 countries' points 254 MB, boundaries 1.7 GB, routes 94 MB, the merged routes 565 MB, the extracts 30 GB; only the skeleton's own rebuild reads them, and tools/build-network.mjs fetches a missing extract itself.
- The two Piccadilly EA chunks junctions lacks (BNG 382000,396000 and 384000,396000) got HTTP 429 from this container too: the first session whose polite request gets through puts them in the store.

- The bucket takes only `text/plain` and 2 MB a file: the gzipped bytes go up labelled `text/plain` (they come back as they went); settings left alone.
- A 1 MB float32 height chunk gzips to about 820 KB, but to about 450 KB with its bytes split into four planes first (exactly reversible).

## Suggestions

- A daily `node tools/rawstore.mjs size` in the digest, so the store's growth is seen.
