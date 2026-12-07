# Cities: built UK lines

## Now (7 December 2026): Paddington to Bristol, and train sheds by rule

- **The Great Western main line, London Paddington to Bristol Temple Meads** (data/lines/paddington-bristol.json, region london): 16 stations, 2 corridors, 12 patterns from OSM's route relations (the IETs to Bristol and on, the Reading and Didcot stoppers, Bristol to Bath and on to Weymouth). Its stations were built with the nearest-point platform rule, and stopping.mjs finds all 23 calls within 4 m of their platforms. Its terrain waits on the EA's LIDAR service, which has answered 429 ("too many requests") to every request from this container since about 03:00 on 7 December, wherever the box; the tiles go to window-seat-tiles once it answers.
- **Train sheds by rule** (tools/line/core.mjs, stationsOf): a station's building or roof is a shed where at least 60 m of running track lies more than 3 m inside its outline (or, for a roof, it is round or over 15 m tall); src/render/stations.ts (slice-polish's) draws it as a glass arch, in spans of about 35 m when it's wide. London Paddington (way 947381552), Bristol Temple Meads (the curved roof), London St Pancras International (way 4256246, 30.5 m) and Paris Gare du Nord (its 249-point outline) all come out as sheds; nothing about a particular station. The rule is shared with the skeleton's 30,000 stations through tools/line/sheds.mjs (skeleton-europe's), which core.mjs will import once it lands. The world tiles still draw a train_station building as a block (tools/osm-to-world.mjs kindOf, junctions'), so St Pancras would stand solid under its own glass: the skip for a station's structures is asked of junctions.
- **A rebuild keeps what it used to lose** (tools/build-line.mjs): rebuilding London to Paris for its sheds renamed its region after St Pancras and dropped the stopping path that keeps Southeastern's call at Stratford on its platform. A region made before now keeps its name, and every build runs stopping.mjs --write over its own corridors, so its calls stand on their platforms whoever builds it next.

## Next

1. Paddington to Bristol's tiles once the EA answers (terrain, world, upload), golden views at Paddington, Sydney Gardens in Bath and Temple Meads, a What's new file, then push.
2. Import tools/line/sheds.mjs into core.mjs when it lands; rebuild the London to Paris tiles once junctions skips the shed outlines.
3. Stone (Stoke to Rugeley), the one corridor on KNOWN: an OSM layout question, not a rule.
4. Score the next batch by the hosted-build rule below and send it to the coordinator before it spends storage.

## Which lines get a hosted build, once the world is drawn on the device (7 December 2026)

New batches are paused (the coordinator, 7 December: the world built on the device, R13, comes first). When it lands, the device draws from open data the ground (Mapterhorn, LIDAR-grade in Britain, France, Germany, Switzerland, Spain, Portugal, Italy, Slovenia, the Low Countries and Scandinavia), a built line's fine terrain (stage C, 0.81 times the hosted bytes), viaducts and tunnels by the line's features, trees and hedges by rule, coast and water, and stations from the skeleton's platform data (sheds included). What it can't draw, by world-on-device's measure: mapped building heights (the EA's nDSM, LoD2), roof shapes, real trees and walls (LIDAR canopy, OSM barriers), sea walls and groynes, and fine ground where there's no national survey (Ireland, Greece, Croatia, Hungary, Serbia, Bulgaria: GLO-30 only).

So the rule for a hosted build, replacing value per MB alone (ROADMAP R7, now Later): a line earns its megabytes by what it adds over the device, scored per kilometre as the share of its corridor that is
- towns and cities whose skyline needs real heights and roofs (EA nDSM or LoD2 in England; mapped heights elsewhere): weight 3;
- coast with sea walls, groynes or harbour works beside the line (Dawlish, the Cumbrian Coast, the Conwy shore): weight 3;
- open country where real trees, hedges and walls are the view (LIDAR canopy, OSM barriers): weight 2;
- any line in a country without a national survey (GLO-30 only): weight 2 over its whole length;
- everything else (ground, bridges, tunnels, stations): 0, since the device already draws it.

Then value per MB within that. Landmarks stay hand work on the network's data at either tier, and a line built only for its timetable (its patterns and stations) needs no tiles at all: build it with --no-world --no-terrain, its scenery from the device. Nothing in a new batch spends storage before the coordinator has seen its list scored this way.

## Calling trains at their platforms (6 December 2026)

The job: every calling train stands beside its mapped platform (tools/line/stopping.mjs, test/calls.test.ts), the 36 corridors on its KNOWN list put right, and the cause fixed in the corridor-building tools.

