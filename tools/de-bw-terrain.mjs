#!/usr/bin/env node
// The lie of the land along a route in Baden-Württemberg, from the LGL's DGM1 (1 m, from airborne laser scanning;
// Datenlizenz Deutschland – Namensnennung – 2.0: "Datenquelle: LGL, www.lgl-bw.de, dl-de/by-2-0"), into the same
// terrain tiles as England's (src/render/terrain.ts decodes both). A copy of tools/lidar-to-terrain.mjs with the
// Environment Agency's WCS swapped for the LGL's 2 km tiles (tools/de-bw.mjs) and the National Grid for UTM zone 32N;
// heights are metres above NHN in the DHHN2016 datum (Germany's), nothing drawn relative to the rail.
//
//    node tools/de-bw-terrain.mjs [--route heilbronn-approach] [--region heilbronn]
//
// 1. Downloads every DGM1 tile the area touches into data/raw/de-bw/dgm1/ (git-ignored; ~12 MB each, a few seconds
//    apart) and decodes each once into a 2000 by 2000 grid of metres.
// 2. Works out the rail's real level along each rail leg, as the English tool does: the DGM under the track, spikes and
//    short dips out, straight across the leg's tunnels, viaducts and bridges over 30 m (the DGM has the river under a
//    bridge), and across src/data/regions/<region>/terrain/spans.json's long bridges if there is one, and smoothed.
// 3. Writes src/data/regions/<region>/terrain/base.json and fine/<i>_<j>.txt, in the route's frame, with the encoding
//    of tools/lidar-to-terrain.mjs (decodeGrid in src/render/terrain.ts).
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { toUTM, fromUTM, tileOf, raster, TILE as LTILE, LGL_ATTRIBUTION } from './de-bw.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i < 0 ? d : args[i + 1]; };
const routeId = opt('--route', 'heilbronn-approach'), region = opt('--region', 'heilbronn');

const PAD = 3000;          // metres of far ground round the line, for the horizon (England's is 3500: each extra km
                           // here is another row of 12 MB tiles to download)
const EXTEND = 1200;       // and the line carried on this far beyond each end, for the area (not the rail level)
const BASE_CELL = 32, FINE_CELL = 2, TILE = 128, FAR_CELL = 128, BLOCK = 32;
const NEAR_RING = 1600;    // BASE_CELL blocks within this of the line
const FINE_BAND = 100;     // fine tiles within this of the line
const RAIL_STEP = 5, RAIL_OUT = 10, EDGE = 60;
const BRIDGE_MIN = 30;     // a leg's bridges this long or longer are taken straight across

