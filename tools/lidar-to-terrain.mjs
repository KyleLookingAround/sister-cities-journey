#!/usr/bin/env node
// The lie of the land along a route, from the Environment Agency's LIDAR Composite DTM (1 m, Open Government Licence:
// "Contains Environment Agency information © Environment Agency and/or database right"), into the terrain tiles the page
// draws (src/render/terrain.ts). Adapted from The Commute's tool of the same name: the same fetching and encoding, but
// laid along a route's rail legs, and everything real: heights are metres above Ordnance Datum, nothing is drawn
// relative to the rail.
//
//    node tools/lidar-to-terrain.mjs [--route stockport-piccadilly] [--fresh]
//
// 1. Fetches the DTM from the Environment Agency's WCS into data/raw/dtm/ (git-ignored; --fresh fetches again): every
//    COARSE_RES m over the whole area (the route's tracks, EXTEND m on beyond each end, and PAD m round that), and every
//    1 m over each fine tile. A hundred or so requests, a couple of minutes.
// 2. Works out the rail's real level along each rail leg's track: the DTM under it, spikes and short dips (bridges over
//    and under the line) taken out, straight through the leg's tunnels and over its viaducts (its features), and
//    straight across the long bridges in src/data/terrain/spans.json (each end's level the highest within EDGE m
//    outside it, or the span's own `start` or `end`; `toEnd` carries it on to the leg's end, as into a terminus) (a DTM has no
//    bridges, so it gives the ground beneath), and smoothed.
// 3. Writes, in the route's frame (x east, z south of its origin, metres; heights in decimetres above Ordnance Datum):
//    - src/data/terrain/base.json, bundled with the page: every FAR_CELL m over the whole area (`tiles`, TILE cells of
//      BASE_CELL m each, keyed "i,j"), every BASE_CELL m in blocks of BLOCK cells within NEAR_RING of the line (`near`),
//      and the rail level along each leg (`rail`: x, z in decimetres and the level in centimetres every RAIL_STEP m).
//    - src/data/terrain/fine/<i>_<j>.txt: every FINE_CELL m, the whole tile (TILE cells, FINE_CELL * TILE m square),
//      for every tile within FINE_BAND of the line, fetched by the page as the train comes near.
//    The text encoding is decodeGrid's in src/render/terrain.ts: each sample's difference from a plane through its
//    neighbours, one character each when it's small.
import { rawGet } from './rawstore.mjs';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { capGrade, capOf } from './line/grade.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i < 0 ? d : args[i + 1]; };
const fresh = args.includes('--fresh'), routeId = opt('--route', 'stockport-piccadilly');

const WCS = 'https://environment.data.gov.uk/spatialdata/lidar-composite-digital-terrain-model-dtm-1m/wcs';
const COVERAGE = '13787b9a-26a4-4775-8523-806d13af58fc__Lidar_Composite_Elevation_DTM_1m';
const PAD = 3500;          // metres of far ground round the line, for the horizon
const EXTEND = 1200;       // and the line carried on this far beyond each end, for the area (not the rail level)
const BASE_CELL = 32, FINE_CELL = 2, TILE = 128, FAR_CELL = 128, BLOCK = 32;
const NEAR_RING = 1600;    // BASE_CELL blocks within this of the line
const FINE_BAND = 100;     // fine tiles within this of the line
const RAIL_STEP = 5, RAIL_OUT = 10, EDGE = 60;
const COARSE_CHUNK = 4000, COARSE_RES = 8, FINE_CHUNK = 500;

const rawDir = join(root, 'data/raw/dtm');
mkdirSync(rawDir, { recursive: true });

// ---------------------------------------------------------------------------------------------------------------
// The route, and the map between its frame, WGS84 and the British National Grid
const route = JSON.parse(readFileSync(join(root, `data/routes/${routeId}.json`), 'utf8'));
const spansDef = JSON.parse(readFileSync(join(root, 'src/data/terrain/spans.json'), 'utf8')).spans;
const O = route.origin, kLat = 111320, kLon = 111320 * Math.cos(O.lat * Math.PI / 180);
const toLatLon = (x, z) => [O.lat - z / kLat, O.lon + x / kLon];
const toGame = (lat, lon) => [(lon - O.lon) * kLon, (O.lat - lat) * kLat];
const rad = Math.PI / 180;
/** WGS84 latitude and longitude to OSGB36 National Grid eastings and northings (Helmert, then Transverse Mercator; a few
 * metres at worst, well inside the DTM's use here). */
