# trams

Transit and road traffic: trams, metros, buses, ferries, the suspension railway, the other trains, and the cars on the streets.

## Status

- Trams, metros, the Schwebebahn, buses and the Mersey Ferry ride by rule from the transit runs (GB, DE, FR), with low-floor stops, the best seat at the front and a metro hall style per pack.
- Journeys of several legs never wait for a train that has gone; London Euston to Paris walks to St Pancras.
- Road traffic on OpenStreetMap's streets: one draw call, a queue on both sides of every level crossing while it's down, waits behind the passenger's tram where it shares a street; parked cars in car parks and at residential kerbs, clear of the track; the same at tier 0 from the open map tiles (car parks there wait on parking aisles from tier 0's tiles, asked of world-on-device).
- Junctions for the road traffic, by rule at both tiers: traffic lights (the map's, or by rule where two main roads cross at tier 0) with two stages and all red, giving way to the greater road elsewhere, queues that move up and off in turn; overlaps where streets cross at the viaduct down from 35 frames in 200 to none in 160. One-way streets: traffic only their way (two lanes a lane apart where wide, one down the middle where narrow) and kerbside cars facing it, at tier 0 from the open map tiles now and on built lines once junctions' M lines are in the bucket.
- Levenshulme desktop-high given back 82k triangles (track bed, shoulders and far rail heads on every third frame).
- The roads and chain check groups made robust on slow machines (CI's runners are 2.3 to 2.5 times the reference): bounded settles, counted looks by the journey's clock, waits for the page's load and sim before evaluating.

## Next

Waiting for the coordinator's next job.

## Found

- Working out the junctions when squares come or go takes up to about 50 ms at the viaduct (1,900 streets) on this machine; if it shows as a hitch on phones it can be done per square.
- The built squares carry each street in every square it touches, so long streets were drawn once a square; they're now drawn once.
- A route in one frame riding a line hundreds of kilometres off (Stockport to Paris: the Eurostar measured in Manchester's frame) still distorts that leg's length; it needs legs measured in their own frame.
- Lineside cabinets and steel are one mesh per line; cutting them into shared blocks added calls where many blocks are in view, so they stay per line.

## Suggestions

- Turning at junctions (each vehicle keeps to its own street), and other trams on the street waited for, not only the passenger's.
- Near trees per 500 m chunk (up to six meshes each) and the fine ground are the next biggest draw-call parts at Levenshulme, if more headroom is wanted.
