# trams

Transit and road traffic: trams, metros, buses, ferries, the suspension railway, the other trains, and the cars on the streets.

## Status

- Trams, metros, the Schwebebahn, buses and the Mersey Ferry ride by rule from the transit runs (GB, DE, FR), with low-floor stops, the best seat at the front and a metro hall style per pack.
- Journeys of several legs never wait for a train that has gone; London Euston to Paris walks to St Pancras.
- Road traffic on OpenStreetMap's streets: one draw call, a queue on both sides of every level crossing while it's down, waits behind the passenger's tram where it shares a street; parked cars in car parks and at residential kerbs, clear of the track; the same at tier 0 from the open map tiles (car parks there wait on parking aisles from tier 0's tiles, asked of world-on-device).
- Junctions for the road traffic, by rule at both tiers: traffic lights (the map's, or by rule where two main roads cross at tier 0) with two stages and all red, giving way to the greater road elsewhere, queues that move up and off in turn; overlaps where streets cross at the viaduct down from 35 frames in 200 to none in 160. One-way streets: traffic only their way (two lanes a lane apart where wide, one down the middle where narrow) and kerbside cars facing it, at tier 0 from the open map tiles now and on built lines once junctions' M lines are in the bucket.
- The other trams drawn on a tram line stop at the junctions' lights (every junction a tram runs through has them) and keep behind the tram ahead; the one ahead of the passenger's own is kept ahead of it.
- Levenshulme desktop-high given back 82k triangles (track bed, shoulders and far rail heads on every third frame).
- The roads and chain check groups made robust on slow machines (CI's runners are 2.3 to 2.5 times the reference): bounded settles, counted looks by the journey's clock, waits for the page's load and sim before evaluating.

## Next

Proposal, for agreeing with skeleton-europe before the sim changes: **the passenger's own tram waits at the street's lights and behind the tram ahead.**

- **Now:** only the drawn trams wait (render-side, `src/render/tram-hold.ts`). The passenger's tram runs its timetable through every junction, and the tram ahead of it is pushed on through a red to stay out of its way.
- **The data:** add `signals?: number[]` (chainage along the leg) to a tram leg, as bus legs have (`src/sim/bus.ts`). They'd come from OpenStreetMap: `railway=tram_level_crossing` and `highway=traffic_signals` nodes, and `railway:signal`/`railway=signal` nodes with `railway:signal:main=…` tram signals, within 10 m of the tram's track. Where the leg runs in the street (`leg.street`), add by rule every junction its track crosses with no mapped node. They'd be read by the transit tools (`tools/line/transit.mjs`, ours) and the skeleton's tram corridors (`tools/line/skeleton-osm.mjs`, skeleton-europe's). That means one more field in the corridor's paths, set beside `street`.
- **The sim:** `Journey` would treat a signal like a bus's red light. It would be a halt with a wait drawn from `rand(g)` (seeded, so the same journey for the same seed): a chance of red by the stage (say 0.4 on a street-running tram, less where trams have priority) and 5 to 30 s when red. The halt would be skipped within 30 m of a stop the tram calls at. The tram ahead: the day's plans already hold a later train outside the terminus behind the one ahead (`planDay`, HOLD_GAP). For trams the same check would run at every stop and signal, holding a run 15 m plus a tram's length behind the run ahead where their windows overlap.
- **Effect on journey times:** a street-running stretch with a junction every 150 to 250 m would gain about 4 to 8 s per junction on average. On Piccadilly to St Peter's Square, about a kilometre in the street, that's roughly a minute (an estimate to check against the published times). The timetable's minutes come from the transit runs, so arrival would be later than booked unless the waits are folded into the run times; skeleton-europe would decide which.
- **Then the drawn lights:** road-junctions' lights at those points would follow the sim's waits (red while the passenger's tram is held), so the two agree. The road traffic would read the leg's signals rather than finding junctions near the track by rule.
- **Needed from skeleton-europe:** agree the `signals` field on corridor paths and in `RailLegDef`, have `skeleton-osm.mjs` fill it for tram corridors, and decide whether journey times absorb the waits.

## Found

- Working out the junctions when squares come or go takes up to about 50 ms at the viaduct (1,900 streets) on this machine; if it shows as a hitch on phones it can be done per square.
- The built squares carry each street in every square it touches, so long streets were drawn once a square; they're now drawn once.
- A route in one frame riding a line hundreds of kilometres off (Stockport to Paris: the Eurostar measured in Manchester's frame) still distorts that leg's length; it needs legs measured in their own frame.
- Lineside cabinets and steel are one mesh per line; cutting them into shared blocks added calls where many blocks are in view, so they stay per line.

## Suggestions

- Turning at junctions (each vehicle keeps to its own street), and other trams on the street waited for, not only the passenger's.
- Near trees per 500 m chunk (up to six meshes each) and the fine ground are the next biggest draw-call parts at Levenshulme, if more headroom is wanted.

## Process

1. **A reusable probe instead of scratch check groups.** *Waste:* to measure anything in the page (frame cost of the road traffic, waits at give-ways, which streets clash, one-way stats) I wrote a throwaway `tools/checks/zz-*.mjs`, rebuilt, ran it through `tools/check.mjs` and deleted it. That happened about eight times for this job, each about 3 minutes plus writing the harness. *Change:* `node tools/probe.mjs --from <id> --to <id> [--tier 0] [--at feature:<id>|lat,lon] [--rate n] [--seconds n] --eval '<expr per frame>' [--reduce max|sum|last]`. It would open the built page as the checks do (seeded, settled on `stats().world.pending`), run the expression every frame by the journey's clock and print JSON. *Saves:* most of the measuring time on any render job, and no stray check files. *Cost:* a small tool in the checks' area (data-cache now), sharing `open` and settle with `tools/check.mjs`.
2. **Run one part of a check group.** *Waste:* the roads group is six parts in `side(...)` and takes 20 minutes here and 40 on CI. Testing one part means running all of them or hand-copying it into a scratch group, which I did twice. *Change:* name the parts (`side({ viaduct, crossing, crossingTier0, oneWay, tram })`) and let `node tools/check.mjs roads:oneWay` run only those. CI could also shard by part, so the slowest group stops setting the run's length. *Saves:* 15+ minutes per local iteration on the big groups (roads, chain, stream), and a shorter CI run. *Cost:* a small change to `side` and `check-plan.mjs`'s timings, done once.
3. **Tier-0 checks shouldn't hang on live map tiles.** *Waste:* the tier-0 roads parts fetch OpenFreeMap tiles over the network. On CI one sometimes arrives late or not at all (the Kneippallee crossing with `streets: 0`), so a Check goes red that nothing in the change caused, and diagnosing it costs a 40-minute run. *Change:* have the checks serve the few z14 tiles they use from the raw store (or `test/fixtures/`), fetched once by a tool. Keep one separate check that the live service answers. *Saves:* flaky reds and their reruns. *Cost:* a fixture list to keep in step with the checks, and a little storage.

For the repository map: for a path, I'd want which check groups and parts cover it, and which docs sections describe it. For the world tiles, which lines' squares carry each format feature (M and S lines here), so a check can be pointed at regenerated lines without asking the owner.