function toBNG(lat, lon) {
  let a = 6378137, f = 1 / 298.257223563, e2 = 2 * f - f * f;
  let p = lat * rad, l = lon * rad, nu = a / Math.sqrt(1 - e2 * Math.sin(p) ** 2);
  const x1 = nu * Math.cos(p) * Math.cos(l), y1 = nu * Math.cos(p) * Math.sin(l), z1 = nu * (1 - e2) * Math.sin(p);
  const s = -20.4894e-6, rx = -0.1502 / 3600 * rad, ry = -0.2470 / 3600 * rad, rz = -0.8421 / 3600 * rad;
  const x2 = -446.448 + (1 + s) * x1 - rz * y1 + ry * z1, y2 = 125.157 + rz * x1 + (1 + s) * y1 - rx * z1, z2 = -542.060 - ry * x1 + rx * y1 + (1 + s) * z1;
  a = 6377563.396; const b = 6356256.909; e2 = 1 - (b * b) / (a * a);
  const pr = Math.hypot(x2, y2); l = Math.atan2(y2, x2); p = Math.atan2(z2, pr * (1 - e2));
  for (let i = 0; i < 10; i++) { nu = a / Math.sqrt(1 - e2 * Math.sin(p) ** 2); p = Math.atan2(z2 + e2 * nu * Math.sin(p), pr); }
  const F0 = 0.9996012717, p0 = 49 * rad, l0 = -2 * rad, N0 = -100000, E0 = 400000, n = (a - b) / (a + b);
  const sp = Math.sin(p), cp = Math.cos(p), tp = Math.tan(p);
  nu = a * F0 / Math.sqrt(1 - e2 * sp * sp); const rho = a * F0 * (1 - e2) / Math.pow(1 - e2 * sp * sp, 1.5), eta2 = nu / rho - 1;
  const dp = p - p0, pp = p + p0;
  const M = b * F0 * ((1 + n + 5 / 4 * n * n + 5 / 4 * n ** 3) * dp - (3 * n + 3 * n * n + 21 / 8 * n ** 3) * Math.sin(dp) * Math.cos(pp)
    + (15 / 8 * n * n + 15 / 8 * n ** 3) * Math.sin(2 * dp) * Math.cos(2 * pp) - 35 / 24 * n ** 3 * Math.sin(3 * dp) * Math.cos(3 * pp));
  const I = M + N0, II = nu / 2 * sp * cp, III = nu / 24 * sp * cp ** 3 * (5 - tp * tp + 9 * eta2), IIIA = nu / 720 * sp * cp ** 5 * (61 - 58 * tp * tp + tp ** 4);
  const IV = nu * cp, V = nu / 6 * cp ** 3 * (nu / rho - tp * tp), VI = nu / 120 * cp ** 5 * (5 - 18 * tp * tp + tp ** 4 + 14 * eta2 - 58 * tp * tp * eta2);
  const dl = l - l0;
  return [E0 + IV * dl + V * dl ** 3 + VI * dl ** 5, I + II * dl * dl + III * dl ** 4 + IIIA * dl ** 6];
}
const gameToBNG = (x, z) => toBNG(...toLatLon(x, z));

/** A polyline in game metres with its chainage: where s is, and the nearest s to a point. */
function polyline(pts) {
  const cum = [0]; for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
  const length = cum[cum.length - 1];
  const at = s => {
    s = Math.max(0, Math.min(length, s)); let k = 0; while (k < pts.length - 2 && cum[k + 1] < s) k++;
    const t = (s - cum[k]) / (cum[k + 1] - cum[k] || 1); return [pts[k][0] + (pts[k + 1][0] - pts[k][0]) * t, pts[k][1] + (pts[k + 1][1] - pts[k][1]) * t];
  };
  const nearest = (x, z) => {
    let best = Infinity, bs = 0;
    for (let k = 0; k < pts.length - 1; k++) {
      const [ax, az] = pts[k], ex = pts[k + 1][0] - ax, ez = pts[k + 1][1] - az, L2 = ex * ex + ez * ez || 1e-9, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / L2));
      const d = Math.hypot(ax + ex * t - x, az + ez * t - z); if (d < best) { best = d; bs = cum[k] + t * Math.sqrt(L2); }
    }
    return { s: bs, d: best };
  };
  return { pts, cum, length, at, nearest };
}
const legs = route.legs.filter(l => l.kind === 'rail').map(l => ({ id: l.id, line: polyline(l.track.map(([la, lo]) => toGame(la, lo))),
  // the leg's own tunnels and viaducts (its features, by chainage): the DTM has the ground over a tunnel and under a viaduct
  structures: (l.features ?? []).filter(f => (f.kind === 'tunnel' || f.kind === 'viaduct') && f.to > f.from) }));
