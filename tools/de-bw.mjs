// Baden-Württemberg's open geodata, for the tools that build a region in Germany (tools/de-bw-terrain.mjs and
// tools/de-bw-world.mjs): the Landesamt für Geoinformation und Landentwicklung's (LGL) Open GeoData portal,
// https://opengeodata.lgl-bw.de, under the Datenlizenz Deutschland – Namensnennung – Version 2.0 (dl-de/by-2-0):
// "Datenquelle: LGL, www.lgl-bw.de, dl-de/by-2-0". Each product comes in 2 km tiles named by their south-west corner in
// kilometres of ETRS89 / UTM zone 32N (tileOf):
//   DGM1   the terrain, every 1 m (heights above NHN in the DHHN2016 datum), as XYZ text in a ZIP (~11 MB a tile)
//   nDOM1  everything standing on the ground (buildings, trees) in metres over the DGM, every 1 m: the image-matched
//          surface (leaf-on aerial photographs) less the DGM, as a GeoTIFF in a ZIP
//   LoD2   every building as a 3D model with standard roof shapes (CityGML in a ZIP): the ALKIS outline, its measured
//          height and its roof type
// Everything downloaded is kept as it came in data/raw/de-bw/ (git-ignored), a few seconds apart, and decoded here.
//
// Also: WGS84 latitude and longitude to UTM 32N (ETRS89 and WGS84 agree to well under a metre here), a reader for the
// ZIPs (stored or deflated entries), for the GeoTIFFs (strips or tiles; none, LZW or deflate; float32), and for the
// buildings in LoD2's CityGML.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync, inflateSync } from 'node:zlib';

export const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const rawDir = join(root, 'data/raw/de-bw');
export const LGL_ATTRIBUTION = 'Datenquelle: LGL, www.lgl-bw.de, dl-de/by-2-0';
const BASE = 'https://opengeodata.lgl-bw.de/data';
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------------------------------------------------------------------------------------------------------------
// UTM zone 32N on GRS80 (Krüger's series; millimetres within the zone)
const A = 6378137, F = 1 / 298.257222101, K0 = 0.9996, L0 = 9 * Math.PI / 180;
const n = F / (2 - F), A1 = A / (1 + n) * (1 + n * n / 4 + n ** 4 / 64);
const al = [n / 2 - 2 / 3 * n * n + 5 / 16 * n ** 3, 13 / 48 * n * n - 3 / 5 * n ** 3, 61 / 240 * n ** 3];
const be = [n / 2 - 2 / 3 * n * n + 37 / 96 * n ** 3, 1 / 48 * n * n + 1 / 15 * n ** 3, 17 / 480 * n ** 3];
const de = [2 * n - 2 / 3 * n * n - 2 * n ** 3, 7 / 3 * n * n - 8 / 5 * n ** 3, 56 / 15 * n ** 3];
/** Latitude and longitude (degrees) to [easting, northing] in UTM 32N. */
export function toUTM(lat, lon) {
  const p = lat * Math.PI / 180, l = lon * Math.PI / 180 - L0, e = Math.sqrt(F * (2 - F));
  const t = Math.sinh(Math.atanh(Math.sin(p)) - e * Math.atanh(e * Math.sin(p)));
  const xi = Math.atan2(t, Math.cos(l)), eta = Math.atanh(Math.sin(l) / Math.sqrt(1 + t * t));
  let x = eta, y = xi;
  for (let j = 1; j <= 3; j++) { x += al[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta); y += al[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta); }
  return [500000 + K0 * A1 * x, K0 * A1 * y];
}
/** [easting, northing] in UTM 32N to latitude and longitude (degrees). */
export function fromUTM(E, N) {
  const xi = N / (K0 * A1), eta = (E - 500000) / (K0 * A1);
  let x = xi, y = eta;
  for (let j = 1; j <= 3; j++) { x -= be[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta); y -= be[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta); }
  const chi = Math.asin(Math.sin(x) / Math.cosh(y));
  let p = chi; for (let j = 1; j <= 3; j++) p += de[j - 1] * Math.sin(2 * j * chi);
  return [p * 180 / Math.PI, (L0 + Math.atan2(Math.sinh(y), Math.cos(x))) * 180 / Math.PI];
}

