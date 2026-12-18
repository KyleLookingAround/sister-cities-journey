#!/usr/bin/env node
// The lie of the land along a line the route builder built (tools/build-line.mjs), into a tile set of its region
// (src/data/regions/<line>/terrain/: base.json bundled, fine/<i>_<j>.txt fetched near the line), in the same formats as
// tools/lidar-to-terrain.mjs writes (decodeGrid in src/render/terrain.ts), from the best elevation there is:
//   - England: the Environment Agency's LIDAR Composite DTM 1 m (Open Government Licence), over its WCS, as
//     tools/lidar-to-terrain.mjs fetches it (its cache, data/raw/dtm/, is shared);
//   - anywhere else: Copernicus DEM GLO-30 (30 m; free to use and pass on with its credit: "© DLR e.V. 2010-2014 and ©
//     Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights
//     reserved"), its 1 degree tiles from the public bucket on AWS (copernicus-dem-30m), cached in data/raw/copernicus/.
//     It is a surface model (the radar's tops of woods and roofs), and 30 m is coarser than a railway's earthworks, so
//     by rule the rail level is the model's lower envelope along the track, kept to a railway's gradients, and the
//     ground within 12 m of every track is the formation at the rail level less 0.6 m (cut or filled), eased back to
//     the model by 30 m: the embankments and cuttings the model can't see; none in a tunnel (the hill stays over it) and
//     on a viaduct only cut, never filled (the gorge stays under it).
//   - Bavaria (a line in Germany): the Bayerische Vermessungsverwaltung's DGM1 (1 m bare-earth terrain from laser
//     scanning, Creative Commons Attribution 4.0, "Bayerische Vermessungsverwaltung – www.geodaten.bayern.de"), its
//     1 km GeoTIFFs (UTM 32N, named by the south-west corner in km) from download1.bayernwolke.de, cached in
//     data/raw/bayern-dgm1/, for every block within the near ring; where a tile isn't there (another Land, or beyond
//     the ring) Copernicus fills in. The DGM1 is the ground, so the rail level is read as from England's LIDAR.
// The rail level along each corridor: the ground under it with spikes and dips taken out, straight through its tunnels
// and across its viaducts, smoothed; where the line runs on a track another corridor of the region already levelled
// (within 20 m of it, the same railway), that level, so a shared station has one.
//
//    node tools/line/terrain.mjs --line <id> --region <id> [--source ea|copernicus] [--fresh] [--fill mapterhorn]
// Where the EA's service refuses (a 429 after its retries), the rest of the run reads Mapterhorn instead
// (tools/line/mapterhorn.mjs: in England the same EA LIDAR DTM); --fill mapterhorn does so from the start, for an EA
// chunk neither in data/raw/dtm/ nor the raw store. The base's note says which chunks
import { rawGet } from '../rawstore.mjs';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readTiff } from '../de-bw.mjs';
import { capGrade, capOf } from './grade.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i < 0 ? d : args[i + 1]; };
const fresh = args.includes('--fresh'), lineId = opt('--line'), fillFrom = opt('--fill');
const filled = [];   // the chunks read from Mapterhorn (--fill)
if (!lineId) { console.error('usage: node tools/line/terrain.mjs --line <id> [--region <id>] [--source ea|copernicus] [--fresh]'); process.exit(1); }
const rec = JSON.parse(readFileSync(join(root, 'data/lines', lineId + '.json'), 'utf8'));
const net = JSON.parse(readFileSync(join(root, 'src/data/network/network.json'), 'utf8'));
const regionId = opt('--region', rec.region), region = net.regions[regionId];
const corridors = rec.owns.corridors.map(id => JSON.parse(readFileSync(join(root, 'src/data/network/corridors', id + '.json'), 'utf8')));

// the same grid as tools/lidar-to-terrain.mjs, so the sets of a region join up
const PAD = 3000, EXTEND = 1200, BASE_CELL = 32, FINE_CELL = 2, TILE = 128, FAR_CELL = 128, BLOCK = 32, NEAR_RING = 1600, FINE_BAND = 100;
// levels of importance (a long line's size and fetching time): the fine ground every 2 m only round its towns (within
// TOWN m of a station with four platforms or more, SMALL m of the others), every 4 m between them (RURAL samples a
// side, header "65"); the far ground only within FAR_BAND m of the line
/** m a viaduct's deck stands over the ground under it at least, by rule (a street's headroom and the deck): a level lower
 *  than that over a viaduct is taken as the street's, not the deck's. */
const DECK_CLEAR = 4;
const TOWN = 1500, SMALL = 500, RURAL = 65, FAR_BAND = 6000, AT_ONCE = 2;
const RAIL_STEP = 5, RAIL_OUT = 10, EDGE = 60;
const O = region.origin, kLat = 111320, kLon = 111320 * Math.cos(O.lat * Math.PI / 180);
const toLatLon = (x, z) => [O.lat - z / kLat, O.lon + x / kLon];
const toGame = (lat, lon) => [(lon - O.lon) * kLon, (O.lat - lat) * kLat];
const ENGLAND = ([lat, lon]) => lat > 49.9 && lat < 55.8 && lon > -5.8 && lon < 1.8 && !(lat > 51.35 && lon < -2.65 && lat < 53.45 && lon < -3.0);   // England, less Wales (roughly)
// the source: the EA LIDAR in England, Bavaria's DGM1 in Germany, Copernicus elsewhere; a line that's in England and
// beyond (crossing the border) takes each where it covers, point by point: the LIDAR for the fine ground and the rail
// level in England, Copernicus for the rest
// (Bavaria's: a line with a point in Bavaria's box; the rest of Germany is Copernicus's, a surface model)
const BAYERN = ([la, lo]) => la > 47.2 && la < 50.6 && lo > 8.95 && lo < 13.9;
const allPts = corridors.flatMap(c => c.paths.main.track), inEngland = allPts.filter(ENGLAND).length;
const source = opt('--source', inEngland === allPts.length && rec.country === 'GB' ? 'ea' : inEngland > 0 ? 'mixed' : rec.country === 'DE' && allPts.some(BAYERN) ? 'bayern' : 'copernicus');
const isEA = (lat, lon) => source === 'ea' || (source === 'mixed' && ENGLAND([lat, lon]));
console.log(`terrain for ${lineId} in ${regionId}'s frame from ${source === 'ea' ? 'the EA LIDAR DTM 1 m' : source === 'mixed' ? 'the EA LIDAR DTM 1 m in England and Copernicus GLO-30 elsewhere' : source === 'bayern' ? "Bavaria's DGM1 where it covers, else Copernicus GLO-30" : 'Copernicus GLO-30'}`);

