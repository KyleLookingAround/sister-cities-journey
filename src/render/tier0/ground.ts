// The ground round skeleton lines (tier 0, docs/DESIGN.md), made at runtime in the formats the built lines' tiles
// use (src/render/terrain.ts reads them the same), from the coarse heights fetched (src/render/tier0/dem.ts) or, with
// none, flat by rule. The same rules as tools/line/terrain.mjs for a coarse model:
// - The rail level along each rail leg: the ground's lower envelope (the 20th percentile over 300 m), straight through
//   its tunnels and across its viaducts, smoothed over 300 m; a leg on a track another leg already levelled (within
//   20 m, the line the other way, or a built line's rail on a journey from tiled lines onto skeleton ones) takes that level. With no heights, the leg's own profile if it has one, else level.
// - The formation: within 12 m of a track the rail level less 0.6 m, eased back to the ground by 30 m: the cuttings
//   and embankments a coarse model can't see; none in a tunnel (the hill stays over it, never less than the bore and some cover, eased
//   from the cutting over its first MOUTH_BLEND m so its mouth meets it without a step), only cut on a viaduct or over
//   an underbridge (the road under it keeps its level); under a viaduct, cut to its height over what it crosses (the
//   map's, else the shared rule's, viaductDrop in src/world/build/rules.ts), so its arches stand clear.
// - Flat by rule: the rail level less 0.6 m, rising and falling a few metres by a smooth noise beyond 40 m of the line.
// The base (far tiles every 128 m within FAR_REACH, blocks every 32 m within NEAR_REACH) is made once; the fine tiles
// (every 2 m within the fine band) as the train nears them (fineTile).
import { ROAD } from '../../sim/stops.ts';
import { LOW_FLOOR, SUSPENDED_RISE, lowFloor } from '../../sim/units.ts';
import type { TerrainData } from '../terrain.ts';
import { toLatLon, toXZ } from '../../sim/geo.ts';
import type { RailLegDef, RouteDef } from '../../sim/types.ts';
import type { Dem } from './dem.ts';
import { viaductDrop } from '../../world/build/rules.ts';

const STEP = 10, OUT = 10;                 // m between the rail's samples, and between those kept
const UNDER = 5.5;                       // m under the rail: the ground under an underbridge's deck (a road's headroom)
const FAR_REACH = 6000, NEAR_REACH = 1600, SQUARE_REACH = 1500; // m from the line: far tiles, blocks, world squares
const CELL = 32, TILE = 128, FAR_CELL = 128, BLOCK = 32, FINE_CELL = 2, FINE_BAND = 100;
const FAR = CELL * TILE, NEAR = CELL * BLOCK, FINE = FINE_CELL * TILE;
const FLAT = 40;                           // m above the datum: the rail with no heights and no profile
const SLOPE = Math.tan(40 * Math.PI / 180);   // the formation's cut and fill faces at most this steep (40 degrees)
const COVER = 9;                           // m over a tunnel's rail: its bore (6 m high, src/render/tunnels.ts) and some ground
/** m into a tunnel over which the ground eases from the cutting before its mouth to the hill over its bore (before,
 *  the two met in a step as high as the cover beside the mouth: La Fornace's dark slabs, 18 December). */
const MOUTH_BLEND = 24;
const BORE = 80;                    // m: a tunnel this long has a bore (src/render/tunnels.ts's BORE_MIN)

// ---- the tiles' text encoding (decodeGrid in src/render/terrain.ts) ----
const ALPHA: string[] = []; for (let k = 35; k <= 125; k++) if (k !== 92) ALPHA.push(String.fromCharCode(k));
/** A w by h grid of heights in decimetres, as text. */
export function encodeGrid(v: Int32Array, w: number, h: number): string {
  const out: string[] = [];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = v[j * w + i]!, L = i > 0 ? v[j * w + i - 1]! : null, U = j > 0 ? v[(j - 1) * w + i]! : null, UL = i > 0 && j > 0 ? v[(j - 1) * w + i - 1]! : null;
    const pred = L !== null && U !== null && UL !== null ? L + U - UL : L !== null ? L : U !== null ? U : 0, r = x - pred;
    if (r >= -44 && r <= 44) out.push(ALPHA[r + 44]!); else { const q = r + 131072; out.push(ALPHA[89]! + ALPHA[(q >> 12) & 63]! + ALPHA[(q >> 6) & 63]! + ALPHA[q & 63]!); }
  }
  return out.join('');
}

