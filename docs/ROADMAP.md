# Roadmap

What Window Seat is building, in priority order. The owner decides what moves up; everything marked *suggested* is a proposal. The order is the coordinator's proposal of 6 December 2026, reworked on the owner's ask of 7 December ("rework the roadmap. you can make the whole process better"). What's built is described in `docs/DESIGN.md`, `docs/DATA.md` and `docs/reviews/`; ideas to pick from are in `docs/IDEAS.md`.

## This week (20 December 2026)

- **The plan changed** (the owner, 20 December: "yes switch to that plan, but I still want new features too"): views are judged against the real place through the photo check, not our last render. Four showcase journeys are the measure (Stockport to Piccadilly, Exeter to Plymouth by Dawlish, the West Highland over Rannoch, the Albula); when they pass, the coordinator proposes the first shareable release. Two lanes: realism (world-on-device, art-direction, area-review) and one feature lane (cities). Expect ratings to fall at first.
- **Now**: real places, judged against photos (R28, with R24 and R2 as its parts), the architecture (R25), the world on the device (R13) and, for the feature lane, Walk the train (R27). Next leads with the night trains (R26), then the release (R10).
- **Just landed** (13 to 20 December): trains built in Blender drawn for everyone (twelve families so far); the night trains' pace, pick-up and set-down calls, morning calls and the dark world with stars, moon and town glow (R26); the start-up file split, data out of git and one world builder rebuilding the first lines (R25); go to what you saw planned and begun (R14); walking the train begun (R27).
- **The owner's decisions this week**: night trains (15 December); the Blender trains switched on, the night trains' names, go to what you saw and walk the train (18 December); the photo-check plan, and Geograph, CORINE, geology maps and open aerial photos approved (20 December). Parked: On a real train. Not wanted: an MMO.
- **Waiting on the owner**: the supporter address and the domain (questions 38 and 39); a licence (question 28) before contributions open; whether cable cars get a card of their own (Inbox).
- **Rounds**: the ideas round runs every 12 hours (00:36 and 12:36 UTC) from 20 December.

## How this roadmap works

1. **One list, stable IDs.** Each item has an ID (R1, R2, …) that never changes or gets reused. Streams, commits, golden views and the digest refer to items by ID.
2. **Every item is a card**: **Why** (what a player gets), **Owner** (the stream, from `docs/OWNERS.md`), **Status** (not started, in progress, blocked or done, with the date), **Next** (the one next step), **Done when** (something a check, a golden view or the owner can confirm), and **Links**.
3. **Limits.** At most four items in Now and six in Next, so work finishes before more starts. Something new moves in only when something moves out.
4. **The Inbox.** A new ask from the owner or a suggestion from a stream lands in the Inbox first. Each round it becomes a card, joins a card, goes to `docs/IDEAS.md`, or is declined with a reason; nothing stays there more than a day.
5. **Rounds.** The ideas stream does a round at least daily. It merges the coordinator's branch, reads `docs/streams/*.md`, updates each card's status and next step, moves finished cards to Done with the date, triages the Inbox, refreshes This week, suggests journeys for the iconic list to the coordinator when a new line or theme earns one (or makes one weaker), each going to area-review's rating before it shows, pushes, and reports. A round that changes nothing says so and doesn't push.
6. **Streams write to their notes, not here.** Each stream's `docs/streams/<stream>.md` names the roadmap IDs its work serves, so a round can match work to cards (the notes' template has a `Serves: R…` line since 7 December).
7. **Streams pick from Now.** A stream whose own Next list is empty takes the highest item in Now that its area owns (each card names its owner), and says so in its report (docs/STREAM-BRIEF.md, Don't wait to be told). Now is kept in order of value.
8. **The coordinator's runbook** is `docs/COORDINATOR.md`.
9. **The owner's word is the record.** The owner's decisions are kept, quoted and dated, in the Owner's decisions log at the end. Open questions list only what's still open; answered ones keep their numbers in a list of their own.
10. **Pauses and restarts.** Streams pause when the weekly usage allowance runs out. On a restart only a few run at once, chosen by the roadmap's top items (Now first, in order), and each keeps its turns lean until more can run.
11. **Every stream has ideas.** Any stream can add ideas, not only fixes, under `## Ideas` in its notes: a line each, saying what a player would get, the data or rule it comes from, and the card it serves. The ideas stream folds them into `docs/IDEAS.md` each round, credited to the stream, and the strongest go to the Inbox as *suggested* (the owner, 13 December: "maybe the other sessions get to have ideas too").

## Now

In order of value; each card names the area that owns it. Reshaped 20 December around the photo-check plan: R24 and R2 count with R28 as one item; R27 is the feature lane's card.

### R28. Real places, judged against photos

- **Why**: the owner, 20 December 2026 (relayed): "yes switch to that plan, but I still want new features too". A view is good when someone shown our frame beside a photograph of the place recognises it. Until now views were judged against our own last render; from now they're judged against the real place (`docs/STREAM-BRIEF.md`, Real places, judged against photos).
- **Owner**: the realism lane: world-on-device (terrain, coasts, structures), art-direction (land cover, geology, materials, trees) and area-review (the photo check, and ratings against it). The coordinator proposes the release when the measure is met.
- **The measure**: four showcase journeys pass the photo check (`tools/photocheck.mjs`, `docs/REVIEW-TOOLS.md`): Stockport to Piccadilly; Exeter to Plymouth along the Dawlish sea wall; the West Highland line over Rannoch Moor; the Albula. Every fix is a rule that works everywhere; these four are only where it's measured.
- **Parts**: **R24, a beautiful world, not jagged**, and **R2, what looks wrong, fixed everywhere** (below), now judged against photographs rather than our last render.
- **Tools**: Geograph photographs (references only), CORINE Land Cover, the British Geological Survey's geology maps, open aerial photographs (all approved 20 December, `docs/DATA.md`), with Panoramax and Wikimedia Commons as before.
- **Expect**: ratings to fall at first; the Iconic list holds only what passes against the real place.
- **Done when**: all four showcase journeys pass the photo check on a phone, and the coordinator has proposed the first shareable release to the owner (R10).

### R24. A beautiful world, not jagged (part of R28)

- **Why**: the owner, 13 December 2026 (relayed): "how do we make the world beautiful and not jagged", then "yes add them all". Placed in Now after R1 on the owner's word.
- **Owner**: art-direction, with junctions for terrain and roads, and cities for trains.
- **Status**: in progress, 13 December. Landed: rock on cliffs and grass on gentle slopes (triplanar rock, scree by slope), soft edges between surfaces (ragged by a metre, by rule), light and air (valleys darker where little sky reaches, far hills blue on a clear day), and varied trees (sizes in clumps by rule, crowns varied, far trees dissolving in, agreed with canopy). Roads that look like roads landed too (junctions): every street within 130 m of the line drawn as itself, smoothed, at its mapped width, with edge and centre lines by the country's rule; next, junctions and roundabouts as one surface and grass verges. Light that moves begun: cloud shadows drift over the land under broken cloud (14 December), and the haze glows towards the sun as the sky does (15 December); golden hour's long shadows, sunbeams and lit windows after dark to come. Still to do: a cross-fade at the trees' near reach, where the far crown swaps for the lobed one.
- **Kept**: everything by rule, everywhere, within the phone budgets; each step shown in golden views before and after.
- **Steps, in order**:
  1. **Smooth ground near the line**: finer terrain close to the train, blended between detail levels, so there are no facets, cracks or popping.
  2. **Rock on cliffs and grass on gentle slopes**: a rock texture on cliffs that doesn't stretch, with scree and grass by slope.
  3. **Soft edges between surfaces**: verges into roads, a shallow band from sand into water, hedges along field edges; no hard polygon lines.
  4. **Roads that look like roads** (junctions; the owner, 13 December: "and roads that look like roads"): roads at their real width by class, with smooth curves rather than polygon kinks, and an asphalt surface with markings by the country's rules; kerbs and pavements in towns, verges in the country; junctions and roundabouts that join cleanly; cars and street furniture by rule.
  5. **Trains that look like the real ones** (cities; the owner, 13 December: "and trains that look like the real ones. remember you have tools like blender"): each unit family modelled as itself in headless Blender (`bpy`, exporting glTF), compressed for phones with lower-detail versions, each country's real trains and liveries by rule; the Northern units first. Trial built (15 December): Northern's Class 323 in Blender, with its own cab front, 211 KB for both detail levels, the same draw calls and about half the train's triangles; better outside, a small step inside. The owner said yes on 18 December (question 41): the models are switched on for everyone, the trains drawn by rule kept as the fallback for units without one, and cities builds more by what players ride most. Built first, by what players ride most (17 December), from a shared kit: the Class 390 Pendolino, the Rhaetian Railway's Capricorn and Eurostar's e320, then Great Western's Class 150 and Northern's Class 331 Civity (18 December), then Hitachi's IET family (800, 802, 803), ScotRail's 385, London Northwestern's 350, West Midlands Railway's 730, the Voyager and Transport for Wales's 197 (19 December), each drawn for everyone in its own operator's colours. Built lines' trains now take their unit by rule (OSM's tags, then the line's own data, then the operator's), never a 323 by default, with times worked out again from each unit (42 trains' times changed).
  6. **Light and air**: valleys darker where little light reaches, and blue haze on far hills.
  7. **Varied trees**: shapes and sizes in clumps, fading in rather than popping.
  8. **Sharp ground textures at a distance**, so far fields don't shimmer.
  9. **Light that moves**: cloud shadows drifting over hills; golden hour with long shadows and sunbeams; lit windows and street lamps after dark.
  10. **Water**: sky and hills reflected, rivers that flow, a shallow band and gentle surf at the shore.
  11. **Weather you can see**: a wet sheen and puddles after rain; snow that settles on flat ground and roofs but not on cliffs; rain streaks on the window at speed.
  12. **Life**: trees and grass in the wind, chimney smoke in winter, birds, wildflowers on embankments in spring.
  13. **Detail where the eye looks**: ballast, cables, fences and signals near the track; faint reflections on the window; a slight blur on the nearest things at speed.
  14. **The far horizon**: real mountain outlines from height data beyond the fog.
- **Tools**: Blender, gltfpack and glTF-Transform (trains, station parts, trees, textures), ESA WorldCover and the canopy height maps (ground cover and trees), Poly Haven and ambientCG (textures and skies), Mapterhorn and Copernicus GLO-30 (terrain and the far horizon), KTX2/Basis (sharp textures), GHSL and NASA Black Marble (lit windows after dark), GBIF (birds).
- **Done when**: each step's golden views show it before and after on the slice and a tier-0 line, within the perf budgets on a phone.
- **Links**: `docs/ART.md`; `docs/IDEAS.md`, Better artwork and more colour; The world alive.

### R2. What looks wrong, fixed everywhere (part of R28)

- **Why**: faults found on one line usually come from one rule, so fixing the rule fixes every line.
- **Owner**: each fault's area (`docs/OWNERS.md`); found by review-tools (golden views) and area-review (fifteen rounds).
- **Status**: in progress.
- **Next, by owner**:
  - **junctions**: the Landwasser viaduct from alongside and the seat; Blackpool's North Pier view; buildings on piers; the old tile folders retired
  - **cities**: big termini (Euston, Leeds, Paris Nord) as small halts; a terminus where trains reverse as one train (Leeds to Halifax, Glasgow to Mallaig)
  - **trams**: the Blackpool tram's front seat facing a panel and the tram on ballast; Métro stations as grey boxes; Supertram's livery; Westminster Bridge
  - **climate**: the white-out in the Albula's winter views
  - **canopy**: nothing open. The slab after Edale was a mapped dry-stone wall, fixed by the area review. The "bare open country" was Low quality skipping hedges; hedges now draw on Low too (about 10k more phone triangles, 2 to 7 fewer draw calls). Hedgerow trees, gates and stiles are done (7 December); junctions is uploading the 43 hosted lines' squares.
  - **skeleton-europe and cities**: bilingual names and Welsh announcements; the skeleton's zero-length last runs.
- **Tools**: Panoramax for reference.
- **Done when**: every open finding in `docs/streams/area-review.md` and `docs/streams/review-tools.md` is fixed or declined, and its golden view shows the fix.
- *Suggested*: big junctions drawn at their real size at tier 0; the area review run automatically on every newly built line (line strips and golden views exist; the flagging is still to do); a check that every coastal line's sea is where OSM's coastline says; traffic lights and junctions for road traffic.

### R25. Architecture: faster on phones, fewer clashes, one world

- **Why**: the owner approved the architecture review on 13 December 2026 (relayed): "go ahead with all". A start-up that loads less, work off the main thread, fewer edits colliding in shared files, data checked by schema, and one way of building the world's squares.
- **Owner**: architecture (steps 1 to 5), with the owners named below; pipeline and the raw store (6); world-on-device (7).
- **Status**: in progress (architecture stream, from 13 December). Step 1 done (14 December): `src/main.ts` 1,305 → 414 lines, into 19 modules in `src/page/`, each with its owner. Step 2: ajv schemas for the network, corridors, places, packs, ratings and the iconic list, run by `npm run rules`. The ground round the train is now built a few milliseconds a frame, nearest first, within a budget, instead of all in one frame (14 December). Step 3 begun: a worker pool is in, but decoding the squares there was taken back on 14 December, because it delayed the squares a section waits for and the Channel Tunnel's bore came in late; the cost is in mesh building. Worker step 2 was measured and not taken (decoding the heights is 43 ms in all); the ground cover is now painted in a worker where the phone allows it. Step 4 begun (14 December): the regions' terrain manifests load with the journey that needs them, not in the first load, and the skeleton index is split so the page fetches only the countries a journey crosses. Step 5 under way: every renderer system has one shape and reports its own budget (ms a frame, draw calls, triangles) at each perf moment; the renderer's view, people and sound gathered into their own folders (`src/render/view/`, `people/`, `sound/`, 15 December), and `tools/boundaries.mjs` checks module boundaries and import cycles. Step 6 (pipeline): packs and spots by place, data as hashed files through one manifest, exact lines as compact polylines (corridors 47% and tracks 27% fewer bytes), and the generated data packed into one bundle published as a release asset and pinned (`npm run data`); on 14 December the generated data left git (`f10beced`): the skeleton, tracks, corridors and regions now come from the pinned bundle by `npm run data`, and writers stage changes in `data/incoming` (old history stays, so `.git` doesn't shrink). Step 7: the one-builder plan approved by the coordinator on 13 December, six steps, the builder pure in `src/world/build/`; step 1 (the rules hash and `world-stale`) and step 2 (shared tables) built, and step 3, one rule for a building's kind, storeys, roof and colour (its tags first, then the style pack) for the tools and the page (14 December). Step 4's first two parts built (one writer for the squares' text and shared plane geometry, 14 December; the passes over a square's buildings, 15 December); step 4 continued on 18 December (a square's cover from the map, field hedges, a square put together and the page's buildings described, all by the shared builder); step 5 next; step 6, rebuilding the hosted lines, goes line by line, with Paris keeping its slate and zinc; a rebuilt square may pass its old size where the growth is the canopy map (the coordinator, 18 December). Step 6 begun on 18 December with Piccadilly to the Airport, its squares rebuilt whole by the builder. Also from the audit: traffic keeps left in left-hand countries, and a governor steps the resolution down on a phone that can't keep up. *Suggested* (found by architecture, 15 December): a tablet tier in CI's perf checks, which measure only a low phone and a high desktop. Approved 13 December. Moved into Now on 13 December: splitting the shared start-up file and checking data by schema first cuts the clashes every other card pays for, and workers and late loading make the phone faster.
- **Steps**:
  1. **Split `src/main.ts`** (1,305 lines and 88 imports, edited by every stream) into a small start-up file plus feature modules. Owner: architecture.
  2. **JSON schemas** (ajv) for the network, packs, ratings and the iconic list, checked by the rules. Owner: architecture, with pipeline for the rules runner.
  3. **Background workers** for decoding tiles and building meshes (there are none today). Owner: architecture, agreeing the boundaries with junctions, world-on-device and streaming.
  4. **Heavy view parts loaded late**: the coverage map, recorded sound, Europe's corridors. Owner: architecture, with streaming.
  5. **The renderer in system folders** (18,400 lines in 48 loose files), each system with one interface (start, update, tidy up, budget) and its boundaries checked with madge. Owner: architecture, moving files only with each owner's agreement.
  6. **Big data out of the code bundles and, from now on, out of git** (149 MB in `src/data`, JS chunks of about 2.2 MB): fetched, content-hashed assets, generated where they can be. Owner: pipeline and the raw store. The built bundle goes in GitHub release assets (owner, 13 December), built after steps 1 to 3.
  7. **One world builder and one set of look rules** for hosted, device-built and device-drawn squares, with a check for stale squares (in the Hope Valley proof, 6 of 8 golden views had drifted). Owner: world-on-device.
