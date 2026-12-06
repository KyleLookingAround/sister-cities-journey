# process

## Status

6 December 2026: landing by rule (`.github/workflows/land.yml`, `tools/land.mjs`): a stream branch green at its head that holds the coordinator's head is merged into the coordinator branch, a full Check runs there, and main follows when that's green; the off switch is the repository variable `LAND=off`. Stream branches run only the groups their changes can break (`tools/check-plan.mjs`, from each group's Covers: line), in as few jobs as they need; the coordinator's branch runs everything. `node tools/green.mjs [sha]` prints the Check verdict for an exact commit. Before that: the Check workflow, timeouts calibrated to the machine (and `CHECK_THROTTLE` to reproduce a slow one), generated coverage and What's new, the JSON merge driver, `docs/OWNERS.md`.

## Next

Splitting `src/main.ts` into per-concern modules, when the coordinator says (many branches are in flight). Watching the first landings: that a landing's dispatched Check on the coordinator branch starts, and that a Land run follows it to move main.

## Found

- In CI, eight shards loading the same hosted tiles for every page drew 429s from the free Supabase host; a check run now fetches each outside tile once, four at a time (tools/check.mjs, cacheExternal), and a 429 isn't counted as a page error (the page asks again).
- An Ubuntu runner draws `system-ui` in DejaVu Sans, far wider than a phone's own font, so the HUD overlapped at 740x360 there only; the browser jobs install Inter as the web sessions have it (`.github/fonts/`).
- The perf group alone outran a CI job on a 2-core runner, so the desktop half is its own group, `perf-desktop`.
- Waits that were fixed wall-clock times broke on slow runners (a calibration of x3.5 seen): the picker's Undo (8 s on the clock) and the stream group's wait for the journey fetched ahead; both now hold on slow machines.
- The Vite build needed over 7 GB on the coordinator's branch (more than the Pages workflow's 6 GB) because large JSON was parsed as object literals; Vite's `json.stringify` brings it to 1.5 GB and 10 s, and the page parses it faster too (the coordinator took it into the branch on 5 December).
- `ubuntu-latest` is Ubuntu 26.04, where Playwright 1.56's Chromium won't install: workflows that run a browser pin `ubuntu-24.04`.

## Suggestions

- At the first release, make the Pages publish wait for the Check run on `main`.
- The repository is private, so every Check run spends Actions minutes (the build plus ten browser jobs per push); if minutes run short, run only the groups a push can break on `stream/**` (`tools/check.mjs --changed <merge-base>`) and everything on the coordinator's branch.
