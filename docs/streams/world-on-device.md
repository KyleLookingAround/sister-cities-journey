# World on the device

## Status

Stage A of the decision record (`docs/decisions/ADR-2026-12-06-world-on-device.md`, proposed; stage A approved by the coordinator 6 December 2026): tier 0's streaming brought towards the gate. `src/render/tier0/**` is this stream's from 6 December (from artwork). Stage B onward (Mapterhorn) waits for the owner.

The `fetch` check group (tools/checks/fetch.mjs), each run, the Hope Valley and Dawlish, built against tier 0, cache cold:

| | Built | Tier 0 before (6 Dec) | Tier 0 now |
| --- | --- | --- | --- |
| Hope Valley (Edale) | 1.0 MB, settles in 19–21 s | 5.5 MB, never settled (100 s) | 2.7 MB, 15–17 s |
| Dawlish (at Dawlish since 6 Dec, before at Dainton) | 1.5 MB, 17–20 s | 5.0 MB, never settled | 3.3 MB, 19 s |

Settling is met (tier 0 now faster than the built tiles). Bytes are not: about 2.1 to 2.8 times. What's left of it is grain, not waste: an OpenFreeMap tile is 1.5 km and about 50 KB, so a square at a tile's corner pulls four; an AWS zoom-12 tile is 6 km and about 110 KB for a 1.6 km band. The group holds tier 0 to 3.5 times (no worse) until the gate's last steps land (B's terrain, or the gate redefined per kilometre ridden: a decision for the coordinator).

How it was measured: 14 golden views (`tools/golden.json`: Stockport to Piccadilly ×10, the Hope Valley ×2, Dawlish ×2) rendered as the golden tool does (640 × 360, Low, the phone's way), once from the built tiles and once with the same journeys forced to tier 0 (`tier: 0`, as the skeleton import gives a line: the world by rule from OpenFreeMap and the AWS terrain), each tier-0 shot compared with its built one by the golden tool's block SSIM; the bytes each journey fetched, by host; and the terrain sources sampled against the built 2 m LIDAR fine tiles and rail levels at the same points.

## Found

- **Tier 0's first load: measured, nothing more to take safely (18 December).** Before the start screen Plymouth → Inverness fetches 3,352 kB (unthrottled): the network's json 1,027, js 719, OpenFreeMap's tiles 655 (9), the built squares 405, heights 415 (7). Of the 9 map tiles, 6 carry the start's water (within 800 m of the first 3 km of track) and 3 only squares. The start's ground within 11 km is made once, before the first frame (`makeNear`), from what's in, so fewer heights or less water before the start screen would lay it flat for good. Tried and reverted: (1) holding tier 0's stream entirely when a journey starts on a built line: no measured journey saved anything; (2) waiting at the start only for the squares on the seat's window side: Plymouth 3,352 → 3,327 kB (one tile), but Stockport → Piccadilly 1,994 → 2,027 kB, 2 more requests, the start screen about a second later, and the squares behind in 5 s (Plymouth) and 11 s (Stockport) on Fast 3G. Don't try either again. Left: lighter far heights at the start (the coordinator's (a), set aside) and the network's json (skeleton-europe's).

