// The journey (src/sim/journey.ts): the same seed gives the same journey; the train calls in order, stands at each
// call, never runs over the line speed and arrives; skip lands before each thing worth seeing. node:test, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Journey, railLeg, blankSnapshot } from '../src/sim/journey.ts';
import { lineSpeed } from '../src/sim/route.ts';
import type { RouteDef } from '../src/sim/types.ts';

const route = JSON.parse(readFileSync(new URL('../src/data/routes/stockport-piccadilly.json', import.meta.url), 'utf8')) as RouteDef;
const leg = railLeg(route);

test('journey: the same seed gives the same journey, and seeds differ somewhere', () => {
  const a = new Journey(route, 7), b = new Journey(route, 7);
  assert.deepEqual(a.samples().slice(0, 4000).map(x => x.s), b.samples().slice(0, 4000).map(x => x.s));
  assert.deepEqual(a.riders, b.riders);
  assert.deepEqual(a.stops.map(s => [s.arr, s.dep]), b.stops.map(s => [s.arr, s.dep]));
  const differ = [1, 2, 3, 4, 5, 6, 8, 9].some(seed => JSON.stringify(new Journey(route, seed).riders) !== JSON.stringify(a.riders));
  assert.ok(differ);
});

for (const seed of [1, 2, 3, 11, 42]) test(`journey ${seed}: calls in order, stands at each, never over the line speed, arrives`, () => {
  const j = new Journey(route, seed);
  const ss = j.samples();
  // chainage never goes backwards
  for (let i = 1; i < ss.length; i++) assert.ok(ss[i]!.s >= ss[i - 1]!.s - 1e-9, `backwards at ${ss[i]!.t}`);
  // never over the line speed (with a hair for the steps), from when it's on the leg's track
  let worst = 0;
  for (const x of ss) if (x.s >= 0) worst = Math.max(worst, x.v - lineSpeed(leg, x.s));
  assert.ok(worst < 0.05, `over the line speed by ${worst.toFixed(3)} m/s`);
  // calls in order, each a stand of a dwell, departing no earlier than the timetable
  let last = -Infinity;
  j.stops.forEach((st, i) => {
    assert.ok(st.arr > last, `${st.name} out of order`); last = st.arr;
    const at = j.train(st.arr + 1);
    assert.ok(Math.abs(at.s - st.at) < 0.05 && at.v === 0, `${st.name}: standing at its stop`);
    if (i < j.stops.length - 1) {
      assert.ok(st.dep - st.arr >= 29.9, `${st.name}: a dwell of ${st.dep - st.arr}s`);
      assert.ok(Math.abs(j.train(st.dep - 1).s - st.at) < 0.05, `${st.name}: still there just before leaving`);
      if (!Number.isNaN(st.ttDep)) assert.ok(st.dep >= st.ttDep - 0.01, `${st.name}: left early`);
    }
  });
  // nowhere does it brake or pull harder than a train does
  // (bar the last few centimetres a second settling into the stop)
  for (let i = 1; i < ss.length; i++) {
    const a = (ss[i]!.v - ss[i - 1]!.v) / 0.1, settle = ss[i]!.v === 0 && ss[i - 1]!.v < 0.3;
    assert.ok(a < 0.81 && (a > -1.01 || settle), `a = ${a} at ${ss[i]!.t}`);
  }
  // arrives at Piccadilly, and the passenger ends up on its platform
  const end = j.stops[j.stops.length - 1]!;
  assert.equal(end.id, 'piccadilly');
  const snap = j.at(j.tArrived + 5, blankSnapshot());
  assert.equal(snap.phase, 'arrived');
  assert.equal(snap.pax.frame, 'platform'); assert.equal(snap.pax.stop, j.stops.length - 1);
  // mostly on time: never more than a few minutes late anywhere
  for (const st of j.stops.slice(1)) assert.ok(st.arr - st.ttArr < 5 * 60, `${st.name}: ${(st.arr - st.ttArr) / 60} min late`);
});

test('journey: the phases run in order, and the passenger sits for the ride', () => {
  const j = new Journey(route, 1), order = ['waiting', 'arriving', 'boarding', 'seated', 'alighting', 'arrived'];
  let k = 0; const snap = blankSnapshot();
  for (let t = 0; t < j.tArrived + 10; t += 0.5) {
    j.at(t, snap); const p = order.indexOf(snap.phase);
    assert.ok(p >= k, `${snap.phase} after ${order[k]} at ${t}`); k = p;
    if (snap.phase === 'seated') { assert.ok(snap.pax.seated && snap.pax.frame === 'train', `seated at ${t}`); }
    if (snap.phase === 'waiting' || snap.phase === 'arriving') assert.equal(snap.pax.frame, 'platform');
    // the train never moves with its doors open
    if (snap.doors > 0) assert.equal(snap.v, 0);
  }
  assert.equal(k, order.length - 1);
});

test('journey: skip lands before each thing worth seeing, in turn, and never mid-walk', () => {
  for (const seed of [1, 2, 3]) {
    const j = new Journey(route, seed);
    let t = 0, n = 0; const seen: string[] = [];
    for (let step; (step = j.skip(t)) && n < 50; n++) {
      assert.ok(step.t > t, `skip moves on from ${t}`);
      const snap = j.at(step.t);
      assert.ok(!snap.pax.walking || snap.phase === 'arrived' || step.name === 'Arrived', `lands mid-walk at ${step.t} (${step.name})`);
      const e = j.events.find(e => e.name === step.name && e.land === step.t);
      if (e) { assert.ok(step.t <= e.t, `${e.name}: lands before it`); seen.push(e.name); }
      t = step.t;
    }
    // from the platform, the first skip is to the train arriving
    assert.equal(j.skip(0)?.name, 'Train arrives');
    for (const st of j.stops.slice(1, -1)) assert.ok(seen.includes(st.name), `skipped past ${st.name}`);
    assert.ok(seen.includes('Manchester Piccadilly'));
    assert.equal(j.skip(j.tArrived + 1), null);
  }
});

test('journey: the announcements are in time order and in a language', () => {
  const j = new Journey(route, 1);
  assert.ok(j.announcements.length >= j.stops.length);
  for (let i = 1; i < j.announcements.length; i++) assert.ok(j.announcements[i]!.t >= j.announcements[i - 1]!.t);
  for (const a of j.announcements) assert.ok(a.lang && a.text);
});
