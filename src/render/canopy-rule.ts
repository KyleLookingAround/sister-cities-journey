// Trees and hedges by rule from the map's areas, for squares with no surveyed trees (tier 0, src/render/tier0/scenery.ts
// calls it): the open map tiles carry woods, scrub, parks and fields as outlines but no single trees, tree rows or
// hedges, so these come by rule from the areas and the region's style pack (docs/DATA.md, Trees and hedges by rule).
// - Woods: a jittered 9 m grid, each stand of a height of its own (a smooth noise over 150 m), each tree a little off it.
// - Scrub: bushes on a jittered 11 m grid, about two in three places filled, 2 to 5 m.
// - Orchards: their trees in rows along the longest side.
// - Parks and gardens: a tree every 26 m or so, about three in four places.
// - Fields: each edge hedged in the pack's share (`fields.hedges`), never along a wood's edge (the wood's own trees are
//   there); a field bigger than a few of the pack's fields (`fields.size`) split by hedges on a lattice square to its
//   longest side, since OSM often maps several fields as one; and along every hedge a tree every `fields.treeEvery` m
//   or so; never along the square's border, where the map clipped a field. Edges given apart (`edges`: the rule-made fields' where the map has none) are hedged the same way.
// - A garden tree behind about half the houses.
// Nothing within `CLEAR` m of a track (by `clear`), and only what falls in the square. Every choice a hash of where it
// is, so a square looks the same every journey. Plain data: nothing here draws (src/render/buildings.ts does).
import type { Cover, Hedge, Piece } from './world/tiles.ts';

/** The pack's fields (BuildStyle.fields, src/sim/packs.ts) as this reads them. */
export interface CanopyStyle { size?: number; hedges?: number; treeEvery?: number }
export interface CanopyInput {
  /** The square's corner and side, m. */
  x0: number; z0: number; size: number;
  /** The map's areas: w woods, s scrub, p parks and gardens, f and e fields (M meadow, H heath too); other classes ignored. */
  cover: Cover[];
  /** The houses, for their garden trees (kinds t, s and h). */
  pieces?: Piece[];
  /** More field edges to hedge (lines of x, z pairs). */
  edges?: Float32Array[];
  /** How far a point is from the nearest track, m (Infinity beyond 40 m is fine). */
  clear(x: number, z: number): number;
  style: CanopyStyle;
  /** Where a line's detail pack gives the square's surveyed trees near the line (src/render/canopy-pack.ts): no trees
   *  by rule within `band` m of it (`dist`, m to the line's nearest track), the woods beyond as usual. */
  skipTreesNear?: { dist(x: number, z: number): number; band: number };
  /** Where the pack gives the square's walls, fences and hedges: no hedges (nor their trees) by rule. */
  noHedges?: boolean;
}
export interface CanopyOut { trees: Float32Array; hedges: Hedge[] }

/** m from a track that nothing grows within: a tree's trunk (plus half its spread), a hedge. */
export const CLEAR = 9;
/** A wood's edge, in 9 m cells: deeper in than this its trees are thinned (wood, below). */
const WOOD_EDGE_CELLS = 3;
/** An orchard's rows, m apart, and its trees along them. */
const ORCHARD_ROW = 6, ORCHARD_TREE = 4.5;
const FIELD = new Set(['f', 'e', 'M', 'H']);

