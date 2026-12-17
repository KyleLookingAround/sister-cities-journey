// A sleeper's times by rule (R26, the night trains): it leaves in the evening, not before about half past eight, and
// arrives an hour and a half after the day has come at its destination, so the last of the ride is in daylight; the
// time that leaves over it spends standing at its quiet calls in the small hours, as real night trains ease along and
// wait, and where that would be more than a few hours it leaves later instead. Applied to every sleeper the skeleton
// folds in (src/sim/skeleton.ts) and to the night services made by rule (src/data/network/nights.json), the same code.
// Pure.
import { sunAt } from './sun.ts';
import { countryOfLang } from './borders.ts';
import { clockKey, utcOffset } from './zones.ts';
import type { NetworkDef, PatternDef } from './types.ts';

/** The rule's numbers: the earliest it leaves and the latest (in the small hours), how long after dawn it arrives, the
 *  most it stands in all before leaving later instead, the small hours its quiet calls are in (s after midnight, its
 *  first call's clock) and the sun's
 *  height at dawn (civil twilight's edge, degrees). */
export const SLEEPER = { earliest: 20.5 * 3600, latest: 5 * 3600, afterDawn: 1.5 * 3600, mostStands: 3 * 3600, quietFrom: 0, quietTo: 5 * 3600, dawn: -6 } as const;

const DAY = 86400;

/** When the day comes at a place on a date (the sun rising past SLEEPER.dawn), s after its UTC midnight, to the minute:
 *  read ten minutes at a time through the morning, then a minute at a time over the last ten (cheap enough for every
 *  sleeper as the skeleton folds in). */
export function dawnAt(date: string, lat: number, lon: number): number {
  const edge = SLEEPER.dawn * Math.PI / 180, day = (t: number) => sunAt(date, t, lat, lon).elevation > edge;
  // (its local morning, from the longitude: the sun crosses a degree in four minutes)
  const from = Math.round(((-lon / 15) * 3600) / 60) * 60;
  for (let t = from; t < from + 12 * 3600; t += 600) {
    if (!day(t)) continue;
    for (let u = Math.max(from, t - 540); u < t; u += 60) if (day(u)) return u;
    return t;
  }
  return from + 6 * 3600;
}

/** A sleeper's times by the rule: `dawn` is when the day comes at its destination, in its first call's clock (s after
 *  the midnight it leaves before). Its departure and calls are changed in place; one that leaves at several times a
 *  day isn't a sleeper's and is left. */
export function retime(p: PatternDef, dawn: number): void {
  const h = p.hours[0], m = p.minutes?.[0];
  if (m === undefined || p.minutes!.length !== 1 || p.hours[1] !== h || p.calls.length < 2) return;
  let dep = h * 3600 + m * 60;
  const run = (p.calls[p.calls.length - 1]!.arr ?? 0) * 60;
  // (the morning after it leaves)
  const morning = dawn < dep ? dawn + DAY : dawn, want = Math.max(dep + run, morning + SLEEPER.afterDawn);
  dep = Math.max(dep, SLEEPER.earliest);
  // more to wait than it stands in all (a short one, a portion run on from a sleeper's main train): it leaves later,
  // in the small hours if need be, but no later than five
  const over = want - (dep + run) - SLEEPER.mostStands;
  if (over > 0) dep = Math.min(SLEEPER.latest + DAY, dep + over);
  const slack = Math.max(0, Math.round((want - (dep + run)) / 60));
  p.hours = [Math.floor(dep % DAY / 3600), Math.floor(dep % DAY / 3600)]; p.minutes = [Math.floor(dep / 60) % 60];
  if (!slack) return;
  // (its least ride longer by what it stands, so a short hop over a stand still isn't sold)
  if (p.minRide) p.minRide += slack;
  // its quiet calls: those between its first and last in the small hours, else every one between them
  const inner = p.calls.map((_, i) => i).slice(1, -1), clock = (i: number) => (dep + (p.calls[i]!.dep ?? 0) * 60) % DAY;
  let quiet = inner.filter(i => clock(i) >= SLEEPER.quietFrom && clock(i) < SLEEPER.quietTo);
  if (!quiet.length) quiet = inner;
  if (!quiet.length) { const last = p.calls[p.calls.length - 1]!; last.arr = (last.arr ?? 0) + slack; return; }
  // the slack shared between them, whole minutes, each later call moved on by what's been added before it
  const share = (k: number) => Math.floor(slack * (k + 1) / quiet.length) - Math.floor(slack * k / quiet.length);
  let added = 0, q = 0;
  p.calls.forEach((c, i) => {
    if (c.arr !== undefined) c.arr += added;
    if (quiet[q] === i) { added += share(q); q++; }
    if (c.dep !== undefined) c.dep += added;
  });
}

/** The sleepers already timed: timing one twice would stand it twice over. */
const TIMED = new WeakSet<PatternDef>();
/** A sleeper (a pattern with a least ride) timed by the rule, once: its destination's dawn on its region's day, in its
 *  first call's clock (`country` that call's where the network can't say, a skeleton station's). */
export function timeSleeper(net: NetworkDef, p: PatternDef, country?: string): void {
  if (!p.minRide || TIMED.has(p)) return;
  TIMED.add(p);
  const first = net.places[p.calls[0]?.place ?? ''], end = net.places[p.calls[p.calls.length - 1]?.place ?? ''];
  if (!first || !end) return;
  const date = net.regions[end.region]?.date ?? net.regions[first.region]?.date ?? '2026-11-28', cc = country ?? countryOfLang(first.lang ?? 'en-GB');
  retime(p, dawnAt(date, end.lat, end.lon) + utcOffset(clockKey(cc, first.region), date));
}
/** Every sleeper in a network timed by the rule (a built line's too), as its call rules are applied. */
export function timeSleepers(net: NetworkDef): NetworkDef {
  for (const p of net.patterns) timeSleeper(net, p);
  return net;
}
