// The passenger's journey on a rail leg, as a timeline worked out once from the route, the run chosen (which train)
// and the seed: the train's chainage and speed every tenth of a second (pulling away, held to the line speed, braking
// ahead of each drop in the limit and each stop, standing at each call until its time), the passenger's walk to a seat
// and off again at the end, now and then a platform alteration at the first station (announced, the train switched to
// the run from the other platform, and the passenger's walk there along the station's path), who else gets on and off,
// the announcements, and the things worth skipping to. Pure and seeded: the same route, run, seat and seed give the
// same journey, in a test and on the page.
// Time t is sim seconds from the passenger reaching the platform, a minute or two before the train is due; the clock
// is `start` (seconds after midnight) plus t.
// A later route chains legs: each leg's Journey starts where the last one's passenger stood (alight, walk, wait,
// board), and a connection is missed when the next leg's train leaves before the walk ends. This slice rides one leg.
import { rand } from './random.ts';
import { Track, lineSpeed, sideOf } from './route.ts';
import { toXZ } from './geo.ts';
import { choosable, runsOf, type Run } from './services.ts';
import { EDGE, EYE_SEAT, EYE_STAND, DEFAULT_SEAT, PLATFORM, carMiddle, pickSeat, rideCar, seatsOf, trainLength, unitFor, type Seat, type SeatPref, type UnitSpec } from './units.ts';
import type { CallDef, PlaceDef, RailLegDef, RouteDef } from './types.ts';
import type { RunState } from './day.ts';

export const DT = 0.1;              // s between the timeline's samples
export const ACCEL = 0.8;           // m/s², pulling away
const POWER = 9;                    // m²/s³: the traction's limit, so it pulls harder slow than fast (0.45 m/s² at 20 m/s)
export const BRAKE = 0.65;          // m/s², the service brake the driver plans on
const BRAKE_MAX = 1.0;              // m/s², the most it ever sheds in a step
const APPROACH = 650;               // m before the first call the train is first seen
const APPROACH_V = 13.4;            // m/s (30 mph) running in to the first call
const RUN_IN = 70;                  // s before the timetabled departure a train on time arrives at the first call
const LEAD_MAX = 150, LEAD_MIN = 90;   // s the passenger waits on the platform for a train on time, at most and least
const HOLD_BACK = 1100;             // m short of the last stop a train held for the headway stands
const MIN_DWELL_FIRST = 45, MIN_DWELL = 30, MAX_WAIT = 60;
const EASE_MIN = 0.6;               // the least of the line speed a driver running early eases down to   // s: the least a train stands, and the most it waits for time
const DOORS_OPEN = 3.5, DOORS_WARN = 7, DOORS_SHUT = 4;   // s after stopping, and before leaving, the doors open, beep, shut
const WALK = 1.3;                   // m/s, the passenger's walking pace
const ALTER = 0.25;                 // the chance of a platform alteration at the first station
const ALTER_SAY = 10, ALTER_GO = 18;
const NEIGHBOUR = 6;                // m: a track this near alongside is a neighbour, not the view
const CLUSTER = 20;                 // s: things worth seeing closer than this to the one before share its skip   // s: the alteration's announced, and the passenger sets off
const MPH = 0.44704;

export type Phase = 'waiting' | 'arriving' | 'boarding' | 'seated' | 'alighting' | 'arrived';
export type Side = 'left' | 'right';

/** A platform the passenger can stand on: chainage `at` on a track, on one side of it. u runs along the track from `at`,
 *  v across it (positive to the right of the way trains run), heights above the platform. */
export interface PlatformFrame { track: Track; at: number; side: Side; place: string; platform: string | null }

/** A call as the journey runs it: timetabled and actual times (t), where, and which side the platform is. */
export interface Stop {
  call: CallDef; place: PlaceDef; id: string; name: string; at: number; side: Side; platform: string | null;
  /** Timetabled arrival and departure (t), NaN where the timetable has none. */
  ttArr: number; ttDep: number;
  /** When the train stops and leaves (t); the last stop's dep is Infinity. */
  arr: number; dep: number;
  doorsOpen: number; doorsWarn: number; doorsShut: number;
  /** People getting off and on the whole train. */
  off: number; on: number;
}

export interface JourneyEvent {
  id: string; kind: 'arrive' | 'board' | 'call' | 'pass' | 'feature' | 'end'; name: string;
  /** When it happens, and where a skip to it lands (a few seconds before). */
  t: number; land: number;
  /** Close behind the one before it, so Skip goes past it. */
  grouped?: boolean;
}

/** Something said: on the platform or the train, in a language, optionally a recording to play instead of speaking. */
export interface Announcement { t: number; lang: string; text: string; where: 'platform' | 'train'; operator: string; audio?: string }

/** Someone in the passenger's car: which seat (Journey.seats order), and when they sit and leave. */
export interface Rider { seat: number; on: number; off: number; look: number }
/** Someone on a platform: standing at (u0, v0) from show, walking to (u1, v1) from move until hide. In frames[frame]. */
export interface Figure { frame: number; u0: number; v0: number; u1: number; v1: number; show: number; move: number; hide: number; look: number }

/** Where the passenger is: on a platform (frames[frame]: u, v from its stopping point, h the eye above the platform),
 *  in the train (u from the train's middle, v across, h the eye above the floor), or walking through the station
 *  (world: u is x, v is z in game metres, h the eye above platform level there). yaw is the way they face from the
 *  way the train runs (in the world, from north), positive turning left. fade is 1 while they're out of sight. */
export interface Pax { where: 'platform' | 'train' | 'world'; frame: number; u: number; v: number; h: number; yaw: number; walking: boolean; seated: boolean; fade: number }

interface Key extends Pax { t: number }

export interface Snapshot {
  t: number; clock: number; phase: Phase;
  /** The train: its middle's chainage, speed, acceleration; whether it's in sight yet. */
  s: number; v: number; a: number; visible: boolean;
  /** The stop it stands at (index into stops) or -1; the next stop ahead (or the one it stands at). */
  at: number; next: number;
  /** Doors: 0 shut to 1 open, on which side, and whether they're beeping to close. */
  doors: number; doorSide: Side | null; beeping: boolean;
  /** Seconds late at the next stop (or leaving the first), never below 0. */
  delay: number;
  /** The feature the train's middle is on (index into the leg's features), or -1. */
  feature: number;
  /** A line for the screen while the passenger is out of sight, or ''. */
  caption: string;
  pax: Pax;
}

