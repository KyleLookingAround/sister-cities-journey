#!/usr/bin/env node
// How built-up the land round each skeleton station is, from the Global Human Settlement Layer (GHSL, the European
// Commission's Joint Research Centre, CC BY 4.0; docs/DATA.md): the built-up surface (GHS-BUILT-S, 2020) and the
// average building height (GHS-BUILT-H ANBH, 2018), both at 3 arcseconds (about 100 m). For each station of a country,
// the share of the land built up in rings round it and the buildings' mean height near it, so a tier-0 town's reach,
// density and storeys can come from data (src/render/tier0/scenery.ts) rather than from the station's size alone.
// GHSL's tiles (10 degrees square, LZW-compressed GeoTIFFs in 256 px blocks) are fetched a country at a time, only the
// blocks round the stations decoded, and deleted before the next country: nothing raw is kept or hosted.
//    node tools/line/ghsl.mjs --country HR [--country IE ...]   writes src/data/builtup/<country>.json
import { mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2), countries = args.flatMap((a, i) => (a === '--country' ? [args[i + 1]] : []));
if (!countries.length) { console.error('usage: node tools/line/ghsl.mjs --country <code> [--country ...]'); process.exit(1); }
export const CREDIT = 'Built-up land round skeleton stations: GHSL, © European Union, 1995-2026, the Joint Research Centre\'s GHS-BUILT-S R2023A (2020) and GHS-BUILT-H R2023A (2018), CC BY 4.0, summarised into rings round each station';
const BASE = 'https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL';
const LAYERS = {
  s: `${BASE}/GHS_BUILT_S_GLOBE_R2023A/GHS_BUILT_S_E2020_GLOBE_R2023A_4326_3ss/V1-0/tiles/GHS_BUILT_S_E2020_GLOBE_R2023A_4326_3ss_V1_0_R{r}_C{c}.zip`,
  h: `${BASE}/GHS_BUILT_H_GLOBE_R2023A/GHS_BUILT_H_ANBH_E2018_GLOBE_R2023A_4326_3ss/V1-0/tiles/GHS_BUILT_H_ANBH_E2018_GLOBE_R2023A_4326_3ss_V1_0_R{r}_C{c}.zip`,
};
const RINGS = [300, 700, 1200, 2000];   // m: the rings' outer edges
const NEAR = 700;                        // m: the mean height of the buildings within this of the station
const CELL = 0.000833333333;             // degrees a pixel (3 arcseconds)

// ---- a tiled, LZW-compressed GeoTIFF (classic or BigTIFF; float32 or 16-bit), read a block at a time ----
function tiff(file) {
  const b = readFileSync(file), le = b.toString('latin1', 0, 2) === 'II';
  const u16 = o => (le ? b.readUInt16LE(o) : b.readUInt16BE(o)), u32 = o => (le ? b.readUInt32LE(o) : b.readUInt32BE(o));
  const u64 = o => Number(le ? b.readBigUInt64LE(o) : b.readBigUInt64BE(o)), big = u16(2) === 43;
  const tags = new Map(), ifd = big ? u64(8) : u32(4), n = big ? u64(ifd) : u16(ifd), entry = big ? 20 : 12, inline = big ? 8 : 4;
  for (let k = 0; k < n; k++) {
    const e = ifd + (big ? 8 : 2) + k * entry, tag = u16(e), type = u16(e + 2), count = big ? u64(e + 4) : u32(e + 4);
    const size = { 1: 1, 2: 1, 3: 2, 4: 4, 6: 1, 7: 1, 8: 2, 9: 4, 11: 4, 12: 8, 16: 8 }[type] ?? 1;
    if (![256, 258, 259, 322, 323, 324, 325, 339, 33922].includes(tag)) continue;   // (only what the reader needs)
    const v0 = e + (big ? 12 : 8), at = count * size <= inline ? v0 : big ? u64(v0) : u32(v0), vals = [];
    for (let q = 0; q < count; q++) vals.push(type === 3 ? u16(at + q * 2) : type === 4 ? u32(at + q * 4) : type === 16 ? u64(at + q * 8) : type === 12 ? (le ? b.readDoubleLE(at + q * 8) : b.readDoubleBE(at + q * 8)) : u32(at + q * 4));
    tags.set(tag, vals);
  }
  const W = tags.get(256)[0], tw = tags.get(322)[0], th = tags.get(323)[0], offs = tags.get(324), lens = tags.get(325);
  const bits = tags.get(258)?.[0] ?? 32, float = (tags.get(339)?.[0] ?? 3) === 3, bpp = bits / 8;
  const [, , , lon0, lat0] = tags.get(33922), across = Math.ceil(W / tw), cache = new Map();
  if (tags.get(259)[0] !== 5) throw new Error(`${file}: not LZW`);
  const block = (i, j) => {
    const k = j * across + i; let v = cache.get(k); if (v) return v;
    const out = lzw(b.subarray(offs[k], offs[k] + lens[k]), tw * th * bpp);
    v = new Float32Array(tw * th); const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
    for (let q = 0; q < v.length; q++) v[q] = float ? dv.getFloat32(q * 4, le) : bits === 16 ? dv.getUint16(q * 2, le) : dv.getUint8(q);
    if (cache.size > 64) cache.delete(cache.keys().next().value);
    cache.set(k, v); return v;
  };
  // a pixel's value at (lat, lon), NaN outside the tile
  return (lat, lon) => {
    const px = Math.floor((lon - lon0) / CELL), py = Math.floor((lat0 - lat) / CELL);
    if (px < 0 || py < 0 || px >= W || py >= W) return NaN;
    return block(Math.floor(px / tw), Math.floor(py / th))[(py % th) * tw + (px % tw)];
  };
}
/** TIFF's LZW (MSB first, codes of 9 to 12 bits, 256 clear, 257 the end, the width growing one code early). */
function lzw(src, size) {
  const out = new Uint8Array(size); let o = 0, bit = 0, width = 9, dict = [], prev = null;
  const reset = () => { dict = []; for (let k = 0; k < 256; k++) dict.push([k]); dict.push(null, null); width = 9; prev = null; };
  const read = () => { let v = 0; for (let k = 0; k < width; k++) { const byte = src[bit >> 3]; v = (v << 1) | ((byte >> (7 - (bit & 7))) & 1); bit++; } return v; };
  reset();
  while ((bit + width) <= src.length * 8) {
    const code = read(); if (code === 257) break;
    if (code === 256) { reset(); continue; }
    let entry = dict[code];
    if (!entry) entry = [...prev, prev[0]];
    for (const v of entry) if (o < size) out[o++] = v;
    if (prev) dict.push([...prev, entry[0]]);
    prev = entry;
    if (dict.length + 1 >= 1 << width && width < 12) width++;
  }
  return out;
}

