// Boundaries by rule, for every square, built or made at runtime (docs/DESIGN.md, The world): the field edges no hedge
// or mapped barrier already follows get the region's kind (its style pack's `build.bounds`: post-and-wire in lowland
// England, dry-stone walls above `upland.from` m, open fields in France and Germany, rail fences in the Alps), and the
// houses near the line get gardens: back fences to the next building or street (split between a terrace's plots and a
// pair of semis), front walls, railings or hedges at the pavement with a gate's gap, and now and then a shed. Every
// choice a hash of where it is, so a square looks the same every journey. Plain data: nothing here draws
// (src/render/buildings.ts does, one merged mesh a chunk).
import type { Bound, Hedge, Piece, WorldSquare } from './tiles.ts';
import { inside as pointIn, lineInRing } from '../canopy-rule.ts';

/** A boundary's kind (the B lines' letters, tools/line/bounds.mjs, and the packs'): h a hedge, e a hedge on a bank
 *  (bocage), d a dry-stone wall, s a mortared stone wall, b a brick wall, n a rendered wall, r a retaining wall, w a wall
 *  of the region's usual kind, p a close-board fence, j a Jägerzaun (crossed laths), l post-and-rail, f post-and-wire, c
 *  chain-link or mesh, i iron railings, k a concrete wall (a railway's), t a field's five-bar gate, y a stile, v a kissing
 *  gate, g a fence of the region's usual kind; '-' none. */
export type BoundKind = 'h' | 'e' | 'd' | 's' | 'b' | 'n' | 'r' | 'w' | 'p' | 'j' | 'l' | 'f' | 'c' | 'i' | 'k' | 't' | 'y' | 'v' | 'g';
/** Each kind's usual height, m (src/world/build/rules.ts; a front wall is lower: FRONT_H). */
import { BOUND_H } from '../../world/build/rules.ts';
import { clearOfTrack } from '../../world/build/geometry.ts';
const FRONT_H: Record<string, number> = { b: 0.9, n: 1.0, s: 0.9, d: 1.0, h: 1.2, i: 1.1, p: 1.0, j: 0.9, l: 1.0, w: 0.9 };

type Weights = Record<string, number>;
interface Garden { back?: Weights; divide?: Weights; front?: Weights; shed?: number }
/** A house's era by its form, where the data gives no date: a terrace the oldest (before 1919 in Britain: brick yard
 *  walls, low front walls and railings), a pair of semis or a hipped house between the wars (privet in front). Any other
 *  house has none and takes the garden's own mix: most are outlines OSM hasn't told apart (a pair of semis drawn as one
 *  house as often as a detached one), so nothing says they're newer. The packs say what each era's gardens are. */
export type Era = 'old' | 'between';
export const eraOf = (p: Pick<Piece, 'kind' | 'roof'>): Era | null => p.kind === 't' ? 'old' : p.kind === 's' || p.roof === 'h' ? 'between' : null;
/** A region's boundaries (BuildStyle.bounds, src/sim/packs.ts). */
export interface BoundStyle {
  /** Field edges with nothing mapped or grown along them, kind to weight ('-' for none). */
  field?: Weights;
  /** Above `from` m the field edges take these instead (dry-stone walls on the Pennines), and a mapped wall of no
   *  stated kind is `wall` (dry-stone). */
  upland?: { from: number; field: Weights; wall?: string };
  /** Gardens: the back fence, the dividers between plots (the back's if not given), the front at the pavement, and the
   *  share of back gardens with a shed; and by the houses' era (eraOf), any of those again, over the garden's own. */
  garden?: Garden & { eras?: Partial<Record<Era, Garden>> };
  /** What a mapped fence or wall of no stated kind is here (g and w). */
  fence?: string; wall?: string;
  /** A hedgerow tree every so many metres along a hedge laid by rule (the pack's fields.treeEvery, set by the caller). */
  treeEvery?: number;
  /** Where a path crosses a boundary with nothing mapped there (a G line's x): s a stile, k a kissing gate, g a gate,
   *  '-' a gap, by weight. A gap where none is given. */
  crossing?: Weights;
}
/** Lowland Britain's, where no pack says. */
export const BOUNDS_GB: BoundStyle = { field: { f: 6, l: 1, '-': 3 }, upland: { from: 200, field: { d: 7, f: 2, '-': 1 }, wall: 'd' }, crossing: { s: 5, k: 3, g: 1, '-': 1 }, garden: { back: { p: 8, b: 1, h: 1 }, front: { b: 5, h: 3, i: 2, '-': 2 }, shed: 0.25, eras: {old: {back: {b: 6, p: 3, h: 1}, divide: {b: 6, p: 4}, front: {b: 5, i: 3, h: 1, '-': 1}, shed: 0.1}, between: {back: {p: 6, h: 2, c: 1, b: 1}, divide: {p: 5, h: 3, c: 2}, front: {h: 5, b: 3, i: 1, '-': 1}, shed: 0.3}} }, fence: 'p', wall: 'b' };

