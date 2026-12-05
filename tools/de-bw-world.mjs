#!/usr/bin/env node
// The real surroundings along a route in Baden-Württemberg, into the same world tiles as England's
// (src/render/buildings.ts decodes both): every building from OpenStreetMap (© OpenStreetMap contributors, ODbL) with
// its walls and roof from the LGL's LoD2 3D building models where one stands on it, the buildings LoD2 has and OSM
// lacks, the trees the LGL's nDOM1 shows (the surface model less the terrain, 1 m), OSM's ground cover and streets, and
// the hedges along field edges. LGL data under the Datenlizenz Deutschland – Namensnennung – 2.0: "Datenquelle: LGL,
// www.lgl-bw.de, dl-de/by-2-0" (tools/de-bw.mjs fetches and reads it). A copy of tools/osm-to-world.mjs with the
// Environment Agency's LIDAR swapped for the LGL's products:
//   - heights: LoD2's measured walls (its roofs' lowest edge over its ground) and roof type for an OSM building whose
//     middle stands in a LoD2 outline (flag 2 here means "from LoD2", not "from the LIDAR"); else OSM's height or
//     levels; else nDOM1 over the footprint (also flag 2); else two storeys (flag 1)
//   - buildings OSM lacks: LoD2's own outlines, wherever no OSM building covers them (flag 8 here means "outline from
//     LoD2", not "from the LIDAR"); England fits these from the LIDAR's smooth raised patches
//   - trees: the nDOM1's raised, rough cells clear of every building; there's no last return to tell a crown from a
//     roof (England's LIDAR has one), so LoD2's and OSM's outlines stand in for it
//   - colours: a South German palette (rendered walls, red tiled roofs; concrete and sheds in the works and the
//     harbour), not surveyed
//
//    node tools/de-bw-world.mjs --corridor 900 [--route heilbronn-approach] [--region heilbronn] [--extend 1200]
//    node tools/de-bw-world.mjs --square 0_-1 [--square ...]
//    node tools/de-bw-world.mjs --all        (writes again every square already in the region's world/)
//
// A square i_j covers x from 1000 i, z from 1000 j in the route's frame; it's written to
// src/data/regions/<region>/world/<i>_<j>.txt in tools/osm-to-world.mjs's encoding (see there).
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { toUTM, fromUTM, tileOf, raster, lod2, ROOF_TYPE, TILE as LTILE, LGL_ATTRIBUTION } from './de-bw.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const args = process.argv.slice(2), fresh = args.includes('--fresh');
const opts = name => args.flatMap((a, i) => a === name ? [args[i + 1]] : []);
const SQ = 1000, OSM_SPLIT = 2;
const OSM = 'https://api.openstreetmap.org/api/0.6/map.json';
const STOREY = 3;
const region = opts('--region')[0] ?? 'heilbronn';
const outDir = join(root, 'src/data/regions', region, 'world'), rawOsm = join(root, 'data/raw', `osm-world-${region}`);
for (const d of [outDir, rawOsm]) mkdirSync(d, { recursive: true });

// ---------------------------------------------------------------------------------------------------------------
// The route, and the map between its frame, WGS84 and UTM 32N
const routeId = opts('--route')[0] ?? 'heilbronn-approach';
const route = JSON.parse(readFileSync(join(root, `data/routes/${routeId}.json`), 'utf8')), O = route.origin;
const kLat = 111320, kLon = 111320 * Math.cos(O.lat * Math.PI / 180);
const toLatLon = (x, z) => [O.lat - z / kLat, O.lon + x / kLon];
const toGame = (lat, lon) => [(lon - O.lon) * kLon, (O.lat - lat) * kLat];
const placeAt = id => { const p = route.places[id]; if (!p) throw new Error(`no place "${id}" in ${routeId}`); return toGame(p.lat, p.lon); };
const railLegs = route.legs.filter(l => l.kind === 'rail');
const gameToUTM = (x, z) => toUTM(...toLatLon(x, z));

// ---------------------------------------------------------------------------------------------------------------
// The area
const squares = new Set();
const addCircle = (x, z, r) => { for (let i = Math.floor((x - r) / SQ); i <= Math.floor((x + r) / SQ); i++) for (let j = Math.floor((z - r) / SQ); j <= Math.floor((z + r) / SQ); j++) {
  const dx = Math.max(i * SQ - x, 0, x - (i + 1) * SQ), dz = Math.max(j * SQ - z, 0, z - (j + 1) * SQ); if (Math.hypot(dx, dz) < r) squares.add(`${i}_${j}`);
} };
{
  const pl = opts('--place'), rs = opts('--radius');
  pl.forEach((id, k) => { const [x, z] = placeAt(id); addCircle(x, z, +(rs[k] ?? rs[0] ?? 600)); });
  const ext = +(opts('--extend')[0] ?? 1200);
  for (const r of opts('--corridor')) for (const leg of railLegs) {
    const pts = leg.track.map(([la, lo]) => toGame(la, lo)), n = pts.length;
    // carried on straight beyond each end
    const dir = (a, b) => { const L = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1; return [(a[0] - b[0]) / L, (a[1] - b[1]) / L]; };
    const d0 = dir(pts[0], pts[Math.min(2, n - 1)]), d1 = dir(pts[n - 1], pts[Math.max(0, n - 3)]);
    const line = [[pts[0][0] + d0[0] * ext, pts[0][1] + d0[1] * ext], ...pts, [pts[n - 1][0] + d1[0] * ext, pts[n - 1][1] + d1[1] * ext]];
    for (let k = 1; k < line.length; k++) { const [ax, az] = line[k - 1], [bx, bz] = line[k], L = Math.hypot(bx - ax, bz - az); for (let t = 0; t <= L; t += 50) addCircle(ax + (bx - ax) * t / L, az + (bz - az) * t / L, +r); }
  }
  for (const q of opts('--square')) squares.add(q);
  if (args.includes('--all')) for (const f of readdirSync(outDir)) if (f.endsWith('.txt')) squares.add(f.replace('.txt', ''));
}
if (!squares.size) { console.error('usage: node tools/de-bw-world.mjs (--corridor <m> [--route <id>] [--extend <m>] | --place <id> [--radius <m>] | --square <i_j> | --all)... [--region <name>] [--fresh]'); process.exit(1); }
console.log(`squares: ${[...squares].sort().join(' ')}`);