export interface JourneyOptions {
  /** Which run (train): its id (the leg's default run otherwise). */
  run?: string;
  seat?: Partial<SeatPref>;
  /** Force the platform alteration on or off (from the state, or seeded, otherwise). */
  alter?: boolean;
  /** The train's morning (src/sim/day.ts): its delay, formation, crowding and alteration. Drawn here when not given. */
  state?: RunState;
  /** The clock (s after midnight) before which it may not reach the last stop: held at a signal outside till then. */
  notBefore?: number;
  /** Seats in the ride car (Journey.seats order) taken by other real players on a shared departure (src/sim/shared.ts):
   *  neither the passenger nor anyone the sim seats takes them. */
  avoid?: number[];
  /** A seat (Journey.seats order) to sit as near as possible to, for a player joining another's journey. */
  near?: number;
}

/** "HH:MM" or "HH:MM:SS" to seconds after midnight. */
export function secs(hm: string): number {
  const [h = 0, m = 0, s = 0] = hm.split(':').map(Number); return h * 3600 + m * 60 + s;
}
/** Seconds after midnight to "HH:MM". */
export function hhmm(sec: number): string {
  const m = Math.floor(sec / 60), h = Math.floor(m / 60) % 24;
  return String(h).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
}

/** The first rail leg of a route (the journey this slice rides). */
export function railLeg(route: RouteDef): RailLegDef {
  const leg = route.legs.find((l): l is RailLegDef => l.kind === 'rail');
  if (!leg) throw new Error(`route ${route.id} has no rail leg`);
  return leg;
}

/** The trains a player can choose for a route's rail leg, in departure order: id, the run as a leg, departure time. */
export function departures(route: RouteDef): { id: string; leg: RailLegDef; dep: string }[] {
  return choosable(runsOf(railLeg(route))).map(r => ({ id: r.id, leg: r.leg, dep: r.leg.calls[0]?.dep ?? '' }))
    .sort((a, b) => secs(a.dep || '0') - secs(b.dep || '0'));
}

/** Which side of the track a platform is on: the side the data gives (worked out from the map by the route's tools,
 *  as the line's drawing places it), else from its edge in the map, else the left (left-hand running puts the outer
 *  platform on the left). */
export function platformSide(route: RouteDef, place: string, platform: string | null | undefined, track: Track): Side {
  const pfs = route.places[place]?.platforms, pf = pfs?.find(p => p.id === platform) ?? (platform ? undefined : pfs?.[0]);
  if (pf?.side) return pf.side;
  const edge = pf?.edge;
  if (edge && edge.length) {
    const mid = edge[Math.floor(edge.length / 2)]!, p = toXZ(mid[0], mid[1], route.origin);
    return sideOf(track, p.x, p.z);
  }
  return 'left';
}

/** A point in a platform frame to game metres. */
export function frameXZ(f: PlatformFrame, u: number, v: number): { x: number; z: number; dx: number; dz: number } {
  const p = f.track.at(f.at + u);
  return { x: p.x - p.dz * v, z: p.z + p.dx * v, dx: p.dx, dz: p.dz };
}

const sgn = (side: Side) => (side === 'right' ? 1 : -1);
const wrap = (a: number) => a - Math.round(a / (Math.PI * 2)) * Math.PI * 2;
const yawTo = (du: number, dv: number) => Math.atan2(-dv, du);
/** A world heading (dx, dz) as a yaw from north (-z), positive turning left. */
const yawWorld = (dx: number, dz: number) => Math.atan2(-dx, -dz);

export class Journey {
  readonly route: RouteDef; readonly seed: number;
  readonly runs: Run[]; readonly run: Run;
  /** The run the train actually makes (an alteration's, if there is one), as a full leg. */
  readonly leg: RailLegDef;
  readonly unit: UnitSpec; readonly track: Track; readonly length: number;
  readonly stops: Stop[] = [];
  /** The platforms: frames[i] is stop i's, and after them the one the passenger first waits on if it was altered. */
  readonly frames: PlatformFrame[] = [];
  readonly events: JourneyEvent[] = [];
  readonly announcements: Announcement[] = [];
  readonly riders: Rider[] = [];
  readonly figures: Figure[] = [];
  /** The car the passenger rides, its seats, the passenger's seat and the side it's on. */
  readonly car: number; readonly seats: Seat[]; readonly seat: number; readonly seatSide: Side;
  /** A platform alteration at the first station: the platform it was shown on, the one it leaves from, when it's
   *  announced, and when the passenger's walk there ends; or null. */
  readonly alteration: { from: string; to: string; t: number; walked: number } | null = null;
  /** When the train is first in sight, the passenger sits, stands at the end, and has arrived. */
  readonly tSeen: number; readonly tSeated: number; readonly tStand: number; readonly tArrived: number;
  /** Seconds after midnight at t = 0. */
  readonly start: number;
  /** The timeline: chainage and speed at tSeen + i * DT. */
  private ss: Float64Array; private vs: Float64Array;
  private keys: Key[] = [];
  private startDelay: number;
  /** How full the train is, 0 to 1 (more riders in the passenger's car). */
  readonly crowd: number;
  /** A stand at a signal outside the last stop: where, and from and to when (t); or null. */
  readonly hold: { s: number; from: number; to: number } | null = null;