// ---------------------------------------------------------------------------------------------------------------
// Downloads
/** The products, each: its folder on the portal and its tiles' file name from the corner (km). */
export const PRODUCTS = {
  dgm1: { dir: 'dgm', file: (e, n) => `dgm1_32_${e}_${n}_2_bw.zip` },
  ndom1: { dir: 'ndom1', file: (e, n) => `ndom1_32_${e}_${n}_2_bw.zip` },
  lod2: { dir: 'lod2', file: (e, n) => `LoD2_32_${e}_${n}_2_bw.zip` },
};
/** The 2 km tile holding a UTM point: its corner in km (the portal's grid: odd eastings, even northings, as its 2x2 km
 *  grid layer's metadata names them, e.g. dgm1_32_515_5442_2_bw.zip). */
export const tileOf = (E, N) => [Math.floor((E - 1000) / 2000) * 2 + 1, Math.floor(N / 2000) * 2];
/** A product's tile, downloaded once into data/raw/de-bw/<product>/: the ZIP's bytes, or null if the portal has none. */
export async function download(product, e, n) {
  const p = PRODUCTS[product], name = p.file(e, n), dir = join(rawDir, product), file = join(dir, name), none = file + '.none';
  if (existsSync(file)) return readFileSync(file);
  if (existsSync(none)) return null;
  mkdirSync(dir, { recursive: true });
  for (let tries = 0; ; tries++) {
    try {
      const res = await fetch(`${BASE}/${p.dir}/${name}`, { headers: { 'User-Agent': 'twin-towns-express data tools' } });
      if (res.status === 404) { writeFileSync(none, ''); return null; }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer()); writeFileSync(file, buf);
      process.stdout.write(`[${product} ${e}_${n} ${(buf.length / 1048576).toFixed(1)} MB]`); await sleep(2000);
      return buf;
    } catch (err) {
      if (tries >= 5) throw err;
      console.log(`  retrying ${name}: ${err.message}`); await sleep(3000 * 2 ** tries);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// ZIPs: the central directory's entries, each read on demand
export function unzip(buf) {
  let eocd = buf.length - 22; while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error('not a zip');
  const count = buf.readUInt16LE(eocd + 10); let p = buf.readUInt32LE(eocd + 16); const out = [];
  for (let k = 0; k < count; k++) {
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20), nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nl); p += 46 + nl + xl + cl;
    out.push({ name, read: () => { const lnl = buf.readUInt16LE(off + 26), lxl = buf.readUInt16LE(off + 28), d = buf.subarray(off + 30 + lnl + lxl, off + 30 + lnl + lxl + size); return method === 0 ? d : inflateRawSync(d); } });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Rasters: a 2 km tile every 1 m as a Float32Array of 2000 rows from the north, each sample its cell's middle; NaN in a
// void. Decoded once and cached as .f32 next to the ZIP.
export const TILE = 2000;
/** A DGM1 square into its tile, from its XYZ text ("E N H" a line, the cells' middles). */
function parseXYZ(text, e, n, v) {
  const E0 = e * 1000, N0 = n * 1000; let p = 0;
  while (p < text.length) {
    let q = text.indexOf('\n', p); if (q < 0) q = text.length;
    const line = text.slice(p, q).trim(); p = q + 1; if (!line) continue;
    const [x, y, h] = line.split(/[\s,;]+/).map(Number);
    const i = Math.floor(x - E0), j = TILE - 1 - Math.floor(y - N0);
    if (i >= 0 && j >= 0 && i < TILE && j < TILE && Number.isFinite(h)) v[j * TILE + i] = h;
  }
}
/** LZW as TIFF writes it (MSB first, codes growing early). */
function lzw(src) {
  const out = []; let dict = [], bits = 9, pos = 0, prev = null;
  const reset = () => { dict = []; for (let k = 0; k < 256; k++) dict.push([k]); dict.push(null, null); bits = 9; };
  const read = () => { let v = 0; for (let k = 0; k < bits; k++) { const byte = src[(pos + k) >> 3]; v = (v << 1) | ((byte >> (7 - ((pos + k) & 7))) & 1); } pos += bits; return v; };
  reset();
  while ((pos + bits) <= src.length * 8) {
    const code = read();
    if (code === 256) { reset(); prev = null; continue; }
    if (code === 257) break;
    let entry;
    if (code < dict.length && dict[code]) entry = dict[code];
    else if (prev) entry = [...prev, prev[0]];
    else break;
    for (const b of entry) out.push(b);
    if (prev) dict.push([...prev, entry[0]]);
    prev = entry;
    if (dict.length + 1 >= (1 << bits) && bits < 12) bits++;
  }
  return Uint8Array.from(out);
}
/** A single-band float32 (or integer) GeoTIFF: its samples, width, height and where its top-left corner is. */
export function readTiff(buf) {
  const le = buf.toString('latin1', 0, 2) === 'II', u16 = o => le ? buf.readUInt16LE(o) : buf.readUInt16BE(o), u32 = o => le ? buf.readUInt32LE(o) : buf.readUInt32BE(o);
  if (u16(2) !== 42) throw new Error('not a classic TIFF');
  const ifd = u32(4), count = u16(ifd), tags = {};
  const size = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 11: 4, 12: 8, 16: 8 };
  for (let k = 0; k < count; k++) {
    const o = ifd + 2 + k * 12, tag = u16(o), type = u16(o + 2), cnt = u32(o + 4), bytes = size[type] * cnt, at = bytes <= 4 ? o + 8 : u32(o + 8), vals = [];
    for (let q = 0; q < Math.min(cnt, 1 << 20); q++) {
      const a = at + q * size[type];
      vals.push(type === 3 ? u16(a) : type === 4 ? u32(a) : type === 12 ? (le ? buf.readDoubleLE(a) : buf.readDoubleBE(a)) : type === 11 ? (le ? buf.readFloatLE(a) : buf.readFloatBE(a)) : type === 2 ? buf[a] : buf[a]);
    }
    tags[tag] = type === 2 ? String.fromCharCode(...vals).replace(/\0+$/, '') : vals;
  }
  const w = tags[256][0], h = tags[257][0], bps = tags[258]?.[0] ?? 8, comp = tags[259]?.[0] ?? 1, fmt = tags[339]?.[0] ?? 1, pred = tags[317]?.[0] ?? 1, nodata = tags[42113] ? parseFloat(tags[42113]) : NaN;
  const tiled = !!tags[322], tw = tiled ? tags[322][0] : w, th = tiled ? tags[323][0] : (tags[278]?.[0] ?? h);
  const offs = tiled ? tags[324] : tags[273], lens = tiled ? tags[325] : tags[279], across = Math.ceil(w / tw), B = bps / 8;
  const out = new Float32Array(w * h).fill(NaN);
  offs.forEach((off, k) => {
    let d = buf.subarray(off, off + lens[k]);
    if (comp === 5) d = lzw(d); else if (comp === 8 || comp === 32946) d = inflateSync(d); else if (comp !== 1) throw new Error(`TIFF compression ${comp}`);
    const rows = Math.min(th, tiled ? th : h - k * th), dv = new DataView(d.buffer, d.byteOffset, d.byteLength);
    if (pred === 2) for (let r = 0; r < rows; r++) for (let c = 1; c < tw; c++) for (let b = 0; b < B; b++) { const at = (r * tw + c) * B + b; if (B === 1) d[at] = (d[at] + d[at - B]) & 255; }
    if (pred === 3) {   // floating-point predictor: each row differenced bytewise, its samples split into byte planes, most
      // significant first (so read big-endian after)
      const row = new Uint8Array(tw * B);
      for (let r = 0; r < rows; r++) {
        const base = r * tw * B; for (let c = 1; c < tw * B; c++) d[base + c] = (d[base + c] + d[base + c - 1]) & 255;
        for (let c = 0; c < tw; c++) for (let b = 0; b < B; b++) row[c * B + b] = d[base + b * tw + c];
        d.set(row, base);
      }
    }
    const x0 = tiled ? (k % across) * tw : 0, y0 = tiled ? Math.floor(k / across) * th : k * th;
    for (let r = 0; r < rows; r++) for (let c = 0; c < tw; c++) {
      const x = x0 + c, y = y0 + r; if (x >= w || y >= h) continue;
      const a = (r * tw + c) * B; let v;
      if (fmt === 3) v = B === 4 ? dv.getFloat32(a, pred === 3 ? false : le) : dv.getFloat64(a, le);
      else v = B === 1 ? d[a] : B === 2 ? (fmt === 2 ? dv.getInt16(a, le) : dv.getUint16(a, le)) : (fmt === 2 ? dv.getInt32(a, le) : dv.getUint32(a, le));
      out[y * w + x] = v === nodata || v < -1000 ? NaN : v;
    }
  });
  const tie = tags[33922], scale = tags[33550];
  return { w, h, v: out, x0: tie ? tie[3] : 0, y0: tie ? tie[4] : 0, res: scale ? scale[0] : 1, compression: comp };
}
/** A raster product's tile (dgm1 or ndom1) every 1 m, rows from the north; null where the portal has none. */
export async function raster(product, e, n) {
  const cache = join(rawDir, product, `${e}_${n}.f32`);
  if (existsSync(cache)) return new Float32Array(readFileSync(cache).buffer.slice(0));
  const zip = await download(product, e, n); if (!zip) return null;
  const entries = unzip(zip);
  // each ZIP holds the tile's four 1 km squares
  let v = new Float32Array(TILE * TILE).fill(NaN), parts = 0;
  for (const x of entries) {
    if (product === 'dgm1' && /\.xyz$/i.test(x.name)) { parseXYZ(x.read().toString('latin1'), e, n, v); parts++; }
    if (product !== 'dgm1' && /\.tiff?$/i.test(x.name)) {
      const t = readTiff(x.read()); parts++;
      if (t.res !== 1) throw new Error(`${product} ${e}_${n}: ${t.res} m cells`);
      // placed on the tile's metre grid from the GeoTIFF's tie point (its top-left corner)
      const di = Math.round(t.x0 - e * 1000), dj = Math.round(n * 1000 + TILE - t.y0);
      for (let j = 0; j < t.h; j++) for (let i = 0; i < t.w; i++) { const a = i + di, b = j + dj; if (a >= 0 && b >= 0 && a < TILE && b < TILE) v[b * TILE + a] = t.v[j * t.w + i]; }
    }
  }
  if (!parts) throw new Error(`nothing to read in ${product} ${e}_${n}: ${entries.map(x => x.name).join(', ')}`);
  writeFileSync(cache, Buffer.from(v.buffer));
  return v;
}
/** The licence text that came with a tile, if any (the ZIPs carry it). */
export function licenceIn(product, e, n) {
  const file = join(rawDir, product, PRODUCTS[product].file(e, n)); if (!existsSync(file)) return null;
  const l = unzip(readFileSync(file)).find(x => /lizenz|licen|nutzung|readme/i.test(x.name));
  return l ? { name: l.name, text: l.read().toString('utf8') } : null;
}

// ---------------------------------------------------------------------------------------------------------------
// LoD2: each building's outline (its GroundSurface, or failing that the lowest ring of its walls), its measured height
// and its roof type, in UTM metres. Building parts are joined to their building: the tallest part's height, the
// parts' outlines each kept.
/** CityGML's roof type codes (the AdV's): 1000 flat, 2100 shed, 2200 offset shed, 3100 gable, 3200 hip, 3300 half
 *  hip, 3400 mansard, 3500 pyramid, 3600 cone, 3700 dome, 3800 sawtooth, 3900 arch, 9999 other. */
export const ROOF_TYPE = { 1000: 'flat', 2100: 'skillion', 2200: 'skillion', 3100: 'gabled', 3200: 'hipped', 3300: 'half-hipped', 3400: 'mansard', 3500: 'pyramidal', 3600: 'cone', 3700: 'dome', 3800: 'sawtooth', 3900: 'round', 5000: 'mixed', 9999: 'other' };
export function parseLoD2(xml) {
  const out = [];
  const re = /<bldg:Building\b[^>]*gml:id="([^"]+)"[^>]*>([\s\S]*?)<\/bldg:Building>/g; let m;
  const num = (s, tag) => { const r = new RegExp(`<${tag}[^>]*>([^<]+)</${tag}>`).exec(s); return r ? parseFloat(r[1]) : NaN; };
  const rings = (s, surface) => {
    const res = [], rx = new RegExp(`<bldg:${surface}[\\s\\S]*?</bldg:${surface}>`, 'g'); let q;
    while ((q = rx.exec(s))) { const pl = /<gml:posList[^>]*>([^<]+)<\/gml:posList>/g; let r; while ((r = pl.exec(q[0]))) { const v = r[1].trim().split(/\s+/).map(Number), pts = []; for (let k = 0; k + 2 < v.length; k += 3) pts.push([v[k], v[k + 1], v[k + 2]]); if (pts.length >= 4) res.push(pts); } }
    return res;
  };
  while ((m = re.exec(xml))) {
    const body = m[2];
    // a Building's parts: each <bldg:BuildingPart>; or the building itself
    const parts = []; const pr = /<bldg:BuildingPart\b[\s\S]*?<\/bldg:BuildingPart>/g; let p;
    while ((p = pr.exec(body))) parts.push(p[0]);
    const bits = parts.length ? parts : [body];
    const pieces = bits.map(b => {
      const ground = rings(b, 'GroundSurface'), roofs = rings(b, 'RoofSurface');
      const zs = roofs.flat().map(q => q[2]), gz = ground.flat().map(q => q[2]);
      return { rings: ground.map(r => r.map(([x, y]) => [x, y])), height: num(b, 'bldg:measuredHeight'), roof: num(b, 'bldg:roofType'),
        ground: gz.length ? Math.min(...gz) : NaN, eaves: zs.length ? Math.min(...zs) : NaN, ridge: zs.length ? Math.max(...zs) : NaN,
        fn: (/<bldg:function>([^<]+)<\/bldg:function>/.exec(b) ?? [])[1] };
    }).filter(q => q.rings.length);
    if (!pieces.length) continue;
    out.push({ id: m[1], pieces, fn: (/<bldg:function>([^<]+)<\/bldg:function>/.exec(body) ?? [])[1] });
  }
  return out;
}
/** A tile's LoD2 buildings (cached as JSON next to the ZIP); [] where the portal has none. */
export async function lod2(e, n) {
  const cache = join(rawDir, 'lod2', `${e}_${n}.json`);
  if (existsSync(cache)) return JSON.parse(readFileSync(cache, 'utf8'));
  const zip = await download('lod2', e, n); if (!zip) return [];
  const out = [];
  for (const x of unzip(zip)) if (/\.(gml|xml)$/i.test(x.name)) out.push(...parseLoD2(x.read().toString('utf8')));
  writeFileSync(cache, JSON.stringify(out));
  return out;
}
