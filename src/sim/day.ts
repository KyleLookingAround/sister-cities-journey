// The morning's departures as they turn out: each train's state drawn at the start from the odds and causes in
// src/data/disruption.json (or a route's own block), seeded and together rather than one by one: mostly on time;
// sometimes late with a cause; now and then a problem on the line that delays every train on it; rarely cancelled
// (more often the long-distance ones) or short-formed; and the platform alteration. A late train's expected time can
// slip again while the passenger waits. planDay then runs each train's journey from that state, an express running in
// behind a slower train held to a headway outside the terminus, so the departure board can say when each would get in
// and the choice of train matters. Pure: the same route and seed give the same boards.
// A cancellation's outcome is a state of its own, so a later route can hand the passenger to a replacement (a bus leg).
import { rand } from './random.ts';
import { railLeg, Journey, secs, hhmm, type JourneyOptions } from './journey.ts';
import { choosable, runsOf, type Run } from './services.ts';
import type { RouteDef } from './types.ts';
import defaultOdds from '../data/disruption.json';

type Weighted = { text: string; weight: number };
export interface Odds {
  long: string[];
  late: { local: number; long: number; bands: [number, number, number][]; causes: Weighted[] };
  line: { chance: number; bands: [number, number, number][]; causes: Weighted[] };
  cancel: { local: number; long: number; causes: Weighted[] };
  short: { chance: number; minCars: number; causes: Weighted[] };
  slip: { chance: number; minutes: [number, number] };
  alter: number;
  headway: number;
}

/** What the board knows of a train at a clock time: its delay then (s). */
export interface Known { clock: number; delay: number }

/** One train's morning. */
export interface RunState {
  id: string; dep: string; operator: string; headsign: string; long: boolean;
  status: 'on-time' | 'late' | 'cancelled';
  /** The delay it finally leaves with (s), and what the board knows of it as the morning goes on (in clock order). */
  delay: number; known: Known[];
  cause: string | null;
  /** Its cars, fewer than the timetable's when short-formed, and how full it'll be (0 empty to 1 packed). */
  cars: number; short: boolean; crowd: number;
  /** A platform alteration at the first station. */
  alter: boolean;
}

export interface DayState { seed: number; line: { cause: string; minutes: number } | null; runs: RunState[] }

function pick(g: { rngState: number }, xs: Weighted[]): string {
  const total = xs.reduce((a, x) => a + x.weight, 0); let r = rand(g) * total;
  for (const x of xs) { r -= x.weight; if (r <= 0) return x.text; }
  return xs[xs.length - 1]?.text ?? '';
}
function minutes(g: { rngState: number }, bands: [number, number, number][]): number {
  const total = bands.reduce((a, b) => a + b[2], 0); let r = rand(g) * total;
  for (const [lo, hi, w] of bands) { r -= w; if (r <= 0) return lo + rand(g) * (hi - lo); }
  return bands[0]?.[0] ?? 2;
}

/** The odds for a route: its own `disruption` block where it has one, else the default. */
export function oddsFor(route: RouteDef): Odds {
  return ((route as unknown as { disruption?: Odds }).disruption ?? (defaultOdds as unknown as Odds));
}

/** Every choosable train's morning, drawn from the seed. */
export function drawDay(route: RouteDef, seed: number): DayState {
  const odds = oddsFor(route), g = { rngState: (seed >>> 0) ^ 0x9e3779b9 || 1 };
  const runs = choosable(runsOf(railLeg(route)));
  const start = secs(route.start);
  // a problem on the line delays every train on it, slow or fast
  const line = rand(g) < odds.line.chance ? { cause: pick(g, odds.line.causes), minutes: minutes(g, odds.line.bands) } : null;
  const out: RunState[] = runs.map((r: Run) => {
    const svc = r.leg.service, long = odds.long.includes(svc.operator), dep = r.leg.calls[0]?.dep ?? route.start;
    const st: RunState = { id: r.id, dep, operator: svc.operator, headsign: svc.headsign, long, status: 'on-time', delay: 0, known: [], cause: null,
      cars: svc.cars, short: false, crowd: 0.25 + rand(g) * 0.3, alter: false };
    if (rand(g) < (long ? odds.cancel.long : odds.cancel.local)) { st.status = 'cancelled'; st.cause = pick(g, odds.cancel.causes); return st; }
    let mins = 0;
    if (line) { mins = line.minutes * (0.8 + rand(g) * 0.4); st.cause = line.cause; }
    if (rand(g) < (long ? odds.late.long : odds.late.local)) { const m = minutes(g, odds.late.bands); if (m > mins) { mins = m; st.cause = pick(g, odds.late.causes); } }
    const initial = Math.round(mins * 60);
    st.known.push({ clock: start, delay: initial });
    // a late train's expected time can slip again while people wait
    if (initial > 0 && rand(g) < odds.slip.chance) {
      const more = Math.round((odds.slip.minutes[0] + rand(g) * (odds.slip.minutes[1] - odds.slip.minutes[0])) * 60);
      const at = start + 40 + rand(g) * Math.max(30, secs(dep) + initial - start - 120);
      st.known.push({ clock: Math.round(at), delay: initial + more });
    }
    st.delay = st.known[st.known.length - 1]!.delay;
    st.status = st.delay >= 60 ? 'late' : 'on-time';
    if (st.status === 'on-time') st.cause = null;
    if (svc.cars > odds.short.minCars && rand(g) < odds.short.chance) { st.short = true; st.cars = Math.max(odds.short.minCars, Math.round(svc.cars / 2)); st.crowd = Math.min(1, st.crowd + 0.45); }
    st.alter = rand(g) < odds.alter;
    return st;
  });
  // never every train cancelled: the first one runs after all
  if (out.length && out.every(s => s.status === 'cancelled')) Object.assign(out[0]!, { status: 'on-time', cause: null, known: [{ clock: start, delay: 0 }] });
  return { seed, line, runs: out };
}

