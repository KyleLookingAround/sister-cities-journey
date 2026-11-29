// The other trains on the line while the passenger travels: the lanes they run on and the timetable they keep, drawn
// from src/data/traffic.json and the journey's seed. A lane is one of the railway's tracks (Down Slow, Down Fast, Up
// Slow, Up Fast, the lines through Piccadilly's platforms 13 and 14), found from the route's own data: the offset across
// the line from the default run's track, sampled from the neighbouring lines with that railway:track_ref and from the
// corridor's other paths' tracks, eased across between parts where the real railway has crossovers. Positions are kept as the
// default run's chainage (s), so a train's speed limits, stations and stops all read from the one leg; the lane turns
// s into a point. Each train's run (standing at its first platform, pulling away, held to the line speed and its own
// top speed, stopping at its stations, standing at the end) is worked out once, every half second. Pure and seeded:
// the same route, seed and clock give the same trains, in a test and on the page. Nothing here changes the journey.
import { rand } from './random.ts';
import { Track, lineSpeed } from './route.ts';
import { toLatLon, toXZ } from './geo.ts';
import { runsOf, choosable } from './services.ts';
import { railLeg, secs } from './journey.ts';
import type { RailLegDef, RouteDef, LineDef } from './types.ts';
import type { Plan } from './day.ts';
import trafficJson from '../data/traffic.json';

export interface LanePart { src: string; from?: number; to?: number }
export interface LaneDef { track: string; parts: LanePart[]; end: 'platform' | 'through' }
export interface PatternDef {
  id: string; dir: 'up' | 'down'; lane: string; operator: string; headsign: string; origin?: string;
  unit: string; cars: number; livery: string; wagons?: string;
  /** Minutes past each hour it passes or leaves `ref`. */
  minutes: number[]; ref: string; stops: string[];
  /** The chance it runs in a given hour (1 if left out), and at night (22:00 to 06:00) instead. */
  chance?: number; night?: number;
  /** Its top speed, mph (the line speed otherwise); seconds it stands at its first platform before leaving. */
  vmax?: number; stand?: number;
  /** Whether Stockport's departure board shows it. */
  board?: boolean;
  /** Its platform at the board's station. */
  platform?: string;
}
/** The traffic file: the corridor it's for, how far either side of the start it times trains, which lane the trains
 *  the passenger can choose run on (by their service pattern), the lanes, and the other trains' patterns. */
export interface TrafficDef { corridor?: string; span: [number, number]; runs: Record<string, string>; lanes: Record<string, LaneDef>; patterns: PatternDef[] }
/** Something else on a track the traffic must keep clear of (the trains the passenger can choose): its s at a clock
 *  time, or null while it's not there. */
export interface Obstacle { track: string; length: number; at(clock: number): number | null;
  /** Where its s is in the world (its own track, s its chainage), to keep clear of it where the tracks fan out. */
  path?: { track: Track; chain(s: number): number } }

export const TRAFFIC = trafficJson as unknown as TrafficDef;
const STEP = 20;               // m between a lane's samples
const S_BEFORE = 2600;         // m before the leg's start a lane begins (trains appear out of sight beyond Stockport)
const S_AFTER = 900;           // m past the leg's end a through lane runs on
const DT = 0.5;                // s between a train's samples
const ACCEL = 0.55, BRAKE = 0.6, DWELL = 40, BUFFER = 12, TERMINUS = 900;
const MPH = 0.44704;

/** A lane: the default track's chainage s to a point beside it. */
export class Lane {
  readonly id: string; readonly track: Track; readonly s0: number; readonly s1: number; readonly end: 'platform' | 'through';
  /** Where a platform lane's buffers are, as s. */
  readonly stopEnd: number;
  constructor(id: string, track: Track, s0: number, s1: number, end: 'platform' | 'through', stopEnd: number) {
    this.id = id; this.track = track; this.s0 = s0; this.s1 = s1; this.end = end; this.stopEnd = stopEnd;
  }
  /** The lane track's own chainage at default chainage s (carried on straight past either end). */
  chain(s: number): number {
    const x = (s - this.s0) / STEP, n = this.track.ss.length;
    if (x <= 0) return x * STEP;
    if (x >= n - 1) return this.track.length + (x - (n - 1)) * STEP;
    const i = Math.floor(x), f = x - i;
    return this.track.ss[i]! + (this.track.ss[i + 1]! - this.track.ss[i]!) * f;
  }
}

