// The lie of the land, from the Environment Agency's LIDAR (tools/lidar-to-terrain.mjs writes src/data/terrain/): real
// heights in metres above Ordnance Datum, in the route's frame, nothing moved or drawn relative to the rail.
// - The base (src/data/terrain/base.json, src/render/terrain-first.ts, fetched with the journey that needs it): every 128 m over the whole area for the horizon, every 32 m in 1 km
//   blocks within 1.6 km of the line, and the rail's level along the line (RailLine).
// - Fine tiles (src/data/terrain/fine/<i>_<j>.txt, every 2 m, 256 m square, those within 100 m of the line), fetched as
//   the train comes near (src/render/world.ts says which) and dropped once far behind.
// - The railway's formation is carved out of the surveyed ground (Formation): the LIDAR's ground under the track is the
//   ballast's top or the railhead's, so within FORM_IN of every track, and inside every platform, the ground is lowered to
//   FORM_DEPTH under the rail level, eased back to the survey by FORM_OUT, so the line's ballast, sleepers and platforms
//   show. Only ever lowered: a viaduct's valley stays where it is. The fine tiles are carved as they come in, and again
//   when tracks under them stream in after them; the blocks as they're drawn too (carvedBlock), for the tracks beyond
//   the fine tiles' band (a yard's sidings, a terminus's fan), each vertex the lowest cut within a third of a cell.
// - Drawn as one far mesh (with holes where the blocks are), a mesh per block, and a mesh per fine tile. Where fine tiles
//   are in, the block's vertices under them are sunk out of sight, so the fine ground shows with no seam: a vertex sinks
//   only once every fine tile touching it is in, so the block's ground never dips beside a tile that isn't.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mapColor } from './palette.ts';
import { weathered } from './materials.ts';
import { LAND_AT, LAND_TEX } from './landcover.ts';
import { SURFACE } from './scene.ts';
import { GROUND, groundDefaults } from './land.ts';
import { BORE_MIN } from './line/tunnels.ts';
import { toXZ } from '../sim/geo.ts';
import { Track } from '../sim/route.ts';
import { runIds, runOf } from '../sim/route.ts';
import { viaductDrop } from '../world/build/rules.ts';
import type { FeatureDef, RailLegDef, RouteDef } from '../sim/types.ts';

declare global { interface ImportMeta { glob: <T = string>(pattern: string, opts: { query?: string; import: string; eager?: boolean }) => Record<string, T> } }

// ---- the tiles' text encoding (encodeGrid in tools/lidar-to-terrain.mjs) ----
const ALPHA: number[] = []; for (let k = 35; k <= 125; k++) if (k !== 92) ALPHA.push(k);
const INDEX = new Int16Array(128).fill(-1); ALPHA.forEach((c, i) => { INDEX[c] = i; });
/** A w by h grid of heights in metres (NaN where there's none) from its text. */
export function decodeGrid(text: string, w: number, h: number): Float32Array {
  const v = new Float32Array(w * h).fill(NaN); let p = 0;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const ch = text.charCodeAt(p++);
    if (ch === 33) { const k = INDEX[text.charCodeAt(p++)]! + 1; i += k - 1; continue; }
    const at = j * w + i, L = i > 0 ? v[at - 1]! : NaN, U = j > 0 ? v[at - w]! : NaN, UL = i > 0 && j > 0 ? v[at - w - 1]! : NaN;
    const pred = L === L && U === U && UL === UL ? L + U - UL : L === L ? L : U === U ? U : 0;
    let r: number;
    if (INDEX[ch] === 89) { r = ((INDEX[text.charCodeAt(p)]! << 12) | (INDEX[text.charCodeAt(p + 1)]! << 6) | INDEX[text.charCodeAt(p + 2)]!) - 131072; p += 3; }
    else r = INDEX[ch]! - 44;
    v[at] = Math.round(pred + r);
  }
  for (let k = 0; k < v.length; k++) v[k] = v[k]! / 10;
  return v;
}

/** base.json's shape. */
export interface TerrainData {
  route: string; cell: number; tile: number; farCell: number; block: number; fineCell: number; fineBand: number;
  /** the fine tiles there are, "i_j" */
  fine: string[];
  tiles: Record<string, string>; near: Record<string, string>;
  /** the rail level along each leg: x, z (decimetres), level (centimetres) every `step` m */
  rail: { leg: string; step: number; xyz: number[] }[];
  /** where the heights are from: a coarse model ('copernicus', the skeleton lines' 'dem' and 'flat', 'mixed') or a
   *  survey (England's LIDAR 'ea', a German state's DGM1); absent for the first slice's (the LIDAR) */
  source?: string;
  /** the sea beyond the world squares (tools/line/junctions.mjs --sea): per far tile and block ("i,j") its samples at
   *  sea as runs, alternately land and sea from land, in base 36 joined by dots; drawn the water's colour */
  sea?: { far?: Record<string, string>; near?: Record<string, string>; level?: number; note?: string };
}
/** A grid's samples at sea (1) from its runs (TerrainData's sea). */
export function seaRuns(s: string, len: number): Uint8Array {
  const m = new Uint8Array(len); let k = 0, v = 0;
  for (const r of s.split('.')) { const n = parseInt(r, 36); if (v) m.fill(1, k, Math.min(len, k + n)); k += n; v ^= 1; }
  return m;
}

/** A square grid of samples: its corner, cell and samples a side. */
interface Grid { x0: number; z0: number; cell: number; n: number; v: Float32Array; sea?: Uint8Array }
/** A map of grids keyed "i,j" (or "i_j") that remembers the last one asked for: the sky's openness (skyOpen) asks the
 *  heights 24 times a vertex, mostly in the grid it asked last, and building the key each time was most of the cost.
 *  Any change forgets it. */
class GridMap extends Map<string, Grid> {
  private li = NaN; private lj = NaN; private lg: Grid | undefined;
  at(i: number, j: number, sep: string): Grid | undefined {
    if (i === this.li && j === this.lj) return this.lg;
    this.li = i; this.lj = j; return (this.lg = this.get(i + sep + j));
  }
  override set(k: string, g: Grid): this { this.li = NaN; return super.set(k, g); }
  override delete(k: string): boolean { this.li = NaN; return super.delete(k); }
  override clear(): void { this.li = NaN; super.clear(); }
}
/** Bilinear in whichever grid of a map (keyed by its index "i,j" or "i_j", `size` m a side) holds the point; NaN if none. */
function sample(map: GridMap, size: number, sep: string, x: number, z: number): number {
  const i = Math.floor(x / size), j = Math.floor(z / size), g = map.at(i, j, sep); if (!g) return NaN;
  const fx = Math.min(g.n - 1.0001, Math.max(0, (x - g.x0) / g.cell)), fz = Math.min(g.n - 1.0001, Math.max(0, (z - g.z0) / g.cell));
  const a = Math.floor(fx), b = Math.floor(fz), tx = fx - a, tz = fz - b, k = b * g.n + a, v = g.v;
  return (v[k]! * (1 - tx) + v[k + 1]! * tx) * (1 - tz) + (v[k + g.n]! * (1 - tx) + v[k + g.n + 1]! * tx) * tz;
}

/** The rail's real level along the line (tools/lidar-to-terrain.mjs): the level at the nearest point of the nearest leg,
 * however far off the point is. A grid of 200 m cells, each filled when first asked, lists the stretches of line that can
 * hold the nearest point to anywhere in it. */
export class RailLine {
  private xs: Float64Array; private zs: Float64Array; private ys: Float64Array;
  /** a segment's index k joins point k to k + 1; a leg's last point starts no segment (`last`) */
  private last: Uint8Array;
  private cells = new Map<number, Int32Array>();
  /** each cell's segments' distances from its centre, in the order its list holds them (nearest first) */
  private cellD = new Map<number, Float64Array>();
  /** each filled cell's nearest distance from its centre (to know which a stretch added can change) */
  private near = new Map<number, number>();
  /** (a cell's size sets how many segments a look goes through, about every one within its half diagonal of its middle,
   *  and how many cells' lists are made: 50 m cells over a 200 m grid took the least, 35% less than 200 over 1000, at
   *  Stockport's start at 4x CPU, the answers the same, 15 December) */
  private static CELL = 50;
  /** Each segment filed under the GRID m cells its box touches, so a cell's list looks only round it (list): every
   *  segment of the line was measured for every cell asked for, most of the rail level's time (14 December). */
  private grid = new Map<number, number[]>();
  private static GRID = 200;
  /** list's marks of the segments it has measured for a cell (a stamp a cell), and their distances. */
  private stamp = new Int32Array(0); private dist = new Float64Array(0); private stamped = 0;
  constructor(rail: TerrainData['rail']) {
    this.xs = new Float64Array(0); this.zs = new Float64Array(0); this.ys = new Float64Array(0); this.last = new Uint8Array(0);
    this.add(rail);
  }
  /** More of the rail (a stretch streamed in, docs/DESIGN.md, Loading): its legs joined to those in. */
  add(rail: TerrainData['rail']): void {
    const was = this.xs.length, n = was + rail.reduce((s, r) => s + r.xyz.length / 3, 0); if (n === was) return;
    const grow = <T extends Float64Array | Uint8Array>(a: T, b: T): T => { b.set(a); return b; };
    this.xs = grow(this.xs, new Float64Array(n)); this.zs = grow(this.zs, new Float64Array(n)); this.ys = grow(this.ys, new Float64Array(n)); this.last = grow(this.last, new Uint8Array(n));
    let k = was;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const r of rail) { if (!r.xyz.length) continue; for (let q = 0; q < r.xyz.length; q += 3, k++) { this.xs[k] = r.xyz[q]! / 10; this.zs[k] = r.xyz[q + 1]! / 10; this.ys[k] = r.xyz[q + 2]! / 100; x0 = Math.min(x0, this.xs[k]!); x1 = Math.max(x1, this.xs[k]!); z0 = Math.min(z0, this.zs[k]!); z1 = Math.max(z1, this.zs[k]!); } this.last[k - 1] = 1; }
    // only the cells the new stretch can be nearer to than what they hold
    const C = RailLine.CELL, half = C * Math.SQRT1_2;
    for (const [key, m] of this.near) {
      const i = Math.floor(key / 100000) - 50000, j = key % 100000 - 50000, cx = (i + 0.5) * C, cz = (j + 0.5) * C;
      if (Math.hypot(Math.max(x0 - cx, 0, cx - x1), Math.max(z0 - cz, 0, cz - z1)) <= m + 2 * half) { this.cells.delete(key); this.cellD.delete(key); this.near.delete(key); }
    }
    this.box = [x0, z0, x1, z1]; this.filledKeys = null;
    // (the new segments filed: from the last point in before, which only joins them if it didn't end a leg)
    const G = RailLine.GRID;
    for (let s = Math.max(0, was - 1); s < n - 1; s++) {
      if (this.last[s]) continue;
      const ax = this.xs[s]!, az = this.zs[s]!, bx = this.xs[s + 1]!, bz = this.zs[s + 1]!;
      for (let i = Math.floor(Math.min(ax, bx) / G); i <= Math.floor(Math.max(ax, bx) / G); i++) for (let j = Math.floor(Math.min(az, bz) / G); j <= Math.floor(Math.max(az, bz) / G); j++) {
        const g = (i + 50000) * 100000 + (j + 50000); let l = this.grid.get(g); if (!l) { l = []; this.grid.set(g, l); } l.push(s);
      }
    }
  }
  /** The GRID cells with segments filed in them (made again after a stretch is added). */
  private filledKeys: number[] | null = null;
  private filled(): number[] { return this.filledKeys ??= [...this.grid.keys()]; }
  /** The box (x0, z0, x1, z1) of the stretch added last. */
  box: [number, number, number, number] = [0, 0, 0, 0];
  private d2(k: number, x: number, z: number): number {
    const ax = this.xs[k]!, az = this.zs[k]!, ex = this.xs[k + 1]! - ax, ez = this.zs[k + 1]! - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1e-9)));
    T_OUT = t; return (ax + ex * t - x) ** 2 + (az + ez * t - z) ** 2;
  }
  private list(i: number, j: number): Int32Array {
    const key = (i + 50000) * 100000 + (j + 50000); let l = this.cells.get(key); if (l) return l;
    const C = RailLine.CELL, cx = (i + 0.5) * C, cz = (j + 0.5) * C, half = C * Math.SQRT1_2, n = this.xs.length;
    // the nearest segment to the cell's centre (m) and every segment within m + 2 half of it, in the line's order: looked
    // for ring by ring of GRID cells out from the centre's, till a ring's nearest edge is further than m + 2 half (none
    // beyond can count); every segment the whole line over, far from it (past RINGS: the rings cost more than the whole line there)
    let m = Infinity; const found: number[] = [];
    if (this.stamp.length < n) { this.stamp = new Int32Array(n); this.dist = new Float64Array(n); }
    const stamp = ++this.stamped, G = RailLine.GRID, gi = Math.floor(cx / G), gj = Math.floor(cz / G), RINGS = 8;
    let r = 0;
    for (; r <= RINGS; r++) {
      if (r > 0 && (r - 1) * G > m + 2 * half) break;
      for (let a = gi - r; a <= gi + r; a++) for (let b = gj - r; b <= gj + r; b++) {
        if (Math.max(Math.abs(a - gi), Math.abs(b - gj)) !== r) continue;
        const g = this.grid.get((a + 50000) * 100000 + (b + 50000)); if (!g) continue;
        for (const k of g) if (this.stamp[k] !== stamp) { this.stamp[k] = stamp; const dk = Math.sqrt(this.d2(k, cx, cz)); this.dist[k] = dk; found.push(k); if (dk < m) m = dk; }
      }
    }
    if (r > RINGS) {
      // far from the line (a ground tile's corner off the map, the sky's openness far out): every GRID cell with segments
      // in, nearest the centre first, till the next is further than m + 2 half; the same segments as the whole line
      // gone through, each filed under every cell its box touches (it was the whole line, for half the cells asked for
      // at Stockport's start)
      const st = ++this.stamped; m = Infinity; found.length = 0;
      const order = this.filled().map(g => { const a = Math.floor(g / 100000) - 50000, b = g % 100000 - 50000; return [Math.hypot(Math.max(a * G - cx, 0, cx - (a + 1) * G), Math.max(b * G - cz, 0, cz - (b + 1) * G)), g] as [number, number]; }).sort((p, q) => p[0] - q[0]);
      for (const [bd, g] of order) {
        if (bd > m + 2 * half) break;
        for (const k of this.grid.get(g)!) if (this.stamp[k] !== st) { this.stamp[k] = st; const dk = Math.sqrt(this.d2(k, cx, cz)); this.dist[k] = dk; found.push(k); if (dk < m) m = dk; }
      }
    }
    const out = found.filter(k => this.dist[k]! <= m + 2 * half);
    // (nearest the centre first, so a look can stop once none left can be nearer: level, distance)
    out.sort((p, q) => this.dist[p]! - this.dist[q]! || p - q);
    l = Int32Array.from(out); this.cells.set(key, l); this.cellD.set(key, Float64Array.from(out, k => this.dist[k]!)); this.near.set(key, m); return l;
  }
  /** A cell's list and its distances, for (x, z). */
  private at(x: number, z: number): [Int32Array, Float64Array] {
    const i = Math.floor(x / RailLine.CELL), j = Math.floor(z / RailLine.CELL), l = this.list(i, j);
    return [l, this.cellD.get((i + 50000) * 100000 + (j + 50000))!];
  }
  /** The rail level (m above Ordnance Datum) nearest (x, z): of the nearest segments the first in the line's order. The
   *  cell's segments are looked at nearest its centre first, and no further once one is too far from the centre to be
   *  nearer than the best (x, z is within the cell's half diagonal of its centre; a centimetre spare). With `reach`, NaN
   *  where no rail in yet is within that many metres: otherwise a stretch not streamed in yet answers with the level of
   *  whatever rail is in nearest, kilometres off (Box Tunnel's mouth read 32.26 m, the level by Bath, till its own came
   *  in at 45.7, 18 December). */
  level(x: number, z: number, reach = Infinity): number {
    if (this.xs.length < 2) return reach < Infinity ? NaN : this.ys[0] ?? 0;
    const [l, dc] = this.at(x, z), stop = RailLine.CELL * Math.SQRT1_2 + 0.01;
    let best = Infinity, bk = 0, bt = 0;
    for (let q = 0; q < l.length; q++) {
      if (dc[q]! - stop > Math.sqrt(best)) break;
      const k = l[q]!, d = this.d2(k, x, z); if (d < best || (d === best && k < bk)) { best = d; bk = k; bt = T_OUT; }
    }
    if (best > reach * reach) return NaN;
    return this.ys[bk]! + (this.ys[bk + 1]! - this.ys[bk]!) * bt;
  }
  /** How far (x, z) is from the line, m. */
  distance(x: number, z: number): number {
    const [l, dc] = this.at(x, z), stop = RailLine.CELL * Math.SQRT1_2 + 0.01;
    let best = Infinity;
    for (let q = 0; q < l.length; q++) { if (dc[q]! - stop > Math.sqrt(best)) break; best = Math.min(best, this.d2(l[q]!, x, z)); }
    return Math.sqrt(best);
  }
}
let T_OUT = 0;

