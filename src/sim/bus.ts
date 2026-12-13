// A bus or coach leg as a timeline, as src/sim/journey.ts does for a train: the passenger waits at the stop, the next
// bus (from the leg's timetable, a little late or early by the seed) pulls in with its front door at the pole, they
// board, tap in and climb to the top deck's front seat (a coach: the second row by the door), and it drives the real
// road: up to the speed limit where the road lets it, slower round corners, held at red lights now and then, through
// a slow patch of traffic or two, stopping where someone's waiting or the bell's been rung, and always at theirs. They
// ring the bell before it, stand, and step off at the kerb. Pure and seeded: the same leg, seed and arrival give the
// same ride. t is seconds from the passenger reaching the stop; the clock is `start` plus t.
import { rand } from './random.ts';
import { Track } from './route.ts';
import { toXZ } from './geo.ts';
import type { Pax, Phase, Announcement } from './journey.ts';
import { secs } from './journey.ts';
import { EYE_SEAT, EYE_STAND } from './units.ts';
import { countryOfLang, drivesLeft } from './borders.ts';
import type { BusLegDef, BusStopDef, RouteDef } from './types.ts';

export const BUS_DT = 0.1;
const ACC = 1.05, BRAKE = 1.1;           // m/s², a bus pulling away and braking gently for its standing passengers
const LAT = 1.6;                        // m/s², the most it takes round a corner
const GRID = 2;                         // m between the speed profile's samples
const RUN_IN = 160;                     // m of road before the first stop the bus is first seen on
const DOORS_OPEN = 2, DOORS_SHUT = 3;   // s after stopping the doors open; before leaving they shut
const MPH = 0.44704;
const CUT_SHOWN = 30, CUT_TAIL = 40;     // s of a transfer coach shown after sitting down, and before standing up
/** m the bus drives from the road's centre line (OSM's way), in its own lane by the kerb. */
export const LANE = 1.7;
/** Its lane's offset from the centre line, + to the left of the way it runs: on the country's side of the road. */
export const laneOffset = (country: string): number => (drivesLeft(country) ? LANE : -LANE);

/** A vehicle's shape as the sim and the view share it: length, deck floors above the road, the doors and the seat. */
export interface BusSpec {
  kind: 'double-decker' | 'single-decker' | 'coach';
  length: number; halfW: number;
  /** The lower deck's floor above the road, and the upper deck's (equal for one deck). */
  floor: number; upper: number;
  /** Doors along the bus from its middle (positive towards the front), on the left (the kerb side). */
  entry: number; exit: number;
  /** The stairs (a double-decker's), u and v. */
  stairs: { u: number; v: number } | null;
  /** The passenger's seat: u, v, and whether upstairs. */
  seat: { u: number; v: number; upper: boolean };
  note: string;
}

export function busSpec(kind: BusLegDef['service']['vehicle']): BusSpec {
  if (kind === 'coach') return { kind, length: 12.2, halfW: 1.275, floor: 1.15, upper: 1.15, entry: 5.1, exit: 5.1, stairs: null, seat: { u: 3.9, v: -0.55, upper: false },
    note: 'A stand-in for a 12 m touring coach (a single deck, its floor high over the luggage lockers, one door at the front), from memory.' };
  if (kind === 'single-decker') return { kind, length: 11.8, halfW: 1.275, floor: 0.35, upper: 0.35, entry: 5.0, exit: 0.6, stairs: null, seat: { u: 3.2, v: -0.55, upper: false },
    note: 'A stand-in for a low-floor single-deck bus, from memory.' };
  return { kind: 'double-decker', length: 11.4, halfW: 1.275, floor: 0.35, upper: 2.35, entry: 4.85, exit: 0.4, stairs: { u: 3.0, v: 0.62 }, seat: { u: 4.55, v: -0.56, upper: true },
    note: 'A stand-in for a 2020s low-floor double-decker (a Bee Network yellow one on the 192, about 11.4 m, its doors at the front and the middle, the stairs behind the driver), from memory.' };
}