// ---------------------------------------------------------------------------------------------------------------
// Fetching
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function get(url, kind) {
  for (let tries = 0; ; tries++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'twin-towns-express world tool' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return kind === 'json' ? await res.json() : await res.text();
    } catch (err) {
      if (tries >= 4) throw err;
      console.log(`  retrying: ${err.message}`); await sleep(2000 * 2 ** tries);
    }
  }
}
/** OSM's elements in a square, from its quarters' boxes (cached). */
async function osmSquare(key) {
  const [i, j] = key.split('_').map(Number), out = [], q = SQ / OSM_SPLIT;
  for (let a = 0; a < OSM_SPLIT; a++) for (let b = 0; b < OSM_SPLIT; b++) {
    const file = join(rawOsm, `${key}_${a}${b}.json`);
    if (fresh || !existsSync(file)) {
      const x0 = i * SQ + a * q, z0 = j * SQ + b * q, [n, w] = toLatLon(x0, z0), [s, e] = toLatLon(x0 + q, z0 + q);
      const data = await get(`${OSM}?bbox=${w.toFixed(6)},${s.toFixed(6)},${e.toFixed(6)},${n.toFixed(6)}`, 'json');
      writeFileSync(file, JSON.stringify(data.elements)); process.stdout.write('o'); await sleep(1000);
    }
    out.push(...JSON.parse(readFileSync(file, 'utf8')));
  }
  return out;
}
/** The LGL's tiles in: DGM1 and nDOM1 every 1 m, and LoD2's buildings, by tile "e_n". */
const dgm = new Map(), ndom = new Map(), lodTiles = new Map();
/** The tiles a box of the frame (padded 100 m) touches. */
function tilesFor(x0, z0, x1, z1) {
  let e0 = Infinity, e1 = -Infinity, n0 = Infinity, n1 = -Infinity;
  for (const [x, z] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) { const [E, N] = gameToUTM(x, z); e0 = Math.min(e0, E); e1 = Math.max(e1, E); n0 = Math.min(n0, N); n1 = Math.max(n1, N); }
  const [a0, b0] = tileOf(e0, n0), [a1, b1] = tileOf(e1, n1), out = [];
  for (let a = a0; a <= a1; a += 2) for (let b = b0; b <= b1; b += 2) out.push([a, b]);
  return out;
}
async function loadRasters(key) {
  const [i, j] = key.split('_').map(Number);
  for (const [a, b] of tilesFor(i * SQ - 100, j * SQ - 100, (i + 1) * SQ + 100, (j + 1) * SQ + 100)) {
    const k = `${a}_${b}`;
    if (!dgm.has(k)) dgm.set(k, await raster('dgm1', a, b));
    if (!ndom.has(k)) ndom.set(k, await raster('ndom1', a, b));
    if (!lodTiles.has(k)) lodTiles.set(k, await lod2(a, b));
  }
}
/** The terrain ('dtm'), the surface ('dsm': the terrain plus the nDOM) or what stands on the ground ('ndom') at a game
 *  point (nearest sample): NaN where there's none. */
function lidar(kind, x, z) {
  const [E, N] = gameToUTM(x, z), [a, b] = tileOf(E, N), k = `${a}_${b}`;
  const at = m => { const v = m.get(k); if (!v) return NaN; const i = Math.min(LTILE - 1, Math.floor(E - a * 1000)), jj = Math.min(LTILE - 1, Math.floor(b * 1000 + LTILE - N)); return v[jj * LTILE + i]; };
  if (kind === 'ndom') return at(ndom);
  const t = at(dgm); return kind === 'dtm' ? t : t + at(ndom);
}

// ---------------------------------------------------------------------------------------------------------------
// Geometry
const area = pts => { let s = 0; for (let k = 0; k < pts.length; k++) { const [ax, az] = pts[k], [bx, bz] = pts[(k + 1) % pts.length]; s += ax * bz - bx * az; } return s / 2; };
function hull(pts) {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]), cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of p.reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
/** The smallest rectangle round the points, its long side along yaw (0..PI): {x, z, w (long), d, yaw}. */
function minRect(pts, fixedYaw) {
  const h = hull(pts); let best = null;
  const yaws = fixedYaw !== undefined ? [fixedYaw] : h.map((a, k) => { const b = h[(k + 1) % h.length]; return Math.atan2(b[1] - a[1], b[0] - a[0]); });
  for (const t of yaws) {
    const ux = Math.cos(t), uz = Math.sin(t); let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const [x, z] of h) { const a = x * ux + z * uz, b = -x * uz + z * ux; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); }
    const ar = (a1 - a0) * (b1 - b0);
    if (!best || ar < best.area) {
      const am = (a0 + a1) / 2, bm = (b0 + b1) / 2;
      best = { area: ar, x: am * ux - bm * uz, z: am * uz + bm * ux, w: a1 - a0, d: b1 - b0, yaw: t };
    }
  }
  if (best.d > best.w) { const w = best.w; best.w = best.d; best.d = w; best.yaw += Math.PI / 2; }
  best.yaw = ((best.yaw % Math.PI) + Math.PI) % Math.PI;
  return best;
}
const inside = (x, z, pts) => { let k = false; for (let a = 0, b = pts.length - 1; a < pts.length; b = a++) { const [ax, az] = pts[a], [bx, bz] = pts[b]; if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) k = !k; } return k; };
/** Douglas-Peucker on a closed ring, to tol metres. */
function simplify(pts, tol) {
  if (pts.length <= 4) return pts;
  const dp = (a, b, list) => {
    let m = -1, at = -1; const [ax, az] = list[a], [bx, bz] = list[b], L = Math.hypot(bx - ax, bz - az) || 1e-9;
    for (let k = a + 1; k < b; k++) { const [x, z] = list[k], d = Math.abs((bx - ax) * (az - z) - (ax - x) * (bz - az)) / L; if (d > m) { m = d; at = k; } }
    return m > tol ? [...dp(a, at, list).slice(0, -1), ...dp(at, b, list)] : [list[a], list[b]];
  };
  // split at the point furthest from the first
  let far = 0; for (let k = 1; k < pts.length; k++) if (Math.hypot(pts[k][0] - pts[0][0], pts[k][1] - pts[0][1]) > Math.hypot(pts[far][0] - pts[0][0], pts[far][1] - pts[0][1])) far = k;
  const ring = [...pts, pts[0]];
  return [...dp(0, far, ring).slice(0, -1), ...dp(far, ring.length - 1, ring).slice(0, -1)];
}

// ---------------------------------------------------------------------------------------------------------------
// Buildings
const HOUSE = new Set(['house', 'terrace', 'semidetached_house', 'detached', 'bungalow', 'residential', 'cottage', 'farm']);
const SKIP = new Set(['no', 'construction', 'proposed', 'demolished', 'ruins', 'collapsed', 'roof', 'carport', 'canopy']);
const ROOF = { flat: 'f', gabled: 'p', 'half-hipped': 'h', hipped: 'h', pyramidal: 'h', mansard: 'h', gambrel: 'p', saltbox: 'p', skillion: 'f', dome: 'f', round: 'f', onion: 'h', cone: 'h' };
const hash = (n, k) => { const s = Math.sin(n * 12.9898 + k * 78.233) * 43758.5453; return s - Math.floor(s); };

/** Every building in a square's elements whose middle is in the square: { id, ring (game metres), nodes (ids), tags }. */
function buildings(key, els) {
  const [i, j] = key.split('_').map(Number), nodes = new Map(), ways = new Map(), out = [], used = new Set();
  for (const e of els) { if (e.type === 'node') nodes.set(e.id, e); else if (e.type === 'way') ways.set(e.id, e); }
  const ring = ids => { const pts = []; for (const id of ids) { const n = nodes.get(id); if (!n) return null; pts.push(toGame(n.lat, n.lon)); } if (pts.length > 2 && ids[0] === ids[ids.length - 1]) pts.pop(); return pts.length >= 3 ? pts : null; };
  const add = (id, ids, tags) => {
    if (used.has(id)) return; used.add(id);
    if (SKIP.has(tags.building) || tags.location === 'underground' || +(tags.layer ?? 0) < 0 || (tags['building:part'] && tags['building:part'] !== 'no')) return;
    const pts = ring(ids); if (!pts) return;
    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cz = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    if (Math.floor(cx / SQ) !== i || Math.floor(cz / SQ) !== j) return;
    if (area(pts) < 0) pts.reverse();
    if (Math.abs(area(pts)) < 6) return;   // a shed in a garden: too small to show
    out.push({ id, ring: pts, nodes: ids.slice(0, ids[0] === ids[ids.length - 1] ? -1 : undefined), tags });
  };
  for (const e of els) {
    if (e.type === 'way' && e.tags?.building) add(e.id, e.nodes, e.tags);
    if (e.type === 'relation' && e.tags?.building && e.tags.type === 'multipolygon')
      for (const m of e.members) if (m.type === 'way' && m.role === 'outer' && ways.has(m.ref)) add(m.ref, ways.get(m.ref).nodes, { ...ways.get(m.ref).tags, ...e.tags });
  }
  // a tower mapped as parts (building:part with a height) stands as tall as its tallest part inside its outline, where
  // that's taller than the building's own height or levels say (the CIS Tower: 25 levels, its service tower 118 m)
  for (const e of els) {
    const t = e.tags; if (e.type !== 'way' || !t?.['building:part'] || t['building:part'] === 'no') continue;
    const h = parseFloat(t.height), pts = ring(e.nodes); if (!Number.isFinite(h) || !pts) continue;
    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cz = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    for (const b of out) if (inside(cx, cz, b.ring)) b.partHeight = Math.max(b.partHeight ?? 0, h);
  }
  return out;
}

