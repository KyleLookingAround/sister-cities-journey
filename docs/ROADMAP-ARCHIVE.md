# Roadmap archive

Done cards, answered questions and earlier status paragraphs moved out of `docs/ROADMAP.md` on 20 December 2026 (the founder: "shorten the roadmap"). IDs are kept; nothing here is current work.

## Card history

### R1

- **Placement**: moved from Now to Later on 13 December on the owner's word: "default journey can be done later".

### R3

- **Placement**: moved from Next to Later on 18 December to make room for R27 (the coordinator), first in line to come back. Before that, moved from Now to Next on 13 December. The first three iconic journeys passed the same day, so the Daily journey has three to choose from and this can start.

### R4

- **Placement**: moved from Now to Next on 13 December: the main complaint is fixed (Calm, Speaker, recorded beds by default, which the owner liked); what's left is the speech trial and birds.

### R5

- **Placement**: moved from Next to Later on 13 December: it waits for one world builder (R25, step 7) and the world on the device (R13), which change how a seam is made.

### R8

- **Placement**: moved from Next to Later on 13 December: light that moves, weather you can see and life in the scene are now steps of R24; what stays here is the busy world, faces you know and match day.

### R13

- **Placement**: moved from Next to Now on 13 December on the owner's word ("move the world on the device into Now").
- **13 December**: Overture read on the device round every skeleton line (walls, hedges, gates, mapped trees and car parks for the squares the line crosses, and Overture's buildings where the open map has fewer than 30), built but held off by default until Dawlish settles within its time (1.29 to 1.34 against 1.25 allowed). A built line's gaps are drawn on the device by the tier-0 rules, on by default (the city over Métro 6's tunnel at Kléber). The Hope Valley's squares from the device don't pay (81% of the hosted bytes), so built lines keep hosting theirs.
- **Done so far** (7 December): stage B, Mapterhorn heights for tier 0 (twice the resolution for the same bytes, AWS as fallback; the far heights out to 10 km, which fixed Loch Eil's cut-off hills); the heights' source as data; stage C's reader (`src/render/device/fine.ts`, a built line's 2 m terrain made on the device); tier-0 stations from skeleton-europe's platforms import (29,510 stations with mapped outlines, buildings, canopies and sheds). The owner allows Mapterhorn in junctions' and cities' build tools, and the PMTiles tool in `tools/`.
- **Stages C and D proved** (7 December, evening): a line set's fine terrain made on the device behind `fineSource: 'device'` in its tiles.json, falling back to the hosted tile where the heights' source has no survey that fine. London to Paris, Glasgow to Fort William and Paddington to Bristol now take theirs from the device, each with golden views before and after in `docs/proofs/` (all but the same); Hazel Grove to Sheffield and Exeter to Plymouth stay on hosted tiles as reference lines. Built lines have a storage budget too: 120 KB of tiles a km for a new line set, checked before upload.
- **Stage D done for the proof lines** (7 December, evening, on the owner's word): their hosted fine terrain removed where the device makes it (`tools/line/retire-fine.mjs`): London to Paris 55.9 MB, Paddington to Bristol 10.3 MB, Glasgow to Fort William 4.8 MB (Arrochar to Corrour kept hosted, where the source has no survey that fine). 71 MB freed of the 1 GB.
- **Stage E begun** (8 December): the detail pack of Overture buildings (`tools/line/detail-pack.mjs`; the Hope Valley's 43,505 buildings at about 18 KB a km, inside the 25 KB target); a built line's squares drawn on the device from OpenFreeMap and the pack, as a local proof not yet wired in; trees and walls packed for the device; GHSL's built-up land sizing tier-0 towns (Croatia, Ireland, Greece, Portugal, Switzerland so far).
- **Overture at run time** (the owner, 13 December): devices may read Overture's buildings and base archives at run time, with credit.
- **Status**: in progress. The decision record is proposed (`docs/decisions/ADR-2026-12-06-world-on-device.md`). Stage A (tier 0's streaming) is done; stage B is approved (question 31): Mapterhorn terrain on players' devices and in the build tools once its terms are read, with credit, PMTiles for bulk and the current source as fallback.

### R24

- **Status**: in progress, 13 December. Landed: rock on cliffs and grass on gentle slopes (triplanar rock, scree by slope), soft edges between surfaces (ragged by a metre, by rule), light and air (valleys darker where little sky reaches, far hills blue on a clear day), and varied trees (sizes in clumps by rule, crowns varied, far trees dissolving in, agreed with canopy). Roads that look like roads landed too (junctions): every street within 130 m of the line drawn as itself, smoothed, at its mapped width, with edge and centre lines by the country's rule; next, junctions and roundabouts as one surface and grass verges. Light that moves begun: cloud shadows drift over the land under broken cloud (14 December), and the haze glows towards the sun as the sky does (15 December); golden hour's long shadows, sunbeams and lit windows after dark to come. Still to do: a cross-fade at the trees' near reach, where the far crown swaps for the lobed one.
  5. **Trains that look like the real ones** (cities; the owner, 13 December: "and trains that look like the real ones. remember you have tools like blender"): each unit family modelled as itself in headless Blender (`bpy`, exporting glTF), compressed for phones with lower-detail versions, each country's real trains and liveries by rule; the Northern units first. Trial built (15 December): Northern's Class 323 in Blender, with its own cab front, 211 KB for both detail levels, the same draw calls and about half the train's triangles; better outside, a small step inside. The owner said yes on 18 December (question 41): the models are switched on for everyone, the trains drawn by rule kept as the fallback for units without one, and cities builds more by what players ride most. Built first, by what players ride most (17 December), from a shared kit: the Class 390 Pendolino, the Rhaetian Railway's Capricorn and Eurostar's e320, then Great Western's Class 150 and Northern's Class 331 Civity (18 December), then Hitachi's IET family (800, 802, 803), ScotRail's 385, London Northwestern's 350, West Midlands Railway's 730, the Voyager and Transport for Wales's 197 (19 December), each drawn for everyone in its own operator's colours. Built lines' trains now take their unit by rule (OSM's tags, then the line's own data, then the operator's), never a 323 by default, with times worked out again from each unit (42 trains' times changed).

### R25

- **Status**: in progress (architecture stream, from 13 December). Step 1 done (14 December): `src/main.ts` 1,305 → 414 lines, into 19 modules in `src/page/`, each with its owner. Step 2: ajv schemas for the network, corridors, places, packs, ratings and the iconic list, run by `npm run rules`. The ground round the train is now built a few milliseconds a frame, nearest first, within a budget, instead of all in one frame (14 December). Step 3 begun: a worker pool is in, but decoding the squares there was taken back on 14 December, because it delayed the squares a section waits for and the Channel Tunnel's bore came in late; the cost is in mesh building. Worker step 2 was measured and not taken (decoding the heights is 43 ms in all); the ground cover is now painted in a worker where the phone allows it. Step 4 begun (14 December): the regions' terrain manifests load with the journey that needs them, not in the first load, and the skeleton index is split so the page fetches only the countries a journey crosses. Step 5 under way: every renderer system has one shape and reports its own budget (ms a frame, draw calls, triangles) at each perf moment; the renderer's view, people and sound gathered into their own folders (`src/render/view/`, `people/`, `sound/`, 15 December), and `tools/boundaries.mjs` checks module boundaries and import cycles. Step 6 (pipeline): packs and spots by place, data as hashed files through one manifest, exact lines as compact polylines (corridors 47% and tracks 27% fewer bytes), and the generated data packed into one bundle published as a release asset and pinned (`npm run data`); on 14 December the generated data left git (`f10beced`): the skeleton, tracks, corridors and regions now come from the pinned bundle by `npm run data`, and writers stage changes in `data/incoming` (old history stays, so `.git` doesn't shrink). Step 7: the one-builder plan approved by the coordinator on 13 December, six steps, the builder pure in `src/world/build/`; step 1 (the rules hash and `world-stale`) and step 2 (shared tables) built, and step 3, one rule for a building's kind, storeys, roof and colour (its tags first, then the style pack) for the tools and the page (14 December). Step 4's first two parts built (one writer for the squares' text and shared plane geometry, 14 December; the passes over a square's buildings, 15 December); step 4 continued on 18 December (a square's cover from the map, field hedges, a square put together and the page's buildings described, all by the shared builder); step 5 next; step 6, rebuilding the hosted lines, goes line by line, with Paris keeping its slate and zinc; a rebuilt square may pass its old size where the growth is the canopy map (the coordinator, 18 December). Step 6 begun on 18 December with Piccadilly to the Airport, its squares rebuilt whole by the builder. Also from the audit: traffic keeps left in left-hand countries, and a governor steps the resolution down on a phone that can't keep up. *Suggested* (found by architecture, 15 December): a tablet tier in CI's perf checks, which measure only a low phone and a high desktop. Approved 13 December. Moved into Now on 13 December: splitting the shared start-up file and checking data by schema first cuts the clashes every other card pays for, and workers and late loading make the phone faster.

### R26

- **Status**: agreed 15 December. In part already: sleepers run once a night in the skeleton (1 December). Step 2 built by architecture (16 December): a pace worked out from the plan (`src/sim/pace.ts`, pure), fast in the dark, real time for each call's approach, platform and pull away (90 seconds before, 30 after), slowed to 8× past lit towns, real time at borders and from civil dawn, eased so it never steps, so the sleeper from Euston to Fort William takes about 84 real minutes of its 499; a chip shows the night's pace, a tap or the setting "Pass the night quickly" keeps real time; checked frame by frame on the sleeper to Fort William. The same rule can later pace long day journeys. Step 4 in progress with architecture on ÖBB's Nightjet, München to Roma, in five pieces: so far a skeleton line's borders placed by rule, a welcome into Austria, Switzerland and Italy, each stop abroad said in its country's language too, and the morning call in the train's language, then the language of the country it wakes in (16 December). Real time is held over the morning call, and the Nightjet is checked in the page over the border and through its morning. Step 6 begun (16 December): the Caledonian Sleeper and the Nightjet to Roma are on the iconic list, each loaded at its evening clock, and they wait for their rating before they show; Paris–Venezia Night runs by the Simplon; every sleeper is timed to arrive after daybreak; When offers the Night train wherever a sleeper serves the journey; the Caledonian Sleeper has its own coaches and locomotives, not a stopping unit's. Step 3 under way (art-direction, 19 and 20 December): lit windows, street lamps and lit stations show along both sleepers, the windows thinning through the small hours, far towns as points and patches of light, and the town glow on the horizon from NASA Black Marble; four golden views each for the open line, a town passed, a night call and the dawn. On 20 December the stars came back, washed out over towns; the moon rises, handing the key light to the sun without a step (a golden view from the berth); fog closes in on far lit windows and hides lamps' halos. The lights check's first look: 9 of 13 night views the same, with a doubt on how far fog reaches; the 16× whole-night rides of both sleepers are running for the full check. Next: name boards at night calls. Rated by area-review (round 43, 17 December): the Nightjet to Roma 4, the Caledonian Sleeper 3.5 (re-rated 4 the same day: its Glasgow Queen Street call is real, pick-up only northbound and set-down only southbound), Paris–Venezia Night 3.5, none iconic yet. Round 44 (17 December): the Caledonian Sleeper 4.5 and the Nightjet 4.5, Paris–Venezia 4, still none iconic: the Caledonian's hero sight is the Spean Viaduct, now named with a golden view of the sleeper's morning; the Nightjet and Paris–Venezia have no hero yet, since the skeleton lacks structures south of Firenze and the Ponte della Libertà (skeleton-europe, by rule: relations' gaps now followed through the railway, their bridges and tunnels named in every language); the lights check waits for the dark world (step 3). Step 1 begun: cities' first Mk5 berth model, on trial behind `?model=1`. Rounds 46 and 47 (17 December): Paris–Venezia now crosses open water into Venice and has its hero, the lagoon viaduct, with a golden view of the sleeper's morning (still 4); its first two lines rated by day on 19 December, Genève–Milano 4 and Gare de Lyon–Lausanne 3.5 (trees floating over the ground cut at the Jura's tunnel mouths, and the Jura drawn as grass where it's mostly forest), so every check is met apart from the lights and that line; the Nightjet's hero is now Galleria La Fornace (18 December), once its mouth was given a headwall, pictured from alongside as the train goes in, and reading right since round 52 (19 December); the Caledonian's Spean Viaduct sits about 165 m past the real bridge from drift on long skeleton legs, so its picture waits on that fix. Every iconic journey now has a page (artwork), the sleepers' telling their night, kept unlisted until their lines are rated; their pictures are now taken from the canvas, so the heavier lines get theirs too. Being fixed before re-rating: the skeleton's platforms at München, Paris Gare de Lyon and Venezia, the start screen showing the quickest plan rather than the chosen sleeper and the sleepers' cards worded to hold in every season (both fixed, 17 December), and trains announced by operator, brand or line, never a timetable code (fixed). Its name, Paris–Venezia Night, stands (question 42, 18 December). Step 5 built by skeleton-europe (16 December): a call can be pick-up only or set-down only, the planner keeps to it, the boards and the train say so in the train's language, and the crowd follows (nobody off at the one, nobody on at the other).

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

## Owner's decisions before 12 December (still in force)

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
