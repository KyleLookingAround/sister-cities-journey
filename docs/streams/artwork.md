# artwork

## Status

18 December 2026:
- The pictures are taken from the canvas straight after a frame, not by the browser's screenshot: in the publish and nightly runs the screenshot timed out at 45 s on the Nightjet and about twenty West Highland and Hope Valley journeys, so those pages had no picture.
- A tunnel hero's picture is framed by its kind, as golden view nightjet-la-fornace frames Galleria La Fornace: alongside at 45 m, 2 s after the front reaches the mouth, a sleeper's on 20 May. Pictures now open the ride with no walk in and wait for the view to be ready before jumping (a skeleton line's stretches round the sight weren't being made). Box Tunnel's and Totley Tunnel's mouths are in deep cuttings, where the outside camera climbs and looks down: Totley's still reads (the mouth and the train from above), Box's doesn't (the train hidden in its cutting); a camera by the line at the mouth needs a view hook (Found).
- A skeleton line's ride is judged, not penalised flat: its calls measured against their mapped platforms (outline or edge, 4 m) on the leg the game plays (`callsOnLeg`), the flat penalty kept only for a leg with no platforms to measure. Where a skeleton leg runs on a built line it takes that line's landmarks (`landmarksAlong`); the skeleton has no heights, so no profile. Ride (content) before and after: the Caledonian −5 (10) to +1 (16), the Nightjet −6 (12) to 0 (12), the Simplon −5 (12) to −5 (12), now for Venezia Mestre at 4.3 m. All three wait on area-review's ratings.

17 December 2026:
- Every iconic journey has a page, on a skeleton line too, planned as its card plans it (a sleeper from its `at`): the Caledonian Sleeper, the Nightjet to Roma and Paris to Venice by the Simplon among them, with their stops' stations, their line and countries (Austria's page is new). A sleeper's page says its night: when it leaves and arrives, where you wake after the morning call, the countries it runs through, and its morning's sunny side only. Its ride link and its picture open at its clock. They stay noindex until area-review rates their lines.
- Decals are chosen by place: once the atlas is sealed (a section built after it, or a full atlas), a decal not painted takes a painted one of its kind from the nearest places, not from whichever section was built first (`DecalAtlas.rectOr`).
- The ride pictures' AVIF and WebP are kept in the cache, so a publish places every cached picture in time.

