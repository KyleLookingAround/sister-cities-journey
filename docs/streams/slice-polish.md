# slice-polish

## Status

6 December 2026: Stockport's subway is a closed shell. Every flight of stairs is walled up to the platform on both sides, except where the wall would stand in another way's floor. The ends are closed where nothing carries on, and a street exit gets an end wall. While the camera is inside, the world and the station buildings over the subway are hidden, as in a tunnel (`insideUnderpass`, src/render/underpass.ts). The walk in starts 2.5 m inside the exit, facing along the subway, and every walk point below the platforms is on its way's centre line, so the camera stays clear of the walls at corners (src/sim/walkin.ts).

Stockport Viaduct's piers no longer stand in the roads under it, by rule for every viaduct (`bays`, src/render/landmarks.ts). A pier inside a mapped `road` feature (detail.under) moves to the road's nearer kerb. Where that would leave a bay too short, the pier goes and one wider arch spans the road; the M60 now passes under one arch.

New moments: `slice-subway-first|along|opening|stairs|top` and `slice-viaduct-high`. New slice checks: the walk starts inside the subway, no world mesh is drawn from inside it, and the camera keeps 0.5 m from its walls.

Earlier (30 November to 5 December): both directions equal (tools/line/twins.mjs), landmark kits, churches from OSM, fields and trees by month, depot sheds, roads and water under viaducts, the floodlit viaduct, and the twilight exposure (docs/reviews/slice-2026-11-30.md).

## Next

- Piccadilly platforms 13/14: the walk from the concourse drops 7 m onto grass and ends at street level, because the world's rail level there is about 38.8 m while the shed reads 48.1 m. Raised with junctions; once railLevel holds the deck there, walk it again.
- Heaton Chapel and Levenshulme have no walk in (the journey starts on the platform). At Levenshulme a waiting passenger stands about half a metre from the camera at the start (crowd placement, not this stream's area).
- Far viaduct piers: the geometry is the same at every distance (hidden only beyond 3 km), so what thins at distance is the brick texture's mipmaps, not the shape. Still to compare against the owner's shot.

## Found

- The brick wall that filled the view inside the subway was the station building's own wall, which comes down to the street the subway runs under. Hiding the buildings over a shell while the camera is inside fixes it for every station with a subway.
- An open side on a flight of stairs came from counting the platform beside the opening as a floor the flight "carries on" into. A flight's sides now ignore platforms; only its ends carry on.
- Brown slabs along the line on every route were the ground's bank shading reading the formation's 0.6 m step as a steep bank. The slope is now read over 6 m (src/render/terrain.ts, told to junctions).

## Suggestions

- Walk levels follow the local rail level at each point. Where two lines at a station sit at different heights, a walkway between them jumps. A walk could take its levels from the target platform's rail instead, once rail levels at stations are trustworthy.
