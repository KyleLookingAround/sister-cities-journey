#!/usr/bin/env node
// The real surroundings along a route: every building from OpenStreetMap (© OpenStreetMap contributors, ODbL), its height
// from the Environment Agency's LIDAR where OSM has none (the Composite first-return DSM less the DTM, 1 m, Open
// Government Licence: "Contains Environment Agency information © Environment Agency and/or database right"), the trees
// the LIDAR shows, OSM's ground cover and streets, and the hedges along field edges, into the world tiles the page draws
// (src/render/buildings.ts), one per kilometre square. Copied from The Commute's tool of the same name, laid along a
// route's rail legs instead of its network; the tiles are the same format, so its squares can be copied in as they are.
//
//    node tools/osm-to-world.mjs --corridor 900 [--route stockport-piccadilly] [--extend 1200]
//                                             (every square within 900 m of the route's rail legs, carried on 1200 m
//                                             straight beyond each end)
//    node tools/osm-to-world.mjs --place piccadilly --radius 1500   (every square a place's circle touches)
//    node tools/osm-to-world.mjs --square 3_-41 [--square ...]
//    node tools/osm-to-world.mjs --all        (writes again every square already in src/data/world/)
//    add --city <place> to set where the city's palette is used (within 1.6 km of it: the route's last stop by default),
//    and --fresh to fetch again what's in data/raw/
//    add --extract <file.osm.pbf> (once for each, a line across regions) to read OSM from bulk extracts instead of the
//    API (tools/osm-extract.mjs, osmium-tool): cut a file a square into data/raw/osm-<region>-extract/, so a long line's
//    hundreds of squares take minutes, not days of the API's polite rate
//    add --canopy none to take the trees where there's no LIDAR from OSM by rule; by default they're the global canopy
//    height map's (tools/line/chm.mjs: Meta and WRI's 1 m map, CC BY 4.0), OSM's only where it has no tile
//
// A square i_j covers x from 1000 i, z from 1000 j in the route's frame (x east, z south of its origin, metres).
//
// 1. Fetches, into the git-ignored data/raw/: OSM's main API (api.openstreetmap.org/api/0.6/map.json) in boxes of a
//    quarter square, a second apart (it refuses big boxes, and asks for a polite rate), and the DSM, DTM and last-return
//    DSM over the WCS in 500 m chunks every 1 m (the DTM's chunks are tools/lidar-to-terrain.mjs's, shared).
// 2. Each building (a way or a multipolygon's outer ways tagged building, not underground): its outline in metres, real,
//    as surveyed; fitted as an oriented rectangle where it nearly is one (most British houses), its outline otherwise.
//    Its walls: `height`, else `building:levels` at 3 m a storey, else the DSM less the DTM over its footprint, else 2
//    storeys. Its roof: `roof:shape`, else pitched for houses and terraces (flat over 4 storeys or 30 m across), else
//    read from the DSM (a level top is flat). Its colours from the area's palette.
// 3. Terraces join into rows: rectangles sharing a wall (two nodes) with like heights and roofs become one block with one
//    roof, while the row stays nearly a rectangle, so a straight street of 20 is one piece.
// 4. Writes src/data/world/<i>_<j>.txt, a header line (JSON: what's in it, where it's from, what's filled in), then one
//    line a piece in a text encoding (decodeWorld in src/render/buildings.ts):
//    R  (x z w d yaw h roof wall top flags)*  the rectangles, one line: centre, size (w along yaw, d across), walls, roof
//    P  h roof wall top flags n (x z)*n        an outline, flat-roofed
//    T  (xz h r)*                               the trees, one line: each top's place (x and z every 1.25 m from 20 m
//                                               before the square's corner, as x * 832 + z), height (every 0.5 m) and
//                                               spread (every 0.2 m)
//    A  class n points                          an area of ground cover (cover() says the classes)
//    L  width n points                          a street, its width every 0.5 m
//    H  height n points                         a hedge (hedges()), its height every 0.1 m
//    Q  width layer n points                    a road on a bridge (tools/line/junctions.mjs): its width every 0.5 m, OSM's layer
//                                               plus 10, its whole line (in the square its middle is in)
//    W  kind width n points                     a waterway mapped as a line: r river, c canal, s stream, d drain; its width every
//                                               0.5 m, clipped to the square and 20 m round it
//    B  kind height n points                    a mapped fence or wall (tools/line/bounds.mjs): its kind (a letter, BoundKind in
//                                               src/render/world/bounds.ts), its height every 0.1 m
//    An area's, street's or hedge's points: the first in full (x z, as a piece's), then each the step from the one before in
//    whole metres, a character each way (-44 to 44), or '~' and the point in full for a longer step.
//    Numbers are fixed-width base-90 digits (the terrain's alphabet): x, z every 0.25 m from 500 m before the square's
//    corner, w, d and h every 0.1 m, yaw in 8100ths of a half turn. roof: f flat, p pitched, h hipped. wall and top
//    name colours (the --map-bld-* tokens). flags: a digit of
//    the alphabet, the sum of 1 the height is guessed (2 storeys), 2 from the LIDAR, 4 the roof is assumed, 8 the outline
//    is from the LIDAR (OSM has no building there), 16 and 32 the front's side; 1 and 2 together: newer than the LIDAR (OSM has
//    the building, the surface model shows none: its height is from its levels or by what it is). Kind v is a roof on posts
//    (building=roof or canopy), top g a green roof (a roof garden over 15 per cent of it).
import { rulesVersion } from './world-rules.mjs';
import { RAW, rawGet, rawPull } from './rawstore.mjs';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepareSquares, pullSquare, readSquare } from './osm-extract.mjs';
import { canopyGrid, canopyTrees, blockedCells, crowns, treeLine, MARGIN, CHM_SRC, CHM_CREDIT } from './line/chm.mjs';
import { squareBarriers, canopyHedges, boundLine } from './line/barriers.mjs';
import { squareJunctions, bridgeLine, waterwayLine, oneWay, signalNode } from './line/junctions.mjs';
/** The world's rules version (tools/world-rules.mjs), in each square's head, for tools/world-stale.mjs. */
const RULES = rulesVersion();

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const args = process.argv.slice(2), fresh = args.includes('--fresh');
const opts = name => args.flatMap((a, i) => a === name ? [args[i + 1]] : []);
const SQ = 1000, OSM_SPLIT = 2, CHUNK = 500;
const OSM = 'https://api.openstreetmap.org/api/0.6/map.json';
const WCS = {
  dsm: ['https://environment.data.gov.uk/spatialdata/lidar-composite-digital-surface-model-first-return-dsm-1m/wcs', 'df4e3ec3-315e-48aa-aaaf-b5ae74d7b2bb__Lidar_Composite_Elevation_FZ_DSM_1m'],
  dtm: ['https://environment.data.gov.uk/spatialdata/lidar-composite-digital-terrain-model-dtm-1m/wcs', '13787b9a-26a4-4775-8523-806d13af58fc__Lidar_Composite_Elevation_DTM_1m'],
  lst: ['https://environment.data.gov.uk/spatialdata/lidar-composite-digital-surface-model-last-return-dsm-1m/wcs', '9ba4d5ac-d596-445a-9056-dae3ddec0178__Lidar_Composite_Elevation_LZ_DSM_1m'],
};
const STOREY = 3;
// A line the route builder built (--line <id>, tools/build-line.mjs): its corridors' tracks in its region's frame, its
// tiles a set of the region's (data/tiles/<line>/world/ to host, or src/data/regions/<line>/world/ bundled), the squares
// the region's other sets already have left out; with the LIDAR in England, else by rule (--lidar none: heights from OSM
// or by what each building is, trees from OSM's trees, tree rows and woods, the country's palette).
const lineId = opts('--line')[0];
let route, outDir, rawOsm = join(root, 'data/raw/osm'), lidarOn = !args.includes('--lidar') || opts('--lidar')[0] !== 'none', pack = 'GB';
const skipSquares = new Set();
let lineKept = null, lidarAsked = null;
const routeId = lineId ?? opts('--route')[0] ?? 'stockport-piccadilly';
if (lineId) {
  const rec = JSON.parse(readFileSync(join(root, 'data/lines', lineId + '.json'), 'utf8')), net = JSON.parse(readFileSync(join(root, 'src/data/network/network.json'), 'utf8'));
  const region = net.regions[rec.region], corridors = rec.owns.corridors.map(id => JSON.parse(readFileSync(join(root, 'src/data/network/corridors', id + '.json'), 'utf8')));
  const placeIds = [...new Set(corridors.flatMap(c => c.paths.main.stations.map(x => x.place)))];
  route = { id: lineId, origin: region.origin, places: Object.fromEntries(placeIds.map(id => [id, JSON.parse(readFileSync(join(root, 'src/data/network/places', id + '.json'), 'utf8'))])),
    legs: corridors.map(c => ({ kind: 'rail', id: c.id, from: c.paths.main.stations[0].place, to: c.paths.main.stations[c.paths.main.stations.length - 1].place, track: c.paths.main.track })) };
  outDir = join(root, rec.tiles === 'bundled' ? 'src/data/regions' : 'data/tiles', lineId, 'world');
  // the OSM cache is per frame (a square's name means a different place in another region's)
  if (Math.abs(region.origin.lat - 53.40545) > 1e-6 || Math.abs(region.origin.lon + 2.163044) > 1e-6) rawOsm = join(root, 'data/raw', `osm-${rec.region}`);
  if (!args.includes('--lidar')) lidarOn = rec.country === 'GB';
  pack = rec.country;
  // a line across a border: each square takes its nearest station's country (from its language), the LIDAR only in
  // England, and only the stretches a train is seen on are built (the line's record, src/sim/condense.ts)
  lineKept = rec.kept ?? null; lidarAsked = args.includes('--lidar') ? lidarOn : null;
  route.legs.forEach((l, k) => { l.kept = lineKept?.[corridors[k].id] ?? null; });
  // the squares the region already has: the Stockport tiles for Greater Manchester, and its other sets'
  const have = dir => { if (existsSync(dir)) for (const f of readdirSync(dir)) if (f.endsWith('.txt')) skipSquares.add(f.slice(0, -4)); };
  if (!region.tiles) have(join(root, 'src/data/world'));
  for (const set of [region.tiles, ...(region.more ?? [])].filter(x => x && x !== lineId)) {
    have(join(root, 'src/data/regions', set, 'world'));
    const man = join(root, 'src/data/regions', set, 'tiles.json'); if (existsSync(man)) for (const k of JSON.parse(readFileSync(man, 'utf8')).world ?? []) skipSquares.add(k);
  }
} else {
  outDir = join(root, 'src/data/world');
  route = JSON.parse(readFileSync(join(root, `data/routes/${routeId}.json`), 'utf8'));
}
// the global canopy height map for the trees where there's no LIDAR (tools/line/chm.mjs; --canopy none for OSM's by rule),
// each square's heights cached per frame
const canopyOn = opts('--canopy')[0] !== 'none', canopyCache = join(root, 'data/raw', lineId ? `canopy-${JSON.parse(readFileSync(join(root, 'data/lines', lineId + '.json'), 'utf8')).region}` : 'canopy-manchester');
let canopyUsed = 0;
const rawDsm = join(root, 'data/raw/dsm'), rawDtm = join(root, 'data/raw/dtm'), rawLst = join(root, 'data/raw/dsm-last');
// the bulk extracts, if asked for (resolved from the working directory), and where their squares are cut to
const extracts = opts('--extract').map(f => resolve(f)), extractDir = rawOsm + '-extract';
for (const d of [outDir, rawOsm, rawDsm, rawDtm, rawLst]) mkdirSync(d, { recursive: true });