6 December 2026, stage 3:
- The buildings by the line carry paint again on lines with many stations. The line's own decals had filled the atlas before the buildings' paint was painted ahead, so every building slot was dropped (Levenshulme: 0 quads, now about 160). The buildings' share is now painted first, and the line falls back to painted decals once the atlas is full.
- A building's face is likelier to carry paint the nearer the line it stands (`nearBoost`).
- Tier-0 scenery is dressed by the same rule through the world's dressers (Stockport to Hazel Grove at tier 0: about 70 quads). No change in src/render/tier0/ was needed; this stream now owns that renderer (docs/OWNERS.md).
- Adshel posters on bus stops' shelters: a lit poster on each shelter's end panel facing the traffic, in the decals' atlas (32 on the 192's stops, one draw per bus leg). The hook in src/render/bus.ts was agreed with the trams stream through the coordinator: `buildStops` records each stop's frame on `g.userData.stops`, and `LegsView.dressStops` (src/render/legs.ts) is called with a leg's stops as they're built. Nothing else in either file changed. Tram stops' shelters can take the same poster once they expose frames the same way.
- Stations' and tram stops' glass shelters carry the same adshel posters, from the frames src/render/stations.ts records (trams' work), dressed once a station group as the line's sections are built (`dressShelters`). Counts: 10 on Stockport–Piccadilly's 13 shelters, 6 on Supertram, 3 on Metrolink to Bury. Each group is one draw, hidden beyond 45 m. They're now dressed before the culler scans the section; the limit hadn't held before. Lines with no built scenery get them by the same rule (tier 0: Stockport–Hazel Grove 5 posters, Waterloo–Clapham Junction 10).
- Headroom (7 December): phone-low crowd-arrive is 243/255 (was 246). On Low the line's decals draw to 160 m (was 220), 6 chunks to 3 there. Shelter posters are hidden beyond 45 m. The other ~7 calls the coordinator asked for are outside this area; candidates went to the coordinator (wires and far wires 8 calls for 48 triangles, cabinets 4, troughs 3, saplings 3, insulators 3).
- Street art from bulk extracts (`tools/osm-art-spots.mjs`, osmium): Manchester 14, London 54, the Channel route 201, Béziers 14, Wuppertal 29. No legal walls are mapped in these areas.


6 December 2026, stage 2: the art placed where it reads from the seat (docs/DESIGN.md, Local culture, "Where it reads from the seat").
- Paint on the line's own walls is drawn at rail-wall sizes: pieces run 5 to 10 m along a cutting.
- Every third board along a platform's straight back is a 48-sheet (6 by 3 m).
- Metro halls carry 4 by 3 m posters, lit at all times.
- Viaduct piers take paint at their feet. Buildings of every kind within 80 m of the line take paint, rectangles and mapped outlines alike, and a mural can fill a gable end.
- Named pubs, chippies and venues from the map sign their shopfronts.
- Hanging baskets by season; Litfaßsäulen and colonnes Morris by region.
- The poster boards' frames draw in the decals' own mesh, so a station costs one draw fewer.
- A section of a long line built after the atlas is sealed takes a painted decal of the same kind, where before it drew nothing.
- Low keeps four slots in five and draws them to 220 m; High draws to 340 m.

Stage 1 (30 November): the poster design system, graffiti's forms and crews, murals from the vector motif library, five OFL fonts, awnings and neon, colour in the streets by region, Italy's and the Netherlands' first packs.

## Journey and station pages (second area, 7 December 2026)

The owner wants a page for every journey and station, so people find the game by searching, and pages machines can read and cite. Plan, in order:

1. **A journey opens from a link.** It does already for places: `?from=<place id>&to=<place id>` (src/app/network.ts, `asked`), falling back to the usual journey when it can't be made. Add `&when=<early|morning|midday|dusk|night>` and `&seed=<n>` so a link starts that exact ride, and a "Share this journey" link in the game that copies the address. Shape to agree with skeleton-europe (the planner, R14 uses it); the link's place on screen with slice-polish (the start screen).
2. **A generator**, `tools/pages/build.mjs`, run by the build after Vite, writing plain static HTML into `dist/` (no script needed to read it):
   - `journeys/<from>-to-<to>/`: stops, distance, the usual pattern's time (said to be the pattern, not live times); which side to sit for which sights, in order with chainage (the sim's `sideOf`, from position and track); tunnels, viaducts and the highest point; an elevation profile from the terrain's rail level, drawn as inline SVG; the sunny side by time of day (src/sim/sun.ts against the track's heading); a picture from the ride where one is made; a "Ride it" button to the link above; credits from each fact's source.
   - `stations/<id>/`: where it is, its lines and the journeys from it, linking both ways.
   - hubs: `lines/<corridor>/` and `countries/<cc>/`, and an index.
   - Generated numbers and sentences, never invented prose; a `note` where a fact is a stand-in.
3. **Quality gate**: each page scored by its real content (sights, features, profile, picture, stops); above the bar it's listed in the sitemap, below it's `noindex`. Start with the built lines; report how many pass.
4. **Plumbing**: titles in the owner's shape ("Stockport to Manchester Piccadilly by train: the view from the window | Window Seat"), descriptions, canonical links from one base setting, sitemap.xml, robots.txt (search and AI crawlers allowed), llms.txt, JSON-LD where a schema fits (BreadcrumbList, TrainStation, TrainTrip), Open Graph with a preview picture, hreflang where names exist in the local language, a JSON file beside each page with the same facts (shape in docs/DESIGN.md), key facts in plain sentences near the top, stable addresses with redirects if an id changes, under 100 KB a page before the picture, no Three.js.
5. **A check group** `pages`: counts pages, validates links between them and each ride button's target, holds the size budget.

Status 7 December: step 2 built (`tools/pages/`, in the build): 956 journey pages (418 above the bar), 315 station pages (159 listed), 78 lines, 4 countries, 633 in the sitemap; robots.txt, llms.txt and facts.json done ahead of step 4; the `pages` check group passes. Pictures from the ride and the Open Graph preview wait for a way to render them where the site is built (the Pages build has no browser). Waiting on skeleton-europe (the link's `when` and `seed`) and slice-polish (where the share link sits).

Languages (7 December): English, German and French pages; 741 in the sitemap (en 579, de 59, fr 103). **Unreviewed, for the owner**: `tools/pages/strings/de.json` and `fr.json` are drafted, not checked by a speaker. Journeys listed by country and language: GB en 278 (fr 1, the Channel Tunnel), FR en 66 and fr 66, CH en 21 and de 21, DE en 14 and de 14. Most German journeys fall below the content bar (thin: few named sights on the S-Bahn and tram lines).

The game's own languages today: the interface (start screen, picker, menus, HUD, ticket, journal, settings) is English only; announcements on board are in the station's language (en-GB, fr-FR, fr-BE, nl-NL, nl-BE, de-DE, de-CH, de-AT: src/data/countries/announce.json); station boards and signs use the country's words (en, de, de-CH, fr, nl: signs.json); overheard lines are local with an English gloss. Suggestion, not built: localising the start screen and menus would take a strings module for src/ui (about 300 to 400 short phrases across start.ts, picker.ts, sheets.ts, settings, hud.ts, ticket.ts, journal.ts and whatsnew), a language setting (by default the browser's, else the start place's), the same per-language files and review status as the pages, and the checks run in one other language at 320 px (German's words run longest).

