// Calls as sleepers make them (src/sim/calls.ts, src/data/network/calls.json; R26 step 5): the Caledonian Sleeper only
// picks up at its English calls going north and only sets down at them coming south (the skeleton's whole trains and
// the built network's pieces of them alike); the planner never boards anyone at a call made only to set down or lets
// them off at one made only to pick up, the next trains out don't offer one, and the crowd keeps to it too; elsewhere a
// call is so where the map's stop roles say (stop_entry_only, stop_exit_only).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { departuresFrom, plan } from '../src/sim/network.ts';
import type { PatternDef } from '../src/sim/types.ts';
import { Journey } from '../src/sim/journey.ts';
import { routeOf, skeletonNet } from './skeleton-net.ts';

const { net } = skeletonNet({ countries: ['GB'] });
const sleepers = net.patterns.filter(p => p.service.operator === 'Caledonian Sleeper');
// (its English calls, and Glasgow Queen Street on the Fort William portion: src/data/network/calls.json)
const english = new Set(['watford-junction', 'crewe', 'preston', 'glasgow-queen-street']);
const north = (p: PatternDef) => p.calls[0]!.place === 'london-euston' || p.service.origin === 'London Euston';
const south = (p: PatternDef) => p.calls[p.calls.length - 1]!.place === 'london-euston' || p.service.headsign === 'London Euston';
const runOf = (trip: string) => sleepers.find(p => trip.startsWith(`${p.run ?? p.id}-`) && /^-\d{4}$/.test(trip.slice((p.run ?? p.id).length)));

test("the sleeper's English calls pick up only going north and set down only coming south", () => {
  assert.ok(sleepers.length >= 8, `${sleepers.length} sleepers`);
  let n = 0, s = 0;
  for (const p of sleepers) for (const c of p.calls) {
    // (its English calls by the rule; elsewhere the map's own stop roles, the Lowland's Carstairs picking up going south)
    const want = north(p) ? 'pick-up' : south(p) ? 'set-down' : undefined;
    if (english.has(c.place)) assert.equal(c.only, want, `${p.id} at ${c.place}`);
    if (c.only === 'pick-up') n++; if (c.only === 'set-down') s++;
  }
  assert.ok(n > 0 && s > 0, `${n} north, ${s} south`);
  // (any other train's, from the map's roles: never at its own ends; the sleeper's pieces in the built network are
  // pieces, cut at its calls)
  for (const p of net.patterns) if (p.service.operator !== 'Caledonian Sleeper') assert.ok(!p.calls[0]!.only && !p.calls[p.calls.length - 1]!.only, p.id);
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

test('on the sleeper nobody in the crowd gets off at a pick-up-only call or on at a set-down-only one', () => {
  const sk = skeletonNet({ countries: ['GB'] });
  let trips = 0, flagged = 0;
  for (const [from, to, h] of [['london-euston', 'fort-william', 13.6], ['fort-william', 'london-euston', 13], ['crewe', 'fort-william', 14]] as const) {
    const r = routeOf(sk, from, to, h);
    for (const seed of [1, 2, 3, 7, 11]) {
      const j = new Journey(r, seed, {}), st = j.stops;
      assert.equal(j.leg.service.operator, 'Caledonian Sleeper', `${from} to ${to}`);
      flagged += st.filter(s => s.call.only).length;
      for (const t of j.passengers.trips) {
        trips++;
        if (t.to >= 0 && t.to < st.length - 1) assert.notEqual(st[t.to]!.call.only, 'pick-up', `${from}: seed ${seed}, off at ${st[t.to]!.name}`);
        if (t.from >= 0) assert.notEqual(st[t.from]!.call.only, 'set-down', `${from}: seed ${seed}, on at ${st[t.from]!.name}`);
      }
    }
  }
  assert.ok(flagged > 0 && trips > 50, `${flagged} flagged stops, ${trips} trips`);
});

test('aboard the sleeper the calls only to pick up are named after the welcome, and each said again on the way in', () => {
  const sk = skeletonNet({ countries: ['GB'] });
  const north = new Journey(routeOf(sk, 'london-euston', 'fort-william', 13.6), 1, {});
  const said = north.announcements.filter(a => a.where === 'train').map(a => a.text);
  assert.ok(said.includes('Please note: this train calls at Watford Junction, Crewe, Preston and Glasgow Queen Street to pick up passengers only.'), said.slice(0, 4).join(' | '));
  assert.equal(said.filter(t => t === 'This train calls here to pick up passengers only. Please stay on board.').length, 4);
  const south = new Journey(routeOf(sk, 'fort-william', 'london-euston', 13), 1, {});
  const back = south.announcements.filter(a => a.where === 'train').map(a => a.text);
  assert.ok(back.some(t => /^Please note: this train calls at .*Preston.* to set down passengers only\.$/.test(t)), back.slice(0, 4).join(' | '));
  assert.ok(back.includes('This train is for setting down only.'));
  // and a day train says it only of the calls its own data makes so (Lumo picks up only at Stevenage going north, by the map)
  const day = new Journey(routeOf(sk, 'london-euston', 'fort-william', 0), 1, {}), only = day.stops.filter(x => x.call.only).map(x => x.name);
  for (const a of day.announcements.filter(x => /^Please note: this train calls at /.test(x.text))) assert.ok(only.length && only.every(n => a.text.includes(n)), a.text);
  if (!only.length) assert.ok(day.announcements.every(a => !/pick up passengers only|setting down only|set down passengers only/.test(a.text)));
});
