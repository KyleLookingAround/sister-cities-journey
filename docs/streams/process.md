# process

Serves: R10 (the first shareable release: checks, CI and landing)

Handed over on 7 December 2026 from the process session (now the sound stream, `docs/streams/sound.md`) to the pipeline stream (the data-cache session). This file is the newcomer's guide; the sound session answers questions about it.

## Status

Everything below is live on main.

- **Check** (`.github/workflows/check.yml`): on a push to `stream/**`, a plan job (`tools/check-plan.mjs`) picks the browser groups the changes since the merge-base with the coordinator branch can break (each group's `Covers:` line; perf, perf-desktop, ride, slice and start always; none for docs alone) and how many shards they need (about 15 reference minutes each, at most 10); the coordinator branch and any run by hand run every group. One build shared as an artifact, the shards on Ubuntu 24.04 with Inter installed, a summary job (`tools/check-summary.mjs`). `fresh` warns when a stream branch is more than five `src/` commits behind.
- **Land** (`.github/workflows/land.yml`, `tools/land.mjs`, tested in `test/land.test.ts`): after every Check, main moves to the newest commit on the coordinator branch's own line whose full Check is green; then, unless a Check is running on the coordinator's head, one round lands every green stream head that merges cleanly (git merge-tree) and last met the coordinator branch within 60 first-parent commits, as real merge commits, with one dispatched full Check for the round. `LAND=off` (a repository variable) stops it.
- **The harness** (`tools/check.mjs`): a calibration scene sets SLOW, which stretches every timeout; `CHECK_THROTTLE=<n>` (`tools/throttle.mjs`) slows every page's CPU to reproduce a slow runner; outside tiles cached per run; a page that navigates under a read is read again; `node tools/green.mjs [sha]` prints a commit's Check verdict.

## Traps

- **Land runs from main only.** GitHub runs a `workflow_run` workflow from the default branch, so a change to `land.yml` or `tools/land.mjs` does nothing until it's on main, and a change to the landing rule can't land itself under the old rule (land it by hand). Try changes with `node tools/land.mjs sweep --dry-run` (reads the live repo, pushes nothing) and `test/land.test.ts` (a throwaway origin, `LAND_NO_DISPATCH`).
- **Pushes made with the workflow's token start no workflow.** Land therefore dispatches `check.yml` on the coordinator branch after a round and `deploy.yml` on main after moving it. If a dispatch fails, nothing else notices: the next Land run's sweep still moves main once some full run is green.
- **Main only takes commits on the coordinator branch's first-parent line** with a green Check run of their own on that branch (`fullGreen`). Landed stream commits are ancestors of the coordinator's head through the second parent; never move main to one (a stream run is partial). `landMain` checks this; keep it.
- **The hold.** No round lands while a Check run on the coordinator's head is queued or running (`fullRunning`). A Check that hangs on the coordinator branch therefore stalls landing until it ends (its job limit is 120 minutes); cancel it by hand if it's stuck.
- **Concurrency.** A stream branch's newer push cancels its running Check (and GitHub keeps only one pending run per group); the coordinator branch's runs each get their own group and are never cancelled. Land's own group queues and never cancels.
- **Partial clones.** The plan and Land jobs check out with `filter: blob:none`; merge-tree and commit-tree fetch the blobs they need lazily with the job's token.
- **MINUTES** (in `tools/check-plan.mjs`) balance the shards and set each group's limit (3 × minutes × SLOW). A new group not listed counts as 8 and the summary names it; paste the measured values from a run's summary. Too low a figure stops a group by its limit (roads did at 3).
- **Calibration.** REF_MS (900) is an unloaded 4-core web session. CPU throttling doesn't slow SwiftShader's GPU process, so `CHECK_THROTTLE=6 CHECK_SIDE=1` is about the slowest CI runner (x2.3 to x4.6 seen).
- **Things a check reads too soon on a slow runner** were the commonest flake: a state that fades over frames, a timer on the clock (the Home Screen hint's 14 s, the picker's 8 s Undo), a setting saved a moment later. Wait for the state with `page.waitForFunction`; count what happens rather than catching it in the act.
- **Fonts and tiles in CI.** The shards install Inter for `system-ui` (`.github/fonts/`); without it DejaVu Sans made false HUD overlaps. Hosted tiles come from a free Supabase bucket that answers 429 to bursts; the harness caches them per run and doesn't count a 429 as a page error.

## Next

- Watch how often a round's full run goes red now that branches land without re-merging (the Land summary's `RED` line names what landed since main), and whether 60 commits is the right reach.
- Rebalance MINUTES from the summaries when shards drift; camera is still a 20-minute group of its own and could be split as layout and perf were.
- The Pages publish still deploys a hand push to main without a Check; at the first release make it wait (or dispatch only from Land).

## Found

- Vite's `json.stringify` took the build from 7 GB and two minutes to 1.5 GB and 40 s; keep it.
- `ubuntu-latest` is 26.04, where Playwright 1.56's Chromium won't install: pin `ubuntu-24.04`.
- `usedJSHeapSize` without `--enable-precise-memory-info` and a collection first counts whatever garbage the run holds (368 MB and 803 MB for one build).

## Suggestions

- At the first release, make the Pages publish wait for the Check run on main.
