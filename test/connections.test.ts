// The connections (src/sim/connections.ts, src/sim/legs.ts): the connections file merges into its route; the train way
// chains the first train, the walk across Piccadilly and the train on to Oxford Road, each starting when the last
// ends; the ticket's connection keeps the minimum connection time; a forced miss takes the next train; a blocked line
// swaps the first train for the replacement coach; the bus way walks to Mersey Square and rides the 192. node:test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { withConnections, waysOf } from '../src/sim/connections.ts';
import { Trip } from '../src/sim/legs.ts';
import { planDay } from '../src/sim/day.ts';
import type { RouteDef } from '../src/sim/types.ts';

const base = JSON.parse(readFileSync(new URL('../src/data/routes/stockport-piccadilly.json', import.meta.url), 'utf8')) as RouteDef;
const more = JSON.parse(readFileSync(new URL('../src/data/routes/stockport-piccadilly.connections.json', import.meta.url), 'utf8'));
const route = withConnections(base, more);
const firstOf = (seed: number) => planDay(route, seed, {}).plans.find(p => p.journey)!.journey!;

test('connections: merged into the route without touching what was there', () => {
  assert.equal(route.legs[0]!.id, base.legs[0]!.id);
  assert.ok(route.legs.length > base.legs.length);
  assert.ok(route.places['oxford-road'] && route.places['mersey-square']);
  assert.equal(route.places.piccadilly!.name, base.places.piccadilly!.name);
  assert.equal(route.places.piccadilly!.platforms!.length, base.places.piccadilly!.platforms!.length, 'platforms 13 and 14 replaced, not added');
  assert.ok((route.places.piccadilly!.paths ?? []).some(p => p.to === '13'));
  assert.deepEqual(waysOf(route).map(w => w.id), ['train', 'oxford-road'], 'the 192 is parked: kept, not offered');
  assert.deepEqual(waysOf(route, true).map(w => w.id), ['train', 'oxford-road', 'bus']);
  assert.equal(withConnections(base, { ...more, route: 'elsewhere' }), base);
});

for (const seed of [1, 2, 3, 7]) test(`trip ${seed}: the Oxford Road way chains its legs end to start, the same each time`, () => {
  const a = new Trip(route, 'oxford-road', seed, firstOf(seed)), b = new Trip(route, 'oxford-road', seed, firstOf(seed));
  if (a.blocked.blocked) return;
  assert.deepEqual(a.steps.map(s => s.kind), ['rail', 'walk', 'rail']);
  for (let i = 1; i < a.steps.length; i++) assert.ok(Math.abs(a.steps[i]!.start - a.endOf(i - 1)) < 1e-6, `step ${i} starts where ${i - 1} ends`);
  assert.deepEqual(a.steps.map(s => [s.start, s.end]), b.steps.map(s => [s.start, s.end]));
  const c = a.connection!;
  assert.ok(c, 'a connection');
  const fj = a.firstJourney!, last = fj.stops[fj.stops.length - 1]!;
  assert.ok(c.planned.depAt >= fj.start + last.ttArr + c.mct * 60, 'the ticket keeps the minimum connection time');
  const walk = a.steps[1]!;
  assert.ok(walk.kind === 'walk' && walk.walk.length > 150 && walk.walk.length < 700, 'a walk across the concourse');
  assert.ok(walk.kind === 'walk' && /^Platform 1[34]$/.test(walk.walk.target));
  const ride = a.steps[2]!;
  assert.ok(ride.kind === 'rail' && ride.journey.stops[ride.journey.stops.length - 1]!.id === 'oxford-road');
  assert.ok(ride.kind === 'rail' && ride.journey.stops[0]!.doorsShut > 0, 'made: they reach the platform before the doors shut');
});

test('a missed connection takes the next train, and says which', () => {
  const t = new Trip(route, 'oxford-road', 2, firstOf(2), { miss: true, blocked: false }), c = t.connection!;
  assert.ok(c.missed);
  assert.ok(c.taken.depAt > c.planned.depAt);
  const ride = t.steps[2]!;
  assert.ok(ride.kind === 'rail' && ride.journey.run.id === c.taken.id);
});

test('the default way is the train to Piccadilly alone', () => {
  const t = new Trip(route, undefined, 1, firstOf(1), { blocked: false });
  assert.equal(t.way.id, 'train');
  assert.deepEqual(t.steps.map(s => s.kind), ['rail']);
  assert.equal(new Trip(route, 'nowhere', 1, firstOf(1), { blocked: false }).way.id, 'train');
});

test('a blocked line sends the passenger by the replacement coach, calling at each station', () => {
  assert.deepEqual(new Trip(route, 'train', 1, firstOf(1), { blocked: true }).steps.map(s => s.kind), ['walk', 'bus']);
  const t = new Trip(route, 'oxford-road', 1, firstOf(1), { blocked: true });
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