// ---------------------------------------------------------------------------------------------------------------
// The route, and the map between its frame, WGS84 and the National Grid (as tools/lidar-to-terrain.mjs)
const O = route.origin;
const kLat = 111320, kLon = 111320 * Math.cos(O.lat * Math.PI / 180);
const toLatLon = (x, z) => [O.lat - z / kLat, O.lon + x / kLon];
const toGame = (lat, lon) => [(lon - O.lon) * kLon, (O.lat - lat) * kLat];
const placeAt = id => { const p = route.places[id]; if (!p) throw new Error(`no place "${id}" in ${routeId}`); return toGame(p.lat, p.lon); };

// Bavaria's LoD2 buildings (tools/line/lod2.mjs: CC BY 4.0, Bayerische Vermessungsverwaltung): where the line has them, each
// OSM building that holds one's middle takes its real height to the eaves and its roof's rise and shape, unless OSM's own
// tags say (`height`, `building:levels`, `roof:shape`, `roof:height`). The largest LoD2 building inside the outline wins.
const lod2Grid = new Map(); let lod2Used = 0;
if (lineId) {
  const dir = join(root, 'data/raw/bayern-lod2'), recDE = JSON.parse(readFileSync(join(root, 'data/lines', lineId + '.json'), 'utf8')).country === 'DE';
  if (recDE && existsSync(dir) && !args.includes('--no-lod2')) {
    const { fromUTM } = await import('./de-bw.mjs'), { ROOF_OF } = await import('./line/lod2.mjs');
    let n = 0;
    for (const f of readdirSync(dir)) if (f.endsWith('.json')) for (const [E, N, A, wall, rise, roofType] of JSON.parse(readFileSync(join(dir, f), 'utf8'))) {
      const [x, z] = toGame(...fromUTM(E, N)), k = `${Math.floor(x / 50)},${Math.floor(z / 50)}`;
      (lod2Grid.get(k) ?? lod2Grid.set(k, []).get(k)).push({ x, z, A, wall, rise, shape: ROOF_OF[roofType] ?? (rise > 1 ? 'gabled' : 'flat') }); n++;
    }
    console.log(`LoD2: ${n} buildings loaded`);
  }
}
const inRing = (x, z, ring) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const a = ring[i], b = ring[j]; if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
function lod2For(ring) {
  if (!lod2Grid.size) return null;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (const [x, z] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  let best = null;
  for (let i = Math.floor(x0 / 50); i <= Math.floor(x1 / 50); i++) for (let j = Math.floor(z0 / 50); j <= Math.floor(z1 / 50); j++) for (const q of lod2Grid.get(`${i},${j}`) ?? []) if (inRing(q.x, q.z, ring) && (!best || q.A > best.A)) best = q;
  return best;
}
function withLod2(b) {
  const q = lod2For(b.ring), t = b.tags; if (!q) return b;
  const own = t.height || t['building:levels'], tags = { ...t }; let used = false;
  if (!own) { tags.height = String(Math.round((q.wall + q.rise) * 10) / 10); used = true; }
  if (!t['roof:shape']) { tags['roof:shape'] = q.shape; used = true; }
  if (!t['roof:height'] && !own && q.rise > 0.4 && q.shape !== 'flat') tags['roof:height'] = String(Math.round(q.rise * 10) / 10);
  if (used) lod2Used++;
  return used ? { ...b, tags } : b;
}
const railLegs = route.legs.filter(l => l.kind === 'rail');
const rad = Math.PI / 180;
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

// ---------------------------------------------------------------------------------------------------------------
// The area. Levels of importance for a line (its size and fetching time): the world's full width within TOWN_WIDE m of
// a station and BETWEEN m either side of the line between them; the LIDAR's heights and trees only within LIDAR_TOWN m of
// a station with four platforms or more, by rule elsewhere
const TOWN_WIDE = 2000, BETWEEN = 500, LIDAR_TOWN = 1500;
const stationsXZ = Object.values(route.places ?? {}).map(p => { const [x, z] = toGame(p.lat, p.lon); return { x, z, big: (p.platforms?.length ?? 0) >= 4 }; });
const nearStation = (x, z, r, big = false) => stationsXZ.some(s => (!big || s.big) && Math.hypot(s.x - x, s.z - z) < r);
const lidarSquare = key => { if (!lineId) return true; const [i, j] = key.split('_').map(Number); return stationsXZ.some(s => s.big && Math.hypot(Math.max(i * SQ - s.x, 0, s.x - (i + 1) * SQ), Math.max(j * SQ - s.z, 0, s.z - (j + 1) * SQ)) < LIDAR_TOWN); };
let lidarSq = lidarOn;
const squares = new Set();
const addCircle = (x, z, r) => { for (let i = Math.floor((x - r) / SQ); i <= Math.floor((x + r) / SQ); i++) for (let j = Math.floor((z - r) / SQ); j <= Math.floor((z + r) / SQ); j++) {
  const dx = Math.max(i * SQ - x, 0, x - (i + 1) * SQ), dz = Math.max(j * SQ - z, 0, z - (j + 1) * SQ); if (Math.hypot(dx, dz) < r) squares.add(`${i}_${j}`);
} };
{
  const pl = opts('--place'), rs = opts('--radius');
  pl.forEach((id, k) => { const [x, z] = placeAt(id); addCircle(x, z, +(rs[k] ?? rs[0] ?? 600)); });
  const ext = +(opts('--extend')[0] ?? 1200);
  for (const r of opts('--corridor')) for (const leg of railLegs) {
    const all = leg.track.map(([la, lo]) => toGame(la, lo)), cum = [0]; for (let k = 1; k < all.length; k++) cum.push(cum[k - 1] + Math.hypot(all[k][0] - all[k - 1][0], all[k][1] - all[k - 1][1]));
    const seen = s => !leg.kept || leg.kept.some(([a, b]) => s >= a && s <= b);
    // the points a train is seen near, in runs; the line carried on beyond its own ends only
    const runs = []; let cur = null; all.forEach((p, k) => { if (seen(cum[k])) { if (!cur) runs.push(cur = []); cur.push(p); } else cur = null; });
    for (const run of runs) {
    const pts = run, n = pts.length; if (n < 2) continue;
    const atStart = pts[0] === all[0], atEnd = pts[n - 1] === all[all.length - 1];
    // carried on straight beyond each end
    const dir = (a, b) => { const L = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1; return [(a[0] - b[0]) / L, (a[1] - b[1]) / L]; };
    const d0 = dir(pts[0], pts[Math.min(2, n - 1)]), d1 = dir(pts[n - 1], pts[Math.max(0, n - 3)]);
    const line = [...(atStart ? [[pts[0][0] + d0[0] * ext, pts[0][1] + d0[1] * ext]] : []), ...pts, ...(atEnd ? [[pts[n - 1][0] + d1[0] * ext, pts[n - 1][1] + d1[1] * ext]] : [])];
    // levels of importance (a line's size): the whole width round its stations, narrower between them
    for (let k = 1; k < line.length; k++) { const [ax, az] = line[k - 1], [bx, bz] = line[k], L = Math.hypot(bx - ax, bz - az); for (let t = 0; t <= L; t += 50) { const x = ax + (bx - ax) * t / L, z = az + (bz - az) * t / L; addCircle(x, z, lineId && !nearStation(x, z, TOWN_WIDE) ? Math.min(+r, BETWEEN) : +r); } }
    }
  }
  for (const q of opts('--square')) squares.add(q);
  if (args.includes('--all')) for (const f of readdirSync(outDir)) if (f.endsWith('.txt')) squares.add(f.replace('.txt', ''));
}
for (const k of skipSquares) squares.delete(k);
if (!squares.size && lineId) { console.log('every square is already in the region'); process.exit(0); }
if (!squares.size) { console.error('usage: node tools/osm-to-world.mjs (--corridor <m> [--route <id>] [--extend <m>] | --place <id> [--radius <m>] | --square <i_j> | --all)... [--city <place>] [--fresh]'); process.exit(1); }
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
      const slow = /429/.test(err.message);
      if (tries >= (slow ? 10 : 4)) throw err;
      console.log(`  retrying: ${err.message}`); await sleep(slow ? 15000 * (tries + 1) : 2000 * 2 ** tries);
    }
  }
}
/** OSM's elements in a square, from its quarters' boxes (cached). */
async function osmSquare(key) {
  // (a square some session cut from an extract, from the shared raw store, is read so even with no extract here)
  if (extracts.length || await pullSquare(extractDir, key)) return readSquare(extractDir, key);
  const [i, j] = key.split('_').map(Number), out = [], q = SQ / OSM_SPLIT;
  // the whole square in one request where the API allows it (most squares outside the cities), else its quarters
  // (each from data/raw/, else the shared raw store, else the API: tools/rawstore.mjs)
  const dirRel = relative(RAW, rawOsm), allRel = `${dirRel}/${key}_all.json`;
  if (!fresh) { const b = await rawGet(allRel, null); if (b) return JSON.parse(b.toString('utf8')); }
  if (fresh || !(await rawPull(`${dirRel}/${key}_00.json`))) {
    const [n, w] = toLatLon(i * SQ, j * SQ), [s, e] = toLatLon((i + 1) * SQ, (j + 1) * SQ);
    try {
      const res = await fetch(`${OSM}?bbox=${w.toFixed(6)},${s.toFixed(6)},${e.toFixed(6)},${n.toFixed(6)}`, { headers: { 'User-Agent': 'twin-towns-express world tool' } });
      if (res.ok) { const data = await res.json(); await rawGet(allRel, async () => JSON.stringify(data.elements), { fresh: true }); process.stdout.write('O'); await sleep(1000); return data.elements; }
      await sleep(1000);
    } catch { await sleep(2000); }
  }
  for (let a = 0; a < OSM_SPLIT; a++) for (let b = 0; b < OSM_SPLIT; b++) {
    const got = await rawGet(`${dirRel}/${key}_${a}${b}.json`, async () => {
      const x0 = i * SQ + a * q, z0 = j * SQ + b * q, [n, w] = toLatLon(x0, z0), [s, e] = toLatLon(x0 + q, z0 + q);
      const data = await get(`${OSM}?bbox=${w.toFixed(6)},${s.toFixed(6)},${e.toFixed(6)},${n.toFixed(6)}`, 'json');
      process.stdout.write('o'); await sleep(1000); return JSON.stringify(data.elements);
    }, { fresh });
    out.push(...JSON.parse(got.toString('utf8')));
  }
  return out;
}
/** A raster chunk (500 m every 1 m, rows from the north) of the DSM or DTM, cached; NaN in a void. */
const chunks = new Map();
async function chunk(kind, e0, n0) {
  const key = `${kind}${e0},${n0}`; if (chunks.has(key)) return chunks.get(key);
  const rel = `${kind === 'dsm' ? 'dsm' : kind === 'lst' ? 'dsm-last' : 'dtm'}/fine-${e0}-${n0}.f32`;
  // (data/raw/, else the shared raw store, else the WCS: tools/rawstore.mjs)
  const b = await rawGet(rel, async () => {
    const [url, cov] = WCS[kind];
    const text = await get(`${url}?service=WCS&version=2.0.1&request=GetCoverage&coverageId=${cov}&subset=E(${e0},${e0 + CHUNK})&subset=N(${n0},${n0 + CHUNK})&format=text/plain&scalesize=i(${CHUNK}),j(${CHUNK})`, 'text');
    const at = text.indexOf('Band 0:'); if (at < 0) throw new Error('no band in the answer: ' + text.slice(0, 200));
    const vals = text.slice(at + 7).trim().split(/\s+/).map(Number);
    if (vals.length !== CHUNK * CHUNK) throw new Error(`${vals.length} values for a ${CHUNK} m chunk`);
    const d = Float32Array.from(vals, v => Number.isFinite(v) && v > -100 && v < 2000 ? v : NaN);
    process.stdout.write(kind === 'dsm' ? 's' : kind === 'lst' ? 'l' : 't');
    return Buffer.from(d.buffer);
  }, { fresh });
  const data = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  chunks.set(key, data); return data;
}
async function loadRasters(key) {
  const [i, j] = key.split('_').map(Number); let e0 = Infinity, e1 = -Infinity, n0 = Infinity, n1 = -Infinity;
  for (const [x, z] of [[i * SQ - 100, j * SQ - 100], [(i + 1) * SQ + 100, j * SQ - 100], [i * SQ - 100, (j + 1) * SQ + 100], [(i + 1) * SQ + 100, (j + 1) * SQ + 100]]) {
    const [E, N] = gameToBNG(x, z); e0 = Math.min(e0, E); e1 = Math.max(e1, E); n0 = Math.min(n0, N); n1 = Math.max(n1, N);
  }
  const jobs = []; for (let e = Math.floor(e0 / CHUNK) * CHUNK; e < e1; e += CHUNK) for (let n = Math.floor(n0 / CHUNK) * CHUNK; n < n1; n += CHUNK) for (const k of ['dsm', 'dtm', 'lst']) jobs.push([k, e, n]);
  // two at a time: the WCS takes about two seconds a chunk whatever its size, and asks for a slower rate beyond that
  for (let q = 0; q < jobs.length; q += 2) await Promise.all(jobs.slice(q, q + 2).map(([k, e, n]) => chunk(k, e, n)));
}
/** The DSM or DTM at a game point (nearest sample): NaN where there's none. */
function lidar(kind, x, z) {
  const [E, N] = gameToBNG(x, z), e0 = Math.floor(E / CHUNK) * CHUNK, n0 = Math.floor(N / CHUNK) * CHUNK, d = chunks.get(`${kind}${e0},${n0}`);
  if (!d) return NaN;
  const i = Math.min(CHUNK - 1, Math.floor(E - e0)), j = Math.min(CHUNK - 1, Math.floor(n0 + CHUNK - N));
  return d[j * CHUNK + i];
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
const SKIP = new Set(['no', 'construction', 'proposed', 'demolished', 'ruins', 'collapsed', 'carport']);
/** Roofs on posts (building=roof or canopy): drawn as a slab on columns, kind v, unless the route's station already draws it. */
const CANOPY = t => t.building === 'roof' || t.building === 'canopy';
const routeDrawn = new Set(Object.values(route.places).flatMap(p => (p.structures ?? []).map(st => st.osm)));
// (a station's building or roof over its tracks, a structure of kind 'shed' by tools/line/core.mjs: the line draws it as a
// glass arch, so the world leaves its outline out, whatever its tags)
const routeShed = new Set(Object.values(route.places).flatMap(p => (p.structures ?? []).filter(st => st.kind === 'shed').map(st => st.osm)));
const ROOF = { flat: 'f', gabled: 'p', 'half-hipped': 'h', hipped: 'h', side_hipped: 'h', 'gabled;hipped': 'h', 'hipped;gabled': 'h', pyramidal: 'y', mansard: 'h', gambrel: 'p', saltbox: 'p', skillion: 'f', dome: 'y', round: 'f', onion: 'y', cone: 'y', spire: 'y' };
const hash = (n, k) => { const s = Math.sin(n * 12.9898 + k * 78.233) * 43758.5453; return s - Math.floor(s); };

/** The outer rings of a multipolygon relation: its outer ways joined end to end by their shared nodes (a ring split over
 * several ways is common for a big building); each is a list of node ids, closed where the ways close it, with `.way` the
 * one way's id where a ring is a single way. A ring that doesn't close is left as the polyline it is. */
function outerRings(rel, ways) {
  const segs = rel.members.filter(m => m.type === 'way' && (m.role === 'outer' || m.role === '') && ways.has(m.ref)).map(m => ({ id: m.ref, n: [...ways.get(m.ref).nodes] }));
  const out = [];
  while (segs.length) {
    const first = segs.shift(), ring = [...first.n]; let joined = 1;
    while (ring[0] !== ring[ring.length - 1]) {
      const end = ring[ring.length - 1], k = segs.findIndex(s => s.n[0] === end || s.n[s.n.length - 1] === end);
      if (k < 0) break;
      const [s] = segs.splice(k, 1), n = s.n[0] === end ? s.n : [...s.n].reverse(); ring.push(...n.slice(1)); joined++;
    }
    if (joined === 1) ring.way = first.id;
    out.push(ring);
  }
  return out;
}

/** Every building in a square's elements whose middle is in the square: { id, ring (game metres), nodes (ids), tags }. */
function buildings(key, els) {
  const [i, j] = key.split('_').map(Number), nodes = new Map(), ways = new Map(), out = [], used = new Set();
  for (const e of els) { if (e.type === 'node') nodes.set(e.id, e); else if (e.type === 'way') ways.set(e.id, e); }
  const ring = ids => { const pts = []; for (const id of ids) { const n = nodes.get(id); if (!n) return null; pts.push(toGame(n.lat, n.lon)); } if (pts.length > 2 && ids[0] === ids[ids.length - 1]) pts.pop(); return pts.length >= 3 ? pts : null; };
  // (a lattice tower, man_made=tower with tower:construction=lattice, the Eiffel Tower: the line draws it, src/render/
  // landmarks.ts; it and the 3D parts inside it are left out here)
  const lattices = [];
  const add = (id, ids, tags) => {
    if (used.has(id)) return; used.add(id);
    if (tags.man_made === 'tower' && tags['tower:construction'] === 'lattice') { const r = ring(ids); if (r) lattices.push(r); return; }
    if (SKIP.has(tags.building) || tags.location === 'underground' || +(tags.layer ?? 0) < 0 || (tags['building:part'] && tags['building:part'] !== 'no')) return;
    const pts = ring(ids); if (!pts) return;
    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cz = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    if (Math.floor(cx / SQ) !== i || Math.floor(cz / SQ) !== j) return;
    if (area(pts) < 0) pts.reverse();
    if (Math.abs(area(pts)) < (CANOPY(tags) ? 12 : 6)) return;   // a shed in a garden: too small to show
    if (CANOPY(tags) && routeDrawn.has(`way/${id}`)) return;   // a station's canopy: the line draws it
    if (routeShed.has(`way/${id}`)) return;   // a train shed: the line draws it
    out.push({ id, ring: pts, nodes: ids.slice(0, ids[0] === ids[ids.length - 1] ? -1 : undefined), tags });
  };
  for (const e of els) {
    if (e.type === 'way' && e.tags?.building) add(e.id, e.nodes, e.tags);
    // a multipolygon's outer ways joined end to end into its rings (Stockport Interchange's is three ways), each ring one
    // building under the relation's tags; its holes are left (a tower standing in one stands on it: standOn below)
    if (e.type === 'relation' && e.tags?.building && e.tags.type === 'multipolygon')
      outerRings(e, ways).forEach((ids, k) => add(ids.way ?? (k ? e.id + k / 1000 : e.id), ids, { ...(ids.way ? ways.get(ids.way).tags : {}), ...e.tags }));
  }
  // a building mapped in parts (Simple 3D Buildings: building:part ways inside its outline, each with its own height,
  // min_height and roof) stands as its parts where they cover most of it: the CIS Tower's slab and service tower, Beetham
  // Tower's slab and its cantilevered upper floors, a church's tower and spire. Each part takes the building's tags under
  // its own. A part inside no building in the square is left out (its building is another square's).
  const parts = [];
  const addPart = (id, ids, tags) => {
    if (used.has('p' + id)) return; used.add('p' + id);
    if (!tags['building:part'] || ['no', 'roof', 'balcony', 'canopy', 'steps'].includes(tags['building:part']) || +(tags.layer ?? 0) < 0) return;
    const pts = ring(ids); if (!pts) return;
    if (area(pts) < 0) pts.reverse();
    if (area(pts) < 4) return;
    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cz = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    if (lattices.some(r => inRing(cx, cz, r))) return;
    parts.push({ id, ring: pts, tags, cx, cz, a: area(pts), taken: false });
  };
  for (const e of els) {
    if (e.type === 'way' && e.tags?.['building:part']) addPart(e.id, e.nodes, e.tags);
    if (e.type === 'relation' && e.tags?.['building:part'] && e.tags.type === 'multipolygon')
      for (const m of e.members) if (m.type === 'way' && m.role === 'outer' && ways.has(m.ref)) addPart(m.ref, ways.get(m.ref).nodes, { ...ways.get(m.ref).tags, ...e.tags });
  }
  const kept = [];
  for (const b of out) {
    const mine = parts.filter(q => !q.taken && inside(q.cx, q.cz, b.ring));
    if (!mine.length || mine.reduce((s, q) => s + q.a, 0) < area(b.ring) * 0.5) { kept.push(b); continue; }
    const base = { ...b.tags }; for (const k of ['height', 'building:levels', 'roof:shape', 'roof:height', 'min_height', 'building:min_level', 'roof:levels']) delete base[k];
    for (const q of mine) { q.taken = true; kept.push({ id: q.id, ring: q.ring, nodes: [], tags: { ...base, ...q.tags }, part: true }); }
  }
  return kept;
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

/** Buildings low or open by nature, whose surface sitting at the ground says nothing about the survey's date. */
const NEWER_LOW = new Set(['garage', 'garages', 'shed', 'container', 'carport', 'hut', 'kiosk', 'greenhouse', 'conservatory', 'service', 'roof', 'canopy', 'ruins']);
/** Storeys for a building newer than the LIDAR where OSM gives none, by what it is (a transport building is a concourse
 * under a deck). */
const NEWER_LEVELS = { transportation: 3, train_station: 3, retail: 2, supermarket: 2, industrial: 2, warehouse: 2, church: 2, civic: 3, public: 3, hospital: 4, university: 4, school: 2, office: 3, commercial: 3, apartments: 4, hotel: 4, dormitory: 4 };
/** A roof on posts (building=roof, canopy): a slab (kind v) at its tagged height, else 3.4 m up, 0.5 m thick. */
function canopy(b, rect) {
  const t = b.tags, top = parseFloat(t.height), glass = t['building:material'] === 'glass' || /glass/.test(t['roof:material'] ?? '');
  const lift = Number.isFinite(top) ? Math.max(2.4, top - 0.5) : 3.4;
  return { id: b.id, ring: b.ring, nodes: [], rect, fill: area(b.ring) / (rect.w * rect.d), h: 0.5, roof: 'f', wall: glass ? 'g' : 'c', top: 'm', flags: 0, house: false, kind: 'v', lift, rise: 0, tags: t, part: false, canopy: true };
}

/** A building's shape, walls, roof and colours. A part (b.part) may start above the ground (min_height, or its first
 * level) and give its roof's height: `lift` and `rise`, in metres, 0 where the drawing's own rule holds. */
function describe(b, palette) {
  const t = b.tags, rect = minRect(b.ring), ar = area(b.ring), fill = ar / (rect.w * rect.d), type = t.building;
  const house = !b.part && (HOUSE.has(type) || (type === 'yes' && ar < 160));
  let flags = 0, h, roof, rise = 0, lift = 0;
  const lv = parseFloat(t['building:levels']), st = b.part ? [] : standing(b.ring);
  const ht = parseFloat(t.height), roofHt = parseFloat(t['roof:height']);
  if (CANOPY(t)) return canopy(b, rect);
  // Newer than the LIDAR: OSM has a building the surface model doesn't show (the surface is the ground over most of its
  // footprint, so it was built, or finished, after the survey). Its height can't be read, so it comes from OSM's levels
  // or, by rule, from what it is (a transport building's deck of two storeys over a concourse; anything else two storeys).
  const newer = !b.part && !Number.isFinite(ht) && !Number.isFinite(lv) && st.length >= 6 && ar >= 60 && pct(st, 0.5) < 0.5 && pct(st, 0.85) < 3.0 && !NEWER_LOW.has(type);
  const guessLevels = newer ? (NEWER_LEVELS[type] ?? 2) : 2;
  if (b.part) lift = Number.isFinite(parseFloat(t.min_height)) ? parseFloat(t.min_height) : Number.isFinite(parseFloat(t['building:min_level'])) ? parseFloat(t['building:min_level']) * STOREY : 0;
  const flatTop = st.length > 6 && pct(st, 0.85) - pct(st, 0.25) < 1.0 || (newer && rect.d > 14);
  // roof first: the walls stand under it
  if (ROOF[t['roof:shape']]) roof = ROOF[t['roof:shape']];
  else {
    flags |= 4;
    const levels = Number.isFinite(lv) ? lv : Number.isFinite(ht) ? ht / STOREY : newer ? guessLevels : st.length ? pct(st, 0.8) / STOREY : 2;
    if (b.part) roof = 'f';
    else if (house) roof = levels > 4 || rect.d > 30 ? 'f' : 'p';
    else roof = flatTop || rect.d > 22 || levels > 4 ? 'f' : rect.d > 14 ? 'h' : 'p';
  }
  // a point (a spire, a pyramid's cap): its rise as tagged, else a spire's two and a half times its width
  if (roof === 'y') rise = Number.isFinite(roofHt) ? roofHt : Math.min(rect.w, rect.d) * (/cone|spire/.test(t['roof:shape'] ?? '') ? 2.5 : 0.6);
  else if (Number.isFinite(roofHt) && roof !== 'f') rise = roofHt;
  const drawnRise = roof === 'f' ? 0 : rise || Math.min(5, rect.d * 0.35);
  if (Number.isFinite(ht)) h = Math.max(2.5, ht - drawnRise - lift);
  else if (Number.isFinite(lv)) h = Math.max(2.5, lv * STOREY - lift);
  else if (newer) { h = guessLevels * STOREY; flags |= 3; }   // 3: guessed (1) and not from the LIDAR (2) at once, never otherwise: newer than the LIDAR
  else if (st.length >= 4) {
    // the roof's top from the LIDAR: the walls are the top less the roof's rise (a pitched roof's average is half of it)
    const top = roof === 'f' ? pct(st, 0.6) : pct(st, 0.75) + drawnRise * 0.25;
    h = Math.max(2.5, Math.min(120, top - drawnRise)); flags |= 2;
  } else { h = (lidarSq ? 2 : levelsByRule(t, ar, house)) * STOREY; flags |= 1; }
  if ((roof === 'p' || roof === 'h') && rect.d > 30) roof = 'f';
  const kind = kindOf(t, h + lift, house, ar);
  let { wall, top } = palette(b, house, roof, h + lift, rect, kind);
  // a building of the last few years: render, cladding, concrete or glass, not the Victorian brick the palette leans to
  if (newer && !t['building:material'] && !t['building:colour']) { const r = hash(b.id, 5); wall = r < 0.4 ? 'c' : r < 0.7 ? 'r' : r < 0.9 ? 'm' : 'g'; top = roofColour({ id: b.id, tags: t }, roof, wall, kind); }
  return { id: b.id, ring: b.ring, nodes: b.nodes, rect, fill, h, roof, wall, top, flags, house, kind, lift: Math.max(0, lift), rise: roof === 'f' ? 0 : rise, tags: t, part: !!b.part };
}

/** The suburbs' palette: red brick and slate, some render and buff, tiled 1930s hips; sheds and the bigger blocks plain.
 * (The city's palette is city() below.) Colours: wall b brick, d dark brick, u buff, r render, s stone, c concrete, g glass, m metal shed; top l slate,
 * t tile, f felt (a flat roof), m metal. */
function suburb(b, house, roof, h, rect, kind) {
  const t = b.tags, r = hash(b.id, 1), type = t.building;
  const mat = t['building:material'] ?? '', col = t['building:colour'] ?? '';
  let wall = mat === 'stone' || mat === 'sandstone' ? 's' : mat === 'concrete' ? 'c' : mat === 'glass' ? 'g' : mat === 'metal' ? 'm' : mat === 'brick' ? (r < 0.75 ? 'b' : 'd') : mat === 'plaster' || mat === 'render' || /white|cream/.test(col) ? 'r' : null;
  if (!wall) {
    if (kind === 'm') wall = r < 0.7 ? 'b' : 'd';
    else if (kind === 'w') wall = r < 0.55 ? 's' : r < 0.85 ? 'd' : 'b';
    else if (kind === 't') wall = r < 0.72 ? 'b' : r < 0.92 ? 'd' : 'r';
    else if (kind === 'o') wall = r < 0.5 ? 'c' : r < 0.8 ? 'g' : 'u';
    else if (['industrial', 'warehouse', 'hangar', 'storage_tank'].includes(type) || kind === 'i') wall = r < 0.7 ? 'm' : 'b';
    else if (['retail', 'supermarket', 'service'].includes(type) || (!house && rect.d > 20 && h < 12)) wall = r < 0.4 ? 'b' : r < 0.65 ? 'u' : r < 0.85 ? 'r' : 'm';
    else if (['church', 'chapel', 'cathedral'].includes(type) || t.amenity === 'place_of_worship') wall = r < 0.5 ? 's' : 'd';
    else if (['office', 'commercial', 'hospital', 'university', 'college', 'apartments'].includes(type) && h > 12) wall = r < 0.5 ? 'c' : r < 0.8 ? 'u' : 'b';
    else wall = r < 0.62 ? 'b' : r < 0.8 ? 'd' : r < 0.9 ? 'r' : 'u';
  }
  const top = roofColour(b, roof, wall, kind);
  return { wall, top };
}
/** A roof's colour: felt or metal on a flat one; slate on terraces, churches and mills, red tile mostly on the 1930s
 * hips; OSM's roof:material or roof:colour where it has one. */
function roofColour(b, roof, wall, kind) {
  const t = b.tags, rm = t['roof:material'] ?? '', rc = t['roof:colour'] ?? '', r = hash(b.id, 2);
  if (roof === 'f') return wall === 'm' || rm === 'metal' ? 'm' : 'f';
  if (rm === 'slate' || /grey|gray|black|#[0-6]/.test(rc)) return 'l';
  if (rm === 'roof_tiles' || rm === 'tile' || /red|brown|orange/.test(rc)) return 't';
  if (rm === 'metal' || rm === 'copper') return 'm';
  if (kind === 't' || kind === 'w' || kind === 'm' || kind === 'x') return r < 0.92 ? 'l' : 't';
  if (kind === 's' || roof === 'h') return r < 0.7 ? 't' : 'l';
  return r < 0.75 ? 'l' : 't';
}

/** The city's palette, towards Piccadilly: Victorian warehouses in red and dark brick, buff and stone, the newer blocks in
 * concrete and glass, the tall ones mostly glass; flat roofs in felt. */
function city(b, house, roof, h, rect, kind) {
  const t = b.tags, r = hash(b.id, 1), mat = t['building:material'] ?? '';
  if (house) return suburb(b, house, roof, h, rect, kind);
  let wall = mat === 'glass' ? 'g' : mat === 'concrete' ? 'c' : mat === 'stone' || mat === 'sandstone' ? 's' : mat === 'metal' ? 'm' : mat === 'brick' ? (r < 0.6 ? 'b' : 'd') : null;
  if (!wall) {
    if (kind === 'm') wall = r < 0.6 ? 'b' : 'd';
    else if (kind === 'w') wall = r < 0.6 ? 's' : 'd';
    else if (['industrial', 'warehouse', 'retail', 'supermarket', 'service'].includes(t.building) && h < 12) wall = r < 0.55 ? 'm' : 'b';
    else if (h > 24) wall = r < 0.55 ? 'g' : r < 0.85 ? 'c' : 'u';
    else wall = r < 0.38 ? 'b' : r < 0.58 ? 'd' : r < 0.72 ? 'c' : r < 0.84 ? 'u' : r < 0.93 ? 's' : 'g';
  }
  return { wall, top: roofColour(b, roof, wall, kind) };
}
/** Each square's palette: the city's within 1.6 km of the city's place (--city, else the route's last stop), the suburbs'
 * elsewhere. */
const [picX, picZ] = placeAt(opts('--city')[0] ?? railLegs[railLegs.length - 1]?.to ?? Object.keys(route.places).pop());
const paletteFor = key => { const [i, j] = key.split('_').map(Number), inCity = Math.hypot((i + 0.5) * SQ - picX, (j + 0.5) * SQ - picZ) < 1600, [lat] = toLatLon((i + 0.5) * SQ, (j + 0.5) * SQ), P = packFor(pack, lat); return PACKS[P] ? PACKS[P](inCity) : inCity ? city : suburb; };
/** The palette's pack for a country at a latitude: France's north (and Belgium) brick, the Paris basin render and stone
 *  under slate and zinc, the south its own (from memory; regional packs as rules until they're data). */
const packFor = (country, lat) => country === 'BE' || (country === 'FR' && lat >= 49.6) ? 'NORTH' : country === 'FR' && lat >= 46.5 ? 'BASIN' : country;
const ENGLAND_SQ = (lat, lon) => lat > 49.9 && lat < 55.8 && lon > -5.8 && lon < 1.8 && !(lat > 51.35 && lon < -2.65 && lat < 53.45 && lon < -3.0);
/** A square's country (its nearest station's) and whether the LIDAR covers it, for a line; the asked or default otherwise. */
function setSquare(key) {
  if (!lineId) return;
  const [i, j] = key.split('_').map(Number), x = (i + 0.5) * SQ, z = (j + 0.5) * SQ, [lat, lon] = toLatLon(x, z);
  let best = Infinity, lang = 'en-GB'; for (const p of Object.values(route.places)) { const [px, pz] = toGame(p.lat, p.lon), d = Math.hypot(px - x, pz - z); if (d < best) { best = d; lang = p.lang; } }
  pack = (lang.split('-')[1] ?? 'GB').toUpperCase();
  lidarOn = lidarAsked ?? (pack === 'GB' && ENGLAND_SQ(lat, lon));
}

// ---------------------------------------------------------------------------------------------------------------
// By rule where there's no LIDAR (a line's tiles outside England, --lidar none): the country's palette, storeys by what
// a building is, and trees from OSM. Packs are by country for now (docs/decisions/ADR-2026-11-29-packs-and-tags.md):
// France's south, from memory: rendered walls in cream, ochre and pale stone, some bare stone and brick, Roman tile roofs
// in terracotta; flats and offices concrete and render.
const PACKS = {
  FR: inCity => (b, house, roof, h, rect, kind) => {
    const t = b.tags, r = hash(b.id, 1), mat = t['building:material'] ?? '';
    let wall = mat === 'stone' ? 's' : mat === 'concrete' ? 'c' : mat === 'glass' ? 'g' : mat === 'metal' ? 'm' : mat === 'brick' ? 'b' : mat === 'plaster' ? 'r' : null;
    if (!wall) {
      if (kind === 'w') wall = r < 0.8 ? 's' : 'u';
      else if (kind === 'i' || kind === 'g') wall = r < 0.6 ? 'm' : 'c';
      else if (kind === 'o' || (kind === 'a' && h > 15)) wall = r < 0.6 ? 'c' : r < 0.9 ? 'r' : 'g';
      else if (kind === 'm') wall = r < 0.5 ? 's' : r < 0.8 ? 'u' : 'b';
      else wall = r < (inCity ? 0.5 : 0.62) ? 'r' : r < 0.8 ? 'u' : r < 0.93 ? 's' : 'b';
    }
    const rm = t['roof:material'] ?? '';
    const top = roof === 'f' ? (wall === 'm' ? 'm' : 'f') : rm === 'slate' ? 'l' : rm === 'metal' ? 'm' : hash(b.id, 2) < 0.95 ? 't' : 'l';
    return { wall, top };
  },
};
// France's north and Belgium: red and brown brick terraces and farms, slate and pantile roofs; the Paris basin: render
// and pale stone under slate and zinc (from memory)
PACKS.NORTH = inCity => (b, house, roof, h, rect, kind) => { const p = PACKS.FR(inCity)(b, house, roof, h, rect, kind), r = hash(b.id, 4); if (!b.tags['building:material'] && (p.wall === 'r' || p.wall === 'u' || p.wall === 's')) p.wall = r < 0.72 ? 'b' : r < 0.9 ? 'r' : 'u'; if (p.top === 't' && hash(b.id, 5) < 0.45) p.top = 'l'; return p; };
PACKS.BASIN = inCity => (b, house, roof, h, rect, kind) => { const p = PACKS.FR(inCity)(b, house, roof, h, rect, kind), r = hash(b.id, 6); if (p.top === 't' && !b.tags['roof:material']) p.top = r < 0.6 ? 'l' : r < 0.75 ? 'm' : 't'; return p; };
PACKS.DE = inCity => (b, house, roof, h, rect, kind) => { const p = PACKS.FR(inCity)(b, house, roof, h, rect, kind); if (p.top === 't' && hash(b.id, 3) < 0.25) p.top = 'l'; return p; };
// Switzerland and Austria, from memory: rendered walls in white and pale colours, a little stone and timber-brown (buff),
// almost no brick; tiled roofs, and in the Alps many grey slate and stone-slab ones. Until these were here, Swiss and
// Austrian squares fell through to Britain's suburbs (red brick and slate)
PACKS.CH = inCity => (b, house, roof, h, rect, kind) => { const p = PACKS.FR(inCity)(b, house, roof, h, rect, kind), r = hash(b.id, 4); if (!b.tags['building:material'] && p.wall === 'b') p.wall = r < 0.7 ? 'r' : 'u'; if (p.top === 't' && hash(b.id, 3) < 0.4) p.top = 'l'; return p; };
PACKS.AT = inCity => (b, house, roof, h, rect, kind) => { const p = PACKS.DE(inCity)(b, house, roof, h, rect, kind); if (!b.tags['building:material'] && p.wall === 'b' && hash(b.id, 4) < 0.7) p.wall = 'r'; return p; };
/** Storeys for a building OSM gives no height or levels, by what it is and how big (no LIDAR to read it from). */
function levelsByRule(t, ar, house) {
  const type = t.building;
  if (house || ['house', 'detached', 'semidetached_house', 'terrace', 'bungalow', 'cottage'].includes(type)) return type === 'bungalow' ? 1 : 2;
  if (['garage', 'garages', 'shed', 'hut', 'kiosk', 'carport', 'greenhouse', 'service', 'container'].includes(type)) return 1;
  if (['industrial', 'warehouse', 'retail', 'supermarket', 'manufacture', 'storage', 'farm_auxiliary', 'barn'].includes(type)) return ar > 2000 ? 3 : 2.5;
  if (['apartments', 'residential', 'flats', 'dormitory', 'hotel'].includes(type)) return ar > 800 ? 6 : ar > 300 ? 5 : 4;
  if (['office', 'commercial', 'hospital', 'university', 'college', 'civic', 'public', 'government', 'school'].includes(type)) return ar > 1500 ? 4 : 3;
  if (['church', 'cathedral', 'chapel'].includes(type) || t.amenity === 'place_of_worship') return 4;
  if (['train_station', 'transportation'].includes(type)) return 2;
  // building=yes: a town's dense blocks are taller than a suburb's
  return ar > 600 ? 4 : ar > 200 ? 3 : 2;
}
/** Trees from OSM where there's no LIDAR to find them: its single trees (natural=tree, at their height if tagged), its
 *  tree rows every 8 m, and its woods and orchards as clumps on a jittered 14 m grid (parks sparser), clear of the
 *  buildings; heights and spreads by a hash, from memory of typical ones. */
function osmTrees(key, els, osm) {
  const [i, j] = key.split('_').map(Number), x0 = i * SQ, z0 = j * SQ, out = [];
  const nodes = new Map(), ways = new Map(); for (const e of els) { if (e.type === 'node') nodes.set(e.id, e); else if (e.type === 'way') ways.set(e.id, e); }
  const inSq = (x, z) => x >= x0 && x < x0 + SQ && z >= z0 && z < z0 + SQ;
  const boxes = osm.map(b => { let a = Infinity, c = -Infinity, d = Infinity, e = -Infinity; for (const [x, z] of b.ring) { a = Math.min(a, x); c = Math.max(c, x); d = Math.min(d, z); e = Math.max(e, z); } return { a, c, d, e, ring: b.ring }; });
  const free = (x, z) => !boxes.some(b => x > b.a - 2 && x < b.c + 2 && z > b.d - 2 && z < b.e + 2 && inside(x, z, b.ring));
  const add = (x, z, h, r) => { if (inSq(x, z) && free(x, z)) out.push({ x, z, h, r }); };
  for (const e of els) {
    const t = e.tags; if (!t) continue;
    if (e.type === 'node' && t.natural === 'tree') { const [x, z] = toGame(e.lat, e.lon); add(x, z, parseFloat(t.height) || 8 + hash(e.id, 7) * 6, 2.5 + hash(e.id, 8) * 2); }
    if (e.type === 'way' && t.natural === 'tree_row') {
      const pts = e.nodes.map(id => nodes.get(id)).filter(Boolean).map(n => toGame(n.lat, n.lon));
      for (let k = 1; k < pts.length; k++) { const [ax, az] = pts[k - 1], [bx, bz] = pts[k], L = Math.hypot(bx - ax, bz - az); for (let q = 0; q < L; q += 8) add(ax + (bx - ax) * q / L, az + (bz - az) * q / L, 9 + hash(e.id + q, 7) * 5, 3); }
    }
  }
  const woods = [];
  const W = t => (t.landuse === 'forest' || t.natural === 'wood') ? 14 : t.landuse === 'orchard' ? 10 : ['park', 'garden'].includes(t.leisure) ? 30 : t.natural === 'scrub' ? 18 : 0;
  for (const e of els) {
    const t = e.tags; if (!t || !W(t)) continue;
    const rings = e.type === 'way' ? [e.nodes] : e.type === 'relation' && t.type === 'multipolygon' ? e.members.filter(m => m.type === 'way' && m.role === 'outer' && ways.has(m.ref)).map(m => ways.get(m.ref).nodes) : [];
    for (const ids of rings) { const ring = ids.map(id => nodes.get(id)).filter(Boolean).map(n => toGame(n.lat, n.lon)); if (ring.length >= 4) woods.push({ ring, step: W(t), scrub: t.natural === 'scrub', orchard: t.landuse === 'orchard' }); }
  }
  for (const w of woods) {
    let a = Infinity, c = -Infinity, d = Infinity, e = -Infinity; for (const [x, z] of w.ring) { a = Math.min(a, x); c = Math.max(c, x); d = Math.min(d, z); e = Math.max(e, z); }
    a = Math.max(a, x0); c = Math.min(c, x0 + SQ); d = Math.max(d, z0); e = Math.min(e, z0 + SQ);
    for (let x = Math.floor(a / w.step) * w.step; x < c; x += w.step) for (let z = Math.floor(d / w.step) * w.step; z < e; z += w.step) {
      const k = Math.round(x * 7.3 + z * 13.1), jx = x + (hash(k, 1) - 0.5) * w.step * 0.8, jz = z + (hash(k, 2) - 0.5) * w.step * 0.8;
      if (!inside(jx, jz, w.ring)) continue;
      add(jx, jz, w.scrub ? 3 + hash(k, 3) * 2 : w.orchard ? 4 + hash(k, 3) * 2 : 10 + hash(k, 3) * 9, w.scrub ? 2 : w.orchard ? 2.5 : w.step * (0.32 + hash(k, 4) * 0.12));
    }
  }
  return out.filter(t => t.h >= 3).slice(0, 4000);
}

/** A building on a higher layer whose middle is inside a lower one stands on its roof (a tower on a bus station's deck, a
 * pavilion on a roof park): its walls start at the host's top. Hosts are in the same square. */
function standOn(list) {
  let n = 0;
  for (const d of list) {
    const layer = +(d.tags.layer ?? 0); if (d.part || layer < 1) continue;
    const hosts = list.filter(h => h !== d && !h.canopy && !h.part && +(h.tags.layer ?? 0) < layer && area(h.ring) > area(d.ring) * 1.2 && inside(d.rect.x, d.rect.z, h.ring));
    if (!hosts.length) continue;
    const host = hosts.sort((a, b) => area(a.ring) - area(b.ring))[0];
    d.lift += host.h + host.lift; d.on = host.id; n++;
  }
  return n;
}
/** OSM's roof gardens and parks: leisure=garden or park on a layer above the ground, or garden:type=roof_garden. */
const isRoofGarden = t => t['garden:type'] === 'roof_garden' || (+(t.layer ?? 0) >= 1 && (['garden', 'park'].includes(t.leisure) || ['grass', 'flowerbed', 'meadow'].includes(t.landuse)));
function roofGardens(els) {
  const nodes = new Map(); for (const e of els) if (e.type === 'node') nodes.set(e.id, e);
  const out = [], seen = new Set();
  for (const e of els) {
    if (e.type !== 'way' || !e.tags || !isRoofGarden(e.tags) || seen.has(e.id) || e.nodes[0] !== e.nodes[e.nodes.length - 1]) continue; seen.add(e.id);
    const ring = e.nodes.map(id => nodes.get(id)).filter(Boolean).map(n => toGame(n.lat, n.lon)); if (ring.length >= 4) out.push({ id: e.id, ring: ring.slice(0, -1) });
  }
  return out;
}
/** A flat roof 15% or more of which is roof garden is a green roof (top g). */
function greenRoofs(list, gardens) {
  let n = 0;
  for (const d of list) {
    if (d.canopy || d.part || d.roof !== 'f' || area(d.ring) < 150) continue;
    const near = gardens.filter(g => g.some(([x, z]) => inside(x, z, d.ring))); if (!near.length) continue;
    let tot = 0, hit = 0;
    const R = (d.rect.w + d.rect.d) / 2;
    for (let x = d.rect.x - R; x <= d.rect.x + R; x += 3) for (let z = d.rect.z - R; z <= d.rect.z + R; z += 3) {
      if (!inside(x, z, d.ring)) continue; tot++; if (near.some(g => inside(x, z, g))) hit++;
    }
    if (tot && hit / tot >= 0.15) { d.top = 'g'; d.green = hit / tot; n++; }
  }
  return n;
}

/** A house whose outline isn't nearly a rectangle (a terrace's back wing, an L-shaped semi) as rectangles: the biggest
 * that fits inside it first (the house, which keeps its nodes, so it can still join its row), then up to two more (the
 * outrigger behind it, a side extension), each its own roof, so a narrower wing has a lower ridge as it really does. */
const CELL = 0.5;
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
    if (p.flags & 4 && p.roof !== 'f') { p.roof = p.kind === 's' ? 'h' : p.kind === 't' ? 'p' : p.roof; p.top = roofColour({ id: p.id, tags: p.tags }, p.roof, p.wall, p.kind); }
    if (p.fill < 0.8) continue;
    const r = p.rect, nx = -Math.sin(r.yaw), nz = Math.cos(r.yaw), a = dist(r.x + nx * r.d / 2, r.z + nz * r.d / 2), b = dist(r.x - nx * r.d / 2, r.z - nz * r.d / 2);
    if (Math.min(a, b) < 35 && Math.abs(a - b) > 1.5) p.flags |= a < b ? 16 : 32;
  }
}

/** The chimneys OSM has (man_made=chimney, a mill's or a works'), in the square: where, how tall (OSM's height, else the
 * LIDAR's highest return over it less the ground, else 30 m) and how wide at the foot. */
function chimneysOf(key, els) {
  const [i, j] = key.split('_').map(Number), nodes = new Map(); for (const e of els) if (e.type === 'node') nodes.set(e.id, e);
  const out = [], seen = new Set();
  for (const e of els) {
    const t = e.tags; if (!t || !(t.man_made === 'chimney' || t['tower:type'] === 'chimney') || seen.has(e.id)) continue; seen.add(e.id);
    let x, z, r = 0;
    if (e.type === 'node') [x, z] = toGame(e.lat, e.lon);
    else if (e.type === 'way') { const pts = e.nodes.map(id => nodes.get(id)).filter(Boolean).map(n => toGame(n.lat, n.lon)); if (pts.length < 3) continue; x = pts.reduce((s, p) => s + p[0], 0) / pts.length; z = pts.reduce((s, p) => s + p[1], 0) / pts.length; r = Math.sqrt(Math.abs(area(pts)) / Math.PI); }
    else continue;
    if (Math.floor(x / SQ) !== i || Math.floor(z / SQ) !== j) continue;
    let h = parseFloat(t.height);
    if (!Number.isFinite(h)) { let top = -Infinity; for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) { const v = lidar('dsm', x + dx, z + dz); if (Number.isFinite(v)) top = Math.max(top, v); } h = top - lidar('dtm', x, z); }
    if (!Number.isFinite(h) || h < 8) h = 30;
    out.push({ x, z, h: Math.min(120, h), r: Math.max(1, Math.min(4, r || h * 0.045)) });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Buildings OSM doesn't have (it maps few round Davenport and Woodsmoor), from the LIDAR: where the DSM stands 2.5 m or
// more over the DTM and is smooth (a roof's planes, not a tree's crown), away from OSM's buildings and bridges, each
// patch fitted as a rectangle if it nearly is one. Flagged 8 in the tile.
function lidarBuildings(key, raw, els) {
  const [i, j] = key.split('_').map(Number), N = SQ, X = i * SQ, Z = j * SQ;
  // the game's frame to the National Grid is as good as affine across a square
  const [E0, N0] = gameToBNG(X, Z), [E1, N1] = gameToBNG(X + SQ, Z), [E2, N2] = gameToBNG(X, Z + SQ);
  const ex = (E1 - E0) / SQ, ez = (E2 - E0) / SQ, nx = (N1 - N0) / SQ, nz = (N2 - N0) / SQ;
  const at = (kind, E, Nn) => { const e0 = Math.floor(E / CHUNK) * CHUNK, n0 = Math.floor(Nn / CHUNK) * CHUNK, d = chunks.get(`${kind}${e0},${n0}`); if (!d) return NaN; return d[Math.min(CHUNK - 1, Math.floor(n0 + CHUNK - Nn)) * CHUNK + Math.min(CHUNK - 1, Math.floor(E - e0))]; };
  // h: standing over the ground (first return less the DTM); pierce: how far the laser went on through it (first less
  // last return), a metre or more through a crown, next to nothing on a roof
  const h = new Float32Array(N * N), pierce = new Float32Array(N * N);
  for (let b = 0; b < N; b++) for (let a = 0; a < N; a++) {
    const x = a + 0.5, z = b + 0.5, E = E0 + ex * x + ez * z, Nn = N0 + nx * x + nz * z, f = at('dsm', E, Nn), v = f - at('dtm', E, Nn), l = f - at('lst', E, Nn);
    h[b * N + a] = Number.isFinite(v) ? v : 0; pierce[b * N + a] = Number.isFinite(l) ? l : 9;
  }
  // what's taken: OSM's buildings (2 m round), its bridges and raised roads and railways (6 m round)
  const taken = new Uint8Array(N * N);
  const mark = (x, z, r) => { for (let b = Math.max(0, Math.floor(z - Z - r)); b <= Math.min(N - 1, Math.floor(z - Z + r)); b++) for (let a = Math.max(0, Math.floor(x - X - r)); a <= Math.min(N - 1, Math.floor(x - X + r)); a++) taken[b * N + a] = 1; };
  for (const bd of raw) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of bd.ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    for (let z = z0 - 2; z <= z1 + 2; z += 1) for (let x = x0 - 2; x <= x1 + 2; x += 1) if (inside(x, z, bd.ring) || bd.ring.some(([px, pz]) => Math.hypot(px - x, pz - z) < 2.5)) mark(x, z, 0);
    for (let k = 0; k < bd.ring.length; k++) { const [ax, az] = bd.ring[k], [bx, bz] = bd.ring[(k + 1) % bd.ring.length], L = Math.hypot(bx - ax, bz - az); for (let t = 0; t <= L; t += 1) mark(ax + (bx - ax) * t / L, az + (bz - az) * t / L, 2); }
  }
  const nodes = new Map(); for (const e of els) if (e.type === 'node') nodes.set(e.id, e);
  for (const e of els) {
    const t = e.tags; if (e.type !== 'way' || !t) continue;
    if (!(t.bridge || +(t.layer ?? 0) > 0 || t.railway || t.man_made === 'bridge')) continue;
    const pts = e.nodes.map(id => nodes.get(id)).filter(Boolean).map(n => toGame(n.lat, n.lon));
    for (let k = 1; k < pts.length; k++) { const [ax, az] = pts[k - 1], [bx, bz] = pts[k], L = Math.hypot(bx - ax, bz - az) || 1; for (let q = 0; q <= L; q += 2) mark(ax + (bx - ax) * q / L, az + (bz - az) * q / L, 6); }
  }
  // smooth and raised: a roof
  const rough = new Float32Array(N * N), roof = new Uint8Array(N * N);
  // (across a roof's edge to the ground is a drop, not roughness: each way counts only between raised neighbours)
  for (let b = 1; b < N - 1; b++) for (let a = 1; a < N - 1; a++) {
    const k = b * N + a, c = h[k], up = v => v >= 2.5;
    rough[k] = (up(h[k - 1]) && up(h[k + 1]) ? Math.abs(h[k - 1] + h[k + 1] - 2 * c) : 0) + (up(h[k - N]) && up(h[k + N]) ? Math.abs(h[k - N] + h[k + N] - 2 * c) : 0);
  }
  // a roof: raised, the laser stopped at its first return (the 3 m round mostly so), and not rough all through
  for (let b = 1; b < N - 1; b++) for (let a = 1; a < N - 1; a++) {
    const k = b * N + a; if (h[k] < 2.5 || taken[k]) continue;
    let s = 0, solid = 0; for (let db = -1; db <= 1; db++) for (let da = -1; da <= 1; da++) { const q = k + db * N + da; s += rough[q]; if (pierce[q] < 0.5) solid++; }
    if (solid >= 6 && s / 9 < 1.5) roof[k] = 1;
  }
  // opened (eroded then dilated a cell) so a roof touching a tree comes apart from it
  const er = new Uint8Array(N * N);
  for (let b = 1; b < N - 1; b++) for (let a = 1; a < N - 1; a++) { const k = b * N + a; er[k] = roof[k] && roof[k - 1] && roof[k + 1] && roof[k - N] && roof[k + N] ? 1 : 0; }
  for (let b = 1; b < N - 1; b++) for (let a = 1; a < N - 1; a++) { const k = b * N + a; roof[k] = roof[k] && (er[k] || er[k - 1] || er[k + 1] || er[k - N] || er[k + N]) ? 1 : 0; }
  // each patch
  const seen = new Uint8Array(N * N), out = [], stack = [], why = { small: 0, big: 0, fill: 0, thin: 0 };
  for (let k0 = 0; k0 < N * N; k0++) {
    if (!roof[k0] || seen[k0]) continue;
    const cells = []; stack.push(k0); seen[k0] = 1;
    while (stack.length) { const k = stack.pop(); cells.push(k); for (const n of [k - 1, k + 1, k - N, k + N]) if (n >= 0 && n < N * N && roof[n] && !seen[n] && Math.abs((n % N) - (k % N)) <= 1) { seen[n] = 1; stack.push(n); } }
    if (cells.length < 24) { why.small++; continue; } if (cells.length > 20000) { why.big++; continue; }
    const pts = []; for (const k of cells) { const a = k % N, b = (k / N) | 0; pts.push([X + a, Z + b], [X + a + 1, Z + b], [X + a, Z + b + 1], [X + a + 1, Z + b + 1]); }
    const r = minRect(pts), fill = cells.length / (r.w * r.d);
    if (fill < 0.55) { why.fill++; continue; } if (r.d < 4 || (r.w / r.d > 6 && r.d < 8)) { why.thin++; continue; }
    const ux = Math.cos(r.yaw), uz = Math.sin(r.yaw), A = r.w / 2, B = r.d / 2;
    const ring = [[r.x - ux * A + uz * B, r.z - uz * A - ux * B], [r.x + ux * A + uz * B, r.z + uz * A - ux * B], [r.x + ux * A - uz * B, r.z + uz * A + ux * B], [r.x - ux * A - uz * B, r.z - uz * A + ux * B]];
    if (area(ring) < 0) ring.reverse();
    out.push({ id: 9e9 + i * 1e7 + j * 1e5 + out.length, ring, nodes: [], tags: { building: r.w * r.d < 160 ? 'house' : 'yes' }, lidar: true });
  }
  out.rasters = { h, pierce, rough, roof, taken, X, Z };
  if (process.env.DUMP) { const img = new Uint8Array(N * N); for (let k = 0; k < N * N; k++) img[k] = roof[k] ? 255 : taken[k] ? 60 : h[k] >= 2.5 ? 130 : 0; writeFileSync(process.env.DUMP + key + '.raw', img); }
  if (process.env.DEBUG) { let raised = 0, free = 0, rf = 0; for (let k = 0; k < N * N; k++) { if (h[k] >= 2.5) { raised++; if (!taken[k]) free++; } if (roof[k]) rf++; } console.log(key, { raised, free, roof: rf, kept: out.length, ...why }); }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Trees, from the same rasters: standing 3 m or more where the laser went on through (or the top is rough), clear of
// every building; the crowns found as everywhere (tools/line/chm.mjs crowns: a tree at each crown's top, overlapping
// crowns joined into clumps).
function lidarTrees(key, R, extra) {
  const { h, pierce, rough, roof, taken, X, Z } = R, N = SQ;
  const veg = new Uint8Array(N * N);
  const block = new Uint8Array(N * N);
  for (const b of extra) { const r = minRect(b.ring); for (let dz = -r.d / 2 - 1; dz <= r.d / 2 + 1; dz += 1) for (let dw = -r.w / 2 - 1; dw <= r.w / 2 + 1; dw += 1) {
    const x = r.x + Math.cos(r.yaw) * dw - Math.sin(r.yaw) * dz - X, z = r.z + Math.sin(r.yaw) * dw + Math.cos(r.yaw) * dz - Z;
    if (x >= 0 && z >= 0 && x < N && z < N) block[Math.floor(z) * N + Math.floor(x)] = 1;
  } }
  for (let k = 0; k < N * N; k++) if (h[k] >= 3 && !taken[k] && !roof[k] && !block[k] && (pierce[k] >= 0.5 || rough[k] >= 1.5)) veg[k] = 1;
  return crowns(h, veg, N, X, Z);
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
  const areas = [], streets = [], seen = new Set(), onStreet = new Set();
  const area = (id, ids, t) => {
    const cls = AREA.find(([f]) => f(t))?.[1]; if (!cls || seen.has(id) || isRoofGarden(t)) return; seen.add(id);   // (a roof garden is its building's roof: greenRoofs)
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
      // (one-way: its points with the traffic, an M line; tools/line/junctions.mjs, oneWay)
      const ow = oneWay(t);
      streets.push({ w: STREET[t.highway], pts: simplifyLine(ow < 0 ? [...pts].reverse() : pts, 1.2), ...(ow ? { ow: 1 } : {}) });
      for (const id of e.nodes) onStreet.add(id);
    }
  }
  // the traffic lights on those streets, inside the square
  const signals = [...onStreet].map(id => nodes.get(id)).filter(n => n?.tags && signalNode(n.tags)).map(n => toGame(n.lat, n.lon)).filter(([x, z]) => x >= x0 + 20 && x < x1 - 20 && z >= z0 + 20 && z < z1 - 20);
  // the big areas first, so a park's pond or a yard's car park draws over it
  areas.sort((a, b) => b.a - a.a);
  return { areas, streets, signals };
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
  // without the LIDAR (a long line's open country, by rule), a field's edge in Britain is a hedgerow seven times in ten
  // (seeded by where the edge starts), 1.4 to 2.6 m tall, where no building stands
  const byRule = !lidarSq && pack === 'GB';
  const ruled = (x, z, hh) => { const a0 = Math.floor(x - X), b0 = Math.floor(z - Z); if (a0 < 0 || b0 < 0 || a0 >= N || b0 >= N) return NaN; const k = b0 * N + a0; return taken?.[k] || roof?.[k] ? 0 : hh; };
  const out = [];
  for (const { pts, osm } of cands) {
    const seed = Math.round(pts[0][0] * 3.1 + pts[0][1] * 7.7), hh = byRule && !osm && hash(seed, 11) < 0.7 ? 1.4 + hash(seed, 12) * 1.2 : 0;
    // samples every STEP m along the line, in the square
    const smp = [];
    for (let k = 1; k < pts.length; k++) {
      const [ax, az] = pts[k - 1], [bx, bz] = pts[k], L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(L / STEP));
      for (let q = k > 1 ? 1 : 0; q <= n; q++) { const x = ax + (bx - ax) * q / n, z = az + (bz - az) * q / n; smp.push([x, z, byRule ? ruled(x, z, osm ? 2 : hh) : grows(x, z)]); }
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
    return 'P' + num(p.h * 10, 2) + num(p.lift * 10, 2) + 'f' + p.wall + (p.top === 'f' || p.top === 'm' || p.top === 'g' ? p.top : 'f') + ALPHA[p.flags] + p.kind + ALPHA[ring.length] + ring.map(([x, z]) => xz(x, z)).join('');
  })].join('\n');
}