/** m into a tunnel the formation is still cut, so its mouth stands in a cutting (src/render/tunnels.ts). */
const BORE_IN = 6;
const FORM_IN = 6, FORM_OUT = 11, FORM_DEPTH = 0.6, PLAT_OUT = 3, LINE_REACH = 25, FCELL = 16;
/** The water's shore: sampled every SHORE_STEP m, in SHORE_BIN cells; a point's level the lowest of it within
 *  SHORE_REACH m, raised SHORE_FALL for each metre away (19 December: by the Spean Viaduct the map's river was painted on a coarse model's terraces, its
 *  outline 10 to 15 m higher at one end of a square than the other, the water climbing the slope in steps). */
const SHORE_STEP = 10, SHORE_BIN = 60, SHORE_REACH = 240, SHORE_FALL = 0.02;
/** m below the water's level that a dip in the ground under it is filled to the level, and over which more that fill
 *  fades out (deeper dips are left: a gorge's floor under a river mapped wider than the model's gorge). */
const RAISE_FULL = 1, RAISE_FADE = 2;
const smooth = (t: number) => { const u = Math.max(0, Math.min(1, t)); return u * u * (3 - 2 * u); };
/** A level crossing's road (m): at the rail's level within CROSS_FLAT of its middle along the road, eased to the ground
 *  by CROSS_REACH, and over CROSS_EDGE beyond its sides; marked in the cells so any() sees it. */
const CROSS_FLAT = 7, CROSS_REACH = 22, CROSS_EDGE = 2.5, CROSS_MARK = -1e9;
/** m between the samples of a high bridge's track for its valley (Formation's gorges). */
const GORGE_STEP = 5;
/** A high bridge's valley walls rise on past the rail towards its rim, to GORGE_RIM times its height over the rail at
 *  the edge (20 December: capped at the rail's level, the bowl cut the slopes above the line down to a shelf at track
 *  height ending in a sheer wall, and a slot up the hill at the Landwasser's Schmitten abutment). */
const GORGE_RIM = 1;
/** m from a bridge's end within which a tunnel's mouth has no cutting (Formation: the bridge meets the hill's face). */
const MOUTH_BRIDGE = 30;
/** m either side of a bore's line, and over its rail, that a high bridge's valley or river leaves the hill (Formation.cut). */
const BORE_HALF = 7, BORE_KEEP = 8;  // (and a bridge-fed mouth's face, raised to BORE_KEEP: the Landwasser Tunnel's)
/** A high bridge's river (Formation's channels): its walls rise CHANNEL_SLOPE m a metre out from the water (about 48
 *  degrees: 20 December, at 60 they left the coarse model's fill as a flat shelf at track height over a sheer drop),
 *  and CHANNEL_END m a metre beyond the bridge's ends (past its abutments it narrows into the hill, never a straight
 *  cliff along them), within CHANNEL_OUT m of it; it runs CHANNEL_ALONG times the span up and down the river from
 *  the crossing (at least CHANNEL_MIN m, at most CHANNEL_MAX), its floor rising out of the ground over the last half. */
const CHANNEL_SLOPE = 1.1, CHANNEL_END = 2, CHANNEL_OUT = 90, CHANNEL_ALONG = 2, CHANNEL_MIN = 120, CHANNEL_MAX = 400;
/** Retaining walls where two of the line's formations stack (a spiral's, a loop's, a stacked approach's: the Albula's
 *  Toua at Albula Viaduct III): the runs' open track sampled every WALL_STEP m (not in tunnels or on bridges); where
 *  another stretch lies to one side (within WALL_ALONG m along), within WALL_REACH m and WALL_MIN m or more higher, so steep over the gap
 *  between their formations that the lower's cut face (CUT_SLOPE) can't meet the upper's (a coarse model's only), a wall stands at
 *  the upper formation's edge, along the lower track (WALL_EDGE m in from the upper track, at least WALL_CLEAR from the lower), its top the
 *  upper formation's and its foot the lower's, battered back WALL_BATTER a metre; the ground is the lower's floor in
 *  front of it and the upper's level behind it (20 December: a 20 m sheer trench in bare rock by Albula Viaduct III). */
/** Sea walls (Formation.wallOf): where the ground on the sea's side falls SEA_DROP m or more below the rail within
 *  SEA_REACH m, the base marking sea SEA_FRONT m beyond the drop; the beach in front lowered to its foot over SEA_FRONT m. */
const SEA_DROP = 2.5, SEA_REACH = 30, SEA_FRONT = 3, SEA_RAIL = 12, SEA_TOP = 0.5;   // (a run's track within SEA_RAIL m of the rail's profile: a double track's other line)
export const WALL_STEP = 4, WALL_ALONG = 10, WALL_REACH = 40, WALL_MIN = 3, WALL_EDGE = 4.5, WALL_CLEAR = 3, WALL_BATTER = 0.1, WALL_CELL = 32;
/** On a coarse model (COARSE) the cut's face rises no steeper than CUT_SLOPE (40 degrees) from the formation's edge,
 *  as far as CUT_REACH m from the track. */
const CUT_SLOPE = Math.tan(40 * Math.PI / 180), CUT_REACH = 40, COARSE = new Set(['copernicus', 'dem', 'flat']);
/** A coarse cut's top rounded (Formation.carve) over up to CREST_K m of height where it's CREST_FROM m deep or more,
 *  fading out CREST_OUT m past its reach. */
const CREST_K = 8, CREST_FROM = 4, CREST_OUT = 10;
/** The railway's formation: every track of every run of the route's rail legs (out of its tunnels), the other tracks beside them (the leg's
 * `lines`, within LINE_REACH of a run), every track of the leg's network off bridges and out of tunnels (so a station's
 * junctions and sidings beyond the runs sit in the ground too), and every platform's outline. cut() lowers a ground height there, and sets a level crossing's road to the rail's level. */
