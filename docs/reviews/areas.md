# Area review

A standing review that goes region by region through every built region in `src/data/network/network.json`, takes
screenshots at phone size, judges each place against the real one (from the data and the culture packs, no aerials),
fixes what can be fixed by rule, and proposes the rest (`docs/IDEAS.md`, Area review). Shots come from the `review-*`
moments in `tools/shots.mjs` (six a region: `platform`, `seat`, `outside`, `high`, `town`, `dusk`), written to
`build/shots/` (git-ignored), the first round's before shots in `build/shots/before/`.

## Round 1 (29 November 2026)

Six moments at phone size (390 x 844) in every region, first station to last: Greater Manchester (Stockport to
Piccadilly), Heilbronn (Neckarsulm to Heilbronn Hbf), Béziers (Béziers to Agde), Fürth and Nuremberg (Cadolzburg to
Nürnberg Hbf), the Albula line (Thusis to St. Moritz). The Channel route (St Pancras to Paris Nord) didn't settle in
25 minutes in the headless browser and has no shots this round (next round: fewer moments, a longer wait).

### Fixed, by rule

- **Every region, trees through the window** (`phone-review-manchester-seat`, `phone-review-beziers-town` before): the
  tree tool's spread is the crown's radius, but the renderer's clearance treated it as a diameter, so a big lineside crown
  hung over the track and filled the window. Crowns now stop 3.4 m from the line, trimmed to fit
  (`src/render/buildings.ts`, CROWN_CLEAR).
- **France and the Alps, British trains** (`phone-review-beziers-outside`, `phone-review-albula-high`): Régiolis and the
  RhB's Capricorn fell through to a Class 323 in Northern colours. Now a TER unit in SNCF grey with a blue band and a
  metre-gauge unit in Rhaetian red (`src/sim/units.ts`), for every line the builder names so.
- **Short cars, blank end bays** (`phone-review-beziers-town`, `phone-review-albula-seat`, `phone-review-albula-town`
  after the unit fix: a solid beige wall at the window, at first taken for the ground over the train): the renderer dropped a window running past a car's end
  margin instead of trimming it, so cars under about 19 m (the FLIRT stand-in at Heilbronn and Nuremberg too) had no
  end-bay windows. Now trimmed (`src/render/train.ts`).
- **Germany, Switzerland, France, Belgium: British platforms** (`phone-review-heilbronn-platform`): brick faces, buff
  blister paving and a yellow line everywhere. Now from the sign style (`src/data/countries/signs.json`): concrete
  faces, pale tactile strip and a white line on the continent; SNCF's and SNCB's station buildings in pale stone,
  Switzerland's rendered.
- **Everywhere outside Britain, British houses** (`phone-review-fuerth-outside`): chimney stacks with rows of pots at the
  party walls, and bay windows, on Franconian houses. Now a style-pack value (`chimneys`, `bays`): the `gb` pack keeps
  them, everywhere else gets a plain chimney and a flat front (`src/render/world/dress.ts`, `src/sim/packs.ts`).
- **Occitanie and Hauts-de-France, only the country pack**: Béziers and Agde, Calais and Lille had France's broad pack
  only. New regional packs `fr/occitanie` (Occitan on the walls, féria, vendanges, rugby, the Canal du Midi, a regional
  paper, a Languedoc build style) and `fr/hauts-de-france` (Ch'ti words, the Braderie, carnival, friteries, a Nord build
  style). `phone-review-beziers-town` after shows L'Écho du Midi on the seat.
- **Every page, the overheard line behind Window / Ahead** (`phone-review-manchester-seat`): it now sits above the
  buttons in portrait (`src/ui/styles/overheard.css`).
- **The Channel route's name**: its region was called "London St. Pancras International" on the loading screen; now
  "London to Paris" (`data/lines/london-paris.json`, `regionName`).
- **The tool's palettes, Switzerland and Austria** (`phone-review-albula-platform`: red brick and slate round Thusis):
  `tools/osm-to-world.mjs` had no CH or AT palette, so their squares fell through to Britain's suburbs. Added; the hosted
  tiles keep the old look until they're rebuilt (proposed).

### Proposed (docs/IDEAS.md, Area review)

Rebuild the Albula and Béziers world tiles; Eurostar's unit and announcements; units by the
stretch a train runs, not the whole corridor; the Glacier Express; the TER operator for Narbonne to Avignon; vines for
the Languedoc; Kent's pack; tree clearance by height.

### Checks

`npm run rules`, `npm test` (207 pass), `npm run build`, and `node tools/check.mjs` perf, crossing, tier0, ride,
layout and camera (results in the round's message).

## Round 2 (30 November 2026)

New since round 1: the skeleton network, every station and line in Great Britain at tier 0 (2,578 places, 1,340
patterns), with map buildings from OpenFreeMap round skeleton lines. The built regions had no changes to how they look
beyond round 1's own fixes, so this round went to the skeleton: four journeys, four moments each (platform, seat,
outside, town) at phone size: the West Highland (`gb-highland`, Fort William to Mallaig), the Conwy Valley (`gb-wales`,
Llandudno to Blaenau Ffestiniog), London's suburbs (`gb-london`, Waterloo to Clapham Junction) and the St Ives branch
(`gb-cornwall`, St Erth to St Ives). Before shots in `build/shots/r2-before/`.

### Fixed, by rule

- **Every British operator in Northern's colours** (all four journeys): the skeleton's 1,340 patterns use three units
  (Class 323, 195, 390), and only Avanti and CrossCountry had their own livery. Now every operator's livery is data
  (`src/data/countries/liveries.json`, tokens in `tokens.css`): ScotRail, GWR, TfW, Southern, Southeastern, SWR,
  Thameslink, Greater Anglia, LNER, c2c, Chiltern, WMR, Merseyrail, the Overground, Lumo, the Caledonian Sleeper, Grand
  Central, TPE, EMR, Translink, Irish Rail, Eurostar and Go-Ahead's bwegt, over whatever stand-in unit the rule chose; the
  passing trains too (`src/render/traffic.ts`, which also stops turning a Régiolis or Capricorn into a Class 323).
- **Every British station signed as Northern's** (`phone-review-gb-highland-platform`): Britain's default sign style is
  now National Rail's, with the manager by region (`signs.json`, `regions`): Northern across the north of England,
  ScotRail in Scotland, TfW in Wales, Translink in Northern Ireland.
- **Scotland and Wales built like southern England** (`phone-review-gb-highland-seat`: hedged farmland and a red barn
  at Lochailort): new regional packs `gb/scotland` (harled walls, stone, slate, tenements, stone dykes and conifer woods;
  Scots and Gaelic phrases, ceilidh, Burns Supper, Hogmanay, Highland Games) and `gb/wales` (valley terraces, stone and
  slate, small hedged fields; Welsh phrases, Eisteddfod, Gŵyl Dewi, noson lawen, Wenglish chatter). The north-west
  pack's box stops at 55° N so Dumfries is Scotland's. The packs' walls, roofs and fields apply where tier 0 builds by
  rule; the seat view at Lochailort is mostly the map's woods and looks the same after (the moor proposal below is the
  rest).

### Proposed (docs/IDEAS.md, Area review)

Bilingual names on boards in Wales and Scotland, and TfW's announcements in Welsh; the sea and estuaries for tier 0;
the Highlands' moor and mountain cover; the waiting spot clear of shelters; big junctions in the skeleton.

### Checks