- **Tier 0's ground by when its heights arrive: not reproduced as a fault you can see (17 December).** Five runs on one build (b2074285), each jumping to the Spean Viaduct on the Caledonian and reading the ground at 0, 15, 30 and 60 m from the rail: the drawn ground (the fine tiles, what the train shows within 100 m) was the same every run (57.8, 58.6, 67.5, 63.2). The base under it (`baseAt`, the 32 m blocks the fine tiles cover) read 68.4 at the rail in the first run and 59.4 in the other four; the stretches made before their heights were in were only the start's (made at once by design, `makeNear`), none near Spean, so the cause wasn't found. If it shows again where the blocks are drawn (beyond 100 m), the fix to try: a stretch made without all its heights goes in at a lower rank and is made again once they're in, replacing its blocks and its rail. The earlier 62 against 66 were readings from two different builds (before and after the Formation's gorge).

- **The ground at night pace (16 December, from architecture's probe on phone-low)**: night pacing (R26 step 2, on main) runs the clock up to 20 times through the dark on sleepers, so the world builds ahead up to 20 times as fast. The ground took 50–70 ms a frame at 1x and 87 ms at 20x: streamAhead, addSquare, gridGeometry with groundAt and fineTile, RailLine's list and distance, and skyOpen; everything else under 10 ms. When the ground's work is spread per frame (after builder step 4), the whole of look() gets a per-frame budget that holds at the night rate. The pace already eases down when the world falls behind, so a budget slows the night, it doesn't stall it. Optional, with a golden look at night: a shorter far ground after dark (FAR_SHOW is 9 km, and the far tiles are near black under the fog then), minding any lit-window glow art-direction adds. **Spread (17 December).** Measured in the page (the Caledonian from 23:00 at 16×, phone screen, a minute after the start), each part of a look timed: every part built at least one piece a look whatever the time, so a look averaged 42 ms and reached 278; one square's adding took up to 233 ms (its rule bounds up to 73, trees 98, placing 43, far meshes 37, lamps 33). Now a square is added a stage at a time across frames (`Buildings.adding`), a fine tile or a square's step starts only while what it has lately taken is left of the budget, and only a part that has built nothing for four looks builds one past it (`FORCED`): with an 8 ms budget a look averages 18 ms, at worst 150 (in the checks' software drawing, frames of 336 ms, the budget is 40 and a look 38). The budget is a quarter of the frame as it has lately run (8 to 40 ms), and a square a line section waits for is added whole: with a fixed 8 ms the checks' software-drawn frames (125 ms) built the world several times slower in real time, and a section, its platforms with it, waits for the built squares under it, so the slice check's platforms came 10 s after a jump instead of 2. What's left over the budget is single pieces not split yet: a tier-0 stretch's ground (up to 120 ms), a group of blocks (110), a chunk of near buildings (84), and the fine tiles the night's speed needs (6 ms a look on average). The pace eases down while the world is behind, so the night slows rather than the frames. Next if wanted: a stretch's ground made off the main thread or in parts.

- **Tier 0's share of a slow phone's first load (15 December, architecture's trace of Plymouth on Fast 3G)**: the load is all bytes, 3.3 MB in 30 s, and the tier-0 world is about 1.37 MB of it: OpenFreeMap's .pbf tiles 652 kB, the heights' webp 415 kB, the .txt squares about 300 kB. The biggest lever left: move what's safe past the start screen (tiles outside the first view) and shrink what's far (lighter heights far off: the far zoom, or fewer far tiles before the start). To do after builder step 4 and the ground's per-frame spreading, measured on the same trace.

- **The ground's frame cost after a jump (15 December, from architecture's per-system frame clock, 0de59952, `window.__view.systems()`)**: on the default journey just after a jump to 40%, phone size, while the world streams in, the ground took 37 ms a frame (57 calls, 510k triangles), against render 14.5, traffic 6.9 and line 4.5. A transient, but a visible hitch on a phone. The look already builds blocks and fine tiles within LOOK_BUDGET (8 ms), so the rest is likely drawing: many fine tiles shown at once at step 1 near the camera, and the sky's openness per tile. To do after builder step 4: cap the ground's builds and shows per frame after a jump, and measure with systems() before and after.

**Overture slowed the skeleton's settle, now asked ahead (14 December).** With Overture on, Dawlish's tier 0 took 100 s to settle on a slow CI runner (the fetch check's budget is 94 s; locally 42 s against 28 s without). Each square waited for the open map, then read the buildings archive's header, its directory and the tile one after another, while it held one of the three download slots. Now a square is asked ahead as soon as it's wanted (the nearest six): its base tiles and its building tiles' place in the archive (`OvertureSource.prefetch`, `RemoteArchive.where`). Locally Dawlish settled in 17.6 s with Overture, 19.6 s without.

**The failing-downloads ride was held for good (13 December).** Built-set chunks given up were asked for again at once and counted as waiting, so the ride stayed at real time. A given-up chunk now counts as in for the hold and is asked again a minute later (streaming landed the same fix), and the heights' stream counts as offline once its last eight tiles have all failed.

**Device detail for every skeleton line, from Overture (13 December).** The owner said yes to devices reading Overture's buildings and base archives. Round skeleton lines the device now reads, by range and only near the train:
- the base theme's walls, fences, hedges, gates and stiles, mapped trees and car parks, for the squares the line crosses;
- Overture's buildings where the open map has fewer than 30 in a square.

It is cached on the device, with the open map alone where Overture doesn't answer (`src/render/device/overture.ts`, `pmtiles.ts`, `src/data/sources/overture.json`).
- Coverage: all 240 stations sampled across the skeleton's 33 countries have Overture buildings under them.
- Phone budgets: every spread view settled (Looe, the Albula, the Cinque Terre, Sydney, San Diego). Draw calls rose by at most 4 and triangles hardly moved.
- Bytes: within the fetch check's three-times gate after the rule above (the Hope Valley 2.60, Dawlish 2.77).
- Settle time: in CI, Dawlish settles in 1.29 to 1.34 times the built line's time, against 1.25 allowed. So it's held off by default (`globalThis.__overture = true` turns it on) until that's settled with the coordinator.

**A built line's gaps drawn on the device (13 December, on by default).** The squares within 300 m of a built line's track that no set has are made from the open map by the tier-0 rules. Métro 6's tunnel at Kléber now has the city over it; nothing is fetched from the host.

**The Hope Valley's squares from the device don't pay (13 December, docs/proofs/hope-valley-squares/).** The detail pack is 81% of the hosted squares before the open map's tiles, so built lines keep hosting theirs.


**GHSL round the skeleton's stations (8 December).** `tools/line/ghsl.mjs --country <cc>` writes `src/data/builtup/<cc>.json`: each station's built-up share in four rings (to 300, 700, 1,200 and 2,000 m) and its buildings' mean height within 700 m, from GHSL's 100 m layers, a country's tiles fetched, read block by block and deleted. Croatia: 687 stations, 2 tiles (about 6 MB fetched), 22 KB; Split 23% built within 300 m with buildings of 10.5 m on average, a halt in the fields 0%. Next: the tier-0 towns' reach, density and storeys from it (the towns are skeleton-europe's `townsOf`, the storeys my scenery's), agreed with skeleton-europe; then the other countries, one at a time.


**The Hope Valley drawn from the open map and the pack (8 December, a local proof, nothing wired in).** `src/render/device/square.ts`: a built line's squares from OpenFreeMap (streets, water, land), the pack's buildings in place of the map's merged outlines, and trees and hedges by the tier-0 rules. With a temporary hook routing the Hope Valley's squares to it, its golden views were "changed" against their own references (the moor 40%, the seat 18%): not the buildings, but what the pack doesn't carry yet. The hosted squares' dry-stone walls along the fields are gone (OpenFreeMap has no barriers), the trees stand where the rules put them instead of where the LIDAR's canopy has them, and a long Overture outline stands where the hosted view has a wall. So buildings alone don't retire a rural line's squares: the pack's other half (the ADR's walls from OpenStreetMap's barriers and trees from the LIDAR or the global canopy map) comes next, with canopy's rules and tools.

**The detail pack's buildings (8 December).** `tools/line/detail-pack.mjs --set hazel-grove-sheffield`: 43,505 Overture buildings inside the line's 150 world squares (38% with a height, 18% more with floors only), 865 KB gzipped, about 18 KB a kilometre: within the pack's target (about 25 KB/km all told, the coordinator, 8 December). Next, the device drawing a line's squares from OpenFreeMap plus the pack (behind a per-line flag, as the fine terrain is), then the Hope Valley's golden views and bytes against its world squares.

**Overture buildings over the Hope Valley (8 December, measured).** Its 150 world squares lie on 117 of Overture's zoom-14 building tiles (release 2026-11-18.0), 5.5 MB as served (gzipped MVT), 75,112 buildings in those tiles (they reach past the squares): 40% carry a height, a further 15% only a floor count, 12.5% a roof shape; every one has its `sources` (OSM, Microsoft's ML, national cadastres) and `class` on about half. The line's world squares today are about 2.7 MB (5.9 MB less its 3.2 MB fine terrain), buildings with LIDAR heights and fitted roofs plus the canopy's trees. A pack of footprints and heights for the buildings inside the squares, quantized, should come to about 18 KB/km; the trees, walls and roofs the LIDAR gives are the pack's other half (ADR stage E).


**paddington-bristol on the device (7 December, junctions' flag d7b17c20; nothing retired).** All of it has Mapterhorn's EA LIDAR at zoom 13: the whole line's 1,541 fine tiles from 94 web tiles, about 5.8 MB, against about 9.5 MB hosted (0.61×; its hosted tiles were already built from Mapterhorn, so the golden views barely move). At 4× CPU throttling, cache cold:

| Moment | Device: Mapterhorn | Hosted: fine tiles | Settles (device / hosted) |
| --- | --- | --- | --- |
| A quarter in | 335 KB, 5 web tiles | 628 KB | 19.9 / 24.3 s |
| Six tenths in | 352 KB, 5 | 692 KB | 29.8 / 33.3 s |
| 60 s before Temple Meads | 402 KB, 5 | 785 KB | 34.6 / 36.0 s |

Offline at six tenths: the web tiles from the cache, none failed, the ground and rail the same. With junctions' bytes freed (about 9.5 MB here, 58.6 MB for london-paris, 5.8 MB of glasgow-fort-william's 11.1 MB), the three lines free about 74 MB of hosted fine terrain and fetch about 25 MB from Mapterhorn over their whole lengths instead.


**glasgow-fort-william on the device (7 December, junctions' flag 5caeda07 and hosted fallback 14cf7729; nothing retired).** Mapterhorn has Scotland's LIDAR at both ends (Glasgow to Garelochhead, Tulloch to Fort William: zoom 13 to 15 answered) and only Copernicus GLO-30 from Arrochar to Corrour (404 above zoom 12; Larisa and Mallow the same). A 404 is now "no survey this fine here": the reader gives null and the line's hosted tile is read for that fine tile, so the middle keeps its hosted terrain tile by tile. The whole line: 1,604 fine tiles, 831 (52%) from 53 web tiles, about 4.1 MB, 773 kept hosted. The line's hosted terrain is itself GLO-30 everywhere, so at the ends the device's is LIDAR where the hosted was 30 m. At 4× CPU throttling, cache cold:

| Moment | Device | Hosted only | Settles (device / hosted) |
| --- | --- | --- | --- |
| A tenth in (Clyde, LIDAR) | 498 KB Mapterhorn + 265 KB hosted fine (the start's) | 940 KB | 31.6 / 34.8 s |
| 0.45 (Rannoch side, GLO-30) | 156 KB + 360 KB hosted | 612 KB | 18.6 / 21.3 s |
| 0.92 (Spean Bridge, LIDAR) | 331 KB + 313 KB hosted | 551 KB | 22.8 / 23.9 s |

Offline at 0.92: ridden once, then with the network off, the 4 web tiles from the cache, none failed, the ground and rail the same. (Before junctions' hosted fallback the 404'd tiles were left empty and the middle never settled: found and fixed the same day.)


**london-paris on the device (7 December, junctions' flag d4800fa2; nothing retired).** Measured with junctions' branch merged locally, against the same build with the flag removed, at 4× CPU throttling (a phone's speed), cache cold:

| Moment | Device: Mapterhorn | Hosted: fine tiles | Settles (device / hosted) |
| --- | --- | --- | --- |
| Kent (a fifth of the way) | 588 KB, 8 web tiles | 878 KB | 28.1 / 32.5 s |
| France (seven tenths) | 440 KB, 6 | 943 KB | 21.8 / 23.3 s |
| Into Paris (40 s before the end) | 488 KB, 6 | 731 KB | 39.6 / 45.5 s |

The whole line: 3,521 fine tiles from 197 web tiles at zoom 13, about 15 MB (73 to 81 KB a tile), against 58.6 MB hosted, a quarter (about 30 KB a kilometre over 490 km). A web tile's decode on its own: 5 to 10 ms at full speed, 20 to 40 ms at 4× throttling (createImageBitmap plus reading the pixels); resampling a 2 m fine tile from it about 2 ms (10 ms throttled). Offline: ridden once, then again with the network off, all 8 web tiles from the service worker's cache, none failed, the ground and rail where they were. In France Mapterhorn has IGN's RGE ALTI 1 m and LiDAR HD (bare ground), where the hosted tiles were Copernicus GLO-30 (a surface model with Paris's buildings in it): junctions' Gare du Nord view shifting is the ground being the ground. The reader now counts its decode and resample time (window.__fine0, for the checks).


**Offline rides (7 December).** The `fetch` group now rides the Hope Valley once with the network and again with it off: all 13 height tiles from the device's cache (public/sw.js keeps Mapterhorn's since 8037acf), none failed, Edale's rail 242.0 m. The service worker keeps up to 4,000 tiles (LIMIT): a ridden line is a few hundred (london-paris's fine band about 230 web tiles by the Hope Valley's ratio, its world squares 1,361), so a line ridden stays in it until about two more big ones push it out.


**Tier-0 stations from the data (7 December).** Skeleton-europe's platforms import landed (mapped outlines, buildings, canopies, sheds for 29,510 skeleton stations), drawn by stations.ts as built stations are; the tier-0 world leaves out the map's copy of a mapped station building (aa4a6ecb). Golden views `tier0-larisa-station` and `tier0-aveiro-station`.


**Loch Eil's hills cut off (7 December, fixed; found by junctions and area review).** The far ground reaches about 10 km from the line, but stage A had narrowed the far zoom's heights to 4.5 km: beyond, the ground fell to the flat rule's level, so across a loch the hills ended in vertical edges (and the golden reference accepted with stage B kept it, my miss). Now the far zoom is fetched within 10 km and counts as near for a stretch's readiness: three more tiles at the Hope Valley's moment (2.8 MB, 2.6 times built; Dawlish 3.1 MB, 2.1 times), golden `tier0-loch-eil-*` back to the round-19 look.


**Stage C, the reader (7 December).** `src/render/device/fine.ts`: a built line's 2 m fine tiles made on the device from the heights' source, to junctions' contract (a key i_j in, addFine's text out, raw heights, null where there are none). At Mapterhorn's zoom 13 (512 px, about 5.8 m a pixel in Britain) a whole line costs less than its hosted fine tiles: the Hope Valley 30 web tiles, about 2.6 MB, against 3.2 MB hosted (0.81×, the gate's half (b)); zoom 14 would be 65 tiles, 5.7 MB (1.8×). With a temporary hook routing the Hope Valley's fine tiles to it, its golden views were "same" (the seat) and "slight" (the moor, 4.7%: a small cut beside the line too fine for 5.8 m) against their own references. The per-line flag and the hook are junctions' (asked).


**Stage B: Mapterhorn for tier 0 (7 December).** The owner's yes through the coordinator. Mapterhorn is the `use` in `src/data/terrain/heights.json`, AWS the `fallback` a tile falls back to after two tries. Same zooms (12 near, 10 beyond) at 512 px: twice the resolution for about the bytes AWS cost. The `fetch` group, cache cold:

| | Built | Tier 0 on AWS (6 Dec) | Tier 0 on Mapterhorn |
| --- | --- | --- | --- |
| Edale station's rail | 243.9 m | 242.6 m | 242.0 m |
| Dawlish station's rail | 6.2 m | 3.0 m | 4.8 m (Dawlish's 3.5 m exception dropped: back to 3 m) |
| Hope Valley moment | 1.0 MB, 21.5 s | 2.8 MB, 17 s | 2.5 MB, 19 s |
| Dawlish moment | 1.5 MB, 19.7 s | 3.3 MB, 19 s | 3.0 MB, 20 s |

With Mapterhorn refused, all of the Hope Valley's tiles came from AWS, it settled in 12 s and Edale's rail was 242.6 m (the fallback, a check now). Heights per kilometre over a whole journey (every tile the journey asks for, at the sizes fetched): the Hope Valley 28 tiles at 80 KB, about 45 KB/km; Exeter to Plymouth 32 at 82 KB, 31 KB/km; Dublin to Cork 110 at 62 KB, 26 KB/km; Athens to Thessaloniki 138 at 90 KB, 25 KB/km; Zagreb to Split 122 at 90 KB, 26 KB/km. The golden views of tier 0 changed as expected: the Albula's gorge and its viaduct on its piers (swissALTI3D), Loch Eil's shore. Viaducts that stood as low walls in fields (job 1) were the coarse heights: fine heights carry them. Coverage: Ireland, Greece and Croatia aren't in Mapterhorn's sources (its attribution list, 151 entries), so they get Copernicus GLO-30 there; Britain, Switzerland, Portugal, France, Spain, Italy and Slovenia have their surveys.


**The heights' source is data (7 December).** `src/data/terrain/heights.json` names the source in use and describes it (tile URL with {z}/{x}/{y}, encoding terrarium or mapbox, 256 or 512 px tiles, near and far zoom, credit, licence, datum); `src/render/tier0/heights-source.ts` reads and checks it, and dem.ts takes everything about the source from there. Proved on the current source: the fetch group's levels and bytes unchanged (Edale 242.6 m, Dawlish 3.0 m), and `test/heights-source.test.ts` reads a differently described source from data alone. Whichever source the owner approves is an entry and a `use`.


**Five tier-0 lines ridden (7 December).** Dublin–Cork, Athens–Thessaloniki, Zagreb–Split, Lisbon–Porto, Chur–Tirano and Genoa–La Spezia, at a station each, a viaduct and a river.
- **Stations** are all the same rule kit (src/sim/tier0.ts): the open tiles carry the real platform outlines (OpenMapTiles' path/platform polygons) but no shelters or buildings. The sim reads the platforms, so they belong in the skeleton import's data, not fetched at runtime: proposed to slice-polish and skeleton-europe.
- **Rivers** were painted a stretch at a time, each with its own bank, so a river read as a row of ponds. Now each is one strip (fixed, golden view `tier0-albula-river`).
- **Trees at sea** on the Ligurian coast: a rule-made field whose middle is ashore reached out over the water and was planted. Now nothing grows in the map's water (fixed, golden view `tier0-liguria-shore`).
- **Tunnel portals** read as dark slabs side-on: that's the portal face in the lining's colour (src/render/tunnels.ts), not ground missing.
- **Viaducts** stand as low walls in fields: the AWS heights smooth the valley under them away. That waits for the LIDAR heights (stage B) rather than a valley invented by rule.


**Rails at the flat level, and the far sea (6 December, fixed).** A stretch waited for "every tile round its points", but the heights' queue measured each tile from the track point that first queued it, not from the tile: a 6 km zoom-12 tile right under a stretch could count as 6 km away and never be fetched, so no stretch was ever ready, and each was made at the end of its wait, or at once where a line's section or a fine tile asked for it, at the flat rule's level (40 m). That was the moor's missing sleepers (the track laid under the ground), its missing hills, and Dawlish's islands of land out at sea (the water tiles never fetched). Now a tile is measured by its extent, a stretch waits for the tiles within 600 m of its track (the horizon they're fetched in), and every way a stretch is asked for waits the same (at most 20 s). The `fetch` group now reads the rail at a named point both ways: Edale station 242.6 m against 243.9 built; Dawlish station 3.0 against 6.2 (the sea -0.4 against -1.3), the AWS heights blending the sea wall with the sea, held at 3.5 m till the LIDAR heights come. The group's Dawlish moment had been at Dainton, mid-journey: seed 1's train passes Dawlish without calling, and the check looked only for a call; it takes a pass now. Both lines settle within the built time. The moor's grey band either side of the track was landuse=railway painted as a yard; the built squares leave it unpainted (tools/osm-to-world.mjs), and tier 0 does now too.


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

## Ideas

- Walk the field path from the window: the gates and stiles Overture maps on footpaths beside the line let a player see where a path meets the railway, from the base theme's barrier points, for the seat's "what's out there" card.

## Next

1. One world builder, steps 4–6 (steps 1–3 built; step 6 waits on the line, its views and its MB going to the coordinator first).
2. Boundary walls' material from the packs, as a rule (area review round 33: Aveiro's walls draw in red brick, where Portugal's are mostly rendered white or stone), after the builder.
3. Overture on by default once its settle time on Dawlish holds.
5. Tier 0's viaducts buried (cities, 17 December): a viaduct (inside 2) is cut to only 0.6 m under the rail in src/render/tier0/ground.ts, so on a coarse model that fills the gorge the arches are buried (the Spean viaduct: ground 67.6 under rail 68.2; Tulloch 201.0 under 201.6). Use the same rule as the built lines' coarse terrain (cities' Formation.heightOf: bays of 10.5 m, rise 0.8 × span + 2 m held to 6–30 m, over water or named, never metro, tram or suspended), from one pure function: cities' `viaductDrop(len, { coarse, mode, river, crosses, name })` in src/world/build/rules.ts (f3e6a422 on stream/cities, NaN where it doesn't apply), once it's on the coordinator's branch; caledonian-spean-viaduct in the golden run.
4. The painted track bed a little light at 400 m in clear sun (the track check's Dublin view, spread 0.176 against 0.2, 15 December): its mipmaps average the painted sleepers, lighter than the ballast, into the bed. Paint bedTex's average down to the near track's (src/render/linekit.ts) rather than turn BED_SUN further.

Earlier (8 December):

In order (the coordinator, 8 December):
1. Stage E with Overture buildings: `tools/line/detail-pack.mjs` cuts Overture's buildings archive (`tiles.overturemaps.org/<release>/buildings.pmtiles`, range reads for the corridor only, the PMTiles parts shared with cities' `tools/line/mapterhorn.mjs`, asked) to a line set's world squares, and writes its detail pack (about 25 KB/km with canopy's trees and walls): each building's footprint, its height (Overture's, else its floors by rule, else the LIDAR's from the build where the line has it) and roof shape where given; the device draws the line's squares from OpenFreeMap plus the pack (the tier-0 path, src/render/tier0/osm.ts, with the pack's footprints and heights in place of OFM's merged outlines). First proof: the Hope Valley against its world squares, golden views and bytes. Credit Overture (ODbL for its OSM part, CDLA Permissive 2.0 for the rest) in docs/DATA.md.
2. GHSL (built-up density and height, 100 m) for tier-0 towns: its tiles a country at a time, cropped to the skeleton's station areas into small per-station grids, each country's raw tiles deleted before the next (nothing raw kept or hosted).
3. The rest of the built lines onto device terrain, by the same proof.
4. Later: Planetiler (our own tiles), Black Marble (night lights, with art-direction).

## One world builder (map and proposal, 13 December 2026)

The owner approved one builder for every world square (the architecture review, 13 December). This is the map of today's paths, then the proposed shape. Building waits for the coordinator's word on the plan.

**Today there are four makers.**
1. Hosted squares, built in Node. `tools/osm-to-world.mjs` is one script: arguments, fs, fetch and the LIDAR all run at module level, and nothing is exported. Passes then re-make lines of its text: canopy.mjs (trees), bounds.mjs (walls, fences, gates, hedges where there's no LIDAR) and junctions.mjs (bridges, streets, sea).
2. Skeleton squares on the page: `src/render/tier0/osm.ts` (OpenFreeMap) and `scenery.ts` with `canopy-rule.ts`.
3. Device squares on the page: `src/render/device/square.ts` (the detail pack) and `device/overture.ts`.
4. Rules every square gets at draw time, inside Three.js layers: `buildings.ts` (fences and walls of no stated kind resolved by place, gate gaps, `ruleBounds`, the palette) and `roads.ts` (`parkingOf`).

**Where they differ** (the Hope Valley's six changed views come from these):
- Ground cover. The tool's AREA table has grassland as f, farmyard as f and depot as y, and no wetland, quarry, sand or rock. The page's tables have grass as p, farmyard as y, wetland s, quarry b, sand n and rock.
- Street widths. The tool's widths are by OSM highway and it draws no service roads or tracks; the page's are by OpenMapTiles class. One-way and bridge widths have their own tables too.
- Buildings. The tool decides kind by tags (`kindOf`); the page by area. A storey is 3 m against 2.9. Roofs come from three tables. Colours come from palettes written into the tool on one side and the style packs' weights on the other.
- Barriers. `barrierKind` is copied twice. The heights are KIND_H against BOUND_H (hedge 2 m against 1.8). Gates differ.
- Trees and hedges by rule. Woods are on a 14 m grid in the tool against 9 m on the page. Hedges are 70% of field edges against the pack's share.
- Car parks: c areas in the tool, P aisles from OpenFreeMap, c areas from Overture.
- Rules version: none. A hosted square's head has a format version and prose, nothing the page or a check can compare.

**Proposed shape.**
- **One pure builder**, `src/world/build/` (no DOM, no Three.js, no fetch, so it runs on the page, in a worker and in the tools through tsx). Its call is `buildSquare(key, input, rules) → WorldSquare`. Stages:
  - buildings: one rule for kind, height, roof and colour, from OSM-style tags and the style pack;
  - ground cover: one tag table;
  - trees: surveyed where given, else by rule;
  - barriers and gates;
  - car parks;
  - fields and hedges by rule;
  - level crossings.
  The draw-time rules that decide what is there (g/w resolution, `ruleBounds`, gate gaps, parking bays) move into it. Colour from wall letters stays at draw.
- **One input shape.** Normalised features in the square's metres, with OSM-style tags: buildings, areas, lines, points. Optional rasters sit alongside: ground and surface heights, canopy heights. Adapters fill it:
  - an OSM extract (the tools' query, what osm-to-world fetches today);
  - OpenFreeMap tiles (OpenMapTiles classes turned into OSM tags);
  - Overture (its `source_tags`);
  - a built line's detail pack;
  - LIDAR, the canopy map or Mapterhorn for the rasters.
  The adapters do the fetching, the builder never does.
- **The rules as data.** The tag tables, widths, heights and grids go into `src/data/world-rules.json` beside the style packs. `RULES_VERSION` is a hash of that file plus the builder's source, made by `tools/generate.mjs`.
- **Stale squares.** Each hosted square's head carries `rules: <hash>`. A check group, `world-stale`, lists each line's stale squares and fails once the lines are rebuilt. A rebuild is then a tools run.
- **The worker boundary** (to agree with the architecture stream): features in, `WorldSquare` out. The geometry is typed arrays, so it transfers without a copy.

**Step 1 is built (13 December).** `node tools/world-rules.mjs` prints the rules version (a hash of the rule files and the style packs), and tools/osm-to-world.mjs writes it into each square's head as `rules`. `node tools/world-stale.mjs [set ...] [--sample N]` reads the hosted squares' heads by range and counts per set the current ones, those built under other rules and those with none recorded; it also writes build/world-stale.json. Every hosted square predates it (214 of 214 sampled across all sets have none), so it reports only, until the lines are rebuilt.

**Step 3, first part, is built (14 December).** One building rule, `src/world/build/buildings.ts`: `buildingKind` (by tag where a building has one, else by size and shape), `storeysByRule` (in the style pack's storeys), `roofByRule` (the pack's share of hips) and `ROOF_SHAPE`, with `STOREY` at 3 m for all. The tool (`describe` in tools/osm-to-world.mjs; its `kindOf`, `levelsByRule` and roof table gone) and the page (`building` in src/render/tier0/osm.ts, Overture's buildings now by their class and roof shape through it, the rule-made towns' storey) both read it. On the page: storeys 2.9 m become 3 m, an untyped big low block is a shed from 900 m² (was 1,400), a deep block is hipped rather than pitched, and Overture's buildings take their kind from their class (a church is a church). In the tool, on its next rebuild: houses get the pack's share of hips (they were all pitched), and a small untyped building is a garage under 40 m². Colours are the second part: the tool's palettes in code against the packs' weights.

Unused export deleted for knip's exports check (14 December): the `riseOf` re-export from src/render/buildings.ts (junctions' file; `riseOf` itself stays in src/render/world/tiles.ts, where dress.ts imports it). Bring it back from git if it's wanted.

**Step 3, second part, is built (14 December).** One colour rule, `colourByRule` in `src/world/build/buildings.ts`: a building's tags first (OSM's `building:material`, `building:colour`, `roof:material`, `roof:colour`; Overture's `facade_material`, `facade_color`, `roof_material`, `roof_color`, hex colours read warm as tile, grey as slate, pale walls as render), else a building newer than the LIDAR in render, cladding, concrete or glass, a block over 24 m in glass and concrete (the pack's `walls.tall` where it has one), else the pack's walls and roofs weights for its kind (`styleKey`: home, farm, church, shed, flats, shop); a flat roof felt, metal on metal. The tool's palettes in code are gone (`suburb`, `city`, `roofColour`, `PACKS` FR, NORTH, BASIN, DE, CH, AT, and `--city`): each square takes `buildStyleAt` over src/data/packs at its middle, as the page does, so a new country or region's look is a pack, not code. On the page: Overture's materials and colours now show, and a building's colours are seeded afresh (the same mix, different houses). In the tool, on its next rebuild: Manchester's centre loses its own brick-warehouse mix within 1.6 km of Piccadilly for the GB pack's (tall blocks still glass), terraces take the pack's slate share (72%, was 92%) and 1930s hips its tile share, and the Paris basin has no pack yet (its slate and zinc roofs were rules in code; a pack for Île-de-France would bring them back).

**Step 4, first part, is built (14 December).** One writer for the squares' text, `src/world/build/format.ts` (`piecesText`, `pointsCode` and a function for every other line: T, C, A, L and M, S, H, B, G, Q, J, W, K), and the plane geometry beside it, `geometry.ts` (`minRect`, `hull`, `ringArea`, `inRing`, `simplify`, `simplifyRing`, `clipRing`, `clipLine`). The base-90 digits and the point code were written out four times (osm-to-world.mjs, chm.mjs, barriers.mjs, junctions.mjs) and the geometry twice; now each tool imports them, and test/world-format.test.ts writes every line and reads it back through the page's `decodeWorld`. No square changes, but that the tool's own cover and hedge lines now stop at 8,099 points as the passes' did (a longer one was misread). Next in step 4: the square's build (`describe`, the joins, cover, hedges) as a pure `buildSquare` over one input shape, with the tool reduced to fetching OSM, the LIDAR and the canopy map, and the passes calling the same stages.

**Step 4, second part, is built (15 December).** The passes over a square's described buildings are in `src/world/build/pieces.ts`, typed (`Described`): `standOn` (on another's roof), `greenRoofs` (with `isRoofGarden`), `splitHouse` (a house's wings), `joinRows` (terraces into rows; the tool's `join_`) and `rowKinds` (terrace, semis, fronts). tools/osm-to-world.mjs imports them; its own copies are gone; test/world-build.test.ts covers a row joined, an L-shaped house split and a pavilion on a deck. Still in the tool: `describe` (it reads the LIDAR's rasters and the LoD2 grid at module level), cover, hedges and the square's assembly. tools/de-bw-world.mjs (junctions', Heilbronn) is a fork of the tool with its own copies; the audit's item 7 folds it into the line pipeline and deletes it, which needs Heilbronn rebuilt, so it goes with step 6.

**Step 4, third part, is built (17 December).** A building's description is the shared rule `describeBuilding` (`src/world/build/describe.ts`): pure, with the surface model passed in as a `Survey` (the heights standing over a footprint, and whether it covers the square), so the tool passes the LIDAR's and a maker with none passes `NO_SURVEY`. tools/osm-to-world.mjs calls it; its own `describe`, `canopy` and tables are gone. The old and new descriptions agree on 20,000 generated buildings (every tag mix, survey and style); test/world-build.test.ts covers tags, survey, newer-than-survey and by rule. Still in the tool: cover, hedges and the square's assembly.

**Step 4, fourth part, is built (18 December).** A square's cover from the map is the shared `src/world/build/cover.ts`: `coverAreas` (each area by the shared table, a way taken once, closed, clipped, simplified, over 40 m², ordered by `coverOrder`) and `coverStreets` (the cover's streets, one-way ones turned with their traffic), with `oneWay`, `signalNode` and `coverStreet`, over plain areas and streets. tools/osm-to-world.mjs adapts OpenStreetMap's elements to them; tools/line/junctions.mjs's copies (its own street-width table among them) are gone. The old and new cover agree on 300 generated squares; test/world-build.test.ts covers it. Still in the tool: hedges (they read the LIDAR's rasters) and the square's assembly.

**Step 4, fifth part, is built (18 December).** Hedges along field edges are the shared rule `hedgesAlong` (`src/world/build/hedges.ts`): the runs where something grows, their gaps, least length and heights, and by rule in Britain without a survey; what grows and where buildings stand come in as functions (`grows`, `clear`), so the tool passes the LIDAR's. The tool keeps the walk over OSM's elements (each edge once, its hedges first). The old and new agree on 120 generated cases (7,084 hedges, with the LIDAR, by rule, and outside Britain). Still in the tool: the square's assembly (the LIDAR's own buildings and trees, the canopy map's, and writing the lines).

**Step 4 is built (18 December).** The square put together is `src/world/build/square.ts`: `buildingPieces` (the passes in their order: standing on roofs, green roofs, wings split, rows joined, the rows' kinds and fronts), `hedgerowTrees` (Britain's by rule) and `squareText` (the lines in decodeWorld's order). tools/osm-to-world.mjs is now the adapter: it fetches OSM, the LIDAR and the canopy map, reads them (`describe`'s survey, `grows`, the LIDAR's and the canopy map's own trees and outlines, which need the rasters) and hands the parts to the builder. The hedgerow trees agree with the old on 200 generated cases (157,182 trees); the rest moved unchanged. Next is step 5: the page's paths (tier 0's squares, the device's, the gaps, Overture) calling the same builder.

**Step 5, first part, is built (18 December).** The page's buildings (tier 0's map squares, Overture's, the device's squares: `building`, src/render/tier0/osm.ts) are described by the shared `describeBuilding` with no survey: the map's height as `height` (OpenMapTiles' default 5 m on the ground read as none), a base above the ground as a part's `min_height`, a rectangle where it fills four fifths of one and its outline otherwise, as the squares' lines are written. Without a survey `describeBuilding` now takes the style pack's storeys and roofs, as the page always did (the tool's by-rule squares get them when step 6 rebuilds them; its LIDAR squares are unchanged). Golden, before against after, over the tier 0, quick and device views (22): tier0-zirndorf-street changed 17.7 (houses' walls a little lower: a pitched roof's rise taken off the map's height, as on the hosted squares), tier0-aveiro-station 2.6 and four other tier 0 views slight, the rest the same but for the animation in rev-picc-platform and albula-winter-along. Next in step 5: the gaps and the device squares' trees and cover by the builder's rules.

**Steps, each landing green.**
1. The hash and the stale check, report only. No square changes.
2. One rules module for the shared tables: barrierKind, barrier heights, the cover table, street widths. The page and the tools both import it. The page's look may move slightly where its tables change; I'll say which golden views and why.
3. One building rule: kind, height, roof, colour.
4. osm-to-world becomes an OSM adapter plus the builder, and its passes fold in.
5. The page's paths call the builder: skeleton squares, device squares, gaps, and Overture.
6. Rebuild the hosted lines one at a time. Their golden views change where a square was stale; I'll name each line, its views and its MB first. The coordinator's condition (14 December): Paris mustn't lose its slate and zinc, so before any rebuild that reaches the Paris basin, an Île-de-France pack (a regional pack from the map's tags: zinc roofs and slate mansards), or that rebuild leaves Paris's squares out until the pack exists; the ask sends line, views and MB with Manchester's before and after.

## Built lines' terrain from the device (world-on-device and junctions, 7 December 2026)

Data-cache's question: can built lines take their terrain from the device and host only what Mapterhorn can't give? **Yes, in the countries with a national survey in Mapterhorn; keep hosting it where there's none.**

- **What's lost against 1 m LIDAR near the track.** The fine 2 m tiles made on the device from Mapterhorn's zoom 13 (about 5.8 m a pixel in Britain, resampled to the 2 m frame; zoom 14 is 2.9 m at 1.8 times the bytes) kept the Hope Valley's golden views "same" (the seat) and "slight" (the moor, 4.7%): what goes is detail under about 6 m, a narrow cut or bank beside the line, field ditches, the crisp edge of a cutting's top. The cuttings, embankments and junction blends themselves are not lost: the formation, the river channels under high bridges and the level crossings are cut on the page from the rail level after the heights come in (Heights.addFine, junctions'), the same as on the hosted tiles.
- **Load per kilometre on a phone.** The fine band: the Hope Valley's 453 fine tiles from 30 web tiles, about 2.6 MB, 55 KB/km (its hosted fine tiles 3.2 MB, 68 KB/km). The coarser ground the base holds today (far tiles to 6 km, blocks to 1.6 km) from zooms 12 and 10 as tier 0 does: 25 to 45 KB/km over a whole ride (the Hope Valley 45, Exeter to Plymouth 31, Dublin to Cork 26, Athens to Thessaloniki 25, Zagreb to Split 26). So about 80 to 100 KB/km of heights against the median line set's 122 KB/km, which still includes its world squares. Each web tile is a 512 px lossless WebP, decoded once (createImageBitmap) and kept for the next few fine tiles on it; decode and resample time on a phone isn't measured yet (to do with stage C's ride measurement).
- **Fallback.** A tile Mapterhorn doesn't answer comes from the AWS terrain tiles (the fetch group proves it): coarser (zoom 13 there is about 10 m a pixel) and about 3 m off Ordnance Datum in Britain, so on a built line a failed tile is visibly worse; Mapterhorn promises no availability. Kept hosted terrain for one or two reference lines would let the golden views tell if its data changes.
- **What the line sets still host** (junctions): the rail level along each corridor (base.json's rail, a few KB a line) and the sea mask, the rail level still a build step (tools/line/terrain.mjs, on Mapterhorn where the EA refuses); the fine tiles go once stage C proves out per line, and base.json's far tiles and blocks can come from Mapterhorn's lower zooms too. Beyond terrain: the world squares (buildings with LIDAR heights and fitted roofs, trees from the canopy model, walls, sea walls, groynes), about 45% of a line set today, until the detail pack (stage E).
- **Where not.** Ireland, Greece, Croatia, Hungary, Serbia and Bulgaria have no national survey in Mapterhorn (Copernicus GLO-30, 30 m): a built line there keeps its hosted terrain.
- **Storage.** Terrain is over half of most sets (london-paris 55.9 of 74 MB, paddington-bristol 10.3 of 18.3): retiring it per line (stage D, each line's golden views and fetch group first) frees most of the bucket's growth.

## Process

1. **A newer push cancels a green-bound Check, and only a green head lands.** Today six of this stream's Check runs were cancelled by its own next push (c6c1b58, ef42118, 3a3f1fcd, f1f5fc37, ebf92338, aa4a6ecb), each 25 to 40 minutes, and finished work then sits unpushed while an earlier head waits to land. Change (data-cache's `.github/workflows/check.yml` and `land.yml`): don't cancel a stream branch's run in progress (`cancel-in-progress: false` for `stream/**`), and let land.yml take the newest green commit on the branch, not only its head. Saves roughly an hour of waiting a stream a day and the hold-your-push dance; costs some CI minutes when pushes come close together.
2. **A moment that isn't found quietly becomes mid-journey.** golden.mjs prints "moment not found" and shoots `duration / 2`; the fetch check did the same with `j.duration / 2`. This stream measured "Dawlish" at Dainton for a day because seed 1's train passes Dawlish without calling (fixed in this stream's check: it takes `pass:` too and fails when the moment isn't there). Change (review-tools' `tools/golden.mjs`): a view whose moment isn't found fails, and `call:` falls back to `pass:` of the same place. Skeleton feature ids (`feature:tunnel-17`) are numbered by position, so a view anchored to one moves when the data does: prefer `near: [lat, lon]`. Saves wrong numbers believed; costs a few views' anchors rewritten.
3. **Every stream writes its own probe scripts.** To read a rail level, the ground under a point, the world's stats, the events or the bytes by host at a moment, this stream wrote six scratch scripts (rail, points, flat, wet, urls, per km) on `tools/review/common.mjs`'s serveDist. Change: one `tools/review/probe.mjs` (`--from --to --at event|t|near --tier 0 --flags k=v --read rail,ground,stats,events,bytes --points lat,lon;...`), printing JSON. Saves a script and its debugging per question for every stream; costs a small tool to keep (data-cache or review-tools).

For the repository map (area-review): which checks cover a path (from each group's `Covers:` line, as a lookup), which golden views look at a place or a line, and which streams' code reads a given data file.

## Suggestions

- Mapterhorn is the find: LIDAR-grade ground for most of Europe from one open endpoint, the same heights as the built fine tiles. Worth adopting for tier 0 even if nothing else changes (artwork owns `src/render/tier0/`).
- Tier 0 fetches far more than the built tiles for the same view; narrowing the band it asks the map for, and one set of map tiles for water and the world, would cut it before anything else.