/** Points along a polyline every `step` m, in game metres. */
function densify(pts: [number, number][], route: RouteDef, step = 10): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [];
  for (let i = 0; i < pts.length; i++) {
    const p = toXZ(pts[i]![0], pts[i]![1], route.origin);
    if (i) {
      const q = out[out.length - 1]!, d = Math.hypot(p.x - q.x, p.z - q.z), n = Math.floor(d / step);
      for (let k = 1; k < n; k++) out.push({ x: q.x + (p.x - q.x) * k / n, z: q.z + (p.z - q.z) * k / n });
    }
    out.push(p);
  }
  return out;
}

/** Where chainage s is on a track, carried on straight past either end. */
function extend(track: Track, s: number): { x: number; z: number; dx: number; dz: number } {
  const c = Math.max(0, Math.min(track.length, s)), p = track.at(c);
  return { x: p.x + p.dx * (s - c), z: p.z + p.dz * (s - c), dx: p.dx, dz: p.dz };
}

/** One part's offsets across the line, every STEP of chainage over its range (NaN where it has no data). */
function partSamples(part: LanePart, base: Track, leg: RailLegDef, route: RouteDef, s0: number, n: number): { off: Float64Array; sMax: number } {
  const off = new Float64Array(n).fill(NaN), sum = new Float64Array(n), cnt = new Float64Array(n);
  let sMax = -Infinity;
  const lo = part.from ?? -Infinity, hi = part.to ?? Infinity;
  if (part.src === 'zero') { for (let i = 0; i < n; i++) { const s = s0 + i * STEP; if (s >= lo && s <= hi) off[i] = 0; } return { off, sMax: base.length }; }
  const lines: [number, number][][] = [];
  if (part.src.startsWith('path:')) {
    const t = leg.paths?.[part.src.slice(5)];
    if (t) lines.push(t);
  } else if (part.src.startsWith('ref:')) {
    const ref = part.src.slice(4);
    for (const l of (leg.lines ?? []) as LineDef[]) if (l.ref === ref && l.service !== 'siding' && l.service !== 'yard' && l.service !== 'crossover') lines.push(l.points);
  }
  for (const pts of lines) for (const p of densify(pts, route)) {
    const near = base.nearest(p.x, p.z);
    // a point beyond the base track's end projects onto its end: carry its chainage on along the line
    let s = near.s, o = near.offset;
    if (s >= base.length - 0.5 || s <= 0.5) {
      const e = extend(base, s), ax = p.x - e.x, az = p.z - e.z;
      s += ax * e.dx + az * e.dz; o = -e.dz * ax + e.dx * az;
    }
    if (s < lo || s > hi) continue;
    const i = Math.round((s - s0) / STEP); if (i < 0 || i >= n) continue;
    sum[i] = sum[i]! + o; cnt[i] = cnt[i]! + 1; sMax = Math.max(sMax, s);
  }
  for (let i = 0; i < n; i++) if (cnt[i]) off[i] = sum[i]! / cnt[i]!;
  return { off, sMax };
}

/** Fill NaNs between known samples linearly, and past the ends with the values near the ends. */
function fill(a: Float64Array): boolean {
  let first = -1, last = -1;
  for (let i = 0; i < a.length; i++) if (!Number.isNaN(a[i]!)) { if (first < 0) first = i; last = i; }
  if (first < 0) return false;
  // past the ends, the middle value of ten samples a little in from each (a way's first points can be off the line)
  const known: number[] = []; for (let i = first; i <= last; i++) if (!Number.isNaN(a[i]!)) known.push(a[i]!);
  const med = (v: number[]) => { const o = [...v].sort((x, y) => x - y); return o[Math.floor(o.length / 2)]!; };
  const head = med(known.slice(3, 13).length ? known.slice(3, 13) : known), tail = med(known.slice(-13, -3).length ? known.slice(-13, -3) : known);
  for (let i = 0; i < first; i++) a[i] = head;
  for (let i = last + 1; i < a.length; i++) a[i] = tail;
  let prev = first;
  for (let i = first + 1; i <= last; i++) if (!Number.isNaN(a[i]!)) {
    for (let k = prev + 1; k < i; k++) a[k] = a[prev]! + (a[i]! - a[prev]!) * (k - prev) / (i - prev);
    prev = i;
  }
  return true;
}

/** How fast a lane may move across the line (m across per m along: a 1 in 8 crossover), and how fast that may change
 *  (m across per STEP, per STEP), so a train on it runs through the throat as on real track: no kinks, no doubling back. */
const MAX_SLOPE = 1 / 8, MAX_BEND = 0.8;
/** Smooth a lane's offsets in place, only where they move across or bend faster than a train could (where OSM leaves a
 *  gap between two parts' tracks, or its ways wobble), widening the ease there till nowhere does. */