/** A smooth noise in [-1, 1] (cosmetic: the flat ground's lie, the same at a point every time). */
function noise(x: number, z: number): number {
  const h = (a: number, b: number) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
  const i = Math.floor(x), j = Math.floor(z), u = x - i, w = z - j, su = u * u * (3 - 2 * u), sw = w * w * (3 - 2 * w);
  return ((h(i, j) * (1 - su) + h(i + 1, j) * su) * (1 - sw) + (h(i, j + 1) * (1 - su) + h(i + 1, j + 1) * su) * sw) * 2 - 1;
}

/** One leg's rail, levelled: its points every STEP m, their levels, and what each is in (1 a tunnel, 2 a viaduct); on
 *  a viaduct, how far it stands over what it crosses (`drop`, m; NaN where nothing says: viaductDrop). */
interface Rail { xs: Float64Array; zs: Float64Array; ys: Float64Array; inside: Uint8Array; drop?: Float32Array; into?: Float32Array }

/** The rails' nearest point to anywhere, quickly: a 50 m grid of segments within 40 m of each cell. */
class RailIndex {
  private cells = new Map<number, number[]>();   // per cell: rail index * 1e6 + segment
  constructor(readonly rails: Rail[]) { rails.forEach((r, ri) => this.add(r, ri)); }
  private add(r: Rail, ri: number): void {
    const C = 50;
    for (let k = 0; k + 1 < r.xs.length; k++) {
      const ax = r.xs[k]!, az = r.zs[k]!, bx = r.xs[k + 1]!, bz = r.zs[k + 1]!;
      for (let i = Math.floor((Math.min(ax, bx) - 40) / C); i <= Math.floor((Math.max(ax, bx) + 40) / C); i++)
        for (let j = Math.floor((Math.min(az, bz) - 40) / C); j <= Math.floor((Math.max(az, bz) + 40) / C); j++) {
          const key = (i + 40000) * 80000 + (j + 40000); let l = this.cells.get(key); if (!l) { l = []; this.cells.set(key, l); } l.push(ri * 1e6 + k);
        }
    }
  }
  /** The nearest rail point within 40 m: distance, level and what it's in; d Infinity beyond. */
  near(x: number, z: number, out: { d: number; y: number; inside: number; drop?: number; into?: number; od?: number; oy?: number }): typeof out {
    out.d = Infinity; out.y = 0; out.inside = 0; out.drop = NaN; out.into = Infinity; out.od = Infinity; out.oy = 0;
    const l = this.cells.get((Math.floor(x / 50) + 40000) * 80000 + (Math.floor(z / 50) + 40000)); if (!l) return out;
    for (const id of l) {
      const r = this.rails[Math.floor(id / 1e6)]!, k = id % 1e6, ax = r.xs[k]!, az = r.zs[k]!, ex = r.xs[k + 1]! - ax, ez = r.zs[k + 1]! - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1e-9))), d = Math.hypot(ax + ex * t - x, az + ez * t - z);
      if (d < out.d) { out.d = d; out.y = r.ys[k]! + (r.ys[k + 1]! - r.ys[k]!) * t; out.inside = t < 0.5 ? r.inside[k]! : r.inside[k + 1]!; out.drop = r.drop ? r.drop[t < 0.5 ? k : k + 1]! : NaN; out.into = r.into ? r.into[k]! + (r.into[k + 1]! - r.into[k]!) * t : Infinity; }
      // (and the nearest out in the open, a plain railway's: another track's cutting beside a tunnel)
      // beside it, not beyond the end of its open run (its own mouth: the hill over its own bore stays)
      if (d < out.od! && r.inside[k] === 0 && r.inside[k + 1] === 0 && (t < 1 || (r.inside[k + 2] ?? 0) === 0) && (t > 0 || (r.inside[k - 1] ?? 0) === 0)) { out.od = d; out.oy = r.ys[k]! + (r.ys[k + 1]! - r.ys[k]!) * t; }
    }
    return out;
  }
}

