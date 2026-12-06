# slice-polish

## Status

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

- Piccadilly 13/14 once junctions' rail-level fix lands. Then walk the concourse and the platforms both ways.
- Heaton Chapel's walk is short and steep (the exits are near), and the ramp's foot comes down beside the cutting wall. Levenshulme's first frame faces a white wall close up. Both need looking at by eye again.
- Levenshulme's exits are named Albert Road (the nearest street in OSM within 60 m). Stockport Road is the station's front.

## Found

- What showed or poked into a subway from outside (the station building's wall down to the street, the track's bed over a ceiling at rail level) is best kept out by a camera layer of its own while inside, not by hiding parts: the distance culler resets visibility as it looks.
- An open side on a flight of stairs came from counting the platform beside the opening as a floor the flight "carries on" into. A flight's sides now ignore platforms; only its ends carry on.
- Brown slabs along the line on every route were the ground's bank shading reading the formation's 0.6 m step as a steep bank. The slope is now read over 6 m (src/render/terrain.ts, told to junctions).

## Suggestions

- Walk levels follow the local rail level at each point. Where two lines at a station sit at different heights, a walkway between them jumps. A walk could take its levels from the target platform's rail instead, once rail levels at stations are trustworthy.