export function ease(lane: Float64Array): void {
  const n = lane.length, tmp = new Float64Array(n), bad = new Uint8Array(n);
  for (let iter = 0; iter < 2000; iter++) {
    let any = false; bad.fill(0);
    for (let i = 1; i < n; i++) if (Math.abs(lane[i]! - lane[i - 1]!) > MAX_SLOPE * STEP + 1e-6) { bad[i] = bad[i - 1] = 1; any = true; }
    for (let i = 1; i < n - 1; i++) if (Math.abs(lane[i + 1]! - 2 * lane[i]! + lane[i - 1]!) > MAX_BEND + 1e-6) { bad[i - 1] = bad[i] = bad[i + 1] = 1; any = true; }
    if (!any) return;
    tmp.set(lane);
    for (let i = 0; i < n; i++) {
      if (!bad[i]) continue;
      let s = 0, c = 0; for (let k = -2; k <= 2; k++) { const v = tmp[i + k]; if (v !== undefined) { s += v; c++; } }
      lane[i] = s / c;
    }
  }
}

/** Every lane the traffic file names, built from the route. */
export function buildLanes(route: RouteDef, def: TrafficDef = TRAFFIC): Map<string, Lane> {
  const leg = railLeg(route), base = new Track(leg.track, route.origin);
  // the traffic is its corridor's: none on another line
  if (def.corridor && leg.corridor !== def.corridor) return new Map();
  const s0 = -S_BEFORE, s1 = base.length + S_AFTER, n = Math.ceil((s1 - s0) / STEP) + 1;
  const out = new Map<string, Lane>();
  for (const [id, ld] of Object.entries(def.lanes)) {
    const parts = ld.parts.map(p => ({ p, ...partSamples(p, base, leg, route, s0, n) }));
    // each part's own offsets over its range, smoothed a little (OSM's ways wobble), and filled out past its ends
    const offs = parts.map(({ off }) => {
      const sm = new Float64Array(off.length).fill(NaN);
      for (let i = 0; i < off.length; i++) {
        let s = 0, c = 0; for (let k = -3; k <= 3; k++) { const v = off[i + k]; if (v !== undefined && !Number.isNaN(v)) { s += v; c++; } }
        if (c && !Number.isNaN(off[i]!)) sm[i] = s / c;
      }
      return fill(sm) ? sm : new Float64Array(off.length);
    });
    const lane = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const s = s0 + i * STEP;
      // the part whose range holds s, or the ease between two parts across the gap between their ranges
      let v = offs[0]![i]!;
      for (let k = 0; k < parts.length; k++) {
        const p = parts[k]!.p, a = p.from ?? -Infinity, b = p.to ?? Infinity;
        if (s >= a && s <= b) { v = offs[k]![i]!; break; }
        const nx = parts[k + 1]?.p;
        if (nx && s > b && s < (nx.from ?? b)) {
          const t = (s - b) / ((nx.from ?? b) - b), e = t * t * (3 - 2 * t);
          v = offs[k]![i]! + (offs[k + 1]![i]! - offs[k]![i]!) * e; break;
        }
        if (k === parts.length - 1 && s > b) v = offs[k]![i]!;
      }
      lane[i] = v;
    }
    ease(lane);
    const pts: [number, number][] = [];
    for (let i = 0; i < n; i++) {
      const e = extend(base, s0 + i * STEP), x = e.x - e.dz * lane[i]!, z = e.z + e.dx * lane[i]!;
      const ll = toLatLon(x, z, route.origin); pts.push([ll.lat, ll.lon]);
    }
    const last = parts[parts.length - 1]!;
    const stopEnd = ld.end === 'platform' ? Math.min(s1, (Number.isFinite(last.sMax) ? last.sMax : base.length)) - BUFFER : s1;
    out.set(id, new Lane(id, new Track(pts, route.origin), s0, s1, ld.end, stopEnd));
  }
  return out;
}

/** One of the other trains: who it is, its lane and way, and its run as samples of s every DT from t0 (clock s). */
export interface TrafficTrain {
  id: string; pattern: string; dir: 1 | -1; lane: string;
  operator: string; headsign: string; origin?: string; unit: string; cars: number; livery: string; wagons?: string;
  /** Its length, m. */
  length: number;
  /** When it's first and last on the line (clock s); its samples from t0. */
  t0: number; t1: number; s: Float32Array; v: Float32Array;
  /** Its stops: place, s, and clock times in and out. */
  stops: { place: string; s: number; arr: number; dep: number }[];
  /** On Stockport's board: its time there, and platform if it says. */
  board: boolean; refTime: number;
  /** Its platform at the board's station, and how late it runs (s). */
  platform: string | null; late: number;
}