// ---------------------------------------------------------------------------------------------------------------
function polyline(pts) {
  const cum = [0]; for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
  const length = cum[cum.length - 1];
  const at = s => { s = Math.max(0, Math.min(length, s)); let lo = 0, hi = pts.length - 2; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (cum[m] <= s) lo = m; else hi = m - 1; } const k = lo; const t = (s - cum[k]) / (cum[k + 1] - cum[k] || 1); return [pts[k][0] + (pts[k + 1][0] - pts[k][0]) * t, pts[k][1] + (pts[k + 1][1] - pts[k][1]) * t]; };
  const nearest = (x, z) => { let best = Infinity, bs = 0; for (let k = 0; k < pts.length - 1; k++) { const [ax, az] = pts[k], ex = pts[k + 1][0] - ax, ez = pts[k + 1][1] - az, L2 = ex * ex + ez * ez || 1e-9, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / L2)); const d = Math.hypot(ax + ex * t - x, az + ez * t - z); if (d < best) { best = d; bs = cum[k] + t * Math.sqrt(L2); } } return { s: bs, d: best }; };
  return { pts, cum, length, at, nearest };
}
// a low-floor tram's line (src/sim/units.ts, lowFloor: every tram but the high-floor operators' of
// src/data/countries/trains.json): its rail level the street's less LOW_FLOOR, as the page draws its rails and street
// LOW_FLOOR over its rail level, so they lie on the ground; the formation beside it the street's
const LOW_FLOOR = 0.6, HIGH = JSON.parse(readFileSync(join(root, 'src/data/countries/trains.json'), 'utf8')).highFloor.operators.map(re => new RegExp(re, 'i'));
const lowFloor = new Set(corridors.filter(c => c.mode === 'tram' && !net.patterns.some(p => p.corridor === c.id && HIGH.some(rx => rx.test(p.service?.operator ?? '')))).map(c => c.id));
const SUSPENDED_RISE = 9, hung = new Set(corridors.filter(c => c.mode === 'suspended').map(c => c.id));
if (lowFloor.size) console.log(`low-floor tram corridors (rail level ${LOW_FLOOR} m under the street): ${[...lowFloor].join(' ')}`);
const legs = corridors.map(c => ({ id: c.id, corridor: c, line: polyline(c.paths.main.track.map(([la, lo]) => toGame(la, lo))), structures: c.features.filter(f => (f.kind === 'tunnel' || f.kind === 'viaduct') && f.to > f.from), kept: rec.kept?.[c.id] ?? null }));
// the area: each corridor's track where a train is seen on it (the line's record: what condensing leaves out needs no
// ground, src/sim/condense.ts), carried on EXTEND beyond its ends
const areaLines = legs.flatMap(({ line, kept }) => {
  const L = line.length, parts = (kept ?? [[0, L]]).map(([a, b]) => [Math.max(0, a), Math.min(L, b)]).filter(([a, b]) => b > a);
  return parts.map(([a, b]) => {
    const pts = [line.at(a)]; for (let s = a + 50; s < b; s += 50) pts.push(line.at(s)); pts.push(line.at(b));
    const out = [...pts];
    if (a === 0) { const p0 = line.at(0), p1 = line.at(50), l = Math.hypot(p0[0] - p1[0], p0[1] - p1[1]) || 1; out.unshift([p0[0] + (p0[0] - p1[0]) / l * EXTEND, p0[1] + (p0[1] - p1[1]) / l * EXTEND]); }
    if (b === L) { const p0 = line.at(L), p1 = line.at(L - 50), l = Math.hypot(p0[0] - p1[0], p0[1] - p1[1]) || 1; out.push([p0[0] + (p0[0] - p1[0]) / l * EXTEND, p0[1] + (p0[1] - p1[1]) / l * EXTEND]); }
    return out;
  });
});
const segs = areaLines.flatMap(p => p.slice(1).map((q, k) => [p[k][0], p[k][1], q[0], q[1]]));
// the segments by 1 km cell, so a box's distance from the line looks only nearby
const SEG_CELL = 1000, segCells = new Map();
segs.forEach(([ax, az, bx, bz], k) => { for (let i = Math.floor(Math.min(ax, bx) / SEG_CELL); i <= Math.floor(Math.max(ax, bx) / SEG_CELL); i++) for (let j = Math.floor(Math.min(az, bz) / SEG_CELL); j <= Math.floor(Math.max(az, bz) / SEG_CELL); j++) { const key = `${i},${j}`; const l = segCells.get(key); if (l) l.push(k); else segCells.set(key, [k]); } });
const boxDist = (x0, z0, x1, z1, reach = Infinity) => {
  const r = Math.min(reach, 20000), ks = new Set();
  for (let i = Math.floor((x0 - r) / SEG_CELL); i <= Math.floor((x1 + r) / SEG_CELL); i++) for (let j = Math.floor((z0 - r) / SEG_CELL); j <= Math.floor((z1 + r) / SEG_CELL); j++) for (const k of segCells.get(`${i},${j}`) ?? []) ks.add(k);
  let m = Infinity; for (const k of ks) { const [ax, az, bx, bz] = segs[k]; for (let t = 0; t <= 1; t += 0.05) { const x = ax + (bx - ax) * t, z = az + (bz - az) * t, d = Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1)); if (d < m) m = d; } } return m;
};
/** The cells of a grid of `size` m within `reach` of the line, found by walking along it (not scanning a box). */
const cellsNear = (size, reach) => { const out = new Map(); for (const p of areaLines) for (let k = 0; k < p.length; k++) { const [x, z] = p[k]; for (let i = Math.floor((x - reach) / size); i <= Math.floor((x + reach) / size); i++) for (let j = Math.floor((z - reach) / size); j <= Math.floor((z + reach) / size); j++) out.set(`${i},${j}`, [i, j]); } return [...out.values()].filter(([i, j]) => boxDist(i * size, j * size, (i + 1) * size, (j + 1) * size, reach) < reach); };
// every track the region's corridors run (this line's and the others'), for the formation
const allTracks = Object.keys(net.corridors).filter(id => net.corridors[id].region === regionId).flatMap(id => {
  const f = join(root, 'src/data/network/corridors', id + '.json'); if (!existsSync(f)) return [];
  return Object.values(JSON.parse(readFileSync(f, 'utf8')).paths).map(p => p.track.map(([la, lo]) => toGame(la, lo)));
});

