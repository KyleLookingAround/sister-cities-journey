// The journey (src/sim/journey.ts) and the morning's departures (src/sim/day.ts): the same seed gives the same journey; the train calls in order, stands at each
// call, never runs over the line speed and arrives; skip lands before each thing worth seeing. node:test, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Journey, railLeg, blankSnapshot, departures, secs } from '../src/sim/journey.ts';
import { drawDay, planDay, boardStatus } from '../src/sim/day.ts';
import { lineSpeed } from '../src/sim/route.ts';
import type { RouteDef } from '../src/sim/types.ts';

const route = JSON.parse(readFileSync(new URL('../src/data/routes/stockport-piccadilly.json', import.meta.url), 'utf8')) as RouteDef;
void railLeg;

test('journey: the same seed gives the same journey, and seeds differ somewhere', () => {
  const a = new Journey(route, 7), b = new Journey(route, 7);
  assert.deepEqual(a.samples().slice(0, 4000).map(x => x.s), b.samples().slice(0, 4000).map(x => x.s));
  const who = (x: Journey) => x.passengers.trips.map(t => [t.from, t.to, t.car, t.seat, t.luggage, t.keys.length]);
  assert.deepEqual(who(a), who(b));
  assert.deepEqual(a.stops.map(s => [s.arr, s.dep]), b.stops.map(s => [s.arr, s.dep]));
  const differ = [1, 2, 3, 4, 5, 6, 8, 9].some(seed => JSON.stringify(who(new Journey(route, seed))) !== JSON.stringify(who(a)));
  assert.ok(differ);
});

for (const seed of [1, 2, 3, 11, 42]) test(`journey ${seed}: calls in order, stands at each, never over the line speed, arrives`, () => {
  const j = new Journey(route, seed);
  const ss = j.samples();
  // chainage never goes backwards
  for (let i = 1; i < ss.length; i++) assert.ok(ss[i]!.s >= ss[i - 1]!.s - 1e-9, `backwards at ${ss[i]!.t}`);
  // never over the line speed (with a hair for the steps), from when it's on the leg's track
  let worst = 0;
  for (const x of ss) if (x.s >= 0) worst = Math.max(worst, x.v - lineSpeed(j.leg, x.s));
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
      // no earlier than the timetable, unless it got there a long way ahead of it
      if (!Number.isNaN(st.ttDep)) assert.ok(st.dep >= Math.min(st.ttDep, st.arr + 59.9) - 0.01, `${st.name}: left early`);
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
  assert.equal(snap.pax.where, 'platform'); assert.equal(snap.pax.frame, j.stops.length - 1);
  // mostly on time: never more than a few minutes late anywhere
  for (const st of j.stops.slice(1)) assert.ok(st.arr - st.ttArr < 5 * 60, `${st.name}: ${(st.arr - st.ttArr) / 60} min late`);
});