/** A unit's length, m, by its class: the game's car lengths, and the Class 66 with its wagons. */
export function trafficLength(unit: string, cars: number): number {
  const cls = Number((/(\d{2,3})/.exec(unit) ?? [])[1] ?? 0);
  if (cls === 66) return 21.4 + cars * 20.5;
  if (cls === 43) return 2 * 17.8 + (cars - 2) * 23;
  return cars * (cls === 390 ? 23.9 : cls === 221 || cls === 220 ? 23.85 : cls === 185 ? 23.8 : cls === 158 ? 22.6 : cls === 195 ? 24 : 23.4);
}

/** A run along a lane from sA to sB (either way), stopping at the given s and at sB unless `runOn`, at the line speed
 *  and its own top speed, starting at `v0`: samples of s and v every DT, and the indices where it stood. */
function plan(leg: RailLegDef, sA: number, sB: number, stopsAt: number[], vmax: number, length: number, v0: number, runOn: boolean): { s: number[]; v: number[]; at: number[] } {
  const dir = sB >= sA ? 1 : -1, S: number[] = [], V: number[] = [], at: number[] = [];
  const limitAt = (s: number) => Math.min(vmax, lineSpeed(leg, Math.max(0, s)));
  const over = (s: number) => Math.min(limitAt(s - length / 2), limitAt(s), limitAt(s + length / 2));
  // where the limit changes, and what it is beyond, whichever way the train runs
  const bounds = leg.speeds.slice(1).map(([b, mph], i) => ({ b, up: Math.min(vmax, mph * MPH), down: Math.min(vmax, leg.speeds[i]![1] * MPH) }));
  let s = sA, v = Math.min(v0, over(sA));
  const targets = [...stopsAt.filter(x => (x - sA) * dir > 1 && (sB - x) * dir > 1).sort((a, b) => (a - b) * dir), sB];
  for (const target of targets) {
    const stop = target !== sB || !runOn;
    for (let k = 0; k < 40000; k++) {
      const front = s + dir * length / 2;
      let allowed = over(s);
      for (const x of bounds) {
        const d = (x.b - front) * dir; if (d <= 0 || d > 3000) continue;
        const lim = dir > 0 ? x.up : x.down;
        allowed = Math.min(allowed, Math.sqrt(lim * lim + 2 * BRAKE * d));
      }
      const left = (target - s) * dir;
      if (stop) allowed = Math.min(allowed, Math.sqrt(2 * BRAKE * Math.max(0, left)));
      v = v < allowed ? Math.min(allowed, v + ACCEL * DT) : Math.max(allowed, v - BRAKE * 1.6 * DT, 0);
      s += dir * v * DT;
      if ((target - s) * dir < 0.3 || (stop && left < 1.5 && v < 0.2)) { s = target; S.push(s); V.push(stop ? 0 : v); at.push(S.length - 1); break; }
      S.push(s); V.push(v);
    }
  }
  return { s: S, v: V, at };
}

const isNight = (clock: number) => { const h = ((clock / 3600) % 24 + 24) % 24; return h >= 22 || h < 6; };

/** The other trains about the journey's clock [from, to] (s after midnight), drawn from the seed. A pattern's train at
 *  the same time as one the passenger can choose is that train, so it's left out; one that would run into another on
 *  its track (or into one of the `obstacles`) waits behind it, half a minute at a time, or doesn't run. */
