# skeleton-europe

The planner, the timetable and the tier-0 skeleton: every station and passenger line of the countries built, by rule from OpenStreetMap (tools/build-network.mjs).

## Status

- The skeleton covers Great Britain, France, Belgium, the Netherlands, Luxembourg, Germany, Switzerland, Austria, Italy, Spain, Denmark, Portugal, Czechia, Poland, Sweden, Norway, Ireland, Finland, Slovakia, Hungary, Slovenia, Croatia, Greece, Romania, Bulgaria, Serbia, Estonia, Latvia and Lithuania: 30,960 stations, the index about 495 KB gzipped (the last ten from geo2day's extracts), each country's lines loaded only for a journey through it.
- Sleepers are their own trains (the Caledonian, Nightjets, EuroNights, the Intercités de nuit, the Nattåg): once a night, true times, leaving to arrive about 07:30, a short one spread to about seven hours (Prague to Vienna 23:22 to 06:41), never sold for a hop under two hours. Day trains are in by half past midnight.
- The planner counts a wait at a change between 23:00 and 06:00 twice, so a night in a berth beats one on a platform.
- Every country's trains in its national operator's colours by rule (src/data/countries/trains.json, the tokens' plain stand-ins).
- Timetabled tourist lines kept (the Flåm line, the Bernina Express); two-language station names shown in the signs' lead language (Bodø).
- Play lengths at true pace, morning: Manchester to Fürth 449 min, London to Zürich 223, Paris to Lisbon 777 (7 changes), Oslo to Bodø 775, Stockholm to Narvik 718, Dublin to Cork 81, Bratislava to Košice 242, Vienna to Budapest 119, Athens to Thessaloniki 123, Zagreb to Split 356.
- A world that fails to build is an error with the loading screen's way out, never silent, and every europe and chain journey checks it has one; the ground's far cover is a pool of 96 layers, not one per square.
- Every skeleton station has its platforms and buildings from OpenStreetMap where they're mapped (29,504 of 30,960 stations; tools/line/skeleton-platforms.mjs, a file a region fetched for the stations a journey calls at, 8.2 MB in all, 3.3 MB gzipped: DE 1.3 MB, FR 754 KB, IT 624 KB, GB 553 KB, PL 550 KB, CH 384 KB, CZ 318 KB, ES 261 KB, AT 243 KB and smaller), so calls name the real platform (Wien Meidling 5;6, Aveiro 2) and the side is the real one; the rule kit only where none is mapped beside the line ridden, and nothing invented beside mapped ones.
- A line built in another region's frame is measured in the route's (src/sim/skeleton.ts, reframe) and drawn by rule: Stockport to Paris and Manchester to Fürth ride end to end (the chain tests and check, the europe check).

## Next

- Frame seams, stage 2 with junctions: the sim side is in (routeFor `frames`, each rail leg's `frame`, `trip.seams`, `framesOf`); junctions' page swaps the world at each seam. Then seams in long tunnels (stage 4).

- The seams between frames, so a built region's tiles are seen on a journey from another. Asked of junctions (the world's owner), 6 December: a world that can be re-made in another frame mid-journey (createWorld for a route whose `origin`, `region` and `tileSets` are the leg's region's, the old one disposed) at a step change where nothing is in view to jump (a hidden walk at a station, or a tunnel), so the page can switch frames per leg. The sim side is mine: each rail leg would carry its region (`frame`) and be measured in it rather than re-measured (src/sim/skeleton.ts, reframe), and the trip would say where a seam falls.
- The station index is 495 KB gzipped and grows about 25 KB a thousand stations: beyond Europe it wants splitting by country for the picker (with the loading's owner).

## Found

- 884 stations map a station building (building=train_station) over their platforms, the station's footprint (Aveiro's 214 m): kept as a train shed only with a roof shape or 12 m of height, else left out. Some map a platform both as an area and its edges as lines (Acharnes), others in pieces that share a number (Tikkurila's 36 for six platforms).

- Finland has few route relations in OpenStreetMap (60): Helsinki to Rovaniemi has only the night train. Slovenia's main lines (to Maribor, Villach, Zagreb, Koper) have none at all, so only Ljubljana's local lines run. Bulgaria has 16 route relations (Sofia and Plovdiv unserved), Lithuania 29, Romania 91 (Bucharest to Cluj only overnight); Novi Sad's main station has none.
- Croatia's ICN is a tilting day train, not a night one: the ICN rule is France's only.

## Suggestions

- A pick-up-only and set-down-only flag for calls, for sleepers and international trains that don't carry local passengers.