// ---------------------------------------------------------------------------------------------------------------
// The route, and the map between its frame, WGS84 and UTM 32N
const route = JSON.parse(readFileSync(join(root, `src/data/routes/${routeId}.json`), 'utf8'));
const regionDir = join(root, 'src/data/regions', region, 'terrain');
const spansFile = join(regionDir, 'spans.json');
const spansDef = existsSync(spansFile) ? JSON.parse(readFileSync(spansFile, 'utf8')).spans : [];
const O = route.origin, kLat = 111320, kLon = 111320 * Math.cos(O.lat * Math.PI / 180);
const toLatLon = (x, z) => [O.lat - z / kLat, O.lon + x / kLon];
const toGame = (lat, lon) => [(lon - O.lon) * kLon, (O.lat - lat) * kLat];
const gameToUTM = (x, z) => toUTM(...toLatLon(x, z));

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
  // the leg's own tunnels, viaducts and longer bridges (its features, by chainage): the DGM has the ground over a tunnel
  // and under a viaduct or a bridge (the Neckar under its bridge)
  structures: (l.features ?? []).filter(f => (f.kind === 'tunnel' || f.kind === 'viaduct' || (f.kind === 'bridge' && f.to - f.from >= BRIDGE_MIN)) && f.to > f.from) }));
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
// The DGM1's tiles: every one the area touches, downloaded once and decoded (tools/de-bw.mjs)
const dgm = new Map();
{
  let e0 = Infinity, e1 = -Infinity, n0 = Infinity, n1 = -Infinity;
  for (const [x, z] of [[ti0 * BT, tj0 * BT], [(ti1 + 1) * BT, tj0 * BT], [ti0 * BT, (tj1 + 1) * BT], [(ti1 + 1) * BT, (tj1 + 1) * BT]]) { const [E, N] = gameToUTM(x, z); e0 = Math.min(e0, E); e1 = Math.max(e1, E); n0 = Math.min(n0, N); n1 = Math.max(n1, N); }
  // only the tiles within PAD of the area's lines (the base's far tiles are snapped out to 4 km, so their corners fall
  // beyond: the grid fills those from their neighbours); a tile's box in the frame from its corners
  const want = new Set();
  const [ta, tb] = tileOf(e0, n0), [tc, td] = tileOf(e1, n1);
  for (let a = ta; a <= tc; a += 2) for (let b = tb; b <= td; b += 2) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [E, N] of [[a * 1000, b * 1000], [a * 1000 + 2000, b * 1000], [a * 1000, b * 1000 + 2000], [a * 1000 + 2000, b * 1000 + 2000]]) {
      const [lat, lon] = fromUTM(E, N), [x, z] = toGame(lat, lon); x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
    }
    if (boxDist(x0, z0, x1, z1) < PAD) want.add(`${a}_${b}`);
  }
  console.log(`DGM1: ${want.size} tiles of 2 km`);
  for (const key of want) { const [a, b] = key.split('_').map(Number); const v = await raster('dgm1', a, b); if (v) dgm.set(key, v); else console.log(`  no DGM1 tile ${key}`); }
  console.log(`\n${dgm.size} tiles in`);
}
/** The DGM at a UTM point, bilinear between its 1 m cells' middles: NaN in a void or off the tiles. */
function dtm(E, N) {
  const [a, b] = tileOf(E, N), v = dgm.get(`${a}_${b}`); if (!v) return NaN;
  const fx = E - a * 1000 - 0.5, fy = (b * 1000 + LTILE) - N - 0.5;
  const i = Math.max(0, Math.min(LTILE - 2, Math.floor(fx))), j = Math.max(0, Math.min(LTILE - 2, Math.floor(fy))), tx = Math.max(0, Math.min(1, fx - i)), ty = Math.max(0, Math.min(1, fy - j));
  const p = v[j * LTILE + i], q = v[j * LTILE + i + 1], r = v[(j + 1) * LTILE + i], t = v[(j + 1) * LTILE + i + 1];
  const h = (p * (1 - tx) + q * tx) * (1 - ty) + (r * (1 - tx) + t * tx) * ty;
  if (Number.isFinite(h)) return h;
  const ok = [p, q, r, t].filter(Number.isFinite); return ok.length ? ok.reduce((s, x) => s + x, 0) / ok.length : NaN;
}
/** The DTM at a game point, averaged over a cell `size` m square (so a coarse sample isn't one metre's ditch). */
function ground(x, z, size, fineOnly = false) {
  const k = size <= 2 ? 1 : Math.min(4, Math.round(size / 4)), out = [];
  for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) {
    const px = x + (k === 1 ? 0 : ((a + 0.5) / k - 0.5) * size), pz = z + (k === 1 ? 0 : ((b + 0.5) / k - 0.5) * size);
    const v = dtm(...gameToUTM(px, pz)); if (Number.isFinite(v)) out.push(v);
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
  console.log(`${id}: rail level (m above NHN) every km: ` + Array.from({ length: Math.ceil(line.length / 1000) + 1 }, (_, i) => r[Math.min(n - 1, i * 1000 / RAIL_STEP)].toFixed(1)).join(' '));
  const xyz = [], every = RAIL_OUT / RAIL_STEP;
  for (let k = 0; k < n; k += every) { const [x, z] = line.at(k * RAIL_STEP); xyz.push(Math.round(x * 10), Math.round(z * 10), Math.round(r[k] * 100)); }
  if ((n - 1) % every) { const [x, z] = line.at(line.length); xyz.push(Math.round(x * 10), Math.round(z * 10), Math.round(r[n - 1] * 100)); }
  return { leg: id, step: RAIL_OUT, xyz };
});

// ---------------------------------------------------------------------------------------------------------------
// The tiles
const outDir = regionDir, fineDir = join(outDir, 'fine');
mkdirSync(outDir, { recursive: true });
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
  note: `From the LGL's DGM1 (Baden-Württemberg's 1 m terrain model, airborne laser scanning), by tools/de-bw-terrain.mjs for the route ${routeId}: heights in decimetres above NHN (DHHN2016), in metres from the route's origin (x east, z south); the rail level in centimetres. Resampled and changed from the source (dl-de/by-2-0 asks this be said). ${LGL_ATTRIBUTION}.`,
  route: routeId, cell: BASE_CELL, tile: TILE, farCell: FAR_CELL, block: BLOCK, fineCell: FINE_CELL, fineBand: FINE_BAND,
  fine: fineTiles.map(([i, j]) => `${i}_${j}`), tiles, near, rail,
};
writeFileSync(join(outDir, 'base.json'), JSON.stringify(out) + '\n');
const baseBytes = statSync(join(outDir, 'base.json')).size;
console.log(`\nwrote base.json (${(baseBytes / 1024).toFixed(0)} KB) and ${fineTiles.length} fine tiles (${(fineBytes / 1024).toFixed(0)} KB): ${((baseBytes + fineBytes) / 1048576).toFixed(2)} MB in all`);