export function drawTraffic(route: RouteDef, seed: number, from: number, to: number, lanes: Map<string, Lane> = buildLanes(route), obstacles: Obstacle[] = [], def: TrafficDef = TRAFFIC): TrafficTrain[] {
  const leg = railLeg(route), g = { rngState: ((seed >>> 0) ^ 0x51ed270b) || 1 };
  const placeAt = (place: string): number | null => {
    const st = leg.stations?.find(x => x.place === place); if (st) return st.at;
    const c = leg.calls.find(x => x.place === place) ?? null; if (c) return c.at;
    const p = (leg.passes ?? []).find(x => x.place === place); return p ? p.at : null;
  };
  const choices = choosable(runsOf(leg)).map(r => ({ op: r.leg.service.operator, dep: secs(r.leg.calls[0]?.dep ?? '0') }));
  const out: TrafficTrain[] = [];
  const h0 = Math.floor((from + def.span[0] * 60) / 3600), h1 = Math.ceil((to + def.span[1] * 60) / 3600);
  for (const p of def.patterns) {
    const lane = lanes.get(p.lane); if (!lane) continue;
    const dir: 1 | -1 = p.dir === 'down' ? 1 : -1;
    const length = trafficLength(p.unit, p.cars), vmax = (p.vmax ?? 125) * MPH;
    for (let hr = h0; hr <= h1; hr++) for (const m of p.minutes) {
      const when = hr * 3600 + m * 60;
      // each draw is taken whether or not the train is used, so one pattern never shifts another's
      const r1 = rand(g), r2 = rand(g), r3 = rand(g);
      if (when < from + def.span[0] * 60 || when > from + def.span[1] * 60 || when > to + 1800) continue;
      if (r1 > (isNight(when) ? p.night ?? p.chance ?? 1 : p.chance ?? 1)) continue;
      if (p.dir === 'down' && choices.some(c => c.op === p.operator && Math.abs(c.dep - when) < 300)) continue;
      // a little late, sometimes more
      const late = r2 < 0.7 ? r3 * 60 : 60 + r3 * 300;
      // where it starts and ends: out of sight beyond Stockport, or at a platform at Piccadilly's end
      const endS = lane.end === 'platform' ? lane.stopEnd - length / 2 : lane.s1;
      const atPlatform = dir < 0 && lane.end === 'platform';
      const startS = dir > 0 ? lane.s0 + length : endS;
      const finishS = dir > 0 ? endS : lane.s0 + length;
      const stopSs = p.stops.filter((x, i) => !(i === 0 && atPlatform)).map(placeAt).filter((x): x is number => x !== null);
      const run = plan(leg, startS, finishS, stopSs, vmax, length, atPlatform ? 0 : vmax, !(dir > 0 && lane.end === 'platform'));
      // stands DWELL at each stop: insert the stand into the samples
      const S: number[] = [], V: number[] = [], stops: TrafficTrain['stops'] = [];
      const standFirst = p.stand && atPlatform ? Math.round(p.stand / DT) : 0;
      for (let k = 0; k < standFirst; k++) { S.push(startS); V.push(0); }
      if (standFirst) stops.push({ place: p.stops[0] ?? '', s: startS, arr: -Infinity, dep: standFirst * DT });
      let ai = 0;
      for (let i = 0; i < run.s.length; i++) {
        S.push(run.s[i]!); V.push(run.v[i]!);
        if (run.at[ai] === i) {
          const isEnd = i === run.s.length - 1, sAt = run.s[i]!, place = p.stops.find(x => Math.abs((placeAt(x) ?? -1e9) - sAt) < 2) ?? '';
          const t = S.length * DT;
          if (!isEnd) { for (let k = 0; k < DWELL / DT; k++) { S.push(sAt); V.push(0); } stops.push({ place, s: sAt, arr: t, dep: S.length * DT }); }
          else if (dir > 0 && lane.end === 'platform') { stops.push({ place: 'end', s: sAt, arr: t, dep: Infinity }); for (let k = 0; k < TERMINUS / DT; k++) { S.push(sAt); V.push(0); } }
          ai++;
        }
      }
      // time it so it's at its reference place at the minute (plus any lateness)
      const refS = placeAt(p.ref) ?? (dir > 0 ? 0 : (leg.stations ?? leg.calls)[(leg.stations ?? leg.calls).length - 1]!.at);
      let k = 0;
      if (p.ref === p.stops[0] && standFirst) k = standFirst;
      else { const st = stops.find(x => x.place === p.ref); if (st) k = Math.round(st.dep / DT); else while (k < S.length - 1 && (S[k]! - refS) * dir < 0) k++; }
      const t0 = when + late - k * DT;
      for (const st of stops) { st.arr += t0; st.dep += t0; }
      out.push({ id: `${p.id}-${hr}-${m}`, pattern: p.id, dir, lane: p.lane, operator: p.operator, headsign: p.headsign, ...(p.origin ? { origin: p.origin } : {}),
        unit: p.unit, cars: p.cars, livery: p.livery, ...(p.wagons ? { wagons: p.wagons } : {}), length,
        t0, t1: t0 + S.length * DT, s: Float32Array.from(S), v: Float32Array.from(V), stops, board: !!p.board, refTime: when + late, platform: p.platform ?? null, late });
    }
  }
  return clear(out.sort((a, b) => a.refTime - b.refTime), obstacles, def, lanes).sort((a, b) => a.t0 - b.t0);
}

const THROAT = 9150;      // s past which the lanes fan out to Piccadilly's platforms
const MARGIN = 250;       // m kept between trains on one track
const CLOSING = 90;       // m/s: the fastest two trains close on each other (both at 100 mph)
const NEAR = 250;         // m apart along the line (their chainages differ by up to about this) past which two trains cannot foul

/** m: two trains nearer than this, centre to centre, are on top of each other (a body's width, 2.8 m, less a little for
 *  the map's tracks, drawn to about that; real tracks side by side are 3.4 m apart or more). */