// ---------------------------------------------------------------------------------------------------------------
// The area, snapped out to whole base tiles
let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
for (const [x, z] of areaLines.flat()) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z); }
const BT = BASE_CELL * TILE, BS = BASE_CELL * BLOCK, FT = FINE_CELL * TILE;
const ti0 = Math.floor((minX - PAD) / BT), ti1 = Math.ceil((maxX + PAD) / BT) - 1, tj0 = Math.floor((minZ - PAD) / BT), tj1 = Math.ceil((maxZ + PAD) / BT) - 1;
const nearBlocks = cellsNear(BS, NEAR_RING), fineTiles = cellsNear(FT, FINE_BAND);
// the far tiles within FAR_BAND of the line: found along it for a long line (hundreds of km would have thousands in its
// box, nearly all far from it), from the box for a short one
const LONG = (ti1 - ti0 + 1) * (tj1 - tj0 + 1) > 400;
const farTiles = LONG ? cellsNear(BT, FAR_BAND) : (() => { const o = []; for (let ti = ti0; ti <= ti1; ti++) for (let tj = tj0; tj <= tj1; tj++) if (boxDist(ti * BT, tj * BT, (ti + 1) * BT, (tj + 1) * BT) < FAR_BAND) o.push([ti, tj]); return o; })();
// what the region's other sets already have (the Stockport tiles' too, for Greater Manchester): not made again
const haveFine = new Set(), haveNear = new Set(), haveFar = new Set();
for (const set of [region.tiles ?? null, ...(region.more ?? [])].filter(x => x !== lineId)) {
  const f = set ? join(root, 'src/data/regions', set, 'terrain/base.json') : join(root, 'src/data/terrain/base.json'); if (!existsSync(f)) continue;
  const b = JSON.parse(readFileSync(f, 'utf8')); b.fine.forEach(k => haveFine.add(k)); Object.keys(b.near).forEach(k => haveNear.add(k)); Object.keys(b.tiles).forEach(k => haveFar.add(k));
}
const keepNew = (list, have, sep) => list.filter(([i, j]) => !have.has(`${i}${sep}${j}`));
fineTiles.splice(0, fineTiles.length, ...keepNew(fineTiles, haveFine, '_')); nearBlocks.splice(0, nearBlocks.length, ...keepNew(nearBlocks, haveNear, ','));
farTiles.splice(0, farTiles.length, ...keepNew(farTiles, haveFar, ','));
// the towns: round each station of the line, wider round the bigger ones
const towns = [...new Set(corridors.flatMap(c => c.paths.main.stations.map(s => s.place)))].map(id => {
  const f = join(root, 'src/data/network/places', id + '.json'), p = existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : net.places[id];
  const [x, z] = toGame(p.lat, p.lon); return { id, x, z, r: (p.platforms?.length ?? 0) >= 4 ? TOWN : SMALL };
});
const inTown = (x0, z0, x1, z1) => towns.some(t => Math.hypot(Math.max(x0 - t.x, 0, t.x - x1), Math.max(z0 - t.z, 0, t.z - z1)) < t.r);
const townFine = new Set(fineTiles.filter(([i, j]) => inTown(i * FT, j * FT, (i + 1) * FT, (j + 1) * FT)).map(([i, j]) => `${i}_${j}`));
console.log(`area: ${farTiles.length} far tiles, ${nearBlocks.length} near blocks, ${fineTiles.length} fine tiles (${townFine.size} every 2 m in the towns, ${fineTiles.length - townFine.size} every 4 m between them); ${haveFine.size} fine tiles already the region's`);

// ---------------------------------------------------------------------------------------------------------------
// Sources: elev(lat, lon) in metres, NaN where none
const sleep = ms => new Promise(r => setTimeout(r, ms));
let elev, fineElev, midElev, farElev, coarseElev;
let dtm = null;
/** The LIDAR's first-return surface on the track where it runs on a viaduct (the deck, where the DTM has the street
 *  under it), nearest sample; null without the LIDAR. */