`npm run rules`, `npm test`, `npm run build`, and the check groups perf, crossing, tier0 and ride (results in the
round's message).

## Round 3 (30 November 2026)

New since round 2: the backbone from Manchester built in detail (to Euston, Liverpool, Leeds, York and Sheffield, the
Avanti's way via Stoke and the Trent Valley), the North West batch, the whole London to Paris world hosted, and daylight
kept in the Outside views in a tunnel. The coordinator asked for the Outside cameras in a tunnel. Shots at phone size:
the Hope Valley (`hope-valley`, Hazel Grove to Sheffield), the Pennines (`pennines`, Piccadilly to Leeds), the West Coast
into Euston (`euston`, Rugby to Euston), Liverpool (`liverpool`, Oxford Road to Lime Street), four moments each, the
Channel route at last (seat, outside, town), and the Runplanas-Tunnel on the Albula line from Alongside and Behind
(`review-tunnel-*`, before shots in `build/shots/r3-before/`).

### Fixed, by rule

- **Every tunnel, the Outside cameras inside the hill** (`phone-review-tunnel-alongside`, `-behind`: before, among the
  hillside's trunks and in the slope): with the train in a bore, the view eases up over the hill, to at least 40
  degrees and 110 m and 24 m clear of the ground at the camera (over the crowns), and back down when the train comes
  out (`src/render/outside.ts`).

### Seen and fine

The TransPennine train in its own colours over the brick viaduct near Dewsbury; Eurostar in its own colours on the way
into Paris; the Hope Valley's first way back to Stockport for the non-stop TransPennine is the planner's fastest, the
direct stopper the next.

### Proposed (docs/IDEAS.md, Area review round 3)

The big termini (Euston, Leeds, Gare du Nord); the Outside camera behind buildings; landmark chatter tied to its
landmark; winter fields in northern France.

### Checks

`npm run rules`, `npm test` (226 pass), `npm run build`, and the check groups camera and perf (results in the round's
message).

## Round 4 (30 November 2026)

New since round 3: trams and metros in the cities (Sheffield, Birmingham, Manchester, the Paris Métro, the Blackpool
tram), London's 11 bus from Waterloo, hedgerows, walls, fences and gardens along every line, trees from the canopy map,
streaming, weather and climate. Shots at phone size, four moments each: the Blackpool tram (`blackpool-tram`, Blackpool
North to Pleasure Beach), the Paris Métro (`paris-metro`, Gare du Nord to Châtelet), the 11 (`london-bus`, Waterloo to
Westminster Abbey), Sheffield's Supertram (`sheffield-tram`, the station to the University); and `walls-edale` and the
Albula seat and dusk again for the canopy's trees and the new walls.

### Fixed

Nothing this round. The new streams' packs already carry their own boundaries (an edit of mine that would have
replaced the Scotland, Wales and Hauts-de-France packs' `bounds` was undone before it was committed).

### Seen and fine

The Blackpool tram in purple and white along the Promenade; the 11 a red double-decker by the river near Westminster;
the dry-stone walls on the moor above Edale from high; the crown clearance holds for the canopy's trees (round 1's
rule covers them, the same placement).

### Proposed (docs/IDEAS.md, Area review round 4)

The bus's top-deck seat facing a red panel; the Métro's stations as bare grey boxes; Supertram's livery; the low tram
stops drawn as railway platforms.

### Checks

`npm run rules`, `npm test`, `npm run build` (only the shot tool changed).

## Round 5 (30 November 2026): the whole line at once

The owner asked for a continuous shot of a whole line that a person can read; built first, then used for this round:
`tools/linestrip.mjs` (docs/DESIGN.md, Reading a whole line) makes contact sheets (a frame every N m from the seat and
from Outside high, 24 to a labelled page) and a slit-scan strip of each side (rows of 2.5 km, km ticks, stations and
features named, a tunnel's stretch dark). Sets so far in `build/strips/`: `stockport-piccadilly` (250 m frames; the
strip at 300 m slices), `hazel-grove-sheffield` (750 m frames, 250 m slices, `--way direct`), `thusis-st-moritz`
(1000 m frames, 300 m slices). Cadolzburg to Nürnberg, Béziers to Agde and Fort William to Mallaig (tier 0) were still
rendering when this was written: each step jumps the ride, a few seconds in the software-rendered browser here, so a
60 km line takes about an hour and a half at those spacings.

### What the pages showed

- **Stockport to Piccadilly** (`sheet-window-01.jpg`, `sheet-high-01.jpg`, `strip-left.jpg`): the viaduct over the
  Mersey, Heaton Norris junction, the terraces and Ardwick's flats into the Piccadilly throat all read in order. The
  new garden back fences (another stream's) stand as long brown slabs across the lineside fields from Heaton Lane to
  Crossley Road, and a few panels stand askew on sloping ground (Clare Road, Crowcroft Road).
- **The Hope Valley** (`sheet-window-01..04`, `sheet-high-01..04`, `strip-left.jpg`): Disley, Cowburn and Totley
  tunnels as long dark runs (in the strip they showed white sky, the side camera inside the hill: fixed, below), sleet
  from the new climate; the Edale valley one lawn green from high, no moor above it.
- **The Albula line** (`sheet-window-02.jpg`, `sheet-high-02.jpg`, `strip-left.jpg`): snow lying by altitude above
  Bergün; green broadleaf crowns and bushes standing in the snow; from high, olive-green bands along the line where the
  ground beside the track is steeper than snow holds (over 45 degrees).

### Fixed, by rule

- **The strip in tunnels**: the side camera sat inside the hill and drew white sky; a tunnel's stretch is now drawn
  dark and not rendered (`tools/linestrip.mjs`, the features' extents through `window.__view.strip.marks`).

### Proposed (docs/IDEAS.md, Area review round 5)

Garden back fences across lineside land; broadleaves bare where snow lies; the formation's steep slopes in the Alps;
moor above the dales (the Highland proposal, for the Peak too).

### Round 5, the rest of the lines (later the same day)

Sets: `cadolzburg-nurnberg-hauptbahnhof` (500 m frames, 200 m slices), `beziers-agde` (500 m, 200 m),
`fort-william-mallaig` (tier 0, 1500 m frames, 400 m slices; before shot of its first run in `build/strips/r5-before/`),
and the Hope Valley strips again with the tunnels dark.

- **The tool on skeleton lines, fixed**: on Fort William to Mallaig the strip read a range of -1.5 km and then every
  frame stood at the same place. A skeleton line's stops carry no chainage, the snapshot's chainage drops to 0 once the
  train has arrived, and Journey.timeAt reads a table a condensed skeleton run doesn't fill. `window.__view.strip` now
  reads the range and the stations from the train's own timeline (a second before arrival) and finds a chainage's time
  by halving on it, which holds on every tier.
- **Cadolzburg to Nürnberg, a bug (not fixed here)**: the train's calls from Cadolzburg to Fürth-Dambach all fall before
  the journey's start (Cadolzburg departs at -1017 s), so the ride opens with the passenger on Cadolzburg's platform
  while the train is already 10.4 km down the line, and the first 10 km can't be reached. Round 1's shots there worked.
- **Fort William to Mallaig, a bug (not fixed here)**: along Loch Eil (9 to 16.5 km) the shore stands up as sheer
  cliffs, drawn in the water's colour from the seat, so the loch looks like a blue wall. The terrain tiles load here, so
  it's the tier-0 ground or its painted water on a near-vertical face. (A change painting water polygons' holes
  even-odd was tried and didn't change it, and was left out.) Also: the skeleton timetable gives Morar to Mallaig no
  running time (Mallaig arrives when Morar departs).
- **Béziers to Agde**: one lawn green across the plain from high, no vines; the vineyard proposal (round 1) stands.

## Round 6 (30 November 2026)

From the coordinator (the trailer session's notes): the Outside cameras on steep ground, Fürth's alongside view in the
trees, January's snowfall, and the Cadolzburg journey. Shots: `review-albula-rugnux-alongside`,
`review-albula-chase-80`, `review-fuerth-outside` (before in `build/shots/r6-before/`).

### Fixed, by rule

- **The Outside camera clear of the ground everywhere, not only in tunnels** (`src/render/outside.ts`): the floor is the
  highest of the ground at the camera and 4 m round it (a steep slope's mesh stands over a single sample), and the line
  of sight to the train is sampled at eight points: where the ground between would hide the train, the camera rises by
  what the worst sample needs (up to 120 m), easing up quickly and down slowly.
- **Snowfall, not a white-out** (`src/render/weather.ts`): flakes are drawn at 45 per cent of the rain's count and 1.5
  times its brightness (they were the full count at twice), so a heavy fall reads as falling snow.
- **A camera probe for the checks**: `window.__view.camera()` gives the camera's position and the ground under it.

### Seen

- Rugnux plus 25 s is inside the Rugnux spiral tunnel: round 3's tunnel rule already lifts the view over the hill
  there (the shot looks down through the fog at the snowy hillside's firs), the same before and after.
- Fürth's alongside view halfway now shows the train on its brick viaduct over the Rednitz meadows, clear of trees.

### Reported, not fixed (sim, another stream's)

- **Cadolzburg to Nürnberg**: the planner's default way takes the 10:38 semi-fast to Fürth (it leaves Cadolzburg at
  38280 s), but the page's first step begins at 39299 s, 17 minutes after it has gone, so every call from Cadolzburg to
  Fürth-Dambach falls before the journey starts and `jumpToEvent('call:zirndorf-kneippallee')` lands at 0. The direct
  11:01 stopper (39660 s) builds correctly in the tests. The journey's start is likely the trip's `arriveAt`
  (`src/sim/legs.ts`) or the destination's best time running past the chosen train's departure.

## Round 7 (5 December 2026)

The rounds scheduled from 1 to 5 December queued while this session was idle and ran as this one. New since round 6:
ground by region and season, water reflecting the sky, house fronts by era and each region's air, the carriage
exposed against the view, one foliage rule (leaves by season, snow on trees, moorland by height), road traffic,
churches, and the Dawlish, West Yorkshire, Settle to Carlisle and West Highland batches. Shots at phone size: `dawlish`
(Exeter St Davids to Plymouth) and `settle` (Settle to Carlisle), four moments each, and four of the trailer review's
moments again (`review-beziers-seat`, `review-albula-high`, `review-manchester-dusk`, `review-gb-highland-seat`).

### Seen

- **The trailer's top two faults are much improved.** Béziers from the seat now sits on an olive, drier ground with
  rendered houses under Roman tile; the Dawlish and Settle lines' ground is mottled rather than one lawn; Levenshulme at
  dusk is the best it has looked (lit windows, warm sky, the terrace's chimneys against it).
- **Dawlish**: GWR's green train, Devon terraces with stacks of pots, the Teign from high. The review's fixed moments
  (halfway, two thirds) fall after Newton Abbot, so they miss the sea wall: next round, a moment at the wall itself.
- **Settle to Carlisle**: Dandry Mire viaduct from high, field walls as lines across the fells; the Outside alongside
  view at two thirds is filled by one huge dark-green face, a conifer's crown right at the camera.

### Proposed (docs/IDEAS.md, Area review round 7)

The Outside camera clear of tree crowns, as of the ground.

### Checks

`npm run rules`, `npm test` (284 pass), `npm run build`. No code changed this round (the shot tool's moments only).

## Round 8 (6 December 2026)

Nothing new on the coordinator's branch since round 7, so this round took the planned look at the Dawlish sea wall:
`review-dawlish-wall-left`, `-right` and `-outside` (25 s before Dawlish Water, from the seat looking each way and from
high).

### Found

- **Built lines draw no sea** (high). At Dawlish, where the line runs on the sea wall, both windows show grass and the
  town, and from high there is no water at all. Nothing in `tools/osm-to-world.mjs` or the renderer reads OSM's
  `natural=coastline`: OSM maps the sea only as coastline ways (land on their left), never as a water polygon, so every
  built line by the sea (Dawlish, the Cumbrian and Fife coasts, Calais, the Languedoc's lagoon shores where they're
  coastline) has land where the sea is. Rule: close each world square's coastline ways against the square's edge into
  sea polygons (the land on the left), drawn as water cover at sea level, and the same for tier 0 (round 2's
  proposal). Owner: junctions (world tiles), and skeleton-europe for tier 0. Sent to the coordinator to pass on.

## Round 9 (6 December 2026)

New since round 8 (the junctions stream): skeleton lines' lochs, lakes and the sea laid at their level under
OpenFreeMap's water with banks eased up over 120 m, the formation's cut and fill held to 40 degrees, the gorge under a
high viaduct carved to its height, and Alpine viaducts in stone. Shots: `review-loch-eil-seat` and `-high` (12.5 km out
of Fort William), `albula-viaduct-outside` (the Landwasser Viaduct), `review-albula-high`, `review-dawlish-wall-left`.

### Seen

- **Loch Eil, fixed** (round 5's blue walls): from high the loch is dark water lying below a grassy shore, the line
  along its edge.
- **Albula from high**: the line along the valley side with no green bands through it (round 5's steep formation
  faces, now held to 40 degrees).
- **Dawlish**: unchanged, no sea (round 8's finding is for built lines; the new water is for tier 0).

### Found

- **The Landwasser Viaduct from alongside** (high): the train crosses a gorge whose sides drop as sheer faces in
  smeared green and yellow, and no pier or arch of the viaduct shows. The new gorge carving seems to cut the ground away
  under the viaduct without the stone viaduct standing in it, or its piers stand below the camera's view. Owner:
  junctions (the gorge and the Alpine viaducts). Sent to the coordinator to pass on.

## Round 10 (6 December 2026)

The coordinator gave this stream the Outside camera (`src/render/outside.ts`, now in docs/OWNERS.md) and round 7's
finding to fix: the camera inside a tree crown.

### Fixed, by rule

- **The Outside camera clear of crowns and roofs** (`src/render/clearance.ts`, `src/render/outside.ts`): a grid of the
  loaded squares' tree crowns (circles) and buildings (boxes, with their roofs), filled from the same squares the world
  draws through `World.dress`. The camera stays over any crown or roof within 2 m of it, and the line of sight to the
  train counts crowns and buildings as well as the ground (leaving out the fifth nearest the train, its own lineside
  trees). A few cell lookups a frame, no meshes. `review-settle-outside` before (`build/shots/r10-before/`): a conifer's
  crown filling the frame; after: the train against the fells. Fürth from alongside now rises over a block's roof to see
  the train.

## Round 11 (6 December 2026)

New since round 10 (the junctions stream, from rounds 8 and 9): the coastline closed into the sea in the world squares
with beaches, sea walls, cliffs, shallows, foam and a slow swell (Exeter to Plymouth, Blackpool, Victoria to Brighton),
piers from the map, steep ground drawn as rock, and steadier `chain` and `stream` checks. Shots:
`review-dawlish-sea-left`, `-right`, `-high` (at the junctions check's own point by Dawlish station),
`review-dawlish-wall-*` again, `albula-viaduct-outside`, `review-blackpool-tram-seat`, `review-blackpool-seat-ahead`
and `-high`.

### Seen

- **The sea at Dawlish, fixed** (round 8): beyond the platform's railings the beach and the sea to the horizon; from
  high the line along the sea wall with the sand and water beside it. (The round 8 moment, 25 s before Dawlish Water, is
  just inland at the Orangery and shows the town either side, as it should.)
- **The Landwasser Viaduct, fixed** (round 9): stone piers and arches standing in a rock gorge.

### Found

- **Blackpool tram, the front seat's window** (medium): looking out sideways from the best seat at the front shows a
  solid beige side panel, no glass (looking ahead is fine). Like the 11 bus's top deck (round 4): the seats and the
  glazing aren't from one window list. Owner: trams.
- **Blackpool tram, the tram itself** (medium, already round 4's): from high it is a two-car railway-style unit on
  ballasted track under railway overhead gantries beside the Promenade, not a Flexity on the tramway. Owner: trams.

## Round 12 (6 December 2026)

Asked by the coordinator: the orange slab the junctions session saw in the sky near Blackpool Central Pier, and the
piers at Blackpool and Brighton, the sea at Dawlish with its foam and shallows, Stockport's subway and the M60 under the
viaduct, all at phone size. New moments: `review-pier-blackpool-seat` (Central Pier from the tram's seat),
`review-pier-north`, `review-pier-brighton-high` and `-prom`; with `review-pier-blackpool-high` and `-prom`,
`review-dawlish-sea-*`, `slice-subway-*`, `slice-viaduct-high` and `slice-lm-viaduct-under`.

### The orange slab: a camera inside a building, not a stray mesh

A ray through the slab in `review-pier-blackpool-prom` hits the merged buildings mesh 20.5 m up, at the west face of a
44 by 26 m, 12 m block on the Promenade's land side (the arcades opposite Central Pier). The moment's camera
(53.8104, -3.0551) stands about 15 m inside that block. Its walls are drawn from outside only, so what shows is the far
edge of its roof, seen from below, as an orange band across the sky. Turning the piers off leaves it, as the junctions
session found. Fixed in the moment: the camera now stands over the Promenade (-3.0563), and the shot shows Central Pier
on its piles over the sand with no slab. `review-pier-north` had the same fault in its first draft and is placed the
same way.

Looked at while hunting for it, and left with junctions (the world squares, `tools/osm-to-world.mjs`), all low:
- Two orange-roofed pieces stand exactly 12 m up with nothing under them in their square: a 21.6 by 2.4 m part on North
  Pier (53.8190, -3.0576, preston-blackpool's square -60_-47) and a house near Bloomfield Road (53.8016, -3.0507,
  blackpool-tram's -59_-45, where a 12 m block's bounding box covers it: `standOn` may have put it on that roof). Neither
  showed in a shot.
- Roofs on posts (kind v) lose their posts at the far detail level (`canopy` in `src/render/world/dress.ts` draws them
  only at detail 1 and 2), so a tall one floats from a distance: the two Talbot Road canopies are 12.4 m up.

### Seen

- **Blackpool's piers** (`review-pier-blackpool-high`, `-prom`, `review-pier-north`): decks level from the Promenade
  out over the sand on rows of iron piles, balustrades, the map's buildings on the deck. They read as piers.
- **Brighton Palace Pier** (`review-pier-brighton-high`, `-prom`): the pier on its piles out over the water with its
  buildings, the beach and the promenade in front.
- **Dawlish** (`review-dawlish-sea-left`, `-right`, `-high`): over the railings the sea to the horizon; from high, the
  line along the wall, the sand, and the foam line on the shallows.
- **Stockport's subway** (`slice-subway-*`): white tiles with the teal band, ceiling lights, people walking through, the
  stairs with yellow nosings up to the platform. It reads as the real one.
- **The M60 under the viaduct** (`slice-viaduct-high`, `slice-lm-viaduct-under`): a Northern unit on the viaduct, cars on
  the motorway lanes through one arch, the brick arches from below.

### Found

- **Brighton, the sea ends offshore** (medium): from 40 m over the beach the water stops in a straight edge about a
  kilometre out, with flat green ground beyond to the horizon; from the promenade the same green band sits on the
  horizon. The sea is closed only inside the loaded world squares, and past them the base ground is land. Dawlish and
  Blackpool show the sea to the horizon. Owner: junctions.
- **Pier buildings as town blocks** (low): Central Pier's buildings are three and four storey brick blocks with window
  grids, where the real ones are low white and cream pavilions, and there's no big wheel. A rule for buildings on a pier
  deck (low, painted, light roofs) would fix it everywhere. Owner: junctions.
- **Blackpool tram's front seat** (round 11, still): looking out sideways at Central Pier shows the solid side panel.
  Owner: trams.

## Round 13 (6 December 2026)

Asked by the coordinator from the first golden-view run (`node tools/golden.mjs`, docs/REVIEW-TOOLS.md): the Albula's
January white-out, a grey slab in a field after Edale, the Kneippallee crossing, and Westminster Bridge's bare deck.
Every golden view rendered on this branch before and after.

### Fixed

- **A long tunnel's windows showed daylight** (the Albula's January views). Both views were inside the 5.9 km Albula
  tunnel: golden plays the journey without the walk-in, so `frac 0.75` and `0.8` fall 20 s and 4 min into it. In a
  tunnel the world is hidden and the fog turns dark, but the sky dome and clouds are drawn without fog and stayed lit,
  so the seat window filled with a bright sky. Now the sky goes whenever the world does (`Sky.shown`), and a tunnel is
  dark through the glass on every line. From alongside, the train 675 m under the mountain showed only the snowy
  hillside above in falling snow, which is right. Both views moved into open snow (`albula-winter-seat` at Preda + 25 s,
  `albula-winter-along` on Albula Viaduct III), and their new references accepted: the red train on its viaduct in the
  snow, and snowfields and conifers from the seat.
- **The grey slab after Edale** is a mapped dry-stone wall (OSM, 1.2 m, `bounds` d) drawn as a smooth flat-topped box.
  Dry-stone walls are now drawn as they're built, by rule everywhere: battered from 0.7 m at the foot to 0.45 m under
  the cope, darker at the foot, and a row of darker upright cope stones on top, their line rising and falling a little
  from length to length (`src/render/buildings.ts`, boundsMesh). Reference accepted.
- **Westminster Bridge's bare deck**. The map's road bridges are left out within 15 m of the passenger's line, so as not
  to double the line's own overbridges, which also left out the bridge the 11 runs along. On a line that runs on the
  roads (a bus or a tram), a bridge most of whose length is near the line is now drawn with its parapets. Railways keep
  the old rule: the first try, for every line, put road decks over Piccadilly's platforms and along Stockport Viaduct,
  and the golden run caught it. Reference accepted: a wide deck with a parapet each side and the river beyond.

### Found

- **Kneippallee: the dark sheet** (medium): the ground itself (the rays hit the fine ground; no mapped area there), a
  blue-grey that isn't the ploughed field's brown (`--map-field-plough`), reading as tarmac or still water. And no road
  traffic waits at the barriers. Owners: junctions (the ground), and road traffic's owner.
- **Golden views changed by other streams' work, not taken here**: the posters and boards at Stockport's subway and
  concourse, Piccadilly's shed and Heaton Chapel, and Dawlish's water. For the coordinator's retake.

## Round 14 (6 December 2026)

New since round 13 (slice-polish): the walk in at Heaton Chapel and Levenshulme by their mapped ways, only the subway
drawn from inside it, and the waiting crowd kept clear of the passenger. Nothing else changed how a region looks, so
the other regions are skipped. New moments: `review-walkin-heaton-chapel-*` and `review-walkin-levenshulme-*` (from the
street, halfway, onto the platform); with `slice-subway-first`, `-along` and `-stairs` again. The merge joined this
stream's sky in tunnels with the subway's own background: the sky now goes inside the subway as well, so its background
is what shows past its ends.

### Seen

- **Heaton Chapel's walk in**: along the platform's railings past the running-in board and the poster boards, the
  canopy and the houses beyond. It reads as the station.
- **Levenshulme's walk in**: up to the platform, the people waiting, the line and the terraces beyond.
- **Stockport's subway**: as round 12, tiles, teal band, people, stairs.

### Found

- **Heaton Chapel, the last steps** (medium): near the end of the walk (`review-walkin-heaton-chapel-platform`) the eye
  passes through a dark column, which fills a band of the frame: the mapped way runs through a lamp post or a canopy
  column. Owner: slice-polish.
- **Levenshulme, the first steps** (low): the walk starts up an enclosed stair in Stockport's subway tiles (cream, the
  teal band); Levenshulme's real steps up from Stockport Road are open to the air. Owner: slice-polish.

### After the second merge (the same round)

The first push of this round was behind the coordinator's branch by more than five `src/` commits, so the coordinator's
branch was merged again: trees by kind (lobed crowns by species, spruce and larch in tiers, Scots pines stacked, winter
trees quiet), close-board fences with bays and posts, the sea beyond the built squares from OSM's coastline, a line's
sections held till the rail under them is in, a high bridge's river carved as a gorge, adshel posters on bus stops, and
street art. Every golden view rendered on this branch (29 changed, 19 slight, 5 the same against their references, all
from that work; none taken here, for the coordinator's retake):

- **Brighton's sea, fixed** (round 12's finding): from over the beach the water runs out to the horizon past the pier.
- **The Hope Valley from high**: the track is now under the train on the moor (before, the train ran over bare grass).
- **The Landwasser**: the gorge under the viaduct cut deeper along the river.
- **Trees by kind**: spruce in tiers and pines with stacked crowns on the Albula's spirals and at the Rangaubahn's
  crossing; they read as trees, not cones. No tree stood in a view's way.
- **`albula-winter-seat`**: the train now still stands at Preda 25 s after arriving, so the view is the platform's
  shelter and the snow beyond it, not the open snow; worth moving to 60 s when the reference is retaken.

## Round 15 (6 December 2026)

Asked by the coordinator: confirm junctions' fixes for round 12's Blackpool findings by eye, and review Europe's new
work. A small tour script (a seat frame and a high frame at a few points along a journey, one page load each, seed 1,
Low quality) rode Stockport to Paris (both rail legs), the Caledonian Sleeper from Euston to Inverness by night, Dublin
Heuston to Cork Kent, Vienna to Budapest-Keleti and Athens to Thessaloniki. New moments `review-float-*` for the
Blackpool floaters, near and far.

### Blackpool

- **Bloomfield Road**: the house that stood 12 m up stands on the ground (`review-float-bloomfield`).
- **North Pier and Talbot Road**: nothing in the air from near or far (`review-float-north-pier-*`,
  `review-float-talbot-*`); the canopies' posts not clearly in frame, so not confirmed by eye.
- **Central Pier's buildings**: still three and four storey brick blocks at first (their height came from the LIDAR,
  which the first fix didn't reach). Junctions widened the rule the same afternoon (43cc772: on a pier's deck a height
  not stated by the map is capped at 6 m, brick turns to white render); to see once it reaches this branch.

### Europe

- **Stockport to Paris**: the Avanti to Euston through the Cheshire and Midlands fields, Milton Keynes' cutting walls and
  the London terraces; the walk to St Pancras; the Eurostar waiting at platform 12, out through London, in past French
  houses, white render under red tile. St Pancras is still a plain platform (cities' big termini, open).
- **The Caledonian Sleeper**: dark from Crewe through Preston to Edinburgh, then Stirling, Dunblane, Gleneagles, Perth
  and Pitlochry as the real Highland sleeper calls, day coming up before Inverness. That light at 06:27 looked wrong,
  but the journey's date is the best time to visit Inverness (April, src/app/season.ts), when 06:27 is after sunrise;
  the sky's sun is right for its date.
- **Dublin to Cork, Vienna to Budapest, Athens to Thessaloniki**: the lines, stations and fields read. But every town
  was built in northern English red brick under slate: Athens and Thessaloniki as Manchester terraces.

### Fixed

- **Towns in countries with no style pack**: the drawing's fallbacks for walls, roofs and the mix of homes were
  Britain's (brick, slate, terraces), so every country without a pack (Ireland, Greece, Hungary, Spain, Portugal,
  Poland, the Nordic countries, Italy, the Netherlands...) was built as Lancashire. `buildStyleAt` now starts from a
  neutral base, rendered walls and tiled roofs and mostly detached houses, which any pack overrides; Britain's pack
  already gives its brick and slate, and the Netherlands' now gives its brick terraces. Athens is cream render under
  terracotta, Dublin rendered houses. The quick golden views show nothing new from it.

### Found

- **Countries still to get their own packs** (low): the base is a neutral Europe; Greece's flat roofs and concrete
  blocks of flats, Ireland's pebble-dash and slate, Scandinavia's painted timber need packs of their own. Owner: the
  culture stream.

## Round 16 (6 December 2026)

Asked by the coordinator: take the golden references changed on purpose by others today, after looking at each; look
at the parked and kerbside cars (trams, df883d3) at Stockport, Levenshulme, Kneippallee and on a street-running tram;
confirm Central Pier once junctions' 43cc772 lands (it hasn't yet: next round).

### Golden references

Every view rendered on this branch (2 failed, 28 changed, 12 slight, 11 the same). Looked at each changed one, and took
38 as intended work by others: the queues and parked cars at the Kneippallee crossing, the car parks at Piccadilly's
throat, Levenshulme and Béziers, the Hope Valley's track, trees by kind, the Landwasser gorge, the posters at Heaton
Chapel, Stockport's subway and the concourse's boards, the light at dusk. Left untaken, as faults:

- **`stk-concourse`** (medium): the view is now a glass curtain wall a few metres off filling the frame, where it showed
  the concourse with the departure boards. Owner: slice-polish.
- **`rev-picc-platform`** (low): a broad brown column now stands in the foreground of the platform view, filling a fifth
  of the frame. A shed column where it stands, or the view's camera moved onto the platform; owner: slice-polish.
- **`tier0-loch-eil-*`** failed: their moment, the call at Locheilside, is gone from the skeleton timetable (the train no
  longer stops there). Anchored to the station's place instead (`near`), they show the train by the loch again, and
  were taken.

### Parked cars

- In rows in the station car park at Stockport, the car parks at Levenshulme, Piccadilly's throat and Béziers, and
  queued at the Kneippallee crossing's barriers. None on a platform, in a river or on the tramway (Supertram through
  Sheffield's streets from high and from the cab).
- **Kneippallee's dark sheet** (round 13) is a mapped car park: it now has its cars in it. Closed.

### Found

- **The landmark views at Heaton Chapel and Levenshulme** (`slice-lm-heaton-chapel`, `slice-lm-levenshulme`) now stand
  the camera against a brick wall or a roof: the small stations' new buildings and mapped ways are where the fixed
  cameras were. Owner: slice-polish (the views are theirs).

## Round 17 (6 December 2026)

New since round 16: every skeleton country's trains in its national operator's colours (skeleton-europe, 4fc22f4), and
times past midnight on the 24-hour clock. Junctions' wider pier rule (43cc772) hasn't reached the coordinator's branch
yet: Central Pier again next round. One alongside frame of the train at 30% of a journey in each of sixteen countries.

### Liveries

They read as their operators: VR's white and green, Renfe's white and purple, SNCB's yellow and blue, DSB's red fronts,
SJ's dark blue, ZSSK's red, ČD's red, SŽ's and HŽ's blue and white, Irish Rail's grey with green, Hellenic Train's blue,
PKP Intercity's blue, CP's green. Nothing in Britain's colours abroad.

### Fixed

- **The Outside camera behind a pitched roof** (this stream): from alongside in Slovak and Slovenian towns a roof filled
  the foreground and hid the train. The clearance grid counted a building's top as its walls and the roof rise the data
  gives, which is none for most roofs: the drawing gives them one by rule (`riseOf`), so a pitched roof stood up to 5 m
  higher than the camera knew. It now counts each roof as drawn; the camera rises over it and keeps the train in sight.
  The quick golden views show nothing new from it.

### Found

- **Trains on grass beside the rails on skeleton lines** (medium): at 30% of Dublin to Cork, Athens to Thessaloniki and
  Zagreb to Split, twice each, the train runs on grass with the map's rails 30 m off or none under it; Lisbon to Porto
  and golden `channel-portal` showed it once and not on a second try, so part of it is rails coming in after the world
  reads as settled. Owner: junctions (sent).

## Round 18 (6 December 2026)

The coordinator's branch merged at 54ae576 or later (process: green branches now land by themselves). Junctions' 43cc772
is in: **Central Pier's buildings, fixed** (`review-pier-blackpool-prom`, `-high`): low cream pavilions under slate and
tile on the iron piles, where there were three and four storey brick blocks. Still to come and to re-shoot when they
land: junctions' 9fb5593 (a skeleton leg's sections waiting for the stretch under them: the trains on grass in Ireland,
Greece, Croatia and Portugal) and trams' two tier-0 traffic golden views (2de251f).

## Round 19 (7 December 2026)

Nothing that changes how a region looks landed since round 18 (only the landing workflow and the roadmap), so the
regions are skipped. Junctions' 9fb5593 (a skeleton leg's line sections wait for the stretch under them) was tried from
its branch in a worktree before it lands, at 30% of each journey from alongside: **Dublin to Cork, Zagreb to Split and
Lisbon to Porto have the train on its rails** now. **Athens to Thessaloniki** shows no train, a flat black band about
15 m wide where it should be, with an overhead mast at its edge: sent to junctions. Trams' tier-0 traffic golden views
(2de251f) haven't landed yet.

After a second merge the same round (the first push was behind): world-on-device's tier-0 streaming landed (stretches
wait for the heights under them, 8a46dd3; one set of map tiles, beaches, roads under bridges, car park aisles). On the
coordinator's branch itself, without junctions' 9fb5593: **Dublin to Cork, Zagreb to Split and Lisbon to Porto have the
train on its rails**, and **Athens to Thessaloniki at 30% is the train in its tunnel under a hillside**, the black band
gone (the stretch now has its heights, so the ground stands over the bore). Took four golden references changed on purpose
(Loch Eil's road and car park at tier 0, the Landwasser gorge twice, the Albula in snow); `rev-picc-platform` still left
for slice-polish's re-render after the terrain fix.

## Round 20 (7 December 2026)

The coordinator's branch merged at c9c21dd5 or later. What landed that changes the look: trees and hedges by one rule
round skeleton lines (canopy), gates and stiles on hedges and walls, gardens and windows by the houses' era, train sheds
over the tracks, South Devon's red cliffs, cuttings and sand, a paler shallow band in lakes and rivers, and tier 0's road
traffic and crossing queues (trams' 2de251f).

- **South Devon** (Exeter to Plymouth): the red sand and red cuttings read well along the sea wall at Dawlish and
  Teignmouth. Found: the line's lineside scrub rule (`src/render/lineside.ts`) plants its bushes 4.5 to 10 m out on the
  "slopes" whatever is there, so along the sea wall they stand on the beach, and from the seat a bush about 2 m off
  fills the bottom of nearly every frame by the sea (the world squares there have no trees: it is the scrub rule alone;
  it skips only a drop deeper than 6 m). Owner: canopy (sent), with the idea of skipping sand, water and the far side of
  a mapped sea wall.
- **Stockport to Piccadilly**: from Outside high over Piccadilly the covered walkway to platforms 13 and 14 reads as a
  thick black frame over the platforms (the concourse shell's walls and roof in a double-sided material, seen from
  outside by their back faces). Owner: slice-polish (sent; not new).
- **Skeleton lines** (Athens, Dublin, Zagreb, Lisbon) at 30% and 60% from alongside: every train on its rails, Athens'
  at 30% in its tunnel; the canopy rule's woods and hedges along all four.
- **Golden views, full run** (17 changed, 2 new, 23 slight): two regressions found, both sent to cities.
  - **Paris Métro 4 and 6 drawn with no city** (high): `metro6-bir-hakeim` and `metro6-night` showed the Eiffel Tower
    over empty green. Bisected on the coordinator's history to the merge dd332a61: the Channel line's rebuild dropped
    `more: [paris-metro-4, paris-metro-6]` from its region, so the Métro's squares (in that region's frame) were never
    asked for. Cities has put it back and made `tools/build-line.mjs` build on the region as it stands (eeb29eb, to
    land).
  - **Loch Eil's far shore gone** (medium): `tier0-loch-eil-seat` shows flat water to the horizon with the hills either
    side cut off by vertical edges, new with 8d56de05 (the sea marked round the Glasgow to Fort William line). Passed by
    cities to junctions.
  - Taken as intended (13): the Landwasser gorge along and from the seat (the formation cut outside tunnels), the Albula
    in snow (its masts), Stockport's viaduct by day and dusk and at night, the subway, Levenshulme at dusk, Paris at
    night from the Channel line, the 11 on Westminster Bridge, and trams' two new tier-0 views. `tier0-crossing-traffic`
    reframed from the other side of the track (a conifer filled the middle of the first frame); the queue at the barrier
    now shows.
  - Left untaken: `metro6-bir-hakeim`, `metro6-night` (till eeb29eb lands), `tier0-loch-eil-seat`, `tier0-loch-eil-along`
    (till junctions answers), `rev-picc-platform`, `stk-concourse` (slice-polish's re-render).

Built this round, as the coordinator asked for the owner: **the repository's map**, `tools/map.mjs` (build/map.json,
generated in under half a second from what the repository states) and `tools/where.mjs` (who owns a path and how to
reach them, its checks, tests and the command for just those, the docs and decisions that name it, its imports and
importers, the tool and source that build a data file, what a change may break, and what check-plan picks against what
it would pick by imports; `--gaps` for files no row owns, src files no group covers, doc paths gone and decisions nothing
refers to). docs/REVIEW-TOOLS.md, The repository's map.

## Round 21 (7 December 2026)

The coordinator's branch merged at its 12:00 head. What landed that changes the look: the Great Western main line
(Paddington to Bristol), train sheds by rule at St Pancras, Paris Nord and Temple Meads, murals and billboards on big
walls in sight of the line, hedges drawn on Low, lineside scrub instanced, Piccadilly's walkway lit from above (fixed,
slice-polish), the Paris Métro's city back (cities' eeb29eb), tier 0's heights from Mapterhorn and every skeleton
station's mapped platforms and buildings.

- **Paddington to Bristol** (new): a seat and a high frame at eight points. Reading's buildings, the overhead wires
  and hedged fields with trees all the way; nothing out of place.
- **Skeleton stations**: Athens, Thessaloniki and Dublin Heuston show their mapped platforms, canopies and buildings.
  **Cork Kent**: the train arrives on open track among houses with no platform in sight; the corridor starts at
  cork-kent with a tunnel over its first 79 m. Owner: skeleton-europe (sent).
- **Golden views, full run** (11 changed, 33 slight, 20 same): the held Métro 6 and Loch Eil views match their
  references again (both fixes in). Taken as intended (9): Temple Meads' new train shed, Piccadilly's shed by day and
  night, the subway's posters, Paris at night, the 11 on Westminster Bridge, trams' two tier-0 views, and Blackpool's
  Promenade, now pinned to a place on it (`near`) rather than 60% of the journey, since the tram now waits at the
  street's lights and that moment had moved beside a building. Still held: `rev-picc-platform`, `stk-concourse`
  (slice-polish's re-render).

## Round 22 (7 December 2026)

The coordinator's branch merged at its 18:00 head. What landed that changes the look: fine terrain made on the device
for London to Paris, Glasgow to Fort William, Hazel Grove to Sheffield and Paddington to Bristol (with the hosted fine
tile kept where the source has no survey that fine), the mild south greened after the autumn rains and midwinter's
warm or cool light halved, Piccadilly's 13 and 14 on their viaduct's deck, a terminus past its track's end and
platform edges snapped to one side of each track, the formation carved into the coarse ground, and the walk in on its
platform's level.

- **Golden views, full run** (18 changed, 25 slight, 23 same). Taken as intended (14): the Landwasser gorge from the
  seat, alongside and high, Béziers from the seat and over the vineyards (greener after the rains), Arrochar on the West
  Highland, Paris at night, Stockport's approach (its gantries), Levenshulme by day and dusk, Longsight, Piccadilly at
  night, the subway, Temple Meads' shed.
  - **Paddington has no train shed** (medium): `gwml-paddington-shed` shows the platforms and tracks open to the sky, in
    its reference too, where St Pancras, Paris Nord and Temple Meads get theirs by the rule. Owner: cities (sent).
  - **Preda's shelter gone** (low): `albula-winter-seat` shows the platform without the glass shelter it had; the only
    stations change since is the platform edge snapped to one side of each track. Owner: slice-polish (sent).
  - Still held: `rev-picc-platform`, `stk-concourse`, and now `gwml-paddington-shed`, `albula-winter-seat`.
- **The map** reads check-plan's `SETS` (exported by pipeline), and its missing-paths gap leaves out the stream notes,
  the roadmap and the ideas, which name tools still to be built: two left, both in docs/DESIGN.md
  (`tools/osm-to-sections.mjs`, `src/data/network/aliases.json`).

## Round 23 (8 December 2026)

The coordinator's branch merged at its midnight head. What landed that can change the look: the hosted fine terrain
retired on London to Paris, Glasgow to Fort William and Paddington to Bristol (the device makes it), the Alpine valleys'
temperatures counted from their floor (the Albula in a late-November look: art-direction took its views), the land rule
asked at each cover square's own height, and liveries for the next wave of countries (not on the skeleton yet, so
nothing to see).

- **Golden views, full run** (7 changed, 26 slight, 33 same): the three device-terrain lines' views are slight or the
  same, so the retired hosted tiles cost nothing visible. Taken (4, small shifts of moment or traffic): Piccadilly's
  platform under the shed, Dawlish from the seat, the subway, the Kneippallee crossing.
- Still held, their fixes not landed: `albula-winter-seat` (Preda's shelter: slice-polish has it), `gwml-paddington-shed`
  (no shed: slice-polish, from cities), `stk-concourse` (slice-polish).

## Round 24 (8 December 2026): the first ratings

The coordinator's branch merged at its 06:00 head, then again for the coordinator's curated 15 (dcb35f73). Landed since
round 23: Japan, South Korea, Taiwan, Ukraine, Montenegro, North Macedonia and Albania on the skeleton; Paddington's shed
across its tracks and Preda's shelter (slice-polish); the track's and brick's canvases in their tokens' colours.

**The new countries** (alongside at 30% and 60%): trains on their rails in every one, UZ's blue and yellow in Ukraine,
red in Albania, white and red in Montenegro, a stand-in in Korea and Japan. Found, sent to skeleton-europe and fixed on its
branch the same morning: Japan, Korea and Taiwan had no clock (zones.json), so midday was drawn at night; Tokyo and
Kaohsiung were missing (their boundaries couldn't be closed from the extract); Ukraine's ids transliterated oddly.

**The ratings** (the owner, 8 December 2026: docs/DESIGN.md, Rating lines and journeys; src/data/ratings.json). Each of
the 20 iconic journeys ridden on the phone profile (390 × 844, Low, seed 1): a seat and a high frame at the start, six
points along and the arrival, with the frame's draw calls and triangles at each, its plan and its arrival
(/tmp's rate.mjs, to become `tools/ratings.mjs auto`'s browser part). **0 of 20 clear the iconic bar** (no journey page
has its ride picture yet, check g, and none has been ridden end to end in real time, check d); **11 of 19 lines are
listed**:

| Line | Score | Listed | Why |
| --- | --- | --- | --- |
| stockport-piccadilly | 4 | yes | Stockport's canopies, Piccadilly's shed, the arrival at a platform; the Heaton Chapel cutting's scrub fills the lower window for a stretch |
| thusis-st-moritz | 4 | yes | the Albula in January snow, the tunnels, St Moritz's platform |
| furth-…-nurnberg-hauptbahnhof | 4 | yes | both stations with their crowds, the S-Bahn in DB red |
| london-st-pancras-…-paris-gare-du-nord | 4 | yes | both termini, Kent and the Nord; one bush at the window |
| st-moritz-tirano-rhb (skeleton) | 4 | yes | the Bernina's forests and passes, Tirano among Italian houses |
| beziers-agde | 3.5 | yes | a tree at the window for a stretch, the vineyards faint from the seat |
| skipton-carlisle | 3.5 | yes | Ribblehead's moors; Settle's building close at the start, a cutting fills the window once |
| glasgow-queen-street-fort-william | 3.5 | yes | Loch Lomond, Rannoch Moor; trees right at the window on several stretches |
| hazel-grove-sheffield | 3.5 | yes | the moors and the valley's stations; Sheffield's arrival faces a wall |
| athina-thessaloniki (skeleton) | 3 | yes | both ends' platforms and canopies, the plains; a stand-in train |
| lisboa-santa-apolonia-braga-2 (skeleton) | 3 | yes | Coimbra, Aveiro, Gaia, Campanhã; trees and bushes at the window |
| charles-de-gaulle-etoile-nation-metro-6 | 3 | no | world: no city over the underground stretch from Outside (cities) |
| exeter-st-davids-plymouth | 3 | no | world: the scrub on the beach at Dawlish (canopy, open) |
| london-victoria-brighton | 3 | no | ride: Victoria black overhead, its tracks tagged tunnel (slice-polish) |
| london-paddington-bristol-temple-meads | 3 | no | ride: Paddington's shed black overhead, the same (slice-polish) |
| zagreb-glavni-kolodvor-split (skeleton) | 3 | no | phone: 1.22M triangles, over the budget (world-on-device) |
| vohwinkel-…-suspended-60 | 2 | no | ride: the window seat faces a panel (trams) |
| blackpool-north-pleasure-beach-t1 | 2 | no | ride: the window seat faces a panel (trams, open since round 11) |
| shin-yokohama-hakata (skeleton) | 2 | no | world: night at midday until Japan's clock lands |

Every line ran within the phone's call budget (at most 220) and on time (4 minutes late at worst, the Schwebebahn). The
journeys nearest the iconic bar: Over Stockport Viaduct, the Albula and London to Paris (4 each, their lines at 4);
each needs its page's picture and a real-time ride, the Albula and London–Paris their announcements checked too.
**The Cinque Terre** plans west from Levanto via Chiavari, away from La Spezia (no skeleton line through the five
villages: skeleton-europe). Fort William to Mallaig isn't rated yet (only the first leg was looked at).

Built for it: `tools/ratings.mjs` (`stale` and `auto`), the tiers in docs/DESIGN.md and the tool in docs/REVIEW-TOOLS.md.
The ratings land now for the pages (the listed tier); the Iconic gate (`plannable` reading `journeys[id].iconic`) is
held, at the coordinator's word, until the build with the pages' ride pictures, and lands by 18:00 UTC whatever the count. Five of the six candidates the coordinator
accepted are in iconic.json (the Mersey Ferry waits for ferries and its places).

## The Iconic gate (12 December 2026)

Landed after the stop of 8 to 12 December (the account's weekly limit): an iconic journey shows in the Iconic tab, the
search and as the Daily journey only once its rating in src/data/ratings.json says `iconic`. **0 of 20 clear the bar
today.** The three nearest (Over Stockport Viaduct, the Albula, London to Paris) pass every check but (g): their pages'
ride pictures haven't published yet (artwork's hero pictures, held up by the stuck landing); their scores go to 4.5 and
`iconic` with them. The rest, by the main reason each fails: Béziers–Agde, Fürth–Nuremberg, Settle–Carlisle, the West
Highland, Hope Valley, the Bernina, Lisbon–Porto, Athens–Thessaloniki (no hero view, not yet ridden, no page picture);
the Dawlish sea wall (the beach scrub, since fixed: to re-rate); the Schwebebahn and the Blackpool tram (the seat facing
a panel, the tram's since fixed: to re-rate); Métro 6 (no city over its tunnel); London to Brighton and Paddington to
Bristol (the termini dark, since fixed: to re-rate); Zagreb–Split (over the triangle budget, since fixed: to re-rate);
the Cinque Terre (the wrong-way plan, since fixed: to re-rate); the Tōkaidō (night at midday, since fixed: to re-rate).

Re-rated the same day, on the build of 8 December with their fixes in (the runs made then, judged now): **19 of 20 lines
listed.** Now listed: the Blackpool tram and the Schwebebahn (their window seats look out), Paddington to Bristol and
Victoria to Brighton (the termini lit), the Dawlish line (no scrub on the beach), Zagreb to Split (0.75M triangles at
most), the Tōkaidō (in daylight) and the Cinque Terre (direct through the five villages). Still not listed: Métro 6 (no
city over its tunnel, cities). Not yet rated: Fort William to Mallaig. Still no journey iconic: the three nearest wait
for their pages' pictures; the Cinque Terre's sea doesn't show from above along the cliffs, and Fuji wasn't seen from
the Tōkaidō's seat in the frames looked at (to check at the sight itself).

## Round 26 (12 December, 18:00)

- **Merged:** only ideas and roadmap docs. Nothing that changes how a region looks, so every region is skipped this round (all were reviewed in round 25).
- **CI fix:** the picker check still expected iconic cards and a Daily card. With no journey past the iconic bar there are none, so the group stopped on a missing card. The check now reads `src/data/ratings.json`. While no iconic journey has passed, it expects no Daily card, a search with no results and no card count. It passes locally, 46 of 46.
- **The slow start to Inverness:** the land of 3697829 failed the full Check: Plymouth to Inverness took 113.7 s on Fast 3G (111.7 s on the rerun), over the 92 s budget, so it was reverted. Timed here on the same machine, twice on each build: before the gate 112.3 s and 108.9 s, with it 110.7 s and 113.8 s, the same downloads (about 6.3 MB). The gate makes no difference. The base passed at 85.4 s on its own CI run, so this check sits near its budget either way. The gate and the re-ratings are put back.

## Round 27 (13 December, 00:00)

- **Merged:** only the revert of the gate's land (the gate itself is back on this branch). Nothing changes how a region looks, so every region is skipped.
- **CI:** with the gate back (caa06735), the Inverness start passed (94.1 s within 125 s). One stream ride check failed, twice: with the downloads failing, the ride moved 136 s and 146 s against the 150 s needed in a fixed 240 s wait, on a slow runner. Its wait now stretches with the run's slowness, as the check's other budgets do (one line in `tools/checks/stream.mjs`; streaming told).

## Round 28 (13 December, 09:00): the first iconic journeys

- **Check (g), the page:** artwork's ride pictures are published (1a78e20c). Each of the three nearest journeys' facts.json carries a `picture` whose `sight` is its hero. I looked at the three pictures: the train on Stockport Viaduct, on the Landwasserviadukt in snow, and at the Channel Tunnel's mouth. All pass.
- **Iconic: 3 of 20.** Over Stockport Viaduct, the Albula line and London to Paris are now 4.5 with every check true. The Iconic tab and the Daily card come back with them.
- **Heroes set from artwork's list,** for the next pictures run: Settle to Carlisle (Ribblehead Viaduct), London to Brighton (Ouse Valley Viaduct), Brunel's line to Bristol (Box Tunnel), the Hope Valley line (Totley Tunnel).

## Round 29 (13 December, 12:00)

- **Merged:** the repository audit, the new architecture stream and roadmap docs. Nothing changes how a region looks, so every region is skipped.
- **Iconic:** 3 of 20 (landed 72b1d4d2).
- **Audit item 1 done:** tools/preview, withWalkable, withTracks and TracksDef deleted, along with the old `?route=heilbronn-approach` address (docs/streams/area-review.md, Audit).

## Round 30 (13 December, 18:00)

- **Merged:** art-direction's blue far hills, shaded valleys, soft cover edges and mipmapped near ground. Also tier0-scenery's gaps, Overture (held off by default), the data manifest and vite 8.
- **The golden views, all 74:** 36 changed, 29 slight, 9 same, none failed. The biggest changes are intended:
  - Track seen from high is now an even grey ballast band, not shimmering sleepers (channel-portal, west-highland-arrochar, stk-picc-throat, hope-valley-moor).
  - The cover's edges are softer, the haze bluer, and the Albula gorge's rock is lit more evenly.
  - victoria-platform changed only in who stands there: the parked train has gone and a passenger stands there instead.
- **Found, minor (decals):** gwml-paddington-platform has a new advert panel on the far platform. Seen from behind it is plain black, a hole in the scene under the bright roof. The back of a panel should be dark grey, or the panel's frame colour. Logged for the owner, not fixed here.
- **Regions:** no new regions or skeleton lines. The changed views cover every region with a golden view.

## Round 31 (14 December, 00:00)

- **Merged:** junctions' near roads (every street within 110 m drawn as a road, kerbed only in town, the country's markings), art-direction's tree clumps and far-tree dissolve, the workers that decode world squares, a line section held till its squares are in, the data bundle and compact track lines.
- **The golden views, all 74:** 48 changed, 19 slight, 7 same, none failed.
  - beziers-vineyards: a fan of about 25 tracks now lies beside the line. That's right: it is the Béziers yard. The track file has about 50 OSM pieces there (43.33, 3.24), and the reference was shot before the line's squares were in.
  - tier0-crossing-traffic: the roads now have pavements and edges (good).
  - Track ballast and soft cover as last round.
- **Found (art-direction; first sent to junctions, who traced it):** albula-spirals-high and albula-winter-*. In January snow, a brown band many metres wide runs beside the line where the reference was white. It isn't the near roads, which take the snow and show as grey strips. It is f130c198, "Draw cliffs as rock projected from all sides, with scree by slope" (src/render/terrain.ts): the new rock and scree take the Albula's steep banks in place of the snow. Junctions checked it: the band is there at f130c198, absent at its parent, and still there with the near roads left out. Snow should lie on scree and rock that faces the sky, as it does on the ground.
- **Regions:** no new regions or skeleton lines.
- **Fixed (14 December, 02:00):** art-direction lays the snow back over the crags' scree and rock wherever its slope rule holds, and albula-spirals-high is white there again. Land 102dc4ed of d2f5fa4: green, Check run 49188120087. To confirm on the next round's golden views.

## Round 32 (14 December, 06:00)

- **Merged:** art-direction's snow over scree and rock, squares decoded inline again, and the concourse board's wait. Only the snow changes how a region looks.
- **Albula, the 11 golden views:** the brown band is gone. albula-spirals-high is white along the banks again, as its reference. The winter views look right (the viaducts' stone a shade lighter). The round 31 finding is confirmed fixed.
- **Other regions:** nothing that changes their look since round 31, so all are skipped.

## Round 33 (14 December, 12:00)

- **Merged:** the generated data out of git (fetched from the pinned bundle, `npm run data`), one rule for a building's kind, storeys and roof (tools and page), the ground built a few milliseconds a look nearest first, Overture asked ahead, and the audit's unused exports gone.
- **The golden views, all 74:** 50 changed, 18 slight, 6 same, none failed. Nothing is missing after the data left git.
  - tier0-aveiro-station changed most. Low walls with a coping now stand in the town behind the station, as the map has them, and the streets have markings. Minor, for tier0-scenery: the walls are red brick, where Portugal's are mostly rendered white or stone. Portugal's pack could say so.
  - rev-picc-platform: the brick a shade warmer. albula-landwasser-high, stk-concourse: light and ground only.
- **Regions:** no new regions or skeleton lines.

## Round 34 (14 December, 18:00)

- **Merged:** the ground's cover painted in a background worker, cloud shadows drifting under broken cloud, and the start-up file split into page modules (sky, world, dressing, trip).
- **Golden views, a third (--quick, 14):** 12 changed, 2 slight, none failed. The changes are the same size as round 33's against the same references (channel-portal 32.2, albula-landwasser-along 26), so the cover painted in the worker looks as it did. Nothing new to report.
- **Regions:** no new regions or skeleton lines.

## Round 35 (15 December, 00:00)

- **Merged:** tier 0's sky openness read every 8 m and blended, its map tiles asked for alongside the heights, water waited for along the first 800 m only, the shared building geometry and format, and data bundle 3430a93405b4.
- **Golden views:** all 8 tier 0 views (7 changed, 1 same), then a third of the rest (11 changed, 3 slight), none failed. The sizes match round 33's (tier0-aveiro-station 54.1, tier0-crossing-traffic 29.2, channel-portal 32.3).
  - tier0-larisa-station and tier0-liguria-shore: the near roads, pavements and a car park are sharp, and the sea and shore are as before. Larisa has a long low wall in the same red as Aveiro's (the minor note of round 33).
- **Regions:** no new regions or skeleton lines.

## Round 36 (15 December, 06:00)

- **Merged:** the long line's sections decided before any is built (architecture, 83018127), the rail level and trackDistance made faster with the same answers, the skeleton folded more cheaply, and the page's code preloaded.
- **Golden views, a third (--quick, 14):** 10 changed, 4 slight, none failed.
- **Found, serious (architecture):** gwml-paddington-shed (7.2 → 32.4) and gwml-paddington-platform (19 → 25.4). Paddington's approach tracks, platforms and train shed are gone, grass in their place, and it repeats on a second render. With 83018127 alone reverted locally, all of it comes back. It's on the coordinator's branch (a6af6347), not on main. Sent to architecture and the coordinator. Hold main until it's fixed.
- The other changes are the sizes of round 35's (channel-portal 33.8, albula-landwasser-along 26.9).

## Round 37 (15 December, 12:00)

- **Merged:** architecture's fix for round 36: a long line's tracks and stations are claimed section by section again, and each section keeps its claim. There's a new check of Bristol to Paddington's sections, both ends.
- **Paddington confirmed fixed:** the approach tracks, platforms and train shed draw again. gwml-paddington-shed is at 6.7 and gwml-paddington-platform at 10.1, both under where they were before round 36. Round 36's finding is closed.
- **Golden views, a third (--quick, 14):** 10 changed, 4 slight, none failed. The sizes match round 35's.
- **Regions:** no new regions or skeleton lines.

## Round 38 (15 December, 18:00)

- **Merged:** short lines now built in sections near the train, as long lines are, with a check that every section in sight is built after a jump. Also the overhead's masts placed on the leg's chainage, field edges and boundaries kept off the track, the haze glowing towards the sun, and the renderer's view, people and sound folders.
- **The golden views, all 74:** 56 changed, 17 slight, 1 same, none failed. Nothing is lost at Piccadilly, Stockport or the other short lines.
  - tier0-crossing-traffic (29 → 42): a car park, pavements and road lines by the crossing. Good.
  - albula-landwasser-along (26 → 42) and -seat (14 → 21): the Landwasser now shows wider arches, about 5 across the frame where the reference had about 8 narrow ones, with the train the same size. The real viaduct has six arches of about 20 m, so it's likely nearer life. But it changed with the sectioning, so architecture is asked to confirm it was meant.
  - albula-winter-seat (22): the overhead's masts and wires now show past the shelter.
- **Regions:** no new regions or skeleton lines.
- **Landwasser answered (architecture):** the reference had the viaduct drawn twice, once by each direction's corridor (both 121 m, 6 arches, on the same track), with the piers offset, which read as narrow arches. Shared track and structures are now claimed in the journey's order, so it's drawn once, with six arches of about 20 m as the data and the real viaduct have it. albula-landwasser-along and -seat accepted as the new references.

## Round 39 (16 December, 00:00)

- **Merged:** the Class 323 built in Blender (on trial behind `?model=1`, off by default) and its own cab front. Also the passes over a square's buildings moved into the shared builder, the renderer's systems given one shape and a budget each, the slice's landmarks read once the line round the train is built, and the rail level looked for in 50 m cells.
- **Golden views, a third (--quick, 14):** 10 changed, 2 slight, 2 same, none failed. albula-landwasser-along and -seat are now the same as their new references. stk-approach (12.9) gains an overhead mast at its left edge, and stk-chapel-cutting-ahead (15.0) shows no change to the eye. Nothing new to report.
- **Regions:** no new regions or skeleton lines.

## Round 40 (16 December, 06:00)

- **Merged:** a sleeper's night run at its own pace (real time at calls, lit stations, borders and dawn, fast between; shown under the clock), a line's ends aimed at its own trains' platforms, and the far seats built in slices of about 4 ms.
- **Golden views, a third (--quick, 14):** 10 changed, 3 slight, 1 same, none failed. The sizes match round 39's, so the platform aiming moves nothing in these views. Nothing new to report.
- **Regions:** no new regions or skeleton lines; the data bundle is unchanged.

## Round 41 (16 December, 12:00)

- **Merged:** calls that only pick up or only set down (data, planner and crowd), the night passed in about two hours, a line's stations kept in their own country when the skeleton has a namesake abroad, and the rail's nearest stretches found by grid cells (same answers).
- **Regions:** nothing that changes a region's look and no new regions, so all are skipped, with no renders this round.

## Round 42 (16 December, 18:00)

- **Merged:** Paddington to Bristol rebuilt from the surface platforms on the relief lines through Pangbourne (data bundle 908599b66aed), the sleepers' pick-up and set-down calls said on the boards and aboard, the morning called on a sleeper, and a skeleton line's borders placed by rule, its trains welcomed into Austria, Switzerland and Italy.
- **The Great Western golden views (4):**
  - gwml-paddington-shed changed 83.8, all framing: the journey now starts at the surface platforms, so the view sees the train shed's roofs from the other side, all drawn. Accepted as the new reference.
  - -platform (14.8), -maidenhead-bridge (6.1) and temple-meads-shed (9.6) moved slightly. The platform's black advert back (round 30, with artwork) is still there.
- **Regions:** no new regions or skeleton lines.

## Round 43 (16 December, 23:50): the three named sleepers rated

The coordinator asked for this round. Each sleeper was opened at its evening departure with the night's pace on and jumped to its moments on the phone profile: the start screen, boarding, three points in the night, each border, the morning call, arriving and arrived. The announcements were read with their languages. None of the three page-errored. Not marked down, as asked: the berth (cities), the dark world (art-direction), the stand-in train. In `src/data/ratings.json`, none iconic:

| Journey | Score | The worst fault |
| --- | --- | --- |
| The Caledonian Sleeper | 3.5 | Calls at Glasgow Queen Street, which the real Fort William portion doesn't (it runs Edinburgh, Westerton, Dalmuir) |
| The Nightjet to Roma | 4 | No platform at München (Plat – on the board and the train), though a Gleis 4 sign stands where the passenger waits |
| Paris to Venice by the Simplon | 3.5 | Arrives onto grass by a tree at Venezia Santa Lucia, no platform drawn; and its platform at Paris is voie A;C, the map's raw value |

- **Good on all three:** the pick-up-only and set-down-only calls are said, each in the train's language, and the border welcomes switch language: Austria in Austrian German, Switzerland in its three languages, Italy in Italian beside the train's own. The morning call is in both languages abroad. The night's chip reads "Night ×n · real time at <next call>".
- **Shared fault:** the start screen's summary line ("About 381 min · 2 changes at…") is the day's quickest plan, not the sleeper the board below has picked.
- **Card notes:** the Caledonian's "Rannoch Moor at first light" is full daylight on the game's date in May (Corrour at 08:36). The Nightjet wakes south of Firenze, and Paris to Venice by a lake near Verona, both as their cards say.
- The night chip showed ×2 at times on this machine: it gives the rate the clock achieved, which software rendering holds down. It isn't a fault.
- **CI on d6a55aba: red, not from the ratings.** Two online checks fail: the friend gets the lead's seat (80 for both), and a page riding with a friend throws "Cannot read properties of undefined (reading 'u')". The same two fail locally with ratings.json as before this round, so the fault is already on the coordinator's branch. Its 07f54a8 run didn't run the online group, and ratings.json is in that group's Covers. Sent to the coordinator to route to online. The likely cause is the renderer moves of 15 December (people/ and traffic/).
- **The Caledonian re-rated (17 December):** cities checked the Glasgow Queen Street call. OSM, ScotRail and live data agree the northbound sleeper calls there to pick up only, so it's right, and cities is adding the role. Now 4. Its worst fault is the start screen's summary (2 changes, not the sleeper picked) and the card's "first light" on Rannoch Moor, which is full daylight in May.

## Round 44 (17 December, 06:30): the three sleepers re-rated

Same method as round 43: each sleeper opened at its evening departure with the night's pace on, then jumped to its moments on the phone profile. No page errors. All of round 43's faults are fixed: the platforms (München Gleis 18, Gare de Lyon voie C, a platform at every stop), the summary line (each reads "direct"), the cards ("waking in Scotland", "waking in Italy", true all year) and Queen Street's pick-up role.

| Journey | Score | Worst remaining |
| --- | --- | --- |
| The Caledonian Sleeper | 4.5 | Nothing wrong seen; short of iconic only on its checks |
| The Nightjet to Roma | 4.5 | Nothing wrong seen; short of iconic only on its checks |
| Paris to Venice by the Simplon | 4 | At Venezia Santa Lucia the passenger steps out onto grass beside a fence: no platform's paving |

None is iconic. The bar needs every check, and none of the three yet has a hero sight named, a ride picture on its page, a ride end to end, or its lights judged past the dark world already known.

## Round 44, continued: heroes and the ride

- **Heroes need a structure the map names, passed in daylight in both May and December** (pictures.mjs finds a hero among the journey's structures or landmarks):
  - **The Caledonian: Spean Viaduct** (set in iconic.json). It's passed at about 09:03, just after a December sunrise at Fort William and in full daylight in May. Guar (08:02) and Tulloch (08:48) come before December's light. The golden view caledonian-spean-viaduct, alongside on the sleeper's morning, is taken as its reference. It shows the train beside the Spean in morning light, but the viaduct barely reads as a structure, so the picture may be weak.
  - **The Nightjet:** no hero yet. After Firenze its journey has no structures or passes at all, so nothing south of Firenze can be named. It needs the Firenze–Roma stretch's structures from the skeleton.
  - **Paris to Venice:** no hero yet. The Ponte della Libertà isn't among its structures (none between Venezia Porto Marghera and Santa Lucia), so the picture tool can't find it.
- **New in the golden tool:** a view can give `depart`, the start screen's `?at=`, so a sleeper's evening run is among the board's for `run` to pick (tools/golden.mjs, and the note in tools/golden.json).
- **Found (cities):** the Spean Viaduct on Glasgow to Fort William barely reads as a structure (golden caledonian-spean-viaduct): the train seems to run at the river's level. It's the Caledonian's hero, so its page picture depends on it.
- **The ride, agreed with the coordinator:** "ridden" for a sleeper is end to end at 16× with the night's pace on, sampling pop-in and blank tiles. Running for the Caledonian and the Nightjet.
- **The rides, at 16× with the night's pace on, phone profile** (each run stops itself after 170 minutes):
  - **The Caledonian:** 6 h 52 min of 10 h 8 min, Euston to about 05:52. From dawn the page holds the clock at 1×, so Rannoch Moor, the Spean Viaduct and Fort William weren't reached. No page errors. At most 4 tiles waiting, never for more than 6 samples in a row. The world was blank twice for a moment in the night, at about 01:03 and 01:24 (0 tiles, 26–33 pending).
  - **The Nightjet:** 8 h 43 min of 10 h 3 min, München to about 06:43. No page errors, no blank tiles, at most 2 waiting.
  - Neither is end to end, so `ridden` stays unmet for both. The ends were seen by jumping to them in round 44.
- **The mornings, at 16× with the night's pace off** (the coordinator's way to finish: the two halves count as ridden if the morning is clean). Each jumped to 05:30 and rode to arrival:
  - **The Caledonian:** 05:39 to Fort William platform. No errors, at most 1 tile waiting, blank only at the jump. In December the sun isn't up until near the Spean, so Rannoch Moor passes in the half-light.
  - **The Nightjet:** 05:47 to Roma Termini. No errors, at most 2 waiting, blank only at the jump. The Direttissima south of Firenze is mostly cutting and tunnel at the window.
  - `ridden` is now met for both. The Caledonian's two blank moments in the night (about 01:03 and 01:24) went to world-on-device through the coordinator, and don't hold `ridden`.

## Round 45 (17 December, 12:03): the merge, the goldens, Paris to Venice

The merge brought the sleepers' timing rule for built lines, terminus platforms measured past the track's end, skeleton tracks eased onto platforms only where they run off, and seat and crowd changes. The data bundle is unchanged (6e849a86d67a), so skeleton-europe's bridges and tunnels aren't in it yet. No render code changed, so regions not touched by these were skipped.

- **Golden views, all 75:** 58 changed, 15 slight, 2 the same, no page errors. Nearly all are trains, cars and crowds in different places, or the shifted timings. 72 taken as references. Not taken: gwml-paddington-platform, where a large black panel now stands on the far platform (Found, for architecture).
- **Paris to Venice re-rated:** the arrival at Venezia Santa Lucia is now onto a paved platform beside the train, so `ends` is met. It stays at 4. The new worst: the last minutes cross green fields where the lagoon should be (Found, for tier0-scenery).
- **Heroes:** skeleton-europe has named candidates (the lagoon viaduct into Santa Lucia; the Nightjet's tunnels and the Pontebbana viaduct). They wait for its data to reach the bundle. For the Nightjet, only structures south of Firenze are passed in December daylight, and the only named ones there are tunnels.

## Round 45, continued (17 December, 16:00): the retakes

- **gwml-paddington-platform:** the black panel is gone with architecture's board-back fix (91b16b18). Taken as the reference.
- **caledonian-spean-viaduct: not taken.** With world-on-device's carve (ff0f3c01) the view barely changes: straight down onto the train beside the river, in the dim light of a December 08:52. I tried fixed cameras either side of the viaduct, low and high. From low, only tree trunks and the bank show. From high and far, the woods hide it. No arches read from anywhere: the Spean Viaduct is on the built Glasgow–Fort William line, so the skeleton's carve doesn't reach it. In December it's also passed at dawn. As a hero it doesn't work yet (Found, for cities).
- **New in the golden tool:** a fixed camera's `poseAt` can name a structure that has only its chainage (a viaduct or tunnel on a built line). It stands at the middle of the structure on the main track.
- **Heroes still wait:** the bundle moved to dde13daa, but the Nightjet still has no structures after Firenze, and Paris to Venice none after Venezia Porto Marghera.
- **Station views after the board fix** (10 views): 5 changed, 3 slight. At Piccadilly's shed and on Victoria's far platform, the boards that stood on island platforms with a track just beyond are gone, as 91b16b18's rule intends. Boards against walls stay. rev-picc-platform now stands under the shed beside the arriving train, as its title says. Seven taken; `stk-concourse` is still held for slice-polish.

## Round 45, continued (17 December, 18:00): the lagoon

- **The tier 0 views after world-on-device's lagoon (59af8cfd):** of 9, 1 changed and 2 slight, each only the train at another point in the shot. All 3 taken. tier0-venice-lagoon matches its new reference.
- **Paris to Venice across the lagoon:** from the seat at 08:21 there's open water now, and Venice ahead in the morning sun. It stays at 4. Field shards, green and ploughed, lie on the water either side of the viaduct: thin green strips from the seat, triangles from above (tier0-venice-lagoon). Found, for world-on-device.

## Round 46 (17 December, 18:03): nothing new

The coordinator's branch hasn't moved since the 17:46 merge, and that merge's lagoon and tier 0 views were reviewed then. No region changed, so there's nothing to shoot.

## Round 47 (17 December, 20:40): the sleepers' heroes, on skeleton-europe's structures

The data bundle is now 1c25a8112b0e, with skeleton-europe's bridges and tunnels.

- **Paris to Venice: the lagoon viaduct** (OSM's "linea ponte vecchio"; the Ponte della Libertà is the road beside it), set in iconic.json. The 23:11 run crosses it at about 08:18, after sunrise in December as well as May. The new golden view simplon-lagoon-viaduct, alongside on the sleeper's morning, shows the train on the viaduct with water either side. It's taken as the reference. `hero` is met.
- **The Nightjet: no hero.** The run now leaves at 22:45. South of Firenze the only named structures are tunnels: Galleria Fasciano (about 07:12) and Galleria La Fornace (about 07:18), both before December's sunrise in Lazio (about 07:35). The viaducts beside them are unnamed. Before Firenze, everything is passed at night.
- **None of the three sleepers has a journey page** (no london-euston-to-fort-william, munchen-hauptbahnhof-to-roma-termini or gare-de-lyon-to-venezia-santa-lucia in dist/journeys), so `page` stays unmet for all three, and no ride picture can be checked.
- **The Nightjet at the game's May date** (the coordinator's ask): both tunnel mouths are in daylight in May (golden views tried, not kept). Neither reads as a sight. Alongside at Galleria Fasciano: a ploughed slope and the train, no portal. At La Fornace, Tuscan hills and a village; from behind, the portal is a speck at the vanishing point. Tier 0 draws its tunnels' mouths too faintly to make a picture, so the Nightjet stays without a hero for now.
- **Correction:** the Caledonian's Spean Viaduct is on a skeleton leg, not cities' built line, as world-on-device pointed out. Its feature sits about 165 m past the real bridge, from chainage drift on long skeleton legs, so the arches are over land. The retake waits for that fix.

## Round 47, continued (17 December, 22:40): the sleepers' pages

Artwork has given every iconic journey a page (647c32ce), so the three sleepers now have one. They stay noindex until their lines are rated. I rendered their pictures locally with tools/pages/pictures.mjs; artwork asks that the published ones be judged:

- **Paris to Venice:** the train on the lagoon viaduct with water either side. It reads as its hero.
- **The Caledonian:** the train over pale ground at the Spean, with a carved gap beside it, not under it. That's the skeleton's viaduct 165 m off the real bridge, as world-on-device found. The picture waits on that fix.
- **The Nightjet:** no hero, so the rules pick its sight: the train on an open plain under hills. It's plain but not wrong.
- **The golden views of the sleepers' heroes are pinned to their trains** (`run`), so a timetable change can't move them. Pinning Paris to Venice's view left it the same.

## Round 47, continued (17 December, 23:30): the sleepers' lines and pages

- **Phone budget along each sleeper** (16 points each, phone profile, Low, each after the world filled in): the Caledonian at most 185 calls and 0.71M triangles, the Nightjet 194 and 0.62M, the Simplon 163 and 0.77M. All within the phone's budget.
- **Lines rated** (skeleton legs, rated by hand: `ratings.mjs auto` is for built lines):
  - london-euston-fort-william, **4**, passes. Ridden end to end. Worst: the Spean Viaduct 165 m off its bridge.
  - munchen-hauptbahnhof-roma-termini, **4**, passes. Ridden end to end. Worst: faint tunnel mouths.
  - The Simplon's four legs (gare-de-lyon-lausanne, geneve-milano-centrale, milano-centrale-verona-porta-nuova, verona-porta-nuova-venezia-santa-lucia), **3.5** each, pass. Seen only at its key moments, mostly in the dark. Worst into Venice: the field shards on the lagoon.
- **Pages:** the Simplon's is published, and its picture is at its hero: the train crossing the lagoon (picture.sight "linea ponte vecchio"). `page` is met. The Caledonian's and the Nightjet's aren't published yet (404). Locally, the Caledonian's picture misses the Spean, and the Nightjet's is captioned "crossing Bridge", an unnamed bridge (for artwork). `page` stays unmet for both.
- **The sight's name:** "linea ponte vecchio" is OSM's name for the railway, not for the bridge. On a page, "Linea ponte vecchio" reads as a mistake (and Florence's Ponte Vecchio comes to mind). Better: a display name for the hero in iconic.json, such as "the lagoon viaduct", for artwork to show.
- **Still noindex after the ratings:** the gate also wants content of 12 (each sleeper has 6) and a passing ride score (a skeleton line scores −5 or −6). So rating the lines alone can't lift it. For artwork and the coordinator.
- **None reaches iconic:** the Caledonian and the Nightjet lack a hero, a published page and lights. The Simplon lacks an end-to-end ride and lights, and its lines are under 4.

## Round 48 (18 December, 00:03): the merge, the goldens

The merge brought water painted over every land cover (the lagoon's field shards), gorges carved under skeleton viaducts whatever the region, the world built a little each frame, Great Western's Class 150, artwork's night pages with hero display names ("the lagoon viaduct into Venezia"), and architecture's record of where each golden shot is taken from.

- **Golden views, all 77:** 30 changed, 15 slight, 32 the same, no page errors. Most references were taken before shots kept their place, so the tool couldn't say which moved. By eye, nearly all moved: the seat at another point along the window (a window pillar now in rev-viaduct-seat, rev-levenshulme, rev-viaduct-dusk, channel-kent-rain and channel-portal-seat, and gone from west-highland-rannoch), or trains and cars elsewhere. Paddington's shed view looks down from another place. The rest are the deeper gorges at the Landwasser and the Spean, and the lagoon's water. 44 taken, now with their places kept. `stk-concourse` is still held: it now looks at grass beside a building, not the concourse (slice-polish).
- **The lagoon:** the field shards are gone (e2b99611, the map's water over every land cover). Faint straight lines still cross the water where the field edges were. Paris to Venice's worst is updated, and stays at 4.

## Round 48, continued (18 December, 02:00): Piccadilly's concourse

- **A fault players see:** walking in from Piccadilly's entrance (Piccadilly→Stockport), the concourse's floor is grass and you walk beside the curved glass front on turf. Shot as a player on the phone: still so after 30 s with nothing pending. The concourse is built (legs/concourse, 7 meshes, 3,682 triangles), so its floor is under the ground.
- **Since:** bisected between 87a5e312 (17 December, 12:00, paving) and 9350c42d (16:00, grass) to **3a19d825 "Rebuild five more lines from their own trains' end platforms"** (cities, landed in c86df133). It rebuilt network.json, Piccadilly's corridors among it. It's not one line of shared code, so it goes to cities. The first bisect blamed the wrong commit: the cut-off of 15 was below the 18–20 that moved shots score.
- **A new check, concourse** (tools/checks/concourse.mjs): a sixth of the way along the walk in, once nothing is pending, the concourse is drawn (from `__view.perf()`) and the floor ahead isn't green (from the shot's colours). It passes on 87a5e312's build (floor 169, 165, 159) and fails on today's (74, 90, 54). Moved to cities' branch on the coordinator's word, to land green with the fix (it was d5182417 here); retake stk-concourse once it lands.
- **The seat moving along the window:** west-highland-rannoch's shot changed train. On 87a5e312's build, today's golden tool finds caledonian-sleeper-long-…-1315 at that moment; now it's scotrail-semi-fast-…-1335. The seat moved because the timetable gave another train, not because a unit changed.
- **The Nightjet's hero: Galleria La Fornace** (set in iconic.json), now that tier 0's tunnel mouths have headwalls (591c86a7). Judged on the game's May date, as the coordinator asked. Alongside as the train goes in, the mouth reads as a masonry headwall with the hill above it. Fasciano's reads less well, with a road and a slope in front. It's passed at about 07:18: in daylight in May, in twilight in deep winter. Golden view nightjet-la-fornace, pinned to the Nightjet's run, taken. `hero` is met.
- **But its page picture misses the mouth:** the picture tool frames a tunnel from above, 50 m before the mouth. Here that's the train in the cutting, with the mouth off the right edge, in dim light. For artwork: frame a tunnel hero from alongside, with the mouth in view.
- **The sleepers' pages, live (18 December, 03:00):** with the ratings landed (a9f5b1f3 on main), the Caledonian's and the Nightjet's pages are published without noindex. The Simplon's stays noindex, held back only by its Mestre call standing 4.3 m off the platform. `page` stays unmet for both live pages:
  - **The Nightjet's page has no picture yet:** no `picture` in its facts.json, and view.jpg is a 404. Artwork's reframing (8761d130) awaits the next publish's render.
  - **The Caledonian's picture shows trees screening the train** at the Spean. It waits on skeleton-europe's chainage fix (d9626e29), then a retake.

## Round 49 (18 December, 06:03): Piccadilly level, the goldens

The merge brought cities' grade cap (46077c0: each line's rail at what it can climb, a terminus deck at the line's level) and the concourse fix with its check (3014ad8), data bundle 1fda20aadc98, hedges kept out of open water, artwork's tunnel pictures from alongside, and architecture's cameras held at the rail's own level.

- **Golden views, all 77:** 30 changed and 15 slight, none with errors. The tool now says which moved. Dawlish, Liguria, Aveiro, Devon, Larisa and the Spean were another moment, train or camera place (the lagoon too: the Simplon's run is now 23:12). Changed in look:
  - **Piccadilly, as cities said:** the grass between the platforms is gone (rev-picc-platform, stk-picc-shed). The deck is one level, and the night view now has the platform at level (stk-picc-night). The approach shows its wires and gantries (stk-approach).
  - **The concourse is back on paving** (stk-concourse, retaken). It now stands about 8 m higher, at the line's level. A sixth of the way in, the board is just out of view; halfway, both departure boards are over the barriers.
  - The rest are small: Brighton's town round the pier, the Landwasser's gorge, Paddington's and Victoria's platforms. Nothing wrong seen.
  - 45 taken.
- **Parson's Tunnel at Dawlish** (the map's unnamed tunnel at 21.8 km, now 7.5 m up on the sea wall): from alongside, the train runs along the wall into the red headland. It reads. A fixed camera there stood inside the cliff, so no view is kept.
- **The Channel Tunnel's Folkestone portal** (channel-portal, -seat, -dusk): only slight changes, nothing wrong seen.
- **Still waiting:** the live page's paving and board until main publishes 46077c0; the Spean until skeleton-europe's chainage fix (d9626e29) lands.

## Round 50 (18 December, 12:03): the chainage fix, the sleepers' heroes

The merge brought skeleton-europe's chainage fix (stations and structures measured along the simplified line), data bundle dffccaf225cc, sleepers and ballast laid by one lattice along the line, tunnel pictures from the cutting, and the night's pace giving the chosen rate back after dawn.

- **Golden views, all 79:** 15 changed and 14 slight, none with errors. The moved ones are flagged (Albula's river, Aveiro, Liguria, the Spean, La Fornace). The rest are the new track lattice and small station changes (Paddington, Victoria, Zirndorf, Fürth, the concourse, Longsight), with nothing wrong seen. 28 taken. **nightjet-la-fornace held.**
- **The Caledonian's hero works now:** with the Spean Viaduct over the River Spean, the page picture (rendered locally) shows its brick arches over the river with the train on top. `hero` is met. `page` waits until the fixed picture is published (the live one, from before, shows trees). Smaller: the water beside the viaduct climbs the slope in steps.
- **The Nightjet's La Fornace has come apart:** in the golden view and the page picture, the headwall's wing walls float beside the mouth as dark slabs. It came with the chainage fix, presumably the mouth moving along the line while its cut stayed. Found, for world-on-device. `hero` stays met (it read before); `page` waits.
- **Live:** the Caledonian's and the Nightjet's pages are published, with pictures from before the fixes.
- **The Simplon ridden end to end** (Mestre's platform fix has landed, and its page is listed now): at 16× in two halves on the phone profile, as with the other sleepers. The night ran with its pace on, Gare de Lyon to about 06:58; the morning with it off, from 05:30 to Santa Lucia's platform. No errors, at most 1 tile waiting, no blank tiles past the jump. The morning crosses a plain Po valley under a light snow, nothing wrong seen. `ridden` is met, and the journey goes to **4.5**. Its Milano–Verona and Verona–Venezia lines go to **4**. Gare de Lyon–Lausanne and Genève–Milano stay at **3.5**: this journey passes them only in the dark, so iconic waits on them (and on the lights).

## Round 51 (18 December, 18:03): the Blender trains by default, La Fornace

The merge brought the Blender train models on for everyone (cities' b8833f5), world-on-device's La Fornace headwall fix (95109ad1), and data bundle 7644578158cf.

- **Golden views, all 79:** 16 changed and 19 slight, none with errors. The moved ones are flagged (La Fornace, Victoria, Rannoch, Arrochar). The rest are the trains: the Pendolino's roof with its grilles under Piccadilly's shed, the units in the seat views, the night views' lit windows. Nothing wrong seen; the night views read as before. 34 taken.
- **La Fornace is still not right:** the headwall now stands at the mouth, but two dark slabs still float beside it, one above the cutting and one below. nightjet-la-fornace is held (with world-on-device).
- **Not done this round:** the daytime rides of Gare de Lyon–Lausanne and Genève–Milano (to rate the Simplon's first two lines by day). I stopped them for the rebuild and will run them again on the new build.

## Round 52 (19 December, 15:00, after the usage pause): La Fornace, Hope Valley

Rounds at 00:03, 06:03 and 12:03 fell in the pause and were taken as one. The merge brought twelve landings: Blender models for the IETs, Class 385, 350, 730 and the Voyager, drawn for everyone in their operators' colours, plus the Class 197; world-on-device's cutting rule at tunnel mouths (80d526f9); skeleton line ends run on to their platforms; and data bundle 2ff9badf5081.

- **Golden views, all 79:** 20 changed and 13 slight, none with errors. Most changes are moved shots or the new trains. 31 taken.
- **La Fornace reads now** (nightjet-la-fornace taken): the headwall stands at the mouth with the train going in, and the cutting meets the hill. The dark slabs have become rock shading on the cutting's faces (crags, by design). Smaller: the other track's bore opens beside it as a dark hole without a headwall.
- **Hope Valley near Edale has gained a cutting** (both views held): from above, the line runs in a bare earth cutting the length of the view; from the seat, the cutting's wall fills the foreground. No line data changed there, so it's likely 80d526f9's cutting rule reaching a built line near Cowburn Tunnel. Found, for world-on-device.
- **The daytime rides** of Genève–Milano (09:01 SBB) and Gare de Lyon–Lausanne (08:21 Lyria) are running on this build.
- **Correction, Hope Valley:** the cutting wasn't the game's. Re-rendered with Mapterhorn answering, both views are the same as their references, so the finding is withdrawn. Most likely, Mapterhorn's tiles failed during that run and the fine ground fell back to the AWS terrain tiles, which sit about 3 m above Ordnance Datum in Britain. World-on-device couldn't reproduce it, and its rule only shapes skeleton legs. Lesson: when a built line's ground looks wrong, re-render once before calling it.

## Round 53 (19 December, 18:05): Hope Valley reopened

- **Correction to the correction, Hope Valley:** the bank is real, and it varies between runs. At 18:01, on the same commit and data that gave "2 same" at 15:30, both views came out changed again (seat 10.9%, moor 10.2%). World-on-device found the cause: when the line's junction squares or fine tiles arrive late, the ground is cut for the formation against a rail level that isn't in yet and is never re-carved, and the run still reports settled. Holding those squares back 4 s reproduces the bank exactly. So it shows when the tile host is slow, which it likely was about 17:40–18:03. Found again, for world-on-device (a fix that counts what's left to carve is with the coordinator). Both views held: no new reference until it lands. Lesson, amended: one clean re-render doesn't clear a fault; a view that flips between runs is the fault.
- **Golden run on e1034b7f** (junction lights by rule; no skeleton train whose calls double back): 62 same, 9 slight, 8 changed of 79. Rendered again, 3 of the 8 fell back to slight (channel-kent-rain, rev-picc-platform, beziers-seat), and Béziers from above (5%, parked cars) and Reddish viaduct from the seat (6%) stayed a little changed; none of it a fault.
- **Views that flip between runs:** victoria-platform (31–39%), gwml-paddington-platform (26–31%) and stk-concourse (16–18%) changed in round 52 too, and I took them then. Rendered four more times: each flips between two pictures, with the camera in the same place and, now measured, facing the same way to a degree. What moves is the track and the platform edge, about a metre sideways at Victoria platform 9 and Paddington platform 15, with the roof, the pillars and the people the same; at Stockport the concourse's glass shows blue or brown. So the world is built differently by load timing, like Hope Valley. Found, for world-on-device. All three held: no reference taken until it's steady.
- **Tool:** `window.__view.camera()` now gives the way the camera faces (yaw and pitch), the golden tool keeps it with each shot and flags a camera turned more than 2°, so a turned camera can't pass for a changed world or the other way round (docs/REVIEW-TOOLS.md).
- **Correction, Victoria and Paddington:** it was the camera, not the track. Before the start the view looked idly round by real time, about 0.4° of yaw from run to run, which at a near platform reads as the edge a metre over. My 2° flag was too coarse to see it; it now flags a turn over 0.2°. World-on-device holds the camera still before the start (2e5afc89), puts a mapped building's walls in by up to 3 cm so two walls in the same place can't z-fight (Stockport's concourse glass, fb39dad0), and places a square's buildings only once the base under it is in (Hope Valley's farms, 2341620e). All four views to be retaken when those land.
- **Retaken on e8a9c1a2,** with world-on-device's fixes landed (the camera still before the start, walls set in so two can't z-fight, a square's buildings only on their base, fine ground only once its rail is in): hope-valley-seat (the field wall by the track now runs its full length; the farms sit at the hill's foot), hope-valley-moor, stk-concourse (blue glass), victoria-platform and gwml-paddington-platform. Each rendered twice: the same facing to a tenth of a degree and under 2.5% apart, so steady. Taken as references.
- **The Simplon's first two lines by day** (the coordinator's ask). Genève–Milano on the SBB direct from 09:01, end to end (the numbers for its last 25 minutes only, after a restart; the rest from 75 window shots): Léman, Lavaux, the Rhône vineyards, the Simplon dark, Domodossola; no errors, at most 1 section waiting. Rated 4: the Rhône's mountain walls are faint, the window often near grass. Gare de Lyon–Lausanne on the Lyria from 08:21, in three parts after two restarts: no errors, at most 2 sections waiting, but at the approach to each Jura tunnel (Champvans, les Souillets, Chevreuil, Moulin-Bois) the trees on the hill hang as crowns in the sky over lower ground, and the Jura is open grass where it's mostly forest. Stays 3.5. So the Simplon has every check met apart from lights, but isn't iconic: one line under 4.
- **Found, trees floating at tunnel mouths** (Gare de Lyon–Lausanne, four tunnels in the Jura): the trees stand at the hill's height while the ground drawn under them is lower, likely the ground cut for the approach while the trees keep the uncut height. By rule, so it'll be wherever a forested hill meets a portal. For world-on-device and canopy.

## Round 54 (20 December, 00:05): coupled units, and the first full run since the wall inset

- **Golden run on 84de21a6** (longer trains drawn as coupled units, a cab at each end; and, first in a full run, world-on-device's walls set in, ground carved only once its rail is in, buildings only on their base): 49 same, 19 slight, 11 changed of 79. Rendered again, 9 of the 11 came out within 2.5% and facing the same way, so steady, and read right: the Albula's Landwasser views now show the river in the gorge and the cliff under the viaduct's west end shaped differently (the ground carved against its rail; high, along, seat, rain), Béziers' trains coupled (vineyards, seat, high), Piccadilly's platform and the Albula in snow little changed to the eye. Taken.
- **Still varying run to run, held:** stk-subway (8% between two runs: the same camera, but the corridor's turn and floor joints drawn differently) and rev-viaduct-seat (6%: the same camera, the window frame a little over against the view outside). Small, but the same kind as round 53's. For world-on-device.
- **Correction, the Landwasser (the coordinator and world-on-device):** the four Landwasser views I took in this round show a fault, not a fix. The right side of the gorge stands as a walled plateau and hides the viaduct's far end, carved against every track since 25114db8. Their 18 December references are back as the standard (seat, along, high, rain), all four held until world-on-device's fix lands. Lesson: when a hero sight's view changes, compare it with the real place (photographs of the Landwasser Viaduct) before taking it, however steady it is between runs.
- **The Jura's floating trees, fixed** (world-on-device's 053e5e99, on 03ab51f0): a new golden view, lyria-jura-champvans (alongside as the Lyria nears the Tunnel de Champvans, by day), shows the hill's trees standing on the ground with their trunks. Taken as its first reference, to guard it. Gare de Lyon–Lausanne stays 3.5 until the Jura's canopy floor (38d948f) lands and I re-ride the line.
- **La Fornace with tier 0 portals (fac9eda3) and c9ea8caf landed:** nightjet-la-fornace comes out the same as its reference, so these didn't change that view.
- **Correction, La Fornace:** there's no bore without a wall. World-on-device looked closely: the dark notch right of the headwall is the cutting's face, which the crags shading paints as rock on slopes steeper than about 45°; the map's second bore lies 4.2 m from the first, inside the line's own headwall. The dark hollow before the mouth is in the height data, likely a real quarry. The Nightjet's worst-remaining note and its line's are rewritten; its score stays 4.5 and its line 4.
- **On bddcaf14** (world-on-device's Landwasser rebuild bed72466, the camera at rest 7dc3c72a, the Spean's water 5a300be and 7895774, the Jura's canopy floor 38d948f):
  - **stk-subway and rev-viaduct-seat:** steady now (0% and 1.4% between two renders), each shifted once as the bob and sway came out. Taken.
  - **The Landwasser, judged against photographs of the real gorge:** better, not yet right; all four held on their 18 December references. Right: the bore at the Filisur end is covered by its hill, and the gorge is cut only under the span, the river deep in it. Wrong: from the seat (albula-landwasser-seat, -rain), the near side of the gorge is a flat shelf at track height that ends in a sheer wall, a plateau, where the real slopes fall steep and wooded to the river with no flat top. Alongside (albula-landwasser-along) and from above (-high), at the Schmitten end a vertical slot is cut up the hillside from the abutment, with a pale sheer face and a flat ledge across the slope, where the real line curves onto the slope with no cut. Sent to world-on-device.
  - **The Spean:** caledonian-spean-viaduct slight (4.9%), the water by the viaduct a little changed; nothing new to see at this distance. **The Jura:** lyria-jura-champvans the same; the canopy floor doesn't show in this open-hill view, so the line waits for a re-ride.

## Round 55 (20 December, 06:05): the Landwasser as the real gorge, the dark world's first glow, walking the train

- **Golden run on 621ec5ee** (world-on-device's Landwasser ac6b5952; cities' walks through the gangways, cab-door windows and only the near cars' insides drawn; art-direction's first dark-world work, c9e81260): 46 same, 29 slight, 14 changed of 89. All 14 rendered twice: within 5% and facing the same way, so steady. Taken.
- **The Landwasser, judged against photographs of the real gorge: right now.** From the seat, the near side falls by slopes to the river with no shelf; from above and alongside, the gorge is cut only between the abutments, narrows into the hill past them, and the Filisur end stands in a face over the covered bore. All four Landwasser views taken, so the held references are retired. Left: the Schmitten approach cutting's top still reads as a pale ledge across the slope from above (world-on-device left it, the 30 m model putting the slope that far above the rail); the real line runs on a shelf with low walls, so it's in Found as a softening, not a blocker.
- **Night views:** channel-paris-night, metro6-night, stk-night-along and caledonian-preston-night gain a warm glow on the horizon over towns and more varied lit windows, the lights check's second point beginning to show. Taken; the four night views per sleeper are still to add when the dark world is further on.
- **Seat views** after the insides change: channel-kent-rain, nightjet-orvieto-dawn and the rest of the seat views the same or slight, the window frames unchanged.

## The lights check, first look (20 December, 10:30, on 614d437c, art-direction's night)

- **Night golden views** (13: the Caledonian at Crewe, Preston from alongside and the seat, Shap, Wigan, Orchy at dawn; the Nightjet by the Inn, at Innsbruck from alongside and the seat, Orvieto at dawn; Stockport at night, in fog and in rain): 9 same, 2 slight, 2 changed (the Preston pair, with junctions' new train shed; taken). Reads right: lit windows and platform lamps at Preston, Wigan and Innsbruck; Innsbruck's town lights and lamp pools; Shap dark with the fells' horizon readable; soft dawns.
- **Doubt, point 5 (fog):** rev-stockport-night-fog is 5% from the clear night. The sky hazes, but the flats across the line and the block beyond keep their lit windows as sharp as on a clear night. Asked art-direction what the fog's reach is meant to be.
- **Known gap:** at Crewe the berth faces away from platform 11 (the coordinator is routing it).
- **The 16× rides of the whole night on both sleepers** are running, for the full check.


## Round 56 (20 December, 12:05): the night rides, the Toua wall, the fog closing in

- **Golden run on 16e1f18a** (art-direction's thick fog closing in nearer 68a543aa and the moon from the berth; cities' walk down a sleeper's corridor; tier 0's retaining walls where formations stack ed1ccd63, the level cache e8ac38f and darker wood floors 313a8af1): 65 same, 26 slight, 2 changed of 93.
  - **albula-winter-along:** the dark streaked face under the line at the Toua mouth is now a straight retaining wall. Taken.
  - **caledonian-preston-night:** 8% from the reference it took last round (the screen's picture, a tree and a lamp left of it), but rendered again it's within 1%. It varies with load timing, so the reference stays.
  - **rev-stockport-night-fog:** the same as the reference art-direction took with the fix: the far block fades into the fog and the near flats only dim, so the doubt about point 5 is answered.
  - The slight ones are trees, passengers and water by a few percent; nothing new to see.
- **The 16× night rides, the night halves** (the Caledonian from Euston at 23:00 to about 04:45 so far; the Nightjet from München at 22:00 to 06:34, when a screenshot timed out under load):
  - **The Caledonian's date is midsummer.** The page sets a journey's date to the best time to visit, and for Fort William that's June, so the sky never goes dark: a lavender glow in the north all night, as it really is in Scotland then. The dark open line and the stars (point 1) can't be judged on it. A night in December (?date=) is needed.
  - **Towns (point 2):** both sleepers pass lit windows and lamps at Watford, Stafford and Warrington; at Rosenheim, Bad Hofgastein, Rothenthurn and Casarsa. Some house rows in the Borders show only a window or two.
  - **Night calls (point 3):** platforms are lit at Euston, Schwarzach-St. Veit and Pontebba, but no name board falls in the window in any shot; at Schwarzach the window faced a wall. Not judged yet.
  - **Doubt, a pink band in the Alps at 1–3 am:** above the Gastein valley and at Villach the horizon keeps a magenta band through the small hours. It may be the towns' glow, but it reads as a dusk that never ends. Asked art-direction.
  - **Not lights:** treetops without trunks float over the land near Tring and Kilsby, and as a row of mushroom shapes on the skyline at Caldercruix at dawn.
  - The morning halves (dawn, point 4) follow. **The lights check stays unmet on both sleepers** until they and a December Caledonian night are judged.
- **The morning halves** (the Caledonian from 05:29 to Fort William, the Nightjet from 06:30 to Roma; both arrived, sections waiting at most 4 and 1):
  - **Dawn (point 4), the Caledonian:** smooth from 04:58 at Dalmuir to full day past Cardross, lit windows going out as the sky fills; no step.
  - **Doubt, the Caledonian's glens:** from Garelochhead to Corrour the low ground lies under a flat white-grey, treetops standing out of it, and at Upper Tyndrum it covers nearly the whole window. It may be the day's drawn weather (a morning mist), but it hides the West Highland's best stretch. To check with a clear morning.
  - **Fault, rain inside tunnels:** on the Nightjet's last hour (the tunnels by the Tiber before Roma, 07:51 to 07:59) the frame is the tunnel's dark wall with raindrops still falling in front of it. Rain should stop under cover. For art-direction.
  - **Not lights:** a tilted green slab hangs over a tunnel mouth at 07:55 (a portal's hill, as at La Fornace before).
  - Between Firenze and Roma the world lags at 16× by day (12 to 34 tiles pending).
- **Re-judging four accepted views (the coordinator's high-resolution look):** all four faults are real.
  - **dawlish-sea-along:** sea lies inland of the beach, between the sea wall and the fields, in a saw-tooth under the hills. Exeter–Plymouth 3.5 → 3.
  - **gwml-paddington-shed:** a dark slab in a red frame floats over the throat beside the shed. Paddington–Bristol 3.5 → 3.
  - **west-highland-rannoch:** the seat back fills a third of the view and the moor is a flat dark green, with no lochans, bog or boulders. I tried the seat at 75°, 85° and 100°: the window pillar comes in for the seat back and the moor stays empty. Framing isn't the fault; the moor's ground is. Glasgow–Fort William 3.5 → 3.
  - **stk-viaduct-high, and from the seat (stk-viaduct-seat):** the blocks below the viaduct by the Mersey are shells without roofs, their walls and windows standing round grass. From the seat they fill the foreground of the journey's hero view. This would take Stockport–Piccadilly below 4 and the journey off the Iconic list. Held for one round for world-on-device's fix, because that is the only Iconic journey and the fix is likely by rule (roofs for building parts). If it isn't fixed by the next round, the line goes to 3.5.

## The photo check, first judgement (20 December, 17:50, on 16e1f18a with the photo check)

The owner's new plan: judged against real photographs. `node tools/photocheck.mjs --fixed` renders 41 views fixed on credited Geograph and Panoramax photographs (tools/photocheck.json), each from the photographer's own spot and heading. Each is judged recognisable, partly or not; a journey passes when every view is recognisable.

| Journey | Views | Recognisable | Partly | Not |
| --- | --- | --- | --- | --- |
| Stockport–Piccadilly (showcase) | 9 | 0 | 4 | 5 |
| Exeter–Plymouth by Dawlish (showcase) | 8 | 0 | 2 | 6 |
| The West Highland over Rannoch (showcase) | 8 | 0 | 3 | 5 |
| The Albula (showcase) | 3 | 0 | 1 | 2 |
| Piccadilly–Oxford Road (control for Stockport) | 4 | 0 | 3 | 1 |
| Fort William–Mallaig (control for Dawlish) | 4 | 0 | 2 | 2 |
| Skipton–Carlisle (control for Rannoch) | 4 | 0 | 0 | 4 |
| The Gastein valley (control for the Albula) | 1 | 0 | 0 | 1 |

No journey passes against the real place. What's missing, in order of how often:
- **Stone and steel road bridges over the line, and cuttings:** we draw brick spans over open grass where the real line runs in a cutting under a stone arch (Heaton Chapel, Totnes, Ormside, Leanachan).
- **Stations' buildings and platform furniture:** Heaton Chapel's and Arisaig's buildings, Arrochar's island platform, Stockport's red columns.
- **The coast:** Dawlish's sea wall walk is missing and its place is sea (the camera lands in the water north of Dawlish), and Craigendoran has a lagoon inland of the shore.
- **Ground cover:** the moor is dark green where it's brown grass and heather (Rannoch, Bridge of Orchy, the Settle–Carlisle); wooded glens are dark grass under broad trees where they're birch and bracken.
- **Materials:** Glenfinnan's arches are red brick where the real ones are grey concrete, and Stockport's brick is too orange with flatter arches.
- **Weir Mill** stands roofless in front of Stockport Viaduct (fixed in world-on-device's fddcd31, not landed yet).

Faults in the check itself: Albula-2 renders black (inside a hill), and the Gastein view renders from under the ground. Outside Great Britain the photographs are thin: Panoramax gave 3 views of 8 on the Albula and 1 of 4 in the Gastein valley, mostly dashcam pictures of roads.

## Round 57 (20 December, 18:05): Stockport off the Iconic list, the weather's new frost and snow

- **Stockport–Piccadilly:** Weir Mill's roof (world-on-device's fddcd31) wasn't on the coordinator's branch at 18:05, so the line goes 4 → 3.5 and the journey 4.5 → 4, off the Iconic list, with its hero check false (the founder: no hold). It comes back when the roof lands and the viaduct's views pass against real photographs.
- **Golden run on 0b7fff87** (art-direction's grey town glow and sky glow ending at −12°, the frost and snow by climate, 103b039d; world-on-device's steady Preston track, 3b0de815): 62 same, 25 slight, 7 changed of 94. The changes are the day's weather draws under the new climate:
  - **nightjet-la-fornace** (a May morning): it had snow on the ground, and now it's green and brown, as a May morning in Umbria should be. Taken.
  - **caledonian-spean-viaduct** (late December): snow on the glen now, which fits the Highlands then. Taken.
  - **lyria-jura-champvans:** snow under the Jura's trees in December. Taken.
  - **stk-night-along:** a grey frost on the ground on a winter night. Taken.
  - **Held, to check with art-direction:** nightjet-orvieto-dawn (a May dawn whose grass greys as if frosted) and simplon-lagoon-viaduct (the lagoon's banks grey). fuerth-hbf is 8% off with no difference I can see, likely load timing.
  - **caledonian-preston-night:** the same as its reference now, so world-on-device's fix holds.