/** The ground made for a tier-0 route: its base (for Heights), the fine tiles there are and how to make each, and the
 *  rail level and the formation's ground at any point (for the scenery). */
export interface Tier0Ground {
  data: TerrainData;
  fineKeys: string[];
  fineTile(key: string): string;
  /** The world's kilometre squares within SQUARE_REACH of the line, "i_j". */
  squares: string[];
  /** The ground at a point with the formation carved and filled, m above the datum. */
  groundAt(x: number, z: number): number;
  /** How far a point is from the nearest track, m (Infinity beyond 40 m). */
  trackDistance(x: number, z: number): number;
  /** Whether the nearest track is a bus's road or a ferry's course (no railway's trees beside it). */
  besideRoad(x: number, z: number): boolean;
  /** Whether a point is by the line where it crosses an underbridge (a road there passes under it, not over it). */
  underBridge(x: number, z: number): boolean;
  source: 'dem' | 'flat';
}

/** Make the ground for a route (Tier0Ground above), from the heights fetched or flat by rule. */
/** opts: the legs (else the route's), the built or already-made rails beside (their level wins within 20 m), whether
 *  to make the base's grids (grids: false for the keys and the track's distance only), the grids already made
 *  elsewhere (has: skipped), and the stretch of each leg's own chainage whose rail is kept (core, m from `from`, the
 *  leg's first point's chainage on its whole line). */