let deckAt = null;
if (source === 'ea' || source === 'mixed') {
  const { toBNG, eaGrid } = await import('./ea.mjs');
  // four rasters, each a 500 by 500 grid a request (the WCS takes about as long whatever the size): every 1 m in 500 m
  // chunks for the towns' fine ground, every 4 m in 2 km chunks between them, every 8 m in 4 km chunks for the blocks,
  // every 32 m in 16 km chunks for the far ground; only the chunks the tiles need, a few at once
  const KINDS = { fine: [500, 1], mid: [2000, 4], coarse: [4000, 8], far: [16000, 32] };
  const rasters = { fine: [], mid: [], coarse: [], far: [] }, rawDir = join(root, 'data/raw/dtm'); mkdirSync(rawDir, { recursive: true });
  let eaRefused = false, usedMapterhorn = 0;
  const load = async (kind, e0, n0) => {
    const [size, res] = KINDS[kind], name = `${kind}-${e0}-${n0}${kind !== 'fine' ? `-${size}-${res}` : ''}.f32`, w = size / res;
    // (data/raw/dtm/, else the shared raw store, else the WCS: tools/rawstore.mjs)
    // where the EA's service refuses (429 after its retries), the same box from Mapterhorn (tools/line/mapterhorn.mjs: the
    // same LIDAR in England, within 0.1 m RMS), kept apart in data/raw/dtm-mapterhorn/ so it's never taken for the EA's;
    // once refused, the rest of the run goes there without asking the EA again
    const fromMapterhorn = async () => { const mh = await import('./mapterhorn.mjs'); const lat = mh.fromBNG(e0 + size / 2, n0 + size / 2)[0];
      return rawGet(`dtm-mapterhorn/${name}`, async () => { const d = await mh.mhGrid(e0, n0, e0 + size, n0 + size, w, w, mh.zoomFor(res, lat)); process.stdout.write('m'); return Buffer.from(d.buffer); }, { fresh }); };
    let b = await rawGet(`dtm/${name}`, eaRefused || fillFrom === 'mapterhorn' ? null : async () => {
      try { const d = await eaGrid(e0, n0, e0 + size, n0 + size, w, w); process.stdout.write('.'); await sleep(300); return Buffer.from(d.buffer); }
      catch (err) { if (!/429/.test(err.message)) throw err; if (!eaRefused) console.log(`\n  the EA refuses (${err.message}): the rest from Mapterhorn`); eaRefused = true; return null; }
    }, { fresh });
    if (!b) { b = await fromMapterhorn(); usedMapterhorn++; filled.push(`${kind} ${e0},${n0}`); }
    const data = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
    rasters[kind].push({ e0, n0, size, res, w, data });
  };
  const bng = (x0, z0, x1, z1) => { let e0 = Infinity, e1 = -Infinity, n0 = Infinity, n1 = -Infinity; for (const [x, z] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) { const [E, N] = toBNG(...toLatLon(x, z)); e0 = Math.min(e0, E); e1 = Math.max(e1, E); n0 = Math.min(n0, N); n1 = Math.max(n1, N); } return [e0, n0, e1, n1]; };
  const want = { fine: new Set(), mid: new Set(), coarse: new Set(), far: new Set() };
  const need = (kind, x0, z0, x1, z1) => { const C = KINDS[kind][0], [e0, n0, e1, n1] = bng(x0, z0, x1, z1); for (let e = Math.floor(e0 / C) * C; e < e1; e += C) for (let n = Math.floor(n0 / C) * C; n < n1; n += C) want[kind].add(`${e},${n}`); };
  // (mixed: only what's in England; the far ground and the blocks are Copernicus's)
  const inEA = (x, z) => isEA(...toLatLon(x, z));
  if (source === 'ea') {
    for (const [ti, tj] of farTiles) need('far', ti * BT - 50, tj * BT - 50, (ti + 1) * BT + 50, (tj + 1) * BT + 50);
    for (const [bi, bj] of nearBlocks) need('coarse', bi * BS - 20, bj * BS - 20, (bi + 1) * BS + 20, (bj + 1) * BS + 20);
  }
  for (const [i, j] of fineTiles) if (inEA((i + 0.5) * FT, (j + 0.5) * FT)) need(townFine.has(`${i}_${j}`) ? 'fine' : 'mid', i * FT - 10, j * FT - 10, (i + 1) * FT + 10, (j + 1) * FT + 10);
  // the rail level's line, every 4 m at least
  for (const { line } of legs) for (let s = 0; s < line.length; s += 200) { const [x, z] = line.at(s); if (inEA(x, z)) need('mid', x - 20, z - 20, x + 20, z + 20); }
  const jobs = Object.entries(want).flatMap(([kind, set]) => [...set].sort().map(k => [kind, ...k.split(',').map(Number)]));
  console.log(`the EA LIDAR: ${jobs.length} chunks (${Object.entries(want).map(([k, v]) => `${v.size} ${k}`).join(', ')})`);
  for (let k = 0; k < jobs.length; k += AT_ONCE) await Promise.all(jobs.slice(k, k + AT_ONCE).map(([kind, e, n]) => load(kind, e, n)));
  if (usedMapterhorn) console.log(`\n${usedMapterhorn} of ${jobs.length} chunks from Mapterhorn, where the EA refused`);
  dtm = (E, N, kinds) => {
    for (const kind of kinds) for (const r of rasters[kind]) {
      if (E < r.e0 || E >= r.e0 + r.size || N <= r.n0 || N > r.n0 + r.size) continue;
      const fx = (E - r.e0) / r.res - 0.5, fy = (r.n0 + r.size - N) / r.res - 0.5, i = Math.max(0, Math.min(r.w - 2, Math.floor(fx))), j = Math.max(0, Math.min(r.w - 2, Math.floor(fy))), tx = Math.max(0, Math.min(1, fx - i)), ty = Math.max(0, Math.min(1, fy - j));
      const d = r.data, a = d[j * r.w + i], b = d[j * r.w + i + 1], c = d[(j + 1) * r.w + i], dd = d[(j + 1) * r.w + i + 1], v = (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + dd * tx) * ty;
      if (Number.isFinite(v)) return v; const ok = [a, b, c, dd].filter(Number.isFinite); if (ok.length) return ok.reduce((s, q) => s + q, 0) / ok.length;
    }
    return NaN;
  };
  // the surface along the viaducts, in 500 m chunks every 1 m (data/raw/dsm/, shared with tools/osm-to-world.mjs)
  { const C = 500, dsmDir = join(root, 'data/raw/dsm'), got = new Map(), keys = new Set(); mkdirSync(dsmDir, { recursive: true });
    for (const { line, structures } of legs) for (const f of structures) if (f.kind === 'viaduct') for (let s = f.from; s <= f.to + 25; s += 25) {
      const [x, z] = line.at(Math.min(s, f.to)); if (!inEA(x, z)) continue; const [E, N] = toBNG(...toLatLon(x, z)); keys.add(`${Math.floor(E / C) * C},${Math.floor(N / C) * C}`); }
    for (const k of keys) {
      const [e0, n0] = k.split(',').map(Number);
      // (Mapterhorn has no surface model: where the EA refuses, the deck goes without, as off the LIDAR)
      const b = await rawGet(`dsm/fine-${e0}-${n0}.f32`, eaRefused || fillFrom === 'mapterhorn' ? null : async () => {
        try { const d = await eaGrid(e0, n0, e0 + C, n0 + C, C, C, 'dsm'); process.stdout.write('s'); await sleep(300); return Buffer.from(d.buffer); }
        catch (err) { if (!/429/.test(err.message)) throw err; eaRefused = true; return null; }
      }, { fresh });
      if (!b) { filled.push(`no surface ${e0},${n0}`); continue; }
      const data = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
      got.set(k, data);
    }
    if (keys.size) console.log(`the EA LIDAR's surface along the viaducts: ${keys.size} chunks`);
    deckAt = (x, z) => { const [E, N] = toBNG(...toLatLon(x, z)), e0 = Math.floor(E / C) * C, n0 = Math.floor(N / C) * C, d = got.get(`${e0},${n0}`); if (!d) return NaN; const i = Math.min(C - 1, Math.floor(E - e0)), j = Math.min(C - 1, Math.floor(n0 + C - N)); return d[j * C + i]; };
  }
  elev = (lat, lon) => dtm(...toBNG(lat, lon), ['fine', 'mid', 'coarse', 'far']);
  fineElev = (lat, lon) => dtm(...toBNG(lat, lon), ['fine']);
  midElev = (lat, lon) => dtm(...toBNG(lat, lon), ['mid', 'coarse', 'far']);
  farElev = (lat, lon) => dtm(...toBNG(lat, lon), ['far', 'coarse', 'mid']);
  coarseElev = (lat, lon) => dtm(...toBNG(lat, lon), ['coarse', 'far', 'mid']);
  // mixed: the LIDAR in England near the line, Copernicus (elev, loaded below) everywhere else
  if (source === 'mixed') {
    const or = (kinds) => (lat, lon) => { if (!isEA(lat, lon)) return elev(lat, lon); const v = dtm(...toBNG(lat, lon), kinds); return Number.isFinite(v) ? v : elev(lat, lon); };
    fineElev = or(['fine']); midElev = or(['mid', 'fine']); farElev = (lat, lon) => elev(lat, lon); coarseElev = (lat, lon) => elev(lat, lon);
  }
}
if (source !== 'ea') {
  const rawDir = join(root, 'data/raw/copernicus'); mkdirSync(rawDir, { recursive: true });
  const tiles = new Map();
  const name = (la, lo) => `Copernicus_DSM_COG_10_${la >= 0 ? 'N' : 'S'}${String(Math.abs(la)).padStart(2, '0')}_00_${lo >= 0 ? 'E' : 'W'}${String(Math.abs(lo)).padStart(3, '0')}_00_DEM`;
  const need = new Set();
  for (const [ti, tj] of farTiles) for (const [x, z] of [[ti * BT, tj * BT], [(ti + 1) * BT, tj * BT], [ti * BT, (tj + 1) * BT], [(ti + 1) * BT, (tj + 1) * BT]]) { const [la, lo] = toLatLon(x, z); need.add(`${Math.floor(la)},${Math.floor(lo)}`); }
  // and the degree squares the lines themselves cross (a line under the ground end to end has no far tiles to ask for)
  for (const c of corridors) for (const p of Object.values(c.paths)) for (let i = 0; i < p.track.length; i += 50) need.add(`${Math.floor(p.track[i][0])},${Math.floor(p.track[i][1])}`);
  for (const k of [...need].sort()) {
    const [la, lo] = k.split(',').map(Number), n = name(la, lo), file = join(rawDir, n + '.tif');
    if (fresh || !existsSync(file)) {
      console.log(`fetching ${n} (about 30 MB)`);
      const r = await fetch(`https://copernicus-dem-30m.s3.amazonaws.com/${n}/${n}.tif`);
      if (r.status === 404 || r.status === 403) { console.log(`  none (sea): ${r.status}`); continue; }
      if (!r.ok) throw new Error(`Copernicus ${r.status} for ${n}`);
      writeFileSync(file, Buffer.from(await r.arrayBuffer())); await sleep(500);
    }
    const t = readTiff(readFileSync(file));
    tiles.set(k, { ...t, rx: 1 / t.w, ry: 1 / t.h, lat0: la + 1, lon0: lo });
  }
  // the samples are points every 1/w degree from the tile's corner (pixel is point), rows from the north
  elev = (lat, lon) => {
    const t = tiles.get(`${Math.floor(lat)},${Math.floor(lon)}`); if (!t) return 0;   // no tile: the sea
    const fx = (lon - t.lon0) / t.rx, fy = (t.lat0 - lat) / t.ry, i = Math.max(0, Math.min(t.w - 2, Math.floor(fx))), j = Math.max(0, Math.min(t.h - 2, Math.floor(fy))), tx = fx - i, ty = fy - j, v = t.v;
    const a = v[j * t.w + i], b = v[j * t.w + i + 1], c = v[(j + 1) * t.w + i], d = v[(j + 1) * t.w + i + 1];
    const s = (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
    return Number.isFinite(s) ? s : [a, b, c, d].find(Number.isFinite) ?? NaN;
  };
  if (source === 'copernicus') fineElev = midElev = farElev = coarseElev = elev;
}
if (source === 'bayern') {
  // Bavaria's DGM1 over the near ring and the fine band; Copernicus (loaded above) elsewhere
  const { toUTM } = await import('../de-bw.mjs');
  const dgmDir = join(root, 'data/raw/bayern-dgm1'); mkdirSync(dgmDir, { recursive: true });
  const base = elev, tiles1 = new Map(), want = new Set();
  const addBox = (x0, z0, x1, z1) => { for (let x = x0; x <= x1 + 250; x += 250) for (let z = z0; z <= z1 + 250; z += 250) { const [E, N] = toUTM(...toLatLon(Math.min(x, x1), Math.min(z, z1))); want.add(`${Math.floor(E / 1000)}_${Math.floor(N / 1000)}`); } };
  for (const [bi, bj] of nearBlocks) addBox(bi * BS - 20, bj * BS - 20, (bi + 1) * BS + 20, (bj + 1) * BS + 20);
  for (const [i, j] of fineTiles) addBox(i * FT - 10, j * FT - 10, (i + 1) * FT + 10, (j + 1) * FT + 10);
  console.log(`DGM1: ${want.size} tiles of 1 km wanted`);
  let got = 0, missing = 0;
  for (const key of [...want].sort()) {
    const b = await rawGet(`bayern-dgm1/${key}.tif`, async () => {
      const r = await fetch(`https://download1.bayernwolke.de/a/dgm/dgm1/${key}.tif`); await sleep(300);
      return r.ok ? Buffer.from(await r.arrayBuffer()) : null;
    }, { fresh });
    if (!b) { missing++; continue; }
    const t = readTiff(b); tiles1.set(key, t); got++;
  }
  console.log(`DGM1: ${got} tiles read, ${missing} not there (Copernicus fills in)`);
  if (got) {   // the credit CC BY asks for, on the region (kept when the line is built again: the region file keeps credits it has)
    const nf = join(root, 'src/data/network/network.json'), nn = JSON.parse(readFileSync(nf, 'utf8')), rg = nn.regions[regionId], c = 'Terrain: Bayerische Vermessungsverwaltung – www.geodaten.bayern.de (DGM1, CC BY 4.0: https://creativecommons.org/licenses/by/4.0/; resampled, changes made).';
    if (rg && !(rg.credits ?? []).includes(c)) { rg.credits = [...(rg.credits ?? []), c]; writeFileSync(nf, JSON.stringify(nn, null, 1) + '\n'); }
  }
  const dgm = (lat, lon) => {
    const [E, N] = toUTM(lat, lon), t = tiles1.get(`${Math.floor(E / 1000)}_${Math.floor(N / 1000)}`); if (!t) return NaN;
    const fx = E - t.x0 - 0.5, fy = t.y0 - N - 0.5, i = Math.max(0, Math.min(t.w - 2, Math.floor(fx))), j = Math.max(0, Math.min(t.h - 2, Math.floor(fy))), tx = Math.max(0, Math.min(1, fx - i)), ty = Math.max(0, Math.min(1, fy - j)), v = t.v;
    const a = v[j * t.w + i], b = v[j * t.w + i + 1], c = v[(j + 1) * t.w + i], d = v[(j + 1) * t.w + i + 1], s = (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
    return Number.isFinite(s) ? s : [a, b, c, d].find(q => Number.isFinite(q) && q > -100) ?? NaN;
  };
  elev = (lat, lon) => { const v = dgm(lat, lon); return Number.isFinite(v) ? v : base(lat, lon); };
  fineElev = midElev = farElev = coarseElev = elev;
}
// (Copernicus is a surface model: in a town its roofs read as hills beside the line, so there the ground is its lower
// envelope, the second lowest of nine samples over 120 m: the streets between the buildings; elsewhere as it is; not
// for the rail level, whose own rule is the model's lower envelope along the track)
const envelope = (f, x, z) => { const vs = []; for (const a of [-60, 0, 60]) for (const b of [-60, 0, 60]) { const v = f(...toLatLon(x + a, z + b)); if (Number.isFinite(v)) vs.push(v); } vs.sort((p, q) => p - q); return vs.length ? vs[Math.min(1, vs.length - 1)] : NaN; };
const ground = (x, z, size, fineOnly = false, env = true) => {
  const f = fineOnly === true ? fineElev : fineOnly || elev, k = size <= 2 ? 1 : Math.min(4, Math.round(size / 4)), out = [];
  if (env && source === 'copernicus' && inTown(x, z, x, z)) return envelope(f, x, z);
  for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) { const px = x + (k === 1 ? 0 : ((a + 0.5) / k - 0.5) * size), pz = z + (k === 1 ? 0 : ((b + 0.5) / k - 0.5) * size); const v = f(...toLatLon(px, pz)); if (Number.isFinite(v)) out.push(v); }
  return out.length ? out.reduce((s, q) => s + q, 0) / out.length : NaN;
};

// ---------------------------------------------------------------------------------------------------------------
// The rail level along each corridor
const others = [];   // the region's levels already worked out: its other sets' and the Stockport tiles' rail
for (const set of [region.tiles, ...(region.more ?? [])].filter(s => s !== lineId)) {
  const f = set ? join(root, 'src/data/regions', set, 'terrain/base.json') : join(root, 'src/data/terrain/base.json');
  if (existsSync(f)) for (const r of JSON.parse(readFileSync(f, 'utf8')).rail) { const p = []; for (let q = 0; q < r.xyz.length; q += 3) p.push([r.xyz[q] / 10, r.xyz[q + 1] / 10, r.xyz[q + 2] / 100]); others.push(p); }
}
// (the other sets' levels end here: a low-floor tram, in the street, takes only its own run's, its other way's)
const fromSets = others.length;
if (!region.tiles && regionId === 'manchester' && !(region.more ?? []).includes('__none')) { /* the Stockport tiles' base is read above (set undefined) */ }
// the levels already worked out, by 50 m cell (each segment in every cell within 25 m of it), so a long line looks only nearby
const OC = 50, oCells = new Map(); let oDone = 0;
const indexOthers = () => { for (; oDone < others.length; oDone++) { const p = others[oDone]; for (let k = 1; k < p.length; k++) { const [ax, az] = p[k - 1], [bx, bz] = p[k];
  for (let i = Math.floor((Math.min(ax, bx) - 25) / OC); i <= Math.floor((Math.max(ax, bx) + 25) / OC); i++) for (let j = Math.floor((Math.min(az, bz) - 25) / OC); j <= Math.floor((Math.max(az, bz) + 25) / OC); j++) { const key = i * 1e6 + j; const l = oCells.get(key); if (l) l.push([oDone, k]); else oCells.set(key, [[oDone, k]]); } } } };
const levelled = (x, z, from = 0) => {
  indexOthers();
  let best = Infinity, y = NaN, top = -Infinity;
  for (const [o, k] of oCells.get(Math.floor(x / OC) * 1e6 + Math.floor(z / OC)) ?? []) { if (o < from) continue; const p = others[o], [ax, az, ay] = p[k - 1], [bx, bz, by] = p[k], ex = bx - ax, ez = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1))), d = Math.hypot(ax + ex * t - x, az + ez * t - z), v = ay + (by - ay) * t; if (d < best) { best = d; y = v; } if (d < 20) top = Math.max(top, v); }
  return { d: best, y, top };
};
const filter = (src, half, f) => Float64Array.from(src, (_, k) => f(Array.from(src.subarray(Math.max(0, k - half), Math.min(src.length, k + half + 1)))));
// a surface model (Copernicus) is coarse: the formation is cut into it by rule (formed, below)
const coarseModel = source === 'copernicus' || source === 'mixed';
const rail = legs.map(({ id, corridor, line, structures, kept }) => {
  // per sample: under, the ground; fine, 1 where a ground model covers it (the LIDAR, the DGM1), else a surface model's
  const n = Math.floor(line.length / RAIL_STEP) + 1, under = new Float64Array(n), ea = new Uint8Array(n);
  // only where a train is seen (and a kilometre beyond): the rest is never ridden
  // (a line under the ground end to end, a metro's, is seen nowhere outside: its level from the ground over it throughout)
  const wanted = s => !kept?.length || kept.some(([a, b]) => s > a - 1000 && s < b + 1000);
  for (let k = 0; k < n; k++) { const [x, z] = line.at(k * RAIL_STEP), ll = toLatLon(x, z); ea[k] = source === 'bayern' || isEA(...ll) ? 1 : 0; under[k] = wanted(k * RAIL_STEP) ? ground(x, z, 2, source === 'mixed', false) : NaN; }
  // no ground read anywhere (a line under the ground end to end, whose open stretches fetched none): the level of the
  // railway already levelled nearest its first point (Gare du Nord's for the Métro), else the datum
  const nearestLevel = () => { const [x, z] = line.at(0), o = levelled(x, z); return o.d < 3000 && Number.isFinite(o.y) ? o.y : 0; };
  for (let k = 0; k < n; k++) if (!Number.isFinite(under[k])) under[k] = k ? under[k - 1] : under.find(Number.isFinite) ?? nearestLevel();
  // a surface model (Copernicus): its lower envelope (the 20th percentile over 300 m), so a wood or a roof beside the
  // line doesn't lift it; the LIDAR's ground model: its median, spikes and dips taken out
  const env = source === 'ea' || source === 'bayern' ? null : filter(under, 30, w => w.sort((a, b) => a - b)[Math.floor(w.length * 0.2)]);
  const med = source === 'copernicus' ? null : (() => { const m = filter(under, 3, w => w.sort((a, b) => a - b)[w.length >> 1]); return filter(filter(m, 8, w => Math.max(...w)), 8, w => Math.min(...w)); })();
  let r = Float64Array.from(under, (_, k) => (ea[k] ? med : env)?.[k] ?? (env ?? med)[k]);
  const ownDeck = new Uint8Array(n);   // a viaduct over the whole corridor, by rule (no surface model): straight between its ends' levels
  for (const f of hung.has(id) ? [] : structures) {
    const k0 = Math.max(0, Math.floor((f.from - 10) / RAIL_STEP)), k1 = Math.min(n - 1, Math.ceil((f.to + 10) / RAIL_STEP));
    // a tunnel running to the end of the line (a metro's, from one underground station to the next) is level with its
    // one open mouth: there's no ground beyond its other end to read
    const atStart = k0 - 2 < 0, atEnd = k1 + 2 > n - 1, ya0 = r[Math.max(0, k0 - 2)], yb0 = r[Math.min(n - 1, k1 + 2)];
    const ya = atStart && !atEnd ? yb0 : ya0, yb = atEnd && !atStart ? ya0 : yb0;
    // a viaduct the LIDAR's surface sees: its deck as the surface shows it along the track (the lowest fifth over 400 m,
    // so a train on it, a canopy over a station on it or a bridge over it doesn't lift it), where it stands clear of the
    // ground under it; so one running to the line's end (a station on a viaduct, Piccadilly's 13 and 14, Oxford Road)
    // keeps its deck's height instead of taking the ground's beyond its far end
    const kin0 = Math.max(0, Math.ceil(f.from / RAIL_STEP)), kin1 = Math.min(n - 1, Math.floor(f.to / RAIL_STEP));
    if (f.kind === 'viaduct' && deckAt && kin1 > kin0) {
      const top = new Float64Array(kin1 - kin0 + 1); let seen = 0, clear = 0;
      for (let k = kin0; k <= kin1; k++) { const [x, z] = line.at(k * RAIL_STEP), v = deckAt(x, z); top[k - kin0] = v; if (Number.isFinite(v)) { seen++; if (v > under[k] + 2) clear++; } }
      if (seen > top.length * 0.6 && clear > seen * 0.5) {
        const W = Math.round(200 / RAIL_STEP);
        for (let k = kin0; k <= kin1; k++) { const w = []; for (let q = Math.max(kin0, k - W); q <= Math.min(kin1, k + W); q++) { const v = top[q - kin0]; if (Number.isFinite(v)) w.push(v); } if (w.length) { w.sort((a, b) => a - b); r[k] = w[Math.floor(w.length * 0.2)]; } }
        console.log(`${id}: ${f.name} (viaduct) from ${f.from} to ${f.to} m on its deck as the LIDAR's surface shows it, ${r[kin0].toFixed(1)} to ${r[kin1].toFixed(1)} m`);
        continue;
      }
    }
    // (each end no lower than another corridor's level there where that stands clear of the ground: a viaduct over the
    // whole corridor, Oxford Road to Piccadilly's 13 and 14, has no ground at either end to stand on, and no surface model)
    const clearAt = k => { const [x, z] = line.at(k * RAIL_STEP), o = levelled(x, z, 0); return o.d < 20 && o.y >= under[k] + DECK_CLEAR ? o.y : -Infinity; };
    if (f.kind === 'viaduct') {
      const edge = Math.round(EDGE / RAIL_STEP), A = clearAt(k0), B = clearAt(k1);
      const hb0 = Math.max(B, ...r.subarray(k1, Math.min(n, k1 + edge + 1))), hi0 = k0 - edge < 0 ? (A > -Infinity ? A : hb0) : Math.max(A, ...r.subarray(Math.max(0, k0 - edge), k0 + 1));
      const hi = hi0, hb = k1 + edge >= n ? (B > -Infinity ? B : hi0) : hb0;
      const whole = k0 - edge < 0 && k1 + edge >= n;   // (no ground at either end: the deck can only be its ends' levels)
      for (let k = k0; k <= k1; k++) { r[k] = hi + (hb - hi) * (k - k0) / (k1 - k0 || 1); if (whole) ownDeck[k] = 1; }
    }
    else for (let k = k0; k <= k1; k++) r[k] = ya + (yb - ya) * (k - k0) / (k1 - k0 || 1);
    console.log(`${id}: ${f.name} (${f.kind}) from ${f.from} to ${f.to} m straight across`);
  }
  r = filter(r, coarseModel ? 30 : 10, w => w.reduce((s, q) => s + q, 0) / w.length);
  // a low-floor tram's: under its street (before another corridor's level is taken, so its other way's matches)
  const low = lowFloor.has(id) ? LOW_FLOOR : 0;
  if (low) for (let k = 0; k < n; k++) r[k] -= low;
  // a suspension railway's (its car's level, src/sim/units.ts, SUSPENDED_RISE): over the ground under it, which stays
  if (hung.has(id)) for (let k = 0; k < n; k++) r[k] += SUSPENDED_RISE;
  // what the rail is in at each sample, for the formation: 1 in a tunnel of 80 m or more (the hill stays over it, as
  // src/render/line/tunnels.ts's BORE_MIN), 2 on a viaduct (the ground under it is never raised)
  const inside = new Uint8Array(n);
  if (hung.has(id)) inside.fill(2);
  for (const f of structures) { if (f.kind === 'tunnel' && f.to - f.from < 80) continue; const k0 = Math.max(0, Math.ceil((f.from + (f.kind === 'tunnel' ? 6 : 0)) / RAIL_STEP)), k1 = Math.min(n - 1, Math.floor((f.to - (f.kind === 'tunnel' ? 6 : 0)) / RAIL_STEP)); for (let k = k0; k <= k1; k++) inside[k] = f.kind === 'tunnel' ? 1 : 2; }
  // where it runs beside a track already levelled (another corridor's, within 20 m: the same railway), that level, eased
  // in over 50 m
  let took = 0;
  const own = Float64Array.from(r);
  // (on a viaduct, the highest of the tracks within 20 m: a deck's tracks share its level, and one levelled at the street
  // under it, without the surface model, would otherwise pass that on along the deck to every line beside it)
  // (but not on a viaduct over the whole corridor, whose deck is its ends' levels: a set levelled without the surface
  // model, its deck at the street, would otherwise pass that on to every line beside it and back, as from Oxford Road
  // to Piccadilly's 13 and 14)
  let deckKept = 0;
  for (let k = 0; k < n; k++) { const [x, z] = line.at(k * RAIL_STEP), o = levelled(x, z, low || hung.has(id) ? fromSets : 0); if (o.d < 20) { if (ownDeck[k] && Math.abs(r[k] - o.y) > 2) { deckKept++; continue; } own[k] = NaN; r[k] = inside[k] === 2 ? o.top : o.y; took++; } }
  if (deckKept) console.log(`${id}: ${deckKept * RAIL_STEP} m on its viaduct's own deck between its ends' levels, not another corridor's`);
  if (took) for (let k = 0; k < n; k++) if (Number.isFinite(own[k])) {
    let dn = Infinity, yn = 0; for (let q = Math.max(0, k - 10); q <= Math.min(n - 1, k + 10); q++) if (!Number.isFinite(own[q]) && Math.abs(q - k) < dn) { dn = Math.abs(q - k); yn = r[q]; }
    if (dn <= 10) { const t = dn / 10; r[k] = yn * (1 - t) + own[k] * t; }
  }
  if (took) console.log(`${id}: ${took * RAIL_STEP} m on track another corridor levelled, at its level`);
  // kept to what the line can climb (tools/line/grade.mjs; a surface model's lower envelope already is, by its own rule);
  // the region's lines reconciled after, by node tools/line/grade.mjs --write
  if (source !== 'copernicus') r = capGrade(r, RAIL_STEP, capOf(corridor, r, RAIL_STEP));
  console.log(`${id}: rail level every km: ` + Array.from({ length: Math.ceil(line.length / 1000) + 1 }, (_, i) => r[Math.min(n - 1, i * 1000 / RAIL_STEP)].toFixed(1)).join(' '));
  const xyz = [], every = RAIL_OUT / RAIL_STEP;
  for (let k = 0; k < n; k += every) { if (!wanted(k * RAIL_STEP) && k + every < n) continue; const [x, z] = line.at(k * RAIL_STEP); xyz.push(Math.round(x * 10), Math.round(z * 10), Math.round(r[k] * 100)); }
  if ((n - 1) % every) { const [x, z] = line.at(line.length); xyz.push(Math.round(x * 10), Math.round(z * 10), Math.round(r[n - 1] * 100)); }
  // the next corridor (the other direction, on the track beside) takes this one's level
  { const pts = []; for (let q = 0; q < xyz.length; q += 3) pts.push([xyz[q] / 10, xyz[q + 1] / 10, xyz[q + 2] / 100]); others.push(pts); }
  // the level near a point, quickly: a 50 m grid of the line's segments, each in every cell within 30 m of it
  const C = 50, cells = new Map(), P = line.pts;
  for (let k = 0; k < P.length - 1; k++) {
    const [ax, az] = P[k], [bx, bz] = P[k + 1];
    for (let i = Math.floor((Math.min(ax, bx) - 30) / C); i <= Math.floor((Math.max(ax, bx) + 30) / C); i++) for (let j = Math.floor((Math.min(az, bz) - 30) / C); j <= Math.floor((Math.max(az, bz) + 30) / C); j++) { const key = i * 1e6 + j; const l = cells.get(key); if (l) l.push(k); else cells.set(key, [k]); }
  }
  const level = (x, z) => {
    const l = cells.get(Math.floor(x / C) * 1e6 + Math.floor(z / C)); if (!l) return { d: Infinity, y: 0 };
    let best = Infinity, bs = 0;
    for (const k of l) { const [ax, az] = P[k], ex = P[k + 1][0] - ax, ez = P[k + 1][1] - az, L2 = ex * ex + ez * ez || 1e-9, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / L2)), d = Math.hypot(ax + ex * t - x, az + ez * t - z); if (d < best) { best = d; bs = line.cum[k] + t * Math.sqrt(L2); } }
    const k = Math.max(0, Math.min(n - 1, Math.round(bs / RAIL_STEP)));
    return { d: best, y: r[k], in: inside[k], low };
  };
  return { leg: id, step: RAIL_OUT, xyz, level };
});