export interface BusStopRun {
  def: BusStopDef; name: string; index: number;
  /** Where the bus's middle stands to put its entry door at the pole, m along the ride's road. */
  at: number;
  /** Whether it stops here, and when it arrives and leaves (t); Infinity where it doesn't stop. */
  call: boolean; arr: number; dep: number; doorsOpen: number; doorsShut: number;
  on: number; off: number;
}

export interface BusEvent { id: string; kind: 'arrive' | 'board' | 'call' | 'end' | 'bell'; name: string; t: number; land: number; grouped?: boolean }

export interface BusSnap {
  t: number; clock: number; phase: Phase;
  s: number; v: number; a: number; visible: boolean;
  /** The stop it stands at (index into stops) or -1; the next stop it'll call at. */
  at: number; next: number;
  doors: number; stopping: boolean; red: boolean;
  caption: string;
  pax: Pax;
}

interface Key extends Pax { t: number }

/** A seeded number generator's state. */
type G = { rngState: number };

export class BusRide {
  readonly leg: BusLegDef; readonly route: RouteDef; readonly seed: number;
  readonly spec: BusSpec;
  /** The road as driven: RUN_IN metres before the first stop, then the leg's road. */
  readonly road: Track; readonly offset: number;
  /** Its lane from the road's centre line, on the side its country drives on (laneOffset). */
  readonly lane: number;
  readonly start: number;
  readonly stops: BusStopRun[] = [];
  readonly from: number; readonly to: number;
  /** Departure from the first stop by the timetable (clock), and how late this bus runs (s). */
  readonly timetabled: number; readonly late: number;
  readonly events: BusEvent[] = [];
  readonly announcements: Announcement[] = [];
  /** Red lights it's held at: where and from when to when. */
  readonly holds: { s: number; from: number; to: number }[] = [];
  /** When the passenger rings the bell. */
  readonly bell: number;
  readonly tSeen: number; readonly tSeated: number; readonly tStand: number; readonly tArrived: number;
  /** A short transfer (the rail replacement coach): a little of the ride is shown, then from `from` the page fades and
   *  moves on to `to`, the coach nearly in; the time between still passes on the clock. Null for a ride shown whole. */
  readonly cut: { from: number; to: number } | null;
  /** Where the passenger waits at the stop, in the world (x, z), facing yaw. */
  readonly waitAt: { x: number; z: number; yaw: number };
  private ss: Float64Array; private vs: Float64Array;
  private keys: Key[] = [];

