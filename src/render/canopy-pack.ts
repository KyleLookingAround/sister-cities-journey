// A line's detail pack's trees and boundaries for one square, back in the world's shapes (tools/line/pack-canopy.mjs
// writes them): the trees near the line as the tiles' trees (x, z, height, spread), the walls and fences as bounds, the
// hedges as hedges and the gates as gates, so the device draws them as a built square's (src/render/buildings.ts).
import type { Bound, Gate, Hedge } from './world/tiles.ts';

const SQ = 1000;
/** A square's packed fields (`w`, `t`), for the square i_j. */
export interface CanopyPack { w?: (string | number)[][]; t?: number[] }
export function unpackTreesAndWalls(pack: CanopyPack, si: number, sj: number): { trees: Float32Array; bounds: Bound[]; hedges: Hedge[]; gates: Gate[] } {
  const X = si * SQ, Z = sj * SQ, bounds: Bound[] = [], hedges: Hedge[] = [], gates: Gate[] = [];
  for (const row of pack.w ?? []) {
    const kind = String(row[0]), n = row.slice(1).map(Number);
    if (kind[0] === 'G') { gates.push({ kind: kind.slice(1), yaw: n[0]! * Math.PI / 180, x: X + n[1]! / 2, z: Z + n[2]! / 2 }); continue; }
    const pts = new Float32Array(n.length - 1);
    for (let k = 1; k < n.length; k += 2) { pts[k - 1] = X + n[k]! / 2; pts[k] = Z + n[k + 1]! / 2; }
    if (kind === 'h') hedges.push({ h: n[0]! / 10, pts }); else bounds.push({ kind, h: n[0]! / 10, pts });
  }
  const t = pack.t ?? [], trees = new Float32Array(t.length);
  for (let k = 0; k < t.length; k += 4) { trees[k] = X + t[k]! / 10; trees[k + 1] = Z + t[k + 1]! / 10; trees[k + 2] = t[k + 2]! / 10; trees[k + 3] = t[k + 3]! / 10; }
  return { trees, bounds, hedges, gates };
}
