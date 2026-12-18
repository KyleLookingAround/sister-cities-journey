// The night condensed (src/sim/pace.ts) on the Caledonian Sleeper, Euston to Fort William (R26's test case): the same
// pace for the same seed; the rate never steps (each change within the ease's slope); real time at every call, every lit
// border and from the dawn, the look rate past every lit station; fast in the night between them; moving on by real seconds the same however it's
// split into frames; and a day journey's pace real time throughout.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Journey } from '../src/sim/journey.ts';
import { PACE, paceOf, windowsOf } from '../src/sim/pace.ts';
import { routeOf, skeletonNet } from './skeleton-net.ts';

const sk = skeletonNet({ countries: ['GB'] });
// (the sleeper out of Euston at 23:13: the planner's pick from a little before 23:00)
const sleeper = routeOf(sk, 'london-euston', 'fort-william', 13.6);
const journey = (seed: number) => new Journey(sleeper, seed, {});

test('the test case is the sleeper through the night', () => {
  const j = journey(1);
  assert.equal(j.leg.service.operator, 'Caledonian Sleeper');
  assert.ok(j.tArrived > 7 * 3600, `${j.tArrived} s`);
});

test('the same seed gives the same pace, every piece', () => {
  for (const seed of [1, 2, 9]) {
    const a = paceOf(journey(seed)), b = paceOf(journey(seed));
    for (let t = 0; t < a.end; t += 37) assert.equal(a.rate(t), b.rate(t), `seed ${seed} t ${t}`);
    assert.deepEqual(a.windows, b.windows);
  }
});

test('the night runs fast between its windows, and the rate never steps', () => {
  const p = paceOf(journey(1));
  assert.equal(p.peak, PACE.max);
  // frame by frame at 60 a second, as the page moves it on: the ease is a smootherstep in the log of the rate over
  // PACE.easeReal real seconds, so from one frame to the next the rate changes by at most its steepest slope over a
  // frame and one of its pieces (under 2 per cent): never a step
  const step = Math.exp(Math.log(PACE.max) * 1.875 * (1 / 60 / PACE.easeReal + 1 / PACE.rampSteps)) * 1.0001;
  let fast = 0, t = 0, prev = p.rate(0);
  while (t < p.end) {
    const next = p.advance(t, 1 / 60), r = p.rate(next);
    assert.ok(r / prev <= step && prev / r <= step, `t ${t}: ${prev} to ${r}`);
    if (r >= PACE.max) fast += next - t;
    prev = r; t = next;
  }
  assert.ok(fast > 3600, `${Math.round(fast)} journey seconds at the most`);
});

test('real time at every call, border and the dawn; the look rate or slower past every lit station', () => {
  const j = journey(1), p = paceOf(j), w = windowsOf(j);
  // (28 November: the sleeper is into Fort William at 07:28, before its dawn, so no stretch of day; a later season's has one)
  assert.ok(w.some(x => x.why === 'lit'), 'a lit station passed');
  assert.equal(w.filter(x => x.why === 'call').length, j.stops.length);
  for (const x of w) for (let t = Math.max(0, x.from); t < Math.min(x.to, p.end); t += 15) assert.ok(p.rate(t) <= x.rate, `${x.why} ${x.name} at ${t}: ${p.rate(t)}`);
  assert.ok(w.every(x => x.rate === (x.why === 'lit' ? PACE.look : 1)));
  // somewhere in the night a lit station goes by at the look rate, not stopped at real time
  assert.ok(w.some(x => x.why === 'lit' && p.rate((x.from + x.to) / 2) === PACE.look), 'a lit station passed at the look rate');
  // the chip's "real time at" names only a window at real time
  for (let t = 0; t < p.end; t += 600) { const n = p.next(t); assert.ok(!n || n.rate === 1); }
  // the arrival at Fort William, in the morning's light, at real time; the clock still the timetable's
  assert.equal(p.rate(j.tArrived - 1), 1);
});

test('moving on by real seconds is the same however it is split', () => {
  const p = paceOf(journey(1));
  for (const [t0, real] of [[0, 600], [1800, 900], [5000, 1234.5], [12000, 3000]] as [number, number][]) {
    const once = p.advance(t0, real);
    let t = t0; for (let k = 0; k < 1000; k++) t = p.advance(t, real / 1000);
    assert.ok(Math.abs(t - once) < 1e-6 * Math.max(1, once), `${t0} + ${real}: ${once} vs ${t}`);
    let u = t0, left = real; for (let k = 0; left > 0; k++) { const d = Math.min(left, [0.016, 0.033, 0.25, 1.7][k % 4]!); u = p.advance(u, d); left -= d; }
    assert.ok(Math.abs(u - once) < 1e-6 * Math.max(1, once), `${t0} + ${real} in uneven frames: ${once} vs ${u}`);
    assert.ok(Math.abs(p.realOf(once) - p.realOf(t0) - real) < 1e-6 * Math.max(1, real));
  }
  // the whole night in less than its own time, and never less than its time at the most
  const real = p.realOf(p.end);
  assert.ok(real < p.end * 0.8 && real > p.end / PACE.max, `${Math.round(real / 60)} real minutes for ${Math.round(p.end / 60)}`);
});

test('a day journey runs at real time throughout', () => {
  const day = routeOf(sk, 'london-euston', 'fort-william', 0), j = new Journey(day, 1, {}), p = paceOf(j);
  assert.equal(p.peak, 1);
  assert.equal(p.realOf(p.end), p.end);
});
