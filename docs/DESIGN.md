# Design

Twin Towns Express (working title) is a first-person passenger journey simulator. You travel as a passenger, between Stockport and its twin towns: Béziers (twinned 1972) and Heilbronn (twinned 1982), by train, coach and ferry. The pleasure is that it feels like the real journey: the platform, the train pulling in, finding a seat, the line unrolling past the window, the announcement in the local language, the connection at the far end.

It is a simulator, not a tycoon or a roguelite: no money, no score pressure, no random story cards. Things go wrong only as real journeys go wrong (a late train, a missed connection, rain), drawn from the journey's seed.

## Destinations

The twin towns are the first goals, not the whole game (the owner, 28 November 2026). A player starts in Stockport with Béziers and Heilbronn as the goals offered; arriving at one, they set a new one: the other twin town, or one of a couple of options in other countries reachable from where they are (by train, coach or ferry). So the game is a chain of journeys across Europe, each picked from a small choice at the end of the last, with the routes behind each choice as data. Where the player has been is kept in the journal and on a map; nothing is scored.

## The journey

One continuous journey, in first person throughout. A route is a chain of legs; the passenger's state moves through:

1. **Waiting**: on the platform (or at the stop, or the quay), with the departure board, the announcements and the train arriving.
2. **Boarding**: the doors open, you step on.
3. **Finding a seat**: a window seat on the side you chose (settings), facing forwards where the train allows.
4. **Riding**: seated, looking out. Drag to look round the carriage and out of the windows on both sides.
5. **Calling**: at each stop the train brakes, stands, the doors open and close, people get on and off.
6. **Alighting**: at your stop you get off onto the platform.
7. **Connecting**: walking the connection (a footbridge, a concourse, a street, a port), on to the next leg's wait.

The sim (`src/sim/journey.ts`) holds all of this as a pure, seeded state machine: where the train is (chainage along the leg's track), its speed, which phase the passenger is in, the clock, delays. The view draws whatever the sim says. The same seed gives the same journey.

### Train motion

A train runs along its leg's track at the line speed (`speeds`, real mph by chainage from OpenStreetMap's `maxspeed`), accelerating and braking at realistic rates and looking ahead for lower limits and stops, so it slows for the curve into Piccadilly when the real one does. It leaves each call at its timetabled time (later if it arrived late) and stands at least a dwell.

### Windows and the outside view
- **Windows are bigger than real, on purpose**, so you can see out: about 30% taller (the sill lower, the head higher) and wider with the pillars at half their real width, on every unit and on the other trains. One tunable pair in `src/sim/units.ts` (`WINDOW_TALLER`, `WINDOW_PILLAR`; 0 and 1 give the real proportions) is applied by `unitFor`, and the interior reveals, the glass and the bodyside openings all follow it.
- **Outside view**: the eye button on the HUD toggles First person and Outside. Outside (`src/render/outside.ts`) orbits the passenger's train (drag to orbit, pinch or wheel to zoom 15 to 400 m), with presets Alongside, High and Behind; on the platform or walking it follows from behind and above (4 to 60 m). The orbit is relative to the train's heading, which it follows smoothly, and the camera stays above the ground's height plus a clearance. Switching eases over about a second. The world streams round what the camera looks at, not the camera. Roof equipment (vent boxes, pantographs on electric units, exhausts on the Voyager) is drawn for the view from above; it is from memory.

### Time control

- **True pace** (1×) is the default: the journey takes as long as the real one.
- **Faster** (4×, 16×) for the dull bits.
- **Skip to the next thing worth seeing**: jumps to just before the next event: a train arriving, a call, a station passed, a viaduct, a tunnel, a landmark the route marks as worth seeing, the arrival. Never past it.

### The other passengers