export class Formation {
  private segs: number[] = [];                    // ax, az, bx, bz
  private polys: Float64Array[] = [];             // x, z pairs
  private cells = new Map<number, number[]>();    // per FCELL cell: segment indices, then -1 - polygon index
  /** The level crossings: x, z, the road's direction (rx, rz), its half width; and per FCELL cell, which are near. */
  private xs: number[] = [];
  private xcells = new Map<number, number[]>();
  /** The high bridges whose height the data gives (a viaduct's detail.height: OSM's, or a named landmark's): their track
   *  sampled every GORGE_STEP m (x, z each), half length and height; and per FCELL cell, which are near. */
  private gorges: { pts: number[]; half: number; h: number; wide: number }[] = [];
  /** Each high bridge's ends (ax, az, bx, bz) for its gorge and its river's channel: they carve only between its
   *  abutments (between), never past an end, where the line runs into the hill (the Landwasser's rock face). */
  private gspan: number[] = []; private cspan: number[] = [];
  private gcells = new Map<number, number[]>();
  /** The rivers under those bridges, as OSM draws them: sampled every GORGE_STEP m (x, z each) with each sample's
   *  distance from the crossing along the river, the bridge's middle (its rail level less its height is the floor), the
   *  height and how far the channel runs; and per FCELL cell, which are near. */
  private channels: { pts: number[]; along: number[]; mx: number; mz: number; h: number; reach: number }[] = [];
  private ccells = new Map<number, number[]>();
  /** The runs' bores (tunnels BORE_MIN or longer), as segments (ax, az, bx, bz), and per FCELL cell which are near: a
   *  high bridge's valley or river cut there keeps the hill over the bore (BORE_KEEP). */
  private bores: number[] = [];
  private bcells = new Map<number, number[]>();
  /** Per bore segment, 1 where it's within MOUTH_BRIDGE m of a mouth a bridge runs into: there the hill stays over it
   *  whatever cuts (the formation's end too), so the bridge meets a face, not a notch. */
  private bfirm: number[] = [];
  /** The runs' open track for the retaining walls: per sample x, z, its direction dx, dz, the track's number and its
   *  chainage (wx), and per WALL_CELL cell which; each sample's wall (wallOf, null for none) worked out when first asked,
   *  once its rail is in, and forgotten when more rail comes (refresh). */
  private wx: number[] = [];
  private wcell = new Map<number, number[]>();
  private wmemo = new Map<number, Float64Array | null>();
  private wnear = new Map<number, Float64Array[]>();
  private wtracks = 0;
  private seglv: number[] = [];
  private scratch = new Float64Array(512);
  /** The water on squares made by rule (tier 0's, from the map: lakes, rivers' areas and their strips, addWater): each
   *  outline, its box, its shore sampled every SHORE_STEP m with the base's ground there (worked out again as more of the
   *  base comes in: rewater), and those samples in SHORE_BIN cells; and per FCELL cell, which outlines cover it. */
  private water: { ring: Float32Array; box: [number, number, number, number]; sx: Float32Array; sz: Float32Array; sh: Float32Array; bins: Map<number, number[]> }[] = [];
  private wcells = new Map<number, number[]>();
  /** The base's ground at a point, uncut (Heights.baseAt), for the water's shores. */
  baseAt: ((x: number, z: number) => number) | null = null;
  /** Whether the base marks a point as sea (Heights.seaAt), for the sea walls. */
  seaAt: ((x: number, z: number) => boolean) | null = null;
  /** the neighbouring tracks' segments not (yet) within LINE_REACH of the rail: ax, az, bx, bz */
  private pending: number[] = [];
  private addLine: ((pts: [number, number][], near: boolean) => void) | null = null;
  /** More of the legs' tracks came in (streamed, docs/DESIGN.md, Loading): carved too. */
  addPieces(pieces: { points: [number, number][]; tunnel?: boolean; bridge?: boolean }[]): void {
    for (const p of pieces) if (!p.tunnel && !p.bridge) this.addLine?.(p.points, false);
  }
  /** More rail came in (a stretch streamed, within the box x0, z0, x1, z1): the neighbouring tracks now beside it carved too. */
  refresh(x0: number, z0: number, x1: number, z1: number): void {
    const p = this.pending, keep: number[] = [], R = LINE_REACH + 50;
    for (let q = 0; q < p.length; q += 4) {
      const mx = (p[q]! + p[q + 2]!) / 2, mz = (p[q + 1]! + p[q + 3]!) / 2;
      if (mx > x0 - R && mx < x1 + R && mz > z0 - R && mz < z1 + R && this.rail.distance(mx, mz) <= LINE_REACH) this.addSeg(p[q]!, p[q + 1]!, p[q + 2]!, p[q + 3]!);
      else keep.push(p[q]!, p[q + 1]!, p[q + 2]!, p[q + 3]!);
    }
    this.pending = keep;
    this.wmemo.clear(); this.wnear.clear(); this.seglv.length = 0;
  }
  /** A bridge's height over what it crosses: OSM's where the data gives it, else a viaduct's by the shared rule
   *  (viaductDrop, src/world/build/rules.ts: on a coarse model only, over water or named). A leg drawn by rule (a
   *  skeleton line's, ruleLegs in src/render/world.ts) is on the coarse model whatever the region's first base: its
   *  ground is made from the device's heights (17 December: the Caledonian's skeleton leg in Manchester's frame, a
   *  built base, had no gorge, and the formation filled the ground up to the bed under the Spean Viaduct). */
  private heightOf(f: FeatureDef, leg: RailLegDef, coarse: boolean): number {
    if (typeof f.detail?.height === 'number') return f.detail.height;
    if (f.kind !== 'viaduct') return NaN;
    const river = leg.features.some(w => w.kind === 'river' && w.from >= f.from - 10 && w.from <= f.to + 10);
    return viaductDrop(f.to - f.from, { coarse, mode: leg.mode, river, crosses: f.detail?.crosses, name: f.name });
  }
  constructor(route: RouteDef, private rail: RailLine, private coarse = false) {
    const o = route.origin, xz = (p: [number, number]) => toXZ(p[0], p[1], o);
    // a track's points, less those deep in a tunnel (chainage stretches): the hill stays whole over a bore, its mouth in
    // a cutting (src/render/tunnels.ts)
    const addLine = (pts: [number, number][], near: boolean, uncut: [number, number][] = []) => {
      let s = 0;
      for (let k = 1; k < pts.length; k++) {
        const a = xz(pts[k - 1]!), b = xz(pts[k]!), s0 = s, L = Math.hypot(b.x - a.x, b.z - a.z); s += L;
        // only the parts of the segment outside those stretches: a bore's track is often one long straight segment from
        // just outside its mouth, which carved the formation through the whole hill
        let parts: [number, number][] = [[s0, s]];
        for (const [x, y] of uncut) parts = parts.flatMap(([p, q]): [number, number][] => (y <= p || x >= q ? [[p, q]] : [...(x > p ? [[p, x] as [number, number]] : []), ...(y < q ? [[y, q] as [number, number]] : [])]));
        for (const [p, q] of parts) {
          const u = L > 0 ? (p - s0) / L : 0, w = L > 0 ? (q - s0) / L : 1;
          const ax = a.x + (b.x - a.x) * u, az = a.z + (b.z - a.z) * u, bx = a.x + (b.x - a.x) * w, bz = a.z + (b.z - a.z) * w;
          // (a neighbouring track whose rail isn't in yet waits for it: refresh)
          if (near && rail.distance((ax + bx) / 2, (az + bz) / 2) > LINE_REACH) { this.pending.push(ax, az, bx, bz); continue; }
          this.addSeg(ax, az, bx, bz);
        }
      }
    };
    for (const leg of route.legs) {
      if (leg.kind !== 'rail') continue;
      const seen = new Set<RailLegDef['track']>();
      // not through each run's tunnels (its own chainages): the hill stays over a bore, its mouth in a cutting
      // (src/render/tunnels.ts draws the bore, for tunnels BORE_MIN or longer)
      for (const id of runIds(leg)) {
        const r = runOf(leg, id), t = r.track; if (seen.has(t)) continue; seen.add(t);
        // nor where a tram runs in the street (leg.street, along the default run): the street is at the rail's level, so
        // the roads meeting it join it level (src/render/line.ts draws the street over it)
        const street: [number, number][] = [];
        if (t === leg.track && leg.street) leg.street.forEach(([at, on], k) => { if (on) street.push([at, leg.street![k + 1]?.[0] ?? Infinity]); });
        // (a mouth a viaduct or bridge runs straight into, within MOUTH_BRIDGE m, has no cutting: the bridge meets the
        // hill's face; cut, the Landwasser Viaduct's far end stood in a notch 40 m wide with its tunnel's lining bare)
        const spans = (r.features ?? []).filter(f => f.kind === 'viaduct' || f.kind === 'bridge');
        const bridged = (at: number) => spans.some(b => Math.min(Math.abs(b.to - at), Math.abs(b.from - at)) < MOUTH_BRIDGE);
        addLine(t, false, [...(r.features ?? []).filter(f => f.kind === 'tunnel' && f.to - f.from >= BORE_MIN).map(f => [bridged(f.from) ? f.from : f.from + BORE_IN, bridged(f.to) ? f.to : f.to - BORE_IN] as [number, number]), ...street]);
        // its bores, for the hill over each to stay (cut)
        const tr = new Track(t, o);
        for (const f of r.features ?? []) if (f.kind === 'tunnel' && f.to - f.from >= BORE_MIN) for (let s0 = f.from; s0 < f.to; s0 += 10) {
          const a = tr.at(s0), b = tr.at(Math.min(f.to, s0 + 10)), id = this.bores.length / 4; this.bores.push(a.x, a.z, b.x, b.z);
          this.bfirm.push((bridged(f.from) && s0 - f.from < MOUTH_BRIDGE) || (bridged(f.to) && f.to - s0 < MOUTH_BRIDGE + 10) ? 1 : 0);
          for (let i = Math.floor((Math.min(a.x, b.x) - BORE_HALF) / FCELL); i <= Math.floor((Math.max(a.x, b.x) + BORE_HALF) / FCELL); i++) for (let j = Math.floor((Math.min(a.z, b.z) - BORE_HALF) / FCELL); j <= Math.floor((Math.max(a.z, b.z) + BORE_HALF) / FCELL); j++) {
            const k = (i + 50000) * 100000 + (j + 50000), l = this.bcells.get(k); if (l) l.push(id); else this.bcells.set(k, [id]);
          }
        }
      }
      // its open track for the retaining walls (not in a tunnel, nor on a bridge or viaduct, nor within 5 m of either)
      for (const [ti, id] of runIds(leg).entries()) {
        const r = runOf(leg, id); if (runIds(leg).slice(0, ti).some(o2 => runOf(leg, o2).track === r.track)) continue;
        const tr = new Track(r.track, o), off = (r.features ?? []).filter(f => f.kind === 'tunnel' || f.kind === 'viaduct' || f.kind === 'bridge'), tn = this.wtracks++;
        for (let s0 = 0; s0 <= tr.length; s0 += WALL_STEP) {
          if (off.some(f => s0 > f.from - 5 && s0 < f.to + 5)) continue;
          const q = tr.at(s0), id2 = this.wx.length / 6; this.wx.push(q.x, q.z, q.dx, q.dz, tn, s0);
          const key = (Math.floor(q.x / WALL_CELL) + 50000) * 100000 + (Math.floor(q.z / WALL_CELL) + 50000); const l = this.wcell.get(key); if (l) l.push(id2); else this.wcell.set(key, [id2]);
        }
      }
      for (const l of leg.lines ?? []) if (!l.tunnel) addLine(l.points, true);
      // every track OSM maps in the leg's network (the junctions and sidings beyond the runs' own tracks too)
      for (const p of leg.network?.pieces ?? []) if (!p.tunnel && !p.bridge) addLine(p.points, false);
      this.addLine = addLine;
      const coarse = this.coarse || route.tier === 0 || !!route.bare || leg.tier === 0;
      // each run's own track and features (a sleeper's path differs from the leg's default: its viaducts measured along it)
      for (const L of [...new Map(runIds(leg).map(id => { const r = runOf(leg, id); return [r.track, r] as const; })).values()]) {
        // the valleys under the high bridges whose height the data gives: the terrain models fill a narrow gorge (a 30 m
        // model can't see one), so the ground under the span is carved down to the valley floor that height below
        for (const f of L.features) {
          const hgt = this.heightOf(f, L, coarse);
          if (!((f.kind === 'viaduct' || f.kind === 'bridge') && hgt > 4 && f.to - f.from > 20)) continue;
          const tr = new Track(L.track, o), pts: number[] = [];
          for (let s = f.from; s <= f.to + 0.01; s += GORGE_STEP) { const p = tr.at(Math.min(f.to, s)); pts.push(p.x, p.z); }
          const half = (f.to - f.from) / 2, wide = Math.max(25, half * 0.7), id = this.gorges.length;
          this.gorges.push({ pts, half, h: hgt, wide }); this.gspan.push(pts[0]!, pts[1]!, pts[pts.length - 2]!, pts[pts.length - 1]!);
          for (let k = 0; k < pts.length; k += 2) for (let i = Math.floor((pts[k]! - wide) / FCELL); i <= Math.floor((pts[k]! + wide) / FCELL); i++) for (let j = Math.floor((pts[k + 1]! - wide) / FCELL); j <= Math.floor((pts[k + 1]! + wide) / FCELL); j++) {
            const key = (i + 50000) * 100000 + (j + 50000); let l = this.gcells.get(key); if (!l) { l = []; this.gcells.set(key, l); } if (l[l.length - 1] !== id) l.push(id);
          }
          for (let k = 0; k < pts.length; k += 2) this.mark(pts[k]! - wide, pts[k + 1]! - wide, pts[k]! + wide, pts[k + 1]! + wide, CROSS_MARK);
        }
        // the rivers under them: a steep-walled channel along the water's own course, so the gorge opens up and down the
        // river from the bridge, not just under its span (the terrain models fill a narrow one with the hillsides)
        for (const f of L.features) {
          const hgt = this.heightOf(f, L, coarse);
          if (!((f.kind === 'viaduct' || f.kind === 'bridge') && hgt > 4 && f.to - f.from > 20)) continue;
          const reach = Math.min(CHANNEL_MAX, Math.max(CHANNEL_MIN, (f.to - f.from) * CHANNEL_ALONG)), tr = new Track(L.track, o), mid = tr.at((f.from + f.to) / 2);
          for (const w of L.features) {
            if (w.kind !== 'river' || !w.path || w.path.length < 2 || w.from < f.from - 10 || w.from > f.to + 10) continue;
            const pts: number[] = [], along: number[] = [];
            let run = 0, prev: { x: number; z: number } | null = null;
            for (let k = 0; k < w.path.length; k++) {
              const q = xz(w.path[k]!);
              if (prev) { const L = Math.hypot(q.x - prev.x, q.z - prev.z), m = Math.max(1, Math.ceil(L / GORGE_STEP)); for (let j = 1; j <= m; j++) { pts.push(prev.x + (q.x - prev.x) * j / m, prev.z + (q.z - prev.z) * j / m); along.push(run + L * j / m); } run += L; }
              else { pts.push(q.x, q.z); along.push(0); }
              prev = q;
            }
            // measured from where the river passes nearest the bridge's middle
            let best = Infinity, a0 = 0; for (let k = 0; k < pts.length; k += 2) { const d = (pts[k]! - mid.x) ** 2 + (pts[k + 1]! - mid.z) ** 2; if (d < best) { best = d; a0 = along[k / 2]!; } }
            if (Math.sqrt(best) > (f.to - f.from)) continue;
            const keepPts: number[] = [], keepAlong: number[] = [];
            for (let k = 0; k < along.length; k++) { const a = along[k]! - a0; if (Math.abs(a) <= reach) { keepPts.push(pts[k * 2]!, pts[k * 2 + 1]!); keepAlong.push(a); } }
            if (keepAlong.length < 2) continue;
            const id = this.channels.length, e0 = tr.at(f.from), e1 = tr.at(f.to); this.channels.push({ pts: keepPts, along: keepAlong, mx: mid.x, mz: mid.z, h: hgt, reach }); this.cspan.push(e0.x, e0.z, e1.x, e1.z);
            const R = CHANNEL_OUT;
            for (let k = 0; k < keepPts.length; k += 2) {
              for (let i = Math.floor((keepPts[k]! - R) / FCELL); i <= Math.floor((keepPts[k]! + R) / FCELL); i++) for (let j = Math.floor((keepPts[k + 1]! - R) / FCELL); j <= Math.floor((keepPts[k + 1]! + R) / FCELL); j++) {
                const key = (i + 50000) * 100000 + (j + 50000); let l = this.ccells.get(key); if (!l) { l = []; this.ccells.set(key, l); } if (l[l.length - 1] !== id) l.push(id);
              }
              this.mark(keepPts[k]! - R, keepPts[k + 1]! - R, keepPts[k]! + R, keepPts[k + 1]! + R, CROSS_MARK);
            }
          }
        }
      }
      // the level crossings: the road across is filled to the rail's level, not cut (src/render/junctions.ts)
      const cross = leg.features.filter(f => f.kind === 'crossing');
      if (cross.length) {
        const tr = new Track(leg.track, o);
        for (const f of cross) {
          const p = f.at ? xz([f.at.lat, f.at.lon]) : tr.at(f.from), q = tr.at(tr.nearest(p.x, p.z).s);
          let rx = -q.dz, rz = q.dx;
          if (f.path && f.path.length >= 2) { const a = xz(f.path[0]!), b = xz(f.path[f.path.length - 1]!), L = Math.hypot(b.x - a.x, b.z - a.z); if (L > 4 && Math.abs(q.dx * (b.z - a.z) / L - q.dz * (b.x - a.x) / L) >= 0.45) { rx = (b.x - a.x) / L; rz = (b.z - a.z) / L; } }
          const hw = (typeof f.detail?.width === 'number' ? f.detail.width : f.detail?.crossing === 'crossing' ? 2.5 : 6.5) / 2 + CROSS_EDGE;
          const id = this.xs.length / 5; this.xs.push(q.x, q.z, rx, rz, hw);
          for (let i = Math.floor((q.x - CROSS_REACH) / FCELL); i <= Math.floor((q.x + CROSS_REACH) / FCELL); i++) for (let j = Math.floor((q.z - CROSS_REACH) / FCELL); j <= Math.floor((q.z + CROSS_REACH) / FCELL); j++) {
            const key = (i + 50000) * 100000 + (j + 50000); let l = this.xcells.get(key); if (!l) { l = []; this.xcells.set(key, l); } l.push(id);
          }
          this.mark(q.x - CROSS_REACH, q.z - CROSS_REACH, q.x + CROSS_REACH, q.z + CROSS_REACH, CROSS_MARK);
        }
      }
    }
    for (const place of Object.values(route.places)) for (const pf of place.platforms ?? []) {
      if (!pf.outline || pf.outline.length < 3) continue;
      const ring = new Float64Array(pf.outline.length * 2); pf.outline.forEach((p, k) => { const q = xz(p); ring[k * 2] = q.x; ring[k * 2 + 1] = q.z; });
      const id = -1 - this.polys.length; this.polys.push(ring);
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (let k = 0; k < ring.length; k += 2) { x0 = Math.min(x0, ring[k]!); x1 = Math.max(x1, ring[k]!); z0 = Math.min(z0, ring[k + 1]!); z1 = Math.max(z1, ring[k + 1]!); }
      this.mark(x0 - PLAT_OUT, z0 - PLAT_OUT, x1 + PLAT_OUT, z1 + PLAT_OUT, id);
    }
  }
  /** A sample's retaining wall on one side (side 1 its left, -1 its right, as it runs): a point on the wall's top line,
   *  its top and foot heights, the way it faces (to the lower track) nx, nz, how far the lower track is in front of it
   *  and the upper behind it; null for none. Along the lower track, beside it towards the upper formation, whatever the
   *  angle the upper runs at (Albula Viaduct III's crosses over the Toua's mouth). */
  private wallOf(id: number, side: 1 | -1): Float64Array | null {
    const mk = id * 2 + (side > 0 ? 1 : 0), got = this.wmemo.get(mk); if (got !== undefined) return got;
    const W = this.wx, ax = W[id * 6]!, az = W[id * 6 + 1]!, adx = W[id * 6 + 2]!, adz = W[id * 6 + 3]!, at = W[id * 6 + 4]!, as = W[id * 6 + 5]!;
    const lx = -adz * side, lz = adx * side;
    let out: Float64Array | null = null;
    if (this.coarse && this.rail.distance(ax, az) < 3) {
      const la = this.rail.level(ax, az), ci = Math.floor(ax / WALL_CELL), cj = Math.floor(az / WALL_CELL);
      let best = Infinity, lb = 0;
      for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) for (const k of this.wcell.get((i + 50000) * 100000 + (j + 50000)) ?? []) {
        if (W[k * 6 + 4] === at && Math.abs(W[k * 6 + 5]! - as) < 80) continue;
        const x = W[k * 6]! - ax, z = W[k * 6 + 1]! - az, q = x * lx + z * lz, u = Math.abs(x * adx + z * adz);
        if (q < 0 || q > WALL_REACH || u > WALL_ALONG || q >= best) continue;
        if (this.rail.distance(W[k * 6]!, W[k * 6 + 1]!) >= 3) continue;
        const l = this.rail.level(W[k * 6]!, W[k * 6 + 1]!), dl = l - la;
        if (dl < WALL_MIN || dl <= Math.max(0, q - 2 * FORM_IN) * CUT_SLOPE) continue;
        best = q; lb = l;
      }
      if (best < Infinity) {
        const e = Math.max(WALL_CLEAR, best - WALL_EDGE);
        out = Float64Array.of(ax + lx * e, az + lz * e, lb - 0.3, la - FORM_DEPTH - 0.3, -lx, -lz, e, Math.max(0, best - e));
      }
    }
    if (!out && this.seaAt && this.baseAt && this.rail.distance(ax, az) < SEA_RAIL) {
      // a sea wall: where the ground falls SEA_DROP m or more below the rail within SEA_REACH m on the sea's side (the base
      // marks sea beyond it), a wall at the drop, its top the formation's and its foot the beach's, the ground behind it
      // level with the formation (20 December: Dawlish's line on its sea wall was a grass bank sloping to the sand, the
      // sea's 32 m mask showing on it in triangles)
      const la = this.rail.level(ax, az);
      for (let q = FORM_IN; q <= SEA_REACH; q += 1) {
        const x = ax + lx * q, z = az + lz * q, g = this.baseAt(x, z);
        if (g >= la - SEA_DROP) continue;
        if (!this.seaAt(x + lx * SEA_FRONT, z + lz * SEA_FRONT)) break;
        const e = Math.max(WALL_CLEAR, q - 1);
        let lo = g; for (let r = 1; r <= SEA_FRONT; r++) lo = Math.min(lo, this.baseAt(ax + lx * (q + r), az + lz * (q + r)));
        out = Float64Array.of(ax + lx * e, az + lz * e, la - FORM_DEPTH + 0.3, lo - 0.5, lx, lz, SEA_FRONT + FORM_IN, e);
        break;
      }
    }
    this.wmemo.set(mk, out); return out;
  }
  /** The retaining walls (WALL_STEP) whose first end is in the box: each a pair of ends (wallOf's, the second's after
   *  the first's 8 numbers), joined where neighbouring samples of a track both have one. */
  wallsIn(x0: number, z0: number, x1: number, z1: number): Float64Array[] {
    const out: Float64Array[] = [], W = this.wx;
    for (let i = Math.floor(x0 / WALL_CELL); i <= Math.floor(x1 / WALL_CELL); i++) for (let j = Math.floor(z0 / WALL_CELL); j <= Math.floor(z1 / WALL_CELL); j++) for (const k of this.wcell.get((i + 50000) * 100000 + (j + 50000)) ?? []) for (const side of [1, -1] as const) {
      const a = this.wallOf(k, side); if (!a || a[0]! < x0 || a[0]! >= x1 || a[1]! < z0 || a[1]! >= z1) continue;
      const n = k + 1; if (n * 6 >= W.length || W[n * 6 + 4] !== W[k * 6 + 4] || Math.abs(W[n * 6 + 5]! - W[k * 6 + 5]! - WALL_STEP) > 0.5) continue;
      const b = this.wallOf(n, side); if (!b) continue;
      const p = new Float64Array(16); p.set(a, 0); p.set(b, 8); out.push(p);
    }
    return out;
  }
  /** The walls near (x, z), for cut (each cell's, from the cells round it, once). */
  private wallsNear(x: number, z: number): Float64Array[] {
    const ci = Math.floor(x / WALL_CELL), cj = Math.floor(z / WALL_CELL), key = (ci + 50000) * 100000 + (cj + 50000);
    let l = this.wnear.get(key);
    if (!l) { l = this.wallsIn((ci - 1) * WALL_CELL, (cj - 1) * WALL_CELL, (ci + 2) * WALL_CELL, (cj + 2) * WALL_CELL); this.wnear.set(key, l); }
    return l;
  }
  private mark(x0: number, z0: number, x1: number, z1: number, id: number): void {
    for (let i = Math.floor(x0 / FCELL); i <= Math.floor(x1 / FCELL); i++) for (let j = Math.floor(z0 / FCELL); j <= Math.floor(z1 / FCELL); j++) {
      const key = (i + 50000) * 100000 + (j + 50000); let l = this.cells.get(key); if (!l) { l = []; this.cells.set(key, l); } if (l[l.length - 1] !== id) l.push(id);
    }
  }
  private addSeg(ax: number, az: number, bx: number, bz: number): void {
    const id = this.segs.length / 4; this.segs.push(ax, az, bx, bz);
    // every cell within FORM_OUT of the segment (its box, padded; good enough at FCELL)
    const L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / FCELL));
    for (let k = 0; k <= n; k++) { const x = ax + (bx - ax) * k / n, z = az + (bz - az) * k / n; const R = this.coarse ? CUT_REACH + CREST_OUT : FORM_OUT; this.mark(x - R, z - R, x + R, z + R, id); }
  }
  /** Whether anything is carved anywhere in a box (to skip a tile's samples quickly). */
  any(x0: number, z0: number, x1: number, z1: number): boolean {
    for (let i = Math.floor(x0 / FCELL); i <= Math.floor(x1 / FCELL); i++) for (let j = Math.floor(z0 / FCELL); j <= Math.floor(z1 / FCELL); j++) { const k = (i + 50000) * 100000 + (j + 50000); if (this.cells.has(k) || this.wcells.has(k)) return true; }
    return false;
  }
  /** Water outlines (x, z pairs) from a square made by rule: the ground inside each is levelled (cut, waterLevel).
   *  Returns the box they cover (to carve again what was carved before them), or null for none. */
  addWater(rings: (Float32Array | number[])[]): [number, number, number, number] | null {
    let box: [number, number, number, number] | null = null;
    for (const r of rings) {
      const n = r.length / 2; if (n < 3) continue;
      let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
      for (let k = 0; k < n; k++) { const x = r[k * 2]!, z = r[k * 2 + 1]!; x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
      // the shore every SHORE_STEP m along the outline
      const sx: number[] = [], sz: number[] = [];
      for (let k = 0; k < n; k++) {
        const ax = r[k * 2]!, az = r[k * 2 + 1]!, bx = r[((k + 1) % n) * 2]!, bz = r[((k + 1) % n) * 2 + 1]!, m = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / SHORE_STEP));
        for (let q = 0; q < m; q++) { sx.push(ax + (bx - ax) * q / m); sz.push(az + (bz - az) * q / m); }
      }
      const bins = new Map<number, number[]>();
      sx.forEach((x, q) => { const b = (Math.floor(x / SHORE_BIN) + 50000) * 100000 + Math.floor(sz[q]! / SHORE_BIN) + 50000; const l = bins.get(b); if (l) l.push(q); else bins.set(b, [q]); });
      const id = this.water.length;
      this.water.push({ ring: Float32Array.from(r), box: [x0, z0, x1, z1], sx: Float32Array.from(sx), sz: Float32Array.from(sz), sh: new Float32Array(sx.length), bins });
      this.shores(id);
      for (let i = Math.floor(x0 / FCELL); i <= Math.floor(x1 / FCELL); i++) for (let j = Math.floor(z0 / FCELL); j <= Math.floor(z1 / FCELL); j++) {
        const k = (i + 50000) * 100000 + (j + 50000), l = this.wcells.get(k); if (l) l.push(id); else this.wcells.set(k, [id]);
      }
      box = box ? [Math.min(box[0], x0), Math.min(box[1], z0), Math.max(box[2], x1), Math.max(box[3], z1)] : [x0, z0, x1, z1];
    }
    return box;
  }
  /** A water outline's shore heights from the base as it is now (NaN where it gives none). */
  private shores(id: number): void {
    const W = this.water[id]!, at = this.baseAt;
    for (let q = 0; q < W.sx.length; q++) W.sh[q] = at ? at(W.sx[q]!, W.sz[q]!) : NaN;
  }
  /** More of the base came in over a box: the shores of the water near it read again. Returns the box of the water
   *  whose shores were read again (to carve again), or null. */
  rewater(x0: number, z0: number, x1: number, z1: number): [number, number, number, number] | null {
    let box: [number, number, number, number] | null = null;
    this.water.forEach((W, id) => {
      const [a, b, c, d] = W.box; if (c < x0 - SHORE_REACH || a > x1 + SHORE_REACH || d < z0 - SHORE_REACH || b > z1 + SHORE_REACH) return;
      this.shores(id); box = box ? [Math.min(box[0], a), Math.min(box[1], b), Math.max(box[2], c), Math.max(box[3], d)] : [a, b, c, d];
    });
    return box;
  }
  /** The water's level at (x, z) inside one of the outlines: the lowest of its shore's heights within SHORE_REACH, each
   *  raised SHORE_FALL a metre it is away (so the water never slopes more than that and has no steps: a reach of a river
   *  keeps one level, falling gently as its banks do downstream, never climbing a bank's terraces), else NaN. (Where the
   *  shore rises faster than SHORE_FALL for SHORE_REACH, a low shore's reach ends in a step; a river falls far less.) */
  private waterLevel(key: number, x: number, z: number): number {
    const l = this.wcells.get(key); if (!l) return NaN;
    let inAny = false;
    for (const id of l) {
      const W = this.water[id]!, [a, b, c, d] = W.box; if (x < a || x > c || z < b || z > d) continue;
      const r = W.ring; let inside = false;
      for (let p = 0, q = r.length - 2; p < r.length; q = p, p += 2) { const az = r[q + 1]!, bz = r[p + 1]!; if ((az > z) !== (bz > z) && x < (r[p]! - r[q]!) * (z - az) / (bz - az) + r[q]!) inside = !inside; }
      if (inside) { inAny = true; break; }
    }
    if (!inAny) return NaN;
    // (every outline's shore round it, not only its own: a river's strip over its area, or the same water from two
    // squares, keep one level where they meet)
    let lo = Infinity; const R = SHORE_REACH, bi = Math.floor(x / SHORE_BIN), bj = Math.floor(z / SHORE_BIN), span = Math.ceil(R / SHORE_BIN);
    for (const W of this.water) {
      const [a, b, c, d] = W.box; if (x < a - R || x > c + R || z < b - R || z > d + R) continue;
      for (let i = bi - span; i <= bi + span; i++) for (let j = bj - span; j <= bj + span; j++) for (const q of W.bins.get((i + 50000) * 100000 + j + 50000) ?? []) {
        const h = W.sh[q]!; if (h < lo) { const v = h + SHORE_FALL * Math.hypot(W.sx[q]! - x, W.sz[q]! - z); if (v < lo) lo = v; }
      }
    }
    return lo < Infinity ? lo : NaN;
  }

  /** A ground height at (x, z) with the formation carved out of it, and the roads over level crossings at the rail's level. */
  cut(x: number, z: number, y: number): number {
    const key = (Math.floor(x / FCELL) + 50000) * 100000 + (Math.floor(z / FCELL) + 50000);
    let v = this.carve(key, x, z, y);
    // the water on a square made by rule: at its level (waterLevel) where the ground is higher, and a shallow dip filled
    // up to it (a coarse model's terrace step: RAISE_FULL m filled, fading out by RAISE_FULL + RAISE_FADE), never a
    // deep one (a river mapped wider than a coarse model's gorge has its shore up the gorge's walls: raised to that,
    // its floor stood as a plateau over the Landwasser, hiding the viaduct)
    const wl = this.wcells.has(key) ? this.waterLevel(key, x, z) : NaN;
    if (wl < v) v = wl;
    else if (wl - v < RAISE_FULL + RAISE_FADE) { const d = wl - v; v += d <= RAISE_FULL ? d : RAISE_FULL * (1 - smooth((d - RAISE_FULL) / RAISE_FADE)); }
    // a high bridge's valley: a bowl from its floor (the bridge's height below the rail) up through the rail towards the
    // span's ends and `wide` m to each side, on to GORGE_RIM times the height over it at the edge; only ever lowers the ground
    const gl = this.gcells.get(key);
    if (gl) for (const id of gl) {
      if (!this.between(this.gspan, id, x, z)) continue;
      const G = this.gorges[id]!, P = G.pts; let best = Infinity, bk = 0;
      for (let k = 0; k < P.length; k += 2) { const d = (P[k]! - x) ** 2 + (P[k + 1]! - z) ** 2; if (d < best) { best = d; bk = k; } }
      const o = Math.sqrt(best), u = Math.abs(bk / 2 * GORGE_STEP - G.half) / G.half; if (o >= G.wide || u >= 1) continue;
      const rail = this.rail.level(x, z), shape = Math.max(u ** 3, (o / G.wide) ** 2);
      v = Math.min(v, rail - G.h + G.h * shape * (1 + GORGE_RIM * shape ** 4));
    }
    // a high bridge's river: a channel with steep walls along the water, its floor the bridge's height below the rail,
    // rising out of the ground over the far half of its reach; only ever lowers the ground
    const cl = this.ccells.get(key);
    if (cl) for (const id of cl) {
      const past = this.past(this.cspan, id, x, z);
      const C = this.channels[id]!, P = C.pts; let best = Infinity, bk = 0;
      for (let k = 0; k < P.length; k += 2) { const d = (P[k]! - x) ** 2 + (P[k + 1]! - z) ** 2; if (d < best) { best = d; bk = k; } }
      const o = Math.sqrt(best); if (o >= CHANNEL_OUT) continue;
      const u = Math.abs(C.along[bk / 2]!) / C.reach, rise = u <= 0.5 ? 0 : ((u - 0.5) / 0.5) ** 2 * C.h * 1.5;
      v = Math.min(v, this.rail.level(C.mx, C.mz) - C.h + rise + o * CHANNEL_SLOPE + past * CHANNEL_END);
    }
    // (over a bore, a high bridge's valley or river leaves the hill BORE_KEEP over the rail: cut away, the Landwasser
    // Tunnel's lining stood bare in the cliff at the viaduct's end, 20 December)
    const bl = this.bcells.get(key);
    if (bl) {
      let keep = -Infinity;
      for (const id of bl) {
        const firm = this.bfirm[id] === 1; if (!gl && !cl && !firm) continue;
        const B = this.bores, ax = B[id * 4]!, az = B[id * 4 + 1]!, ex = B[id * 4 + 2]! - ax, ez = B[id * 4 + 3]! - az, l2 = ex * ex + ez * ez || 1e-9;
        const raw = ((x - ax) * ex + (z - az) * ez) / l2, t = Math.max(0, Math.min(1, raw)), d = Math.hypot(ax + ex * t - x, az + ez * t - z), rail = this.rail.level(x, z);
        // a mouth a bridge runs into: a face BORE_KEEP over the rail across its first stretch, falling away at 45 degrees
        // beside it, raised where a coarse model smeared the cliff (inward of the mouth only: never over the bridge's end)
        if (firm && raw >= 0) keep = Math.max(keep, rail + BORE_KEEP - Math.max(0, d - BORE_HALF));
        else if (d < BORE_HALF) keep = Math.max(keep, Math.min(y, rail + BORE_KEEP));
      }
      if (keep > v) v = keep;
    }
    // a retaining wall's ground: the lower formation's floor in front of it (under its battered face too), the upper's
    // level behind it, up to the upper track
    if (this.wx.length) for (const p of this.wallsNear(x, z)) {
      const ax = p[0]!, az = p[1]!, ex = p[8]! - ax, ez = p[9]! - az, l2 = ex * ex + ez * ez || 1e-9, t = ((x - ax) * ex + (z - az) * ez) / l2;
      if (t < 0 || t > 1) continue;
      const lerp = (i: number) => p[i]! + (p[i + 8]! - p[i]!) * t, nx = lerp(4), nz = lerp(5), sd = (x - ax - ex * t) * nx + (z - az - ez * t) * nz;
      if (sd >= -0.3 && sd <= lerp(6) - FORM_IN) v = Math.min(v, lerp(3) + 0.3);
      else if (sd < -0.3 && sd > -lerp(7)) v = Math.max(v, lerp(2) - 0.3);
    }
    const xl = this.xcells.get(key); if (!xl) return v;
    // a level crossing's road: within CROSS_FLAT of the track along it, at the rail's level (just under the deck); eased
    // back to the ground (as cut) by CROSS_REACH, and over CROSS_EDGE beyond the road's sides
    let out = v;
    for (const id of xl) {
      const X = this.xs, cx = X[id * 5]!, cz = X[id * 5 + 1]!, rx = X[id * 5 + 2]!, rz = X[id * 5 + 3]!, hw = X[id * 5 + 4]!;
      const u = Math.abs((x - cx) * rx + (z - cz) * rz), n = Math.abs((x - cx) * -rz + (z - cz) * rx);
      if (u >= CROSS_REACH || n >= hw) continue;
      const level = this.rail.level(x, z) - 0.06;
      const tu = u <= CROSS_FLAT ? 0 : (u - CROSS_FLAT) / (CROSS_REACH - CROSS_FLAT), tn = n <= hw - CROSS_EDGE ? 0 : (n - hw + CROSS_EDGE) / CROSS_EDGE;
      const t = Math.max(tu, tn), e = t * t * (3 - 2 * t);
      out = level + (v - level) * e;
    }
    return out;
  }
  /** Whether (x, z) lies between a high bridge's abutments (its ends, span id in `ends`), as seen along its track. */
  /** How far (m) beyond a high bridge's abutments (x, z) lies, as seen along its track: 0 between them. */
  private past(ends: number[], id: number, x: number, z: number): number {
    const ax = ends[id * 4]!, az = ends[id * 4 + 1]!, ex = ends[id * 4 + 2]! - ax, ez = ends[id * 4 + 3]! - az, l = Math.hypot(ex, ez) || 1e-9, t = ((x - ax) * ex + (z - az) * ez) / l;
    return t < 0 ? -t : t > l ? t - l : 0;
  }
  private between(ends: number[], id: number, x: number, z: number): boolean {
    const ax = ends[id * 4]!, az = ends[id * 4 + 1]!, ex = ends[id * 4 + 2]! - ax, ez = ends[id * 4 + 3]! - az, t = ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1e-9);
    return t >= 0 && t <= 1;
  }
  private carve(key: number, x: number, z: number, y: number): number {
    const l = this.cells.get(key); if (!l) return y;
    // each segment's distance (its formation's edge FORM_IN out) and its own rail's level there (segLevel), to tell a
    // stack (two of the line's formations at levels WALL_MIN or more apart: a spiral's, a loop's) from the usual
    let d = Infinity, lo = Infinity, hi = -Infinity, n = 0, ds = Infinity, cx = 0, cz = 0;
    const S = this.scratch;
    for (const id of l) {
      if (id === CROSS_MARK) continue;
      let e: number, lv: number;
      if (id >= 0) {
        const s = this.segs, ax = s[id * 4]!, az = s[id * 4 + 1]!, ex = s[id * 4 + 2]! - ax, ez = s[id * 4 + 3]! - az;
        const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1e-9)));
        e = Math.hypot(ax + ex * t - x, az + ez * t - z) - FORM_IN; lv = this.segLevel(id, t);
        if (e < ds) { ds = e; cx = ax + ex * t; cz = az + ez * t; }
      } else {
        const r = this.polys[-1 - id]!; let inside = false, m = Infinity;
        for (let a = 0, b = r.length - 2; a < r.length; b = a, a += 2) {
          const ax = r[b]!, az = r[b + 1]!, bx = r[a]!, bz = r[a + 1]!;
          if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) inside = !inside;
          const ex = bx - ax, ez = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1e-9)));
          m = Math.min(m, Math.hypot(ax + ex * t - x, az + ez * t - z));
        }
        // a platform's own edge eases out over PLAT_OUT, scaled to the tracks' easing
        e = inside ? -1 : m * (FORM_OUT - FORM_IN) / PLAT_OUT; lv = NaN;
      }
      d = Math.min(d, e);
      if (e < (this.coarse ? CUT_REACH - FORM_IN : FORM_OUT - FORM_IN) && lv === lv && n < 256) { lo = Math.min(lo, lv); hi = Math.max(hi, lv); S[n * 2] = e; S[n * 2 + 1] = lv; n++; }
    }
    if (hi - lo >= WALL_MIN) {
      // a stack: inside a formation, its floor (the lowest where two overlap: the lower track kept clear); between them the
      // lowest of their faces, each from its own floor (by the nearest rail's level alone, the upper's cut the lower's
      // face short: a 20 m sheer trench by Albula Viaduct III, 20 December); where a face can't meet the upper formation
      // a retaining wall stands (wallOf)
      let flat = Infinity, face = Infinity;
      for (let k = 0; k < n; k++) {
        const e = S[k * 2]!, floor = S[k * 2 + 1]! - FORM_DEPTH;
        if (e <= 0) flat = Math.min(flat, floor);
        else face = Math.min(face, this.coarse ? floor + e * Math.max(CUT_SLOPE, (y - floor) / (CUT_REACH - FORM_IN)) : floor + (y - floor) * smooth(e / (FORM_OUT - FORM_IN)));
      }
      return Math.min(y, flat < Infinity ? flat : face);
    }
    if (this.coarse) {
      // a coarse model: the cut's face no steeper than CUT_SLOPE from the formation's edge, out as far as it takes to meet
      // the ground (a 30 m model's hillside, eased over a few metres, stood up as a cliff); on a hillside too high for that
      // face to meet within CUT_REACH, as steep as it takes to meet it there, so the face never ends in a step
      const D = CUT_REACH - FORM_IN; if (d >= D + CREST_OUT) return y;
      const floor = this.rail.level(x, z) - FORM_DEPTH;
      if (y <= floor) return y;
      // the face straight from the formation's edge up to the hill at the reach, out from the nearest track through
      // (x, z), the base's height there (by each point's own height, the 30 m model's benches were carried into the face
      // scaled down: a ledge along the Schmitten curve's cutting, 20 December); by the point's own where no track's nearer
      let top = y;
      if (this.baseAt && ds === d && ds > 0) { const r = ds + FORM_IN, f = (D + FORM_IN) / r; top = Math.max(y, this.baseAt(cx + (x - cx) * f, cz + (z - cz) * f)); }
      const face = floor + Math.max(0, d) * Math.max(CUT_SLOPE, (top - floor) / D);
      // a deep cut's top (where its face meets the hill: before its reach, or at it on a hill too high for 40 degrees)
      // rounded into the hill, never raised: a soft minimum over k m (CREST_K where the cut's CREST_FROM m deep or more,
      // gone CREST_OUT m past its reach), not a crease (20 December: the Schmitten curve's 20 m cutting by the Landwasser
      // ended in a pale ledge across the slope; raising the face to meet the hill's slope instead let the 30 m model's
      // own facets show again over the Albula's stacks)
      const k = Math.min(CREST_K, (y - floor - CREST_FROM) / 2) * (1 - smooth((d - D) / CREST_OUT));
      const cut = d >= D ? y : Math.min(y, face);
      if (k <= 0) return cut;
      const h = Math.max(0, k - Math.abs(y - face)) / k;
      return Math.max(floor, cut - h * h * k * 0.25);
    }
    if (d >= FORM_OUT - FORM_IN) return y;
    const floor = this.rail.level(x, z) - FORM_DEPTH;
    if (y <= floor) return y;
    const t = Math.max(0, d) / (FORM_OUT - FORM_IN), e = t * t * (3 - 2 * t);
    return floor + (y - floor) * e;
  }
  /** A segment's own rail level at t along it (from its ends', once each, forgotten when more rail comes: refresh). */
  private segLevel(id: number, t: number): number {
    const L = this.seglv, s = this.segs;
    while (L.length < s.length / 2) L.push(NaN);  // (one at a time: a long line's segments, spread, overflowed the stack)
    let a = L[id * 2]!, b = L[id * 2 + 1]!;
    if (a !== a) { a = L[id * 2] = this.rail.level(s[id * 4]!, s[id * 4 + 1]!); b = L[id * 2 + 1] = this.rail.level(s[id * 4 + 2]!, s[id * 4 + 3]!); }
    return a + (b - a) * t;
  }
}

