# Where the map data comes from

Everything drawn is built from open data by the tools in `tools/`, in each route's frame: metres east (x) and south (z) of the route's origin, on a flat projection about it (`src/sim/geo.ts`), with heights (y) in metres above Ordnance Datum. Nothing is moved or stretched round the line.

## Licences and attributions

These must stay with the data and on the page's credits:

- **OpenStreetMap**: buildings, their heights and roofs where mapped, ground cover, streets, hedges, track geometry. © OpenStreetMap contributors, available under the Open Database Licence (ODbL), <https://www.openstreetmap.org/copyright>.
- **NaPTAN** (the National Public Transport Access Nodes, Department for Transport): bus stops, their names, indicators and bearings. Open Government Licence v3.0.
- **Environment Agency LIDAR**: the Composite DTM (terrain), the Composite first-return and last-return DSM (building heights, trees and hedges), 1 m. Open Government Licence v3.0. "Contains Environment Agency information © Environment Agency and/or database right."

- **LGL Baden-Württemberg** (the Landesamt für Geoinformation und Landentwicklung's Open GeoData portal, <https://opengeodata.lgl-bw.de>), for the Heilbronn region: the DGM1 (terrain, 1 m), the nDOM1 (what stands on the ground, 1 m) and the LoD2 3D building models. Datenlizenz Deutschland – Namensnennung – Version 2.0 (<https://www.govdata.de/dl-de/by-2-0>, the licence text comes in every download). Credit: "Datenquelle: LGL, www.lgl-bw.de, dl-de/by-2-0", and the licence asks that changed data say so: our tiles are resampled and joined to OSM, so the credit adds "(geändert)".

Each world tile's header line names its sources, and the terrain's `base.json` carries its attribution in its `note`.

## Privacy: what leaves the device

Nothing, in Solo (the default). With others: the username and password at sign-up and sign-in, the player's presence on a shared departure (username, train, seat, a spot on the platform or in the train, a wave or set phrase) while they ride, and which departure, copy, train and seat they're on (and their party's own-clock token) (for "join a player", unless they choose No one), all to the game's Supabase backend. Saves and settings stay on the device. Sign-up keeps only a salted hash of the address, for a day, for its rate limit. Details: `docs/decisions/ADR-2026-11-28-shared-world-on-supabase.md`.

## Germany: the Heilbronn region

A route abroad names its `region` (`route.region`, here `heilbronn`); `createWorld` (`src/render/world.ts`) then streams that region's tiles from `src/data/regions/<region>/` (`terrain/base.json`, `terrain/fine/`, `world/`) instead of Stockport's, in the same formats, with the route's origin as the frame. A route with no `region` is unchanged. Only fetching and converting differ per country; the tools are adapters over the same pipeline:

- `tools/de-bw.mjs`: the LGL's portal (tile names, polite downloads into the git-ignored `data/raw/de-bw/`, ZIP, GeoTIFF and CityGML readers, UTM 32N).
- `tools/de-bw-terrain.mjs`: DGM1 (1 m laser terrain, heights above NHN) to the terrain tiles, as `tools/lidar-to-terrain.mjs` does for England. Long bridges are taken straight across.
- `tools/de-bw-world.mjs`: every OSM building, its walls and roof from LoD2 where one stands on it, buildings LoD2 has and OSM lacks, trees from the nDOM1 (surface model less terrain), OSM's ground cover, streets and hedges, into the world squares' format.
- `tools/de-heilbronn-route.mjs`: the route from OSM, as `tools/osm-to-route.mjs`. `node tools/osm-to-tracks.mjs --route heilbronn-approach --write` lays the Hauptbahnhof's and Neckarsulm's tracks by the same rules (`STATIONS_BY_ROUTE` has the station areas).
- Dev only: `tools/preview/heilbronn-shots.mjs` shoots Stockport and Heilbronn at matching moments. The page runs the route at `?route=heilbronn-approach` (the default is unchanged).

The verdict, with numbers, is in `docs/reviews/heilbronn-spike.md`. The page's credits carry the LGL credit when the route is run.

## The world and the terrain

### Terrain: `src/data/terrain/`

- `base.json` is bundled with the page: the ground every 128 m over the whole area (the line, 1.2 km beyond each end, and 3.5 km round that, for the horizon), every 32 m in 1 km blocks within 1.6 km of the line, and the rail's real level along each rail leg (`rail`: x and z in decimetres and the level in centimetres, every 10 m).
- `fine/<i>_<j>.txt`: the ground every 2 m over a 256 m square, for every square within 100 m of the line, fetched as the train comes near.
- `spans.json` is the tool's input: the long bridges, where the rail level is taken straight across because the terrain model has no bridges (Stockport Viaduct, and the arches into Piccadilly with its platforms' level from memory). Each says where its numbers came from.

The rail level along the line is the terrain model under the track with spikes (structures) and short dips (bridges over roads) taken out, straight through the leg's own tunnels and viaducts (its `features`), straight across the spans, and smoothed. `World.railLevel(x, z)` gives the level of the rail top at the nearest point of the line, however far off the point is.

The LIDAR's ground under the track is the ballast's or the railhead's top, so the page carves the railway's formation out of it (`Formation` in `src/render/terrain.ts`): within 6 m of every track of every run and of the other tracks beside them (the leg's `lines`), and inside every platform's outline, the ground is lowered to 0.6 m under the rail level, eased back to the survey by 11 m (3 m round a platform). It only ever lowers the ground.

Regenerate with `node tools/lidar-to-terrain.mjs [--route stockport-piccadilly]`. It fetches the terrain model from the Environment Agency's WCS into `data/raw/dtm/` (git-ignored; `--fresh` fetches again) at a polite rate, about 90 requests the first time, then works from the cache in under a minute. Run it again when a route's track changes.

### World: `src/data/world/`

`<i>_<j>.txt`, one per kilometre square of the frame (x from 1000 i, z from 1000 j): a JSON header (sources, counts, what's filled in), then the buildings (rectangles and outlines, walls' height, roof shape, wall and roof colours, flags saying what was guessed, each building's kind and the side its front door is on; raised parts with the height they start at and their roof's), the trees and clumps the LIDAR shows, OSM's mill and works chimneys, OSM's ground cover and streets, and hedges (format v2). The encoding is described at the top of `tools/osm-to-world.mjs` and read by `decodeWorld` in `src/render/world/tiles.ts`.

What's real and what's filled in:

- Outlines are OpenStreetMap's; where OSM has no building but the LIDAR shows a smooth raised roof, an outline is fitted from the LIDAR (flag 8).
- Wall heights: OSM's `height` or `building:levels` where mapped, else the LIDAR's surface less the ground over the footprint (flag 2), else two storeys (flag 1).
- Roofs: OSM's `roof:shape` and `roof:height` where mapped (a spire or a pyramid as a point), else pitched for houses and read from the LIDAR's flatness for the rest (flag 4); a row of three or more joined houses takes a pitched roof, a pair of semis a hipped one, unless OSM says otherwise.
- Buildings mapped in parts (Simple 3D Buildings: `building:part` with `height`, `min_height`, `roof:shape`) are drawn as their parts where the parts cover most of the outline: the CIS Tower's slab and service tower, Beetham Tower's cantilever, church towers and spires.
- Kinds (terrace, semi, detached house, flats, mill, shed, shop, offices, tower, church, station, public building, garage) come from OSM's `building`, `amenity`, `name` and `man_made` tags, the rows houses join into and their size; a house's back wing is split off its outline so it has its own lower roof; a row's front is the side a street runs along. Chimney stacks and pots, bay windows, doors and shopfronts are drawn by rule from the kind, not surveyed.
- Chimneys: OSM's `man_made=chimney`, at OSM's height or the LIDAR's highest return over it.
- Street lamps are placed by the page along OSM's streets near the line, every 34 m (OSM maps few lamps here): a stand-in for where they really are. Which windows are lit at night is a hash per window.
- Wall and roof colours are chosen per building from an area palette (red and dark brick, buff, render, stone, slate and tile in the suburbs; brick warehouses, concrete and glass in the city within 1.6 km of Piccadilly), not surveyed. Windows are drawn by the page from each building's kind, not surveyed.
- Trees are the LIDAR's crowns; which are conifers and how far each has turned for the season are the page's guess.

All 46 squares (the line from south of Stockport to Piccadilly, and the city squares `-7_-8`, `-7_-9`, `-6_-10` and `-5_-10` for the skyline: Three60, The Blade, the CIS Tower, One Angel Square) were generated here with `--all` on 28 November 2026, from OpenStreetMap as it stood that day. The tool started as The Commute's; here it keeps buildings tagged `building:part=no` (the CIS Tower's own outline, which The Commute's dropped) and draws buildings mapped in parts at their parts' heights.

`skip.json` lists buildings the page leaves out because the line draws them itself (the Stockport Pyramid), each by a point inside its footprint, since the tiles don't keep OSM's ids.

Regenerate or extend with `node tools/osm-to-world.mjs --corridor 900 [--route stockport-piccadilly]` (or `--square i_j`, `--place piccadilly --radius 1500`, `--all`). It fetches from OpenStreetMap's main API (quarter-square boxes, a second apart) and the Environment Agency's WCS into `data/raw/` (git-ignored). Overpass isn't needed.

### Looking at it

`tools/preview/world.html` is a dev-only page showing the world from a window seat at a point (`?s=<chainage>&side=left|right|ahead` or `?lat=&lon=&look=<degrees>`); `node tools/preview/world-shots.mjs [dir]` takes screenshots of a set of views through Vite's dev server.

## Route data

`src/data/routes/stockport-piccadilly.json` is written by `node tools/osm-to-route.mjs --write`, adapted from The Commute's `osm-to-network` and `osm-to-sections`. It fetches OpenStreetMap from the main API, in 360 m boxes along the line a second apart (`tools/osm-fetch.mjs`), into `data/raw/osm-route/` and `data/raw/osm-landmarks/`, which are git-ignored. From that it builds:

- **The track.** Each train's path is the shortest path through OSM's rail ways a train could run (never bending more than 60 degrees from one step to the next, so it can't run past a pair of switches and back through a crossover), keeping to its line's `railway:track_ref` (DS is the down slow, DF the down fast), through its Stockport platform's line to its Piccadilly platform's buffer stops. It is resampled every 20 m and starts 420 m south of the platform.
- **Speeds, wires and bridges.** Line speeds come from the ways' `maxspeed`, wires from `electrified`. Bridges under the line are runs of `bridge` ways, with what crosses beneath them; bridges over it are the bridged ways crossing it, grouped and named from OSM's `man_made=bridge` outlines. Tunnels, junctions (named nodes), depots, sidings and signals (`railway=signal`, which way each faces and where it's mounted) come from OSM too. The cable troughs, cabinets and lineside scrub that `src/render/lineside.ts` draws aren't in any map: they're stand-ins, placed by a fixed hash.
- **Stations.** Platforms come from `railway=platform`, structures from `building=roof`, `building=train_station` and footbridges. The walking paths between Stockport's platforms come from its footways, steps and subway.
- **Landmarks.** Each landmark is read from its OSM element (listed in the tool, with a note).
- **The rest.** Times, units, announcements, secrets and the earthworks OSM lacks are in the tool's constants, each with a note. The times are illustrative.
- **Secrets.** Each secret's position is an OpenStreetMap element, checked on 28 November 2026: platform 0 (way 155562377; its outline sits on the far side beyond platform 1, so an older note's "south end, for Buxton" was dropped), Edgeley Park (way 41405722; OSM maps no floodlight masts, and whether it shows from the platform isn't checked), the Unicorn Brewery (way 979542099; OSM maps no chimney there, the nearest, way 995944389, being 350 m away and not the brewery's), the Plaza, Hat Works, Merseyway and the Pyramid (the line's landmarks), Ardwick station, Piccadilly's platform 13 (way 187804328), and the Piccadilly station building for the worker bee, which isn't drawn yet. The stories are from memory, and each note says so. The ticket's fare is illustrative.

Rerun the tool when OSM or the services change. © OpenStreetMap contributors, ODbL.

## Tracks and walkable areas

`src/data/routes/stockport-piccadilly.tracks.json` is written by `node tools/osm-to-tracks.mjs --write`: every OSM `railway=rail` way within 60 m of any run's track, and every one within each station's area (`STATIONS`: a guide line or point and a reach): 520 m of Piccadilly (Ardwick Junction's crossovers to the buffers, the through platforms 13 and 14, the Mayfield side), and 110 m either side of Stockport's guide from beyond Edgeley Junctions No. 1 and 2 (the Buxton line and the Northenden branch leaving, about 1.1 km south) through the station, the carriage sidings and platform 0's road to the north end of the viaduct, at OSM's geometry (to 7 decimal places), cut where ways meet, with their `service`, `railway:track_ref`, `electrified`, `bridge`, `tunnel`, `layer` and `maxspeed`; and the nodes among them tagged `railway=switch` (with `railway:switch`), `railway=crossing` or `railway=buffer_stop`, plus untagged meetings of three or more pieces (noted as such). It reads the route's boxes (`data/raw/osm-route/`), five 420 m boxes round Piccadilly and boxes along Stockport's guide (`data/raw/osm-stations/`). OSM maps Stockport's platform 0 on a through road (ways 1105905734, 1105905745 and 314942970, the Up Main), not a bay: the data is followed.

`src/data/routes/stockport-piccadilly.walkable.json` is written by `node tools/osm-to-walkable.mjs --write` from the route and its connections (platform outlines, the concourse, the paths with their heights) and OSM's nodes in each station (`data/raw/osm-stations/`): toilets, `shop=ticket`, `entrance=*` at street level, lifts and the tram stop. A station with no concourse mapped (Stockport) walks by its own indoor, tunnel and level-tagged footways and steps instead, each node's height from its way's `level` (level 0 the subway and Station Road, 4.5 m under the platforms, from memory), a stair's end on a platform at platform level and a landing half way; its named shops and cafes on its areas (Starbucks and WHSmith on platforms 1 and 2, Gourmet by the main entrance); its exits named by the nearest street, or from memory (Station Road for the town centre and the Interchange, Edgeley, Grand Central); an island mapped as one platform (`1;2`) gets a place on each face. By rule and from memory: a short gateline 3 m in from each of Stockport's entrances, and its ticket office between the main entrance and its gates (not mapped in OSM). By rule, not mapped: the platform ends between Piccadilly's buffers and its gateline, and the gates across each way off the concourse floor that doesn't pass the gateline (that Piccadilly gates the way to 13 and 14 is from memory); each says so in its note.

Rerun both when OSM changes. © OpenStreetMap contributors, ODbL.

## Connections

`src/data/routes/stockport-piccadilly.connections.json` is written by `node tools/osm-to-connections.mjs --write` and merged into the route by `src/sim/connections.ts`. It fetches OpenStreetMap from the main API in boxes along the Castlefield corridor, round Piccadilly and from Stockport station to Mersey Square (`tools/osm-fetch.mjs`, into `data/raw/osm-conn/`), the streets along the A6 (`tools/osm-to-roads.mjs`, into `data/raw/osm-roads/`, the roads and their nodes only), and NaPTAN's Greater Manchester stops (area 180) from the DfT's NaPTAN API into `data/raw/naptan/180.csv`; all git-ignored. From that it builds:

- **The train on to Oxford Road.** Each run's track is the shortest path through OSM's rail ways from near Ardwick through Piccadilly's platform 13 or 14 to Deansgate, cut 780 m before the platform's middle and 380 m past Oxford Road's, every 20 m; line speeds from `maxspeed`, wires from `electrified`, the viaducts (runs of `bridge` ways) with the roads and canals under them, and the neighbouring tracks. Oxford Road's platforms and buildings from OSM; Piccadilly's 13 and 14 re-sided for this leg. The departures are illustrative (in the tool, with a note).
- **Piccadilly on foot.** The paths from each of platforms 1 to 12 to 13 and 14: the shortest way through OSM's footways, corridors, steps, travelators and escalators within 420 m (travelators counted quicker, one-way ones only their way), with heights above platform level from OSM's `level` tags (level 1 the platforms and concourse; level 2, the bridge to 13 and 14, taken as 5 m up, from memory). The concourse: the station building's outline (way 137862323), the shops and cafes OSM puts on level 1 by name, the travelators and escalators. Where the departure boards hang is from memory.
- **The 192.** Its road from Mersey Square stop AA to Piccadilly Gardens stop R (`tools/osm-to-roads.mjs`: the quickest way for a bus, main roads counted shorter, one-way streets kept the right way, bus gates open), every 15 m, with its limits, traffic signals and bridges; its stops are every active NaPTAN stop within 22 m of the road facing within 60 degrees of its way. That the 192 calls at these two ends, its frequency and its operator are from memory. The walk from Stockport station's Station Road stop to Mersey Square is the shortest way through OSM's footways and streets.
- **The replacement coach.** Its road between Stockport station's Station Road stop, the NaPTAN stop nearest Heaton Chapel and Levenshulme stations facing its way, and Piccadilly's Fairfield Street stop. The walks to and from it are out of sight, their minutes from memory.

No world tiles were added for these legs: the squares round Oxford Road (`-6_-8`) and along the A6 are already in the corridor's. Rerun the tool when OSM, the stops or the services change. © OpenStreetMap contributors, ODbL; NaPTAN, OGL.

## The other trains, the weather and the time of day

- **The other trains** (`src/data/traffic.json`, read by `src/sim/traffic.ts`). Their lanes are measured from the route file's own OpenStreetMap data: each lane's offset across the line from the default run's track, sampled from the neighbouring `lines` with that `railway:track_ref` (US, UF, DOX, UOX, the Piccadilly platform lines) and from the expresses' runs (DF), smoothed and eased across where the parts change (where the real railway has crossovers), never faster than a 1 in 8 crossover. The down trains' Piccadilly platforms (8, 9 and 10) are stand-in choices too. The timetable is from memory, not a published one: Avanti West Coast three an hour each way, CrossCountry two, Northern's stoppers two, TransPennine Express (Cleethorpes to Manchester Airport) and East Midlands Railway (Norwich to Liverpool) hourly through Piccadilly's platforms 13 and 14, a freight now and then (containers from Trafford Park, stone from the Peak District), and rarely Network Rail's New Measurement Train. Stockport's and Piccadilly's platforms for them are stand-in choices. The Class 185, 158, 195 and the HST power cars are drawn with the nearest shape the game has in their own livery; the Class 66 and its wagons from memory.
- **The weather** (`src/data/climate.json`, read by `src/sim/weather.ts`): the odds of each kind of day by month for Manchester, from memory of the Met Office's 1991 to 2020 averages (rain days, sunshine hours, highs and lows, frost and fog days); the split between overcast, drizzle and rain is a judgement. To check against the Met Office's station data.
- **The sun** is computed for the date, clock and place (`sunDirection` in `src/render/sky.ts`, the NOAA approximation). The time-of-day choices move the route's times by whole hours (`src/sim/timeofday.ts`).

## The other passengers

`src/data/crowd.json` sets who else travels: hourly demand profiles for weekdays, Saturdays and Sundays, a weight per station, how many board and how full the train already is, pairs, children, luggage odds and late-November dress. It's made up but meant to be plausible, from memory rather than counts (its `note` says so): the Office of Rail and Road's station usage estimates put Stockport far above Heaton Chapel and Levenshulme, but they aren't read here. Football fixtures (`matches`) are empty until a fixture list is read. Where people wait on a platform comes from the route's mapped canopies and shelters; the way in is a stand-in (under the biggest roof).
