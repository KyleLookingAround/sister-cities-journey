# slice-polish

## Status

6 December 2026 (stage 5): calling trains run on the platform roads. `tools/line/stopping.mjs` checks every pattern's calls against the stations' mapped platforms, and a path whose calls stand more than 4 m off gets a stopping twin along OSM's running lines beside each calling platform. Written for Piccadilly to Stockport and both Stockport to Piccadilly 6/7 paths (all through Heaton Chapel, and Levenshulme on the slow line), and both Oxford Road corridors. All 36 calls on the four default-journey corridors now stand within 2.2 m of their platform (test/calls.test.ts). A fault found on the way: the page kept only the first rail leg's set of stations (src/main.ts oneSetOfStations, from before stations were drawn once a route), so Piccadilly to Stockport had no stations at Levenshulme, Heaton Chapel or Stockport. Every leg's set is kept now, and a slice check asserts a drawn platform beside the train at every call, both ways.

6 December 2026 (stage 4):
- **Walk-ins at the two small stations.** Heaton Chapel and Levenshulme now walk in from the street by their mapped ways, by rules in tools/osm-to-walkable.mjs that apply to any station:
  - Levels count from each station's platforms. Where the entrances are on another level, the levels between are spread from the street's ground (the LIDAR) to the platforms.
  - A station with no level-tagged footways walks by its steps and the paths reaching its platforms, with heights from the ground.
  - A platform-level path stopping short of the platform is joined on to it.
  - In src/sim/walkin.ts, the train's platform is matched by its number when the mapped outline sits a few metres from the track.
- **Cutting walls** leave a gap where a station's way passes through them (landmarks.ts).
- **Subway shell.** Inside a shell the camera draws only what's in it (`SHELL_LAYER`: the subway, the people, posters, lights), so the track bed over the ceiling and the station building's walls no longer poke in. The background there is the tiles' colour, so a chink where two ways meet at an angle reads as wall.
- **Crowd.** No one waiting stands within 1.6 m along of the passenger's spot, those waiting for other trains included (src/sim/crowd.ts; crowd placement was unowned and is now this stream's, by the coordinator's word).

Stage 3: Stockport's subway closed in, the walk starting inside, viaduct piers kept out of the roads, slice checks for the subway. Before that: both directions equal, landmark kits, churches, fields and trees by month, depots, roads and water under viaducts (docs/reviews/slice-2026-11-30.md).

## Next

- Levenshulme's walk from Stockport Road starts up a flight OSM maps as indoor=yes, layer -1 (way 769731870, inside the station building), so the shell rule encloses it. If the real steps are open, the map's tags want correcting; the steps from the Albert Road entrance, untagged, are now drawn open.

- **Piccadilly**, waiting on junctions' rebuilt terrain for the Oxford Road line. The walk to 13/14, and the golden views stk-concourse (the walk drops 6 m under the concourse onto grass) and rev-picc-platform (the walkway to 13/14 hangs over a platform drawn 9 m lower), all come from railLevel reading 38.8 m at 13/14 against 48.1 m in the shed. Re-walk once it's up, then walk the concourse and the platforms both ways.
- **Calls off their platforms elsewhere** (tools/line/stopping.mjs, test/calls.test.ts's KNOWN list): 134 of 430 calls on these corridors stand more than 4 m from a mapped platform. The worst are station chainages that drifted hundreds of metres (Settle–Carlisle both ways, Leeds–Skipton); others look like fast-line paths (the West Coast at Rugby and Stafford, Victoria–Brighton). Corridors: birmingham-new-street-rugby, birmingham-new-street-stafford, blackpool-north-preston, bradford-interchange-leeds, brighton-london-victoria, carlisle-skipton, crewe-stafford, edinburgh-waverley-glasgow-queen-street, exeter-st-davids-plymouth, hazel-grove-sheffield, leeds-bradford-interchange, leeds-piccadilly, leeds-skipton, leeds-york, liverpool-lime-street-oxford-road, london-euston-rugby, london-st-pancras-international-paris-gare-du-nord, london-victoria-brighton, oxford-road-preston, paris-gare-du-nord-london-st-pancras-international, piccadilly-leeds, plymouth-exeter-st-davids, preston-blackpool-north, preston-crewe, rugby-birmingham-new-street, rugby-london-euston, rugby-stafford, rugeley-trent-valley-stoke-on-trent, skipton-carlisle, skipton-leeds, stafford-birmingham-new-street, stafford-crewe, stafford-rugby, stoke-on-trent-rugeley-trent-valley, thusis-st-moritz, york-leeds. Not rebuilt here (for their owners); `node tools/line/stopping.mjs --write <corridor>` fixes a fast-line one, and a drifted chainage wants the station's `at` measured again.
- **Longsight's long blank wall** (golden stk-longsight-ahead) is the depot shed this stream's depot rule keeps, seen at far detail with plain walls. A general rule for long blank walls (piers, courses, the shed cladding at far detail, the decal hook) is proposed to junctions, who own dress.ts.

## Found

- Levenshulme's exits are named Albert Road because OSM puts both entrances there, 8 and 11 m away (Stockport Road is 52 m off).
- A hidden mesh can't be found by setting `visible` while the distance culler runs, nor by a material shared with the buildings: compare shots with one thing changed at a time, and check the far versions.

- What showed or poked into a subway from outside (the station building's wall down to the street, the track's bed over a ceiling at rail level) is best kept out by a camera layer of its own while inside, not by hiding parts: the distance culler resets visibility as it looks.
- An open side on a flight of stairs came from counting the platform beside the opening as a floor the flight "carries on" into. A flight's sides now ignore platforms; only its ends carry on.
- Brown slabs along the line on every route were the ground's bank shading reading the formation's 0.6 m step as a steep bank. The slope is now read over 6 m (src/render/terrain.ts, told to junctions).

## Suggestions

- Walk levels follow the local rail level at each point. Where two lines at a station sit at different heights, a walkway between them jumps. A walk could take its levels from the target platform's rail instead, once rail levels at stations are trustworthy.
