# pipeline

Checks, CI and landing (`docs/OWNERS.md`), taken over from process on 7 December 2026. Pushed from `stream/streaming`.

## Status

7 December 2026: landing no longer waits on an unrelated Check. A Check run that Land starts with its own token starts no workflow when it ends (GitHub's rule against runs starting runs), so every full Check that Land dispatched ended without a Land run: main moved only when some stream's Check happened to end later (d6d3514 green at 05:41, main still at cd397f6 until Land was run by hand at 05:46). Now the coordinator branch's Check starts Land from its last job with its verdict and run id (the run, still finishing, isn't taken for a full Check running), and Land also sweeps on a push to the coordinator branch and every quarter of an hour (test/land.test.ts).

## Next

1. A full Check under 15 minutes of wall clock: measure where the time goes (queueing, install, build, browser download, each group), more shards balanced by measured time, caching, the build made once and shared, nothing run twice.
2. A failed group run once more in the same job; green but named flaky if it then passes, with a count per check in the daily digest and its owning stream told.
3. After a publish, a smoke check of the live site (the page loads, the default journey starts, the build's commit matches), in the summary.
4. A red full Check on the coordinator branch names the landing that most likely caused it (the failed groups against each landing's changed paths, by check-plan).

## Found

## Suggestions

## Process

1. **A full Check that runs only what the round changed.** Waste: every round's full Check runs all 32 groups (about 200 reference minutes, 245 runner-minutes) even when the round brought in docs and one area's files, and a busy hour has two full runs plus every stream's push competing for about 30 runners, so runs queue for minutes before starting (06:20 to 06:27 for one, 7 December). Change: on the coordinator branch, run the groups the changes since main can break (`tools/check-plan.mjs --changed main`, the same Covers: lines a stream push uses) plus ALWAYS, and every group once a day and whenever the harness or the build changed. Saves: most of a round's runner time, so queues shorten for everyone. Risk: a group whose Covers: line misses a file it depends on can let a fault through for up to a day; the repository map's import graph (area-review, `tools/where.mjs --gaps`: 23 src files today no Covers: line names) closes most of that.
2. **Golden views only on the coordinator branch and by hand.** Waste: Golden views runs beside Check on every stream push that can change the page, holding a runner each (some for 50 minutes), and its report is read rarely on stream branches. Change: run it on the coordinator branch after each round and by hand on a stream when its owner wants the comparison (`workflow_dispatch`). Saves: one runner per stream push. Risk: a look change is seen after it lands rather than before; the round's report still shows it within the hour.
3. **The repository map answering "which checks, which owner, which docs" for a path.** Waste: before changing a shared file I read OWNERS.md, the groups' Covers: lines and the docs by hand to find who to tell and what to run. Change: `tools/where.mjs <path>` (area-review's map) as the first step in the stream brief, with check-plan exporting what it needs (`SETS`, done). What I'd want it to answer: the owner, the groups that run for a change to the path (as check-plan picks them), the groups that would if selection followed imports, the docs and decisions that describe it, and its importers. Cost: keeping the map generated; it reads the same sources, so it can't drift.