  constructor(route: RouteDef, leg: BusLegDef, seed: number, opts: { arriveAt: number; from?: number; to?: number; late?: number }) {
    this.route = route; this.leg = leg; this.seed = seed >>> 0; this.spec = busSpec(leg.service.vehicle);
    const g: G = { rngState: ((this.seed ^ hash(leg.id)) >>> 0) || 1 };
    const o = route.origin, pts = leg.road.map(([la, lo]) => toXZ(la, lo, o));
    // the road, with a run-in straight back from the first point
    const p0 = pts[0]!, p1 = pts[Math.min(3, pts.length - 1)]!, L0 = Math.hypot(p1.x - p0.x, p1.z - p0.z) || 1;
    const back = { x: p0.x - (p1.x - p0.x) / L0 * RUN_IN, z: p0.z - (p1.z - p0.z) / L0 * RUN_IN };
    const k = 111320, kx = k * Math.cos(o.lat * Math.PI / 180);
    const backLL: [number, number] = [o.lat - back.z / k, o.lon + back.x / kx];
    this.road = new Track([backLL, ...leg.road], o); this.offset = RUN_IN;
    this.lane = laneOffset(countryOfLang(route.places[leg.from]?.lang ?? 'en-GB'));
    this.from = opts.from ?? 0; this.to = opts.to ?? leg.stops.length - 1;
    this.start = opts.arriveAt;

    // which bus: the first from the timetable that reaches the stop after the passenger, a little late or early
    const every = Math.max(1, leg.timetable.every) * 60, first = leg.timetable.first ? secs(leg.timetable.first) : Math.floor(opts.arriveAt / every) * every;
    const r = rand(g), late = opts.late ?? (r < 0.55 ? Math.round(rand(g) * 70) - 20 : r < 0.88 ? Math.round(60 + rand(g) * 180) : Math.round(240 + rand(g) * 240));
    const toStop = this.from > 0 ? (leg.stops[this.from]!.at / 6) : 0;   // rough minutes to the boarding stop at city pace
    let n = Math.max(0, Math.ceil((opts.arriveAt + 75 - late - toStop - first) / every));
    this.timetabled = first + n * every; this.late = late;
    void n;

    // the stops: where the bus's middle stands for each, and whether it calls (someone waiting, or the bell)
    const doorU = this.spec.entry;
    leg.stops.forEach((def, i) => {
      const mine = i === this.from || i === this.to, between = i > this.from && i < this.to;
      const call = mine || (between && rand(g) < (leg.replacement ? 1 : 0.62));
      const on = i === this.from ? 2 + Math.floor(rand(g) * 6) : call && i < this.to ? Math.floor(rand(g) * 4) : 0;
      const off = call && i > this.from ? Math.floor(rand(g) * 4) + (i === this.to ? 3 : 0) : 0;
      this.stops.push({ def, name: shortName(def.name), index: i, at: RUN_IN + def.at - doorU, call, arr: Infinity, dep: Infinity, doorsOpen: Infinity, doorsShut: Infinity, on, off });
    });
    const firstStop = this.stops[this.from]!, lastStop = this.stops[this.to]!;
    lastStop.at = Math.min(lastStop.at, this.road.length - 1);

    // the speed it may do at each point: the limit (a little under), the corners, and a slow patch of traffic or two
    const N = Math.ceil(this.road.length / GRID) + 1, vlim = new Float64Array(N);
    let si = 0;
    for (let i = 0; i < N; i++) {
      const s = i * GRID - RUN_IN;
      while (si + 1 < leg.speeds.length && leg.speeds[si + 1]![0] <= s) si++;
      vlim[i] = (leg.speeds[si]?.[1] ?? 30) * MPH * 0.92;
    }
    const pa = { x: 0, z: 0, dx: 0, dz: 0 }, pb = { x: 0, z: 0, dx: 0, dz: 0 };
    for (let i = 0; i < N; i++) {
      const s = i * GRID; this.road.at(s - 9, pa); this.road.at(s + 9, pb);
      const turn = Math.abs(Math.atan2(pa.dx * pb.dz - pa.dz * pb.dx, pa.dx * pb.dx + pa.dz * pb.dz));
      if (turn > 0.02) vlim[i] = Math.min(vlim[i]!, Math.max(2.2, Math.sqrt(LAT * 18 / turn)));
    }
    const patches = leg.replacement ? 1 : 2 + Math.floor(rand(g) * 2);
    for (let k2 = 0; k2 < patches; k2++) {
      const c = RUN_IN + rand(g) * leg.stops[leg.stops.length - 1]!.at, half = 80 + rand(g) * 160, f = 0.35 + rand(g) * 0.3;
      for (let i = Math.max(0, Math.floor((c - half) / GRID)); i < Math.min(N, Math.ceil((c + half) / GRID)); i++) vlim[i] = Math.min(vlim[i]!, 13.4 * f);
    }

    // the halts in order: the calls, and the red lights it's held at (not where it's stopping anyway)
    type Halt = { s: number; stop: BusStopRun | null; wait: number };
    const halts: Halt[] = [];
    for (const st of this.stops) if (st.call && st.index >= this.from && st.index <= this.to) halts.push({ s: st.at, stop: st, wait: 0 });
    for (const sg of leg.signals ?? []) {
      const s = RUN_IN + sg - 6;
      if (s < firstStop.at + 20 || s > lastStop.at - 20 || halts.some(h => Math.abs(h.s - s) < 30)) continue;
      if (rand(g) < 0.42) halts.push({ s, stop: null, wait: 6 + rand(g) * 30 });
    }
    halts.sort((a, b) => a.s - b.s);

    // the timeline: from first seen (running in) through each halt to the last stop
    const S: number[] = [], V: number[] = [];
    const drive = (s0: number, v0: number, s1: number) => {
      const i1 = Math.min(N - 1, Math.floor(s1 / GRID)), vb = new Float64Array(i1 + 2);
      vb[i1 + 1] = 0;
      for (let i = i1; i >= 0; i--) { const ds = Math.max(0, s1 - i * GRID); vb[i] = Math.min(vlim[i]!, Math.sqrt(2 * BRAKE * ds), Math.sqrt(vb[i + 1]! ** 2 + 2 * BRAKE * GRID)); }
      const allowed = (s: number) => { const i = Math.max(0, Math.min(i1, Math.floor(s / GRID))), f = s / GRID - i; return Math.min(vb[i]! + (vb[i + 1]! - vb[i]!) * Math.max(0, Math.min(1, f)), Math.sqrt(2 * BRAKE * Math.max(0, s1 - s))); };
      let s = s0, v = v0;
      for (let n2 = 0; n2 < 400000; n2++) {
        const al = allowed(s + v * BUS_DT);
        v = v < al ? Math.min(al, v + ACC * BUS_DT) : Math.max(al, v - BRAKE * 1.6 * BUS_DT, 0);
        s += v * BUS_DT;
        if (s >= s1 - 0.05 || (s1 - s < 0.4 && v < 0.2)) { S.push(s1); V.push(0); return; }
        S.push(s); V.push(v);
      }
    };
    // the run in, timed so it pulls in at the first stop at its time
    const v0 = Math.min(vlim[0]!, 9);
    drive(0, v0, firstStop.at);
    const runIn = S.length * BUS_DT;
    const arrive0 = this.timetabled + late - this.start;   // the bus at the stop (t)
    this.tSeen = Math.max(-runIn + 1, arrive0 - runIn);
    const now = () => this.tSeen + S.length * BUS_DT;
    let s = firstStop.at;
    const stand = (sec: number) => { const n2 = Math.ceil(sec / BUS_DT); for (let k2 = 0; k2 < n2; k2++) { S.push(s); V.push(0); } };
    for (const h of halts) {
      if (h.stop === firstStop) {
        firstStop.arr = now(); firstStop.doorsOpen = firstStop.arr + DOORS_OPEN;
        // everyone on, the passenger last: they tap in and climb before it goes (the driver waits at the first stop)
        stand(DOORS_OPEN + 4 + firstStop.on * 3.5 + 11);
        firstStop.dep = now(); firstStop.doorsShut = firstStop.dep - DOORS_SHUT;
        continue;
      }
      drive(s, 0, h.s); s = h.s;
      if (h.stop) {
        const st = h.stop; st.arr = now(); st.doorsOpen = st.arr + DOORS_OPEN;
        if (st === lastStop) break;
        stand(DOORS_OPEN + 3 + st.off * 1.6 + st.on * 3.5 + rand(g) * 3);
        st.dep = now(); st.doorsShut = st.dep - DOORS_SHUT;
      } else {
        const from = now(); stand(h.wait); this.holds.push({ s: h.s, from, to: now() });
      }
    }
    for (let k2 = 0; k2 < 600; k2++) { S.push(lastStop.at); V.push(0); }
    this.ss = Float64Array.from(S); this.vs = Float64Array.from(V);

    // the passenger: waiting at the kerb, on and up to the seat, the bell, down and off
    const sp = this.spec, sgn = (def: BusStopDef) => (def.side === 'right' ? 1 : -1);
    const kerb = (st: BusStopRun, u: number, out = 2.6) => { const p = this.road.at(st.at + u), side = sgn(st.def); const k = (LANE + sp.halfW + out) * side; return { x: p.x - p.dz * k, z: p.z + p.dx * k, dx: p.dx, dz: p.dz }; };
    const w0 = kerb(firstStop, sp.entry + 2.5, 2.4);
    const lookUp = Math.atan2(w0.dx, w0.dz) + sgn(firstStop.def) * -0.5;   // back down the road, a little towards it
    this.waitAt = { x: w0.x, z: w0.z, yaw: lookUp };
    const key = (t: number, where: Pax['where'], u: number, v: number, h: number, yaw: number, walking = false, seated = false) => this.keys.push({ t, where, frame: 0, u, v, h, yaw, walking, seated, fade: 0 });
    key(0, 'world', w0.x, w0.z, EYE_STAND, lookUp);
    let t = Math.max(0.5, firstStop.doorsOpen + firstStop.on * 3.5 + 0.5);
    key(t, 'world', w0.x, w0.z, EYE_STAND, lookUp);
    const door = kerb(firstStop, sp.entry, 0.35), toDoor = Math.atan2(-(door.x - w0.x), -(door.z - w0.z));
    t += 0.4; key(t, 'world', w0.x, w0.z, EYE_STAND, toDoor, true);
    t += Math.hypot(door.x - w0.x, door.z - w0.z) / 1.25; key(t, 'world', door.x, door.z, EYE_STAND, toDoor, true);
    // aboard: u along the bus from its middle, v across (right positive), h the eye above the lower deck's floor
    const lv = -sp.halfW + 0.35, dh = sp.upper - sp.floor;
    const H = Math.PI / 2;
    key(t + 0.001, 'train', sp.entry, lv, EYE_STAND, -H, true);
    t += 0.9; key(t, 'train', sp.entry - 0.3, -0.4, EYE_STAND, -0.4, true);
    t += 2.2; key(t, 'train', sp.entry - 0.3, -0.4, EYE_STAND, -0.4);                   // tapping in at the reader
    if (sp.stairs) {
      const st = sp.stairs;
      t += 1.4; key(t, 'train', st.u + 0.5, st.v, EYE_STAND, Math.PI, true);
      t += 2.6; key(t, 'train', st.u - 1.6, st.v, EYE_STAND + dh, Math.PI, true);        // up the stairs, towards the back
      t += 0.9; key(t, 'train', st.u - 1.6, 0, EYE_STAND + dh, 0, true);                 // round at the top
      t += (sp.seat.u - 0.5 - (st.u - 1.6)) / 1.1; key(t, 'train', sp.seat.u - 0.5, 0, EYE_STAND + dh, 0, true);
    } else {
      t += 1.2; key(t, 'train', sp.seat.u + 0.6, 0, EYE_STAND + dh, Math.PI, true);
      t += 0.8; key(t, 'train', sp.seat.u + 0.2, 0, EYE_STAND + dh, Math.PI, true);
    }
    t += 0.7; key(t, 'train', sp.seat.u, sp.seat.v * 0.6, EYE_STAND + dh, sp.seat.v < 0 ? H : -H, true);
    t += 1.1; key(t, 'train', sp.seat.u, sp.seat.v, EYE_SEAT + dh, 0, false, true);
    this.tSeated = t;
    // the bell: as it leaves the stop before theirs (or half a minute before theirs)
    const before = [...this.stops].reverse().find(st => st.call && st.index < this.to && st.index >= this.from);
    this.bell = Math.max(this.tSeated + 2, Math.min((before?.dep ?? lastStop.arr - 40) + 6, lastStop.arr - 25));
    this.tStand = lastStop.arr - 9;
    t = this.tStand;
    key(t, 'train', sp.seat.u, sp.seat.v, EYE_SEAT + dh, 0, false, true);
    t += 1.2; key(t, 'train', sp.seat.u, 0, EYE_STAND + dh, Math.PI, true);
    const exitU = sp.stairs ? sp.exit : sp.entry;
    if (sp.stairs) {
      const st = sp.stairs;
      t += (sp.seat.u - (st.u - 1.6)) / 1.1; key(t, 'train', st.u - 1.6, 0, EYE_STAND + dh, Math.PI, true);
      t += 0.8; key(t, 'train', st.u - 1.6, st.v, EYE_STAND + dh, 0, true);
      t += 2.8; key(t, 'train', st.u + 0.5, st.v, EYE_STAND, 0, true);                   // down, facing the front
      t += 1.0; key(t, 'train', st.u, -0.3, EYE_STAND, Math.PI, true);
      t += Math.abs(st.u - exitU) / 1.2; key(t, 'train', exitU, -0.3, EYE_STAND, H, true);
    } else { t += 1.4; key(t, 'train', exitU - 0.4, -0.3, EYE_STAND + dh, H, true); }
    t = Math.max(t, lastStop.doorsOpen + 0.5);
    t += 0.9; key(t, 'train', exitU, lv, EYE_STAND, H, true);
    const out = kerb(lastStop, exitU, 0.4), away = kerb(lastStop, exitU + 4, 2.6), yawAway = Math.atan2(-(away.x - out.x), -(away.z - out.z));
    key(t + 0.001, 'world', out.x, out.z, EYE_STAND + Math.max(0, sp.floor - 0.2), yawAway, true);
    t += 0.7; key(t, 'world', out.x, out.z, EYE_STAND, yawAway, true);
    t += Math.hypot(away.x - out.x, away.z - out.z) / 1.25; key(t, 'world', away.x, away.z, EYE_STAND, yawAway, false);
    this.tArrived = t;

    // what's worth skipping to, and what's said
    this.events.push({ id: 'arrive', kind: 'arrive', name: 'Bus arrives', t: firstStop.arr, land: Math.max(0, firstStop.arr - 20) });
    this.events.push({ id: 'board', kind: 'board', name: 'Your seat', t: this.tSeated + 0.2, land: this.tSeated + 0.2 });
    let lastLand = -Infinity;
    for (const st of this.stops) {
      if (!st.call || st.index <= this.from || st.index >= this.to) continue;
      const e: BusEvent = { id: 'call:' + st.index, kind: 'call', name: st.name, t: st.arr, land: Math.max(this.tSeated + 0.5, st.arr - 18) };
      if (e.land - lastLand < 90) e.grouped = true; else lastLand = e.land;
      this.events.push(e);
    }
    this.events.push({ id: 'end', kind: 'end', name: lastStop.name, t: lastStop.arr, land: Math.max(this.tSeated + 0.5, lastStop.arr - 30) });
    // the replacement coach is a transfer, not a ride to sit through: half a minute of the road, then on to the coach coming in
    const cutFrom = this.tSeated + CUT_SHOWN, cutTo = this.tStand - CUT_TAIL;
    this.cut = leg.replacement && cutTo - cutFrom > 60 ? { from: cutFrom, to: cutTo } : null;
    if (this.cut) { const c = this.cut; for (let i = this.events.length - 1; i >= 0; i--) { const e = this.events[i]!; if (e.land > c.from && e.land < c.to) this.events.splice(i, 1); } }
    const svc = leg.service, op = svc.operator, lang = svc.lang;
    if (leg.replacement) {
      this.announcements.push({ t: 4, lang, where: 'platform', operator: op, text: `This is the rail replacement coach for ${this.stops.slice(this.from + 1, this.to + 1).filter(s => s.call).map(s => s.def.place ? route.places[s.def.place]?.name ?? s.name : s.name).join(', ')}.` });
      for (const st of this.stops) if (st.call && st.index > this.from) this.announcements.push({ t: st.arr - 30, lang, where: 'train', operator: op, text: st.index === this.to ? `We're coming in to ${placeName(route, st)} now. This coach terminates here.` : `Next stop, ${placeName(route, st)}.` });
    } else {
      this.announcements.push({ t: firstStop.dep + 8, lang, where: 'train', operator: op, text: `This is the ${svc.route} to ${svc.headsign}.` });
      for (const st of this.stops) if (st.call && st.index > this.from) this.announcements.push({ t: Math.max(firstStop.dep + 14, this.prevDep(st) + 4), lang, where: 'train', operator: op, text: `Next stop: ${st.name}.` });
      this.announcements.push({ t: this.bell + 0.6, lang, where: 'train', operator: op, text: 'Bus stopping.' });
    }
    this.announcements.sort((a, b) => a.t - b.t);
  }

