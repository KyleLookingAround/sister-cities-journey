# Roadmap

Where this is going, top-down by priority. Only the ideas stream edits this file; other streams' status and suggestions arrive through `docs/streams/*.md` and are folded in here. The owner decides what moves up; "suggested" items are proposals, not commitments. The details of what's built live in `docs/DESIGN.md`, `docs/DATA.md` and `docs/reviews/`.

**The order below is the coordinator's proposal (6 December 2026), for the owner to change.** The owner asked for the roadmap to be reordered and gave no order of their own.

## The north star: anywhere to anywhere (the owner, 29 November 2026)

Eventually any place to any place (docs/decisions/ADR-2026-11-29-any-journey-anywhere.md). The network grows until every station, port and tram stop is in it; the planner joins them with the ways people really travel: trains, ferries and trams ridden in full, and where there's no rail, the gaps bridged honestly as short faded transfers (a walk, a coach, a local bus, a taxi), as rail replacement works today. Long journeys condense their dull stretches (docs/DESIGN.md, Shorter journeys). Every place comes in tiers (docs/decisions/ADR-2026-11-29-tiers.md): online first as a skeleton from open data, detail added by the route builder in order of value. Each step is more of the network, not a new kind of game.

## The spine

**Now**
1. The default journey perfect: Stockport ⇄ Piccadilly, every time, in every weather, both ways.
2. Fix what looks wrong everywhere, found by the golden views and the area reviews.
3. The Daily journey prepared and reviewed the day before, with its record of past journeys.

*Also now, the owner's ask (7 December 2026):* the soundscape pleasant to leave on.

**Next**
4. The seams between regions, so a built line shows its detail on a journey from another region.
5. Europe: the remaining countries, and each country's trains looking like its own.
6. Lines built in detail by the value ranking (Paddington to Bristol next).
7. Places that feel alive: the culture packs' sounds and buildings, metro and tram stations by network, the standing cast with their lines and relationships.
8. Story mode: the template, the checks, one pilot story.

**Later**
9. The first shareable release: a licence, issue forms and contributing, a second trailer.
10. The large ideas in their suggested order, the platform for other games and uses after story mode proves the mode boundary.

**On hold (the owner's permission needed)**: funding; the outside-facing parts of marketing.

**Done**: at the bottom of this file.

## Where it stands (6 December 2026)

- **The default journey**, Stockport to Manchester Piccadilly and back: the walk in through the station (now at Heaton Chapel and Levenshulme too), the platform, the crowd, the guard, the camera, album and journal, secrets, weather, season and time of day, other trains, connections on to Oxford Road and the airport, disruption and rail replacement, the soundscape, the landmarks by kits, both directions equal, calling trains at their platforms.
- **The network**: places, corridors, operators, units and service patterns as data; a planner over them; trains that run on from one corridor to the next. Every station and passenger line of Great Britain and 28 countries of Europe (including Romania, Bulgaria, Serbia and the Baltic states since 6 December) online as the tier-0 skeleton, with sleepers as their own trains and timetabled tourist lines; Stockport to Paris and Manchester to Fürth ride end to end. A searchable picker with saved and iconic journeys, and the Daily journey with its friendly streak.
- **Built lines (tier 1 and up)**: the backbone from Manchester (to Euston two ways, Liverpool, Leeds and York, Sheffield, the airport, Preston and Blackpool), Stockport to Hazel Grove, Brighton, Edinburgh to Glasgow, Exeter to Plymouth by Dawlish, Leeds to Bradford and Halifax, the Settle–Carlisle, the West Highland, London St Pancras to Paris through the Channel Tunnel, Béziers to Agde, Neckarsulm to Heilbronn, Cadolzburg to Fürth and Nuremberg, and the Albula line.
- **City lines and icons**: trams and metros from OSM's relations (Metrolink, Supertram, the West Midlands Metro, Nuremberg's U1 and tram 8, Paris Métro 4 and 6), every tram and metro of Great Britain, Germany and France at tier 0; the icons ridden: London's 11 bus, the Blackpool tram, the Mersey Ferry, the Wuppertal Schwebebahn.
- **The world**: the sea on the coastal lines from OSM's coastline (ten so far), with beaches, sea walls and piers; trees from the global canopy map, by kind from each region's pack; fences, walls and gardens; road traffic; churches; each region's light, air, ground and weather; boards, signs, trains and announcements by country; posters, graffiti, murals and colour in the streets from the packs.
- **Tools**: the route builder in batches from bulk extracts, the Coverage page, line strips, the golden views and the daily digest (docs/REVIEW-TOOLS.md), the area review, and CI on every stream push.

## Now

### 1. The default journey perfect

Stockport ⇄ Piccadilly, every time, in every weather, both ways (slice polish, `docs/streams/slice-polish.md`).

