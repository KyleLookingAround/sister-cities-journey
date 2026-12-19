// The night condensed (docs/ROADMAP.md R26, step 2; docs/DESIGN.md, Time control): on a train through the night, the
// hours between the last lit town and the dawn pass quickly, the train back at real time for every call, every lit
// station it passes, every border and the dawn; the view is never skipped, only the time runs faster, and every change of
// pace eases. A schedule worked out once from the journey (its calls, the stations it passes, its borders, the sun where
// the train is), applied by the app's clock (src/app/clock.ts): the sim's own time, its seeded events and the timetable
// are the same as at true pace. No random draws: the same seed gives the same journey and the same pace. Pure.
import type { Journey } from './journey.ts';
import type { PlaceDef } from './types.ts';
import { sunAt } from './sun.ts';
import { utcOffset } from './zones.ts';
import { whereAt } from './dawn.ts';

/** The pace's numbers (the owner's to tune; agreed with the coordinator on 16 December 2026, tightened the same day
 *  when the first numbers kept the sleeper to Fort William at 322 real minutes of its 499). */
export const PACE = {
  /** The most time runs faster than real: the dark hours between the stops in minutes, the stops at real time. */
  max: 20,
  /** Real time from this long before a call arrives (the slowing into it, the platform coming into view) to this long
   *  after it leaves (the doors, pulling away), journey seconds: the approach, the platform and the pull away and no
   *  more, so the West Highland's stops five to eighteen minutes apart don't hold the whole morning at real time. */
  callBefore: 90, callAfter: 30,
  /** A lit station only passed doesn't stop the night: the pace eases to this "look" rate for this long either side of
   *  it, slow enough that its lights read going by, and on (8 rather than 4: the sleeper to Fort William in 84 real
   *  minutes rather than 94, the nearer an hour; its 20 calls at real time are most of the rest). */
  look: 8, litAround: 60,
  /** Real time this long either side of a border crossed (a new country's signs and announcements), journey seconds. */
  borderAround: 120,
  /** Real time from this long before a sleeper's morning call to this long after it, so it's heard whole, and woken to
   *  at the pace of the morning, journey seconds. */
  morningBefore: 30, morningAfter: 90,
  /** Night is the sun more than this far under the horizon at the train (civil twilight's edge), degrees; from the
   *  dawn's on, real time. */
  night: -6,
  /** A station passed is lit when its place is a city or a town, has this many people (OSM's, in the places), or this
   *  per cent of the land within 700 m is built up (GHSL's, in the places). NASA Black Marble can take over the reading
   *  once built. */
  litPeople: 5000, litBuilt: 33,
  /** Each change of pace eases over about this many real seconds (in the log of the rate, smootherstep), so a surge or a
   *  slowing never feels like a cut. */
  easeReal: 6,
  /** Back to real time over this many real seconds when the player asks (1×, the night chip): quick, still eased. */
  dropReal: 2,
  /** How finely a ramp is cut (its rate even within each piece, each easeReal / rampSteps real seconds), and how often
   *  the sun is read along the way, journey seconds. */
  rampSteps: 360, sunEvery: 60,
};

/** Why the pace is held down at a moment, and to what: real time for a call, a border or the day, the look rate past a
 *  lit station. */
export interface PaceWindow { from: number; to: number; why: 'call' | 'lit' | 'border' | 'morning' | 'day'; name: string; rate: number }

const smootherstep = (u: number) => u * u * u * (u * (u * 6 - 15) + 10);

/** How fast time runs through a journey: a run of pieces over the journey's own time, each at an even rate, with the
 *  real time at each piece's start, so moving on by real seconds is exact and the same however it's split. */