/** The ground's heights: the fine tiles that are in, else the blocks, else the far tiles, else the rail's level. */
export class Heights {
  readonly far = new GridMap(); readonly near = new GridMap(); readonly fine = new GridMap();
  readonly farSize: number; readonly nearSize: number; readonly fineSize: number; readonly fineN: number;
  readonly bounds: { x0: number; z0: number; x1: number; z1: number };
  readonly rail: RailLine;
  /** Called with the far tiles' and blocks' keys each time more of the base comes in (addBase; the ground's layer draws them). */
  onAdd: ((far: string[], near: string[]) => void) | null = null;
  /** Rail came in (a base chunk's), in the box x0, z0, x1, z1: the ground carved before it, to carve again. */
  onRail: ((x0: number, z0: number, x1: number, z1: number) => void) | null = null;
  /** Each tile's and block's rank: where two sets have one, the lower rank's stays (the region's own first). */
  private ranks = new Map<string, number>();
  /** The rail in, as it came (each leg's stretches). */
  readonly railData: TerrainData['rail'] = [];
  /** The railway's formation, carved out of the fine tiles as they come in and out of heightAt's coarser answers. */
  formation: Formation | null = null;
  constructor(readonly data: TerrainData, route?: RouteDef) {
    this.farSize = data.cell * data.tile; this.nearSize = data.cell * data.block; this.fineSize = data.fineCell * data.tile; this.fineN = data.tile + 1;
    this.bounds = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity };
    this.rail = new RailLine([]);
    this.addBase(data);
    if (route) { this.formation = new Formation(route, this.rail, COARSE.has(data.source ?? '')); this.formation.baseAt = (x, z) => this.baseAt(x, z); this.formation.seaAt = (x, z) => this.seaAt(x, z); }
  }
  /** More of the base: far tiles, blocks and rail (a stretch streamed in as the train nears it, docs/DESIGN.md,
   *  Loading); a tile or block already in from a set of the same or a lower rank stays as it is. Returns the blocks added. */
  addBase(part: Partial<Pick<TerrainData, 'tiles' | 'near' | 'rail' | 'sea'>>, rank = 0): string[] {
    const data = this.data, n = this.farSize / data.farCell + 1, b = this.bounds, added: string[] = [], far: string[] = [];
    const take = (key: string): boolean => { const r = this.ranks.get(key); if (r !== undefined && r <= rank) return false; this.ranks.set(key, rank); return true; };
    for (const [key, text] of Object.entries(part.tiles ?? {})) {
      if (!take('f' + key)) continue;
      far.push(key);
      const [i, j] = key.split(',').map(Number) as [number, number], sf = part.sea?.far?.[key];
      if (sf) this.anySea = true;
      const g: Grid = { x0: i * this.farSize, z0: j * this.farSize, cell: data.farCell, n, v: decodeGrid(text, n, n), ...(sf ? { sea: seaRuns(sf, n * n) } : {}) };
      this.far.set(key, g); b.x0 = Math.min(b.x0, g.x0); b.z0 = Math.min(b.z0, g.z0); b.x1 = Math.max(b.x1, g.x0 + this.farSize); b.z1 = Math.max(b.z1, g.z0 + this.farSize);
    }
    for (const [key, text] of Object.entries(part.near ?? {})) {
      if (!take('n' + key)) continue;
      const [i, j] = key.split(',').map(Number) as [number, number], m = data.block + 1, sn = part.sea?.near?.[key];
      if (sn) this.anySea = true;
      this.near.set(key, { x0: i * this.nearSize, z0: j * this.nearSize, cell: data.cell, n: m, v: decodeGrid(text, m, m), ...(sn ? { sea: seaRuns(sn, m * m) } : {}) }); added.push(key);
    }
    if (part.rail?.length) {
      this.rail.add(part.rail); this.railData.push(...part.rail); this.formation?.refresh(...this.rail.box);
      // (where this rail runs: what was carved before it came, carved again: onRail)
      let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
      for (const r of part.rail) for (let k = 0; k + 2 < r.xyz.length; k += 3) { const x = r.xyz[k]! / 10, z = r.xyz[k + 1]! / 10; x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
      if (x0 <= x1) this.onRail?.(x0, z0, x1, z1);
    }
    // (the water's shores near the base that came, read again, and what was carved there carved again)
    if (this.formation && (added.length || far.length)) {
      let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
      for (const [keys, S] of [[added, this.nearSize], [far, this.farSize]] as const) for (const k of keys) { const [i, j] = k.split(',').map(Number) as [number, number]; x0 = Math.min(x0, i * S); z0 = Math.min(z0, j * S); x1 = Math.max(x1, (i + 1) * S); z1 = Math.max(z1, (j + 1) * S); }
      const w = this.formation.rewater(x0, z0, x1, z1); if (w) this.onRail?.(...w);
    }
    if (added.length || far.length) this.onAdd?.(far, added);
    return added;
  }
  /** A fine tile's samples, in. Between a long line's towns a tile is coarser (tools/line/terrain.mjs): its text starts
   *  with its samples a side in double quotes ("65": every 4 m), the same 256 m square. */
  addFine(key: string, text: string): Grid {
    const [i, j] = key.split('_').map(Number) as [number, number];
    let n = this.fineN, body = text;
    if (text.charCodeAt(0) === 34) { const end = text.indexOf('"', 1); n = Number(text.slice(1, end)) || n; body = text.slice(end + 1); }
    const g: Grid = { x0: i * this.fineSize, z0: j * this.fineSize, cell: this.fineSize / (n - 1), n, v: decodeGrid(body, n, n) }, F = this.formation;
    if (F && F.any(g.x0, g.z0, g.x0 + this.fineSize, g.z0 + this.fineSize)) for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) {
      const k = b * n + a; g.v[k] = F.cut(g.x0 + a * g.cell, g.z0 + b * g.cell, g.v[k]!);
    }
    // the sea on it from the base's under it (a tile reaching out past the world squares' cover)
    // (a fine vertex is sea where the base marks sea within half a block of it and its own ground is at the sea's level:
    // by the base's nearest sample alone, the 32 m mask lay over the fine ground in triangles, up a sea wall's bank and
    // short of its foot, 20 December at Dawlish)
    if (this.anySea) {
      const m = new Uint8Array(n * n), H = this.data.cell / 2; let any = false;
      for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) {
        const x = g.x0 + a * g.cell, z = g.z0 + b * g.cell; if (g.v[b * n + a]! > SEA_TOP) continue;
        if (this.seaAt(x, z) || this.seaAt(x + H, z) || this.seaAt(x - H, z) || this.seaAt(x, z + H) || this.seaAt(x, z - H)) { m[b * n + a] = 1; any = true; }
      }
      if (any) g.sea = m;
    }
    this.fine.set(key, g); return g;
  }
  /** Whether any of the base is marked sea (TerrainData's sea). */
  private anySea = false;
  /** Whether the base marks (x, z) as sea: its block's nearest sample, else its far tile's. */
  seaAt(x: number, z: number): boolean {
    const near = (map: Map<string, Grid>, size: number): boolean | null => {
      const g = map.get(`${Math.floor(x / size)},${Math.floor(z / size)}`); if (!g) return null; if (!g.sea) return false;
      const a = Math.min(g.n - 1, Math.max(0, Math.round((x - g.x0) / g.cell))), b = Math.min(g.n - 1, Math.max(0, Math.round((z - g.z0) / g.cell)));
      return g.sea[b * g.n + a] === 1;
    };
    return near(this.near, this.nearSize) ?? near(this.far, this.farSize) ?? false;
  }
  dropFine(key: string): void { this.fine.delete(key); }
  /** A block's grid as drawn: the formation carved out of it too, where tracks run beyond the fine tiles' band (a yard's
   *  sidings, a terminus's fan). Each vertex takes the lowest cut of itself and points a third of a cell round it, so a
   *  track between a coarse grid's vertices still lowers the ground over its bed. */
  carvedBlock(g: Grid): Grid {
    const F = this.formation, S = g.cell * (g.n - 1), r = g.cell / 3;
    if (!F || !F.any(g.x0 - r, g.z0 - r, g.x0 + S + r, g.z0 + S + r)) return g;
    const v = new Float32Array(g.v);
    for (let b = 0; b < g.n; b++) for (let a = 0; a < g.n; a++) {
      const k = b * g.n + a, x = g.x0 + a * g.cell, z = g.z0 + b * g.cell, y = v[k]!;
      v[k] = Math.min(F.cut(x, z, y), F.cut(x - r, z, y), F.cut(x + r, z, y), F.cut(x, z - r, y), F.cut(x, z + r, y));
    }
    return { ...g, v };
  }
  /** The ground (m above Ordnance Datum) at a point, from the best data in. */
  heightAt(x: number, z: number): number {
    const v = sample(this.fine, this.fineSize, '_', x, z); if (v === v) return v;
    const b = this.baseAt(x, z);
    return this.formation ? this.formation.cut(x, z, b) : b;
  }
  /** The ground at a point as the sky's openness reads it: the fine tiles, else the base, without the formation's cut. */
  openAt(x: number, z: number): number {
    const v = sample(this.fine, this.fineSize, '_', x, z); return v === v ? v : this.baseAt(x, z);
  }
  /** The base's ground at a point, leaving out the fine tiles. */
  baseAt(x: number, z: number): number {
    const v = sample(this.near, this.nearSize, ',', x, z); return v === v ? v : this.farAt(x, z);
  }
  private farAt(x: number, z: number): number {
    const b = this.bounds, cx = Math.max(b.x0, Math.min(b.x1 - 0.01, x)), cz = Math.max(b.z0, Math.min(b.z1 - 0.01, z));
    const v = sample(this.far, this.farSize, ',', cx, cz);
    return v === v ? v : this.rail.level(x, z);
  }
}