// the formation by rule, for a coarse model: within 12 m of a track the rail level less 0.6 m, eased to the model by 30 m;
// none in a tunnel (the hill over it stays), and on a viaduct only cut, never filled (the gorge stays under it)
const formed = coarseModel ? (x, z, y) => {
  if (source === 'mixed' && isEA(...toLatLon(x, z))) return y;
  let best = { d: Infinity, y: 0, in: 0, low: 0 }; for (const l of rail) { const q = l.level(x, z); if (q.d < best.d) best = q; }
  if (best.d > 30 || best.in === 1) return y;
  const f = best.low ? best.y + best.low - 0.02 : best.y - 0.6, t = Math.max(0, Math.min(1, (best.d - 12) / 18)), e = t * t * (3 - 2 * t), g = f + (y - f) * e;
  return best.in === 2 ? Math.min(y, g) : g;
} : (x, z, y) => y;

// ---------------------------------------------------------------------------------------------------------------
// The encoding (decodeGrid in src/render/terrain.ts)
const ALPHA = []; for (let k = 35; k <= 125; k++) if (k !== 92) ALPHA.push(String.fromCharCode(k));
const ESC = ALPHA[89], NONE = '!';
function encodeGrid(v, w, h) {
  let out = '';
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = v[j * w + i];
    if (x === null) { let k = 1; while (k < 90 && i + k < w && v[j * w + i + k] === null) k++; out += NONE + ALPHA[k - 1]; i += k - 1; continue; }
    const L = i > 0 ? v[j * w + i - 1] : null, U = j > 0 ? v[(j - 1) * w + i] : null, UL = i > 0 && j > 0 ? v[(j - 1) * w + i - 1] : null;
    const pred = L !== null && U !== null && UL !== null ? L + U - UL : L !== null ? L : U !== null ? U : 0, r = x - pred;
    if (r >= -44 && r <= 44) out += ALPHA[r + 44]; else { const q = r + 131072; out += ESC + ALPHA[(q >> 12) & 63] + ALPHA[(q >> 6) & 63] + ALPHA[q & 63]; }
  }
  return out;
}
function grid(x0, z0, cell, n, fineOnly = false, form = false) {
  return encodeGrid(gridValues(x0, z0, cell, n, fineOnly, form), n, n);
}
function gridValues(x0, z0, cell, n, fineOnly, form) {
  const v = new Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = x0 + i * cell, z = z0 + j * cell; let h = ground(x, z, cell, fineOnly); if (form && Number.isFinite(h)) h = formed(x, z, h); v[j * n + i] = Number.isFinite(h) ? Math.round(h * 10) : null; }
  for (let pass = 0; pass < 64 && v.includes(null); pass++) for (let k = 0; k < v.length; k++) if (v[k] === null) {
    const i = k % n, j = (k / n) | 0, nb = [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]].filter(([a, b]) => a >= 0 && b >= 0 && a < n && b < n).map(([a, b]) => v[b * n + a]).filter(q => q !== null && q !== undefined);
    if (nb.length) v[k] = Math.round(nb.reduce((s, q) => s + q, 0) / nb.length);
  }
  return v.map(q => q ?? 0);
}
// the base is bundled; the fine tiles are the set's to host (data/tiles/<line>/, git-ignored, uploaded by tools/line/tiles.mjs)
// unless the line's tiles are bundled with the page
const outDir = join(root, 'src/data/regions', lineId, 'terrain'), fineDir = join(root, rec.tiles === 'bundled' ? 'src/data/regions' : 'data/tiles', lineId, 'terrain/fine');
rmSync(fineDir, { recursive: true, force: true }); mkdirSync(fineDir, { recursive: true }); mkdirSync(outDir, { recursive: true });
const tiles = {}, near = {};
for (const [ti, tj] of farTiles) tiles[`${ti},${tj}`] = grid(ti * BT, tj * BT, FAR_CELL, BT / FAR_CELL + 1, farElev);
for (const [bi, bj] of nearBlocks) near[`${bi},${bj}`] = grid(bi * BS, bj * BS, BASE_CELL, BLOCK + 1, coarseElev, true);
let fineBytes = 0;
for (const [i, j] of fineTiles) {
  // a town's every 2 m; between the towns every 4 m, its header the samples a side (decodeFine in src/render/terrain.ts)
  const town = townFine.has(`${i}_${j}`), text = town ? grid(i * FT, j * FT, FINE_CELL, TILE + 1, source !== 'copernicus', true) : `"${RURAL}"` + grid(i * FT, j * FT, FT / (RURAL - 1), RURAL, midElev, true);
  writeFileSync(join(fineDir, `${i}_${j}.txt`), text); fineBytes += text.length;
}
const credit = source === 'bayern' ? 'From the Bayerische Vermessungsverwaltung\'s DGM1 (1 m terrain from laser scanning, CC BY 4.0, "Bayerische Vermessungsverwaltung – www.geodaten.bayern.de"; resampled, and the ground under the track lowered by the page), with Copernicus DEM GLO-30 beyond it.'
  : source === 'mixed' ? 'In England from the Environment Agency LIDAR Composite DTM 1 m (Open Government Licence; contains Environment Agency information © Environment Agency and/or database right) near the line, elsewhere from Copernicus DEM GLO-30 (© DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved), a 30 m surface model: there the rail level its lower envelope along the track and the formation within 12 m of every track at the rail level less 0.6 m, eased back to the model by 30 m, by rule.'
  : source === 'ea' ? 'From the Environment Agency LIDAR Composite DTM 1 m (Open Government Licence). Contains Environment Agency information © Environment Agency and/or database right.'
  : 'From Copernicus DEM GLO-30 (© DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved), a 30 m surface model: the rail level its lower envelope along the track, and the formation within 12 m of every track at the rail level less 0.6 m, eased back to the model by 30 m, by rule.';
