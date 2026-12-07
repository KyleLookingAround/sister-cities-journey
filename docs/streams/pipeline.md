# pipeline

Checks, CI and landing (`docs/OWNERS.md`), taken over from process on 7 December 2026. Pushed from `stream/streaming`.

## Status

7 December 2026:
- **Landing no longer waits on an unrelated Check.** A Check run that Land starts with its own token starts no workflow when it ends (GitHub's rule against runs starting runs), so every full Check that Land dispatched ended without a Land run: main moved only when some stream's Check happened to end later (d6d3514 green at 05:41, main still at cd397f6 until Land was run by hand at 05:46). Now the coordinator branch's Check starts Land from its last job with its verdict and run id, and Land also sweeps on a push to the coordinator branch and every quarter of an hour (test/land.test.ts). It takes effect once it reaches main: the first time, Land may need running by hand.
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
5. Then roadmap card R3, the Daily journey checked the day before.

## Found

## Suggestions

## Process

1. **A full Check that runs only what the round changed.** Waste: every round's full Check runs all 32 groups (about 200 reference minutes, 245 runner-minutes) even when the round brought in docs and one area's files, and a busy hour has two full runs plus every stream's push competing for about 30 runners, so runs queue for minutes before starting (06:20 to 06:27 for one, 7 December). Change: on the coordinator branch, run the groups the changes since main can break (`tools/check-plan.mjs --changed main`, the same Covers: lines a stream push uses) plus ALWAYS, and every group once a day and whenever the harness or the build changed. Saves: most of a round's runner time, so queues shorten for everyone. Risk: a group whose Covers: line misses a file it depends on can let a fault through for up to a day; the repository map's import graph (area-review, `tools/where.mjs --gaps`: 23 src files today no Covers: line names) closes most of that.
2. **Golden views only on the coordinator branch and by hand.** Waste: Golden views runs beside Check on every stream push that can change the page, holding a runner each (some for 50 minutes), and its report is read rarely on stream branches. Change: run it on the coordinator branch after each round and by hand on a stream when its owner wants the comparison (`workflow_dispatch`). Saves: one runner per stream push. Risk: a look change is seen after it lands rather than before; the round's report still shows it within the hour.
3. **The repository map answering "which checks, which owner, which docs" for a path.** Waste: before changing a shared file I read OWNERS.md, the groups' Covers: lines and the docs by hand to find who to tell and what to run. Change: `tools/where.mjs <path>` (area-review's map) as the first step in the stream brief, with check-plan exporting what it needs (`SETS`, done). What I'd want it to answer: the owner, the groups that run for a change to the path (as check-plan picks them), the groups that would if selection followed imports, the docs and decisions that describe it, and its importers. Cost: keeping the map generated; it reads the same sources, so it can't drift.
