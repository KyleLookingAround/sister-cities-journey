// The renderer's systems (src/render/system.ts): a system timed in two places a frame adds them, each frame's total folds
// into a running mean, and its budget's draw calls and triangles are the perf report's rows for its own top-level groups,
// the rest as `other`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SYSTEMS, SystemClock } from '../src/render/system.ts';

test('a system timed twice a frame adds them, and the frames fold into a running mean', () => {
  let now = 0; const real = performance.now; (performance as { now: () => number }).now = () => now;
  try {
    const c = new SystemClock();
    for (let f = 0; f < 400; f++) {
      c.frame();
      c.begin('traffic'); now += 1; c.end();
      c.begin('line'); now += 3; c.end();
      c.begin('traffic'); now += 2; c.end();
    }
    c.frame();
    const r = c.report({ calls: 0, triangles: 0, rows: [], shadow: { calls: 0, triangles: 0 } });
    assert.equal(r.find(b => b.name === 'traffic')!.ms, 3);
    assert.equal(r.find(b => b.name === 'line')!.ms, 3);
    assert.equal(r.find(b => b.name === 'sound')!.ms, 0);
    // an end with no begin is let go
    c.end();
  } finally { (performance as { now: () => number }).now = real; }
});

test("a system's calls and triangles are its own groups' rows; the rest are other's", () => {
  const c = new SystemClock();
  const r = c.report({ calls: 9, triangles: 900, shadow: { calls: 0, triangles: 0 }, rows: [
    { key: 'line/rail', meshes: 1, calls: 3, triangles: 300 }, { key: 'line/ballast', meshes: 1, calls: 1, triangles: 100 },
    { key: 'world/ground', meshes: 1, calls: 2, triangles: 200 }, { key: 'road-traffic/car', meshes: 1, calls: 1, triangles: 100 },
    { key: 'Mesh/sky', meshes: 1, calls: 2, triangles: 200 },
  ] });
  const by = Object.fromEntries(r.map(b => [b.name, [b.calls, b.triangles]]));
  assert.deepEqual(by.line, [4, 400]); assert.deepEqual(by.ground, [2, 200]); assert.deepEqual(by.traffic, [1, 100]); assert.deepEqual(by.other, [2, 200]);
  assert.equal(r.length, SYSTEMS.length + 1);
});
