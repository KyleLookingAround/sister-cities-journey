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
//   - at a level crossing whose barriers are down (src/render/junctions.ts) the traffic coming to it queues back from
//     its stop line, 6.5 m a vehicle, and goes on when they lift
//   - where the passenger's train shares the street (a tram running along it, or a train over a crossing), the
//     vehicles in a lane it fills (within half its width and a car's of the lane's middle) wait behind it, queued 6.5 m
//     a vehicle back from its end, and those coming the other way in a lane clear of it pass
// One instanced mesh (one draw call): the car's shape, a van and a bus it scaled, the body in the vehicle's colour and
// the glass dark; matrices written in place, nothing made in the frame loop, hidden when none is near.
import * as THREE from 'three';
import type { WorldSquare } from './world/tiles.ts';
import { eachCrossing, crossingsVersion, type CrossingKit } from './junctions.ts';
import { mapColor } from './palette.ts';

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

interface Street { id: number; pts: Float32Array; cum: Float32Array; L: number; w: number; per: number; speed: number; minX: number; maxX: number; minZ: number; maxZ: number; stops: { s: number; kit: CrossingKit; i: number }[]; stopsV: number }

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
  private queue = new Float32Array(64); private gap = new Float32Array(64); private order = new Int16Array(64);
  /** The passenger's train: points along it (x, z) from end to end, how many (0 when none), and their box. */
  private tr = new Float32Array(TRAIN_PTS * 2); private trN = 0; private trBox = [0, 0, 0, 0];
  private trAt = { x: 0, z: 0, dx: 0, dz: 0 };

  /** `left` where the country drives on the left; `low` the Low setting (a third of the traffic). */
  constructor(private ground: { heightAt(x: number, z: number): number }, opts: { left: boolean; low: boolean }) {
    this.group.name = 'road-traffic';
    this.side = opts.left ? -1 : 1; this.thin = opts.low ? 0.33 : 1;
    this.colours = PALETTE.map((t, k) => mapColor(t, FALLBACK[k]!));
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const make = (geo: THREE.BufferGeometry, n: number, name: string) => {
      const im = new THREE.InstancedMesh(geo, mat, n); im.name = name; im.count = 0; im.frustumCulled = false; im.visible = false;
      im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3); this.group.add(im); return im;
    };
    // (one mesh, so one draw call: a van and a bus are the car's shape drawn longer, wider and taller)
    this.mesh = make(vehicle(4.3, 1.8, 0.25, 0.95, [-0.05, 0.55], 1.45), MAX.car + MAX.van + MAX.bus, 'road-vehicles');
  }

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
      list.push({ id, pts: c.pts, cum, L, w: c.w, per: k[1], speed: k[2], minX, maxX, minZ, maxZ, stops: [], stopsV: -1 });
    }
    this.streets.set(key, list);
  }
  drop(key: string): void { this.streets.delete(key); }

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
  private trainOn(st: Street, sg: number): boolean {
    const b = this.trBox; if (!this.trN || b[0]! > st.maxX + 10 || b[1]! < st.minX - 10 || b[2]! > st.maxZ + 10 || b[3]! < st.minZ - 10) return false;
    const lane = st.w * 0.25 * this.side * sg; let lo = Infinity, hi = -Infinity;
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
  private hold(n: number, line: number, sg: number, back: number, lead: number): void {
    let m = 0;
    for (let k = 0; k < n; k++) { const g = (line - this.queue[k]!) * sg; if (g > -back && g < 150) { this.gap[m] = g; this.order[m] = k; m++; } }
    for (let a = 1; a < m; a++) { const g = this.gap[a]!, o = this.order[a]!; let b = a - 1; while (b >= 0 && this.gap[b]! > g) { this.gap[b + 1] = this.gap[b]!; this.order[b + 1] = this.order[b]!; b--; } this.gap[b + 1] = g; this.order[b + 1] = o; }
    for (let r = 0; r < m; r++) this.queue[this.order[r]!] = line - sg * (lead + r * 6.5);
  }

  /** Where the vehicle is at chainage s along a street, on its side (sg: +1 the way the street runs, -1 back), into v;
   *  its heading's yaw returned. */
  private at(st: Street, s: number, sg: number): number {
    const n = st.cum.length; let lo = 0, hi = n - 1; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (st.cum[mid]! <= s) lo = mid; else hi = mid; }
    const a = st.cum[lo]!, b = st.cum[hi]!, t = b > a ? (s - a) / (b - a) : 0;
    const ax = st.pts[lo * 2]!, az = st.pts[lo * 2 + 1]!, bx = st.pts[hi * 2]!, bz = st.pts[hi * 2 + 1]!, dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz) || 1;
    // the lane: a quarter of the road's width off its middle, to the side the country drives on
    const off = st.w * 0.25 * this.side * sg, nx = -dz / l, nz = dx / l, x = ax + dx * t + nx * off, z = az + dz * t + nz * off;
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
      if (best < Math.max(6, st.w)) st.stops.push({ s: bs, kit, i: ci });
    });
  }

  /** Each frame: the vehicles round the camera at `t` (seconds of the day) and the hour's busyness. */
  update(camX: number, camZ: number, t: number): void {
    const busy = busyAt(t / 3600) * this.thin, count = this.count; count.car = 0; count.van = 0; count.bus = 0; this.total = 0;
    for (const list of this.streets.values()) for (const st of list) {
      if (camX < st.minX - REACH || camX > st.maxX + REACH || camZ < st.minZ - REACH || camZ > st.maxZ + REACH) continue;
      const n = Math.min(this.queue.length, Math.floor(st.L / 1000 * st.per * busy + hash(st.id, 7))); if (n <= 0) continue;
      this.stopsOf(st);
      for (let way = 0; way < 2; way++) {
        const sg = way ? -1 : 1, key = st.id * 2 + way;
        // where each would be on its own: its phase along the street and its speed
        for (let k = 0; k < n; k++) {
          const sp = st.speed * (0.84 + hash(key, k * 3 + 1) * 0.32), s = ((hash(key, k * 3) * st.L + sp * t) % st.L + st.L) % st.L;
          this.queue[k] = sg > 0 ? s : st.L - s;
        }
        // held back from each crossing whose barriers are down: those coming to it within 150 m, nearest first, queued
        // back from its stop line 6.5 m a vehicle
        for (const stop of st.stops) if (stop.kit.isDown(stop.i)) this.hold(n, stop.s, sg, 3, 8);
        // and behind the passenger's train where it fills the lane: its near end the stop line, those under it moved
        // back behind it
        if (this.trainOn(st, sg)) { const near = sg > 0 ? this.span[0]! : this.span[1]!; this.hold(n, near, sg, this.span[1]! - this.span[0]! + 3, 3.5); }
        for (let k = 0; k < n; k++) {
          // (one queued back past the street's end is on the street before it: not drawn)
          const qs = this.queue[k]!; if (qs < 0 || qs > st.L) continue;
          const yaw = this.at(st, qs, sg);
          if (Math.abs(this.v.x - camX) > REACH || Math.abs(this.v.z - camZ) > REACH) continue;
          const r = hash(st.id + 999, k * 5 + way), kind: keyof typeof MAX = st.w >= 12 && r < 0.05 ? 'bus' : r < 0.2 ? 'van' : 'car';
          if (count[kind] >= MAX[kind]) continue;
          count[kind]++; const im = this.mesh, i = this.total++; this.xz[i * 2] = this.v.x; this.xz[i * 2 + 1] = this.v.z;
          this.q.setFromAxisAngle(this.up, yaw); this.m.compose(this.v, this.q, SCALE[kind]); im.setMatrixAt(i, this.m);
          im.setColorAt(i, kind === 'bus' ? this.colours[3]! : this.colours[Math.floor(hash(st.id + 31, k * 7 + way) * this.colours.length)]!);
        }
      }
    }
    const im = this.mesh; im.count = this.total; im.visible = this.total > 0; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
  }
  private count = { car: 0, van: 0, bus: 0 }; private total = 0;
  private xz = new Float32Array((MAX.car + MAX.van + MAX.bus) * 2);
  /** How many are drawn now (for the checks). */
  get drawn(): number { return this.mesh.count; }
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
const TRAIN_PTS = 17, TRAIN_HALF = 1.35, CAR_HALF = 0.9;
/** How near a lane's middle may come to the train's (its half width, a car's, and a little), m. */
const REACH_T = TRAIN_HALF + CAR_HALF + 0.4;
/** A van and a bus as the car's shape scaled: longer, wider, taller. */
const SCALE = { car: new THREE.Vector3(1, 1, 1), van: new THREE.Vector3(1.23, 1.45, 1.1), bus: new THREE.Vector3(2.7, 2.05, 1.38) };
