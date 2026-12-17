// Night services made by rule (src/data/network/nights.json, src/sim/nights.ts; R26 step 6, the grand sleeper): Paris
// to Venezia by the Simplon, one sleeper over four of the skeleton's lines, timed from the trains already on them and
// the sleeper rule. It leaves Paris in the evening and arrives after the day has come at Venezia, keeping its own
// timetable as the sim plays it; it speaks French, crosses into Switzerland and, in the Simplon, into Italy; it picks
// up only in France and Switzerland and sets down only in Italy; and its name is one line of its data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plan, routeFor, sleepersFrom } from '../src/sim/network.ts';
import { Journey } from '../src/sim/journey.ts';
import { dawnOf } from '../src/sim/dawn.ts';
import { NIGHTS } from '../src/sim/nights.ts';
import { SLEEPER } from '../src/sim/sleepers.ts';
import { partsOf, skeletonNet } from './skeleton-net.ts';

const sk = skeletonNet({ countries: ['FR', 'IT'] }), service = NIGHTS.services.find(s => s.id === 'paris-venezia-night')!;
const hm = (t: number) => `${String(Math.floor(t / 3600) % 24).padStart(2, '0')}:${String(Math.floor(t / 60) % 60).padStart(2, '0')}`;
const ride = () => {
  const t = sleepersFrom(sk.net, 'gare-de-lyon', 'venezia-santa-lucia', 1)[0]!, ways = plan(sk.net, 'gare-de-lyon', 'venezia-santa-lucia', t, 1);
  return { t, ways, j: new Journey(routeFor(sk.net, partsOf(sk, ways), ways, { from: 'gare-de-lyon', to: 'venezia-santa-lucia', clock: t }), 1, {}) };
};

test('Paris to Venezia by the Simplon: one sleeper over four lines, once its lines are in', () => {
  const p = sk.net.patterns.find(x => x.id === service.id)!;
  assert.ok(p, 'folded in with France\'s and Italy\'s lines');
  assert.equal(p.service.operator, service.name);
  assert.deepEqual(p.calls.map(c => c.place), service.calls);
  assert.equal(p.then?.length, service.lines.length - 1);
  const { t, ways } = ride();
  assert.ok(t >= SLEEPER.earliest, `leaves ${hm(t)}`);
  assert.equal(ways[0]!.rides.length, 1, ways[0]!.rides.map(r => r.corridor).join(', '));
  // and not while a line it runs on isn't in
  assert.ok(!skeletonNet({ countries: ['FR'] }).net.patterns.some(x => x.id === service.id));
});

test('it keeps its timetable as the sim plays it, and arrives after the day has come at Venezia', () => {
  const { j } = ride(), p = sk.net.patterns.find(x => x.id === service.id)!;
  j.stops.forEach((s, k) => {
    const due = (p.calls[k]!.arr ?? p.calls[k]!.dep ?? 0) * 60, at = j.timeAt(s.at);
    assert.ok(Math.abs(at - due) < 5 * 60, `${s.name}: ${hm(j.start + at)}, due ${hm(j.start + due)}`);
  });
  const dawn = dawnOf(j);
  assert.ok(dawn !== null && j.tArrived - dawn >= SLEEPER.afterDawn - 15 * 60, `arrives ${hm(j.start + j.tArrived)}`);
  assert.ok(j.morningAt() !== null, 'a morning call');
});

test('it speaks French, crosses into Switzerland and in the Simplon into Italy, and sells no hop on one side', () => {
  const { j } = ride(), at = (n: string) => j.stops.find(s => s.name === n)!.at;
  assert.equal(j.leg.service.lang, 'fr-FR');
  const b = j.leg.borders ?? [];
  assert.deepEqual(b.map(x => x.to), ['CH', 'IT']);
  assert.ok(b[1]!.at > at('Brig') && b[1]!.at < at('Domodossola'), 'into Italy between Brig and Domodossola');
  const p = sk.net.patterns.find(x => x.id === service.id)!;
  assert.deepEqual(p.calls.slice(1, -1).map(c => c.only), ['pick-up', 'pick-up', 'pick-up', 'pick-up', 'pick-up', 'set-down', 'set-down', 'set-down', 'set-down', 'set-down']);
  for (const [a, z] of [['gare-de-lyon', 'lausanne'], ['milano-centrale', 'venezia-santa-lucia']] as const) assert.deepEqual(sleepersFrom(sk.net, a, z, 1), [], `${a} to ${z}`);
  assert.ok(sleepersFrom(sk.net, 'lausanne', 'venezia-santa-lucia', 1).length, 'Lausanne to Venezia is sold');
});