const hash = (a: number, b: number, k: number): number => { const s = Math.sin(a * 12.9898 + b * 78.233 + k * 37.719) * 43758.5453; return s - Math.floor(s); };
const pick = (w: Weights | undefined, r: number): string => {
  if (!w) return '-';
  let sum = 0; for (const v of Object.values(w)) sum += v;
  let t = r * sum; for (const [k, v] of Object.entries(w)) { t -= v; if (t <= 0) return k; }
  return '-';
};
/** The kind a mapped boundary of the region's usual kind takes (g and w resolved by the pack; a wall on the uplands
 *  by its upland kind, given the ground's height there). */
export const resolveKind = (k: string, st: BoundStyle, y = -Infinity): string => k === 'g' ? st.fence ?? 'p' : k === 'w' ? (st.upland?.wall && y >= st.upland.from ? st.upland.wall : st.wall ?? 'b') : k;

/** A grid of segments, to ask what's near a point. */
class SegGrid {
  private cells = new Map<string, number[]>(); private segs: number[] = [];
  constructor(private cell: number) {}
  add(ax: number, az: number, bx: number, bz: number, w = 0): void {
    const i = this.segs.length; this.segs.push(ax, az, bx, bz, w);
    const c = this.cell, x0 = Math.floor(Math.min(ax, bx) / c), x1 = Math.floor(Math.max(ax, bx) / c), z0 = Math.floor(Math.min(az, bz) / c), z1 = Math.floor(Math.max(az, bz) / c);
    for (let a = x0; a <= x1; a++) for (let b = z0; b <= z1; b++) { const k = `${a},${b}`; let l = this.cells.get(k); if (!l) this.cells.set(k, l = []); l.push(i); }
  }
  /** The distance from (x, z) to the nearest segment's edge (less its half width) within `r`, else Infinity. */
  near(x: number, z: number, r: number): number {
    const c = this.cell, s = this.segs; let best = Infinity;
    for (let a = Math.floor((x - r) / c); a <= Math.floor((x + r) / c); a++) for (let b = Math.floor((z - r) / c); b <= Math.floor((z + r) / c); b++) for (const i of this.cells.get(`${a},${b}`) ?? []) {
      const ax = s[i]!, az = s[i + 1]!, dx = s[i + 2]! - ax, dz = s[i + 3]! - az, L = dx * dx + dz * dz || 1e-9, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L));
      best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t) - s[i + 4]! / 2);
    }
    return best;
  }
}

/** What's needed to lay them: the region's style at a point, the ground's height, and whether a point is near enough
 *  the line to be worth it. */
export interface BoundsCtx { styleAt(x: number, z: number): BoundStyle; heightAt(x: number, z: number): number; near(x: number, z: number): boolean;
  /** How far a point is from the line's nearest track, m: a garden stops at the railway's edge (RAIL_EDGE). */
  rail(x: number, z: number): number }
