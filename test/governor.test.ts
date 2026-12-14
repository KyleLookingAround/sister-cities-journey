// The resolution governor (src/app/governor.ts): a long slow spell steps the pixel ratio down a notch, a short one or a
// fast rate doesn't, it waits after each step, never goes below 1 or above the settings' or the device's cap, and
// never steps back up. node:test, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Governor } from '../src/app/governor.ts';

/** The governor told the same rate once a second for `secs` seconds from `t0`: the ratios it stepped to. */
function run(g: Governor, fps: number | null, secs: number, t0 = 0): number[] {
  const out: number[] = [];
  for (let s = 0; s <= secs; s++) { const r = g.update(t0 + s * 1000, fps); if (r !== null) out.push(r); }
  return out;
}

test('a fast rate keeps the sharpest', () => {
  assert.deepEqual(run(new Governor(2, 3), 60, 60), []);
});

test('a short slow spell keeps it too', () => {
  const g = new Governor(2, 3);
  assert.deepEqual(run(g, 25, 5), []);
  assert.deepEqual(run(g, 60, 5, 6000), []);
});

test('a long slow spell steps down a notch at a time, waiting between, and stops at 1', () => {
  const g = new Governor(2, 3);
  assert.deepEqual(run(g, 25, 120), [1.5, 1.25, 1]);
  assert.equal(g.ratio, 1);
  assert.deepEqual(run(g, 60, 60, 121000), [], 'never back up');
});

test("it starts from the settings' or the device's cap, whichever is lower", () => {
  assert.equal(new Governor(2, 1.5).ratio, 1.5);
  assert.equal(new Governor(1.5, 3).ratio, 1.5);
  assert.deepEqual(run(new Governor(1, 3), 20, 60), [], 'nothing below 1');
});

test('an unknown rate counts for nothing', () => {
  assert.deepEqual(run(new Governor(2, 3), null, 60), []);
});