/** A hash in [0, 1) of up to three integers. */
function hash(a: number, b: number, c = 0): number {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}
const hx = (x: number, z: number, k: number) => hash(Math.round(x), Math.round(z), k);
function noise(x: number, z: number, s: number): number {
  const i = Math.floor(x), j = Math.floor(z), u = x - i, w = z - j, su = u * u * (3 - 2 * u), sw = w * w * (3 - 2 * w);
  return (hash(i, j, s) * (1 - su) + hash(i + 1, j, s) * su) * (1 - sw) + (hash(i, j + 1, s) * (1 - su) + hash(i + 1, j + 1, s) * su) * sw;
}
/** Whether a point is inside a ring (x, z pairs). */
export function inside(r: ArrayLike<number>, x: number, z: number): boolean {
  let c = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const xi = r[i]!, zi = r[i + 1]!, xj = r[j]!, zj = r[j + 1]!;
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c;
  }
  return c;
}
const boxOf = (r: ArrayLike<number>) => { let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (let k = 0; k < r.length; k += 2) { x0 = Math.min(x0, r[k]!); x1 = Math.max(x1, r[k]!); z0 = Math.min(z0, r[k + 1]!); z1 = Math.max(z1, r[k + 1]!); } return { x0, x1, z0, z1 }; };
const areaOf = (r: ArrayLike<number>) => { let a = 0; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j]! * r[i + 1]! - r[i]! * r[j + 1]!; return Math.abs(a) / 2; };
/** The part of a segment inside the box, or null (Liang–Barsky). */
function clipBox(ax: number, az: number, bx: number, bz: number, x0: number, z0: number, x1: number, z1: number): [number, number, number, number] | null {
  let t0 = 0, t1 = 1; const dx = bx - ax, dz = bz - az;
  for (const [p, q] of [[-dx, ax - x0], [dx, x1 - ax], [-dz, az - z0], [dz, z1 - az]] as const) {
    if (p === 0) { if (q < 0) return null; continue; }
    const r = q / p; if (p < 0) { if (r > t1) return null; if (r > t0) t0 = r; } else { if (r < t0) return null; if (r < t1) t1 = r; }
  }
  return t1 - t0 > 1e-6 ? [ax + dx * t0, az + dz * t0, ax + dx * t1, az + dz * t1] : null;
}
/** The parts of the infinite line through (px, pz) along (ux, uz) inside a ring, as segments. */
export function lineInRing(r: ArrayLike<number>, px: number, pz: number, ux: number, uz: number): [number, number, number, number][] {
  const ts: number[] = [];
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const ax = r[j]!, az = r[j + 1]!, ex = r[i]! - ax, ez = r[i + 1]! - az, den = ux * ez - uz * ex; if (Math.abs(den) < 1e-9) continue;
    const s = ((ax - px) * uz - (az - pz) * ux) / den; if (s < 0 || s >= 1) continue;
    ts.push(((ax - px) * ez - (az - pz) * ex) / den);
  }
  ts.sort((a, b) => a - b); const out: [number, number, number, number][] = [];
  for (let k = 0; k + 1 < ts.length; k += 2) out.push([px + ux * ts[k]!, pz + uz * ts[k]!, px + ux * ts[k + 1]!, pz + uz * ts[k + 1]!]);
  return out;
}

