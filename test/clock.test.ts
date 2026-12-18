// The loop's clock (src/app/clock.ts) with the night's pace (src/sim/pace.ts): it follows the pace exactly while the world
// keeps up; a new pace starts from real time and eases up; while the world falls behind it eases down towards real time
// and back up after, and from one frame to the next the rate never changes by more than the ease allows; the player's
// rate is kept through the night but isn't a floor, and comes back after its dawn through the world's hold; held,
// nothing moves.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Clock, RateHold } from '../src/app/clock.ts';
import { Journey } from '../src/sim/journey.ts';
import { PACE, paceOf } from '../src/sim/pace.ts';
import { routeOf, skeletonNet } from './skeleton-net.ts';

const j = new Journey(routeOf(skeletonNet({ countries: ['GB'] }), 'london-euston', 'fort-william', 13.6), 1, {}), pace = paceOf(j);
// (a moment at the night's most: 20x, well inside a quiet stretch)
let quiet = 0; for (let t = 0; t < pace.end; t += 10) if (pace.rate(t) === PACE.max && pace.rate(t - 600) === PACE.max && pace.rate(t + 600) === PACE.max) { quiet = t; break; }
const frame = 1 / 60, slope = Math.exp(Math.log(PACE.max) * frame / PACE.easeReal) * 1.0001;

test('a new pace eases up from real time, then follows the pace exactly', () => {
  const c = new Clock(); c.pace = pace;
  let t = quiet, prev = 1;
  for (let k = 0; k < 60 * 10; k++) { const dt = c.step(t, frame), r = dt / frame; assert.ok(r / prev <= slope * 1.05, `frame ${k}: ${prev} to ${r}`); prev = r; t += dt; }
  assert.ok(Math.abs(prev - PACE.max) < 1e-6, `${prev} after 10 s`);
  const t0 = t; for (let k = 0; k < 600; k++) t += c.step(t, frame);
  assert.ok(Math.abs(t - pace.advance(t0, 10)) < 1e-6);
});

test('the world falling behind eases the pace down, never a step, and back up', () => {
  const c = new Clock(); c.pace = pace;
  let t = quiet; for (let k = 0; k < 600; k++) t += c.step(t, frame);
  let prev = c.step(t, frame) / frame, low = prev;
  c.worldBehind = true;
  for (let k = 0; k < 60 * 8; k++) { const r = c.step(t, frame) / frame; t += r * frame; assert.ok(prev / r <= slope * 1.0001 && r / prev <= slope * 1.0001, `behind, frame ${k}: ${prev} to ${r}`); prev = r; low = Math.min(low, r); }
  assert.ok(low < 1.01, `eased to ${low}`);
  c.worldBehind = false;
  for (let k = 0; k < 60 * 8; k++) { const r = c.step(t, frame) / frame; t += r * frame; assert.ok(r / prev <= slope * 1.0001, `back up, frame ${k}: ${prev} to ${r}`); prev = r; }
  assert.ok(prev > PACE.max - 1e-6);
});

test("while the night's pace governs, it runs whatever rate was chosen (the rate is kept, not a floor); outside it the chosen rate runs; held, nothing moves; no pace, the rate as ever", () => {
  const c = new Clock(); c.pace = pace; c.rate = 16;
  // (a call in the night, inside the pace's hours: at real time, the 16x kept but not run)
  const call = j.stops.find(st => st.arr > pace.from && st.arr < pace.over);
  assert.ok(call, 'a call inside the night');
  assert.ok(c.pacing(call!.arr)); assert.ok(Math.abs(c.step(call!.arr, 0.1) - 0.1) < 1e-9); assert.equal(c.rate, 16);
  // (after its dawn, and before its first fast stretch, the chosen rate runs)
  assert.ok(!c.pacing(pace.over + 60)); assert.equal(c.step(pace.over + 60, 0.1), 1.6);
  if (pace.from > 0) assert.equal(c.step(0, 0.1), 1.6);
  c.paused = true; assert.equal(c.step(quiet, 0.1), 0);
  const d = new Clock(); d.rate = 4; assert.equal(d.step(quiet, 0.25), 1);
});

test('a rate chosen before the night, the world falling behind in it, comes back after dawn once the world is ready', () => {
  const c = new Clock(), hold = new RateHold(); c.pace = pace; c.rate = 16;
  // the night: the world behind for a while; the hold leaves the rate alone (the pace's cap does the holding), and the
  // clock runs slower than the chosen 16x, as far as the world lets it
  c.worldBehind = true; let t = quiet;
  for (let k = 0; k < 60 * 20; k++) { assert.equal(hold.update(c, true, t), false); t += c.step(t, frame); }
  assert.equal(c.rate, 16, 'remembered through the night'); assert.ok(c.ran < 16, `held back by the world: ${c.ran}`);
  // after dawn, the world still behind: real time, the 16x held to give back
  t = pace.over + 30;
  assert.equal(hold.update(c, true, t), true); assert.equal(c.rate, 1); assert.equal(hold.held, 16);
  assert.equal(hold.update(c, true, t + 5), false); assert.equal(c.rate, 1);
  // the world ready: 16x again
  assert.equal(hold.update(c, false, t + 10), true); assert.equal(c.rate, 16); assert.equal(hold.held, null);
  c.worldBehind = false; assert.equal(c.step(t + 10, 0.1), 1.6);
});
