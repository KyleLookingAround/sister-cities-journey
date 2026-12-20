// The world round skeleton lines (tier 0, docs/DESIGN.md), by rule: a kilometre square at a time, in the same shape
// as a built line's world tile (src/render/world/tiles.ts, WorldSquare), so the one building generator draws it
// (src/render/buildings.ts) with the region's style pack (BuildStyle, src/sim/packs.ts). Nothing here is surveyed:
// - Towns round the stations (townsOf, src/sim/tier0.ts): how built-up a point is falls off from the station out to
//   the town's reach, a smooth noise ragging its edge. A grid of streets laid square to the line through the station
//   (blocks of BLOCK_U by BLOCK_V m); along each street homes facing it: terraced rows towards the middle, semis, then
//   detached houses at the edge, in the pack's mix; shops and some flats at the middle, a church near it, sheds and
//   yards by the line at the edges, a park now and then, and trees in the back gardens.
// - Fields beyond: a lattice of fields the pack's size at an angle of the square's own, its corners jittered; each a
//   field or now and then a wood, and a farm now and then.
// - Trees and hedges by the one rule (src/render/canopy-rule.ts) from the map's areas and the rule-made fields: woods,
//   scrub and parks planted, field edges hedged in the pack's share with trees along them,
//   a garden tree behind about half the map's houses.
// - The railway's own trees: a ragged belt 11 to 21 m from the track, thinner in the towns' middles.
// - With the map's tiles in (src/render/tier0/osm.ts): its buildings, streets, water and land instead of the towns,
//   and the rule-made fields only where the map has nothing.
// - Clear of the line: no building within CLEAR_BUILD of a track, no hedge or tree within CLEAR_GREEN, no street across.
// Every choice is a hash of where it is (cosmetic: the same square looks the same every journey).
import { canopyRule, inside } from '../canopy-rule.ts';
import { toXZ } from '../../sim/geo.ts';
import type { BuildStyle } from '../../sim/packs.ts';
import type { Town } from '../../sim/tier0.ts';
import type { Bound, Cover, Gate, Hedge, Kind, Piece, Roof, WorldSquare } from '../world/tiles.ts';
import type { RealSquare } from './osm.ts';
import { STOREY, pickWeighted as pick } from '../../world/build/buildings.ts';
import { coverOrder } from '../../world/build/rules.ts';
import { clearOfTrack } from '../../world/build/geometry.ts';

const SQ = 1000;
const BLOCK_U = 92, BLOCK_V = 72;     // m: a town block along the line and across it
const STREET = 8, MAIN = 11;          // m: a street's width, the main street's
const CLEAR_BUILD = 16, CLEAR_GREEN = 9, CLEAR_STREET = 14;
/** m from a track's middle that a mapped boundary, hedge or gate is cut back to: the bed and a little (a lineside fence
 *  stands further off; a field's edge mapped across the line, or a fence drawn down it, is cut where it crosses). */
const CLEAR_BOUND = 3.5;
const URBAN = 0.14;                   // built-up from here

/** What the scenery reads: the towns, how far a point is from a track (Infinity beyond 40 m), and the style there. */
export interface SceneryCtx { towns: Town[]; track(x: number, z: number): number; styleAt(x: number, z: number): BuildStyle; /** beside a bus's road or a ferry's course, not a railway */ road?(x: number, z: number): boolean; /** by an underbridge: a street there passes under the line */ underBridge?(x: number, z: number): boolean; /** inside a station's mapped building (drawn by src/render/stations.ts): the map's piece there is left out */ station?(x: number, z: number): boolean }