export class Pace {
  /** Piece k runs from t[k] to t[k + 1] at rate r[k]; real[k] is the real seconds from the journey's start to t[k]. */
  private t: number[]; private r: number[]; private real: number[];
  constructor(pieces: { t: number; r: number }[], readonly end: number, readonly windows: PaceWindow[]) {
    this.t = pieces.map(p => p.t); this.r = pieces.map(p => p.r); this.real = [0];
    for (let k = 1; k < this.t.length; k++) this.real.push(this.real[k - 1]! + (this.t[k]! - this.t[k - 1]!) / this.r[k - 1]!);
  }
  /** The piece holding journey time t (the last whose start is at or before it). */
  private at(t: number): number {
    let lo = 0, hi = this.t.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (this.t[mid]! <= t) lo = mid; else hi = mid - 1; }
    return lo;
  }
  /** The rate (journey seconds a real second) at journey time t: 1 outside the journey. */
  rate(t: number): number { return t < 0 || t >= this.end || !this.t.length ? 1 : this.r[this.at(t)]!; }
  /** The real seconds from the journey's start to journey time t (and at true pace before and after it). */
  realOf(t: number): number {
    if (!this.t.length || t <= 0) return t;
    const k = this.at(Math.min(t, this.end)), at = this.real[k]! + (Math.min(t, this.end) - this.t[k]!) / this.r[k]!;
    return at + Math.max(0, t - this.end);
  }
  /** The journey time reached real seconds after the journey's start (the inverse of realOf). */
  timeOf(real: number): number {
    if (!this.t.length || real <= 0) return real;
    const endReal = this.realOf(this.end);
    if (real >= endReal) return this.end + (real - endReal);
    let lo = 0, hi = this.real.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (this.real[mid]! <= real) lo = mid; else hi = mid - 1; }
    return Math.min(this.t[lo]! + (real - this.real[lo]!) * this.r[lo]!, lo + 1 < this.t.length ? this.t[lo + 1]! : this.end);
  }
  /** Journey time t moved on by `realDt` real seconds at the pace. */
  advance(t: number, realDt: number): number { return this.timeOf(this.realOf(t) + realDt); }
  /** The next window of real time at or after t (what the chip names: "real time again at Crewe"), or null. */
  next(t: number): PaceWindow | null { return this.windows.find(w => w.from >= t && w.rate === 1) ?? null; }
  /** The journey time the night's pace first runs faster than real (its first fast piece), and the time after which
   *  it never does again (its dawn): between them the pace governs the clock (src/app/clock.ts pacing). */
  get from(): number { const k = this.r.findIndex(r => r > 1.001); return k < 0 ? this.end : this.t[k]!; }
  get over(): number { for (let k = this.r.length - 1; k >= 0; k--) if (this.r[k]! > 1.001) return k + 1 < this.t.length ? this.t[k + 1]! : this.end; return 0; }
  /** The fastest the night runs (for the checks). */
  get peak(): number { return this.r.length ? Math.max(...this.r) : 1; }
}

/** A lit place: a city or a town, or enough people, or enough of the land round it built up (PACE). */
export function lit(p: PlaceDef | undefined, c = PACE): boolean {
  if (!p) return false;
  const s = p.settlement;
  return s?.kind === 'city' || s?.kind === 'town' || (s?.population ?? 0) >= c.litPeople || (p.builtup?.[1] ?? 0) >= c.litBuilt;
}

/** The windows holding the pace down through a journey: its calls, its lit stations passed, its borders, and the day
 *  (the sun at the train above PACE.night). */
export function windowsOf(j: Journey, c = PACE): PaceWindow[] {
  const end = j.tArrived, out: PaceWindow[] = [];
  j.stops.forEach((st, i) => out.push({ from: i === 0 ? -Infinity : st.arr - c.callBefore, to: i === j.stops.length - 1 ? Infinity : st.dep + c.callAfter, why: 'call', name: st.name, rate: 1 }));
  for (const e of j.events) if (e.kind === 'pass' && lit(j.route.places[e.id.slice(5)], c)) out.push({ from: e.t - c.litAround, to: e.t + c.litAround, why: 'lit', name: e.name, rate: c.look });
  // a sleeper's morning call, heard at real time (src/sim/journey.ts, morningAt)
  const m = j.morningAt(); if (m !== null) out.push({ from: m - c.morningBefore, to: m + c.morningAfter, why: 'morning', name: '', rate: 1 });
  for (const b of j.leg.borders ?? []) { const t = j.timeAt(b.at); if (Number.isFinite(t)) out.push({ from: t - c.borderAround, to: t + c.borderAround, why: 'border', name: b.to, rate: 1 }); }
  // the day: wherever the sun at the train is above the night's edge, read every PACE.sunEvery seconds
  const off = utcOffset(j.route.base ?? 'GB', j.route.date), night = c.night * Math.PI / 180;
  let dayFrom: number | null = null;
  for (let t = 0; t <= end + c.sunEvery; t += c.sunEvery) {
    const p = whereAt(j, Math.min(t, end)), day = sunAt(j.route.date, j.start + t - off, p.lat, p.lon).elevation > night;
    if (day && dayFrom === null) dayFrom = t - c.sunEvery;
    if (!day && dayFrom !== null) { out.push({ from: dayFrom, to: t, why: 'day', name: '', rate: 1 }); dayFrom = null; }
  }
  if (dayFrom !== null) out.push({ from: dayFrom, to: Infinity, why: 'day', name: '', rate: 1 });
  return out.sort((a, b) => a.from - b.from || a.to - b.to);
}

