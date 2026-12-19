// Road traffic (docs/DESIGN.md, Road traffic): cars, vans and buses on OpenStreetMap's streets near the line, by rule,
// everywhere the world squares carry streets. Cosmetic: nothing in the journey depends on it, so where each vehicle is
// is a pure function of the clock and the street (a hash of the street and the vehicle's number for its phase, speed,
// kind and colour), never Math.random, and the same moment looks the same every time.
//   - which streets: every street line of the squares loaded (the world's dress hook), its class from its width (22 m
//     a motorway, 16 a trunk road, 14 a primary, 12 a secondary, 10 a tertiary, 8 a residential street; 6, a
//     pedestrian street, has none), only those within REACH of the camera drawn
//   - how many: so many a kilometre each way by class, more at the rush hours (7 to 9.30 and 16 to 18.30), few at
//     night, a third of them on Low
//   - each way on its own side of the road (the country's: left in Britain and Ireland), at the class's speed give or
//     take a sixth; a bus now and then on the main roads, vans among the cars
//   - at a level crossing whose barriers are down (src/render/line/junctions.ts) the traffic coming to it queues back from
//     its stop line, 6.5 m a vehicle, and goes on when they lift
//   - where the passenger's train shares the street (a tram running along it, or a train over a crossing), the
//     vehicles in a lane it fills (within half its width and a car's of the lane's middle) wait behind it, queued 6.5 m
//     a vehicle back from its end, and those coming the other way in a lane clear of it pass
// One instanced mesh (one draw call): the car's shape, a van and a bus it scaled, the body in the vehicle's colour and
// the glass dark; matrices written in place, nothing made in the frame loop, hidden when none is near.
import * as THREE from 'three';
import type { WorldSquare } from '../world/tiles.ts';
import { eachCrossing, crossingsVersion, type CrossingKit } from '../line/junctions.ts';
import { mapColor } from '../palette.ts';
import { junctionStops, nextGreen, type JStop, type Sig } from './road-junctions.ts';
import type { TrackLight } from './tram-hold.ts';

