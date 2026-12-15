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
 *  so a look reads one cell's. The cells are made a 2 km tile at a time, the first time a point in it is asked for
 *  (each segment filed first under the tiles its cells fall in): a long journey's whole track filed up front was
 *  seconds and much garbage before the start screen (Plymouth to Inverness, 14 December), and a cell holds the same
 *  segments in the same order either way. */
export function trackDistance(tracks: { x: number; z: number }[][], reach = 320): (x: number, z: number) => number {
  const C = 100, PER = 20, cells = new Map<number, number[]>(), key = (i: number, j: number) => (i + 30000) * 60000 + (j + 30000);
  const tiles = new Map<number, number[]>(), made = new Set<number>(), tkey = (I: number, J: number) => (I + 3000) * 6000 + (J + 3000);
  for (const t of tracks) for (let q = 1; q < t.length; q++) {
    const a = t[q - 1]!, b = t[q]!;
    const i0 = Math.floor((Math.min(a.x, b.x) - reach) / C), i1 = Math.floor((Math.max(a.x, b.x) + reach) / C);
    const j0 = Math.floor((Math.min(a.z, b.z) - reach) / C), j1 = Math.floor((Math.max(a.z, b.z) + reach) / C);
    for (let I = Math.floor(i0 / PER); I <= Math.floor(i1 / PER); I++) for (let J = Math.floor(j0 / PER); J <= Math.floor(j1 / PER); J++) {
      const k = tkey(I, J); let l = tiles.get(k); if (!l) { l = []; tiles.set(k, l); } l.push(a.x, a.z, b.x, b.z);
    }
  }
  /** A tile's cells: its segments filed under each of its cells within `reach` of them, in the tracks' order. */
  const make = (I: number, J: number): void => {
    const k = tkey(I, J); made.add(k); const l = tiles.get(k); if (!l) return;
    for (let s = 0; s < l.length; s += 4) {
      const ax = l[s]!, az = l[s + 1]!, bx = l[s + 2]!, bz = l[s + 3]!;
      const i0 = Math.max(I * PER, Math.floor((Math.min(ax, bx) - reach) / C)), i1 = Math.min(I * PER + PER - 1, Math.floor((Math.max(ax, bx) + reach) / C));
      const j0 = Math.max(J * PER, Math.floor((Math.min(az, bz) - reach) / C)), j1 = Math.min(J * PER + PER - 1, Math.floor((Math.max(az, bz) + reach) / C));
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const c0 = key(i, j); let c = cells.get(c0); if (!c) { c = []; cells.set(c0, c); } c.push(ax, az, bx, bz); }
    }
    tiles.delete(k);
  };
  return (x, z) => {
    const i = Math.floor(x / C), j = Math.floor(z / C), I = Math.floor(i / PER), J = Math.floor(j / PER);
    if (!made.has(tkey(I, J))) make(I, J);
    const c = cells.get(key(i, j)); if (!c) return Infinity;
    let best = Infinity;
    for (let k = 0; k < c.length; k += 4) {
      const ax = c[k]!, az = c[k + 1]!, dx = c[k + 2]! - ax, dz = c[k + 3]! - az, L = dx * dx + dz * dz;
      const t = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L)) : 0, d = Math.hypot(x - ax - t * dx, z - az - t * dz);
      if (d < best) best = d;
    }
    return best;
  };
}
