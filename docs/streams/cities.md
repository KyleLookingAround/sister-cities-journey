# Cities: built UK lines

## Now (6 December 2026): calling trains at their platforms

The job: every calling train stands beside its mapped platform (tools/line/stopping.mjs, test/calls.test.ts), the 36 corridors on its KNOWN list put right, and the cause fixed in the corridor-building tools.

- **Most of KNOWN was the check's frame, not the data.** A corridor's chainages are in its region's frame (src/sim/geo.ts toXZ: one east-west scale, the region origin's; src/sim/route.ts Track the same). The check laid each track out at the station's own latitude, so a corridor far from its region's origin came out a few per cent longer or shorter and its calls hundreds of metres to 2 km "off". Euston showed 1,952 m and is 8 m off in the game's frame; Settle–Carlisle's calls are 2 to 14 m. With the check at the region's scale (a two-line change to stopping.mjs, sent to slice-polish, whose tool it is), 14 of 483 calls stand more than 4 m off, against 134.
- **The real ones, written with stopping.mjs --write**: Atherstone (Stafford–Rugby), Sheffield (Hazel Grove–Sheffield), Birmingham New Street from Stafford: stopping paths beside their platforms. Left: Stone (Stoke–Rugeley, 8 m), New Street towards Stafford (5.5 m), where OSM's running lines gave the tool no way beside every calling platform. New Street now gets its platforms (2a, 2b, 3a, 3b) from the nearest-point rule below: Stafford to Birmingham rebuilt, off KNOWN (its stopping twin gone, the CrossCountry train through it now on its main path). Stone stays on KNOWN for the map: OSM draws the Colwich line's own pair of tracks on past the station, and both its platforms beside the Stafford line's pair (1.3 m and 1.0 m off), so a Stoke to Rugeley train runs by on a track with no platform; the remedy is OSM's layout, not a rule.
- **The cause in the builder** (tools/line/core.mjs, buildDirection): where a train reached a station on a platform road that doesn't go on to the next station's platforms (Leyland's fast-line platform 4, no crossover to Euxton Balshaw Lane's slow-line platforms), the leg fell back to the track near the next station (the fast line, no platform) before trying the station before's other platforms. The other platforms are now tried first, the nearby track only failing them: Crewe to Preston rebuilt with it, all 13 of its calls within 4 m (Euxton on platform 1).
- **Paris Gare du Nord (92 m) is not the condensed stretch** (condensing is the sim's, at run time; the check reads the corridor). Both Channel corridors were laid into the RER's underground platforms 41 to 44 (level -3): a station's platforms were those whose middle is within 260 m of its node, and Paris Nord's surface platforms (Voies 3 and 4 and on, 400 m long) have their middles further off. London to Paris only passed on a 3.5 m stub of 41;43. The rule now measures a platform's nearest point (stationsOf in tools/line/core.mjs), for every long terminus. The Channel line is rebuilt with it (its corridors and places, the tiles untouched): Paris Nord's calls stand on the surface platforms, 10 in and 5;6 out. The rebuild also found OSM's Southeastern trains on HS1 (St Pancras, Stratford International, Ebbsfleet, Ashford) and a TER from Paris by Lille to Calais-Fréthun. Southeastern's call at Stratford stands 5.7 m off, the line's one path being on the through tracks: London to Paris is on KNOWN for it until stopping.mjs can make a twin on a line of 494 km (it fetches every box at once and ran out of memory). On the way: a box the map API refuses for too many nodes is fetched as four quarters (tools/osm-fetch.mjs); the record named Paris Nord by a name no place had, so a rebuild found Cambrai; a searched-for station node is taken only if it is a station (Stratford's search found the bus stop outside).

## Lines built (29 November to 6 December 2026)

The backbone from Manchester; the London lines by Stoke and the Trent Valley; the North West (the airport, Preston, Blackpool, Crewe to Preston); the Manchester link through Piccadilly's platforms 13 and 14 (the owner's real trains); Brighton (region london); Edinburgh to Glasgow (region scotland); Dawlish (region south-west); Leeds to Bradford and Halifax; Settle to Carlisle; the West Highland Line to Fort William and Mallaig. Sizes and times in each batch's data/batches/<id>.built.json.

## Found

- The West Highland Line's tiles answer from the bucket under "world" (as its tiles.json names), sampled; its coast (and Fort William to Mallaig's) is passed to the junctions stream for the sea mask.

- The tile host answers 429 to a burst: the page now asks again (src/render/world.ts fetchText through retrying).
- A terminus where trains reverse (Bradford Interchange, Fort William) is two lines; the builder lays no path that reverses.
- The skeleton's version 3 index keeps stations in brief with their exact places per country; the builder reads both (withIds in tools/build-line.mjs).

## Suggestions

- The open country between towns is bare in the contact sheets (Dawlish, Settle–Carlisle): few trees, no hedges, for the canopy and junctions streams.
- A line that reverses at a terminus could run as one train (the builder joining two corridors back to back), so Leeds to Halifax and Glasgow to Mallaig needn't change.
