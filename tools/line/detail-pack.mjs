#!/usr/bin/env node
// A line's detail pack, its buildings from Overture Maps and its trees and walls from its hosted squares (docs/decisions/ADR-2026-12-06-world-on-device.md, stage E;
// docs/DATA.md): each of the line set's world squares gets the buildings Overture has inside it, their footprints and
// their heights (Overture's height, else its floors by rule, else none: the device's rule), and the roof shape where a
// source gives one, so the device can draw the line from the open map plus this pack instead of the hosted squares.
// Overture's buildings archive is read by range for the squares' own tiles only (zoom 14, cut by the pmtiles CLI,
// tools/line/pmtiles.mjs, shared with tools/line/mapterhorn.mjs), each cut deleted once read; nothing raw is kept.
// Each square's walls, fences, hedges and gates, and its surveyed trees within 300 m of a track, come from its hosted
// square (tools/line/pack-canopy.mjs, the canopy stream's): what the open map tiles lack. A building the hosted square
// has too takes its look from it: [roof, wall, top, kind] after its footprint, and its height.
//    node tools/line/detail-pack.mjs --set <line set> [--release 2026-11-18.0] [--out build/detail]
// writes <out>/<set>/<i>_<j>.json, one a square, and prints the buildings, the share with a height, and the bytes
// (gzipped, as a host would serve them) a kilometre of line.
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { register } from 'tsx/esm/api';
import { extract, openArchive } from './pmtiles.mjs';
import { packTreesAndWalls } from './pack-canopy.mjs';

register();
const { readTile } = await import('../../src/render/tier0/mvt.ts');
const { toXZ } = await import('../../src/sim/geo.ts');
const { decodeWorld } = await import('../../src/render/world/tiles.ts');
const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const SET = opt('--set'), RELEASE = opt('--release', '2026-11-18.0'), OUT = join(root, opt('--out', 'build/detail'));
if (!SET) { console.error('usage: node tools/line/detail-pack.mjs --set <line set>'); process.exit(1); }
const URL = `https://tiles.overturemaps.org/${RELEASE}/buildings.pmtiles`;
export const CREDIT = `Buildings: Overture Maps Foundation (release ${RELEASE}), its OpenStreetMap part © OpenStreetMap contributors (ODbL), the rest under CDLA Permissive 2.0`;
const Z = 14, SQ = 1000, FLOOR = 3;   // FLOOR: m a storey, for a building with floors but no height
const ROOF = { flat: 'f', gabled: 'g', hipped: 'h', pyramidal: 'p', skillion: 's', dome: 'd', round: 'r', gambrel: 'm', mansard: 'n', onion: 'o', saltbox: 'b', half_hipped: 'a' };

// the set's frame: its base names the region whose origin it's measured from
const base = JSON.parse(readFileSync(join(root, `src/data/regions/${SET}/terrain/base.json`), 'utf8'));
const frame = /in the region ([\w-]+)'s frame/.exec(base.note ?? '')?.[1];
const net = JSON.parse(readFileSync(join(root, 'src/data/network/network.json'), 'utf8'));
const origin = net.regions?.[frame]?.origin; if (!origin) throw new Error(`${SET}: no frame (${frame}) in the network`);
const manifest = JSON.parse(readFileSync(join(root, `src/data/regions/${SET}/tiles.json`), 'utf8')), squares = manifest.world;
const M = 111319.49, kLon = M * Math.cos(origin.lat * Math.PI / 180);
const latLon = (x, z) => [origin.lat - z / M, origin.lon + x / kLon];
const tx = (lon) => (lon + 180) / 360 * 2 ** Z, ty = (lat) => { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** Z; };
const lonOf = x => x / 2 ** Z * 360 - 180, latOf = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** Z))) * 180 / Math.PI;

