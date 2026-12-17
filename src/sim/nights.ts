// Night services made by rule (src/data/network/nights.json; R26 step 6, the grand sleeper): a train over the
// skeleton's lines named in order, calling where its data says. Its run between two calls is the quickest of the trains
// already on those lines that call at both in order, with three minutes at each call; it leaves to arrive at about half
// past seven, as the skeleton's sleepers do (docs/DATA.md), and the sleeper rule then times it as it's folded in
// (src/sim/sleepers.ts, src/sim/skeleton.ts). Pure.
import FILE from '../data/network/nights.json';
import { countryOfLang } from './borders.ts';
import type { NetworkDef, OperatorDef, SkeletonPatternDef } from './types.ts';

/** A night service as its data gives it: its name (the operator passengers see, registered with `operator`), its
 *  lines and calls, and the countries of the side it picks up in and the side it sets down in. */
export interface NightDef { id: string; name: string; operator: OperatorDef; headsign: string; unit: string; cars: number; lines: { corridor: string; from?: string }[]; calls: string[]; sides?: [string[], string[]]; minRide: number; note?: string }
/** The night services. */
export const NIGHTS = FILE as unknown as { services: NightDef[] };

const DAY = 86400, STAND = 3, ARRIVE = 7.5 * 3600, FIRST = 18 * 3600, LAST = 23.75 * 3600;
/** A night train's pace over the ground between calls, as the crow flies, km/h. */
const PACE = 140;
/** The way between two places as the crow flies, km. */
const crow = (a: { lat: number; lon: number }, b: { lat: number; lon: number }): number => {
  const r = Math.PI / 180, x = (b.lon - a.lon) * r * Math.cos((a.lat + b.lat) / 2 * r), y = (b.lat - a.lat) * r;
  return Math.hypot(x, y) * 6371;
};

/** A night service as a skeleton pattern over its lines' stations joined (`sts`, as src/sim/skeleton.ts joins them),
 *  or null while a call isn't on them in order or no train yet runs between two of its calls. */
export function nightPattern(net: NetworkDef, s: NightDef, sts: string[]): SkeletonPatternDef | null {
  const at = s.calls.map(c => sts.indexOf(c));
  if (at.some((i, k) => i < 0 || (k > 0 && i <= at[k - 1]!))) return null;
  // each run: the quickest train calling at both, one after the other, but no quicker than the way between them as the
  // crow flies at a night train's pace (a day train's long runs are condensed, src/sim/condense.ts; a sleeper's are true)
  const runs = s.calls.slice(1).map(() => ({ min: Infinity }));
  for (const p of net.patterns) {
    if (p.minRide) continue;
    const where = new Map(p.calls.map((c, i) => [c.place, i]));
    s.calls.slice(1).forEach((b, k) => {
      const i = where.get(s.calls[k]!), j = where.get(b);
      if (i === undefined || j === undefined || j <= i) return;
      const run = (p.calls[j]!.arr ?? p.calls[j]!.dep ?? 0) - (p.calls[i]!.dep ?? 0);
      if (run > 0 && run < runs[k]!.min) runs[k] = { min: run };
    });
  }
  if (runs.some(r => !Number.isFinite(r.min))) return null;
  s.calls.slice(1).forEach((b, k) => {
    const A = net.places[s.calls[k]!], B = net.places[b];
    if (A && B) runs[k]!.min = Math.max(runs[k]!.min, Math.ceil(crow(A, B) / PACE * 60));
  });
  // its times: each run, three minutes at each call; leaving to arrive at about half past seven
  // (between its ends, only picking up on the side it leaves, only setting down on the side it's going to)
  const side = (place: string): 1 | 2 | 0 => { const cc = countryOfLang(net.places[place]?.lang ?? ''); return s.sides?.[0].includes(cc) ? 1 : s.sides?.[1].includes(cc) ? 2 : 0; };
  const calls: SkeletonPatternDef['calls'] = []; let t = 0;
  at.forEach((i, k) => {
    const arr = k ? (t += runs[k - 1]!.min) : -1, dep = k < at.length - 1 ? (k ? (t += STAND) : 0) : -1, only = k && k < at.length - 1 ? side(s.calls[k]!) : 0;
    calls.push(only ? [i, arr, dep, only] : [i, arr, dep]);
  });
  const dep = Math.min(LAST, Math.max(FIRST, ARRIVE + DAY - t * 60)), mins = Math.round(dep / 60);
  return { id: s.id, corridor: s.lines[0]!.corridor, operator: s.name, headsign: s.headsign, unit: s.unit, cars: s.cars, calls,
    hours: [Math.floor(mins / 60), Math.floor(mins / 60)], minutes: [mins % 60], minRide: s.minRide,
    then: s.lines.slice(1).map(l => ({ corridor: l.corridor, from: l.from! })),
    ...(s.note ? { note: s.note } : {}) };
}