/** A hash in [0, 1) of up to four integers. */
function hash(a: number, b: number, c = 0, d = 0): number {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1) ^ Math.imul(d | 0, 0x85ebca77);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}
/** A smooth noise in [0, 1]. */
function noise(x: number, z: number, s = 0): number {
  const i = Math.floor(x), j = Math.floor(z), u = x - i, w = z - j, su = u * u * (3 - 2 * u), sw = w * w * (3 - 2 * w);
  return (hash(i, j, s) * (1 - su) + hash(i + 1, j, s) * su) * (1 - sw) + (hash(i, j + 1, s) * (1 - su) + hash(i + 1, j + 1, s) * su) * sw;
}
/** How built-up a point is for one town, 0 to 1. */
function urbanFor(t: Town, x: number, z: number): number {
  const d = Math.hypot(x - t.x, z - t.z) / t.reach; if (d > 1.25) return 0;
  const rag = (noise(x / 260, z / 260, 7) - 0.5) * 0.5;
  return Math.max(0, Math.min(1, 1 - Math.pow(d, 1.6) + rag * Math.min(1, d * 1.5)));
}
function urbanAt(towns: Town[], x: number, z: number): number { let u = 0; for (const t of towns) u = Math.max(u, urbanFor(t, x, z)); return u; }

/** What a square drawn on the device has mapped or surveyed: from a built line's detail pack (src/render/canopy-pack.ts)
 *  its surveyed trees within `band` m of the line, or from Overture (src/render/device/overture.ts) its mapped trees
 *  (band 0); its walls, fences, hedges and gates. The rules then make no trees within `band` m of the line (nor, with a
 *  band, the railway's belt) and no hedges unless `ruleHedges`. */
export interface Surveyed { trees: Float32Array; bounds: Bound[]; hedges: Hedge[]; gates: Gate[]; band: number; /** m from any track, tunnels too (the band's measure), else ctx.track */ near?(x: number, z: number): number; /** its field hedges by rule as well (where the map has few) */ ruleHedges?: boolean }

