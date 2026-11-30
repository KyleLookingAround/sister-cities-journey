// The connections (src/sim/network.ts's routes, src/sim/legs.ts): the way to Manchester Airport changes at Piccadilly
// (Oxford Road has its real direct trains through platforms 13 and 14 since 30 November, the owner's choice), and
// chains the first train, the walk across Piccadilly and the train on to the airport, each starting when the last
// ends; the ticket's connection keeps the minimum connection time; a forced miss takes the next train; a blocked line
// swaps the first train for the replacement coach; the bus way walks to Mersey Square and rides the 192. node:test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { waysOf } from '../src/sim/connections.ts';
import { Trip } from '../src/sim/legs.ts';
import { planDay } from '../src/sim/day.ts';
import type { RouteDef } from '../src/sim/types.ts';
import { routeOf, stockport, toAirport } from './net.ts';

const route = toAirport(), direct = stockport();
const firstOf = (seed: number, r: RouteDef = route) => planDay(r, seed, {}).plans.find(p => p.journey)!.journey!;

test('connections: the way to the airport changes at Piccadilly, with its platforms and paths, the 192 kept parked', () => {
  assert.equal(route.legs[0]!.id, 'stockport-piccadilly');
  assert.ok(route.places['manchester-airport'] && route.places['mersey-square']);
  assert.equal(route.places.piccadilly!.platforms!.filter(p => p.id === '13').length, 1, 'platforms 13 and 14 once each');
  assert.ok((route.places.piccadilly!.paths ?? []).some(p => p.to === '13'));
  assert.deepEqual(waysOf(route).map(w => w.id), ['via-piccadilly'], 'the 192 is parked: kept, not offered');
  assert.deepEqual(waysOf(route, true).map(w => w.id), ['via-piccadilly', 'bus']);
  assert.deepEqual(waysOf(direct).map(w => w.id), ['direct']);
});

for (const seed of [1, 2, 3, 7]) test(`trip ${seed}: the way to the airport chains its legs end to start, the same each time`, () => {
  const a = new Trip(route, 'via-piccadilly', seed, firstOf(seed)), b = new Trip(route, 'via-piccadilly', seed, firstOf(seed));
  if (a.blocked.blocked) return;
  assert.deepEqual(a.steps.map(s => s.kind), ['rail', 'walk', 'rail']);
  for (let i = 1; i < a.steps.length; i++) assert.ok(Math.abs(a.steps[i]!.start - a.endOf(i - 1)) < 1e-6, `step ${i} starts where ${i - 1} ends`);
  assert.deepEqual(a.steps.map(s => [s.start, s.end]), b.steps.map(s => [s.start, s.end]));
  const c = a.connection!;
  assert.ok(c, 'a connection');
  const fj = a.firstJourney!, last = fj.stops[fj.stops.length - 1]!;
  assert.ok(c.planned.depAt >= fj.start + last.ttArr + c.mct * 60, 'the ticket keeps the minimum connection time');
  const walk = a.steps[1]!;
  assert.ok(walk.kind === 'walk' && walk.walk.length > 10 && walk.walk.length < 700, 'a walk across the concourse');
  assert.ok(walk.kind === 'walk' && /^Platform/.test(walk.walk.target));
  const ride = a.steps[2]!;
  assert.ok(ride.kind === 'rail' && ride.journey.stops[ride.journey.stops.length - 1]!.id === 'manchester-airport');
  assert.ok(ride.kind === 'rail' && ride.journey.stops[0]!.doorsShut > 0, 'made: they reach the platform before the doors shut');
});

test('a missed connection takes the next train, and says which', () => {
  const t = new Trip(route, 'via-piccadilly', 2, firstOf(2), { miss: true, blocked: false }), c = t.connection!;
  assert.ok(c.missed);
  assert.ok(c.taken.depAt > c.planned.depAt);
  const ride = t.steps[2]!;
  assert.ok(ride.kind === 'rail' && ride.journey.run.id === c.taken.id);
});

test('the way to Piccadilly is the train alone, and the default for an unknown way', () => {
  const t = new Trip(direct, undefined, 1, firstOf(1, direct), { blocked: false });
  assert.equal(t.way.id, 'direct');
  assert.deepEqual(t.steps.map(s => s.kind), ['rail']);
  assert.equal(new Trip(direct, 'nowhere', 1, firstOf(1, direct), { blocked: false }).way.id, 'direct');
});

test('a blocked line sends the passenger by the replacement coach, calling at each station', () => {
  assert.deepEqual(new Trip(direct, 'direct', 1, firstOf(1, direct), { blocked: true }).steps.map(s => s.kind), ['walk', 'bus']);
  const t = new Trip(route, 'via-piccadilly', 1, firstOf(1), { blocked: true });
  assert.ok(t.blocked.blocked);
  assert.deepEqual(t.steps.map(s => s.kind), ['walk', 'bus', 'walk', 'rail']);
  const coach = t.steps[1]!;
  assert.ok(coach.kind === 'bus' && coach.leg.replacement);
  if (coach.kind === 'bus') {
    const calls = coach.ride.stops.filter(s => s.call).map(s => s.def.place);
    assert.deepEqual(calls, ['stockport', 'heaton-chapel', 'levenshulme', 'piccadilly']);
    // a short transfer: half a minute of the road, then on to the coach coming in; nothing to skip to in between
    const c = coach.ride.cut!;
    assert.ok(c && c.from > coach.ride.tSeated && c.to < coach.ride.tStand && c.to - c.from > 120, JSON.stringify(c));
    assert.ok(coach.ride.events.every(e => e.land <= c.from || e.land >= c.to));
  }
});

test('the bus way (parked): the walk to Mersey Square, then the 192 to Piccadilly Gardens', () => {
  const t = new Trip(route, 'bus', 1, null);
  assert.deepEqual(t.steps.map(s => s.kind), ['walk', 'bus']);
  const bus = t.steps[1]!;
  assert.ok(bus.kind === 'bus' && bus.leg.service.route === '192');
  assert.equal(bus.kind === 'bus' && bus.ride.cut, null, 'a bus is ridden whole');
  const mins = (t.arrives - t.startClock) / 60;
  assert.ok(mins > 25 && mins < 75, `${mins.toFixed(0)} minutes`);
});

test('trip: every train of every way leaves its first call at T ≥ 0, in each country', () => {
  // (the start screen's train is the first way's first rail leg: a way added later, as the tram way, mustn't change it)
  const journeys: [string, string][] = [['stockport', 'manchester-airport'], ['stockport', 'oxford-road'], ['cadolzburg', 'nurnberg-hauptbahnhof'],
    ['neckarsulm', 'heilbronn-hbf'], ['vias', 'agde'], ['beziers', 'agde'], ['thusis', 'bergun-bravuogn']];
  for (const [from, to] of journeys) for (const hours of [0, 4]) {
    const r = routeOf(from, to, hours), first = firstOf(1, r);
    for (const w of waysOf(r)) {
      const t = new Trip(r, w.id, 1, first, { blocked: false });
      for (const s of t.steps) if (s.kind === 'rail') {
        const st = s.journey.stops, why = `${from} to ${to} (+${hours} h) by ${w.id}: ${s.leg.id}`;
        assert.ok(st[0]!.dep >= 0 && st.every((x, i) => !i || x.arr >= 0), `${why} calls before T=0: ${st.slice(0, 3).map(x => `${x.id} ${Math.round(x.dep)}`).join(', ')}`);
        assert.ok(s.end > 0, `${why} takes no time`);
      }
    }
  }
});