- **Most of KNOWN was the check's frame, not the data.** A corridor's chainages are in its region's frame (src/sim/geo.ts toXZ: one east-west scale, the region origin's; src/sim/route.ts Track the same). The check laid each track out at the station's own latitude, so a corridor far from its region's origin came out a few per cent longer or shorter and its calls hundreds of metres to 2 km "off". Euston showed 1,952 m and is 8 m off in the game's frame; Settle–Carlisle's calls are 2 to 14 m. With the check at the region's scale (a two-line change to stopping.mjs, sent to slice-polish, whose tool it is), 14 of 483 calls stand more than 4 m off, against 134.
- **The real ones, written with stopping.mjs --write**: Atherstone (Stafford–Rugby), Sheffield (Hazel Grove–Sheffield), Birmingham New Street from Stafford: stopping paths beside their platforms. Left: Stone (Stoke–Rugeley, 8 m), New Street towards Stafford (5.5 m), where OSM's running lines gave the tool no way beside every calling platform. New Street now gets its platforms (2a, 2b, 3a, 3b) from the nearest-point rule below: Stafford to Birmingham rebuilt, off KNOWN (its stopping twin gone, the CrossCountry train through it now on its main path). Stone stays on KNOWN for the map: OSM draws the Colwich line's own pair of tracks on past the station, and both its platforms beside the Stafford line's pair (1.3 m and 1.0 m off), so a Stoke to Rugeley train runs by on a track with no platform; the remedy is OSM's layout, not a rule.
- **The cause in the builder** (tools/line/core.mjs, buildDirection): where a train reached a station on a platform road that doesn't go on to the next station's platforms (Leyland's fast-line platform 4, no crossover to Euxton Balshaw Lane's slow-line platforms), the leg fell back to the track near the next station (the fast line, no platform) before trying the station before's other platforms. The other platforms are now tried first, the nearby track only failing them: Crewe to Preston rebuilt with it, all 13 of its calls within 4 m (Euxton on platform 1).
- **Paris Gare du Nord (92 m) is not the condensed stretch** (condensing is the sim's, at run time; the check reads the corridor). Both Channel corridors were laid into the RER's underground platforms 41 to 44 (level -3): a station's platforms were those whose middle is within 260 m of its node, and Paris Nord's surface platforms (Voies 3 and 4 and on, 400 m long) have their middles further off. London to Paris only passed on a 3.5 m stub of 41;43. The rule now measures a platform's nearest point (stationsOf in tools/line/core.mjs), for every long terminus. The Channel line is rebuilt with it (its corridors and places, the tiles untouched): Paris Nord's calls stand on the surface platforms, 10 in and 5;6 out. The rebuild also found OSM's Southeastern trains on HS1 (St Pancras, Stratford International, Ebbsfleet, Ashford) and a TER from Paris by Lille to Calais-Fréthun. Southeastern's call at Stratford stood 5.7 m off, the line's one path being on the through tracks; once stopping.mjs could work a line of 494 km (slice-polish, c38234f) it wrote London to Paris a stopping path by Stratford's platforms, Southeastern's trains moved onto it, and the line is off KNOWN (0 of 6 calls off). Hazel Grove to Sheffield is off KNOWN too: Sheffield stood 4.9 m off platform 2a on its stopping path, and stopping.mjs --write rerouted that path's stretch by the platform (written as a twin of the twin, then put back under the name stopping, which the two Northern patterns already use). Stone is the one left. On the way: a box the map API refuses for too many nodes is fetched as four quarters (tools/osm-fetch.mjs); the record named Paris Nord by a name no place had, so a rebuild found Cambrai; a searched-for station node is taken only if it is a station (Stratford's search found the bus stop outside).

## Lines built (29 November to 6 December 2026)

The backbone from Manchester; the London lines by Stoke and the Trent Valley; the North West (the airport, Preston, Blackpool, Crewe to Preston); the Manchester link through Piccadilly's platforms 13 and 14 (the owner's real trains); Brighton (region london); Edinburgh to Glasgow (region scotland); Dawlish (region south-west); Leeds to Bradford and Halifax; Settle to Carlisle; the West Highland Line to Fort William and Mallaig. Sizes and times in each batch's data/batches/<id>.built.json.

## Found

- **British regions credited no terrain** (7 December 2026): a region's credits stand in for the page's own (src/main.ts), and London's, the South West's and Scotland's held only the canopy's, so their lines named neither the EA's LIDAR (England) nor Copernicus (Scotland), nor NaPTAN. Put right in network.json, and tools/build-line.mjs now gives a British region its terrain's credit by where its stations are, keeping what was added since.

- The West Highland Line's tiles answer from the bucket under "world" (as its tiles.json names), sampled; its coast (and Fort William to Mallaig's) is passed to the junctions stream for the sea mask.

- The tile host answers 429 to a burst: the page now asks again (src/render/world.ts fetchText through retrying).
- A terminus where trains reverse (Bradford Interchange, Fort William) is two lines; the builder lays no path that reverses.
- The skeleton's version 3 index keeps stations in brief with their exact places per country; the builder reads both (withIds in tools/build-line.mjs).

## Suggestions

- The open country between towns is bare in the contact sheets (Dawlish, Settle–Carlisle): few trees, no hedges, for the canopy and junctions streams.
- A line that reverses at a terminus could run as one train (the builder joining two corridors back to back), so Leeds to Halifax and Glasgow to Mallaig needn't change.

## Process

1. **A long build loses all its work to one refused request.** Today the Paddington to Bristol build ran five hours, fetched 534 LIDAR chunks' worth of boxes and its network, then died on two chunks the EA refused (tools/line/ea.mjs gives up after 12 429s), and the run threw away the terrain it had. Change: tools/line/terrain.mjs writes the tiles it has and lists the chunks it lacks, and a rerun asks only for those; build-line.mjs takes `--from terrain|world|upload` so a failed stage restarts alone. Saves hours of rebuild and the requests that get a container rate-limited. Cost: a small manifest of missing chunks; terrain.mjs and ea.mjs are junctions', so theirs to agree.
2. **A shared rate limit nobody can see.** The EA's gateway limits by address, and every stream's container may share one; when it says 429 for hours, no one knows whether it's them or another stream. Change: ea.mjs (and osm-fetch.mjs) log each 429 to the raw store (a one-line counter per hour per source), and tools/green.mjs or the digest shows it, so streams spread their big fetches. Saves the hours spent waiting blind. Cost: a few writes to the store per hour.
3. **Session hooks that ask for what the project notes forbid.** The session's stop hook asks to commit and push uncommitted build output mid-build, and to re-author commits as another name and address; both cost a turn each time and are refused by the project notes' authorship rule. Change: the hook skips while a build's process runs, and checks authorship against the project notes' author, not a fixed one. That's the environment's, so it's for the owner.

For the repository map: which tool writes a file (so a generated corridor or place is never edited by hand and lost on the next build), and which stream's rebuild rewrites it.