// the tiles under the squares
const tiles = new Map();
for (const k of squares) {
  const [i, j] = k.split('_').map(Number), [la0, lo0] = latLon(i * SQ, (j + 1) * SQ), [la1, lo1] = latLon((i + 1) * SQ, j * SQ);
  for (let x = Math.floor(tx(lo0)); x <= Math.floor(tx(lo1)); x++) for (let y = Math.floor(ty(la1)); y <= Math.floor(ty(la0)); y++) tiles.set(`${x}/${y}`, [x, y]);
}
// each square's buildings: a building belongs to the square its footprint's middle is in
const bySquare = new Map(squares.map(k => [k, []])), seen = new Set();
let read = 0, served = 0, all = 0, withHeight = 0, withFloors = 0;
for (const [x, y] of tiles.values()) {
  const e = 1e-7, bbox = [lonOf(x) + e, latOf(y + 1) + e, lonOf(x + 1) - e, latOf(y) - e], out = join(tmpdir(), `overture-${process.pid}-${x}-${y}.pmtiles`);
  await extract(URL, out, bbox, Z, Z);
  const raw = openArchive(out).tile(Z, x, y); rmSync(out, { force: true });
  if (!raw) continue;
  read++; served += raw.length;
  const mvt = raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw;
  for (const layer of readTile(new Uint8Array(mvt), ['building'])) for (const f of layer.features) {
    if (f.type !== 3 || f.tags.is_underground === true || f.tags.is_underground === 'true') continue;
    const id = String(f.tags.id ?? ''); if (id && seen.has(id)) continue;   // (a building across two tiles comes in both)
    const E = layer.extent, ring = f.geom[0]; if (!ring || ring.length < 6) continue;
    const pts = []; for (let q = 0; q + 1 < ring.length; q += 2) { const p = toXZ(latOf(y + ring[q + 1] / E), lonOf(x + ring[q] / E), origin); pts.push(p.x, p.z); }
    let cx = 0, cz = 0; for (let q = 0; q < pts.length; q += 2) { cx += pts[q]; cz += pts[q + 1]; } cx /= pts.length / 2; cz /= pts.length / 2;
    const key = `${Math.floor(cx / SQ)}_${Math.floor(cz / SQ)}`, list = bySquare.get(key); if (!list) continue;
    if (id) seen.add(id);
    all++;
    const h = Number(f.tags.height), floors = Number(f.tags.num_floors);
    const height = h > 0 ? h : floors > 0 ? floors * FLOOR : 0; if (h > 0) withHeight++; else if (floors > 0) withFloors++;
    // the footprint in half metres from its middle, the middle in decimetres from the square's corner
    const [i, j] = key.split('_').map(Number), rel = [];
    for (let q = 0; q < pts.length; q += 2) rel.push(Math.round((pts[q] - cx) * 2), Math.round((pts[q + 1] - cz) * 2));
    list.push([Math.round((cx - i * SQ) * 10), Math.round((cz - j * SQ) * 10), Math.round(height * 10), ROOF[f.tags.roof_shape] ?? '', rel]);
  }
}

