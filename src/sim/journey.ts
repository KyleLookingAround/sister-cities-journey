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
import { Track, lineSpeed, sideOf, speedIndex } from './route.ts';
import { Condensed, darkSpans } from './condense.ts';
import { borderWords, countryOfLang, langOf } from './borders.ts';
import { clockKey, timeChangeWords } from './zones.ts';
import { toXZ } from './geo.ts';
import { platformFit } from './platform.ts';
import { choosable, runsOf, type Run } from './services.ts';
import { Crowd } from './crowd.ts';
import { walkInFor, type WalkIn } from './walkin.ts';
import { fill, listIn, sayTime, sayingsFor } from './announce.ts';
import { dawnOf } from './dawn.ts';
import { EDGE, EYE_SEAT, EYE_STAND, DEFAULT_SEAT, PLATFORM, carMiddle, pickSeat, rideCar, seatsOf, trainLength, unitFor, lineFacts, type Seat, type SeatPref, type UnitSpec } from './units.ts';
import type { CallDef, LatLon, PlaceDef, RailLegDef, RouteDef } from './types.ts';

export const DT = 0.1;              // s between the timeline's samples
export const ACCEL = 0.8;           // m/s², pulling away
const POWER = 9;                    // m²/s³: the traction's limit, so it pulls harder slow than fast (0.45 m/s² at 20 m/s)
export const BRAKE = 0.65;          // m/s², the service brake the driver plans on
const BRAKE_MAX = 1.0;              // m/s², the most it ever sheds in a step
const APPROACH = 650;               // m before the first call the train is first seen
const APPROACH_V = 13.4;            // m/s (30 mph) running in to the first call
const RUN_IN = 70;                  // s before the timetabled departure a train on time arrives at the first call
const LEAD_MAX = 150, LEAD_MIN = 90;   // s the passenger waits on the platform for a train on time, at most and least
export const HOLD_BACK = 1500;      // m short of the last stop a train held for the headway stands (before Ardwick, where the lines close up)
const MIN_DWELL_FIRST = 45, MIN_DWELL = 30, MAX_WAIT = 60;
/** A tram at the street's lights: the chance they're red as it comes (about a stage's share), and the wait then (s,
 *  drawn between): never more than a stage, well short of a cycle (64 s and more, src/render/traffic/road-junctions.ts). The
 *  run times carry the average cost, with the braking and pulling away, 14 s a set (tools/line/transit.mjs, SIGNAL_WAIT). */