/** m from the camera within which the traffic is drawn. */
const REACH = 380;
/** The most of each kind drawn at once. */
const MAX = { car: 260, van: 60, bus: 16 } as const;
/** By street width (its class): vehicles a kilometre each way at the busiest, and the speed, m/s. */
const CLASS: [number, number, number][] = [[22, 28, 30], [16, 22, 18], [14, 18, 13], [12, 14, 12], [10, 10, 11], [8, 5, 8.5]];
const classOf = (w: number) => CLASS.find(([cw]) => w >= cw - 0.5) ?? null;
/** How busy the roads are at an hour of the day (0 to 1). */
export function busyAt(hour: number): number {
  const h = ((hour % 24) + 24) % 24;
  if (h < 5) return 0.12; if (h < 7) return 0.12 + (h - 5) * 0.3; if (h < 9.5) return 1; if (h < 16) return 0.65;
  if (h < 18.5) return 1; if (h < 22) return 1 - (h - 18.5) * 0.2; return 0.3 - (h - 22) * 0.09;
}
const hash = (a: number, b: number) => { let h = (a * 374761393 + b * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const PALETTE = ['car-1', 'car-2', 'car-3', 'car-4', 'car-5', 'car-6', 'car-7', 'car-8'];
const FALLBACK = ['#e8e8e6', '#1d1f22', '#8c9196', '#a32a2a', '#2c4b7a', '#c9c3b6', '#3d5a45', '#5b5f66'];

interface Street { id: number; pts: Float32Array; cum: Float32Array; L: number; w: number; ow: boolean; per: number; speed: number; minX: number; maxX: number; minZ: number; maxZ: number; stops: Stop[]; stopsV: number; lanes: [JStop[], JStop[]] | null }
/** A level crossing on a street: where along it, its kit and number there, and whether its barriers were down at the
 *  last look and since when (s of the day; -Infinity when first seen, so nothing is taken to have just changed). */
interface Stop { s: number; kit: CrossingKit; i: number; down: boolean; since: number; held: [number, number]; also: { kit: CrossingKit; i: number }[] }

/** A vehicle's body (a box), its glass (a smaller box on top), in one geometry: the body white (the instance's colour
 *  shows), the glass dark. */
function vehicle(len: number, wid: number, low: number, high: number, cabin: [number, number], glassTop: number): THREE.BufferGeometry {
  const b = new THREE.BoxGeometry(len, high - low, wid); b.translate(0, (low + high) / 2, 0);
  const g = new THREE.BoxGeometry(len * cabin[1], glassTop - high, wid * 0.92); g.translate(len * cabin[0], (high + glassTop) / 2, 0);
  const colour = (geo: THREE.BufferGeometry, c: number) => { const n = geo.getAttribute('position').count, a = new Float32Array(n * 3).fill(c); geo.setAttribute('color', new THREE.BufferAttribute(a, 3)); return geo; };
  const out = new THREE.BufferGeometry(), parts = [colour(b.toNonIndexed(), 1), colour(g.toNonIndexed(), 0.12)];
  for (const name of ['position', 'normal', 'color'] as const) {
    const arrs = parts.map(p => p.getAttribute(name).array as Float32Array), all = new Float32Array(arrs.reduce((s, a) => s + a.length, 0)); let o = 0;
    for (const a of arrs) { all.set(a, o); o += a.length; }
    out.setAttribute(name, new THREE.BufferAttribute(all, 3));
  }
  return out;
}

export class RoadTraffic {
  readonly group = new THREE.Group();
  private streets = new Map<string, Street[]>();
  private mesh: THREE.InstancedMesh;
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private v = new THREE.Vector3(); private one = new THREE.Vector3(1, 1, 1); private up = new THREE.Vector3(0, 1, 0);
  private colours: THREE.Color[];
  private side: 1 | -1;
  private thin: number;
  private queue = new Float32Array(128); private gap = new Float32Array(128); private order = new Int16Array(128); private pick = new Int16Array(128);
  /** The passenger's train: points along it (x, z) from end to end, how many (0 when none), and their box. */
  private tr = new Float32Array(TRAIN_PTS * 2); private trN = 0; private trBox = [0, 0, 0, 0];
  private trAt = { x: 0, z: 0, dx: 0, dz: 0 };

  /** `left` where the country drives on the left; `low` the Low setting (a third of the traffic). */
  constructor(private ground: { heightAt(x: number, z: number): number }, opts: { left: boolean; low: boolean; rails?: { x: number; z: number }[][]; trams?: { x: number; z: number }[][]; tramLights?: { x: number; z: number }[] }) {
    this.group.name = 'road-traffic';
    this.side = opts.left ? -1 : 1; this.thin = opts.low ? 0.33 : 1; this.low = opts.low;
    // the railway's tracks, by RAIL_CELL square, for keeping the parked cars off them
    for (const t of opts.rails ?? []) for (let i = 1; i < t.length; i++) {
      const a = t[i - 1]!, b = t[i]!, n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / RAIL_CELL));
      const seen = new Set<string>();
      for (let k = 0; k <= n; k++) { const x = a.x + (b.x - a.x) * k / n, z = a.z + (b.z - a.z) * k / n, key = `${Math.floor(x / RAIL_CELL)},${Math.floor(z / RAIL_CELL)}`; if (seen.has(key)) continue; seen.add(key); let l = this.rails.get(key); if (!l) { l = []; this.rails.set(key, l); } l.push(a.x, a.z, b.x, b.z); }
    }
    // a tram line's track, a point every 5 m, for the lights at the junctions it runs through
    const tp: number[] = [];
    for (const t of opts.trams ?? []) for (let i = 1; i < t.length; i++) { const a = t[i - 1]!, b = t[i]!, n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 5)); for (let k = 0; k < n; k++) tp.push(a.x + (b.x - a.x) * k / n, a.z + (b.z - a.z) * k / n); }
    this.tramPts = new Float32Array(tp); this.tramLightPts = Float32Array.from((opts.tramLights ?? []).flatMap(p => [p.x, p.z]));
    this.colours = PALETTE.map((t, k) => mapColor(t, FALLBACK[k]!));
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const make = (geo: THREE.BufferGeometry, n: number, name: string) => {
      const im = new THREE.InstancedMesh(geo, mat, n); im.name = name; im.count = 0; im.frustumCulled = false; im.visible = false;
      im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3); this.group.add(im); return im;
    };
    // (one mesh, so one draw call: a van and a bus are the car's shape drawn longer, wider and taller)
    this.mesh = make(vehicle(4.3, 1.8, 0.25, 0.95, [-0.05, 0.55], 1.45), MAX.car + MAX.van + MAX.bus, 'road-vehicles');
    // the parked cars: the same shape, one mesh of their own (one draw call), made again only when the camera has moved
    // or the hour's fill has changed
    this.parkedMesh = make(this.mesh.geometry, opts.low ? PARK_MAX_LOW : PARK_MAX, 'parked-cars');
  }
  private low: boolean; private tramPts: Float32Array; private tramLightPts: Float32Array;
  private rails = new Map<string, number[]>();
  /** Whether a railway track passes within r m of (x, z) (r under RAIL_CELL). */
  private nearRail(x: number, z: number, r: number): boolean {
    const i0 = Math.floor(x / RAIL_CELL), j0 = Math.floor(z / RAIL_CELL);
    for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - 1; j <= j0 + 1; j++) {
      const l = this.rails.get(`${i},${j}`); if (!l) continue;
      for (let k = 0; k < l.length; k += 4) { const ax = l[k]!, az = l[k + 1]!, ex = l[k + 2]! - ax, ez = l[k + 3]! - az, L2 = ex * ex + ez * ez || 1, u = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / L2)); if (Math.hypot(ax + ex * u - x, az + ez * u - z) < r) return true; }
    }
    return false;
  }
  /** Whether (x, z) is on one of the streets (within its half width and a metre of its line). */
  private onStreet(streets: Street[], x: number, z: number): boolean {
    for (const st of streets) {
      const r = st.w / 2 + 1; if (x < st.minX - r || x > st.maxX + r || z < st.minZ - r || z > st.maxZ + r) continue;
      for (let i = 1; i < st.cum.length; i++) { const ax = st.pts[i * 2 - 2]!, az = st.pts[i * 2 - 1]!, ex = st.pts[i * 2]! - ax, ez = st.pts[i * 2 + 1]! - az, L2 = ex * ex + ez * ez || 1, u = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / L2)); if (Math.hypot(ax + ex * u - x, az + ez * u - z) < r) return true; }
    }
    return false;
  }
  private parkedMesh: THREE.InstancedMesh;
  /** Each square's parking places: x, z, yaw, its hash (0 to 1: taken when under the hour's fill), and 0 in a car park
   *  or 1 at the kerb; PARK floats each. */
  private parking = new Map<string, Float32Array>();
  private parkKey = '';

  /** The world's dress hook: a square's streets in as it loads, out as it drops. */
  add(key: string, sq: WorldSquare): void {
    const list: Street[] = [];
    for (const c of sq.cover) {
      if (!(c.w > 0) || c.pts.length < 4) continue;
      const k = classOf(c.w); if (!k) continue;
      const n = c.pts.length / 2, cum = new Float32Array(n); let L = 0, minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (let i = 0; i < n; i++) {
        const x = c.pts[i * 2]!, z = c.pts[i * 2 + 1]!; minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
        if (i) L += Math.hypot(x - c.pts[i * 2 - 2]!, z - c.pts[i * 2 - 1]!); cum[i] = L;
      }
      if (L < 30) continue;
      // (its number from where it runs, never the order the squares came in: the same street the same traffic)
      const id = (Math.imul(Math.round(c.pts[0]! * 2), 73856093) ^ Math.imul(Math.round(c.pts[1]! * 2), 19349663) ^ Math.imul(Math.round(c.pts[c.pts.length - 2]! * 2), 83492791) ^ Math.imul(Math.round(L * 4), 2654435761 | 0)) & 0x3fffffff;
      list.push({ id, pts: c.pts, cum, L, w: c.w, ow: c.ow === 1, per: k[1], speed: k[2], minX, maxX, minZ, maxZ, stops: [], stopsV: -1, lanes: null });
    }
    // (a street running through several squares is in each of them: drawn once, as the first square's)
    const own: Street[] = [];
    for (const st of list) { const o = this.byId.get(st.id); if (o) o.refs++; else { this.byId.set(st.id, { st, refs: 1 }); own.push(st); } }
    this.streets.set(key, list); this.signals.set(key, (sq as { signals?: Float32Array }).signals ?? null); this.joinsDirty = true;
    // (whether it carries the map's lights, none or some: an S line, or built since the squares have them, by today's
    // builder (its rules) or the junctions pass; a square built before has its lights by rule, whatever its neighbours
    // carry: Stockport's lost theirs when the squares round it were built again, 18 December)
    const h = sq.head; if (sq.signals || typeof h.rules === 'string' || /traffic lights/.test(String(h.streets ?? ''))) this.mapsLights.add(key); else this.mapsLights.delete(key);
    this.parking.set(key, this.parkingOf(sq, list)); this.parkKey = '';
  }
  drop(key: string): void {
    for (const st of this.streets.get(key) ?? []) { const o = this.byId.get(st.id); if (o && --o.refs <= 0) this.byId.delete(st.id); }
    this.streets.delete(key); this.signals.delete(key); this.mapsLights.delete(key); this.joinsDirty = true; this.parking.delete(key); this.parkKey = '';
  }
  /** Each street once (by its number), however many squares it's in, and how many. */
  private byId = new Map<number, { st: Street; refs: number }>();
  /** Each square's mapped traffic lights (x, z each), or null where it carries none (the lights then by rule). */
  private signals = new Map<string, Float32Array | null>();
  /** The squares that carry the map's lights (none or some); the rest have theirs by rule. */
  private mapsLights = new Set<string>();
  private joinsDirty = false; private joinsV = 0;
  /** The passenger's tram's waits at the street's lights (its journey's: where along its track, and from and to when,
   *  s of the day), held on the lights there (the tram's stage red, the other green) for as long; null when it's not a
   *  tram. Matched again whenever the junctions are worked out again. */
  setTramWaits(track: Parameters<RoadTraffic['lightsAlong']>[0] | null, waits: { s: number; from: number; to: number }[] = []): void {
    this.tramWaits = track && waits.length ? { track, waits } : null; this.tramV = -1;
    if (!this.tramWaits) this.clearHolds();
  }
  private tramWaits: { track: Parameters<RoadTraffic['lightsAlong']>[0]; waits: { s: number; from: number; to: number }[] } | null = null;
  private tramV = -1; private held: Sig[] = [];
  private clearHolds(): void { for (const s of this.held) delete s.holds; this.held = []; }
  private tramHolds(): void {
    if (!this.tramWaits) return;
    const got = this.lightsAlong(this.tramWaits.track); if (got.version === this.tramV) return; this.tramV = got.version;
    this.clearHolds();
    for (const w of this.tramWaits.waits) {
      // (the light whose junction the wait is at: its stop line is 12 m short of the junction, the tram's at the light)
      const li = got.lights.find(l => Math.abs(l.s + 12 - w.s) < 20); if (!li) continue;
      (li.sig.holds ??= []).push({ from: w.from, to: w.to, stage: li.stage }); if (!this.held.includes(li.sig)) this.held.push(li.sig);
    }
  }
  /** The lights held for the passenger's tram now (for the checks): how many sets, and whether the tram's stage is red
   *  at each now. */
  tramHeld(t = this.now): { sets: number; holds: number; redNow: number } {
    let holds = 0, redNow = 0;
    for (const s of this.held) for (const h of s.holds ?? []) { holds++; if (t >= h.from && t < h.to) redNow++; }
    return { sets: this.held.length, holds, redNow };
  }
  /** The traffic lights a track passes (a tram's: its stop lines, STOP_BACK m short of each junction with lights
   *  whose middle is within 8 m of it, on the stage of the street it runs along there, or crossing one, the other),
   *  and a number that changes when they may have; worked out again only then. */
  private trackLights = new Map<unknown, { version: number; lights: TrackLight[] }>();
  lightsAlong(track: { length: number; at(s: number, out: { x: number; z: number; dx: number; dz: number }): unknown }, back = 12): { version: number; lights: TrackLight[] } {
    if (this.joinsDirty) this.joins();
    const had = this.trackLights.get(track); if (had && had.version === this.joinsV) return had;
    // the junctions with lights, each once, with the approaches' directions and stages
    const nodes = new Map<string, { x: number; z: number; sig: NonNullable<JStop['sig']>; ways: { dx: number; dz: number; stage: number }[] }>();
    for (const { st } of this.byId.values()) for (const lane of st.lanes ?? []) for (const j of lane) {
      if (!j.sig || j.sig.ped) continue;
      const k = `${Math.round(j.x)},${Math.round(j.z)}`; let n = nodes.get(k); if (!n) { n = { x: j.x, z: j.z, sig: j.sig, ways: [] }; nodes.set(k, n); }
      const dx = st.pts[st.pts.length - 2]! - st.pts[0]!, dz = st.pts[st.pts.length - 1]! - st.pts[1]!, l = Math.hypot(dx, dz) || 1;
      n.ways.push({ dx: dx / l, dz: dz / l, stage: j.stage });
    }
    const lights: TrackLight[] = [], p = { x: 0, z: 0, dx: 0, dz: 0 };
    for (const n of nodes.values()) {
      let best = Infinity, bs = 0, bdx = 0, bdz = 0;
      for (let s = 0; s <= track.length; s += 4) { track.at(s, p); const d = Math.hypot(p.x - n.x, p.z - n.z); if (d < best) { best = d; bs = s; bdx = p.dx; bdz = p.dz; } }
      if (best > 8 || bs - back < 0) continue;
      const l = Math.hypot(bdx, bdz) || 1, alongIt = n.ways.find(w => Math.abs(w.dx * bdx + w.dz * bdz) / l > 0.9);
      lights.push({ s: bs - back, sig: n.sig, stage: alongIt ? alongIt.stage : 1 - (n.ways[0]?.stage ?? 0) });
    }
    lights.sort((a, b) => a.s - b.s);
    const out = { version: this.joinsV, lights }; this.trackLights.set(track, out); return out;
  }
  /** The junctions' stop lines into each street's lanes, again when the squares have changed. */
  private joins(): void {
    this.joinsDirty = false; this.decided.clear(); this.joinsV++;
    const ways: Street[] = []; for (const { st } of this.byId.values()) { st.lanes = null; ways.push(st); }
    let any = false, n = 0; for (const s of this.signals.values()) if (s) { any = true; n += s.length; }
    const all = new Float32Array(n); n = 0; for (const s of this.signals.values()) if (s) { all.set(s, n); n += s.length; }
    const byRule = (x: number, z: number) => !this.mapsLights.has(`${Math.floor(x / 1000)}_${Math.floor(z / 1000)}`);
    for (const [w, lanes] of junctionStops(ways, any ? all : null, this.tramPts, this.tramLightPts, byRule)) (w as Street).lanes = lanes;
  }

  /** A square's parking places, by rule: every mapped car park (cover class c; at a skeleton line, the aisles the map
   *  tiles mark, class P, lined with bays both sides) filled with rows of bays along its
   *  longest side, 2.5 m by 5 m, back to back with a 6 m aisle between each pair of rows, only those wholly inside it,
   *  BAY_CLEAR m clear of the railway's tracks and off the streets through it; and along each residential street (8 m)
   *  a place every 6 m at both kerbs, clear of its ends (the junctions) and KERB_CLEAR m clear of any track (a
   *  crossing, a tram in the street). */
  private parkingOf(sq: WorldSquare, streets: Street[]): Float32Array {
    const out: number[] = [];
    for (const c of sq.cover) {
      if (c.cls !== 'c' || c.w > 0 || c.pts.length < 6) continue;
      const P = c.pts, n = P.length / 2;
      let best = 0, ux = 1, uz = 0;
      for (let i = 0; i < n; i++) { const j = (i + 1) % n, dx = P[j * 2]! - P[i * 2]!, dz = P[j * 2 + 1]! - P[i * 2 + 1]!, l = Math.hypot(dx, dz); if (l > best) { best = l; ux = dx / l; uz = dz / l; } }
      const vx = -uz, vz = ux; let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
      for (let i = 0; i < n; i++) { const u = P[i * 2]! * ux + P[i * 2 + 1]! * uz, v = P[i * 2]! * vx + P[i * 2 + 1]! * vz; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
      if ((u1 - u0) * (v1 - v0) > 400000) continue;   // (a huge outline is something else mapped as parking)
      const inside = (x: number, z: number) => { let k = false; for (let i = 0, j = n - 1; i < n; j = i++) { const xi = P[i * 2]!, zi = P[i * 2 + 1]!, xj = P[j * 2]!, zj = P[j * 2 + 1]!; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) k = !k; } return k; };
      let bays = 0;
      for (let v = v0 + 2.5, row = 0; v < v1 - 2.4 && bays < 600; v += row % 2 ? 11 : 5, row++) for (let u = u0 + 1.25; u < u1 - 1.2 && bays < 600; u += 2.5) {
        const x = u * ux + v * vx, z = u * uz + v * vz;
        if (![[-1.1, -2.3], [1.1, -2.3], [-1.1, 2.3], [1.1, 2.3]].every(([a, b]) => inside(x + ux * a! + vx * b!, z + uz * a! + vz * b!))) continue;
        // (a car park's outline can reach over the track or a street through it: no bay there)
        if (this.nearRail(x, z, BAY_CLEAR) || this.onStreet(streets, x, z)) continue;
        // (nose to the aisle: the rows either side of an aisle face it)
        const yaw = Math.atan2(-vz, vx) + (row % 2 ? 0 : Math.PI) + (hash(x, z) - 0.5) * 0.06;
        out.push(x, z, yaw, hash(Math.round(x * 2), Math.round(z * 2)), 0); bays++;
      }
    }
    // a car park mapped only by its aisles (a skeleton line's map tiles have no car park areas: cover class P lines):
    // bays along both sides, nose to the aisle, 2.5 m apart, clear of the track and of the streets
    for (const c of sq.cover) {
      if (c.cls !== 'P' || !(c.w > 0) || c.pts.length < 4) continue;
      const P = c.pts; let bays = 0;
      for (let i = 1; i < P.length / 2 && bays < 400; i++) {
        const ax = P[i * 2 - 2]!, az = P[i * 2 - 1]!, dx = P[i * 2]! - ax, dz = P[i * 2 + 1]! - az, L = Math.hypot(dx, dz); if (L < 3) continue;
        const ux = dx / L, uz = dz / L, nx = -uz, nz = ux, off = c.w / 2 + 2.5;
        for (let s = 1.25; s < L - 1.2 && bays < 400; s += 2.5) for (const side of [-1, 1]) {
          const x = ax + ux * s + nx * off * side, z = az + uz * s + nz * off * side;
          if (this.nearRail(x, z, BAY_CLEAR) || this.onStreet(streets, x, z)) continue;
          out.push(x, z, Math.atan2(nz * side, -nx * side) + (hash(x, z) - 0.5) * 0.06, hash(Math.round(x * 2), Math.round(z * 2)), 0); bays++;
        }
      }
    }
    for (const st of streets) {
      if (st.w < 7.5 || st.w > 9 || st.L < 30) continue;
      for (let s = 12; s < st.L - 12; s += 6) for (const side of [-1, 1]) {
        const yaw = this.at(st, s, 1, 0), dx = Math.cos(yaw), dz = -Math.sin(yaw), off = st.w / 2 - 0.85;
        const x = this.v.x + -dz * off * side, z = this.v.z + dx * off * side;
        if (this.nearRail(x, z, KERB_CLEAR)) continue;
        // (facing the way the traffic at that kerb goes: on a one-way street, its way at both kerbs)
        out.push(x, z, yaw + (!st.ow && side * this.side < 0 ? Math.PI : 0), hash(st.id * 3 + (side > 0 ? 1 : 0), Math.round(s)), 1);
      }
    }
    return new Float32Array(out);
  }

  /** The parked cars round the camera at `t` (s of the day): the places taken by the hour's fill (car parks fullest in
   *  the working day, the kerbs at night), the nearest first, at most PARK_MAX (on Low fewer and nearer); made again
   *  only when the camera has moved PARK_MOVE m, a square has come or gone, or the fill has changed. */
  private parked(camX: number, camZ: number, t: number): void {
    const h = ((t / 3600) % 24 + 24) % 24, lot = parkFill(h), kerb = kerbFill(h), reach = this.low ? PARK_REACH_LOW : PARK_REACH;
    const key = `${Math.round(camX / PARK_MOVE)},${Math.round(camZ / PARK_MOVE)},${Math.round(lot * 40)},${Math.round(kerb * 40)}`;
    if (key === this.parkKey) return; this.parkKey = key;
    const im = this.parkedMesh, cap = im.instanceMatrix.count; let n = 0;
    for (const band of [reach * 0.45, reach]) for (const list of this.parking.values()) for (let i = 0; i < list.length && n < cap; i += PARK) {
      const x = list[i]!, z = list[i + 1]!, d = Math.max(Math.abs(x - camX), Math.abs(z - camZ));
      if (d > band || (band > reach * 0.5 && d <= reach * 0.45)) continue;
      if (list[i + 3]! >= (list[i + 4]! ? kerb : lot)) continue;
      this.v.set(x, this.ground.heightAt(x, z), z); this.q.setFromAxisAngle(this.up, list[i + 2]!); this.m.compose(this.v, this.q, this.one);
      im.setMatrixAt(n, this.m); im.setColorAt(n, this.colours[Math.floor(hash(Math.round(x * 3), Math.round(z * 3) + 7) * this.colours.length)]!);
      this.parkXZ[n * 2] = x; this.parkXZ[n * 2 + 1] = z; this.parkKerb[n] = list[i + 4]!; this.parkYaw[n] = list[i + 2]!; n++;
    }
    im.count = n; im.visible = n > 0; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
  }
  private parkXZ = new Float32Array(PARK_MAX * 2); private parkKerb = new Uint8Array(PARK_MAX); private parkYaw = new Float32Array(PARK_MAX);
  /** How many parked cars are drawn now (for the checks). */
  get parkedDrawn(): number { return this.parkedMesh.count; }
  /** The parked cars drawn now, in car parks and at kerbs, and how many stand within `r` m of a track (for the checks:
   *  none should). */
  parkedStats(r = 3): { lot: number; kerb: number; onTrack: number } {
    let lot = 0, kerb = 0, onTrack = 0;
    for (let i = 0; i < this.parkedMesh.count; i++) { if (this.parkKerb[i]) kerb++; else lot++; if (this.nearRail(this.parkXZ[i * 2]!, this.parkXZ[i * 2 + 1]!, r)) onTrack++; }
    return { lot, kerb, onTrack };
  }

  /** Where the passenger's train is (its middle at s along the track, `len` long), each frame it's on the rails; none
   *  (null) on a walk or a coach. */
  setTrain(track: { length: number; at(s: number, out: { x: number; z: number; dx: number; dz: number }): unknown } | null, s = 0, len = 0): void {
    if (!track) { this.trN = 0; return; }
    const b = this.trBox; b[0] = b[2] = Infinity; b[1] = b[3] = -Infinity;
    for (let i = 0; i < TRAIN_PTS; i++) {
      track.at(Math.max(0, Math.min(track.length, s - len / 2 + len * i / (TRAIN_PTS - 1))), this.trAt);
      const x = this.trAt.x, z = this.trAt.z; this.tr[i * 2] = x; this.tr[i * 2 + 1] = z;
      b[0] = Math.min(b[0]!, x); b[1] = Math.max(b[1]!, x); b[2] = Math.min(b[2]!, z); b[3] = Math.max(b[3]!, z);
    }
    this.trN = TRAIN_PTS;
  }

  /** The stretch of a street's lane (sg: the way) the train fills, into span ([from, to] chainage); false when none:
   *  each point along the train covers the lane within REACH_T of it, so a tram across the street at a slant fills
   *  the stretch it crosses as well as one along it. */
  private span = [0, 0];
  private trainOn(st: Street): boolean {
    const b = this.trBox; if (!this.trN || b[0]! > st.maxX + 10 || b[1]! < st.minX - 10 || b[2]! > st.maxZ + 10 || b[3]! < st.minZ - 10) return false;
    const lane = this.lane; let lo = Infinity, hi = -Infinity;
    for (let p = 0; p < this.trN; p++) {
      const px = this.tr[p * 2]!, pz = this.tr[p * 2 + 1]!; let best = Infinity, bs = 0, off = 0;
      for (let i = 1; i < st.cum.length; i++) {
        const ax = st.pts[i * 2 - 2]!, az = st.pts[i * 2 - 1]!, ex = st.pts[i * 2]! - ax, ez = st.pts[i * 2 + 1]! - az, L2 = ex * ex + ez * ez || 1, l = Math.sqrt(L2);
        const u = ((px - ax) * ex + (pz - az) * ez) / L2, uc = Math.max(0, Math.min(1, u));
        // how far the point is from the lane's middle: across the street (+ to the side `at` puts + offsets), and past
        // its end when it's beyond one (a tram crossing the end of a side street)
        const d = ((px - ax) * -ez + (pz - az) * ex) / l, o = Math.hypot(d - lane, (u - uc) * l);
        if (o < best) { best = o; bs = st.cum[i - 1]! + uc * l; off = o; }
      }
      // the lane within REACH_T of this point of the train: either side of where it's nearest, as far as that reaches
      if (off >= REACH_T) continue;
      const h = Math.sqrt(REACH_T * REACH_T - off * off); lo = Math.min(lo, bs - h); hi = Math.max(hi, bs + h);
    }
    if (lo > hi) return false;
    this.span[0] = lo; this.span[1] = hi; return true;
  }

  /** Holds the vehicles of a lane coming to a stop line at `line` (going sg), within `back` m past it and 150 m before
   *  it, nearest first, queued back from it: the first `lead` m short of it, then 6.5 m a vehicle. */
  private hold(n: number, line: number, sg: number, back: number, lead: number): number {
    let m = 0;
    for (let k = 0; k < n; k++) { const g = (line - this.queue[k]!) * sg; if (g > -back && g < 150) { this.gap[m] = g; this.order[m] = k; m++; } }
    for (let a = 1; a < m; a++) { const g = this.gap[a]!, o = this.order[a]!; let b = a - 1; while (b >= 0 && this.gap[b]! > g) { this.gap[b + 1] = this.gap[b]!; this.order[b + 1] = this.order[b]!; b--; } this.gap[b + 1] = g; this.order[b + 1] = o; }
    for (let r = 0; r < m; r++) this.queue[this.order[r]!] = line - sg * (lead + r * 6.5);
    return m;
  }

  /** Where the vehicle is at chainage s along a street, going sg (+1 the way the street runs, -1 back), `off` m off its
   *  middle (+ to the left of the way it runs; the lane being drawn), into v; its heading's yaw returned. */
  private at(st: Street, s: number, sg: number, off = this.lane): number {
    const n = st.cum.length; let lo = 0, hi = n - 1; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (st.cum[mid]! <= s) lo = mid; else hi = mid; }
    const a = st.cum[lo]!, b = st.cum[hi]!, t = b > a ? (s - a) / (b - a) : 0;
    const ax = st.pts[lo * 2]!, az = st.pts[lo * 2 + 1]!, bx = st.pts[hi * 2]!, bz = st.pts[hi * 2 + 1]!, dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz) || 1;
    const nx = -dz / l, nz = dx / l, x = ax + dx * t + nx * off, z = az + dz * t + nz * off;
    this.v.set(x, this.ground.heightAt(x, z), z);
    return Math.atan2(-dz * sg, dx * sg);
  }

  /** The crossings on a street: where along it each is (within the road's width of its line), refreshed when the
   *  crossings in the scene change. */
  private stopsOf(st: Street): void {
    const ver = crossingsVersion(); if (st.stopsV === ver) return; st.stopsV = ver; st.stops.length = 0;
    eachCrossing((c, kit, ci) => {
      if (c.x < st.minX - 20 || c.x > st.maxX + 20 || c.z < st.minZ - 20 || c.z > st.maxZ + 20) return;
      let best = Infinity, bs = 0;
      for (let i = 1; i < st.cum.length; i++) {
        const ax = st.pts[i * 2 - 2]!, az = st.pts[i * 2 - 1]!, ex = st.pts[i * 2]! - ax, ez = st.pts[i * 2 + 1]! - az, L2 = ex * ex + ez * ez || 1, u = Math.max(0, Math.min(1, ((c.x - ax) * ex + (c.z - az) * ez) / L2)), d = Math.hypot(ax + ex * u - c.x, az + ez * u - c.z);
        if (d < best) { best = d; bs = st.cum[i - 1]! + u * Math.sqrt(L2); }
      }
      // (one queue a place: a skeleton line's crossing found where a street meets the track can stand on one the
      // corridor's junctions already put there, a metre apart; the queue is the place's, down when either is)
      if (!(best < Math.max(6, st.w))) return;
      const near = st.stops.find(o => Math.abs(o.s - bs) < 15);
      if (near) near.also.push({ kit, i: ci });   // (down when either is: whichever the scene works)
      else st.stops.push({ s: bs, kit, i: ci, down: kit.isDown(ci), since: -Infinity, held: [0, 0], also: [] });
    });
  }

  /** Each frame: the vehicles round the camera at `t` (seconds of the day) and the hour's busyness. */
  update(camX: number, camZ: number, t: number): void {
    const busy = busyAt(t / 3600) * this.thin, count = this.count; count.car = 0; count.van = 0; count.bus = 0; this.total = 0;
    this.camX = camX; this.camZ = camZ; this.parked(camX, camZ, t); this.now = t;
    if (this.joinsDirty) this.joins();
    this.tramHolds();
    this.atRed = 0; this.givingWay = 0;
    for (const { st } of this.byId.values()) {
      if (camX < st.minX - REACH || camX > st.maxX + REACH || camZ < st.minZ - REACH || camZ > st.maxZ + REACH) continue;
      // (the crossings on it whatever its traffic: a short piece of street by a crossing carries little of its own)
      this.stopsOf(st);
      for (const stop of st.stops) { const d = stop.kit.isDown(stop.i) || stop.also.some(o => o.kit.isDown(o.i)); if (d !== stop.down) { stop.down = d; stop.since = t; } }
      const n = this.nOf(st, busy); if (n <= 0 && !st.stops.length) continue;
      for (let way = 0; way < 2; way++) {
        // (each way in its lane: on a two-way street off the middle to the side the country drives on (laneOf), on a
        // one-way street (mapped so its points run the way the traffic goes) both lanes that way where it's wide enough
        // for two, a lane's width apart (a carriageway of a dual carriageway mapped as its own way is half the road's
        // width), else the one lane down the middle)
        if (st.ow && st.w < 10 && way) continue;
        const sg = st.ow || !way ? 1 : -1, key = st.id * 2 + way;
        this.lane = st.ow ? (st.w < 10 ? 0 : (way ? 1 : -1) * st.w * 0.11) : laneOf(st.w) * this.side * sg;
        // where each is: its phase along the street and its speed, held at the junctions' stop lines on the way
        const m = this.runLane(st, way, n, t, this.queue, this.pick); void key;
        // held back from each crossing whose barriers are down: those coming to it within 150 m, nearest first, queued
        // back from its stop line 6.5 m a vehicle; then the queue made up to the crossing's own by those come from
        // further back, pulling up in turn, and moving off in turn when the barriers lift
        // (the stretch of this lane the passenger's train fills, if any: no crossing's queue drawn in it)
        const tr = this.trainOn(st); this.fill[0] = tr ? this.span[0]! - 3 : 1; this.fill[1] = tr ? this.span[1]! + 3 : 0;
        for (const stop of st.stops) {
          // (while down, how many of the street's own it holds; once lifted, as many as it held last, theirs again)
          if (stop.down) stop.held[way] = this.hold(m, stop.s, sg, 3, 8);
          this.waiting(st, stop, sg, way, stop.held[way]!, busy, t);
        }
        // and behind the passenger's train where it fills the lane: its near end the stop line, those under it moved
        // back behind it
        if (tr) { const near = sg > 0 ? this.span[0]! : this.span[1]!; this.hold(m, near, sg, this.span[1]! - this.span[0]! + 3, 3.5); }
        for (let k = 0; k < m; k++) { const p = this.pick[k]!; this.put(st, this.queue[k]!, sg, p * 5 + way, p * 7 + way); }
      }
    }
    const im = this.mesh; im.count = this.total; im.visible = this.total > 0; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
  }
  private camX = 0; private camZ = 0; private now = 0;
  /** How many vehicles a street carries each way at a busyness (at most 64). */
  private nOf(st: Street, busy: number): number { return Math.min(64, Math.floor(st.L / 1000 * st.per * busy + hash(st.id, 7))); }
  /** Vehicles waiting at a red light and giving way now (for the checks). */
  private atRed = 0; private givingWay = 0;
  /** Scratch for runLane. */
  private scratch!: { T0: Float64Array; sp: Float32Array; D: Float64Array; go: Float64Array; gx: Float32Array; cap: Float32Array; wait: Float32Array; done: Uint8Array; ta: Float64Array; ord: Int16Array; k: Int16Array };
  /** The vehicles of a street's lane (way) at t (s of the day): each running at its own speed from its own phase, a lap
   *  of the street at a time, and held at each stop line on the lane (road-junctions.ts) until its lights are green or
   *  the road it gives way to is clear, the ones behind queued back from it 6.5 m a vehicle and moving off in turn
   *  QUEUE_OUT s apart, gathering speed; where it's held long enough to be still on the street when its next lap
   *  starts, both laps drawn. Into out (chainage along the street) and picks (the vehicle's number); how many. */
  private runLane(st: Street, way: number, n: number, t: number, out: Float32Array, picks: Int16Array): number {
    const lane = st.lanes?.[way] ?? null, sg = st.ow || !way ? 1 : -1, key = st.id * 2 + way, L = st.L;
    if (!lane?.length) {
      for (let k = 0; k < n; k++) { const sp = st.speed * (0.84 + hash(key, k * 3 + 1) * 0.32), u = ((hash(key, k * 3) * L + sp * t) % L + L) % L; out[k] = sg > 0 ? u : L - u; picks[k] = k; }
      return n;
    }
    let S = this.scratch;
    if (!S) { const N = 128; S = this.scratch = { T0: new Float64Array(N), sp: new Float32Array(N), D: new Float64Array(N), go: new Float64Array(N), gx: new Float32Array(N), cap: new Float32Array(N), wait: new Float32Array(N), done: new Uint8Array(N), ta: new Float64Array(N), ord: new Int16Array(N), k: new Int16Array(N) }; }
    let c = 0;
    for (let k = 0; k < n; k++) {
      const sp = st.speed * (0.84 + hash(key, k * 3 + 1) * 0.32), base = hash(key, k * 3) * L + sp * t, u = base - Math.floor(base / L) * L, T0 = t - u / sp;
      // (this lap, and the one before: a vehicle held long enough is still on the street after its next lap starts)
      for (let lap = 0; lap < 2; lap++) { S.T0[c] = lap ? T0 - L / sp : T0; S.sp[c] = sp; S.k[c] = k; S.D[c] = 0; S.go[c] = -Infinity; S.gx[c] = 0; S.cap[c] = Infinity; S.wait[c] = NaN; S.done[c] = 0; c++; }
    }
    for (const stop of lane) {
      const x = stop.u; let cnt = 0;
      for (let i = 0; i < c; i++) { if (S.done[i]) continue; S.ta[i] = S.T0[i]! + x / S.sp[i]! + S.D[i]!; S.ord[cnt++] = i; }
      for (let a = 1; a < cnt; a++) { const o = S.ord[a]!, v = S.ta[o]!; let b = a - 1; while (b >= 0 && S.ta[S.ord[b]!]! > v) { S.ord[b + 1] = S.ord[b]!; b--; } S.ord[b + 1] = o; }
      let last = -Infinity, lastStopped = false, waiting = 0, left = -Infinity, creep = 0;
      for (let r = 0; r < cnt; r++) {
        const i = S.ord[r]!, ta = S.ta[i]!;
        if (ta > t) {
          // (not there yet, nor at any stop beyond: kept behind those waiting here)
          for (let q = r; q < cnt; q++) { const o = S.ord[q]!; S.done[o] = 1; if (waiting) S.cap[o] = Math.min(S.cap[o]!, x - 6.5 * (waiting + creep) - 1); }
          break;
        }
        let te = ta;
        if (lastStopped && last + QUEUE_OUT > te) te = last + QUEUE_OUT;
        if (stop.sig) te = nextGreen(stop.sig, stop.stage, te);
        if (stop.yields.length) {
          // (once for each vehicle's lap at each stop: it's the same every frame)
          let byV = this.decided.get(stop); if (!byV) { byV = new Map(); this.decided.set(stop, byV); }
          const id = S.k[i]! * 1e7 + Math.round(S.T0[i]! * 10) % 1e7, got = byV.get(id);
          if (got !== undefined && got >= te) te = got; else { te = this.clear(st, stop, te); byV.set(id, te); }
        }
        const stopped = te > ta + 0.05;
        if (te > t) {
          if (!waiting) creep = Math.max(0, 1 - (t - left) / QUEUE_OUT);
          S.wait[i] = x - 6.5 * (waiting + creep); S.done[i] = 1; waiting++;
          if (!stop.entry) { if (stop.sig) this.atRed++; else this.givingWay++; }
        } else {
          if (stopped) { S.D[i] = S.D[i]! + te - ta + S.sp[i]! / (2 * ACCEL); S.go[i] = te; S.gx[i] = x; }
          left = Math.max(left, te);
        }
        last = te; lastStopped = stopped;
      }
    }
    let m = 0;
    for (let i = 0; i < c; i++) {
      let u: number;
      if (!Number.isNaN(S.wait[i]!)) u = S.wait[i]!;
      else {
        const sp = S.sp[i]!, el = t - S.go[i]!;
        u = el < sp / ACCEL ? S.gx[i]! + 0.5 * ACCEL * el * el : sp * (t - S.T0[i]! - S.D[i]!);
        u = Math.min(u, S.cap[i]!);
      }
      if (u < 0 || u > L) continue;
      out[m] = sg > 0 ? u : L - u; picks[m] = S.k[i]!; m++;
    }
    return m;
  }
  /** The first moment at or after τ that every road a stop gives way to is clear where it crosses: none of its
   *  vehicles passing within 6 m of the place (a car's length and a half) for the two seconds it takes to pull out and across
   *  (when each passes worked out from its phase and speed); no later than a minute on (then it goes). */
  private gaps = new Float64Array(1024);
  /** Each give-way stop's decisions, by vehicle and lap (the same every frame). */
  private decided = new Map<JStop, Map<number, number>>();
  private clear(st: Street, stop: JStop, t: number): number {
    const reach = 6, H = 60; let g = 0;
    for (const y of stop.yields) {
      const M = y.way as Street, n = this.nOf(M, busyAt(t / 3600) * this.thin);
      for (let way = 0; way < (M.ow ? 1 : 2); way++) {
        const key = M.id * 2 + way, us = way ? M.L - y.s : y.s;
        for (let k = 0; k < n && g < this.gaps.length - 2; k++) {
          const sp = M.speed * (0.84 + hash(key, k * 3 + 1) * 0.32), ph = hash(key, k * 3) * M.L, r = reach / sp;
          // (it's at us when ph + sp τ = us + j L: each j in the minute's window, a stretch it's in the way)
          for (let j = Math.ceil(((t - r) * sp + ph - us) / M.L); g < this.gaps.length - 2; j++) {
            const tp = (us + j * M.L - ph) / sp; if (tp - r - 2 > t + H) break;
            this.gaps[g++] = tp - r - 2; this.gaps[g++] = tp + r;
          }
        }
      }
    }
    // the stretches by their starts, and the first moment from t none covers
    for (let a = 2; a < g; a += 2) { const s0 = this.gaps[a]!, s1 = this.gaps[a + 1]!; let b = a - 2; while (b >= 0 && this.gaps[b]! > s0) { this.gaps[b + 2] = this.gaps[b]!; this.gaps[b + 3] = this.gaps[b + 1]!; b -= 2; } this.gaps[b + 2] = s0; this.gaps[b + 3] = s1; }
    let at = t;
    for (let a = 0; a < g; a += 2) { if (this.gaps[a]! > at) break; at = Math.max(at, this.gaps[a + 1]!); }
    return Math.min(at, t + H);
  }
  /** The lane being drawn: m off the street's middle (+ to the left of the way its points run). */
  private lane = 0;
  /** One vehicle drawn at chainage s along a street going sg (its kind and colour from the street and `pick`, `tint`);
   *  none past the street's ends (it's on the street before), out of reach, or past the most of its kind. */
  private put(st: Street, s: number, sg: number, pick: number, tint: number): void {
    if (s < 0 || s > st.L) return;
    const yaw = this.at(st, s, sg);
    if (Math.abs(this.v.x - this.camX) > REACH || Math.abs(this.v.z - this.camZ) > REACH) return;
    const r = hash(st.id + 999, pick), kind: keyof typeof MAX = st.w >= 12 && r < 0.05 ? 'bus' : r < 0.2 ? 'van' : 'car', count = this.count;
    if (count[kind] >= MAX[kind]) return;
    count[kind]++; const im = this.mesh, i = this.total++; this.xz[i * 2] = this.v.x; this.xz[i * 2 + 1] = this.v.z; this.yaws[i] = yaw; this.wide[i] = st.w >= 20 ? 1 : 0;
    this.q.setFromAxisAngle(this.up, yaw); this.m.compose(this.v, this.q, SCALE[kind]); im.setMatrixAt(i, this.m);
    im.setColorAt(i, kind === 'bus' ? this.colours[3]! : this.colours[Math.floor(hash(st.id + 31, tint) * this.colours.length)]!);
  }
  /** A crossing's own queue on one side (sg: coming to it that way), beyond the `held` of the street's own traffic:
   *  2 to 6 vehicles by the hour and the crossing, as many as the street's length before it holds; while the barriers
   *  are down each pulls up in turn (one every QUEUE_IN s), and when they lift each moves off in turn (QUEUE_OUT s
   *  apart), gathering speed, until it's past the crossing and away. */
  private waiting(st: Street, stop: Stop, sg: number, way: number, held: number, busy: number, t: number): void {
    const room = sg > 0 ? stop.s : st.L - stop.s; if (room < 10) return;
    const want = Math.min(Math.floor((room - 8) / 6.5) + 1, 2 + Math.floor((hash(st.id + stop.i * 131, 11 + way) * 2 + 2) * busy));
    const dt = t - stop.since, a = 2, v = st.speed;
    for (let r = held; r < want; r++) {
      const q = stop.s - sg * (8 + r * 6.5), pick = 4001 + stop.i * 37 + r * 2 + way, tint = 5003 + stop.i * 17 + r * 3 + way;
      if (stop.down) { if (dt >= (r - held) * QUEUE_IN && !this.filled(q)) this.put(st, q, sg, pick, tint); continue; }
      // (lifted: only a queue that was there, while it's still pulling away)
      if (!Number.isFinite(stop.since) || dt > 40) continue;
      const tt = dt - (r - held) * QUEUE_OUT, go = tt <= 0 ? 0 : tt < v / a ? 0.5 * a * tt * tt : v * v / (2 * a) + v * (tt - v / a);
      if ((go - 8 - r * 6.5) > 40) continue;
      if (!this.filled(q + sg * go)) this.put(st, q + sg * go, sg, pick, tint);
    }
  }
  /** The stretch of the lane being drawn that the passenger's train fills, padded by half a car ([from, to]; from > to
   *  when none), and whether a chainage is in it. */
  private fill = [1, 0];
  private filled(s: number): boolean { return s >= this.fill[0]! && s <= this.fill[1]!; }
  private count = { car: 0, van: 0, bus: 0 }; private total = 0;
  private xz = new Float32Array((MAX.car + MAX.van + MAX.bus) * 2); private yaws = new Float32Array(MAX.car + MAX.van + MAX.bus); private wide = new Uint8Array(MAX.car + MAX.van + MAX.bus);
  /** How many are drawn now (for the checks). */
  get drawn(): number { return this.mesh.count; }
  /** The level crossings whose barriers are down within `reach` m of the camera, each with the vehicles drawn now
   *  within 50 m of it along its road on either side of the line (for the checks: a queue on both sides). */
  queues(reach = 350): { a: number; b: number; d: number; x: number; z: number; streets: number }[] {
    const out: { a: number; b: number; d: number; x: number; z: number; streets: number }[] = [];
    eachCrossing((c, kit, ci) => {
      if (!kit.isDown(ci)) return;
      const d = Math.hypot(c.x - this.camX, c.z - this.camZ); if (d > reach) return;
      let a = 0, b = 0; const l = Math.hypot(c.rx, c.rz) || 1, rx = c.rx / l, rz = c.rz / l;
      for (let i = 0; i < this.mesh.count; i++) {
        const dx = this.xz[i * 2]! - c.x, dz = this.xz[i * 2 + 1]! - c.z, along = dx * rx + dz * rz, across = Math.abs(dx * rz - dz * rx);
        if (across < 6 && Math.abs(along) < 50 && Math.abs(along) > 3) { if (along > 0) a++; else b++; }
      }
      // (and how many streets it's matched to, as theirs or as the other crossing at its place: for the checks' reading)
      let streets = 0;
      for (const { st } of this.byId.values()) if (st.stops.some(o => (o.kit === kit && o.i === ci) || o.also.some(p => p.kit === kit && p.i === ci))) streets++;
      out.push({ a, b, d: Math.round(d), x: c.x, z: c.z, streets });
    });
    return out.sort((p, q) => p.d - q.d);
  }
  /** The one-way streets within `reach` m of the camera, and the vehicles drawn now and the cars parked at their kerbs
   *  (the moving within its lanes, an eighth of its width and 1.2 m of its line, so not those on a carriageway beside it;
   *  the parked within half its width; more than 10 m from its ends), each going or facing the way its points run (`with`) or
   *  against it (`against`), from where each stands and its heading alone (for the checks: none against). */
  oneWay(reach = 350): { streets: number; with: number; against: number; parkedWith: number; parkedAgainst: number } {
    const o = { streets: 0, with: 0, against: 0, parkedWith: 0, parkedAgainst: 0 };
    const look = (x: number, z: number, yaw: number, st: Street, r: number): number => { if (x < st.minX - r || x > st.maxX + r || z < st.minZ - r || z > st.maxZ + r) return 0;
      for (let i = 1; i < st.cum.length; i++) {
        const ax = st.pts[i * 2 - 2]!, az = st.pts[i * 2 - 1]!, ex = st.pts[i * 2]! - ax, ez = st.pts[i * 2 + 1]! - az, L2 = ex * ex + ez * ez || 1, u = ((x - ax) * ex + (z - az) * ez) / L2;
        if (u < 0 || u > 1 || Math.hypot(ax + ex * u - x, az + ez * u - z) > r) continue;
        // (not within 10 m of its ends, the junctions, where vehicles of the streets meeting it pass)
        const along = st.cum[i - 1]! + u * Math.sqrt(L2); if (along < 10 || along > st.L - 10) return 0;
        // (the heading's direction from its yaw: (cos, -sin), as `at` turns it; one across it, a car on a street that
        // meets it, isn't counted)
        const dot = (Math.cos(yaw) * ex - Math.sin(yaw) * ez) / Math.sqrt(L2);
        return dot > 0.8 ? 1 : dot < -0.8 ? -1 : 0;
      }
      return 0;
    };
    for (const { st } of this.byId.values()) {
      if (!st.ow || this.camX < st.minX - reach || this.camX > st.maxX + reach || this.camZ < st.minZ - reach || this.camZ > st.maxZ + reach) continue;
      o.streets++;
      for (let i = 0; i < this.mesh.count; i++) { const d = look(this.xz[i * 2]!, this.xz[i * 2 + 1]!, this.yaws[i]!, st, st.w * 0.11 + 1.2); if (d > 0) o.with++; else if (d < 0) o.against++; }
      for (let i = 0; i < this.parkedMesh.count; i++) { if (!this.parkKerb[i]) continue; const d = look(this.parkXZ[i * 2]!, this.parkXZ[i * 2 + 1]!, this.parkYaw[i]!, st, st.w / 2); if (d > 0) o.parkedWith++; else if (d < 0) o.parkedAgainst++; }
    }
    return o;
  }
  /** The junctions round the camera now (for the checks): the vehicles waiting at a red light and giving way, the
   *  stop lines within `reach` m with lights and giving way, and how many pairs of vehicles drawn stand in each other
   *  (within 2.2 m) going across each other (more than 30° apart: not two in a lane) in a junction (within 12 m of where
   *  its streets meet; not two on motorways, which merge rather than cross). */
  junctions(reach = 350): { atRed: number; givingWay: number; lights: number; giveWay: number; clashes: number } {
    let lights = 0, giveWay = 0, clashes = 0; const near: number[] = [];
    for (const { st } of this.byId.values()) for (const lane of st.lanes ?? []) for (const j of lane) {
      if (Math.abs(j.x - this.camX) > reach || Math.abs(j.z - this.camZ) > reach) continue;
      if (j.sig) lights++; else giveWay++; near.push(j.x, j.z);
    }
    const inJunction = (x: number, z: number) => { for (let q = 0; q < near.length; q += 2) if (Math.abs(near[q]! - x) < 12 && Math.abs(near[q + 1]! - z) < 12) return true; return false; };
    for (let i = 0; i < this.mesh.count; i++) for (let k = i + 1; k < this.mesh.count; k++) {
      if (Math.abs(this.xz[i * 2]! - this.xz[k * 2]!) > 2.2 || Math.hypot(this.xz[i * 2]! - this.xz[k * 2]!, this.xz[i * 2 + 1]! - this.xz[k * 2 + 1]!) > 2.2) continue;
      if (Math.abs(Math.cos(this.yaws[i]! - this.yaws[k]!)) < 0.87 && !(this.wide[i] && this.wide[k]) && inJunction(this.xz[i * 2]!, this.xz[i * 2 + 1]!)) clashes++;
    }
    return { atRed: this.atRed, givingWay: this.givingWay, lights, giveWay, clashes };
  }
  /** How many streets pass within r m of (x, z) (for the checks: that the map's streets round a place have come). */
  streetsNear(x: number, z: number, r = 30): number {
    let n = 0;
    for (const { st } of this.byId.values()) {
      if (x < st.minX - r || x > st.maxX + r || z < st.minZ - r || z > st.maxZ + r) continue;
      for (let i = 1; i < st.cum.length; i++) { const ax = st.pts[i * 2 - 2]!, az = st.pts[i * 2 - 1]!, ex = st.pts[i * 2]! - ax, ez = st.pts[i * 2 + 1]! - az, L2 = ex * ex + ez * ez || 1, u = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / L2)); if (Math.hypot(ax + ex * u - x, az + ez * u - z) < r) { n++; break; } }
    }
    return n;
  }
  /** How many drawn now stand where the passenger's train is (inside its width and a car's), for the checks. */
  clashes(): number {
    let n = 0; const lim = TRAIN_HALF + CAR_HALF - 0.4;
    for (let i = 0; i < this.mesh.count; i++) {
      const x = this.xz[i * 2]!, z = this.xz[i * 2 + 1]!;
      for (let p = 1; p < this.trN; p++) {
        const ax = this.tr[p * 2 - 2]!, az = this.tr[p * 2 - 1]!, ex = this.tr[p * 2]! - ax, ez = this.tr[p * 2 + 1]! - az, L2 = ex * ex + ez * ez || 1;
        const u = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / L2));
        if (Math.hypot(ax + ex * u - x, az + ez * u - z) < lim) { n++; break; }
      }
    }
    return n;
  }
}