// ---- drawing ----
const SINK = 60;          // how far a block's vertex under fine ground sinks out of sight
const FAR_DROP = 0.5;     // the far mesh sits this far under the blocks, so their edges never flicker against it
/** m over which the ground's slope is read for its colour (gridGeometry). */
const SLOPE_BASE = 6;
/** The ground's colour at a vertex: grass, browner the steeper it is (a cutting's or embankment's side). */
function shade(out: THREE.Color, slope: number, grass: THREE.Color, bank: THREE.Color): THREE.Color {
  return out.copy(grass).lerp(bank, Math.max(0, Math.min(1, (slope - 0.35) * 1.6)));
}

/** A grid mesh: n by n vertices `step` samples apart from a grid's samples, with each quad left out where `skip` says. */
function gridGeometry(g: Grid, step: number, grass: THREE.Color, bank: THREE.Color, dy = 0, skip?: (a: number, b: number) => boolean, hAt?: (x: number, z: number) => number): THREE.BufferGeometry {
  const m = Math.floor((g.n - 1) / step) + 1, pos = new Float32Array(m * m * 3), col = new Uint8Array(m * m * 3), dim = new Uint8Array(m * m), c = COL, cell = g.cell * step, r = Math.max(1, Math.round(SLOPE_BASE / 2 / cell));
  const at = (a: number, b: number) => g.v[Math.min(g.n - 1, b * step) * g.n + Math.min(g.n - 1, a * step)]!;
  for (let b = 0; b < m; b++) for (let a = 0; a < m; a++) {
    const k = b * m + a, y = at(a, b);
    pos[k * 3] = g.x0 + a * cell; pos[k * 3 + 1] = y + dy; pos[k * 3 + 2] = g.z0 + b * cell;
    // the slope over about 6 m (SLOPE_BASE), so a short step (the track bed's 0.6 m cut, a kerb) isn't shaded as a bank
    // and only a real cutting's or embankment's side, metres high, goes brown
    const a0 = Math.max(0, a - r), a1 = Math.min(m - 1, a + r), b0 = Math.max(0, b - r), b1 = Math.min(m - 1, b + r);
    const sx = (at(a1, b) - at(a0, b)) / (cell * Math.max(1, a1 - a0)), sz = (at(a, b1) - at(a, b0)) / (cell * Math.max(1, b1 - b0));
    shade(c, Math.hypot(sx, sz), grass, bank);
    // the sea beyond the world squares: the cover's water colour, which the ground's shader takes as water
    if (g.sea?.[Math.min(g.n - 1, b * step) * g.n + Math.min(g.n - 1, a * step)]) c.copy(seaColour());
    col[k * 3] = c.r * 255; col[k * 3 + 1] = c.g * 255; col[k * 3 + 2] = c.b * 255;
  }
  // the sky's openness read every SKY_EVERY m and blended between, not at every vertex: it changes over tens of metres
  // (its horizon is 25 to 200 m off), and 24 reads a vertex on the 2 m tiles was most of the ground's cost left (tier 0's
  // settle, 14 December); a coarse block's vertices are SKY_EVERY or more apart, so read at each as before
  if (hAt) {
    const s = Math.max(1, Math.round(SKY_EVERY / cell)), n = Math.ceil((m - 1) / s) + 1, open = new Float32Array(n * n);
    const lat = (q: number) => Math.min(m - 1, q * s);
    for (let qb = 0; qb < n; qb++) for (let qa = 0; qa < n; qa++) { const k = lat(qb) * m + lat(qa); open[qb * n + qa] = skyOpen(hAt, pos[k * 3]!, pos[k * 3 + 1]! - dy, pos[k * 3 + 2]!); }
    for (let b = 0; b < m; b++) for (let a = 0; a < m; a++) {
      const qa = Math.min(n - 2, Math.floor(a / s)), qb = Math.min(n - 2, Math.floor(b / s)), a0 = lat(qa), a1 = lat(qa + 1), b0 = lat(qb), b1 = lat(qb + 1);
      const u = a1 > a0 ? (a - a0) / (a1 - a0) : 0, v = b1 > b0 ? (b - b0) / (b1 - b0) : 0, op = (x: number, y: number) => open[y * n + x]!;
      const o = (op(qa, qb) * (1 - u) + op(qa + 1, qb) * u) * (1 - v) + (op(qa, qb + 1) * (1 - u) + op(qa + 1, qb + 1) * u) * v;
      dim[b * m + a] = Math.round(255 * (1 - o));
    }
  }
  const idx: number[] = [];
  for (let b = 0; b < m - 1; b++) for (let a = 0; a < m - 1; a++) {
    if (skip?.(a, b)) continue;
    const k = b * m + a; idx.push(k, k + m, k + 1, k + 1, k + m, k + m + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3, true));
  if (hAt) geo.setAttribute('aDim', new THREE.BufferAttribute(dim, 1, true));
  geo.setIndex(m * m > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
  geo.computeVertexNormals(); geo.computeBoundingSphere();
  return geo;
}
const COL = new THREE.Color();
/** How open a point of the ground is to the sky, 0 to 1 (docs/ART.md, Light): the highest horizon along eight
 *  directions out to 200 m, from the heights everywhere (so neighbouring blocks agree at their edges), as the share of
 *  the sky's light that still reaches it; a gorge's floor about a third, a flat field 1. */
/** m between the points the sky's openness is read at (gridGeometry blends between them). */
const SKY_EVERY = 8;
const SKY_DIRS = Array.from({ length: 8 }, (_, i) => [Math.cos(i * Math.PI / 4), Math.sin(i * Math.PI / 4)] as const), SKY_DIST = [25, 70, 200];
function skyOpen(hAt: (x: number, z: number) => number, x: number, y: number, z: number): number {
  let sum = 0;
  for (const [dx, dz] of SKY_DIRS) {
    let t = 0;
    for (const d of SKY_DIST) t = Math.max(t, (hAt(x + dx * d, z + dz * d) - y) / d);
    sum += 1 - t / Math.sqrt(1 + t * t);
  }
  return sum / SKY_DIRS.length;
}
/** Valleys darker where little sky reaches (gridGeometry's aDim, baked from the heights): the ground's colour taken down
 *  by up to a third at the bottom of a gorge. Last, over the cover and the rock. A mesh without the attribute reads 0
 *  and is left as it is. */
function skyShade(mat: THREE.MeshLambertMaterial): void {
  const prev = mat.onBeforeCompile.bind(mat), prevKey = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (s, r) => {
    prev(s, r);
    s.vertexShader = 'attribute float aDim; varying float vDim;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvDim = aDim;');
    Object.assign(s.uniforms, { uHaze: SURFACE.haze, uHazeBlue: { value: mapColor('haze-blue', '#8ea5c2') } });
    s.fragmentShader = 'varying float vDim; uniform float uHaze; uniform vec3 uHazeBlue;\n' + s.fragmentShader.replace('#include <normal_fragment_begin>', 'diffuseColor.rgb *= 1.0 - 0.5 * vDim;\n#include <normal_fragment_begin>')
      // the far hills bluer through the air on a clear day (aerial perspective): the fog's colour leant towards the haze's
      // blue most in the middle distance, where the hills are part air and part land
      .replace('#include <fog_fragment>', `#ifdef USE_FOG
  float hzF = smoothstep(fogNear, fogFar, vFogDepth);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(fogColor, uHazeBlue * dot(fogColor, vec3(0.3, 0.5, 0.2)) / max(0.01, dot(uHazeBlue, vec3(0.3, 0.5, 0.2))), 0.55 * uHaze * (1.0 - smoothstep(0.75, 1.0, hzF))), hzF);
#endif`);
  };
  mat.customProgramCacheKey = () => prevKey() + '|sky2';
  mat.needsUpdate = true;
}
let SEA: THREE.Color | null = null;
const seaColour = () => SEA ??= mapColor('cover-water', '#3c5464');

