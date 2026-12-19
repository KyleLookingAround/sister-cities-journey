# trams

Transit and road traffic: trams, metros, buses, ferries, the suspension railway, the other trains, and the cars on the streets.

## Status

- Trams, metros, the Schwebebahn, buses and the Mersey Ferry ride by rule from the transit runs (GB, DE, FR), with low-floor stops, the best seat at the front and a metro hall style per pack.
- Journeys of several legs never wait for a train that has gone; London Euston to Paris walks to St Pancras.
- Road traffic on OpenStreetMap's streets: one draw call, a queue on both sides of every level crossing while it's down, waits behind the passenger's tram where it shares a street; parked cars in car parks and at residential kerbs, clear of the track; the same at tier 0 from the open map tiles (car parks there wait on parking aisles from tier 0's tiles, asked of world-on-device).
- Junctions for the road traffic, by rule at both tiers: traffic lights (the map's, or by rule where two main roads cross at tier 0) with two stages and all red, giving way to the greater road elsewhere, queues that move up and off in turn; overlaps where streets cross at the viaduct down from 35 frames in 200 to none in 160. One-way streets: traffic only their way (two lanes a lane apart where wide, one down the middle where narrow) and kerbside cars facing it, at tier 0 from the open map tiles now and on built lines once junctions' M lines are in the bucket.
- The passenger's tram waits at the street's lights: 12 tram corridors given theirs (6 to 23 sets each, Nuremberg's tram 8 the most), the seeded wait 4 to 40 s at a red, the timetables carrying 14 s a set.
- The other trams drawn on a tram line stop at the junctions' lights (every junction a tram runs through has them) and keep behind the tram ahead; the one ahead of the passenger's own is kept ahead of it.
- Levenshulme desktop-high given back 82k triangles (track bed, shoulders and far rail heads on every third frame).
- The roads and chain check groups made robust on slow machines (CI's runners are 2.3 to 2.5 times the reference): bounded settles, counted looks by the journey's clock, waits for the page's load and sim before evaluating.

## Next

1. Done: the passenger's tram waits at the street's lights (agreed with skeleton-europe: `streetSignals` on the path and leg, the run times carrying 14 s a set).
2. Done: the road's lights turned to match the passenger's tram's waits (its stage red while it stands; 43 of 43 frames in the check). Next: its keeping behind the tram ahead in the sim (`planDay`, as trains held outside the terminus are).
3. Done: the window seat on every tram and the Schwebebahn faced a blank wall (the round nose, 2.2 m, was longer than a tram's 1.6 m cab, so the front row sat in it, where no window is drawn); a tram's nose of its own (1.5 m) puts it under its window (test/tram-windows.test.ts).
4. From area review via cities: Paris Métro 6 has no world squares round its underground stretch (Étoile, Kléber, Boissière: bare ground from Outside), so the rating's world check fails it; its squares are probably made only along the open-air part.
5. The M and S lines on built lines once junctions has uploaded them: a one-way check there, and lights from the map.
6. Turning at junctions.

## Found

- **Seen by architecture, 19 December, for you**: on CI (run 50364714988, a 1.31× slow runner) "roads: vehicles queue at the traffic lights" failed with no lights within 350 m for the whole 20-second look (80 frames, lights 0, red 0). It passed locally the day before on the same code and data. The lights round the viaduct only come within reach once the train moves during the look, so a wait for them before it starts doesn't work (I tried it). If it recurs, the look could run on, counted, until lights have come within reach, and say so when they never do. The retry now runs where the usual time and a fifth is left, so a one-off like this gets its second try.
- **Changed in your check by architecture, 18 December (the coordinator asked, you weren't running)**: `tools/checks/roads.mjs`, at the Kneippallee crossing, now waits for the street over the crossing (within 8 m) for 30 s, or 90 s at tier 0, stretched by the runner's slowness (`slow`). If it never comes in, it fails as "the streets over the Kneippallee crossing came in (they never arrived …)", and the vehicles at it aren't judged. A slow runner (1.42×) had read the missing streets as 0 vehicles; its second try then ran the shard past its 75-minute limit, and the job was cancelled. tools/check.mjs now stops a failed unit's second try before the job's limit (`CHECK_DEADLINE`, set by the shard job's first step), and doesn't begin it with less than the unit's usual minutes and a fifth left.
**Your renderer files moved (architecture, job 5, 15 December 2026).** `src/render/traffic.ts`, `bus.ts`, `roads.ts` and `road-junctions.ts` are now in `src/render/traffic/` (with `tram-hold.ts`). The imports, the checks' `Covers:` lines, the docs and your owners row follow, and the built site is the same file for file; `git log --follow` keeps their history.

**Unused exports deleted (world-on-device's audit, 14 December 2026).** Nothing imported or called `countryPack` (src/sim/borders.ts; `drivesLeft` beside it stays), so they're gone (knip `--include exports`, landed in 0f07cc32). Bring one back from git if it's wanted again.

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
