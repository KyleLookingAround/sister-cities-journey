// Trees from a canopy height map, anywhere in the world: Meta and the World Resources Institute's global 1 m canopy
// height map (High Resolution Canopy Height Maps, Tolan et al. 2024, CC BY 4.0, on the AWS Open Data registry at
// s3://dataforgood-fb-data/forests/v1/alsgedi_global_v6_float/chm/), read a kilometre square at a time, and the crown
// finder the world tools share (tools/osm-to-world.mjs's LIDAR trees use it too, on the Environment Agency's surface
// model less its terrain).
//
// The map is a GeoTIFF per zoom-9 Web Mercator tile (named by its quadkey), 65,536 pixels square (about 0.7 m on the
// ground in Britain, 1.2 m at the equator), one byte a pixel (the canopy's height in whole metres), deflated a row at a
// time with a horizontal predictor. A square takes one range request for the rows it spans (about 2 MB), each row
// inflated whole and the square's columns kept; the tile's header (its rows' offsets, about 1 MB) is fetched once.
// Everything fetched is cached in the git-ignored data/raw/canopy/ (headers) and data/raw/canopy-<frame>/ (each
// square's heights, a metre a cell, gzipped), and in the shared raw store (tools/rawstore.mjs), so a rerun, or another
// session, reads nothing from the map.
import { mkdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { RAW, rawGet } from '../rawstore.mjs';
import { gunzipSync, gzipSync, inflateSync } from 'node:zlib';

export const CHM_BASE = 'https://dataforgood-fb-data.s3.amazonaws.com/forests/v1/alsgedi_global_v6_float/chm/';
export const CHM_CREDIT = 'Tree canopy heights: Meta and World Resources Institute (WRI), High Resolution Canopy Height Maps (2024), source imagery © 2016 Maxar, CC BY 4.0: https://creativecommons.org/licenses/by/4.0/ (accessed 30 November 2026; sampled into tree crowns).';
export const CHM_SRC = "Meta and WRI's global 1 m canopy height map (CC BY 4.0)";
const R = 6378137, ZOOM = 9, HEAD_BYTES = 1_100_000;

/** The zoom-9 quadkey of the Web Mercator tile holding a point. */
export function quadkey(lat, lon, zoom = ZOOM) {
  const n = 2 ** zoom, x = Math.floor((lon + 180) / 360 * n), s = Math.sin(lat * Math.PI / 180), y = Math.floor((0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n);
  let q = '';
  for (let i = zoom; i > 0; i--) { const m = 1 << (i - 1); q += String((x & m ? 1 : 0) + (y & m ? 2 : 0)); }
  return q;
}
const merc = (lat, lon) => [R * lon * Math.PI / 180, R * Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360))];

async function get(url, range) {
  for (let tries = 0; ; tries++) {
    const r = await fetch(url, { headers: range ? { range: `bytes=${range[0]}-${range[1]}` } : {} }).catch(e => ({ ok: false, status: 0, e }));
    if (r.ok) return Buffer.from(await r.arrayBuffer());
    if (r.status === 404 || r.status === 403) return null;
    if (tries >= 4) throw new Error(`canopy map: ${r.status} for ${url}`);
    await new Promise(res => setTimeout(res, 1000 * (tries + 1)));
  }
}