/** Points along the passenger's train; its half width and a car's, m. */
/** A lane's middle off the road's: a quarter of its width, but on a narrow street (8 m and under) nearer the middle,
 *  clear of the cars parked at the kerb. */
const laneOf = (w: number) => (w <= 9 ? Math.min(w * 0.25, w / 2 - 2.6) : w * 0.25);
/** Floats a parking place; the most parked cars drawn (High, Low); how far round the camera (m, along each axis); how
 *  far the camera moves before they're placed again. */
/** m a car park's bay and a kerb's place keep clear of the railway's tracks, and the side of the squares the tracks are
 *  kept in for that. */
const BAY_CLEAR = 4, KERB_CLEAR = 8, RAIL_CELL = 40;
const PARK = 5, PARK_MAX = 500, PARK_MAX_LOW = 160, PARK_REACH = 320, PARK_REACH_LOW = 170, PARK_MOVE = 20;
/** The share of a car park's places taken by the hour, and of the kerbs'. */
function parkFill(h: number): number { return h < 6 ? 0.15 : h < 8 ? 0.15 + (h - 6) * 0.3 : h < 18 ? 0.8 : h < 22 ? 0.8 - (h - 18) * 0.15 : 0.2; }
function kerbFill(h: number): number { return h < 7 ? 0.7 : h < 9 ? 0.7 - (h - 7) * 0.12 : h < 17 ? 0.45 : h < 20 ? 0.45 + (h - 17) * 0.08 : 0.7; }
/** s between the vehicles of a crossing's queue pulling up, and moving off. */
const QUEUE_IN = 2.5, QUEUE_OUT = 1.6;
/** How fast a vehicle gathers speed moving off, m/s². */
const ACCEL = 2;
const TRAIN_PTS = 17, TRAIN_HALF = 1.35, CAR_HALF = 0.9;
/** How near a lane's middle may come to the train's (its half width, a car's, and a little), m. */
const REACH_T = TRAIN_HALF + CAR_HALF + 0.4;
/** A van and a bus as the car's shape scaled: longer, wider, taller. */
const SCALE = { car: new THREE.Vector3(1, 1, 1), van: new THREE.Vector3(1.23, 1.45, 1.1), bus: new THREE.Vector3(2.7, 2.05, 1.38) };