// from bulk extracts: every square cut from them first (its box, as the API's map call is asked for it)
if (extracts.length) await prepareSquares({ pbfs: extracts, squares, dir: extractDir, squareOf: (lat, lon) => { const [x, z] = toGame(lat, lon); return `${Math.floor(x / SQ)}_${Math.floor(z / SQ)}`; }, bbox: k => { const [i, j] = k.split('_').map(Number), [n, w] = toLatLon(i * SQ, j * SQ), [s, e] = toLatLon((i + 1) * SQ, (j + 1) * SQ); return [w, s, e, n]; } });

// every roof garden in every square first, so a deck whose park runs over a square's edge has all of it
const allGardens = new Map();
for (const key of [...squares].sort()) for (const g of roofGardens(await osmSquare(key))) allGardens.set(g.id, g.ring);
let made = 0;
for (const key of [...squares].sort()) {
  setSquare(key);
  // the LIDAR only round the big stations of a line (levels of importance), where it covers the square at all
  lidarSq = lidarOn && lidarSquare(key);
  const els = await osmSquare(key); if (lidarSq) await loadRasters(key);
  const osm = buildings(key, els).map(withLod2), extra = lidarBuildings(key, osm, els), raw = [...osm, ...extra];
  // the trees: the LIDAR's where it's read, else the global canopy height map's (tools/line/chm.mjs), else OSM's by rule
  // (the open sea, where the map has no tile, or --canopy none)
  const grid = lidarSq || !canopyOn ? null : await canopyGrid({ x0: Number(key.split('_')[0]) * SQ - MARGIN, z0: Number(key.split('_')[1]) * SQ - MARGIN, n: SQ + 2 * MARGIN, toLatLon, cache: join(root, 'data/raw/canopy'), squareCache: canopyCache, name: key });
  const fromCanopy = !!grid;
  let trees = lidarSq ? lidarTrees(key, extra.rasters, extra) : fromCanopy ? null : osmTrees(key, els, osm);
  if (++made % 10 === 0) process.stdout.write(` ${made}/${squares.size} `);
  const described = raw.map(b => { const d = describe(b, paletteFor(key)); if (b.lidar) d.flags |= 8; return d; });
  if (process.env.NEWER) for (const d of described) if ((d.flags & 3) === 3 || d.canopy || d.on || d.top === 'g') console.log(`\n  ${key} ${d.id} ${d.tags.building} ${d.tags.name ?? ''} ${Math.round(area(d.ring))}m2 h${d.h} flags${d.flags} ${d.canopy ? 'canopy' : ''}`);
  const stood = standOn(described), green = greenRoofs(described, [...allGardens.values()]);
  const split = described.flatMap(d => d.house && d.fill < 0.8 && area(d.ring) < 320 ? splitHouse(d) : [d]);
  const pieces = join_(split);
  const cov = cover(key, els);
  rowKinds(pieces, cov.streets);
  if (fromCanopy) { const [ci, cj] = key.split('_').map(Number); trees = canopyTrees(grid, blockedCells(ci, cj, raw.map(b => b.ring.flat()), cov.streets.map(r => ({ w: r.w, pts: r.pts.flat() }))), ci, cj); canopyUsed++; }
  const chimneys = chimneysOf(key, els);
  const kinds = {}; for (const p of pieces) kinds[p.kind] = (kinds[p.kind] ?? 0) + 1;
  const n = { buildings: raw.length, fromLidar: extra.length, trees: trees.length, pieces: pieces.length, rects: pieces.filter(p => p.fill >= 0.8).length, joined: pieces.filter(p => p.joined).reduce((s, p) => s + p.joined, 0),
    parts: pieces.filter(p => p.part).length, wings: pieces.filter(p => p.wing).length, fronts: pieces.filter(p => p.flags & 48).length, chimneys: chimneys.length, kinds,
    levels: described.filter(b => !(b.flags & 3) && !b.canopy).length, newer: described.filter(b => (b.flags & 3) === 3).length, canopies: described.filter(b => b.canopy).length, stood, green, lidar: described.filter(b => (b.flags & 3) === 2).length, guessed: described.filter(b => (b.flags & 3) === 1).length, roofAssumed: described.filter(b => b.flags & 4).length };
  const head = { v: 3, square: key, rules: RULES, src: lidarSq ? 'OpenStreetMap (© OpenStreetMap contributors, ODbL) and the Environment Agency LIDAR Composite DSM and DTM 1 m (Open Government Licence), by tools/osm-to-world.mjs' : `OpenStreetMap (© OpenStreetMap contributors, ODbL), by tools/osm-to-world.mjs by rule (no LIDAR: heights from OSM or by what each building is, trees from ${fromCanopy ? CHM_SRC : 'OSM'}, the ${pack} palette)`, note: `${n.buildings} buildings (${n.fromLidar} outlined from the LIDAR where OSM has none, ${n.parts} pieces from OSM's building parts) as ${n.pieces} pieces (${n.joined} houses joined into rows, ${n.wings} back wings); walls from OSM's height or levels for ${n.levels}, the LIDAR for ${n.lidar}, guessed at 2 storeys for ${n.guessed}; ${n.newer} newer than the LIDAR (its surface model shows no building there: heights from OSM's levels or by what each is, flags 1 and 2 together); ${n.canopies} roofs on posts; ${n.stood} standing on another's roof; ${n.green} green roofs; roofs assumed for ${n.roofAssumed} (flags in each line); kinds from OSM's building tags, the rows and the size; the front towards the street for ${n.fronts}; ${n.chimneys} chimneys from OSM; ${n.trees} trees and clumps from ${lidarSq ? 'the LIDAR' : fromCanopy ? 'the canopy height map' : "OSM's trees and woods, by rule"}`, n };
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
  const coverLines = [...cov.areas.map(a => 'A' + a.cls + num(a.ring.length, 2) + pts(a.ring)), ...cov.streets.map(r => (r.ow ? 'M' : 'L') + num(r.w * 2, 1) + num(r.pts.length, 2) + pts(r.pts)),
    ...(cov.signals.length ? ['S' + cov.signals.map(([x, z]) => num(Math.round((x - TX) * 4), 2) + num(Math.round((z - TZ) * 4), 2)).join('')] : [])];
  n.areas = cov.areas.length; n.streets = cov.streets.length;
  // the roads on bridges (Q, each whole, where its middle is) and the waterways mapped as lines (W), by the rules
  // tools/line/junctions.mjs applies to squares already built
  { const [qi, qj] = key.split('_').map(Number), nodes = new Map(els.filter(e => e.type === 'node').map(e => [e.id, e]));
    const ways = els.filter(e => e.type === 'way' && e.tags).map(e => ({ tags: e.tags, pts: e.nodes.map(id => nodes.get(id)).filter(Boolean).map(nd => toGame(nd.lat, nd.lon)) })).filter(w => w.pts.length >= 2);
    const jx = squareJunctions(ways, qi, qj);
    coverLines.push(...jx.bridges.map(b => bridgeLine(b, qi, qj)), ...jx.waters.map(w => waterwayLine(w, qi, qj)));
    n.bridges = jx.bridges.length; n.waterways = jx.waters.length; }
  // OSM's fences and walls (tools/line/barriers.mjs: B lines), and where the canopy map stands in for the LIDAR the hedges
  // it shows along field edges with OSM's own, in place of Britain's by rule
  const bnodes = new Map(); for (const e of els) if (e.type === 'node') bnodes.set(e.id, e);
  const barrierWays = els.filter(e => e.type === 'way' && e.tags?.barrier).map(e => ({ tags: e.tags, pts: e.nodes.map(id => bnodes.get(id)).filter(Boolean).map(nd => toGame(nd.lat, nd.lon)) }));
  const barriers = squareBarriers(barrierWays, ...key.split('_').map(Number), SQ);
  let hedgeList = hedges(key, els, extra.rasters);
  if (fromCanopy) {
    const [ci, cj] = key.split('_').map(Number), fields = cov.areas.filter(a => a.cls === 'f').map(a => a.ring);
    hedgeList = [...barriers.hedges, ...canopyHedges(grid, blockedCells(ci, cj, raw.map(b => b.ring.flat()), cov.streets.map(r => ({ w: r.w, pts: r.pts.flat() }))), fields, ci, cj, MARGIN)];
  }
  // and by rule (no LIDAR in Britain), a hedgerow tree every 35 to 70 m along them, 9 to 15 m tall, clear of buildings
  if (!lidarSq && !fromCanopy && pack === 'GB') {
    const before = trees.length;
    for (const d of hedgeList) for (let k = 1; k < d.pts.length; k++) {
      const [ax, az] = d.pts[k - 1], [bx, bz] = d.pts[k], L = Math.hypot(bx - ax, bz - az);
      for (let q = 10 + hash(Math.round(ax * 5 + az * 3), 21) * 30; q < L; q += 35 + hash(Math.round(ax + q * 7), 22) * 35) {
        const x = ax + (bx - ax) * q / L, z = az + (bz - az) * q / L, sd = Math.round(x * 3 + z * 5);
        if (x >= si * SQ && x < (si + 1) * SQ && z >= sj * SQ && z < (sj + 1) * SQ && !trees.some(t => Math.abs(t.x - x) < 6 && Math.abs(t.z - z) < 6)) trees.push({ x, z, h: 9 + hash(sd, 23) * 6, r: 3 + hash(sd, 24) * 1.5 });
      }
    }
    n.hedgeTrees = trees.length - before; n.trees = trees.length;
  }
  const hedgeLines = hedgeList.map(d => 'H' + num(d.h * 10, 1) + num(d.pts.length, 2) + pts(d.pts));
  n.hedges = hedgeLines.length;
  // a tree's place every 1.25 m from 20 m before the square's corner, x and z in three characters together
  const treeText = treeLine(trees, si, sj, SQ);
  // a chimney: its place as a piece's, its height every 0.1 m and its foot's half width every 0.1 m
  const chimneyLine = 'C' + chimneys.map(c => num((c.x - TX) * 4, 2) + num((c.z - TZ) * 4, 2) + num(c.h * 10, 2) + num(c.r * 10, 1)).join('');
  const boundLines = barriers.bounds.map(b => boundLine(b, si, sj)); n.bounds = boundLines.length;
  const text = JSON.stringify(head) + '\n' + encode(key, pieces) + '\n' + treeText + '\n' + chimneyLine + '\n' + coverLines.join('\n') + '\n' + [...hedgeLines, ...boundLines].map(l => l + '\n').join('');
  writeFileSync(join(outDir, `${key}.txt`), text);
  console.log(`\n${key}: ${head.note}; ${(text.length / 1024).toFixed(1)} KB`);
}
if (canopyUsed && lineId) {
  // the credit CC BY asks for, on a region with its own credits (Greater Manchester's are the page's defaults, which carry it)
  const nf = join(root, 'src/data/network/network.json'), nn = JSON.parse(readFileSync(nf, 'utf8')), rg = nn.regions[JSON.parse(readFileSync(join(root, 'data/lines', lineId + '.json'), 'utf8')).region];
  if (rg?.credits && !rg.credits.includes(CHM_CREDIT)) { rg.credits = [...rg.credits, CHM_CREDIT]; writeFileSync(nf, JSON.stringify(nn, null, 1) + '\n'); }
  console.log(`trees from the canopy height map in ${canopyUsed} squares`);
}
if (lod2Used && lineId) {
  // the credit CC BY asks for, on the region
  const nf = join(root, 'src/data/network/network.json'), nn = JSON.parse(readFileSync(nf, 'utf8')), rg = nn.regions[JSON.parse(readFileSync(join(root, 'data/lines', lineId + '.json'), 'utf8')).region], c = 'Building heights and roofs: Bayerische Vermessungsverwaltung – www.geodaten.bayern.de (LoD2, CC BY 4.0: https://creativecommons.org/licenses/by/4.0/; combined with OpenStreetMap outlines, changes made).';
  if (rg && !(rg.credits ?? []).includes(c)) { rg.credits = [...(rg.credits ?? []), c]; writeFileSync(nf, JSON.stringify(nn, null, 1) + '\n'); }
  console.log(`LoD2 used for ${lod2Used} buildings`);
}