Then "Start near me" (with skeleton-europe and slice-polish) and the supporter link slot (`src/data/site.json`, empty until the owner gives the address).

## Next

- Pictures from the ride: publishing (17 a publish); pipeline's nightly sharded workflow to fill the cache. Look at the next few dozen published and tune again.
- "Start near me": waiting on skeleton-europe's planner part; slice-polish owns the button.
- More journey facts for skeleton lines with little data (the country's pack, the borders crossed), so no loading screen is only tips.
- Fürth's and Heilbronn's street art: Bavaria's and Baden-Württemberg's extracts aren't on OpenStreetMap France's server.

## Found

- **Done for you by architecture, 18 December (the coordinator asked, you'd stopped)**: tools/pages/pictures.mjs now pictures a tunnel hero's mouth in a deep cutting from the cutting. If the ground 25 m either side, 60 m short of the mouth, stands 6 m or more over the rail, it uses `poseOn` 110 m back at the rail's own level (CUT in the tool). Box Tunnel's east mouth, the one the train enters, is 15.5 m deep and now pictured from the cutting. La Fornace's is 5.2 m, so it stays alongside and still matches its golden `nightjet-la-fornace`. Tunnel heroes' cache keys include CUT, so they render again once.
- **There for you by architecture, 18 December (the coordinator asked)**: `window.__view.poseOn(s, across, up, look, lookAcross, lookUp)` holds the camera at chainage `s` on the journey's line, looking at chainage `look`, each height over the rail's own level there, and returns false (camera untouched) until the rail there is in. `window.__view.railAt(s)` reads that level, or null. Golden views take it as `"camera": { "on": { "feature", "end": "from"|"to", "along", "across", "up", "lookAlong", "lookAcross", "lookUp" } }`. The readings you saw were a stand-in: until a stretch streams in, the rail level answered with the nearest rail already in, wherever it was (32.26 m is the level near Bath; Box's west mouth is 45.7, and the profile runs smoothly through it). `ground().rail` now says null there too. The pose group (tools/checks/pose.mjs) holds it to that at Box. A picture taken before the world round the mouth is in has to wait for it: call poseOn again once `stats().world` has nothing pending.
- 18 December: the Outside view's alongside camera climbs out of a deep cutting and looks down, so a tunnel mouth in one (Box Tunnel, Totley Tunnel) is pictured from above; reading a fixed camera's points off `strip.pose` and `camera()` gave a camera inside the hill (the rail level 43 m apart within 70 m at Box). A hook that holds the camera by a chainage on the line, looking at another (as `poseAt` does by latitude and longitude), would let the pictures stand by the mouth.

- **Changed in your decals by architecture, 17 December (area review round 45, the coordinator asked)**: `hoardings()` in `src/render/art/decals.ts` now leaves a platform's back without a board when a track runs within about 11 m beyond it. At Paddington the far platforms' outlines stop 5 to 9 m short of their tracks, so those edges read as backs and their boards turned their dark backs to the train (the black panel in `gwml-paddington-platform`). A real back wall with no track beyond keeps its boards.
- **Changed in your start screen and picker by architecture, 16 December (R26 step 6, the coordinator asked while you weren't running)**: an iconic journey can carry a clock of its own (`at` in `src/data/iconic.json`, a sleeper's evening), which its card and the Daily pass to the page's `?at=` (`src/ui/picker.ts`, `goTo` in `src/page/start-screen.ts`). The When row now offers **Night train** wherever a sleeper takes a passenger the whole way (`sleepersFrom` in `src/sim/network.ts`, `nightTrain` in `src/app/network.ts`); it reloads the journey at the sleeper's departure, and another When takes the clock away again. The sky words say "Night train" while it's chosen. The night group checks the row.
- **Changed in your check by architecture, 16 December (the coordinator asked)**: `tools/checks/menus.mjs` now waits for a sheet to be open (`opened`) before waiting for it to finish rising in the 320 px pass. Report a problem's sheet is fetched when first asked for and opens up to 0.8 s after the tap, so the check sometimes measured it half risen and found it outside the screen: it failed twice in a row on CI (run 49795245989), and was flaky locally. The assertions are unchanged.

**Your renderer files moved (architecture, job 5, 15 December 2026).** `src/render/decals.ts` is now `src/render/art/decals.ts`, beside the art it places. The imports, the checks' `Covers:` lines, the docs and your owners row follow, and the built site is the same file for file; `git log --follow` keeps their history.

**Unused exports deleted (world-on-device's audit, 14 December 2026).** Nothing imported or called `clearJournal` (src/app/journal.ts), `motifNames` (src/render/art/motifs.ts), `POSTER_VARIANTS` (src/render/art/posters.ts) and `platformSide` (src/sim/journey.ts), so they're gone (knip `--include exports`, landed in 0f07cc32). Bring one back from git if it's wanted again.

- The first published pictures (from above, 120 m) were all ground, and journeys from one station shared one frame. Now alongside at 70 m (the train, the land and the sky) and the sight chosen further along each journey.
- Pictures from beside the track looked at platform fences and cutting walls; the Outside view from above clears both. Carlisle to Skipton near St Peter (31.6 km) draws its roads on a sunken plane, and Bradford to Halifax a large bare grey patch: for junctions (world tiles).
- Big walls 80 to 150 m out now take the packs' `gable` slot (murals and billboards only), where no building of their square or its loaded neighbours stands on the sight line to the line: 13 on Stockport to Piccadilly, most round Stockport (`art-gable`). Most walls behind Levenshulme's parks are hidden by nearer houses or are terrace backs under 6 m across, so those frames stay as they are. No draw calls (world squares already merge), a few hundred triangles.
- A fixed camera (`window.__view.pose`) held only on the train: a bus, a walk or a ferry ignored it. It holds on every leg now, and `poseXYZ` frames a mesh found in the scene (`art-adshel` stands in front of the nearest shelter's poster).
- Long lines' later sections drew no decals: their sections are built after the atlas is sealed. The fix is to paint ahead along the whole line for the cuttings and bridges, and to fall back to a painted decal of the same kind and form (`rectOr`).
- The world decals skipped every building mapped as an outline (`ring`), which is most of OSM, so houses by the line were bare.
- A camera 2 m off the track sits inside the train. Shot moments that look across from beside the train stand 4.2 m off.

## Suggestions

- A shared "solid cell" in the decal atlas lets any small dark geometry (frames, posts, brackets) join the decals' draw.

## Process

1. **Waiting for green and for landing costs a hand-written polling loop every time.** After each push I wrote a shell loop round `node tools/green.mjs <sha>` and `git log origin/<coordinator> --grep "Land stream/<s>"`, and read the Land run's log to learn why it was held. Proposal: `node tools/green.mjs <sha> --wait --landed` blocks until the Check verdict and then until the branch lands, printing the Land summary's reason when it's held, conflicting or behind. Saves a loop and two or three log reads per push for every stream. Cost: small, in tools (data-cache's now); risk none, it only reads.
2. **Draw-call findings need digging to route.** `tools/perf.mjs` names meshes (`wires`, `insulators`, `adshels`), but finding which file and stream make each took greps through `src/render/` and `docs/OWNERS.md`. Proposal: perf's per-mesh table gains a file and owner column (a mesh name to its source file, read from the generated repository map), and the perf check's summary lists the top five meshes by calls with their owners. Saves the routing round trip; findings go straight to the owner with the number. Cost: mesh names must stay unique (most are). For the repository map: answer "which file makes the mesh named X", "which shot and golden moments look at this file", and "who owns this path".
3. **Posed shots fail silently.** A pose was ignored on bus legs (the leg loop in `src/main.ts` never read it, fixed in eb3ecf1), and earlier poses put the camera inside the train; each cost a build and a look to discover. Proposal: `tools/shots.mjs` checks after a posed moment that the camera stands where the pose asked (within 0.5 m) and outside any car's box, and fails that moment with a line saying so. Saves a build-shoot-look cycle per broken pose. Cost: a few lines in shots.mjs; risk none.

Also noted: the `json-by-id` merge driver is configured with an absolute path into the tree, so a merge that checks out a tree without `tools/json-merge.mjs` fails; setting it in the session-start hook to a path that exists, or falling back to a plain merge, would avoid a hand merge.