/** m from the nearest track: the railway's land (the formation, its ditches and lineside), which no garden crosses. */
export const RAIL_EDGE = 10;
/** A vineyard's rows: m apart, and the longest length drawn as one piece. */
const VINE_ROW = 2.5, VINE_LEN = 20;
/** A field's gate: its width (m), and how near a street its edge must be to have one. */
const GATE = 3.6, GATE_ROAD = 15;
/** m from the nearest track: a fence of no stated kind this near is the railway's own (RAIL_FENCE), not a garden's. */
export const RAIL_NEAR = 25, RAIL_FENCE = 'c';
/** Open land a garden doesn't run into (mapped grass, woods, scrub, water, pitches, cemeteries: the cover classes). */
const OPEN = new Set(['p', 'w', 's', 'a', 'h', 'g']);

const line = (...p: number[]) => Float32Array.from(p);

/** The square's boundaries by rule, and the sheds in its gardens. */
export function ruleBounds(sq: WorldSquare, ctx: BoundsCtx): { bounds: Bound[]; sheds: Piece[]; trees: number[]; vines: number[] } {
  const out: Bound[] = [], sheds: Piece[] = [], trees: number[] = [], vines: number[] = [];
  // what's there already: hedges, mapped barriers, streets
  const have = new SegGrid(20), streets = new SegGrid(25);
  // the map's water (its lakes and the sea): no field edge, fence or hedgerow tree stands in it (a field reaching into a
  // lagoon or a loch is painted under the water, coverOrder; its edges stood in it as lines)
  const wet = sq.cover.filter(c => c.cls === 'a' || c.cls === 'u').map(c => { let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (let k = 0; k < c.pts.length; k += 2) { x0 = Math.min(x0, c.pts[k]!); x1 = Math.max(x1, c.pts[k]!); z0 = Math.min(z0, c.pts[k + 1]!); z1 = Math.max(z1, c.pts[k + 1]!); } return { r: c.pts, x0, x1, z0, z1 }; });
  const dry = (x: number, z: number): number => wet.some(w => x >= w.x0 && x <= w.x1 && z >= w.z0 && z <= w.z1 && pointIn(w.r, x, z)) ? 0 : ctx.rail(x, z);
  const addLine = (g: SegGrid, pts: Float32Array, w = 0) => { for (let k = 2; k < pts.length; k += 2) g.add(pts[k - 2]!, pts[k - 1]!, pts[k]!, pts[k + 1]!, w); };
  for (const h of sq.hedges as Hedge[]) addLine(have, h.pts);
  for (const b of sq.bounds ?? []) addLine(have, b.pts);
  for (const c of sq.cover) if (c.cls === 'r') addLine(streets, c.pts, c.w);
  // the open land mapped round the houses (a railway's lineside is often mapped as grass or scrub)
  const open = sq.cover.filter(c => OPEN.has(c.cls)).map(c => { let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (let k = 0; k < c.pts.length; k += 2) { x0 = Math.min(x0, c.pts[k]!); x1 = Math.max(x1, c.pts[k]!); z0 = Math.min(z0, c.pts[k + 1]!); z1 = Math.max(z1, c.pts[k + 1]!); } return { pts: c.pts, x0, x1, z0, z1 }; });
  const inOpen = (x: number, z: number): boolean => {
    for (const o of open) {
      if (x < o.x0 || x > o.x1 || z < o.z0 || z > o.z1) continue;
      let ins = false; const p = o.pts;
      for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) { const zi = p[i + 1]!, zj = p[j + 1]!; if ((zi > z) !== (zj > z) && x < (p[j]! - p[i]!) * (z - zi) / (zj - zi) + p[i]!) ins = !ins; }
      if (ins) return true;
    }
    return false;
  };
  // ---- field edges ----
  // (each stopping at the railway's land, RAIL_EDGE: a field mapped across the line had its edge stand on the track as a
  // row of bushes, Dublin to Cork past Thurles, 15 December)
  const edges: Bound[] = [];
  const seen = new Set<string>(), q = (v: number) => Math.round(v * 2);
  for (const c of sq.cover) {
    if (c.cls !== 'f') continue;
    const p = c.pts, n = p.length / 2;
    // the field's gate: in its edge whose middle is nearest a street (within GATE_ROAD m), if it's 8 m or longer
    let gateAt = -1, gd = GATE_ROAD;
    for (let k = 0; k < n; k++) {
      const ax = p[k * 2]!, az = p[k * 2 + 1]!, bx = p[((k + 1) % n) * 2]!, bz = p[((k + 1) % n) * 2 + 1]!;
      if (Math.hypot(bx - ax, bz - az) < 8) continue;
      const d = streets.near((ax + bx) / 2, (az + bz) / 2, GATE_ROAD); if (d < gd) { gd = d; gateAt = k; }
    }
    for (let k = 0; k < n; k++) {
      const ax = p[k * 2]!, az = p[k * 2 + 1]!, bx = p[((k + 1) % n) * 2]!, bz = p[((k + 1) % n) * 2 + 1]!, L = Math.hypot(bx - ax, bz - az);
      if (L < 8) continue;
      const key = q(ax) < q(bx) || (q(ax) === q(bx) && q(az) < q(bz)) ? `${q(ax)},${q(az)},${q(bx)},${q(bz)}` : `${q(bx)},${q(bz)},${q(ax)},${q(az)}`;
      if (seen.has(key)) continue; seen.add(key);
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      if (!ctx.near(mx, mz)) continue;
      // something already follows it (a hedge, a mapped wall), or it's a street's verge
      let covered = 0, road = 0;
      for (const t of [0.2, 0.5, 0.8]) { const x = ax + (bx - ax) * t, z = az + (bz - az) * t; if (have.near(x, z, 4) < 3) covered++; if (streets.near(x, z, 12) < 3) road++; }
      if (covered >= 2 || road >= 2) continue;
      const st = ctx.styleAt(mx, mz), up = st.upland && ctx.heightAt(mx, mz) >= st.upland.from;
      const r = hash(Math.round(mx), Math.round(mz), 3), kind = resolveKind(pick(up ? st.upland!.field : st.field, r), st);
      if (kind === '-') continue;
      const bh = (BOUND_H[kind] ?? 1.2) * (0.9 + hash(Math.round(mz), Math.round(mx), 4) * 0.2);
      if (k === gateAt) {
        // a five-bar gate (GATE m) in the middle of the edge, the boundary either side of it
        const t0 = 0.5 - GATE / 2 / L, t1 = 0.5 + GATE / 2 / L, gx0 = ax + (bx - ax) * t0, gz0 = az + (bz - az) * t0, gx1 = ax + (bx - ax) * t1, gz1 = az + (bz - az) * t1;
        edges.push({ kind, h: bh, pts: line(ax, az, gx0, gz0) }, { kind, h: bh, pts: line(gx1, gz1, bx, bz) }, { kind: 't', h: 1.15, pts: line(gx0, gz0, gx1, gz1) });
      } else edges.push({ kind, h: bh, pts: line(ax, az, bx, bz) });
      // a hedgerow's trees, every so many metres along it (the pack's fields.treeEvery), each its own height and spread
      if (kind === 'h' || kind === 'e') {
        const every = st.treeEvery ?? 50;
        for (let q = every * (0.3 + hash(Math.round(ax), Math.round(az), 9) * 0.6); q < L; q += every * (0.7 + hash(Math.round(q), Math.round(ax + az), 10) * 0.6)) {
          const x = ax + (bx - ax) * q / L, z = az + (bz - az) * q / L, u = hash(Math.round(x * 3), Math.round(z * 3), 11);
          if (dry(x, z) < RAIL_EDGE) continue;
          trees.push(x, z, 9 + u * 7, 3 + hash(Math.round(z * 3), Math.round(x * 3), 12) * 2);
        }
      }
    }
  }
  for (const e of clearOfTrack(edges, dry, RAIL_EDGE)) out.push(e);
  // ---- gardens ----
  const pieceCells = new Map<string, number[]>(), PC = 25;
  sq.pieces.forEach((p, i) => {
    const R = Math.hypot(p.w, p.d) / 2;
    for (let a = Math.floor((p.x - R) / PC); a <= Math.floor((p.x + R) / PC); a++) for (let b = Math.floor((p.z - R) / PC); b <= Math.floor((p.z + R) / PC); b++) { const k = `${a},${b}`; let l = pieceCells.get(k); if (!l) pieceCells.set(k, l = []); l.push(i); }
  });
  const inBuilding = (x: number, z: number, self: number): boolean => {
    for (const i of pieceCells.get(`${Math.floor(x / PC)},${Math.floor(z / PC)}`) ?? []) {
      if (i === self) continue; const p = sq.pieces[i]!;
      if (p.ring) { if (x >= p.x - p.w / 2 - 0.5 && x <= p.x + p.w / 2 + 0.5 && z >= p.z - p.d / 2 - 0.5 && z <= p.z + p.d / 2 + 0.5) return true; continue; }
      const dx = x - p.x, dz = z - p.z, u = dx * Math.cos(p.yaw) + dz * Math.sin(p.yaw), v = -dx * Math.sin(p.yaw) + dz * Math.cos(p.yaw);
      if (Math.abs(u) <= p.w / 2 + 0.5 && Math.abs(v) <= p.d / 2 + 0.5) return true;
    }
    return false;
  };
  sq.pieces.forEach((p, i) => {
    if (p.ring || (p.kind !== 't' && p.kind !== 's' && p.kind !== 'h') || p.w < 4 || p.d < 4 || !ctx.near(p.x, p.z)) return;
    const st = ctx.styleAt(p.x, p.z), g0 = st.garden; if (!g0) return;
    const era = eraOf(p), g: Garden = era ? { ...g0, ...g0.eras?.[era] } : g0;
    const ux = Math.cos(p.yaw), uz = Math.sin(p.yaw), nx = -uz, nz = ux;
    // the front: the side the data says, else the side nearer a street
    let f: number = p.front;
    const sd = (s: number) => streets.near(p.x + nx * s * (p.d / 2 + 3), p.z + nz * s * (p.d / 2 + 3), 40);
    if (!f) f = sd(1) <= sd(-1) ? 1 : -1;
    const bx = -nx * f, bz = -nz * f, mx = p.x + bx * p.d / 2, mz = p.z + bz * p.d / 2, hw = p.w / 2;
    const plots = p.kind === 't' ? Math.max(1, Math.round(p.w / 5.5)) : p.kind === 's' ? 2 : 1;
    const r0 = hash(Math.round(p.x * 3), Math.round(p.z * 3), 5);
    // the back garden: out from the back wall until a building or a street, at most a terrace's 12 m, a semi's 18, a
    // house's 22
    const dmax = p.kind === 't' ? 12 : p.kind === 's' ? 18 : 22;
    let D = 0;
    for (let s = 1; s <= dmax; s++) {
      let stop = false;
      // a building, a street, the railway's edge, a boundary already mapped or grown there (the railway's own fence), or
      // mapped open land (the lineside's grass and scrub, a park)
      for (const a of [-hw + 0.6, 0, hw - 0.6]) { const x = mx + bx * s + ux * a, z = mz + bz * s + uz * a; if (inBuilding(x, z, i) || streets.near(x, z, 10) < 1 || ctx.rail(x, z) < RAIL_EDGE || have.near(x, z, 3) < 0.8 || inOpen(x, z)) { stop = true; break; } }
      if (stop) break; D = s;
    }
    D -= 1;
    if (D >= 3) {
      const kind = resolveKind(pick(g.back, r0), st), dk = resolveKind(pick(g.divide ?? g.back, r0), st);
      const ax = mx - ux * hw, az = mz - uz * hw, cx = mx + ux * hw, cz = mz + uz * hw;
      if (kind !== '-') out.push({ kind, h: BOUND_H[kind] ?? 1.5, pts: line(ax, az, ax + bx * D, az + bz * D, cx + bx * D, cz + bz * D, cx, cz) });
      if (dk !== '-') for (let k = 1; k < plots; k++) { const a = -hw + p.w * k / plots, x = mx + ux * a, z = mz + uz * a; out.push({ kind: dk, h: BOUND_H[dk] ?? 1.5, pts: line(x, z, x + bx * D, z + bz * D) }); }
      // now and then a shed at the bottom of a plot
      if (D >= 7 && g.shed) for (let k = 0; k < plots; k++) {
        if (hash(Math.round(p.x * 5) + k, Math.round(p.z * 5), 6) >= g.shed) continue;
        const a = -hw + p.w * (k + 0.5) / plots + (hash(k, Math.round(p.x), 7) - 0.5) * Math.max(0, p.w / plots - 3), x = mx + ux * a + bx * (D - 1.4), z = mz + uz * a + bz * (D - 1.4);
        sheds.push({ x, z, w: 2.4, d: 1.8, yaw: p.yaw, h: 2.1, roof: 'f', wall: 'm', top: 'f', flags: 1, kind: 'i', lift: 0, rise: 0, front: 0, ring: null });
      }
    }
    // the front: at the pavement, if the house stands back from it, a gate's gap in each plot's
    const fx = p.x + nx * f * p.d / 2, fz = p.z + nz * f * p.d / 2, Df = streets.near(fx + nx * f * 0.5, fz + nz * f * 0.5, 14) + 0.5 - 0.6;
    if (Df >= 1.2 && Df <= 12 && ctx.rail(fx + nx * f * Df, fz + nz * f * Df) >= RAIL_EDGE) {
      const kind = resolveKind(pick(g.front, hash(Math.round(p.z * 3), Math.round(p.x * 3), 8)), st);
      if (kind !== '-') for (let k = 0; k < plots; k++) {
        const a0 = -hw + p.w * k / plots + 0.15, a1 = -hw + p.w * (k + 1) / plots - 1.1; if (a1 - a0 < 1.5) continue;
        const ox = nx * f * Df, oz = nz * f * Df;
        out.push({ kind, h: FRONT_H[kind] ?? 1, pts: line(fx + ux * a0 + ox, fz + uz * a0 + oz, fx + ux * a1 + ox, fz + uz * a1 + oz) });
      }
    }
  });
  // ---- vineyards: their rows, VINE_ROW m apart along the area's longest side, each in lengths of VINE_LEN m at most,
  // only near the line (ctx.near) and clear of its railway land ----
  for (const c of sq.cover) {
    if (c.cls !== 'V' || c.w !== 0) continue;
    const r = c.pts; let best = 0, ux = 1, uz = 0;
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) { const ex = r[i]! - r[j]!, ez = r[i + 1]! - r[j + 1]!, L = Math.hypot(ex, ez); if (L > best) { best = L; ux = ex / L; uz = ez / L; } }
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (let k = 0; k < r.length; k += 2) { x0 = Math.min(x0, r[k]!); x1 = Math.max(x1, r[k]!); z0 = Math.min(z0, r[k + 1]!); z1 = Math.max(z1, r[k + 1]!); }
    if (!ctx.near((x0 + x1) / 2, (z0 + z1) / 2) && !ctx.near(x0, z0) && !ctx.near(x1, z1)) continue;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, R = Math.hypot(x1 - x0, z1 - z0) / 2;
    for (let o = -R + VINE_ROW / 2; o < R; o += VINE_ROW) {
      const px = cx - uz * o, pz = cz + ux * o;
      for (const [sx, sz, ex, ez] of lineInRing(r, px, pz, ux, uz)) {
        const L = Math.hypot(ex - sx, ez - sz), n = Math.ceil(L / VINE_LEN);
        for (let k = 0; k < n; k++) {
          const a = k / n, b = (k + 1) / n, ax = sx + (ex - sx) * a, az = sz + (ez - sz) * a, bx = sx + (ex - sx) * b, bz = sz + (ez - sz) * b, mx = (ax + bx) / 2, mz = (az + bz) / 2;
          // the rows' ends a metre short of the area's edge (the headland where the tractor turns)
          if (L - Math.max(a, 1 - b) * L < 1 || !ctx.near(mx, mz) || ctx.rail(mx, mz) < RAIL_EDGE) continue;
          vines.push(ax, az, bx, bz);
        }
      }
    }
  }
  return { bounds: out, sheds, trees, vines };
}

