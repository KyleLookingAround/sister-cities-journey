# pipeline

Checks, CI and landing (`docs/OWNERS.md`), taken over from process on 7 December 2026. Pushed from `stream/streaming`.

## Status

13 December 2026:
- **Plymouth to Inverness on Fast 3G reaches the start screen in about 48 s here, from about 118 s** (4.8 MB before it, from 6.3 MB; the budget unchanged at 92 s): the built lines in another frame no longer fetched (`needs`), only the journey's countries' transit runs before the start, and three whole-track scans in the route's build and the wall art replaced by grids (docs/DESIGN.md, Loading). The stream check's failed-download wait stretched once, not twice (open's pages already scale it).

7 December 2026 (evening):
- **The journey pages' pictures render in their own workflow** (`.github/workflows/pictures.yml`, the coordinator's decision): by hand and nightly at 01:41 UTC on main, the game built once, 4 shards each rendering its share within 35 minutes (`--shard i/4`, the pages stream's flag; each shard's dist is thrown away), and one job saving the shards' new pictures into a single cache under a key of its own, the newest of which the publish restores; the publish then places what's cached and renders at most 20 in 5 minutes. A publish whose pictures step overran its job was cancelled five times in a row earlier the same day: every workflow's step limits are now tested against their job's (`test/workflows.test.ts`), and a cancelled or failed publish is said in green.mjs for main, in every Land summary and at the top of the digest.

