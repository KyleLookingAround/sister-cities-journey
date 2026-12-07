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
