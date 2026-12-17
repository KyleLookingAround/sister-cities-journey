// The named journeys ridden at a time of their own (src/data/iconic.json, `at`: R26 step 6, the first journeys): each,
// planned from its clock as the page plans it (src/app/network.ts, ?at=), takes one sleeper the whole way, not the
// quickest way by day, and rides through the night to its morning call and an arrival after it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { plan, routeFor, sleepersFrom } from '../src/sim/network.ts';
import { Journey } from '../src/sim/journey.ts';
import { partsOf, skeletonNet } from './skeleton-net.ts';
import type { Iconic } from '../src/app/network.ts';

const named = (JSON.parse(readFileSync(new URL('../src/data/iconic.json', import.meta.url), 'utf8')) as { journeys: Iconic[] }).journeys.filter(j => j.at);
const sk = skeletonNet({ countries: ['GB', 'DE', 'AT', 'IT', 'FR'] });

test('the named sleepers are listed with a clock of their own', () => {
  assert.ok(named.some(j => j.from === 'london-euston' && j.to === 'fort-william'), 'the Caledonian Sleeper');
  assert.ok(named.some(j => j.from === 'munchen-hauptbahnhof' && j.to === 'roma-termini'), 'the Nightjet to Roma');
  assert.ok(named.some(j => j.from === 'gare-de-lyon' && j.to === 'venezia-santa-lucia'), 'Paris to Venice by the Simplon');
  for (const j of named) assert.match(j.at!, /^\d{2}:\d{2}$/, j.name);
});

for (const j of named) {
  test(`${j.name}: from ${j.at}, one sleeper the whole way, through the night to the morning`, () => {
    const [h = 0, m = 0] = j.at!.split(':').map(Number), clock = h * 3600 + m * 60;
    const ways = plan(sk.net, j.from, j.to, clock, 1), w = ways[0];
    assert.ok(w, `${j.from} to ${j.to} plans from ${j.at}`);
    assert.equal(w.rides.length, 1, `one train: ${w.rides.map(r => `${r.from}>${r.to}`).join(', ')}`);
    assert.ok(w.dep - clock < 3 * 3600, `it leaves within three hours of ${j.at}`);
    const route = routeFor(sk.net, partsOf(sk, ways), ways, { from: j.from, to: j.to, clock }), journey = new Journey(route, 1, {});
    assert.ok(journey.leg.sleeper, `${journey.leg.service.operator}: a sleeper`);
    const morning = journey.morningAt();
    assert.ok(morning !== null && morning < journey.tArrived, 'a morning call before it arrives');
    // the morning said aboard in the train's own language first, at the call
    const said = journey.announcements.filter(a => a.where === 'train' && a.t === morning);
    assert.equal(said[0]?.lang, journey.leg.service.lang, JSON.stringify(said.map(a => a.text)));
    // end to end: the arrival the last thing it reaches, nothing out of order on the way
    const times = journey.announcements.map(a => a.t);
    assert.ok(times.every(t => t <= journey.tArrived + 600), 'nothing said long after it arrives');
    assert.equal(journey.stops.at(-1)!.name, route.places[j.to]?.name);
  });
}

// The Night train (src/sim/network.ts, sleepersFrom; the start screen's When): offered wherever a sleeper takes a
// passenger the whole way, and its clock plans to that sleeper
test('a Night train where a sleeper serves the journey, none where it only passes or nothing sleeps', () => {
  const hm = (t: number) => `${String(Math.floor(t / 3600)).padStart(2, '0')}:${String(Math.floor(t / 60) % 60).padStart(2, '0')}`;
  for (const [from, to] of [['london-euston', 'fort-william'], ['london-euston', 'inverness'], ['munchen-hauptbahnhof', 'roma-termini'], ['salzburg-hauptbahnhof', 'firenze-santa-maria-novella']] as const) {
    const t = sleepersFrom(sk.net, from, to, 1)[0];
    // (in the night: Salzburg's call on the Nightjet out of München is after midnight)
    assert.ok(t !== undefined && (t >= 20 * 3600 || t < 2 * 3600), `${from} to ${to}: a sleeper at night (${t === undefined ? 'none' : hm(t)})`);
    const w = plan(sk.net, from, to, t, 1)[0]!;
    assert.equal(w.rides.length, 1, `${from} to ${to} from ${hm(t)}: ${w.rides.map(r => r.trip).join(', ')}`);
    assert.equal(w.dep, t, `${from} to ${to}: it leaves at ${hm(t)}`);
  }
  // a short hop (its least ride), one only set down at (into London), one between stops it only picks up at, and a
  // journey no sleeper serves
  for (const [from, to] of [['london-euston', 'watford-junction'], ['crewe', 'london-euston'], ['munchen-hauptbahnhof', 'salzburg-hauptbahnhof'], ['stockport', 'piccadilly']] as const)
    assert.deepEqual(sleepersFrom(sk.net, from, to, 1), [], `${from} to ${to}`);
});

// What each card says of its morning holds all year (round 43: "Rannoch Moor at first light" was false in May): the
// morning call comes once the train is in the country the card wakes it in, whatever the day's dawn, and the Caledonian
// is still on its morning when it crosses the moor (Bridge of Orchy to Corrour), not before five or after noon
test('each named sleeper wakes where its card says, in every season', () => {
  const at = (j: Journey, name: string) => j.timeAt(j.stops.find(s => s.name === name)!.at);
  // (where each is woken by: the chainage it must be past)
  const wakes: Record<string, (j: Journey) => number> = {
    'london-euston>fort-william': j => j.stops.find(s => s.name === 'Edinburgh Waverley')!.at,
    'munchen-hauptbahnhof>roma-termini': j => j.leg.borders!.find(b => b.to === 'IT')!.at,
    'gare-de-lyon>venezia-santa-lucia': j => j.leg.borders!.find(b => b.to === 'IT')!.at,
  };
  for (const n of named) {
    const after = wakes[`${n.from}>${n.to}`]; assert.ok(after, `${n.name}: where it wakes`);
    const [h = 0, m = 0] = n.at!.split(':').map(Number), clock = h * 3600 + m * 60, ways = plan(sk.net, n.from, n.to, clock, 1);
    for (const date of ['2026-03-20', '2026-05-15', '2026-06-21', '2026-09-22', '2026-11-28', '2026-12-21']) {
      const j = new Journey(routeFor(sk.net, partsOf(sk, ways), ways, { from: n.from, to: n.to, clock, date }), 1, {}), morning = j.morningAt()!;
      assert.ok(morning > j.timeAt(after(j)), `${n.name} on ${date}: the morning before it's there`);
      if (n.to === 'fort-william') for (const s of ['Bridge of Orchy', 'Corrour']) { const c = (j.start + at(j, s)) % 86400; assert.ok(c >= 5 * 3600 && c < 12 * 3600, `${s} on ${date} at ${c}`); }
    }
  }
});