- **Piccadilly's platforms 13 and 14**: the walk from the concourse drops about 6 m under it onto grass, and the walkway hangs over a platform (golden views stk-concourse, rev-picc-platform); waiting on junctions' rebuilt terrain for the rail level there.
- **The walk in at Piccadilly**: from its entrance on the right level, the boards and panels in place.
- **Longsight's depot shed**: drawn with piers and courses at far detail by a rule for long blank walls (art direction, 7 December); to check in the golden view stk-longsight-ahead.
- **The small stations' walks**: Heaton Chapel's walk passes through a column near its end; Levenshulme's steps (OSM tags them indoor; the map may want correcting).
- **Calls at their platforms**: 7 of 439 calls on the network still stand more than 4 m off their platform (Euxton Balshaw Lane, Stone, Atherstone and others; `tools/line/stopping.mjs`).
- Still to do from earlier: Piccadilly from photographs (the shed's spans, the undercroft, Mayfield); its 13 and 14 stairs at their real length; Stockport's booking hall inside; the real Northern stock inside and out.
- *Suggested:* walk levels from the target platform's rail where two lines at a station sit at different heights.

### 2. Fix what looks wrong everywhere

Found by the golden views (`docs/streams/review-tools.md`) and the area reviews (fourteen rounds, `docs/streams/area-review.md`, `docs/reviews/areas.md`), each with its owner (docs/OWNERS.md):

- **Junctions**: the Landwasser viaduct from alongside and from the seat; the ground at the Kneippallee crossing; Blackpool's North Pier view; buildings on piers; the old tile folders retired. *Suggested:* a check that every coastal line's sea is where OSM's coastline says.
- **Cities**: big termini (Euston, Leeds, Paris Nord) as small halts; a terminus where trains reverse as one train (Leeds to Halifax, Glasgow to Mallaig).
- **Trams**: the Blackpool tram's front seat facing a panel and the tram on ballast; Métro stations as grey boxes; Supertram's livery; Westminster Bridge; road traffic at the Kneippallee crossing. *Suggested:* traffic lights and junctions, other trams waited for in the street (one-way streets are marked in tier 0's squares, 7 December; road traffic, crossing queues and parking run at tier 0 too).
- **Climate**: the white-out in the Albula's winter views.
- **Canopy**: a lone slab after Edale; the open country between towns bare (Dawlish, Settle–Carlisle; trees and hedges by rule from the map's areas now fill squares with no surveyed trees, and tier 0 plants them by the same rule); hedgerow trees. Gates, stiles and kissing gates are drawn (7 December).
- **Skeleton-europe and cities**: bilingual names and Welsh announcements in Wales and Scotland; the skeleton's zero-length last runs.
- **Platforms beside trains, crossings, car parks**: wherever the reviews find them.
- *Suggested:* **big junctions** for tier 0 (Clapham Junction as a two-platform halt), and **the area review as a sweep** on every newly built line (in part: line strips and the golden views; the automatic flagging still to do).

### 3. The Daily journey prepared and reviewed the day before

Tomorrow's Daily journey picked ahead, its lines built and fetched, its golden view and strip reviewed the day before so it's right when people ride it, with a record of past Daily journeys (on the page and in the journal). Ideas: the Daily journey by the calendar and the golden hour (`docs/IDEAS.md`).

### The soundscape, pleasant to leave on (the owner, 7 December 2026)

"Improve the soundscape, it's currently just kind of annoying to have on." Ideas in `docs/IDEAS.md`, A soundscape you'd leave on. *Suggested first:* quiet by default with the harsh layers (hiss, rattles, hum, squeal, clicks) cut back and far fewer small sounds; a Speaker or Headphones setting, the phone's speaker mix without the lows that turn to buzz; a calm mode as the default until the full mix is right; then CC0 recorded beds for the carriage, rain and stations, and an annoyance budget in the audio check. No stream owns the soundscape now (`src/render/soundscape/`, docs/OWNERS.md); the coordinator is asked to assign one.

## Next

### 4. The seams between regions

Begun 7 December: a route that asks for frames measures each ridden line in its own region's frame (skeleton-europe).

Asked of junctions by skeleton-europe on 6 December: a world that can be re-made in the leg's region's frame mid-journey.

So a built region's tiles are seen on a journey from another, the view moving to the leg's own frame at a station or a tunnel (docs/DESIGN.md, The frame; skeleton-europe with junctions). Today a long journey is drawn in one frame: Stockport to Paris rides end to end, but the Channel line's detail isn't shown from Manchester's frame.

### 5. Europe: the remaining countries, and their own trains

- **More countries**: Romania, Bulgaria, Serbia and the Baltic states added 6 December; beyond Europe next. Found: Finland, Slovenia, Bulgaria and Lithuania have few route relations in OSM, so some main lines don't run. The station index (495 KB gzipped, about 25 KB more a thousand stations) wants splitting by country for the picker before going further.
- **Each country's trains as its own**: every country's trains in its national operator's colours by rule (6 December); each unit family drawn as itself is still to do.
- **Each country's towns as its own**: countries without a style pack (Greece's flat roofs, Ireland's pebble-dash, Scandinavia's timber) stand on a neutral base (area review round 15); a style pack for each.
- Each unit family drawn as itself (TGV Duplex, TER 2N, DB Dosto, KISS, VIRM), real metre-gauge track, the RhB's own trains.
- *Suggested:* pick-up-only and set-down-only calls for sleepers and international trains.
- Data by country, to confirm licence and access before each is used: Wales and Scotland's LIDAR (OGL) or OS Terrain 50; France's IGN RGE ALTI and LIDAR HD; each German Land's DGM1 and LoD2; the Netherlands' AHN and 3D BAG; Belgium's LIDAR; Denmark's national model; Spain's PNOA; Poland's GUGiK; Switzerland's swisstopo; Austria's Länder; Norway's Kartverket; Italy regional where open; Copernicus GLO-30 anywhere else.

### 6. Lines built in detail by value

Skeleton lines (tier 0) are raised to built detail (tier 1) by the route builder in batches (`data/batches/`), the most valuable first, within the 1 GB of hosted storage (about 0.1 MB a kilometre, 0.06 to 0.07 in open country), from bulk OpenStreetMap extracts. Ranked by value per megabyte (trains an hour calling at two or more stations, the people of the towns served, capped at a million each, a bonus for great routes, over the estimated size; lines joining the built network first within a near score). The ranking is a guide: the owner's asks come first.

| Rank | Line | New km | Est. MB | Trains an hour | Towns served (M people) | Great route | Score |
| ---: | --- | ---: | ---: | ---: | ---: | :---: | ---: |
| 10 | GWML London Paddington to Bristol | 203 | 20 | 87 | 1.4 | | 2.8 |
| 11 | WCML Preston to Carlisle and Glasgow | 303 | 24 | 51 | 0.9 | | 2.3 |
| 12 | Birmingham to Bristol (by Cheltenham) | 143 | 13 | 21 | 1.6 | | 2.1 |
| 13 | Swindon to Cardiff (by the Severn Tunnel) | 116 | 12 | 32 | 0.7 | | 2.0 |
| 14 | ECML York to Newcastle and Edinburgh | 334 | 33 | 58 | 1.0 | | 1.8 |
| 15 | ECML London King's Cross to York | 321 | 32 | 78 | 1.6 | | 1.7 |
| 16 | Midland Main Line, St Pancras to Sheffield | 266 | 27 | 58 | 1.6 | | 1.7 |

Ranks 1 to 9 are built (Done, below); Paddington to Bristol (rank 10) was asked for on 7 December. Brussels-Midi off the Channel line at Lille, and Eurostar as a 16-car set announcing in English and French, belong here too.

### 7. Places that feel alive

- **The culture packs' remaining parts** (docs/decisions/ADR-2026-11-29-packs-and-tags.md): the sound hooks played (chimes, sirens, bells) with the culture packs choosing the soundscape's items; the building generator's styles as pack items; the dress shares from packs; local packs for Béziers, Ardwick and Oxford Road, and `gb/south-east` for Kent; a language setting reading the glosses.
- **Metro and tram stations by network**: Paris's white bevelled tiles and enamel name plates, London's line colours, tram stops low with a white edge, each network's tram livery.
- **The standing cast** (`docs/IDEAS.md`, Story mode): recurring characters in ordinary journeys and stories, each with a temperament, funny one-liners and relationships (questions 26 and 27: one or two a journey, remembered on the device).
- **Everywhere lived in** (the owner, 29 November 2026), by rule from the data, the time and the weather, within the budgets (the owner: they mustn't hurt performance: instanced, near the camera only, thinner on Low):
  - people out and about: pedestrians, dog walkers, cyclists, queues outside chippies on a Friday night;
  - things happening: football at weekends, washing on lines, chimney smoke, boats, birds lifting as the train passes, cranes;
  - lights and windows: curtains by time of day, shutters, Christmas lights;
  - station life: cleaners, staff in hi-vis, a coffee kiosk with a queue, pigeons, a busker;
  - driven by packs and calendars, never hand placing.
- **Rare moments** (the owner, 30 November 2026; `docs/IDEAS.md`, Rare moments): seeded, rare things to witness. *Suggested first:* the moment format with five moments (a school trip, a hen party, the roaming café, the carriage crossword, a steam special).
- *Suggested* (`docs/IDEAS.md`, The world alive and More kinds of culture): one wind for everything; depots and sidings filled by the hour; things that react to the train; manners (queues, escalators, the quiet coach); street furniture and road signs by country; costumes and decorations by the calendar; life between towns; rain streaks outside.
- **Artwork's remaining parts**: Fürth's and Heilbronn's street art, legal walls from OSM, lettering as vector data. *Suggested:* a shared solid cell in the decal atlas so small dark geometry joins the decals' draw.
- **Art direction's next**: done 7 December: roof courses, long blank walls' piers, the sea capped short of a mirror, houses' windows by their form, local stone by pack (South Devon's red cliffs, cuttings and sand), lakes' and rivers' shallows. Next from its notes. *Suggested:* grass palettes from aerial photos; tree species mixes from open forestry inventories.

### Features, thought through (suggested; the owner asked, 7 December 2026)

Seven features drawn together from the ideas (`docs/IDEAS.md`, Features, thought through), each with a first slice on what's built: **Go to what you saw**, **Faces you know** (with the standing cast), **Match day**, **One busy world**, **The line's own weather**, **Trails** and **The travel journal**. *Suggested order*: One busy world and Faces you know first (they make every journey feel alive, at almost no draw cost), then Go to what you saw and The line's own weather, then Match day, Trails and the journal.

### 8. Story mode

Opt-in stories on real journeys, apart from the simulator (`docs/IDEAS.md`, Story mode): written as templates, complex stories allowed, checked for plot holes, any public-domain story retold on a fitting journey (the owner, 5 December: "doesn't have to be train stories. could be other stories adapted for the train"). *Suggested first:* a ten-minute original mystery on Stockport to Piccadilly as a pilot (the Story choice on the start screen, the story pack format and its validator, the cast placed in the crowd, beats by chainage, clues in the journal, endings), then a longer one on the Caledonian Sleeper. Questions 12 to 15 and 24 to 27 answered 7 December: family-friendly, written, no dialogue choices, one-offs first, portable by tags, structure plus clue and knowledge checks.

**Choices on the move** (the owner, 5 December 2026; both modes): "choices you can make on transport, like go to another carriage, or transfer or anything, for story mode and for regular mode." Real passengers' actions, never plot menus (`docs/IDEAS.md`, Choices on the move). *Suggested first:* get off at any stop and re-plan, and change seat while riding; then walking between carriages.

## Later

### 9. The first shareable release

- **A licence** for the code and for contributed writing (question 28: the owner hasn't chosen one yet; contributions wait): the repository is public and has none.
- **Issue forms and contributing** (`docs/IDEAS.md`, Contributing): Idea and Bug forms, a "report a problem" link in the menu, a CONTRIBUTING page, CI on pull requests from forks (questions 29 and 30, answered: issues now, pull requests after the release and a licence).
- **A second trailer**, made by the tools.
- *Suggested:* make the Pages publish wait for the Check run on `main`.

### 10. The large ideas (the owner likes all nine, 30 November 2026)

Wanted, not yet ordered by the owner; each gets a decision record before it's built (`docs/IDEAS.md`, Large ideas). Suggested order, by what each unlocks:

1. *Suggested first:* **one world archive** and **the world built on the device** (open vector tiles and open global terrain tiles), which lift the hosting limit everything else runs into. *Begun (6 December 2026):* a decision record is proposed (`docs/decisions/ADR-2026-12-06-world-on-device.md`, world-on-device stream): terrain from Mapterhorn first (open LIDAR-grade heights for most of Europe, matching the built 2 m tiles to 0.1 m at Edale), then the world from OpenFreeMap or Overture, with a small detail pack per line for what no open source has (building heights and roofs, trees, walls, sea walls); a line's hosted tiles retired only once its golden views prove the device draws it as well, as quickly and for no more bytes. Stage A (tier 0's streaming: settling now faster than the built tiles, bytes still 2 to 3 times) is done with the coordinator's approval; stage B onward approved (question 31, 7 December): Mapterhorn on players' devices and in the build tools once its terms are read, with credit, PMTiles extracts for bulk and the current source as fallback.
2. **The planet's skeleton in one run**: every mapped railway rideable at tier 0, once the archive or the device can hold it.
3. **One world clock**: every train on UTC, seeded by the day, so riding with others works on any journey; best settled before the timetables grow further.
4. **A traveller who stays where they arrive**: journeys chain from a home station, a free pick one tap away.
5. **The world as it is today**: the real forecast at each place (Open-Meteo), the climate's odds as the fallback.
6. **Fix it at the source** and **open packs**: the "looks wrong here" button sending fixes to OpenStreetMap, and the packs as a documented format anyone can add to.
7. **The network through time**: the railways as they were in a chosen year, from OpenHistoricalMap and OSM's disused lines.
8. **A platform for other games and uses** (the owner, 6 December 2026; not only games: "it could be used for other things"): the world, network, sim, modes and packs as a base other games and tools build on, Window Seat the first and story mode the second; uses beyond games listed in `docs/IDEAS.md` (Making it a platform, Uses beyond games). *Suggested order*: the decision record for the base and mode boundary, Window Seat moved behind the mode interface unchanged, story mode through it (item 8 above), then deep links to any moment and an embeddable window.

Licences (OpenFreeMap is allowed; the terrain tiles, Open-Meteo, PMTiles' layout and OpenHistoricalMap) to confirm at source and credit in `docs/DATA.md` before use.

### Also later, unordered

- **Data that shapes the culture** (the owner asked, 7 December 2026; `docs/IDEAS.md`, Data that shapes the culture). *Suggested first*, as a pack-drafting tool: Wikidata's clubs, colours, grounds and festivals; OSM's cuisine, market hours, places of worship and opening hours; the census's languages and students; school and public holidays; MusicBrainz's genres by city. Part of item 7.
- **Reusing the data we have** (the owner asked, 7 December 2026; `docs/IDEAS.md`, Reusing the data we already have). *Suggested first*, each from data already in the game: **leaves on the line** from the real lineside tree density; **one busy-ness curve** (crowd demand by hour driving road traffic, lit windows, the stations' murmur and the soundscape's density); **journey beats** from the corridor features as one stream for stories, the cast, photo prompts and clips; **match days** from the map's stadiums (crowds off at the nearest station, the roar from the ground); **valley fog** from the terrain.
- **More open data** (the owner asked, 7 December 2026; `docs/IDEAS.md`, More open data to use). *Suggested first*, cheap and by rule everywhere: the ORR's station footfall and the DfT's road traffic counts (how busy stations and roads are), GBIF wildlife by region and VIIRS night lights (life and the night), CORINE and Copernicus land cover with Sentinel-2 colour samples (the ground's look), and the EU's RINF for line speeds and electrification where OSM is thin.

- **Ferries** (the owner, 28 November 2026: ferries open up more ways to go): a ferry leg is its own kind (the Mersey Ferry's is built). Candidates, each checked against current sailings: Harwich to Hook of Holland, Hull to Rotterdam, Newcastle to Amsterdam, Dover to Calais or Dunkirk, Portsmouth to Caen, Le Havre or St Malo, Plymouth to Roscoff.
- **Trams, not buses** (the owner, 29 November 2026): trains and ferries are the core; trams are the way to explore cities; buses parked (a street-level world costs far more per kilometre), with one exception, an iconic bus (Icons). The 192 stays in the code, not offered; rail replacement stays a short faded transfer. Still to do: the rest of Metrolink in detail, the cities' own signs and boards.
- **Icons: always in** (the owner, 30 November 2026): "If somewhere has an iconic piece of infrastructure or public transport, like the London double-decker red bus, you have to include it, or a line." Each place's icons listed in its pack, seen where they'd be and with at least one line to ride; the Coverage page counts those a region lacks. The list to start from is in `docs/IDEAS.md`, Icons.
- **Double-deck trains and great routes** (the owner, 29 November 2026): each double-deck family drawn as itself, passengers on both decks; the Albula on to Chur and over the Bernina, swissALTI3D terrain, far mountains beyond 3.5 km, the Glacier Express as a named train; spectacular routes built then given packs and checked landmarks: Switzerland (Glacier and Bernina Expresses, the Gotthard's spirals, the GoldenPass, the Centovalli), Austria and Italy (the Semmering, the Brenner, the Arlberg, the Mittenwaldbahn), Norway (the Bergen Line, Flåm, the Rauma Line), Scotland and England (the Kyle of Lochalsh, the Far North Line, the Cambrian Coast, the Conwy Valley), France and Spain (the Yellow Train, the Train des Pignes, the Cévennes, the Mont-Blanc Express, the Transcantábrico), further (the Shinkansen, the Darjeeling Himalayan, the Rocky Mountaineer, the Machu Picchu line, the Trans-Siberian in stages). What mountains need: steep gradients, rack sections, spirals, galleries, snow by altitude, long views.
- **Beyond the station and the track** (suggested; `docs/IDEAS.md`): step out of the station (a walkable bubble of about 400 m), watch your train from the viewpoint, funiculars and cable cars as fixed-route legs. More ways to explore (the owner asked, 7 December 2026): *suggested first* **go to what you saw** (tap a landmark from the window and the planner takes you there), **next train out** (a wander, whatever leaves next), and **trails by rule** (a river or coast, to the end of the line, the quietest stations, viaducts and tunnels, across every border).
- **All the cities** (the owner, 29 November 2026): every city and town with a station as a place to start from or travel to, country by country; cities get their landmarks, local packs and checked stations as people ask.
- *Suggested:* **scenery scored by rule**, feeding condensed stretches, Skip, "Most scenic" and the Daily journey.
- **The journey and the carriage**: secrets drawn in the world with a line-of-sight test; walking down the platform to your seat rather than a cut; rain kept out from under canopies; leaves on the line; recorded or better-voiced announcements (question 3: synthesised for now).
- **Stations and connections**: the walk in for every station from OSM's entrances; choosing a place in a station and walking there; connecting trains' alterations on the boards and announced; Deansgate as a destination.
- **Where things meet**: roads under the line where OSM doesn't tag a bridge; arches on brick and stone road bridges; the skeleton's bridges over the line as overbridges.
- **The network**: the skeleton's platforms and the side the doors open; walks between places in the planner; voices as data; the other trains from the network's patterns; region terrain bases loaded lazily; trams and ferries in the route builder.
- **The Coverage page**: real building numbers outside Britain and Germany, finer scores for sound and secrets, units for the countries the skeleton adds, cross-region links.
- **Riding with others**: station channels, verified names, riding together across walks, connections and any hour.

## On hold: the owner's permission needed

- **Funding** (the owner, 6 December 2026: "don't do anything on funding without my permission"). A standing rule: nothing on funding is built, set up, linked, asked or published by any session without the owner's explicit permission; it stays an idea only (`docs/IDEAS.md`, Funding and marketing).
- **Marketing, where it touches the outside world**: accounts, posting, and analytics on the page wait for the owner's permission in the same way (open questions 21 to 23). Ideas about it can still be written down.

## Checks and process

From `docs/streams/process.md`: the Check workflow runs on every push to `stream/**` and the coordinator's branch (no longer on `main`), in ten balanced browser jobs; the golden views' quick set runs in CI; what's new is one file per entry; coverage is made at build time; packs and the network's index merge by key; `docs/OWNERS.md` lists who owns what; only the ideas stream edits this file and `docs/IDEAS.md`, each stream writing `docs/streams/<stream>.md`; docs-only rounds push at most once a day. The repository is public. Next: rebalance the shards as their minutes drift. *Suggested:* the coordinator publishes the digest each morning with the day's golden report, and a stream changing the look links its own.

## Done

- **Fürth and Nuremberg** (the owner's ask, 29 November 2026): the Rangaubahn from Cadolzburg to Fürth Hbf, most trains ending there as the owner remembers, the trunk to Nürnberg Hbf as its own line, tier 3 from Bavaria's open data; Nuremberg's U1 and tram 8.
- **A connection across countries from the UK** (begun 29 November, riding end to end by 6 December): St Pancras to Paris Gare du Nord through the Channel Tunnel, condensed by rule, the border by rule, the world along the whole line; Manchester and Stockport to Paris ride end to end with the walk from Euston to St Pancras.
- **Cities, the first batches** (29 November to 6 December): the backbone from Manchester; the London lines by Stoke and the Trent Valley; the North West (the airport, Preston, Blackpool, Crewe to Preston); the Manchester link through Piccadilly's 13 and 14 (the owner's real trains); Brighton; Edinburgh to Glasgow; Exeter to Plymouth by Dawlish; Leeds to Bradford and Halifax; the Settle–Carlisle; the West Highland. Calling trains at their platforms (6 December).
- **Europe's skeleton** (30 November to 6 December): 29 countries, sleepers as their own trains, timetabled tourist lines, two-language names in the signs' lead language.
- **Trams and metros** (30 November): by rule from OSM's relations, every tram and metro of Great Britain, Germany and France at tier 0; the icons ridden (London's 11, the Blackpool tram, the Mersey Ferry, the Schwebebahn); metros as cheap city links.
- **The look and the world**: train sheds wider than 45 m as spans side by side, and a station's building over the tracks as a train shed (7 December); local stone by pack (7 December); gardens by the houses' era (7 December); gates and stiles (7 December); the sea from OSM's coastline with beaches, sea walls and piers (6 December, ten coastal lines); trees from the canopy height map (30 November) and by kind (6 December); hedgerows, fences, walls and gardens (30 November); churches with their towers, depots' sheds, fields by the month (30 November); road traffic in one draw (1 December, waiting behind trams 5 December); each region's light, air, ground, weather and local time (30 November to 6 December); moorland by height and the tier-0 sea (1 and 5 December); the outside camera clear of trees and roofs (6 December).
- **By country** (30 November): the train by rule, every operator's livery, boards, signs, platforms, clocks and announcements by country; the best seat, by rule.
- **Artwork** (30 November to 6 December): the poster design system, graffiti's forms and crews, murals from a motif library, open-licence fonts, awnings and neon, colour in the streets, paint on buildings by the line, adverts on bus shelters, street art spots from extracts.
- **The slice polished both ways** (30 November to 6 December; `docs/reviews/slice-2026-11-30.md`): both directions equal, landmark kits, Stockport's closed subway, viaduct piers kept out of the roads, walk-ins at Heaton Chapel and Levenshulme, no one waiting on the passenger's spot.
- **Streaming the journey** (the owner, 30 November 2026: "Can we download in the game instead of everything upfront?"): only what the first view needs before the start screen, the rest streamed during the ride, everything retried and kept on the device (`public/sw.js`); Manchester to Euston on Fast 3G from three minutes and 7.8 MB to 39 s and 2.3 MB; a returning player's start from the device's cache, the Daily journey's fetched ahead. Still to do: the start's squares of buildings made over several frames.
- **Tools**: the route builder in batches with bulk extracts (29 November to 1 December), the Coverage page (29 and 30 November), line strips (30 November), the golden views and the daily digest (6 December), CI on every stream push (5 December).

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
- **Streaming** (30 November 2026): "Can we download in the game instead of everything upfront?" (Done, above).
- **Large ideas** (30 November 2026): "I do like them all": the planet's skeleton, the world built on the device, one world archive, a traveller who stays where they arrive, one world clock, today's weather, the network through time, fixes at the source, open packs (see Large ideas).
- **Rare moments** (30 November 2026): "random rare events, like a school trip boarding the train, or a celebrity, or even a guy trying to make coffee on a London train… we can make references". Seeded, rare things to witness, not story cards; references as nods, never a real person (`docs/IDEAS.md`, Rare moments).
- **References and the real thing** (30 November 2026): "everything should be a reference if we can't use the real thing. In the future we could reach out to local bands to see if they'd like to feature in the game as a poster or a celeb." (`docs/IDEAS.md`, References and the real thing).
- **Icons** (30 November 2026): "if somewhere has an iconic piece of infrastructure or public transport, like the London double-decker red bus, you have to include it, or a line." The one exception to buses being parked.
- **The date and the weather data** (30 November 2026): "the date for the journey should be around the best time to travel to that location as the default, and then the player can pick a season otherwise. we don't need all the data and weathers. just highlights." So the day is the destination's best time (by rule, or its pack's), Spring, Summer, Autumn or Winter on the start screen; and the climate is a few recognisable highlights rather than a full grid (which also answers how wet Manchester should be: drizzly, not a statistic).
- **Artwork and colour** (30 November 2026): "better artwork, posters, graffiti, more colour in the world."
- **Choices on the move** (5 December 2026, relayed by the coordinator): "choices you can make on transport, like go to another carriage, or transfer or anything, for story mode and for regular mode."
- **Any story on the train** (5 December 2026, relayed by the coordinator): "doesn't have to be train stories. could be other stories adapted for the train."
- **Story mode** (5 December 2026, relayed by the coordinator): "to the ideas add story mode. a set of stories based off of novels but on the trains and other forms of transport. murder mysteries, anything." An opt-in mode beside the simulator, never mixed into ordinary journeys; public-domain novels adapted, the rest by reference (`docs/IDEAS.md`, Story mode).
- **A platform for other games** (6 December 2026, relayed by the coordinator): "idea: this game becomes a platform for other different types of games that can build on top of what we've already built".
- **Not only games** (6 December 2026, relayed by the coordinator): "it doesn't explicitly have to be a game either. it could be used for other things."
- **Uses beyond games** (6 December 2026): "what else could the platform be used for (not just a game)" (`docs/IDEAS.md`, Making it a platform, Uses beyond games).
- **Funding and marketing** (6 December 2026, relayed by the coordinator): "what can we use to generate money from it to invest back into it" and "you could easily automate marketing too and then review what works and keep improving continuously" (`docs/IDEAS.md`, Funding and marketing; no money inside the game).
- **Funding needs permission** (6 December 2026, relayed by the coordinator): "don't do anything on funding without my permission." A standing rule: nothing on funding is built, set up, linked, asked or published by any session without the owner's explicit permission; marketing that touches the outside world (accounts, posting, analytics on the page) likewise (On hold, above).
- **Reorder the roadmap** (6 December 2026, relayed by the coordinator): "reorder the roadmap." The order here is the coordinator's proposal, for the owner to change.
- **Stories as templates** (6 December 2026, relayed by the coordinator): "it should be easy to write stories as a template, there's essentially a script with some choices" (`docs/IDEAS.md`, Story mode, Written as a template).
- **Complex stories, checked** (6 December 2026, relayed by the coordinator): "but still allow complex stories and a way to know if there's plot holes or if it makes sense" (`docs/IDEAS.md`, Story mode).
- **A standing cast** (6 December 2026, relayed by the coordinator): "there could be characters that show up regardless of the story" (`docs/IDEAS.md`, Story mode).
- **Funny one-liners** (6 December 2026, relayed by the coordinator): "some of them should be really funny and say some offhand one liners".
- **Wit and rivalries** (6 December 2026, relayed by the coordinator): "or witty, or maybe some of the characters don't like each other and that can have interactions" (`docs/IDEAS.md`, Story mode, the standing cast).
- **The whole cast in ordinary journeys** (6 December 2026, relayed by the coordinator): "yeah they can all be on the regular, not just the funny ones."
- **Contributing** (6 December 2026, relayed by the coordinator): "also I guess for people to contribute if they have their own ideas they will have to a pull request or they can submit an idea or bug too" (`docs/IDEAS.md`, Large ideas, Contributing).
- **The open questions** (7 December 2026, relayed by the coordinator): "you can answer the questions"; the coordinator answered 1 to 19, 24 to 27, 29 to 31 on the owner's behalf (Answered questions, below); 20 to 23 stay on hold for the owner in person.
- **Data that unlocks features** (7 December 2026): "also be thinking how a data source can enable a new or existing feature": each source in the ideas is listed with the features it would feed (`docs/IDEAS.md`, More open data to use, What each source unlocks).
- **More data sources** (7 December 2026): "are there any other data sources we could use? for improving the game, how it look, how it runs, to make it feel more alive?" (`docs/IDEAS.md`, More open data to use).
- **The soundscape** (7 December 2026): "improve the soundscape, it's currently just kind of annoying to have on" (Now, The soundscape, pleasant to leave on).
- **Reusing existing data** (7 December 2026): "also see what existing data sources can be reused within the game for other parts or synergies" (`docs/IDEAS.md`, Reusing the data we already have).
- **Data for the culture** (7 December 2026): "what data can we use to really influence the culture features" (`docs/IDEAS.md`, Data that shapes the culture).
- **More ways to explore** (7 December 2026): "come up with more ways to explore" (`docs/IDEAS.md`, More ways to explore).
- **Thought-out features** (7 December 2026): "now with all these ideas, come up with some thought out features" (`docs/IDEAS.md`, Features, thought through).
- **Publishing:** Pages is on and sessions push straight to `main` in the prototype phase.

## Answered questions

Questions 1 to 19, 24 to 27, 29 and 30 were answered by the coordinator on the owner's say-so ("you can answer the questions"), 7 December 2026, with the defaults as listed; question 31 by the coordinator the same day; question 28 by the owner. The owner may change any. The numbers stay as they were.

1. **A ferry too?** After Brussels.
2. **Dev tools.** Yes, within the rule.
3. **Recorded announcements.** Synthesised speech.
4. **The weather's default.** Keep As it comes.
5. **Share-alike data.** Yes, with credits.
6. **Offline journeys.** Only when asked.
7. **Condensed times.** The shorter timetable.
8. **How short.** As built.
9. **Which large idea first?** The suggested order: the world archive and building on the device first.
10. **Featuring people for real.** After the first shareable release, asked by the owner.
11. **Open fonts.** Yes, as assets, not a code dependency.
12. **Story mode's tone and age rating.** Family-friendly by default, darker ones marked.
13. **Text or voiced.** Written.
14. **How much choice.** No dialogue choices.
15. **Free-standing or a series.** One-offs first, a recurring character later.
16. **The platform: which second game first?** Story mode, built as the first mode through the boundary.
17. **One site or several?** One site with a mode picker until a game needs its own.
18. **Modes from outside?** Not until the boundary and the packs' format are documented.
19. **A non-game use first?** No non-game use yet.
24. **Stories tied to a journey or portable?** Portable by tags, with a named journey for the pilot.
25. **How much story checking before the pilot?** The structure checks plus clue and knowledge checks.
26. **The standing cast in ordinary journeys: how often?** All of them can appear and speak; at most one or two a journey, with a setting to turn chatter down or off.
27. **Do they remember you?** Yes, kept on the device only.
28. **Which licence?** *Answered by the owner:* none chosen yet; contributions wait for one.
29. **When to open contributions?** Idea and Bug issues now; pull requests after the first shareable release and a licence.
30. **Who triages ideas and bugs?** The ideas stream folds issues into the roadmap and ideas each round; bugs go to the owning stream.
31. **The world built on the device: go ahead with stage B?** Yes, on players' devices and in the build tools, once the coordinator has read Mapterhorn's terms: with credit on the page, its PMTiles extracts for bulk use, and the current terrain source kept as the fallback.

## Open questions for the owner

On hold until the owner answers in person (funding and marketing's outside-facing parts; nothing happens until then). The numbers don't change: other notes refer to them.

20. **Funding: which route first?** A supporter link, commissions and grants, packaged editions, paid real posters, prints, or slow-TV video? Default: nothing until you say (your rule of 6 December: nothing on funding without your permission).
21. **Marketing channels.** Which (e.g. YouTube Shorts, TikTok, Instagram, Bluesky, Reddit's rail communities)? Default: nothing set up until you say; then the one or two you choose.
22. **Who presses post?** The owner approving each post, or posting automatically once the format is trusted? Default: owner-approved, and nothing posted until you say.
23. **Analytics on the page.** Is privacy-friendly page analytics (no cookies, no personal data) acceptable, with the saves still on the device? Default: not added until you say yes.
