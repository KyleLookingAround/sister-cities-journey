// Property tests (fast-check, seeded so a failure repeats, as the sim is): the clocks (src/sim/zones.ts), any clock on
// any day and hour a valid offset, standard or an hour on, and a change only on a Sunday at its rule's hour; and the
// planner (src/sim/network.ts), any way it finds between two places of a network riding trains that connect, times
// never running backwards. node:test, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import ZONES from '../src/data/countries/zones.json';
import { utcOffset } from '../src/sim/zones.ts';
import { plan, morning, starts, destinations } from '../src/sim/network.ts';
import { skeletonNet, has } from './skeleton-net.ts';

const SEED = 20261208;
const H = 3600;
type Z = { utc: number; dst?: string };
const zones: Record<string, Z> = { ...(ZONES.countries as Record<string, Z>), ...(ZONES.iana as Record<string, Z>) };
const keys = Object.keys(zones);
const dayOf = (y: number, d: number): string => new Date(Date.UTC(y, 0, 1 + d)).toISOString().slice(0, 10);

test('properties: any clock on any day and hour is a whole half hour, its standard time or an hour on', () => {
  fc.assert(fc.property(fc.constantFrom(...keys), fc.integer({ min: 2026, max: 2032 }), fc.integer({ min: 0, max: 364 }), fc.double({ min: 0, max: 23.99, noNaN: true }), (key, y, d, h) => {
    const off = utcOffset(key, dayOf(y, d), h), std = Math.round(zones[key]!.utc * H);
    return Number.isInteger(off / 1800) && (off === std || (off === std + H && !!zones[key]!.dst && zones[key]!.dst !== 'none'));
  }), { seed: SEED, numRuns: 3000 });
});

test('properties: the clocks change only on a Sunday by the local calendar, in the rule\'s month, and a clock with no rule never does', () => {
  const rules = (ZONES as unknown as { rules: Record<string, { start?: number[]; end?: number[] }> }).rules;
  fc.assert(fc.property(fc.constantFrom(...keys), fc.integer({ min: 2026, max: 2032 }), fc.integer({ min: 0, max: 364 }), fc.integer({ min: 0, max: 95 }), (key, y, d, q) => {
    const z = zones[key]!, h = q / 4, date = dayOf(y, d);
    if (utcOffset(key, date, h) === utcOffset(key, date, h + 0.25)) return true;
    const r = rules[z.dst ?? 'none']; if (!r?.start || !r.end) return false;
    // (the moment in local standard time: a Sunday, in the start's month or the end's)
    const local = new Date(Date.UTC(y, 0, 1 + d) + (h + 0.25 + z.utc) * H * 1000 - 1);
    return local.getUTCDay() === 0 && [r.start[0], r.end[0]].includes(local.getUTCMonth() + 1);
  }), { seed: SEED, numRuns: 4000 });
});

test('properties: any way the planner finds rides trains in order, each leaving after the last arrives', { skip: !has('skeleton/index.json') && 'no skeleton built' }, () => {
  const { net } = skeletonNet({ countries: ['GB'] }), from = starts(net).filter((_, i) => i % 23 === 0);
  fc.assert(fc.property(fc.constantFrom(...from), fc.nat(), fc.integer({ min: 0, max: 14 }), (a, k, hours) => {
    const ends = destinations(net, a); if (!ends.length) return true;
    const b = ends[k % ends.length]!, ways = plan(net, a, b, morning(net, a, hours), 1);
    // (a ride's dep and arr are seconds on the journey's clock; a walk of a kilometre may start the way or join two
    // rides, Warrington Central to Bank Quay, New Street to Moor Street, never end it)
    const km = (x: string, y: string) => { const p = net.places[x]!, q = net.places[y]!; return Math.hypot((p.lat - q.lat) * 111.32, (p.lon - q.lon) * 111.32 * Math.cos(p.lat * Math.PI / 180)); };
    const near = (x: string, y: string) => x === y || km(x, y) <= 1.05;
    return ways.every(w => w.rides.length > 0 && near(w.rides[0]!.from, a) && w.rides[w.rides.length - 1]!.to === b && w.dep <= w.arr
      && w.rides.every((r, i) => r.dep < r.arr && (i === 0 || (near(w.rides[i - 1]!.to, r.from) && w.rides[i - 1]!.arr <= r.dep))));
  }), { seed: SEED, numRuns: 60 });
});
