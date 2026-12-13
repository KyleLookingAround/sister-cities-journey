// Mapterhorn's terrain for the build tools (approved by the owner for the tools and for players' devices, 7 December
// 2026): the best open elevation for each place merged into one set of terrarium-encoded tiles (height = R × 256 + G +
// B ÷ 256 − 32768 m), 512 px lossless WebP. In England it's the Environment Agency's LIDAR composite DTM 1 m (Open
// Government Licence), on Ordnance Datum Newlyn as the EA's own service is (docs/decisions/ADR-2026-12-06-world-on-device.md,
// The datum), so a chunk filled from here matches its neighbours from the EA's WCS.
//
// Bulk, never tile by tile from the live endpoint: `pmtiles extract` (the pmtiles CLI, a data tool like osmium) cuts
// the tiles a box needs out of Mapterhorn's archives on download.mapterhorn.com by range requests (zoom 13 and up from
// the zoom-6 square's archive, 6-<x>-<y>.pmtiles; zoom 12 and below from planet.pmtiles), and this reads the cut archive
// (PMTiles v3) itself. The tiles are kept in data/raw/mapterhorn-terrarium/<z>/<x>/<y>.webp and the shared raw store
// (tools/rawstore.mjs, mapterhorn-terrarium: each tile under its live key, so another session reads them tile by tile
// and never extracts again; the extracts themselves are bulk files and stay out). The pmtiles CLI (the owner's
// approval, tools/ only) is used from the path, else fetched once into data/raw/bin/ from its release; ImageMagick's
// `convert` decodes the WebP.
//
//    await mhGrid(e0, n0, e1, n1, w, h, zoom)   a box in National Grid metres, w by h samples, rows from the north, as
//                                         tools/line/ea.mjs eaGrid answers it; NaN where Mapterhorn has nothing
//    await mhTiles(west, south, east, north, zoom)  make sure the tiles over a box are in data/raw/ (one extract per archive)
//    mhTile(z, x, y)                      one tile's heights, Float32Array 512 × 512 (rows from the north), or null
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { toBNG } from './ea.mjs';
import { extract, openArchive, tileId } from './pmtiles.mjs';
export { openArchive, tileId };
import { rawKeep, rawPull } from '../rawstore.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const DIR = join(root, 'data/raw/mapterhorn-terrarium');
const HOST = 'https://download.mapterhorn.com';
export const TILE = 512;
export const CREDIT = 'Terrain where the EA\'s service refused: Mapterhorn (mapterhorn.com), from the same sources under their own licences (https://download.mapterhorn.com/attribution.json)';

// ---- the tile grid (web Mercator) ----
const rad = Math.PI / 180;
const tx = (lon, z) => (lon + 180) / 360 * 2 ** z;
const ty = (lat, z) => (1 - Math.log(Math.tan(lat * rad) + 1 / Math.cos(lat * rad)) / Math.PI) / 2 * 2 ** z;
const lonOf = (x, z) => x / 2 ** z * 360 - 180;
const latOf = (y, z) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) / rad;
/** The archive that holds a tile: the zoom-6 square's for zoom 13 and up, else the planet's. */
const archiveOf = (z, x, y) => z >= 13 ? `6-${Math.floor(x / 2 ** (z - 6))}-${Math.floor(y / 2 ** (z - 6))}.pmtiles` : 'planet.pmtiles';

// ---- tiles ----
const tilePath = (z, x, y) => join(DIR, String(z), String(x), `${y}.webp`);
const decode = webp => {
  // ImageMagick (convert) decodes the lossless WebP exactly; the heights from its RGB
  const rgb = execFileSync('convert', ['webp:-', '-depth', '8', 'rgb:-'], { input: webp, maxBuffer: 4 << 20 });
  const out = new Float32Array(TILE * TILE);
  for (let i = 0; i < out.length; i++) out[i] = rgb[i * 3] * 256 + rgb[i * 3 + 1] + rgb[i * 3 + 2] / 256 - 32768;
  return out;
};
const cache = new Map();
/** One tile's heights from data/raw/ (after mhTiles), or null where Mapterhorn has none. */
export function mhTile(z, x, y) {
  const k = `${z}/${x}/${y}`; if (cache.has(k)) return cache.get(k);
  const p = tilePath(z, x, y), h = existsSync(p) ? decode(readFileSync(p)) : null;
  if (cache.size > 64) cache.delete(cache.keys().next().value);
  cache.set(k, h); return h;
}
/** The tiles over a box at a zoom, cut from Mapterhorn's archives once (one extract per archive the box touches) and
 *  kept in data/raw/mapterhorn-terrarium/. A tile the archive doesn't have (the open sea) is marked by an empty file. */