/** What the board shows for a train at a clock time: "On time", "Exp 09:21", "Delayed" or "Cancelled". */
export function boardStatus(st: RunState, clock: number): { text: string; delay: number; late: boolean } {
  if (st.status === 'cancelled') return { text: 'Cancelled', delay: 0, late: true };
  let d = 0; for (const k of st.known) if (k.clock <= clock) d = k.delay;
  if (d < 60) return { text: 'On time', delay: d, late: false };
  // a long delay with no time to give yet
  if (d > 25 * 60) return { text: 'Delayed', delay: d, late: true };
  return { text: 'Exp ' + hhmm(secs(st.dep) + d), delay: d, late: true };
}

/** m between two trains held at the signal outside the terminus, one behind the other. */
const HOLD_GAP = 150;

/** A train's planned journey on the day: its state, and the Journey run from it (null when it's cancelled). */
export interface Plan { state: RunState; journey: Journey | null; arrives: number | null }

/** Every train's journey from the day's states, in departure order; an express that leaves after a slower train and
 *  would catch it up is held outside the terminus to the headway behind it. */
export function planDay(route: RouteDef, seed: number, opts: Omit<JourneyOptions, 'run' | 'state' | 'notBefore' | 'holdBack'> = {}): { day: DayState; plans: Plan[] } {
  const day = drawDay(route, seed), odds = oddsFor(route);
  const order = [...day.runs].sort((a, b) => secs(a.dep) + a.delay - (secs(b.dep) + b.delay));
  const plans = new Map<string, Plan>();
  const done: { dep: number; arr: number; j?: Journey }[] = [];
  for (const st of order) {
    if (st.status === 'cancelled') { plans.set(st.id, { state: st, journey: null, arrives: null }); continue; }
    const depAt = secs(st.dep) + st.delay;
    const ahead = done.filter(d => d.dep < depAt).map(d => d.arr + odds.headway);
    const notBefore = ahead.length ? Math.max(...ahead) : undefined;
    const make = (holdBack?: number) => new Journey(route, seed, { ...opts, run: st.id, state: st, ...(notBefore !== undefined ? { notBefore } : {}), ...(holdBack !== undefined ? { holdBack } : {}) });
    let j = make();
    // held at the signal while another is held there: it stands behind that one, clear of it, the lines being one there
    const heldAt = (x: Journey) => x.hold ? { from: x.start + x.hold.from, to: x.start + x.hold.to, back: x.stops[x.stops.length - 1]!.at - x.hold.s } : null;
    for (let k = 0; k < 4; k++) {
      const me = heldAt(j); if (!me) break;
      const blocking = done.flatMap(d => { const o = d.j && heldAt(d.j); return o && o.from < me.to && me.from < o.to && me.back < o.back + d.j!.length + HOLD_GAP ? [o.back + d.j!.length + HOLD_GAP] : []; });
      if (!blocking.length) break;
      j = make(Math.max(...blocking));
    }
    const arr = j.start + j.stops[j.stops.length - 1]!.arr;
    done.push({ dep: j.start + j.stops[0]!.dep, arr, j });
    plans.set(st.id, { state: st, journey: j, arrives: arr });
  }
  return { day, plans: day.runs.map(s => plans.get(s.id)!) };
}

/** The station's own announcements for the morning (delays and cancellations, with their causes), in clock seconds. */
export function dayAnnouncements(route: RouteDef, day: DayState): { clock: number; lang: string; text: string; id: string }[] {
  const lang = route.places[railLeg(route).from]?.lang ?? 'en-GB', out: { clock: number; lang: string; text: string; id: string }[] = [];
  const start = secs(route.start);
  day.runs.forEach((st, i) => {
    const what = `the ${st.dep.slice(0, 5)} ${st.operator} service to ${st.headsign}`;
    if (st.status === 'cancelled') out.push({ clock: start + 25 + i * 35, lang, id: st.id, text: `We are sorry to announce that ${what} has been cancelled. This is due to ${st.cause}.` });
    for (const k of st.known) if (k.delay >= 60) {
      const mins = Math.round(k.delay / 60);
      out.push({ clock: Math.max(k.clock, start) + 25 + i * 35, lang, id: st.id, text: `We are sorry to announce that ${what} is delayed by approximately ${mins} minute${mins === 1 ? '' : 's'}. This is due to ${st.cause}. We apologise for the delay to your journey.` });
    }
  });
  return out.sort((a, b) => a.clock - b.clock);
}