/** A BigTIFF's (or classic TIFF's) first directory: the tags this reader needs. */
function parseTiff(b) {
  const le = b[0] === 0x49, u16 = o => le ? b.readUInt16LE(o) : b.readUInt16BE(o), u32 = o => le ? b.readUInt32LE(o) : b.readUInt32BE(o);
  const u64 = o => Number(le ? b.readBigUInt64LE(o) : b.readBigUInt64BE(o)), f64 = o => le ? b.readDoubleLE(o) : b.readDoubleBE(o);
  const big = u16(2) === 43, off = big ? u64(8) : u32(4), cnt = big ? u64(off) : u16(off), es = big ? 20 : 12, tags = {};
  const SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 11: 4, 12: 8, 16: 8 };
  for (let k = 0; k < cnt; k++) {
    const e = off + (big ? 8 : 2) + k * es, tag = u16(e), type = u16(e + 2), c = big ? u64(e + 4) : u32(e + 4), vo = e + (big ? 12 : 8);
    const sz = SIZE[type] * c, p = sz <= (big ? 8 : 4) ? vo : big ? u64(vo) : u32(vo);
    if (p + sz > b.length) throw new Error(`canopy map: tag ${tag} beyond the header`);
    const rd = i => type === 3 ? u16(p + i * 2) : type === 4 ? u32(p + i * 4) : type === 16 ? u64(p + i * 8) : type === 12 ? f64(p + i * 8) : b[p + i];
    tags[tag] = c > 64 ? { p, type, c } : Array.from({ length: c }, (_, i) => rd(i));
  }
  const arr = t => { const { p, type, c } = tags[t]; const out = new Float64Array(c); for (let i = 0; i < c; i++) out[i] = type === 16 ? u64(p + i * 8) : type === 4 ? u32(p + i * 4) : u16(p + i * 2); return out; };
  if (tags[259][0] !== 8 || tags[258][0] !== 8 || tags[278][0] !== 1) throw new Error('canopy map: expected deflated bytes, a row a strip');
  return { width: tags[256][0], height: tags[257][0], offsets: arr(273), counts: arr(279), predictor: tags[317]?.[0] ?? 1, scale: tags[33550], tie: tags[33922] };
}

const heads = new Map();
async function header(qk, cache) {
  if (heads.has(qk)) return heads.get(qk);
  const p = (async () => {
    // (each from the cache folder, else the shared raw store, else the map: tools/rawstore.mjs; a tile the map hasn't, noted)
    const rel = relative(RAW, join(cache, qk));
    if (await rawGet(`${rel}.none`, null)) return null;
    const b = await rawGet(`${rel}.head`, () => get(CHM_BASE + qk + '.tif', [0, HEAD_BYTES - 1]));
    if (!b) { await rawGet(`${rel}.none`, async () => Buffer.alloc(0), { fresh: true }); return null; }
    return parseTiff(b);
  })();
  heads.set(qk, p); return p;
}

/**
 * The canopy's height over a box of the route's frame, a metre a cell: `n` cells across (x) and down (z) from (x0, z0),
 * `toLatLon(x, z)` the frame's map. Null where the map has no tile (the sea) and nothing else covers the box. Cached
 * in `squareCache` under `name` when given.
 */