export const FOUL = 2.6;
/** Points along a train every ~5 m, front to back, on its path, into out (x, z pairs); how many. */
function along(path: { track: Track; chain(s: number): number }, s: number, length: number, out: Float64Array): number {
  const c = path.chain(s), n = Math.min(out.length / 2, Math.max(2, Math.ceil(length / 5) + 1)), p = { x: 0, z: 0, dx: 0, dz: 0 };
  for (let k = 0; k < n; k++) { const e = extendInto(path.track, c + (k / (n - 1) - 0.5) * length, p); out[2 * k] = e.x; out[2 * k + 1] = e.z; }
  return n;
}
function extendInto(track: Track, s: number, out: { x: number; z: number; dx: number; dz: number }) {
  const c = Math.max(0, Math.min(track.length, s)); track.at(c, out); out.x += out.dx * (s - c); out.z += out.dz * (s - c); return out;
}
const PA = new Float64Array(160), PB = new Float64Array(160);
/** Whether two trains on their paths foul each other: any part of one within FOUL of any part of the other. */
export function fouls(pa: { track: Track; chain(s: number): number }, sa: number, la: number, pb: { track: Track; chain(s: number): number }, sb: number, lb: number): boolean {
  // far apart, by their middles: no need to look closer
  const ca = pa.chain(sa), cb = pb.chain(sb), ma = extendInto(pa.track, ca, TA), mb = extendInto(pb.track, cb, TB);
  if (Math.hypot(ma.x - mb.x, ma.z - mb.z) > (la + lb) / 2 + 10) return false;
  const na = along(pa, sa, la, PA), nb = along(pb, sb, lb, PB);
  for (let i = 0; i < na; i++) {
    const x = PA[2 * i]!, z = PA[2 * i + 1]!;
    for (let k = 0; k < nb; k++) { const dx = x - PB[2 * k]!, dz = z - PB[2 * k + 1]!; if (dx * dx + dz * dz < FOUL * FOUL) return true; }
  }
  return false;
}
const TA = { x: 0, z: 0, dx: 0, dz: 0 }, TB = { x: 0, z: 0, dx: 0, dz: 0 };

const LANE_NEAR = new WeakMap<object, Map<object, Int32Array>>();
/** Where along a lane another path comes near enough to foul it: a running count over the lane's samples of those
 *  within FOUL (and a little) of the other path's points thereabouts, so whether any of a stretch is near is one sum. */
function nearCount(a: Lane, b: { track: Track; chain(s: number): number }): Int32Array {
  const n = a.track.xs.length, out = new Int32Array(n + 1), bt = b.track, R = FOUL + 3;
  const idx = (c: number) => { let lo = 0, hi = bt.ss.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (bt.ss[m]! < c) lo = m + 1; else hi = m; } return lo; };
  for (let i = 0; i < n; i++) {
    const s = a.s0 + i * STEP, x = a.track.xs[i]!, z = a.track.zs[i]!;
    const k0 = Math.max(0, idx(b.chain(s - 300)) - 1), k1 = Math.min(bt.ss.length - 1, idx(b.chain(s + 300)) + 1);
    let near = 0;
    for (let k = k0; k < k1 && !near; k++) {
      const x0 = bt.xs[k]!, z0 = bt.zs[k]!, ex = bt.xs[k + 1]! - x0, ez = bt.zs[k + 1]! - z0, L2 = ex * ex + ez * ez || 1;
      const u = Math.max(0, Math.min(1, ((x - x0) * ex + (z - z0) * ez) / L2));
      if (Math.hypot(x - x0 - ex * u, z - z0 - ez * u) < R) near = 1;
    }
    out[i + 1] = out[i]! + near;
  }
  return out;
}

/** Each train in turn, held back behind those before it on its track (and the obstacles) till it's clear of them: on
 *  the same track it keeps MARGIN behind (till the lanes fan out over the throat's crossovers to the platform roads);
 *  and anywhere it keeps clear of anything whose path it would foul (the same platform road, or a crossing path). */