if (!legs.length) { console.error(`${routeId} has no rail legs`); process.exit(1); }
// the area's lines: each leg's track carried on EXTEND m straight beyond each end
const areaLines = legs.map(({ line }) => {
  const p = line.pts, n = p.length, a = p[0], a1 = line.at(50), b = p[n - 1], b1 = line.at(line.length - 50);
  const la = Math.hypot(a[0] - a1[0], a[1] - a1[1]) || 1, lb = Math.hypot(b[0] - b1[0], b[1] - b1[1]) || 1;
  return [[a[0] + (a[0] - a1[0]) / la * EXTEND, a[1] + (a[1] - a1[1]) / la * EXTEND], ...p, [b[0] + (b[0] - b1[0]) / lb * EXTEND, b[1] + (b[1] - b1[1]) / lb * EXTEND]];
});
const segs = areaLines.flatMap(p => p.slice(1).map((q, k) => [p[k][0], p[k][1], q[0], q[1]]));
/** How far a box is from the nearest of the area's lines. */
const boxDist = (x0, z0, x1, z1) => {
  let m = Infinity;
  for (const [ax, az, bx, bz] of segs) {
    for (let t = 0; t <= 1; t += 0.05) {
      const x = ax + (bx - ax) * t, z = az + (bz - az) * t, d = Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1)); if (d < m) m = d;
    }
  }
  return m;
};

// ---------------------------------------------------------------------------------------------------------------
// The encoding (decodeGrid in src/render/terrain.ts): rows of samples, each the difference from left + up - up-left
// (or the one neighbour there is), as one of 89 characters for -44..44, else '~' and three base-64 digits; '!' and a
// count (one character, 1..90) for a run of samples with none.
const ALPHA = []; for (let k = 35; k <= 125; k++) if (k !== 92) ALPHA.push(String.fromCharCode(k));   // 90: no '"' or '\'
const ESC = ALPHA[89], NONE = '!';
function encodeGrid(v, w, h) {
  let out = '';
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = v[j * w + i];
    if (x === null) { let k = 1; while (k < 90 && i + k < w && v[j * w + i + k] === null) k++; out += NONE + ALPHA[k - 1]; i += k - 1; continue; }
    const L = i > 0 ? v[j * w + i - 1] : null, U = j > 0 ? v[(j - 1) * w + i] : null, UL = i > 0 && j > 0 ? v[(j - 1) * w + i - 1] : null;
    const pred = L !== null && U !== null && UL !== null ? L + U - UL : L !== null ? L : U !== null ? U : 0, r = x - pred;
    if (r >= -44 && r <= 44) out += ALPHA[r + 44];
    else { const q = r + 131072; out += ESC + ALPHA[(q >> 12) & 63] + ALPHA[(q >> 6) & 63] + ALPHA[q & 63]; }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// The area, snapped out to whole base tiles
let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
for (const [x, z] of areaLines.flat()) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z); }
const BT = BASE_CELL * TILE, BS = BASE_CELL * BLOCK, FT = FINE_CELL * TILE;
const ti0 = Math.floor((minX - PAD) / BT), ti1 = Math.ceil((maxX + PAD) / BT) - 1, tj0 = Math.floor((minZ - PAD) / BT), tj1 = Math.ceil((maxZ + PAD) / BT) - 1;
console.log(`area: base tiles ${ti0}..${ti1} by ${tj0}..${tj1} (${(ti1 - ti0 + 1) * BT / 1000} by ${(tj1 - tj0 + 1) * BT / 1000} km)`);
const nearBlocks = [];
for (let bi = Math.floor((minX - NEAR_RING) / BS); bi <= Math.floor((maxX + NEAR_RING) / BS); bi++) for (let bj = Math.floor((minZ - NEAR_RING) / BS); bj <= Math.floor((maxZ + NEAR_RING) / BS); bj++)
  if (boxDist(bi * BS, bj * BS, (bi + 1) * BS, (bj + 1) * BS) < NEAR_RING) nearBlocks.push([bi, bj]);
const fineTiles = [];
for (let i = Math.floor((minX - FINE_BAND) / FT); i <= Math.floor((maxX + FINE_BAND) / FT); i++) for (let j = Math.floor((minZ - FINE_BAND) / FT); j <= Math.floor((maxZ + FINE_BAND) / FT); j++)
  if (boxDist(i * FT, j * FT, (i + 1) * FT, (j + 1) * FT) < FINE_BAND) fineTiles.push([i, j]);