export async function canopyGrid({ x0, z0, n, toLatLon, cache, squareCache, name }) {
  const file = squareCache && name ? join(squareCache, `${name}.u8.gz`) : null, rel = file ? relative(RAW, file) : null;
  const had = rel ? await rawGet(rel, null) : null;
  if (had) { const b = gunzipSync(had); return b.length ? new Uint8Array(b.buffer, b.byteOffset, b.length) : null; }
  mkdirSync(cache, { recursive: true }); if (squareCache) mkdirSync(squareCache, { recursive: true });
  // each cell's pixel, by the tile it's in
  const out = new Uint8Array(n * n), qks = new Map();
  const step = 8;   // the map's projection worked out every 8 cells, linear between (a square is small)
  const at = new Float64Array(((n / step | 0) + 2) ** 2 * 2), m = (n / step | 0) + 2;
  for (let b = 0; b < m; b++) for (let a = 0; a < m; a++) { const [lat, lon] = toLatLon(x0 + a * step, z0 + b * step), [X, Y] = merc(lat, lon); at[(b * m + a) * 2] = X; at[(b * m + a) * 2 + 1] = Y; }
  const cell = (a, b) => {
    const ia = Math.min(m - 2, a / step | 0), ib = Math.min(m - 2, b / step | 0), fa = a / step - ia, fb = b / step - ib, q = (i, j, k) => at[((ib + j) * m + ia + i) * 2 + k];
    const v = k => (q(0, 0, k) * (1 - fa) + q(1, 0, k) * fa) * (1 - fb) + (q(0, 1, k) * (1 - fa) + q(1, 1, k) * fa) * fb;
    return [v(0), v(1)];
  };
  // the tiles the corners and middle fall in (a square never spans more than four)
  for (const [a, b] of [[0, 0], [n - 1, 0], [0, n - 1], [n - 1, n - 1], [n >> 1, n >> 1]]) { const [lat, lon] = toLatLon(x0 + a, z0 + b); qks.set(quadkey(lat, lon), null); }
  let any = false;
  for (const qk of qks.keys()) {
    const h = await header(qk, cache); if (!h) continue;
    const sx = h.scale[0], sy = h.scale[1], tx = h.tie[3], ty = h.tie[4];
    // the rows and columns of this tile the box needs
    let r0 = Infinity, r1 = -Infinity, c0 = Infinity, c1 = -Infinity;
    for (const [a, b] of [[0, 0], [n - 1, 0], [0, n - 1], [n - 1, n - 1]]) { const [X, Y] = cell(a, b); const c = (X - tx) / sx, r = (ty - Y) / sy; r0 = Math.min(r0, r); r1 = Math.max(r1, r); c0 = Math.min(c0, c); c1 = Math.max(c1, c); }
    r0 = Math.max(0, Math.floor(r0) - 1); r1 = Math.min(h.height - 1, Math.ceil(r1) + 1); c0 = Math.max(0, Math.floor(c0) - 1); c1 = Math.min(h.width - 1, Math.ceil(c1) + 1);
    if (r0 > r1 || c0 > c1) continue;
    const start = h.offsets[r0], end = h.offsets[r1] + h.counts[r1] - 1;
    if (!(end > start)) continue;
    const buf = await get(CHM_BASE + qk + '.tif', [start, end]); if (!buf) continue;
    const W = c1 - c0 + 1, rows = new Uint8Array((r1 - r0 + 1) * W);
    for (let r = r0; r <= r1; r++) {
      const o = h.offsets[r] - start, row = inflateSync(buf.subarray(o, o + h.counts[r]));
      if (h.predictor === 2) for (let c = 1; c < row.length; c++) row[c] = (row[c] + row[c - 1]) & 255;
      rows.set(row.subarray(c0, c1 + 1), (r - r0) * W);
    }
    for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) {
      const [X, Y] = cell(a, b), c = Math.floor((X - tx) / sx) - c0, r = Math.floor((ty - Y) / sy) - r0;
      if (c < 0 || r < 0 || c >= W || r > r1 - r0) continue;
      const v = rows[r * W + c]; out[b * n + a] = v === 255 ? 0 : v;
    }
    any = true;
  }
  if (rel) await rawGet(rel, async () => gzipSync(any ? out : new Uint8Array(0)), { fresh: true });
  return any ? out : null;
}

/**
 * Tree crowns from a grid of heights a metre a cell (`n` across, its corner at (X, Z) in the frame) and which cells are
 * vegetation: one tree at each crown's top (the highest point within a radius that grows with height), its spread how
 * far the crown reaches round it; crowns that overlap most of the way join into one clump (a wood, a garden row), each
 * at the tallest top, as wide as their crowns together, so the page draws what it can afford. Only tops for which
 * `keep(x, z)` holds are returned (a margin round a square finds its edge crowns whole); with `fill`, the canopy the
 * crowns leave bare gets a tree in each gap.
 */