Everyone else on the train and the platforms is planned by `src/sim/crowd.ts` from the journey's seed, because who sits where matters. Each has a trip (on at one call, off at a later one; or already aboard; or waiting for another train), from the demand in `src/data/crowd.json`: an hourly profile for weekdays, Saturdays and Sundays (busy peaks, a quiet midday, Saturday shoppers into Manchester through the late morning), a weight for each station, more already aboard and more suitcases on the long-distance trains, pairs and children at weekends, and a match crowd in their colours when a fixture is listed (none is yet). The time of day chosen at the start moves the hour, so a night train is near empty.

Each has luggage (none, a bag, a rucksack, a suitcase, a bike, a pushchair), a look (age, height, build, coat, trousers, hair, a beanie or flat cap, a scarf, an umbrella to hand) and a timeline: they turn up over the minutes before the train and wait where people wait (under the canopy, by the way in, where the doors will stop, spread along); when it stands they go to the nearest door and queue either side, let the people off first, step aboard one by one, walk the aisle and pick a seat (by the glass, away from strangers until it fills, facing the way it goes, near their door, beside the one they're with), put a bag on the rack and sit; some stand in the vestibule, and anyone with a bike or a pushchair does. Before their stop they get up, take the bag down, wait by the doors and step off when they open, then head for the way out. Anyone who'd reach the doors after they start closing waits for the next train. Which side they get off and wait on is the sim's platform side for that call, never assumed, and on a platform they stay between its edge and its back (its mapped outline's width from the track). Nobody shares a seat, the passenger boards behind the last one off at their door, and the passenger's seat (and the one facing it) is never taken: it's chosen from the seats left free on arrival.

The state at a moment is a flat list (`Crowd.at(t)`: id, role, phase, car, seat, position in the platform's or the train's frame, facing, how far sat, reaching, walking, the look), drawn by `src/render/crowd.ts`. `addExternal` and `removeExternal` put a real player on a seat, which leaves the others' choice and replans everyone round them; the shared world will feed players through it.

Drawn, each figure is jointed (hips, torso, head, two-part arms and legs, hands; one instanced mesh per part type, about twenty draws), with a stride from the distance walked, smooth turns, sitting down and standing up, reaching to the rack; seated, some on their phones, some looking out, someone asleep against the glass, a child pointing out on the viaduct; standing, a hand on a pole; an umbrella open on an uncovered platform in the rain. Far figures are a single body and a head; Low draws fewer and switches sooner.

### Things to do from your seat

The HUD's tools carry a camera and the journal beside the ticket (`src/ui/aboard.ts` joins them up). None of it changes the journey.