- **Order**: 1 and 2, then 3 and 4, then 5; 6 and 7 alongside.
- **Kept**: nothing players see changes, and no dependency is added (ajv and madge are approved tools).
- **Tools**: ajv, madge, the bundle size watch.
- **Done when**: `src/main.ts` is a small start-up file; the schemas run in the rules; tiles decode in a worker; the first load is smaller by the bundle watch; the renderer's systems pass madge's boundary check; and the world's squares come from one builder, with the stale-square check in CI.

### R13. The world built on the device (brought forward from the large ideas)

- **Why**: every line anywhere drawn on the phone from open data, as well as a built line, with no hosting limit: the change that lets the network's detail follow its reach. Brought forward on the owner's word of 7 December ("you can bring the large ideas or any ideas earlier if it's going to change the game").
- **Owner**: world-on-device (with junctions for terrain).
- **Placement**: moved from Next to Now on 13 December on the owner's word ("move the world on the device into Now").
- **Status**: in progress. The decision record is proposed (`docs/decisions/ADR-2026-12-06-world-on-device.md`). Stage A (tier 0's streaming) is done; stage B is approved (question 31): Mapterhorn terrain on players' devices and in the build tools once its terms are read, with credit, PMTiles for bulk and the current source as fallback.
- **13 December**: Overture read on the device round every skeleton line (walls, hedges, gates, mapped trees and car parks for the squares the line crosses, and Overture's buildings where the open map has fewer than 30), built but held off by default until Dawlish settles within its time (1.29 to 1.34 against 1.25 allowed). A built line's gaps are drawn on the device by the tier-0 rules, on by default (the city over Métro 6's tunnel at Kléber). The Hope Valley's squares from the device don't pay (81% of the hosted bytes), so built lines keep hosting theirs.
- **Done so far** (7 December): stage B, Mapterhorn heights for tier 0 (twice the resolution for the same bytes, AWS as fallback; the far heights out to 10 km, which fixed Loch Eil's cut-off hills); the heights' source as data; stage C's reader (`src/render/device/fine.ts`, a built line's 2 m terrain made on the device); tier-0 stations from skeleton-europe's platforms import (29,510 stations with mapped outlines, buildings, canopies and sheds). The owner allows Mapterhorn in junctions' and cities' build tools, and the PMTiles tool in `tools/`.
- **Stages C and D proved** (7 December, evening): a line set's fine terrain made on the device behind `fineSource: 'device'` in its tiles.json, falling back to the hosted tile where the heights' source has no survey that fine. London to Paris, Glasgow to Fort William and Paddington to Bristol now take theirs from the device, each with golden views before and after in `docs/proofs/` (all but the same); Hazel Grove to Sheffield and Exeter to Plymouth stay on hosted tiles as reference lines. Built lines have a storage budget too: 120 KB of tiles a km for a new line set, checked before upload.
- **Stage D done for the proof lines** (7 December, evening, on the owner's word): their hosted fine terrain removed where the device makes it (`tools/line/retire-fine.mjs`): London to Paris 55.9 MB, Paddington to Bristol 10.3 MB, Glasgow to Fort William 4.8 MB (Arrochar to Corrour kept hosted, where the source has no survey that fine). 71 MB freed of the 1 GB.
- **Stage E begun** (8 December): the detail pack of Overture buildings (`tools/line/detail-pack.mjs`; the Hope Valley's 43,505 buildings at about 18 KB a km, inside the 25 KB target); a built line's squares drawn on the device from OpenFreeMap and the pack, as a local proof not yet wired in; trees and walls packed for the device; GHSL's built-up land sizing tier-0 towns (Croatia, Ireland, Greece, Portugal, Switzerland so far).
- **Overture at run time** (the owner, 13 December): devices may read Overture's buildings and base archives at run time, with credit.
- **Next**: wire the device-drawn squares behind a flag on the Hope Valley with its golden views; the rest of the built lines onto device terrain by the same proof.
- **Then**: stage E, the detail pack per line; the world from OpenFreeMap or Overture; one world archive.
- **Tools**: gltfpack, KTX2/Basis, the bundle size watch, Overture Maps, Planetiler, Copernicus GLO-30, GHSL.
- **Done when**: a line's golden views from the device match its built tiles, it settles as fast and it fetches no more bytes, and its hosted tiles are retired.

### R27. Walk the train

- **Why**: the owner, 18 December 2026 (relayed), choosing it from the coordinator's proposals: most of a journey is spent inside the train, yet the passenger sits in one seat throughout. Stand up, walk the moving train through its vestibules and gangways, and sit anywhere free; the side, and the view, change with it (`docs/decisions/ADR-2026-12-18-walk-the-train.md`).
- **Owner**: cities, end to end (the coordinator, 19 December): the interiors, the families' data, the place in the train as state, the save and the controls, starting now its current trains (the 385 and the 350) are done; area-review for golden views inside and the sleepers' checks.
- **Status**: agreed 18 December; begun 19 and 20 December: walks through the gangways, a cab-door window in every model, only the near cars' insides drawn, and a sleeper's corridor walked down its middle and through the rooms' doors (slice 4 begun). In Now from 20 December as the feature lane's card (cities). After its slice 3, Go to what you saw (R14) takes this place as the feature lane's card, built by cities, and R27's slices 4 and 5 follow (agreed with the coordinator, 20 December).
- **Rules**: what a train has inside (classes, café, gangways, berths) lives with the unit family in the units registry, never in code, each from-memory part with a `note`; the passenger's car, distance along it and seated or standing are journey state, so `SAVE_VERSION` rises; movement by tap (a spot in the aisle, or a car on the formation strip); any free seat, first class included.
- **Slices**:
  1. **Your own car.** Stand, walk the aisle and the vestibule, sit in any free seat. Done when, on Stockport to Piccadilly, the passenger moves from an aisle seat on the left to a window on the right and sees the viaduct from there, in a seeded check, on a phone.
  2. **Through the train.** Gangways, the formation strip, the cab door's window and the rear window. Done when, on a Pendolino, the passenger walks from coach F to the rear window, and on two coupled 195s can't cross between units.
  3. **Places on board.** The café, first class, the quiet coach and the trolley, from the families' data. Done when the Pendolino's shop, an ICE's Bordbistro and a TGV's bar stand in the right cars in golden views.
  4. **The night train.** The sleeper's corridor, the berth and the lounge or club car. Done when, on the Caledonian, the passenger walks from the berth to the club car and back and wakes to the Highlands from the corridor; it counts towards the sleepers' iconic checks (R26).
  5. **Every train, by rule.** Layouts for every unit family: double-deckers' stairs, metros' open gangways and trams' low floors. Done when a check walks the length of one train of each family.
- **Budgets**: the passenger's car and one either side drawn in detail, every interior part instanced (one draw per kind of part per car), the rest as lit windows; nothing allocated in the loop while walking; no extra map data; the phone's frame budget holds with a full 11-car Pendolino.
- **Links**: docs/IDEAS.md (Walk the train; Walk through the train), R14, R24 step 5, R26.

## Next

In order of value. R20 counts with R14, and R16, R18 and R19 with R10, as one item each. R26, R10, R14, R6, R4: room for one. Walk the train (R27) moved into Now on 20 December as the feature lane's card.

### R26. Night trains across Europe

- **Why**: the owner, 15 December 2026 (relayed), choosing from the coordinator's big ideas: "night trains". Earlier, on night routes: "I want them to really shine if we do add any". Falling asleep in one country and waking in another is the journey only a train gives, and the world has to be worth looking at in the dark for it to work.
- **Owner**: the coordinator, with cities (the berth, in Blender), art-direction (the dark world), skeleton-europe (sleeper services and calls) and sound.
- **Status**: agreed 15 December. In part already: sleepers run once a night in the skeleton (1 December). Step 2 built by architecture (16 December): a pace worked out from the plan (`src/sim/pace.ts`, pure), fast in the dark, real time for each call's approach, platform and pull away (90 seconds before, 30 after), slowed to 8× past lit towns, real time at borders and from civil dawn, eased so it never steps, so the sleeper from Euston to Fort William takes about 84 real minutes of its 499; a chip shows the night's pace, a tap or the setting "Pass the night quickly" keeps real time; checked frame by frame on the sleeper to Fort William. The same rule can later pace long day journeys. Step 4 in progress with architecture on ÖBB's Nightjet, München to Roma, in five pieces: so far a skeleton line's borders placed by rule, a welcome into Austria, Switzerland and Italy, each stop abroad said in its country's language too, and the morning call in the train's language, then the language of the country it wakes in (16 December). Real time is held over the morning call, and the Nightjet is checked in the page over the border and through its morning. Step 6 begun (16 December): the Caledonian Sleeper and the Nightjet to Roma are on the iconic list, each loaded at its evening clock, and they wait for their rating before they show; Paris–Venezia Night runs by the Simplon; every sleeper is timed to arrive after daybreak; When offers the Night train wherever a sleeper serves the journey; the Caledonian Sleeper has its own coaches and locomotives, not a stopping unit's. Step 3 under way (art-direction, 19 and 20 December): lit windows, street lamps and lit stations show along both sleepers, the windows thinning through the small hours, far towns as points and patches of light, and the town glow on the horizon from NASA Black Marble; four golden views each for the open line, a town passed, a night call and the dawn. On 20 December the stars came back, washed out over towns; the moon rises, handing the key light to the sun without a step (a golden view from the berth); fog closes in on far lit windows and hides lamps' halos. The lights check's first look: 9 of 13 night views the same, with a doubt on how far fog reaches; the 16× whole-night rides of both sleepers are running for the full check. Next: name boards at night calls. Rated by area-review (round 43, 17 December): the Nightjet to Roma 4, the Caledonian Sleeper 3.5 (re-rated 4 the same day: its Glasgow Queen Street call is real, pick-up only northbound and set-down only southbound), Paris–Venezia Night 3.5, none iconic yet. Round 44 (17 December): the Caledonian Sleeper 4.5 and the Nightjet 4.5, Paris–Venezia 4, still none iconic: the Caledonian's hero sight is the Spean Viaduct, now named with a golden view of the sleeper's morning; the Nightjet and Paris–Venezia have no hero yet, since the skeleton lacks structures south of Firenze and the Ponte della Libertà (skeleton-europe, by rule: relations' gaps now followed through the railway, their bridges and tunnels named in every language); the lights check waits for the dark world (step 3). Step 1 begun: cities' first Mk5 berth model, on trial behind `?model=1`. Rounds 46 and 47 (17 December): Paris–Venezia now crosses open water into Venice and has its hero, the lagoon viaduct, with a golden view of the sleeper's morning (still 4); its first two lines rated by day on 19 December, Genève–Milano 4 and Gare de Lyon–Lausanne 3.5 (trees floating over the ground cut at the Jura's tunnel mouths, and the Jura drawn as grass where it's mostly forest), so every check is met apart from the lights and that line; the Nightjet's hero is now Galleria La Fornace (18 December), once its mouth was given a headwall, pictured from alongside as the train goes in, and reading right since round 52 (19 December); the Caledonian's Spean Viaduct sits about 165 m past the real bridge from drift on long skeleton legs, so its picture waits on that fix. Every iconic journey now has a page (artwork), the sleepers' telling their night, kept unlisted until their lines are rated; their pictures are now taken from the canvas, so the heavier lines get theirs too. Being fixed before re-rating: the skeleton's platforms at München, Paris Gare de Lyon and Venezia, the start screen showing the quickest plan rather than the chosen sleeper and the sleepers' cards worded to hold in every season (both fixed, 17 December), and trains announced by operator, brand or line, never a timetable code (fixed). Its name, Paris–Venezia Night, stands (question 42, 18 December). Step 5 built by skeleton-europe (16 December): a call can be pick-up only or set-down only, the planner keeps to it, the boards and the train say so in the train's language, and the crowd follows (nobody off at the one, nobody on at the other).
- **Steps**:
  1. **The berth**: a first-person sleeper cabin and its window, on either side of the line, with a real carriage type per operator (the Caledonian Sleeper's, a Nightjet's). Cities' Blender work, first in its rotation when it starts.
  2. **The night condensed**: the hours between the last lit town and dawn pass quickly; the train slows to real time for lit stations, the border and the dawn. Seeded, and the view never skipped. The same pacing rule can later serve any long journey.
  3. **The dark world**: lit windows, street lamps, stations lit at night, and stars where the sky is dark (art-direction has lit windows and street lamps next under R24, step 9). The town glow on the horizon from NASA Black Marble, already approved in the Tools table for how lit each town is at night.
  4. **Waking somewhere new**: the dawn over a different country, the announcements in its language, and the arrival at its time in the service pattern (the logbook's "a sleeper's 07:30 arrival", R14).
  5. **Calls as sleepers make them**: pick-up-only and set-down-only stops for sleepers and international trains, as service-pattern data (until now *suggested* under R6).
  6. **The first journeys**, from what's built or close: the Caledonian Sleeper (Euston to Fort William and Inverness), a Nightjet, then the grand sleeper (Paris to Venice by the Simplon, under a name of its own, from R21's ideas). Each passes the iconic rating before it shows in Iconic.
- **Not used**: real published timetables (GTFS). Service patterns stay data, made up but realistic, as now.
- **Done when**: a player can board the Caledonian Sleeper at Euston, see the lit towns and the dark Highlands from the berth with the night passing quickly, and wake to the dawn and the right announcements before Fort William, on a phone.
- **Links**: docs/IDEAS.md (Sleeper trains, The grand sleeper, Night lights), R14, R21, R24.

### R10. The first shareable release (sharing the link; no set date)

- **Why**: the owner, 7 December 2026: "No set date for the release yet so just keep working. I'll do the domain later." A release for players needs no licence; only opening contributions does (the coordinator's reading), so this card is about sharing the link, and contributions are their own step.
- **Owner**: the coordinator, with the pages stream (artwork), online, and data-cache (checks, CI and landing).
- **Status**: in progress through its parts. In the Checks since 8 December: axe on every panel (failing on a new serious issue), the first load weighed against the last green run and a ceiling, and weekly dependency updates landing as the project's own commits.
- **Parts**:
  - **R16 Reports in the game** and **R18 Start near me** (below), the owner's asks for the release.
  - **R19 A page for every journey and station** (the pages stream).
  - **A supporter slot**: the owner allowed "maybe a buy me a Kofi button or PayPal links or something for now"; the pages stream builds only an empty slot and the owner supplies the address (the one exception to the funding hold). Built 7 December: a Support the game link in the settings and credits that shows once the owner gives the address (question 38).
  - **The name**: "I think we'll call it window seat unless you have another idea for what could work, especially when somebody is searching for a route on Google or something." Kept, and always paired with what it is in titles (for example "Window Seat: ride any train journey"), so a search for a route finds it.
  - **A second trailer**, made by the tools.
  - **The domain**: later, the owner's.
- **Then, separately: opening contributions**, blocked on a licence (question 28): Idea and Bug forms, a CONTRIBUTING page, CI on pull requests from forks.
- **Tools**: Lighthouse, axe, the bundle size watch, Dependabot, LanguageTool, html-validate, linkinator.
- **Done when**: the link can be shared: reports, start near me and the pages are in, the supporter slot is ready for the owner's address, and the full Check and golden views are green on `main`.
- *Suggested*: Pages waits for the Check run on `main`.

### R16. Reports in the game (part of R10)

- **Why**: the owner, 7 December 2026: "A way to tell us what's wrong. this should be part of the game, all integrated without having to leave the page, and a session can work on it. maybe a table in the dB or something."
- **Owner**: online (`stream/online`).
- **Status**: built in the main, 7 December: Report a problem, a panel in the game sending the place, the moment and a note (with a picture) to a capped table; `node tools/reports.mjs` to read them; `prune` for fixed and declined reports after 30 days.
- **Next**: reports sorted to their owning streams by the repository map, and a reports section in the digest.
- **Then**: map faults pointed back to OpenStreetMap (Fix it at the source).
- **Kept**: fixed or declined reports are cleared after 30 days; the signing secret isn't rotated unless it turns up somewhere (the coordinator on the owner's say-so, 7 December).
- **Done when**: a report made in the game appears in the table with its place and moment, and a session can open that exact moment from it.

### R18. Start near me (part of R10)

- **Why**: the owner, 7 December 2026: "if people open the game it picks the nearest train station from them if they allow their location, and then a trip to the next nearest city."
- **Owner**: the pages stream (artwork), with skeleton-europe (the planner) and slice-polish (the start).
- **Status**: not started.
- **Next**: with the player's permission, the nearest station from the device's location, and a journey from there to the nearest city, offered on the start screen; the location used on the device only, never sent or stored.
- **Tools**: GeoNames cities15000.
- **Done when**: allowing location in a test browser at a known place picks its nearest station and a sensible city trip, and declining leaves the start as it is.

### R19. A page for every journey and station (part of R10)

- **Why**: so a search for a route or a station finds the game; pages readable by AI assistants too (the owner, 7 December).
- **Owner**: the pages stream (artwork).
- **Status**: in progress. Built 7 December: `tools/pages/` in the build, 956 journey pages (418 above the quality bar) and 315 station pages, in English, German and French (the German and French strings unreviewed by a speaker), sitemap, robots.txt, llms.txt, facts.json, the `pages` check group, and a picture from the ride for each listed journey and its link preview.
- **Built 8 December**: absolute canonical links; schema.org structured data; every page's HTML validated and every link followed in the check; a Lighthouse score on a sample; pictures as AVIF and WebP at two sizes, the iconic journeys pictured first at their hero sight; Wikidata's years, heights and local names on the sights; journey pages listed only where every line passes its rating, once there are ratings; a LanguageTool check for the drafted languages.
- **Ratings begun** (12 December): area-review has rated 20 lines in `src/data/ratings.json`, 19 passing, so their journey pages can be listed; an iconic journey shows only once it has cleared its own rating, so the picker's Iconic tab and the Daily card stay empty until one does.
- **The first iconic journeys pass** (13 December): Over Stockport Viaduct, the Albula line and London to Paris rate 4.5/5 with the extra checks, now that their pages carry the ride pictures, so they show in Iconic and can be the Daily journey. Of the others, six are at 3.5 and the rest lower, each with what it lacks in `src/data/ratings.json`.
- **Next**: the 3.5s brought up (Settle–Carlisle, the Hope Valley, Béziers, Fürth, Métro 6, the Bernina); the rest of the built lines rated; then the page budget and the earned pages below.
- **Listed only when rated** (the owner, 8 December: "the review for the route can also work the page review for showing up on Google"): one review serves both. Area-review rates lines (`src/data/ratings.json`). A journey page is listed in the sitemap only when it clears the content bar and every line rates 3/5 or better; otherwise it's `noindex`. Iconic journeys need more (4/5 a line, 4.5/5 for the journey, with extra checks: see the Owner's decisions). Ratings go in this order: iconic lines, then built lines by page count, then skeleton lines by country. Listed pages fall at first, which is accepted.
- **How it scales to the world** (*suggested* by ideas, 8 December; the owner: "I do want every page to actually be useful and grow to cover as much of the world as possible"). A page for every pair of stations would be about a billion pages, so pages are earned, not enumerated:
  1. **Every station and every line gets a page**, made by the build from data the moment a country joins (`tools/country.mjs`). A line page covers every trip along it: stations in order, sights and the side to sit, the profile, tunnels and viaducts.
  2. **A journey page only when it says something no station or line page says**: a change, a border, sights from more than one line, or a trip between two big places (a gravity rule: both populations over the distance). Long trips are chains of leg pages.
  3. **Every other pair is drawn live** by one page in the browser (`/ride/?from=…&to=…`, the planner and the same strip). It's `noindex` and points to the nearest real page, so every pair works without being stored.
  4. **Useful by test, not by hope**: each page's facts are counted (sights, features, calls, a picture, the borders), and a page whose content mostly repeats another's folds into it as a canonical link. Only pages over the content bar and the line ratings (3/5) are listed; the rest stay reachable but hidden from search.
  5. **A page budget filled by value**: like lines by value per MB, pages are generated in order of value per KB (the ends' populations, the rating, the content count) until the budget is met. The budget is measured against the published site's size (the digest shows it), with pictures cached and shared, so coverage grows in the best order and never past what the host takes.
  6. **Languages follow the place**: English, plus the language of the country the page is about, only for listed pages.
- **Tools**: Lighthouse, sharp (the ride pictures), LanguageTool, Wikidata, axe, html-validate, linkinator, schema-dts.
- **Done when**: every station and the iconic journeys have a page that opens the game at that journey.

### R14. A journey that goes on (brought forward)

- **Why**: today every journey ends at the arrival screen. This makes the game a life of travel instead: you stay where you arrive, see something from the window and go there, or take the next train out wherever it goes. It turns a set of rides into a world to roam, from parts the game already has (the planner, walk legs, "What's that?" labels, the save on the device).
- **Owner**: a new stream, onward, from 18 December: it owns go to what you saw end to end (the tap, the cards, the arrival, What I've seen) and takes the onward card and the journal from slice-polish, starting when the night trains (R26) reach iconic. Skeleton-europe builds `planTo` and the descriptions files; world-on-device the footways and the squares round a destination; area-review golden views at four doors and its verdict before players see it.
- **Status**: in progress. Built 7 December: you stay on the platform when you arrive, with the next trains from there to ride on.
- **Next**: **a traveller who stays where they arrive** (large idea 4): the next journey starts where the last ended, from a home station kept on the device, a free pick one tap away.
- **Go to what you saw** (planned 18 December, `docs/decisions/ADR-2026-12-18-go-to-what-you-saw.md`), in four slices:
  1. **What's that?** The tap and the card on built lines, with the faint-names setting. Done when, on Stockport to Piccadilly, tapping the viaduct, the Hat Works, the Town Hall and Beetham Tower each gives the right card, in a seeded `sights` check.
  2. **Go there.** `planTo`, getting off where it's nearest, the walk on footways and the arrival. Done when, on a phone, you ride Stockport to Piccadilly, tap Beetham Tower, are taken there, stand within 30 m of its door facing it, then take a train on.
  3. **Everywhere.** Sights from the map's points of interest on every line, and the descriptions files. Done when 200 sights drawn by seed across the network each plan a trip or say why not, in a test, and taps on the three sleepers find sights.
  4. **What I've seen.** The journal's page; visiting stamps it as the logbook's first page (R20), with no counts or totals. Done when a sight tapped one day is reached from the journal the next, with nothing sent from the device.
  - **Begun** (19 December, skeleton-europe): `planTo`, the best station within an hour's walk of a sight; the sights' one-line descriptions fetched from Wikidata, a file per country.
  - **Budgets**: nothing per frame; the pick only on a tap, under 2 ms on a mid-range phone, the card within 100 ms; the walk's footways built in a worker for the squares it crosses; the descriptions files capped at 20 MB for Europe.
- **Then**: **next train out** (whatever leaves next); then **the logbook** (R20, part of this card).
- **Tools**: fast-check (journeys that chain), Natural Earth.
- **Done when**: you can ride Stockport to Piccadilly, step off, tap Beetham Tower from the platform or the window, be taken to it, and carry on from there, with everything kept on the device.
- **Links**: `docs/IDEAS.md`, Features, thought through (1. Go to what you saw); More ways to explore; Large ideas.

### R20. The logbook (part of R14, after its slice 2)

- **Why**: the owner, 8 December 2026 (relayed), asked for "a feature idea around pervasive incentives", agreed the coordinator's proposal ("yeah add it to ideas"), and added: "you should be able to flip through it like a passport or stamp book." Every journey writes itself into a travel logbook on the device. It's a pull to keep travelling with no pressure: nothing is a target, and nothing is lost by not playing.
- **Owner**: slice-polish for the book's interface, with the pages stream (artwork) for the page shell and stamps from the culture packs; skeleton-europe for what the sim records.
- **Status**: not started; agreed 8 December.
- **Next**: the book itself, flipped page by page like a passport or stamp book, with a page turn on swipe, pages by country or by trip, phone first. Its first stamps:
  - each station called at stamped in its country's style from the culture packs, set slightly askew (faint for passing through, full for stopping)
  - borders, with the clock change ("Entered France 09:42", from `src/sim/facts.ts`).
- **Then**:
  - your own map, inking every line ridden
  - sights (viaducts, tunnels, coasts, landmarks), ticked only if you looked out of the right side
  - moments the seeded sim produced (dawn over the Channel, first snow on the Albula, a sleeper's 07:30 arrival)
  - the onward card (R14) marking next trains on lines not yet ridden with a small blank ink line, and the map showing unridden branches beside known ones
  - "ridden by you" on the station and journey pages, read from the device only
  - a logbook page shared through the existing share link
  - friends in a party (R17) comparing logbooks, later.
- **Kept**: no streaks, levels, percentages, badges or counts; nothing is ever lost or locked; no money, no score. Saves stay on the device, and `SAVE_VERSION` is raised when it's added.
- **Tools**: Wikidata (station names), axe, Natural Earth, svgo, flag-icons.
- **Done when**: after riding Stockport to Paris, the book opens on the phone and flips through a page of British and a page of French station stamps, with the border and its time, all from the device.
- **Links**: `docs/IDEAS.md`, The logbook; Features, thought through (7. The travel journal); Journal, not score.

### R6. Europe, each country as its own

- **Why**: 29 countries ride, but many look like Britain.
- **Owner**: skeleton-europe; artwork for style packs.
- **Status**: in progress. Every country's trains are in its national colours (6 December). Filling the map by rule is planned and in build (the owner, 7 December: "a quicker way to fill the map"): `node tools/country.mjs <cc>` takes a country from its extract to skeleton data with a pass-or-fail quality report, and a countries workflow runs one job a country and lands the passing ones.
- **Landed** (7 and 8 December): Ukraine, Montenegro, North Macedonia, Albania, Japan, South Korea and Taiwan, each with a journey across each border in its report; names in scripts without letters matched to their stations. Bosnia and Herzegovina, Moldova and Turkey wait, as left by the coordinator (no hand-made routes): OpenStreetMap's routes there leave the networks in parts that don't join.
- **Landed 8 December**: the USA, Canada and Australia, with boundaries an extract can't close fetched whole; each region's own clock; the planner widened to 72 and 144 hours for journeys over several days (Los Angeles to Grand Central, 74 hours). Waiting, as left: India (only 36 per cent of stations called at, under the 40 mark), New Zealand (no reachable extract), and the Long Island Rail Road's branches out of order in OSM.
- **Next**: the station index split by country before the index grows further; then the countries left as OSM improves (Russia and Belarus left out). About 55 MB of data; the station index split by country first, since the index loaded before a journey would pass 1.2 MB gzipped.
- **Then**:
  - style packs for countries on the neutral base (Greece's flat roofs, Ireland's pebble-dash, Scandinavia's timber)
  - each unit family drawn as itself (TGV Duplex, TER 2N, DB Dosto, KISS, VIRM), metre-gauge track, the RhB's own trains; in Blender if its trial wins (the Owner's decisions, 8 December)
  - beyond Europe.
- **Tools**: Blender (each unit family, if its trial wins), gltfpack, KTX2/Basis, Wikidata (names in every language), Piper (announcements, trial), GHSL.
- **Done when**: every skeleton country has its own trains and towns in the golden views of one journey there.
- *Suggested*: pick-up-only and set-down-only calls for sleepers and international trains. Found: Finland, Slovenia, Bulgaria and Lithuania have few route relations in OSM.
- **Data by country** (each licence to confirm): Wales and Scotland's LIDAR or OS Terrain 50; France's IGN RGE ALTI and LIDAR HD; each German Land's DGM1 and LoD2; the Netherlands' AHN and 3D BAG; Belgium's LIDAR; Denmark's model; Spain's PNOA; Poland's GUGiK; swisstopo; Austria's Länder; Norway's Kartverket; Italy regional; Copernicus GLO-30 elsewhere.

### R4. A soundscape you'd leave on

- **Why**: the owner, 7 December 2026: "improve the soundscape, it's currently just kind of annoying to have on."
- **Owner**: sound (`stream/sound`, since 7 December; `src/render/soundscape/`).
- **Placement**: moved from Now to Next on 13 December: the main complaint is fixed (Calm, Speaker, recorded beds by default, which the owner liked); what's left is the speech trial and birds.
- **Status**: in progress, 7 December. Built: Calm as the default (10 to 16 dB quieter, what grated cut back), Speaker or Headphones (Speaker drops the lows on phones), the annoyance budget in the sound check, ears that adapt (a steady layer eases about 3 dB over three minutes), Full's station murmur no longer like static, and the listening page (`node tools/listen.mjs`). Waiting on the owner's ear (question 40).
- **Built 8 December**: recorded beds behind Settings, Sound, Recorded sound (off while tried): a carriage, rain on a roof and a station's hall from CC0 recordings, 434 KB, fetched only when on, each levelled to -20 LUFS and held there by the check.
- **Recorded by default** (12 December): the owner heard the recorded beds and liked them, so they play by default (a player who turned them off keeps it off).
- **Next**: the Piper trial for announcements, then birds by place and season from GBIF.
- **Then**: a simple mix in the settings (Train, Station, Weather, People, Announcements) once Calm and Full sound right.
- **Tools**: ffmpeg loudness levelling, CC0 recordings from Freesound, Piper (trial), GBIF.
- **Done when**: the owner is happy to leave it on for a whole journey, and the audio check holds the annoyance budget on a phone speaker and on headphones.
- **Links**: `docs/IDEAS.md`, A soundscape you'd leave on.

## Later

Roughly in order; R3, R1 and R22 are first in line for Next.

### R3. The Daily journey, checked the day before

- **Why**: the Daily journey is where most players meet; it should be right when they ride it.
- **Owner**: data-cache (the pipeline), after its five pipeline jobs.
- **Placement**: moved from Next to Later on 18 December to make room for R27 (the coordinator), first in line to come back. Before that, moved from Now to Next on 13 December. The first three iconic journeys passed the same day, so the Daily journey has three to choose from and this can start.
- **Status**: not started.
- **Next**: pick tomorrow's journey a day ahead, build and fetch its lines, and review its golden view and strip.
- **Tools**: fast-check (planning the day's journey).
- **Done when**: each day's journey has a passing golden view from the day before, and past Daily journeys are listed on the page and in the journal.
- *Suggested*: the Daily journey chosen by the calendar and timed for the golden hour (`docs/IDEAS.md`).

### R1. The default journey, perfect both ways

- **Why**: Stockport ⇄ Piccadilly is the journey everyone sees first; it should be right every time, in every weather, both ways.
- **Owner**: slice-polish (with junctions for terrain).
- **Placement**: moved from Now to Later on 13 December on the owner's word: "default journey can be done later".
- **Status**: in progress. Stockport's ride and London to Paris recorded end to end on the phone, and a terminus lit under its own roof rather than darkened as a tunnel (8 December).
- **Next**: Piccadilly's platforms 13 and 14. The walk from the concourse drops about 6 m onto grass and the walkway hangs over a platform; it's waiting on junctions' rebuilt terrain for the rail level there.
- **Then**:
  - the walk in at Piccadilly from its entrance on the right level, with the boards and panels in place
  - Longsight's depot shed (piers and courses at far detail since 7 December; to confirm in its golden view)
  - Heaton Chapel's walk passing through a column; Levenshulme's steps (OSM tags them indoor)
  - 7 of 439 calls on the network still more than 4 m off their platform (`tools/line/stopping.mjs`)
  - Piccadilly from photographs (the shed's spans, the undercroft, Mayfield), its 13 and 14 stairs at their real length, Stockport's booking hall inside, the real Northern stock inside and out.
- **Tools**: Blender (the Northern unit trial), gltfpack, KTX2/Basis, Panoramax for reference.
- **Done when**: the slice's golden views (stk-concourse, rev-picc-platform, stk-longsight-ahead and the rest) show nothing wrong in clear, rain, fog and night, both directions, and the slice check passes.
- *Suggested*: walk levels taken from the target platform's rail where two lines at a station sit at different heights.

### R22. The journey by country

- **Why**: the owner, 8 December 2026 (relayed): "maybe when you cross borders, you should see a visual breakdown of stations within countries, border control and method of travel".
- **Owner**: skeleton-europe for the border data and facts; slice-polish for the strip's interface; the pages stream (artwork) for the journey pages.
- **Status**: not started; agreed 8 December. In Later, beside R14 and R20, first in line after them.
- **What it is**: for a journey that crosses borders, a clear breakdown on the trip panel before you go, and again as you cross:
  - **countries**: a strip of the journey split by country, each part in its country's colours with its name, its stations and calls ("France: 4 stations, Lille Europe, Calais-Fréthun…")
  - **at each border**: where it is (a station, a tunnel, a bridge or open line) and the control there. That's none inside Schengen; juxtaposed controls before boarding (St Pancras for France, Gare du Nord for the UK); checks on board (Croatia, Ukraine, Moldova); or a stop at the station, with the typical wait. It also shows the clock change and the switch in announcement language.
  - **how you travel**: each leg's kind (train, high-speed, sleeper, tram, ferry, a coach where it must) and its operator.
- **On the journey pages** (R19): the owner, 8 December: "and then for pages it would show multiple for each leg of the journey". A journey with changes shows the breakdown once per leg: each leg's strip of countries and stations, its border and control, its kind of travel and operator, and the change between legs (the station, the time to change, the platform walk where known). Each leg links to its own journey page where one exists, so a long trip's page is a chain of leg pages, which helps search too.
- **As data, by rule**: each crossing has a control in the network data (`control`: none, juxtaposed, onboard or station, with a `note` and a source). Schengen and customs-union membership are kept per country. Everything is computed from the plan (`src/sim/facts.ts` already knows the crossings and clock changes), with nothing written per journey.
- **Ties in**: the logbook's border stamps (R20) and the onward card (R14). A passport check could be a real moment on board in the seeded sim: an officer walking the carriage, drawn with `rand(g)`, never a random story card.
- **Tools**: Wikidata (countries, Schengen membership), Piper (the announcement language switching, trial), fast-check (clock changes and crossings), Natural Earth, flag-icons.
- **Done when**: Stockport to Paris shows its strip of two countries before departure, the juxtaposed control at St Pancras, the Channel Tunnel as the border, the clock change and the French announcements, all from data; and a journey from Zagreb to Belgrade shows the check on board.
- **Links**: `docs/IDEAS.md`, The journey by country.

### R8. A world that feels alive

- **Why**: everywhere the train passes should feel lived in, by rule from the data, the time and the weather, within the budgets (the owner: it mustn't hurt performance).
- **Owner**: trams (crowds' movement and traffic), artwork, art-direction, canopy; the culture packs need an owner for sound and buildings.
- **Placement**: moved from Next to Later on 13 December: light that moves, weather you can see and life in the scene are now steps of R24; what stays here is the busy world, faces you know and match day.
- **Status**: in progress (the culture packs' first slice, posters, graffiti, road traffic, colour and stone are in; 8 December: vineyards and orchards in rows, tree species from Britain's and Germany's forest inventories, autumn-sown cereal in thin rows, and the road's lights held red while the passenger's tram waits).
- **Next**: **One busy world** (`docs/IDEAS.md`, Features, thought through): one curve of how busy a place is, by date and hour, read by the crowd, road traffic, lit windows and the soundscape, with bank holidays and school terms.
- **Then**:
  - **Faces you know**: the standing cast and regulars in ordinary journeys (questions 26 and 27: one or two lines a journey, remembered on the device)
  - **The line's own weather**: valley fog, leaves on the line from the real tree density, heather in bloom
  - **Match day**
  - the culture packs' sound hooks and building styles; local packs for Béziers, Ardwick, Oxford Road and Kent
  - metro and tram stations by network
  - rare moments, starting with five (a school trip, a hen party, the roaming café, the carriage crossword, a steam special)
  - data that shapes the culture: a pack-drafting tool from Wikidata, OSM's tags, the census, holidays and MusicBrainz.
- **Tools**: Wikidata (lore for every place), GHSL, NASA Black Marble, GBIF.
- **Done when**: each feature's first slice shows in the slice's golden views and holds the perf budgets.
- **Links**: `docs/IDEAS.md`: Features, thought through; The world alive; Rare moments; Data that shapes the culture; Reusing the data we already have.

### R5. The seams between regions

- **Why**: a built line should show its detail on a journey that starts in another region; today a long journey is drawn in one frame.
- **Owner**: skeleton-europe with junctions.
- **Placement**: moved from Next to Later on 13 December: it waits for one world builder (R25, step 7) and the world on the device (R13), which change how a seam is made.
- **Status**: in progress. A route that asks for frames measures each line in its own region's frame, and with `?frames=1` the page draws one frame at a time, freeing and loading the world at a seam's step (the walk from Euston to St Pancras on Stockport to Paris), 7 December.
- **Next**: seams in long tunnels (stage 4), then frames on by default.
- **Tools**: fast-check (frames and seams), proj4 (tests).
- **Done when**: Stockport to Paris shows the Channel line's built detail, and Manchester to Fürth shows Franconia's, with no visible jump.

### R17. A better multiplayer mode

- **Why**: the owner, 7 December 2026: "we also want a better multiplayer mode."
- **Owner**: online (`stream/online`).
- **Status**: proposal accepted, 7 December (option B, decided by the coordinator on the owner's say-so): riding with others returns friends-only, by link. Improvements 1 to 4 are built now, 5 later. It stays off for players until the owner has tried it.
- **Built** (7 December): the review of riding with others as it is; riding with others switched off for players behind one setting; where a player rides told every 50 s, not 10 (about a fifth of the calls); Ride with me (1), a link with no account and a platform that waits, built against a stand-in; the steps for moving to a project of the game's own written down.
- **Next**: See your friends (2), then Choose seats together (3) and Stay together to the end (4); the seated message rate down to the design's 20 a minute.
- **Tools**: the Supabase CLI local stack.
- **Done when**: the owner has tried guests by link and turns it on for players.

### R7. Lines built in detail, by value

- **Why**: detail where most people ride, within the 1 GB of hosted storage.
- **Owner**: cities.
- **Status**: in progress on cities' own list. Ranks 1 to 10 are built, Paddington to Bristol on 7 December (its fine terrain from the device), with train sheds by rule. Moved to Later on 7 December: once R13 lands, hosted detail is needed only where the open data falls short (the detail pack), so the ranking is to be re-weighed by what R13 can't draw.
- **Next**: Temple Meads' curved shed; the next batch scored inside the 120 KB a km budget.
- **Tools**: Panoramax for reference, gltfpack, OS OpenMap Local, PDAL.
- **Done when**: each line's golden views pass and its tiles are within the storage plan.
- **How the ranking works**: by value per megabyte (trains an hour calling at two or more stations, the people of the towns served, capped at a million each, a bonus for great routes), over the estimated size (about 0.1 MB a km, 0.06 to 0.07 in open country). Lines joining the built network come first within a near score. The owner's asks come first.

| Rank | Line | New km | Est. MB | Trains an hour | Towns served (M people) | Great route | Score |
| ---: | --- | ---: | ---: | ---: | ---: | :---: | ---: |
| 10 | GWML London Paddington to Bristol | 203 | 20 | 87 | 1.4 | | 2.8 |
| 11 | WCML Preston to Carlisle and Glasgow | 303 | 24 | 51 | 0.9 | | 2.3 |
| 12 | Birmingham to Bristol (by Cheltenham) | 143 | 13 | 21 | 1.6 | | 2.1 |
| 13 | Swindon to Cardiff (by the Severn Tunnel) | 116 | 12 | 32 | 0.7 | | 2.0 |
| 14 | ECML York to Newcastle and Edinburgh | 334 | 33 | 58 | 1.0 | | 1.8 |
| 15 | ECML London King's Cross to York | 321 | 32 | 78 | 1.6 | | 1.7 |
| 16 | Midland Main Line, St Pancras to Sheffield | 266 | 27 | 58 | 1.6 | | 1.7 |

Also here: Brussels-Midi off the Channel line at Lille, and Eurostar as a 16-car set announcing in English and French.

### R9. Story mode

- **Why**: the owner, 5 December 2026: "to the ideas add story mode. a set of stories based off of novels but on the trains and other forms of transport. murder mysteries, anything."
- **Owner**: unowned until Now (the coordinator starts a stream for it then). Moved to Later on 7 December to make room for the release in Next; stays there, unowned, until a session frees up (the coordinator on the owner's say-so, 7 December).
- **Status**: not started. Questions 12 to 15 and 24 to 27 are answered: family-friendly, written, no dialogue choices, one-offs first, portable by tags, structure plus clue and knowledge checks.
- **Next**: the story pack format and its validator.
- **Then**: a ten-minute original mystery on Stockport to Piccadilly as the pilot (the Story choice on the start screen, the cast in the crowd, beats by chainage, clues in the journal, endings); then the Caledonian Sleeper.
- **Tools**: ajv, Project Gutenberg.
- **Done when**: the pilot plays start to end, passes the validator, and its text playthrough runs in the tests.
- **Also**: choices on the move for both modes (get off and re-plan, change seat while riding, walk between carriages).
- **Links**: `docs/IDEAS.md`, Story mode; Choices on the move.

### R11. The large ideas (the owner likes all nine)

Each gets a decision record before it's built (`docs/IDEAS.md`, Large ideas). In order:

1. **One world archive and the world built on the device**: brought forward as R13.
2. **The planet's skeleton** in one run: begun as filling the map by rule (R6), a country a job.
3. **One world clock**: every train on UTC, seeded by the day.
4. **A traveller who stays where they arrive**: brought forward as part of R14.
5. **The world as it is today** (Open-Meteo).
6. **Fix it at the source and open packs.**
7. **The network through time.**
8. **A platform for other games and uses**, after story mode proves the mode boundary (`docs/IDEAS.md`, Making it a platform).

Licences to confirm at source before use: the terrain tiles, Open-Meteo, PMTiles' layout, OpenHistoricalMap (OpenFreeMap is allowed).

### R12. More ways to explore

Trails by rule (go to what you saw and next train out are part of R14); step out of the station; watch your train from the viewpoint; funiculars and cable cars; the travel journal (`docs/IDEAS.md`: More ways to explore; Beyond the station and the track; Features, thought through).

### R21. Themed journeys (parked until the owner calls it)

- **Why**: a real route at its most spectacular moment, from real weather, seasons, history or culture. The owner, 8 December 2026 (relayed):
  - "you can improve some of the existing iconic routes with these ideas and add the rest to ideas"
  - on night routes: "I want them to really shine if we do add any"
  - then: "update the roadmap with these ideas don't work on it now. I may also want to apply the themes to other lines in the future so everything should be reusable".
- **Status**: parked, 8 December. Nothing is being built; the streams started on it were stopped.
- **Owner when picked up** (suggested): art-direction (weather, sky, palette); slice-polish (stock, dressing); sound (beds). One of them owns the theme file format.
- **The shape, which makes them reusable**: a theme is data, not code. It's a file such as `src/data/themes/<id>.json` saying what the theme brings:
  - a weather preset or choice
  - sky effects (aurora, stars)
  - light and palette tokens
  - dressing items from a pack (neon signs, market stalls, lanterns, petals)
  - a livery or kind of stock (steam, neon)
  - a sound bed
  - a date or season window (Advent, sakura, monsoon)
  - where it applies: a list of lines or iconic journeys, or a rule (coastal track, high latitude, a dense city at night).

  Applying a theme to a new line means adding it to that list. Every effect underneath is built by rule (waves wherever track runs beside the sea, aurora by latitude, neon from OpenStreetMap's shops), so a theme works on any line, with hand-placed hero touches as named extras per line.
- **The bar**: few, one at a time, each finished to shine on a phone, with its golden views and area-review's iconic rating (every line 4/5, the journey 4.5/5 with the extra checks) before it ships, like every iconic journey.
- **Kept**: sound's budget may rise to 1.2 MB for these, loaded only when needed. The seeded sim is untouched (look only), colours are tokens, and announcements stay real.
- **Themes, each with its first line**:
  - **Storm on the sea wall**: Dawlish, with a Storm weather choice and waves by rule on coastal lines. Started before the stop, and kept for when it's picked up: art-direction's first stage reverted but kept on `stream/art-direction` (116a5d1b), with how to pick it up in `docs/streams/art-direction.md`; sound's sea rules landed switched off, with its parked list in `docs/streams/sound.md`.
  - **Northern lights**: an aurora by rule; Rannoch Moor, later Norway (the Ofoten line, Bergen to Oslo).
  - **Steam special**: Fort William to Mallaig and the Settle–Carlisle, where heritage steam really runs.
  - **Advent lights**: Nürnberg's Christkindlesmarkt by the real calendar.
  - **Neon nights**: curated night routes, dressed by hand on the real map: the Yamanote first, then Chongqing Line 2 through Liziba, the Osaka Loop, Hong Kong, Seoul and Taipei. Not a style for everywhere, and each is its own journey.
  - **Monsoon on the Konkan**: India's coast line in July, Dudhsagar Falls by the bridge.
  - **Cherry blossom week**: a Japanese line in sakura season, only in the real season.
  - **The grand sleeper**: Paris to Venice by the Simplon, under a name of its own.
  - **Steam days**: a line as it was (the Settle–Carlisle in the 1930s), from historic maps.
  - **Under the Milky Way**: Adelaide to Darwin under the real night sky.
- **Tools**: Blender (themed trains and hero dressing), the Yale Bright Star Catalogue (Under the Milky Way, Northern lights), CC0 recordings from Freesound (sound beds), Copernicus Marine waves, OpenHistoricalMap.
- **Done when** (each theme): its golden views and area review pass, and the owner agrees it shines on a phone.
- **Links**: `docs/IDEAS.md`, Themed journeys.

### Unordered, for later

- **Ferries**: Harwich to Hook of Holland, Hull to Rotterdam, Newcastle to Amsterdam, Dover to Calais or Dunkirk, Portsmouth to Caen, Le Havre or St Malo, Plymouth to Roscoff (the Mersey Ferry's leg exists).
- **Icons**: each place's icons in its pack, with one line of each to ride (`docs/IDEAS.md`, Icons).
- **Double-deck trains and great routes**: double-deck families as themselves; the Albula to Chur and over the Bernina; swissALTI3D; far mountains; the Glacier Express; the great routes of Switzerland, Austria and Italy, Norway, Scotland and England, France and Spain, and further; what mountains need (gradients, rack, spirals, galleries, snow).
- **More open data** (`docs/IDEAS.md`, More open data to use): station footfall and road counts, wildlife and night lights, land cover and colour samples, the EU's RINF.
- **Scenery scored by rule**, feeding Skip, condensing, "Most scenic" and the Daily journey.
- **The journey and the carriage**: secrets drawn in the world; walking to your seat; rain kept out from under canopies; recorded announcements (question 3: synthesised for now).
- **Stations and connections**: the walk in at every station; choosing a place in a station; connecting trains' alterations; Deansgate.
- **Where things meet**: roads under the line where OSM doesn't tag a bridge; arches on road bridges; the skeleton's overbridges.
- **The network**: the skeleton's platforms and door sides; walks between places; voices as data; other trains from patterns; lazy region terrain; trams and ferries in the route builder.
- **The Coverage page**: building numbers abroad; finer scores; new countries; cross-region links; tier 0 against built tiles line by line.
- **Riding with others**: station channels, verified names, riding together across walks and connections.
- **All the cities**: every town with a station, country by country.

## Process

### R15. Making the game better to make (the owner's ask, 7 December)

- **Why**: the owner asked every stream for ways to improve the whole process of making the game; each stream wrote up to three proposals under "## Process" in its notes.
- **Owner**: ideas (collecting and ranking); each proposal's suggested owner below.
- **Built 8 December**: check groups chosen by imports too, with the sim's coverage and unused code reported in each Check (madge, c8, knip: proposal 11); branches that change workflow files held out of a landing round.
- **Built already** (7 December, evening): the test-name guard and a warning when a branch takes tests or checks away (17); check groups split into parts over up to 20 shards by measured minutes (part of 14); the coordinator branch checking only what changed since main, with a failed group run once more and a red run's culprit named (part of 8); each stream's cards in the digest (part of 20); a warning when a stream's branch conflicts.
- **Status**: ranked, 7 December, from the notes of area-review, art-direction, artwork, canopy, cities, ideas, junctions, pipeline, skeleton-europe, slice-polish, sound, trams and world-on-device (some still on their stream branches). Duplicates merged; the number of streams asking is in brackets.
- **Next**: the coordinator assigns the top ten.
- **Tools**: Dependabot, fast-check, axe, the bundle size watch, madge, c8, knip.
- **Done when**: the top ten are assigned and each is built or turned down.

**Ranked by saving over cost**

1. **The stop hook that asks to re-author commits** (canopy, cities, sound). Every committing turn in every stream costs a reply declining it, and a session that obeys breaks the authorship rule; it should also stay quiet while a build runs. Fix in the environment's settings, not the repository. *Owner: the owner.* Cost: none.
2. **`node tools/green.mjs <sha> --wait --landed`** (artwork, skeleton-europe, sound). Blocks until the Check verdict, prints each failing check from the summary, then waits for the landing and prints why it's held. Replaces a hand-made polling loop per push in every stream. *Owner: data-cache.* Cost: small, read-only.
3. **Don't cancel a stream's running Check, and land its newest green commit** (world-on-device). Six runs of 25 to 40 minutes cancelled by the stream's own next push in a day. `cancel-in-progress: false` for `stream/**`, and land.yml takes the newest green commit, not only the head. *Owner: data-cache.* Cost: some extra runner minutes.
4. **The repository map, `tools/where.mjs`** (built; every stream asked something of it). Assigned. Wishes to add: the check groups and parts that cover a path; a mesh name (from perf or a golden view) to its file and owner; a world-tile line letter to the tool that writes it, the decoder that reads it and the lines that carry it; a generated file to its tool, inputs and time; golden views by place or line. *Owner: area-review.* Cost: keeping OWNERS.md and the Covers: lines true.
5. **Before and after by the tools: `--base <ref>` on golden.mjs and perf.mjs** (art-direction, junctions, slice-polish, canopy). Builds the base in a worktree under `build/` and shows only the branch's own change, instead of stash, rebuild, render, pop (up to an hour a change); the Land round accepts references that changed on the coordinator branch. *Owner: data-cache (review tools), with art-direction.* Cost: a second build per run.
6. **A standing debug surface and one probe tool** (junctions, slice-polish, trams, world-on-device, canopy, art-direction). `window.__debug` behind `?debug` (camera, scene, track, ground and rail levels, world stats, `pick(x, y)` naming the mesh under a point), and `tools/probe.mjs` (ride to a moment or a point, read rail, ground, stats, events, bytes as JSON; shoot a spot from four sides; one-off views). Ends the temporary hooks and scratch check groups, five to six per stream a round. *Owner: slice-polish for the hook in main.ts, data-cache for the tool.* Cost: a small tool to keep; out of the hot path.
7. **Tier-0 checks from tile fixtures** (trams). Live OpenFreeMap tiles arriving late turn Checks red for nothing; serve them from fixtures or the raw store. *Owner: data-cache with trams.* Cost: a fixture set to refresh now and then.
8. **A Check that runs what changed** (pipeline, area-review). On the coordinator branch, the groups the round can break plus the always groups, with every group once a day; golden views after each round and by hand on a stream, not on every push, and a nightly full golden run. Saves most of 245 runner-minutes a round and the queues. *Owner: data-cache.* Cost: a look change is seen within the hour, not before landing.
9. **Line builds that resume, and a shared rate-limit log** (cities). A five-hour build lost to two refused LIDAR chunks; terrain keeps what it has and reruns ask only for the rest, `build-line.mjs --from terrain|world|upload`, and each 429 is counted in the raw store and shown in the digest. *Owner: cities with data-cache.* Cost: a small manifest.
10. **Uploads that wait for the decoder** (junctions). `tools/line/storage.mjs` refuses to upload a square whose line letters main's decoder can't read yet, so the live page never drops scenery. *Owner: junctions.* Cost: a git fetch per upload run.

**After the top ten**

11. Close the coverage hole: 23 src files in no group's Covers: line, or check-plan selects by imports (area-review). *Each owner, then data-cache.*
12. Missing moments fail: a golden view whose moment isn't found fails instead of shooting mid-journey, `call:` falls back to `pass:`; posed shots check the camera is where asked and outside the train (world-on-device, artwork). *data-cache (review tools).*
13. Steady perf figures: each moment in a fresh page, a margin of a few calls, a file and owner column per mesh, a rural tier-0 moment (slice-polish, artwork, canopy). *data-cache with perf-budget.*
14. Run one part of a check group, and shard CI by part (trams). *data-cache.*
15. One rail file per country, cut once from the extracts (skeleton-europe): about an hour saved per skeleton layer. *skeleton-europe.*
16. One shared skeleton loader in Node for tests and build scripts (skeleton-europe). *skeleton-europe.*
17. Test files named by module, and a rules guard against one overwriting another (art-direction). *data-cache.*
18. A dated "what changed for you" log at the top of the stream brief, instead of twelve identical messages (sound). *coordinator.*
19. The `json-by-id` merge driver set to a path that exists, or falling back to a plain merge (artwork). *data-cache.*
20. Card status from the notes by the digest; ideas as a structured list; the owner's asks batched once a round (ideas). *data-cache for the first, ideas for the rest.*

## Tools

Approved by the owner on 8 December 2026 in three batches (the Owner's decisions); the npm ones are in `package.json`. Each is a build-time tool, a check or open data, with no runtime dependency beyond Three.js. The owner's words: "also link them to things on the roadmap or find tools for those".

| Tool | What for | Owner | Items |
| --- | --- | --- | --- |
| Blender (headless `bpy`) | Trains as their real unit families; landmarks; station parts used by rule (canopies, footbridges, signal boxes, benches, lamps); carriage interiors by operator; tree species with baked distance stand-ins; cars, buses, trams, ferries and people; baked shading and normal maps; hand-made rock, grass and asphalt textures. Widened beyond the trial on 13 December | cities | R1, R6, R7, R8, R21, R24 |
| gltfpack (meshoptimizer) | Compressed models and lower-detail versions | cities | R1, R6, R7, R13 |
| KTX2/Basis | Compressed textures | cities | R1, R6, R13 |
| Panoramax | Street-level photos as reference only, never shown | cities | R1, R2, R7 |
| Lighthouse | Scores the pages for speed and search | the pages stream, pipeline | R10, R19 |
| Wikidata (CC0) | Facts and names in every language | the pages stream | R6, R8, R19, R20, R22 |
| LanguageTool | Checks the strings | the pages stream | R10, R19 |
| sharp | The ride pictures | the pages stream | R19 |
| ffmpeg loudness levelling | Even levels across sounds | sound | R4 |
| Freesound, CC0 only | Recorded beds | sound | R4, R21 |
| Piper (trial) | Text-to-speech for announcements | sound | R4, R6, R22 |
| Yale Bright Star Catalogue | The real night sky | art-direction | R21, R26 |
| fast-check | Property tests for the sim (clocks, chains, seams) | skeleton-europe | R3, R5, R14, R15, R22 |
| axe | Accessibility checks | pipeline | R10, R15, R19, R20 |
| The bundle size watch | Keeps the page small | pipeline | R10, R13, R15 |
| Dependabot | Keeps the dev tools current | pipeline | R10, R15 |
| chrome-launcher, esbuild (dev) | Launching the browser for the checks; bundling the sound tools | pipeline, sound | R4, R15 |
| Overture Maps (ODbL/CDLA) | Building heights, footprints and places where OSM is thin | world-on-device | R13 |
| Planetiler | Vector tiles and PMTiles from OSM in minutes | world-on-device | R13 |
| Copernicus GLO-30 | A second heights fallback | world-on-device | R13 |
| GHSL (JRC, CC BY 4.0) | Built-up density and height: towns' character and crowds by rule | world-on-device | R6, R8, R13 |
| Geograph (references only), CORINE Land Cover, BGS geology maps, open aerial photographs | Judging views against the real place; land cover, rock and colours by rule (approved 20 December) | area-review, art-direction, world-on-device | R28 |
| NASA Black Marble | How lit each town is at night | world-on-device | R8, R26 |
| OS OpenMap Local (OGL) | Britain's buildings where OSM lacks them | junctions | R7 |
| PDAL | LIDAR point clouds to building heights | junctions | R7 |
| Natural Earth (public domain) | Coastlines and borders; the logbook's map, offline | slice-polish | R14, R20, R22, R24 |
| glTF-Transform (dev dependency) | Processing and optimising models | cities | R1, R6, R24 |
| ESA WorldCover (CC BY 4.0) | 10 m land cover worldwide | art-direction, world-on-device | R13, R24 |
| Meta and WRI canopy height maps (CC BY 4.0) | Tree heights everywhere | canopy, art-direction | R13, R24 |
| Poly Haven, ambientCG (CC0) | Textures and sky images | art-direction | R24 |
| Wikimedia Commons | Reference photos only, nothing copied in | cities | R1, R6, R24 |
| svgo | Small stamp SVGs | slice-polish | R20 |
| flag-icons (as assets) | Flags for the strip and the stamps | slice-polish | R20, R22 |
| GeoNames cities15000 (CC BY 4.0) | The next nearest city, offline | skeleton-europe | R18 |
| proj4 (tests only) | Checks each frame's projection | skeleton-europe | R5 |
| html-validate, linkinator | Valid HTML and no broken links across the pages | the pages stream | R10, R19 |
| schema-dts | Typed structured data | the pages stream | R19 |
| GBIF (CC0 and CC BY records only) | Which birds sing where and when | sound | R4, R8 |
| Supabase CLI local stack (dev only) | Realtime rules tested offline | online | R17 |
| madge | The import graph for the repository map and check selection | pipeline | R15 |
| c8 | Test coverage | pipeline | R15 |
| knip | Unused files and exports | pipeline | R15 |
| ajv | Validates story packs | story mode's future owner | R9 |
| Project Gutenberg | Plots and characters to reference | story mode's future owner | R9 |
| Copernicus Marine waves | Real wave heights by coast (parked) | with R21 | R21 |
| OpenHistoricalMap (ODbL) | Lines as they were (parked) | with R21 | R21 |

Not used: real published timetables (the owner, 8 December: "not the real timetable, don't use that").

## On hold: the owner's permission needed

- **Funding**: the owner, 6 December 2026: "don't do anything on funding without my permission." Nothing on funding is built, set up, linked, asked or published by any session without it (`docs/IDEAS.md`, Funding and marketing). One exception, the owner's of 7 December: a supporter link ("maybe a buy me a Kofi button or PayPal links or something for now"), built as an empty slot in R10 for the owner to fill with their address. Free players first; a tiered model later, "maybe for online and cosmetics", stays an idea.
- **Marketing that touches the outside world** (accounts, posting, analytics on the page): the same (questions 21 to 23).
- **Business-to-business ideas** (7 December): written up as thinking only (`docs/IDEAS.md`, Funding and marketing: Business-to-business ideas; Beyond the game: the three assets; The automation lens); nothing offered or put to anyone (questions 32 to 35).

## Inbox

- *Suggested* (the owner's idea, 20 December): **cable cars**, every passenger aerialway in the map as a corridor of its own, ridden in first person from a train station, Bernina Diavolezza first (`docs/IDEAS.md`, Cable cars). Would join R12, or be a card of its own if the owner wants it sooner.

*Suggested* by the ideas round of 7 December (afternoon), from what landed today; details in `docs/IDEAS.md`, From what landed on 7 and 8 December:

- *Suggested*: **next train out from the platform** for R14: the arrival's "next trains from here" list becomes a wander, one train after another, the journal drawing the day.
- *Suggested*: **a report becomes a golden view** for R16 and R2: a fixed report's place and moment saved as a golden view, so the fix stays fixed.
- *Suggested*: **the sun's side** for R19 and the ticket: from each journey's heading (now worked out) and the hour, which side the sun is on, for "sit on the right for the shade" and golden-hour Daily journeys.
- *Suggested* (8 December; Bosnia, Moldova and Turkey now its first cases): **a country's report as a list to fix at the source** for R6: the countries' quality reports (stations with no line, missing platforms, gaps crossed straight) published as a list of places for OpenStreetMap mappers, so the next run is better for everyone.
- *Suggested* (8 December): **the ride's pictures in the picker** for R19 and the start screen: the pages' pictures from alongside the train, reused as the picker's thumbnails and the loading screen's picture of where you're going.
- *Suggested* (8 December, the owner's ask for pervasive incentives): **luggage labels** and **the other side** for R20 and R14. A label on your case for each country entered, and one line on arrival naming the best sight on the side you weren't facing. Both are small, come from data already there and work everywhere (`docs/IDEAS.md`, Pervasive incentives).
- *Suggested* (8 December): **ride where it's dawn** for the start screen and R3: with Japan, Korea and Taiwan in, there's always a line somewhere in its golden hour; one tap picks a journey where the sun is rising now, by the real clock.
- *Suggested* (12 December): **days on the train** for R14 and R20: journeys over several days now plan (Los Angeles to Grand Central, 74 hours); they break into days in the logbook and on the trip panel, with night, meal times and a stretch on the platform at long stops.
- *Suggested* (12 December): **crowds by how built up a place is** for R8: GHSL's built-up share round each station sets the platform crowd and the street's bustle by rule, everywhere.
- *Suggested*: **the view opens** for R8 and the pages: with Mapterhorn's heights, the moments where the land falls away beside the line found by rule, for which side to sit, the pages' pictures and golden views.

## Done

- **Fürth and Nuremberg** (29 November): the Rangaubahn, the trunk to Nürnberg Hbf, the U1 and tram 8.
- **Across a border** (by 6 December): St Pancras to Paris through the Channel Tunnel, condensed; Manchester and Stockport to Paris end to end.
- **Cities' first batches** (29 November to 6 December): the backbone from Manchester, the London lines, the North West, the Manchester link through 13 and 14, Brighton, Edinburgh to Glasgow, Dawlish, Leeds to Bradford and Halifax, the Settle–Carlisle, the West Highland; calling trains at their platforms.
- **Europe's skeleton** (30 November to 6 December): 29 countries, sleepers, tourist lines, two-language names.
- **Trams, metros and icons** (30 November to 6 December): every tram and metro of Great Britain, Germany and France at tier 0; London's 11, the Blackpool tram, the Mersey Ferry, the Schwebebahn.
- **The look and the world** (30 November to 7 December): the sea, beaches, sea walls and piers; trees from the canopy map and by kind; trees and hedges by rule; hedgerows, fences, walls, gardens by era, gates and stiles; churches, depots, wide train sheds as spans; road traffic; each region's light, air, ground and weather; local stone; moorland; the outside camera clear of trees.
- **By country** (30 November to 6 December): trains, liveries, boards, signs, platforms, clocks and announcements; the best seat.
- **Artwork** (30 November to 6 December): posters, graffiti and crews, murals, open fonts, awnings and neon, colour in the streets, paint on buildings, shelter adverts, street-art spots.
- **The slice both ways** (30 November to 6 December): landmark kits, Stockport's subway, viaduct piers clear of roads, walk-ins at Heaton Chapel and Levenshulme.
- **Streaming the journey** (30 November): only what the first view needs before the start; Manchester to Euston on Fast 3G from three minutes and 7.8 MB to 39 s and 2.3 MB. Still to do: the start's building squares made over several frames.
- **Tools and process**: the route builder in batches, the Coverage page, line strips, golden views and the digest, CI on every push, landing by rule (5 to 7 December), the raw store.

## Owner's decisions

The owner's words, dated. Those relayed by the coordinator say so.

- **Timetable** (28 November): made up but realistic everywhere; no real timetables or feeds; the first train due within a few minutes. Confirmed 8 December: "not the real timetable, don't use that". Real published timetables are not to be used.
- **Trains, units and seats: all of them** (28 November): the player chooses the train and the seat; each unit drawn as itself.
- **Announcements** (28 November): licensed recordings if any are found, otherwise the device's voice in the local language with the chime.
- **Stations, transfers and platform changes** (28 November): wanted; done in the slice.
- **Shorter journeys** (28 November): faster and shorter so long as it's seamless between stations.
- **Multiplayer** (28 November): a shared world on Supabase, username and password with no email; solo by default; the work focuses on single player.
- **Name** (29 November): Window Seat for now; the repository stays sister-cities-journey.
- **Destinations** (29 November): any journey anywhere, no twin-town suggestions.
- **The start** (29 November): "would be cool if you walked through the station when starting"; a setting starts on the platform.
- **Buses parked, trams for cities** (29 November); iconic buses the exception (30 November).
- **Daily journey and its streak** (29 November): one journey a day for everyone; the one exception to no scores, a friendly streak on the device.
- **Hosting and data tools** (29 November): tiles in Supabase Storage; osmium with bulk extracts in the tools only; OpenFreeMap at runtime. The pmtiles command-line tool approved the same way, in `tools/` only (7 December: "you can use pmtiles").
- **Real direct trains to Oxford Road** (30 November): through Piccadilly's 13 and 14.
- **Streaming** (30 November): "Can we download in the game instead of everything upfront?"
- **Large ideas** (30 November): "I do like them all."
- **Rare moments** (30 November): "random rare events, like a school trip boarding the train, or a celebrity, or even a guy trying to make coffee on a London train… we can make references."
- **References and the real thing** (30 November): "everything should be a reference if we can't use the real thing. In the future we could reach out to local bands to see if they'd like to feature in the game as a poster or a celeb."
- **Icons** (30 November): "if somewhere has an iconic piece of infrastructure or public transport, like the London double-decker red bus, you have to include it, or a line."
- **The date and the weather data** (30 November): "the date for the journey should be around the best time to travel to that location as the default, and then the player can pick a season otherwise. we don't need all the data and weathers. just highlights."
- **Artwork and colour** (30 November): "better artwork, posters, graffiti, more colour in the world."
- **Choices on the move** (5 December, relayed): "choices you can make on transport, like go to another carriage, or transfer or anything, for story mode and for regular mode."
- **Any story on the train** (5 December, relayed): "doesn't have to be train stories. could be other stories adapted for the train."
- **Story mode** (5 December, relayed): "to the ideas add story mode. a set of stories based off of novels but on the trains and other forms of transport. murder mysteries, anything."
- **A platform for other games** (6 December, relayed): "idea: this game becomes a platform for other different types of games that can build on top of what we've already built."
- **Not only games** (6 December, relayed): "it doesn't explicitly have to be a game either. it could be used for other things."
- **Uses beyond games** (6 December): "what else could the platform be used for (not just a game)."
- **Funding and marketing** (6 December, relayed): "what can we use to generate money from it to invest back into it" and "you could easily automate marketing too and then review what works and keep improving continuously."
- **Funding needs permission** (6 December, relayed): "don't do anything on funding without my permission."
- **Reorder the roadmap** (6 December, relayed): "reorder the roadmap."
- **Stories as templates** (6 December, relayed): "it should be easy to write stories as a template, there's essentially a script with some choices."
- **Complex stories, checked** (6 December, relayed): "but still allow complex stories and a way to know if there's plot holes or if it makes sense."
- **A standing cast** (6 December, relayed): "there could be characters that show up regardless of the story."
- **Funny one-liners** (6 December, relayed): "some of them should be really funny and say some offhand one liners."
- **Wit and rivalries** (6 December, relayed): "or witty, or maybe some of the characters don't like each other and that can have interactions."
- **The whole cast in ordinary journeys** (6 December, relayed): "yeah they can all be on the regular, not just the funny ones."
- **Contributing** (6 December, relayed): "also I guess for people to contribute if they have their own ideas they will have to a pull request or they can submit an idea or bug too."
- **The open questions** (7 December, relayed): "you can answer the questions."
- **More data sources** (7 December): "are there any other data sources we could use? for improving the game, how it look, how it runs, to make it feel more alive?"
- **Data that unlocks features** (7 December): "also be thinking how a data source can enable a new or existing feature."
- **The soundscape** (7 December): "improve the soundscape, it's currently just kind of annoying to have on."
- **Reusing existing data** (7 December): "also see what existing data sources can be reused within the game for other parts or synergies."
- **Data for the culture** (7 December): "what data can we use to really influence the culture features."
- **More ways to explore** (7 December): "come up with more ways to explore."
- **Thought-out features** (7 December): "now with all these ideas, come up with some thought out features."
- **Rework the roadmap** (7 December): "rework the roadmap. you can make the whole process better."
- **Bring ideas forward** (7 December): "you can bring the large ideas or any ideas earlier if it's going to change the game." So R13 and R14 came forward into Next.
- **Business-to-business ideas** (7 December, relayed): "come up with b2b ideas that could be profitable", and "ask the ideas session to think about it, and also see what future ideas on the roadmap will enable us to do financially" (thinking only, under the funding rule).
- **Think outside the box** (7 December, relayed): "we have a lot of data in one place, and a world mapped from it. think outside the box."
- **Customers you can automate** (7 December, relayed): "ideally the first customers are ones you can automate."
- **Reports in the game** (7 December, relayed): "A way to tell us what's wrong. this should be part of the game, all integrated without having to leave the page, and a session can work on it. maybe a table in the dB or something." (R16)
- **A better multiplayer mode** (7 December, relayed): "we also want a better multiplayer mode." (R17)
- **Mapterhorn in the build tools** (7 December, relayed): "you can use Mapterhorn for junctions and cities." (R13)
- **The name** (7 December, relayed): "I think we'll call it window seat unless you have another idea for what could work, especially when somebody is searching for a route on Google or something." Kept, paired with what it is in titles.
- **A quicker way to fill the map** (7 December, relayed): "a quicker way to fill the map". Planned as filling the map by rule, a country a job (R6).
- **The proof lines' hosted terrain retired** (7 December, relayed): on the owner's word, 71 MB freed (R13).
- **The logbook** (8 December, relayed): asked for "a feature idea around pervasive incentives"; on the coordinator's proposal, "yeah add it to ideas", and "you should be able to flip through it like a passport or stamp book." (R20, with R14)
- **A Blender trial** (8 December, relayed): asked "would blender be useful", then "yes" to a trial. Blender is a build tool only: exported glTF loaded by Three.js's own loader, with no runtime dependency. The trial rebuilds the Northern unit on Stockport to Piccadilly, compared side by side with today's train (cities). If it wins, trains and named landmarks move to Blender, with kits placed by rule and lower-detail versions with baked light; the world itself stays built from data by rule. Confirmed again at 08:10 UTC: "yes".
- **Five more tools** (8 December, relayed): asked "any other tools?", then "approve all"; a sixth, real timetables from GTFS feeds, was withdrawn the same day ("not the real timetable, don't use that"). The five are each a build-time tool or open data source with no runtime dependency:
  1. **gltfpack** (meshoptimizer) to compress models and make lower-detail versions, as an npm dev dependency; decoded at run time by Three.js's own MeshoptDecoder. Cities, with the Blender trial.
  2. **KTX2/Basis texture compression** (toktx or basisu as session tools); loaded by Three.js's own KTX2Loader. Cities, for model textures.
  3. **Lighthouse** scoring the journey and station pages for speed and search in the Checks, as an npm dev dependency. The pages stream, with pipeline for the workflow.
  4. **Wikidata** (CC0) for station and landmark facts and names in every language. The pages stream, feeding the pages, facts and the iconic whys.
  5. **Panoramax** street-level photos as reference only for models and stations, never shown in the game. Cities.
- **Every suggested tool approved** (8 December, relayed): on the ideas stream's list, "you can use any of the those tools". Twenty-three more, each build-time, a check or open data, with owners assigned by the coordinator (the Tools section):
  - world-on-device: Overture Maps, Planetiler, Copernicus GLO-30, GHSL and NASA Black Marble
  - junctions: OS OpenMap Local and PDAL
  - slice-polish: Natural Earth, svgo and flag-icons
  - skeleton-europe: GeoNames cities15000, and proj4 in tests
  - the pages stream: html-validate, linkinator and schema-dts
  - sound: GBIF (CC0 and CC BY records only)
  - online: the Supabase CLI local stack (dev only)
  - pipeline: madge, c8 and knip
  - story mode's future owner: ajv and Project Gutenberg
  - parked with R21: Copernicus Marine waves and OpenHistoricalMap.

  The npm ones were added to `package.json` by the coordinator (f1d0b81a).
- **Tools linked to the roadmap** (8 December, relayed): "also link them to things on the roadmap or find tools for those". Each item names its tools, and the Tools section lists them; further suggestions go to the owner through the coordinator.
- **Ten tools for other parts** (8 December, relayed): asked "tools for other parts of window seat?", then "approve all". Each is build-time or a check, with no runtime dependency:
  - sound: ffmpeg loudness levelling, CC0 recordings from Freesound, and a trial of Piper text-to-speech
  - the pages stream: LanguageTool over the strings, and sharp for the ride pictures
  - art-direction: the Yale Bright Star Catalogue
  - skeleton-europe: fast-check property tests
  - pipeline: axe accessibility checks, a bundle size watch and Dependabot.
- **The journey by country** (8 December, relayed): "maybe when you cross borders, you should see a visual breakdown of stations within countries, border control and method of travel"; then "and then for pages it would show multiple for each leg of the journey". (R22)
- **Six iconic journeys suggested** (8 December, relayed): on the ideas stream's suggestions (the Mersey Ferry, the Bernina line, Lisbon to Porto, Zagreb to Split, Athens to Thessaloniki, the Tōkaidō past Mount Fuji): "I like those". Each is passed to area-review to add and rate before it shows.
- **Go to what you saw** (18 December, relayed): the rest of R14 planned and agreed (`docs/decisions/ADR-2026-12-18-go-to-what-you-saw.md`), with three answers: mid-journey, get off where it's nearest; names only on tap, plus a setting for faint names over the biggest sights; walks of up to an hour, with skip, and beyond that "Not reachable yet".
- **Walk the train** (18 December, relayed): agreed from the coordinator's proposals, with three answers: after cities' current trains, beside Go to what you saw; any free seat, first class included; tap where to go, plus a formation strip (R27).
- **Real places, judged against photos** (20 December, relayed): "yes switch to that plan, but I still want new features too". Views judged against the real place through the photo check; four showcase journeys as the measure, then the coordinator proposes the first release; a realism lane and one feature lane (R28). Geograph, CORINE, geology maps and open aerial photos approved the same day (`docs/DATA.md`).
- **Night trains' names** (18 December, relayed): "any name is fine if there's not a real life one already". Paris–Venezia Night stays. The rule for night trains' names: the real service's name wherever a real service runs (the Caledonian Sleeper, the Nightjet), and a name of our own only where no regular service runs today. (question 42, R26).
- **Trains built in Blender, switched on** (18 December, relayed): "Yes, switch on and build more" (question 41, R24 step 5).
- **Night trains** (15 December, relayed): "night trains", chosen from the coordinator's big ideas: night trains across Europe, next after the work in hand (R26).
- **Where the built data lives** (13 December, relayed): "yes". The built data bundle (the data the tools generate, out of git from now on) goes in GitHub release assets, not a data/ prefix in the bucket. The pipeline stream builds it after steps 1 to 3 (R25, step 6).
- **Two more yeses** (13 December, relayed): "yes" to chrome-launcher and esbuild as direct dev tools (the checks and the sound tools already used them; cc487fe2); and "yes" to deleting the switched-off account sign-in path, meaning the repository code and the deployed signup and where functions. No auth setting changes and no existing auth user is touched. The online stream does it when it next runs (R17).
- **The world on the device into Now** (13 December, to the ideas stream): "move the world on the device into Now". R13 joins Now after R2.
- **The default journey later** (13 December, to the ideas stream): "default journey can be done later". R1 moved from Now to Later, first in line for Next.
- **Ideas from every stream** (13 December, to the ideas stream): "maybe the other sessions get to have ideas too". Every stream can write ideas under `## Ideas` in its notes; the ideas stream folds them in (way of working, item 11).
- **Reorder the roadmap** (13 December, to the ideas stream): "you can reorder the roadmap". Now: R1, R24, R25, R2. Next: R13, R10 (with R16, R18, R19), R14 (with R20), R6, R4, R3. Later begins R22, R8, R5.
- **The architecture review** (13 December, relayed): "go ahead with all" to seven steps (R25).
- **Trains like the real ones, and more tools** (13 December, relayed): "and trains that look like the real ones. remember you have tools like blender" (R24, step 5, cities), then "approve all" to Blender widened beyond the trial (landmarks, station parts, carriage interiors, trees with distance stand-ins, vehicles and people, baked shading, hand-made textures), ESA WorldCover, the Meta and WRI canopy height maps, Poly Haven and ambientCG, glTF-Transform (added as a dev dependency), Wikimedia Commons as reference only, and Natural Earth (the Tools section).
- **A beautiful world, not jagged** (13 December, relayed): "how do we make the world beautiful and not jagged", then "yes add them all" to twelve steps, then "and roads that look like roads" as a thirteenth (R24, in Now after R1).
- **Overture read on the device** (13 December, relayed): yes to devices reading Overture's buildings and base archives at run time, with credit (R13).
- **Recorded sound** (12 December, relayed in the commit that made it the default): the owner heard the recorded beds and liked them. Question 40 answered.
- **Iconic journeys are rated first** (8 December, relayed): "iconic journeys have to pass a rating before being made available". Area-review rates each journey on five points: the why is true from the window, the ride, the world, phone budgets, and the journey plans. Every point must hold, with 4/5 or better overall. A journey without a pass is hidden from Iconic, search and the Daily journey, and it's re-rated when its region changes. Then: "the review for the route can also work the page review for showing up on Google". So ratings are kept per line (`src/data/ratings.json`): an iconic journey shows when all its lines pass plus its own "why" check, and a journey page is listed in the sitemap only when all its lines pass too (R19). Then: "and iconic routes just have an even higher threshold and additional checks". There are two tiers:
  - **Listed on Google**: every line 3/5 or better.
  - **Iconic**: every line 4/5 or better, plus the journey's own rating of 4.5/5 or better, with extra checks: the why is true from the window; golden views at the hero sights; both end stations properly built; ridden end to end on a phone; right in all lights and weather; the right announcements and sound; and a ride picture of the hero sight on its page. Journeys the ideas stream suggests go to area-review for rating before they show; themed journeys (R21) need the same pass.
- **The iconic journeys list** (8 December, relayed): "you can also replace iconic routes with better ones, we can keep a growing, but curated, list". The coordinator keeps it, by the rule in `docs/DESIGN.md` (Choosing a journey): a journey joins when it beats the weakest in its country or brings something the list lacks, and weaker ones move to All stations. First pass (dcb35f73): out the Rangaubahn, Along the Neckar and Out to Hazel Grove; in the Dawlish sea wall, the Hope Valley line, London to Brighton, Brunel's line to Bristol and the Blackpool tram. Each round, the ideas stream suggests journeys to add or drop as new lines and themes land.
- **Themes parked and reusable** (8 December, relayed): "update the roadmap with these ideas don't work on it now. I may also want to apply the themes to other lines in the future so everything should be reusable". Themes are data, applied to lines by list or rule (R21, parked).
- **Iconic routes at their finest** (8 December, relayed): "you can improve some of the existing iconic routes with these ideas and add the rest to ideas". Storm on the sea wall, northern lights, steam special and advent lights first sent to streams, then parked the same day (below); the rest as ideas (R21).
- **Neon nights** (8 December, relayed): "cyberpunk experiences of some cities around the world", "neon nights, with like cyberpunk cultures applied and custom trains and tracks, anything to make it look cyberpunk based on real data"; the real city made cyberpunk, not invented fantasy. Then: "I don't want neon nights to be applied everywhere, but some could be added as iconic routes. I want them to really shine if we do add any" (a few curated routes, R21).
- **The release** (7 December, relayed): "No set date for the release yet so just keep working. I'll do the domain later."
- **A supporter link** (7 December, relayed): "maybe a buy me a Kofi button or PayPal links or something for now." The one exception to the funding hold: an empty slot, the owner's address.
- **Start near me** (7 December, relayed): "if people open the game it picks the nearest train station from them if they allow their location, and then a trip to the next nearest city." (R18; location stays on the device)
- **Free first, tiers later** (7 December, relayed): free for players first; a tiered model later, "maybe for online and cosmetics".
- **Pages for every journey and station, readable by AI assistants** (7 December, relayed). (R19)
- **Decisions delegated** (7 December, relayed): "the decisions waiting on me, you can make." Decided by the coordinator on that say-so:
  - Guests by link: option B. Riding with others returns friends-only by link; improvements 1 to 4 now, 5 later; off for players until the owner has tried it (R17).
  - The signing secret: not rotated unless it turns up somewhere.
  - Old reports: fixed or declined ones cleared after 30 days (R16).
  - The passenger's own tram waits at street lights.
  - Story mode (R9) stays in Later, unowned, until a session frees up.
  - Questions 20 to 23 and 32 to 36, and everything on funding, analytics, affiliate links, accounts for posting and Search Console: not now. On hold exactly as before; nothing built, linked or contacted. The supporter slot stays empty until the owner gives an address.
  - Still only the owner's: the supporter address, the domain, and the owner's verdict by ear on the Calm sound.
- **Publishing**: Pages is on, and sessions push to `main` through the coordinator's branch in the prototype phase.

## Answered questions

Questions 1 to 19, 24 to 27, 29 and 30 were answered by the coordinator on the owner's say-so (7 December 2026); question 31 by the coordinator the same day; questions 20 to 23 and 32 to 36 by the coordinator on the owner's later say-so ("the decisions waiting on me, you can make"), all "not now"; questions 28 and 37 by the owner. The owner may change any. The numbers stay as they were.

1. **A ferry too?** After Brussels.
2. **Dev tools.** Yes, within the rule.
3. **Recorded announcements.** Synthesised speech.
4. **The weather's default.** Keep As it comes.
5. **Share-alike data.** Yes, with credits.
6. **Offline journeys.** Only when asked.
7. **Condensed times.** The shorter timetable.
8. **How short.** As built.
9. **Which large idea first?** The world archive and building on the device.
10. **Featuring people for real.** After the first shareable release, asked by the owner.
11. **Open fonts.** Yes, as assets.
12. **Story mode's tone.** Family-friendly, darker ones marked.
13. **Text or voiced.** Written.
14. **How much choice.** No dialogue choices.
15. **Free-standing or a series.** One-offs first.
16. **The platform's second game.** Story mode.
17. **One site or several.** One site with a mode picker.
18. **Modes from outside.** Not until the format is documented.
19. **A non-game use first.** None yet.
20. **Funding: which route first?** *The coordinator, on the owner's say-so (7 December):* not now; on hold as before. The supporter slot stays empty until the owner gives an address.
21. **Marketing channels.** *The coordinator, on the owner's say-so (7 December):* not now; on hold as before.
22. **Who presses post?** *The coordinator, on the owner's say-so (7 December):* not now; on hold as before.
23. **Analytics on the page.** *The coordinator, on the owner's say-so (7 December):* not now; on hold as before.
24. **Stories tied or portable.** Portable by tags, a named journey for the pilot.
25. **Story checking before the pilot.** Structure plus clue and knowledge checks.
26. **The cast in ordinary journeys.** All may appear and speak; one or two lines a journey, with a setting.
27. **Do they remember you.** Yes, on the device only.
28. **Which licence.** *The owner:* none chosen yet; contributions wait.
29. **When to open contributions.** Issues now; pull requests after the release and a licence.
30. **Who triages.** The ideas stream folds issues in; bugs go to the owning stream.
31. **The world on the device, stage B.** Yes, on players' devices and in the build tools, once Mapterhorn's terms are read; with credit, PMTiles for bulk and the current source as fallback.
32. **Business-to-business: which direction, if any, to think further about?** *The coordinator, on the owner's say-so (7 December):* not now; on hold as before.
33. **Buses for travel training?** *The coordinator, on the owner's say-so (7 December):* not now; on hold as before.
34. **Operators' liveries in anything paid?** *The coordinator, on the owner's say-so (7 December):* not now; on hold as before.
35. **Accounts in a paid product?** *The coordinator, on the owner's say-so (7 December):* not now; on hold as before.
36. **Checkout and hosted services for a paid product.** *The coordinator, on the owner's say-so (7 December):* not now; on hold as before.
37. **The PMTiles tool.** *The owner:* "you can use pmtiles": approved as a data tool like osmium, in `tools/` only.
40. **The sound, by ear.** *The owner* heard the recorded beds and liked them (12 December): Recorded plays by default.
41. **The Blender trial.** *The owner* (18 December, relayed): "Yes, switch on and build more". The Blender models replace the drawn-by-rule trains for everyone, those drawn by rule staying as the fallback for units without a model, and cities keeps modelling by what players ride most (R24, step 5).
42. **The Paris–Venice sleeper's name.** *The owner* (18 December, relayed): "any name is fine if there's not a real life one already". The working title Paris–Venezia Night stands: no scheduled service uses it (Thello ended in 2020), and it is neither Belmond's brand nor the historical Simplon Express. Then settled by the owner (relayed the same day): The rule for night trains' names: the real service's name wherever a real service runs (the Caledonian Sleeper, the Nightjet), and a name of our own only where no regular service runs today.

## Open questions for the owner

Only the owner can answer these; nothing happens on them until then.

38. **The supporter address.** A Ko-fi or PayPal address for the empty slot. Default: the slot stays empty.
39. **The domain.** *The owner:* "I'll do the domain later." Default: the GitHub Pages address.