  private prevDep(st: BusStopRun): number {
    for (let i = st.index - 1; i >= this.from; i--) { const p = this.stops[i]!; if (p.call && Number.isFinite(p.dep)) return p.dep; }
    return 0;
  }

  /** The bus's middle (m along the ride's road), speed and acceleration at t. */
  bus(t: number, out: { s: number; v: number; a: number } = { s: 0, v: 0, a: 0 }): { s: number; v: number; a: number } {
    const x = (t - this.tSeen) / BUS_DT, n = this.ss.length;
    if (x <= 0) { out.s = this.ss[0]!; out.v = this.vs[0]!; out.a = 0; return out; }
    const i = Math.min(n - 2, Math.floor(x)), f = Math.min(1, x - i);
    out.s = this.ss[i]! + (this.ss[i + 1]! - this.ss[i]!) * f; out.v = this.vs[i]! + (this.vs[i + 1]! - this.vs[i]!) * f;
    out.a = (this.vs[i + 1]! - this.vs[i]!) / BUS_DT;
    return out;
  }

  private paxAt(t: number, out: Pax): void {
    const ks = this.keys;
    let lo = 0, hi = ks.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (ks[mid]!.t <= t) lo = mid; else hi = mid - 1; }
    const a = ks[lo]!, b = ks[lo + 1];
    out.where = a.where; out.frame = 0; out.walking = a.walking; out.seated = a.seated; out.fade = 0;
    if (!b || b.where !== a.where || t <= a.t) { out.u = a.u; out.v = a.v; out.h = a.h; out.yaw = a.yaw; return; }
    const f0 = Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t || 1))), f = f0 * f0 * (3 - 2 * f0);
    out.u = a.u + (b.u - a.u) * f0; out.v = a.v + (b.v - a.v) * f0; out.h = a.h + (b.h - a.h) * f0;
    const d = b.yaw - a.yaw, w = d - Math.round(d / (Math.PI * 2)) * Math.PI * 2; out.yaw = a.yaw + w * f;
  }

  private tmp = { s: 0, v: 0, a: 0 };
  /** The ride at t, into out (reused: the loop allocates nothing). */
  at(t: number, out: BusSnap): BusSnap {
    const b = this.bus(t, this.tmp), first = this.stops[this.from]!;
    out.t = t; out.clock = this.start + t; out.s = b.s; out.v = b.v; out.a = b.a; out.visible = t >= this.tSeen;
    out.phase = t < this.tSeen ? 'waiting' : t < first.doorsOpen + 1 ? 'arriving' : t < this.tSeated ? 'boarding' : t < this.tStand ? 'seated' : t < this.tArrived ? 'alighting' : 'arrived';
    out.at = -1; out.next = this.to; out.doors = 0;
    for (const st of this.stops) {
      if (!st.call || st.index < this.from || st.index > this.to) continue;
      if (t >= st.arr && t < st.dep + 0.5) {
        out.at = st.index; out.next = st.index;
        const open = Math.min(1, Math.max(0, (t - st.doorsOpen) / 1.2)), shut = Math.min(1, Math.max(0, (t - st.doorsShut) / 1.5));
        out.doors = open * (1 - shut); break;
      }
      if (t < st.arr) { out.next = st.index; break; }
    }
    out.stopping = t >= this.bell && t < this.stops[this.to]!.arr;
    out.red = this.holds.some(h => t >= h.from && t < h.to);
    this.paxAt(t, out.pax);
    out.caption = '';
    return out;
  }

  /** Where Skip lands from t: the bus coming in, the seat, the next stop worth it, the last stop; null after. */
  skip(t: number): { t: number; name: string } | null {
    const arrive = this.events[0]!;
    if (t < arrive.land - 0.5) return { t: arrive.land, name: arrive.name };
    if (t < this.tSeated) return { t: this.tSeated + 0.2, name: 'Your seat' };
    for (const e of this.events) if ((e.kind === 'call' || e.kind === 'end') && !e.grouped && e.land > t + 0.5) return { t: e.land, name: e.name };
    if (t < this.tArrived) return { t: this.tArrived, name: 'Arrived' };
    return null;
  }

  /** The world position of a point m along the ride's road, and the way it runs. */
  roadAt(s: number): { x: number; z: number; dx: number; dz: number } { return this.road.at(s); }
}

export function blankBusSnap(): BusSnap {
  return { t: 0, clock: 0, phase: 'waiting', s: 0, v: 0, a: 0, visible: false, at: -1, next: 0, doors: 0, stopping: false, red: false, caption: '',
    pax: { where: 'world', frame: 0, u: 0, v: 0, h: EYE_STAND, yaw: 0, walking: false, seated: false, fade: 0 } };
}

/** "Mersey Square (Stop AA)" to "Mersey Square". */
export const shortName = (name: string): string => name.replace(/\s*\((Stop|Stand) [^)]*\)\s*$/, '');
const placeName = (route: RouteDef, st: BusStopRun): string => (st.def.place ? route.places[st.def.place]?.name ?? st.name : st.name);
function hash(s: string): number { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
