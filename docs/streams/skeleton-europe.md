# skeleton-europe

The planner, the timetable and the tier-0 skeleton: every station and passenger line of the countries built, by rule from OpenStreetMap (tools/build-network.mjs).

## Status

- The skeleton covers Great Britain, France, Belgium, the Netherlands, Luxembourg, Germany, Switzerland, Austria, Italy, Spain, Denmark, Portugal, Czechia, Poland, Sweden, Norway, Ireland, Finland, Slovakia, Hungary, Slovenia, Croatia, Greece, Romania, Bulgaria, Serbia, Estonia, Latvia, Lithuania, Ukraine, Montenegro, North Macedonia and Albania (the first of the wave filled by rule, 8 December), the index about 495 KB gzipped (the last ten from geo2day's extracts), each country's lines loaded only for a journey through it.
- Sleepers are their own trains (the Caledonian, Nightjets, EuroNights, the Intercités de nuit, the Nattåg): once a night, true times, leaving to arrive about 07:30, a short one spread to about seven hours (Prague to Vienna 23:22 to 06:41), never sold for a hop under two hours. Day trains are in by half past midnight.
- The planner counts a wait at a change between 23:00 and 06:00 twice, so a night in a berth beats one on a platform.
- Every country's trains in its national operator's colours by rule (src/data/countries/trains.json, the tokens' plain stand-ins).
- Timetabled tourist lines kept (the Flåm line, the Bernina Express); two-language station names shown in the signs' lead language (Bodø).
- Play lengths at true pace, morning: Manchester to Fürth 449 min, London to Zürich 223, Paris to Lisbon 777 (7 changes), Oslo to Bodø 775, Stockholm to Narvik 718, Dublin to Cork 81, Bratislava to Košice 242, Vienna to Budapest 119, Athens to Thessaloniki 123, Zagreb to Split 356.
- A world that fails to build is an error with the loading screen's way out, never silent, and every europe and chain journey checks it has one; the ground's far cover is a pool of 96 layers, not one per square.
- Every skeleton station has its platforms and buildings from OpenStreetMap where they're mapped (29,504 of 30,960 stations; tools/line/skeleton-platforms.mjs, a file a region fetched for the stations a journey calls at, 8.2 MB in all, 3.3 MB gzipped: DE 1.3 MB, FR 754 KB, IT 624 KB, GB 553 KB, PL 550 KB, CH 384 KB, CZ 318 KB, ES 261 KB, AT 243 KB and smaller), so calls name the real platform (Wien Meidling 5;6, Aveiro 2) and the side is the real one; the rule kit only where none is mapped beside the line ridden, and nothing invented beside mapped ones.
- A line built in another region's frame is measured in the route's (src/sim/skeleton.ts, reframe) and drawn by rule: Stockport to Paris and Manchester to Fürth ride end to end (the chain tests and check, the europe check).

## Plan: filling the map by rule (the owner, 7 December: "a quicker way to fill the map")

**The command.** `node tools/country.mjs <cc>` takes one country from its extract to skeleton data and a quality report, by the rules the 29 countries use, no hand work: (1) one osmium pass makes `rail.pbf` (route=train relations whole, stations, platforms, station buildings and roofs, the boundaries the region rule reads), and every layer cuts from it in seconds; (2) the country's stations, lines, timetable, platforms and operators into `src/data/network/skeleton/countries/<cc>/` (its own files, so countries build apart); (3) `tools/skeleton-merge.mjs` joins the countries' files into the index, the lines files and the region files the page reads now (ids made one, lines over a border joined, built lines winning), so a country lands or waits without touching the rest. The tool owns the rules (`RULES`, operator names, units by country, announcement templates); a country with no rule yet gets the neutral defaults and its report says which it fell back on.

**The report** (`build/countries/<cc>/report.json` and a line in the job summary), a pass or fail each: stations found against OSM's railway=station count; share of stations a line serves; lines with gaps crossed straight; share of stations with mapped platforms; operators resolved (none left to the fallback); every operator with a livery rule or the country's; an announcement template in the country's language; and three sample journeys between its largest towns (by OSM's place population) that plan, build a route and ride end to end in Node (src/sim/journey.ts to arrival, no NaN, every call at T >= 0). It passes when every check does; the thresholds are the 29 countries' worst today.

**The workflow** (`.github/workflows/countries.yml`, agreed with the pipeline owner): run by hand with a list of countries; a matrix job a country, the Geofabrik extract cached by its date (actions/cache), the report on the run's page and the country's files as an artifact; a last job merges the passing countries and commits to `stream/skeleton-world`, which lands as any stream does. A failed country waits; a session fixes its rule and runs it again. A big country runs by Geofabrik's sub-regions (the USA by its regions, India whole at 1.5 GB) to fit a runner's 7 GB of memory and 14 GB of disk.

**First wave**: Bosnia and Herzegovina, Montenegro, North Macedonia, Albania, Kosovo, Moldova, Ukraine, Turkey; then Japan, South Korea, Taiwan; the USA and Canada; Australia and New Zealand; India. Russia and Belarus left out. About 5 to 15 minutes a country (download, the one pass, the build), the matrix in parallel, so a wave in well under an hour.

**Size.** Today 47 MB for 30,935 stations (rail only): about 0.65 KB a station (index, lines, places, platforms) and 16 bytes a km of line body. The first wave adds about 27,000 stations, roughly 55 MB (India and Japan most of it), so about 110 MB in all; the rest of the world after about 180 MB, under the 500 MB mark, so no new host is needed yet. What does matter is the index loaded before a journey (495 KB gzipped now, 1.2 MB or more for the world): it splits by country for the picker before the second wave.

## Proposal: a journey that goes on (R14), first slice

Agreed with slice-polish before building (7 December). The slice a player can feel: **arrive, stay on the platform in first person, and be offered the next trains out of that place, any of which carries on from there, at the clock it is.** By rule for every place, built or skeleton. A simulator still: no score, no money, no story cards.

**What the player sees.** At the end of a journey the passenger steps off and stays on the platform, looking round as on any platform; the "Arrived" sheet becomes a small card on the platform (where, when, how it went) with the station's **next departures** (up to six, the next hour or so: time, where each goes, its platform where known) and two quieter choices, *Somewhere else* (the picker, from here) and *Ride again*. Tapping a departure starts a journey on that very train to its last stop (the picker can shorten it later), leaving at its own time: the clock carries on from the arrival, so a wait of eight minutes is eight minutes on the platform. Reopening the game later starts where the traveller was, at the clock they were at, with the picker one tap away.

**What the sim holds between journeys (mine).** A *traveller* record kept on the device beside the prefs, its own version (`TRAVELLER_VERSION = 1`), never in the journey save: `{ v, at: place id, clock: s after midnight on its day, date: YYYY-MM-DD, region }`, written when a journey arrives and read when the page opens with no journey asked in the address. The journey save (`JourneySave`) gains `clock?: number` (the start clock when it isn't the morning plus a time of day), so a carried-on journey resumes at its own time; `SAVE_VERSION` goes to 5. New in the sim, pure: `departuresFrom(net, place, clock, n, zone)` (the next departures calling at a place, from the timetable the planner already reads: run id, time, headsign, last stop, platform), and `plan(..., { first: runId })` so the way found rides that train first. `prepare`/`routeAt` take an exact start clock beside the time-of-day hours; a clock past midnight carries the date on.

**What slice-polish gives.** The passenger left on the platform after the train has gone (today the journey ends at the arrival sheet): the alighting walk ends standing on the platform, the departed train leaving, the station's life going on; the card's place in the HUD and its look (phone portrait first). The departure board at the arrival station (src/ui/board.ts) fed from `departuresFrom`. Nothing from junctions for this slice: a carried-on journey loads as a new page (as the picker does today, the same loading screen), so frames don't need to swap mid-journey; seams come into it at slice 3 (go to what you saw, across regions).

**Next slices.** 2: *Next train out* on the start screen too, and the traveller's home station (a free pick, one tap). 3: *Go to what you saw*: tap a landmark ("What's that?" labels), the planner takes you to its nearest station and the walk or tram; it needs the seams. 4: *What I've seen* in the journal (its owner).

**Checks.** A sim test (departures from a built and a skeleton place, the first ride is the train chosen, the clock carries over midnight); a browser check (ride Stockport to Piccadilly, take the first departure offered, the next journey starts at Piccadilly at a clock after the arrival, and reopening the page starts there).

## Next

0. Filling the map by rule (plan above): tools/country.mjs, the merge, the countries workflow with the pipeline owner, the first wave.
0b. A journey that goes on (R14), slice 2, once slice-polish's card is in.
1. Line ends with no mapped platform beside their last stretch: 342 of 16,390 line ends with mapped platforms have none within 15 m of their last 300 m of track (St Valentin 94 m, Summerau 106 m, Gmunden 42 m), OSM's relation stopping before the station's tracks. To look at one by one before a rule (not a platform rule: dropping platforms that crowd the simplified track lost real ones at Wien Hbf). Cork Kent, area-review's case, isn't one: its platform 4 is beside the train, a metre inside the gauge; how stations.ts draws that is slice-polish's (sent 7 December).
2. Frame seams, stage 2 with junctions: the sim side is in (routeFor `frames`, each rail leg's `frame`, `trip.seams`, `framesOf`); junctions' page swaps the world at each seam. Then seams in long tunnels (stage 4).
3. Skeleton calls that stand off their mapped platform, once slice-polish lifts the tier-0 skip in test/calls (a line on the through roads past the platforms shows up there).
4. The station index is 495 KB gzipped and grows about 25 KB a thousand stations: beyond Europe it wants splitting by country for the picker (with the loading's owner).

## Found

- The first wave's three that wait, by what OSM's route=train relations lack (left as they are: no hand-made routes, the coordinator, 8 December):
  - **Bosnia and Herzegovina**: its lines are two parts that no route joins, Banja Luka's (25 stations) and Doboj's (26), so Banja Luka to Doboj and on to Sarajevo don't plan, nor Banja Luka over the border to Novi Sad; and 10 per cent of its stations have mapped platforms.
  - **Moldova**: its route relations list few stops, so most stations are only passed (14 per cent called at, against 40 for the worst landed); Chișinău to Bălți, Bender and Ungheni ride, and to Bucharest.
  - **Turkey**: Istanbul's lines (Söğütlüçeşme, Pendik, Cankurtaran: 69 stations) and the Anatolian network (Ankara, Eskişehir, Konya: 173) are separate parts, with no relation for the high-speed line from Istanbul to Ankara joining them; and no train over the border to Bulgaria or Greece.

- A station building or roof over the tracks is a train shed by the built lines' rule (tools/line/sheds.mjs, shared): 945 across the skeleton (Aveiro's 214 m outline among them). Some map a platform both as an area and its edges as lines (Acharnes), others in pieces that share a number (Tikkurila's 36 for six platforms).

- Finland has few route relations in OpenStreetMap (60): Helsinki to Rovaniemi has only the night train. Slovenia's main lines (to Maribor, Villach, Zagreb, Koper) have none at all, so only Ljubljana's local lines run. Bulgaria has 16 route relations (Sofia and Plovdiv unserved), Lithuania 29, Romania 91 (Bucharest to Cluj only overnight); Novi Sad's main station has none.
- Croatia's ICN is a tilting day train, not a night one: the ICN rule is France's only.

## Suggestions

- A pick-up-only and set-down-only flag for calls, for sleepers and international trains that don't carry local passengers.

## Process

1. **Cut each country's extract once into a small rail file.** Today every new layer of the skeleton (stations, routes, boundaries, then platforms) is another `osmium tags-filter` over the whole extract (33 GB for 29 countries in data/raw/pbf): the platforms pass alone took about an hour, disk-bound, six countries at a time, and blocked browser checks meanwhile (tier0 timed out under the load). Proposal: tools/line/skeleton-osm.mjs makes one `rail.pbf` a country in one pass (everything within 1 km of a railway, with railway, public_transport, building, amenity and boundary tags, references kept), and every layer cuts from it in seconds. Saves about an hour a new layer and the machine for checks; costs one long first pass and about 1 to 2 GB of disk; a layer wanting something far from the railway (a whole city's buildings) still reads the extract.
2. **`node tools/green.mjs <sha> --wait` that waits for the verdict and the landing and prints the report's two lines.** Each stream writes its own polling loop round green.mjs and `git merge-base --is-ancestor` (mine six times this week), and gets it subtly wrong (grepping for a "Land" commit that a real merge doesn't have). One flag in the data-cache session's tool saves the loop and makes every report the same. Costs a few lines; risk none.
3. **One shared loader for the skeleton in Node.** test/chain.test.ts, build/play.ts and build/plat.ts each rebuild the skeleton network and a route's parts by hand, and drift from src/app/network.ts (the platforms files were missing from all three until I added them to one). Proposal (mine, next docs push): `test/skeleton-net.ts` with `skeletonNet(countries?)` and `routeOf(from, to, hours)` doing exactly what the page does, used by the tests and the scratch tools. Saves re-deriving it each session and catches a page/test mismatch.

From the repository map I'd want: for a generated file, which tool writes it from which inputs and how long it takes (so I know what to regenerate and whether I can); for a path, its owner and the check groups that cover it (tools/check-plan.mjs's answer, readable without running it).