/** The DSM less the DTM inside a ring, sorted (metres standing above the ground). */
function standing(ring) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  const step = Math.max(1, Math.sqrt((x1 - x0) * (z1 - z0) / 400)), v = [];
  for (let x = x0 + step / 2; x < x1; x += step) for (let z = z0 + step / 2; z < z1; z += step) {
    if (!inside(x, z, ring)) continue;
    const h = lidar('dsm', x, z) - lidar('dtm', x, z); if (Number.isFinite(h)) v.push(h);
  }
  return v.sort((a, b) => a - b);
}
const pct = (v, p) => v.length ? v[Math.min(v.length - 1, Math.floor(p * v.length))] : NaN;

/** A building's shape, walls, roof and colours. */
function describe(b, palette) {
  const t = b.tags, rect = minRect(b.ring), ar = area(b.ring), fill = ar / (rect.w * rect.d), type = t.building;
  const house = HOUSE.has(type) || (type === 'yes' && ar < 160);
  let flags = 0, h, roof;
  const lv = parseFloat(t['building:levels']), st = standing(b.ring);
  let ht = parseFloat(t.height); if (b.partHeight && !(ht >= b.partHeight) && !(lv * STOREY >= b.partHeight)) ht = b.partHeight;
  const flatTop = st.length > 6 && pct(st, 0.85) - pct(st, 0.25) < 1.0;
  // roof first: the walls stand under it
  const lodRoof = b.lod?.roof && ROOF[b.lod.roof === 'mixed' || b.lod.roof === 'other' || b.lod.roof === 'sawtooth' ? 'flat' : b.lod.roof];
  if (lodRoof) roof = lodRoof;
  else if (ROOF[t['roof:shape']]) roof = ROOF[t['roof:shape']];
  else {
    flags |= 4;
    const levels = Number.isFinite(lv) ? lv : Number.isFinite(ht) ? ht / STOREY : st.length ? pct(st, 0.8) / STOREY : 2;
    if (house) roof = levels > 4 || rect.d > 30 ? 'f' : 'p';
    else roof = flatTop || rect.d > 22 || levels > 4 ? 'f' : rect.d > 14 ? 'h' : 'p';
  }
  const rise = roof === 'f' ? 0 : Math.min(5, rect.d * 0.35);
  if (b.lod && Number.isFinite(b.lod.walls) && b.lod.walls > 0.5) {
    // LoD2's walls: its roof's lowest edge over its ground; a flat roof's walls are its whole height
    h = Math.max(2.5, Math.min(250, roof === 'f' ? (Number.isFinite(b.lod.top) ? Math.max(b.lod.walls, b.lod.top) : b.lod.walls) : b.lod.walls)); flags |= 2;
  } else if (b.lod && Number.isFinite(b.lod.top) && b.lod.top > 0.5) { h = Math.max(2.5, b.lod.top - rise); flags |= 2; }
  else if (Number.isFinite(ht)) h = Math.max(2.5, ht - rise);
  else if (Number.isFinite(lv)) h = Math.max(2.5, lv * STOREY);
  else if (st.length >= 4) {
    // the roof's top from the LIDAR: the walls are the top less the roof's rise (a pitched roof's average is half of it)
    const top = roof === 'f' ? pct(st, 0.6) : pct(st, 0.75) + rise * 0.25;
    h = Math.max(2.5, Math.min(120, top - rise)); flags |= 2;
  } else { h = 2 * STOREY; flags |= 1; }
  if (roof !== 'f' && rect.d > 30) roof = 'f';
  const kind = kindOf(t, h, house, ar);
  const { wall, top } = palette(b, house, roof, h, rect);
  return { id: b.id, ring: b.ring, nodes: b.nodes, rect, fill, h, roof, wall, top, flags, house, kind, lift: 0, rise: 0, tags: t, part: false };
}

/** South Germany's palette: rendered walls in white, cream and pale tints over most houses and flats, some sandstone
 * and buff, concrete and sheds in the works and the harbour; red and brown tiled roofs, a few slate-grey, felt on the
 * flat ones. (Not surveyed: the walls' and roofs' colours aren't in LoD2 or OSM here.) Colours as tools/osm-to-world.mjs's
 * letters. */
function swabian(b, house, roof, h, rect) {
  const t = b.tags, r = hash(b.id, 1), type = t.building;
  const mat = t['building:material'] ?? '', col = t['building:colour'] ?? '';
  let wall = mat === 'stone' || mat === 'sandstone' ? 's' : mat === 'concrete' ? 'c' : mat === 'glass' ? 'g' : mat === 'brick' ? 'b' : /red|brown/.test(col) ? 'b' : null;
  if (!wall) {
    if (['industrial', 'warehouse', 'hangar', 'storage_tank', 'manufacture'].includes(type) || (!house && rect.d > 25 && h < 14)) wall = r < 0.6 ? 'm' : r < 0.85 ? 'c' : 'r';
    else if (['church', 'chapel', 'cathedral'].includes(type) || t.amenity === 'place_of_worship') wall = 's';
    else if (['office', 'commercial', 'hospital', 'university', 'college', 'apartments'].includes(type) && h > 14) wall = r < 0.45 ? 'r' : r < 0.75 ? 'c' : r < 0.9 ? 'u' : 'g';
    else wall = r < 0.72 ? 'r' : r < 0.84 ? 'u' : r < 0.93 ? 's' : 'b';
  }
  const top = roof === 'f' ? (wall === 'm' ? 'm' : 'f') : hash(b.id, 2) < 0.85 ? 't' : 'l';
  return { wall, top };
}
const paletteFor = () => swabian;

const CELL = 0.5;
/** A building's kind, for how it's drawn (src/render/world/): t a terrace, s a pair of semis, h a detached house, a flats,
 * m a mill or warehouse of several storeys, i a shed (industry, a warehouse of one), r a shop, c offices and commerce, o a
 * tower (35 m or more), w a church or chapel, x a station, p a public building (a school, a hospital, a college), g a
 * garage or shed, y anything else. Houses get theirs once they're joined into rows (rowKinds). */