const fromM = filled.filter(f => !f.startsWith('no surface')), noSurface = filled.filter(f => f.startsWith('no surface'));
const fillNote = (fromM.length ? ` ${fromM.length} of the EA's chunks (${fromM.join('; ')}) read from Mapterhorn (mapterhorn.com; tools/line/mapterhorn.mjs): in England the same Environment Agency LIDAR Composite DTM 1 m, Open Government Licence.` : '')
  + (noSurface.length ? ` The LIDAR's surface model not read for ${noSurface.length} chunks along the viaducts (${noSurface.map(f => f.slice(11)).join('; ')}): the rail level there runs straight between each viaduct's ends.` : '');
const out = {
  note: `${credit}${fillNote} By tools/line/terrain.mjs for the line ${lineId}, in the region ${regionId}'s frame: heights in decimetres above the datum (Ordnance Datum, or the EGM2008 geoid for Copernicus), in metres from the origin (x east, z south); the rail level in centimetres.`,
  route: lineId, source, cell: BASE_CELL, tile: TILE, farCell: FAR_CELL, block: BLOCK, fineCell: FINE_CELL, fineBand: FINE_BAND,
  fine: fineTiles.map(([i, j]) => `${i}_${j}`), tiles, near, rail: rail.map(({ leg, step, xyz }) => ({ leg, step, xyz })),
};
writeFileSync(join(outDir, 'base.json'), JSON.stringify(out) + '\n');
const baseBytes = statSync(join(outDir, 'base.json')).size;
console.log(`wrote src/data/regions/${lineId}/terrain/base.json (${(baseBytes / 1024).toFixed(0)} KB) and ${fineTiles.length} fine tiles in ${fineDir.slice(root.length + 1)}/ (${(fineBytes / 1024).toFixed(0)} KB)`);
