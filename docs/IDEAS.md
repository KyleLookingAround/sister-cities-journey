# Ideas

A list to pick from; a picked idea becomes a card with an ID in `docs/ROADMAP.md` (R1, R2, …). Each new data source listed with the features it would feed, new or existing), edited only by the ideas stream (other streams' suggestions arrive through `docs/streams/*.md`), grouped by topic (the area reviews' proposals kept as their own lists). Nothing here is promised; the owner moves things into `docs/ROADMAP.md`. Every idea keeps the pillars: first person, the real journey, built from data by rule (`docs/STREAM-BRIEF.md`), phone first, no money or score pressure. One line each; **built** marks what's done, with the date; *(roadmap)* marks what's already planned there.

## Features, thought through (the owner, 7 December 2026: "now with all these ideas, come up with some thought out features")

Seven features that each pull several ideas below into one thing a player would notice, built from data the game has or open data by rule, phone first. Each says what you'd experience, what it's built from, what it costs, a first slice and the open points. Proposals, not decided.

### 1. Go to what you saw

- **You**: look out of the window, see a castle on a hill, tap it: a card says what it is and offers "Go there". The planner makes the trip: off at the nearest station, then the walk or the tram, and you arrive at its gate. Everything you've passed is in "What I've seen", so you can go back to it later.
- **Built from**: "What's that?" labels from the map, Wikidata and the packs; the planner; walk legs and the walkable bubble round stations; the journal.
- **Rules that scale**: anything with a name and a position on the map can be a destination; the nearest station with a walking route under 30 minutes, else a short faded transfer (taxi or bus), as the north star says.
- **Cost**: one ray cast on tap; the label index streamed with the tiles (a few KB a square).
- **First slice**: Stockport to Piccadilly: tap Stockport Viaduct, Hat Works, the Town Hall, Beetham Tower; "Go there" for those within a walk of a station on the slice.
- **Settled** (the owner, 18 December): walks of up to an hour, with skip; beyond that, "Not reachable yet". Mid-journey, you get off where it's nearest. Names only on tap, plus a setting for faint names over the biggest sights. Now R14, in four slices (`docs/decisions/ADR-2026-12-18-go-to-what-you-saw.md`).

### 2. Faces you know