test('journey: the phases run in order, and the passenger sits for the ride', () => {
  const j = new Journey(route, 1), order = ['waiting', 'arriving', 'boarding', 'seated', 'alighting', 'arrived'];
  let k = 0; const snap = blankSnapshot();
  for (let t = 0; t < j.tArrived + 10; t += 0.5) {
    j.at(t, snap); const p = order.indexOf(snap.phase);
    assert.ok(p >= k, `${snap.phase} after ${order[k]} at ${t}`); k = p;
    if (snap.phase === 'seated') { assert.ok(snap.pax.seated && snap.pax.where === 'train', `seated at ${t}`); }
    if (snap.phase === 'waiting' || snap.phase === 'arriving') assert.notEqual(snap.pax.where, 'train');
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

test('journey: several trains, each its own unit; the non-stop one passes the stations', () => {
  const slow = new Journey(route, 1, { run: 'northern-stopper', alter: false }), fast = new Journey(route, 1, { run: 'avanti-euston', alter: false });
  assert.equal(slow.unit.id, '323'); assert.equal(fast.unit.id, '390'); assert.ok(fast.unit.cars >= 9);
  assert.equal(fast.stops.length, 2);
  assert.ok(fast.events.some(e => e.kind === 'pass' && e.name === 'Heaton Chapel'), 'passes Heaton Chapel');
  assert.equal(fast.alteration, null);
  assert.ok(departures(route).length >= 1);
});

test('journey: a platform alteration moves the train to the other platform and the passenger across to it', () => {
  const j = new Journey(route, 1, { run: 'northern-stopper', alter: true });
  assert.ok(j.alteration && j.alteration.to !== j.alteration.from, JSON.stringify(j.alteration));
  assert.equal(j.stops[0]!.platform, j.alteration.to);
  assert.ok(j.announcements.some(a => /Platform alteration/.test(a.text) && a.t < j.alteration!.walked));
  const s0 = j.at(1), s1 = j.at(j.alteration.walked + 1);
  assert.equal(s0.pax.frame, j.frames.length - 1); assert.equal(s1.pax.frame, 0); assert.equal(s1.pax.where, 'platform');
  assert.ok(j.alteration.walked < j.stops[0]!.arr - 10, 'there before the train');
  assert.ok(j.skip(0)!.t >= j.alteration.walked, 'skip waits for the walk');
  // seeded: about one in four seeds have one
  const n = Array.from({ length: 100 }, (_, i) => new Journey(route, i + 1, { run: 'northern-stopper' }).alteration ? 1 : 0).reduce((a: number, b: number) => a + b, 0);
  assert.ok(n > 10 && n < 42, `${n} of 100 altered`);
});

test('journey: the seat asked for', () => {
  for (const side of ['left', 'right'] as const) for (const facing of ['forward', 'backward'] as const) for (const aisle of [false, true]) {
    const j = new Journey(route, 1, { seat: { side, facing, aisle, table: false } }), s = j.seats[j.seat]!;
    assert.equal(s.v > j.unit.aisleV, side === 'right', `${side}`); assert.equal(s.facing, facing === 'forward' ? 1 : -1);
    assert.ok(aisle ? s.aisle : s.byWindow, `${side} ${facing} ${aisle}`);
  }
  const d = new Journey(route, 1), s = d.seats[d.seat]!;
  assert.ok(s.byWindow && s.facing === 1, 'a forward-facing window seat by default');
});

test('day: the same seed gives the same boards, and the rates are as the odds say', () => {
  assert.deepEqual(drawDay(route, 5), drawDay(route, 5));
  let n = 0, onTime = 0, cancelled = 0, line = 0, late10 = 0;
  for (let seed = 1; seed <= 600; seed++) {
    const d = drawDay(route, seed); if (d.line) line++;
    for (const r of d.runs) { n++; if (r.status === 'on-time') onTime++; if (r.status === 'cancelled') cancelled++; if (r.delay >= 600) late10++; }
  }
  assert.ok(onTime / n > 0.66 && onTime / n < 0.86, `${(100 * onTime / n).toFixed(0)}% on time`);
  assert.ok(cancelled / n > 0.01 && cancelled / n < 0.07, `${(100 * cancelled / n).toFixed(1)}% cancelled`);
  assert.ok(line > 10 && line < 60, `${line} of 600 mornings with a line problem`);
  assert.ok(late10 / n < 0.06, `${(100 * late10 / n).toFixed(1)}% ten minutes late or more`);
  // a line problem delays every train that runs
  for (let seed = 1; seed <= 200; seed++) { const d = drawDay(route, seed); if (d.line) for (const r of d.runs) if (r.status !== 'cancelled') assert.ok(r.delay >= 180, `seed ${seed}: ${r.id} ${r.delay}`); }
});

test('day: a late train gets in late, the board says so, and an express keeps its distance behind a slower train', () => {
  let seen = 0;
  for (let seed = 1; seed <= 120 && seen < 4; seed++) {
    const { day, plans } = planDay(route, seed);
    for (const p of plans) {
      if (!p.journey || p.state.delay < 300) continue;  // (a few minutes can be made up on the way)
      seen++;
      const j = p.journey, end = j.stops[j.stops.length - 1]!;
      assert.ok(end.arr > end.ttArr, `${p.state.id} on ${seed}: in at ${end.arr}, due ${end.ttArr}`);
      assert.match(boardStatus(p.state, secs(route.start)).text, /^(Exp \d\d:\d\d|Delayed)$/);
    }
    // nobody reaches the terminus within the headway of a train that left before it
    const runs = plans.filter(p => p.journey).map(p => ({ dep: p.journey!.start + p.journey!.stops[0]!.dep, arr: p.arrives! }));
    for (const a of runs) for (const b of runs) if (b.dep > a.dep) assert.ok(b.arr >= a.arr + 119, `seed ${seed}: in ${b.arr - a.arr}s behind`);
    void day;
  }
  assert.ok(seen > 0, 'some late trains in 60 mornings');
  const st = drawDay(route, 1).runs[0]!;
  assert.equal(boardStatus({ ...st, status: 'on-time', known: [{ clock: 0, delay: 0 }] }, 0).text, 'On time');
  assert.equal(boardStatus({ ...st, status: 'cancelled' }, 0).text, 'Cancelled');
});
