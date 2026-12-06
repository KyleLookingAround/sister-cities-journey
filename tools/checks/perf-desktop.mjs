// The frame's cost on a desktop on High with its shadows (1440x900), at the same moments and against the same budgets as
// the perf group, which checks the phone: split from it so each fits a CI shard.
// Covers: src/render/** src/main.ts src/data/world/** src/data/terrain/** src/data/regions/** src/data/network/** src/data/routes/** tools/perf.mjs tools/checks/perf.mjs
import { run } from './perf.mjs';

export default async function (h) { await run(h, ['desktop-high']); }