/** A square's world by rule (above), with what a detail pack surveyed where it has one. */
export function sceneryFor(key: string, ctx: SceneryCtx, real?: RealSquare | null, surveyed?: Surveyed): WorldSquare {
  const [si, sj] = key.split('_').map(Number) as [number, number], X0 = si * SQ, Z0 = sj * SQ;
  const pieces: Piece[] = [], trees: number[] = [], cover: Cover[] = [], hedges: Hedge[] = [];
  const style = ctx.styleAt(X0 + SQ / 2, Z0 + SQ / 2);
  const inSquare = (x: number, z: number) => x >= X0 && x < X0 + SQ && z >= Z0 && z < Z0 + SQ;
  const clearOf = (x: number, z: number, r: number) => ctx.track(x, z) > r;
  const tree = (x: number, z: number, h: number, s: number) => { if (clearOf(x, z, CLEAR_GREEN + s / 2)) trees.push(x, z, h, s); };
  // a rectangle, if it's clear of the line all round
  const house = (x: number, z: number, w: number, d: number, yaw: number, h: number, roof: Roof, kind: Kind, wall: string, top: string, front: -1 | 0 | 1): boolean => {
    const ux = Math.cos(yaw), uz = Math.sin(yaw), r = Math.hypot(w, d) / 2;
    if (!clearOf(x, z, CLEAR_BUILD + r * 0.5) || !clearOf(x + ux * w / 2, z + uz * w / 2, CLEAR_BUILD) || !clearOf(x - ux * w / 2, z - uz * w / 2, CLEAR_BUILD)) return false;
    pieces.push({ x, z, w, d, yaw, h, roof, wall, top, flags: 1 | 4 | (front > 0 ? 16 : front < 0 ? 32 : 0), kind, lift: 0, rise: 0, front, ring: null });
    return true;
  };
  // a line of points, cut where it comes within `clear` of a track; each piece kept if it's at least `min` long
  const cutLine = (pts: number[], clear: number, min: number): Float32Array[] => {
    const out: Float32Array[] = []; let cur: number[] = [];
    const flush = () => { if (cur.length >= 4) { let L = 0; for (let k = 2; k < cur.length; k += 2) L += Math.hypot(cur[k]! - cur[k - 2]!, cur[k + 1]! - cur[k - 1]!); if (L >= min) out.push(Float32Array.from(cur)); } cur = []; };
    for (let k = 0; k + 3 < pts.length; k += 2) {
      const ax = pts[k]!, az = pts[k + 1]!, bx = pts[k + 2]!, bz = pts[k + 3]!, L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / 8));
      for (let q = k ? 1 : 0; q <= n; q++) { const x = ax + (bx - ax) * q / n, z = az + (bz - az) * q / n; if (clearOf(x, z, clear)) cur.push(x, z); else flush(); }
    }
    flush(); return out;
  };

  // ---- towns ----
  // with the map's buildings in (src/render/tier0/osm.ts) the towns are theirs: no rule-made ones
  const towns = real ? [] : ctx.towns.filter(t => t.x + t.reach * 1.3 > X0 && t.x - t.reach * 1.3 < X0 + SQ && t.z + t.reach * 1.3 > Z0 && t.z - t.reach * 1.3 < Z0 + SQ);
  const homes = style.homes ?? { terrace: 0.3, semi: 0.3, detached: 0.4 }, storey = STOREY;
  const wallOf = (kind: string, r: number, f: string) => pick(style.walls?.[kind], r, f), roofOf = (kind: string, r: number) => pick(style.roofs?.[kind] ?? style.roofs?.home, r, 'l');
  for (const t of towns) {
    const ux = Math.cos(t.heading), uz = Math.sin(t.heading), vx = -uz, vz = ux, tid = Math.floor(t.x * 7 + t.z * 13);
    const P = (u: number, v: number): [number, number] => [t.x + ux * u + vx * v, t.z + uz * u + vz * v];
    const R = Math.ceil(t.reach * 1.25 / Math.min(BLOCK_U, BLOCK_V));
    // the church: one block near the middle, off the line
    const churchAt = [Math.round((hash(tid, 1) - 0.5) * 4), (hash(tid, 2) < 0.5 ? -1 : 1) * (2 + Math.floor(hash(tid, 3) * 2))];
    for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) {
      const [cx, cz] = P((a + 0.5) * BLOCK_U, (b + 0.5) * BLOCK_V);
      if (!inSquare(cx, cz)) continue;
      // this block belongs to the town it's most built-up for
      const urb = urbanFor(t, cx, cz); if (urb < URBAN || towns.some(o => o !== t && urbanFor(o, cx, cz) > urb)) continue;
      const hb = (k: number) => hash(tid, a * 131 + b, k);
      // the streets round the block (its near side and its start; the far ones are the next block's), cut at the line
      const sv = b === 0 && Math.abs(a) < 3 ? MAIN : STREET;
      for (const [p0, p1, w] of [[P(a * BLOCK_U, b * BLOCK_V), P((a + 1) * BLOCK_U, b * BLOCK_V), sv], [P(a * BLOCK_U, b * BLOCK_V), P(a * BLOCK_U, (b + 1) * BLOCK_V), a === 0 ? MAIN : STREET]] as const)
        for (const pts of cutLine([p0[0], p0[1], p1[0], p1[1]], CLEAR_STREET, 20)) cover.push({ cls: 'r', w, pts });
      const near = ctx.track(cx, cz) < 40, centre = urb > 0.78 && t.size >= 1;
      // a park now and then, never the middle
      if (!centre && hb(1) < 0.05) {
        const ring = [P(a * BLOCK_U + 6, b * BLOCK_V + 6), P((a + 1) * BLOCK_U - 6, b * BLOCK_V + 6), P((a + 1) * BLOCK_U - 6, (b + 1) * BLOCK_V - 6), P(a * BLOCK_U + 6, (b + 1) * BLOCK_V - 6)].flat();
        cover.push({ cls: 'p', w: 0, pts: Float32Array.from(ring) });
        for (let k = 0; k < 14; k++) { const [x, z] = P((a + 0.1 + hb(10 + k) * 0.8) * BLOCK_U, (b + 0.1 + hb(40 + k) * 0.8) * BLOCK_V); tree(x, z, 9 + hb(70 + k) * 9, 3 + hb(90 + k) * 3); }
        continue;
      }
      // the church
      if (a === churchAt[0] && b === churchAt[1]) {
        const [x, z] = P((a + 0.5) * BLOCK_U, (b + 0.5) * BLOCK_V), wall = wallOf('church', hb(2), 's'), top = roofOf('church', hb(3));
        house(x, z, 30, 13, t.heading, 9, 'p', 'w', wall, top, 0);
        const [tx, tz] = P((a + 0.5) * BLOCK_U - 19, (b + 0.5) * BLOCK_V);
        house(tx, tz, 7, 7, t.heading, 18, 'y', 'w', wall, top, 0);
        cover.push({ cls: 'g', w: 0, pts: Float32Array.from([P(a * BLOCK_U + 5, b * BLOCK_V + 5), P((a + 1) * BLOCK_U - 5, b * BLOCK_V + 5), P((a + 1) * BLOCK_U - 5, (b + 1) * BLOCK_V - 5), P(a * BLOCK_U + 5, (b + 1) * BLOCK_V - 5)].flat()) });
        continue;
      }
      // sheds and yards by the line at the town's edge
      if (near && urb < 0.7 && hb(4) < 0.45) {
        const n = 1 + Math.floor(hb(5) * 2);
        cover.push({ cls: 'y', w: 0, pts: Float32Array.from([P(a * BLOCK_U + 5, b * BLOCK_V + 5), P((a + 1) * BLOCK_U - 5, b * BLOCK_V + 5), P((a + 1) * BLOCK_U - 5, (b + 1) * BLOCK_V - 5), P(a * BLOCK_U + 5, (b + 1) * BLOCK_V - 5)].flat()) });
        for (let k = 0; k < n; k++) { const w = 30 + hb(6 + k) * 25, d = 18 + hb(8 + k) * 14, [x, z] = P((a + (k + 0.5) / n) * BLOCK_U, (b + 0.5) * BLOCK_V); house(x, z, Math.min(w, BLOCK_U / n - 8), d, t.heading, 6.5 + hb(9 + k) * 3, 'f', 'i', wallOf('shed', hb(11 + k), 'm'), 'm', 0); }
        continue;
      }
      // homes, shops and flats along the block's two long sides, facing the street
      for (const side of [-1, 1] as const) {
        const vEdge = side < 0 ? b * BLOCK_V : (b + 1) * BLOCK_V, sw = side < 0 ? sv : STREET;
        const kindR = hb(20 + side), r2 = hb(22 + side);
        let kind: 'shop' | 'flats' | 'terrace' | 'semi' | 'detached';
        if (centre && kindR < 0.6) kind = r2 < (style.flats ?? 0.08) * 3 ? 'flats' : 'shop';
        else {
          // the mix leans to rows towards the middle and to detached houses towards the edge
          const wT = homes.terrace * (0.3 + urb * 1.6), wS = homes.semi, wD = homes.detached * (1.6 - urb * 1.2), s = wT + wS + wD;
          kind = kindR * s < wT ? 'terrace' : kindR * s < wT + wS ? 'semi' : 'detached';
          if (urb > 0.6 && r2 < (style.flats ?? 0.08)) kind = 'flats';
        }
        const depth = kind === 'terrace' ? 8.5 : kind === 'semi' ? 8.5 : kind === 'detached' ? 9 : kind === 'shop' ? 13 : 14;
        const setback = kind === 'terrace' || kind === 'shop' ? 2 : kind === 'flats' ? 6 : 5.5;
        const v = vEdge - side * (sw / 2 + setback + depth / 2), front: 1 | -1 = side < 0 ? -1 : 1;   // the front towards the street
        const u0 = a * BLOCK_U + STREET / 2 + 3, u1 = (a + 1) * BLOCK_U - STREET / 2 - 3;
        const yaw = t.heading;
        const homeWall = wallOf('home', hb(30 + side), 'b'), homeTop = roofOf('home', hb(32 + side));
        if (kind === 'terrace' || kind === 'shop') {
          // rows of 4 to 8 houses, a passage between
          let u = u0;
          for (let k = 0; u < u1 - 10; k++) {
            const n = 4 + Math.floor(hb(40 + k * 3 + side) * 5), each = kind === 'shop' ? 6.5 : 4.9, w = Math.min(n * each, u1 - u);
            const [x, z] = P(u + w / 2, v), shopFlat = kind === 'shop' && hb(41 + k) < (style.flatShops ?? 0.2);
            const h = (kind === 'shop' ? (style.storeys?.shop ?? 3) : (style.storeys?.home ?? 2)) * storey;
            house(x, z, w, depth, yaw, h, shopFlat ? 'f' : 'p', kind === 'shop' ? 'r' : 't', kind === 'shop' ? wallOf('shop', hb(42 + k), 'b') : homeWall, shopFlat ? 'f' : kind === 'shop' ? roofOf('shop', hb(43 + k)) : homeTop, front);
            u += w + 1.5 + hb(44 + k) * 2;
          }
        } else if (kind === 'flats') {
          const w = Math.min(46, u1 - u0), [x, z] = P((u0 + u1) / 2, v), h = (style.storeys?.flats ?? 4) * storey;
          house(x, z, w, depth, yaw, h, hb(50) < 0.6 ? 'f' : 'h', 'a', wallOf('flats', hb(51 + side), 'c'), hb(50) < 0.6 ? 'f' : homeTop, front);
        } else {
          // semis in pairs, or detached houses, with gaps; each a little set back or forward
          const wide = kind === 'semi' ? 13 : 9.5, gap = kind === 'semi' ? 4 : 7;
          let u = u0 + hb(60 + side) * 3;
          for (let k = 0; u + wide < u1; k++) {
            const w = wide + (hb(61 + k * 5 + side) - 0.5) * 2, dz = (hb(62 + k * 5 + side) - 0.5) * 1.5, [x, z] = P(u + w / 2, v - side * dz);
            const hip = hb(63 + k * 5) < (style.hip ?? 0.2), wall = hb(64 + k * 5) < 0.25 ? wallOf('home', hb(65 + k * 5), 'b') : homeWall;
            const tall = (style.storeys?.home ?? 2) * storey - (kind === 'detached' && hb(66 + k * 5) < 0.15 ? storey : 0);
            house(x, z, w, depth, yaw, tall, hip ? 'h' : 'p', kind === 'semi' ? 's' : 'h', wall, hip ? roofOf('home', hb(67 + k * 5)) : homeTop, front);
            u += w + gap + hb(68 + k * 5) * 3;
          }
        }
      }
      // the back gardens' trees: fewer towards the middle
      const nTrees = Math.floor((1 - urb) * 14 + 3 + hb(80) * 3);
      for (let k = 0; k < nTrees; k++) { const [x, z] = P((a + 0.12 + hb(81 + k) * 0.76) * BLOCK_U, (b + 0.42 + hb(100 + k) * 0.16) * BLOCK_V); tree(x, z, 6 + hb(120 + k) * 8, 2.2 + hb(140 + k) * 2.6); }
    }
  }

  // ---- the map's, where it's in: its buildings, cover and streets, trees in its woods and parks and by its houses ----
  if (real) {
    // (a station's building the route's data maps is drawn with the station: not again from the map's tiles)
    for (const p of real.pieces) if (!ctx.station?.(p.x, p.z)) pieces.push(p);
    for (const c of real.cover) cover.push(c);
  }

  // ---- fields ----
  const F = style.fields ?? {}, size = F.size ?? 200, woodShare = F.wood ?? 0.08;
  const ang = noise(si / 3, sj / 3, 11) * Math.PI, cu = Math.cos(ang), cs = Math.sin(ang);
  // the lattice in the rotated frame, wide enough to cover the square
  const cx0 = X0 + SQ / 2, cz0 = Z0 + SQ / 2, N = Math.ceil(SQ * 0.75 / size) + 1;
  const node = (a: number, b: number): [number, number] => {
    const ja = (hash(si * 64 + a, sj * 64 + b, 21) - 0.5) * size * 0.35, jb = (hash(si * 64 + a, sj * 64 + b, 22) - 0.5) * size * 0.35;
    const u = a * size + ja, v = b * size * 0.75 + jb;
    return [cx0 + cu * u - cs * v, cz0 + cs * u + cu * v];
  };
  const clip = (ring: number[]): number[] => {
    let pts = ring;
    // (20 m past the square's edge, as the map's areas: a field cut at the edge was painted with its edge there)
    for (const [axis, val, keep] of [[0, X0 - 20, 1], [0, X0 + SQ + 20, -1], [1, Z0 - 20, 1], [1, Z0 + SQ + 20, -1]] as const) {
      const out: number[] = [];
      for (let k = 0; k < pts.length; k += 2) {
        const a = [pts[k]!, pts[k + 1]!], b = [pts[(k + 2) % pts.length]!, pts[(k + 3) % pts.length]!], ina = (a[axis]! - val) * keep >= 0, inb = (b[axis]! - val) * keep >= 0;
        if (ina) out.push(a[0]!, a[1]!);
        if (ina !== inb) { const tt = (val - a[axis]!) / (b[axis]! - a[axis]!); out.push(a[0]! + (b[0]! - a[0]!) * tt, a[1]! + (b[1]! - a[1]!) * tt); }
      }
      pts = out; if (pts.length < 6) return [];
    }
    return pts;
  };
  // the rule's areas: the map's, and the lattice's fields whole (not clipped to the square: the rule clips, so the
  // square's own edge is never hedged as if it were a field's)
  const areas: Cover[] = real ? [...real.cover] : [];
  // nothing grows in the map's water, and no hedge by rule stands in it (a field by rule reaching into a lagoon or a
  // loch is painted under the water, coverOrder below; its hedges stood in it as lines)
  const wet = cover.filter(c => c.cls === 'a').map(c => { let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (let k = 0; k < c.pts.length; k += 2) { x0 = Math.min(x0, c.pts[k]!); x1 = Math.max(x1, c.pts[k]!); z0 = Math.min(z0, c.pts[k + 1]!); z1 = Math.max(z1, c.pts[k + 1]!); } return { r: c.pts, x0, x1, z0, z1 }; });
  const inWater = (x: number, z: number) => wet.some(w => x >= w.x0 && x <= w.x1 && z >= w.z0 && z <= w.z1 && inside(w.r, x, z));
  const rural = (x: number, z: number) => urbanAt(towns, x, z) < URBAN && !real?.mapped(x, z);
  for (let a = -N; a < N; a++) for (let b = -N; b < N; b++) {
    const c00 = node(a, b), c10 = node(a + 1, b), c11 = node(a + 1, b + 1), c01 = node(a, b + 1);
    const mx = (c00[0] + c10[0] + c11[0] + c01[0]) / 4, mz = (c00[1] + c10[1] + c11[1] + c01[1]) / 4;
    const ring = clip([...c00, ...c10, ...c11, ...c01]); if (!ring.length || !rural(mx, mz)) continue;
    const hf = (k: number) => hash(si * 64 + a, sj * 64 + b, k);
    const wood = hf(1) < woodShare;
    const cls = wood ? 'w' : hf(2) < 0.2 ? 'e' : 'f';
    cover.push({ cls, w: 0, pts: Float32Array.from(ring) });
    areas.push({ cls, w: 0, pts: Float32Array.from([...c00, ...c10, ...c11, ...c01]) });
    // a farm now and then, away from the line
    if (!wood && hf(5) < 0.03 && inSquare(mx, mz) && ctx.track(mx, mz) > 40) {
      const yaw = ang + (hf(6) < 0.5 ? 0 : Math.PI / 2), ux = Math.cos(yaw), uz = Math.sin(yaw), vx = -uz, vz = ux;
      house(mx, mz, 11, 8, yaw, 5.8, 'p', 'h', wallOf('farm', hf(7), 's'), roofOf('farm', hf(8)), 1);
      house(mx + ux * 4 + vx * 18, mz + uz * 4 + vz * 18, 24, 12, yaw, 6.5, 'p', 'i', wallOf('shed', hf(9), 'm'), 'm', 0);
      if (hf(10) < 0.6) house(mx - ux * 18 + vx * 6, mz - uz * 18 + vz * 6, 16, 9, yaw + Math.PI / 2, 5.5, 'p', 'i', wallOf('farm', hf(11), 's'), roofOf('farm', hf(12)), 0);
      for (let k = 0; k < 5; k++) tree(mx + (hf(13 + k) - 0.5) * 50, mz + (hf(20 + k) - 0.5) * 50, 9 + hf(27 + k) * 8, 3 + hf(34 + k) * 2.5);
    }
  }
  // the trees and hedges of the map's areas and the rule-made fields, by the one rule (src/render/canopy-rule.ts): woods,
  // scrub, parks, field edges in the pack's share with trees along them, a garden tree behind about half the houses
  const canopy = canopyRule({ x0: X0, z0: Z0, size: SQ, cover: areas, pieces: real ? pieces : [], clear: (x, z) => (inWater(x, z) ? 0 : ctx.track(x, z)), style: F,
    ...(surveyed ? { ...(surveyed.band > 0 ? { skipTreesNear: { dist: surveyed.near ?? ctx.track, band: surveyed.band } } : {}), noHedges: !surveyed.ruleHedges } : {}) });
  // (the map's boundaries and hedges cut where they cross the line: a field's edge mapped across the railway stood on the
  // track as a row of bushes, Dublin to Cork past Thurles, 15 December)
  const bounds = surveyed ? clearOfTrack(surveyed.bounds, ctx.track, CLEAR_BOUND) : [], gates = surveyed ? surveyed.gates.filter(g => ctx.track(g.x, g.z) > CLEAR_BOUND) : [];
  if (surveyed) { for (let k = 0; k < surveyed.trees.length; k++) trees.push(surveyed.trees[k]!); for (const h of clearOfTrack(surveyed.hedges, ctx.track, CLEAR_BOUND)) hedges.push(h); }
  for (let k = 0; k < canopy.trees.length; k++) trees.push(canopy.trees[k]!);
  for (const h of clearOfTrack(canopy.hedges, (x, z) => (inWater(x, z) ? 0 : Infinity), 1)) hedges.push(h);
  // the railway's own trees: a ragged belt along the line's edge (thinner in the towns' middles), on a jittered 12 m grid
  if (!surveyed?.band) for (let x = X0 + 6; x < X0 + SQ; x += 12) for (let z = Z0 + 6; z < Z0 + SQ; z += 12) {
    const qx = x + (hash(Math.round(x), Math.round(z), 51) - 0.5) * 9, qz = z + (hash(Math.round(x), Math.round(z), 52) - 0.5) * 9, d = ctx.track(qx, qz);
    if (d < 11 || d > 21 || ctx.road?.(qx, qz) || inWater(qx, qz)) continue;
    const r = hash(Math.round(qx), Math.round(qz), 53), u = urbanAt(towns, qx, qz);
    if (r < 0.5 * (1 - u * 0.8) * (0.4 + noise(qx / 90, qz / 90, 54))) tree(qx, qz, 7 + hash(Math.round(qx), Math.round(qz), 55) * 9, 2.5 + hash(Math.round(qx), Math.round(qz), 56) * 3);
  }
  // where the map's streets cross the line at its level: a level crossing by rule (src/render/junctions.ts; the world
  // leaves out one where the rail stands well off the ground, a bridge the map didn't mark)
  const crossings: NonNullable<WorldSquare['crossings']> = [];
  if (real) for (const c of real.cover) {
    if (c.cls !== 'r') continue;
    // the street sampled every metre along it: a crossing is where it comes within 1.2 m of the track and is more than
    // 4 m off it 12 m before and after (so not a street the line runs along, as a tram in the street does)
    const xs: number[] = [], zs: number[] = [], ds: number[] = [], dir: number[] = [];
    for (let k = 2; k < c.pts.length; k += 2) {
      const ax = c.pts[k - 2]!, az = c.pts[k - 1]!, bx = c.pts[k]!, bz = c.pts[k + 1]!, L = Math.hypot(bx - ax, bz - az); if (L < 0.3) continue;
      if (ctx.track(ax, az) > L + 20 && ctx.track(bx, bz) > L + 20) { xs.push(NaN); zs.push(NaN); ds.push(99); dir.push(0, 0); continue; }
      for (let t = 0; t < L; t += 1) { xs.push(ax + (bx - ax) * t / L); zs.push(az + (bz - az) * t / L); ds.push(ctx.track(xs[xs.length - 1]!, zs[zs.length - 1]!)); dir.push((bx - ax) / L, (bz - az) / L); }
    }
    for (let q = 12; q < ds.length - 12; q++) {
      if (ds[q]! > 1.2 || ds[q]! > ds[q - 1]! || ds[q]! > ds[q + 1]! || ds[q - 12]! < 4 || ds[q + 12]! < 4) continue;
      const x = xs[q]!, z = zs[q]!;
      if (!(x >= X0 && x < X0 + SQ && z >= Z0 && z < Z0 + SQ) || crossings.some(p => Math.hypot(p.x - x, p.z - z) < 15) || ctx.underBridge?.(x, z)) continue;
      crossings.push({ x, z, rx: dir[q * 2]!, rz: dir[q * 2 + 1]!, w: c.w });
    }
  }
  // the big areas first, so a church's yard draws over a field, the map's water over every land cover, the rule's fields
  // too (one whose middle is on an islet reached out over the Venetian lagoon), and the streets last (coverOrder)
  const sized = cover.map(c => { let A = 0; if (c.cls !== 'r') for (let k = 0, j = c.pts.length - 2; k < c.pts.length; j = k, k += 2) A += c.pts[j]! * c.pts[k + 1]! - c.pts[k]! * c.pts[j + 1]!; return { c, cls: c.cls, a: Math.abs(A) / 2 }; });
  sized.sort(coverOrder); cover.splice(0, cover.length, ...sized.map(q => q.c));
  return { head: { v: 2, square: key, src: 'by rule round a skeleton line (tier 0, src/render/tier0/scenery.ts)' }, pieces, trees: Float32Array.from(trees), chimneys: new Float32Array(0), cover, hedges, ...(real?.bridges.length ? { bridges: real.bridges } : {}), ...(real?.portals.length ? { portals: real.portals } : {}), ...(crossings.length ? { crossings } : {}),
    ...(bounds.length ? { bounds } : {}), ...(gates.length ? { gates } : {}) };
}


