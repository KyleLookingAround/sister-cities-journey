// A sleeper's times by rule (src/sim/sleepers.ts, applied as the skeleton folds it in): leaving in the evening, not
// before half past eight; arriving an hour and a half after the day has come at its destination; the time left over
// stood at its quiet calls in the small hours; and leaving earlier where that would be more than three hours.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Journey } from '../src/sim/journey.ts';
import { dawnOf } from '../src/sim/dawn.ts';
import { SLEEPER, retime, timeSleepers } from '../src/sim/sleepers.ts';
import { routeOf, skeletonNet } from './skeleton-net.ts';
import type { PatternDef } from '../src/sim/types.ts';

const sk = skeletonNet({ countries: ['GB', 'DE', 'AT', 'IT'] });
const hm = (t: number) => `${String(Math.floor(t / 3600) % 24).padStart(2, '0')}:${String(Math.floor(t / 60) % 60).padStart(2, '0')}`;

test('the Caledonian Sleeper to Fort William crosses Rannoch Moor after first light, and arrives after the day has come', () => {
  const j = new Journey(routeOf(sk, 'london-euston', 'fort-william', 13.9), 1, {}), at = (n: string) => j.timeAt(j.stops.find(s => s.name === n)!.at);
  assert.equal(j.leg.service.operator, 'Caledonian Sleeper');
  const dawn = dawnOf(j);
  assert.ok(dawn !== null, 'the day comes on the way');
  // the moor lies between Bridge of Orchy and Corrour
  assert.ok(at('Bridge of Orchy') >= dawn!, `Bridge of Orchy ${hm(j.start + at('Bridge of Orchy'))}, dawn ${hm(j.start + dawn!)}`);
  assert.ok(j.tArrived - dawn! >= SLEEPER.afterDawn - 15 * 60, `arrives ${hm(j.start + j.tArrived)}, dawn ${hm(j.start + dawn!)}`);
  assert.ok(j.start >= SLEEPER.earliest - 600, `leaves ${hm(j.start)}`);
});

test('the Nightjet to Roma arrives after the day has come at Roma, and still leaves München in the evening', () => {
  const j = new Journey(routeOf(sk, 'munchen-hauptbahnhof', 'roma-termini', 13), 1, {});
  const dawn = dawnOf(j);
  assert.ok(dawn !== null && j.tArrived - dawn >= SLEEPER.afterDawn - 15 * 60, `arrives ${hm(j.start + j.tArrived)}`);
  assert.ok(j.start >= SLEEPER.earliest && j.start < 24 * 3600, `leaves ${hm(j.start)}`);
});

/** A made-up sleeper: leaving at `dep`, calls every hour for `n` hours. */
const made = (dep: number, n: number): PatternDef => ({ id: 'test', corridor: 'test', path: 'main', service: { operator: 'Test', headsign: 'Test', unit: 'Sleeper coaches', cars: 10, lang: 'en-GB' },
  calls: Array.from({ length: n + 1 }, (_, k) => ({ place: `p${k}`, ...(k ? { arr: k * 60 } : {}), ...(k < n ? { dep: k * 60 + (k ? 3 : 0) } : {}) })), hours: [Math.floor(dep / 3600), Math.floor(dep / 3600)], minutes: [Math.floor(dep / 60) % 60], minRide: 120 });

test('the slack is stood at the calls in the small hours, the times after them moved on by it', () => {
  const p = made(22 * 3600, 8), before = p.calls.map(c => ({ ...c }));
  retime(p, 7 * 3600);   // dawn at 07:00: arrive 08:30, not 06:00
  const dep = p.hours[0] * 3600 + p.minutes![0]! * 60, last = p.calls.at(-1)!;
  assert.equal(dep, 22 * 3600, 'leaves when it did');
  assert.equal(dep + last.arr! * 60 - 86400, 8.5 * 3600, `arrives ${hm(dep + last.arr! * 60)}`);
  // the stands: calls 2 to 6 (00:03 to 04:03), each a little longer; the ones before them as they were
  for (const k of [0, 1]) assert.deepEqual(p.calls[k], before[k]);
  const stands = p.calls.map((c, k) => (c.dep ?? 0) - (c.arr ?? 0) - ((before[k]!.dep ?? 0) - (before[k]!.arr ?? 0)));
  assert.deepEqual(stands.map((s, k) => (s > 0 ? k : -1)).filter(k => k >= 0), [2, 3, 4, 5, 6]);
  assert.equal(stands.reduce((a, b) => a + Math.max(0, b), 0), 150);
  assert.equal(p.minRide, 120 + 150, 'its least ride longer by what it stands');
});

test('a short one that would stand more than three hours leaves later instead, by five at the latest', () => {
  // four hours' run, dawn at 07:00: arriving 08:30 by the rule, so leaving 01:30 with three hours stood, not 20:30 with
  // eight (a portion run on through the night from a sleeper's main train)
  const p = made(21 * 3600, 4);
  retime(p, 7 * 3600);
  const dep = p.hours[0] * 3600 + p.minutes![0]! * 60, stood = p.calls.at(-1)!.arr! - 4 * 60;
  assert.equal(dep, 1.5 * 3600, `leaves ${hm(dep)}`);
  assert.ok(stood <= SLEEPER.mostStands / 60, `stands ${stood} min`);
  // and one long enough to need it still leaves no earlier than half past eight
  const q = made(19 * 3600, 6);
  retime(q, 4 * 3600);
  assert.equal(q.hours[0] * 3600 + q.minutes![0]! * 60, SLEEPER.earliest, 'not before half past eight');
});

test('no sleeper, built or the skeleton\'s, leaves outside the night (half past eight to five) or runs more than once a night each way', () => {
  const all = skeletonNet().net.patterns.filter(p => p.minRide);
  assert.ok(all.length > 20, `${all.length} sleepers`);
  for (const p of all) {
    assert.ok(p.hours[0] === p.hours[1] && p.minutes?.length === 1 && !p.every, `${p.id}: once a night (${p.hours.join('-')} at ${p.minutes?.join(',')})`);
    const dep = p.hours[0] * 3600 + p.minutes![0]! * 60;
    assert.ok(dep >= SLEEPER.earliest - 1 || dep <= SLEEPER.latest, `${p.id} leaves ${hm(dep)}`);
  }
});

test('a built line\'s sleeper is timed by the same rule, once', () => {
  const { net } = skeletonNet({ countries: ['GB'] }), calls = ['glasgow-queen-street', 'fort-william'];
  const p = { ...made(19 * 3600, 6), id: 'test-built-sleeper', calls: made(19 * 3600, 6).calls.map((c, k) => ({ ...c, place: k ? calls[1]! : calls[0]! })) };
  timeSleepers({ ...net, patterns: [p] });
  // (six hours' run into Fort William: it leaves in the night, standing no more than three hours on the way)
  const dep = p.hours[0] * 3600 + p.minutes![0]! * 60, ride = p.calls.at(-1)!.arr! * 60;
  assert.ok(dep >= SLEEPER.earliest || dep <= SLEEPER.latest, `leaves ${hm(dep)}`);
  assert.ok(ride - 6 * 3600 <= SLEEPER.mostStands, `stands ${Math.round((ride - 6 * 3600) / 60)} min`);
  timeSleepers({ ...net, patterns: [p] });
  assert.equal(p.calls.at(-1)!.arr! * 60, ride, 'not stood twice');
});
