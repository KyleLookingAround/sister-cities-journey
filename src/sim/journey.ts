// The passenger's journey on a rail leg, as a timeline worked out once from the route and the seed: the train's
// chainage and speed every tenth of a second (accelerating, held to the line speed, braking ahead of each drop in the
// limit and each stop, standing at each call until its time), the passenger's walk from the platform to a window seat
// and off again at the end, who else gets on and off, the announcements, and the things worth skipping to. Pure and
// seeded: the same route and seed give the same journey, in a test and on the page. Time t is sim seconds from the
// route's start (the passenger arriving on the platform); the clock is the route's start plus t.
import { rand } from './random.ts';
import { Track, lineSpeed, sideOf } from './route.ts';
import { toXZ } from './geo.ts';
import { CAR, DOOR_U, EDGE, EYE_SEAT, EYE_STAND, AISLE_V, carMiddle, seats, type Seat } from './cabin.ts';
import type { CallDef, PlaceDef, RailLegDef, RouteDef } from './types.ts';

export const DT = 0.1;              // s between the timeline's samples
export const ACCEL = 0.8;           // m/s², pulling away
const POWER = 9;                    // m²/s³: the traction's limit, so it pulls harder slow than fast (0.45 m/s² at 20 m/s)
export const BRAKE = 0.65;          // m/s², the service brake the driver plans on
const BRAKE_MAX = 1.0;              // m/s², the most it ever sheds in a step
const APPROACH = 650;               // m before the first call the train is first seen
const APPROACH_V = 13.4;            // m/s (30 mph) running in to the first call
const RUN_IN = 70;                  // s before the timetabled departure a train on time arrives at the first call
const MIN_DWELL_FIRST = 45, MIN_DWELL = 30;   // s, the least a train stands at the first call and at the others
const DOORS_OPEN = 3.5, DOORS_WARN = 7, DOORS_SHUT = 4;   // s after stopping, and before leaving, the doors open, beep, shut
const WALK = 1.3;                   // m/s, the passenger's walking pace
const SEAT_PICK = { bay: -1.95, facing: 1 as const };    // the passenger's seat: a forward-facing table bay
const MPH = 0.44704;

export type Phase = 'waiting' | 'arriving' | 'boarding' | 'seated' | 'alighting' | 'arrived';
export type Side = 'left' | 'right';

/** A call as the journey runs it: timetabled and actual times (t), where, and which side the platform is. */
export interface Stop {
  call: CallDef; place: PlaceDef; id: string; name: string; at: number; side: Side;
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
}

export interface Announcement { t: number; lang: string; text: string; where: 'platform' | 'train' }

/** Someone in the passenger's car: which seat (cabin.seats() order), and when they sit and leave. */
export interface Rider { seat: number; on: number; off: number; look: number }
/** Someone on a platform: standing at (u0, v0) from show, walking to (u1, v1) from move until hide. In the stop's frame. */
export interface Figure { stop: number; u0: number; v0: number; u1: number; v1: number; show: number; move: number; hide: number; look: number }

/** Where the passenger is: in a stop's platform frame (u along the track from the stopping point, v across, h the eye
 *  above the platform) or the train's (u from the train's middle, v across, h the eye above the floor); yaw is the way
 *  they face, from the way the train runs, positive turning left. */
export interface Pax { frame: 'platform' | 'train'; stop: number; u: number; v: number; h: number; yaw: number; walking: boolean; seated: boolean }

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
  pax: Pax;
}

export interface JourneyOptions { seat?: 'left' | 'right' | 'auto' }