  constructor(route: RouteDef, seed: number, opts: JourneyOptions = {}) {
    this.route = route; this.seed = seed >>> 0;
    this.runs = runsOf(railLeg(route));
    const pickable = choosable(this.runs);
    this.run = pickable.find(r => r.id === opts.run) ?? this.runs.find(r => r.id === opts.run && !r.alt) ?? pickable[0] ?? this.runs[0]!;
    const g = { rngState: this.seed || 1 };

    // the train's delay leaving the first call and a platform alteration: from the morning's state, or drawn here
    const r = rand(g);
    const state = opts.state ?? null;
    const delay0 = state ? state.delay : r < 0.7 ? 0 : r < 0.9 ? Math.round(20 + rand(g) * 70) : Math.round(100 + rand(g) * 140);
    const known0 = state ? state.known[0]?.delay ?? 0 : delay0;
    this.crowd = state ? state.crowd : 0.3;
    // the alteration: the same train from the other platform, a run of its own
    const variant = this.runs.find(v => v.alt?.of === this.run.id) ?? null;
    const roll = rand(g) < ALTER;
    const altered = variant !== null && (opts.alter ?? (state ? state.alter : roll));
    this.leg = altered ? variant!.leg : this.run.leg;
    this.unit = unitFor(state ? { ...this.leg.service, cars: state.cars } : this.leg.service);
    this.length = trainLength(this.unit);
    this.track = new Track(this.leg.track, route.origin);

    // the clock: the passenger is there a minute or two before the train's due in, and no earlier than the route says
    const calls = this.leg.calls, c0 = calls[0]!, routeStart = secs(route.start);
    const firstDep = c0.dep ? secs(c0.dep) : routeStart + LEAD_MAX + RUN_IN, expDep = firstDep + known0;
    this.start = Math.min(expDep - RUN_IN - LEAD_MIN, Math.max(routeStart, expDep - RUN_IN - LEAD_MAX));
    const tt = (hm?: string) => (hm ? secs(hm) - this.start : NaN);

    // the stops, timetabled
    for (const call of calls) {
      const place = route.places[call.place];
      if (!place) throw new Error(`call at unknown place ${call.place}`);
      const platform = call.platform ?? null;
      this.stops.push({ call, place, id: call.place, name: place.name, at: call.at, platform, side: platformSide(route, call.place, platform, this.track),
        ttArr: tt(call.arr), ttDep: tt(call.dep), arr: 0, dep: Infinity, doorsOpen: 0, doorsWarn: Infinity, doorsShut: Infinity, off: 0, on: 0 });
    }
    if (this.stops.length < 2) throw new Error('a rail leg needs two calls');
    for (const st of this.stops) this.frames.push({ track: this.track, at: st.at, side: st.side, place: st.id, platform: st.platform });
    const first = this.stops[0]!;
    let shownFrame = 0;
    if (altered) {
      const t0 = new Track(this.run.leg.track, route.origin), o0 = this.run.leg.calls[0]!;
      this.frames.push({ track: t0, at: o0.at, side: platformSide(route, o0.place, o0.platform, t0), place: o0.place, platform: o0.platform ?? null });
      shownFrame = this.frames.length - 1;
    }

    // the timeline: running in to the first call, then stop to stop
    const sv: number[] = [], vv: number[] = [];
    const runIn = this.runTo(first.at - APPROACH, Math.min(APPROACH_V, this.limitOver(first.at - APPROACH)), first.at);
    const lead = firstDep - RUN_IN - this.start;
    this.tSeen = lead + delay0 - runIn.s.length * DT;
    sv.push(...runIn.s); vv.push(...runIn.v);
    const now = () => this.tSeen + sv.length * DT;
    for (let i = 0; i < this.stops.length; i++) {
      const st = this.stops[i]!;
      st.arr = now();
      if (i === this.stops.length - 1) break;
      const least = st.arr + (i === 0 ? MIN_DWELL_FIRST : MIN_DWELL);
      const dep = Number.isNaN(st.ttDep) ? least : Math.max(least, i === 0 ? st.ttDep : Math.min(st.ttDep, st.arr + MAX_WAIT));
      const n = Math.ceil((dep - st.arr) / DT);
      for (let k = 0; k < n; k++) { sv.push(st.at); vv.push(0); }
      st.dep = now();
      // driven to time: eased off below the line speed where the timetable allows (to arrive in time to stand its dwell)
      const nx = this.stops[i + 1]!, last = i + 1 === this.stops.length - 1;
      const due = Number.isNaN(nx.ttArr) ? Infinity : last || Number.isNaN(nx.ttDep) ? nx.ttArr : Math.min(nx.ttArr, nx.ttDep - MIN_DWELL);
      let leg = this.runToTime(st.at, nx.at, due - st.dep);
      // held at a signal outside the last stop, to keep the headway behind a train in front
      const holdS = nx.at - HOLD_BACK;
      if (last && opts.notBefore !== undefined && holdS > st.at + 300 && this.start + st.dep + leg.s.length * DT < opts.notBefore) {
        const a = this.runTo(st.at, 0, holdS, 1), b = this.runTo(holdS, 0, nx.at, 1);
        const wait = opts.notBefore - this.start - st.dep - (a.s.length + b.s.length) * DT;
        if (wait > 5) {
          const n = Math.ceil(wait / DT), from = st.dep + a.s.length * DT;
          leg = { s: [...a.s, ...new Array<number>(n).fill(holdS), ...b.s], v: [...a.v, ...new Array<number>(n).fill(0), ...b.v] };
          this.hold = { s: holdS, from, to: from + n * DT };
        }
      }
      sv.push(...leg.s); vv.push(...leg.v);
    }
    const last = this.stops[this.stops.length - 1]!;
    for (let k = 0; k < 600; k++) { sv.push(last.at); vv.push(0); }
    this.ss = Float64Array.from(sv); this.vs = Float64Array.from(vv);
    this.startDelay = Number.isNaN(first.ttDep) ? 0 : Math.max(0, first.dep - first.ttDep);
    for (const st of this.stops) {
      st.doorsOpen = st.arr + DOORS_OPEN;
      if (Number.isFinite(st.dep)) { st.doorsWarn = st.dep - DOORS_WARN; st.doorsShut = st.dep - DOORS_SHUT; }
    }

    // the passenger's seat, in the middle car: what they asked for, on the side asked or the side with more to see
    const pref: SeatPref = { ...DEFAULT_SEAT, ...(opts.seat ?? {}) };
    this.seatSide = pref.side === 'left' || pref.side === 'right' ? pref.side : this.bestSide();
    this.car = rideCar(this.unit); this.seats = seatsOf(this.unit, this.car);
    const avoid = new Set(opts.avoid ?? []);
    const by = opts.near !== undefined ? this.seats[opts.near] : undefined;
    this.seat = by ? nearestSeat(this.seats, by, i => avoid.has(i) || i === opts.near) : Math.max(0, pickSeat(this.unit, this.seats, pref, this.seatSide, i => avoid.has(i)));
    const mySeat = this.seats[this.seat]!;
    // the seat facing theirs stays free, so the view across is clear
    const opposite = this.seats.findIndex(s => s !== mySeat && s.facing === -mySeat.facing && s.v === mySeat.v && Math.abs(s.u - mySeat.u) < 1.6 && (s.u - mySeat.u) * mySeat.facing > 0);

    let walked = 0;
    if (altered) {
      walked = this.alterWalk(shownFrame, mySeat);
      this.alteration = { from: this.frames[shownFrame]!.platform ?? '', to: first.platform ?? '', t: ALTER_SAY, walked };
    }
    this.tSeated = this.boardWalk(first, mySeat, walked);
    this.tStand = last.doorsOpen + 2;
    this.tArrived = this.alightWalk(last, mySeat);

    this.people(g, opposite, avoid);
    this.makeEvents();
    this.makeAnnouncements();
  }

