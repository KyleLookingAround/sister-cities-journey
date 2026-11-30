# process

## Status

30 November 2026: the Check workflow (every push to `stream/**`, the coordinator's branch and `main`: rules, tests and the build once, then the browser groups in eight parallel jobs balanced by time, a job summary with failures and perf numbers, and a `fresh` job that fails a stream branch more than five `src/` commits behind the coordinator's); timeouts stretched by a calibration at the start of each run; What's new as one file per entry and coverage generated at build time; a JSON merge driver for the packs and the network's index; `docs/OWNERS.md`.

## Next

Rebalance the shards (MINUTES in tools/check.mjs) from the first full CI runs; fold in the golden views job (stream/review-tools) as its own non-blocking workflow.

## Found

The Vite build needed over 7 GB on the coordinator's branch (more than the Pages workflow's 6 GB) because large JSON was parsed as object literals; Vite's `json.stringify` brings it to 1.5 GB and 10 s, and the page parses it faster too. `ubuntu-latest` is Ubuntu 26.04, where Playwright 1.56's Chromium won't install: workflows that run a browser pin `ubuntu-24.04`.

## Suggestions

- At the first release, make the Pages publish wait for the Check run on `main`.
- The repository is private, so every Check run spends Actions minutes (the build plus eight browser jobs per push); if minutes run short, run only the groups a push can break on `stream/**` (`tools/check.mjs --changed <merge-base>`) and everything on the coordinator's branch.