/** Whether a point is inside one of the route's stations' mapped buildings, train sheds or signal boxes (PlaceDef.
 *  structures, drawn by src/render/stations.ts), for SceneryCtx.station: looked up afresh whenever the route's places
 *  change (a skeleton line's mapped stations arrive with its data). */
export function stationBuildings(route: { origin: { lat: number; lon: number }; places: Record<string, { structures?: { kind: string; outline: [number, number][] }[] }> }): (x: number, z: number) => boolean {
  let seen: object | null = null, rings: { r: Float32Array; x0: number; x1: number; z0: number; z1: number }[] = [];
  const o = route.origin;
  return (x, z) => {
    if (seen !== route.places) {
      seen = route.places; rings = [];
      for (const pl of Object.values(route.places)) for (const st of pl.structures ?? []) {
        if ((st.kind !== 'building' && st.kind !== 'shed' && st.kind !== 'signalbox') || st.outline.length < 3) continue;
        const r = Float32Array.from(st.outline.flatMap(([la, lo]) => { const p = toXZ(la, lo, o); return [p.x, p.z]; }));
        let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (let q = 0; q < r.length; q += 2) { x0 = Math.min(x0, r[q]!); x1 = Math.max(x1, r[q]!); z0 = Math.min(z0, r[q + 1]!); z1 = Math.max(z1, r[q + 1]!); }
        rings.push({ r, x0, x1, z0, z1 });
      }
    }
    return rings.some(w => x >= w.x0 - 3 && x <= w.x1 + 3 && z >= w.z0 - 3 && z <= w.z1 + 3 && inside(w.r, x, z));
  };
}