const MILLISH = /\b(mill|works|warehouse|foundry|brewery)\b/i;
function kindOf(t, h, house, ar) {
  const type = t.building, tall = h >= 32;
  if (house) return type === 'terrace' ? 't' : type === 'semidetached_house' ? 's' : 'h';
  if (['church', 'chapel', 'cathedral', 'mosque', 'synagogue', 'temple', 'religious'].includes(type) || t.amenity === 'place_of_worship') return 'w';
  if (['train_station', 'transportation'].includes(type) || t.railway === 'station') return 'x';
  if (['garage', 'garages', 'shed', 'container', 'carport', 'hut', 'kiosk', 'greenhouse', 'conservatory'].includes(type)) return 'g';
  if (['industrial', 'warehouse', 'manufacture', 'mill', 'factory', 'storage'].includes(type) || MILLISH.test(t.name ?? '') || t.historic === 'mill' || t.man_made === 'works')
    return h >= 9 && t['building:material'] !== 'metal' ? 'm' : 'i';
  if (tall) return 'o';
  if (['retail', 'supermarket', 'shop', 'kiosk'].includes(type)) return 'r';
  if (['apartments', 'residential', 'dormitory', 'hotel', 'flats'].includes(type)) return 'a';
  if (['office', 'commercial', 'bank'].includes(type)) return 'c';
  if (['school', 'hospital', 'university', 'college', 'civic', 'public', 'kindergarten', 'fire_station', 'police', 'library', 'government', 'townhall', 'museum'].includes(type) || t.amenity === 'school') return 'p';
  if (h < 9 && ar > 900) return 'i';
  return 'y';
}


function splitHouse(d) {
  const r = d.rect, ux = Math.cos(r.yaw), uz = Math.sin(r.yaw);
  const W = Math.max(1, Math.round(r.w / CELL)), D = Math.max(1, Math.round(r.d / CELL)), grid = new Uint8Array(W * D);
  let filled = 0;
  for (let b = 0; b < D; b++) for (let a = 0; a < W; a++) {
    const s = -r.w / 2 + (a + 0.5) * CELL, q = -r.d / 2 + (b + 0.5) * CELL;
    if (inside(r.x + ux * s - uz * q, r.z + uz * s + ux * q, d.ring)) { grid[b * W + a] = 1; filled++; }
  }
  const out = [];
  for (let n = 0; n < 3 && filled > 0; n++) {
    // the largest rectangle of filled cells (each row's histogram of heights, and a stack)
    const hist = new Int32Array(W); let best = null;
    for (let b = 0; b < D; b++) {
      for (let a = 0; a < W; a++) hist[a] = grid[b * W + a] === 1 ? hist[a] + 1 : 0;
      const st = [];
      for (let a = 0; a <= W; a++) {
        const hh = a < W ? hist[a] : 0; let start = a;
        while (st.length && st[st.length - 1][1] >= hh) { const [s0, h0] = st.pop(); const ar = h0 * (a - s0); if (!best || ar > best.ar) best = { ar, a0: s0, a1: a, b0: b - h0 + 1, b1: b + 1 }; start = s0; }
        st.push([start, hh]);
      }
    }
    if (!best || best.ar * CELL * CELL < (n ? 7 : 20) || Math.min(best.a1 - best.a0, best.b1 - best.b0) * CELL < 2.2) break;
    for (let b = best.b0; b < best.b1; b++) for (let a = best.a0; a < best.a1; a++) if (grid[b * W + a] === 1) { grid[b * W + a] = 2; filled--; }
    const sm = -r.w / 2 + (best.a0 + best.a1) / 2 * CELL, qm = -r.d / 2 + (best.b0 + best.b1) / 2 * CELL;
    let w = (best.a1 - best.a0) * CELL, dd = (best.b1 - best.b0) * CELL, yaw = r.yaw;
    if (dd > w) { [w, dd] = [dd, w]; yaw = (yaw + Math.PI / 2) % Math.PI; }
    const rect = { x: r.x + ux * sm - uz * qm, z: r.z + uz * sm + ux * qm, w, d: dd, yaw };
    const cu = Math.cos(yaw), cz = Math.sin(yaw), A = w / 2, B = dd / 2;
    const ring = [[rect.x - cu * A + cz * B, rect.z - cz * A - cu * B], [rect.x + cu * A + cz * B, rect.z + cz * A - cu * B], [rect.x + cu * A - cz * B, rect.z + cz * A + cu * B], [rect.x - cu * A - cz * B, rect.z - cz * A + cu * B]];
    if (area(ring) < 0) ring.reverse();
    out.push({ ...d, rect, ring, fill: 1, nodes: n ? [] : d.nodes, wing: n > 0, h: n ? Math.max(2.5, d.h - 0.4) : d.h, roof: d.roof === 'f' ? 'f' : n ? 'p' : d.roof });
  }
  return out.length ? out : [d];
}


/** Houses' kinds once they're in rows: three or more joined a terrace (a pitched roof along the row, unless OSM says
 * otherwise), two a pair of semis (hipped, unless OSM says otherwise), one as tagged. And which long side is the front,
 * where a street runs along one side and not the other (flags 16: the side towards +across, (-sin yaw, cos yaw); 32:
 * the other), for the doors and bay windows. */
function rowKinds(pieces, streets) {
  const segs = []; for (const s of streets) for (let k = 1; k < s.pts.length; k++) segs.push([...s.pts[k - 1], ...s.pts[k]]);
  const dist = (x, z) => { let m = Infinity; for (const [ax, az, bx, bz] of segs) {
    if (Math.max(ax, bx) < x - 60 || Math.min(ax, bx) > x + 60 || Math.max(az, bz) < z - 60 || Math.min(az, bz) > z + 60) continue;
    const ex = bx - ax, ez = bz - az, L2 = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / L2));
    m = Math.min(m, Math.hypot(ax + ex * t - x, az + ez * t - z));
  } return m; };
  for (const p of pieces) {
    if (!p.house || p.wing) continue;
    const n = p.joined ?? 1;
    if (n >= 3) p.kind = 't'; else if (n === 2 && p.kind !== 't') p.kind = 's';
    if (p.flags & 4 && p.roof !== 'f') { p.roof = p.kind === 's' ? 'h' : p.kind === 't' ? 'p' : p.roof; p.top = hash(p.id, 2) < 0.85 ? 't' : 'l'; }
    if (p.fill < 0.8) continue;
    const r = p.rect, nx = -Math.sin(r.yaw), nz = Math.cos(r.yaw), a = dist(r.x + nx * r.d / 2, r.z + nz * r.d / 2), b = dist(r.x - nx * r.d / 2, r.z - nz * r.d / 2);
    if (Math.min(a, b) < 35 && Math.abs(a - b) > 1.5) p.flags |= a < b ? 16 : 32;
  }
}


