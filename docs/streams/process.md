# process

## Status

5 December 2026: the Check workflow runs on every push to `stream/**`, the coordinator's branch and `main` (rules, tests and the build once, then 26 browser groups in eight jobs balanced by time, about 40 minutes a shard on a 2-core runner; a job summary with failures, perf numbers and measured minutes; `fresh` fails a stream branch more than five `src/` commits behind the coordinator's). Timeouts stretch by a calibration at the start of each run, times the pages side by side. What's new is one file per entry; coverage is generated at build time; the packs and the network's index merge by key and id; `docs/OWNERS.md` lists who owns what.

## Next

Rebalance the shards (MINUTES in tools/check.mjs) when the summary's measured minutes drift; fold in the golden views job (stream/review-tools) as its own non-blocking workflow.

## Found

- In CI, eight shards loading the same hosted tiles for every page drew 429s from the free Supabase host; a check run now fetches each outside tile once, four at a time (tools/check.mjs, cacheExternal), and a 429 isn't counted as a page error (the page asks again).
- An Ubuntu runner draws `system-ui` in DejaVu Sans, far wider than a phone's own font, so the HUD overlapped at 740x360 there only; the browser jobs install Inter as the web sessions have it (`.github/fonts/`).
- The perf group alone outran a CI job on a 2-core runner, so the desktop half is its own group, `perf-desktop`.
- Waits that were fixed wall-clock times broke on slow runners (a calibration of x3.5 seen): the picker's Undo (8 s on the clock) and the stream group's wait for the journey fetched ahead; both now hold on slow machines.
- The Vite build needed over 7 GB on the coordinator's branch (more than the Pages workflow's 6 GB) because large JSON was parsed as object literals; Vite's `json.stringify` brings it to 1.5 GB and 10 s, and the page parses it faster too (the coordinator took it into the branch on 5 December).
- `ubuntu-latest` is Ubuntu 26.04, where Playwright 1.56's Chromium won't install: workflows that run a browser pin `ubuntu-24.04`.

## Suggestions

- At the first release, make the Pages publish wait for the Check run on `main`.
- The repository is private, so every Check run spends Actions minutes (the build plus eight browser jobs per push); if minutes run short, run only the groups a push can break on `stream/**` (`tools/check.mjs --changed <merge-base>`) and everything on the coordinator's branch.