/** A gate or stile on a boundary (a G line: tiles.ts Gate): g a gate, w a swing gate, k a kissing gate, s a stile, x a
 *  path's crossing with nothing mapped. */
export interface GateAt { kind: string; x: number; z: number; yaw: number }
/** Each gate's piece to draw (a five-bar gate, a kissing gate, a stile) and the gap it makes in the boundary it stands
 *  on (a stile crosses a fence or wall, and needs a gap only in a hedge): an x by the region's `crossing`. */
export function gatesToBounds(gates: GateAt[], styleAt: (x: number, z: number) => BoundStyle): { bounds: Bound[]; gaps: { x: number; z: number; r: number; hedgeOnly: boolean }[] } {
  const bounds: Bound[] = [], gaps: { x: number; z: number; r: number; hedgeOnly: boolean }[] = [];
  for (const g of gates) {
    let k = g.kind;
    if (k === 'x') { const c = pick(styleAt(g.x, g.z).crossing ?? { '-': 1 }, hash(Math.round(g.x * 2), Math.round(g.z * 2), 9)); k = c === '-' ? '-' : c; }
    const W = k === 'g' || k === 'w' ? GATE : k === 'k' ? 1.6 : k === 's' ? 1.2 : 1.4, ux = Math.cos(g.yaw) * W / 2, uz = Math.sin(g.yaw) * W / 2;
    gaps.push({ x: g.x, z: g.z, r: W / 2, hedgeOnly: k === 's' });
    if (k === '-') continue;
    bounds.push({ kind: k === 's' ? 'y' : k === 'k' ? 'v' : 't', h: k === 's' ? 1.2 : 1.15, pts: line(g.x - ux, g.z - uz, g.x + ux, g.z + uz) });
  }
  return { bounds, gaps };
}
/** A boundary's line with the gaps cut out of it (each gap's stretch within r of its point along the line, where the
 *  point lies within a metre of it), as the lines left. */