- **You**: the same people at the same station at the same hour every day: the woman with the red umbrella on the 08:12, a guard who knows the line's jokes, a spotter at the platform end. Now and then one says something dry and local; two who don't get on bicker in the vestibule. Ride often and you recognise them; they remember you.
- **Built from**: the crowd (already seeded by trip), a standing cast in the packs (look, temperament, haunts by tags, one-liners by trigger, relationships), the journey beats, the save on the device.
- **Rules that scale**: regulars are a hash of place and hour, not the journey's seed, so they're there whenever you are; the cast comes from regional packs (a Mancunian guard, a Franconian conductor); lines are written, reviewed, rare (one or two a journey), and a setting turns chatter off.
- **Cost**: nothing new to draw (they're crowd figures with fixed looks); a few KB of lines per pack.
- **First slice**: four characters on Stockport to Piccadilly (a guard, a commuter, a spotter, a student), twenty lines each, one relationship.
- **Open**: a voice or captions only (answered: written); how much they remember.

### 3. Match day

- **You**: on a Saturday in the season the train fills at Stockport with scarves; at the station nearest the ground everyone gets off, singing; from the line you hear the roar of a goal; floodlights glow over the terraces at an evening game; the train back is packed and loud.
- **Built from**: the map's stadiums (spots), Wikidata's clubs, colours and grounds, the crowd's demand and its kit, the culture packs' chants as written lines, the soundscape, the calendar (a hash of the week now; real fixtures from an open source if the owner wants them).
- **Rules that scale**: any club with a ground on the map and colours in Wikidata; crowds sized by the ground's capacity where mapped; quieter in the summer break.
- **Cost**: the crowd already draws scarves; floodlights are a few instanced lamps per ground; the roar is one sound.
- **First slice**: Stockport County and the Manchester clubs on the slice and the backbone.
- **Open**: real fixtures or a seeded week (default: seeded).

### 4. One busy world

- **You**: at 08:00 the trains are full, the roads queue at the crossings, windows light up and the stations hum; at 14:00 on a Tuesday it's quiet; on a bank holiday the coast trains fill; in the school holidays commuters thin out; on market day the town square is busy. Everything agrees.
- **Built from**: the crowd's hourly demand as one curve that also drives road traffic, lit windows, the stations' murmur and the soundscape's density; calendars from open holidays and school terms, the map's market hours, the packs' festivals; station footfall (ORR) and road counts (DfT) to scale it by place.
- **Rules that scale**: one function of place, date and hour that every system reads; real counts where open, the packs' rules elsewhere.
- **Cost**: nothing drawn; a small table per place.
- **First slice**: the curve shared by crowd, traffic and lights on the slice, with Britain's bank holidays and school terms.
- **Open**: whether the board says "quiet" or "busy" before you choose a train.

### 5. The line's own weather

- **You**: on a still November morning fog lies in the valley bottoms while the hills are clear; in autumn the train slows through a wooded cutting and the guard apologises for leaves on the line; snow lies longer on north slopes and high moors; in August the moors are purple with heather.
- **Built from**: the terrain (valleys, exposure, height), the canopy's real lineside tree density, the climate's highlights, the season, habitat maps for moor and heath.
- **Rules that scale**: all from data every built line has; the delay from leaves is a seeded draw weighted by tree density near the track, announced in the country's words.
- **Cost**: fog as a height-limited haze (no new geometry); the rest is colour and the sim's speed.
- **First slice**: valley fog and leaves on the line on the Hope Valley and the slice.
- **Open**: how often leaves cause delays (rare, a few minutes).

### 6. Trails

- **You**: pick a trail from the start screen: along the Rhine, to the end of the line, Britain's quietest stations, every great viaduct, across every border. Each is a set of journeys you ride when you like; the journal keeps a page that fills as you go, with a strip of each ride. No score, just a record.
- **Built from**: the network (river and coast corridors by their geometry, branch termini, borders), the corridor features (viaducts, tunnels), station footfall (quietest), the journal and line strips.
- **Rules that scale**: every trail is a query over the network, so new countries bring new trails without hand work; hand-picked trails (Bradshaw's tours) are data.
- **Cost**: a page of data per trail.
- **First slice**: three trails on what's built: viaducts of the North, to the end of the line in Britain, along the coast.
- **Open**: how trails show on the start screen beside the Daily journey and iconic journeys.

### 7. The travel journal

- **You**: a book of everywhere you've been: each journey as a strip of the whole line in the light you had, the photographs pinned where you took them, stamps for borders and great stations, the tickets in each country's style, "What I've seen", the Daily journeys on a calendar, and a map of Europe filling with the lines you've ridden.
- **Built from**: the journal (built), line strips, borders, liveries and ticket styles by country, the network for the map, the save on the device.
- **Rules that scale**: all from what the game already records; nothing leaves the device.
- **Cost**: a strip image a journey (tens of KB, on the device).
- **First slice**: the strip per journey and the map of lines ridden.
- **Open**: sharing a page as an image (the album already shares photos).

## Large ideas

Ideas that shape the whole network or change something fundamental. The owner likes all nine below (30 November 2026); they're in `docs/ROADMAP.md`, Large ideas, each to get a decision record before it's built. Licences are to be confirmed at source before use.

- **The planet's skeleton in one run**: run the tier-0 builder once over the whole OpenStreetMap planet extract, every `route=train` relation in the world, so every mapped railway is rideable at once and the tiers fill in behind; the network stops growing country by country.
- **The world built on the device** (begun 6 December: a decision record proposed, terrain from Mapterhorn first, stage B waiting for the owner): generate tier 0 and 1 on the phone from open vector tiles (OpenFreeMap, already allowed) and open global terrain tiles (the AWS Terrain Tiles, Mapzen's), so only the network and packs are hosted; the 1 GB storage limit stops bounding coverage.
- **One world archive**: if tiles stay hosted, pack them into a single archive read by HTTP range requests (the open PMTiles layout, read by a few lines of our own code, no dependency), so hosting the whole world is one file and a CDN, not millions of objects.
- **A traveller who stays where they arrive**: your journeys chain; the next starts where the last ended, with a home station and a map of where you've been; a free pick stays one tap away, but the default is a life of travel across the network.
- **One world clock**: every train in the network runs on UTC, seeded by the day, so every player everywhere sees the same trains at the same moment; riding with others works on any journey, not only shared departures and the Daily journey.
- **The world as it is today**: real weather now at each place on the line from an open forecast (Open-Meteo, CC BY 4.0), seeded so the day replays the same; the climate's odds stay as the fallback and for other dates.
- **The network through time**: the railways as they were in a chosen year, from OpenHistoricalMap and OSM's disused and abandoned tags, so you can ride the lines Beeching closed or a city before its trams went; the same builder, a date on every corridor.
- **Fix it at the source**: the "looks wrong here" button points to the place in OpenStreetMap, so fixes go upstream and arrive at the next build for everyone, every app; the game improves as the map does.
- **Open packs**: the culture packs and iconic journeys as a documented, checked file format anyone can add to (a pull request with a pack per town), so local knowledge everywhere scales beyond the team.
- **Contributing** (the owner, 6 December 2026: "also I guess for people to contribute if they have their own ideas they will have to a pull request or they can submit an idea or bug too"; the repository is public; a sketch, not decided). Three ways in: an Idea issue form and a Bug issue form (plain questions: what, where and on which journey, the device, a screenshot), with a "report a problem" link in the game's menu that opens the bug form filled in with the journey and seed; and pull requests. A CONTRIBUTING page says what's welcome without code (story files, cast and one-liners, culture packs, fixes to place data, with map fixes sent upstream to OpenStreetMap) and the rules a pull request keeps; the Check workflow runs on pull requests from forks with no secrets; the owner or the coordinator merges. A licence for the code and for contributed writing has to be chosen first: the repository has none (no LICENSE file, no `license` in package.json). Pushing straight to `main` in the prototype phase is for the owner's sessions, not outside contributors.
- **A platform for other games** (the owner, 6 December 2026: "idea: this game becomes a platform for other different types of games that can build on top of what we've already built"). What's built is a reusable base: the real world from open data (terrain, buildings, track, stations), the network and planner, the seeded sim, the transport modes, packs and tags, streaming tiles. Window Seat is the first game on it and story mode would be the second; others could be a driver's cab game, a spotting or geography guessing game, a timetable or dispatcher puzzle, a walking or cycling explorer, The Commute's tycoon on the same world. It asks for a clear boundary between the world and network base and a "game mode" layer (what the player is, the camera, the goals, the panels), modes as data plus a module behind one interface, and the no-money, no-score preference as a rule of the Window Seat mode rather than of the base. First step when picked up: write that boundary down as a decision record and build story mode as the first mode through it, before splitting any repository. Not only games (the owner, 6 December: "it doesn't explicitly have to be a game either. it could be used for other things"): journey previews for people planning or anxious about a trip (see the station, the platform, the change, the step-free route); geography and history teaching along real lines; relaxation and sleep rides, a screensaver or ambient window; slow-TV films and trailers made by the tools; previews for tourism boards, heritage railways and operators; a what-if viewer for new or reopened lines and stations; rehearsing a station walk for accessibility.
- **On a real train** (*not for now*, the owner, 18 December 2026): on a real train, the game uses the phone's location, on the device only, to match you to your line, then shows a strip of the line with your dot and a list of what's coming up (stations, sights with their side, structures, borders), with the 3D window at your real spot one tap away. Through tunnels, on a line kept offline, it carries the dot on at the last speed. A real ride goes in the journal. No timetables and no upload. The owner's one choice so far: when it comes, the strip and the list open first. A design page was made for reference (shared by the coordinator).

## Funding and marketing (the owner, 6 December 2026)

**On hold: the owner's permission first** (except a supporter link, allowed 7 December as an empty slot the owner fills) (the owner, 6 December 2026: "don't do anything on funding without my permission"). Nothing on funding is built, set up, linked, asked or published by any session without the owner's explicit permission; everything below stays an idea only. Marketing that touches the outside world (accounts, posting, analytics on the page) waits for the owner's permission in the same way.

The owner: "what can we use to generate money from it to invest back into it", and "you could easily automate marketing too and then review what works and keep improving continuously." The game's own rule of no money stays: none of this puts money, prices or pay-to-progress inside a journey. Options, not decided:

**Funding**
- **A supporter link** (Ko-fi, Patreon or GitHub Sponsors): supporters named in the credits, and a vote on the next line to build.
- **Commissions and grants**: heritage railways, tourism boards, community rail partnerships and operators paying for their line built to a high standard; accessibility journey previews funded as a public good.
- **Packaged editions** beside the free site: itch.io, Steam and the app stores, the same game offline and installable.
- **Real posters in the poster slots**: local businesses and bands paying for their real poster on their own city's platforms (Featured by invitation, with payment), clearly marked as real.
- **Prints of whole-line strips**: a line's slit-scan strip as a print, made by the tools.
- **Slow-TV video**: whole journeys rendered by the tools as long videos.
- **Avoid**: banner adverts, and anything that sells progress or advantage.
- **Checks before taking money**: every data and asset licence allows commercial use (OSM's ODbL and the CC BY sources do, with attribution; each to confirm); operators' names, liveries and logos as trademarks (liveries as colour only, never logos); fonts' licences.

**A marketing loop**
- **A daily post pack**, made by a scheduled session from the Daily journey with the trailer and golden-view tools: a short clip, a still, the line's strip and a caption.
- **Posted through accounts the owner owns**, approved by the owner at first, automatic later if wanted.
- **Measured**: privacy-friendly page analytics (no cookies, no personal data) and a `?from=` tag on each post's link, counting who arrives and who rides a journey, not just who visits.
- **A weekly review**: keep the kinds of post that bring riders, change the rest, written up so it improves continuously.

### Business-to-business ideas (thinking only, 7 December 2026)

**Ideas only.** The owner: "come up with b2b ideas that could be profitable", and "see what future ideas on the roadmap will enable us to do financially". The funding rule stands: nothing here is built, set up, linked, offered, priced in public or put to any organisation; no contact with anyone outside. Market facts are from general knowledge, not research; anything uncertain is marked *estimate*, and no figures are invented.

**On one screen**

Why this platform at all: any journey, door to platform to door, from open data; first person on a phone; no filming per route; the same journey every time (seeded), so a rehearsal is repeatable. Nobody else offers an exact journey anywhere without a camera crew.

Ranked top five (by how clearly someone has a budget and a saving, against what we'd have to build):

1. **Travel training**: councils, special schools and charities rehearse a person's exact journey before they travel it. A countable saving: each young person who travels independently costs a council less than a taxi to school.
2. **"How to get to us"**: hospitals, universities, venues and big employers send visitors a ride from the nearest station to their door. Fewer missed appointments and lost visitors.
3. **Station accessibility previews**: operators and station owners show each station's step-free route, lifts and changes before someone travels. It meets their accessibility duties, and they already pay for information.
4. **Calm and reminiscence for care homes**: a slow ride from a resident's home town, in their season, with gentle sound. A monthly subscription per home.
5. **Consultation previews**: transport authorities and their consultancies show a proposed station, line or reopening in place. Few buyers, but high value per job.

What unlocks the most money soonest: **R13** (the world built on the device, so any customer's journey works on day one without a build), **R14** (a journey that goes on, to the door), and **R4** (the soundscape: calm matters to care homes and travel training). These don't change the suggested order; they confirm R13 and R14 at the top of Next.

Must be true first: a licence for the code and the content; each data source's terms checked for commercial use (Open-Meteo's live API isn't free for commercial use; the rest so far allow it with credit); operators' names, liveries and logos kept generic in anything paid; and a clear line on accuracy, so a preview is never sold as a guarantee.

**Part 1: the ideas in detail**

Each: what it is; who pays and from which budget; why us; what we'd need; how it might be priced (*estimates*, for thinking only); the risks; the cheapest honest test (desk research and conversations only when the owner allows any).

1. **Travel training** (the coordinator's pick; kept first)
   - *What*: a trainer sets up a learner's exact journey (home stop or station, the change, the platform, the walk at the end) and they rehearse it as often as they like, then on the day.
   - *Who pays*: councils' transport and special-needs budgets, special schools, charities supporting people with learning disabilities, autism or dementia. Home-to-school transport for children with special needs is a large and rising council cost (widely reported; figures to check).
   - *Why us*: any journey without filming; repeatable; on a phone; works for the learner's own route, not a stock video.
   - *Needs*: R14 (door to door, the walk at each end), R13 (any line on day one), a trainer's view (set up a journey, share it as a link), calm sound (R4), bus legs (parked today: the owner's choice; travel training often needs buses).
   - *Price* (*estimate*): an annual licence per council or school.
   - *Risks*: buses are parked; safeguarding and accessibility expectations; the preview must not be relied on as the real timetable.
   - *Test*: ask a few travel trainers whether a rehearsal of the exact route would replace any accompanied trips.
2. **"How to get to us"**
   - *What*: a ride from the nearest station to a hospital's entrance, a campus building, a stadium gate or an office, embedded on their site or sent with the appointment.
   - *Who pays*: hospitals' patient-experience and missed-appointment budgets; universities' open days and international students; venues; employers' relocation and onboarding.
   - *Why us*: the last mile on foot from open data, first person; no film crew per site.
   - *Needs*: R14, the walkable bubble round stations, an embeddable window (the platform's), R13.
   - *Price* (*estimate*): an annual licence per site.
   - *Risks*: the walk's accuracy (works, entrances changing); privacy if linked to appointments (keep it anonymous).
   - *Test*: compare with the maps and videos hospitals already send; ask one patient-experience team.
3. **Station accessibility and wayfinding previews**
   - *What*: each station's step-free route, lifts, ramps, the change between platforms, shown before travel; disruption and engineering-works previews (where the replacement coach stops).
   - *Who pays*: operators and station owners' customer information and accessibility budgets (in Britain they publish accessible travel policies).
   - *Why us*: every station at once by rule from OSM's wheelchair and lift tags, kept current from the map.
   - *Needs*: step-free data checked against reality; real platforms on tier-0 lines (R13); the walk in at every station.
   - *Price* (*estimate*): per network or per station a year.
   - *Risks*: accuracy where someone relies on it; operators' brand rules.
   - *Test*: sample how complete OSM's step-free tags are at fifty stations.
4. **Calm and reminiscence for care homes**
   - *What*: slow rides from a resident's home town, in a season they choose, on a big screen, with gentle sound; the network through time later.
   - *Who pays*: care home groups' activities budgets; dementia charities.
   - *Why us*: any town, not a stock film; calm by design; no live staff needed.
   - *Needs*: R4 (sound you'd leave on), a big-screen ambient mode, the network through time for the past.
   - *Price* (*estimate*): a monthly subscription per home.
   - *Risks*: competing with free videos of train rides; the past needs historic data.
   - *Test*: whether activity coordinators would choose a resident's own route over a free video.
5. **Consultation previews**
   - *What*: a proposed station, line, reopening or bridge shown in place, from the train and the street.
   - *Who pays*: transport authorities, developers and their consultancies' engagement budgets.
   - *Why us*: the surrounding world already built from data, so only the proposal needs adding.
   - *Needs*: a way to add a proposed line or station as data (the what-if viewer), R13.
   - *Price* (*estimate*): per project.
   - *Risks*: bespoke work per job; accuracy claims in a public consultation.
   - *Test*: look at how recent consultations show their proposals.
6. **Tourism boards and rail-holiday sellers**: branded scenic rides of their region's lines as a teaser. *Why us*: any line, seasons, no filming. *Risks*: a crowded market for video, and tourism budgets are small per region (*estimate*). Needs R13 and the scenery score.
7. **Property and relocation**: "your commute from this house" for estate agents and relocation firms. *Why us*: any journey. *Needs*: R13, R14 and an embeddable window. *Risks*: portals build their own; it needs volume. Better as a licence to one portal than many agents.
8. **Museums and exhibitions**: an installation of a line then and now, or a city's network. *Why us*: data-built, through time later. One-off fees; good for profile.
9. **On-train and in-station screens**: operators' onboard Wi-Fi portals or station screens showing what's ahead on the line. Needs operators' agreement; low price per screen (*estimate*).
10. **Education publishers and schools' platforms**: geography and history along real lines. Publishers license content; single schools are small tickets (as the coordinator said).
11. **Slow-TV and calm video licensing**: long journeys rendered by the tools for ambient channels and streaming services. *Why us*: any journey at scale without filming. *Risks*: buyers want real footage.
12. **Journey planners**: "which side to sit" and a ride preview licensed to planners (the coordinator's (e)). *Challenge*: planners rarely pay for content and could add a side hint themselves; demoted.
13. **Research and insurance uses of a seeded world**: synthetic views along real lines for rail vision research, or rehearsing incidents. *Risks*: licensing of derived imagery, a niche market. Last.
- *Set aside* (as the coordinator said): driver route learning (regulated, liability), a general 3D toolkit (crowded), single schools (small tickets).

**Part 2: what the roadmap would make sellable**

| Card | What it makes sellable that isn't today | To whom |
| --- | --- | --- |
| R1 the default journey perfect | A demonstration good enough to show anyone | Every buyer (the first thing they'd see) |
| R2 what looks wrong fixed | Trust: nothing odd in a paid preview | Every buyer |
| R3 the Daily journey checked | Reliable daily content | Care homes, calm channels |
| R4 a soundscape you'd leave on | Calm for hours | Care homes, travel training, calm video |
| R13 the world on the device | Any customer's journey on day one, no build or hosting cost per line | Travel training, "how to get to us", property, tourism |
| R14 a journey that goes on | Door to door, the walk at each end | Travel training, "how to get to us", relocation |
| R8 a world that feels alive | Believable busy or quiet times (rehearse the rush hour) | Travel training, wayfinding |
| R5 the seams | Long journeys across regions, all in detail | Tourism, rail holidays |
| R6 Europe as its own | Other countries' buyers | Tourism boards abroad, rail-holiday sellers |
| R9 story mode | Commissioned stories (a museum's tale, a tourism trail) | Museums, tourism, publishers |
| R10 the first release | A licence and contributions: the legal footing to sell anything | All |
| R7 lines in detail | Showpiece lines | Tourism, rail-holiday sellers |
| R11 one world clock | Shared rides for groups at the same time | Care homes, classes |
| R11 the world as it is today | Today's weather in a preview | "How to get to us", travel training (needs a commercial weather source) |
| R11 the network through time | The past | Care homes (reminiscence), museums, publishers |
| R11 the platform | Other people's modes; an embeddable window | Every buyer; partners building their own |
| Offline journeys (question 6) | Use without signal | Travel training on the day, care homes with poor Wi-Fi |

The two or three that unlock the most money soonest: **R13**, then **R14**, with **R4** beside them. That fits the order already suggested; I'd add only an embeddable window and a trainer's view of a journey to the platform card when R14 lands.

**Part 3: what must be true first**

- **A licence** for the code and for content (question 28, open): without one nothing can be sold or shared on terms.
- **Data terms for commercial use** (from `docs/DATA.md`; each to confirm again before any sale):
  - **Allow commercial use with credit**: OpenStreetMap and its extracts (ODbL; a derived database we publish must stay open, and any customer-specific data built from OSM would have to be shared too); the EA's LIDAR and NaPTAN (OGL); Meta and WRI's canopy heights (CC BY 4.0); LGL Baden-Württemberg (dl-de/by-2-0); Bavaria (CC BY 4.0); Copernicus GLO-30 (free with its credit, including commercially); Natural Earth (public domain); the AWS terrain tiles (credit per source); the fonts (SIL OFL).
  - **To check**: OpenFreeMap (free and open, but heavy commercial use should be confirmed with them or self-hosted); Mapterhorn (each source's own licence, listed in its attribution file); Supabase's free tier for paid traffic.
  - **Restricted**: Open-Meteo's live API is free only for non-commercial use (its data is CC BY 4.0, so the climate table built from it is fine; "the world as it is today" in a paid product would need its paid plan or a self-hosted copy).
- **Operators' names, liveries and logos**: colours only, never logos, in anything paid; operator and station names as facts; some operators may object to their livery colours on a commercial product (to check).
- **Accuracy and liability**: a preview, never a guarantee. Clear wording that times are made up and layouts may change; a "report a problem" route; nothing sold as safety-critical (hence driver training set aside).
- **Privacy**: a customer's journeys (a pupil's route to school, a patient's visit) are personal. Keep "saves stay on the device": a trainer shares a journey as a link that holds no names, and nothing about the learner is stored by us.
- **"Saves stay on the device" in a paid product**: licences can be checked without accounts (a site licence that unlocks a mode on a device or a domain), so the rule can hold; organisation accounts would need the owner's decision.

### Beyond the game: the three assets (thinking only, 7 December 2026)

The owner: "we have a lot of data in one place, and a world mapped from it. think outside the box." The game is one use of three assets:

1. **The fused corridor data**: the map, heights, tree canopy and timetables, and the network as a routable graph with real track, platforms and chainage.
2. **The rules** that turn it into a world anywhere.
3. **A seeded, repeatable simulation** and a renderer that runs on a phone.

The same funding rule applies: writing only, nothing offered or put to anyone. "Edge" says honestly whether we'd beat what exists; often it's "everywhere, at once, cheaply", where incumbents have better data in rich countries.

**What OpenStreetMap's share-alike means for selling** (a general reading of the ODbL, not legal advice; to check before anything is sold):
- A **produced work** (an image, a video, a rendered view, a report, a game) can be sold on our own terms with OSM's credit.
- A **derivative database** (OSM's data changed or combined so it's no longer separable) that we use publicly, including behind a service or to make produced works, must be offered under the ODbL. So selling OSM-derived data itself (a route kit, a risk table) gives no exclusivity: the buyer, or anyone, can have that database openly.
- Data kept **separate from OSM** (our rules, the sim, our own surveys, non-OSM layers held apart as a collective database) stays ours.
- The safe shape is to sell **a service, a rendered product or the work of making it**, and expect the OSM-derived data to be open.

Ranked top five of this strand: the onboard window guide; visibility seconds for lineside sites and scenic scores; route starter kits for simulator and model makers; lineside risk screening where no survey exists; synthetic labelled rail imagery.

| Idea | Rests on | Who might pay | Edge, honestly | Share-alike |
| --- | --- | --- | --- | --- |
| **"What's that out of the window"** for operators' onboard portals and scenic trains: what's passing, on which side, generated for any line from position and side | 1, 2 | Operators (onboard Wi-Fi portals), scenic and heritage trains, tour operators | Real: any line at once, sides computed, no writing per route | A service and produced text: fine; the landmark table built from OSM and Wikidata (CC0) is a derivative database to offer openly |
| **Visibility seconds**: how long each lineside site or view is seen by passengers, by side and speed | 1, 3 | Outdoor advertising owners valuing lineside sites; operators valuing scenic stretches; planners | Real and cheap everywhere; rich-country media owners may have their own counts | Reports are produced works: fine |
| **Route starter kits** (terrain, track, buildings) for train-simulator route builders and model makers | 1, 2 | Hobbyist and commercial simulator studios, model railway makers | Real: route builders spend months on this | The kit is OSM-derived data: ODbL, so it can't be exclusive; sell convenience and support, or make it a free draw for the game |
| **Lineside risk screening**: trees within falling distance of the track, track low by the sea or rivers, steep cutting slopes | 1 | Small operators, lenders, insurers, infrastructure owners abroad | Weak in Britain (the infrastructure owner has far better surveys); real where no survey exists. High liability | Reports fine; a published risk table built on OSM track is a derivative database |
| **Synthetic, labelled images** of real rail corridors in any weather and season, for computer-vision makers (obstacle detection, vegetation, platform safety) | 2, 3 | Rail technology firms, researchers | Partly: road simulators exist, rail ones are rarer (*estimate*); the realism gap is the risk | Images and labels are produced works: fine with credit |
| **True distance and gradient** for any rail journey, for carbon reporting tools | 1 | Carbon and travel-expense software makers | Moderate: others offer rail distances; ours is per real track | An answer service over a derivative database: offer the database openly, sell the service |
| **Sun and glare by seat side and hour**, and solar load along a route | 1, 3 | Journey planners ("the shady side"), rolling-stock makers modelling heat | Real and cheap; small buyers | Produced work: fine |
| **Predicted signal drop-outs** from cuttings and tunnels, so apps fetch ahead | 1 | App makers, onboard content providers | Weak: mobile networks have real coverage data; useful offline | Fine as a service |
| **A light digital twin** for small operators, heritage lines and tramways | 2, 3 | Heritage railways, small tram and light-rail operators | Real for buyers who can't afford bespoke models | Fine as a service and rendered product |
| **Map quality reports**: the gaps our rules trip over, for the map itself | 2 | Map companies that contribute to OSM; the community (goodwill, not money) | Real and unique to our rules | Best given back openly (Fix it at the source) |
| **Culture packs as town-by-rule middleware** for other game makers | 2 | Game studios | Niche; procedural town tools exist | Our packs are ours; the OSM layer under them is open |
| **Access points to the railway** (crossings, footpaths, gates near the track) for emergency planning | 1 | Emergency planners, rail infrastructure owners | Moderate; owners hold their own records | A derivative database: offer openly |
| **Travel-time segments** from line speeds and stops, for logistics and transport planners | 1, 3 | Planners and consultancies | Moderate; real timetables exist where open | Service fine; the speed table openly |
| **Rendered stories for media**: data-journalism views of a line, a reopening, a flood | 2, 3 | News and documentary makers | Real for speed | Produced works: fine |

### The automation lens: customers who can serve themselves (thinking only, 7 December 2026)

The owner: "ideally the first customers are ones you can automate." Every idea from both strands is scored on how far its whole path runs with no person in it: finding us, trying it, generating their product from data alone, paying by card, delivery (a link, an embed, a download, an API key) and support from a page. Still thinking only: anything that sells or contacts anyone stays on hold for the owner.

**What breaks automation**: procurement and tenders; meetings and sales calls; bespoke content per customer; surveyed accuracy; liability that needs a contract.

**Score**: 5 = nobody in the path; 0 = every step needs a person.

| Idea | Score | What breaks it |
| --- | ---: | --- |
| **"How to get to us" embed**: a venue, hotel, hospital department, event or employer types its address, previews, pays monthly, pastes a snippet | 5 | The last walk must be right (entrances change); a wrong entrance needs a quick fix route |
| **Rail distance and gradient API** for carbon and expense tools (an API key by card) | 5 | Needs a hosted service (the game is static); metering |
| **Sun side and glare API** for journey apps | 5 | The same; small buyers |
| **Route starter kit shop**: terrain, track and buildings generated on request and downloaded | 5 | ODbL makes the kits open (convenience is what's sold); format questions |
| **Rehearsal links**: a teacher, parent or charity worker types a journey and gets a link; a school licence by card | 4 | Some schools buy only through procurement; safeguarding questions; buses parked |
| **Care-home subscription** a single home starts itself | 4 | Some homes pay by invoice; needs calm sound and a big-screen mode |
| **Commute-from-this-home widget** for estate agents | 4 | Agents expect portal integrations; address accuracy |
| **Culture packs as middleware** for game makers (a licence download) | 4 | Niche |
| **Signal drop-out or travel-time APIs** | 4 | Weak edge |
| **Visibility seconds**, self-serve per site | 3 | Big media owners buy by contract |
| **Rendered stories for media**, self-serve renders | 3 | Editors want help |
| **Onboard window guide** for operators | 2 | Operators' procurement and integration |
| **Tourism boards and rail-holiday sellers** | 2 | Marketing contracts, brand approvals |
| **Synthetic labelled imagery** | 2 | Bespoke datasets per buyer |
| **Light digital twins** for heritage lines | 2 | Bespoke setup |
| **Slow-TV licensing** | 2 | Broadcast deals |
| **Station accessibility for operators** | 1 | Procurement; accuracy duties |
| **Travel training sold to councils** | 1 | Tenders and procurement (the rehearsal links above are its self-serve tier) |
| **Consultation previews** | 1 | Bespoke per project; meetings |
| **Lineside risk screening** | 1 | Liability and contracts |
| **Museums, education publishers** | 1 | Commissions and contracts |

**Re-ranked by automation and value together** (challenging the coordinator's list, which had the commute widget fifth and no developer APIs):

1. **The "how to get to us" embed.** The coordinator's first; agreed. It's the clearest self-serve buyer with a monthly reason to pay. It needs R14 (the walk to the door) and R13 (any address on day one).
2. **Developer APIs: rail distance and gradient, and the sun side.** Missing from the coordinator's list. Fully automatic, small but real; needs a hosted service and metering. A good second because it rests on data we already have, not on R14.
3. **Rehearsal links**: the self-serve tier of travel training, which proves the case for councils later. Needs R14 and arguably buses.
4. **Care-home subscription**: needs R4 and a big-screen mode, little else. Could come earliest if R14 is late.
5. **Route starter kit shop**: fully automatic, but share-alike keeps the kits open, so it sells convenience. A useful early test of whether hobbyists pay.

The commute widget for estate agents drops to sixth: agents tend to wait for their portals.

**What an automated product needs that we lack**:
- **Checkout and a licence without accounts**: a payment provider that handles tax as the seller of record, and a signed licence link or key that unlocks a mode on a device or a domain, so saves stay on the device. This is a hosted service and a dependency, so the owner decides.
- **Generation limits and abuse controls**: caps per licence, rate limits on any API, no scraping of the hosted tiles.
- **A self-serve preview**: try it on your own address or journey before paying.
- **Terms**: previews aren't guarantees, times are illustrative, layouts may change; refunds; OSM's share-alike and the data credits.
- **A status page and a help page**, so support needs no person in most cases.
- **For APIs**: a small hosted service (the game itself stays a static site), keys and metering.

**The smallest product that would prove people pay**: a "how to get to us" preview for a single address, a station-to-door ride embedded with one snippet, a free preview and a monthly card payment. It needs R14's walk. If R14 is weeks away, the smaller test is the care-home calm window (an existing journey on a big screen with calm sound, R4), sold to a single home by card.

## Making it a platform (the owner, 6 December 2026: "come up with ideas to make this a platform")

How the platform idea above could be built, in pieces that each help Window Seat on its own. Not decided; each would want a decision record.

**The shape of the code**
- **Base and modes**: the world, network, sim, transport and packs move under a base (`src/base/`), each game or use under `src/modes/<mode>/` (Window Seat first, story mode second); the rules check enforces that the base imports no mode and modes don't import each other, as it enforces the four layers today.
- **One mode interface**: a mode is a manifest plus a module: what the player is (a seat, a walker, a cab, a free camera), its camera rig, its panels, its goals if any, its slice of the save, and the rules it keeps (Window Seat: no money, no score); the start screen lists the modes.
- **Journey beats as events**: the sim publishes a typed stream of what's happening (departed, approaching, in a tunnel, at a call, a delay, a view worth seeing, a border); story anchors, the cast's one-liners, marketing clips and any mode subscribe to the same stream.
- **Camera rigs as parts**: the seat, the walk, the outside orbit, a cab, a drone, a fixed lineside camera, each reusable by any mode.
- **Shared services**: the save on the device (a slice per mode), the journal, the standing cast, localisation tables, riding with others, all offered by the base so a mode gets them free.
- **Budgets per mode**: each mode declares its draw-call and triangle budget, and the perf checks run per mode.
- **Versions**: the base has an API version and each mode says which it works with; data files (packs, stories, modes) carry schema versions, as the save does.

**Ways in and out**
- **Deep links to any moment**: `?mode=&from=&to=&seed=&t=` opens any mode at any moment of any journey; the golden views, marketing posts, previews and bug reports all use the same links.
- **An embeddable window**: a web component or iframe (`<window-seat from="…" to="…">`) that a blog, a tourism board or a heritage railway puts on its own page.
- **A headless runner**: the sim and network already run in Node for the tests; a small CLI runs any mode's journey as text (playthroughs for stories, checks for modes, data for videos).
- **The tools as a kit**: the route builder, the line strips, the golden views and the trailer tools documented for mode makers, so they can build a line, preview it and film it.

**Data and community**
- **The data as an open dataset**: the network (the skeleton and built lines), the packs and the tiles published with versions under their licences (ODbL's share-alike asks for this anyway), so others can build on them outside the game.
- **Schemas and a validator**: JSON schemas for packs, stories, the cast and mode manifests, with a validator anyone can run, and a template repository ("make a mode in an afternoon").
- **Data first, code later**: outside contributors add data (stories, packs, cast, lines) from the start; code modes from outside only after review, never loaded from elsewhere at runtime.
- **A mode gallery**: the start screen shows the modes with who made them, the first party's first.

**Uses beyond games** (the owner, 6 December 2026: "what else could the platform be used for (not just a game)"). Beyond the ones already listed (journey previews, teaching, relaxation and sleep rides, slow TV, previews for tourism and operators, a what-if viewer for new lines, accessibility rehearsal):

- *Travel and access*
  - **Travel training**: councils and charities teach people with learning disabilities, autism or dementia to make a journey on their own; rehearsing the real route first, station by station, at their own pace.
  - **"How to get to us"**: a hotel, venue, hospital or stadium sends visitors a ride from the nearest station to its door; match days and festivals send fans the way in.
  - **Disruption explained**: where to find the replacement coach, which platform the diverted train leaves from, shown on the real station.
  - **The commute from a house**: estate agents and people moving see the daily journey from a street before they buy or rent.
- *Work and planning*
  - **Route learning for drivers**: drivers learn a route's signals, speed boards, gradients and stations from a cab view built from the map (operators use filmed cab rides for this today).
  - **Planning consultations**: a proposed building, wind farm, bridge or reopened station shown in place, seen from the train and the platform, for the people who'll live with it.
  - **Station drills**: staff rehearse evacuation routes and crowd flows through a station's mapped ways.
  - **Location scouting**: film and TV crews preview a line's views and stations before a shoot.
- *Map and data*
  - **A quality viewer for mappers**: OpenStreetMap volunteers see their railway, stations and buildings in 3D and find what's wrong (Fix it at the source).
  - **Step-free audits**: each station's step-free routes from OSM's wheelchair and lift tags, shown and checked, gaps sent back to the map.
  - **Synthetic views for research**: labelled views along real lines for research on rail vision, under the data's licences.
- *Media and wellbeing*
  - **Lofi window streams**: a 24-hour live stream of a journey with calm sound, a hugely popular genre, made by the tools.
  - **A virtual window**: a live journey as a video-call background or a screen in a windowless room.
  - **Audiobook rides**: a book read aloud while the journey it describes plays (public domain texts first).
  - **Exercise rides**: a treadmill or exercise bike paired with a journey or an old railway path, the speed set by your pace.
  - **Reminiscence**: the lines people remember, as they were (the network through time), for dementia care and family history: the journey a grandparent made.
  - **Relive a trip**: replay a journey you took, on its date, with its season.
- *Learning*
  - **Language learning on real journeys**: announcements, signs and overheard lines in the language you're learning, with the phrasebook.
  - **How railways work**: signals, junctions, gradients, electrification and timetables explained along a real line.

**First steps, in order**
1. A decision record for the base and mode boundary and the mode interface.
2. Move Window Seat behind that interface with no change a player can see (the golden views prove it).
3. Build story mode as the second mode through it.
4. Deep links to any moment, then the embeddable window.

## More open data to use (the owner, 7 December 2026: "are there any other data sources we could use? for improving the game, how it look, how it runs, to make it feel more alive?")

Sources not used yet, by what they'd improve. Each licence is to confirm at source and credit in `docs/DATA.md` before use; anything non-commercial (NC) or "research only" is left out, since it would block a release or funding later. Already in use, for reference: OpenStreetMap, the EA, Scottish and Welsh LIDAR, Copernicus GLO-30, Bavaria's and Baden-Württemberg's DGM1 and LoD2, Meta and WRI's canopy heights, OpenFreeMap, ERA5 climate, and Mapterhorn (approved).

**How it looks**
- **CORINE Land Cover and Copernicus's high-resolution layers** (tree cover density, imperviousness, grassland; free with attribution): land cover across Europe where OSM is thin, alongside ESA WorldCover (10 m, CC BY 4.0).
- **Sentinel-2 cloudless mosaics** (EOX's 2016 edition is CC BY 4.0; later editions are NC, so not those): a colour sample per region for grass, fields, soil and rock, the "grass from aerial photos" idea from open imagery.
- **Building footprints and heights where OSM is thin**: Microsoft's global ML footprints (ODbL), Overture's buildings (ODbL, already sampled by world-on-device), EUBUCCO's European building stock with heights and ages, the JRC's GHSL built-up height; national models where open (the Netherlands' 3D BAG, swissBUILDINGS3D, France's BD TOPO under Etalab).
- **Building age and importance**: Historic England's National Heritage List (OGL) and other countries' heritage registers, for listed buildings, landmarks and the era of a street (feeding house fronts by era and stations by era).
- **Geology**: the British Geological Survey's 1:625,000 bedrock map (OGL) and Europe's national surveys where open, for stone, cuttings and soil (Stone from the geology, below).
- **Habitats**: Natural England's Living England habitat map and Priority Habitats (OGL), for moor, heath, bog, saltmarsh and woodland kinds; forestry inventories for tree species (the UK's National Forest Inventory under OGL, France's BD Forêt, Germany's Bundeswaldinventur).
- **Britain's open mapping** (OGL): OS Open Greenspace, OS Open Roads and OS Open Rivers to fill gaps in OSM, and OS Terrain 50 as a fallback.

**How alive it feels**
- **Station footfall**: the Office of Rail and Road's station usage estimates (OGL) for crowd sizes and dwell (Crowds by real footfall); equivalents abroad where published.
- **Road traffic counts**: the Department for Transport's annual average daily flows per road (OGL) for how busy the traffic beside the line is, by road and hour.
- **People by place**: census output-area populations (Britain's 2021 census, OGL; Eurostat's 1 km population grid, free), so pedestrians, cyclists and lit windows thin out by real density.
- **Holidays and calendars**: GOV.UK's bank holidays feed (OGL) and the public holidays of each European country (Nager.Date, open), feeding the calendars that drive markets, crowds and decorations; school terms where councils publish them.
- **Wildlife by region**: GBIF species occurrences (CC0 and CC BY records only) for which birds and animals belong where and when (gulls on the coast, red kites in the Chilterns, storks in Alsace).
- **Night lights**: NASA's VIIRS night-time lights (open), for how brightly each town glows on the horizon after dark.
- **Noise**: Defra's strategic noise maps (OGL) and the EU's noise maps, for how loud the soundscape is beside motorways, airports and city streets.
- **Wind farms and power**: the UK's Renewable Energy Planning Database (OGL) beside OSM's generators, for turbines that turn with the one wind.
- **Sounds**: Freesound's CC0 recordings (only CC0, for ambience layers and reference: rain on glass, a station's hall, a ferry's horn), to tune the synthesised soundscape against real sound.
- **Lore**: Wikidata (CC0) for station opening years, architects, heritage and short descriptions; Wikipedia's first lines (CC BY-SA, with attribution) for the loading screen's lore.

**How it runs and how real the railway is**
- **The EU's Register of Infrastructure (RINF)**: the official line data for EU railways (line speeds, electrification, gradients, platform lengths, gauges) where OSM is thin or wrong; licence and access to confirm.
- **National rail reference data**: Network Rail's open reference data (station codes and timing points) and each country's open stops lists, to check station names and codes.
- **Stopping patterns from GTFS** (Germany's DELFI, the Netherlands, Switzerland's open transport data, France's transport.data.gouv.fr, Britain's rail and bus feeds where open): only for which stations a service calls at and how often, never real timetables. The owner's rule is made-up but realistic times, confirmed 8 December: "not the real timetable, don't use that".
- **One archive for the base map**: Protomaps' basemap builds as a single PMTiles file (ODbL data), hosted ourselves, read by range requests (One world archive).
- **Overture's GeoParquet releases** for the build tools: buildings, places and roads as files that are faster to cut by area than OSM extracts.


**What each source unlocks** (the owner, 7 December 2026: "also be thinking how a data source can enable a new or existing feature"). From now on every source is listed with the features it feeds, existing (E) or new (N):

| Source | Features it feeds |
| --- | --- |
| ORR station footfall | E: crowd sizes and dwell by station and hour. N: the "quiet or busy" note on the board before you choose a train; the standing cast placed where it's busiest; rare moments weighted to big stations. |
| DfT road traffic counts | E: road traffic density by road. N: rush-hour queues at level crossings that match the real road; a quiet Sunday morning beside the M60. |
| Census and Eurostat population | E: lit windows and pedestrians by density. N: "Surprise me" weighting towns by size; the value ranking of lines using real population, not the nearest place node. |
| Holidays and school terms | E: calendars for markets, decorations, crowds. N: school-trip rare moments only in term time; quieter commuter trains in the holidays; bank-holiday engineering works with rail replacement. |
| GBIF wildlife | E: animals by place, birds lifting as the train passes. N: a spotter's notebook page for wildlife seen from the window; the soundscape's birds by region and season. |
| VIIRS night lights | E: night windows and street lamps. N: the glow of towns on the horizon at night; the night sky darker in the Highlands, with stars. |
| Noise maps | E: the soundscape's loudness. N: the carriage quieter through countryside and louder by motorways, by data. |
| Wind farm database | E: one wind for everything. N: offshore wind farms seen from coastal lines (Blackpool, the Cumbrian coast). |
| Heritage lists | E: house fronts by era, landmarks. N: stations by era; "What's that?" naming listed buildings; secrets drawn from listed curiosities. |
| Geology | E: local stone by pack. N: stone from the geology everywhere by rule; cutting faces that match the rock; drystone walls in the stone they're built from. |
| Habitats and forestry | E: trees by kind, moorland. N: heather in bloom in August on the moors; saltmarsh and reedbeds by the coast; autumn colour by real species. |
| Land cover and Sentinel-2 colours | E: ground cover by region and season. N: grass palettes from data; tier 0 that looks like the place without a built square (world on the device). |
| Buildings, heights and ages (Overture, EUBUCCO, GHSL, national 3D) | E: buildings where OSM is thin. N: the world on the device's detail pack shrinks; skylines on the horizon from real heights; tier 0 towns at their real height. |
| EU RINF line data | E: line speeds, electrification, the train by rule. N: platform lengths for trains that fit them; gradients felt in the motors and on the walk; "Most scenic" knowing where the line climbs. |
| GTFS stopping patterns | E: service patterns. N: real calling patterns for the skeleton; trains that divide and join, read from shared stops; the Daily journey picking services that really run. |
| Wikidata and Wikipedia | E: loading-screen lore, "What's that?". N: a station's opening year and architect on its name board; lore everywhere so nowhere is blank; story mode's settings checked for period. |
| Freesound CC0 | E: the soundscape. N: per-unit and per-country sounds tuned against real recordings; story mode's ambient beds. |
| Protomaps and Overture files | E: the build tools, tier 0. N: one world archive; the whole planet's skeleton in one run. |

## Reusing the data we already have (the owner, 7 December 2026: "also see what existing data sources can be reused within the game for other parts or synergies")

Data the game already holds, and other parts it could feed. Each reuse costs no new download or licence.

| Data we have | Used for now | Could also feed |
| --- | --- | --- |
| **Corridor features** (viaducts, tunnels, bridges, landmarks with their computed sides) | Skip, condensing, the viaduct's hollow sound, landmarks | One stream of journey beats for every part (story anchors, the cast's one-liners, photo prompts, trailer and marketing clips); "Sit on the left" in the seat choice; the scenery score; golden views picked automatically along a new line |
| **Tracks** (switches, crossings, platforms, signals) | Clatter at points, platform faces, the walk | Signals that respond; driver route learning; how busy a junction is for the scenery score; the "rails splitting under the window" view; trains that divide and join at the right switch |
| **Terrain** (LIDAR and global heights) | Ground, cuttings, rail levels | Motors labouring up gradients in the sound; fog pooling in valley bottoms on still cold mornings; snow lying by exposure; how hard a walk feels; height above the land for the scenery score |
| **Trees and hedges** (canopy, rule-made) | Trees and hedges drawn | Leaves on the line in autumn by real lineside tree density (a slower run and the "low adhesion" announcement where trees really crowd the track); birdsong where woods are near; wind sway with the one wind; wildlife habitats |
| **The sea and water** | Coast, beaches, piers, reflections | Gulls in the sound and sky near the coast; summer crowds on beach-line trains; ferry links where a line meets a port; rare seaside moments; the Daily journey choosing coastal lines in summer |
| **The map's spots** (stadiums, pubs, venues, breweries, markets) | Posters and decals near them, match-day colours | Match-day crowds getting off at the station nearest the ground; the roar of a home goal heard from the line; "What's that?" labels; standing cast placed at their local; market-day crowds |
| **Crowd demand by hour** | Who boards where and when | The same hourly curve driving road traffic, lit windows, a station's murmur level, staff on duty and the soundscape's density, so the whole world agrees on how busy it is |
| **Climate and season** | Weather, dress, foliage, the best time to travel | Birds and insects by season in the sound; decorations by the calendar; wildlife by season; the golden hour for the Daily journey; heather in bloom |
| **Sun position** | Light, shadows | The sunny side in the seat choice ("blinds down on the left"); passengers closing blinds; photo prompts at golden hour; glare across the table on curves |
| **Service patterns and run times** | The timetable, the planner | Story mode's check that scenes fit between stations; the standing cast's regular trains; seat reservations on long-distance services; the 08:12 named in overheard lines |
| **Station place files** (platform counts, walkable areas) | Platforms, walk-ins | How many departures a board shows; a station's crowd capacity; big junctions drawn at their real size at tier 0; journey previews and step-free routes; evacuation drills; where a story hides a clue |
| **Culture packs' phrases and snippets** | Overheard lines, graffiti, posters | The standing cast's one-liners; story dialogue's local flavour; loading-screen lore; marketing captions; the phrasebook |
| **Announcement templates and languages** | Announcements, boards | Subtitles; a phrasebook that fills as you hear words; language learning; story mode's localisation |
| **Borders** | The welcome by country | Passport-style stamps in the journal; the roaming text; time-zone changes; spy-handover story beats |
| **Disruption** (seeded delays and causes) | Late trains, alterations, rail replacement | Story beats (a delay as the moment); the cast's one-liners about it; "delay spirit" rare moments |
| **Liveries, trains, signs by country** | Trains, boards, signs | Tickets styled by country in the journal; journal stamps per operator; trailer and marketing visuals; the Coverage page's country cards |
| **Iconic journeys** | The Daily journey | "Surprise me"; the value ranking's great-route bonus; marketing packs; story mode's pilots |
| **The coverage rubric** | The Coverage page | The build order (gaps weigh in the value ranking); where packs run thin; where the area review looks next |
| **Golden views and line strips** | Regression checks | The picker's "see the line before you go"; your journey as a strip in the journal; the daily post pack; the Daily journey's review the day before |
| **The raw store** | Fetching each source once | The world on the device's detail packs; reproducible builds; data for the platform's open dataset |

## Building the world and network by rule

Data and tools that make every place better at once (`docs/STREAM-BRIEF.md`).

- ~~**Trees everywhere from a global canopy map**~~ Done for tier 1, 30 November 2026 (docs/DATA.md, Trees from the canopy height map). Still open: tier 0, if the map is ever served with CORS in tiles the page can read (a rehost of the squares along a line as the world tiles already are would do it).
- **Ground cover where OSM is thin**: ESA WorldCover's 10 m land cover (CC BY 4.0, to confirm) fills unmapped fields, scrub, wetland and bare rock by rule, so far ground isn't one green outside well-mapped places.
- **Every station in Europe as a place** (mainland Europe's 26,000 stations **built** 30 November from OSM in the skeleton; the Trainline list stays useful for names and codes; Great Britain's **built** 29 November as the skeleton, from OSM): the Trainline stations list (about 30,000 stops, UIC codes, names in several languages; ODbL, so changes are published back) seeds the places registry before each line is built.
- **The train by rule** (**built** in part 29 November, with every operator's livery 30 November: the builder's diesel rule for lines under 90 per cent wired, German regional units and an ICE in DB colours): a generic unit for each country and kind of service, chosen from the corridor's `electrified` and line speed and the service pattern (diesel where there's no wire, double-deck where the country's regional trains are), until a real unit is drawn; no more Class 323s in France (France's TER units and the Alps' metre-gauge units by rule too, 29 November: a grey TER with a blue band, the RhB's red).
- **Scenery scored by rule**: the builder scores each stretch (water in view, height above the land around from the terrain, viaducts, landmarks, open views) so Skip, condensed stretches, "Most scenic" and "sit on the left" all come from one score, never hand marking.
- **Metros in daylight** (new): the stretches where a metro comes out onto a viaduct by a landmark (Paris 6 by the Eiffel Tower, built; Paris 2, Berlin's U1 over the Oberbaum Bridge, Hamburg's U3 by the harbour) scored as highlights by rule, from the tunnel's end and the landmarks in view.
- **Metros are cheap to build** (**built** 30 November: any metro or tram relation builds with one command; Nuremberg's U1, Paris Métro 4, Metrolink, Supertram): an underground line needs almost no world tiles (a tunnel, stations by rule from OSM's `railway=subway` and platforms), so U-Bahn, Métro and Underground lines can join big cities to their main stations at a fraction of a surface line's cost (Fürth Hbf's U1 stop is the first).
- **Build order by value** (**built** 30 November: skeleton lines ranked by value per megabyte, `docs/ROADMAP.md`): a tool ranks unbuilt lines by places gained, scenery score and tile size per km, so the builder's next batch adds the most journeys per MB (branch lines like the Rangaubahn score well).
- **Skeleton countries in order of the map's quality**: measure per country how many stations sit on an OSM `route=train` relation, and run the skeleton builder for the best-mapped first (Germany, Switzerland, the Netherlands likely).
- **The area review as a sweep** (in part 30 November: `tools/linestrip.mjs` shows a whole line as contact sheets and slit-scan strips; the flagging is still to do): every newly built line gets the review's six moments shot by the tools at low resolution, with a contact sheet and the obvious faults flagged (British trains abroad, blank windows, wrong palette), before anyone looks.
- **Pack drafts from Wikidata**: a tool drafts a region's pack (clubs and their official colours, recurring festivals with their dates, venues, local words with glosses) from Wikidata and OSM for a person to trim, so a new region starts from more than the country pack.
- **Where packs run thin**: a report over every built line of the stretches that only the country pack covers, so pack writing goes where journeys are.
- **Lore for every place**: the loading screen's local lore and "What's that?" fall back to a place's Wikidata description where no pack has a line, so nowhere is blank.
- **A storage meter on the Coverage page** (**built** 30 November): how much of the hosted 1 GB the built lines use, and what the next batch in the ranking would add.
- **The route builder** (**built** 29 November; batches and trains running on across corridors **built** 29 November).
- **Photo-checking**: shots from the same place as a geograph.org.uk photo, side by side.
- **A data health page and tiers on a map** (the Coverage page **built** 29 November): guessed heights, features from memory, each region's tier *(roadmap: provenance)*.
- **"This looks wrong here"**: a button that saves the place and a note on the device, so the worst places are fixed first.

Sources: canopy heights, registry.opendata.aws/dataforgood-fb-forests; the stations list, data.gouv.fr/datasets/trainline-libere-les-gares-europeennes (ODbL, semicolon-separated). Each licence to be confirmed at source and written into `docs/DATA.md` before use.

## Area review (round 1, 29 November 2026; docs/reviews/areas.md)

Findings from the region-by-region review too big for a small fix: region, finding, the rule proposed, priority.

- **Albula line, high: Swiss towns in red brick and slate.** The hosted world tiles predate a Swiss palette (now in `tools/osm-to-world.mjs`). Rule: rebuild `thusis-st-moritz`'s world tiles and upload them.
- **Béziers, medium: half the roofs slate-blue.** The hosted `beziers-agde` tiles have about half their roofs slate (a count of one square: 54 render and slate, 47 render and tile), but the FR palette gives Roman tile to 95 per cent. Rule: rebuild the line's world tiles with the current tool.
- **Channel route, medium: Eurostar as an 8-car generic train with one language.** Eurostar's e320 sets are 16 cars and announce in English and French on every train. Rule: operator defaults in the builder's units table (Eurostar: 16 cars), and announcements in each language an operator's data lists (`lang` as a list), a cross-border operator speaking both.
- **Fürth and Nuremberg, medium: the same train two ways.** RE services to Würzburg, Bamberg and Erfurt run as a FLIRT on the Fürth corridor and as a two-car LINT on the Cadolzburg one, because the unit is chosen by the corridor's wire, not the stretch the train runs (and "Würzburg Hbf" and "Würzburg Hauptbahnhof" are both headsigns). Rule: choose the unit by the electrification of the train's own calls, and normalise headsigns to the place's name.
- **Albula line, low: the Glacier Express as a Capricorn.** St. Moritz to Zermatt is the Glacier Express (locomotive and panorama coaches), shown as an MGB Capricorn. Rule: a named-train exception in data (unit and livery) on the pattern, as for any named train.
- **Béziers, low: TER Provence-Alpes-Côte d'Azur on Narbonne to Avignon.** OSM's operator tag says so, but the Languedoc trains are TER Occitanie (liO). Rule: France's TER operator by the region the train mostly runs in, OSM's tag a fallback.
- **Béziers, low: green lawns where vines grow.** The Languedoc plain is vineyards (bare rows in November), drawn as grass. Rule: OSM's `landuse=vineyard` as its own ground cover (rows, brown in winter), and in the tier-0 build style.
- **Channel route, low: Kent has only the country pack.** Rule: a `gb/south-east` pack (Kent: oast houses as a build note, hop festivals, the Garden of England), like the new `fr/hauts-de-france`.
- **Every region, low: tall trees right beside the line in Germany.** A conifer can still stand 5 m from the track in Franconia, its trunk close to the window. Rule: grow the clearance with the tree's height (no trunk within its own height of a main line, as lineside vegetation rules do).

## Area review (round 7, 5 December 2026; docs/reviews/areas.md)

- **Every line, medium: the Outside camera inside a tree.** On Settle to Carlisle, alongside at two thirds, a conifer's crown fills the view. Rule: the camera keeps clear of tree crowns as it does of the ground (the near trees are already placed by chunk in src/render/buildings.ts; a query of the crowns within a few metres of the camera, then pull in along the line to the train or rise over them). Owner: the camera's stream (or this one).

## Area review: the trailer (30 November 2026; docs/reviews/trailer-2026-11-30.md)

The top five changes that would most lift how the whole game looks, from the first trailer, each with the stream that should own it:

1. **Ground cover with variety** (world/terrain): fields by season and region (ploughland, stubble, pale grazing, vines, moor and heather by height, dry grass in a Mediterranean summer), a close-up texture on grass, and the green toned down; the lower half of most daytime frames is one lawn.
2. **Trees that read as trees** (canopy/foliage): crowns by kind (broadleaf, conifer, poplar, olive), woods with edges rather than even dots, bare or bronze by season and snow, a snow cap on conifers rather than white wedges.
3. **Light by place and season, exposure matched inside and out** (lighting/climate): stronger, warmer sun in the south and in summer, real shadows at midday, the carriage interior's exposure held to the view so the window isn't a dull hole in a white frame, a little ambient on night ground.
4. **Water as water** (world/terrain): darker, reflecting the sky, at its own level with a shoreline, so the Mersey, lochs and the sea stop reading as pale tiles or blue walls.
5. **House fronts with variety close up** (world/buildings): window size and rhythm, sills, doors and roof tones by the region's pack, so a street seen from the seat isn't one box repeated.

Also: life between towns (traffic, people, gates and animals; the life stream), falling rain that reads as streaks outside (climate).

## Area review (round 5, 30 November 2026; docs/reviews/areas.md, the line strips)

- **Greater Manchester, high: garden fences across the lineside.** From the seat between Heaton Lane and Crossley Road, long close-board slabs run across the grass between the line and the houses, and some panels stand askew on slopes. Rule: a back fence stops at the railway's own boundary (the line's fence or the formation's edge), and a panel follows the ground's slope rather than standing level on a corner.
- **Albula, medium: green crowns in the snow.** Above Bergün the broadleaf crowns and bushes stay summer-green while snow lies. Rule: where snow lies (the climate's cover), the share of green broadleaves goes to bare or bronze, as late November already does lower down.
- **Albula, medium: green bands along the line through the snow.** From high, the ground either side of the track shows olive-green streaks: the formation's carved slopes on 30 m terrain are steeper than snow holds. Rule: ease the formation back to the survey over a distance that grows with the ground's slope, so no cut or fill is steeper than about 40 degrees, as built cuttings are.
- **Cadolzburg to Nürnberg, high: the first 10 km can't be ridden.** The chosen train's calls up to Fürth-Dambach fall before the journey's start (Cadolzburg departs at -1017 s), so the ride opens with the train already 10.4 km away. Rule: the journey starts at the chosen train's departure from the passenger's first station; a check over every built pair that the first call's time is not negative.
- **Skeleton lines by water, high: shores as sheer blue walls.** Along Loch Eil on the West Highland the ground at the shore rises near-vertically, painted as water. Rule: tier-0 ground eases to the water's level at a mapped shore (water at sea level or the lake's surface, no faces steeper than the slope the DEM shows), checked by a strip of every coastal skeleton line.
- **Skeleton timetables, low: no time for the last run.** Morar to Mallaig takes 0 s. Rule: every run between calls takes at least its distance at the line's speed.
- **Peak District, medium: no moor above Edale.** The Hope Valley from high is lawn green to the skyline; Kinder's moor is heather and peat. The Highlands' moor rule (round 2) by height for England's uplands too.

## Area review (round 4, 30 November 2026; docs/reviews/areas.md)

- **London's 11, high: the top-deck seat looks at a red wall.** From the seat beside County Hall the view out of the window is the bus's own red side panel (the glazing doesn't line up with the seat, or the seat sits behind a pillar), though the bus from outside shows its windows. Rule: the bus's seats from the same window list as its glazing, as the trains' are (`src/sim/units.ts` seatsOf), so every window seat has glass beside it.
- **Paris Métro, medium: stations as bare grey boxes.** Gare du Nord's Métro platform is plain grey walls and a dark vault. Rule: a metro style by network in the sign styles (Paris: white bevelled tiles, the vault lit, enamel name plates in dark blue with white letters; London: the line's colour band), drawn by rule for every station of that network.
- **Sheffield, low: Supertram in railway colours.** The tram is drawn white with a blue and red band; Supertram's Stagecoach livery is blue, red and orange. Rule: Supertram's operator in `src/data/countries/liveries.json` (and each tram network's).
- **Trams, low: tram stops drawn as railway platforms.** Blackpool's Promenade stops have tactile strips and a yellow line at a full railway height. Rule: a tram stop's platform low (about 300 mm over the rail), its edge a white line and no yellow, by mode.

## Area review (round 3, 30 November 2026; docs/reviews/areas.md)

- **Euston, Leeds, Paris Nord, high: big termini as country halts.** Running into Euston shows a cream cottage on a grassy bank beside a brick-faced platform; Leeds and the Gare du Nord arrive in the open, with no roof over the platforms. Rule: a terminus or big station takes its trainshed and concourse from OSM (`building=train_station`, the roof over the platforms, `railway=platform` count), and the world tool keeps the station's own block rather than the houses OSM maps nearby.
- **Every line, medium: the Outside camera behind buildings.** Alongside near Sankey on the way to Liverpool sat behind a block's wall. Rule: pull the camera in along its line to the subject until it's clear of the near buildings' boxes (the chunk's pieces are already in memory), or rise over them as the tunnel rule does.
- **Every pack, low: landmark chatter anywhere.** "Lueg, de Landwasserviadukt!" is overheard at the Runplanas-Tunnel, long before the viaduct. Rule: a snippet that names a landmark carries its feature (`near`), and is said only within a few minutes of it; the rest stay timed by the seed.
- **Northern France, low: lawn-green fields in late November.** The Picardy plain on the way into Paris is one bright green; in winter most of it is ploughed brown or pale stubble. Rule: farmland's colour by season and region (a pack value), so arable country goes brown in winter.

## Area review (round 2, 30 November 2026; docs/reviews/areas.md)

- **Wales and Scotland, high: names in one language only.** Running-in boards show "Cardiff Central" alone, not "Caerdydd Canolog", and "Fort William" without "An Gearasdan"; `tools/build-network.mjs` folds `name:cy`, `name:gd`, `official_name` and `alt_name` into one untagged `alt` list. Rule: keep each language's name tagged (`names: { cy, gd }`), and draw boards bilingual by region (Welsh and English in Wales, Gaelic under English in Scotland).
- **Wales, high: Transport for Wales speaks only English.** TfW announces in Welsh and English. Rule: an operator's or region's languages as a list in the announce templates, a `cy-GB` template beside `en-GB`.
- (**Fixed** 5 December for tier 0: lochs, lakes and sea level under OpenFreeMap's water; built lines still lack the coastline, round 8.) **Every skeleton line, high: no sea.** St Erth to Carbis Bay runs beside the Hayle estuary and St Ives Bay, drawn as woods and a road. Rule: OpenFreeMap's water layer (sea, estuaries, lakes) as ground cover for tier 0, as the built lines have.
- **Scotland, medium: lowland fields in the Highlands.** Even with the Scotland pack's dykes and plantations, the West Highland is moor, bog and bare mountain. Rule: ground cover by height and latitude for tier 0 (moor above the tree line, heather brown in winter), from the DEM, with OSM's `natural=heath`/`moor`/`bare_rock` where it has them.
- **Every skeleton station, low: the passenger waits behind a shelter.** At Llandudno the first view is the inside of a glass shelter. Rule: choose the waiting spot clear of platform furniture by a metre or two.
- **London, low: Clapham Junction arrives among semis.** The biggest junctions are drawn as a two-platform halt with houses round it. Rule: a station's platform count and size from OSM's platforms (or its route count) for tier 0, so a big junction has its many faces.

## Being there

- **The window is alive**: rain beading and streaking sideways with speed (**built** 28 November: rain on the window), condensation you wipe with a drag, your reflection at dusk (**built**: night windows mirror the carriage), sun sweeping across the table on curves, steam off a coffee.
- **The carriage as a place**: a newspaper left on a seat (**built** 29 November, from the packs); a coffee cup that trembles, a phone charging, a bike in the vestibule, a dog under a table.
- **Tunnel moments** (tunnels drawn and dark **built** 29 November): the ears pop, the window turns to a mirror, the lights flicker, the sound closes in.
- **Head out of the window** on heritage stock, or **stand in the vestibule** by the door window.
- **The best seat, by rule** (**built** 30 November, offered on the start screen): the seat choice offers the seat people race for: the top deck's front on a double-decker bus or train, the front window of a driverless metro (the DLR, Paris 1 and 14), the back window of a tram, the panoramic car.
- **The tunnel draught** (new): on a metro platform, a rush of warm air and a rising roar before the train's lights appear, the posters fluttering.
- **Walk the train** (carded as R27, 18 December): to the café car, the quiet coach, first class you can't sit in, the cab door's window.
- **Ride in the cab view**: a front seat where the train has one (some Swiss and German units, the DLR), or behind the driver on a tram.
- **The platform as a place**: pigeons, a vending machine, the yellow line, the wind as an express runs through, a board that clicks over.
- **Real station clocks**: the platform clock shows the game's time; hang around and watch the minute hand.
- **Breathing scenery**: chimney smoke in winter, washing on Saturdays, floodlit matches, busy allotments on Sunday morning *(roadmap: places that feel alive)*.
- **Your own reflection**: the look you chose for your figure shows faintly in the dark window at night and in a passing train's glass.

## The real line, closer up

- **Lineside furniture from data**: signals (**built** 29 November, from OSM), mileposts every quarter mile, speed boards, AWS magnets that clunk, OLE mast numbers.
- **Trains passing the other way** (**built** 28 November: the other trains, passing and overtaking); a Pendolino tilting past.
- **Freight**: a container train on the slow lines, a stone train, the yellow measurement train now and then.
- **The view down the hill**: the town's roofs dropping away off a viaduct; a city's towers growing as the line curves in.
- **Gradient and curve you can feel**: the camera leans on curves, motors labour up banks, the brakes bite before the terminus.
- **Points and crossings**: the clatter through junctions and throats, the rails visibly splitting under the window (**built** 29 November: every switch drawn from OSM).
- **Real bridge names** on overbridges from OSM `name` and `bridge:name`, shown only if you look.
- **Signals that respond**: OSM's signals (drawn) show aspects from the seeded block occupancy: red behind the train ahead, double yellow, then green as you pass; same seed, same aspects.
- **Reflections in still water** (new, 5 December; water now reflects the sky): the train, a viaduct's arches and the lit windows at night mirrored in canals, docks and the sea at Dawlish, from the same reflection by rule.

## Things to do from your seat

- **Photographs, the album and postcards** (**built** 28 November: camera, album, share); next, a photo opens the game at that moment of the trip as a link.
- **The ticket and the guard** (**built** 28 November); railcards and seat reservations as texture.
- **The map of the line** (**built** 28 November: the strip map in the journal); a live one with the train's dot, tap a station for a line about it.
- **"What's that?"**: tap anything out of the window for a one-line label from the map, Wikidata or a local pack; everywhere at once.
- **Spotter's notebook**: unit numbers seen, signal boxes, stations passed; a page per route like an Ian Allan book.
- **Listen in** (**built** 29 November: overheard snippets in the local phrasing, from the packs).
- **Read**: public-domain travel writing and Bradshaw's guides about the places you're passing.
- **Headphones mode**: the train dims and a calm soundtrack built from the wheels' rhythm plays.
- **"Sit on the left for the viaduct"**: the seat choice says which side has more to see, from the landmarks' computed sides and the scenery score.

## Time and conditions

- **The real sun and moon** for date and place; long winter shadows; a low sun flaring off windows.
- **Weather from climate** (**built** 28 November for Manchester's November); every region's climate as data, the mistral at Béziers, Neckar valley fog.
- **Leaves on the line**: a slower autumn run and a "low adhesion" announcement.
- **Seasons from the calendar**: blossom in April, autumn colour in October, snow on high lines in January, Christmas lights in December *(roadmap: calendars as data)*.
- **Any day, any time** (**built**: the time of day 28 November; the season, defaulting to the destination's best time, 30 November); late-night and dawn crowds differ.
- **Disruption, gently** (**built** 28 November: seeded delays, alterations, rail replacement, missed connections); a signal check that holds you on a viaduct for a minute.
- **Every region's own weather** (**built** 30 November, as highlight anchors blended by distance, not a full grid): the climate's odds (cloud, rain days, fog, snow) for each region and month from Copernicus ERA5 monthly averages (open, with attribution; to confirm), so the Alps and the Languedoc stop getting Manchester's November.
- **Weather that changes along the way** (**built** 30 November): on a long journey the sky follows each region's climate as the train crosses them (rain leaving Manchester, sun at Euston), joined smoothly through the condensed stretches.
- **Now**: a start option that takes the device's date and time, so the light, the season and the trains match your own moment.
- **The golden hour on great lines** (new): the Daily journey and iconic journeys set by default to leave so the best stretch (the scenery score's peak) comes at the low sun, the light the art direction (`docs/ART.md`) is built for.

## Stations and connections

- **Platform alterations and missable connections** (**built** 28 November); running for it (a quicker walk, heavier breathing) or relaxing.
- **Station interiors** (**built** 28 November: Piccadilly's concourse); St Pancras's Betjeman statue, Gare de Lyon's Le Train Bleu clock.
- **Departure boards and station signs in each country's style** (**built**: signs and platforms 29 November, boards and announcements by country 30 November); boards still British everywhere: UK dot matrix, French split-flap, DB white on blue.
- **Buy a drink**: a coffee from the trolley or kiosk, the ritual with no money shown.
- **Station pianos, dogs and buskers**: Piccadilly's and St Pancras's pianos.
- **A ticket from the machine on the walk in**: tap the ticket machine in the concourse and the journey's ticket prints (no money shown), the ritual before the barriers.
- **Crowds by real footfall**: each station's crowd and dwell sized from the ORR's open station usage estimates in Great Britain (and the country's equivalent elsewhere), so the skeleton's busy stations feel busy without hand tuning (new, 30 November).
- **Stations by era** (new, after house fronts by era): station buildings and footbridges styled by when they were built (Victorian brick and iron, interwar Art Deco, 1960s concrete, glass of the 2000s), from OSM's `start_date` or the town's age, by rule.

## Beyond the station and the track (30 November 2026)

Ways to explore off the train that keep the owner's rules: first person, built by rule from open data, and cheap enough for a phone. Street-level detail only inside a walking bubble round where you are, streamed like the tiles; fixed-route rides (funiculars, cable cars, boats) through the same pipeline as rail; no roads to drive (buses stay parked).

**On foot**
- **Step out of the station**: every station gets its forecourt and a bubble of about 400 m to walk in: OSM's footways, streets and squares, buildings from OSM or OpenFreeMap with shopfronts named from OSM's `shop` tags and the packs; the bubble grows with the tier.
- **Watch your train from the viewpoint**: walk from the station to OSM's `tourism=viewpoint` by a famous structure (Glenfinnan, Ribblehead, the Landwasser Viaduct, Stockport Viaduct from Mersey Square) and see the next train cross: the reverse of the window seat.
- **Station to station walks**: from rural stations, follow footpaths (OSM's paths and England's open rights of way data) over stiles and fields to the next station or a pub, a real walkers' genre; open country is cheap to draw.
- **Walk instead**: the planner offers a walk when two stations are near (Piccadilly to Oxford Road, St Pancras to Euston, Fürth's stations), through the streets between them.
- **To the landmark**: from the station to the place it's known for (a cathedral, a castle, a pier, a stadium), the landmark hand-checked, the way by rule.
- **Seafronts and piers** (the sea, beaches and piers drawn from the map **built** 6 December; walking them still to do): from seaside stations (Blackpool, Llandudno, St Ives), the promenade, the pier (OSM `man_made=pier`), the beach, the tide in or out by the clock.
- **Market day in the square**: the town round the station on its market day and festival days, from the calendars.
- **A few doors to go through**: a café, a pub, a museum foyer by the station, as generic interiors by kind from the packs; buy a coffee as a ritual, no money shown.
- **Old lines as paths**: walk or cycle a closed railway that's now a path (OSM's disused railways tagged as cycleways), a corridor as cheap as a live one, and a way into the network through time.

**Other fixed-route rides** (they fit the railway pipeline)
- **Funiculars and cliff railways** (OSM `railway=funicular`): Aberystwyth, Scarborough, Lynton and Lynmouth, Montmartre, Zürich, Budapest's Castle Hill.
- **Cable cars and gondolas** (OSM `aerialway=*`): the Thames cable car, Barcelona's Montjuïc, Alpine lifts from mountain stations (on from the Albula and the Bernina). Thought through below (Cable cars, the owner, 20 December).
- **Heritage railways** (OSM's preserved lines): steam, slam doors and the window you can put your head out of.
- **Trams in the street** (new): cars waiting at a tram's junction, people stepping back at the kerb, the tram's bell by network (from the sound packs), the wires' hum overhead.
- **Commentary on sightseeing rides** (new): on the Mersey Ferry, the 11 bus and cable cars, a guide's lines pointing out what's passing (the Three Graces, Big Ben, the Liver Birds), from "What's that?" labels and the packs.
- **Seaside trams and little lines**: the Blackpool tram (**built** 30 November, along the Promenade), Volk's Electric Railway at Brighton, pier trains.
- **Boats on fixed routes**: the Mersey Ferry (**built** 30 November, Pier Head by Seacombe to Woodside; a reference to the song is welcome), Thames river buses, canal trips, Swiss lake steamers, Lake District launches, harbour ferries; ferry legs, short.

**Finding things to do**
- **A map of what's near**: when you step out, the places worth walking to (viewpoints, museums, castles, parks, pubs, the beach) from OSM, with the distance and a line of lore.
- **Famous photo spots**: where Wikimedia Commons has many geotagged photos near a station, a spot worth walking to (open metadata, counted by the tools), so the best views are found by data, not by hand.
- **A day out**: plan a day of train, walk, tram, funicular and back, all in first person, the journal showing the day as one page.
- **Get off anywhere**: step off at any call, with the bubble loading during the dwell, and pick up a later train.

**More ways to explore** (the owner, 7 December 2026: "come up with more ways to explore"). All seeded, first person and by rule; trails are suggestions with a journal page, never a score.

*Wandering*
- **Go to what you saw**: tap a landmark, a castle or a beach from the window and the planner makes a journey to it: off at the nearest station, then the walk or the tram.
- **Next train out** (in part 7 December: you stay on the platform when you arrive, with the next trains from there): at any station, take whatever leaves next, wherever it goes; a wander that chains one train after another, the day building as it goes.
- **A rover day**: a region's day rover (a ticket as texture, no money): hop on and off anything in the region, the journal drawing the day's route.
- **A map to roam**: a pannable map of the network where any station is a tap away by the trains that really reach it, the lines you've ridden drawn bolder.

*Trails by rule*
- **Follow a river or a coast**: journeys chosen by the map along a river's valley (the Rhine, the Neckar, the Mersey) or a coastline (the Cambrian Coast, Dawlish, the Côte Vermeille), stitched across changes.
- **To the end of the line**: every branch terminus as a destination: the buffers, the sea, a village at the end of the world (from the network's dead ends).
- **The quietest stations**: request stops and the least-used stations by the ORR's footfall (Berney Arms, Dovey Junction), a trail of the most remote places a train still stops.
- **Great stations**: the termini and stations on the heritage lists, explored on foot (St Pancras, Antwerp Centraal, Milano Centrale).
- **Viaducts and tunnels**: every great structure on the network from its features, longest, highest and oldest first.
- **Across every border**: border-hopping journeys, a stamp for each crossing.
- **Bradshaw's tours**: the routes in Bradshaw's 1860s guides (public domain), ridden as they are now, with Bradshaw's own words about each town.
- **Ghost stations**: closed stations and abandoned platforms glimpsed from the train (OSM's disused stations), with what they were, and the network through time later.

*Time and weather*
- **Chase the sunset**: a journey chosen to reach the coast or a viewpoint at sunset, by the sun's position.
- **Chase the snow**: go where it's snowing today (the world as it is today), or where the season's at its best.
- **A season slider**: replay a journey you've made in another season and watch the same line change.

*On foot and on water*
- **National trails**: long-distance paths that cross the railway (Natural England's national trails, OGL), walked from one station to the next.
- **Towpaths**: walk a canal from one station to another, narrowboats moving beside you.
- **Interchanges as places**: wander a big interchange's passages, stairs and concourses (King's Cross St Pancras, Châtelet), from their walkable data.
- **To the buffers**: at a terminus, walk the platform to the train's cab end and the buffer stops.

*Remembering*
- **What I've seen**: every landmark, viaduct and town passed is noted automatically with its lore, so you can come back to any of them (Go to what you saw).


## Icons (the owner, 30 November 2026)

The owner: "if somewhere has an iconic piece of infrastructure or public transport, like the London double-decker red bus, you have to include it, or a line." Each place's icons go in its pack as `icons` (seen where they'd be, and at least one line to ride), with Wikidata and OSM to help find them (`route=bus` relations, `railway=funicular`, `aerialway`, notable bridges) and a person to choose. A list to start from, to check before each is built:

Built so far (30 November): Wuppertal's Schwebebahn, London's red bus (the 11, Waterloo to Victoria, top deck front seat), the Metrolink, the Blackpool tram and the Mersey Ferry, with each place's icons listed in its pack.

- **Great Britain**: London's red double-decker (and black cabs, the Tube roundel at every entrance), the Blackpool tram and Tower, the Mersey Ferry, the Glasgow Subway, the Tyne bridges, the Forth Bridge (on the line itself), the Great Orme Tramway at Llandudno, the Isle of Man's steam and electric railways, the Snowdon Mountain Railway, Brighton's Volk's Electric Railway, the Solent hovercraft (the world's last passenger hovercraft service), the transporter bridges at Newport and Middlesbrough, the chain ferries at Torpoint and Sandbanks (new).
- **Europe**: the Wuppertal Schwebebahn, Lisbon's tram 28 and the Santa Justa lift, Venice's vaporetti and gondolas, Amsterdam's canal boats and its bikes, Istanbul's Bosphorus ferries and the Tünel, Budapest's yellow trams and Chain Bridge, Prague's trams, the Paris Métro's Art Nouveau entrances, Swiss PostBus over the passes, Bergen's Fløibanen, Barcelona's Montjuïc cable car.
- **Further**: San Francisco's cable cars, New York's yellow cabs and subway, Hong Kong's Star Ferry, Peak Tram and "ding ding" trams, Tokyo's Yamanote line, Sydney's ferries and Harbour Bridge, Wellington's cable car, Valparaíso's ascensores, Kolkata's trams.

How it scales: an icon is a named exception in data on top of the rules (`docs/STREAM-BRIEF.md`): the vehicle a unit in the registry, its livery a token, its line a corridor (rail-like icons through the rail pipeline; a bus line as a short street corridor built only along its route), its look by reference where it can't be the real thing.

## Long journeys and borders

- **Surprise me** (new): with 26,000 stations on the network, a button that picks a journey with a direct train, a good scenery score and a place you've never been, and sets the season to its best.
- **See the line before you go** (new): the picker shows a line's slit-scan strip (from `tools/linestrip.mjs`) so you can see the sea, the moors or the viaduct before choosing.
- **Plan it like a real traveller** (**built** 29 November: "Fastest", "Fewest changes", a searchable picker, saved and iconic journeys); next, a departure time and "Most scenic".
- **Sleeper trains** (now R26, night trains across Europe, 15 December; in part 1 December: sleepers run once a night in the skeleton; the berth and the night condensed still to do): the Caledonian Sleeper, the Nightjet; the night condenses and you wake to a new country.
- **Eurostar through the Channel Tunnel** (**built** 29 November: St Pancras to Paris, condensed, dark in the tunnel, welcomed in French): twenty minutes of dark, then France and the announcements in French.
- **Ferry crossings**: walk the deck, the White Cliffs falling away, gulls *(roadmap: ferries)*.
- **High speed** (a generic high-speed train and sitting upstairs **built** 29 November): the speed display in the carriage at 300 km/h, the upper deck of a TGV over vineyards *(roadmap: double-deck)*.
- **Long-distance coach legs** on motorways where a route needs one (motorways behave like rail corridors).
- **Arriving**: a short walk out of the station to a place that marks the end, and a stamp in the journal.
- **Language as texture**: announcements in the local language with subtitles, signs in it, a phrasebook that fills as you hear words.
- **Crossing a border, by rule** (**built** 29 November: the welcome from the country packs, signs by country; the roaming text still to do): where the plan crosses a country boundary, a phone buzz with a roaming text, the announcements switch language and the signs change; from OSM's boundaries, for every border at once.
- **Time zones in the tunnel** (local time across borders **built** 30 November): the clock, the boards and your phone's time jump an hour in the dark under the Channel, said once in the announcements.
- **Reserved seats on long-distance trains**: seeded reservation tags above seats ("Reserved Stockport–Euston") on the Avanti, LNER and the like, so you look for an unreserved one as people do; the share by the hour and the operator, as data.
- **Coach letters and platform zones**: on a long-distance train the ticket names a coach, and continental platforms show their sector letters (A to F) with the coach stopping by one, by rule from the unit's length and the platform's.
- **Trains that divide and join**: where OSM's relations share a train's stops and then part, the train splits at that station ("the front four coaches go to..."), announced, and you must be in the right half.
- **The train on the platform diagram**: the platform shows where the quiet coach, first class, the bike spaces and the wheelchair space will stop, from the unit's layout, so choosing a seat starts on the platform (new, 30 November).

## Local culture

- **Local culture packs** (**built** 29 November, first slice: graffiti, murals, posters, phrases, newspapers, overheard lines and match-day colours, by tags; `docs/DESIGN.md`, Local culture).
- **A loading screen with local lore** (**built** 29 November).
- **Market days and festivals by date** from calendars as data *(roadmap)*.

### Data that shapes the culture (the owner, 7 December 2026: "what data can we use to really influence the culture features")

Open data that would make each place's culture come from the place, not from memory. Each feeds the packs by rule (a tool drafts a region's pack from them for a person to trim: Pack drafts from Wikidata), keeps to the references rule (real places and heritage as text; real people, bands and brands only by reference or with permission), and has its licence confirmed before use.

| Source | What it tells us | Culture it would drive |
| --- | --- | --- |
| **Wikidata** (CC0) | Sports clubs with their official colours and home grounds; recurring festivals and traditions with their place and month; local newspapers; breweries; patron saints and feast days; the languages used in a place | Match-day colours and scarves; festivals and decorations by the calendar (Whit Walks, Fasching, Kirchweih, the féria); made-up papers that nod to the real ones; bells and processions on feast days; which languages the signs and graffiti use |
| **OpenStreetMap's tags** (ODbL) | `cuisine` on every takeaway and café; markets with their `opening_hours`; places of worship by religion and denomination; `sport` on pitches; shops' opening hours (Sunday closing); `artwork` and `memorial`; post boxes' `royal_cypher`; wayside crosses, maypoles | The food culture by street (chippies, kebab shops, bakeries, crêperies); market days that match the real ones; church bells on Sunday where churches are; cricket, rugby or pétanque by what's mapped; shutters down when shops really shut; murals and statues where they are; the right post box for the reign |
| **Census by small area** (Britain's 2021 census, OGL; national censuses abroad) | Languages spoken at home; students; age; religion; car ownership | Welsh or Gaelic overheard where it's really spoken; student crowds near universities in term; quieter, older villages; road traffic by car ownership; festivals of the communities who live there |
| **Holidays and school terms** (OpenHolidays API for Europe, GOV.UK's bank holidays; to confirm) | Public and school holidays by region | Quieter commuter trains in the holidays, school trips in term, bank-holiday crowds to the coast, Christmas markets by the dates they really run |
| **MusicBrainz** (CC0 core data) | Artists and genres by the place they're from | Gig posters in the genres each city is known for (Manchester's indie, Berlin's techno, Glasgow's folk and indie), made-up bands that sound like the scene; buskers' and phones' music by region |
| **Food business register** (the FSA's food hygiene data, OGL, in Britain) | Every food business by kind and place | How many takeaways line a high street, cafés by stations, which kinds where; the smell-less but visible food culture of a town |
| **Baby names by region** (ONS and national statistics, OGL where so) | Common names by region and decade | The standing cast's and overheard people's names that fit the place and their age (never a real person) |
| **Wiktionary** (CC BY-SA) | Words labelled by region and dialect | The phrasebook and overheard lines in local words (barm, bap, cob; Brötchen, Weckle, Semmel) |
| **Heritage registers and Open Plaques** (OGL; CC BY-SA) | Listed buildings, blue plaques, who lived where | "What's that?" naming them; secrets from local history; posters for heritage open days |
| **Overture places** (CDLA or ODbL) | Shops and businesses by category | A high street's real mix (charity shops, bookmakers, delis) in the shop signs by rule |
| **openfootball** (public domain; to confirm) | Football fixtures | Real match days if the owner wants them over the hash of the week |

### More kinds of culture (30 November 2026)

New item kinds for the packs, beyond today's posters, graffiti, murals, phrases, shops, bands, venues, newspapers, snippets, clubs, chimes, sirens and bells. Each is placed by the same resolver from tags, the map and the date, so a new region only adds pack entries. Props are instanced and decals go on the one atlas, within the budgets.

**Out of the window**
- **Flags and bunting**: flags on poles by the country's custom (everywhere in Switzerland and Scandinavia, the Welsh dragon, a Land's colours), bunting for fêtes and jubilees by the calendar (`flag`).
- **Wayside shrines and crosses**: Bavarian Marterl, Breton calvaries, Alpine chapels, at OSM's `historic=wayside_cross` and `wayside_shrine` where mapped, by region density elsewhere (`wayside`).
- **Gardens and allotments by country**: British sheds and cold frames, German Schrebergärten with flags and gnomes, French potagers (`garden`).
- **Windows and balconies**: geraniums in Swiss and Bavarian window boxes, shutters closed against the midday sun in the Languedoc, washing on southern balconies, net curtains in British terraces (`window`).
- **Ghost signs**: faded painted adverts on old brick walls facing the line, made-up firms in period lettering, on buildings the map or the build style says are old (`ghost-sign`).
- **Pub signs**: a painted hanging sign for each pub the map names, its motif from the name by rule (a red lion, a crown, a ship), no real artwork copied (`pub-sign`).
- **Street furniture by country**: post boxes (red pillars, yellow French and German boxes), phone boxes, bins, bollards and benches on platforms and streets (`furniture`).
- **Road and crossing signs by country**: the level crossing's St Andrew's cross, British and continental road signs, as decals by the line (`roadsign`).
- **Sports beyond football**: cricket whites on village greens in summer, rugby posts in Wales and Occitanie, pétanque in French squares, shinty in the Highlands, from OSM's `sport=*` pitches (`sport`).
- **Livestock by the walls** (new): now that fences, walls and hedges are drawn, sheep in dry-stone-walled upland fields, cattle in hedged lowland ones, horses behind post-and-rail, by the boundary's kind and the land.
- **Animals by place**: sheep on British hills, Alpine cows (with their bells in the soundscape), storks' nests on Alsatian chimneys, horses in paddocks (`animal`).
- **Seasonal decorations**: advent stars in German and Scandinavian windows, Franconia's Easter fountains, Bavarian maypoles, Halloween pumpkins, Christmas trees in windows (`decoration`, by the calendar).
- **Fairs, markets and fireworks**: Christmas market stalls near city stations, car boot sales on Sunday fields, funfairs and Kirmes, Bonfire Night, Silvester and 14 July fireworks over the roofs at night (`event`, with their sounds).

**On the platform and aboard**
- **Manners**: how people queue, stand and sit by place: orderly queues or a crowd at the doors, standing right on escalators, the quiet coach kept quiet, feet off seats, as crowd parameters in the pack (`manner`).
- **Snacks and drinks**: what passengers hold by place and hour: a meal deal, a sausage roll, a Brezel and coffee, a croissant, a can on Friday evening (`snack`).
- **Station kiosks by country**: a bakery counter in a German station, a newsagent, a pasty stall, a crêpe stand, with made-up names (`kiosk`).
- **Buskers and pianos by place**: bagpipes at Edinburgh Waverley, an accordion in Paris, a public piano at a big station, heard as you pass (`busker`).
- **Costumes by the calendar**: Dirndl and Lederhosen at Kirchweih, carnival costumes in Cologne in February, hen and stag parties on Friday trains to Blackpool or Newcastle, school uniforms on weekday mornings (`costume`).
- **Reading matter**: the books and magazines in passengers' hands in the local language, a crossword half done on a table (`reading`).
- **The station's own phrases**: the PA's local habits as text and speech: "Mind the gap", "Bitte zurückbleiben", "Attention au départ" (`pa-phrase`).
- **Dialect for everyday things**: barm, bap, cob or roll in the overheard lines by region, from the packs' phrasebook (`word`).

**Calendars that drive it**: match days, markets, fairs, school terms, bank holidays, Christmas, carnival, harvest and the vendanges by place, one calendar per pack (roadmap: calendars as data).

## Themed journeys (the owner, 8 December 2026: "you can improve some of the existing iconic routes with these ideas and add the rest to ideas"; then "don't work on it now. I may also want to apply the themes to other lines in the future so everything should be reusable")

On the roadmap as R21, parked. A real route at its most spectacular moment, from real weather, seasons, history or culture. A theme is a data file applied to lines by list or by rule, so any theme can go on another line later.

**First lines, on lines already built:**
- **Storm on the sea wall**: Dawlish in a storm, with waves over the wall. A Storm weather choice, and waves by rule from wind and fetch on every coastal line.
- **Northern lights**: an aurora by rule (latitude, a clear dark sky, the season), with Rannoch Moor as the hero.
- **Steam special**: Fort William to Mallaig and the Settle–Carlisle, where heritage steam really runs: smoke, the whistle in the cuttings, a heritage livery.
- **Advent lights**: Nürnberg's Christkindlesmarkt by the real calendar, with stalls, lights and mulled-wine steam.

**For later, once their lines exist**:
- **Monsoon on the Konkan**: India's coast line in July, Dudhsagar Falls by the bridge (after India lands).
- **Cherry blossom week**: a Japanese line in sakura season, with petals and lanterns, only in the real season (Japan's forecast dates by latitude).
- **The grand sleeper** (in R26, step 6): a period sleeper through the Alps, Paris to Venice by the Simplon, under a name of its own.
- **Steam days**: a line as it was, such as the Settle–Carlisle in the 1930s, from historic maps (OpenHistoricalMap, old OS sheets, licences to check).
- **Under the Milky Way**: Adelaide to Darwin across the outback under the real night sky, from a star catalogue such as Hipparcos for the real stars (after Australia lands).
- **Northern lights in Norway**: the Ofoten line from Narvik, and Bergen to Oslo.

**More of the kind** (new ideas):
- **Fog on the Forth**: the Forth Bridge rising out of sea fog (the haar), on mornings when the seeded weather makes it.
- **The vendanges**: the Douro line or the Rhine in harvest week, with pickers among the vines and the river busy.
- **Snowbound Bernina**: the Bernina line after heavy snow, with the snow plough out ahead and drifts at Alp Grüm.
- **Midsummer night**: a Scandinavian line at midnight in June, lit by the low sun.
- **Carnival**: Cologne or Nice in carnival week by the real calendar, with costumes on the platforms.

## Neon nights, a theme (the owner, 8 December 2026: "cyberpunk experiences of some cities around the world"; then "I don't want neon nights to be applied everywhere, but some could be added as iconic routes. I want them to really shine if we do add any")

Part of R21, Themed journeys (parked): a few iconic night routes, each dressed by hand on the real map and built to a high bar, not a look for everywhere. Ideas for making each one shine:

- **Hero spots by hand, the rest by rule**: the famous crossings and sign walls placed by hand; the streets between filled with neon from OpenStreetMap's shops and amenities, so the hand work goes where people look.
- **Signs in the local script**, with words from the country pack ("ramen", "pachinko", "karaoke"); real brands only as references, never logos.
- **Real brightness**: NASA's Black Marble night lights set how brightly the city glows and how far its haze reaches on the horizon.
- **Wet ground**: the route's rain makes the platforms and streets mirror the signs.
- **Screens that move**: the stations' adverts become lit screens looping the artwork stream's posters.
- **The train in the dark**: lit interiors seen from outside, faces in the windows from the crowd, a spark from the pantograph at a gap in the wires.
- **A night page in the logbook** (R20): a night route stamps its page in neon ink.
- **Photos at night**: the camera's night mode for long, glowing shots from the window.
- **The list as an event**: a new night route is a what's-new moment and a page of its own (R19), one at a time.
- **Other iconic dressings by the same route**: once one hand-dressed route works, the same bar suits other one-off journeys, such as a lantern-lit festival line or a snowbound night on the Albula.

## Better artwork and more colour (the owner, 30 November 2026)

**Built** (30 November 2026, docs/DESIGN.md, Local culture and Colour in the streets): the poster design system, layers and age, billboards, travel posters; graffiti's forms, crews, buffing and time; murals from motif libraries; painted doors and houses, shopfronts' awnings, window boxes, brighter crowds, neon, the grade; open fonts and the art library. Still open below: Litfaßsäulen, legal walls, characters, trains and boxes, featured artists, street-art trails, hanging baskets at stations, café chairs, roundabout beds, and a second finer atlas.

The owner: "better artwork, posters, graffiti, more colour in the world." Before this, every poster, piece of graffiti and mural is painted by code onto one canvas atlas (`src/render/decals.ts`). Ideas to make it richer, still by rule from the packs, still within the decals' budget of a few draws.

**Posters**
- **A poster design system**: layouts by genre (gig, club night, theatre, exhibition, comedy, market, circus, travel), each with its type, grid, image block and colour scheme, so two gig posters never look alike; the band, venue and date from the packs.
- **Posters by country and era**: Swiss posters' bold type and clean grids, French affiches with hand lettering, German Plakat columns (Litfaßsäulen) wrapped in posters, British fly-posting layered on hoardings; the style from the country pack.
- **Layers and age**: posters pasted over older ones, torn corners, sun-faded reds, rain streaks, a fresh one going up on Thursday; age by a hash of the week.
- **Billboards and adshels**: big roadside boards and lit bus-shelter panels with made-up adverts that nod to real campaigns (references, never brands), lit at night.
- **Travel posters in stations**: in the style of the classic railway posters, made up for the places on the line (Blackpool's Tower, the Albula's viaducts), changing by season.

**Graffiti**
- **Real graffiti forms**: tags, throw-ups, wildstyle pieces, characters, stencils, paste-ups and stickers on signs and lamp posts, each drawn by its own rules (letter shapes, fills, outlines, drips, 3D shadows), mixed by place: dense under bridges and on the backs of yards, little in villages.
- **Writers with styles**: a few made-up crews per city with their own letters and colours, repeating along the line as real writers' names do; a regular can learn to spot them.
- **Legal walls and halls of fame**: where OSM maps a graffiti wall or the packs know a spot, a long colourful wall of pieces.
- **Trains and boxes**: tags on lineside cabinets, bridges' parapets and the backs of signs; never on the passenger's own train, which stays clean.
- **Buffing and time**: grey patches where graffiti was painted out, pieces fading over months, new ones appearing week by week.

**Murals and public art**
- **Murals with local motifs** at real scale on gable ends facing the line: the bee in Manchester, a miner in the valleys, the Franconian rake, wine and the sun in the Languedoc; from motif libraries in the packs, composed by rule.
- **Featured artists**: the real artists of real murals invited to have their work in the game (References and the real thing, Featured by invitation).
- **Street art trails**: cities known for it (Bristol, Berlin, Lisbon, Glasgow's mural trail) get denser, bigger pieces from their packs.

**Colour in the world**
- **Painted doors and houses**: front doors in strong colours on terraces, the coloured houses of places known for them (Tobermory, Bristol's Totterdown, Burano, Nyhavn), shutters in the Mediterranean's blues and greens, from the style packs.
- **Shopfronts and awnings**: each shop's fascia colour and striped awning by its kind and the pack, café umbrellas and chairs out in summer.
- **Flowers and planting**: hanging baskets at stations (a British tradition), window boxes, roundabout beds, flowering trees in spring, autumn colour by the canopy's tree kinds.
- **Brighter crowds**: more varied coat and bag colours by the season and the place (bright waterproofs in the hills, black in cities in winter, summer colours), the football colours on match days.
- **Neon and lit signs at night**: takeaways, pubs, pharmacies' green crosses on the continent, theatre lights, glowing in the wet.
- **A colour grade by region**: each region pack nudges the grade (the Languedoc's warm light, Manchester's soft grey, the Alps' clear blue), within one look for the whole world.

**Making it look better on a phone**
- **Sharper art near you**: a second, finer atlas for the few decals within 30 m (posters on the platform, a mural by the window), the rest at today's size.
- **Open fonts**: a handful of open-licence typefaces (SIL Open Font Licence) for the posters and signs, embedded as atlases, instead of the device's fonts (needs the owner's say if it counts as a dependency).
- **An art library**: motifs and patterns as small vector data in the packs (a bee, a rake, a vine, a star), so a new region adds motifs, not code.

## The world alive (30 November 2026)

Beyond the roadmap's Places that feel alive (traffic, people, things happening, lights, station life): life that reacts, remembers and joins up. All by rule from the map's tags, the hour, the date, the weather and hashes of place and time; instanced, near the camera only, thinner on Low.

**Things that react to the train**
- **Waves from bridges and gardens**: a child waving from a footbridge or a back garden fence, a parent lifting a toddler at a level crossing; more on weekends and in the holidays.
- **Spotters**: a few people with cameras at the ends of big platforms, more when a rare train (a sleeper, a charter, the measurement train) is due.
- **Animals that startle**: sheep trotting off, a pheasant bursting from a field edge, a heron lifting off a river, deer at a wood's edge at dawn and dusk.
- **The wind of a passing train**: coats and hair flutter on the platform, litter lifts, the trees by the track sway as an express goes through.

**A world that remembers**
- **Regulars**: the same people at the same station at the same hour every day (a hash of place and time, not the journey's seed): the cyclist at Heaton Chapel at 08:12, the woman with the red umbrella; ride the same train twice and you'll know them.
- **Things that change week by week**: a building site's scaffolding up, then the walls, then done; a garden through the seasons; a crane moved along, all by the week number.

**The railway's own life**
- **Depots and sidings filled by the hour**: trains stabled in OSM's depots and sidings, more at night and fewer at the peak, wagons in yards, a tamper parked up.
- **Engineering works**: on weekends and at night, orange-clad workers on the other line, a lookout's horn and the driver's answering toot.
- **Signal boxes lit**: a lamp on in each box OSM maps, a figure at the levers on the heritage lines.
- **Dispatch by country**: the guard's whistle, the dispatcher's paddle in Britain, the Kelle in Germany, the buzzer in Switzerland.

**Sky, water and weather**
- **Planes on approach**: aircraft lining up beside the line near airports (OSM's runways and their headings), lights blinking at night, contrails on clear days.
- **Boats that move**: narrowboats on canals, barges on the Rhine, rowing crews on rivers by clubs OSM maps, a ferry crossing the bay; locks filling.
- **One wind for everything**: one wind from the weather that turns the turbines OSM maps, bends the smoke, flies the flags, sways the trees and slants the rain, all the same way.
- **Cold you can see**: breath on the platform in frost, white fields in the shade melting where the sun reaches, snow lasting longer on north-facing roofs.

**Sounds of a place**
- **Life heard through the window**: a school playground at break time near OSM's schools, an ice cream van in summer, dogs barking as the train passes, a fox's scream at night.

**Night**
- **Night life**: silhouettes in pub windows, takeaways glowing, a taxi rank's queue (OSM's ranks), a fox crossing an empty platform.

**Aboard**
- **Passengers who react**: heads turn at an announcement, someone looks out at the viaduct, faces lit by phones in a tunnel, a late passenger asleep against the window, a child pointing at another train.

## Choices on the move (the owner, 5 December 2026; both modes)

The owner: "choices you can make on transport, like go to another carriage, or transfer or anything, for story mode and for regular mode." Choices are the actions a real passenger has, never menus of plot options. In the simulator they're freedoms: the planner re-plans from where you are, everything seeded as now. In story mode the same actions are how you choose (who you follow, where you sit, when you get off).

- **Walk through the train** (carded as R27, 18 December) to another carriage: the quiet coach, first class, the buffet, the vestibule, the front or the back. Needs: walking inside a moving train (the walk legs and the seat walk exist; the aisle walk between cars doesn't yet), and the cars beyond your own drawn inside.
- **Change seat or side, or stand at the door**: pick a new seat mid-journey. Exists: the seat choice at the start and the crowd's seat-taking; needs: choosing again while riding, the crowd re-planning round you (it already can for real players).
- **Get off at any stop** and take a later train, or change there to another line, a tram or a bus. Exists: the planner and its changes; needs: a "get off here" during a dwell and a re-plan from that station (Get off anywhere, above).
- **Break the journey and walk out of the station**: needs the walkable bubble round stations (Step out of the station, above) and choosing a place to walk to (the walkable data is ready; roadmap, Stations and connections).
- **Stay on past your stop**: the train carries on along its pattern and you're re-planned from wherever you next get off. Needs: the journey to follow the train beyond its planned end.
- **Miss a connection on purpose**: dawdle or wait for the next, the boards and announcements as for a late arrival (the missable connection exists).
- **Choose the way round at a junction station**: offered both routes on the platform's board (the planner already finds more than one way), switch by walking to the other platform.
- **On a ferry, go on deck or inside; on a bus, upstairs or down**: places to be on board (the best seat and double decks exist; a ferry's deck needs drawing).

## Story mode (the owner, 5 December 2026)

The owner: "to the ideas add story mode. a set of stories based off of novels but on the trains and other forms of transport. murder mysteries, anything."

**What it is, and how it stays apart from the simulator**
- An opt-in mode chosen on the start screen (Journey or Story), never mixed into an ordinary journey. The simulator keeps its rule of no random story cards: nothing in Journey mode changes because Story mode exists.
- A story is authored, not random: the same story plays the same way each time it's started (its own seed for who sits where and small variations), on its own save, with its own journal pages marked as stories.
- It uses the same world: the real line, the real stations, the weather and the crowd, with the story's cast placed among the passengers. What the simulator builds, stories get for free.

**Stories on real journeys**, each tied to a line the network has and sized to its length
- **A murder mystery** on a sleeper (the Caledonian Sleeper to Fort William) or a long express (London to Edinburgh), the suspects in the next bays and the lounge car.
- **A spy handover across a border**: through the Channel Tunnel or on a night train into Switzerland, a case left on a rack, the dark of the tunnel as the moment.
- **A ghost story** on a late train over the Settle–Carlisle or across Rannoch Moor, the lights flickering in a tunnel, a passenger who isn't on the next station's platform.
- **A romance across a commute**: the same train every morning for a week (the Daily journey's regulars), a seat kept, a note left.
- **A heist**: a quiet job planned between changes, watched from the window seat.
- **A chase across changes**: a connection to make at Piccadilly, Crewe or Paris Nord, someone following two carriages back.
- **A child travelling alone**: a label on the coat, a guard keeping an eye, the stations to count off (in the spirit of the evacuee and railway-children stories).
- **A wartime evacuation**: a 1939 departure from a city terminus to the country, with the network through time when it exists.
- **Comedy on a rail replacement**: the coach, the wrong turn, the passengers who become friends.
- **On other transport**: a tram whodunnit in Nuremberg, a Métro chase in Paris, a mystery on the Mersey Ferry, a caper on the top deck of the 11 bus, a cable car stuck in the wind.

**Based on novels: public domain only, references for the rest** (each status to confirm at source and by country before use)
- **Adaptable directly** (public domain in the UK and EU, and in the US for works published before 1930): Conan Doyle's "The Lost Special" and "The Man with the Watches" (1898, train mysteries) and Holmes's "The Bruce-Partington Plans" (1908, the Underground); Dickens's "The Signal-Man" (1866) and the "Mugby Junction" stories; Amelia B. Edwards's "The Four-Fifteen Express" (1866, a railway ghost story); Bram Stoker's "Dracula" (1897, its train journeys across Europe); Jules Verne's "Around the World in Eighty Days" (1872) and "Claudius Bombarnac" (1892, a mystery on a trans-Asian railway); John Buchan's "The Thirty-Nine Steps" (1915, the chase north by train); Edith Nesbit's "The Railway Children" (1906); Zola's "La Bête humaine" (1890, for older players); Victor Whitechurch's railway detective Thorpe Hazell (1912).
- **Split by country**: Ethel Lina White's "The Wheel Spins" (1936, the source of "The Lady Vanishes") is public domain in the UK and EU but in copyright in the US until 2032; Freeman Wills Crofts (died 1957) is in copyright in the UK until 2028; Agatha Christie's "The Mystery of the Blue Train" (1928) is public domain in the US but not in the UK or EU.
- **By reference only** (in copyright): Christie's "Murder on the Orient Express" and "4.50 from Paddington", Graham Greene's "Stamboul Train", Patricia Highsmith's "Strangers on a Train", Paula Hawkins's "The Girl on the Train". Per the owner's rule ("a reference if we can't use the real thing"): original stories that nod to the genre (a snowbound express, a detective on holiday, a stranger's bargain), never their plots, characters, names or titles.

**Any story, retold on a journey** (the owner: "doesn't have to be train stories. could be other stories adapted for the train"): any public-domain story, not only railway fiction, mapped to a real journey whose stops and scenery fit its beats. Public domain only for adaptation (each to confirm by country); in-copyright works by reference only.
- **Pride and Prejudice** (Austen, 1813) as a commute romance: a week of mornings on the same train, a first impression misjudged, letters left on a seat; Derbyshire by the Hope Valley line for Pemberley.
- **A Christmas Carol** (Dickens, 1843) on a night train with three stops, a ghost boarding at each: the past, the present, what's to come; arriving on Christmas morning.
- **Dracula's journey west** (Stoker, 1897): Harker's train across Europe reversed, the boxes in the guard's van, ending at Whitby (from the Esk Valley line).
- **Jekyll and Hyde** (Stevenson, 1886) on the last tram through a foggy city, the same passenger changed between stops.
- **The Odyssey** (Homer) as the long way home across Europe: changes, delays, a missed connection, a detour by ferry, each stop an episode, home at last.
- **Around the World in Eighty Days** (Verne, 1872) as a real itinerary on the network: London to Paris and on, as far as the lines run, against the clock, condensed.
- **Sherlock Holmes cases** (Conan Doyle, public domain): the railway ones first ("Silver Blaze", "The Bruce-Partington Plans"), then others moved onto trains.
- **Frankenstein across the Alps** (Shelley, 1818): Geneva, the glaciers, a pursuit over the Albula and the Bernina.
- **Fairy tales for children**: the Grimms' and Andersen's tales as gentle journeys (Hansel and Gretel finding the way home by the stations they marked, the Snow Queen on a northern line in winter), with the German and Danish lines where they belong.

**How it plays, in first person**
- **The cast among the passengers**: characters seated and walking like everyone else, with their own look from the packs, talking in overheard lines.
- **Noticing**: things to see from the seat and on a walk through the train (a dropped ticket, a bag that moves racks, who gets off where), photographed or simply looked at, kept as clues in the journal.
- **Choices by being somewhere**: where you sit, who you watch, which carriage you walk to, whether you get off at a stop; no dialogue trees, no score, no failing out, just different endings.
- **Told by the journey's own beats**: stations, tunnels, the dark, a viaduct, a delay, a missed connection, each a moment the story can hang on; the clock and the line keep their real pace (or condense as usual).
- **Written as data**: a story pack per story (the line and service, the cast and their seats, beats tied to chainage, stops or times, their lines in each language, the clues, the endings), read by the sim like any pack, so a writer adds a story without code.
- **Gentle by default**: an age rating per story, the darker ones (murder, La Bête humaine) marked and off unless chosen.

**Written as a template** (the owner, 6 December: "it should be easy to write stories as a template, there's essentially a script with some choices"). A story is one data file (a story pack), never code. A sketch of the format, not decided:
- **Header**: title, age rating, length, and either the journey it runs on or the tags a journey must have (a sleeper, two hours or more, a tunnel, a border).
- **Cast**: each character's name, look from the packs and where they sit or board.
- **Scenes as script lines** (who, text), each anchored to the journey rather than a clock: after departing a station, approaching one, in a tunnel, at a call, so many minutes in, in a given carriage.
- **Choices**: a short list of options that set flags or jump to a scene, including the transport choices (move carriage, get off at the next stop, change trains; Choices on the move).
- **Conditions** on flags, and **endings**.
- **Portable by tags**: a story anchored to tags (not stations) runs on any matching journey, so one script plays on many lines.
- **Tooling**: a validator in the rules check (every jump lands, every ending is reachable, every anchor exists on the journey), a text playthrough in a test with a seed, and a one-page writer's guide with a blank template, so a story can be written in a text editor. Seeded like everything else.
- **Complex stories too** (the owner: "but still allow complex stories and a way to know if there's plot holes or if it makes sense"). The simple script is the floor, not the ceiling: the same file can add variables and counters, clues and an inventory, what each character knows and where they are on the train, timed events that happen whether or not you're there, parallel threads, reusable sub-scenes and many endings.
- **Checking a story makes sense**, at three levels (a sketch, not decided):
  - *Structure*, automatic in the rules check: every jump lands, no dead ends, every scene and ending reachable, every anchor exists on the journey.
  - *Logic*, automatic: the story declares its facts (who was where when, who knows what, which clue proves what), and a tool walks every path flagging a line that relies on a fact you can't have met on that path, a character in two places at once, a clue used before it's found, an ending whose facts can't all be true, a mystery whose answer can't be deduced from clues reachable before the accusation, and scenes that can't fit between two stations on the shortest matching journey.
  - *Sense*, by review: every path (or a sample for big stories) printed as a readable transcript, read cold by a review session for motive, tone and continuity, each hole reported with the path that shows it.
  - **A story map** for the writer: the scenes, choices and endings as a graph, with how many paths reach each.
- **A standing cast** (the owner: "there could be characters that show up regardless of the story"; a sketch, not decided): recurring people kept as data outside any one story, in the packs so they can be regional: a guard or conductor, the trolley attendant, a regular commuter, a station's busker, a spotter at the platform end, a dog. Each has a look, a voice, habits and where they turn up by tags (operator, country, line, time of day, mode). They appear in ordinary journeys too, seeded, so you come to know them (like Regulars, in The world alive); a story can cast one in a role, the checker treating their fixed facts (job, where they can be) as constraints; they can remember you across journeys through the save on the device, carry running threads between stories and cameo across them.
  - **All of them in ordinary journeys** (the owner: "yeah they can all be on the regular, not just the funny ones"): every member of the standing cast can appear and speak in ordinary journeys, each in their own temperament.
  - **The funny ones** (the owner: "some of them should be really funny and say some offhand one liners"): a few of the cast speak in ordinary journeys too, with pools of one-liners in their pack data tagged by trigger (a delay, rain, a tunnel, a long wait, a famous view, the quiet coach, the trolley running out, the hour, a station's name) so a line fits the moment; dry local humour by region and language; overheard rather than said to you, a brief caption and spoken where voices exist; rare enough to surprise (seeded, a cooldown per journey, no line repeated on a device until its pool is used up, tracked in the save); a setting turns chatter down or off. Lines are written, not generated, and reviewed for tone.
  - **Temperaments and relationships** (the owner: "or witty, or maybe some of the characters don't like each other and that can have interactions"): each character has a temperament (funny, witty, dry, grumpy, cheerful, shy) that picks their lines, and relationships between them are data too (rivals, old friends, exes, a guard and a commuter with a long-running feud, the spotter nobody listens to). When two with a relationship share a train or platform (seeded), a short overheard exchange of two to four lines can play; relationships move slowly over many journeys on the device (a feud thaws, a rivalry sharpens), running threads outside any story; stories can use or strain them, the checker treating them as facts. The same limits as the one-liners: rare, written not generated, reviewed for tone, never cruel, the chatter setting applies.

**A first slice**
- A short original mystery, about ten minutes, on Stockport to Piccadilly (the line the game does best): a passenger's case swapped on the viaduct, three suspects, clues on the train and the platform at Piccadilly, two endings. Needs: the Story choice on the start screen, a story pack format and its reader in the sim, cast placed in the crowd, beats by chainage, clues in the journal, an ending card.
- Then a longer one on the Caledonian Sleeper once the sleeper's berth and night are built, adapted from "The Lost Special" or written new.

## Rare moments (the owner, 30 November 2026)

The owner: "random rare events, like a school trip boarding the train, or a celebrity, or even a guy trying to make coffee on a London train… we can make references". Things you happen to witness, not story cards: no choice, no consequence, nothing to win. Each is a pack item (`moment`) with where it can happen (tags, the hour, the day, the season), how rare it is (most journeys have none; a regular rider sees one every week or so), the people and props it brings (the crowd's figures with a costume, a held prop, a few overheard lines, maybe a sound), and drawn from the journey's seed on its own stream so nothing else moves. Seen ones go in the journal. References are nods to well-known viral moments, never a real person's name, face or voice.

**Groups who board**
- **A school trip**: hi-vis tabards, a teacher counting heads twice, packed lunches, a chant, all off at the museum's station; weekday term time only.
- **A hen party** in sashes and a **stag do** in matching shirts, Friday and Saturday towards Blackpool, Newcastle or Prague.
- **A brass band** with cased instruments on the way to a contest, a **choir** that starts singing, **morris dancers** with their bells.
- **Festival-goers** with wellies and tents in June; **marathon runners** wrapped in foil with medals; **cosplayers** heading to a convention.
- **Football fans** for an away game, singing (the packs' clubs; match days already bring colours).
- **A wedding party** boarding in their finery on a Saturday; a **Santa run** in December.

**Someone famous**
- **A famous face**: someone in sunglasses at a table, a few passengers whispering and one asking for a selfie; never a real person, only the stir it makes.
- **A creator filming a harmless stunt**: a vlogger presenting a mock award to the "passenger of the day", or a home-made welcome sign held up at a station (in the spirit of the "Welcome to Luton" sign prank), with a phone on a stick.

**Viral nods** (inspired by real clips, made up and unnamed)
- **The roaming café**: a student brewing coffee on a little cart in the carriage and handing cups to strangers (after the Tube coffee shop videos).
- **The improvised grill**: a passenger making a steak sandwich with hair straighteners while everyone watches.
- **The carriage crossword**: on a delayed train, one cheerful passenger gets the whole coach shouting out answers.
- **The floor office**: a commuter on a packed train working on a laptop lying in the aisle.
- **The chatty driver**: an announcement with banter about the weather, the football or the lack of a buffet.
- **The excited spotters**: two people on the platform end beside themselves over a freight train.
- **The first-class crab**: a lost crab sitting on a seat (or a pigeon riding one stop, as pigeons really do).
- **A tap dancer** on a quiet platform, a magician doing card tricks for a bored child.

**Moments on the line**
- **A steam special** passing the other way, people with cameras on every bridge.
- **A proposal** on a platform, a cheer through the window; **balloons** for a birthday carried aboard.
- **Moving house**: a passenger with a standard lamp and a pot plant; a double bass taking a seat of its own; a surfboard on the way to Cornwall.
- **Delay spirit**: on a long stop, strangers start talking, someone shares biscuits.

Sources for the nods: the Tube coffee student (london-now.co.uk, "London Tube commuters surprised by onboard coffee shop"); the hair-straightener steak, the crossword, the laptop on the floor, the chatty Southern driver, the crab and the Doncaster spotters (news reports collected in BuzzFeed's "Funniest things to happen on British public transport" and elsewhere); the "Welcome to Luton" sign (Max Fosh, 2022, tubefilter.com).

## References and the real thing (the owner, 30 November 2026)

The owner: "everything should be a reference if we can't use the real thing. In the future we could reach out to local bands to see if they'd like to feature in the game as a poster or a celeb."

- **References by default**: every band, paper, shop, famous face and viral moment the game can't use for real is a nod locals would recognise (a name that rhymes with the scene, a familiar look, a well-known moment retold), never a copy, a likeness or a logo; each pack item says what it nods to in its `note`.
- **Featured by invitation**: local bands, venues, cafés, breweries, street artists and creators asked whether they'd like to appear for real: a band's gig poster on their own city's platforms, a mural by the artist who painted the real one, a musician as the rare-moment famous face or busker. Each comes in as a pack item marked with its permission (who agreed, when, what it covers, how to withdraw), placed by the same rules, and taken out if they ask.
- **A simple way to ask**: a short page explaining the game, what featuring means (a poster, a mural, a cameo, a busker's tune), that it's free and can be withdrawn, and what we need (artwork or a photo, their words, their permission); starting with the bands and venues round the built lines (Stockport, Manchester, Nuremberg).
- **Their sound too**: a featured band's track as the tinny phone music or a busker's tune near their home station, with their licence recorded.
- **Credits**: everyone featured listed on the page's credits with a link, so featuring is worth it to them.

## Local secrets

- **Found, not shown** (**built** 28 November: secrets noticed by sight, kept in the journal).
- **Stockport**: platform 0 (**built**); the Pyramid; hats on the town's signs; Robinsons' chimney; the viaduct's widening seam; the Plaza; Edgeley Park's floodlights.
- **Manchester**: the worker bee (**built**); the long walk to 13 and 14; the Mancunian Way overhead.
- **Béziers**: le chameau; Paul Riquet's statue; Saint-Nazaire on its hill; the feria.
- **Heilbronn**: the Käthchen; the Kilianskirche; experimenta's cube; wine terraces on the Wartberg.
- **On the way**: Crewe's clock, the Thames from the Eurostar, Euralille, Sacré-Cœur glimpsed on the Gare du Nord approach.

## The logbook (the owner, 8 December 2026: "a feature idea around pervasive incentives"; "you should be able to flip through it like a passport or stamp book")

On the roadmap as R20, part of R14. This takes in the travel journal's stamps and map (Features, thought through, 7) and the stamps below. It fills from what was actually ridden, by rule, everywhere, and is kept on the device. Nothing is a target.

- **A book, not a list**: flipped page by page like a passport or stamp book, with a page turn on swipe, pages by country or by trip. It's a book of stamps, not a stats screen.
- **Station stamps** in each country's style from the culture packs, set slightly askew: faint for passing through, full for stopping. Packs that lack a style get the country's.
- **Your own map**: every line ridden, inked as you go.
- **Borders**: "Entered France 09:42", with the clock change (`src/sim/facts.ts`).
- **Sights**: viaducts, tunnels, coasts and landmarks, ticked only if you looked out of the right side (the side is computed from the track).
- **Moments** the seeded sim produced: dawn over the Channel, first snow on the Albula, a sleeper's 07:30 arrival.
- **A gentle pull**: the onward card marks trains on lines not yet ridden with a small blank ink line, and the map shows unridden branches beside known ones. No streaks, levels, percentages, badges or counts, and nothing lost or locked.
- **Ties in**: "ridden by you" on station and journey pages (from the device only); a page shared by the share link; friends in a party comparing logbooks later.
- **More stamps from data** (ideas to add later):
  - the Daily journey's day stamp (the calendar below)
  - a sleeper's overnight stamp
  - a ferry's crossing stamp
  - a stamp at a line's highest point (from the terrain)
  - each country's own ink colour from its pack.

## Pervasive incentives: gentle pulls everywhere (the owner, 8 December 2026: "come up with feature ideas around pervasive incentives")

A reason to ride again, woven into every part of the game, not a reward screen. Each one comes from what the player actually did, is shown in the world or the book, and works everywhere by rule.

**The rules they keep**
- No counts, percentages, streaks, levels or badges, and nothing lost, locked or timed out.
- No money, no score and no push notifications from outside the game.
- Everything on the device.
- One switch in Settings, "Suggestions on the way", for anyone who just wants the ride.

**Things you carry** (seen in first person)
- **Luggage labels** (suggested). Each country you've entered adds a label to your case on the rack, in its pack's style and set askew; you see your travels every time you sit down. *From*: borders (`facts.ts`) and culture packs.
- **Things from the road**. A small object from a place you stopped at sits on your table: a tram ticket from Lisbon, a pasty bag from Cornwall, a Swiss chocolate wrapper. One at a time, chosen by the journey, from the packs' local items. *From*: packs and the stops you made.

**What you missed, said kindly**
- **The other side** (suggested). On arrival, one line names the best sight on the side you weren't facing: "Ribblehead Viaduct was on the left." Next time you might sit there. *From*: `sideOf` from position and track, and the seat.
- **Not yet in this light**. The logbook notes the conditions a line was ridden in, and the onward card says once: "You've ridden the Settle–Carlisle in summer, never in snow." *From*: the sim's weather and season, and the save.
- **Half-inked lines**. A line ridden only in part is inked only that far on your map; the rest waits faintly, with no number. *From*: legs ridden and the network.

**Whispers that point somewhere**
- **Overheard tips** (suggested). Now and then a passenger says something true about a place: "On a clear day you can see Ailsa Craig from the Stranraer line." Tapping it in the logbook plans that journey. *From*: the overheard lines on the loading screen, packs and Wikidata, and the planner.
- **Rare moments hinted**. A rare moment you've seen is pinned in the book, and the book hints that others exist without listing them: "Something happens on the Tyne Bridge at dusk." *From*: the seeded rare moments.
- **Secrets for stopping**. A small station's local secret appears only after you get off there, and is kept on its page in the book. *From*: Local secrets, walk-ins and R14.

**People who notice you**
- **The guard who remembers**. After a few rides on a line, the guard says "Morning, back again?"; on a new line, nobody knows you. *From*: Faces you know, and the save.
- **Your home station**. The station you set as home gathers small signs that you belong there: the café's cup ready, the same bench free. Never a meter. *From*: R14's home station and the station kit.

**A book that answers back**
- **Firsts, written as prose**: first time abroad, first sleeper, first tunnel under the sea, each a short line in the book with the date. *From*: legs, features and borders.
- **A line lettered when it's whole**. Ride every part of a line and its name is lettered along it on your map, like an old railway map: the reward is the look, not a number. *From*: the network's corridors.
- **On this day**. A year later, at the start screen: "A year ago today you crossed into France." *From*: the save's dates.
- **Friends' ink** (with R17). In a party, the lines your friend has ridden and you haven't show on your map as their dashed ink, which you can choose to follow. *From*: Ride with me and logbooks compared on the device.

## The journey by country (the owner, 8 December 2026: "maybe when you cross borders, you should see a visual breakdown of stations within countries, border control and method of travel")

On the roadmap as R22. A strip of the journey by country, with each border's control, the clock change and how you travel on each leg, all from data. More from the same data:

- **The border as a moment**: approaching a border, the strip slides up for a few seconds, and the signs, boards and announcement voice switch at the real line (packs already change by country).
- **The control drawn in place**: juxtaposed controls as a real hall at St Pancras and Gare du Nord on the walk in; on-board checks as an officer walking the carriage (seeded); a station stop as a longer dwell with the platform busy.
- **Currency and language, as texture only**: the strip names each country's language and currency, which shows on the posters and kiosks as you cross. Nothing to buy.
- **The planner prefers fewer controls**, as a choice in the planner ("fewest border stops"), using the same data.
- **The world's borders by rule**: the same fields work anywhere, such as the US–Canada pre-clearance at Vancouver and Montréal, the Japan–Korea ferry, and Hong Kong's West Kowloon co-location, once those lines exist.
- **Into the logbook**: each border crossed stamps the logbook with its kind of control (R20).

## Journal, not score

- **Your journey as a strip** (new): the journal keeps a slit-scan strip of the ride you made, the whole line in one picture with the weather and light you had; a keepsake for every journey.

- **A travel journal** (**built** 28 November: a page a journey with map, photos, secrets, ticket).
- **Your journeys on a map** of Europe like a well-worn rail map; a record, not a target.
- **Stamps**: stations visited, viaducts and borders crossed, tunnels ridden (now the logbook, above, R20).
- **Ride log**: distance, tunnels, longest at speed; for curiosity, never a target.
- **Then and now**: an old photograph or historic map beside today's view on famous lines (openly licensed only; the NLS's maps need their licence checked).
- **A calendar of Daily journeys** in the journal: a stamp for each day ridden, the line's name under it; a record to look back on, not a target.

## Cable cars (the owner, 20 December 2026: "idea: cable car")

- **You**: off the Bernina line at Bernina Diavolezza, across the platform to the valley station, into the cabin with a dozen others. The floor drops away, the cabin rocks over each pylon, the other cabin passes in mid-air, and at 2,973 m the Morteratsch glacier and Piz Palü fill the window. Or the Thames cable car over the river at dusk, the Dome and Canary Wharf either side.
- **Built from**: OSM's aerialways, the way and its stations (`aerialway=cable_car`, `gondola`, `mixed_lift`; `aerialway=station`, `aerialway=pylon`), with `aerialway:duration`, `aerialway:occupancy` and `aerialway:capacity` where mapped; the fine terrain at both ends (Mapterhorn); the planner, the walk legs and the network's links between a railway station and a valley station.
- **Rules that scale**: every passenger aerialway in the map becomes a corridor of its own kind, built once by rule: the rope as straight spans between the mapped pylons with a sag by rule, the speed from `aerialway:duration` or the kind's (a reversible cable car about 10 m/s, a gondola about 5 m/s), and a made-up but realistic service as data (a cable car every 10 to 20 minutes with its counterweight cabin; a gondola boarded as the cabins come round). Chairlifts and drag lifts are left out: they're for skiers, not passengers.
- **In the cabin**: first person standing or seated by kind, windows all round, the sway over pylons in the view only (seeded where it matters), the station's bump as the cabin docks; a cabin model per kind from the Blender kit, in the operator's colours.
- **Ties in**: a summit is a sight for Go to what you saw (R14), so "go there" can end with a cable car; walking the train (R27) carries over to a big cabin; the far horizon (R24, step 14) is where a summit pays off most; a cable car can be the last leg of an iconic journey once it passes its rating.
- **Cost**: one cabin and two stations drawn in detail, pylons instanced, the rope one line; no new data source.
- **First slice**: Bernina Diavolezza to Diavolezza on the Bernina line, then the Thames cable car (Greenwich Peninsula to Royal Victoria) for Britain. Done when a player can ride off a train, up the cable car and look out from the top, on a phone.

## From what landed on 16 December

- **Pace any long journey** (*suggested*, from architecture's night pace): the same schedule, with "quiet" taken from the dull stretches (no call, landmark, viaduct or station passed) rather than the dark, so a long day journey passes quickly between the sights. It is the pacing idea from the owner's big-ideas round, now with its engine built. Serves R26 and R14.
- **The night chip as a story**: "Night ×20 · real time again at Crewe, 01:58" could also name what the player just slept through ("Passed Preston, Lancaster, Carlisle"), from the calls and lit passes the pace already knows. Serves R26 step 4 and the logbook (R20).

## From what landed on 13 December

- **Walls in the local stone** (from world-on-device, after the area review saw Aveiro's walls in red brick): boundary walls take their material from the country and regional packs by rule, white render and granite in Portugal, flint in the Chilterns, slate in Snowdonia. Serves R24 and the one builder.
- **Cloud shadows you can read** (*suggested*): the drifting shadows now exist, so the sound and the light inside the carriage can follow them, the carriage dimming and brightening as a shadow passes over the train. Serves R24 step 9.
- **The horn at a level crossing** (from junctions): the crossings the junctions pass already finds could sound a short horn as the train nears, and the cab announcement where the operator makes one. Serves R4.
- **A steady picture on a slow phone** (from architecture): the resolution governor's measured frame rate could also thin the far scenery, one rule everywhere. Serves R25 and R24 step 13.
- **Drive on the right side, in the sound too** (*suggested*): traffic now keeps left in left-hand countries; the road noise beside the window could pan with it, near side louder, from the same `drivesLeft` rule. Serves R4.
- **What you'll see, on the start card** (from pipeline): the journey card names the places a player can see from the train, from the route's landmarks and their side. Serves the start card (R2).
- **Where the field path meets the line** (from world-on-device): the gates and stiles Overture maps on footpaths beside the railway mark where a path crosses or meets the line, for the seat's "what's out there" card. Serves R13 and the exploring ideas.
- **Hedgerow seasons** (*suggested*): the hedges and field edges now come from data on every skeleton line, so they can flower white with hawthorn in May and turn brown in winter by latitude, as the trees already do. Serves R24 step 9 and the seasons.
- **Car parks that fill and empty**: Overture's car parks by stations fill on weekday mornings and empty at night, from the made-up timetable's hour, cosmetic only. Serves R24 step 12 (life).
- **A faster first start, shown**: the data plan cut the first load from 1138 to 810 KB; the loading screen can say what it's fetching (the line, the towns, the trees) in plain words, so a slow link feels like progress. Serves R25 and R2.

## From what landed on 7 and 8 December

Each tied to what it builds on.

- **Next train out from the platform** (*suggested*, R14). Builds on staying on the platform with the next trains listed. Tap one and ride; the journal draws the day's route as it grows. It needs no planner, only the departures already shown.
- **The view opens** (*suggested*, R8, R19). Builds on Mapterhorn's 512 px heights for tier 0. A rule finds the stretches where the land falls away beside the line: height above the land across a few hundred metres to each side. Those stretches feed:
  - the "sit on the left" advice on the pages
  - the pages' pictures
  - a golden view for each tier-0 line
  - a soft cue from the window.
- **Real platform numbers at tier 0** (R13). Builds on the 29,510 mapped platforms. Their `ref` tags put the right number on the boards, the arrival list and the pages; a station without one keeps the rule's number and a note.
- **A postcard from the ride** (R19, the journal). Builds on the pages' pictures from the ride. The same frame, made for your own journey, kept in the journal on the device; no sharing unless you choose.
- **Région colours and voices** (packs). Builds on French trains named by région. The région becomes a tag, so a TER's livery, its station signs and the announcement's voice come from a regional pack. The same works for Länder, Spanish communities and Italian regions.
- **People at the lights** (R8). Builds on the passenger's tram waiting at street lights. While it stands, people cross in front and cars wait on the cross street, so the stop feels like a city's and not a timer's.
- **A report becomes a golden view** (*suggested*, R16, R2). Builds on Report a problem, which saves the place and the moment. When a stream marks a report fixed, the tool writes that moment as a golden view, so the same fault can't come back unseen. Players' reports then grow the regression set where people actually look.
- **The sun's side** (*suggested*, R19, the ticket, R3). Builds on each journey's heading and longest run, now worked out. From the heading along each stretch and the sim's hour comes which side the sun is on. That gives:
  - "sit on the right for the shade" on the pages and the ticket
  - golden-hour Daily journeys facing the low sun
  - glare in the window on the right side.
- **Ride with me on the Daily journey** (R17, R3). Builds on Ride with me's link. The day's journey gets its own "ride together" link that anyone can send, so the Daily journey becomes a shared one without strangers or accounts.
- **Seasons by place** (R8). Builds on the mild south greening after the autumn rains. Leaf-out, blossom, leaf fall and the green-up come from a phenology rule by latitude, height and climate (the same Copernicus and climate data), not one calendar for Europe.
- **Storage freed, more lines** (R7). Builds on fine terrain made on the device for three lines. Each line moved off hosted terrain frees megabytes in the 1 GB, and the coverage page shows what that buys: the next lines in the ranking that now fit.
- **A country's report as a list to fix at the source** (*suggested*, R6, 8 December). Builds on `tools/country.mjs`'s pass-or-fail report. The places that fail it go into a public list per country, ready for OpenStreetMap mappers (MapRoulette's format fits):
  - stations no line serves
  - lines with gaps crossed straight
  - stations with no mapped platforms

  Each fix improves the next run for every country that shares the rule.
- **The ride's pictures in the picker** (*suggested*, R19, 8 December). Builds on the pages' pictures from alongside the train, now made nightly. The same pictures serve as the picker's thumbnails, the loading screen's picture of where you're going and the link preview, from one cache.
- **Liveries and voices from Wikidata for new countries** (R6, packs, 8 December). Builds on the first wave beyond Europe. An operator's official colours (Wikidata's colour properties) draft its livery rule, and the country's language picks the announcement template. A country then joins with its trains in their own colours from the first run, and a pack writer only refines.
- **The snow line by rule** (R8, 8 December). Builds on mountain climate counted from the valley floor, and trees bared sooner higher up. The day's snow line comes from the month and the region's climate, so a winter ride up the Albula climbs from bare valley to white slopes.
- **Start near me without the whole index** (R18, R6, 8 December). Builds on splitting the station index by country. Start near me loads only the player's own country's index, which keeps the first view fast as the world fills up.
- **Ride where it's dawn** (*suggested*, start screen, R3, 8 December). Builds on the skeleton reaching Japan, Korea and Taiwan, so the network spans many time zones. One tap finds a journey where the sun is rising now, by the real clock and the sun's position, and starts it there. It's the same seed for everyone in the same minute.
- **Two scripts on the signs** (R6, packs, 8 December). Builds on stations named in scripts without letters. Signs and boards show the local script with its Latin form underneath where the map has one (`name:en`, `name:ja-Latn`, `name:ko-Latn`), as the real ones do. Announcements stay in the local language, and the logbook stamps carry both.
- **High-speed trains by their tag** (R6, 8 December). Builds on trains classed by their network, high-speed and service tags. A high-speed service draws a long-nosed train, a commuter line draws a suburban unit and a night service draws a sleeper, by rule, so Japan's Shinkansen look like bullet trains before any pack is written.
- **Days on the train** (*suggested*, R14, R20, 12 December). Builds on the planner widening to 72 and 144 hours. A journey over several days is shown day by day: night and sleep in a sleeper, the dining car's hours, a stretch on the platform at a long stop, and a logbook page per day.
- **Crowds by how built up a place is** (*suggested*, R8, 12 December). Builds on GHSL's built-up share round each station. The platform crowd, the street's bustle and the evening's lit windows follow the share by rule, so a market town and a capital feel different everywhere without packs.
- **Roofs from the data** (R13, 12 December). Builds on the detail pack's Overture buildings, an eighth of which carry a roof shape. Gabled, hipped and flat roofs come from the data where it has them, and from the region's rule where it doesn't.
- **Blossom and fruit by season** (R8, 12 December). Builds on orchards in rows. Orchards blossom in spring and fruit in late summer, and vineyards turn gold after the harvest, by the place's climate.
- **Autumn by species** (R8, 12 December). Builds on tree species from the forest inventories. Each species turns and drops at its own time, so a mixed wood shows larch gold, beech copper and oak late green together.
- **Quiet hours by the clock** (R4). Builds on ears that adapt. The mix follows the time of day: late trains hushed, the morning rush busier. The time comes from the sim's clock, so the same seed sounds the same.

## A soundscape you'd leave on (the owner, 7 December 2026: "improve the soundscape, it's currently just kind of annoying to have on")

The aim: sound you'd happily leave on for an hour, like a real carriage (a soft low rumble, the wheels' rhythm, long stretches of near quiet), not a wall of synthesised noise. Ideas, roughly in order of how much they'd help:

**Less, and softer**
- **Quiet by default** (**built** 7 December): a lower default volume, and the continuous beds (rumble, air, murmur) far lower against the events; most of the time almost nothing, with sounds that come and go.
- **Cut what grates** (**built** 7 December): high-frequency hiss, rattles, the PA's hum, flange squeal and clicks capped hard or left out; nothing sharp or tinny unless something real is happening.
- **Near silence where it's real**: standing at a station with the doors shut, at night, in an empty carriage.
- **Ears adapt** (**built** 7 December): a layer that's been on for a few minutes eases down, as real ears tune a sound out; a new one fades in slowly, never starts abruptly.
- **Fewer small sounds**: rare, spaced out and never the same twice in a row; a cap per minute, lower than now.

**Real sound where it counts**
- **Recorded beds for the core**: the carriage's rumble, rain on the roof, a station's hall and the wheels on welded track from CC0 recordings (Freesound's CC0 only), looped seamlessly and steered by the journey, with synthesis kept for what must follow the sim (speed, curves, points, passing trains). Recordings are assets, not a dependency.
- **Tuned against reality**: each scene compared with a real recording of the same kind (level, spectrum, how it changes), not only measured in isolation.

**Made for the speaker it plays on**
- **Phone speakers** (**built** 7 December): they can't play the low rumble, so synthesised lows turn into buzz; on a phone's speaker the mix leans on the mids and drops the lows. A setting, Speaker or Headphones, with Speaker the default on phones.
- **Headphones**: the full mix, with the space and the echoes.

**Your choice**
- **A simple mix in the settings**: Train, Station, Weather, People and Announcements, each with its own level.
- **Calm sound** (**built** 7 December): a mode with only the wheels' soft rhythm, the rain and the announcements, the default until the full mix is pleasant.
- **Music instead**: gentle ambient music (CC0 or commissioned) as an alternative to the soundscape (Headphones mode, below).

**Checked like the look**
- **An annoyance budget** in the audio tools (**built** 7 December): loudness, sharpness (high-frequency energy), how much it sounds like static, how often small sounds fire and how periodic anything is, each with a target the sound check holds, on a phone speaker's response as well as headphones.
- **A listening page** (**built** 7 December): the same scenes, before and after, playable side by side for the owner, as the golden views are for the look.

## Sound and language

- **Per unit sound** (**built** 29 November: the 323's whine, a Voyager's diesel, the Pendolino's tilt hum; `docs/DESIGN.md`, Sound); next, recorded or modelled sounds per class.
- **Per country chimes** (**built** 29 November: chimes, sirens and birds in country sound packs); next, the culture packs' chain choosing them.
- **Space-aware acoustics**: the viaduct's openness, a cutting's closeness, the tunnel's roar, the train shed's echo (**built** 29 November: the soundscape engine's echoes per space).
- **Wheel rhythm from data**: jointed track where the data says so, welded rail elsewhere (**built** 29 November: soft rare thuds on welded track).
- **Licensed or recorded announcements**: a clip slot for each line (`docs/DESIGN.md`, Sound).
- **A local radio feel**: a passenger's tinny phone playing something faint and regional.
- **Bells from the map**: church bells from OSM's churches near the line on Sunday mornings and on the hour where that's the custom, through the culture packs' bell hooks.
- **The region's air in sound** (new, beside each region's own air in the look): cicadas in a Languedoc summer, cowbells and still air in the Alps, gulls on the coast, wind on the moors, all from the sound packs by region and season.

## Calm, comfort and access

- **Subtitles for every announcement**, with the language shown.
- **Reduced motion** (**built**: sway off on request).
- **Haptics** on phones: a tick on points, a buzz as the doors close.
- **A calm mode**: no delays or missed connections, just the ride.
- **Sleep mode**: a dimmed screen, quieter sound, a gentle chime before your stop.
- **Ambient window**: leave it running on a big screen, picking journeys round the world.
- **Focus timer**: a 25-minute journey as a work timer, arriving when it's up.
- **One thumb**: every control in reach at the bottom of a phone (**built** 29 November for a phone held sideways).
- **Ride offline** (in part 30 November: the tiles a journey fetches are cached; nothing fetched ahead): before a journey, save its tiles on the device (a service worker, no dependency), with the size shown, so it plays on a real train through a tunnel with no signal.
- **Spoken view**: an accessibility mode that speaks "What's that?" labels for what's passing, as an audio description of the line.

## Making it look good on a phone

- **Tree species from forestry inventories** (from the canopy stream): Germany's Bundeswaldinventur, France's IGN forest map and the UK's National Forest Inventory setting each region's tree mix by data where open.
- **Stone from the geology** (new, after local stone by pack): building stone, cutting faces and soil colour from the bedrock under each place (the British Geological Survey's 1:625,000 map is open under the OGL; Europe's national surveys where open), so the red of Devon, the grey of the Pennines and the yellow of the Cotswolds come by rule, a pack only for exceptions.
- **Tier 0 against the built tiles, on the Coverage page** (new, from the world-on-device measurements): for each built line, how close its tier-0 view comes to the built one and how many bytes each fetches, so retiring hosted tiles is visible line by line.
- **Grass from aerial photos** (from the art direction stream): a colour sample per region from open aerial imagery sets the grass and field palettes from data, not memory.
- **Rain streaks outside** (from the trailer review): rain seen falling across the view beyond the glass, not only on it, thicker against dark backgrounds.
- **Life between towns** (from the trailer review): the empty stretches between settlements given farm traffic, walkers, livestock and isolated farms by rule.

- **Detail by distance**: full detail near the line, silhouettes beyond, a skyline at the horizon from building heights; far towns as baked imposters.
- **A photo mode** that pauses and renders one frame at high quality.
- **Portrait framing**: the window fills the screen and the HUD is one line.

## Riding with others

The foundation is **built** (28 November; `docs/decisions/ADR-2026-11-28-shared-world-on-supabase.md`): shared departures, others in their seats, gestures and set phrases.

- **Ride a friend's journey**: replay someone's trip from its seed, delays and weather.
- **A shared carriage for a famous route** (**built** 29 November as the Daily journey, with its shared departures and a friendly streak).
- **Station channels**: players on different departures meet on a platform *(roadmap)*.
- **The Daily journey by the calendar**: pick the day's journey by rule, favouring a line at its best that season (autumn colour, snow on the Albula in January) or with a festival or match in its packs that day, still one hash of the date for everyone.

## Later, maybe

- **Ghost journeys**: the same journey on a different date: the season and weather changed.
- **Historic runs**: the same line in 1960 behind steam, from historic maps.
- **VR**: a WebXR mode where the headset is the window seat.