console.log(`${nearBlocks.length} near blocks, ${fineTiles.length} fine tiles`);

// ---------------------------------------------------------------------------------------------------------------
// Fetching: the WCS answers a box in National Grid metres as text, scaled to the size asked for
async function fetchGrid(e0, n0, e1, n1, w, h) {
  const url = `${WCS}?service=WCS&version=2.0.1&request=GetCoverage&coverageId=${COVERAGE}&subset=E(${e0},${e1})&subset=N(${n0},${n1})&format=text/plain&scalesize=i(${w}),j(${h})`;
  for (let tries = 0; ; tries++) {
    try {
      const res = await fetch(url); if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text(), at = text.indexOf('Band 0:'); if (at < 0) throw new Error('no band in the answer: ' + text.slice(0, 200));
      const vals = text.slice(at + 7).trim().split(/\s+/).map(Number);
      if (vals.length !== w * h) throw new Error(`${vals.length} values for ${w}x${h}`);
      // the DTM's voids (water, mostly) come back as huge negatives or NaN
      return Float32Array.from(vals, v => Number.isFinite(v) && v > -100 && v < 2000 ? v : NaN);
    } catch (err) {
      if (tries >= 4) throw err;
      console.log(`  retrying ${e0},${n0}: ${err.message}`); await new Promise(r => setTimeout(r, 2000 * 2 ** tries));
    }
  }
}
/** A raster in National Grid metres: rows from the north, each sample the cell's centre. */
const rasters = { coarse: [], fine: [] };
async function load(kind, e0, n0, size, res) {
  const name = `${kind}-${e0}-${n0}${kind === 'coarse' ? `-${size}-${res}` : ''}.f32`, w = size / res;
  // (data/raw/dtm/, else the shared raw store, else the WCS: tools/rawstore.mjs)
  const b = await rawGet(`dtm/${name}`, async () => { const d = await fetchGrid(e0, n0, e0 + size, n0 + size, w, w); process.stdout.write('.'); await new Promise(r => setTimeout(r, 1000)); return Buffer.from(d.buffer); }, { fresh });
  const data = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  rasters[kind].push({ e0, n0, size, res, w, data });
}
/** The National Grid box round a box of game metres. */
function bngBox(x0, z0, x1, z1) {
  let e0 = Infinity, e1 = -Infinity, n0 = Infinity, n1 = -Infinity;
  for (const [x, z] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) { const [E, N] = gameToBNG(x, z); e0 = Math.min(e0, E); e1 = Math.max(e1, E); n0 = Math.min(n0, N); n1 = Math.max(n1, N); }
  return [e0, n0, e1, n1];
}
{
  const [e0, n0, e1, n1] = bngBox(ti0 * BT, tj0 * BT, (ti1 + 1) * BT, (tj1 + 1) * BT), C = COARSE_CHUNK; let k = 0;
  for (let e = Math.floor((e0 - 50) / C) * C; e < e1 + 50; e += C) for (let n = Math.floor((n0 - 50) / C) * C; n < n1 + 50; n += C) { await load('coarse', e, n, C, COARSE_RES); k++; }
  console.log(`\ncoarse: ${k} chunks of ${C} m every ${COARSE_RES} m`);
}
{
  const C = FINE_CHUNK, want = new Set();
  for (const [i, j] of fineTiles) {
    const [e0, n0, e1, n1] = bngBox(i * FT - 10, j * FT - 10, (i + 1) * FT + 10, (j + 1) * FT + 10);
    for (let e = Math.floor(e0 / C) * C; e < e1; e += C) for (let n = Math.floor(n0 / C) * C; n < n1; n += C) want.add(`${e},${n}`);
  }
  for (const key of want) { const [e, n] = key.split(',').map(Number); await load('fine', e, n, C, 1); }
  console.log(`\nfine: ${want.size} chunks of ${C} m every 1 m`);
}
/** The DTM at a National Grid point, bilinear, from the fine rasters where there are some, else the coarse: NaN in a void. */
function dtm(E, N, fineOnly = false) {
  for (const kind of fineOnly ? ['fine'] : ['fine', 'coarse']) for (const r of rasters[kind]) {
    if (E < r.e0 || E >= r.e0 + r.size || N <= r.n0 || N > r.n0 + r.size) continue;
    const fx = (E - r.e0) / r.res - 0.5, fy = (r.n0 + r.size - N) / r.res - 0.5;
    const i = Math.max(0, Math.min(r.w - 2, Math.floor(fx))), j = Math.max(0, Math.min(r.w - 2, Math.floor(fy))), tx = Math.max(0, Math.min(1, fx - i)), ty = Math.max(0, Math.min(1, fy - j));
    const d = r.data, a = d[j * r.w + i], b = d[j * r.w + i + 1], cc = d[(j + 1) * r.w + i], dd = d[(j + 1) * r.w + i + 1];
    const v = (a * (1 - tx) + b * tx) * (1 - ty) + (cc * (1 - tx) + dd * tx) * ty;
    if (Number.isFinite(v)) return v;
    const ok = [a, b, cc, dd].filter(Number.isFinite); if (ok.length) return ok.reduce((s, q) => s + q, 0) / ok.length;
  }
  return NaN;
}
/** The DTM at a game point, averaged over a cell `size` m square (so a coarse sample isn't one metre's ditch). */
function ground(x, z, size, fineOnly = false) {
  const k = size <= 2 ? 1 : Math.min(4, Math.round(size / 4)), out = [];
  for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) {
    const px = x + (k === 1 ? 0 : ((a + 0.5) / k - 0.5) * size), pz = z + (k === 1 ? 0 : ((b + 0.5) / k - 0.5) * size);
    const v = dtm(...gameToBNG(px, pz), fineOnly); if (Number.isFinite(v)) out.push(v);
  }
  return out.length ? out.reduce((s, q) => s + q, 0) / out.length : NaN;
}