/** Join terraces: rectangles sharing a wall, alike, into rows that stay nearly rectangles. */
function join_(list) {
  const parent = list.map((_, k) => k), find = k => parent[k] === k ? k : (parent[k] = find(parent[k]));
  const byNode = new Map();
  list.forEach((b, k) => { for (const n of b.nodes) { if (!byNode.has(n)) byNode.set(n, []); byNode.get(n).push(k); } });
  const shared = new Map();
  for (const ks of byNode.values()) for (let a = 0; a < ks.length; a++) for (let b = a + 1; b < ks.length; b++) { const key = ks[a] < ks[b] ? `${ks[a]},${ks[b]}` : `${ks[b]},${ks[a]}`; shared.set(key, (shared.get(key) ?? 0) + 1); }
  const angle = (a, b) => { const d = Math.abs(((a - b) % (Math.PI / 2) + Math.PI / 2) % (Math.PI / 2)); return Math.min(d, Math.PI / 2 - d); };
  for (const [key, n] of shared) {
    if (n < 2) continue;
    const [a, b] = key.split(',').map(Number), A = list[a], B = list[b];
    if (A.fill < 0.8 || B.fill < 0.8 || A.roof !== B.roof || Math.abs(A.h - B.h) > 1.6 || angle(A.rect.yaw, B.rect.yaw) > 0.2) continue;
    parent[find(a)] = find(b);
  }
  const groups = new Map(); list.forEach((_, k) => { const r = find(k); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(k); });
  const out = [];
  for (const ks of groups.values()) {
    if (ks.length === 1) { out.push(list[ks[0]]); continue; }
    // along the row's own direction, each house in turn while the row stays nearly a rectangle
    const all = ks.flatMap(k => list[k].ring), R = minRect(all), ux = Math.cos(R.yaw), uz = Math.sin(R.yaw);
    const order = ks.map(k => [k, list[k].rect.x * ux + list[k].rect.z * uz]).sort((p, q) => p[1] - q[1]).map(p => p[0]);
    let run = [];
    const flush = () => {
      if (!run.length) return;
      if (run.length === 1) { out.push(list[run[0]]); run = []; return; }
      const pts = run.flatMap(k => list[k].ring), r = minRect(pts), m = list[run[0]];
      const hs = run.map(k => list[k].h).sort((a, b) => a - b);
      out.push({ ...m, ring: hull(pts), rect: r, fill: 1, h: hs[hs.length >> 1], flags: run.reduce((f, k) => f | list[k].flags, 0), joined: run.length });
      run = [];
    };
    for (const k of order) {
      const next = [...run, k], pts = next.flatMap(q => list[q].ring), r = minRect(pts), ar = next.reduce((s, q) => s + area(list[q].ring), 0);
      if (run.length && ar / (r.w * r.d) < 0.86) { flush(); run = [k]; } else run = next;
    }
    flush();
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// LoD2: each OSM building takes the walls and roof of the LoD2 building its middle stands in; LoD2's buildings that no
// OSM building covers come in with their own outlines (flag 8). Also builds the rasters the trees and hedges read:
// h (what stands on the ground, from the nDOM1), roof (inside any building), taken (round OSM's and LoD2's buildings,
// and its bridges and railways), rough, and pierce (no last return here: a rough top stands in for the laser going on
// through a crown).
const bbox = ring => { let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (const [x, z] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } return [x0, z0, x1, z1]; };
function lod2Buildings(key, raw, els) {
  const [i, j] = key.split('_').map(Number), N = SQ, X = i * SQ, Z = j * SQ;
  // LoD2's buildings near the square, in the frame: each part's outline, walls and roof
  const lods = [];
  for (const [a, b] of tilesFor(X - 60, Z - 60, X + SQ + 60, Z + SQ + 60)) for (const B of lodTiles.get(`${a}_${b}`) ?? []) {
    // LoD2 also models some ATKIS structures as buildings: bridges (53001), locks (52003) and canopies (51009, the
    // stations' are the line's to draw) are left out; towers, silos and chimneys (51001, 51002) stay
    if (/^(53001|52003|51009)/.test(B.fn ?? '')) continue;
    const parts = B.pieces.map(p => {
      const ring = p.rings.map(r => r.map(([E, Nn]) => toGame(...fromUTM(E, Nn))));
      const walls = Number.isFinite(p.eaves) && Number.isFinite(p.ground) ? p.eaves - p.ground : NaN, top = Number.isFinite(p.ridge) && Number.isFinite(p.ground) ? p.ridge - p.ground : p.height;
      return { ring, walls, top: Number.isFinite(p.height) ? p.height : top, roof: ROOF_TYPE[p.roof] ?? null, box: bbox(ring.flat()) };
    }).filter(p => p.ring.length);
    if (!parts.length) continue;
    const box = bbox(parts.flatMap(p => p.ring.flat()));
    if (box[2] < X - 50 || box[0] > X + SQ + 50 || box[3] < Z - 50 || box[1] > Z + SQ + 50) continue;
    lods.push({ id: B.id, parts, box });
  }
  // the LoD2 part an OSM building's middle (or most of its footprint's sample points) stands in
  const partAt = (x, z) => { for (const L of lods) { if (x < L.box[0] || x > L.box[2] || z < L.box[1] || z > L.box[3]) continue; for (const p of L.parts) { if (x < p.box[0] || x > p.box[2] || z < p.box[1] || z > p.box[3]) continue; if (p.ring.some(r => inside(x, z, r))) return { L, p }; } } return null; };
  const matched = new Set();
  for (const b of raw) {
    const [x0, z0, x1, z1] = bbox(b.ring), votes = new Map();
    const step = Math.max(1, Math.sqrt((x1 - x0) * (z1 - z0) / 60));
    for (let x = x0 + step / 2; x < x1; x += step) for (let z = z0 + step / 2; z < z1; z += step) {
      if (!inside(x, z, b.ring)) continue; const hit = partAt(x, z); if (!hit) continue;
      const v = votes.get(hit.p) ?? { n: 0, L: hit.L }; v.n++; votes.set(hit.p, v);
    }
    const cx = b.ring.reduce((s, q) => s + q[0], 0) / b.ring.length, cz = b.ring.reduce((s, q) => s + q[1], 0) / b.ring.length;
    let best = null; for (const [p, v] of votes) if (!best || v.n > best.n) best = { p, n: v.n, L: v.L };
    if (!best) { const hit = partAt(cx, cz); if (hit) best = { p: hit.p, L: hit.L }; }
    if (!best) continue;
    // a building drawn in OSM as one outline over several LoD2 parts stands as tall as its tallest part's walls
    const parts = [...votes.keys()]; const tallest = parts.reduce((m, p) => (p.walls > (m?.walls ?? -1) ? p : m), best.p);
    b.lod = { walls: tallest.walls, top: tallest.top, roof: best.p.roof, id: best.L.id };
    for (const v of votes.values()) matched.add(v.L.id); matched.add(best.L.id);
  }
  // LoD2's buildings with no OSM building on them: their parts as outlines, middles in the square
  const out = [];
  for (const L of lods) {
    if (matched.has(L.id)) continue;
    for (const p of L.parts) for (const ring of p.ring) {
      if (ring.length < 3) continue;
      const cx = ring.reduce((s, q) => s + q[0], 0) / ring.length, cz = ring.reduce((s, q) => s + q[1], 0) / ring.length;
      if (Math.floor(cx / SQ) !== i || Math.floor(cz / SQ) !== j) continue;
      // not where an OSM building already stands over a good part of it (OSM drew it as one with a neighbour)
      { const [x0, z0, x1, z1] = bbox(ring), st = Math.max(0.8, Math.sqrt((x1 - x0) * (z1 - z0) / 40)); let n = 0, hit = 0;
        for (let x = x0 + st / 2; x < x1; x += st) for (let z = z0 + st / 2; z < z1; z += st) { if (!inside(x, z, ring)) continue; n++; if (raw.some(b => inside(x, z, b.ring))) hit++; }
        if (n && hit / n > 0.25) continue; }
      const r = ring.slice(); if (r.length > 3 && Math.hypot(r[0][0] - r[r.length - 1][0], r[0][1] - r[r.length - 1][1]) < 0.01) r.pop();
      if (area(r) < 0) r.reverse(); if (Math.abs(area(r)) < 6) continue;
      out.push({ id: 9e9 + i * 1e7 + j * 1e5 + out.length, ring: r, nodes: [], tags: { building: Math.abs(area(r)) < 160 ? 'house' : 'yes' }, lidar: true, lod: { walls: p.walls, top: p.top, roof: p.roof, id: L.id } });
    }
  }
  // the rasters
  const h = new Float32Array(N * N), rough = new Float32Array(N * N), roof = new Uint8Array(N * N), taken = new Uint8Array(N * N), pierce = new Float32Array(N * N);
  for (let b = 0; b < N; b++) for (let a = 0; a < N; a++) { const v = lidar('ndom', X + a + 0.5, Z + b + 0.5); h[b * N + a] = Number.isFinite(v) ? v : 0; }
  const mark = (x, z, r, arr) => { for (let b = Math.max(0, Math.floor(z - Z - r)); b <= Math.min(N - 1, Math.floor(z - Z + r)); b++) for (let a = Math.max(0, Math.floor(x - X - r)); a <= Math.min(N - 1, Math.floor(x - X + r)); a++) arr[b * N + a] = 1; };
  const fill = (ring, pad) => {
    const [x0, z0, x1, z1] = bbox(ring);
    if (x1 < X - 5 || x0 > X + SQ + 5 || z1 < Z - 5 || z0 > Z + SQ + 5) return;
    for (let z = Math.max(Z, Math.floor(z0)) + 0.5; z < Math.min(Z + SQ, z1 + 1); z += 1) for (let x = Math.max(X, Math.floor(x0)) + 0.5; x < Math.min(X + SQ, x1 + 1); x += 1) if (inside(x, z, ring)) { roof[Math.floor(z - Z) * N + Math.floor(x - X)] = 1; mark(x, z, pad, taken); }
    for (let k = 0; k < ring.length; k++) { const [ax, az] = ring[k], [bx, bz] = ring[(k + 1) % ring.length], L = Math.hypot(bx - ax, bz - az) || 1; for (let t = 0; t <= L; t += 1) mark(ax + (bx - ax) * t / L, az + (bz - az) * t / L, 2, taken); }
  };
  for (const b of raw) fill(b.ring, 1);
  for (const L of lods) for (const p of L.parts) for (const ring of p.ring) fill(ring, 1);
  const nodes = new Map(); for (const e of els) if (e.type === 'node') nodes.set(e.id, e);
  for (const e of els) {
    const t = e.tags; if (e.type !== 'way' || !t) continue;
    if (!(t.bridge || +(t.layer ?? 0) > 0 || t.railway || t.man_made === 'bridge' || t.power === 'line')) continue;
    const pts = e.nodes.map(id => nodes.get(id)).filter(Boolean).map(n => toGame(n.lat, n.lon));
    for (let k = 1; k < pts.length; k++) { const [ax, az] = pts[k - 1], [bx, bz] = pts[k], L = Math.hypot(bx - ax, bz - az) || 1; for (let q = 0; q <= L; q += 2) mark(ax + (bx - ax) * q / L, az + (bz - az) * q / L, 6, taken); }
  }
  for (let b = 1; b < N - 1; b++) for (let a = 1; a < N - 1; a++) {
    const k = b * N + a, c = h[k], up = v => v >= 2.5;
    rough[k] = (up(h[k - 1]) && up(h[k + 1]) ? Math.abs(h[k - 1] + h[k + 1] - 2 * c) : 0) + (up(h[k - N]) && up(h[k + N]) ? Math.abs(h[k - N] + h[k + N] - 2 * c) : 0);
  }
  // a crown's top is rough over a few metres; a lorry's or a crane's flat (the nDOM is matched from photographs, so it
  // has the vehicles parked that day)
  for (let b = 1; b < N - 1; b++) for (let a = 1; a < N - 1; a++) { const k = b * N + a; let s = 0; for (let db = -1; db <= 1; db++) for (let da = -1; da <= 1; da++) s += rough[k + db * N + da]; pierce[k] = s / 9 >= 0.35 ? 9 : 0; }
  out.rasters = { h, pierce, rough, roof, taken, X, Z };
  out.lodCount = lods.length; out.matched = matched.size;
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Trees, from the same rasters: standing 3 m or more where the laser went on through (or the top is rough), clear of
// every building; one tree at each crown's top (the highest point within a radius that grows with height), its spread
// how far the crown reaches round it. Crowns that overlap most of the way join into one clump (a wood, a garden row),
// so the map draws what it can afford: each clump at the tallest top, as wide as their crowns together.
function lidarTrees(key, R, extra) {
  const { h, pierce, rough, roof, taken, X, Z } = R, N = SQ;
  const veg = new Uint8Array(N * N);
  const block = new Uint8Array(N * N);
  for (const b of extra) { const r = minRect(b.ring); for (let dz = -r.d / 2 - 1; dz <= r.d / 2 + 1; dz += 1) for (let dw = -r.w / 2 - 1; dw <= r.w / 2 + 1; dw += 1) {
    const x = r.x + Math.cos(r.yaw) * dw - Math.sin(r.yaw) * dz - X, z = r.z + Math.sin(r.yaw) * dw + Math.cos(r.yaw) * dz - Z;
    if (x >= 0 && z >= 0 && x < N && z < N) block[Math.floor(z) * N + Math.floor(x)] = 1;
  } }
  for (let k = 0; k < N * N; k++) if (h[k] >= 3 && !taken[k] && !roof[k] && !block[k] && (pierce[k] >= 0.5 || rough[k] >= 1.5)) veg[k] = 1;
  // the crowns' heights a little smoothed, so a top is a crown's and not one twig's
  const hs = new Float32Array(N * N);
  for (let b = 1; b < N - 1; b++) for (let a = 1; a < N - 1; a++) { const k = b * N + a; if (!veg[k]) continue; let s = 0, n = 0; for (let db = -1; db <= 1; db++) for (let da = -1; da <= 1; da++) { const q = k + db * N + da; if (veg[q]) { s += h[q]; n++; } } hs[k] = s / n; }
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
  return kept.filter(t => t.h >= 4 && t.r >= 1.5);
}

// ---------------------------------------------------------------------------------------------------------------
// The ground's cover, from OSM's areas and streets: each area's class and outline (clipped to the square and 20 m round
// it), each street's class, width and line. Classes (the --map-cover-* tokens): p park and grass, h pitches, f fields,
// w woods, s scrub, a water, y paved yards (industry, retail, commerce), c car parks, b brownfield and building sites,
// e greenfield, g cemeteries and allotments, and where the map says what a field holds (src/render/land.ts): V vineyards,
// O orchards, M hay meadows, H heath and moor; r streets.
const AREA = [
  [t => t.amenity === 'parking' || t.parking === 'surface', 'c'],
  [t => t.natural === 'water' || t.waterway === 'riverbank' || ['reservoir', 'basin'].includes(t.landuse) || t.leisure === 'swimming_pool', 'a'],
  [t => ['pitch', 'track', 'sports_centre'].includes(t.leisure), 'h'],
  [t => ['brownfield', 'construction', 'landfill'].includes(t.landuse), 'b'],
  [t => t.landuse === 'greenfield', 'e'],
  [t => ['forest'].includes(t.landuse) || t.natural === 'wood', 'w'],
  [t => t.landuse === 'vineyard', 'V'],
  [t => t.landuse === 'orchard', 'O'],
  [t => t.landuse === 'meadow', 'M'],
  [t => t.natural === 'heath' || t.natural === 'moor' || t.natural === 'fell', 'H'],
  [t => t.natural === 'scrub', 's'],
  [t => ['cemetery', 'allotments'].includes(t.landuse) || t.amenity === 'grave_yard', 'g'],
  [t => ['farmland', 'meadow', 'farmyard', 'orchard'].includes(t.landuse) || t.natural === 'grassland', 'f'],
  [t => ['park', 'garden', 'recreation_ground', 'golf_course', 'common', 'nature_reserve', 'playground'].includes(t.leisure) || ['grass', 'village_green', 'recreation_ground'].includes(t.landuse), 'p'],
  [t => ['industrial', 'commercial', 'retail', 'depot'].includes(t.landuse), 'y'],
];
const STREET = { motorway: 22, trunk: 16, primary: 14, secondary: 12, tertiary: 10, unclassified: 8, residential: 8, living_street: 6, pedestrian: 6, motorway_link: 8, trunk_link: 8, primary_link: 8, secondary_link: 7, tertiary_link: 7 };
/** A ring clipped to a box (Sutherland-Hodgman). */
function clip(ring, x0, z0, x1, z1) {
  let pts = ring;
  for (const [axis, v, keep] of [[0, x0, 1], [0, x1, -1], [1, z0, 1], [1, z1, -1]]) {
    const out = [];
    for (let k = 0; k < pts.length; k++) {
      const a = pts[k], b = pts[(k + 1) % pts.length], ina = (a[axis] - v) * keep >= 0, inb = (b[axis] - v) * keep >= 0;
      if (ina) out.push(a);
      if (ina !== inb) { const t = (v - a[axis]) / (b[axis] - a[axis]); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
    }
    pts = out; if (pts.length < 3) return [];
  }
  return pts;
}
function cover(key, els) {
  const [i, j] = key.split('_').map(Number), x0 = i * SQ - 20, z0 = j * SQ - 20, x1 = (i + 1) * SQ + 20, z1 = (j + 1) * SQ + 20;
  const nodes = new Map(), ways = new Map(); for (const e of els) { if (e.type === 'node') nodes.set(e.id, e); else if (e.type === 'way') ways.set(e.id, e); }
  const line = ids => ids.map(id => nodes.get(id)).filter(Boolean).map(n => toGame(n.lat, n.lon));
  const areas = [], streets = [], seen = new Set();
  const area = (id, ids, t) => {
    const cls = AREA.find(([f]) => f(t))?.[1]; if (!cls || seen.has(id)) return; seen.add(id);
    if (ids[0] !== ids[ids.length - 1]) return;
    const r = clip(simplify(line(ids).slice(0, -1), 1.0), x0, z0, x1, z1); if (r.length >= 3 && Math.abs(area_(r)) > 40) areas.push({ cls, ring: r, a: Math.abs(area_(r)) });
  };
  for (const e of els) {
    if (e.type === 'way' && e.tags && !e.tags.building) area(e.id, e.nodes, e.tags);
    if (e.type === 'relation' && e.tags?.type === 'multipolygon') for (const m of e.members) if (m.type === 'way' && m.role === 'outer' && ways.has(m.ref)) area(m.ref, ways.get(m.ref).nodes, { ...ways.get(m.ref).tags, ...e.tags });
    const t = e.tags;
    if (e.type === 'way' && t && STREET[t.highway] && !t.bridge && !t.tunnel && !(+(t.layer ?? 0) > 0) && t.area !== 'yes') {
      const pts = line(e.nodes); if (pts.length < 2) continue;
      if (!pts.some(([x, z]) => x > x0 && x < x1 && z > z0 && z < z1)) continue;
      streets.push({ w: STREET[t.highway], pts: simplifyLine(pts, 1.2) });
    }
  }
  // the big areas first, so a park's pond or a yard's car park draws over it
  areas.sort((a, b) => b.a - a.a);
  return { areas, streets };
}
const area_ = area;

// ---------------------------------------------------------------------------------------------------------------
// Hedges along field edges (the open stretches of the lines out): OSM's hedges (barrier=hedge), and the edges of its
// fields and meadows where the LIDAR shows something growing along them (0.8 to 8 m over the ground, within 1.5 m of
// the edge, no building), in runs of 12 m or more (a gap of up to 4 m bridged); each run at the median height grown
// along it, 1.2 to 3 m (a hedgerow's taller trees are the trees'). Only the stretches within the square. OSM's own
// hedges stand where it has them, at 2 m where the LIDAR shows nothing. Written as H lines (hedgeLines).
const FIELD = t => ['farmland', 'meadow', 'orchard'].includes(t.landuse) || t.natural === 'grassland';
function hedges(key, els, R) {
  const { h, roof, taken, X, Z } = R, N = SQ, STEP = 2;
  const nodes = new Map(), ways = new Map(); for (const e of els) { if (e.type === 'node') nodes.set(e.id, e); else if (e.type === 'way') ways.set(e.id, e); }
  const line = ids => ids.map(id => nodes.get(id)).filter(Boolean).map(n => toGame(n.lat, n.lon));
  // each edge once (a field's edge is often its neighbour's too), OSM's hedges first
  const cands = [], seen = new Set(), edgeKey = (a, b) => [a, b].sort((p, q) => p - q).join('-');
  const add = (ids, osm) => {
    const run = [];
    for (let k = 1; k < ids.length; k++) {
      const e = edgeKey(ids[k - 1], ids[k]);
      if (seen.has(e)) { if (run.length > 1) cands.push({ pts: line(run), osm }); run.length = 0; continue; }
      seen.add(e); if (!run.length) run.push(ids[k - 1]); run.push(ids[k]);
    }
    if (run.length > 1) cands.push({ pts: line(run), osm });
  };
  for (const e of els) if (e.type === 'way' && e.tags?.barrier === 'hedge') add(e.nodes, true);
  for (const e of els) {
    if (e.type === 'way' && e.tags && !e.tags.building && FIELD(e.tags)) add(e.nodes, false);
    if (e.type === 'relation' && e.tags?.type === 'multipolygon' && FIELD(e.tags)) for (const m of e.members) if (m.type === 'way' && m.role === 'outer' && ways.has(m.ref)) add(ways.get(m.ref).nodes, false);
  }
  // what grows at a point: the tallest within 1.5 m that isn't a building or a bridge (0 if none, NaN off the square)
  const grows = (x, z) => {
    const a0 = Math.floor(x - X), b0 = Math.floor(z - Z); if (a0 < 0 || b0 < 0 || a0 >= N || b0 >= N) return NaN;
    let m = 0;
    for (let b = Math.max(0, b0 - 1); b <= Math.min(N - 1, b0 + 1); b++) for (let a = Math.max(0, a0 - 1); a <= Math.min(N - 1, a0 + 1); a++) {
      const k = b * N + a; if (taken[k] || roof[k]) continue; const v = h[k]; if (v >= 0.8 && v <= 8) m = Math.max(m, v);
    }
    return m;
  };
  const out = [];
  for (const { pts, osm } of cands) {
    // samples every STEP m along the line, in the square
    const smp = [];
    for (let k = 1; k < pts.length; k++) {
      const [ax, az] = pts[k - 1], [bx, bz] = pts[k], L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(L / STEP));
      for (let q = k > 1 ? 1 : 0; q <= n; q++) { const x = ax + (bx - ax) * q / n, z = az + (bz - az) * q / n; smp.push([x, z, grows(x, z)]); }
    }
    let run = [], gap = 0;
    const flush = () => {
      while (run.length && !(run[run.length - 1][2] > 0 || osm)) run.pop();
      const len = run.reduce((s, p, k) => k ? s + Math.hypot(p[0] - run[k - 1][0], p[1] - run[k - 1][1]) : 0, 0);
      if (len >= 12) {
        const hs = run.map(p => p[2]).filter(v => v > 0).sort((a, b) => a - b), mid = hs.length ? hs[hs.length >> 1] : 2;
        out.push({ h: Math.max(1.2, Math.min(3, mid)), pts: simplifyLine(run.map(p => [p[0], p[1]]), 0.8) });
      }
      run = []; gap = 0;
    };
    for (const p of smp) {
      if (Number.isNaN(p[2])) { flush(); continue; }
      if (p[2] > 0 || osm) { run.push(p); gap = 0; }
      else if (run.length && (gap += STEP) <= 4) run.push(p);
      else flush();
    }
    flush();
  }
  return out;
}
/** Douglas-Peucker on an open line. */
function simplifyLine(pts, tol) {
  if (pts.length <= 2) return pts;
  const [ax, az] = pts[0], [bx, bz] = pts[pts.length - 1], L = Math.hypot(bx - ax, bz - az) || 1e-9;
  let m = -1, at = -1; for (let k = 1; k < pts.length - 1; k++) { const [x, z] = pts[k], d = Math.abs((bx - ax) * (az - z) - (ax - x) * (bz - az)) / L; if (d > m) { m = d; at = k; } }
  return m > tol ? [...simplifyLine(pts.slice(0, at + 1), tol).slice(0, -1), ...simplifyLine(pts.slice(at), tol)] : [pts[0], pts[pts.length - 1]];
}

// ---------------------------------------------------------------------------------------------------------------
// The encoding
const ALPHA = []; for (let k = 35; k <= 125; k++) if (k !== 92) ALPHA.push(String.fromCharCode(k));
const num = (v, digits) => { let n = Math.max(0, Math.min(90 ** digits - 1, Math.round(v))), s = ''; for (let k = 0; k < digits; k++) { s = ALPHA[n % 90] + s; n = Math.floor(n / 90); } return s; };
function encode(key, pieces) {
  const [i, j] = key.split('_').map(Number), X = i * SQ - 500, Z = j * SQ - 500;
  const xz = (x, z) => num((x - X) * 4, 2) + num((z - Z) * 4, 2);
  const rect = p => xz(p.rect.x, p.rect.z) + num(p.rect.w * 10, 2) + num(p.rect.d * 10, 2) + num(p.rect.yaw / Math.PI * 8100, 2) + num(p.h * 10, 2) + p.roof + p.wall + p.top + ALPHA[p.flags] + p.kind;
  const plain = p => p.fill >= 0.8 && !p.lift && !p.rise, raised = p => p.fill >= 0.8 && !plain(p);
  return ['R' + pieces.filter(plain).map(rect).join(''), 'U' + pieces.filter(raised).map(p => rect(p) + num(p.lift * 10, 2) + num(p.rise * 10, 2)).join(''), ...pieces.filter(p => p.fill < 0.8).map(p => {
    const ring = simplify(p.ring, 0.4).slice(0, 89);
    return 'P' + num(p.h * 10, 2) + num(p.lift * 10, 2) + 'f' + p.wall + (p.top === 'f' || p.top === 'm' ? p.top : 'f') + ALPHA[p.flags] + p.kind + ALPHA[ring.length] + ring.map(([x, z]) => xz(x, z)).join('');
  })].join('\n');
}

for (const key of [...squares].sort()) {
  const els = await osmSquare(key); await loadRasters(key);
  const osm = buildings(key, els), extra = lod2Buildings(key, osm, els), raw = [...osm, ...extra], trees = lidarTrees(key, extra.rasters, extra);
  const described = raw.map(b => { const d = describe(b, paletteFor(key)); if (b.lidar) d.flags |= 8; return d; }), split = described.flatMap(d => d.house && d.fill < 0.8 && area(d.ring) < 320 ? splitHouse(d) : [d]), pieces = join_(split);
  const cov = cover(key, els);
  rowKinds(pieces, cov.streets);
  const n = { buildings: raw.length, osm: osm.length, osmWithLod2: osm.filter(b => b.lod).length, lod2: extra.lodCount, fromLidar: extra.length, trees: trees.length, pieces: pieces.length, rects: pieces.filter(p => p.fill >= 0.8).length, joined: pieces.filter(p => p.joined).reduce((s, p) => s + p.joined, 0),
    levels: described.filter(b => !(b.flags & 3)).length, lidar: described.filter(b => b.flags & 2).length, guessed: described.filter(b => b.flags & 1).length, roofAssumed: described.filter(b => b.flags & 4).length };
  const head = { v: 2, square: key, src: `OpenStreetMap (© OpenStreetMap contributors, ODbL) and the LGL's LoD2 3D building models, DGM1 and nDOM1 (${LGL_ATTRIBUTION}; changed: resampled and joined to OSM), by tools/de-bw-world.mjs`, note: `${n.buildings} buildings (${n.osm} from OSM, ${n.osmWithLod2} of them with LoD2's walls and roof; ${n.fromLidar} outlined from LoD2 where OSM has none) as ${n.pieces} pieces (${n.joined} houses joined into rows); walls from LoD2 or the nDOM for ${n.lidar} (flag 2), OSM's height or levels for ${n.levels}, guessed at 2 storeys for ${n.guessed}; roofs assumed for ${n.roofAssumed}; ${n.trees} trees and clumps from the nDOM1`, n };
  const [si, sj] = key.split('_').map(Number), TX = si * SQ - 500, TZ = sj * SQ - 500;
  // a line's points: the first every 0.25 m from the square's corner less 500 m, then each the step from the last in
  // whole metres, one character each way while it's within 44 m ('~' and the point in full otherwise)
  const pts = list => { let out = '', px = 0, pz = 0; list.forEach(([x, z], k) => {
    let qx = Math.round(x - TX), qz = Math.round(z - TZ);
    if (k && Math.abs(qx - px) <= 44 && Math.abs(qz - pz) <= 44) out += ALPHA[qx - px + 44] + ALPHA[qz - pz + 44];
    else {
      // in full, and the steps after it from where it's read back (to the quarter metre)
      const fx = Math.round((x - TX) * 4), fz = Math.round((z - TZ) * 4); out += (k ? '~' : '') + num(fx, 2) + num(fz, 2);
      qx = Math.round(fx / 4); qz = Math.round(fz / 4);
    }
    px = qx; pz = qz;
  }); return out; };
  const coverLines = [...cov.areas.map(a => 'A' + a.cls + num(a.ring.length, 2) + pts(a.ring)), ...cov.streets.map(r => 'L' + num(r.w * 2, 1) + num(r.pts.length, 2) + pts(r.pts))];
  n.areas = cov.areas.length; n.streets = cov.streets.length;
  const hedgeLines = hedges(key, els, extra.rasters).map(d => 'H' + num(d.h * 10, 1) + num(d.pts.length, 2) + pts(d.pts));
  n.hedges = hedgeLines.length;
  // a tree's place every 1.25 m from 20 m before the square's corner, x and z in three characters together
  const treeLine = 'T' + trees.map(t => num(Math.round((t.x - si * SQ + 20) / 1.25) * 832 + Math.round((t.z - sj * SQ + 20) / 1.25), 3) + num(t.h * 2, 1) + num(t.r * 5, 1)).join('');
  const text = JSON.stringify(head) + '\n' + encode(key, pieces) + '\n' + treeLine + '\n' + coverLines.join('\n') + '\n' + hedgeLines.map(l => l + '\n').join('');
  writeFileSync(join(outDir, `${key}.txt`), text);
  console.log(`\n${key}: ${head.note}; ${(text.length / 1024).toFixed(1)} KB`);
}