/** "HH:MM" or "HH:MM:SS" to seconds after midnight. */
export function secs(hhmm: string): number {
  const [h = 0, m = 0, s = 0] = hhmm.split(':').map(Number); return h * 3600 + m * 60 + s;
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

/** Which side of the train a call's platform is on: from the platform's edge in the map where the data has one, else
 *  the side the data gives, else the left (left-hand running puts the outer platform on the left). The line's drawing
 *  should place the platform by the same function. */
export function platformSide(route: RouteDef, leg: RailLegDef, call: CallDef, track: Track): Side {
  const pf = route.places[call.place]?.platforms?.find(p => p.id === call.platform) ?? route.places[call.place]?.platforms?.[0];
  const edge = pf?.edge;
  if (edge && edge.length) {
    const mid = edge[Math.floor(edge.length / 2)]!, p = toXZ(mid[0], mid[1], route.origin);
    return sideOf(track, p.x, p.z);
  }
  return pf?.side ?? 'left';
}

const sgn = (side: Side) => (side === 'right' ? 1 : -1);
const wrap = (a: number) => a - Math.round(a / (Math.PI * 2)) * Math.PI * 2;

export class Journey {
  readonly route: RouteDef; readonly leg: RailLegDef; readonly track: Track; readonly seed: number;
  readonly cars: number; readonly length: number;
  readonly stops: Stop[] = [];
  readonly events: JourneyEvent[] = [];
  readonly announcements: Announcement[] = [];
  readonly riders: Rider[] = [];
  readonly figures: Figure[] = [];
  readonly seats: Seat[] = seats();
  /** The passenger's seat (index into seats) and the side it's on. */
  readonly seat: number; readonly seatSide: Side;
  /** When the train is first in sight, boarding starts, the passenger sits, stands at the end, and has arrived. */
  readonly tSeen: number; readonly tSeated: number; readonly tStand: number; readonly tArrived: number;
  /** Seconds after midnight at t = 0. */
  readonly start: number;
  /** The timeline: chainage and speed at tSeen + i * DT. */
  private ss: Float64Array; private vs: Float64Array;
  private keys: Key[] = [];
  private startDelay: number;

  constructor(route: RouteDef, seed: number, opts: JourneyOptions = {}) {
    this.route = route; this.leg = railLeg(route); this.seed = seed >>> 0;
    this.track = new Track(this.leg.track, route.origin);
    this.cars = Math.max(1, this.leg.service.cars || 3); this.length = this.cars * CAR;
    this.start = secs(route.start);
    const g = { rngState: this.seed || 1 };
    const tt = (hm?: string) => (hm ? secs(hm) - this.start : NaN);

    // the stops, timetabled
    for (const call of this.leg.calls) {
      const place = route.places[call.place];
      if (!place) throw new Error(`call at unknown place ${call.place}`);
      this.stops.push({ call, place, id: call.place, name: place.name, at: call.at, side: platformSide(route, this.leg, call, this.track),
        ttArr: tt(call.arr), ttDep: tt(call.dep), arr: 0, dep: Infinity, doorsOpen: 0, doorsWarn: Infinity, doorsShut: Infinity, off: 0, on: 0 });
    }
    if (this.stops.length < 2) throw new Error('a rail leg needs two calls');

    // the train's delay leaving the first call: mostly on time, now and then a minute or two, rarely a few
    const r = rand(g);
    const delay0 = r < 0.7 ? 0 : r < 0.9 ? Math.round(20 + rand(g) * 70) : Math.round(100 + rand(g) * 140);
    const first = this.stops[0]!;
    const firstDep = Number.isNaN(first.ttDep) ? 360 : first.ttDep;

    // the timeline: running in to the first call, then stop to stop
    const sv: number[] = [], vv: number[] = [];
    const runIn = this.run(first.at - APPROACH, Math.min(APPROACH_V, lineSpeed(this.leg, first.at - APPROACH)), first.at);
    const arr0 = Math.max(5, firstDep - RUN_IN + delay0);
    this.tSeen = arr0 - runIn.s.length * DT;
    sv.push(...runIn.s); vv.push(...runIn.v);
    const now = () => this.tSeen + sv.length * DT;
    for (let i = 0; i < this.stops.length; i++) {
      const st = this.stops[i]!;
      st.arr = now();
      if (i === this.stops.length - 1) break;
      const want = Number.isNaN(st.ttDep) ? st.arr + MIN_DWELL : st.ttDep;
      const dep = Math.max(want, st.arr + (i === 0 ? MIN_DWELL_FIRST : MIN_DWELL));
      const n = Math.ceil((dep - st.arr) / DT);
      for (let k = 0; k < n; k++) { sv.push(st.at); vv.push(0); }
      st.dep = now();
      const next = this.stops[i + 1]!;
      const leg = this.run(st.at, 0, next.at);
      sv.push(...leg.s); vv.push(...leg.v);
    }
    // standing at the end a while
    const last = this.stops[this.stops.length - 1]!;
    for (let k = 0; k < 600; k++) { sv.push(last.at); vv.push(0); }
    this.ss = Float64Array.from(sv); this.vs = Float64Array.from(vv);
    this.startDelay = Math.max(0, first.dep - firstDep);
    for (const st of this.stops) {
      st.doorsOpen = st.arr + DOORS_OPEN;
      if (Number.isFinite(st.dep)) { st.doorsWarn = st.dep - DOORS_WARN; st.doorsShut = st.dep - DOORS_SHUT; }
    }

    // the passenger's seat: a window on the side asked for, or the side with more to see
    this.seatSide = opts.seat === 'left' || opts.seat === 'right' ? opts.seat : this.bestSide();
    const wv = this.seatSide === 'right' ? 1.075 : -1.075;
    this.seat = this.seats.findIndex(s => s.bay === SEAT_PICK.bay && s.facing === SEAT_PICK.facing && s.v === wv);
    const mySeat = this.seats[this.seat]!;
    // the seat opposite stays free, so the view across the table is clear
    const opposite = this.seats.findIndex(s => s.bay === mySeat.bay && s.facing === -mySeat.facing && s.v === mySeat.v);

    // the passenger's walk: on, and off at the end
    this.tSeated = this.boardWalk(first, mySeat);
    this.tStand = last.doorsOpen + 2;
    this.tArrived = this.alightWalk(last, mySeat);

    this.people(g, opposite);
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

  /** Run from s0 at v0 to a stand at s1: samples every DT, the last one stopped at s1. */
  private run(s0: number, v0: number, s1: number): { s: number[]; v: number[] } {
    const S: number[] = [], V: number[] = [];
    let s = s0, v = v0;
    for (let n = 0; n < 200000; n++) {
      // look ahead from where the front will be: every drop in the limit before the stop, and the stop itself
      const sNext = s + v * DT, front = sNext + this.length / 2;
      let allowed = this.limitOver(sNext);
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

  /** The train's middle and speed at t (before it's seen it waits where it's first seen). */
  train(t: number): { s: number; v: number; a: number } {
    const x = (t - this.tSeen) / DT, n = this.ss.length;
    if (x <= 0) return { s: this.ss[0]!, v: this.vs[0]!, a: 0 };
    const i = Math.min(n - 2, Math.floor(x)), f = Math.min(1, x - i);
    const s = this.ss[i]! + (this.ss[i + 1]! - this.ss[i]!) * f, v = this.vs[i]! + (this.vs[i + 1]! - this.vs[i]!) * f;
    return { s, v, a: (this.vs[i + 1]! - this.vs[i]!) / DT };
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

  private key(t: number, frame: 'platform' | 'train', stop: number, u: number, v: number, h: number, yaw: number, walking = false, seated = false): void {
    this.keys.push({ t, frame, stop, u, v, h, yaw, walking, seated });
  }

  /** From waiting on the first platform to sitting down: keys from t = 0, and when they're seated. */
  private boardWalk(st: Stop, seat: Seat): number {
    const side = sgn(st.side), face = side > 0 ? Math.PI / 2 : -Math.PI / 2;
    const door = DOOR_U.reduce((a, b) => (Math.abs(b - seat.u) < Math.abs(a - seat.u) ? b : a)) + carMiddle(Math.floor(this.cars / 2), this.cars);
    const u0 = door + 3.2, v0 = side * (EDGE + 2.4);
    this.key(0, 'platform', 0, u0, v0, EYE_STAND, face);
    let t = st.doorsOpen + 1.5;
    this.key(t, 'platform', 0, u0, v0, EYE_STAND, face);
    // to the doorway
    const edgeV = side * (EDGE + 0.45), d1 = Math.hypot(u0 - door, v0 - edgeV), toward = Math.atan2(-(edgeV - v0) * 1, door - u0);
    this.key(t + 0.4, 'platform', 0, u0, v0, EYE_STAND, toward, true);
    t += 0.4 + d1 / WALK;
    this.key(t, 'platform', 0, door, edgeV, EYE_STAND, face, true);
    // the step up, into the vestibule
    t += 0.8;
    this.key(t, 'platform', 0, door, side * EDGE, EYE_STAND + 0.185, face, true);
    this.key(t + 0.001, 'train', 0, door, side * EDGE, EYE_STAND, face, true);
    t += 1.0;
    this.key(t, 'train', 0, door, AISLE_V, EYE_STAND, face, true);
    // along the aisle to the row, then into the seat and down
    const dir = seat.u >= door ? 0 : Math.PI, rowU = seat.u;
    t += 0.6; this.key(t, 'train', 0, door, AISLE_V, EYE_STAND, dir, true);
    t += Math.abs(rowU - door) / WALK; this.key(t, 'train', 0, rowU, AISLE_V, EYE_STAND, dir, true);
    const sideFace = seat.v > AISLE_V ? -Math.PI / 2 : Math.PI / 2;
    t += 0.5; this.key(t, 'train', 0, rowU, AISLE_V, EYE_STAND, sideFace, true);
    t += Math.abs(seat.v - AISLE_V) / (WALK * 0.6); this.key(t, 'train', 0, rowU, seat.v * 0.96, EYE_STAND, sideFace, true);
    t += 1.2; this.key(t, 'train', 0, rowU + 0.12 * seat.facing, seat.v * 0.95, EYE_SEAT, seat.facing > 0 ? 0 : Math.PI, false, true);
    return t;
  }

  /** From standing up at the last stop to walking clear on its platform: when they've arrived. */
  private alightWalk(st: Stop, seat: Seat): number {
    const i = this.stops.length - 1, side = sgn(st.side), face = side > 0 ? -Math.PI / 2 : Math.PI / 2;
    const seatedYaw = seat.facing > 0 ? 0 : Math.PI;
    const door = DOOR_U.reduce((a, b) => (Math.abs(b - seat.u) < Math.abs(a - seat.u) ? b : a)) + carMiddle(Math.floor(this.cars / 2), this.cars);
    let t = this.tStand;
    this.key(t, 'train', i, seat.u + 0.12 * seat.facing, seat.v * 0.95, EYE_SEAT, seatedYaw, false, true);
    const toAisle = seat.v > AISLE_V ? Math.PI / 2 : -Math.PI / 2;
    t += 1.2; this.key(t, 'train', i, seat.u, seat.v * 0.96, EYE_STAND, toAisle, true);
    t += Math.abs(seat.v - AISLE_V) / (WALK * 0.6); this.key(t, 'train', i, seat.u, AISLE_V, EYE_STAND, toAisle, true);
    const dir = door >= seat.u ? 0 : Math.PI;
    t += 0.5; this.key(t, 'train', i, seat.u, AISLE_V, EYE_STAND, dir, true);
    t += Math.abs(door - seat.u) / WALK; this.key(t, 'train', i, door, AISLE_V, EYE_STAND, dir, true);
    t += 0.5; this.key(t, 'train', i, door, AISLE_V, EYE_STAND, face, true);
    t += 1.0; this.key(t, 'train', i, door, side * EDGE, EYE_STAND, face, true);
    this.key(t + 0.001, 'platform', i, door, side * EDGE, EYE_STAND + 0.185, face, true);
    t += 0.8; this.key(t, 'platform', i, door, side * (EDGE + 0.6), EYE_STAND, face, true);
    // and away along the platform towards the concourse (the way the train ran in)
    t += 0.6; this.key(t, 'platform', i, door, side * (EDGE + 0.6), EYE_STAND, 0, true);
    const away = door + 9;
    t += Math.hypot(9, 1.6) / WALK; this.key(t, 'platform', i, away, side * (EDGE + 2.2), EYE_STAND, 0, false);
    return t;
  }

  /** Where the passenger is at t, into out. */
  private paxAt(t: number, out: Pax): void {
    const ks = this.keys;
    // the keys run in time order; find the last one at or before t
    let lo = 0, hi = ks.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (ks[mid]!.t <= t) lo = mid; else hi = mid - 1; }
    const a = ks[lo]!, b = ks[lo + 1];
    out.frame = a.frame; out.stop = a.stop; out.walking = a.walking; out.seated = a.seated;
    if (!b || b.frame !== a.frame || t <= a.t) { out.u = a.u; out.v = a.v; out.h = a.h; out.yaw = a.yaw; return; }
    const f0 = Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t || 1))), f = f0 * f0 * (3 - 2 * f0);
    out.u = a.u + (b.u - a.u) * f0; out.v = a.v + (b.v - a.v) * f0; out.h = a.h + (b.h - a.h) * f;
    out.yaw = a.yaw + wrap(b.yaw - a.yaw) * f;
  }

  // ---- everyone else ----

  private people(g: { rngState: number }, opposite: number): void {
    const n = this.seats.length, mid = Math.floor(this.cars / 2), taken = new Int32Array(n);
    const reserved = new Set([this.seat, opposite]);
    const free = (): number => {
      for (let k = 0; k < 40; k++) { const i = Math.floor(rand(g) * n); if (!taken[i] && !reserved.has(i)) return i; }
      return -1;
    };
    const sit = (on: number) => { const seat = free(); if (seat < 0) return; taken[seat] = 1; this.riders.push({ seat, on, off: Infinity, look: rand(g) }); };
    // aboard when it arrives at the first call
    const already = 6 + Math.floor(rand(g) * 8);
    for (let k = 0; k < already; k++) sit(-1);
    this.stops.forEach((st, si) => {
      const side = sgn(st.side), last = si === this.stops.length - 1;
      // off: some here, everyone at the end
      let off = 0;
      for (const rd of this.riders) {
        if (rd.off !== Infinity || rd.on > st.arr) continue;
        if (si === 0) continue;
        if (last || rand(g) < 0.22) { rd.off = st.doorsOpen + 0.5 + rand(g) * 4; taken[rd.seat] = 0; off++; }
      }
      // the rest of the train, seen leaving on the platform
      const offAll = off * this.cars + Math.floor(rand(g) * (last ? 30 : 6));
      for (let k = 0; k < Math.min(offAll, 14); k++) {
        const door = this.doorAt(Math.floor(rand(g) * this.cars * 2)), t0 = st.doorsOpen + 0.8 + rand(g) * 5;
        const away = (rand(g) < 0.5 ? -1 : 1) * (3 + rand(g) * 6);
        this.figures.push({ stop: si, u0: door, v0: side * (EDGE + 0.4), u1: door + away, v1: side * (EDGE + 2 + rand(g) * 3), show: t0, move: t0, hide: t0 + 7, look: rand(g) });
      }
      st.off = offAll;
      if (last) return;
      // on: waiting on the platform, to the nearest door when they open; some take seats in this car
      const waiting = si === 0 ? 5 + Math.floor(rand(g) * 7) : 1 + Math.floor(rand(g) * 6);
      st.on = waiting;
      for (let k = 0; k < waiting; k++) {
        const u0 = (rand(g) - 0.5) * this.length * 0.9, v0 = side * (EDGE + 1.6 + rand(g) * 3.2);
        let best = 0, bd = Infinity;
        for (let d = 0; d < this.cars * 2; d++) { const du = Math.abs(this.doorAt(d) - u0); if (du < bd) { bd = du; best = d; } }
        const door = this.doorAt(best), move = st.doorsOpen + 2 + rand(g) * 3, walk = Math.hypot(door - u0, v0) / WALK;
        this.figures.push({ stop: si, u0, v0, u1: door, v1: side * EDGE, show: -Infinity, move, hide: move + walk, look: rand(g) });
        if (Math.floor(best / 2) === mid) sit(move + walk + 3 + rand(g) * 4);
      }
    });
  }

  /** Door d of the train (two a car, rear to front) as u from the train's middle. */
  private doorAt(d: number): number { return carMiddle(Math.floor(d / 2), this.cars) + DOOR_U[d % 2]!; }

  // ---- what's worth seeing, and what's said ----

  private makeEvents(): void {
    const first = this.stops[0]!, last = this.stops[this.stops.length - 1]!;
    this.events.push({ id: 'arrive', kind: 'arrive', name: 'Train arrives', t: first.arr, land: first.arr - 28 });
    this.events.push({ id: 'board', kind: 'board', name: 'Your seat', t: this.tSeated + 0.2, land: this.tSeated + 0.2 });
    for (let i = 1; i < this.stops.length - 1; i++) { const st = this.stops[i]!; this.events.push({ id: 'call:' + st.id, kind: 'call', name: st.name, t: st.arr, land: st.arr - 25 }); }
    for (const p of this.leg.passes ?? []) {
      const t = this.timeAt(p.at), name = this.route.places[p.place]?.name ?? p.place;
      if (Number.isFinite(t)) this.events.push({ id: 'pass:' + p.place, kind: 'pass', name, t, land: t - 8 });
    }
    for (const f of this.leg.features ?? []) {
      if (!(f.worth || f.kind === 'viaduct' || f.kind === 'tunnel' || f.kind === 'landmark')) continue;
      const point = f.from === f.to || f.kind === 'landmark';
      const t = this.timeAt(point ? f.from : f.from - this.length / 2);
      if (Number.isFinite(t)) this.events.push({ id: 'feature:' + f.id, kind: 'feature', name: f.name, t, land: t - (point ? 8 : 6) });
    }
    this.events.push({ id: 'end', kind: 'end', name: last.name, t: last.arr, land: last.arr - 30 });
    // never land before the passenger sits (bar the train's arrival), nor in the middle of their walk
    for (const e of this.events) if (e.kind !== 'arrive' && e.kind !== 'board') e.land = Math.max(e.land, this.tSeated + 0.5);
    this.events.sort((a, b) => a.t - b.t || a.land - b.land);
  }

  private makeAnnouncements(): void {
    const leg = this.leg, svc = leg.service, first = this.stops[0]!, last = this.stops[this.stops.length - 1]!;
    const names = this.stops.slice(1).map(s => s.name);
    const list = (xs: string[]) => (xs.length > 1 ? xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1] : xs[0] ?? '');
    // the platform's, before the train comes in: made from the timetable, in the first place's language
    const pf = first.call.platform ? `platform ${first.call.platform}` : 'this platform';
    const depHm = first.call.dep ? first.call.dep.slice(0, 5) : hhmm(this.start + first.dep);
    this.announcements.push({ t: Math.max(2, first.arr - 75), lang: first.place.lang || svc.lang, where: 'platform',
      text: `The next train to arrive at ${pf} is the ${depHm} ${svc.operator} service to ${svc.headsign}, calling at ${list(names)}.` });
    const given = leg.announcements ?? [];
    for (const a of given) {
      let t = NaN;
      if ('board' in a.when) t = first.dep + 15;
      else if ('approach' in a.when) { const id = a.when.approach, st = this.stops.find(s => s.id === id); if (st) t = Math.max(st.arr - 50, this.prevDep(st) + 12); }
      else if ('at' in a.when) t = this.timeAt(a.when.at);
      if (Number.isFinite(t)) this.announcements.push({ t, lang: a.lang, text: a.text, where: 'train' });
    }
    // where the data says nothing, the usual words, from the data
    if (!given.some(a => 'board' in a.when)) this.announcements.push({ t: first.dep + 15, lang: svc.lang, where: 'train',
      text: `Welcome aboard this ${svc.operator} service to ${svc.headsign}. We will be calling at ${list(names)}.` });
    for (let i = 1; i < this.stops.length; i++) {
      const st = this.stops[i]!;
      if (given.some(a => 'approach' in a.when && a.when.approach === st.id)) continue;
      const end = st === last;
      this.announcements.push({ t: Math.max(st.arr - 50, this.prevDep(st) + 12), lang: svc.lang, where: 'train',
        text: end ? `We will shortly be arriving at ${st.name}, where this train terminates. Please remember to take all your belongings with you.` : `The next station is ${st.name}.` });
    }
    this.announcements.sort((a, b) => a.t - b.t);
  }

  private prevDep(st: Stop): number { const i = this.stops.indexOf(st); return i > 0 ? this.stops[i - 1]!.dep : 0; }

  /** The side with more worth seeing (features standing somewhere, sided from the track); the right on a tie. */
  private bestSide(): Side {
    let score = 0;
    for (const f of this.leg.features ?? []) {
      if (!f.at) continue;
      const p = toXZ(f.at.lat, f.at.lon, this.route.origin);
      score += (sideOf(this.track, p.x, p.z) === 'right' ? 1 : -1) * (f.worth ? 2 : 1);
    }
    return score < 0 ? 'left' : 'right';
  }

  // ---- the state at a moment ----

  /** The journey at t, into out (reused, so the loop allocates nothing). */
  at(t: number, out: Snapshot = blankSnapshot()): Snapshot {
    const tr = this.train(t);
    out.t = t; out.clock = this.start + t; out.s = tr.s; out.v = tr.v; out.a = tr.a; out.visible = t >= this.tSeen;
    out.phase = t < this.tSeen ? 'waiting' : t < this.stops[0]!.doorsOpen + 1.5 ? 'arriving' : t < this.tSeated ? 'boarding'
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
    return out;
  }

  /** The events still to come after t. */
  upcoming(t: number): JourneyEvent[] { return this.events.filter(e => e.t > t); }

  /** Where Skip lands from t, and what it's to: from the platform to the train arriving, while it's in or boarding to
   *  the seat, and riding to a few seconds before the next thing worth seeing; null once there's nothing left. */
  skip(t: number): { t: number; name: string } | null {
    if (t < this.tSeen - 2) { const e = this.events.find(e => e.kind === 'arrive')!; if (e.land > t + 0.5) return { t: e.land, name: e.name }; }
    if (t < this.tSeated) return { t: this.tSeated + 0.2, name: 'Your seat' };
    for (const e of this.events) if (e.kind !== 'arrive' && e.kind !== 'board' && e.land > t + 0.5) return { t: e.land, name: e.name };
    if (t < this.tArrived) return { t: this.tArrived, name: 'Arrived' };
    return null;
  }
}

export function blankSnapshot(): Snapshot {
  return { t: 0, clock: 0, phase: 'waiting', s: 0, v: 0, a: 0, visible: false, at: -1, next: 0, doors: 0, doorSide: null, beeping: false, delay: 0, feature: -1,
    pax: { frame: 'platform', stop: 0, u: 0, v: 0, h: EYE_STAND, yaw: 0, walking: false, seated: false } };
}

/** A save: which route, which seed, how far along. Saves stay on the device. */
export const SAVE_VERSION = 1;
export interface JourneySave { v: number; route: string; seed: number; t: number; at: number }