/** The ground's own detail, in the shader from where it is (docs/ART.md, Ground): broad patches of lusher and drier
 * grass and a patchwork of plots (some of them the season's arable crops, by the region's share, src/render/land.ts),
 * every green retinted to the region's and the season's grass (GROUND, eased by src/render/regionlook.ts) keeping its
 * light and shade, and close up the texture of grass and soil: blades in tufts, bare earth showing where it's thin
 * or dry, each finer octave fading where it would be under a pixel, so the ground is never one flat green and never
 * shimmers. A few instructions a pixel, no texture, no draw. */
function groundDetail(mat: THREE.MeshLambertMaterial): void {
  groundDefaults();
  const uniforms = { ...GROUND };
  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = 'varying vec2 vGroundXZ;\n' + shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvGroundXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
    shader.fragmentShader = `varying vec2 vGroundXZ;
uniform vec3 uGrass; uniform vec3 uGrassLush; uniform vec3 uGrassDry; uniform vec3 uSoil; uniform vec3 uPlot; uniform float uArable; uniform float uRetint; uniform float uVines; uniform vec3 uVineLeaf;
// how much of a fragment the ground's cover says is paved or water, and how much it painted at all (the cover's patch
// sets them, src/render/buildings.ts)
float gPaved = 0.0; float gWater = 0.0; float gCover = 0.0;
float gHash(vec2 p) { vec3 p3 = fract(vec3(mod(p, 4096.0).xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float gNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(gHash(i), gHash(i + vec2(1.0, 0.0)), f.x), mix(gHash(i + vec2(0.0, 1.0)), gHash(i + vec2(1.0, 1.0)), f.x), f.y); }
float gLum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
` + shader.fragmentShader.replace('#include <alphamap_fragment>', `#include <alphamap_fragment>
{
  vec2 p = vGroundXZ;
  float fw = length(fwidth(p));
  float grass = 1.0 - clamp(gPaved + gWater, 0.0, 1.0), open = grass * (1.0 - 0.75 * gCover);
  // broad patches, lusher and drier, on the open ground (fields and parks the cover painted keep most of their own)
  // (each octave of noise eased to its mean before a pixel covers a fifth of its cell, and gone by a half: a noise
  // sampled more coarsely than that aliases into a lattice of lines across the far ground)
  float broad = mix(gNoise(p / 61.0), 0.5, smoothstep(12.0, 30.0, fw)) * 0.6 + mix(gNoise(p / 17.0), 0.5, smoothstep(3.4, 8.5, fw)) * 0.4;
  vec3 tint = broad < 0.5 ? mix(uGrassLush, diffuseColor.rgb, broad * 2.0) : mix(diffuseColor.rgb, uGrassDry, (broad - 0.5) * 1.1);
  // a patchwork of plots a hundred metres or so across, their edges wandering: lusher or drier grass, and by the
  // region's share of arable the season's crops (ploughland in winter, gold in July)
  vec2 cellP = (p + (vec2(gNoise(p / 37.0), gNoise(p / 41.0 + 7.3)) - 0.5) * 46.0) / 115.0;
  float plot = gHash(floor(cellP)), plot2 = gHash(floor(cellP) + 17.0);
  tint = mix(tint, plot < 0.5 ? uGrassLush : uGrassDry, abs(plot - 0.5) * 0.7);
  tint = mix(tint, uPlot * (0.9 + 0.2 * plot), step(plot2, uArable * 0.6) * 0.85);
  // vineyards by the region's share: rows 2.4 m apart across the plot at its own angle, the leaves on pale soil, eased
  // to their mix far off
  if (plot2 > 0.99 - uVines * 0.75) {
    float va = gHash(floor(cellP) + 3.0) * 3.1416; vec2 vd = vec2(cos(va), sin(va));
    float row = abs(fract(dot(p, vd) / 2.4) - 0.5) * 2.0, rowW = fwidth(dot(p, vd) / 2.4) * 2.0;
    float leaf = mix(1.0 - smoothstep(0.35 - rowW, 0.35 + rowW, row), 0.4, smoothstep(0.25, 0.6, rowW));
    tint = mix(uSoil * 1.05, uVineLeaf, leaf);
  }
  diffuseColor.rgb = mix(diffuseColor.rgb, tint, 0.5 * open);
  // every green to the region's grass: its hue and saturation, keeping its light and shade (a striped ley, a shaded
  // bank, a lush plot), so the whole ground is one grass by place and season; browns, golds and greys untouched
  { vec3 c = diffuseColor.rgb; float l = gLum(c);
    float g = smoothstep(0.02, 0.22, (c.g - max(c.r, c.b)) / max(c.g, 1e-4));
    diffuseColor.rgb = mix(c, uGrass * (l / max(gLum(uGrass), 1e-4)), g * uRetint * grass); }
  // close up: tufts and blades (streaks along a wandering grain), the soil showing through where the grass is thin
  // or dry; each octave gone before it's under a pixel
  float nearT = 1.0 - smoothstep(0.012, 0.035, fw), midT = 1.0 - smoothstep(0.18, 0.45, fw);
  float tuft = gNoise(p / 0.9) - 0.5;
  float ang = gNoise(p / 7.0) * 6.2832; vec2 dir = vec2(cos(ang), sin(ang));
  float blade = gNoise(vec2(dot(p, dir) * 1.6, dot(p, vec2(-dir.y, dir.x)) * 14.0)) - 0.5;
  float fine = mix(gNoise(p / 6.0) - 0.5, 0.0, smoothstep(1.2, 3.0, fw)) * 0.9 + tuft * midT * 0.8 + blade * nearT * 0.9;
  // the tufts lusher and drier one from the next, not only lighter and darker
  diffuseColor.rgb = mix(diffuseColor.rgb, tuft < 0.0 ? uGrassLush : uGrassDry, min(1.0, abs(tuft) * 1.6) * midT * 0.45 * grass * (1.0 - 0.5 * gCover));
  float thin = smoothstep(0.62, 0.8, gNoise(p / 2.3 + 5.0)) * (1.0 - smoothstep(0.46, 1.15, fw));
  float bare = thin * grass * (1.0 - gCover * 0.5) * (0.35 + 0.65 * smoothstep(0.0, 0.25, distance(uGrass, uGrassDry)));
  diffuseColor.rgb = mix(diffuseColor.rgb, uSoil * (0.85 + 0.3 * mix(gNoise(p * 3.1), 0.5, smoothstep(0.06, 0.16, fw))), bare * 0.55);
  diffuseColor.rgb *= 1.0 + fine * (0.08 + 0.3 * grass);
}`);
  };
  mat.customProgramCacheKey = () => 'ground';
}