export function cutGaps(pts: Float32Array, gaps: { x: number; z: number; r: number }[]): Float32Array[] {
  if (!gaps.length) return [pts];
  const out: Float32Array[] = []; let cur: number[] = [];
  const end = () => { if (cur.length >= 4) out.push(Float32Array.from(cur)); cur = []; };
  for (let k = 2; k < pts.length; k += 2) {
    const ax = pts[k - 2]!, az = pts[k - 1]!, bx = pts[k]!, bz = pts[k + 1]!, L = Math.hypot(bx - ax, bz - az); if (!L) continue;
    const ux = (bx - ax) / L, uz = (bz - az) / L, cuts: [number, number][] = [];
    for (const g of gaps) {
      const t = (g.x - ax) * ux + (g.z - az) * uz, d = Math.abs(-(g.x - ax) * uz + (g.z - az) * ux);
      if (d <= 1 && t > -g.r && t < L + g.r) cuts.push([Math.max(0, t - g.r), Math.min(L, t + g.r)]);
    }
    cuts.sort((p, q) => p[0] - q[0]);
    let t = 0;
    if (!cur.length) cur.push(ax, az);
    for (const [c0, c1] of cuts) {
      if (c1 <= t) continue;
      if (c0 > t) cur.push(ax + ux * c0, az + uz * c0);
      end(); t = c1; cur.push(ax + ux * t, az + uz * t);
    }
    if (t < L) cur.push(bx, bz); else end();
  }
  end();
  return out;
}
