// Where nothing grows, from a world square's cover (World.bareAt): its water (a), the coast's sea (u) and its beaches,
// sand and shingle (n), an island (l) cut out of the sea; indexed by BARE_CELL cell, so a lookup is a cell and a ring or
// two (the lineside asks a few thousand times a section).
import type { WorldSquare } from './tiles.ts';

const BARE_CELL = 50;
export interface BareIndex { cells: Map<number, number[]>; rings: { cls: string; pts: Float32Array }[] }
const cellKey = (i: number, j: number) => (i + 50000) * 100000 + (j + 50000);

/** A square's bare areas, indexed. */
export function bareIndex(sq: Pick<WorldSquare, 'cover'>): BareIndex {
  const rings = sq.cover.filter(c => c.cls === 'a' || c.cls === 'u' || c.cls === 'n' || c.cls === 'l'), cells = new Map<number, number[]>();
  rings.forEach((c, id) => {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let q = 0; q < c.pts.length; q += 2) { x0 = Math.min(x0, c.pts[q]!); x1 = Math.max(x1, c.pts[q]!); z0 = Math.min(z0, c.pts[q + 1]!); z1 = Math.max(z1, c.pts[q + 1]!); }
    for (let i = Math.floor(x0 / BARE_CELL); i <= Math.floor(x1 / BARE_CELL); i++) for (let j = Math.floor(z0 / BARE_CELL); j <= Math.floor(z1 / BARE_CELL); j++) { const k = cellKey(i, j), l = cells.get(k); if (l) l.push(id); else cells.set(k, [id]); }
  });
  return { cells, rings: rings.map(c => ({ cls: c.cls, pts: c.pts })) };
}

const inRing = (p: Float32Array, x: number, z: number): boolean => {
  let inside = false;
  for (let a = 0, b = p.length - 2; a < p.length; b = a, a += 2) { const az = p[b + 1]!, bz = p[a + 1]!; if ((az > z) !== (bz > z) && x < (p[a]! - p[b]!) * (z - az) / (bz - az) + p[b]!) inside = !inside; }
  return inside;
};

/** Whether (x, z) is bare in the index: in water or on a beach, or in the sea and not on an island in it. */
export function bareIn(b: BareIndex, x: number, z: number): boolean {
  let sea = false, land = false;
  for (const id of b.cells.get(cellKey(Math.floor(x / BARE_CELL), Math.floor(z / BARE_CELL))) ?? []) {
    const r = b.rings[id]!; if (!inRing(r.pts, x, z)) continue;
    if (r.cls === 'a' || r.cls === 'n') return true;
    if (r.cls === 'u') sea = true; else land = true;
  }
  return sea && !land;
}
