// A built line's world squares made on the device (docs/decisions/ADR-2026-12-06-world-on-device.md, stage E): the
// open map's streets, water and land for each square (src/render/tier0/osm.ts, OpenFreeMap), its buildings from the
// line's detail pack (tools/line/detail-pack.mjs: Overture's footprints, heights and roof shapes, one file a square)
// in place of the map's merged outlines, and the trees, hedges and the rest by the same rules as tier 0
// (src/render/tier0/scenery.ts), in the same shape as a hosted square (WorldSquare), so the one building generator
// draws it. Where a square has no pack (not built yet, or not answered) its buildings are the map's.
import type { Piece, Roof, WorldSquare } from '../world/tiles.ts';
import type { BuildStyle } from '../../sim/packs.ts';
import { OsmSource, building } from '../tier0/osm.ts';
import { sceneryFor, type SceneryCtx } from '../tier0/scenery.ts';

/** One square's pack: each building as [x, z (dm from the square's corner), height (dm, 0: by rule), roof ('' none, or
 *  tools/line/detail-pack.mjs's letter), footprint (half metres from x, z, as x, z pairs)]. */
export interface SquarePack { v: 1; square: string; src: string; b: [number, number, number, string, number[]][] }
/** The roof shapes the pack's letters name, as the building generator's (src/render/world/tiles.ts, Roof). */
const ROOFS: Record<string, Roof> = { f: 'f', g: 'p', h: 'h', p: 'y', s: 'p', a: 'h', m: 'p', n: 'h', b: 'p', d: 'y', o: 'y', r: 'p' };

/** A built line's squares from the device: the map's tiles (one source for the journey), the pack's buildings, the
 *  rules' trees. `pack(key)` gives a square's pack or null; `track` how far a point is from the nearest track. */
export function deviceSquares(opts: { origin: { lat: number; lon: number }; styleAt(x: number, z: number): BuildStyle; track(x: number, z: number): number; station?(x: number, z: number): boolean; pack(key: string): Promise<SquarePack | null> }): (key: string) => Promise<WorldSquare | null> {
  const osm = new OsmSource(opts.origin, opts.styleAt), SQ = 1000;
  const ctx: SceneryCtx = { towns: [], track: opts.track, styleAt: opts.styleAt, ...(opts.station ? { station: opts.station } : {}) };
  return async key => {
    const [real, pack] = await Promise.all([osm.square(key).catch(() => null), opts.pack(key).catch(() => null)]);
    if (!real) return null;   // (no map here: the hosted square, or none)
    if (pack?.b.length) {
      const [i, j] = key.split('_').map(Number) as [number, number], x0 = i * SQ, z0 = j * SQ, pieces: Piece[] = [];
      for (const [bx, bz, h, roof, rel] of pack.b) {
        const cx = x0 + bx / 10, cz = z0 + bz / 10, pts: number[] = [];
        for (let q = 0; q + 1 < rel.length; q += 2) pts.push(cx + rel[q]! / 2, cz + rel[q + 1]! / 2);
        const p = building(pts, h / 10, 0, opts.styleAt(cx, cz), Math.floor(cx * 7 + cz * 13));
        if (!p) continue;
        const r = ROOFS[roof]; if (r) p.roof = r;
        pieces.push(p);
      }
      real.pieces = pieces; real.buildings = pieces.length;
    }
    return sceneryFor(key, ctx, real);
  };
}