// ---------------------------------------------------------------------------------------------------------------
// The rail's real level along each leg, every RAIL_STEP m
const filter = (src, half, f) => Float64Array.from(src, (_, k) => f(Array.from(src.subarray(Math.max(0, k - half), Math.min(src.length, k + half + 1)))));
const rail = legs.map(({ id, line, structures }) => {
  const n = Math.floor(line.length / RAIL_STEP) + 1, under = new Float64Array(n);
  for (let k = 0; k < n; k++) { const [x, z] = line.at(k * RAIL_STEP); under[k] = ground(x, z, 2); }
  for (let k = 0; k < n; k++) if (!Number.isFinite(under[k])) under[k] = k ? under[k - 1] : under.find(Number.isFinite);
  // spikes (a structure the DTM kept), then short dips (a bridge over a road or a stream: the DTM shows the road)
  let r = filter(under, 3, w => w.sort((a, b) => a - b)[w.length >> 1]);
  r = filter(filter(r, 8, w => Math.max(...w)), 8, w => Math.min(...w));
  for (const sp of spansDef) {
    const a = line.nearest(...toGame(sp.from.lat, sp.from.lon)), b = line.nearest(...toGame(sp.to.lat, sp.to.lon));
    if (a.d > 60 || b.d > 60) continue;   // not on this leg
    const s0 = Math.min(a.s, b.s) - 10, s1 = sp.toEnd ? line.length : Math.max(a.s, b.s) + 10;
    const k0 = Math.max(0, Math.floor(s0 / RAIL_STEP)), k1 = Math.min(n - 1, Math.ceil(s1 / RAIL_STEP));
    // each end's level: the highest within EDGE m outside it (the bank the bridge starts from, where the DTM may already
    // have begun to fall away), or the span's own level for that end
    const edge = Math.round(EDGE / RAIL_STEP), ya = sp.start ?? Math.max(...r.subarray(Math.max(0, k0 - edge), k0 + 1)), yb = sp.end ?? Math.max(...r.subarray(k1, Math.min(n, k1 + edge + 1)));
    for (let k = k0; k <= k1; k++) r[k] = ya + (yb - ya) * (k - k0) / (k1 - k0 || 1);
    console.log(`${id}: ${sp.name} from ${s0.toFixed(0)} to ${s1.toFixed(0)} m, ${ya.toFixed(1)} to ${yb.toFixed(1)} m`);
  }
  for (const f of structures) {
    // straight across, from the level just outside each end (a tunnel's portals, a viaduct's banks)
    const k0 = Math.max(0, Math.floor((f.from - 10) / RAIL_STEP)), k1 = Math.min(n - 1, Math.ceil((f.to + 10) / RAIL_STEP)), ya = r[Math.max(0, k0 - 2)], yb = r[Math.min(n - 1, k1 + 2)];
    if (f.kind === 'viaduct') { const edge = Math.round(EDGE / RAIL_STEP); if (ya < Math.max(...r.subarray(Math.max(0, k0 - edge), k0 + 1)) - 0.5) continue; }   // spans.json has it better
    for (let k = k0; k <= k1; k++) r[k] = ya + (yb - ya) * (k - k0) / (k1 - k0 || 1);
    console.log(`${id}: ${f.name} (${f.kind}) from ${f.from} to ${f.to} m, ${ya.toFixed(1)} to ${yb.toFixed(1)} m`);
  }
  r = filter(r, 10, w => w.reduce((s, q) => s + q, 0) / w.length);
  // kept to what the line can climb (tools/line/grade.mjs)
  r = capGrade(r, RAIL_STEP, capOf(null, r, RAIL_STEP));
  console.log(`${id}: rail level (m above OD) every km: ` + Array.from({ length: Math.ceil(line.length / 1000) + 1 }, (_, i) => r[Math.min(n - 1, i * 1000 / RAIL_STEP)].toFixed(1)).join(' '));
  const xyz = [], every = RAIL_OUT / RAIL_STEP;
  for (let k = 0; k < n; k += every) { const [x, z] = line.at(k * RAIL_STEP); xyz.push(Math.round(x * 10), Math.round(z * 10), Math.round(r[k] * 100)); }
  if ((n - 1) % every) { const [x, z] = line.at(line.length); xyz.push(Math.round(x * 10), Math.round(z * 10), Math.round(r[n - 1] * 100)); }
  return { leg: id, step: RAIL_OUT, xyz };
});