  // ---- the train ----

  /** The lowest line speed over the train's length with its middle at s, m/s. */
  private limitOver(s: number): number {
    const a = s - this.length / 2, b = s + this.length / 2;
    let v = Math.min(lineSpeed(this.leg, a), lineSpeed(this.leg, s));
    for (const [from, mph] of this.leg.speeds) if (from > a && from <= b) v = Math.min(v, mph * MPH);
    return v;
  }

  /** Run from a stand at s0 to a stand at s1 in about `want` seconds, or as quickly as the line allows: the fraction
   *  of the line speed the driver holds to is found by halving (never below EASE_MIN of it). */
  private runToTime(s0: number, s1: number, want: number): { s: number[]; v: number[] } {
    let best = this.runTo(s0, 0, s1, 1);
    if (!(best.s.length * DT < want - 5)) return best;
    let lo = EASE_MIN, hi = 1;
    for (let k = 0; k < 10; k++) {
      const mid = (lo + hi) / 2, r = this.runTo(s0, 0, s1, mid);
      if (r.s.length * DT > want) lo = mid; else { hi = mid; best = r; }
    }
    return best;
  }

  /** Run from s0 at v0 to a stand at s1, held to `ease` of the line speed: samples every DT, the last stopped at s1. */
  private runTo(s0: number, v0: number, s1: number, ease = 1): { s: number[]; v: number[] } {
    const S: number[] = [], V: number[] = [];
    let s = s0, v = v0;
    for (let n = 0; n < 200000; n++) {
      // look ahead from where the front will be: every drop in the limit before the stop, and the stop itself
      const sNext = s + v * DT, front = sNext + this.length / 2;
      let allowed = this.limitOver(sNext) * ease;
      for (const [from, mph] of this.leg.speeds) {
        if (from <= front || from > s1 + this.length) continue;
        allowed = Math.min(allowed, Math.sqrt((mph * MPH) ** 2 + 2 * BRAKE * (from - front)));
      }
      allowed = Math.min(allowed, Math.sqrt(2 * BRAKE * Math.max(0, s1 - sNext)));
      const acc = Math.min(ACCEL, POWER / Math.max(v, 0.1));
      v = v < allowed ? Math.min(allowed, v + acc * DT) : Math.max(allowed, v - BRAKE_MAX * DT, 0);
      s += v * DT;
      if (s >= s1 - 0.03 || (s1 - s < 0.4 && v < 0.15)) { S.push(s1); V.push(0); break; }
      S.push(s); V.push(v);
    }
    return { s: S, v: V };
  }

  /** The train's middle, speed and acceleration at t (before it's seen it waits where it's first seen). */
  train(t: number, out: { s: number; v: number; a: number } = { s: 0, v: 0, a: 0 }): { s: number; v: number; a: number } {
    const x = (t - this.tSeen) / DT, n = this.ss.length;
    if (x <= 0) { out.s = this.ss[0]!; out.v = this.vs[0]!; out.a = 0; return out; }
    const i = Math.min(n - 2, Math.floor(x)), f = Math.min(1, x - i);
    out.s = this.ss[i]! + (this.ss[i + 1]! - this.ss[i]!) * f; out.v = this.vs[i]! + (this.vs[i + 1]! - this.vs[i]!) * f;
    out.a = (this.vs[i + 1]! - this.vs[i]!) / DT;
    return out;
  }

