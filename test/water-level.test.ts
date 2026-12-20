// The water on squares made by rule, levelled in the ground (src/render/terrain.ts, Formation.addWater): a river's
// outline over a coarse model's terraces keeps one level, never climbing them: inside it the ground is the lowest of
// its shore round it, each shore height raised 2 cm a metre away, so it slopes no more than that and has no steps; and
// it's worked out again as more of the base comes in (rewater). node:test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Formation, RailLine } from '../src/render/terrain.ts';
import type { RouteDef } from '../src/sim/types.ts';

const route = { origin: { lat: 56.9, lon: -4.9 }, legs: [], places: {} } as unknown as RouteDef;
// a river 40 m wide running 600 m east, over ground in 1 m terraces every 100 m rising to the east (a coarse model's
// steps on a river falling 1 in 100)
const terraces = (x: number) => 50 + Math.floor(x / 100);
const river = [0, -20, 600, -20, 600, 20, 0, 20];

test('a river over terraces keeps one level, sloping gently, never climbing them', () => {
  const F = new Formation(route, new RailLine([]));
  F.baseAt = x => terraces(x);
  assert.deepEqual(F.addWater([river]), [0, -20, 600, 20]);
  let last = NaN, steepest = 0;
  for (let x = 20; x <= 580; x += 4) {
    const y = F.cut(x, 0, terraces(x));
    // (a terrace's step filled, no more than a metre)
    assert.ok(y <= terraces(x) + 1 + 1e-9, `at ${x} m the water (${y.toFixed(2)}) stands over the ground`);
    if (last === last) steepest = Math.max(steepest, Math.abs(y - last) / 4);
    last = y;
  }
  assert.ok(steepest <= 0.02 + 1e-6, `slopes ${steepest.toFixed(3)}`);
  // outside it the ground is left as it is
  assert.equal(F.cut(300, 60, terraces(300)), terraces(300));
});

test('the shores are read again as more of the base comes in', () => {
  const F = new Formation(route, new RailLine([]));
  let base = (_x: number) => 80;
  F.baseAt = x => base(x);
  F.addWater([river]);
  assert.ok(Math.abs(F.cut(300, 0, 90) - 80.4) < 0.01, String(F.cut(300, 0, 90)));
  // (a river bed well below its banks stays: the water is never raised more than a metre or so)
  assert.equal(F.cut(300, 0, 70), 70);
  base = x => terraces(x);
  assert.deepEqual(F.rewater(0, 0, 100, 100), [0, -20, 600, 20]);
  assert.ok(F.cut(300, 0, 90) < 55, String(F.cut(300, 0, 90)));
});