/** A square's trees (x, z, height, spread each) and hedges by rule from its areas (above). */
export function canopyRule(inp: CanopyInput): CanopyOut {
  const { x0: X0, z0: Z0, size: S, style } = inp, X1 = X0 + S, Z1 = Z0 + S;
  const trees: number[] = [], hedges: Hedge[] = [];
  const inSquare = (x: number, z: number) => x >= X0 && x < X1 && z >= Z0 && z < Z1;
  const near = inp.skipTreesNear;
  const tree = (x: number, z: number, h: number, s: number) => { if (inSquare(x, z) && inp.clear(x, z) > CLEAR + s / 2 && !(near && near.dist(x, z) <= near.band)) trees.push(x, z, h, s); };
  const woods = inp.cover.filter(c => c.cls === 'w' && c.w === 0).map(c => ({ r: c.pts, b: boxOf(c.pts) }));
  const inWood = (x: number, z: number) => woods.some(w => x >= w.b.x0 && x <= w.b.x1 && z >= w.b.z0 && z <= w.b.z1 && inside(w.r, x, z));
  const onBorder = (ax: number, az: number, bx: number, bz: number) => { const e = 0.5;
    return (Math.abs(ax - X0) < e && Math.abs(bx - X0) < e) || (Math.abs(ax - X1) < e && Math.abs(bx - X1) < e) || (Math.abs(az - Z0) < e && Math.abs(bz - Z0) < e) || (Math.abs(az - Z1) < e && Math.abs(bz - Z1) < e); };
  const every = style.treeEvery ?? 50, share = style.hedges ?? 0.6, fieldSize = style.size ?? 200;

  // a jittered grid over an area's part in the square
  const grid = (r: Float32Array, step: number, k: number, fn: (x: number, z: number) => void) => {
    const b = boxOf(r), ax = Math.max(b.x0, X0), bx = Math.min(b.x1, X1), az = Math.max(b.z0, Z0), bz = Math.min(b.z1, Z1);
    for (let x = Math.floor(ax / step) * step + step / 2; x < bx; x += step) for (let z = Math.floor(az / step) * step + step / 2; z < bz; z += step) {
      const qx = x + (hx(x, z, k) - 0.5) * step * 0.7, qz = z + (hx(x, z, k + 1) - 0.5) * step * 0.7;
      if (inside(r, qx, qz)) fn(qx, qz);
    }
  };
  // a wood: a jittered 9 m grid, each stand its own height and each tree a little off it; deeper in than WOOD_EDGE m
  // (every cell that far each way still in the wood) only every other cell each way, its crowns wider, so the canopy
  // stays closed with a quarter of the trees where nobody sees between them (a forest square of 12,000 trees about
  // 4,000)
  const wood = (r: Float32Array) => {
    const step = 9, b = boxOf(r), ax = Math.max(b.x0, X0), bx = Math.min(b.x1, X1), az = Math.max(b.z0, Z0), bz = Math.min(b.z1, Z1);
    if (!(bx > ax && bz > az)) return;
    const i0 = Math.floor(ax / step) - WOOD_EDGE_CELLS, j0 = Math.floor(az / step) - WOOD_EDGE_CELLS;
    const ni = Math.ceil(bx / step) + WOOD_EDGE_CELLS - i0 + 1, nj = Math.ceil(bz / step) + WOOD_EDGE_CELLS - j0 + 1;
    // which cell centres are in the wood (the margin round the square too, so a wood's edge beyond it counts)
    const inMask = new Uint8Array(ni * nj), cx = (i: number) => (i0 + i) * step + step / 2, cz = (j: number) => (j0 + j) * step + step / 2;
    for (let j = 0; j < nj; j++) for (let i = 0; i < ni; i++) if (inside(r, cx(i), cz(j))) inMask[j * ni + i] = 1;
    // beyond the square's border a wood is taken to go on as it is at the border (the map's woods come clipped to the
    // square, so its border isn't a wood's edge)
    const iA = Math.floor(X0 / step) - i0, iB = Math.floor((X1 - 1e-6) / step) - i0, jA = Math.floor(Z0 / step) - j0, jB = Math.floor((Z1 - 1e-6) / step) - j0;
    const at = (i: number, j: number) => { const a = Math.max(iA, Math.min(iB, i)), c = Math.max(jA, Math.min(jB, j)); return a >= 0 && c >= 0 && a < ni && c < nj && inMask[c * ni + a] === 1; };
    const E = WOOD_EDGE_CELLS;
    for (let j = E; j < nj - E; j++) for (let i = E; i < ni - E; i++) {
      if (!at(i, j)) continue;
      const x = cx(i), z = cz(j); if (x < ax || x >= bx || z < az || z >= bz) continue;
      const deep = at(i - E, j) && at(i + E, j) && at(i, j - E) && at(i, j + E) && at(i - E, j - E) && at(i + E, j + E) && at(i - E, j + E) && at(i + E, j - E);
      if (deep && ((i0 + i) % 2 !== 0 || (j0 + j) % 2 !== 0)) continue;
      const qx = x + (hx(x, z, 51) - 0.5) * step * 0.7, qz = z + (hx(x, z, 52) - 0.5) * step * 0.7;
      if (!inside(r, qx, qz)) continue;
      const stand = 10 + noise(qx / 150, qz / 150, 53) * 10;
      tree(qx, qz, stand + (hx(qx, qz, 54) - 0.5) * 5, (3 + hx(qx, qz, 55) * 2.5) * (deep ? 1.75 : 1));
    }
  };
  // a hedge along a segment (its parts in the square and clear of the line), and a tree along it every so often
  const hedge = (ax: number, az: number, bx: number, bz: number) => {
    if (inp.noHedges) return;
    const c = clipBox(ax, az, bx, bz, X0, Z0, X1, Z1); if (!c) return;
    const [cx, cz, dx, dz] = c, L = Math.hypot(dx - cx, dz - cz); if (L < 12) return;
    const n = Math.ceil(L / 3); let run = -1;
    const flush = (i: number) => {
      if (run < 0) return; const t0 = run / n, t1 = i / n; run = -1; if ((t1 - t0) * L < 12) return;
      const px = cx + (dx - cx) * t0, pz = cz + (dz - cz) * t0, qx = cx + (dx - cx) * t1, qz = cz + (dz - cz) * t1;
      const h = 1.4 + hx(px + qx, pz + qz, 41) * 1.2, len = (t1 - t0) * L;
      hedges.push({ h, pts: Float32Array.of(px, pz, qx, qz) });
      for (let d = every * hx(px, pz, 42); d < len; d += every * (0.6 + hx(px + d, pz, 43) * 0.8)) {
        const x = px + (qx - px) * d / len, z = pz + (qz - pz) * d / len;
        if (hx(x, z, 44) < 0.7) tree(x, z, 9 + hx(x, z, 45) * 8, 3 + hx(x, z, 46) * 3);
      }
    };
    for (let i = 0; i <= n; i++) { const t = i / n, x = cx + (dx - cx) * t, z = cz + (dz - cz) * t; if (inp.clear(x, z) > CLEAR + 3) { if (run < 0) run = i; } else flush(i - 1); }
    flush(n);
  };

  const seen = new Set<string>(), q = (v: number) => Math.round(v);
  for (const c of inp.cover) {
    if (c.w !== 0) continue;
    const r = c.pts;
    if (c.cls === 'w') {
      // a wood: each stand its own height, each tree a little off it
      wood(r);
    } else if (c.cls === 's') {
      grid(r, 11, 56, (x, z) => { if (hx(x, z, 58) < 0.65) tree(x, z, 2 + hx(x, z, 59) * 3, 2 + hx(x, z, 60) * 1.5); });
    } else if (c.cls === 'O') {
      // an orchard: its trees in rows ORCHARD_ROW m apart along its longest side, one every ORCHARD_TREE m, small and
      // round (buildings.ts draws a tree in an orchard as a fruit tree)
      let best = 0, ux = 1, uz = 0;
      for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) { const ex = r[i]! - r[j]!, ez = r[i + 1]! - r[j + 1]!, L = Math.hypot(ex, ez); if (L > best) { best = L; ux = ex / L; uz = ez / L; } }
      const b = boxOf(r), cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, R = Math.hypot(b.x1 - b.x0, b.z1 - b.z0) / 2;
      for (let o = -R + ORCHARD_ROW / 2; o < R; o += ORCHARD_ROW) for (const [sx, sz, ex, ez] of lineInRing(r, cx - uz * o, cz + ux * o, ux, uz)) {
        const L = Math.hypot(ex - sx, ez - sz);
        for (let d = ORCHARD_TREE / 2; d < L; d += ORCHARD_TREE) { const x = sx + (ex - sx) * d / L, z = sz + (ez - sz) * d / L; tree(x, z, 3.5 + hx(x, z, 66) * 1.5, 2 + hx(x, z, 67) * 0.6); }
      }
    } else if (c.cls === 'p') {
      grid(r, 26, 61, (x, z) => { if (hx(x, z, 63) < 0.75) tree(x, z, 8 + hx(x, z, 64) * 9, 3 + hx(x, z, 65) * 2.5); });
    } else if (FIELD.has(c.cls)) {
      // its edges, each once (a shared edge is the same either way round), hedged in the pack's share unless a wood is
      // on either side
      for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
        const ax = r[j]!, az = r[j + 1]!, bx = r[i]!, bz = r[i + 1]!, key = [`${q(ax)},${q(az)}`, `${q(bx)},${q(bz)}`].sort().join('|');
        if (seen.has(key)) continue; seen.add(key);
        // an edge along the square's border is where the map clipped the field, not one of its edges
        if (onBorder(ax, az, bx, bz)) continue;
        const mx = (ax + bx) / 2, mz = (az + bz) / 2, L = Math.hypot(bx - ax, bz - az); if (L < 12 || hx(mx, mz, 71) >= share) continue;
        const nx = -(bz - az) / L * 4, nz = (bx - ax) / L * 4;
        if (inWood(mx + nx, mz + nz) || inWood(mx - nx, mz - nz)) continue;
        hedge(ax, az, bx, bz);
      }
      // a big one split into fields on a lattice square to its longest side
      if (areaOf(r) > 3 * fieldSize * fieldSize * 0.75) {
        let best = 0, ux = 1, uz = 0;
        for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) { const ex = r[i]! - r[j]!, ez = r[i + 1]! - r[j + 1]!, L = Math.hypot(ex, ez); if (L > best) { best = L; ux = ex / L; uz = ez / L; } }
        const b = boxOf(r), cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, R = Math.hypot(b.x1 - b.x0, b.z1 - b.z0) / 2;
        for (const [dx, dz, step] of [[ux, uz, fieldSize * 0.75], [-uz, ux, fieldSize]] as const) {
          // lines along (dx, dz), spaced `step` across
          for (let o = -R + step * (0.5 + hx(cx, cz, 72) * 0.5); o < R; o += step) {
            const px = cx - dz * o, pz = cz + dx * o;
            for (const [sx, sz, ex, ez] of lineInRing(r, px, pz, dx, dz)) if (hx(px + sx, pz + sz, 73) < share) hedge(sx, sz, ex, ez);
          }
        }
      }
    }
  }
  for (const e of inp.edges ?? []) for (let k = 2; k < e.length; k += 2) {
    const ax = e[k - 2]!, az = e[k - 1]!, bx = e[k]!, bz = e[k + 1]!;
    if (hx((ax + bx) / 2, (az + bz) / 2, 71) < share) hedge(ax, az, bx, bz);
  }
  // a garden tree behind about half the houses
  for (const p of inp.pieces ?? []) {
    if (p.kind !== 'h' && p.kind !== 's' && p.kind !== 't') continue;
    const r = hash(Math.round(p.x * 3), Math.round(p.z * 3), 65); if (r > 0.5) continue;
    const sd = r < 0.25 ? 1 : -1, off = p.d / 2 + 5 + r * 8;
    tree(p.x - Math.sin(p.yaw) * sd * off, p.z + Math.cos(p.yaw) * sd * off, 6 + r * 14, 2.2 + r * 5);
  }
  return { trees: Float32Array.from(trees), hedges };
}
