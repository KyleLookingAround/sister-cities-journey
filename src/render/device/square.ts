// A built line's world squares made on the device (docs/decisions/ADR-2026-12-06-world-on-device.md, stage E): the
// open map's streets, water and land for each square (src/render/tier0/osm.ts, OpenFreeMap), its buildings from the
// line's detail pack (tools/line/detail-pack.mjs: Overture's footprints, heights and roof shapes, one file a square)
// in place of the map's merged outlines, its walls, hedges and surveyed trees near the line from the pack too
// (tools/line/pack-canopy.mjs, src/render/canopy-pack.ts), and the woods beyond and the rest by the same rules as tier 0
// (src/render/tier0/scenery.ts), in the same shape as a hosted square (WorldSquare), so the one building generator
// draws it. Where a square has no pack (not built yet, or not answered) its buildings are the map's.
import type { Kind, Piece, Roof, WorldSquare } from '../world/tiles.ts';
import type { BuildStyle } from '../../sim/packs.ts';
import { OsmSource, building } from '../tier0/osm.ts';
import { sceneryFor, type SceneryCtx } from '../tier0/scenery.ts';
import { unpackTreesAndWalls, type CanopyPack } from '../canopy-pack.ts';

/** One square's pack: each building as [x, z (dm from the square's corner), height (dm, 0: by rule), roof ('' none, or
 *  tools/line/detail-pack.mjs's letter), footprint (half metres from x, z, as x, z pairs), and where the hosted square
 *  had it too its look there: [roof, wall, top, kind] as a Piece's]. */
export interface SquarePack extends CanopyPack { v: 1; square: string; src: string; b: [number, number, number, string, number[], [Roof, string, string, Kind]?][] }
/** m from the line within which the pack's trees are the surveyed ones (tools/line/pack-canopy.mjs's band). */
const BAND = 300;
/** The roof shapes the pack's letters name, as the building generator's (src/render/world/tiles.ts, Roof). */
export const ROOFS: Record<string, Roof> = { f: 'f', g: 'p', h: 'h', p: 'y', s: 'p', a: 'h', m: 'p', n: 'h', b: 'p', d: 'y', o: 'y', r: 'p' };

/** A built line's squares from the device: the map's tiles (one source for the journey), the pack's buildings, the
 *  rules' trees. `pack(key)` gives a square's pack or null; `track` how far a point is from the nearest track out in
 *  the open (what nothing is built or grown on), `near` from any track, tunnels too (the pack's band, as
 *  tools/line/detail-pack.mjs measured it). `square` makes a square; `skyline` only its pack's buildings, for the far
 *  skyline (no map tiles fetched). */
export function deviceSquares(opts: { origin: { lat: number; lon: number }; styleAt(x: number, z: number): BuildStyle; track(x: number, z: number): number; near?(x: number, z: number): number; station?(x: number, z: number): boolean; pack(key: string): Promise<SquarePack | null> }): { square(key: string): Promise<WorldSquare | null>; skyline(key: string): Promise<WorldSquare | null> } {
  const osm = new OsmSource(opts.origin, opts.styleAt), SQ = 1000, near = opts.near ?? opts.track;
  const ctx: SceneryCtx = { towns: [], track: opts.track, styleAt: opts.styleAt, ...(opts.station ? { station: opts.station } : {}) };
  const piecesOf = (key: string, pack: SquarePack): Piece[] => {
    const [i, j] = key.split('_').map(Number) as [number, number], x0 = i * SQ, z0 = j * SQ, pieces: Piece[] = [];
    for (const [bx, bz, h, roof, rel, look] of pack.b) {
      const cx = x0 + bx / 10, cz = z0 + bz / 10, pts: number[] = [];
      for (let q = 0; q + 1 < rel.length; q += 2) pts.push(cx + rel[q]! / 2, cz + rel[q + 1]! / 2);
      const p = building(pts, h / 10, 0, opts.styleAt(cx, cz), Math.floor(cx * 7 + cz * 13));
      if (!p) continue;
      const r = ROOFS[roof]; if (r) p.roof = r;
      if (look) { p.roof = look[0]; p.wall = look[1]; p.top = look[2]; p.kind = look[3]; }
      pieces.push(p);
    }
    return pieces;
  };
  return {
    async square(key) {
      const [real, pack] = await Promise.all([osm.square(key).catch(() => null), opts.pack(key).catch(() => null)]);
      if (!real) return null;   // (no map here: the hosted square, or none)
      if (pack?.b.length) { real.pieces = piecesOf(key, pack); real.buildings = real.pieces.length; }
      const [i, j] = key.split('_').map(Number) as [number, number];
      return sceneryFor(key, ctx, real, pack && (pack.w || pack.t) ? { ...unpackTreesAndWalls(pack, i, j), band: BAND, near } : undefined);
    },
    async skyline(key) {
      const pack = await opts.pack(key).catch(() => null); if (!pack) return null;
      return { head: { v: 2, square: key, src: 'a detail pack (src/render/device/square.ts)' }, pieces: piecesOf(key, pack), trees: new Float32Array(0), chimneys: new Float32Array(0), cover: [], hedges: [] };
    },
  };
}

/** How far a point is from the nearest of these tracks (x, z points), m, for the squares' rules: exact within `reach`
 *  m, Infinity beyond where no track is that near. Each segment is filed under every 100 m cell within `reach` of it,
 *  so a look reads one cell's. */
export function trackDistance(tracks: { x: number; z: number }[][], reach = 320): (x: number, z: number) => number {
  const C = 100, cells = new Map<number, number[]>(), key = (i: number, j: number) => (i + 30000) * 60000 + (j + 30000);
  for (const t of tracks) for (let q = 1; q < t.length; q++) {
    const a = t[q - 1]!, b = t[q]!;
    for (let i = Math.floor((Math.min(a.x, b.x) - reach) / C); i <= Math.floor((Math.max(a.x, b.x) + reach) / C); i++)
      for (let j = Math.floor((Math.min(a.z, b.z) - reach) / C); j <= Math.floor((Math.max(a.z, b.z) + reach) / C); j++) {
        const k = key(i, j); let c = cells.get(k); if (!c) { c = []; cells.set(k, c); } c.push(a.x, a.z, b.x, b.z);
      }
  }
  return (x, z) => {
    const c = cells.get(key(Math.floor(x / C), Math.floor(z / C))); if (!c) return Infinity;
    let best = Infinity;
    for (let k = 0; k < c.length; k += 4) {
      const ax = c[k]!, az = c[k + 1]!, dx = c[k + 2]! - ax, dz = c[k + 3]! - az, L = dx * dx + dz * dz;
      const t = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L)) : 0, d = Math.hypot(x - ax - t * dx, z - az - t * dz);
      if (d < best) best = d;
    }
    return best;
  };
}
