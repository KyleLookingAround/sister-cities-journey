// Calls as sleepers make them (src/sim/calls.ts, src/data/network/calls.json; R26 step 5): the Caledonian Sleeper only
// picks up at its English calls going north and only sets down at them coming south (the skeleton's whole trains and
// the built network's pieces of them alike); the planner never boards anyone at a call made only to set down or lets
// them off at one made only to pick up, and the next trains out don't offer one; a pattern no rule names is unchanged.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { departuresFrom, plan } from '../src/sim/network.ts';
import type { PatternDef } from '../src/sim/types.ts';
import { skeletonNet } from './skeleton-net.ts';

const { net } = skeletonNet({ countries: ['GB'] });
const sleepers = net.patterns.filter(p => p.service.operator === 'Caledonian Sleeper');
const english = new Set(['watford-junction', 'crewe', 'preston']);
const north = (p: PatternDef) => p.calls[0]!.place === 'london-euston' || p.service.origin === 'London Euston';
const south = (p: PatternDef) => p.calls[p.calls.length - 1]!.place === 'london-euston' || p.service.headsign === 'London Euston';
const runOf = (trip: string) => sleepers.find(p => trip.startsWith(`${p.run ?? p.id}-`) && /^-\d{4}$/.test(trip.slice((p.run ?? p.id).length)));

test("the sleeper's English calls pick up only going north and set down only coming south", () => {
  assert.ok(sleepers.length >= 8, `${sleepers.length} sleepers`);
  let n = 0, s = 0;
  for (const p of sleepers) for (const c of p.calls) {
    const want = c.place === 'london-euston' || !english.has(c.place) ? undefined : north(p) ? 'pick-up' : south(p) ? 'set-down' : undefined;
    assert.equal(c.only, want, `${p.id} at ${c.place}`);
    if (want === 'pick-up') n++; if (want === 'set-down') s++;
  }
  assert.ok(n > 0 && s > 0, `${n} north, ${s} south`);
  for (const p of net.patterns) if (p.service.operator !== 'Caledonian Sleeper') assert.ok(p.calls.every(c => !c.only), p.id);
});

test('every ride the planner finds on a sleeper boards where it may and gets off where it may', () => {
  const places = ['london-euston', 'watford-junction', 'crewe', 'preston', 'edinburgh-waverley', 'glasgow-central', 'glasgow-queen-street', 'fort-william', 'inverness', 'aberdeen'];
  let checked = 0;
  for (const a of places) for (const b of places) if (a !== b) for (const h of [21.5, 22.5, 23.5]) for (const w of plan(net, a, b, h * 3600, 1)) for (const r of w.rides) {
    const p = runOf(r.trip); if (!p) continue;
    const i = p.calls.findIndex(c => c.place === r.from), j = p.calls.findIndex((c, k) => k > i && c.place === r.to);
    assert.notEqual(p.calls[i]!.only, 'set-down', `${a} to ${b}: boards ${p.id} at ${r.from}`);
    assert.notEqual(p.calls[j]!.only, 'pick-up', `${a} to ${b}: off ${p.id} at ${r.to}`);
    checked++;
  }
  assert.ok(checked > 10, `${checked} sleeper rides`);
});

test('nobody rides a sleeper between its English calls; from Crewe to Fort William it is ridden', () => {
  const on = (a: string, b: string, h: number) => plan(net, a, b, h * 3600, 1).flatMap(w => w.rides).filter(r => runOf(r.trip));
  for (const [a, b] of [['watford-junction', 'crewe'], ['london-euston', 'crewe'], ['crewe', 'preston'], ['preston', 'crewe'], ['crewe', 'london-euston']] as const)
    for (const h of [20, 21.5, 23]) assert.ok(on(a, b, h).every(r => !(r.from === a && r.to === b)), `${a} to ${b} at ${h}`);
  const r = on('crewe', 'fort-william', 23);
  assert.ok(r.some(x => x.from === 'crewe'), JSON.stringify(plan(net, 'crewe', 'fort-william', 23 * 3600, 1).map(w => w.rides.map(x => x.trip))));
});

test('the next trains out of Crewe offer the sleeper going north, never coming south', () => {
  const out = departuresFrom(net, 'crewe', 20 * 3600, 400, 1, undefined, 10 * 3600).filter(d => runOf(d.run));
  assert.ok(out.length > 0, 'a sleeper out of Crewe');
  assert.ok(out.every(d => !south(runOf(d.run)!)), JSON.stringify(out.map(d => d.run)));
});
