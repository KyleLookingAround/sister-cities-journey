// The resolution governor (src/app/governor.ts): judged by frame times, never the user agent. A long slow spell (a slow
// median, or a stutter in the worst 5% the median hides) steps the pixel ratio down a notch, a short one or fast frames
// don't, it waits after each step, never goes below 1 or above the settings' or the device's cap, and never steps back
// up. node:test, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Governor, type Spread } from '../src/app/governor.ts';

const SLOW: Spread = { median: 40, p95: 60 }, OK: Spread = { median: 22, p95: 40 }, FAST: Spread = { median: 16, p95: 25 };
const STUTTER: Spread = { median: 20, p95: 90 };
/** The governor told the same spread once a second for `secs` seconds from `t0`: the ratios it stepped to. */
function run(g: Governor, spread: Spread | null, secs: number, t0 = 0): number[] {
  const out: number[] = [];
  for (let s = 0; s <= secs; s++) { const r = g.update(t0 + s * 1000, spread); if (r !== null) out.push(r); }
  return out;
}

test('fast or merely fair frames keep the sharpest', () => {
  assert.deepEqual(run(new Governor(2, 3), FAST, 120), []);
  assert.deepEqual(run(new Governor(2, 3), OK, 120), []);
});

test('a short slow spell keeps it too', () => {
  const g = new Governor(2, 3);
  assert.deepEqual(run(g, SLOW, 5), []);
  assert.deepEqual(run(g, FAST, 5, 6000), []);
});

test('a long slow spell steps down a notch at a time, waiting between, and stops at 1', () => {
  const g = new Governor(2, 3);
  assert.deepEqual(run(g, SLOW, 120), [1.5, 1.25, 1]);
  assert.equal(g.ratio, 1);
  assert.deepEqual(run(g, FAST, 60, 121000), [], 'never back up');
});

test('a stutter the median hides (the worst 5% slow) counts as slow', () => {
  assert.deepEqual(run(new Governor(2, 3), STUTTER, 10), [1.5]);
});

test("it starts from the settings' or the device's cap, whichever is lower", () => {
  assert.equal(new Governor(2, 1.5).ratio, 1.5);
  assert.equal(new Governor(1.5, 3).ratio, 1.5);
  assert.deepEqual(run(new Governor(1, 3), SLOW, 60), [], 'nothing below 1');
});

test('an unknown spread counts for nothing', () => {
  assert.deepEqual(run(new Governor(2, 3), null, 60), []);
});