/** The pace of a journey through the night: each moment held at the rate asked (the slowest where they overlap), PACE.max
 *  between them, every change eased over about PACE.easeReal real seconds in the log of the rate, the ease always in the
 *  faster stretch so a held stretch is never entered or left above its rate; a stretch too short to ease up, run a while and
 *  ease down again runs at the faster of its slower neighbours instead. */
export function paceOf(j: Journey, c = PACE): Pace {
  const end = j.tArrived, windows = windowsOf(j, c);
  // the stretches: the journey cut at every window's ends, each at the slowest rate holding it (PACE.max where none does)
  const cuts = [...new Set([0, end, ...windows.flatMap(w => [w.from, w.to]).filter(t => t > 0 && t < end)])].sort((a, b) => a - b);
  let segs: { a: number; b: number; r: number }[] = [];
  for (let k = 0; k + 1 < cuts.length; k++) {
    const a = cuts[k]!, b = cuts[k + 1]!, mid = (a + b) / 2;
    const r = windows.reduce((m, w) => w.from <= mid && mid < w.to ? Math.min(m, w.rate) : m, c.max);
    if (segs.length && segs[segs.length - 1]!.r === r) segs[segs.length - 1]!.b = b; else segs.push({ a, b, r });
  }
  // a ramp from one rate to another: easeReal real seconds cut into rampSteps even pieces, each at the rate the ease gives
  // its middle (smootherstep in the log of the rate over real time, so a frame's change is the same few per cent wherever
  // it falls), slowest first; its length in journey seconds is what those pieces cover
  const n = c.rampSteps, dReal = c.easeReal / n;
  const ramp = (lo: number, hi: number) => Array.from({ length: n }, (_, k) => Math.exp(Math.log(lo) + (Math.log(hi) - Math.log(lo)) * smootherstep((k + 0.5) / n)));
  const len = (lo: number, hi: number) => lo >= hi ? 0 : ramp(lo, hi).reduce((s, r) => s + r * dReal, 0);
  // a faster stretch holds its eases from its slower neighbours, and as long again at its own rate; one too short runs at
  // the faster of those neighbours instead, until every stretch fits
  for (let changed = true; changed;) {
    changed = false;
    segs.forEach((s, k) => {
      const l = segs[k - 1], r = segs[k + 1], lin = l && l.r < s.r ? len(l.r, s.r) : 0, rout = r && r.r < s.r ? len(r.r, s.r) : 0;
      if ((lin || rout) && s.b - s.a < lin + rout + Math.max(lin, rout)) { s.r = Math.max(l && l.r < s.r ? l.r : 0, r && r.r < s.r ? r.r : 0); changed = true; }
    });
    segs = segs.reduce<typeof segs>((out, s) => { const p = out[out.length - 1]; if (p && p.r === s.r) p.b = s.b; else out.push({ ...s }); return out; }, []);
  }
  const pieces: { t: number; r: number }[] = [];
  segs.forEach((s, k) => {
    const l = segs[k - 1], r = segs[k + 1];
    let t = s.a;
    if (l && l.r < s.r) for (const x of ramp(l.r, s.r)) { pieces.push({ t, r: x }); t += x * dReal; }
    pieces.push({ t, r: s.r });
    if (r && r.r < s.r) { t = s.b - len(r.r, s.r); for (const x of ramp(r.r, s.r).reverse()) { pieces.push({ t, r: x }); t += x * dReal; } }
  });
  return new Pace(pieces, end, windows);
}
