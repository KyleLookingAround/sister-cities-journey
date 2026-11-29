// The other passengers (src/sim/crowd.ts): the same seed gives the same crowd; nobody shares a seat; boarders wait
// for the last one off at their door; everyone gets off where their trip says; the passenger's seat is never taken;
// a real player's seat leaves the others' choice. node:test, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Journey } from '../src/sim/journey.ts';
import { routeAt } from '../src/sim/timeofday.ts';
import type { Trip } from '../src/sim/crowd.ts';
import type { RouteDef } from '../src/sim/types.ts';

const route = JSON.parse(readFileSync(new URL('../src/data/routes/stockport-piccadilly.json', import.meta.url), 'utf8')) as RouteDef;
const who = (j: Journey) => j.passengers.trips.map(t => [t.from, t.to, t.car, t.seat, t.slot, t.luggage, t.look.coat, t.keys.length, t.enter, t.exit]);
const seated = (t: Trip) => t.seat >= 0 && t.keys.length > 0 && t.to >= 0;

test('crowd: the same seed gives the same crowd, and seeds differ', () => {
  assert.deepEqual(who(new Journey(route, 5)), who(new Journey(route, 5)));
  assert.notDeepEqual(JSON.stringify(who(new Journey(route, 5))), JSON.stringify(who(new Journey(route, 6))));
});

test('crowd: busier in the morning than at night, and fuller towards the city', () => {
  const total = (r: RouteDef) => [1, 2, 3].reduce((a, s) => a + new Journey(r, s).passengers.trips.length, 0);
  assert.ok(total(route) > total(routeAt(route, 'night')) * 1.3);
  for (const seed of [1, 2, 3]) {
    const j = new Journey(route, seed), last = j.stops[j.stops.length - 1]!;
    assert.ok(j.passengers.aboardAt(last.arr - 30) > j.passengers.aboardAt(j.stops[0]!.dep + 15) - 2, `seed ${seed}`);
  }
});

for (const seed of [1, 2, 3, 11, 42]) test(`crowd ${seed}: nobody shares a seat, and the passenger's is never taken`, () => {
  const j = new Journey(route, seed), trips = j.passengers.trips;
  for (let a = 0; a < trips.length; a++) for (let b = a + 1; b < trips.length; b++) {
    const x = trips[a]!, y = trips[b]!;
    if (!seated(x) || !seated(y) || x.car !== y.car || x.seat !== y.seat) continue;
    assert.ok(x.holdTo <= y.holdFrom || y.holdTo <= x.holdFrom, `trips ${x.id} and ${y.id} share seat ${x.seat} of car ${x.car}`);
  }
  // nobody sat down in the passenger's seat, at any moment
  // (someone getting off at the first call may have sat there on the way in, and is gone before the passenger boards)
  for (const t of trips) if (t.car === j.car && t.seat === j.seat) assert.ok(t.to === 0 && t.holdTo < j.tSeated - 5, `trip ${t.id} has the passenger's seat`);
  for (let t = 0; t < j.tArrived; t += 3) {
    const seen = new Set<string>();
    for (const e of j.passengers.at(t)) if (e.phase === 'seated') { const k = `${e.car}:${e.seat}`; assert.ok(!seen.has(k), `two in ${k} at ${t}`); seen.add(k); }
  }
});

for (const seed of [1, 2, 3, 7]) test(`crowd ${seed}: boarders wait for alighters, and everyone gets off where they planned`, () => {
  const j = new Journey(route, seed), trips = j.passengers.trips;
  j.stops.forEach((st, si) => {
    for (const on of trips) {
      if (on.from !== si || Number.isNaN(on.enter)) continue;
      for (const off of trips) if (off.to === si && off.doorOff === on.doorOn && !Number.isNaN(off.exit)) assert.ok(on.enter > off.exit, `at ${st.id} trip ${on.id} boarded before ${off.id} was off`);
      assert.ok(on.enter >= st.doorsOpen && on.enter <= st.dep, `trip ${on.id} boards while the doors are shut`);
    }
  });
  for (const t of trips) {
    if (t.to < 0 || !t.keys.length) continue;
    const st = j.stops[t.to]!;
    assert.ok(!Number.isNaN(t.exit), `trip ${t.id} never got off`);
    assert.ok(t.exit >= st.doorsOpen && t.exit <= st.dep + 1, `trip ${t.id} got off at the wrong time`);
    const end = t.keys[t.keys.length - 1]!;
    assert.equal(end.w, 0); assert.equal(end.f, t.to, `trip ${t.id} ended on the wrong platform`);
    if (t.from >= 0) assert.ok(t.to > t.from);
  }
});

test('crowd: a real player\'s seat leaves the others\' choice, and comes back when they go', () => {
  const j = new Journey(route, 3), c = j.passengers;
  const taken = c.trips.find(t => t.role === 'npc' && t.from === 0 && t.seat >= 0 && t.to > 0)!;
  assert.ok(taken);
  const car = taken.car, seat = taken.seat;
  c.addExternal({ id: 9001, from: 0, to: j.stops.length - 1, car, seat });
  const mine = c.trips.find(t => t.role === 'player')!;
  assert.equal(mine.seat, seat); assert.equal(mine.car, car);
  for (const t of c.trips) if (t.role === 'npc' && t.car === car) assert.notEqual(t.seat, seat);
  assert.ok(c.at(j.stops[1]!.arr).some(e => e.role === 'player'));
  c.removeExternal(9001);
  assert.ok(!c.trips.some(t => t.role === 'player'));
  assert.ok(c.trips.some(t => t.role === 'npc' && t.car === car && t.seat === seat));
});

for (const seed of [1, 2, 3, 11, 42]) test(`crowd ${seed}: nobody steps off, waits or walks on the track side at any call`, () => {
  for (const r of [route, routeAt(route, 'dusk')]) {
    const j = new Journey(r, seed);
    for (const t of j.passengers.trips) for (const k of t.keys) {
      if (k.w) continue;
      const side = j.stops[k.f]!.side === 'right' ? 1 : -1;
      assert.ok(k.v * side >= 1.44, `trip ${t.id} on the track side at ${j.stops[k.f]!.id} (v ${k.v.toFixed(2)}, platform ${j.stops[k.f]!.side})`);
    }
    // and they step off through the doors on the platform's side
    for (const t of j.passengers.trips) {
      if (Number.isNaN(t.exit)) continue;
      const i = t.keys.findIndex(k => k.w === 0 && k.t >= t.exit), before = t.keys[i - 1];
      if (before && before.w === 1) assert.ok(before.v * (j.stops[t.to]!.side === 'right' ? 1 : -1) > 0, `trip ${t.id} left by the wrong doors`);
    }
  }
});
