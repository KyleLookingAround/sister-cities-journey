# Roadmap

Where this is going. Only the ideas stream edits this file; other streams' status and suggestions arrive through `docs/streams/*.md` and are folded in here. The owner decides what moves up; "suggested" items are proposals, not commitments. The details of what's built live in `docs/DESIGN.md`, `docs/DATA.md` and `docs/reviews/`.

## The north star: anywhere to anywhere (the owner, 29 November 2026)

Eventually any place to any place (docs/decisions/ADR-2026-11-29-any-journey-anywhere.md). The network grows until every station, port and tram stop is in it; the planner joins them with the ways people really travel: trains, ferries and trams ridden in full, and where there's no rail, the gaps bridged honestly as short faded transfers (a walk, a coach, a local bus, a taxi), as rail replacement works today. Long journeys condense their dull stretches (docs/DESIGN.md, Shorter journeys). Every place comes in tiers (docs/decisions/ADR-2026-11-29-tiers.md): online first as a skeleton from open data, detail added by the route builder in order of value. Each step is more of the network, not a new kind of game.

## Where it stands (30 November 2026)

- **The first slice**, Stockport to Manchester Piccadilly, is complete and polished: the walk in through the station, the platform, the crowd, the guard, the camera, album and journal, secrets, weather and time of day, other trains, connections on to Oxford Road, disruption and rail replacement, the soundscape, the look and performance passes, phone portrait and landscape.
- **The network**: places, corridors, operators, units and service patterns as data; a planner over them; trains that run on from one corridor to the next; every station and passenger line of Great Britain and mainland Europe (France, Belgium, the Netherlands, Luxembourg, Germany, Switzerland, Austria, Italy, Spain, Denmark, Portugal, Czechia, Poland, Sweden and Norway: 26,000 stations) online as the tier-0 skeleton, each country's lines loaded only for a journey through it (30 November 2026, branch `stream/skeleton-europe`: Manchester to Fürth, London to Zürich, Paris to Béziers, Brussels to Amsterdam, Zürich to Milan and Madrid to Barcelona ride end to end, long runs condensed, a walk between nearby stations no train joins, journeys too long for a day carried on overnight); a searchable picker with saved and iconic journeys; the Daily journey with its friendly streak.
- **Built lines (tier 1 and up)**: the backbone from Manchester (to Euston by Crewe and Birmingham, and by Stoke and the Trent Valley; to Liverpool, Leeds and York, Sheffield; the airport, Preston and Blackpool), Stockport to Hazel Grove, London St Pancras to Paris through the Channel Tunnel, Béziers to Agde, Neckarsulm to Heilbronn, Cadolzburg to Fürth and Nuremberg, and the Albula line from Thusis to St. Moritz.
- **Local culture packs** for Britain (with the North West, Greater Manchester, Scotland and Wales), France (Occitanie, Hauts-de-France), Germany (Baden-Württemberg, Franconia), Switzerland and Austria; trains in every operator's livery; station signs and platforms by country.
- **Where things meet** (30 November 2026; docs/DESIGN.md): roads on bridges drawn as decks with parapets, abutments and piers in each region's style; level crossings with the road across the rails and barriers and lamps by country that come down as the train nears; overbridges' roads ramped to the ground on wing walls; water mapped as a line painted; on built lines from OSM (tools/line/junctions.mjs) and on skeleton lines from the map's tiles.
- **Riding with others**: the shared world's foundation (docs/decisions/ADR-2026-11-28-shared-world-on-supabase.md); later, station channels, verified names, and riding together across walks, connections and any hour.
- **Since 30 November**: trams and metros from OSM's relations (Metrolink, Supertram, Nuremberg's U1, Paris Métro 4), the first icons to ride (London's 11 bus, the Blackpool tram, the Mersey Ferry), trees from the global canopy map, fences, walls and gardens on every line, each region's own weather and local time, boards and announcements by country, a season to choose, and the journey streamed during the ride.
- **The slice polished both ways** (30 November 2026, `docs/reviews/slice-2026-11-30.md`): Piccadilly to Stockport as good as the way out (its landmarks, secrets and platforms, by rule for every line's twin), the trees by the season, the Town Hall, St Mary's, Hat Works, Weir Mill, Mayfield and Beetham Tower drawn by kits from their footprints, the viaduct floodlit at night. Still open from the review: road traffic on the M60 and the A6, the depots' sheds (left out by the rule that keeps buildings off the line), the Mersey's width under the viaduct, the fields by the season.
- **Tools**: the route builder in batches, bulk OpenStreetMap extracts, the Coverage page, the area review (`docs/reviews/areas.md`) and browser checks with performance budgets.

## Next, in order (the owner, 29 November 2026)

1. **Local culture packs** (docs/decisions/ADR-2026-11-29-packs-and-tags.md). First slice done 29 November (docs/DESIGN.md, Local culture), with regional packs added since. Still to do: the sound hooks played (chimes, sirens, bells) with the culture packs choosing the soundscape's items; the building generator's styles as pack items; the dress shares from packs; local packs for Béziers, Ardwick and Oxford Road; a `gb/south-east` pack for Kent; a language setting reading the glosses.
2. **Cities**: more cities in the network, built by the route builder. Begun 29 November with the backbone from Manchester (docs/reviews/cities-2026-11-29.md); the order from here is the value ranking under Growing the network. Still to do: the seams between regions so far cities aren't all in Greater Manchester's frame.
3. **A connection across countries from the UK.** Begun 29 November: St Pancras to Paris Gare du Nord both ways, condensed by rule (about 50 minutes at true pace), the border by rule, the world along the whole line from bulk extracts. Still to do: Brussels-Midi off the same corridor at Lille; Manchester to Paris as one journey (the Euston to St Pancras walk is in); time zones (the clock and boards in local time); the frame across hundreds of kilometres; Eurostar as a 16-car set announcing in English and French.

Done from this list: **Fürth and Nuremberg** (the owner's ask, done 29 November 2026; docs/DESIGN.md and docs/DATA.md): the Rangaubahn from Cadolzburg to Fürth Hbf, most trains ending there as the owner remembers, and the trunk on to Nürnberg Hbf as its own line, tier 3 from Bavaria's open terrain and LoD2. Still to do there: Nuremberg to the rest of Germany as the cities work reaches it, the S-Bahn and the U1 as a city link, German departure boards, the Franconian sound hooks.

### From the slice's review (30 November 2026, `docs/reviews/slice-2026-11-30.md`, Lessons for everywhere)

- Done (the owner approved, 30 November 2026): **churches with their towers on every line** (the route builder keeps the church kit's shape, a tower only where OSM maps one), **depots' sheds back** (kept inside a mapped depot when clear of the running lines; no tile rebuild needed), **fields by the month**.
- Done (1 December 2026): **road traffic** by rule: cars, vans and buses on the streets beside the line, queuing at level crossings while the barriers are down, in one draw call.

### From the streams' notes (`docs/streams/`, 6 December 2026)

- **Junctions** (world tiles and terrain): built lines draw the sea from OSM's coastline, and piers; a long line's sections now wait for the terrain under them (the Landwasser viaduct had stood 33 m under the train). Next: retire the old tile folders, the sea beyond the built squares (Brighton's stops a kilometre out), Blackpool's North Pier, the Channel Tunnel's portal. *Suggested:* a check that every coastal line's sea is where OSM's coastline says.
- **Slice polish**: Heaton Chapel and Levenshulme now walk in from the street by rules for any station; Stockport's subway draws only what's inside it; no one waiting stands on the passenger's spot (crowd placement is now this stream's). Next: Piccadilly's walk to 13 and 14 (waiting on junctions' terrain), Heaton Chapel's stopper on the fast line, Longsight's depot as a long blank wall. *Suggested:* walk levels from the target platform's rail.
- **Artwork**: buildings by the line carry paint again on long lines; paint likelier the nearer the line; tier 0 dressed by the same rule (this stream now owns the tier-0 renderer); lit adverts on bus shelters; street art spots from bulk extracts. Next: Fürth's and Heilbronn's street art, better review frames. *Suggested:* a shared solid cell in the decal atlas so small dark geometry joins the decals' draw.
- **Canopy**: trees by kind from each region's pack (broadleaf and conifer mixes, willows by water, poplars by roads). Next: hedgerow trees, gates and stiles. Found: none of the UK's hedge and wall datasets is open. *Suggested:* species mixes from open forestry inventories (Germany's Bundeswaldinventur, France's IGN forest map, the UK's National Forest Inventory) instead of memory.
- **Review tools**: 53 golden views rendered and compared by the tools (docs/REVIEW-TOOLS.md), a quick set in CI. Its first review lists faults with owners: the Landwasser from alongside and the seat (junctions), a white-out in the Albula winter views (climate), a lone slab after Edale (canopy or junctions), Piccadilly's concourse walk and a detached shed panel (slice polish), Blackpool's missing pier and Brighton's raised sea (junctions), the Channel portal, the Kneippallee crossing's empty road, Westminster Bridge without parapets (trams, junctions). *Suggested:* the coordinator publishes the digest each morning with the day's golden report, and a stream changing the look links its own.
- **Area review** (thirteen rounds; owns the Outside camera): fixed a tunnel's windows showing daylight, dry-stone walls as boxes and the bus's bridges without parapets. Open, with owners in `docs/streams/area-review.md`: the Blackpool tram's front seat facing a panel and drawn on ballast, Métro stations, Supertram's livery, tram stops (trams); big termini as small halts (cities); bilingual names (skeleton-europe, cities); the Kneippallee crossing; buildings on piers. *Suggested for the look:* life between towns, rain streaks outside.
- **Art direction**: each region's sun and shadow, muddy margins, contact shade; far patterns kept from aliasing. *Suggested:* grass palettes from aerial photos.
- **Process**: see Checks and process, below.

### Suggested from the ideas (`docs/IDEAS.md`)

Each a rule that helps every line, chosen because the reviews keep finding its absence:

- *Suggested:* **big junctions** (the sea is done on every line: tier 0's moor 1 December, its water 5 December, built lines' coastline and piers 6 December): no sea at St Ives, lowland fields in the Highlands, Clapham Junction as a two-platform halt (area review round 2); every skeleton line shows them.
- *Suggested:* **bilingual names and announcements** in Wales and Scotland and anywhere a country's data has two languages (area review round 2).
- *Suggested:* **scenery scored by rule**, which condensed long stretches need, and which also feeds Skip, "Most scenic" and the Daily journey.
- *Suggested:* **the area review as a sweep** on every newly built line, so faults found by eye are caught by the tools as the network grows. *(In part: `tools/linestrip.mjs`, a whole line as contact sheets and slit-scan strips, 30 November; the automatic flagging is still to do.)*
- *Suggested:* **more kinds of culture** (`docs/IDEAS.md`, More kinds of culture), first **manners** (queues, escalators, the quiet coach as crowd parameters: every station feels local at no draw cost), **street furniture and road signs by country** (cheap instanced props that say where you are at a glance), and **costumes and decorations by the calendar**; part of item 1.
- *Suggested:* **metro and tram stations by network** (area review round 4): Paris's white bevelled tiles and enamel name plates, London's line colours, tram stops low with a white edge, each network's tram livery; the trams and metros are built, but their stations are bare boxes.

Done from these suggestions (30 November 2026):

- **The best seat, by rule**, done (30 November 2026): offered on the start screen where the unit has one.
- Done (the owner's ask, 30 November 2026, branch `stream/canopy`): **hedgerows, fences, walls and gardens** for every line: OSM's barriers and the canopy's hedges in the tiles, the rest by rule from the style packs, gardens by rule round the houses (docs/DATA.md, Fences, walls and hedges). Still open: gates and stiles, garden kinds by the houses' age, and the boundaries in the far views' painted fields.
- Done: **trees for tier 1 from the global canopy height map** (30 November 2026, branch `stream/canopy`): every built square without a surface model takes its trees from Meta and WRI's 1 m map (`tools/line/canopy.mjs` for the squares already built, `tools/osm-to-world.mjs` from now on), their kinds from the style packs; tier 0 keeps OSM's woods by rule, as the page can't read the map (docs/DATA.md).
- **Every region's own weather, done (30 November 2026)**: the climate as a few highlight anchors (`src/data/climate.json`: Manchester's drizzle, the Languedoc's sun, Franconia's autumn fog, the Alps' snow, Paris in spring, and broad anchors for the rest), blended by distance so the seeded weather changes smoothly along a journey; snow lying by altitude and month on the ground and the roofs; wet and frost on the world's surfaces; the sun where the train is; local time across borders. The day is the best time to visit the destination, or a season chosen on the start screen. Since then: the leaves through the year by latitude and height, snow on treetops, branches and banks, and moorland above a height from the style packs. Still to do: snow on platforms, alpine pasture above the treeline.
- **The train by rule** and **boards and announcements by country**, done (30 November 2026, branch `stream/by-country`; docs/DESIGN.md): a unit and livery for any service from its country, operator, kind of service, wires, line speed and gauge (France, Belgium, the Netherlands, Switzerland, Austria, Germany and Britain, skeleton lines included); departure boards and station clocks in each country's style on every platform and Piccadilly's concourse, the platform word, the times format, and announcement wording and chimes per country. Still to do: each unit family drawn as itself, real metre-gauge track, live delays on the platform boards.
- **Metros as cheap city links** (an underground line needs almost no world tiles), starting with Fürth's U1 into Nuremberg. *(In: the U1 from Fürth Hbf to Nürnberg Hbf and Paris Métro 4, 30 November 2026; any metro relation builds with one command.)*

## Large ideas (the owner likes all nine, 30 November 2026)

Ideas that shape the whole network (`docs/IDEAS.md`, Large ideas). Wanted, not yet ordered; each gets a decision record before it's built. Suggested order, by what each unlocks:

1. *Suggested first:* **one world archive** and **the world built on the device** (open vector tiles and open global terrain tiles), which lift the hosting limit everything else runs into.
2. **The planet's skeleton in one run**: every mapped railway rideable at tier 0, once the archive or the device can hold it.
3. **One world clock**: every train on UTC, seeded by the day, so riding with others works on any journey; best settled before the timetables grow further.
4. **A traveller who stays where they arrive**: journeys chain from a home station, a free pick one tap away.
5. **The world as it is today**: the real forecast at each place (Open-Meteo), the climate's odds as the fallback; fits with every region's own weather.
6. **Fix it at the source** and **open packs**: the "looks wrong here" button sending fixes to OpenStreetMap, and the packs as a documented format anyone can add to.
7. **The network through time**: the railways as they were in a chosen year, from OpenHistoricalMap and OSM's disused lines.
8. **A platform for other games and uses** (the owner, 6 December 2026; not only games: "it could be used for other things"): the world, network, sim, modes and packs as a base other games and tools build on (journey previews, teaching, relaxation, slow TV, what-if lines, accessibility rehearsal), Window Seat the first and story mode the second (`docs/IDEAS.md`, Large ideas). *Suggested first:* a decision record for the boundary between the base and a game-mode layer, with story mode built through it. How to build it (the owner asked for ideas, 6 December): `docs/IDEAS.md`, Making it a platform; *suggested order*: the decision record, Window Seat moved behind the mode interface unchanged, story mode through it, then deep links to any moment and an embeddable window.

Licences (OpenFreeMap is allowed; the terrain tiles, Open-Meteo, PMTiles' layout and OpenHistoricalMap) to confirm at source and credit in `docs/DATA.md` before use.

## Growing the network

### Skeleton lines upgraded, in order of value (30 November 2026)

Skeleton lines (tier 0) are raised to built detail (tier 1) by the route builder in batches (`data/batches/`), the most valuable first, within the 1 GB of hosted storage (about 0.1 MB a kilometre, 0.06 to 0.07 in open country). The world is cut from bulk OpenStreetMap extracts (`tools/osm-extract.mjs`).

Done: the backbone (29 November); Exeter to Plymouth by Dawlish, Leeds to Bradford and Halifax, and Leeds by Skipton over the Settle–Carlisle (1 to 4 December); the West Highland batch added; the faster ways to London (batch `london-lines`, 30 November: Stockport to Euston in 124 minutes on the Avanti via Stoke; 167 km, 13.3 MB at 0.080 MB/km, tiles built); the North West batch (batch `north-west`, 30 November: Piccadilly to the airport in 12 minutes, Crewe to Preston, Oxford Road by Bolton to Preston and on to Blackpool North; 178 km, 16.4 MB at 0.092 MB/km).

Next, by value per megabyte (trains an hour calling at two or more stations, the people of the towns served, capped at a million each, a bonus for great routes, over the estimated size; lines joining the built network first within a near score):

| Rank | Line | New km | Est. MB | Trains an hour | Towns served (M people) | Great route | Score |
| ---: | --- | ---: | ---: | ---: | ---: | :---: | ---: |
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

(Ranks 1 to 3 were the North West batch, done.) About 240 MB for all sixteen with the backbone's 58: well within the plan. Brighton, Edinburgh to Glasgow, Dawlish and the West Highland are each their own region until the seams join them. The ranking is a guide: the owner's asks come first.

### All the cities, then other countries (the owner, 29 November 2026)

Every city and town with a railway station as a place you can start from or travel to, country by country: the UK first, then Europe, then the world. Cities get their landmarks, local packs and hand-checked stations as people ask for them. Another country's skeleton is another entry in `tools/build-network.mjs`'s rules and a run over its OpenStreetMap extract; a spread of first cities abroad: Lyon, Strasbourg, Cologne, Munich, Groningen, Kraków, Aarhus, Barcelona.

Terrain and building data by country (to confirm licence and access before each is used, and credit in `docs/DATA.md` and on the page): Wales and Scotland's LIDAR (OGL) or OS Terrain 50; France's IGN RGE ALTI and LIDAR HD, else BD TOPO heights; each German Land's DGM1 and LoD2 (Baden-Württemberg and Bavaria in use); the Netherlands' AHN (CC0) and 3D BAG; Belgium's Flemish and Walloon LIDAR; Denmark's national model; Spain's PNOA LIDAR; Poland's GUGiK; Switzerland's swisstopo; Austria's Länder; Norway's Kartverket; Italy regional where open; Copernicus GLO-30 anywhere else, with OSM's heights or two storeys for buildings.

### Ferries

The owner, 28 November 2026: ferries open up more ways to go. A ferry leg is its own kind in the network (a sailing between ports along a real course, with the port, the walk on and the deck). Candidates, each checked against the operator's current sailings when built: Harwich to Hook of Holland (Stena, rail and sail), Hull to Rotterdam (P&O, overnight), Newcastle to Amsterdam (DFDS, overnight), Dover to Calais or Dunkirk, Portsmouth to Caen, Le Havre or St Malo, Plymouth to Roscoff.

### Trams, not buses (the owner, 29 November 2026)

Trains and ferries are the core. One exception, the owner's (30 November 2026): an iconic bus, like London's red double-decker, is in, with at least one line to ride (Icons, below). Otherwise buses are parked: a street-level world costs far more per kilometre and needs its own traffic. The 192 built on 28 November stays in the code, not offered; rail replacement stays as a short faded transfer; long-distance coaches on motorways stay possible if a route needs one. **Trams are the way to explore cities**: rail on fixed routes (OSM `railway=tram`), so they fit the pipeline, with street detail only along a few city-centre corridors. First Manchester Metrolink from Piccadilly's undercroft through Piccadilly Gardens to St Peter's Square; then Heilbronn's Stadtbahn, Montpellier, Cologne, Strasbourg, Lyon, Nantes, Kraków, Nottingham, Edinburgh, Sheffield.

**Done (30 November 2026, branch `stream/trams`):** trams and metros ride by the network's data and rules (docs/DESIGN.md, Trams and metros). The route builder makes a city line from OSM's tram and subway relations (`tools/line/transit.mjs`); the planner changes on foot between trains and trams (Stockport to St Peter's Square, Cadolzburg to Plärrer). Built: Metrolink from Piccadilly to Victoria and to Deansgate-Castlefield, Nuremberg's U1 from Fürth Hbf to Nürnberg Hbf, Supertram from Sheffield Station to the University, the West Midlands Metro from Grand Central to Edgbaston Village, Paris Métro 4 from Gare du Nord to Châtelet; and every tram and metro in Great Britain at tier 0 (`tools/build-transit.mjs`). Still to do: the transit run for Germany and France, the rest of Metrolink out from Victoria in detail, road traffic beside the trams, and the city's own signs and boards.

### Story mode (the owner, 5 December 2026)

Opt-in stories on real journeys, apart from the simulator (`docs/IDEAS.md`, Story mode). *Suggested first:* a ten-minute original mystery on Stockport to Piccadilly as a pilot (the Story choice on the start screen, a story pack format read by the sim, the cast placed in the crowd, beats by chainage, clues in the journal, endings), then a longer one on the Caledonian Sleeper. Open questions 12 to 15. Stories needn't be about trains: any public-domain story retold on a fitting journey (the owner, 5 December: "doesn't have to be train stories. could be other stories adapted for the train").

### Choices on the move (the owner, 5 December 2026; both modes)

"Choices you can make on transport, like go to another carriage, or transfer or anything, for story mode and for regular mode." Real passengers' actions, never plot menus (`docs/IDEAS.md`, Choices on the move). *Suggested first:* **get off at any stop and re-plan** (a dwell's "get off here" and the planner from that station) and **change seat while riding**, which the planner and the crowd nearly support; then walking between carriages.

### Better artwork and more colour (the owner, 30 November 2026)

"Better artwork, posters, graffiti, more colour in the world." Ideas in `docs/IDEAS.md`, Better artwork and more colour. *Suggested first:* a **poster design system** (layouts by genre and country, layered and aged on hoardings), **real graffiti forms** (tags, throw-ups, pieces, stencils, stickers) with made-up crews per city, and **colour in the streets** (painted doors, shopfronts and awnings, hanging baskets, brighter crowds, neon at night), all from the packs and within the decals' few draws; then sharper art near the camera and open-licence fonts.

**Done (30 November 2026, branch `stream/artwork`):** the poster design system (genres by layout, styles by country and era as pack data, aged and layered bills, campaigns along platforms, travel posters for places on the network, billboards), graffiti's real forms with made-up crews per city repeating along a line, density by the map's tags and paint that changes each quarter, murals composed from a vector motif library in the packs, five open-licence fonts, shop awnings and neon lit at night, and colour in the streets by region (doors, frames, shutters, window boxes in summer, painted houses with the Cinque Terre as a named place, brighter crowds, a gentle grade), with Italy's and the Netherlands' first packs (docs/DESIGN.md, Local culture and Colour in the streets). Still to do: hanging baskets at stations, bus-shelter ads (the shelters aren't drawn by the line yet), a Litfaßsäule in German streets, lettering as vector data for the pieces, legal walls from OSM (`graffiti=yes` walls as spots), and shops' fascias from OSM's names where it has them.

### Icons: always in (the owner, 30 November 2026)

"If somewhere has an iconic piece of infrastructure or public transport, like the London double-decker red bus, you have to include it, or a line." Every place's icons are listed in its pack (`icons`: what it is, where it runs, how it's seen and which line to ride), seen wherever they'd be (red buses in London's streets, black cabs at the ranks) and with at least one line of each to ride, built to the walking bubble's street standard along that line only. A list to start from is in `docs/IDEAS.md`, Icons; the Coverage page counts the icons each region still lacks.

First, as the slice's neighbours: London's red bus (one central route past the landmarks, from Euston or St Pancras), the Manchester Metrolink (already first among the trams), the Blackpool tram (Blackpool is built), the Mersey Ferry (Liverpool is built). *(In, 30 November 2026, branch `stream/trams`: the Metrolink and the Blackpool tram along the Promenade from Blackpool North to Pleasure Beach, to ride; London's red bus on route 11 from Waterloo to Victoria, top deck front seat; their packs list them under `icons`, and the Mersey Ferry from Pier Head to Seacombe and Woodside, the ferry leg the Channel and lake ferries can use too. Low-floor trams stop at low kerbs with a white line; Metrolink's high-floor trams keep the usual height.)*

### Beyond the station and the track (suggested)

Ideas for exploring off the train (`docs/IDEAS.md`, Beyond the station and the track), within the owner's rules (first person, by rule, buses parked). *Suggested first:* **step out of the station** (a walkable bubble of about 400 m round every station, streamed, street detail only inside it), **watch your train from the viewpoint** (walk to the viewpoint by a famous structure and see the next train cross), and **funiculars and cable cars** as fixed-route legs through the rail pipeline.

## Double-deck trains and great routes (the owner, 29 November 2026)

- **Sit upstairs**: first slice done 29 November (docs/DESIGN.md, Double-deck trains): `decks` in the units registry, the stair walk, Upstairs and Downstairs in the seat's choices, the TGVs over Béziers as Duplexes. Still to do: each family drawn as itself (TGV Duplex, TER 2N, DB Dosto, IC2000, KISS, VIRM), passengers on both decks, and the builder giving double-deck units by country and service.
- **The first showcase, done 29 November**: Thusis to St. Moritz over the Albula line (docs/DESIGN.md, The mountain showcase). Still to do: metre-gauge track and the RhB's own trains, swissALTI3D terrain, far mountains beyond the 3.5 km horizon, snow by altitude and the Alps' climate, the Glacier Express as a named train, on to Chur and over the Bernina.
- **Spectacular real routes**, each built by the route builder then given packs and hand-checked landmarks:
  - **Switzerland**: the Glacier Express, the Bernina Express, the Gotthard's old spirals, the GoldenPass, the Centovalli.
  - **Austria and Italy**: the Semmering, the Brenner, the Arlberg, the Mittenwaldbahn.
  - **Norway**: the Bergen Line, the Flåm Railway, the Rauma Line.
  - **Scotland and England**: the West Highland, the Settle–Carlisle, the Kyle of Lochalsh, the Far North Line, the Cambrian Coast, the Dawlish sea wall, the Conwy Valley.
  - **France and Spain**: the Yellow Train, the Train des Pignes, the Cévennes line, the Mont-Blanc Express, the Transcantábrico.
  - **Further**: the Shinkansen with Mount Fuji, the Darjeeling Himalayan, the Rocky Mountaineer, the Machu Picchu line, the Trans-Siberian in stages.
- **What mountains need**: steep gradients, rack sections, spirals, tunnels and galleries, snow by altitude and season, long views across valleys.

## Places that feel alive (the owner, 29 November 2026)

Everywhere the train passes should feel lived in, by rule from the data, the time and the weather:

- **Streets with life**: cars, vans and buses on the mapped roads beside the line, denser at rush hour; level crossings with barriers and waiting traffic.
- **People out and about**: pedestrians, dog walkers, cyclists, people at bus stops, queues outside chippies on a Friday night; fewer at night and in the rain.
- **Things happening**: football at weekends, floodlit matches, washing on lines, chimney smoke in winter, allotments, boats, ducks and swans, birds lifting as the train passes, cranes on building sites.
- **Lights and windows**: curtains by time of day, shutters down at night, Christmas lights in December (lit windows and street lamps are in).
- **Station life**: cleaners, staff in hi-vis, a coffee kiosk with a queue, pigeons, a busker at big stations.
- **Within the budgets** (the owner: they mustn't hurt performance): instanced, only within a few hundred metres, cheap vertex-shader motion, no per-frame allocations, thinner on Low and when the frame rate drops; the perf check gains busy street and station moments.
- **Driven by packs and calendars**: what happens where comes from the place's tags and the date (match days, markets, festivals), never hand placing.
- **Rare moments** (the owner, 30 November 2026; `docs/IDEAS.md`, Rare moments): seeded, rare things to witness (a school trip boarding, a famous face, the roaming café), as pack items placed by tags, the hour and the season. *Suggested first:* the moment format and resolver with five moments (a school trip, a hen party, the roaming café, the carriage crossword, a steam special).
- *Suggested next* (`docs/IDEAS.md`, The world alive): **one wind for everything** (turbines, smoke, flags, trees and rain agreeing), **depots and sidings filled by the hour**, **regulars** (the same people at the same station and hour every day), and **things that react to the train** (waves, startled animals, the wind of an express).

## Still to do, by area

**The journey and the carriage**
- Secrets drawn in the world and a line-of-sight test for noticing them.
- Walking down the platform, through the doors, to your seat, rather than a cut; luggage stacks by the doors.
- Rain kept out from under canopies and the train shed; leaves on the line; the weather and night lighting on walks.
- The real Northern stock on the slice, inside and out, and each unit family drawn as itself.
- Recorded or better-voiced announcements (open question 3).

**Stations and connections**
- The walk in for every station, from OSM's entrances and footways where there's no walkable data; the way across a big floor following its shape; people standing about on concourses; an alteration announced on the way in.
- Choosing a place in a station and walking there (the walkable data is ready).
- Piccadilly from photographs (the shed's spans, the undercroft, Mayfield, the concourse roof and boards); its 13 and 14 stairs at their real length; Stockport's booking hall inside.
- Connecting trains' alterations, delays and cancellations on the boards and announced; a concourse announcement for a missed connection.
- Deansgate as a destination; the Castlefield leg's rail level from LIDAR; the streets round the replacement coach's stop.

**Where things meet**
- Road traffic, so cars wait at the barriers (done 30 November) and behind street-running trams (done 5 December); street-running trams' crossings; roads under the line where OSM doesn't tag the track as a bridge (the junctions check lists them); arches on brick and stone road bridges; the skeleton lines' bridges over the line as overbridges; a skeleton bridge cut at a map tile's edge joined into one.

**The network**
- **The seams between frames** (docs/DESIGN.md, The frame), so long journeys and far regions are each in their own frame: needed by items 2 and 3 above.
- The skeleton's platforms and the side the doors open; more countries' skeletons (Finland, Ireland, Hungary, Slovakia, Slovenia, Croatia, the Balkans: an extract name, region levels, languages, units and announcements each in `tools/build-network.mjs`). Sleepers as their own trains (today a journey too long for a day waits overnight at a change, and a night train's relation runs as a day train).
- Walks between places in the planner (a street walk, a tram) and ferries.
- Voices as data (liveries are, 30 November); the other trains from the network's patterns rather than the slice's own file; region terrain bases loaded lazily.
- Trams and ferries in the route builder; the hand-built routes moved over to it.

**The Coverage page** (built 29 November; the map redesigned 30 November: real unit shapes by country, regions filled by score, pan and pinch, layers, a card per region, country and built line, the storage meter; docs/DESIGN.md, Coverage): real building numbers outside Britain and Germany from the hosted tiles' notes, finer scores for sound and secrets, units for countries the Europe skeleton adds (the shapes are ready for every country in Europe's box; regions appear as the skeleton does), a region's own outline where a unit is split across two regions, and cross-region links once journeys span them.

**Checks and process** (from `docs/streams/process.md`, 5 December 2026): the Check workflow runs on every push to `stream/**`, the coordinator's branch and `main`, in ten balanced browser jobs; what's new is one file per entry, coverage is made at build time, packs and the network's index merge by key, `docs/OWNERS.md` lists who owns what, and only the ideas stream edits this file and `docs/IDEAS.md` (each stream writes `docs/streams/<stream>.md`). Next: rebalance the shards as their minutes drift; the golden views job as its own non-blocking workflow.
- *Suggested:* at the first release, make the Pages publish wait for the Check run on `main`.
- *Suggested:* if Actions minutes run short (the repository is private), run only the groups a push can break on `stream/**` (`tools/check.mjs --changed`) and everything on the coordinator's branch.

## The owner's answers

- **Real direct trains to Oxford Road** (30 November): Stockport to Oxford Road has its real direct trains through Piccadilly's platforms 13 and 14 (East Midlands Railway's Liverpool to Norwich, Northern to Hazel Grove; `data/batches/manchester-links.json`), and Stockport to Preston is about 53 minutes by Piccadilly; the change at Piccadilly is now the journey to Manchester Airport (the Styal line leaves from the terminal), which the connection checks use.
- **Name:** Window Seat, for now (29 November 2026: a better name can come later). The repository stays sister-cities-journey; save keys keep their old prefix.
- **Destinations:** any journey anywhere, with no twin-town suggestions (29 November); the twin towns stay only as places the network can reach.
- **Trains, units and seats: all of them** (28 November). The player chooses the train and the seat (window or aisle, side, facing or backing, a table bay, upstairs or down); each unit drawn as itself.
- **Timetable:** made up but realistic, everywhere; no real timetables or feeds (28 November). The first train is due within a few minutes, and the wait can be skipped.
- **Announcements:** real recordings if any are licensed (none found for Northern's announcer or the "Anne" station voice), otherwise the device's voice in the local language with the chime; a line can name an audio clip, so recordings can replace it without code.
- **Stations, transfers and platform changes** are wanted (28 November); done in the slice.
- **The start:** a walk in through the station to the platform (29 November: "would be cool if you walked through the station when starting"); a setting starts on the platform instead.
- **Shorter journeys:** time can seem faster and journeys shorter, rendering only what matters, so long as it's seamless between stations (28 November).
- **Buses parked, trams for cities** (29 November); see Trams, not buses.
- **Multiplayer:** a shared world on Supabase, username and password accounts with no email; single player by default with no account, riding with others opt-in (28 November). The work focuses on single player.
- **Daily journey and its streak** (29 November): one iconic journey a day for everyone, shared departures every ten minutes; the one exception to no scores is a friendly streak kept on the device (no reminders, no loss messages, a missed day forgiven once a week).
- **Hosting and data tools:** map tiles in Supabase Storage (a larger plan or a CDN if coverage outgrows it); osmium with bulk extracts such as Geofabrik's in the data tools only; OpenFreeMap's vector tiles at runtime for real buildings on tier-0 lines (29 November).
- **Large ideas** (30 November 2026): "I do like them all": the planet's skeleton, the world built on the device, one world archive, a traveller who stays where they arrive, one world clock, today's weather, the network through time, fixes at the source, open packs (see Large ideas).
- **Rare moments** (30 November 2026): "random rare events, like a school trip boarding the train, or a celebrity, or even a guy trying to make coffee on a London train… we can make references". Seeded, rare things to witness, not story cards; references as nods, never a real person (`docs/IDEAS.md`, Rare moments).
- **References and the real thing** (30 November 2026): "everything should be a reference if we can't use the real thing. In the future we could reach out to local bands to see if they'd like to feature in the game as a poster or a celeb." (`docs/IDEAS.md`, References and the real thing).
- **Icons** (30 November 2026): "if somewhere has an iconic piece of infrastructure or public transport, like the London double-decker red bus, you have to include it, or a line." The one exception to buses being parked (Icons, above).
- **The date and the weather data** (30 November 2026): "the date for the journey should be around the best time to travel to that location as the default, and then the player can pick a season otherwise. we don't need all the data and weathers. just highlights." So the day is the destination's best time (by rule, or its pack's), Spring, Summer, Autumn or Winter on the start screen; and the climate is a few recognisable highlights rather than a full grid (which also answers how wet Manchester should be: drizzly, not a statistic).
- **Artwork and colour** (30 November 2026): "better artwork, posters, graffiti, more colour in the world." (Better artwork and more colour, above).
- **Choices on the move** (5 December 2026, relayed by the coordinator): "choices you can make on transport, like go to another carriage, or transfer or anything, for story mode and for regular mode."
- **Any story on the train** (5 December 2026, relayed by the coordinator): "doesn't have to be train stories. could be other stories adapted for the train."
- **Story mode** (5 December 2026, relayed by the coordinator): "to the ideas add story mode. a set of stories based off of novels but on the trains and other forms of transport. murder mysteries, anything." An opt-in mode beside the simulator, never mixed into ordinary journeys; public-domain novels adapted, the rest by reference (`docs/IDEAS.md`, Story mode).
- **A platform for other games** (6 December 2026, relayed by the coordinator): "idea: this game becomes a platform for other different types of games that can build on top of what we've already built" (Large ideas, above).
- **Not only games** (6 December 2026, relayed by the coordinator): "it doesn't explicitly have to be a game either. it could be used for other things."
- **Funding and marketing** (6 December 2026, relayed by the coordinator): "what can we use to generate money from it to invest back into it" and "you could easily automate marketing too and then review what works and keep improving continuously" (`docs/IDEAS.md`, Funding and marketing; no money inside the game).
- **Stories as templates** (6 December 2026, relayed by the coordinator): "it should be easy to write stories as a template, there's essentially a script with some choices" (`docs/IDEAS.md`, Story mode, Written as a template).
- **Complex stories, checked** (6 December 2026, relayed by the coordinator): "but still allow complex stories and a way to know if there's plot holes or if it makes sense" (`docs/IDEAS.md`, Story mode).
- **A standing cast** (6 December 2026, relayed by the coordinator): "there could be characters that show up regardless of the story" (`docs/IDEAS.md`, Story mode).
- **Funny one-liners** (6 December 2026, relayed by the coordinator): "some of them should be really funny and say some offhand one liners", so some of the standing cast speak in ordinary journeys (answers question 26 in part).
- **Wit and rivalries** (6 December 2026, relayed by the coordinator): "or witty, or maybe some of the characters don't like each other and that can have interactions" (`docs/IDEAS.md`, Story mode, the standing cast).
- **The whole cast in ordinary journeys** (6 December 2026, relayed by the coordinator): "yeah they can all be on the regular, not just the funny ones."
- **Contributing** (6 December 2026, relayed by the coordinator): "also I guess for people to contribute if they have their own ideas they will have to a pull request or they can submit an idea or bug too" (`docs/IDEAS.md`, Large ideas, Contributing).
- **Uses beyond games** (6 December 2026): "what else could the platform be used for (not just a game)" (`docs/IDEAS.md`, Making it a platform, Uses beyond games).
- **Publishing:** Pages is on and sessions push straight to `main` in the prototype phase.

## Streaming the journey (the owner, 30 November 2026)

"Can we download in the game instead of everything upfront?" Built 30 November 2026 (docs/DESIGN.md, Loading): before the start screen only what the first view needs (the skeleton's index only for journeys that need it, the time of day chosen, the route's own tile sets, the terrain within 12 km and the heights within 9 km of the start); the rest streams during the ride, ahead by time at the current rate, the fast-forward easing to real time with a word on the HUD if the train outruns it; every fetch retried; the build's files and the tiles kept on the device (`public/sw.js`). Second stage the same day: each corridor's tracks streamed too, nothing drawn behind the loading screen, and the world's start 400 m round it. On Fast 3G, Manchester to Euston went from three minutes and 7.8 MB to 39 s and 2.3 MB, London to Paris from 56 s and 4.4 MB to 23 s and 1.5 MB, and Plymouth to Inverness from over ten minutes to under one. Third stage: a long line's sections near the start only before the start screen, the other trains' models as they come near, the materials compiled up front; the default journey's start screen at about 12 s on this machine's software WebGL, from 28 s. A returning player's start comes from the device's cache, and the Daily journey's and the last one's are fetched ahead while the player chooses (the Daily journey after a visit: 5.1 s on Fast 3G with nothing from the network). Held by the owner's coordinator: the corridors' files streamed (they feed the seeded traffic and view side; about 10% saved) and the landmarks' outlines (about 9% of the corridors). Still to do: the skeleton's station list split by country (agreed with the Europe skeleton's session), and the start's squares of buildings made over several frames.

## Open questions for the owner

Until answered, the work takes the default given.

1. **A ferry too?** The Tunnel crossing is built. Should a ferry crossing (Hull or Harwich to the Netherlands) be the second way across? Default: after Brussels.
2. **Dev tools.** The scaffold uses The Commute's dev tools (TypeScript, Vite, tsx, Playwright), with Three.js the only runtime dependency. Within your "ask before adding a dependency"? Default: yes.
3. **Recorded announcements.** Would you record or commission a voice later, or stay with synthesised speech? Default: synthesised.
4. **The weather's default.** Keep As it comes (so Manchester in November is mostly grey and wet)? Default: keep.
5. **Share-alike data.** May the game use ODbL data beyond OpenStreetMap (the Trainline list of European stations), publishing any changes back? Default: yes, with credits.
6. **Offline journeys.** May a journey save its tiles on the device (tens of MB) so it plays without signal? Default: only when asked. *(Since 30 November the tiles a journey fetches anyway are kept in the browser's cache, at most 4,000 of them, as its own cache would; nothing is fetched ahead for offline use unless asked.)*
7. **Condensed times.** A condensed train keeps its own shorter timetable (St Pancras 10:01, Paris about an hour later), so the clock never jumps. Or keep the real times and let the clock leap forward in the dark at each seam? Default: the shorter timetable.
8. **How short.** Long runs hurry up to 3× away from stations and viaducts, and long tunnels keep about ten seconds of dark at each end. More, less, or seams in the open too? Default: as built.
9. **Which large idea first?** Default: the suggested order under Large ideas, starting with the world archive and building on the device.
10. **Featuring people for real.** When should we start asking local bands and venues to feature, and who sends the asks (you, or a page in the game they can reply to)? Default: after the first shareable release, asked by you.
11. **Open fonts.** May the posters and signs use a few open-licence typefaces (SIL Open Font Licence), embedded as data like the map tiles? Default: yes, as assets, not a code dependency.
12. **Story mode's tone and age rating.** Family-friendly by default with darker stories marked and opt-in, or aimed at adults? Default: family-friendly by default, darker ones marked.
13. **Text or voiced.** Stories told in written lines (like the overheard snippets) or spoken by the device's voice, or recorded later? Default: written, with the device's voice for announcements only.
14. **How much choice.** Endings shaped only by where you sit, watch and get off (no dialogue choices), or some dialogue choices too? Default: no dialogue choices.
15. **Free-standing or a series.** One-off stories, or a series with a recurring detective across journeys and countries? Default: one-offs first, a recurring character later.
16. **The platform: which second game first?** Story mode (already wanted), or another on the same base (a cab ride, a spotting or geography game, a dispatcher puzzle, a walking explorer, The Commute's tycoon)? Default: story mode first, built as the first mode through the boundary.
17. **One site or several?** One site with a mode picker, or separate sites on a shared base? Default: one site with a mode picker until a game needs its own.
18. **Modes from outside?** May others outside the project build modes on the base? Default: not until the boundary and the packs' format are documented.
19. **A non-game use first?** Which, if any, is worth a first slice (the full list in `docs/IDEAS.md`, Uses beyond games, adds travel training, "how to get to us", driver route learning, planning consultations, a mappers' viewer, lofi streams, exercise rides and more): journey previews (seeing a station, platform and change before a real trip, with step-free routes), teaching along lines, relaxation and sleep rides, slow-TV films, previews for operators and tourism, a what-if viewer for new lines, or accessibility rehearsal? Default: none yet; journey previews first if one, as they reuse the walk in and the planner as they are.
20. **Funding: which route first?** A supporter link, commissions and grants, packaged editions, paid real posters, prints, or slow-TV video? Default: a supporter link with credits first, as it needs nothing else built.
21. **Marketing channels.** Which (e.g. YouTube Shorts, TikTok, Instagram, Bluesky, Reddit's rail communities)? Default: the owner chooses; one or two to start.
22. **Who presses post?** The owner approving each post, or posting automatically once the format is trusted? Default: owner-approved.
23. **Analytics on the page.** Is privacy-friendly page analytics (no cookies, no personal data) acceptable, with the saves still on the device? Default: not added until you say yes.
24. **Stories tied to a journey or portable?** A story written for one named journey, or anchored to tags so it plays on any journey that matches (a sleeper, a tunnel, two hours)? Default: portable by tags, with a named journey for the pilot.
25. **How much story checking before the pilot?** Default: the structure checks plus clue and knowledge checks; the timing, alibi and deducibility checks when a story needs them.
26. **The standing cast in ordinary journeys: how often?** *Answered (6 December):* all of them can appear and speak, each in their own temperament. Still open: how often? Default: at most one or two a journey, with a setting to turn chatter down or off.
27. **Do they remember you?** Default: yes, kept on the device only.
28. **Which licence?** The repository has none yet, so nobody may legally reuse or contribute to it. One for the code (e.g. MIT or the GPL) and one for contributed writing, stories and packs (e.g. CC BY or CC BY-SA)? Default: none chosen until you decide; contributions wait for it.
29. **When to open contributions?** Default: Idea and Bug issues open now; pull requests after the first shareable release and a licence.
30. **Who triages ideas and bugs?** Default: the ideas stream folds issues into the roadmap and ideas each round; bugs go to the owning stream (docs/OWNERS.md).