/** Crags and scree, by rule everywhere (docs/ART.md, Ground): ground steeper than about 45 degrees (a gorge's walls, an
 *  Alpine face, a sea cliff, the steepest cut) is bare rock, and between about 35 and 45 degrees the grass thins into
 *  scree and earth: the cover is painted from above, so on a face that steep it would be stretched into streaks. The
 *  rock is projected from all three sides and blended by the face's direction (triplanar), so it never stretches
 *  whichever way a face turns: broad blocks and faint, nearly straight strata, darker streaks running down where water
 *  goes, lighter and greyer patches of lichen; a bump from the same pattern breaks a long flat facet of the 30 m model
 *  into ledges and gullies, eased out with distance before it can shimmer. Over the cover, with the snow laid again on
 *  top where its slope holds it. A few noise lookups a pixel on the steep ground only, no texture, no draw; the world normal
 *  and position are weathered()'s varyings. */
function crags(mat: THREE.MeshLambertMaterial): void {
  const prev = mat.onBeforeCompile.bind(mat), prevKey = mat.customProgramCacheKey.bind(mat);
  groundDefaults();
  // the region's stone, eased as the train moves (src/render/regionlook.ts)
  const uniforms = { uCrag: GROUND.uRock, uScree: { value: mapColor('scree', '#8a8576') } };
  mat.onBeforeCompile = (s, r) => {
    prev(s, r);
    Object.assign(s.uniforms, uniforms);
    s.fragmentShader = s.fragmentShader.replace('void main() {', `uniform vec3 uCrag; uniform vec3 uScree;
float gCragSt = 0.0; float gCragH = 0.0;
// the rock's pattern on one plane: broad blocks, faint strata along the face, a fine grain close up
float cragPlane(vec2 q, float fw) {
  // (strata nearly straight and quiet: warped bands a few pixels tall read as the rings of a cut log)
  float warp = wxNoise(q / 60.0) * 2.5;
  float band = mix(wxNoise(vec2(q.x / 40.0, (q.y + warp) / 7.0)), 0.5, smoothstep(0.5, 1.4, fw));
  float block = wxNoise(q / 17.0) * 0.65 + mix(wxNoise(q / 6.0 + 5.0), 0.5, smoothstep(0.6, 1.5, fw)) * 0.35;
  // (the fine grain only close up: further off a busy fine noise reads as the rings of a cut log)
  float grain = mix(wxNoise(q / 1.3), 0.5, smoothstep(0.08, 0.26, fw));
  return band * 0.15 + block * 0.7 + grain * 0.15;
}
void main() {`).replace('#include <normal_fragment_begin>', `{
  // (after the grass's detail, the moor and the weather, all drawn at the specular map's include: their patterns are
  // painted from above, so on a face they'd stretch over the rock)
  vec3 n = normalize(vWxN);
  float steep = 1.0 - n.y, wet = clamp(gWater, 0.0, 1.0);
  float rockT = smoothstep(0.26, 0.42, steep) * (1.0 - wet), screeT = smoothstep(0.18, 0.3, steep) * (1.0 - wet);
  if (screeT > 0.0) {
    float fw = length(fwidth(vWxP));
    // triplanar: the pattern on each plane, weighted by how squarely the face looks along its axis
    vec3 w = pow(abs(n), vec3(4.0)); w /= (w.x + w.y + w.z);
    float hx = cragPlane(vWxP.zy, fw), hz = cragPlane(vWxP.xy, fw), hy = cragPlane(vWxP.xz, fw);
    float h = hx * w.x + hz * w.z + hy * w.y;
    // streaks running down where water goes (along the fall of the face), and lichen
    // (on the two side planes, like the rest: a coordinate along the face taken from the normal times the world
    // position swings through many cells as the normal bends, and draws the rings of a cut log)
    float sw = w.x / max(1e-4, w.x + w.z);
    float streak = smoothstep(0.45, 0.9, mix(wxNoise(vec2(vWxP.x / 6.0, vWxP.y / 45.0)), wxNoise(vec2(vWxP.z / 6.0, vWxP.y / 45.0)), sw)) * (1.0 - smoothstep(1.0, 3.0, fw));
    float lichen = smoothstep(0.55, 0.8, wxNoise(vWxP.xz / 13.0 + vWxP.y / 17.0));
    vec3 rock = uCrag * (0.84 + 0.3 * h) * (1.0 - 0.2 * streak);
    rock = mix(rock, mix(rock, vec3(dot(rock, vec3(0.33))) * 1.15, 0.6), lichen * 0.45);
    // a face cut through a wood keeps the wood's cover (its dark floor, painted from above: one even tone, so it doesn't
    // streak), the rock's pattern through it: the Landwasser's walls are wooded, not bare earth (20 December). Told
    // from the cover by its colour: green and dark (a field or grass is far lighter, and keeps its rock)
    vec3 base = diffuseColor.rgb; float lum = dot(base, vec3(0.333)), gr = base.g / max(1e-4, base.r + base.g + base.b);
    float woody = smoothstep(0.36, 0.42, gr) * (1.0 - smoothstep(0.045, 0.075, lum));
    rock = mix(rock, base * (0.75 + 0.5 * h), woody * 0.8);
    // scree: broken stone and earth, paler and finer, the grass thinning through it
    float bits = mix(wxNoise(vWxP.xz / 0.9), 0.5, smoothstep(0.25, 0.7, fw));
    vec3 scree = mix(diffuseColor.rgb * 0.85, uScree * (0.85 + 0.3 * bits), smoothstep(0.35, 0.65, wxNoise(vWxP.xz / 9.0) * 0.6 + screeT * 0.6));
    // the snow lies again on the scree and the rock that faces the sky, as on the ground round it (the weather's own
    // rule for how steep it holds, src/render/materials.ts weathered)
    scree = mix(scree, uSnowCol, gSnowLie); rock = mix(rock, uSnowCol, gSnowLie);
    diffuseColor.rgb = mix(diffuseColor.rgb, scree, screeT * (1.0 - rockT));
    diffuseColor.rgb = mix(diffuseColor.rgb, rock, rockT);
    gCragSt = max(rockT, screeT * 0.5) * (1.0 - smoothstep(25.0, 90.0, length(vViewPosition)));
    gCragH = h * (0.6 + 1.4 * rockT);
  }
}
#include <normal_fragment_begin>`).replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
// the ledges and gullies: a bump from the rock's own pattern (its screen-space slope tilts the normal), near only
if (gCragSt > 0.01) {
  vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
  float hdx = dFdx(gCragH), hdy = dFdy(gCragH);
  vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
  float det = dot(sx, r1);
  vec3 grad = sign(det) * (hdx * r1 + hdy * r2) * 0.6 * gCragSt;
  normal = normalize(abs(det) * normal - grad);
}`);
  };
  mat.customProgramCacheKey = () => prevKey() + '|crags3';
  mat.needsUpdate = true;
}

/** Moorland, by rule from the style packs (`moor.above`, src/sim/packs.ts; SURFACE.moor where the camera is): above
 *  that height the open ground turns to moor grass, heather and bracken in drifts, its edge wandering with a noise
 *  tens of metres up and down, never on what's paved, built or water. Drawn before the snow, so snow lies over it. */
function moorland(mat: THREE.MeshLambertMaterial): void {
  const prev = mat.onBeforeCompile.bind(mat), prevKey = mat.customProgramCacheKey.bind(mat);
  const uniforms = { uMoorAbove: SURFACE.moor, uMoorGrass: { value: mapColor('moor-grass', '#c9ae6e') }, uMoorHeather: { value: mapColor('moor-heather', '#6f4f4c') }, uMoorBracken: { value: mapColor('moor-bracken', '#a0683a') }, uMoorPeat: { value: mapColor('moor-peat', '#4d3d30') },
    uLand: LAND_TEX, uLandAt: LAND_AT, uBog: { value: mapColor('bog', '#6b6046') }, uBogPool: { value: mapColor('bog-pool', '#2f3a3c') }, uSparse: { value: mapColor('sparse', '#8e8a76') }, uRockC: { value: mapColor('cover-rock', '#77705f') } };
  mat.onBeforeCompile = (s, r) => {
    prev(s, r);
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = 'varying float vMoorY;\n' + s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvMoorY = (modelMatrix * vec4(transformed, 1.0)).y;');
    s.fragmentShader = 'varying float vMoorY;\nuniform float uMoorAbove; uniform vec3 uMoorGrass; uniform vec3 uMoorHeather; uniform vec3 uMoorBracken; uniform vec3 uMoorPeat;\nuniform sampler2D uLand; uniform vec3 uLandAt; uniform vec3 uBog; uniform vec3 uBogPool; uniform vec3 uSparse; uniform vec3 uRockC;\n' + s.fragmentShader.replace('#include <specularmap_fragment>', `{
  vec2 mp = vGroundXZ;
  float m = smoothstep(uMoorAbove, uMoorAbove + 70.0, vMoorY + (gNoise(mp / 140.0) - 0.5) * 70.0);
  // where the map is silent, CORINE's class here (src/render/landcover.ts), its edges ragged by a couple of cells
  vec2 luv = (mp + (vec2(gNoise(mp / 90.0), gNoise(mp / 90.0 + 5.3)) - 0.5) * 180.0 - uLandAt.xy) / uLandAt.z;
  float cls = (luv.x > 0.0 && luv.y > 0.0 && luv.x < 1.0 && luv.y < 1.0) ? floor(texture2D(uLand, luv).r * 255.0 + 0.5) : 0.0;
  float isMoor = float(cls == 1.0), isBog = float(cls == 2.0), isRock = float(cls == 3.0), isSparse = float(cls == 4.0), isRough = float(cls == 6.0);
  m = max(m, max(max(isMoor, isBog), max(isSparse * 0.9, max(isRock, isRough * 0.6))));
  if (m > 0.0) {
    vec3 moor = mix(uMoorGrass, uMoorHeather, smoothstep(0.35, 0.7, gNoise(mp / 55.0)));
    moor = mix(moor, uMoorBracken, smoothstep(0.62, 0.85, gNoise(mp / 27.0 + 3.1)) * 0.75);
    // dark peat hags and wet ground in patches, the moor's tawny straw between them
    moor = mix(moor, uMoorPeat, smoothstep(0.66, 0.86, gNoise(mp / 38.0 + 7.7)) * 0.8);
    // a bog: wetter, browner and flatter, with dark pools; bare rock grey; sparse ground the moor gone thin and stony
    moor = mix(moor, mix(uBog, uMoorPeat, smoothstep(0.5, 0.8, gNoise(mp / 21.0 + 2.2)) * 0.5), isBog * 0.65);
    moor = mix(moor, uBogPool, isBog * smoothstep(0.74, 0.8, gNoise(mp / 11.0 + 9.1)) * 0.85);
    moor = mix(moor, uRockC * (0.85 + 0.3 * gNoise(mp / 13.0)), isRock * 0.85);
    moor = mix(moor, uSparse, isSparse * 0.55);
    float open = 1.0 - clamp(gPaved + gWater, 0.0, 1.0);
    diffuseColor.rgb = mix(diffuseColor.rgb, moor * (0.9 + 0.2 * mix(gNoise(mp / 4.0), 0.5, smoothstep(0.8, 2.0, length(fwidth(mp))))), m * open * 0.85);
  }
}
#include <specularmap_fragment>`);
  };
  mat.customProgramCacheKey = () => prevKey() + '|moor3';
}

/** A block as drawn: its mesh, and its vertices' own heights, to sink and raise again. */
/** A point on a grid's cell as gridGeometry draws it (two triangles, split from its (1, 0) corner to its (0, 1)), from
 *  its corners' heights and where in it the point is (0..1 each way). */
function onCell(y00: number, y10: number, y01: number, y11: number, tx: number, tz: number): number {
  return tx + tz <= 1 ? y00 + (y10 - y00) * tx + (y01 - y00) * tz : y11 + (y01 - y11) * (1 - tx) + (y10 - y11) * (1 - tz);
}
interface Block { i: number; j: number; mesh: THREE.Mesh; y: Float32Array; m: number; off: number }
/** Blocks merged into one mesh, this many each way. */
const BLOCKS_MERGED = 2;
const BLOCK_SHOW = 3500, FAR_SHOW = 10000;   // m: the blocks and the far tiles drawn round the camera