export async function mhTiles(west, south, east, north, z) {
  const x0 = Math.floor(tx(west, z)), x1 = Math.floor(tx(east, z)), y0 = Math.floor(ty(north, z)), y1 = Math.floor(ty(south, z));
  const missing = new Map();
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) if (!existsSync(tilePath(z, x, y)) && !(await rawPull(`mapterhorn-terrarium/${z}/${x}/${y}.webp`))) {
    const a = archiveOf(z, x, y); if (!missing.has(a)) missing.set(a, []); missing.get(a).push([x, y]);
  }
  for (const [name, tiles] of missing) {
    const xs = tiles.map(t => t[0]), ys = tiles.map(t => t[1]);
    // the box of just these tiles, pulled in a little so the extract doesn't take the next row too
    const e = 1e-7, bbox = [lonOf(Math.min(...xs), z) + e, latOf(Math.max(...ys) + 1, z) + e, lonOf(Math.max(...xs) + 1, z) - e, latOf(Math.min(...ys), z) - e];
    const out = join(tmpdir(), `mapterhorn-${process.pid}-${z}-${xs[0]}-${ys[0]}.pmtiles`);
    await extract(`${HOST}/${name}`, out, bbox, z, z);
    const arc = openArchive(out);
    for (const [x, y] of tiles) { const b = arc.tile(z, x, y), p = tilePath(z, x, y); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, b ?? Buffer.alloc(0)); if (b?.length) await rawKeep(`mapterhorn-terrarium/${z}/${x}/${y}.webp`); }
    rmSync(out, { force: true });
  }
}

// ---- a box in National Grid metres, as eaGrid answers it ----
/** National Grid eastings and northings to WGS84 latitude and longitude: toBNG turned round by Newton's method (a few
 *  steps from the grid's own origin; within a millimetre of where toBNG puts it back). */
export function fromBNG(E, N) {
  let lat = 49 + (N + 100000) / 111200, lon = -2 + (E - 400000) / (111200 * Math.cos(lat * rad));
  for (let i = 0; i < 6; i++) {
    const [e, n] = toBNG(lat, lon), d = 1e-5, [eA, nA] = toBNG(lat + d, lon), [eO, nO] = toBNG(lat, lon + d);
    const a = (eA - e) / d, b = (eO - e) / d, c = (nA - n) / d, dd = (nO - n) / d, det = a * dd - b * c, dE = E - e, dN = N - n;
    lat += (dd * dE - b * dN) / det; lon += (a * dN - c * dE) / det;
    if (Math.abs(dE) + Math.abs(dN) < 1e-3) break;
  }
  return [lat, lon];
}
/** The heights over a box in National Grid metres, w by h samples at the cells' middles, rows from the north (as
 *  tools/line/ea.mjs eaGrid gives them), from Mapterhorn's tiles at a zoom, interpolated between their pixels. */
export async function mhGrid(e0, n0, e1, n1, w, h, z) {
  // where each sample falls: a 9 by 9 lattice turned exactly, the rest between (the grid is smooth over a chunk)
  const L = 8, lat = [], lon = [];
  for (let j = 0; j <= L; j++) for (let i = 0; i <= L; i++) { const [la, lo] = fromBNG(e0 + (e1 - e0) * i / L, n1 - (n1 - n0) * j / L); lat.push(la); lon.push(lo); }
  const at = (arr, u, v) => { const i = Math.min(L - 1, Math.floor(u * L)), j = Math.min(L - 1, Math.floor(v * L)), s = u * L - i, t = v * L - j, k = j * (L + 1) + i;
    return (arr[k] * (1 - s) + arr[k + 1] * s) * (1 - t) + (arr[k + L + 1] * (1 - s) + arr[k + L + 2] * s) * t; };
  await mhTiles(Math.min(...lon), Math.min(...lat), Math.max(...lon), Math.max(...lat), z);
  const out = new Float32Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const u = (i + 0.5) / w, v = (j + 0.5) / h, la = at(lat, u, v), lo = at(lon, u, v);
    // the pixel's middle is at +0.5: bilinear between the four round the sample
    const px = tx(lo, z) * TILE - 0.5, py = ty(la, z) * TILE - 0.5, x = Math.floor(px), y = Math.floor(py), fx = px - x, fy = py - y;
    const get = (X, Y) => { const t = mhTile(z, Math.floor(X / TILE), Math.floor(Y / TILE)); return t ? t[(Y - Math.floor(Y / TILE) * TILE) * TILE + (X - Math.floor(X / TILE) * TILE)] : NaN; };
    const a = get(x, y), b = get(x + 1, y), c = get(x, y + 1), d = get(x + 1, y + 1);
    out[j * w + i] = (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
  }
  return out;
}
/** The coarsest zoom whose pixel is within 1.6 times a sample every res metres, at a latitude, from zoom 12 (the planet
 *  archive's last): in England zoom 15 for the 1 m towns (against the EA's own 1 m chunk at Northwood, 7 December 2026:
 *  median -0.02 m, 0.10 m RMS over 250,000 samples, zoom 16 no closer), 13 for every 4 m, 12 for 8 m and 32 m. */
export const zoomFor = (res, lat) => { const m = 40075016.686 * Math.cos(lat * rad) / TILE; for (let z = 12; z <= 16; z++) if (m / 2 ** z <= 1.6 * res) return z; return 16; };
