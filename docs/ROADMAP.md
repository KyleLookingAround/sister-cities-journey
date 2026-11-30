# Roadmap

Where this is going, in the order it's likely to come. The owner decides what moves up.

## 1. The first slice (now)

Stockport to Manchester Piccadilly as a passenger, on the Northern stopper: board at Stockport platform 4, ride over the viaduct through Heaton Chapel and Levenshulme, past Ardwick, arrive at Piccadilly. A 3D world from the real data seen from a window seat, drag to look around, time control (true pace, faster, skip to the next thing worth seeing), synthesised sound and spoken announcements. Screenshots at phone and desktop sizes for the owner before going further.

## Built in the first two days (28–29 November 2026)

Five streams, all merged: the world's buildings by type and detail on phones; browser checks, performance budgets and a Check main workflow; other trains, visible weather and the time of day; the camera, album, guard, secrets and journal; and connections (walk legs, Piccadilly's concourse, on to Oxford Road, a missable connection), the 192 and rail replacement. The journey started on the platform; since 29 November it starts with a walk in through the station (docs/DESIGN.md, The walk in). Since then (29 November): the look and performance passes, the network and planner, the phone held sideways, the Heilbronn spike and the route builder (`docs/reviews/`).

Riding with others, the foundation: Solo by default, With others on shared departures every two minutes at true pace (Skip hops to an earlier departure), accounts by username and password, others drawn in the right car and seat, a wave and set phrases, full trains opening a second copy, join a player by name as a travelling party with an optional own clock (`docs/decisions/ADR-2026-11-28-shared-world-on-supabase.md`). Later: station channels so players on different departures meet on a platform, verified names in presence, and riding with others across the walks, connections, the 192 and the time of day (With others is the first train alone, in the morning, for now).

## 2. Make the slice feel real

- Photographs from your seat, kept in an album with the place and time (done: the camera, the album and the journal; next, the worker bee and other secrets drawn in the world, and a line of sight test for noticing).
- Check your ticket (done: the guard checks it on most journeys); a departure board on the platform with the real calling pattern.
- Other passengers on the platform and in the carriage, getting on and off (done: seeded trips by the hour, luggage, waiting, queueing, alighters first, seat choice, the rack, standing in the vestibule; next, the real football fixtures for match crowds, luggage stacks drawn by the doors, people moving through the station beyond the platform).
- Walking: down the platform, through the doors, to your seat, rather than a cut.
- Weather (rain on the window, low cloud) and the light through the day; a late train. Done in a first form: the weather from the seed and the climate (or chosen), rain on the window and round the camera, fog, wet platforms and puddles, the time of day chosen at the start, dusk and night with lamps and lit trains; the other trains on the line, passing, overtaking, standing at platforms and on the board. Street lamps and lit windows in buildings after dark are in. Still to come: rain kept out from under canopies and the train shed, leaves on the line, the real timetable for the other trains.
- The look, by rule (done in a first pass, `docs/reviews/look-2026-11-29.md`: one grade for every hour, a readable night, soft lamps, softened people and trees, MSAA on phones; next, from that review: rounded train bodies, better figures, ground-cover scatter far from the line, steadier wires, a smaller sun disc, the UI kept off the middle of the view).
- Better unit models: the real Northern stock on this line, inside and out.
- Recorded or better-voiced announcements (see the open questions).

## 3. Connections

Built (28 November 2026; docs/DESIGN.md, Connections):

- Walk legs in first person: across Piccadilly's concourse (OSM's footways, travelators and escalators, the bridge to 13 and 14), and in the street from Stockport station to Mersey Square.
- A second rail leg, platform 13 or 14 over the Castlefield corridor viaducts to Manchester Oxford Road, with departures every few minutes and a connection planned on Piccadilly's minimum connection time; a late first train can mean the next one, said on the HUD and shown on the boards.
- Piccadilly's concourse as a place: the station building's floor and glazed walls, the shops and cafes OSM names, the ticket barriers, the travelators, the departure boards, signs for 13 and 14.
- Every track drawn from OSM's own ways (29 November 2026; docs/DESIGN.md, Routes as data): Piccadilly's throat from Ardwick to the buffers with its switches, long timbers under the turnouts, buffer stops, and portals that span the real spread of the tracks. The train shed's four spans as segmental glass arches on lattice ribs and iron columns, the concourse front as a curtain wall, platform numbers under the shed.
- Where a passenger can walk in Piccadilly and Stockport, as data (`stockport-piccadilly.walkable.json`): areas with heights, the gatelines with their gates, and named places to walk to (every platform, the shops and cafes, toilets, tickets, exits, the Metrolink). Choosing one and walking there is still to build.

Still to do:

- The walk in through the station at the start (done 29 November 2026, branch `stream/walk-in`; docs/DESIGN.md, The walk in). Still to do on it: a short walk from OSM's entrances and footways for the stations with no walkable data yet (the route builder's lines start at the platform's end: tools/osm-to-walkable.mjs run for them), Heilbronn Hbf as a start (it has no departures yet), the way across a big floor following its shape rather than straight from join to join, people standing about on the concourse as well as walking, and the alteration announced while still on the way in.
- Choosing a place in a station and walking there (the walkable data is ready); Piccadilly's 13 and 14 stairs drawn as real stairs (Stockport's subway and stairs are drawn).
- Stockport's station building inside (the booking office, the gates, Gourmet) and the street-level hall; its gates are by rule and from memory until someone checks them.
- Piccadilly from photographs: the shed's real span widths and rib spacing (OSM's roofs and memory now), the undercroft's arches under the station, Mayfield's old station drawn as itself, check rails at the crossing noses.

- Platform alterations, late-running and cancellations of the connecting trains, shown on the boards and announced.
- Deansgate as a destination (the track runs on past Oxford Road; its station isn't drawn yet), and the train running on from Oxford Road rather than standing.
- An announcement on the concourse for the missed connection, and the platform staff's own words.
- The concourse from photographs: its real roof, the boards' real place and size (from memory now), the Metrolink below.
- The rail level along the Castlefield leg: the terrain's rail profile covers the first leg only, so the second rides at the nearest level of the first (Piccadilly's), about right on the viaducts; `tools/lidar-to-terrain.mjs` would add it.
- The view round Oxford Road: the world there is the corridor's existing squares and its 32 m terrain blocks.
- The stairs down from the bridge to 13 and 14: OSM maps them as a short way, so the walk drops its 5 m in about a metre; give the walk the stairs' real length (and draw them).
- The weather on walks and buses: rain and the night's lighting follow the train's frames only.
- The streets round the stops: the replacement coach's stop on Station Road stands on the terrain's grass (no pavement or kerb drawn yet), and the A6 is a plain road surface.

## 3b. Trams, not buses

The owner, 29 November 2026: trains and ferries are the core. Buses are parked: from a bus the world is close-up street level (shop fronts, kerbs, junctions, traffic), far costlier per kilometre than a railway corridor, and a believable road needs its own traffic simulation. The 192 built on 28 November stays in the code, not offered. Rail replacement stays in the seeded disruption as a short faded transfer (the walk to the stop, a moment on the coach, on to the next train), not a ride along the whole road. Long-distance coaches on motorways stay possible later if a route needs one (motorways are like rail corridors).

**Trams are the way to explore cities**: rail on fixed routes (OSM railway=tram, stops, overhead wires), so they fit the railway pipeline, and the street detail they need is only along a few city-centre corridors, built to a higher standard there:

- **Manchester Metrolink** from Piccadilly's undercroft stop through Piccadilly Gardens, Market Street and St Peter's Square: the first, joining the slice.
- **Twin towns and starts with trams**: Heilbronn's Stadtbahn (tram-trains running from the railway into the streets), Montpellier near Béziers, Cologne, Strasbourg, Lyon, Nantes, Kraków, Nottingham, Edinburgh, Sheffield.

## 4. Towards the twin towns, then onwards

*Superseded (29 November 2026): any journey, anywhere, with the twin towns only as places the network can reach; the routes below stay useful as cross-border corridors.*

The twin towns are the first goals; on arriving, the player sets the next: the other twin town or a couple of options in other countries (docs/DESIGN.md, Destinations). Less weight on the twin towns themselves; more on a network of good onward choices from each arrival.


The routes, as data, each leg built from map data for its own region:

- **Stockport to Heilbronn**: Stockport to London (West Coast Main Line), London St Pancras to Brussels or Paris (Eurostar, the Channel Tunnel), then on by ICE to Frankfurt or Mannheim, and a regional train to Heilbronn.
- **Stockport to Béziers**: Stockport to London, Eurostar to Paris, TGV to Montpellier or Béziers (the Canal du Midi's Fonserannes locks are in view near the line), arriving in Béziers.
- **By ferry** (the owner, 28 November 2026: ferries open up more ways to go). Each is a route option, the player choosing at the start or at a junction of options; sailings to be checked against the operators' current timetables when each is built:
  - **Harwich to Hook of Holland** (Stena Line, the Dutchflyer rail-and-sail): Stockport to London, the train to Harwich International, overnight or day sailing, then the train across the Netherlands and up the Rhine to Heilbronn.
  - **Hull to Rotterdam** (P&O, overnight): Stockport to Hull by TransPennine Express, the night on board, then by rail to Heilbronn.
  - **Newcastle to Amsterdam (IJmuiden)** (DFDS, overnight): also its own route (section 5).
  - **Dover to Calais or Dunkirk** (P&O, DFDS, Irish Ferries): on foot or by coach; then TER and TGV south to Béziers, or east to Heilbronn.
  - **Portsmouth to Caen, Le Havre or St Malo** (Brittany Ferries), and **Plymouth to Roscoff**: a western way to Béziers through France.
  - A ferry leg is its own kind in the route format (a sailing between ports along a real course, with the port, the walk on and the deck), like a rail leg.
- Long routes need regions (docs/DESIGN.md, The frame) and the long dull stretches need skip.

## 5. More routes

Newcastle to Amsterdam by ferry, Dover to Calais, and others as data: corridors, places and service patterns in the network, and their tiles, nothing in code.

## 6. More starts, across Europe

*Superseded in part (29 November 2026): any station is the aim, and the twin towns below are no longer offered as goals; the table stays as a spread of first cities to build.*

The owner, 28 November 2026: allow other starts, in any European country, each with its twin towns as the first goals and onward choices from there (docs/DESIGN.md, Destinations). Grown in steps:

1. **Now:** Stockport.
2. **A hand-picked set** of starts in different countries, each built with the route tool and checked by hand. The first pick (twinnings to be confirmed against Wikidata's "twinned administrative body" before each is built):

   | Start | Country | Twin towns (first goals) |
   | --- | --- | --- |
   | Stockport | England | Béziers, Heilbronn |
   | Liverpool | England | Cologne |
   | Leeds | England | Lille, Dortmund |
   | Newcastle | England | Nancy, Groningen, Gelsenkirchen |
   | York | England | Dijon, Münster |
   | Bristol | England | Bordeaux, Hannover, Porto |
   | Cardiff | Wales | Nantes, Stuttgart |
   | Edinburgh | Scotland | Munich, Florence, Kraków |
   | Lyon | France | Birmingham, Frankfurt, Milan |
   | Strasbourg | France | Stuttgart, Leicester |
   | Cologne | Germany | Liverpool, Lille, Barcelona, Turin |
   | Munich | Germany | Edinburgh, Verona |
   | Groningen | Netherlands | Newcastle |
   | Kraków | Poland | Edinburgh, Nuremberg |
   | Aarhus | Denmark | Bergen, Gothenburg, Turku |
   | Barcelona | Spain | Cologne |

   Chosen for spread across countries, strong rail links to their twins, and journeys worth riding (the Channel Tunnel, the Rhine, the Alps, the North Sea by ferry, the Baltic bridges).
3. **Any station** later: stations from NaPTAN in Great Britain and OpenStreetMap elsewhere. Needs the route builder to run end to end without hands, and the tiles hosted outside GitHub Pages (a whole country's world is far beyond its size limit); stations not yet built by hand get a simpler world from the same data.

### Data across Europe

OpenStreetMap everywhere. Elevation and building heights by country (to confirm licence and access before each is used, as for England's LIDAR): France IGN RGE ALTI and LIDAR HD; Germany each Land's DGM1 and LoD2 (Baden-Württemberg, Bavaria, North Rhine-Westphalia, Hesse and others open); Netherlands AHN (CC0) and 3D BAG; Belgium's Flemish and Walloon LIDAR; Denmark's national elevation model (open); Spain IGN PNOA LIDAR (CC BY); Poland GUGiK's LIDAR (open); Switzerland swisstopo (open); Austria's Länder; Italy regional where open; Copernicus DEM GLO-30 as the fallback anywhere.

## Elevation outside England

The Environment Agency's LIDAR covers England only. What stands in elsewhere (to confirm before each region is built):

- **Wales and Scotland** (if a route crosses them): Natural Resources Wales LIDAR (OGL) and the Scottish Remote Sensing Portal's LIDAR (OGL) where they cover the line; otherwise Ordnance Survey Terrain 50 (OGL).
- **France**: IGN's RGE ALTI (1 m, from LIDAR where surveyed, Licence Ouverte / Etalab) for the terrain, and LIDAR HD (IGN's national programme, being published region by region) for building heights where it's out; otherwise BD TOPO's building heights.
- **Germany**: each Land publishes its own: Baden-Württemberg (Heilbronn) has the DGM1 terrain and LoD2 buildings from LGL BW under open data licences (Datenlizenz Deutschland); Hesse and Rhineland-Palatinate likewise for the ICE route. Copernicus GLO-30 as a fallback.
- **Netherlands**: AHN (Actueel Hoogtebestand Nederland, 0.5 m LIDAR, CC0) and 3D BAG for building heights (CC BY).
- **The Channel and the sea**: a flat sea; EMODnet bathymetry if the ferry's wake ever needs it.
- **Anywhere uncovered**: Copernicus DEM GLO-30 (30 m, free with attribution) for terrain, and OSM's `height` and `building:levels` for buildings, else two storeys.

Each source's licence and attribution goes in `docs/DATA.md` and the page's credits when it's first used.

## The north star: anywhere to anywhere (the owner, 29 November 2026)

Eventually any place to any place. The network grows until every station, port and tram stop is in it; the planner joins them with the ways people really travel: trains, ferries and trams ridden in full, and where there's no rail, the gaps bridged honestly as short faded transfers (a walk, a coach, a local bus, a taxi to the station), in the way rail replacement works today, so any two points connect without building every road in detail. Long journeys condense their dull stretches (docs/DESIGN.md, Shorter journeys). Each step toward it is more of the network built by the route builder, not a new kind of game.

## Places that feel alive (the owner, 29 November 2026)

Everywhere the train passes should feel lived in, by rule from the data, the time and the weather:

- **Streets with life**: cars, vans and buses moving on the mapped roads beside the line (cheap, instanced, along OSM's roads; denser at rush hour), level crossings with barriers coming down, traffic waiting at them.
- **People out and about**: pedestrians on pavements and in parks, dog walkers, cyclists on paths, people at bus stops, queues outside chippies on a Friday night, joggers by the river; fewer at night and in the rain, more at lunchtime in town centres.
- **Things happening**: football on pitches at weekends, floodlights on at night matches, washing on lines, smoke from chimneys in winter, gardeners on allotments, boats on canals and rivers, ducks and swans, birds lifting off as the train passes, building sites with cranes swinging.
- **Lights and windows**: windows lit and curtains drawn by time of day, shop fronts open and shutters down, Christmas lights in December, street lamps coming on at dusk.
- **Station life**: cleaners, staff in hi-vis, announcements, a coffee kiosk with a queue, pigeons, a busker at the big stations.
- **Within the budgets** (the owner: they mustn't hurt performance): everything here is instanced (one draw per kind of thing, not per thing), appears only within a few hundred metres of the camera and is dropped beyond, uses simple shapes and cheap vertex-shader motion rather than per-object updates, is updated at a low rate or by time maths with no per-frame allocations, and thins out on Low quality and when the frame rate drops (an adaptive density that backs off on slow phones). The perf check (`node tools/check.mjs perf`) gains moments for busy streets and stations so the budgets hold.
- **Driven by packs and calendars**: what happens where comes from the place's tags (packs and tags) and the date (calendars: match days, markets, festivals), so it scales everywhere without hand placing.

## Next, in order (the owner, 29 November 2026)

1. **Local culture packs** (docs/decisions/ADR-2026-11-29-packs-and-tags.md): country, regional and local packs with tagged items, placed by rule. First slice done (docs/DESIGN.md, Local culture): the system, the map's spots, decals on walls, bridges, buildings, platforms and subways, newspapers, overheard snippets, match-day colours, rich packs round Stockport and Manchester and broad ones for Germany, Heilbronn and France. Still to do: the sound hooks played (chimes, sirens, bells), the building generator's styles as pack items, the dress shares from packs, local packs for Béziers (the Occitanie and Hauts-de-France regional packs, the Franconian local packs and Switzerland's and Austria's are in, 29 November), Ardwick and Oxford Road's own, and a language setting reading the glosses.
2. **Cities**: more cities in the network, built by the route builder. Started 29 November 2026 with the backbone from Manchester (docs/reviews/cities-2026-11-29.md): the West Coast Main Line by Crewe, Stafford and Birmingham to London Euston, Manchester to Liverpool Lime Street, Leeds and York, the Hope Valley to Sheffield, and St Pancras (the Channel line's, joined to Euston by a walk), all in Greater Manchester's frame until the seams between regions are built.
3. **A connection across countries from the UK**: a real cross-border journey, e.g. Manchester to London and on through the Channel Tunnel to Paris or Brussels (or a ferry crossing), proving the network, regions and condensed long stretches end to end. **Begun (29 November 2026):** London St Pancras to Paris Gare du Nord both ways, built by the route builder from OpenStreetMap's Eurostar relations (HS1, the Channel Tunnel, LGV Nord, through Lille-Europe), condensed by rule (`src/sim/condense.ts`: seams in the dark of long tunnels, dull stretches hurried; about 50 minutes at true pace), the border by rule (the welcome from the country packs, signs by country), a generic high-speed train, tunnels drawn by rule. Still to do: Brussels-Midi off the same corridor at Lille (a branch of a corridor, or through trains across two), joining it to the West Coast line at Euston (the walk to St Pancras), time zones (the clock and the boards in local time), the frame across hundreds of kilometres (one region's origin in Picardy, halfway between, for now, `docs/DESIGN.md`, The frame). The world along the open line is built from bulk OpenStreetMap extracts (osmium, the owner's decision of 29 November 2026): all 1,360 squares within 900 m of what the train shows.

Done from this list: **Fürth and Nuremberg** (the owner, 29 November 2026; done the same day, branch `stream/fuerth`): the Rangaubahn from Cadolzburg through Egersdorf, Weiherhof, Zirndorf Kneippallee, Zirndorf, Fürth Alte Veste, Fürth-Dambach and Fürth Westvorstadt to Fürth Hbf and on to Nürnberg Hbf, as one corridor each way (OSM's RB 11 relations run both to Fürth Hbf and through to Nürnberg Hbf, and the owner remembers changing at Fürth, so most trains end at Fürth Hbf and only a few (11:00 and 12:00) run through; the trunk from Fürth to Nuremberg is a second line beside it, the S-Bahn and regional trains, and the planner offers the change), built by the route builder (docs/DATA.md). Every station is a place you can start from or go to. From the data: the Rangaubahn is `electrified=no` for most of its length (the first stretch out of Fürth is wired) and Fürth to Nuremberg is wired, so by the builder's rule (a line under 90 per cent wired gets a diesel unit that runs the whole way) the train is a diesel railcar, as RB 11 is in OSM (DB Regio). Terrain from Bavaria's open DGM1 and buildings' heights and roofs from its LoD2 (CC BY 4.0, checked at source; credits on the page and in docs/DATA.md), tier 3; tiles in the Supabase bucket. A German regional diesel unit, electric unit and ICE as data in `src/sim/units.ts` (DB Regio colours), and a Franconian regional pack with local packs for Nuremberg and for Fürth, Zirndorf and Cadolzburg. Still to do from there: Nuremberg to the rest of the German network (Munich, Frankfurt, Würzburg) as the cities work reaches Germany, the S-Bahn lines and the U-Bahn as a tram-like city link (Fürth Hbf's U1 stop is in OSM), real German station signs and boards (the view draws the British ones), the Franconian packs' sound hooks, and a check of the Rangaubahn's real timetable (the times are made up).

Suggested from the ideas (the owner decides; `docs/IDEAS.md`), each a rule that helps every line the builder makes:

- *Suggested:* **trees for tier 1 from the global canopy height map**, the biggest gap in the route builder review.
- *Suggested:* **the train by rule** (a generic unit and livery per country and kind of service from electrification and line speed), so new lines abroad stop showing British trains. *(In: the diesel rule, German units, double-deck units, and the generic high-speed train for any fast service on a high-speed line.)*
- *Suggested:* **boards and liveries by country** from the country pack: station signs now come by country (`src/data/countries/signs.json`: Britain's, SNCF's, SNCB's, DB's, Switzerland's), departure boards and liveries not yet.
- *Suggested:* **metros as cheap city links** (an underground line needs almost no world tiles), starting with Fürth's U1 into Nuremberg, which item 2 (cities) could use everywhere.
- *Suggested:* **build order by value**: rank unbuilt lines by places gained per MB, so the cities work and the route builder's batches add the most journeys first.
- *Suggested:* **every region's own weather** from open climate averages: each new region (the Alps, the Languedoc, Franconia) still draws Manchester's November odds.
- *Suggested:* **the area review as a sweep** on every newly built line, so the faults round 1 found by eye (British trains abroad, blank end windows, the wrong palette) are caught by the tools as the network grows.
- *Suggested:* **scenery scored by rule**, which item 3's condensed long stretches need anyway, and which also feeds Skip and "Most scenic".

Twin-town suggestions are dropped (the owner, 29 November 2026); the twin towns stay only as places the network can reach.

## All the cities (the owner, 29 November 2026)

Every city and town with a railway station as a place you can start from or travel to, built by the route builder in tiers (docs/decisions/ADR-2026-11-29-any-journey-anywhere.md), country by country: the UK first, then Europe, then the world. Cities get their landmarks, local packs and hand-checked stations as people ask for them.

## Skeleton lines upgraded, in order of value (30 November 2026)

Skeleton lines (tier 0) are raised to built detail (tier 1) by the route builder in batches (`data/batches/`), the busiest and most valuable first, within the 1 GB of hosted storage (the backbone's detail is about 0.1 MB a kilometre, 0.06 to 0.07 in open country: about 6% of the plan for every 550 km). The world is cut from bulk OpenStreetMap extracts (`"extracts"` in a batch, `tools/osm-extract.mjs`).

1. **The faster ways to London** (batch `london-lines`, done 30 November 2026: 167 km, 16 stations, 13.3 MB at 0.080 MB/km, 37 minutes to build with the world from the extracts; Stockport to Euston 124 minutes direct on the Avanti via Stoke): Cheadle Hulme by Macclesfield to Stoke-on-Trent, Stoke by Stone to Rugeley Trent Valley, and the Trent Valley from Rugby by Nuneaton, Tamworth and Lichfield to Stafford: the Avanti via Stoke runs on built lines from Stockport to Euston, and the built-wins rule stops hiding it.
2. **Then by value per megabyte**, ranked from the skeleton's own data: the trains an hour that call at two or more of a line's stations, the people of the towns it serves (each capped at a million, so London's termini don't swamp it), a bonus for the great routes, over its estimated size (km × 0.1 MB, less across open country). Lines that join the built network come first within a near score, since each opens more journeys:

| Rank | Line | New km | Est. MB | Trains an hour | Towns served (M people) | Great route | Score |
| ---: | --- | ---: | ---: | ---: | ---: | :---: | ---: |
| 1 | Manchester Airport (from Piccadilly) | 17 | 1.7 | 21 | – | | 6.4 |
| 2 | Manchester to Preston (by Bolton), then Blackpool | 81 | 8.1 | 53 | 0.8 | | 4.3 |
| 3 | WCML Crewe to Preston (by Warrington and Wigan) | 86 | 8.6 | 40 | 0.5 | | 2.9 |
| 4 | Brighton Main Line (Victoria, Gatwick, Brighton) | 86 | 8.6 | 146 | 0.7 | | 9.3 |
| 5 | Edinburgh to Glasgow (by Falkirk High) | 79 | 7.9 | 64 | 1.6 | | 6.1 |
| 6 | Exeter to Plymouth by the Dawlish sea wall | 83 | 7.5 | 12 | 0.4 | yes | 6.7 |
| 7 | Leeds to Bradford and Halifax | 27 | 2.7 | 4 | 1.1 | | 4.8 |
| 8 | Settle to Carlisle (from Leeds, by Skipton) | 185 | 12.9 | 12 | 0.8 | yes | 4.2 |
| 9 | The West Highland Line (Glasgow to Fort William and Mallaig) | 233 | 14 | 20 | 0.6 | yes | 4.0 |
| 10 | GWML London Paddington to Bristol | 203 | 20 | 87 | 1.4 | | 2.8 |
| 11 | WCML Preston to Carlisle and Glasgow | 303 | 24 | 51 | 0.9 | | 2.3 |
| 12 | Birmingham to Bristol (by Cheltenham) | 143 | 13 | 21 | 1.6 | | 2.1 |
| 13 | Swindon to Cardiff (by the Severn Tunnel) | 116 | 12 | 32 | 0.7 | | 2.0 |
| 14 | ECML York to Newcastle and Edinburgh | 334 | 33 | 58 | 1.0 | | 1.8 |
| 15 | ECML London King's Cross to York | 321 | 32 | 78 | 1.6 | | 1.7 |
| 16 | Midland Main Line, St Pancras to Sheffield | 266 | 27 | 58 | 1.6 | | 1.7 |

About 240 MB for all sixteen with the backbone's 58: well within the plan. The Brighton line, Edinburgh to Glasgow, Dawlish and the West Highland are far from Greater Manchester's frame, so each is its own region (its own origin) until the seams between frames join them (docs/DESIGN.md, The frame). The ranking is a guide: the owner's asks come first.

## Double-deck trains and great routes (the owner, 29 November 2026)

- **Sit upstairs**: double-deck units (TGV Duplex and Ouigo, SNCF's TER 2N, DB's Dosto regional coaches, the Swiss IC2000 and KISS, the Dutch VIRM and DDZ) as unit kinds with two decks, stairs at the vestibules and an upper-deck view; the seat choice offers "upstairs" when the train has one. The unit registry says which trains are double-deck. First slice done (29 November 2026; docs/DESIGN.md, Double-deck trains): `decks` in the units registry and by name, the spec built for the deck ridden, the stair walk, the taller body outside, Upstairs and Downstairs in the seat's choices, the TGVs over Béziers and Agde as Duplexes. Still to do: each family drawn as itself (a Duplex's power cars, a KISS's low entrance), the other passengers on both decks and climbing the stairs, and the route builder giving double-deck units by country and service (`decks` written into the registry).
- **Spectacular real routes**, each a suggested journey built by the route builder and then given local packs and hand-checked landmarks:
  - **Switzerland**: the Glacier Express (Zermatt to St Moritz, the Oberalp Pass, the Landwasser Viaduct), the Bernina Express (Chur to Tirano, the Brusio spiral viaduct, glaciers), the Gotthard (the old line's spiral tunnels round Wassen, beside the base tunnel), the GoldenPass (Montreux to Interlaken), the Centovalli.
  - **Austria and Italy**: the Semmering Railway (UNESCO, viaducts and galleries), the Brenner, the Arlberg, the Mittenwaldbahn.
  - **Norway**: the Bergen Line (over the Hardangervidda plateau) and the Flåm Railway; the Rauma Line.
  - **Scotland and England**: the West Highland Line (Glenfinnan Viaduct, Rannoch Moor, to Mallaig), the Settle–Carlisle (Ribblehead Viaduct), the Kyle of Lochalsh line, the Far North Line, the Cambrian Coast, the Dawlish sea wall, the Conwy Valley.
  - **France and Spain**: the Ligne de Cerdagne (the Yellow Train, high Pyrenees), the Train des Pignes, the Cévennes line (Clermont to Nîmes, the Chamborigaud viaduct), the Mont-Blanc Express; Spain's Transcantábrico.
  - **Further**: Japan's Shinkansen with Mount Fuji, India's Darjeeling Himalayan, the Rocky Mountaineer, Peru's Machu Picchu line, the Trans-Siberian in stages.
- **The first showcase, done (29 November 2026)**: Thusis to St. Moritz over the Albula line (docs/DESIGN.md, The mountain showcase), built by the route builder as a tier-1 line with Swiss and Graubünden culture packs (and Austria's, broad, for the Semmering to come). Still to do for it: the view drawing metre-gauge track and the RhB's own trains (it draws standard gauge and a red metre-gauge stand-in unit), swissALTI3D terrain (tier 2), the far mountains beyond the terrain's 3.5 km horizon, snow by altitude and the Alps' own climate (the weather is still Manchester's odds), and on to Chur and over the Bernina.
- **What mountains need**: steep gradients, rack sections, spirals, tunnels and galleries, snow by altitude and season, long views across valleys (far terrain and skylines matter more), and the global elevation model where better national data isn't open (Switzerland's swisstopo is open; Norway's Kartverket and Austria's Länder have open elevation).

## Coverage page (the owner, 29 November 2026)

Built: `coverage.html`, a map and cards of how much each country and region has for map, culture, network and trains, from the data at each build (docs/DESIGN.md, Coverage). Left: read the hosted tiles' notes for real building numbers outside Britain and Germany; local outlines or a basemap when zoomed to a region; score the sound and secrets more finely; cross-region links (a journey that spans regions) once they exist; targets in the rubric to be tuned by the owner.

## The big change (29 November 2026)

**Any journey, anywhere** (docs/decisions/ADR-2026-11-29-any-journey-anywhere.md): the player picks any start and destination; the game covers as much of the UK, Europe and the world as the data allows, generated by rule in tiers. Next in order: the network refactor (shared corridors and stations, registries, timetables by pattern), an automatic route builder that runs end to end, a journey planner over the network, tile hosting beyond GitHub Pages, and shorter journeys for long trips.

Done (29 November 2026; docs/decisions/ADR-2026-11-29-network-as-data.md): the network (regions, places, corridors with their paths, junctions, operators, units, service patterns, links in `src/data/network/`), the timetable generated from patterns, a first planner (Dijkstra on time over the departures, the fastest way and the fewest changes), and From and To on the start screen, each journey's data loaded only when it's chosen. Still to do on it:

- **The skeleton** (done 29 November 2026, branch `stream/skeleton`; docs/decisions/ADR-2026-11-29-tiers.md): every Great Britain national-network station and passenger line at tier 0 from OpenStreetMap by one run of `tools/build-network.mjs` (docs/DATA.md), the planner routing across them with changes where lines share a station (Stockport to Edinburgh, Liverpool to Norwich), flat ground until the tier-0 scenery lands. Still to do on it: other countries (a station rule and a region rule each), the seams for long journeys (today one frame, the start's), platforms and the side the doors open, and raising the busiest lines to tier 1 with the route builder (build order by value).
- **Corridors that join part-way** (done 29 November 2026): a train runs on from one corridor to the next, one leg with chainage carried through the junction (The Commute's model); the through trains come from OSM's route relations (`tools/line/through.mjs`).
- **Journeys across regions**: the seams between frames (docs/DESIGN.md, The frame).
- **The automatic route builder** (`tools/build-line.mjs`, docs/DATA.md; done 29 November 2026 for a line at a time: Stockport to Hazel Grove and Béziers to Agde built with it, tiles hosted in Supabase Storage). Batches by region and trains that run on beyond their first corridor are done (29 November 2026: the backbone from Manchester, docs/reviews/cities-2026-11-29.md). Still to do on it: liveries and station signs for other countries, trams and ferries, the hand-built routes moved over to it.
- **Walks between places in the planner** (a street walk from one station to another, a tram), and ferries.
- **Liveries and voices as data**: they still live with the view (`src/render/traffic.ts`, `src/render/sound.ts`); the operators registry names a livery for each. The chimes, siren styles and birds have moved to sound packs (`src/data/soundscape.json`).
- **The traffic as patterns too**: the other trains (`src/data/traffic.json`) are still the Stockport corridor's own file and timetable, not drawn from the network's patterns.
- **Region tiles loaded lazily**: a region's terrain base is still in the main script (`src/render/world.ts`).

## The owner's answers (28 November 2026)

- **Name:** Window Seat, for now (the owner, 29 November 2026: pick a better name, it can change later). The repository stays sister-cities-journey; save keys keep their old prefix.
- **Tile hosting:** Supabase Storage, which the game already uses (a public bucket for map tiles in the same project); move to a larger plan or a CDN if coverage outgrows its limits.

- **Trains, units and seats: all of them.** The player chooses which train to take (the Northern stopper calling at Heaton Chapel and Levenshulme, or an Avanti West Coast Pendolino or CrossCountry Voyager non-stop to Piccadilly), each unit drawn as itself inside and out, and which seat (window or aisle, side, facing or backing, a table bay). A rail leg offers several services.
- **Timetable:** made up but realistic is fine, everywhere; no real timetables (the owner, 28 November 2026: don't worry about them), so no timetable feeds or registrations are needed. Don't make the player wait long: the first train is due within a few minutes, and the wait can be skipped.
- **Announcements:** real recordings if they can be found under a licence we can use; otherwise synthesised speech with the best-fitting voice. The real on-board and station voices (Northern's recorded announcer, the "Anne" station voice) are the operators' and their suppliers' recordings, with no open licence found (28 November 2026), so the slice uses the device's own voice: a British female voice where the device has one, a little slower, with the chime before. A route's announcement can name an audio clip, so licensed or commissioned recordings can replace a line without code.
- **Stations, transfers and platform changes** are wanted. The slice tries an occasional platform alteration at Stockport (announced, shown on the board, a walk through the subway to the new platform); changing trains with a connection that can be missed comes with section 3.
- **Multiplayer:** a shared world on Supabase (in the house-reno project), accounts of a username and password with no email or recovery; the game starts in single player with no account, and riding with others is an opt-in choice (the owner, 28 November 2026). Once its foundation is in, the work focuses on single player.
- **Buses parked, trams for cities:** trains and ferries are the core; buses are parked (street-level worlds cost too much); rail replacement as a short faded transfer; trams to explore cities (the owner, 29 November 2026).
- **Shorter journeys:** time can seem faster than it is and journeys shorter, rendering only what matters, so long as it's seamless between stations (the owner, 28 November 2026; docs/DESIGN.md, Shorter journeys).
- **Destinations:** first the twin towns as goals (28 November), then any journey anywhere with no twin-town suggestions (29 November).
- **Data tools and services (the owner, 29 November 2026):** osmium (the osmium-tool CLI) with bulk OSM extracts such as Geofabrik's, used only by the data tools, never at runtime; and OpenFreeMap's vector tiles at runtime for real buildings on tier-0 lines, with the rule-made towns as the fallback.
- **The start:** a walk in through the station, from its entrance to the train's platform, then the wait there (the owner, 29 November 2026: "would be cool if you walked through the station when starting"; it was on the platform, not at a front door, from 28 November). A setting starts on the platform instead (docs/DESIGN.md, The walk in).
- **Publishing:** Pages is on and sessions push straight to `main` in the prototype phase.
- **Daily journey streak:** the owner, 29 November 2026: "a daily streak would be cool for riding the daily train". The one exception to no scores: the days in a row the Daily journey's been ridden, kept on the device, with the longest; friendly, never pressing (no reminders, no loss messages, a single missed day forgiven once a week, the number simply resetting). The Daily journey itself ("have a daily route too, which is where you'll catch most people on the multiplayer mode", the same day): one iconic journey a day for everyone, its shared departures every ten minutes so players meet (docs/DESIGN.md, The Daily journey).

## Open questions for the owner

Until answered, the work takes the default given.

1. **The first crossing** (Next, item 3): through the Channel Tunnel to Paris or Brussels, or by ferry (Hull or Harwich to the Netherlands)? Default: the Tunnel. *(Built: St Pancras to Paris.)*
2. **Dev tools.** The scaffold uses The Commute's dev tools (TypeScript, Vite, tsx, Playwright), with Three.js the only runtime dependency. Within your "ask before adding a dependency"? Default: yes.
3. **Recorded announcements.** Would you record or commission a voice later, or stay with synthesised speech? Default: synthesised.
4. **The weather's default.** Keep As it comes (so Manchester in November is mostly grey and wet)? Default: keep.
5. **Share-alike data.** May the game use ODbL data beyond OpenStreetMap (the Trainline list of European stations), publishing any changes back? Default: yes, with credits.
6. **Offline journeys.** May a journey save its tiles on the device (tens of MB) so it plays without signal? Default: only when asked.
7. **Condensed times.** A condensed train keeps its own shorter timetable (St Pancras 10:01, Paris about an hour later), so the clock never jumps. Or keep the real times and let the clock leap forward in the dark at each seam? Default: the shorter timetable.
8. **How short.** Long runs hurry up to 3× away from stations and viaducts, and long tunnels keep about ten seconds of dark at each end. More, less, or seams in the open too (a cutting, a station passed at speed)? Default: as built.
