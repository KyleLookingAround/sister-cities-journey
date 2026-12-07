// A share of the journey pages' planning (tools/pages/build.mjs): for each pattern given, its run planned end to end
// once and each of its pairs summed up (tools/pages/facts.mjs journeyFacts), sent back as plain facts in order.
import { parentPort, workerData } from 'node:worker_threads';
import { loadNetwork, planned, journeyFacts } from './facts.mjs';

const N = await loadNetwork({ ride: false }), out = [];
for (const { p, pairs } of workerData.jobs) {
  const pat = N.net.patterns[p], n = pat.calls.length, base = planned(N, pat.calls[0].place, pat.calls[n - 1].place);
  for (const [a, b] of pairs) { const f = journeyFacts(N, a, b, base); if (f && f.distanceKm >= 0.5) out.push({ ...f, slug: `${a}-to-${b}` }); }
}
parentPort.postMessage(out);