7 December 2026:
- **No more starving the landings.** Nothing landed from 05:07 to past 08:00: six pushes by hand to the coordinator branch (one line of public/sw.js, five of docs) each started a full Check on the new head, and a round was held whenever one ran there. Now only a landing round's own run holds the next round (a commit pushed by hand never does, so a ready branch waits at most for the round's run in flight); the coordinator branch's Check runs only the groups the changes since main can break, so docs alone run no browser group and turn green in minutes, and main follows; every group still runs nightly (Land starts it at 03:23 UTC, and a nightly failure names the landings it let through and the group whose Covers line should have caught them), when the harness or the build changed, and by hand with `full`. Golden views run on the coordinator branch (Land starts them after each round) and by hand, no longer on every stream push. test/landing.test.ts replays the morning.
- **Landing no longer waits on an unrelated Check.** A Check run that Land starts with its own token starts no workflow when it ends (GitHub's rule against runs starting runs), so every full Check that Land dispatched ended without a Land run: main moved only when some stream's Check happened to end later (d6d3514 green at 05:41, main still at cd397f6 until Land was run by hand at 05:46). Now the coordinator branch's Check starts Land from its last job with its verdict and run id, and Land also sweeps on a push to the coordinator branch and every quarter of an hour (test/landing.test.ts). It takes effect once it reaches main: the first time, Land may need running by hand.
- **Full runs, before:** 34 to 50 minutes of wall clock, about 245 runner-minutes: setup and the build 1.5 minutes, then ten shards of 14 to 48 minutes, balanced on old minutes; perf-desktop measured its nine pages one after another (31 to 47 minutes on one shard).
- **First try, 20 shards with parts split by page index (834a1ba):** green, but 46 minutes of wall clock: shards queued up to 16 minutes for a runner in a busy hour (about 30 jobs running across the repository), and parts came out uneven (camera's desktop page 30.7 minutes on a x1.65 runner, perf-desktop's default page 22.8, stream's times 15.9).
- **Now (afeb1dd, run 47772661320):** camera's desktop scenario is two pages, perf pages hold at most four moments, stream's times and its rides are separate parts, parts carry their own measured minutes (PART_MINUTES), and a full run is 16 shards of about 12 reference minutes. Green, 36 minutes of wall clock: build 2, shards 11 to 24 minutes (the longest on a x1.69 runner), little queueing, about 270 runner-minutes (the extra shards' setup, about 1.3 minutes each).
- **Under 15 minutes isn't reachable by sharding alone:** runners run 1.0 to 1.8 times slower than the reference, so a 12-minute shard is up to 22 minutes, and the shared pool of about 30 runners queues 20 shards for up to 16 minutes in a busy hour. Halving the shards' size again would need about 30 of them. What would get there is running less: a full Check that runs only the groups a round's changes can break (Process, 1).
- **Flakes, the red culprit and the live site:** a failed group runs once more (green but named under Flaky, counted per check in the digest, `tools/flakes.mjs`); a red full Check's Land summary names the groups that failed and the most likely landing; after a publish, `tools/smoke.mjs` checks the live site serves the commit, loads and starts the default journey.

## Next

1. Watch the first rounds once this reaches main: Land started by the coordinator branch's Check, on a push and on the quarter hour; a flaky group named; a red run's culprit; the smoke check after a publish.
2. A weekly look back (`tools/retro.mjs`, the coordinator, 7 December): from main over 7 days, per stream and overall: commits, lines, the share that are fixes, hotspots, reverts and fixes within 48 hours of a landing, red full Checks and their causes, flaky checks, green-to-main time; and questions for the coordinator.
3. A review pack per landing round (`tools/review-round.mjs`): each landing's diff summary by owning area, the risky parts first (sim and save shape, src/app, the service worker, backend calls, tools that write or delete stored data, loosened checks or budgets).
4. Hold what can be held of the brief's "Fixing and finding" cheaply: e.g. a warning when a commit fixes src and touches no test or check.
5. Conflicts that are avoidable by rule (the coordinator, 7 December): a golden reference JPEG re-accepted by two streams (a merge rule for `tools/golden/*.jpg` that takes either side and marks the view for the next Golden views run); rows added to the same docs table by two streams (a union merge, or one file per entry). Telling a stream it conflicts: done (its Check's summary and `tools/green.mjs` say so).
6. Owners for the unowned files the repository map finds (about 160, mostly tools), proposed by area for the coordinator to confirm.
7. Then roadmap card R3, the Daily journey checked the day before.

## Plan: data out of the bundles (13 December 2026, for the coordinator before building)

**Measured** (this build; Fast 3G with 4x CPU for parse times):
- `src/data` is 149 MB in git (network 110 MB, of it the skeleton 72 MB; regions 28 MB); the pack is 153 MB.
- The page's data reaches it as JS chunks through `import.meta.glob`: about 4,600 files in `dist/assets`. The boot chunk (209 KB gz) holds `network.json` and a map of 2,877 data loaders (316 KB raw); the game's main chunk (564 KB gz, 2.26 MB raw) is 1.73 MB of JSON literals, mostly the culture packs and spots, which are eager (`src/app/packs.ts`) and so fetched before every start screen, Stockport's too.
- Parse time is not the reason: the skeleton index as a JS chunk takes 120 to 170 ms at 4x CPU, the same JSON with `JSON.parse` 90 to 120 ms (`response.json()` 195 to 250 ms). Vite already writes large JSON as `JSON.parse('…')`. The cost is bytes fetched before the start screen, the loader map in the first script, and git.
- Chunks are already content-hashed and kept by the service worker.

**Steps, each landing green with before and after (bytes and Fast 3G time for Stockport to Piccadilly and Plymouth to Inverness):**
1. **Packs and spots lazy, by place.** The packs a journey's countries and regions match, and its region's spots, fetched with the journey (before the start screen, as the network's files are), not compiled into the game. Expect about 400 KB gz off every start. Tests keep reading the files from disk.
2. **Data as fetched assets with one manifest.** Each data file emitted as a hashed static asset (`?url`), the loaders replaced by one generated manifest (`id → hashed URL`, fetched or inlined small), so the first script carries no loader map; fetched with `fetch` and `JSON.parse`; the service worker caches them as now. One loader module for the page; the tests' loader (test/skeleton-net.ts, test/net.ts) reads the same paths from disk, so the seeded sim needs no network.
3. **Compact coordinates where they pay.** Tracks and skeleton line bodies as quantised, delta-encoded binary (1e-6 degrees), measured against gzipped JSON first; only where it saves more than a fifth. The format is mine; when it loads is shared with world-on-device and architecture.
4. **Stop committing generated data, going forward.** Files the tools build from the raw store (the skeleton, transit runs, tracks, region tiles) built in a Data workflow from `raw/`, published as a versioned bundle; a committed `data/version.json` pins its hash. `npm run data` fetches it into `src/data` once (CI caches it by that hash), and the build and tests read from disk as now. Old history stays; files are removed from the tree only once the bundle is the source.

**Needs the owner's word before step 4:** where the built bundle lives. The bucket's `raw/` prefix is for raw sources only; a `data/` prefix in the same public bucket (open-licensed data only) or GitHub release assets are the two options without a new service. Step 4 also changes how a fresh clone starts (one `npm run data`).

**Agreed with others:** world-on-device for the squares' format and builder; architecture for when heavy view parts load. I'll message both before step 2.

## Found

## Suggestions

## Process

1. **A full Check that runs only what the round changed.** Waste: every round's full Check runs all 32 groups (about 200 reference minutes, 245 runner-minutes) even when the round brought in docs and one area's files, and a busy hour has two full runs plus every stream's push competing for about 30 runners, so runs queue for minutes before starting (06:20 to 06:27 for one, 7 December). Change: on the coordinator branch, run the groups the changes since main can break (`tools/check-plan.mjs --changed main`, the same Covers: lines a stream push uses) plus ALWAYS, and every group once a day and whenever the harness or the build changed. Saves: most of a round's runner time, so queues shorten for everyone. Risk: a group whose Covers: line misses a file it depends on can let a fault through for up to a day; the repository map's import graph (area-review, `tools/where.mjs --gaps`: 23 src files today no Covers: line names) closes most of that.
2. **Golden views only on the coordinator branch and by hand.** Waste: Golden views runs beside Check on every stream push that can change the page, holding a runner each (some for 50 minutes), and its report is read rarely on stream branches. Change: run it on the coordinator branch after each round and by hand on a stream when its owner wants the comparison (`workflow_dispatch`). Saves: one runner per stream push. Risk: a look change is seen after it lands rather than before; the round's report still shows it within the hour.
3. **The repository map answering "which checks, which owner, which docs" for a path.** Waste: before changing a shared file I read OWNERS.md, the groups' Covers: lines and the docs by hand to find who to tell and what to run. Change: `tools/where.mjs <path>` (area-review's map) as the first step in the stream brief, with check-plan exporting what it needs (`SETS`, done). What I'd want it to answer: the owner, the groups that run for a change to the path (as check-plan picks them), the groups that would if selection followed imports, the docs and decisions that describe it, and its importers. Cost: keeping the map generated; it reads the same sources, so it can't drift.

## Ideas

- The start screen's journey card names the places it passes that a player can see from the train (from the route's landmarks and their side), serving the start screen card.