export function crowns(h, veg, n, X, Z, keep = () => true, fill = false) {
  const N = n;
  // the crowns' heights a little smoothed, so a top is a crown's and not one twig's
  const hs = new Float32Array(N * N);
  for (let b = 1; b < N - 1; b++) for (let a = 1; a < N - 1; a++) { const k = b * N + a; if (!veg[k]) continue; let s = 0, c = 0; for (let db = -1; db <= 1; db++) for (let da = -1; da <= 1; da++) { const q = k + db * N + da; if (veg[q]) { s += h[q]; c++; } } hs[k] = s / c; }
  const tops = [];
  for (let b = 2; b < N - 2; b++) for (let a = 2; a < N - 2; a++) {
    const k = b * N + a; if (!veg[k]) continue;
    const v = hs[k], w = Math.round(Math.max(2, Math.min(5, 1.5 + v * 0.12))); let top = true;
    for (let db = -w; db <= w && top; db++) for (let da = -w; da <= w; da++) { const aa = a + da, bb = b + db; if (aa < 0 || bb < 0 || aa >= N || bb >= N) continue; const q = bb * N + aa; if (hs[q] > v || (hs[q] === v && q < k)) { top = false; break; } }
    if (!top) continue;
    // the spread: eight ways out until the crown ends or falls below half its height
    let sum = 0;
    for (let d = 0; d < 8; d++) {
      const ca = Math.cos(d * Math.PI / 4), sb = Math.sin(d * Math.PI / 4); let r = 1;
      for (; r < 9; r++) { const aa = Math.round(a + ca * r), bb = Math.round(b + sb * r); if (aa < 0 || bb < 0 || aa >= N || bb >= N) break; const q = bb * N + aa; if (!veg[q] || hs[q] < v * 0.5) break; }
      sum += r;
    }
    tops.push({ x: X + a + 0.5, z: Z + b + 0.5, h: v, r: Math.max(1.5, Math.min(8, sum / 8)) });
  }
  // the tallest first; a top inside a taller crown's middle is that tree's
  tops.sort((p, q) => q.h - p.h);
  const kept = [], grid = new Map(), cell = 20, key2 = (x, z) => `${Math.floor(x / cell)},${Math.floor(z / cell)}`;
  for (const t of tops) {
    let into = null;
    for (let i = -1; i <= 1 && !into; i++) for (let j = -1; j <= 1 && !into; j++) for (const o of grid.get(`${Math.floor(t.x / cell) + i},${Math.floor(t.z / cell) + j}`) ?? []) {
      if (Math.hypot(t.x - o.x, t.z - o.z) < 1.0 * (o.r + t.r)) { into = o; break; }
    }
    if (into) { const a2 = into.r * into.r + t.r * t.r * 0.5; into.r = Math.min(16, Math.sqrt(a2)); into.n++; continue; }
    const o = { ...t, n: 1 }; kept.push(o); const g = key2(o.x, o.z); if (!grid.has(g)) grid.set(g, []); grid.get(g).push(o);
  }
  const out = kept.filter(t => t.h >= 4 && t.r >= 1.5);
  if (fill) {
    // the canopy the crowns leave bare (the joined clumps are rounder than a wood's ragged edge): a tree in each gap
    // FILL m across, as tall as the canopy there, so a wood reads as a wood from the train
    const cov = new Uint8Array(N * N);
    const paint = t => { const a0 = t.x - X, b0 = t.z - Z, r = t.r; for (let b = Math.max(0, Math.floor(b0 - r)); b <= Math.min(N - 1, Math.ceil(b0 + r)); b++) for (let a = Math.max(0, Math.floor(a0 - r)); a <= Math.min(N - 1, Math.ceil(a0 + r)); a++) if ((a + 0.5 - a0) ** 2 + (b + 0.5 - b0) ** 2 <= r * r) cov[b * N + a] = 1; };
    for (const t of out) paint(t);
    for (let b = FILL >> 1; b < N; b += FILL) for (let a = FILL >> 1; a < N; a += FILL) {
      // the gap's bare canopy cells in this FILL-square block, and the tallest
      let c = 0, hi = 0, ha = a, hb = b;
      for (let db = -(FILL >> 1); db < FILL - (FILL >> 1); db++) for (let da = -(FILL >> 1); da < FILL - (FILL >> 1); da++) {
        const aa = a + da, bb = b + db; if (aa < 0 || bb < 0 || aa >= N || bb >= N) continue; const q = bb * N + aa;
        if (veg[q] && !cov[q] && hs[q] >= 4) { c++; if (hs[q] > hi) { hi = hs[q]; ha = aa; hb = bb; } }
      }
      if (c < FILL * FILL * 0.45) continue;
      const t = { x: X + ha + 0.5, z: Z + hb + 0.5, h: hi, r: FILL * 0.62, n: 1 }; out.push(t); paint(t);
    }
  }
  return out.filter(t => keep(t.x, t.z));
}
const FILL = 11;

/**
 * A square's trees from the canopy map: every crown standing 3 m or more, clear of `blocked` cells (buildings,
 * streets: a Uint8Array over the same grid), found with a margin round the square so its edge crowns come out whole.
 * `grid` is canopyGrid's over the square and MARGIN m round it.
 */
