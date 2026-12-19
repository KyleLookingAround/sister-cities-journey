// A built line's fine terrain made on the device (docs/decisions/ADR-2026-12-06-world-on-device.md, stage C): the
// same 2 m tiles the line's hosted `terrain/fine/` holds, resampled from the heights' source (src/data/terrain/
// heights.json: Mapterhorn, each country's open survey; LIDAR in Britain, on Ordnance Datum like the built tiles) at
// FINE_Z, about 5.8 m a pixel in Britain: the finest zoom whose tiles for a whole line cost no more than the line's
// hosted fine tiles (the gate's half (b): the Hope Valley 30 tiles, about 2.6 MB, against 3.2 MB hosted; zoom 14 was
// 65 tiles, 5.7 MB), its golden views "same" and "slight" against their own references (7 December 2026). The contract is junctions' (src/render/terrain.ts, Heights.addFine): given a fine tile's key i_j in the
// route's frame, the text addFine reads (heights in decimetres on the tile's own cell corners, the grid encoded as
// src/render/tier0/ground.ts's encodeGrid does), or null where there are no heights: the source has no tile that fine
// there (no national survey: the hook uses the line's hosted tile), or none could be had. Raw heights:
// the formation, the river channels and the sea apply after, in addFine. A web tile is fetched once for every fine tile
// on it and kept for the next few (KEEP); a tile the source doesn't answer is tried at the fallback's (dem.ts).
import { toLatLon } from '../../sim/geo.ts';
import { encodeGrid } from '../tier0/ground.ts';
import { decodeTime, fetchTile, type Tile } from '../tier0/dem.ts';
import { fallbackSource, heightSource } from '../tier0/heights-source.ts';

const FINE_Z = 13;
const KEEP = 8, TIMEOUT = 12000;    // web tiles kept (about 1 MB each, decoded); ms one may take
const SRC = heightSource(), BACK = fallbackSource();
const tiles = new Map<string, Promise<Tile | null>>();
/** The web tiles that came from the fallback (levelled to the line's base: deviceFine). */
const back = new WeakSet<Tile>();
/** What the reader fetched (for the checks): web tiles, from the fallback, failed. */
const fineCounts = { tiles: 0, fellBack: 0, /** fine tiles with fallback samples levelled to the base */ levelled: 0, failed: 0, /** web tiles the source has none of (404) */ none: 0, fine: 0, resampleMs: 0, decode: decodeTime };
(globalThis as { __fine0?: typeof fineCounts }).__fine0 = fineCounts;   // (for the checks)

function webTile(x: number, y: number): Promise<Tile | null> {
  const key = `${FINE_Z}/${x}/${y}`; let p = tiles.get(key);
  if (p) { tiles.delete(key); tiles.set(key, p); return p; }   // the most recently asked last
  p = (async () => {
    // the source's 404 is "no survey this fine here" (Mapterhorn has only Copernicus's 30 m model at zoom 12 and below):
    // null, so the line's hosted tile is used for it (the coordinator's rule: hosted terrain kept where there's no
    // survey), not the fallback's, which is coarser still; an error or a time-out falls back
    let none = false;
    for (const src of [SRC, ...(BACK ? [BACK] : [])]) for (let k = 0; k < 2 && !none; k++) {
      const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), TIMEOUT);   // cosmetic: one fetch's time limit
      const t = await fetchTile(src, key, ctl.signal, src === SRC ? () => { none = true; } : undefined); clearTimeout(timer);
      if (t) { fineCounts.tiles++; if (src !== SRC) { fineCounts.fellBack++; back.add(t); } return t; }
      if (none) { fineCounts.none++; return null; }
    }
    fineCounts.failed++; return null;
  })();
  tiles.set(key, p);
  if (tiles.size > KEEP) tiles.delete(tiles.keys().next().value!);
  return p;
}

const tileX = (lon: number) => (lon + 180) / 360 * 2 ** FINE_Z;
const tileY = (lat: number) => { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** FINE_Z; };

/** The reader for a route's frame: a fine tile's key (i_j), its size (m a side) and samples a side → addFine's text.
 *  baseAt: the line's own coarse ground (its bundled base, from the survey the hosted tiles were made from), which a
 *  fallback tile's samples are levelled to: shifted by their median difference from it, so the fallback's surface (a
 *  metre or more off the primary's in most places, 5 m in Paris, its town and its hillsides coarser) meets the line as
 *  the primary's does and isn't cut into a cutting the length of the line (Hope Valley, 19 December). */
export function deviceFine(origin: { lat: number; lon: number }, size: number, n: number, baseAt?: (x: number, z: number) => number): (key: string) => Promise<string | null> {
  return async key => {
    const [i, j] = key.split('_').map(Number) as [number, number], cell = size / (n - 1);
    // the web tiles under the fine tile's corners, all in before any sample is taken
    const fx: number[] = [], fy: number[] = [];
    for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) { const p = toLatLon(i * size + a * cell, j * size + b * cell, origin); fx.push(tileX(p.lon)); fy.push(tileY(p.lat)); }
    const need = new Map<string, Promise<Tile | null>>();
    for (let k = 0; k < fx.length; k++) { const tx = Math.floor(fx[k]!), ty = Math.floor(fy[k]!), id = `${tx}/${ty}`; if (!need.has(id)) need.set(id, webTile(tx, ty)); }
    const got = new Map<string, Tile | null>(); for (const [id, p] of need) got.set(id, await p);
    const v = new Int32Array(n * n), t0 = performance.now(), fell: number[] = [];
    for (let k = 0; k < v.length; k++) {
      const tx = Math.floor(fx[k]!), ty = Math.floor(fy[k]!), t = got.get(`${tx}/${ty}`); if (!t) return null;
      const T = t.t, px = Math.min(T - 1.001, Math.max(0, (fx[k]! - tx) * T - 0.5)), py = Math.min(T - 1.001, Math.max(0, (fy[k]! - ty) * T - 0.5));
      const a = Math.floor(px), b = Math.floor(py), u = px - a, w = py - b, q = b * T + a, tv = t.v;
      v[k] = Math.round(((tv[q]! * (1 - u) + tv[q + 1]! * u) * (1 - w) + (tv[q + T]! * (1 - u) + tv[q + T + 1]! * u) * w) * 10);
      if (baseAt && back.has(t)) fell.push(k);
    }
    // (the samples from the fallback, levelled to the base by their median difference from it)
    if (fell.length) {
      const d: number[] = [];
      for (const k of fell) { const y = baseAt!(i * size + (k % n) * cell, j * size + Math.floor(k / n) * cell); if (Number.isFinite(y)) d.push(v[k]! / 10 - y); }
      if (d.length) { d.sort((a, b) => a - b); const shift = Math.round(d[d.length >> 1]! * 10); for (const k of fell) v[k] = v[k]! - shift; fineCounts.levelled++; }
    }
    const text = encodeGrid(v, n, n); fineCounts.fine++; fineCounts.resampleMs += performance.now() - t0;
    return text;
  };
}