- **The camera** opens a viewfinder over the view: the frame (4:5 upright on a phone, 3:2 otherwise) with its corners and thirds, the place and the way you're looking along the top, and a little zoom (1×, 2×, 3×). Dragging still looks round. The shutter takes the renderer's frame cropped to the viewfinder as a JPEG (up to 1600 px wide), with a click and a flash. Each photograph is captioned from where you are (`viewWords`, `src/sim/secrets.ts`): the station and platform, the stretch of line (a viaduct, a cutting, a depot), or between two stations; the compass way you're looking; the time, the date and the weather; and the landmarks and secrets in the frame.
- **The album** shows the journey's photographs as postcards, then the earlier journeys'; each can be shared (the device's share sheet) or saved as a file. Photographs are kept on the device in IndexedDB (`src/app/album.ts`), or in memory for the visit when it's blocked.
- **The ticket** is an orange-and-cream National Rail card: Off-Peak Day Single, Stockport to Manchester Stations, route Any Permitted, with the illustrative fare printed on it as texture, not a score.
- **The guard** (Northern's conductor, or the train manager on an Avanti or CrossCountry train) comes down the aisle of your car after a call on most journeys, seeded on its own stream so the journey's other draws don't move (`src/sim/guard.ts`): a pause at a row or two, then at yours, "Tickets from Stockport, please", spoken and written. The time drops to true pace, and Skip stops for it. Show the ticket (tap it) and it's clipped, with a notch and the operator's stamp; they say thanks and walk on. Don't, and they move on after a while.
- **The journal** (`src/ui/journal.ts`, kept in `localStorage` across journeys by `src/app/journal.ts`) has a page for each journey: the date, the train, a hand-drawn strip map of the line from the run's own track with its stations, the photographs pinned beside the line where they were taken, a star where each secret was found, the ticket tucked in the corner (clipped if it was checked), and the secrets' stories. No totals or score.

### Local secrets

Each route carries `secrets`: things people from the place would recognise, found somewhere along the journey: "See it. Say it. Sorted." on a British train, Stockport's platform 0, the Unicorn Brewery below St Mary's, Manchester's worker bee. Each says how it's noticed (`src/sim/secrets.ts`): **see** (its OpenStreetMap position, aimed a height above the ground, noticed from within a range by looking at it, near the middle of the view, for about a second, or by photographing it), **hear** (words in an announcement, heard at 4× or slower), or **feature** (looking out of a window while the train is on one of the leg's features, such as the viaduct). Finding one is quiet: a soft chime, its name for a moment by the journal button, and a line in the journal. A secret found once isn't found again on a later journey. They're part of the world, not pop-ups; there's no line of sight test yet, so one behind a building still counts if it's in range and in view.

## Routes as data

A journey is a route file (`src/data/routes/<id>.json`, the shapes in `src/sim/types.ts`), never code (`docs/decisions/ADR-2026-11-28-routes-as-data.md`). A route has:

- **places**: stations, stops and ports, with their language for announcements; their **platforms** (OpenStreetMap's outline, the edge beside the platform's own track and which side of the train that is, its track_ref, and its shelter, bench and tactile tags); their **structures** (canopies, train sheds, footbridges); and **paths** on foot between platforms, with heights and stairs, for a platform alteration.
- **legs**: each a mode (rail, walk and bus today, a coach being a bus leg; ferry to come) between two places. A rail leg has the real **track** the train runs on (from OpenStreetMap, about every 20 m), the rail level along it, the **line speeds** and **electrified** stretches, the **calls** (with platform and timetabled times), the stations it **passes**, its **features** (viaducts, bridges over and under, tunnels, cuttings, rivers, roads, junctions, depots, landmarks seen from the train, each with its OSM geometry), its **announcements**, the neighbouring **lines** and the **signals** seen from the train, and **notes** on where each number came from.
- A rail leg can offer several trains over the same line (**services**): its own fields are the default run, and each other run has its own service, track (chainage from its own first point), calls, speeds and announcements, with `featureAt` giving where the leg's features fall on its track. A run with `alt` is the same train after a platform alteration. `runOf(leg, id)` in `src/sim/route.ts` gives any run as a full leg.
- **secrets**.
- **ways** to make the journey (by train with a connection, by the 192), each a list of leg ids, and what replaces some of them when the line is blocked.

A route's **connections** live in a file beside it, `src/data/routes/<route>.connections.json` (written by `tools/osm-to-connections.mjs`), and `withConnections` (`src/sim/connections.ts`) merges them in: places field by field (a platform with the same id is replaced, sided for the connection's own leg; paths are added), legs and ways appended. The route file and its connections can then be rebuilt apart.

A route's **tracks** live beside it too, `src/data/routes/<route>.tracks.json` (written by `tools/osm-to-tracks.mjs`), merged into each rail leg as its `network` by `withTracks` (`src/sim/tracks.ts`): every OSM `railway=rail` way along the leg at its full geometry, cut where ways meet, and the switches, diamonds and buffer stops. The renderer draws every track from it, by rules that hold at any junction: `strands()` joins the pieces that run straight on through each node into continuous tracks, smoothed through OSM's points (never more than 0.25 m off its line, so the trains' 20 m tracks stay on the rails) and leaving a switch tangent to the track they leave; where two tracks come close enough for their sleepers to overlap, the one first in precedence (running lines, then crossovers, then sidings, the longer first) lays long timbers under both and the other none; every track OSM ends at a buffer stop gets one; and the overhead line's portals stand square to each wired track about every 58 m, spanning every track beside it out to a gap of 7 m, with posts clear of every track, so no wire hangs without steel however wide the throat. The runs' own tracks stay the trains' paths.

A route's **walkable areas** live beside it as `src/data/routes/<route>.walkable.json` (written by `tools/osm-to-walkable.mjs`), merged into each place as its `walkable` by `withWalkable` (`src/sim/walkable.ts`), for walking to a chosen place in a station: the **areas** (each numbered platform, the concourse, the platform ends behind the gateline, and every stretch of the station's paths with no floor of its own as a 4.2 m corridor: footbridge, subway, ramp, stairs, travelator) with their heights above platform level; the **barriers** (the gateline along the concourse's side facing the platforms, a passage between each cabinet; and gates across every way off the concourse floor that doesn't pass it, such as up to 13 and 14), each with its gates as distances along its line; and the **places** to walk to (every platform, a spot 3 m back from the middle of its edge facing the track; the concourse's shops, cafes and food by their OSM names; the toilets, ticket office, exits, lifts and the Metrolink stop from OSM's nodes), each with where to stand and which way to face. `walkGraph` joins the areas where they meet at the same height, crossing a barrier only through a gate, and `routeBetween` finds the areas from one to another.

A **walk leg** is a path (OSM's footways and streets), or a place's `paths` between the platform the passenger arrives at and the one the next train leaves from (Piccadilly's are from OSM's footways, corridors, travelators and escalators, with heights from their `level` tags), or out of sight (a way through a station the data doesn't map: the screen fades, with its goal as a caption, for its minutes). A street walk's heights are the ground's, straight across its bridges. A **bus leg** has its road (OSM, every 15 m), its speed limits, traffic signals and bridges along it, its stops from NaPTAN, and a timetable (first, last, every so many minutes); `replacement` marks the coach for a blocked line.

Which side of the train a landmark is on is never written by hand: the feature gives where it stands, and `sideOf` (`src/sim/route.ts`) works it out from the track. More routes (Newcastle to Amsterdam by ferry, Dover to Calais) are more files, plus their world tiles.

## Connections

The journey is a chain of legs (`src/sim/legs.ts`): a rail leg is a `Journey` (`src/sim/journey.ts`), a walk a `Walk` (`src/sim/walk.ts`), a bus or coach a `BusRide` (`src/sim/bus.ts`). Each step has its own time, from 0 when the passenger reaches its start, and starts at the clock the last one ended. The page (`src/main.ts`) runs one step at a time and moves on when it ends; the trains are drawn as before, walks and buses by `src/render/legs.ts`.

- **The connection.** The ticket plans on the first train leaving the station's minimum connection time (Piccadilly's 15 minutes, `mct` on the place) after the first train's timetabled arrival. The passenger crosses to its platform; if the first train was late enough that they'd get there after its doors shut, it's gone, and they take the next they can make: the HUD says "Your connection has gone · the next is 10:02 from platform 14", the concourse boards show it "Departed". No game over. `?miss=1` forces it, for the checks.
- **Walking.** First person at walking pace (1.3 m/s on the level, slower on stairs, quicker on a travelator, standing on an escalator), the eyes bobbing gently in step (not with reduced motion), the goal on screen ("Platform 13 · 09:44 Liverpool Lime Street · 4 min walk"). Skip goes to the end. Through Piccadilly the walk goes along the platform to the concourse, across it past the shops, onto the travelator and up to the bridge to 13 and 14, under the hanging signs.
- **The bus.** The passenger waits at the kerb, the next bus from the timetable (a little late or early, by the seed) pulls in with its front door at the pole, they board, tap in, climb the stairs and take the top deck's front seat (a coach: the second row by the door). It drives the real road: up to the limit where it can, slower round corners, held at red lights now and then, through a slow patch of traffic, stopping where someone's waiting or the bell's been rung, and always at theirs. "Next stop: Kingsgate" is said before each stop it calls at; the passenger rings the bell before theirs ("Bus stopping" lights up), stands, and steps off at the kerb.
- **The 192** is the other way on the start screen ("slower, but every few minutes"): the walk from Stockport station's Station Road stop to Mersey Square, then the 192 along the A6 to Piccadilly Gardens, about 45 minutes.
- **Rail replacement.** Three mornings in a hundred (the connections file's `blocked` odds, with their causes; `?blocked=1` forces it) the line is blocked: the start screen says so, and the train way's first train and the walk across Piccadilly are replaced by the walk out to the coaches on Station Road, the coach along the roads beside the line calling at each station's road side, and the walk in to platforms 13 and 14 for the train on.

## The frame

Game metres: x east, z south of the route's origin, y up in metres above the datum (Ordnance Datum in Great Britain), on a flat equirectangular projection about the origin (`src/sim/geo.ts`). It matches The Commute's, so its tiles line up. The projection is good to a few metres within about 50 km of the origin; a long route (Stockport to Béziers is about 1,400 km) is cut into **regions**, each with its own origin and tiles, and the view moves the train and camera from one to the next at a seam where nothing is in view to jump (a tunnel, a station, the sea). This is not built yet; see the open questions in `docs/ROADMAP.md`.

## The world

Built from map data, not invented (`docs/DATA.md` has the sources and licences):

- **Terrain**: the Environment Agency's LIDAR DTM (1 m) in England, sampled finer near the line (`tools/lidar-to-terrain.mjs`). Outside England, other elevation data stands in (`docs/ROADMAP.md`, Elevation outside England).
- **Buildings**: every building in OpenStreetMap, its height from its tags or from the LIDAR (surface less terrain), its roof from its tags or the LIDAR, terraces joined into rows (`tools/osm-to-world.mjs`).
- **Trees, hedges, streets and ground cover** from OpenStreetMap and the LIDAR.
- **The line**: track geometry, platforms and line speeds from OpenStreetMap (`tools/osm-to-route.mjs`, `tools/osm-to-sections.mjs`); station names and codes from NaPTAN.
- **Stations and landmarks** drawn from parts (platforms, canopies, footbridges, arches, piers) placed from the data, with a `note` where a detail is from photographs or memory rather than survey. A train shed's span (OSM's `building=roof` with its height and rise) is a segmental arch of glass between its long sides, slated at the edges, on lattice ribs every 7.5 m, valley girders on cast iron columns every 9 m and glazed end screens, each rib spanning only where the outline is its full width; a glass building (Piccadilly's 2002 concourse front) is a curtain wall with mullions and floor bands; under a shed each platform's number hangs near each end and every 60 m, with pendant lamps.

The world streams in tiles round the train, ahead of it, and drops what's behind, so a phone can draw it.

## Shorter journeys (the owner, 28 November 2026)

Journeys can feel faster and be shorter than the real ones, so long as the trip stays seamless from station to station: the player never sees a cut, a loading screen or a jump. Not everything needs drawing. The tools:

- **A faster clock**: the journey's clock can run ahead of the train (as The Commute's does), so a real 2-hour run reads as 2 hours on the clock but takes far less play time. The announcements, boards and arrival times use the clock.
- **Condensed stretches**: a route marks the dull stretches between the places worth seeing. There the train runs a shortened stretch of line: the real track either side of it, joined seamlessly at a seam that hides the join (a cutting, a curve, a tunnel, a bridge, a station passed at speed), with simpler scenery built from the same data. Stations, junctions, landmarks, viaducts and the approaches stay at full length and full detail.
- **Scale by length**: a short route like Stockport to Piccadilly stays nearly true; a long one (London to Paris, Paris to Béziers) condenses most, so a 5-hour journey can play in a fraction of that, still continuous.
- True pace, 4×, 16× and skip stay as they are on top of this; the real distances and times are still shown on the ticket and in the journal.

How condensing a stretch keeps the line's direction, height and the world's tiles consistent is the open design work (docs/ROADMAP.md).

## Time, light and weather

The journey runs on a real date and clock: the sun is where it would be for that date, time and place, and the light turns through the day. A missed connection means the next service, as it would.

- **When to travel** is chosen on the start screen (Early, Morning, Midday, Dusk, Night; `src/sim/timeofday.ts`). A route's times are a pattern through the day, so another time moves every time in the route (the start and every call of every run) by whole hours, keeping the minutes past the hour and with them the other trains' timetable. The sun and the sky follow the clock: grey under cloud, a warm glow low at dusk, deep blue at night.
- **The weather** (`src/sim/weather.ts`) is drawn from the seed and the date's climate (`src/data/climate.json`: Manchester in late November is mostly overcast, often wet, sometimes clear and frosty, now and then foggy), or fixed on the start screen (As it comes, Clear, Rain, Fog). A kind of day sets the cloud, the rain and how far you can see; the rain comes and goes in showers and lulls over the journey, and the ground stays wet after it. The view (`src/render/weather.ts`) draws overcast skies and flatter light, fog drawing the view in, rain falling round the camera and slanting with the train's speed, rain on the window (beads landing, drops running back along the glass at speed and down it when standing), wet darker platforms with puddles holding the sky, and frost on a clear cold morning; the sound has the rain's hiss outside and its drumming on the roof inside.
- **The night** is one uniform for the whole world, `NIGHT` in `src/render/scene.ts` (0 by day to 1 in the dark, eased from the sun's height): the platforms' lamps and the platforms they light glow, a light in the carriage keeps the people near you lit, the windows turn to mirrors of the lit carriage, and the other trains' windows glow. Anything else lit after dark (buildings' windows) reads the same uniform.

## Other trains

The line is busy: the other services on the four tracks run while the passenger travels (`src/sim/traffic.ts`, `src/data/traffic.json`), seeded and deterministic. Each runs on its own lane (Down and Up Slow, Down and Up Fast, the lines through Piccadilly's platforms 13 and 14), measured from the route's own map data as an offset across the line from the default run's track, at the line speed and its own top speed, with its own stops: Avanti Pendolinos and CrossCountry Voyagers each way, Northern's stoppers, TransPennine and East Midlands trains through to the Airport and Liverpool, a container or stone train behind a Class 66 now and then, and rarely the yellow New Measurement Train. Up trains stand at Piccadilly's platforms before they leave; down trains stand there after they're in. A train that would run into another on its track (or into a train the passenger can choose) waits behind it. The trains the passenger didn't choose run their own journeys on their own runs and stand at their platforms. You see them pass the other way, with the whoosh and the pressure wave; overtake or be overtaken on the fasts; and on Stockport's departure board among the choices. They're drawn cheaply (`src/render/traffic.ts`): each unit's exterior from the passenger's train's own models, instanced by kind of car.

## Timetables and disruption

Each service's state is drawn from the journey's seed when it starts (the owner, 28 November 2026: a bit of smart randomness that can change which train the player picks): mostly on time, sometimes late with a cause, now and then cancelled or short-formed, sometimes moved to another platform. The draws are correlated as real disruption is: a signalling fault holds every train on its lines, a late express can be held behind a stopper on shared track. The odds and causes are data, not code, so each route can have its own. The boards and announcements show it the way the country's real ones do ("Exp 09:24", "Cancelled", "Formed of 3 coaches"), an estimate of each train's arrival helps the player choose, and an expected time can slip again while they wait. The same seed gives the same boards.

## Sound

Synthesised in the page (no recordings yet): the rumble and wheel noise rising with speed, the traction motors, the hollow note over a viaduct, the doors, the chime, the station's hubbub. Announcements are spoken by the device's own voice in the announcement's language (`speechSynthesis`), so the quality varies by device; see the open questions.

## The four layers

`src/sim/` (the journey, pure), `src/data/` (routes and tiles, plain data), `src/app/` (the clock, storage, prefs), and the view (`src/render/` Three.js, `src/ui/` the panels). The sim never names the DOM or imports the view, so it runs the same in a test and on the page (`docs/decisions/ADR-2026-11-28-layers-and-seeded-sim.md`).

## Saves

A journey in progress saves on the device (`localStorage`), versioned JSON: the way, the train, the seed, the seat, which step of the trip and how far into it. Before the first release the save carries no compatibility promise.
