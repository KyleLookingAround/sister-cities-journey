// planTo (src/sim/network.ts): a way to a sight rather than a station (docs/decisions/ADR-2026-12-18-go-to-what-you-saw.md):
// every station within an hour's walk scored by its arrival plus the walk on, the best chosen, or why not and the
// nearest station; and getOffFor, where to leave a train mid-journey for one. Seeded fast-check over sights round the
// network, each one either planned or said why. node:test, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { planTo, getOffFor, morning, starts, SIGHT_WALK, type Sight } from '../src/sim/network.ts';
import { skeletonNet, has, json } from './skeleton-net.ts';
import type { NetworkDef } from '../src/sim/types.ts';

const SEED = 20261218;
const BEETHAM: Sight = { lat: 53.475446, lon: -2.250477 };   // Beetham Tower, OSM way 29461262 (its landmark's position)
const built = json<NetworkDef>('network.json');

test('plan-to: Beetham Tower from Stockport is a train to Deansgate and a short walk', () => {
  const r = planTo(built, 'stockport', BEETHAM, morning(built, 'stockport', 2), 1);
  const fastest = r.ways.find(w => w.best.includes('fastest'));
  assert.ok(fastest, 'a way');
  assert.equal(fastest.to, 'deansgate');
  assert.equal(fastest.rides[0]!.from, 'stockport');
  assert.ok(fastest.walk.metres < 400, `${fastest.walk.metres} m on foot`);
  assert.equal(fastest.door, fastest.arr + fastest.walk.secs);
  assert.equal(r.nearest?.place, 'deansgate');
});

test('plan-to: a sight beside the start is a walk, and one in the sea is too far with the nearest station named', () => {
  const p = built.places['stockport']!, by = planTo(built, 'stockport', { lat: p.lat + 0.003, lon: p.lon }, 36000, 1);
  const walk = by.ways.find(w => w.id === 'walk');
  assert.ok(walk && !walk.rides.length && walk.door === 36000 + walk.walk.secs);
  const sea = planTo(built, 'stockport', { lat: 53.9, lon: -4.0 }, 36000, 1);   // the Irish Sea, off the Isle of Man
  assert.equal(sea.why, 'too far');
  assert.equal(sea.ways.length, 0);
  assert.ok(sea.nearest && sea.nearest.secs > SIGHT_WALK.most);
});

test('plan-to: the entrance, where mapped, is where the walk ends', () => {
  const a = planTo(built, 'stockport', BEETHAM, 36000, 1), b = planTo(built, 'stockport', { ...BEETHAM, entrance: { lat: 53.4745, lon: -2.2512 } }, 36000, 1);
  assert.ok(b.nearest!.metres < a.nearest!.metres);
});

test('plan-to: mid-journey, off where the train calls nearest the sight, else at the end', () => {
  const rest = [{ place: 'stockport', arr: 1 }, { place: 'deansgate', arr: 2 }, { place: 'manchester-airport', arr: 3 }].filter(c => built.places[c.place]);
  assert.equal(getOffFor(built, rest, BEETHAM)?.place, 'deansgate');
  assert.equal(getOffFor(built, rest, { lat: 53.36, lon: -2.27 })?.place, rest[rest.length - 1]!.place);
  assert.equal(getOffFor(built, [], BEETHAM), null);
});

/** Sights drawn round the places the trains call at: each plans a way (to a station within an hour's walk, the door after the
 *  train, the same again for the same seed) or says why not, and always names the nearest station. */
function sightsHold(net: NetworkDef, runs: number): void {
  const from = starts(net), ids = [...new Set(net.patterns.flatMap(q => q.calls.map(c => c.place)))].filter(id => net.places[id]).sort();
  fc.assert(fc.property(fc.constantFrom(...from), fc.constantFrom(...ids), fc.double({ min: -0.05, max: 0.05, noNaN: true }), fc.double({ min: -0.08, max: 0.08, noNaN: true }), fc.integer({ min: 0, max: 14 }), (a, near, dlat, dlon, hours) => {
    const p = net.places[near]!, sight = { lat: p.lat + dlat, lon: p.lon + dlon }, clock = morning(net, a, hours);
    const r = planTo(net, a, sight, clock, 7);
    if (!r.nearest) return false;
    if (!r.ways.length) return r.why === 'too far' || r.why === 'no train';
    if (r.why) return false;
    for (const w of r.ways) {
      if (w.walk.secs > SIGHT_WALK.most || w.door < w.arr || w.dep < clock - 1) return false;
      if (w.rides.length && (w.rides[0]!.from !== a || w.rides[w.rides.length - 1]!.to !== w.to)) return false;
      for (let i = 1; i < w.rides.length; i++) if (w.rides[i]!.dep < w.rides[i - 1]!.arr) return false;
    }
    return JSON.stringify(planTo(net, a, sight, clock, 7)) === JSON.stringify(r);
  }), { seed: SEED, numRuns: runs });
}

test('plan-to: any sight round the built network plans or says why', () => sightsHold(built, 200));

test('plan-to: any sight round Great Britain\'s skeleton plans or says why', { skip: !has('skeleton/index.json') }, () => sightsHold(skeletonNet({ countries: ['GB'] }).net, 60));