export function tier0Ground(route: RouteDef, dem: Dem | null, opts: { legs?: RailLegDef[]; prior?: TerrainData['rail']; grids?: boolean; has?: (far: boolean, key: string) => boolean; core?: { from: number; a: number; b: number } } = {}): Tier0Ground {
  const o = route.origin, legs = (opts.legs ?? route.legs).filter((l): l is RailLegDef => l.kind === 'rail' && l.track.length > 1);
  // the built rails beside (a journey from tiled lines onto skeleton ones): where a skeleton leg runs on or beside one,
  // it takes its level, so the two meet
  const prior: Rail[] = (opts.prior ?? []).map(r => {
    const n = r.xyz.length / 3, xs = new Float64Array(n), zs = new Float64Array(n), ys = new Float64Array(n);
    for (let k = 0; k < n; k++) { xs[k] = r.xyz[k * 3]! / 10; zs[k] = r.xyz[k * 3 + 1]! / 10; ys[k] = r.xyz[k * 3 + 2]! / 100; }
    return { xs, zs, ys, inside: new Uint8Array(n) };
  });
  const raw = (x: number, z: number): number => { if (!dem) return NaN; const p = toLatLon(x, z, o), h = dem.at(p.lat, p.lon); return h === h ? Math.max(-10, h) : NaN; };
  // ---- the rails ----
  const rails: Rail[] = [], probe = { d: 0, y: 0, inside: 0 };
  for (const leg of legs) {
    const pts = leg.track.map(([la, lo]) => toXZ(la, lo, o)), cum = [0];
    for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1]! + Math.hypot(pts[k]!.x - pts[k - 1]!.x, pts[k]!.z - pts[k - 1]!.z));
    const len = cum[cum.length - 1]!, n = Math.floor(len / STEP) + 1, xs = new Float64Array(n), zs = new Float64Array(n);
    for (let k = 0, seg = 0; k < n; k++) {
      const s = k * STEP; while (seg < pts.length - 2 && cum[seg + 1]! < s) seg++;
      const a = pts[seg]!, b = pts[seg + 1]!, t = (s - cum[seg]!) / (cum[seg + 1]! - cum[seg]! || 1);
      xs[k] = a.x + (b.x - a.x) * t; zs[k] = a.z + (b.z - a.z) * t;
    }
    const under = Float64Array.from({ length: n }, (_, k) => raw(xs[k]!, zs[k]!));
    // the valleys under the viaducts are left out of the envelope (the line stays up at its ends' level over them)
    const over = new Uint8Array(n);
    for (const f of leg.features) if ((f.kind === 'viaduct' || f.kind === 'bridge') && f.to > f.from) for (let k = Math.max(0, Math.floor((f.from - 10) / STEP)); k <= Math.min(n - 1, Math.ceil((f.to + 10) / STEP)); k++) over[k] = 1;
    let ys: Float64Array;
    if (under.some(v => v === v)) {
      for (let k = 0; k < n; k++) if (under[k] !== under[k]) under[k] = k ? under[k - 1]! : under.find(v => v === v)!;
      const kept = Float64Array.from(under, (v, k) => (over[k] ? NaN : v));
      ys = filter(kept, 30, w => { const q = w.filter(v => v === v).sort((a, b) => a - b); return q.length ? q[Math.floor(q.length * 0.2)]! : NaN; });
      for (let k = 0; k < n; k++) if (ys[k] !== ys[k]) ys[k] = under[k]!;
    } else if (leg.profile?.length) {
      const pr = leg.profile;
      ys = Float64Array.from({ length: n }, (_, k) => { const s = k * STEP; let i = 0; while (i < pr.length - 2 && pr[i + 1]![0] < s) i++; const [s0, y0] = pr[i]!, [s1, y1] = pr[Math.min(pr.length - 1, i + 1)]!; return s1 > s0 ? y0 + (y1 - y0) * Math.max(0, Math.min(1, (s - s0) / (s1 - s0))) : y0; });
    } else ys = new Float64Array(n).fill(FLAT);
    const inside = new Uint8Array(n), drop = new Float32Array(n).fill(NaN), into = new Float32Array(n).fill(Infinity);
    for (const f of leg.features) {
      if ((f.kind !== 'tunnel' && f.kind !== 'viaduct') || f.to <= f.from) continue;
      const k0 = Math.max(0, Math.floor((f.from - 10) / STEP)), k1 = Math.min(n - 1, Math.ceil((f.to + 10) / STEP));
      const ya = ys[Math.max(0, k0 - 2)]!, yb = ys[Math.min(n - 1, k1 + 2)]!;
      // a viaduct straight across at the higher of its ends' levels, a tunnel straight through between its portals'
      const hi = Math.max(ya, yb);
      for (let k = k0; k <= k1; k++) ys[k] = f.kind === 'viaduct' ? hi : ya + (yb - ya) * (k - k0) / (k1 - k0 || 1);
      if (f.kind === 'tunnel' && f.to - f.from < BORE) continue;
      const pad = f.kind === 'tunnel' ? 6 : 0;
      // (a viaduct's height over what it crosses: the map's where it gives one, else by the shared rule, viaductDrop: tier 0's
      // ground is always a coarse model, which fills the valley under it; the Spean Viaduct's arches stood buried, 17 December)
      const h = f.kind !== 'viaduct' ? NaN : typeof f.detail?.height === 'number' ? f.detail.height
        : viaductDrop(f.to - f.from, { coarse: true, mode: leg.mode, river: leg.features.some(w => w.kind === 'river' && w.from >= f.from - 10 && w.from <= f.to + 10), crosses: f.detail?.crosses, name: f.name });
      for (let k = Math.max(0, Math.ceil((f.from + pad) / STEP)); k <= Math.min(n - 1, Math.floor((f.to - pad) / STEP)); k++) { inside[k] = f.kind === 'tunnel' ? 1 : 2; if (h === h) drop[k] = h; if (f.kind === 'tunnel') into[k] = Math.max(0, Math.min(k * STEP - f.from - pad, f.to - pad - k * STEP)); }
    }
    // an underbridge (a road, a stream under the line; marked 6): the ground under it only cut, never filled, and cut
    // to UNDER m below the rail, so a road under the deck has the headroom a coarse model's smoothed ground hides, and
    // the bank stops at the abutments either side (the deck: src/render/landmarks.ts)
    for (const f of leg.features) {
      if (f.kind !== 'bridge' || f.to <= f.from) continue;
      for (let k = Math.max(0, Math.floor((f.from - 2) / STEP)); k <= Math.min(n - 1, Math.ceil((f.to + 2) / STEP)); k++) if (!inside[k]) inside[k] = 6;
    }
    ys = filter(ys, 30, w => w.reduce((s, q) => s + q, 0) / w.length);
    // on a track another leg already levelled (the line the other way): that level, so the two lie together
    if (rails.length || prior.length) {
      const before = new RailIndex([...prior, ...rails]);
      for (let k = 0; k < n; k++) { before.near(xs[k]!, zs[k]!, probe); if (probe.d < 20) ys[k] = probe.y; }
    }
    // a bus's road (src/sim/stops.ts, ROAD): its line's rail level is the road's less ROAD, and the ground beside it the
    // road's own (marked 3), not a railway's formation
    if (leg.mode === 'bus') for (let k = 0; k < n; k++) { ys[k] = ys[k]! - ROAD; inside[k] = 3; }
    // a low-floor tram's line, drawn LOW_FLOOR over its rail level (src/sim/units.ts): as the bus's, its rail level the
    // street's less LOW_FLOOR, so its rails lie in the street, and the ground beside it the street's (marked 5)
    else if (leg.mode === 'tram' && lowFloor(leg.service)) for (let k = 0; k < n; k++) { ys[k] = ys[k]! - LOW_FLOOR; if (!inside[k]) inside[k] = 5; }
    // a ferry's course: level at the water's lowest along it, the ground (the river's bed and banks) left as it is (4)
    // a suspension railway: SUSPENDED_RISE over the ground, which is left as it is under it (4)
    if (leg.mode === 'suspended') for (let k = 0; k < n; k++) { ys[k] = ys[k]! + SUSPENDED_RISE; inside[k] = 4; }
    if (leg.mode === 'ferry') { let lo = Infinity; for (let k = 0; k < n; k++) lo = Math.min(lo, under[k] === under[k] ? under[k]! : Infinity); if (!Number.isFinite(lo)) lo = ys[0]!; for (let k = 0; k < n; k++) { ys[k] = lo; inside[k] = 4; } }
    rails.push({ xs, zs, ys, inside, drop, into });
  }
  const index = new RailIndex(rails);
  const core = opts.core;
  const railData: TerrainData['rail'] = rails.map((r, i) => {
    const xyz: number[] = [], every = OUT / STEP;
    for (let k = 0; k < r.xs.length; k += every) {
      if (core) { const s = core.from + k * STEP; if (s < core.a - OUT || s > core.b + OUT) continue; }
      xyz.push(Math.round(r.xs[k]! * 10), Math.round(r.zs[k]! * 10), Math.round(r.ys[k]! * 100));
    }
    return { leg: legs[i]!.id, step: OUT, xyz };
  });
  // the level anywhere, for the flat ground: the nearest rail's, however far (a coarse lookup beyond 40 m)
  const coarse: [number, number, number][] = []; for (const r of rails) for (let k = 0; k < r.xs.length; k += 25) coarse.push([r.xs[k]!, r.zs[k]!, r.ys[k]!]);
  const levelFar = (x: number, z: number): number => { let best = Infinity, y = FLAT; for (const [a, b, c] of coarse) { const d = (a - x) ** 2 + (b - z) ** 2; if (d < best) { best = d; y = c; } } return y; };
  const flat = !dem;
  // ---- the ground with the formation ----
  const near = { d: 0, y: 0, inside: 0, drop: NaN, into: Infinity, od: Infinity, oy: 0 }, wet = { level: NaN, d: 0 };
  // (whether the last point groundAt read is inside the map's water with a level of its own, the sea, a lagoon, a lake:
  // the grids mark it, and the ground is drawn the water's colour there)
  let wetAt = false;
  const groundAt = (x: number, z: number): number => {
    index.near(x, z, near); wetAt = false;
    // (the point's latitude and longitude once, for the heights and the water both)
    const p = dem ? toLatLon(x, z, o) : null, h0 = p ? dem!.at(p.lat, p.lon) : NaN;
    let g = h0 === h0 ? Math.max(-10, h0) : NaN;
    // the map's water (src/render/tier0/dem.ts): level at its level under it, and the bank no steeper than 1 in 3 up from it
    // (out to 120 m, where the coarse model's shore is a smear)
    // (a coarse model smears a shore into a slope, so the water's colour stood on a cliff)
    if (dem?.water && g === g) {
      dem.water(p!.lat, p!.lon, wet);
      if (wet.level === wet.level) { g = wet.d === 0 ? wet.level - 0.3 : Math.min(g, wet.level - 0.3 + wet.d * 0.35); wetAt = wet.d === 0; }
    }
    if (g !== g) {
      // flat by rule: the rail's level, a few metres up and down by a smooth noise well away from the line
      const base = near.d < 40 ? near.y : levelFar(x, z), away = Math.max(0, Math.min(1, ((near.d < 40 ? near.d : 200) - 40) / 260));
      g = base - 0.6 + (noise(x / 420, z / 420) * 4 + noise(x / 130 + 9, z / 130) * 1.2) * away;
    }
    // over a tunnel the hill stays, and is never lower than its bore and some cover (where the heights are given up,
    // flat by rule, or a coarse model has smoothed a ridge away, the bore stood proud of the ground as a wall), eased out
    // from 16 m off the line to 40 m (wide enough for the 32 m blocks to carry it)
    if (near.inside === 1 && near.d < 40) {
      const t = Math.max(0, Math.min(1, (near.d - 16) / 24)), hill = Math.max(g, near.y + COVER * (1 - t * t * (3 - 2 * t)));
      // (near its mouth, eased from the cutting before it: MOUTH_BLEND)
      let y = hill;
      if (near.into < MOUTH_BLEND) { const u = near.into / MOUTH_BLEND, w = u * u * (3 - 2 * u); y = formed(g, near.y - 0.6, near.d, false) * (1 - w) + hill * w; }
      // another track out in the open beside it keeps its cutting: the cover over this one's bore never stands in it
      // (where two tracks part at a mouth, La Fornace's, the hill over one stood as dark slabs beside the other's cutting)
      return near.od < 30 + 40 ? Math.min(y, formed(g, near.oy - 0.6, near.od, true)) : y;
    }
    if (near.d > 30 + 40 || near.inside === 1 || near.inside === 4) return g;
    const f = near.inside === 3 ? near.y + ROAD : near.inside === 5 ? near.y + LOW_FLOOR - 0.02 : near.inside === 6 ? near.y - UNDER : near.inside === 2 && near.drop === near.drop ? near.y - near.drop : near.y - 0.6;
    return formed(g, f, near.d, near.inside === 2 || near.inside === 6);
  };
  /** The ground g at d from the track with the formation at f: the cut's and the fill's faces no steeper than SLOPE
   *  (40 degrees) from the formation's edge: beyond the easing they run on until they meet the ground (a coarse model's
   *  hillside eased over 18 m stood up as a cliff); on a hillside too high for that within the 70 m reach, as steep as
   *  it takes to meet it there, so it never ends in a step. cutOnly: never filled (a viaduct, an underbridge). */
  const formed = (g: number, f: number, d: number, cutOnly: boolean): number => {
    const t = Math.max(0, Math.min(1, (d - 12) / 18)), e = t * t * (3 - 2 * t);
    const lim = Math.max(0, d - 12) * Math.max(SLOPE, Math.abs(g - f) / 58), h = Math.max(f - lim, Math.min(f + lim, f + (g - f) * e));
    if (d > 30 && Math.abs(g - f) <= lim) return g;
    return cutOnly ? Math.min(g, h) : h;
  };
  // a grid's samples, and where it's given a key and a record, its samples in the map's water as runs (TerrainData's
  // sea: alternately land and sea from land, base 36, joined by dots), so the lagoon at Venice, a loch or a bay away from
  // the world squares' own water is drawn water, not grass (17 December)
  const grid = (x0: number, z0: number, cell: number, n: number, sea?: { key: string; into: Record<string, string> }): string => {
    const v = new Int32Array(n * n), m = sea ? new Uint8Array(n * n) : null; let anyWet = false;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { v[j * n + i] = Math.round(groundAt(x0 + i * cell, z0 + j * cell) * 10); if (m && wetAt) { m[j * n + i] = 1; anyWet = true; } }
    if (m && anyWet && sea) sea.into[sea.key] = seaRunsOf(m);
    return encodeGrid(v, n, n);
  };
  // ---- which tiles: those within reach of any rail sample ----
  const within = (size: number, reach: number): [number, number][] => {
    const out = new Map<string, [number, number]>();
    for (const r of rails) for (let k = 0; k < r.xs.length; k += Math.max(1, Math.floor(size / 4 / STEP))) {
      const x = r.xs[k]!, z = r.zs[k]!;
      for (let i = Math.floor((x - reach) / size); i <= Math.floor((x + reach) / size); i++) for (let j = Math.floor((z - reach) / size); j <= Math.floor((z + reach) / size); j++) {
        const dx = Math.max(i * size - x, 0, x - (i + 1) * size), dz = Math.max(j * size - z, 0, z - (j + 1) * size);
        if (Math.hypot(dx, dz) <= reach) out.set(`${i}_${j}`, [i, j]);
      }
    }
    return [...out.values()];
  };
  const tiles: Record<string, string> = {}, nearT: Record<string, string> = {}, seaFar: Record<string, string> = {}, seaNear: Record<string, string> = {};
  if (opts.grids !== false) {
    for (const [i, j] of within(FAR, FAR_REACH)) if (!opts.has?.(true, `${i},${j}`)) tiles[`${i},${j}`] = grid(i * FAR, j * FAR, FAR_CELL, FAR / FAR_CELL + 1, { key: `${i},${j}`, into: seaFar });
    for (const [i, j] of within(NEAR, NEAR_REACH)) if (!opts.has?.(false, `${i},${j}`)) nearT[`${i},${j}`] = grid(i * NEAR, j * NEAR, CELL, BLOCK + 1, { key: `${i},${j}`, into: seaNear });
  }
  const anySea = Object.keys(seaFar).length + Object.keys(seaNear).length > 0;
  const fineKeys = within(FINE, FINE_BAND).map(([i, j]) => `${i}_${j}`);
  const data: TerrainData = { source: flat ? 'flat' : 'dem', route: route.id, cell: CELL, tile: TILE, farCell: FAR_CELL, block: BLOCK, fineCell: FINE_CELL, fineBand: FINE_BAND, fine: fineKeys, tiles, near: nearT, rail: railData, ...(anySea ? { sea: { far: seaFar, near: seaNear, note: "the map's water with a level of its own (the sea, a lagoon, a lake), from OpenFreeMap's water layer near the line (src/render/tier0/dem.ts)" } } : {}) };
  return {
    data, fineKeys, source: flat ? 'flat' : 'dem', groundAt, squares: within(1000, SQUARE_REACH).map(([i, j]) => `${i}_${j}`),
    fineTile: key => { const [i, j] = key.split('_').map(Number) as [number, number]; return grid(i * FINE, j * FINE, FINE_CELL, TILE + 1); },
    trackDistance: (x, z) => index.near(x, z, near).d,
    besideRoad: (x, z) => { index.near(x, z, near); return near.inside >= 3 && near.inside !== 6; },
    underBridge: (x, z) => { index.near(x, z, near); return near.inside === 6 && near.d < 30; },
  };
}

/** A running filter over a window of half-width `half`. */
function filter(src: Float64Array, half: number, f: (w: number[]) => number): Float64Array {
  return Float64Array.from(src, (_, k) => f(Array.from(src.subarray(Math.max(0, k - half), Math.min(src.length, k + half + 1)))));
}

/** A grid's samples in the water as runs, alternately land and sea starting with land, in base 36 joined by dots
 *  (src/render/terrain.ts seaRuns reads them back). */
export function seaRunsOf(m: Uint8Array): string {
  const out: string[] = []; let v = 0, n = 0;
  for (let k = 0; k < m.length; k++) { if (m[k] === v) { n++; continue; } out.push(n.toString(36)); v = m[k]!; n = 1; }
  out.push(n.toString(36));
  return out.join('.');
}