// ---- the stations and their rings ----
const tileOf = (lat, lon) => [Math.floor((89.1 - lat) / 10) + 1, Math.floor((lon + 180) / 10) + 1];   // R, C (the 10-degree tiles, rows from 89.1 N)
for (const cc of countries) {
  const places = JSON.parse(readFileSync(join(root, `src/data/network/skeleton/places/${cc}.json`), 'utf8')).places;
  const pts = places.map(p => [p[1], p[2]]);
  const tiles = new Map(); for (const [la, lo] of pts) { const [r, c] = tileOf(la, lo); tiles.set(`${r}_${c}`, [r, c]); }
  const dir = join(tmpdir(), `ghsl-${process.pid}-${cc}`); mkdirSync(dir, { recursive: true });
  const readers = new Map();
  for (const [key, [r, c]] of tiles) for (const [layer, url] of Object.entries(LAYERS)) {
    const u = url.replace('{r}', r).replace('{c}', c), zip = join(dir, `${layer}-${key}.zip`);
    const res = await fetch(u); if (!res.ok) { console.warn(`${cc}: ${layer} R${r} C${c}: ${res.status}`); continue; }
    writeFileSync(zip, Buffer.from(await res.arrayBuffer()));
    execFileSync('unzip', ['-o', '-q', '-j', zip, '*.tif', '-d', join(dir, `${layer}-${key}`)]); rmSync(zip, { force: true });
    const tif = join(dir, `${layer}-${key}`, execFileSync('ls', [join(dir, `${layer}-${key}`)]).toString().trim().split('\n')[0]);
    readers.set(`${layer}-${key}`, tiff(tif));
  }
  const at = (layer, la, lo) => { const [r, c] = tileOf(la, lo), f = readers.get(`${layer}-${r}_${c}`); return f ? f(la, lo) : NaN; };
  const out = {};
  for (const [la, lo] of pts) {
    const kLon = 111320 * Math.cos(la * Math.PI / 180), R = RINGS.at(-1), step = 100;
    const built = RINGS.map(() => 0), cells = RINGS.map(() => 0); let hs = 0, hn = 0;
    for (let dz = -R; dz <= R; dz += step) for (let dx = -R; dx <= R; dx += step) {
      const d = Math.hypot(dx, dz); if (d > R) continue;
      const ring = RINGS.findIndex(r => d <= r), plat = la - dz / 111320, plon = lo + dx / kLon;
      const s = at('s', plat, plon); if (!(s >= 0)) continue;
      built[ring] += Math.min(1, s / 10000); cells[ring]++;   // (m² built of a 100 m cell's 10,000)
      if (d <= NEAR && s > 500) { const h = at('h', plat, plon); if (h > 0) { hs += h * s; hn += s; } }
    }
    out[`${la.toFixed(4)},${lo.toFixed(4)}`] = [...built.map((b, k) => Math.round(cells[k] ? 100 * b / cells[k] : 0)), Math.round(hn ? 10 * hs / hn : 0)];
  }
  rmSync(dir, { recursive: true, force: true });
  const file = join(root, `src/data/builtup/${cc}.json`); mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ note: `Each skeleton station of ${cc} by its "lat,lon" (4 places): the per cent of the land built up within ${RINGS.join(', ')} m (each ring outside the last), then the mean building height (dm) within ${NEAR} m, built-up surface weighted. By tools/line/ghsl.mjs.`, credit: CREDIT, stations: out }) + '\n');
  console.log(JSON.stringify({ country: cc, stations: pts.length, tiles: tiles.size, KB: Math.round(readFileSync(file).length / 1024) }));
}
