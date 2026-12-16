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

/** The pace's numbers (the owner's to tune; agreed with the coordinator on 16 December 2026). */
export const PACE = {
  /** The most time runs faster than real: a sleeper's eight hours of night in about 25 minutes, the stops at real time. */
  max: 20,
  /** Real time from this long before a call arrives (its approach and platform in view) to this long after it leaves
   *  (the doors, pulling away), journey seconds. */
  callBefore: 600, callAfter: 300,
  /** Real time this long either side of a lit station passed, and of a border crossed, journey seconds. */
  litAround: 180, borderAround: 300,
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

/** Why the pace is at real time at a moment: a call, a lit station passed, a border, or the day. */
export interface PaceWindow { from: number; to: number; why: 'call' | 'lit' | 'border' | 'day'; name: string }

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
  next(t: number): PaceWindow | null { return this.windows.find(w => w.from >= t) ?? null; }
  /** The fastest the night runs (for the checks). */
  get peak(): number { return this.r.length ? Math.max(...this.r) : 1; }
}

/** A lit place: a city or a town, or enough people, or enough of the land round it built up (PACE). */
export function lit(p: PlaceDef | undefined, c = PACE): boolean {
  if (!p) return false;
  const s = p.settlement;
  return s?.kind === 'city' || s?.kind === 'town' || (s?.population ?? 0) >= c.litPeople || (p.builtup?.[1] ?? 0) >= c.litBuilt;
}

/** Where the train is near journey time t, as a place: between its calls in proportion to the time (enough for the
 *  sun, which moves a degree in four minutes or a hundred kilometres). */
function whereAt(j: Journey, t: number): { lat: number; lon: number } {
  const st = j.stops;
  if (t <= st[0]!.dep) return st[0]!.place;
  for (let i = 1; i < st.length; i++) {
    const a = st[i - 1]!, b = st[i]!;
    if (t <= b.arr) { const u = Math.max(0, Math.min(1, (t - a.dep) / ((b.arr - a.dep) || 1))); return { lat: a.place.lat + (b.place.lat - a.place.lat) * u, lon: a.place.lon + (b.place.lon - a.place.lon) * u }; }
    if (t <= b.dep) return b.place;
  }
  return st[st.length - 1]!.place;
}

/** The windows of real time through a journey: its calls, its lit stations passed, its borders, and the day (the sun at
 *  the train above PACE.night). */
export function windowsOf(j: Journey, c = PACE): PaceWindow[] {
  const end = j.tArrived, out: PaceWindow[] = [];
  j.stops.forEach((st, i) => out.push({ from: i === 0 ? -Infinity : st.arr - c.callBefore, to: i === j.stops.length - 1 ? Infinity : st.dep + c.callAfter, why: 'call', name: st.name }));
  for (const e of j.events) if (e.kind === 'pass' && lit(j.route.places[e.id.slice(5)], c)) out.push({ from: e.t - c.litAround, to: e.t + c.litAround, why: 'lit', name: e.name });
  for (const b of j.leg.borders ?? []) { const t = j.timeAt(b.at); if (Number.isFinite(t)) out.push({ from: t - c.borderAround, to: t + c.borderAround, why: 'border', name: b.to }); }
  // the day: wherever the sun at the train is above the night's edge, read every PACE.sunEvery seconds
  const off = utcOffset(j.route.base ?? 'GB', j.route.date), night = c.night * Math.PI / 180;
  let dayFrom: number | null = null;
  for (let t = 0; t <= end + c.sunEvery; t += c.sunEvery) {
    const p = whereAt(j, Math.min(t, end)), day = sunAt(j.route.date, j.start + t - off, p.lat, p.lon).elevation > night;
    if (day && dayFrom === null) dayFrom = t - c.sunEvery;
    if (!day && dayFrom !== null) { out.push({ from: dayFrom, to: t, why: 'day', name: '' }); dayFrom = null; }
  }
  if (dayFrom !== null) out.push({ from: dayFrom, to: Infinity, why: 'day', name: '' });
  return out.sort((a, b) => a.from - b.from || a.to - b.to);
}

/** The pace of a journey through the night: real time in each stretch held at it, PACE.max between them where a stretch is long
 *  enough to ease up to it and down again (a shorter one stays at real time), each ease over about PACE.easeReal real
 *  seconds in the log of the rate. */
export function paceOf(j: Journey, c = PACE): Pace {
  const end = j.tArrived, windows = windowsOf(j, c);
  // the quiet stretches: the journey less every window
  const quiet: [number, number][] = []; let at = 0;
  for (const w of windows) { if (w.from > at) quiet.push([at, Math.min(w.from, end)]); at = Math.max(at, w.to); if (at >= end) break; }
  if (at < end) quiet.push([at, end]);
  // a ramp: easeReal real seconds cut into rampSteps even pieces, each at the rate the ease gives its middle (smootherstep
  // in the log of the rate over real time, so a frame's change is the same few per cent wherever it falls); its length in
  // journey seconds is what those pieces cover
  const lnR = Math.log(c.max), n = c.rampSteps, dReal = c.easeReal / n;
  const up = Array.from({ length: n }, (_, k) => Math.exp(lnR * smootherstep((k + 0.5) / n)));
  const L = up.reduce((s, r) => s + r * dReal, 0);
  const pieces: { t: number; r: number }[] = [{ t: 0, r: 1 }];
  for (const [a, b] of quiet) {
    // (a stretch too short to ease up, run a while at the most and ease down again stays at real time)
    if (b - a < 3 * L) continue;
    let t = a; for (const r of up) { pieces.push({ t, r }); t += r * dReal; }
    pieces.push({ t: a + L, r: c.max });
    t = b - L; for (let k = n - 1; k >= 0; k--) { pieces.push({ t, r: up[k]! }); t += up[k]! * dReal; }
    pieces.push({ t: b, r: 1 });
  }
  return new Pace(pieces, end, windows);
}
