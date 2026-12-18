// A square put together (docs/streams/world-on-device.md, One world builder, step 4): its described buildings through
// the passes in their order, the hedgerow trees by rule, and its text. Pure (no fs, no DOM): tools/osm-to-world.mjs
// gathers the map, the LIDAR and the canopy map and hands the parts here.
import type { BuildStyle } from '../../sim/packs.ts';
import { piecesText, treeLine, chimneyLine } from './format.ts';
import { ringArea, type P2 } from './geometry.ts';
import { greenRoofs, joinRows, rowKinds, splitHouse, standOn, type Described } from './pieces.ts';

/** A square's buildings once each is described: one standing on another's roof, green roofs from the roof gardens
 *  (`gardens`, every square's), a small house's wings split off, a terrace's houses joined into rows, and the rows'
 *  kinds and fronts by the streets. The pieces, how many stand on another and how many roofs are green. */
export function buildingPieces(described: Described[], gardens: P2[][], streets: { w: number; pts: P2[] }[], style: BuildStyle): { pieces: Described[]; stood: number; green: number } {
  const stood = standOn(described), green = greenRoofs(described, gardens);
  const split = described.flatMap(d => d.house && d.fill < 0.8 && ringArea(d.ring) < 320 ? splitHouse(d) : [d]);
  const pieces = joinRows(split);
  rowKinds(pieces, streets, style);
  return { pieces, stood, green };
}

const hash = (n: number, k: number): number => { const s = Math.sin(n * 12.9898 + k * 78.233) * 43758.5453; return s - Math.floor(s); };
export interface Tree { x: number; z: number; h: number; r: number }
/** Hedgerow trees by rule (no survey in Britain): one every 35 to 70 m along each hedge, 9 to 15 m tall, in the square
 *  (i, j of `size` m) and not within 6 m of a tree already there. Added to `trees`; how many. */
export function hedgerowTrees(hedges: { pts: P2[] }[], trees: Tree[], si: number, sj: number, size = 1000): number {
  const before = trees.length;
  for (const d of hedges) for (let k = 1; k < d.pts.length; k++) {
    const [ax, az] = d.pts[k - 1]!, [bx, bz] = d.pts[k]!, L = Math.hypot(bx - ax, bz - az);
    for (let q = 10 + hash(Math.round(ax * 5 + az * 3), 21) * 30; q < L; q += 35 + hash(Math.round(ax + q * 7), 22) * 35) {
      const x = ax + (bx - ax) * q / L, z = az + (bz - az) * q / L, sd = Math.round(x * 3 + z * 5);
      if (x >= si * size && x < (si + 1) * size && z >= sj * size && z < (sj + 1) * size && !trees.some(t => Math.abs(t.x - x) < 6 && Math.abs(t.z - z) < 6)) trees.push({ x, z, h: 9 + hash(sd, 23) * 6, r: 3 + hash(sd, 24) * 1.5 });
    }
  }
  return trees.length - before;
}

/** A square's text (decodeWorld's): its head, its pieces, its trees, its chimneys, its cover's lines, then its hedges'
 *  and boundaries' lines. */
export function squareText(head: unknown, parts: { pieces: Described[]; trees: Tree[]; chimneys: Tree[]; cover: string[]; hedges: string[]; bounds: string[] }, si: number, sj: number): string {
  return JSON.stringify(head) + '\n' + piecesText(parts.pieces as never, si, sj) + '\n' + treeLine(parts.trees, si, sj) + '\n' + chimneyLine(parts.chimneys, si, sj) + '\n' + parts.cover.join('\n') + '\n' + [...parts.hedges, ...parts.bounds].map(l => l + '\n').join('');
}