  /** The first t at which the train's middle reaches chainage s (Infinity if it never does). */
  timeAt(s: number): number {
    let lo = 0, hi = this.ss.length - 1;
    if (this.ss[hi]! < s) return Infinity;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (this.ss[mid]! >= s) hi = mid; else lo = mid + 1; }
    return this.tSeen + lo * DT;
  }

  /** The whole timeline's samples, for tests and tools: [t, s, v]. */
  samples(): { t: number; s: number; v: number }[] {
    return Array.from(this.ss, (s, i) => ({ t: this.tSeen + i * DT, s, v: this.vs[i]! }));
  }

  // ---- the passenger ----

  private key(t: number, where: Pax['where'], frame: number, u: number, v: number, h: number, yaw: number, walking = false, seated = false, fade = 0): void {
    this.keys.push({ t, where, frame, u, v, h, yaw, walking, seated, fade });
  }

  /** The door of the ride car nearest a seat, as u from the train's middle. */
  private doorFor(seat: Seat): number {
    const d = this.unit.doors.reduce((a, b) => (Math.abs(b - seat.u) < Math.abs(a - seat.u) ? b : a));
    return d + carMiddle(this.unit, this.car);
  }
  /** Where the passenger waits for the train on frame f: back from the edge, a little past their door. */
  private waitSpot(f: PlatformFrame, seat: Seat): { u: number; v: number } { return { u: this.doorFor(seat) + 3.2, v: sgn(f.side) * (EDGE + 2.4) }; }

  /** The platform alteration's walk: waiting on the platform it was shown on, told, then along the station's path to
   *  the new one (a straight walk out of sight if the data has no path). Keys from t = 0; when they're there. */
  private alterWalk(shown: number, seat: Seat): number {
    const f0 = this.frames[shown]!, f1 = this.frames[0]!, a = this.waitSpot(f0, seat), b = this.waitSpot(f1, seat);
    const pa = frameXZ(f0, a.u, a.v), pb = frameXZ(f1, b.u, b.v);
    const face0 = yawTo(0, -sgn(f0.side));
    this.key(0, 'platform', shown, a.u, a.v, EYE_STAND, face0);
    let t = ALTER_GO; this.key(t, 'platform', shown, a.u, a.v, EYE_STAND, face0);
    // the path between the two platforms, from the data, or none
    const paths = (this.route.places[f0.place] as { paths?: { from: string; to: string; points: [number, number, number?][] }[] } | undefined)?.paths ?? [];
    const fwd = paths.find(p => p.from === f0.platform && p.to === f1.platform), back = paths.find(p => p.from === f1.platform && p.to === f0.platform);
    const raw = fwd?.points ?? (back ? [...back.points].reverse() : null);
    const pts: { x: number; z: number; dy: number }[] = [{ x: pa.x, z: pa.z, dy: 0 }];
    if (raw) for (const [lat, lon, dy] of raw) { const p = toXZ(lat, lon, this.route.origin); pts.push({ x: p.x, z: p.z, dy: dy ?? 0 }); }
    pts.push({ x: pb.x, z: pb.z, dy: 0 });
    const hidden = !raw;
    let prevYaw = yawWorld(pts[1]!.x - pts[0]!.x, pts[1]!.z - pts[0]!.z);
    t += 0.6; this.key(t, 'world', 0, pts[0]!.x, pts[0]!.z, EYE_STAND, prevYaw, true, false, 0);
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i]!, q = pts[i - 1]!, d = Math.hypot(p.x - q.x, p.z - q.z), climb = Math.abs(p.dy - q.dy);
      if (d < 0.05 && climb < 0.05) continue;
      const yaw = d > 0.05 ? yawWorld(p.x - q.x, p.z - q.z) : prevYaw;
      if (Math.abs(wrap(yaw - prevYaw)) > 0.6) { t += 0.4; this.key(t, 'world', 0, q.x, q.z, EYE_STAND + q.dy, yaw, true, false, hidden ? 1 : 0); }
      // stairs at about half pace along the slope
      t += Math.max(d, climb * 2) / (climb > 0.3 ? WALK * 0.55 : WALK);
      this.key(t, 'world', 0, p.x, p.z, EYE_STAND + p.dy, yaw, true, false, hidden && i < pts.length - 1 ? 1 : 0);
      prevYaw = yaw;
    }
    const face1 = yawTo(0, -sgn(f1.side));
    this.key(t + 0.001, 'platform', 0, b.u, b.v, EYE_STAND, wrap(prevYaw), true);
    t += 0.8; this.key(t, 'platform', 0, b.u, b.v, EYE_STAND, face1);
    return t;
  }

  /** From the platform to sitting down: keys from t (0, or after the alteration's walk); when they're seated. */
  private boardWalk(st: Stop, seat: Seat, from: number): number {
    const f = this.frames[0]!, side = sgn(st.side), face = yawTo(0, -side);
    const door = this.doorFor(seat), sm = carMiddle(this.unit, this.car), sv = seat.v, aisle = this.unit.aisleV;
    const { u: u0, v: v0 } = this.waitSpot(f, seat);
    if (!from) this.key(0, 'platform', 0, u0, v0, EYE_STAND, face);
    let t = Math.max(from, st.doorsOpen + 1.5);
    this.key(t, 'platform', 0, u0, v0, EYE_STAND, face);
    // to the doorway
    const edgeV = side * (EDGE + 0.45), toward = yawTo(door - u0, edgeV - v0);
    t += 0.4; this.key(t, 'platform', 0, u0, v0, EYE_STAND, toward, true);
    t += Math.hypot(u0 - door, v0 - edgeV) / WALK; this.key(t, 'platform', 0, door, edgeV, EYE_STAND, face, true);
    // the step up, into the vestibule
    const step = this.unit.floor - PLATFORM;
    t += 0.8; this.key(t, 'platform', 0, door, side * EDGE, EYE_STAND + step, face, true);
    this.key(t + 0.001, 'train', 0, door, side * EDGE, EYE_STAND, face, true);
    t += 1.0; this.key(t, 'train', 0, door, aisle, EYE_STAND, face, true);
    // along the aisle to the row, then into the seat and down
    const rowU = seat.u + sm, dir = rowU >= door ? 0 : Math.PI;
    t += 0.6; this.key(t, 'train', 0, door, aisle, EYE_STAND, dir, true);
    t += Math.abs(rowU - door) / WALK; this.key(t, 'train', 0, rowU, aisle, EYE_STAND, dir, true);
    const sideFace = yawTo(0, sv - aisle);
    t += 0.5; this.key(t, 'train', 0, rowU, aisle, EYE_STAND, sideFace, true);
    t += Math.abs(sv - aisle) / (WALK * 0.6); this.key(t, 'train', 0, rowU, sv * 0.96, EYE_STAND, sideFace, true);
    t += 1.2; this.key(t, 'train', 0, rowU + 0.12 * seat.facing, sv * (seat.byWindow ? 0.86 : 1), EYE_SEAT, seat.facing > 0 ? 0 : Math.PI, false, true);
    return t;
  }

  /** From standing up at the last stop to walking clear on its platform: when they've arrived. */
  private alightWalk(st: Stop, seat: Seat): number {
    const i = this.stops.length - 1, side = sgn(st.side), out = yawTo(0, side), sm = carMiddle(this.unit, this.car);
    const door = this.doorFor(seat), aisle = this.unit.aisleV, su = seat.u + sm;
    let t = this.tStand;
    this.key(t, 'train', i, su + 0.12 * seat.facing, seat.v * (seat.byWindow ? 0.86 : 1), EYE_SEAT, seat.facing > 0 ? 0 : Math.PI, false, true);
    const toAisle = yawTo(0, aisle - seat.v);
    t += 1.2; this.key(t, 'train', i, su, seat.v * 0.96, EYE_STAND, toAisle, true);
    t += Math.abs(seat.v - aisle) / (WALK * 0.6); this.key(t, 'train', i, su, aisle, EYE_STAND, toAisle, true);
    const dir = door >= su ? 0 : Math.PI;
    t += 0.5; this.key(t, 'train', i, su, aisle, EYE_STAND, dir, true);
    t += Math.abs(door - su) / WALK; this.key(t, 'train', i, door, aisle, EYE_STAND, dir, true);
    t += 0.5; this.key(t, 'train', i, door, aisle, EYE_STAND, out, true);
    t += 1.0; this.key(t, 'train', i, door, side * EDGE, EYE_STAND, out, true);
    this.key(t + 0.001, 'platform', i, door, side * EDGE, EYE_STAND + this.unit.floor - PLATFORM, out, true);
    t += 0.8; this.key(t, 'platform', i, door, side * (EDGE + 0.6), EYE_STAND, out, true);
    // and away along the platform towards the concourse (the way the train ran in)
    t += 0.6; this.key(t, 'platform', i, door, side * (EDGE + 0.6), EYE_STAND, 0, true);
    t += Math.hypot(9, 1.6) / WALK; this.key(t, 'platform', i, door + 9, side * (EDGE + 2.2), EYE_STAND, 0, false);
    return t;
  }

  /** Where the passenger is at t, into out. */
  private paxAt(t: number, out: Pax): void {
    const ks = this.keys;
    let lo = 0, hi = ks.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (ks[mid]!.t <= t) lo = mid; else hi = mid - 1; }
    const a = ks[lo]!, b = ks[lo + 1];
    out.where = a.where; out.frame = a.frame; out.walking = a.walking; out.seated = a.seated;
    if (!b || b.where !== a.where || b.frame !== a.frame || t <= a.t) { out.u = a.u; out.v = a.v; out.h = a.h; out.yaw = a.yaw; out.fade = a.fade; return; }
    const f0 = Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t || 1))), f = f0 * f0 * (3 - 2 * f0);
    out.u = a.u + (b.u - a.u) * f0; out.v = a.v + (b.v - a.v) * f0; out.h = a.h + (b.h - a.h) * f0;
    out.yaw = a.yaw + wrap(b.yaw - a.yaw) * f; out.fade = a.fade + (b.fade - a.fade) * f;
  }

  // ---- everyone else ----

  private people(g: { rngState: number }, opposite: number, avoid: Set<number>): void {
    const n = this.seats.length, taken = new Int32Array(n), cars = this.unit.cars, doors = this.unit.doors.length;
    const reserved = new Set([this.seat, opposite, ...avoid]);
    const free = (): number => {
      for (let k = 0; k < 40; k++) { const i = Math.floor(rand(g) * n); if (!taken[i] && !reserved.has(i)) return i; }
      return -1;
    };
    const sit = (on: number) => { const seat = free(); if (seat < 0) return; taken[seat] = 1; this.riders.push({ seat, on, off: Infinity, look: rand(g) }); };
    const doorAt = (d: number) => carMiddle(this.unit, Math.floor(d / doors)) + this.unit.doors[d % doors]!;
    const reach = Math.min(this.length, 150) / 2;   // the stretch of platform people stand on, either side of the stop
    // aboard when it arrives at the first call
    const already = Math.round(n * Math.min(0.85, 0.06 + this.crowd * 0.35 + rand(g) * 0.1));
    for (let k = 0; k < already; k++) sit(-1);
    this.stops.forEach((st, si) => {
      const side = sgn(st.side), last = si === this.stops.length - 1;
      // off: some here, everyone at the end
      let off = 0;
      if (si > 0) for (const rd of this.riders) {
        if (rd.off !== Infinity || rd.on > st.arr) continue;
        if (last || rand(g) < 0.22) { rd.off = st.doorsOpen + 0.5 + rand(g) * 4; taken[rd.seat] = 0; off++; }
      }
      // the rest of the train, seen leaving on the platform (near the passenger's end of it)
      const offAll = si === 0 ? Math.floor(rand(g) * 4) : off * cars + Math.floor(rand(g) * (last ? 30 : 6));
      for (let k = 0; k < Math.min(offAll, 16); k++) {
        let door = doorAt(Math.floor(rand(g) * cars * doors));
        if (Math.abs(door) > reach) door = doorAt(this.car * doors + Math.floor(rand(g) * doors));
        const t0 = st.doorsOpen + 0.8 + rand(g) * 5, away = (rand(g) < 0.5 ? -1 : 1) * (3 + rand(g) * 6);
        this.figures.push({ frame: si, u0: door, v0: side * (EDGE + 0.4), u1: door + away, v1: side * (EDGE + 2 + rand(g) * 3), show: t0, move: t0, hide: t0 + 7, look: rand(g) });
      }
      st.off = offAll;
      if (last) return;
      // on: waiting on the platform, to the nearest door when they open; some take seats in this car
      const waiting = Math.round((si === 0 ? 5 + Math.floor(rand(g) * 8) : 1 + Math.floor(rand(g) * 6)) * (0.6 + this.crowd * 1.4));
      st.on = waiting;
      for (let k = 0; k < waiting; k++) {
        const u0 = (rand(g) * 2 - 1) * reach * 0.9, v0 = side * (EDGE + 1.6 + rand(g) * 3.2);
        let best = 0, bd = Infinity;
        for (let d = 0; d < cars * doors; d++) { const du = Math.abs(doorAt(d) - u0); if (du < bd) { bd = du; best = d; } }
        const door = doorAt(best), move = st.doorsOpen + 2 + rand(g) * 3, walk = Math.hypot(door - u0, Math.abs(v0) - EDGE) / WALK;
        // at an altered platform, they come over from the other one in the minute after it's announced
        const show = si === 0 && this.alteration ? ALTER_GO + 10 + rand(g) * 50 : -Infinity;
        this.figures.push({ frame: si, u0, v0, u1: door, v1: side * EDGE, show, move, hide: move + walk, look: rand(g) });
        if (Math.floor(best / doors) === this.car) sit(move + walk + 3 + rand(g) * 4);
      }
    });
  }

  // ---- what's worth seeing, and what's said ----

  private makeEvents(): void {
    const first = this.stops[0]!, last = this.stops[this.stops.length - 1]!;
    const arriveLand = Math.max(first.arr - 28, this.alteration ? this.alteration.walked + 0.2 : 0);
    this.events.push({ id: 'arrive', kind: 'arrive', name: 'Train arrives', t: first.arr, land: arriveLand });
    this.events.push({ id: 'board', kind: 'board', name: 'Your seat', t: this.tSeated + 0.2, land: this.tSeated + 0.2 });
    for (let i = 1; i < this.stops.length - 1; i++) { const st = this.stops[i]!; this.events.push({ id: 'call:' + st.id, kind: 'call', name: st.name, t: st.arr, land: st.arr - 25 }); }
    for (const p of this.leg.passes ?? []) {
      const t = this.timeAt(p.at), name = this.route.places[p.place]?.name ?? p.place;
      if (Number.isFinite(t) && p.at > first.at && p.at < last.at) this.events.push({ id: 'pass:' + p.place, kind: 'pass', name, t, land: t - 8 });
    }
    for (const f of this.leg.features ?? []) {
      if (!(f.worth || f.kind === 'viaduct' || f.kind === 'tunnel' || f.kind === 'landmark')) continue;
      const point = f.from === f.to || f.kind === 'landmark';
      const t = this.timeAt(point ? f.from : f.from - this.length / 2);
      if (Number.isFinite(t) && f.from > first.at && t < last.arr) this.events.push({ id: 'feature:' + f.id, kind: 'feature', name: f.name, t, land: t - (point ? 8 : 6) });
    }
    this.events.push({ id: 'end', kind: 'end', name: last.name, t: last.arr, land: last.arr - 30 });
    // never land before the passenger sits (bar the train's arrival), nor in the middle of their walk
    for (const e of this.events) if (e.kind !== 'arrive' && e.kind !== 'board') e.land = Math.max(e.land, this.tSeated + 0.5);
    this.events.sort((a, b) => a.t - b.t || a.land - b.land);
    // a run of things close together is one stop for Skip: the first of them, named for it
    let lead: JourneyEvent | null = null;
    for (const e of this.events) {
      if (lead && e.kind !== 'board' && lead.kind !== 'arrive' && e.land - lead.land < CLUSTER && e.kind !== 'end' && e.kind !== 'call') e.grouped = true;
      else lead = e;
    }
  }

  private makeAnnouncements(): void {
    const svc = this.leg.service, op = svc.operator, first = this.stops[0]!, last = this.stops[this.stops.length - 1]!;
    const names = this.stops.slice(1).map(s => s.name);
    const list = (xs: string[]) => (xs.length > 1 ? xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1] : xs[0] ?? '');
    const depHm = first.call.dep ? first.call.dep.slice(0, 5) : hhmm(this.start + first.dep);
    const plang = first.place.lang || svc.lang;
    // the platform's, made from the timetable, in the first place's language
    if (this.alteration) this.announcements.push({ t: this.alteration.t, lang: plang, where: 'platform', operator: op,
      text: `Platform alteration. The ${depHm} ${op} service to ${svc.headsign} will now depart from platform ${this.alteration.to}.` });
    const pf = first.platform ? `platform ${first.platform}` : 'this platform';
    const sayNext = Math.max(this.alteration ? this.alteration.walked + 5 : 3, first.arr - 75);
    const lateBy = Math.round((first.dep - first.ttDep) / 60);
    this.announcements.push({ t: sayNext, lang: plang, where: 'platform', operator: op,
      text: `The next train to arrive at ${pf} is the ${depHm} ${op} service to ${svc.headsign}. ${names.length > 1 ? `Calling at ${list(names)}.` : `Non-stop to ${names[0]}.`}`
        + (lateBy >= 2 ? ` This train is running approximately ${lateBy} minutes late.` : '') + (this.unit.cars !== this.leg.service.cars ? ` This train is formed of ${this.unit.cars} coaches only.` : '') });
    if (this.hold) this.announcements.push({ t: this.hold.from + 12, lang: svc.lang, where: 'train', operator: op,
      text: `We're being held at a red signal just outside ${last.name}, waiting for a train in front to clear the platform. We should be on the move again shortly.` });
    const given = this.leg.announcements ?? [];
    for (const a of given) {
      let t = NaN;
      if ('board' in a.when) t = first.dep + 15;
      else if ('approach' in a.when) { const id = a.when.approach, st = this.stops.find(s => s.id === id); if (st) t = Math.max(st.arr - 50, this.prevDep(st) + 12); }
      else if ('at' in a.when) t = this.timeAt(a.when.at);
      const audio = (a as { audio?: unknown }).audio;
      if (Number.isFinite(t)) this.announcements.push({ t, lang: a.lang, text: a.text, where: 'train', operator: op, ...(typeof audio === 'string' ? { audio } : {}) });
    }
    // where the data says nothing, the usual words, from the data
    if (!given.some(a => 'board' in a.when)) this.announcements.push({ t: first.dep + 15, lang: svc.lang, where: 'train', operator: op,
      text: `Welcome aboard this ${op} service to ${svc.headsign}. ${names.length > 1 ? `We will be calling at ${list(names)}.` : `Our next and final stop is ${names[0]}.`}` });
    for (let i = 1; i < this.stops.length; i++) {
      const st = this.stops[i]!;
      if (given.some(a => 'approach' in a.when && a.when.approach === st.id)) continue;
      const end = st === last;
      this.announcements.push({ t: Math.max(st.arr - 50, this.prevDep(st) + 12), lang: svc.lang, where: 'train', operator: op,
        text: end ? `We will shortly be arriving at ${st.name}, where this train terminates. Please remember to take all your belongings with you.` : `The next station is ${st.name}.` });
    }
    this.announcements.sort((a, b) => a.t - b.t);
  }

  private prevDep(st: Stop): number { const i = this.stops.indexOf(st); return i > 0 ? this.stops[i - 1]!.dep : 0; }

  /** The side with the view: the edge of the railway's formation, away from the tracks running alongside (the
   *  route's other lines and the other runs' tracks, within NEIGHBOUR m; the stretches over viaducts count thrice);
   *  where both sides are much alike, the side more of the landmarks stand on (sided from the track); the left on a tie. */
  private bestSide(): Side {
    // every other track as segments, in a grid of cells for the nearby ones
    const CELL = 25, grid = new Map<string, number[]>(), seg: number[] = [];
    const addLine = (pts: [number, number][]) => {
      let prev: { x: number; z: number } | null = null;
      for (const [lat, lon] of pts) {
        const q = toXZ(lat, lon, this.route.origin);
        if (prev) {
          const k = seg.length; seg.push(prev.x, prev.z, q.x, q.z);
          const steps = Math.max(1, Math.ceil(Math.hypot(q.x - prev.x, q.z - prev.z) / CELL));
          for (let i = 0; i <= steps; i++) {
            const x = prev.x + (q.x - prev.x) * i / steps, z = prev.z + (q.z - prev.z) * i / steps, key = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
            const l = grid.get(key); if (l) { if (l[l.length - 1] !== k) l.push(k); } else grid.set(key, [k]);
          }
        }
        prev = q;
      }
    };
    const lines = (this.leg as unknown as { lines?: { points?: [number, number][] }[] }).lines ?? [];
    for (const l of lines) if (Array.isArray(l.points)) addLine(l.points);
    for (const r of this.runs) if (r.leg.track !== this.leg.track) addLine(r.leg.track);
    const first = this.stops[0]!.at, last = this.stops[this.stops.length - 1]!.at;
    const high = (this.leg.features ?? []).filter(f => f.kind === 'viaduct' || f.kind === 'bridge');
    let left = 0, right = 0, total = 0;
    for (let sAt = first; sAt <= last; sAt += 25) {
      const p = this.track.at(sAt), rx = -p.dz, rz = p.dx, w = high.some(f => sAt >= f.from && sAt <= f.to) ? 3 : 1;
      let l = false, r = false;
      for (let gx = -1; gx <= 1; gx++) for (let gz = -1; gz <= 1; gz++) {
        for (const k of grid.get(`${Math.floor(p.x / CELL) + gx},${Math.floor(p.z / CELL) + gz}`) ?? []) {
          const ax = seg[k]!, az = seg[k + 1]!, ex = seg[k + 2]! - ax, ez = seg[k + 3]! - az, L2 = ex * ex + ez * ez || 1;
          // roughly alongside: running the same way (or the other), not crossing
          if (Math.abs(ex * p.dx + ez * p.dz) / Math.sqrt(L2) < 0.9) continue;
          const t = Math.max(0, Math.min(1, ((p.x - ax) * ex + (p.z - az) * ez) / L2)), qx = ax + ex * t - p.x, qz = az + ez * t - p.z;
          const d = qx * rx + qz * rz, along = Math.abs(qx * p.dx + qz * p.dz);
          if (along > 3 || Math.abs(d) < 1.5 || Math.abs(d) > NEIGHBOUR) continue;
          if (d > 0) r = true; else l = true;
        }
      }
      if (l) left += w; if (r) right += w; total += w;
    }
    if (total && Math.abs(left - right) > total * 0.1) return left < right ? 'left' : 'right';
    let score = 0;
    for (const f of this.leg.features ?? []) {
      if (!f.at) continue;
      const p = toXZ(f.at.lat, f.at.lon, this.route.origin);
      score += (sideOf(this.track, p.x, p.z) === 'right' ? 1 : -1) * (f.worth ? 2 : 1);
    }
    return score > 0 ? 'right' : 'left';
  }

  // ---- the state at a moment ----

  private tr = { s: 0, v: 0, a: 0 };

  /** The journey at t, into out (reused, so the loop allocates nothing). */
  at(t: number, out: Snapshot = blankSnapshot()): Snapshot {
    const tr = this.train(t, this.tr), first = this.stops[0]!;
    out.t = t; out.clock = this.start + t; out.s = tr.s; out.v = tr.v; out.a = tr.a; out.visible = t >= this.tSeen;
    out.phase = t < this.tSeen ? 'waiting' : t < first.doorsOpen + 1.5 ? 'arriving' : t < this.tSeated ? 'boarding'
      : t < this.tStand ? 'seated' : t < this.tArrived ? 'alighting' : 'arrived';
    out.at = -1; out.next = -1; out.doors = 0; out.doorSide = null; out.beeping = false;
    for (let i = 0; i < this.stops.length; i++) {
      const st = this.stops[i]!;
      if (t >= st.arr && t < st.dep) {
        out.at = i; out.next = i; out.doorSide = st.side;
        const open = Math.min(1, Math.max(0, (t - st.doorsOpen) / 2.2)), shut = Math.min(1, Math.max(0, (t - st.doorsShut) / 2));
        out.doors = open * (1 - shut); out.beeping = t >= st.doorsWarn && t < st.doorsShut + 0.5;
        break;
      }
      if (t < st.arr) { out.next = i; break; }
    }
    const nx = out.next >= 0 ? this.stops[out.next]! : null;
    out.delay = !nx ? 0 : out.next === 0 ? this.startDelay : Math.max(0, nx.arr - (Number.isNaN(nx.ttArr) ? nx.arr : nx.ttArr));
    out.feature = -1;
    const fs = this.leg.features ?? [];
    for (let i = 0; i < fs.length; i++) { const f = fs[i]!; if (f.to > f.from && tr.s >= f.from && tr.s <= f.to) { out.feature = i; break; } }
    this.paxAt(t, out.pax);
    out.caption = out.pax.fade > 0.5 && this.alteration ? `To platform ${this.alteration.to}` : '';
    return out;
  }

  /** The events still to come after t. */
  upcoming(t: number): JourneyEvent[] { return this.events.filter(e => e.t > t); }

  /** Where Skip lands from t, and what it's to: from the platform to the train arriving, while it's in or boarding to
   *  the seat, and riding to a few seconds before the next thing worth seeing; null once there's nothing left. */
  skip(t: number): { t: number; name: string } | null {
    const arrive = this.events.find(e => e.kind === 'arrive')!;
    if (t < arrive.land - 0.5) return { t: arrive.land, name: arrive.name };
    if (t < this.tSeated) return { t: this.tSeated + 0.2, name: 'Your seat' };
    for (const e of this.events) if (e.kind !== 'arrive' && e.kind !== 'board' && !e.grouped && e.land > t + 0.5) return { t: e.land, name: e.name };
    if (t < this.tArrived) return { t: this.tArrived, name: 'Arrived' };
    return null;
  }
}

/** The free seat nearest another (falling back to the first seat if none is free). */
function nearestSeat(seats: Seat[], by: Seat, taken: (i: number) => boolean): number {
  let best = 0, bd = Infinity;
  seats.forEach((s, i) => { if (taken(i)) return; const d = Math.hypot(s.u - by.u, s.v - by.v); if (d < bd) { bd = d; best = i; } });
  return best;
}

export function blankSnapshot(): Snapshot {
  return { t: 0, clock: 0, phase: 'waiting', s: 0, v: 0, a: 0, visible: false, at: -1, next: 0, doors: 0, doorSide: null, beeping: false, delay: 0, feature: -1, caption: '',
    pax: { where: 'platform', frame: 0, u: 0, v: 0, h: EYE_STAND, yaw: 0, walking: false, seated: false, fade: 0 } };
}

/** A save: which route and run, which seed and seat, how far along. Saves stay on the device. */
export const SAVE_VERSION = 1;
export interface JourneySave { v: number; route: string; run: string; seed: number; seat: SeatPref; alter: boolean | null; t: number }
