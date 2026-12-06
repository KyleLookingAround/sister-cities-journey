// Roads on bridges, by rule, wherever OpenStreetMap maps one (the world squares' Q lines, tools/line/junctions.mjs; the
// map's bridges on skeleton lines, src/render/tier0/osm.ts): a deck carrying the road between the ground at its two ends
// (the terrain models have no bridges, so the ground under the span is the river, the road or the valley it crosses),
// with a gentle camber of a crest over a long span, parapets each side, an abutment into the bank at each end and piers
// where it stands high over a long span. Its look is the region's style pack's (`build.bridges`, src/sim/packs.ts):
// brick in Victorian Britain, stone in the Alps and the south of France, concrete in Germany and on every motorway and
// trunk road, steel for a footbridge, each from data, never per place. Other railways' bridges (any line but the one
// ridden) and aqueducts are drawn the same way, ballast or water on the deck, in the pack's `rail` and `water` kinds. The water and the bank under the span are the
// ground's cover, left open. A bridge over the railway the passenger rides on is the line's (src/render/landmarks.ts,
// its overbridges), so it's left out here. One merged mesh a square, drawn with the buildings' material (no façade).
import * as THREE from 'three';
import type { Builder } from './builder.ts';
import { mapColor } from '../palette.ts';

/** What a bridge is built of. */
export type BridgeKind = 'brick' | 'stone' | 'concrete' | 'steel';
/** The style pack's bridges: what a road bridge, a main road's (motorway, trunk, primary over 14 m) and a footbridge are. */
export interface BridgeStyle { road?: BridgeKind; main?: BridgeKind; foot?: BridgeKind; rail?: BridgeKind; water?: BridgeKind }
/** A road on a bridge as the square or the map gives it: its width and line (x, z pairs). */
export interface BridgeLine { w: number; pts: Float32Array | number[] }

const KIND: Record<BridgeKind, { side: string; fb: string; coping: string; cfb: string; fascia: number; parapet: number; pierEvery: number; pier: number }> = {
  brick: { side: 'bridge-brick', fb: '#7e4636', coping: 'bridge-coping', cfb: '#a9a090', fascia: 1.2, parapet: 1.1, pierEvery: 12, pier: 1.8 },
  stone: { side: 'bridge-stone', fb: '#9a9384', coping: 'bridge-coping', cfb: '#b7b0a0', fascia: 1.2, parapet: 1.0, pierEvery: 14, pier: 2.0 },
  concrete: { side: 'bridge-concrete', fb: '#a3a199', coping: 'bridge-concrete-dark', cfb: '#7f7e78', fascia: 0.9, parapet: 1.0, pierEvery: 26, pier: 1.2 },
  steel: { side: 'bridge-steel', fb: '#4b5a63', coping: 'bridge-steel', cfb: '#4b5a63', fascia: 0.6, parapet: 1.15, pierEvery: 30, pier: 0.5 },
};
const colours = new Map<string, THREE.Color>();
const col = (name: string, fb: string) => { let c = colours.get(name); if (!c) { c = mapColor(name, fb); colours.set(name, c); } return c; };

/** A bridge's kind by its road's width (a footbridge, a main road) and the style pack. */
export function bridgeKind(w: number, style: BridgeStyle | undefined): BridgeKind {
  if (w <= 3.5) return style?.foot ?? 'steel';
  if (w >= 14) return style?.main ?? 'concrete';
  return style?.road ?? 'concrete';
}

const STEP = 8;   // m between the deck's sections (a curve's bend shows little at that; half the triangles of 4 m)

/**
 * One road bridge into `b`: its line resampled every STEP m, the deck's top straight between the ground just beyond each
 * end (a crest of up to 1.2 m over a long span), never under the ground it passes over; parapets, abutments, and piers
 * every so often where it stands 3 m or more over a span of 30 m or more. `skip(x, z)` says where the passenger's line
 * is: a bridge near it isn't drawn (the line's own overbridge), unless the line runs on the roads (`onRoads`) and the
 * bridge carries it (most of it near). Returns the triangles added.
 */