export const MARGIN = 12;
export function canopyTrees(grid, blocked, si, sj, SQ = 1000) {
  const n = SQ + 2 * MARGIN, X = si * SQ - MARGIN, Z = sj * SQ - MARGIN, veg = new Uint8Array(n * n), h = new Float32Array(n * n);
  for (let k = 0; k < n * n; k++) { h[k] = grid[k]; if (grid[k] >= 3 && !blocked?.[k]) veg[k] = 1; }
  return crowns(h, veg, n, X, Z, (x, z) => x >= si * SQ && x < (si + 1) * SQ && z >= sj * SQ && z < (sj + 1) * SQ, true);
}

// The world squares' tree line (tools/osm-to-world.mjs's encoding, decodeWorld in src/render/world/tiles.ts): each
// top's place every 1.25 m from 20 m before the square's corner, x and z in three characters together, its height every
// 0.5 m and its spread every 0.2 m, in the terrain's base-90 alphabet.
const ALPHA = []; for (let k = 35; k <= 125; k++) if (k !== 92) ALPHA.push(String.fromCharCode(k));
const num = (v, digits) => { let n = Math.max(0, Math.min(90 ** digits - 1, Math.round(v))), s = ''; for (let k = 0; k < digits; k++) { s = ALPHA[n % 90] + s; n = Math.floor(n / 90); } return s; };
export const treeLine = (trees, si, sj, SQ = 1000) => 'T' + trees.map(t => num(Math.round((t.x - si * SQ + 20) / 1.25) * 832 + Math.round((t.z - sj * SQ + 20) / 1.25), 3) + num(t.h * 2, 1) + num(t.r * 5, 1)).join('');

/** Which cells of a square's grid (canopyGrid's, MARGIN m round it) a tree's trunk can't stand in: inside a building's
 *  footprint or within a metre of it (`rings`: flat x, z lists), or on a street (`streets`: { w, pts } with pts flat). */
export function blockedCells(si, sj, rings, streets, SQ = 1000) {
  const n = SQ + 2 * MARGIN, X = si * SQ - MARGIN, Z = sj * SQ - MARGIN, out = new Uint8Array(n * n);
  const segDist = (px, pz, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz || 1e-9, t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / L)); return Math.hypot(px - ax - dx * t, pz - az - dz * t); };
  for (const ring of rings) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (let k = 0; k < ring.length; k += 2) { x0 = Math.min(x0, ring[k]); x1 = Math.max(x1, ring[k]); z0 = Math.min(z0, ring[k + 1]); z1 = Math.max(z1, ring[k + 1]); }
    for (let b = Math.max(0, Math.floor(z0 - 1 - Z)); b <= Math.min(n - 1, Math.ceil(z1 + 1 - Z)); b++) for (let a = Math.max(0, Math.floor(x0 - 1 - X)); a <= Math.min(n - 1, Math.ceil(x1 + 1 - X)); a++) {
      const px = X + a + 0.5, pz = Z + b + 0.5; let inside = false, near = false;
      for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
        const xi = ring[i], zi = ring[i + 1], xj = ring[j], zj = ring[j + 1];
        if ((zi > pz) !== (zj > pz) && px < (xj - xi) * (pz - zi) / (zj - zi) + xi) inside = !inside;
        if (!near && segDist(px, pz, xi, zi, xj, zj) < 1) near = true;
      }
      if (inside || near) out[b * n + a] = 1;
    }
  }
  for (const { w, pts } of streets) {
    const half = Math.max(1.5, w / 2 - 0.5);
    for (let k = 2; k < pts.length; k += 2) {
      const ax = pts[k - 2], az = pts[k - 1], bx = pts[k], bz = pts[k + 1];
      for (let b = Math.max(0, Math.floor(Math.min(az, bz) - half - Z)); b <= Math.min(n - 1, Math.ceil(Math.max(az, bz) + half - Z)); b++) for (let a = Math.max(0, Math.floor(Math.min(ax, bx) - half - X)); a <= Math.min(n - 1, Math.ceil(Math.max(ax, bx) + half - X)); a++)
        if (segDist(X + a + 0.5, Z + b + 0.5, ax, az, bx, bz) < half) out[b * n + a] = 1;
    }
  }
  return out;
}