function clear(trains: TrafficTrain[], obstacles: Obstacle[], def: TrafficDef, lanes: Map<string, Lane>): TrafficTrain[] {
  const kept: TrafficTrain[] = [], a = { s: 0, v: 0, on: false }, b = { s: 0, v: 0, on: false };
  const trackOf = (t: TrafficTrain) => def.lanes[t.lane]?.track ?? t.lane;
  // where each lane comes near each other lane (kept with the lanes) and each obstacle (worked out when first wanted)
  const counts = new Map<object, Map<object, Int32Array>>();
  const nearAt = (a: Lane, b: { track: Track; chain(s: number): number }, s: number, half: number): boolean => {
    const store = b instanceof Lane ? LANE_NEAR : counts;
    let m = store.get(a); if (!m) store.set(a, m = new Map());
    let cnt = m.get(b); if (!cnt) m.set(b, cnt = nearCount(a, b));
    const i0 = Math.max(0, Math.floor((s - half - 20 - a.s0) / STEP)), i1 = Math.min(cnt.length - 1, Math.ceil((s + half + 20 - a.s0) / STEP) + 1);
    return i1 > i0 && cnt[i1]! - cnt[i0]! > 0;
  };
  const clash = (t: TrafficTrain, shift: number): boolean => {
    const tk = trackOf(t), lt = lanes.get(t.lane);
    for (const o of kept) {
      const same = trackOf(o) === tk, lo = lanes.get(o.lane);
      const c0 = Math.max(t.t0 + shift, o.t0), c1 = Math.min(t.t1 + shift, o.t1);
      for (let c = c0; c <= c1; c += 1) {
        trafficAt(t, c - shift, a); trafficAt(o, c, b);
        if (!a.on || !b.on) continue;
        // far apart: skip ahead as far as they could close in the meantime
        const gap = Math.abs(a.s - b.s) - (t.length + o.length) / 2 - Math.max(MARGIN, NEAR);
        if (gap > CLOSING) { c += Math.floor(gap / CLOSING) - 1; continue; }
        const fanned = (a.s > THROAT || b.s > THROAT) && o.lane !== t.lane;
        if (same && !fanned && Math.abs(a.s - b.s) < (t.length + o.length) / 2 + MARGIN) return true;
        if (lt && lo && Math.abs(a.s - b.s) < (t.length + o.length) / 2 + NEAR && (lt === lo || nearAt(lt, lo, a.s, t.length / 2)) && fouls(lt, a.s, t.length, lo, b.s, o.length)) return true;
      }
    }
    for (const o of obstacles) {
      const same = o.track === tk;
      if (!same && !o.path) continue;
      for (let c = t.t0 + shift; c <= t.t1 + shift; c += 1) {
        const os = o.at(c); if (os === null) continue;
        trafficAt(t, c - shift, a); if (!a.on) continue;
        const gap = Math.abs(a.s - os) - (t.length + o.length) / 2 - Math.max(MARGIN, NEAR);
        if (gap > CLOSING) { c += Math.floor(gap / CLOSING) - 1; continue; }
        if (same && a.s <= THROAT && os <= THROAT && Math.abs(a.s - os) < (t.length + o.length) / 2 + MARGIN) return true;
        if (o.path && lt && Math.abs(a.s - os) < (t.length + o.length) / 2 + NEAR && nearAt(lt, o.path, a.s, t.length / 2) && fouls(lt, a.s, t.length, o.path, os, o.length)) return true;
      }
    }
    return false;
  };
  for (const t of trains) {
    let shift = 0;
    while (shift <= 900 && clash(t, shift)) shift += 30;
    if (shift > 900) continue;
    if (shift) { t.t0 += shift; t.t1 += shift; t.refTime += shift; t.late += shift; for (const st of t.stops) { st.arr += shift; st.dep += shift; } }
    kept.push(t);
  }
  return kept;
}

/** The trains the passenger can choose, as obstacles for the traffic: their runs' tracks from the traffic file, and
 *  where each is (its own track's chainage stands in for the default's, near enough to keep a margin by). */
export function obstaclesOf(runs: { id: string; pattern?: string | null; alt: { of: string } | null; length: number; at(clock: number): number | null; path?: Obstacle['path'] }[], def: TrafficDef = TRAFFIC): Obstacle[] {
  // a train the traffic file doesn't name (a through train the route builder added) is kept clear of by where it is alone
  return runs.flatMap(r => { const tk = (r.pattern ? def.runs[r.pattern] : undefined) ?? def.runs[r.alt?.of ?? r.id] ?? def.runs[r.id]; return tk || r.path ? [{ track: tk ?? '', length: r.length, at: r.at, ...(r.path ? { path: r.path } : {}) }] : []; });
}

/** Where a train is at a clock time: its middle's s and speed, and whether it's on the line at all. */
export function trafficAt(tr: TrafficTrain, clock: number, out = { s: 0, v: 0, on: false }): { s: number; v: number; on: boolean } {
  const x = (clock - tr.t0) / DT, n = tr.s.length;
  if (x < 0 || x > n - 1) { out.on = false; out.s = x < 0 ? tr.s[0]! : tr.s[n - 1]!; out.v = 0; return out; }
  const i = Math.min(n - 2, Math.floor(x)), f = x - i;
  out.on = true; out.s = tr.s[i]! + (tr.s[i + 1]! - tr.s[i]!) * f; out.v = tr.v[i]! + (tr.v[i + 1]! - tr.v[i]!) * f;
  return out;
}