export function drawBridge(b: Builder, br: BridgeLine, heightAt: (x: number, z: number) => number, kind: BridgeKind, skip?: (x: number, z: number) => boolean, surface: 'road' | 'ballast' | 'water' = 'road', onRoads = false): number {
  const P = br.pts, n = P.length / 2; if (n < 2) return 0;
  // the line, resampled
  const xs: number[] = [], zs: number[] = [];
  let len = 0;
  for (let k = 1; k < n; k++) len += Math.hypot(P[k * 2]! - P[k * 2 - 2]!, P[k * 2 + 1]! - P[k * 2 - 1]!);
  if (len < 3) return 0;
  const m = Math.max(2, Math.ceil(len / STEP));
  { let k = 1, acc = 0, segL = Math.hypot(P[2]! - P[0]!, P[3]! - P[1]!);
    for (let q = 0; q <= m; q++) {
      const s = len * q / m; while (k < n - 1 && acc + segL < s) { acc += segL; k++; segL = Math.hypot(P[k * 2]! - P[k * 2 - 2]!, P[k * 2 + 1]! - P[k * 2 - 1]!); }
      const t = segL > 0 ? Math.min(1, (s - acc) / segL) : 0;
      xs.push(P[k * 2 - 2]! + (P[k * 2]! - P[k * 2 - 2]!) * t); zs.push(P[k * 2 - 1]! + (P[k * 2 + 1]! - P[k * 2 - 1]!) * t);
    } }
  // left out where it's near the passenger's line (the line draws its own overbridge); but on a line that runs on the
  // roads (`onRoads`: a bus, a tram), one it runs along, most of it near the line (over a river on the map's road bridge),
  // is drawn, its parapets either side
  if (skip) { let near = 0; for (let q = 0; q <= m; q++) if (skip(xs[q]!, zs[q]!)) near++; if (near > 0 && (!onRoads || near < (m + 1) * 0.6 || len < 20)) return 0; }
  // the ground just beyond each end, where the road meets the bank or the embankment
  const dir = (a: number, c: number) => { const dx = xs[c]! - xs[a]!, dz = zs[c]! - zs[a]!, L = Math.hypot(dx, dz) || 1; return [dx / L, dz / L] as const; };
  const [d0x, d0z] = dir(1, 0), [d1x, d1z] = dir(m - 1, m);
  const g0 = heightAt(xs[0]! + d0x * 1.5, zs[0]! + d0z * 1.5), g1 = heightAt(xs[m]! + d1x * 1.5, zs[m]! + d1z * 1.5);
  if (!Number.isFinite(g0) || !Number.isFinite(g1)) return 0;
  const crest = Math.min(1.2, len * 0.012), K = KIND[kind];
  const top: number[] = [], under: number[] = [];
  for (let q = 0; q <= m; q++) {
    const t = q / m, g = heightAt(xs[q]!, zs[q]!);
    under.push(Number.isFinite(g) ? g : Math.min(g0, g1));
    top.push(Math.max(g0 + (g1 - g0) * t + crest * 4 * t * (1 - t), q > 0 && q < m ? under[q]! + 0.3 : -Infinity));
  }
  const before = b.triangles;
  const road = surface === 'water' ? col('cover-water', '#3c5464') : surface === 'ballast' ? col('ballast', '#8a847a') : col('cover-street', '#4a4a48'), side = col(K.side, K.fb), coping = col(K.coping, K.cfb), soffit = col('bridge-soffit', '#5d5a55');
  const hw = br.w / 2 + 0.35, pw = 0.3;   // the deck's half width: the road and a strip each side; the parapet's thickness
  const sec = (q: number) => { const a = Math.max(0, q - 1), c = Math.min(m, q + 1), dx = xs[c]! - xs[a]!, dz = zs[c]! - zs[a]!, L = Math.hypot(dx, dz) || 1; return { x: xs[q]!, z: zs[q]!, nx: -dz / L, nz: dx / L, y: top[q]! }; };
  for (let q = 0; q < m; q++) {
    const A = sec(q), B = sec(q + 1);
    const at = (S: typeof A, o: number, y: number) => b.v(S.x + S.nx * o, y, S.z + S.nz * o, side);
    // the road on top (its own colour), the soffit under it, the fascias down each side
    const yA = A.y + 0.04, yB = B.y + 0.04;
    { const r = [b.v(A.x - A.nx * hw, yA, A.z - A.nz * hw, road), b.v(A.x + A.nx * hw, yA, A.z + A.nz * hw, road), b.v(B.x + B.nx * hw, yB, B.z + B.nz * hw, road), b.v(B.x - B.nx * hw, yB, B.z - B.nz * hw, road)]; b.quad(r[0]!, r[1]!, r[2]!, r[3]!, 0, 1, 0); }
    { const fa = A.y - K.fascia, fb = B.y - K.fascia;
      const s = [b.v(A.x - A.nx * (hw + pw), fa, A.z - A.nz * (hw + pw), soffit), b.v(A.x + A.nx * (hw + pw), fa, A.z + A.nz * (hw + pw), soffit), b.v(B.x + B.nx * (hw + pw), fb, B.z + B.nz * (hw + pw), soffit), b.v(B.x - B.nx * (hw + pw), fb, B.z - B.nz * (hw + pw), soffit)]; b.quad(s[0]!, s[1]!, s[2]!, s[3]!, 0, -1, 0);
      for (const o of [-1, 1]) {
        const w = o * (hw + pw), py = K.parapet;
        // the outer face from the soffit to the parapet's top, the inner face of the parapet, its coping
        const f = [at(A, w, fa), at(B, w, fb), at(B, w, B.y + py), at(A, w, A.y + py)]; b.quad(f[0]!, f[1]!, f[2]!, f[3]!, A.nx * o, 0, A.nz * o);
        const wi = o * hw, i = [at(A, wi, A.y), at(B, wi, B.y), at(B, wi, B.y + py), at(A, wi, A.y + py)]; b.quad(i[0]!, i[1]!, i[2]!, i[3]!, -A.nx * o, 0, -A.nz * o);
        const c = [b.v(A.x + A.nx * wi, A.y + py, A.z + A.nz * wi, coping), b.v(A.x + A.nx * w, A.y + py, A.z + A.nz * w, coping), b.v(B.x + B.nx * w, B.y + py, B.z + B.nz * w, coping), b.v(B.x + B.nx * wi, B.y + py, B.z + B.nz * wi, coping)]; b.quad(c[0]!, c[1]!, c[2]!, c[3]!, 0, 1, 0);
      } }
  }
  // the abutments: a block into the bank at each end, the width of the deck, down below the ground
  const yaw = (q: number, a: number, c: number) => { void q; return Math.atan2(zs[c]! - zs[a]!, xs[c]! - xs[a]!); };
  for (const [q, a, c, g] of [[0, 0, 1, g0], [m, m - 1, m, g1]] as const) {
    const S = sec(q), lo = Math.min(g, under[q]!) - 1.5;
    if (S.y - lo > 0.6) b.box(S.x, S.z, lo, S.y - 0.02, 2.2, (hw + pw) * 2 + 0.4, yaw(q, a, c), side, null);
  }
  // piers under a long, high span, square to the deck (the ground under each from the terrain)
  if (len >= 30) {
    const every = Math.max(K.pierEvery, len / Math.max(1, Math.floor(len / K.pierEvery)));
    for (let s = every; s < len - every * 0.5; s += every) {
      const q = Math.round(s / len * m); if (q <= 0 || q >= m) continue;
      const S = sec(q), clear = S.y - K.fascia - under[q]!; if (clear < 3) continue;
      b.box(S.x, S.z, under[q]! - 1, S.y - K.fascia + 0.02, K.pier, (hw + pw) * 2 - 0.4, yaw(q, Math.max(0, q - 1), Math.min(m, q + 1)), side, null);
    }
  }
  return b.triangles - before;
}