/** The ground as drawn. */
export class TerrainLayer {
  readonly group = new THREE.Group();
  readonly material = new THREE.MeshLambertMaterial({ vertexColors: true });
  private blocks = new Map<string, Block>();
  private fineMeshes = new Map<string, THREE.Mesh>();
  private grass = mapColor('ground', '#66804a'); private bank = mapColor('ground-bank', '#6f6648');
  /** fine samples between the vertices drawn unless the caller says: 1 (every 2 m) on high, 2 (every 4 m) on low */
  private step: number;
  /** The block groups (BLOCKS_MERGED across), by key: their blocks' keys. */
  private groupKeys = new Map<string, string[]>();
  private groupMeshes = new Map<string, THREE.Mesh>();
  private farMeshes = new Map<string, THREE.Mesh>();
  private farDirty = new Set<string>();
  /** The heights the sky's openness is baked from (gridGeometry). */
  // the sky's openness reads the ground without the track bed's carving (openAt): the bed is metres wide where the horizon
  // is read 25 to 200 m off, and carving all 24 samples a vertex was most of the ground's cost (tier 0's settle, 14
  // December); the rails, the lineside and the roads still read heightAt, the formation winning
  private skyAt = (x: number, z: number) => this.h.openAt(x, z);
  /** Called with a box (x0, z0, x1, z1) whose ground as drawn changed (drawnAt): a fine tile shown, hidden or drawn at
   *  another step, a group of blocks drawn (src/render/buildings.ts sets the trees there on it again). */
  onDrawn: ((x0: number, z0: number, x1: number, z1: number) => void) | null = null;
  /** The ground at a point as it's drawn now: the fine tile's mesh at its step where one is shown, else its block's
   *  (carved at its vertices only, so across a cell beside a cutting it lies lower than heightAt's), else the base. What
   *  stands on the ground stands on this (19 December: by the Jura's tunnels the trees took the cutting's lip from
   *  heightAt and hung up to 8.6 m over the blocks' ground ahead of the train). */
  drawnAt(x: number, z: number): number {
    const h = this.h, F = h.fineSize, fk = `${Math.floor(x / F)}_${Math.floor(z / F)}`, st = this.fineMeshes.has(fk) ? this.fineSteps.get(fk) : undefined, g = st ? h.fine.get(fk) : undefined;
    if (g && st) {
      const c = g.cell * st, m = Math.floor((g.n - 1) / st), fx = Math.min(m - 1e-4, Math.max(0, (x - g.x0) / c)), fz = Math.min(m - 1e-4, Math.max(0, (z - g.z0) / c));
      const a = Math.floor(fx), b = Math.floor(fz), tx = fx - a, tz = fz - b, at = (i: number, j: number) => g.v[j * st * g.n + i * st]!;
      return onCell(at(a, b), at(a + 1, b), at(a, b + 1), at(a + 1, b + 1), tx, tz);
    }
    const N = h.nearSize, B = this.blocks.get(`${Math.floor(x / N)},${Math.floor(z / N)}`);
    if (B) {
      const cell = N / (B.m - 1), fx = Math.min(B.m - 1.0001, Math.max(0, (x - B.i * N) / cell)), fz = Math.min(B.m - 1.0001, Math.max(0, (z - B.j * N) / cell));
      const a = Math.floor(fx), b = Math.floor(fz), tx = fx - a, tz = fz - b, k = b * B.m + a, y = B.y;
      return onCell(y[k]!, y[k + 1]!, y[k + B.m]!, y[k + B.m + 1]!, tx, tz);
    }
    return h.heightAt(x, z);
  }
  constructor(readonly h: Heights, quality: 'high' | 'low') {
    this.step = quality === 'high' ? 1 : 2;
    this.group.name = 'terrain';
    groundDetail(this.material); moorland(this.material); weathered(this.material, { steep: true }); crags(this.material); skyShade(this.material);
    this.addBlocks([...h.near.keys()]);
    h.onAdd = (far, near) => { for (const k of far) if (this.farMeshes.has(k)) this.farDirty.add(k); this.addBlocks(near); };
  }
  /** Blocks come in (at first, or streamed in later): into their groups, a group already drawn drawn again. */
  private addBlocks(keys: string[]): void {
    for (const key of keys) {
      const [i, j] = key.split(',').map(Number) as [number, number], gk = `${Math.floor(i / BLOCKS_MERGED)},${Math.floor(j / BLOCKS_MERGED)}`;
      const list = this.groupKeys.get(gk); if (list) { if (!list.includes(key)) list.push(key); } else this.groupKeys.set(gk, [key]);
      if (this.groupMeshes.has(gk)) this.dropGroup(gk, this.groupKeys.get(gk)!);
    }
  }
  /** Build the ground round a point and drop what's far off (a long line's base has thousands of blocks and far tiles):
   *  the blocks within BLOCK_SHOW, the far tiles within FAR_SHOW (the camera sees 9 km), each far tile with holes where
   *  its blocks are drawn. Cheap when nothing changes. */
  /** How many blocks' groups and far tiles the last update built. */
  built = 0;
  update(x: number, z: number, until = Infinity, force = true): boolean {
    // (nearest first, and only while there's time this frame, `until` by performance.now(): after a jump the ground round
    // the new place is many groups and far tiles, built across frames instead of in one long one; the first is built
    // whatever the time when `force` (the ground has waited long enough, src/render/world.ts FORCED), so it moves on however slow the device;
    // false while some are left for the next frame)
    const h = this.h, G = h.nearSize * BLOCKS_MERGED, todo: [number, () => void][] = [];
    for (const [gk, keys] of this.groupKeys) {
      const [gi, gj] = gk.split(',').map(Number) as [number, number], d = Math.hypot(Math.max(gi * G - x, 0, x - (gi + 1) * G), Math.max(gj * G - z, 0, z - (gj + 1) * G));
      if (d < BLOCK_SHOW && !this.groupMeshes.has(gk)) todo.push([d, () => this.buildGroup(gk, keys)]);
      else if (d > BLOCK_SHOW + 800 && this.groupMeshes.has(gk)) this.dropGroup(gk, keys);
    }
    todo.sort((a, b) => a[0] - b[0]);
    let built = 0, done = true; this.built = 0;
    for (const [, build] of todo) { if ((built > 0 || !force) && performance.now() > until) { done = false; break; } build(); built++; }
    // (the far tiles after the blocks, whose holes they're cut with, gathered once the blocks are in: a block group built
    // marks the far tiles under it; one left dirty stays dirty for the next frame)
    const F = h.farSize, far: [number, string, Grid][] = [];
    for (const [key, g] of h.far) {
      const d = Math.hypot(Math.max(g.x0 - x, 0, x - g.x0 - F), Math.max(g.z0 - z, 0, z - g.z0 - F)), have = this.farMeshes.get(key);
      if (d < FAR_SHOW && (!have || this.farDirty.has(key))) far.push([d, key, g]);
      else if (d > FAR_SHOW + 2000 && have) { this.group.remove(have); have.geometry.dispose(); this.farMeshes.delete(key); }
    }
    far.sort((a, b) => a[0] - b[0]);
    const left = new Set<string>();
    for (const [, key, g] of far) { if (!done || ((built > 0 || !force) && performance.now() > until)) { done = false; if (this.farDirty.has(key)) left.add(key); continue; } this.buildFar(key, g); built++; }
    this.farDirty = left;
    this.built = built;
    return done;
  }
  /** The far tiles a block group overlaps, to draw again with their holes. */
  private dirtyFar(gk: string): void {
    const [gi, gj] = gk.split(',').map(Number) as [number, number], G = this.h.nearSize * BLOCKS_MERGED, F = this.h.farSize;
    for (let i = Math.floor(gi * G / F); i <= Math.floor(((gi + 1) * G - 0.01) / F); i++) for (let j = Math.floor(gj * G / F); j <= Math.floor(((gj + 1) * G - 0.01) / F); j++) if (this.farMeshes.has(`${i},${j}`)) this.farDirty.add(`${i},${j}`);
  }
  private buildFar(key: string, g: Grid): void {
    const h = this.h, d = h.data, per = h.farSize / h.nearSize, cellsPerBlock = h.nearSize / d.farCell;
    const ti = Math.round(g.x0 / h.farSize), tj = Math.round(g.z0 / h.farSize);
    const geo = gridGeometry(g, 1, this.grass, this.bank, -FAR_DROP, (a, b) => this.blocks.has(`${ti * per + Math.floor(a / cellsPerBlock)},${tj * per + Math.floor(b / cellsPerBlock)}`), this.skyAt);
    const was = this.farMeshes.get(key); if (was) { this.group.remove(was); was.geometry.dispose(); }
    const mesh = new THREE.Mesh(geo, this.material); mesh.name = 'ground-far'; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
    this.group.add(mesh); this.farMeshes.set(key, mesh);
  }
  /** A group of blocks merged into one mesh (fewer draw calls); each remembers where its vertices start. */
  private buildGroup(gk: string, keys: string[]): void {
    const h = this.h, list = keys.map(key => { const [i, j] = key.split(',').map(Number) as [number, number]; return [key, i, j, gridGeometry(h.carvedBlock(h.near.get(key)!), 1, this.grass, this.bank, 0, undefined, this.skyAt)] as const; });
    const geo = mergeGeometries(list.map(l => l[3])) ?? list[0]![3];
    if (list.length > 1) for (const l of list) l[3].dispose();
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, this.material); mesh.name = 'ground-block'; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
    this.group.add(mesh); this.groupMeshes.set(gk, mesh);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    let off = 0;
    for (const [key, i, j] of list) {
      const m = h.near.get(key)!.n;
      const y = Float32Array.from({ length: m * m }, (_, k) => pos.getY(off + k));
      this.blocks.set(key, { i, j, mesh, y, m, off }); off += m * m;
    }
    // sunk under the fine tiles already drawn over it
    const [gi, gj] = gk.split(',').map(Number) as [number, number], G = h.nearSize * BLOCKS_MERGED, Fs = h.fineSize;
    this.onDrawn?.(gi * G, gj * G, (gi + 1) * G, (gj + 1) * G);
    for (const fk of this.fineMeshes.keys()) { const [fi, fj] = fk.split('_').map(Number) as [number, number]; if ((fi + 1) * Fs >= gi * G && fi * Fs <= (gi + 1) * G && (fj + 1) * Fs >= gj * G && fj * Fs <= (gj + 1) * G) this.resink(fi * Fs, fj * Fs); }
    this.dirtyFar(gk);
  }
  /** The block groups drawn over these blocks drawn again at once (the tracks under them streamed in after them). */
  redrawGroups(gks: Iterable<string>): void {
    for (const gk of gks) { const ks = this.groupKeys.get(gk); if (ks && this.groupMeshes.has(gk)) { this.dropGroup(gk, ks); this.buildGroup(gk, ks); } }
  }
  /** The group a block is drawn in, when new track or rail beside the block could change it: null while the group isn't
   *  drawn (it's carved as it is when it's built) or where no formation or water reaches the block (carvedBlock leaves
   *  it as it is). */
  drawnGroup(key: string): string | null {
    const g = this.h.near.get(key), F = this.h.formation; if (!g || !F) return null;
    const [i, j] = key.split(',').map(Number) as [number, number], gk = `${Math.floor(i / BLOCKS_MERGED)},${Math.floor(j / BLOCKS_MERGED)}`;
    if (!this.groupMeshes.has(gk)) return null;
    const S = g.cell * (g.n - 1), r = g.cell / 3;
    return F.any(g.x0 - r, g.z0 - r, g.x0 + S + r, g.z0 + S + r) ? gk : null;
  }
  private dropGroup(gk: string, keys: string[]): void {
    const mesh = this.groupMeshes.get(gk); if (!mesh) return;
    this.group.remove(mesh); mesh.geometry.dispose(); this.groupMeshes.delete(gk);
    for (const k of keys) this.blocks.delete(k);
    this.dirtyFar(gk);
  }
  get drawn(): { blocks: number; far: number } { return { blocks: this.groupMeshes.size, far: this.farMeshes.size }; }
  /** Draw a fine tile whose samples are in (Heights.addFine), every `step` samples (1, every 2 m, near the camera; 2
   * further off), and sink the blocks' ground under it. Drawn again if it was at another step, or `again` (its samples
   * carved anew). */
  showFine(key: string, step = this.step, again = false): boolean {
    const g = this.h.fine.get(key); if (!g) return false;
    // a coarser tile (between a long line's towns) at as near the same spacing as its samples allow
    if (g.n < this.h.fineN) step = Math.max(1, Math.round(step * (g.n - 1) / (this.h.fineN - 1)));
    const was = this.fineMeshes.get(key);
    if (was && this.fineSteps.get(key) === step && !again) return false;
    const mesh = new THREE.Mesh(gridGeometry(g, step, this.grass, this.bank, 0, undefined, this.skyAt), this.material);
    mesh.name = 'ground-fine'; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
    if (was) { this.group.remove(was); was.geometry.dispose(); }
    this.group.add(mesh); this.fineMeshes.set(key, mesh); this.fineSteps.set(key, step);
    if (!was) this.resink(g.x0, g.z0);
    this.onDrawn?.(g.x0, g.z0, g.x0 + this.h.fineSize, g.z0 + this.h.fineSize);
    return true;
  }
  private fineSteps = new Map<string, number>();
  /** Take a fine tile away, and raise the blocks' ground under it again. */
  hideFine(key: string): void {
    const mesh = this.fineMeshes.get(key); if (!mesh) return;
    this.group.remove(mesh); mesh.geometry.dispose(); this.fineMeshes.delete(key); this.fineSteps.delete(key);
    const [i, j] = key.split('_').map(Number) as [number, number], F = this.h.fineSize; this.resink(i * F, j * F);
    this.onDrawn?.(i * F, j * F, (i + 1) * F, (j + 1) * F);
  }
  get fineShown(): number { return this.fineMeshes.size; }
  /** Sink or raise each block vertex on a fine tile (its edges too): sunk while every fine tile touching it is drawn. */
  private resink(x0: number, z0: number): void {
    const F = this.h.fineSize, N = this.h.nearSize, cell = this.h.data.cell, e = 0.01;
    const drawn = (x: number, z: number) => this.fineMeshes.has(`${Math.floor(x / F)}_${Math.floor(z / F)}`);
    for (let bi = Math.floor((x0 - e) / N); bi <= Math.floor((x0 + F + e) / N); bi++) for (let bj = Math.floor((z0 - e) / N); bj <= Math.floor((z0 + F + e) / N); bj++) {
      const B = this.blocks.get(`${bi},${bj}`); if (!B) continue;
      const pos = B.mesh.geometry.attributes.position as THREE.BufferAttribute; let changed = false;
      for (let b = 0; b < B.m; b++) for (let a = 0; a < B.m; a++) {
        const x = bi * N + a * cell, z = bj * N + b * cell;
        if (x < x0 - e || x > x0 + F + e || z < z0 - e || z > z0 + F + e) continue;
        const sunk = drawn(x - e, z - e) && drawn(x + e, z - e) && drawn(x - e, z + e) && drawn(x + e, z + e);
        const k = b * B.m + a, y = B.y[k]! - (sunk ? SINK : 0);
        if (pos.getY(B.off + k) !== y) { pos.setY(B.off + k, y); changed = true; }
      }
      if (changed) { pos.needsUpdate = true; B.mesh.geometry.computeBoundingSphere(); }
    }
  }
  dispose(): void {
    this.group.traverse(o => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
    this.material.dispose();
  }
}