// ---------------------------------------------------------------------------------------------------------------
// The tiles
const outDir = join(root, 'src/data/terrain'), fineDir = join(outDir, 'fine');
rmSync(fineDir, { recursive: true, force: true }); mkdirSync(fineDir, { recursive: true });
/** n by n samples every `cell` m from (x0, z0), in decimetres, encoded; voids take their neighbours' level. */
function grid(x0, z0, cell, n, fineOnly = false) {
  const v = new Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const h = ground(x0 + i * cell, z0 + j * cell, cell, fineOnly); v[j * n + i] = Number.isFinite(h) ? Math.round(h * 10) : null; }
  for (let pass = 0; pass < 64 && v.includes(null); pass++) for (let k = 0; k < v.length; k++) if (v[k] === null) {
    const i = k % n, j = (k / n) | 0, nb = [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]].filter(([a, b]) => a >= 0 && b >= 0 && a < n && b < n).map(([a, b]) => v[b * n + a]).filter(q => q !== null && q !== undefined);
    if (nb.length) v[k] = Math.round(nb.reduce((s, q) => s + q, 0) / nb.length);
  }
  return encodeGrid(v.map(q => q ?? 0), n, n);
}
const tiles = {}, near = {};
for (let ti = ti0; ti <= ti1; ti++) for (let tj = tj0; tj <= tj1; tj++) tiles[`${ti},${tj}`] = grid(ti * BT, tj * BT, FAR_CELL, BT / FAR_CELL + 1);
for (const [bi, bj] of nearBlocks) near[`${bi},${bj}`] = grid(bi * BS, bj * BS, BASE_CELL, BLOCK + 1);
let fineBytes = 0;
for (const [i, j] of fineTiles) {
  const text = grid(i * FT, j * FT, FINE_CELL, TILE + 1, true);
  writeFileSync(join(fineDir, `${i}_${j}.txt`), text); fineBytes += text.length; process.stdout.write('f');
}
const out = {
  note: `From the Environment Agency LIDAR Composite DTM 1 m (Open Government Licence), by tools/lidar-to-terrain.mjs for the route ${routeId}: heights in decimetres above Ordnance Datum, in metres from the route's origin (x east, z south); the rail level in centimetres. Contains Environment Agency information © Environment Agency and/or database right.`,
  route: routeId, cell: BASE_CELL, tile: TILE, farCell: FAR_CELL, block: BLOCK, fineCell: FINE_CELL, fineBand: FINE_BAND,
  fine: fineTiles.map(([i, j]) => `${i}_${j}`), tiles, near, rail,
};
writeFileSync(join(outDir, 'base.json'), JSON.stringify(out) + '\n');
const baseBytes = statSync(join(outDir, 'base.json')).size;
console.log(`\nwrote base.json (${(baseBytes / 1024).toFixed(0)} KB) and ${fineTiles.length} fine tiles (${(fineBytes / 1024).toFixed(0)} KB): ${((baseBytes + fineBytes) / 1048576).toFixed(2)} MB in all`);
