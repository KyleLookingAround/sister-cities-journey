# pipeline

What the pipeline stream owns (docs/OWNERS.md has the rules; the owning stream edits this file, and a change of owner is the coordinator's).

| Area | Owner | Paths |
| --- | --- | --- |
| Checks, CI and landing | pipeline (the data-cache session, from process, 7 December 2026) | `tools/check.mjs`, `tools/check-plan.mjs`, `tools/check-summary.mjs`, `tools/throttle.mjs`, `tools/green.mjs`, `tools/land.mjs`, `tools/flakes.mjs`, `tools/smoke.mjs`, `tools/rules.mjs`, `tools/generate.mjs`, `tools/whats-new.mjs`, `tools/json-merge.mjs`, `.github/**`, `.gitattributes`, `.githooks/**`, editor settings, `docs/STREAM-BRIEF.md`, `docs/OWNERS.md` (a check group's assertions belong to the area it covers; its harness to process), `tools/guard.mjs`, `tools/build.mjs`, `test/landing.test.ts`, `test/check-plan.test.ts`, `test/guard.test.ts`, `test/json-merge.test.ts`, `test/whats-new.test.ts` |