/** The moments another train passes the passenger's (their middles abreast, within `near` m across), for the shots and
 *  the tests: when (clock s), where (the passenger's train's s), which train, and their closing speed. */
export function meetings(lanes: Map<string, Lane>, trains: TrafficTrain[], track: Track, at: (clock: number) => { s: number; v: number }, from: number, to: number, near = 25): { clock: number; s: number; id: string; closing: number }[] {
  const out: { clock: number; s: number; id: string; closing: number }[] = [], tmp = { s: 0, v: 0, on: false };
  for (const tr of trains) {
    const lane = lanes.get(tr.lane); if (!lane) continue;
    let prev = NaN;
    for (let c = Math.max(from, tr.t0); c <= Math.min(to, tr.t1); c += 0.5) {
      trafficAt(tr, c, tmp); if (!tmp.on) { prev = NaN; continue; }
      const me = at(c), a = track.at(Math.max(0, Math.min(track.length, me.s))), b = lane.track.at(Math.max(0, Math.min(lane.track.length, lane.chain(tmp.s))));
      const along = (b.x - a.x) * a.dx + (b.z - a.z) * a.dz, across = Math.abs(-(b.x - a.x) * a.dz + (b.z - a.z) * a.dx);
      if (!Number.isNaN(prev) && Math.sign(prev) !== Math.sign(along) && across < near) out.push({ clock: c, s: me.s, id: tr.id, closing: Math.abs(me.v - tr.dir * tmp.v) });
      prev = along;
    }
  }
  return out.sort((x, y) => x.clock - y.clock);
}

/** The day's plans (src/sim/day.ts) as obstacles: each train from when it's in sight till a while after it's in. */
export function planObstacles(plans: Plan[], def: TrafficDef = TRAFFIC): Obstacle[] {
  const stand = planStand(plans);
  return obstaclesOf(plans.flatMap(p => {
    const j = p.journey; if (!j) return [];
    const tmp = { s: 0, v: 0, a: 0 }, st = stand(p);
    return [{ id: j.run.id, pattern: j.run.pattern, alt: j.run.alt, length: j.length, path: { track: j.track, chain: (s: number) => s }, at: (c: number) => { const t = c - j.start; return t < j.tSeen || t > j.tArrived + st ? null : j.train(t, tmp).s; } }];
  }), def);
}
/** How long a train the passenger didn't choose stands where it's in, before it's taken away (s), at most. */
export const PLAN_STAND = 900;
/** How long each of the day's trains stands where it's in: PLAN_STAND, or till two minutes before the next of them is
 *  due in at the same platform (a busy terminus turns its platforms round faster than a quarter of an hour). */
export function planStand(plans: Plan[]): (p: Plan) => number {
  const ends = plans.flatMap(p => { const j = p.journey; if (!j) return []; const c = j.leg.calls[j.leg.calls.length - 1]; return [{ p, key: `${c?.place ?? ''}|${c?.platform ?? ''}`, at: j.start + j.tArrived }]; });
  return p => {
    const me = ends.find(e => e.p === p); if (!me) return PLAN_STAND;
    let st = PLAN_STAND; for (const o of ends) if (o !== me && o.key === me.key && o.at > me.at) st = Math.min(st, o.at - me.at - 120);
    return Math.max(30, st);
  };
}

/** The other trains leaving a station, for its departure board: timetabled and expected times (clock s), where to,
 *  the platform and the calling points (the places after it on the line, Piccadilly for anything running on through
 *  it, and the headsign). */
export function boardOthers(route: RouteDef, trains: TrafficTrain[], place: string): { id: string; dep: number; exp: number; headsign: string; platform: string; calling: string }[] {
  const leg = railLeg(route), end = leg.calls[leg.calls.length - 1]!.place, name = (id: string) => route.places[id]?.name ?? id;
  return trains.flatMap(tr => {
    const i = tr.stops.findIndex(s => s.place === place), st = tr.stops[i];
    if (!tr.board || !st || !Number.isFinite(st.dep)) return [];
    const after = tr.stops.slice(i + 1).map(s => s.place).filter(p => p && p !== 'end' && route.places[p]).map(name);
    if (tr.dir > 0 && !after.includes(name(end)) && tr.headsign !== name(end)) after.push(name(end));
    if (!after.includes(tr.headsign)) after.push(tr.headsign);
    const list = after.length > 1 ? after.slice(0, -1).join(', ') + ' and ' + after[after.length - 1] : after[0] ?? '';
    return [{ id: tr.id, dep: st.dep - tr.late, exp: st.dep, headsign: tr.headsign, platform: tr.platform ?? '', calling: after.length > 1 ? 'Calling at ' + list : 'To ' + list }];
  }).sort((a, b) => a.dep - b.dep);
}