// the tracks near the squares (every corridor's), for how near the line a surveyed tree is
const segs = new Map(), CELL = 250, inSet = new Set(squares);
for (const f of readdirSync(join(root, 'src/data/network/corridors'))) {
  const c = JSON.parse(readFileSync(join(root, 'src/data/network/corridors', f), 'utf8'));
  for (const p of Object.values(c.paths ?? {})) {
    const xz = (p.track ?? []).map(([la, lo]) => toXZ(la, lo, origin));
    for (let q = 1; q < xz.length; q++) {
      const a = xz[q - 1], b = xz[q]; if (!inSet.has(`${Math.floor(a.x / SQ)}_${Math.floor(a.z / SQ)}`) && !inSet.has(`${Math.floor(b.x / SQ)}_${Math.floor(b.z / SQ)}`)) continue;
      for (let ci = Math.floor((Math.min(a.x, b.x) - 300) / CELL); ci <= Math.floor((Math.max(a.x, b.x) + 300) / CELL); ci++)
        for (let cj = Math.floor((Math.min(a.z, b.z) - 300) / CELL); cj <= Math.floor((Math.max(a.z, b.z) + 300) / CELL); cj++) { const k = `${ci}_${cj}`; if (!segs.has(k)) segs.set(k, []); segs.get(k).push([a.x, a.z, b.x, b.z]); }
    }
  }
}
const dist = (x, z) => {
  let best = Infinity;
  for (const [ax, az, bx, bz] of segs.get(`${Math.floor(x / CELL)}_${Math.floor(z / CELL)}`) ?? []) {
    const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz, t = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L)) : 0;
    best = Math.min(best, Math.hypot(x - ax - t * dx, z - az - t * dz));
  }
  return best;
};
// each hosted square's walls and trees near the line
const canopy = new Map(), worldUrl = `${manifest.url.replace(/\/$/, '')}/${manifest.worldDir ?? 'world'}`;
let walls = 0, trees = 0, matched = 0;
const MATCH = 3;   // m
for (const k of squares) {
  let text = null;
  for (let t = 0; t < 4 && text === null; t++) text = await fetch(`${worldUrl}/${k}.txt`).then(r => (r.ok ? r.text() : r.status === 404 ? '' : null)).catch(() => null);
  if (!text) continue;
  const sq = decodeWorld(k, text), c = packTreesAndWalls(sq, { dist });
  canopy.set(k, c); walls += c.w.length; trees += c.t.length / 4;
  // the hosted square's look for each of the pack's buildings it has too (the nearest within MATCH m of its middle):
  // the build's height (the LIDAR's where the line has it), fitted roof, wall and roof colours and kind
  const [i, j] = k.split('_').map(Number), grid = new Map();
  for (const p of sq.pieces) { const g = `${Math.floor(p.x / MATCH)}_${Math.floor(p.z / MATCH)}`; if (!grid.has(g)) grid.set(g, []); grid.get(g).push(p); }
  for (const b of bySquare.get(k) ?? []) {
    const x = i * SQ + b[0] / 10, z = j * SQ + b[1] / 10, gi = Math.floor(x / MATCH), gj = Math.floor(z / MATCH);
    // the hosted piece whose rectangle holds the building's middle, else the nearest within MATCH m
    let best = null, bd = MATCH, inside = null;
    for (const p of sq.pieces) { const ux = Math.cos(p.yaw), uz = Math.sin(p.yaw), dx = x - p.x, dz = z - p.z; if (Math.abs(dx * ux + dz * uz) <= p.w / 2 && Math.abs(-dx * uz + dz * ux) <= p.d / 2) { inside = p; break; } }
    if (inside) best = inside;
    else for (let a = gi - 1; a <= gi + 1; a++) for (let c2 = gj - 1; c2 <= gj + 1; c2++) for (const p of grid.get(`${a}_${c2}`) ?? []) { const d = Math.hypot(p.x - x, p.z - z); if (d < bd) { bd = d; best = p; } }
    if (!best) continue;
    matched++; b[2] = Math.round(best.h * 10); b.push([best.roof, best.wall, best.top, best.kind]);
  }
}

mkdirSync(join(OUT, SET), { recursive: true });
let bytes = 0;
for (const [k, list] of bySquare) { const text = JSON.stringify({ v: 1, square: k, src: CREDIT, b: list, ...canopy.get(k) }); writeFileSync(join(OUT, SET, `${k}.json`), text); bytes += gzipSync(text).length; }
// the line's length: its fine band's tiles are within 100 m of the track, so its squares stand for its course
const km = squares.length;   // (a kilometre square a kilometre of line, near enough for a line's corridor)
console.log(JSON.stringify({ set: SET, release: RELEASE, squares: squares.length, tiles: read, servedKB: Math.round(served / 1024), buildings: all, matched, walls, trees, height: withHeight, floorsOnly: withFloors, packKB: Math.round(bytes / 1024), KBperSquare: +(bytes / 1024 / km).toFixed(1) }));