const SIGNAL_RED = 0.45, SIGNAL_MIN = 4, SIGNAL_MAX = 40;
/** A string's hash (FNV-1a), for a leg's own numbers. */
const hashStr = (t: string): number => { let h = 2166136261; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const EASE_MIN = 0.6;               // the least of the line speed a driver running early eases down to   // s: the least a train stands, and the most it waits for time
const DOORS_OPEN = 3.5, DOORS_WARN = 7, DOORS_SHUT = 4;   // s after stopping, and before leaving, the doors open, beep, shut
const WALK = 1.3;                   // m/s, the passenger's walking pace
const ALTER = 0.25;                 // the chance of a platform alteration at the first station
const ALTER_SAY = 10, ALTER_GO = 18;
const NEIGHBOUR = 6;                // m: a track this near alongside is a neighbour, not the view
const CLUSTER = 20;                 // s: things worth seeing closer than this to the one before share its skip   // s: the alteration's announced, and the passenger sets off
const MPH = 0.44704;
const LOOK = 8000;                   // m: farther ahead than this no drop in the limit matters yet (braking from 300 km/h takes 5.3 km)
const SEAM_GAP = 60;                 // m: a step along the timeline longer than this is a seam's jump (condense.ts)
const PLAYER_IDS = 1_000_000;        // the ids of the seats other real players hold (src/sim/crowd.ts addExternal)
const MORNING_BEFORE = 45 * 60;     // a sleeper calls the morning this long before its last stop at the latest, s (dawn if sooner)
const MORNING_FROM = 5 * 3600;      // and never before this on its clock, s after midnight

export type Phase = 'waiting' | 'arriving' | 'boarding' | 'seated' | 'alighting' | 'arrived';
export type Side = 'left' | 'right';

/** A platform the passenger can stand on: chainage `at` on a track, on one side of it. u runs along the track from `at`,
 *  v across it (positive to the right of the way trains run), heights above the platform. */
export interface PlatformFrame { track: Track; at: number; side: Side; place: string; platform: string | null;
  /** How deep the platform is back from its edge beside the train, m (src/sim/platform.ts). */
  depth?: number }

/** A call as the journey runs it: timetabled and actual times (t), where, and which side the platform is. */
export interface Stop {
  call: CallDef; place: PlaceDef; id: string; name: string; at: number; side: Side; platform: string | null;
  /** How deep its platform is back from the edge beside the train, m. */
  depth: number;
  /** Timetabled arrival and departure (t), NaN where the timetable has none. */
  ttArr: number; ttDep: number;
  /** When the train stops and leaves (t); the last stop's dep is Infinity. */
  arr: number; dep: number;
  doorsOpen: number; doorsWarn: number; doorsShut: number;
  /** People getting off and on the whole train. */
  off: number; on: number;
}

export interface JourneyEvent {
  id: string; kind: 'arrive' | 'board' | 'call' | 'pass' | 'feature' | 'morning' | 'end'; name: string;
  /** When it happens, and where a skip to it lands (a few seconds before). */
  t: number; land: number;
  /** Close behind the one before it, so Skip goes past it. */
  grouped?: boolean;
}

/** Something said: on the platform or the train, in a language, optionally a recording to play instead of speaking. */
export interface Announcement { t: number; lang: string; text: string; where: 'platform' | 'train'; operator: string; audio?: string }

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

// (where the passenger is, Pax, is the walk's type, src/sim/walk.ts: re-exported here for the views)
export type { Pax } from './walk.ts';
import type { Pax } from './walk.ts';
import { carWalk, freeSeats, seatWay, standSpots, type Place, type Spot } from './inside.ts';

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
  /** Which run (train): its id, or a service pattern's id for its first train (the leg's default run otherwise). */
  run?: string;
  seat?: Partial<SeatPref>;
  /** Force the platform alteration on or off (from the state, or seeded, otherwise). */
  alter?: boolean;
  /** The train's morning (src/sim/day.ts): its delay, formation, crowding and alteration. Drawn here when not given. */
  state?: RunState;
  /** The clock (s after midnight) before which it may not reach the last stop: held at a signal outside till then. */
  notBefore?: number;
  /** Which rail leg (its id): the route's first otherwise (a connection's, src/sim/legs.ts). */
  leg?: string;
  /** The clock the passenger reaches the platform, coming from another leg (src/sim/legs.ts): t = 0 then. */
  arriveAt?: number;
  /** How far short of the last stop it stands when held there, m (HOLD_BACK; more behind another train held there). */
  holdBack?: number;
  /** Seats in the ride car (Journey.seats order) taken by other real players on a shared departure (src/sim/shared.ts):
   *  neither the passenger nor anyone the sim seats takes them. */
  avoid?: number[];
  /** A seat (Journey.seats order) to sit as near as possible to, for a player joining another's journey. */
  near?: number;
  /** The trains (their runs' ids) the seats in `avoid` and `near` are on: on any other the seat numbers mean nothing
   *  and are left out (a day planned for riding together plans every train with them: a Pendolino's cars have no
   *  seat 80). Absent, they hold on any train. */
  avoidOn?: string; nearOn?: string;
  /** Start at the station's entrance and walk in to the platform (src/sim/walkin.ts), rather than on the platform. Not
   *  for a leg reached from another (arriveAt). */
  walkIn?: boolean;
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

/** The first rail leg of a route (the journey this slice rides), or the rail leg with this id. */
export function railLeg(route: RouteDef, id?: string): RailLegDef {
  const leg = route.legs.find((l): l is RailLegDef => l.kind === 'rail' && (!id || l.id === id));
  if (!leg) throw new Error(`route ${route.id} has no rail leg`);
  return leg;
}

/** The trains a player can choose for a route's rail leg, in departure order: id, the run as a leg, departure time. */
export function departures(route: RouteDef): { id: string; leg: RailLegDef; dep: string }[] {
  return choosable(runsOf(railLeg(route))).map(r => ({ id: r.id, leg: r.leg, dep: r.leg.calls[0]?.dep ?? '' }))
    .sort((a, b) => secs(a.dep || '0') - secs(b.dep || '0'));
}


/** A point in a platform frame to game metres. */
export function frameXZ(f: PlatformFrame, u: number, v: number): { x: number; z: number; dx: number; dz: number } {
  const p = f.track.at(f.at + u);
  return { x: p.x - p.dz * v, z: p.z + p.dx * v, dx: p.dx, dz: p.dz };
}

const sgn = (side: Side) => (side === 'right' ? 1 : -1);
const fitOf = (f: { side: Side; depth: number }) => ({ side: f.side, depth: f.depth });
/** How far back from the edge someone may stand on a platform `depth` deep, at most `want` m. */
const onPf = (depth: number | undefined, want: number) => Math.max(0.3, Math.min(want, (depth ?? 3) - 0.5));
const wrap = (a: number) => a - Math.round(a / (Math.PI * 2)) * Math.PI * 2;
const yawTo = (du: number, dv: number) => Math.atan2(-dv, du);
/** A world heading (dx, dz) as a yaw from north (-z), positive turning left. */
const yawWorld = (dx: number, dz: number) => Math.atan2(-dx, -dz);

/** Each leg's best side worked out (Journey.bestSide): by the stretch ridden, the route's origin and the tracks of its runs. */
const BEST_SIDE = new WeakMap<object, { first: number; last: number; origin: [number, number]; tracks: unknown[]; side: Side }[]>();

/** How far short of the track's end a train stands at a terminus, m: drawn up to the buffers. */
export const END_GAP = 8;
/** Where a train of `length` m stands (its middle's chainage) at a leg's first or last call: at the call's mark, unless
 *  that would leave its far end past the track drawn (a terminus, whose mark is its platform's middle or the station's
 *  node, the track ending at the buffers a few metres on; or a line cut short), when it draws up to END_GAP m short of
 *  the track's end, its whole length on the track. A track shorter than the train keeps the train's middle at the mark. */
export function standAt(at: number, length: number, trackLength: number, end: 'first' | 'last'): number {
  const half = length / 2;
  if (trackLength < length + 2 * END_GAP) return at;
  return end === 'first' ? Math.max(at, half + END_GAP) : Math.min(at, trackLength - half - END_GAP);
}

export class Journey {
  readonly route: RouteDef; readonly seed: number;
  /** The frame its metres are in: its leg's own (routeFor's `frames`), else the route's origin. */
  readonly origin: LatLon;
  readonly runs: Run[]; readonly run: Run;
  /** The run the train actually makes (an alteration's, if there is one), as a full leg. */
  readonly leg: RailLegDef;
  readonly unit: UnitSpec; readonly track: Track; readonly length: number;
  readonly stops: Stop[] = [];
  /** The platforms: frames[i] is stop i's, and after them the one the passenger first waits on if it was altered. */
  readonly frames: PlatformFrame[] = [];
  readonly events: JourneyEvent[] = [];
  readonly announcements: Announcement[] = [];
  /** Everyone else: their trips and what they do (src/sim/crowd.ts). */
  readonly passengers: Crowd;
  /** The car the passenger rides, its seats, the passenger's seat and the side it's on. */
  readonly car: number; readonly seats: Seat[]; readonly seatSide: Side;
  /** The seat they took on boarding (the one they're in at t, after any moves in the train: `seatAt`). */
  readonly seat: number;
  /** The car whose front row the crowd leaves to the passenger (the best seat, UnitSpec.best), else -1. */
  readonly frontKept: number;
  /** A platform alteration at the first station: the platform it was shown on, the one it leaves from, when it's
   *  announced, and when the passenger's walk there ends; or null. */
  readonly alteration: { from: string; to: string; t: number; walked: number } | null = null;
  /** When the train is first in sight, the passenger sits, stands at the end, and has arrived. */
  readonly tSeen: number; readonly tSeated: number; readonly tStand: number;
  /** (not readonly: a move in the train lays the walk off again from where they end up, seconds either way; what was
   *  built from it once, the night's pace's end and the timeline's length, keeps the first) */
  tArrived: number;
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
  /** Where a tram stood at the street's lights, and from and to when (t). */
  readonly signalWaits: { s: number; from: number; to: number }[] = [];
  /** The walk in through the station from its entrance (t = 0 there), or null when the journey starts on the platform. */
  readonly walkIn: WalkIn | null = null;
  /** When the walk in reaches the platform, and when the passenger stands where they wait on it (0 without a walk in). */
  readonly tPlatform: number = 0; readonly tReady: number = 0;
  /** The run's shorter journey (src/sim/condense.ts): its seams in the dark and its hurried stretches; or null. */
  readonly condensed: Condensed | null = null;

  constructor(route: RouteDef, seed: number, opts: JourneyOptions = {}) {
    this.route = route; this.seed = seed >>> 0;
    this.runs = runsOf(railLeg(route, opts.leg));
    const pickable = choosable(this.runs);
    // a run by its id, or the first of a service pattern's (avanti-euston: the Avanti in the window)
    this.run = pickable.find(r => r.id === opts.run) ?? this.runs.find(r => r.id === opts.run && !r.alt) ?? pickable.find(r => r.pattern === opts.run) ?? pickable[0] ?? this.runs[0]!;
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
    this.unit = unitFor(state ? { ...this.leg.service, cars: state.cars } : this.leg.service, opts.seat?.deck ?? DEFAULT_SEAT.deck, lineFacts(this.leg));
    this.length = trainLength(this.unit);
    this.origin = this.leg.frame?.origin ?? route.origin;
    // (the route as seen from this leg's frame: its platforms and the walk in measured there)
    const fr: RouteDef = this.origin === route.origin ? route : { ...route, origin: this.origin };
    this.track = new Track(this.leg.track, this.origin);
    if (this.leg.condense) {
      const c = new Condensed(this.leg.features ?? [], this.leg.calls.map(x => x.at), (this.leg.passes ?? []).map(x => x.at), this.track.length);
      if (c.active) this.condensed = c;
    }

    // the walk in through the station (src/sim/walkin.ts), to the platform the train is shown on, before the wait there
    let walkInTime = 0;
    if (opts.walkIn && opts.arriveAt === undefined) {
      const c = (altered ? this.run.leg : this.leg).calls[0]!, tr = altered ? new Track(this.run.leg.track, this.origin) : this.track;
      const fit = platformFit(fr, c.place, c.platform ?? null, tr, c.at, this.length), uWait = carMiddle(this.unit, rideCar(this.unit, opts.seat?.best !== false)) + 3.2;
      const w = walkInFor(fr, { track: tr, at: c.at, side: fit.side, depth: fit.depth, place: c.place, platform: c.platform ?? null }, uWait);
      this.walkIn = w; this.tPlatform = w.walk?.duration ?? 0;
      walkInTime = this.tPlatform + Math.abs(uWait - w.u) / WALK + 2;
    }
    // the clock: the passenger is on the platform a minute or two before the train's due in, and no earlier than the
    // route says; with the walk in, its few minutes before that
    const calls = this.leg.calls, c0 = calls[0]!, routeStart = secs(route.start);
    const firstDep = c0.dep ? secs(c0.dep) : routeStart + LEAD_MAX + RUN_IN, expDep = firstDep + known0;
    this.start = opts.arriveAt ?? Math.min(expDep - RUN_IN - LEAD_MIN, Math.max(routeStart, expDep - RUN_IN - LEAD_MAX)) - walkInTime;
    const tt = (hm?: string) => (hm ? secs(hm) - this.start : NaN);

    // the stops, timetabled
    for (const [i, call] of calls.entries()) {
      const place = route.places[call.place];
      if (!place) throw new Error(`call at unknown place ${call.place}`);
      const platform = call.platform ?? null;
      // (at either end of the leg the whole train stands on the track drawn: drawn up to a terminus's buffers)
      const at = i === 0 ? standAt(call.at, this.length, this.track.length, 'first') : i === calls.length - 1 ? standAt(call.at, this.length, this.track.length, 'last') : call.at;
      this.stops.push({ call, place, id: call.place, name: place.name, at, platform, ...fitOf(platformFit(fr, call.place, platform, this.track, at, this.length)),
        ttArr: tt(call.arr), ttDep: tt(call.dep), arr: 0, dep: Infinity, doorsOpen: 0, doorsWarn: Infinity, doorsShut: Infinity, off: 0, on: 0 });
    }
    if (this.stops.length < 2) throw new Error('a rail leg needs two calls');
    for (const st of this.stops) this.frames.push({ track: this.track, at: st.at, side: st.side, depth: st.depth, place: st.id, platform: st.platform });
    const first = this.stops[0]!;
    let shownFrame = 0;
    if (altered) {
      const t0 = new Track(this.run.leg.track, this.origin), o0 = this.run.leg.calls[0]!;
      this.frames.push({ track: t0, at: o0.at, ...fitOf(platformFit(fr, o0.place, o0.platform, t0, o0.at, this.length)), place: o0.place, platform: o0.platform ?? null });
      shownFrame = this.frames.length - 1;
    }

    // the timeline: running in to the first call, then stop to stop
    const sv: number[] = [], vv: number[] = [];
    const runIn = this.runTo(first.at - APPROACH, Math.min(APPROACH_V, this.limitOver(first.at - APPROACH)), first.at);
    const lead = firstDep - RUN_IN - this.start;
    this.tSeen = lead + delay0 - runIn.s.length * DT;
    // appended a value at a time: a long run's timeline is too long to spread as arguments
    for (const x of runIn.s) sv.push(x); for (const x of runIn.v) vv.push(x);
    const now = () => this.tSeen + sv.length * DT;
    // (the street's lights, and the numbers their waits are drawn from: the leg's and the run's own, so lights added to
    // one line move nothing else's draws)
    const sigs = this.leg.streetSignals ?? [], gs = { rngState: (hashStr(`${this.seed}|${this.leg.id}|${this.run.id}`) >>> 0) || 1 };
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
      const holdS = nx.at - (opts.holdBack ?? HOLD_BACK);
      if (last && opts.notBefore !== undefined && holdS > st.at + 300 && this.start + st.dep + leg.s.length * DT < opts.notBefore) {
        const a = this.runTo(st.at, 0, holdS, 1), b = this.runTo(holdS, 0, nx.at, 1);
        // a brief stand at the least, where stopping costs more time than it had in hand
        const wait = opts.notBefore - this.start - st.dep - (a.s.length + b.s.length) * DT;
        const n = Math.max(4, Math.ceil(wait / DT)), from = st.dep + a.s.length * DT;
        leg = { s: [...a.s, ...new Array<number>(n).fill(holdS), ...b.s], v: [...a.v, ...new Array<number>(n).fill(0), ...b.v] };
        this.hold = { s: holdS, from, to: from + n * DT };
      }
      // a tram held at the street's lights on the way (streetSignals: not within 30 m of a stop, nor where it's held
      // at the signal outside the last): each red or not, and how long, drawn from the leg's own numbers
      else if (sigs.length) {
        let pos = st.at, t = st.dep; const S: number[] = [], V: number[] = [];
        for (const x of sigs) {
          if (x <= st.at + 30 || x >= nx.at - 30) continue;
          const red = rand(gs) < SIGNAL_RED, w = Math.round(SIGNAL_MIN + rand(gs) * (SIGNAL_MAX - SIGNAL_MIN));
          if (!red) continue;
          const a = this.runTo(pos, 0, x, 1); for (const y of a.s) S.push(y); for (const y of a.v) V.push(y);
          const n = Math.ceil(w / DT), from = t + a.s.length * DT; for (let q = 0; q < n; q++) { S.push(x); V.push(0); }
          this.signalWaits.push({ s: x, from, to: from + n * DT }); pos = x; t = from + n * DT;
        }
        if (S.length) { const b = this.runToTime(pos, nx.at, due - t); leg = { s: [...S, ...b.s], v: [...V, ...b.v] }; }
      }
      for (const x of leg.s) sv.push(x); for (const x of leg.v) vv.push(x);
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
    // (the leading car's front row where the unit has a best seat and it's asked for: UnitSpec.best)
    this.car = rideCar(this.unit, pref.best !== false); this.frontKept = pref.best !== false && this.unit.best === 'front' ? this.car : -1; this.seats = seatsOf(this.unit, this.car);
    this.passengers = new Crowd(this);
    if (this.walkIn?.walk) this.passengers.setWalkIn(this.walkIn.walk, this.tPlatform);
    // other real players on a shared departure (src/sim/shared.ts) hold their seats: the crowd plans round them, and
    // neither it nor the passenger takes them; a player joining another's journey sits as near them as the car allows
    const ours = (run?: string) => !run || run === opts.state?.id;
    const avoid = new Set(ours(opts.avoidOn) ? (opts.avoid ?? []).filter(i => i >= 0 && i < this.seats.length) : []);
    if (avoid.size) this.passengers.addExternal([...avoid].map((seat, k) => ({ id: PLAYER_IDS + k, from: 0, to: this.stops.length - 1, car: this.car, seat })));
    const taken = (i: number) => avoid.has(i) || this.passengers.takenOnArrival(this.car, i);
    const by = opts.near !== undefined && ours(opts.nearOn) ? this.seats[opts.near] : undefined;
    this.seat = by ? nearestSeat(this.seats, by, i => taken(i) || i === opts.near) : Math.max(0, pickSeat(this.unit, this.seats, pref, this.seatSide, taken));
    const mySeat = this.seats[this.seat]!;
    // the seat facing theirs stays free, so the view across is clear
    const opposite = this.seats.findIndex(s => s !== mySeat && s.facing === -mySeat.facing && s.v === mySeat.v && Math.abs(s.u - mySeat.u) < 1.6 && (s.u - mySeat.u) * mySeat.facing > 0);

    // the walk in, on to where they wait on the platform the train's shown on
    const reached = this.walkIn ? this.inWalk(shownFrame, mySeat) : 0;
    this.tReady = reached;
    let walked = 0, go = ALTER_GO;
    if (altered) {
      go = Math.max(this.tPlatform + ALTER_GO, reached + 1.5);
      walked = this.alterWalk(shownFrame, mySeat, reached, go);
      this.alteration = { from: this.frames[shownFrame]!.platform ?? '', to: first.platform ?? '', t: this.tPlatform + ALTER_SAY, walked };
    }
    this.passengers.setPlayer({ car: this.car, seat: this.seat, opposite, door: this.doorFor(mySeat), alterGo: altered ? go : null });
    this.tSeated = this.boardWalk(first, mySeat, walked || reached);
    this.tStand = last.doorsOpen + 2;
    this.tArrived = this.alightWalk(last, { seat: mySeat });

    this.makeEvents();
    this.makeAnnouncements();
  }

  // ---- the train ----

  /** The lowest line speed over the train's length with its middle at s, m/s. */
  private limitOver(s: number): number {
    const a = s - this.length / 2, b = s + this.length / 2, sp = this.leg.speeds;
    let v = Math.min(lineSpeed(this.leg, a), lineSpeed(this.leg, s));
    // (the runs starting under the train, found by halving: a long line has thousands)
    for (let i = speedIndex(sp, a) + 1; i < sp.length && sp[i]![0] <= b; i++) if (sp[i]![0] > a) v = Math.min(v, sp[i]![1] * MPH);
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
    // distances ahead as the train feels them: less what a seam leaves out, each stretch over its hurry (condense.ts)
    const C = this.condensed, P = (x: number) => (C ? C.played(x) : x), go = (x: number, d: number) => (C ? C.advance(x, d) : x + d);
    const P1 = P(s1), limits = this.leg.speeds.filter(([from]) => from <= s1 + this.length).map(([from, mph]) => [P(from), mph * MPH] as const);
    let k = 0;
    for (let n = 0; n < 400000; n++) {
      // look ahead from where the front will be: every drop in the limit before the stop, and the stop itself
      const sNext = go(s, v * DT), front = P(sNext) + this.length / 2;
      let allowed = this.limitOver(sNext) * ease;
      // (the limits are in order and the front only moves on: a pointer to the first ahead of it, not a sweep of them all)
      while (k < limits.length && limits[k]![0] <= front) k++;
      for (let i = k; i < limits.length && limits[i]![0] - front <= LOOK; i++) { const [pf, lim] = limits[i]!; allowed = Math.min(allowed, Math.sqrt(lim ** 2 + 2 * BRAKE * (pf - front))); }
      allowed = Math.min(allowed, Math.sqrt(2 * BRAKE * Math.max(0, P1 - P(sNext))));
      const acc = Math.min(ACCEL, (this.unit.power ?? POWER) / Math.max(v, 0.1));
      v = v < allowed ? Math.min(allowed, v + acc * DT) : Math.max(allowed, v - BRAKE_MAX * DT, 0);
      s = go(s, v * DT);
      if (s >= s1 - 0.03 || (s1 - s < 0.4 && v < 0.15)) { S.push(s1); V.push(0); break; }
      S.push(s); V.push(v);
    }
    return { s: S, v: V };
  }

  /** The train's middle, speed and acceleration at t (before it's seen it waits where it's first seen). */
  train(t: number, out: { s: number; v: number; a: number } = { s: 0, v: 0, a: 0 }): { s: number; v: number; a: number } {
    const x = (t - this.tSeen) / DT, n = this.ss.length;
    if (x <= 0) { out.s = this.ss[0]!; out.v = this.vs[0]!; out.a = 0; return out; }
    const i = Math.min(n - 2, Math.floor(x)), f = Math.min(1, x - i), ds = this.ss[i + 1]! - this.ss[i]!;
    // across a seam the train is either side of it, never between (condense.ts)
    out.s = ds > SEAM_GAP ? (f < 1 ? this.ss[i]! : this.ss[i + 1]!) : this.ss[i]! + ds * f; out.v = this.vs[i]! + (this.vs[i + 1]! - this.vs[i]!) * f;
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

  // ---- Walk the train (docs/decisions/ADR-2026-12-18-walk-the-train.md): moving in their train ----
  /** Their moves in the train: when, and to which seat or spot (each knows its car; u from the car's middle, v across). */
  private moves: { t: number; to: Place }[] = [];
  /** Counts the changes to their moves, so a view that follows them (the guard, the papers) knows to look again. */
  revision = 0;
  private carSeats = new Map<number, Seat[]>();
  /** The seats of car k (seatsOf, kept): the boarding car's are `seats`. */
  seatsIn(k: number): Seat[] {
    if (k === this.car) return this.seats;
    let s = this.carSeats.get(k); if (!s) { s = seatsOf(this.unit, k); this.carSeats.set(k, s); }
    return s;
  }
  /** The places to stand in car k (src/sim/inside.ts standSpots: each with its id). */
  spotsIn(k: number): Spot[] { return standSpots(this.unit, k); }
  /** The seat they're in at t (the last they sat in, while they walk or stand): the one they boarded to, or the last
   *  they moved to. Every caller that wants the present asks with its own t (the page's T). */
  seatHere(t: number): Seat {
    let s = this.seats[this.seat]!;
    for (const m of this.moves) if (m.t <= t && 'seat' in m.to) s = m.to.seat;
    return s;
  }
  /** That seat's index in its car's list (seatsIn(seatHere(t).car)). */
  seatAt(t: number): number { const s = this.seatHere(t); return this.seatsIn(s.car).indexOf(s); }
  /** The car they're headed for at t: where their last move takes them, from the moment they set off (not where they
   *  are on the way: what's drawn follows where they stand, units.ts carUnder), else the one they boarded. */
  carAt(t: number): number { const p = this.placeAt(t); return 'seat' in p ? p.seat.car : p.car; }
  /** The seat they're sitting in at t, or null while they walk or stand: the boarding seat until the first move, then
   *  each move's seat once its walk is over. */
  seatedIn(t: number): { car: number; seat: number } | null {
    let last: { t: number; to: Place } | undefined;
    for (const m of this.moves) if (m.t <= t) last = m;
    if (!last) return { car: this.car, seat: this.seat };
    if (t < last.t + this.walkLength(last) || !('seat' in last.to)) return null;
    const st = last.to.seat; return { car: st.car, seat: this.seatsIn(st.car).indexOf(st) };
  }
  /** Their moves, for the save: each a time, a car, and a seat's index in it or a spot's id. */
  get moved(): Move[] {
    return this.moves.map(m => 'seat' in m.to ? { t: m.t, car: m.to.seat.car, seat: this.seatsIn(m.to.seat.car).indexOf(m.to.seat) } : { t: m.t, car: m.to.car, spot: m.to.id });
  }
  /** Where they are in their train once the moves before t are over: a seat, or a spot. */
  placeAt(t: number): Place {
    let p: Place = { seat: this.seats[this.seat]! };
    for (const m of this.moves) if (m.t <= t) p = m.to;
    return p;
  }
  /** The seats of car k (the one they're in at t, unless asked) free from t to the end of the ride: nobody holds them
   *  from then on (the crowd, planned with the passenger's first seat kept for them, never comes to one), and not the
   *  one they're in. */
  freeAt(t: number, k = this.carAt(t)): number[] {
    // (the seat they boarded to among them once they've left it: the crowd never takes it)
    const here = this.placeAt(t), held = new Set<number>();
    if ('seat' in here && here.seat.car === k) held.add(this.seatsIn(k).indexOf(here.seat));
    for (const tr of this.passengers.trips) if (tr.car === k && tr.seat >= 0 && tr.holdTo > t) held.add(tr.seat);
    return freeSeats(this.unit, k, held);
  }
  /** Whether they can set off at t: seated on the way (after boarding, a little before standing at the end), not
   *  already walking. */
  canMove(t: number): boolean {
    const last = this.moves[this.moves.length - 1];
    return t >= this.tSeated && t < this.tStand - 20 && (!last || t >= last.t + this.walkLength(last));
  }
  private walkLength(m: { t: number; to: Place }): number {
    const i = this.moves.indexOf(m), from = i > 0 ? this.moves[i - 1]!.to : { seat: this.seats[this.seat]! };
    return carWalk(this.unit, from, m.to)?.at(-1)?.t ?? 0;
  }
  /** Walk at t to a free seat (its index in its car) or a spot to stand (its id, `spotsIn`), in the car they're in or
   *  another of their unit (`car`; the one they're in at t if not given); false where they can't: not seated on the
   *  way, the seat taken, another unit (no way through), the walk not over before they stand at the end. A move
   *  earlier than the last (after going back in time) replaces those after it. */
  moveTo(t: number, to: ({ seat: number } | { spot: number }) & { car?: number }): boolean {
    const kept = this.moves.filter(m => m.t < t), was = this.moves;
    this.moves = kept;
    const ok = (() => {
      if (!this.canMove(t)) return false;
      const k = to.car ?? this.carAt(t);
      if (!Number.isInteger(k) || k < 0 || k >= this.unit.cars) return false;
      const seats = this.seatsIn(k);
      const place: Place | undefined = 'seat' in to ? (seats[to.seat] ? { seat: seats[to.seat]! } : undefined) : this.spotsIn(k)[to.spot];
      if (!place || ('seat' in to && !this.freeAt(t, k).includes(to.seat))) return false;
      const walk = carWalk(this.unit, this.placeAt(t), place);
      if (!walk || t + walk.at(-1)!.t > this.tStand - 2) return false;
      this.moves.push({ t, to: place });
      return true;
    })();
    if (!ok) { this.moves = was; return false; }
    this.revision++;
    this.ride();
    return true;
  }
  /** Lay the ride's keys again: the boarding walk's as they were, each move's walk, and the alighting from wherever they
   *  end up. */
  private ride(): void {
    this.keys = this.keys.filter(k => k.t <= this.tSeated);
    let from: Place = { seat: this.seats[this.seat]! };
    for (const m of this.moves) {
      for (const k of carWalk(this.unit, from, m.to)!) this.key(m.t + k.t, 'train', 0, k.u, k.v, k.h, k.yaw, k.walking, k.seated);
      from = m.to;
    }
    this.tArrived = this.alightWalk(this.stops[this.stops.length - 1]!, from);
  }

  private doorFor(seat: Seat): number { return this.doorAt(seat.u, seat.car); }
  /** The door nearest a place along car k (u from the car's middle; the boarding car's if not given), from the train's
   *  middle. */
  private doorAt(u: number, k = this.car): number {
    const d = this.unit.doors.reduce((a, b) => (Math.abs(b - u) < Math.abs(a - u) ? b : a));
    return d + carMiddle(this.unit, k);
  }
  /** Where the passenger waits for the train on frame f: back from the edge, a little past their door. */
  private waitSpot(f: PlatformFrame, seat: Seat): { u: number; v: number } { return { u: this.doorFor(seat) + 3.2, v: sgn(f.side) * (EDGE + onPf(f.depth, 2.4)) }; }

  /** The platform alteration's walk: waiting on the platform it was shown on, told, then along the station's path to
   *  the new one (a straight walk out of sight if the data has no path). Keys from t = 0; when they're there. */
  private alterWalk(shown: number, seat: Seat, from = 0, go = ALTER_GO): number {
    const f0 = this.frames[shown]!, f1 = this.frames[0]!, a = this.waitSpot(f0, seat), b = this.waitSpot(f1, seat);
    const pa = frameXZ(f0, a.u, a.v), pb = frameXZ(f1, b.u, b.v);
    const face0 = yawTo(0, -sgn(f0.side));
    if (!from) this.key(0, 'platform', shown, a.u, a.v, EYE_STAND, face0);
    let t = go; this.key(t, 'platform', shown, a.u, a.v, EYE_STAND, face0);
    // the path between the two platforms, from the data, or none
    const paths = (this.route.places[f0.place] as { paths?: { from: string; to: string; points: [number, number, number?][] }[] } | undefined)?.paths ?? [];
    const fwd = paths.find(p => p.from === f0.platform && p.to === f1.platform), back = paths.find(p => p.from === f1.platform && p.to === f0.platform);
    const raw = fwd?.points ?? (back ? [...back.points].reverse() : null);
    const pts: { x: number; z: number; dy: number }[] = [{ x: pa.x, z: pa.z, dy: 0 }];
    if (raw) for (const [lat, lon, dy] of raw) { const p = toXZ(lat, lon, this.origin); pts.push({ x: p.x, z: p.z, dy: dy ?? 0 }); }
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

  /** The walk in's end: from where it reaches the platform (frame f, at tPlatform) along it to where they wait, then
   *  turned to the track. When they're there. */
  private inWalk(fi: number, seat: Seat): number {
    const wIn = this.walkIn!, f = this.frames[fi]!, w = this.waitSpot(f, seat), face = yawTo(0, -sgn(f.side));
    const toward = yawTo(w.u - wIn.u, w.v - wIn.v), d = Math.hypot(w.u - wIn.u, w.v - wIn.v);
    // facing as the walk left them (its heading in the world, against the track's there)
    let start = toward;
    if (wIn.walk) { const p = f.track.at(f.at + wIn.u), end = wIn.walk.at(wIn.walk.duration, { where: 'world', frame: 0, u: 0, v: 0, h: 0, yaw: 0, walking: false, seated: false, fade: 0 }); start = wrap(end.yaw - yawWorld(p.dx, p.dz)); }
    let t = this.tPlatform;
    this.key(t, 'platform', fi, wIn.u, wIn.v, EYE_STAND, start, d > 0.3);
    if (d > 0.3) {
      t += 0.5 * Math.min(1, Math.abs(wrap(toward - start)) / (Math.PI / 2)); this.key(t, 'platform', fi, wIn.u, wIn.v, EYE_STAND, toward, true);
      t += d / WALK; this.key(t, 'platform', fi, w.u, w.v, EYE_STAND, toward, true);
    }
    t += 0.8; this.key(t, 'platform', fi, w.u, w.v, EYE_STAND, face);
    return t;
  }

  /** The stair from the vestibule of the door at u (along the car from its middle) to the deck, if the unit has one. */
  private stairFor(u: number): { from: number; to: number } | null {
    let best: { from: number; to: number } | null = null;
    for (const s of this.unit.stairs) if (!best || Math.abs(s.from - u) < Math.abs(best.from - u)) best = s;
    return best;
  }

  /** From the platform to sitting down: keys from t (0, or after the alteration's walk); when they're seated. */
  private boardWalk(st: Stop, seat: Seat, from: number): number {
    const f = this.frames[0]!, side = sgn(st.side), face = yawTo(0, -side);
    const door = this.doorFor(seat), sm = carMiddle(this.unit, this.car), sv = seat.v, aisle = this.unit.aisleV;
    const { u: u0, v: v0 } = this.waitSpot(f, seat);
    if (!from) this.key(0, 'platform', 0, u0, v0, EYE_STAND, face);
    // once the last one off at their door is down
    let t = Math.max(from, st.doorsOpen + 1.5, this.passengers.doorClear(0, this.passengers.doorIn(this.car, door)) + 0.4);
    this.key(t, 'platform', 0, u0, v0, EYE_STAND, face);
    // to the doorway
    const edgeV = side * (EDGE + 0.45), toward = yawTo(door - u0, edgeV - v0);
    t += 0.4; this.key(t, 'platform', 0, u0, v0, EYE_STAND, toward, true);
    t += Math.hypot(u0 - door, v0 - edgeV) / WALK; this.key(t, 'platform', 0, door, edgeV, EYE_STAND, face, true);
    // the step up, into the vestibule (on a double-deck train, at the vestibule's floor, not the deck's)
    const step = this.unit.entry - PLATFORM, vest = this.unit.entry - this.unit.floor;
    t += 0.8; this.key(t, 'platform', 0, door, side * EDGE, EYE_STAND + step, face, true);
    this.key(t + 0.001, 'train', 0, door, side * EDGE, EYE_STAND + vest, face, true);
    t += 1.0; this.key(t, 'train', 0, door, aisle, EYE_STAND + vest, face, true);
    // up or down the stair to the deck, then along the aisle to the row, into the seat and down
    const way = seatWay(this.unit, seat), rowU = way.u + sm, dir = rowU >= door ? 0 : Math.PI;
    t += 0.6; this.key(t, 'train', 0, door, aisle, EYE_STAND + vest, dir, true);
    const stair = this.stairFor(door - sm);
    if (stair) {
      const a = stair.from + sm, b = stair.to + sm;
      t += Math.abs(a - door) / WALK; this.key(t, 'train', 0, a, aisle, EYE_STAND + vest, dir, true);
      t += Math.max(Math.abs(b - a), Math.abs(vest) * 1.4) / (WALK * 0.55); this.key(t, 'train', 0, b, aisle, EYE_STAND, dir, true);
          }
    const onDeck = stair ? stair.to + sm : door;
    t += Math.abs(rowU - onDeck) / WALK; this.key(t, 'train', 0, rowU, aisle, EYE_STAND, dir, true);
    const sideFace = yawTo(0, sv - aisle);
    t += 0.5; this.key(t, 'train', 0, rowU, aisle, EYE_STAND, sideFace, true);
    if (way.inside !== null) {
      // (into a sleeper's room by its door, then to the berth)
      t += Math.abs(way.inside - aisle) / (WALK * 0.6); this.key(t, 'train', 0, rowU, way.inside, EYE_STAND, sideFace, true);
      t += Math.hypot(seat.u - way.u, sv * 0.96 - way.inside) / (WALK * 0.6); this.key(t, 'train', 0, seat.u + sm, sv * 0.96, EYE_STAND, yawTo(seat.u - way.u, sv * 0.96 - way.inside), true);
    } else { t += Math.abs(sv - aisle) / (WALK * 0.6); this.key(t, 'train', 0, rowU, sv * 0.96, EYE_STAND, sideFace, true); }
    t += 1.2; this.key(t, 'train', 0, seat.u + sm + 0.12 * seat.facing, sv * (seat.byWindow ? 0.86 : 1), EYE_SEAT, seat.facing > 0 ? 0 : Math.PI, false, true);
    return t;
  }

  /** From standing up at the last stop (or from where they stand) to walking clear on its platform: when they've arrived. */
  private alightWalk(st: Stop, from: Place): number {
    const k = 'seat' in from ? from.seat.car : from.car;
    const i = this.stops.length - 1, side = sgn(st.side), out = yawTo(0, side), sm = carMiddle(this.unit, k);
    const aisle = this.unit.aisleV;
    let t = this.tStand, su: number;
    if ('seat' in from) {
      const seat = from.seat, toAisle = yawTo(0, aisle - seat.v), way = seatWay(this.unit, seat); su = seat.u + sm;
      this.key(t, 'train', i, su + 0.12 * seat.facing, seat.v * (seat.byWindow ? 0.86 : 1), EYE_SEAT, seat.facing > 0 ? 0 : Math.PI, false, true);
      t += 1.2; this.key(t, 'train', i, su, seat.v * 0.96, EYE_STAND, toAisle, true);
      let v0 = seat.v;
      if (way.inside !== null) {
        // (out of a sleeper's room by its door)
        t += Math.hypot(way.u - seat.u, way.inside - seat.v * 0.96) / (WALK * 0.6); this.key(t, 'train', i, way.u + sm, way.inside, EYE_STAND, yawTo(way.u - seat.u, way.inside - seat.v * 0.96), true);
        su = way.u + sm; v0 = way.inside;
      }
      t += Math.abs(v0 - aisle) / (WALK * 0.6); this.key(t, 'train', i, su, aisle, EYE_STAND, toAisle, true);
    } else {
      // standing already (Walk the train): from their spot to the aisle
      su = from.u + sm; const toAisle = yawTo(0, aisle - from.v);
      this.key(t, 'train', i, su, from.v, EYE_STAND, toAisle, false);
      if (Math.abs(from.v - aisle) > 0.05) { t += Math.abs(from.v - aisle) / WALK; this.key(t, 'train', i, su, aisle, EYE_STAND, toAisle, true); }
    }
    const door = this.doorAt(su - sm, k);
    const dir = door >= su ? 0 : Math.PI, vest = this.unit.entry - this.unit.floor, stair = this.stairFor(door - sm);
    t += 0.5; this.key(t, 'train', i, su, aisle, EYE_STAND, dir, true);
    if (stair) {
      // along the deck to the stair, and up or down it to the vestibule
      const a = stair.to + sm, b = stair.from + sm;
      t += Math.abs(a - su) / WALK; this.key(t, 'train', i, a, aisle, EYE_STAND, dir, true);
      t += Math.max(Math.abs(b - a), Math.abs(vest) * 1.4) / (WALK * 0.55); this.key(t, 'train', i, b, aisle, EYE_STAND + vest, dir, true);
      t += Math.abs(door - b) / WALK; this.key(t, 'train', i, door, aisle, EYE_STAND + vest, dir, true);
    } else { t += Math.abs(door - su) / WALK; this.key(t, 'train', i, door, aisle, EYE_STAND, dir, true); }
    t += 0.5; this.key(t, 'train', i, door, aisle, EYE_STAND + vest, out, true);
    t += 1.0; this.key(t, 'train', i, door, side * EDGE, EYE_STAND + vest, out, true);
    this.key(t + 0.001, 'platform', i, door, side * EDGE, EYE_STAND + this.unit.entry - PLATFORM, out, true);
    t += 0.8; this.key(t, 'platform', i, door, side * (EDGE + onPf(st.depth, 0.6)), EYE_STAND, out, true);
    // and away along the platform towards the concourse (the way the train ran in)
    t += 0.6; this.key(t, 'platform', i, door, side * (EDGE + onPf(st.depth, 0.6)), EYE_STAND, 0, true);
    t += Math.hypot(9, 1.6) / WALK; this.key(t, 'platform', i, door + 9, side * (EDGE + onPf(st.depth, 2.2)), EYE_STAND, 0, false);
    return t;
  }

  /** Where the passenger is at t, into out. */
  private paxAt(t: number, out: Pax): void {
    if (this.walkIn?.walk && t < this.tPlatform) { this.walkIn.walk.at(t, out); return; }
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

  // ---- what's worth seeing, and what's said ----

  /** When a sleeper calls the morning: at the dawn at the train, or three quarters of an hour before its last stop if
   *  that's sooner (a winter sleeper arrives in the dark), never before five on its clock or in its first hour, nor in
   *  its last ten minutes; null for any other train. */
  private morningMemo: number | null | undefined;
  morningAt(): number | null {
    if (this.morningMemo !== undefined) return this.morningMemo;
    const first = this.stops[0]!, last = this.stops[this.stops.length - 1]!;
    let t: number | null = null;
    if (this.leg.sleeper) {
      t = Math.min(dawnOf(this) ?? Infinity, last.arr - MORNING_BEFORE);
      const clock = (((this.start + t) % 86400) + 86400) % 86400;
      if (clock < MORNING_FROM) t += MORNING_FROM - clock;
      if (t > last.arr - 600 || t < first.dep + 3600) t = null;
    }
    return (this.morningMemo = t);
  }

  private makeEvents(): void {
    const first = this.stops[0]!, last = this.stops[this.stops.length - 1]!;
    const arriveLand = Math.max(first.arr - 28, this.alteration ? this.alteration.walked + 0.2 : this.tReady ? this.tReady + 0.2 : 0);
    this.events.push({ id: 'arrive', kind: 'arrive', name: 'Train arrives', t: first.arr, land: arriveLand });
    this.events.push({ id: 'board', kind: 'board', name: 'Your seat', t: this.tSeated + 0.2, land: this.tSeated + 0.2 });
    for (let i = 1; i < this.stops.length - 1; i++) { const st = this.stops[i]!; this.events.push({ id: 'call:' + st.id, kind: 'call', name: st.name, t: st.arr, land: st.arr - 25 }); }
    const gone = (a: number, b = a) => !!this.condensed && this.condensed.skipped(a) && this.condensed.skipped(b);
    for (const p of this.leg.passes ?? []) {
      if (gone(p.at)) continue;
      const t = this.timeAt(p.at), name = this.route.places[p.place]?.name ?? p.place;
      if (Number.isFinite(t) && p.at > first.at && p.at < last.at) this.events.push({ id: 'pass:' + p.place, kind: 'pass', name, t, land: t - 8 });
    }
    for (const f of this.leg.features ?? []) {
      if (!(f.worth || f.kind === 'viaduct' || f.kind === 'tunnel' || f.kind === 'landmark') || gone(f.from, f.to)) continue;
      if (!skippableName(f.name)) continue;
      const point = f.from === f.to || f.kind === 'landmark';
      const t = this.timeAt(point ? f.from : f.from - this.length / 2);
      if (Number.isFinite(t) && f.from > first.at && t < last.arr) this.events.push({ id: 'feature:' + f.id, kind: 'feature', name: f.name, t, land: t - (point ? 8 : 6) });
    }
    // a sleeper's morning (what a berth's blinds and lights will wake to)
    const morning = this.morningAt(); if (morning !== null) this.events.push({ id: 'morning', kind: 'morning', name: 'Good morning', t: morning, land: morning - 5 });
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
    const depHm = first.call.dep ? first.call.dep.slice(0, 5) : hhmm(this.start + first.dep);
    const plang = first.place.lang || svc.lang;
    // the platform's, made from the timetable, in the first place's language and its way of saying things
    // (src/data/countries/announce.json)
    const P = sayingsFor(plang), T = sayingsFor(svc.lang), time = sayTime(depHm, P.say), base = { op, to: svc.headsign, time };
    if (this.alteration) this.announcements.push({ t: this.alteration.t, lang: plang, where: 'platform', operator: op, text: fill(P.alter, { ...base, p: this.alteration.to }) });
    const pf = first.platform ? fill(P.platform, { p: first.platform }) : P.here;
    const sayNext = Math.max(this.alteration ? this.alteration.walked + 5 : 3, first.arr - 75);
    const lateBy = Math.round((first.dep - first.ttDep) / 60);
    this.announcements.push({ t: sayNext, lang: plang, where: 'platform', operator: op,
      text: fill(names.length > 1 ? P.arrive : P.arriveNonstop, { ...base, platform: pf, p: first.platform ?? '', calls: listIn(names, P.and) })
        + (lateBy >= 2 ? ' ' + fill(P.late, { m: lateBy }) : '') + (this.unit.cars !== this.leg.service.cars ? ' ' + fill(P.short, { cars: this.unit.cars }) : '') });
    if (this.hold) this.announcements.push({ t: this.hold.from + 12, lang: svc.lang, where: 'train', operator: op, text: fill(T.hold, { last: last.name }) });
    const given = this.leg.announcements ?? [];
    for (const a of given) {
      let t = NaN;
      if ('board' in a.when) t = first.dep + 15;
      else if ('approach' in a.when) { const id = a.when.approach, st = this.stops.find(s => s.id === id); if (st) t = Math.max(st.arr - 50, this.prevDep(st) + 12); }
      else if ('at' in a.when) t = this.timeAt(a.when.at);
      const audio = (a as { audio?: unknown }).audio;
      if (Number.isFinite(t)) this.announcements.push({ t, lang: a.lang, text: a.text, where: 'train', operator: op, ...(typeof audio === 'string' ? { audio } : {}) });
    }
    // crossing a border: the welcome in the country's language (and the train's own, if another), said once the train
    // is out in the open in the new country (borders.ts, the country packs)
    const dark = darkSpans(this.leg.features ?? []);
    // and, into a country on other clocks, the local time now, once, after the welcome (src/sim/zones.ts)
    for (const b of this.leg.borders ?? []) {
      if (!(b.at > first.at && b.at < last.at)) continue;
      const under = dark.find(([x, y]) => b.at >= x && b.at <= y), t = this.timeAt(under ? under[1] : b.at) + (under ? 12 : 4);
      const words = borderWords(b.to, svc.lang);
      for (const w of words) if (Number.isFinite(t) && t < last.arr - 60) this.announcements.push({ t, lang: w.lang, text: w.text, where: 'train', operator: op });
      // in the train's language, then the new country's if it's another
      const tc = t + 6 + words.length * 9, langs = [svc.lang, langOf(b.to, svc.lang)].filter((l, i, a) => a.findIndex(x => x.split('-')[0] === l.split('-')[0]) === i);
      langs.forEach((l, i) => {
        const change = timeChangeWords(this.clockAt(b.at - 1), this.clockAt(b.at), this.route.date, this.start + tc, this.route.base ?? 'GB', l);
        if (change && Number.isFinite(tc) && tc < last.arr - 60) this.announcements.push({ t: tc + i * 8, lang: change.lang, text: change.text, where: 'train', operator: op });
      });
    }
    // and onto other clocks inside a country (Chicago to Denver, Winnipeg to Saskatoon): the local time said on the way
    // into the first stop on them, in the train's language
    for (let i = 1; i < this.stops.length; i++) {
      const a = this.stops[i - 1]!, st = this.stops[i]!, ka = this.clockOf(a), kb = this.clockOf(st);
      if (ka === kb || countryOfLang(a.place.lang || svc.lang) !== countryOfLang(st.place.lang || svc.lang)) continue;
      const tc = Math.max(st.arr - 110, this.prevDep(st) + 30), change = timeChangeWords(ka, kb, this.route.date, this.start + tc, this.route.base ?? 'GB', svc.lang);
      if (change && Number.isFinite(tc)) this.announcements.push({ t: tc, lang: change.lang, text: change.text, where: 'train', operator: op });
    }
    // where the data says nothing, the usual words, from the data
    if (!given.some(a => 'board' in a.when)) this.announcements.push({ t: first.dep + 15, lang: svc.lang, where: 'train', operator: op,
      text: fill(names.length > 1 ? T.welcome : T.welcomeLast, { op, to: svc.headsign, calls: listIn(names, T.and), next: names[0] ?? '' }) });
    // a sleeper's calls only to pick up or only to set down (src/sim/calls.ts): named after the welcome, and said again
    // on the way into each, after its next-station words
    const between = this.stops.slice(1, -1);
    for (const [only, list] of [['pick-up', T.pickUpList], ['set-down', T.setDownList]] as const) {
      const at = between.filter(s => s.call.only === only).map(s => s.name);
      if (at.length) this.announcements.push({ t: first.dep + (only === 'pick-up' ? 40 : 55), lang: svc.lang, where: 'train', operator: op, text: fill(list, { calls: listIn(at, T.and) }) });
    }
    for (const st of between) if (st.call.only) this.announcements.push({ t: Math.max(st.arr - 50, this.prevDep(st) + 12) + 10, lang: svc.lang, where: 'train', operator: op,
      text: st.call.only === 'pick-up' ? T.pickUpHere : T.setDownHere });
    for (let i = 1; i < this.stops.length; i++) {
      const st = this.stops[i]!;
      if (given.some(a => 'approach' in a.when && a.when.approach === st.id)) continue;
      const end = st === last;
      this.announcements.push({ t: Math.max(st.arr - 50, this.prevDep(st) + 12), lang: svc.lang, where: 'train', operator: op,
        text: fill(end ? T.last : T.next, { next: st.name, op }) });
    }
    // a sleeper's morning: in the train's language, then the language of the country it's waking in, where it differs
    // and there are words for it (src/data/countries/announce.json)
    const tm = this.morningAt();
    if (tm !== null) {
      const ahead = this.stops.find(s => s.arr > tm) ?? last, hm = hhmm(this.start + last.arr);
      const say = (L: ReturnType<typeof sayingsFor>) => fill(L.morning, { to: last.name, time: sayTime(hm, L.say) });
      this.announcements.push({ t: tm, lang: svc.lang, where: 'train', operator: op, text: say(T) });
      const L = sayingsFor(ahead.place.lang || svc.lang), tongue = (l: string) => l.split('-')[0];
      if (tongue(L.lang) !== tongue(svc.lang) && tongue(L.lang) === tongue(ahead.place.lang || '')) this.announcements.push({ t: tm + 12, lang: L.lang, where: 'train', operator: op, text: say(L) });
    }
    // abroad, each stop said again in its own country's language after the train's (a night train out of München into
    // Italy: "Nächster Halt: Firenze", then "Prossima fermata: Firenze"), where there are words for it and the line's
    // data doesn't already say it in that language
    const tongue = (l: string) => l.split('-')[0];
    for (let i = 1; i < this.stops.length; i++) {
      const st = this.stops[i]!, L = sayingsFor(st.place.lang || svc.lang);
      if (tongue(L.lang) === tongue(svc.lang) || tongue(L.lang) !== tongue(st.place.lang || '')) continue;
      if (given.some(a => 'approach' in a.when && a.when.approach === st.id && tongue(a.lang) === tongue(L.lang))) continue;
      this.announcements.push({ t: Math.max(st.arr - 50, this.prevDep(st) + 12) + 6, lang: L.lang, where: 'train', operator: op,
        text: fill(st === last ? L.last : L.next, { next: st.name, op }) });
    }
    this.announcements.sort((a, b) => a.t - b.t);
  }

  /** The country the train is in at chainage s: the first stop's (from its language), then each border passed. */
  countryAt(s: number): string {
    let c = countryOfLang(this.stops[0]?.place.lang || this.leg.service.lang || 'en-GB');
    for (const b of this.leg.borders ?? []) if (b.at <= s) c = b.to;
    return c;
  }

  /** A stop's clock (src/sim/zones.ts): its region's zone in a country on several, else its country's. */
  clockOf(st: Stop): string { return clockKey(countryOfLang(st.place.lang || this.leg.service.lang || 'en-GB'), st.place.region); }

  /** The clock the train is on at chainage s: the last stop's passed, and over a border the first stop's beyond it (or
   *  the new country's, with none). */
  clockAt(s: number): string {
    let k = this.stops[0] ? this.clockOf(this.stops[0]) : clockKey(this.countryAt(s));
    for (const st of this.stops) if (st.at <= s) k = this.clockOf(st);
    for (const b of this.leg.borders ?? []) if (b.at <= s && !this.stops.some(st => st.at >= b.at && st.at <= s)) {
      const next = this.stops.find(st => st.at > b.at && countryOfLang(st.place.lang || '') === b.to);
      k = next ? this.clockOf(next) : clockKey(b.to);
    }
    return k;
  }

  private prevDep(st: Stop): number { const i = this.stops.indexOf(st); return i > 0 ? this.stops[i - 1]!.dep : 0; }

  /** The side with the view: the edge of the railway's formation, away from the tracks running alongside (the
   *  route's other lines and the other runs' tracks, within NEIGHBOUR m; the stretches over viaducts count thrice);
   *  where both sides are much alike, the side more of the landmarks stand on (sided from the track); the left on a tie. */
  private bestSide(): Side {
    // (the same for every train of the day that runs this leg between the same two places on the same tracks: worked out
    // once each, BEST_SIDE)
    const first0 = this.stops[0]!.at, last0 = this.stops[this.stops.length - 1]!.at, tracks = this.runs.map(r => r.leg.track);
    let known = BEST_SIDE.get(this.leg); if (!known) { known = []; BEST_SIDE.set(this.leg, known); }
    const hit = known.find(e => e.first === first0 && e.last === last0 && e.origin[0] === this.origin.lat && e.origin[1] === this.origin.lon && e.tracks.length === tracks.length && e.tracks.every((t, i) => t === tracks[i]));
    if (hit) return hit.side;
    const side = this.workOutBestSide();
    known.push({ first: first0, last: last0, origin: [this.origin.lat, this.origin.lon], tracks, side });
    return side;
  }
  private workOutBestSide(): Side {
    // every other track as segments, in a grid of cells for the nearby ones
    const CELL = 25, grid = new Map<string, number[]>(), seg: number[] = [];
    const addLine = (pts: [number, number][]) => {
      let prev: { x: number; z: number } | null = null;
      for (const [lat, lon] of pts) {
        const q = toXZ(lat, lon, this.origin);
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
      const p = toXZ(f.at.lat, f.at.lon, this.origin);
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

  /** Where the walk in goes: "Platform 4" (the platform the train's shown on). */
  get walkTarget(): string { const p = this.frames[this.alteration ? this.frames.length - 1 : 0]?.platform; return p ? `Platform ${p.split(';')[0]}` : 'The platform'; }

  /** The events still to come after t. */
  upcoming(t: number): JourneyEvent[] { return this.events.filter(e => e.t > t); }

  /** Where Skip lands from t, and what it's to: from the platform to the train arriving, while it's in or boarding to
   *  the seat, and riding to a few seconds before the next thing worth seeing; null once there's nothing left. */
  skip(t: number): { t: number; name: string } | null {
    const arrive = this.events.find(e => e.kind === 'arrive')!;
    if (this.walkIn && t < this.tReady - 0.5) return { t: this.tReady, name: this.walkTarget };
    if (t < arrive.land - 0.5) return { t: arrive.land, name: arrive.name };
    if (t < this.tSeated) return { t: this.tSeated + 0.2, name: 'Your seat' };
    for (const e of this.events) if (e.kind !== 'arrive' && e.kind !== 'board' && !e.grouped && e.land > t + 0.5) return { t: e.land, name: e.name };
    if (t < this.tArrived) return { t: this.tArrived, name: 'Arrived' };
    return null;
  }
}

/** Whether a map feature's name is worth a Skip button: a name a passenger would know, not a ref, a numeral, a bare saint's
 *  name or a bridge's description ("Bridge over a road", "Bridge 12", "VII", "A 4", "St. Paul"). Stations and calls always are. */
export function skippableName(name: string): boolean {
  const n = name.trim();
  if (n.replace(/[^\p{L}]/gu, '').length < 4) return false;                              // "D", "VII", "A6"
  if (/^[IVXLCDM]+$/.test(n) || /\d/.test(n)) return false;                              // numerals and refs ("N 4", "Bridge 12", "B6184")
  if (/^(road |foot|rail|under|over)?bridge\b/i.test(n) || /\b(bridge|under|tunnel) (over|under)\b/i.test(n) || /^(a |the )?(road|footpath|footbridge|bridge|underbridge|subway)$/i.test(n)) return false;
  if (/^St\.? \p{L}+$/u.test(n) || /^(Saint|Sankt) \p{L}+$/u.test(n)) return false;      // a bare saint's name is a church nobody can place
  return true;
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
export const SAVE_VERSION = 6;
/** A move in the train, as saved: when, and to a seat (its index in their car) or a spot. */
export type Move = { t: number; car: number } & ({ seat: number } | { spot: number });
export interface JourneySave { v: number; route: string; run: string; seed: number; seat: SeatPref; alter: boolean | null; t: number; /** the way and the step of the trip (src/sim/legs.ts) */ way?: string; step?: number; /** whether it began with the walk in */ walkIn?: boolean; /** their moves in the train (Walk the train) */ moves?: Move[] }
