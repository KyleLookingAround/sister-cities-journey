// The skeleton stations' platforms and buildings from OpenStreetMap (tools/line/skeleton-osm.mjs cuts them from each
// country's extract), for tools/build-network.mjs: every station a skeleton line serves gets its mapped platforms (an
// area's outline, or a platform line's edge, its number from ref, which track it serves where OSM names it, and its
// shelter, benches, lights, roof and tactile paving from the tags), its station buildings and the roofs over its
// platforms. The page's rule kit (src/sim/tier0.ts, dressStations) draws what isn't mapped. © OpenStreetMap
// contributors, ODbL.
//
//    stationParts(stations, feats, railsNear?)   { [station index]: SkeletonStationParts } (src/sim/types.ts) for the
//                                    stations given as { ix, lat, lon }, from the cut features; railsNear(lat, lon), the
//                                    running tracks near a point ([lat, lon] lines), tells a train shed by the one rule
//                                    (tools/line/sheds.mjs)
//
// A file a skeleton region (src/data/network/skeleton/platforms/<region>.json), the stations in it keyed by their place
// in the index; points are a Google encoded polyline at 1e-6 degrees, the first point from the station's own position.

import { overTracks, shedKind } from './sheds.mjs';

const M = 111320;
const NEAR = 300;          // m: a platform this near a station (its nearest point) is the station's, if no other is nearer
const BUILDING = 200;      // m: a station building this near
const ROOF = 2;            // m: a roof this near a platform of the station is over it
const SHELTER = 3;         // m: a shelter this near a platform stands on it
const SIMPLIFY = 0.3;      // m: outlines simplified to this
const MAX_LEN = 1200;      // m: a "platform" longer than this is a mapping slip (a whole yard's edge), left out
const EDGE_OF = 1.5;       // m: a platform line this near an area platform all along is its edge
const MAX_ST = 24;         // a station's structures at most, the nearest

/** [lat, lon] points to a Google encoded polyline at 1e-6 degrees, the first point from [lat0, lon0]. */
export function encode6(pts, lat0, lon0) {
  let out = '', pa = Math.round(lat0 * 1e6), po = Math.round(lon0 * 1e6);
  const put = v => { let x = v < 0 ? ~(v << 1) : v << 1; while (x >= 32) { out += String.fromCharCode((32 | (x & 31)) + 63); x >>>= 5; } out += String.fromCharCode(x + 63); };
  for (const [a, b] of pts) { const la = Math.round(a * 1e6), lo = Math.round(b * 1e6); put(la - pa); put(lo - po); pa = la; po = lo; }
  return out;
}

/** Douglas-Peucker on [lat, lon] points, tolerance in metres (a ring given open: its first and last points apart). */
function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  const k = Math.cos(pts[0][0] * Math.PI / 180), xy = pts.map(([a, b]) => [b * M * k, a * M]), keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [i, j] = st.pop(); let best = -1, bi = -1;
    const [ax, ay] = xy[i], [bx, by] = xy[j], dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1;
    for (let m = i + 1; m < j; m++) { const d = Math.abs((xy[m][0] - ax) * dy - (xy[m][1] - ay) * dx) / L; if (d > best) { best = d; bi = m; } }
    if (best > tol) { keep[bi] = 1; st.push([i, bi], [bi, j]); }
  }
  return pts.filter((_, m) => keep[m]);
}

/** A feature's rings or line as [lat, lon] points: a polygon's outer ring (not closed), else the line. */
function pointsOf(f) {
  const g = f.geometry;
  if (g.type === 'Point') return [[g.coordinates[1], g.coordinates[0]]];
  if (g.type === 'LineString') return g.coordinates.map(([x, y]) => [y, x]);
  const ring = g.type === 'Polygon' ? g.coordinates[0] : g.type === 'MultiPolygon' ? g.coordinates.reduce((a, p) => (p[0].length > a.length ? p[0] : a), []) : [];
  const r = ring.map(([x, y]) => [y, x]);
  if (r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1]) r.pop();
  return r;
}
const isArea = f => f.geometry.type === 'Polygon' || f.geometry.type === 'MultiPolygon';

/** m from point p to the nearest point of a polyline (closed when ring). */
function away(p, pts, ring) {
  const k = Math.cos(p[0] * Math.PI / 180), X = q => (q[1] - p[1]) * M * k, Y = q => (q[0] - p[0]) * M;
  if (pts.length === 1) return Math.hypot(X(pts[0]), Y(pts[0]));
  let best = Infinity; const n = ring ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length], ax = X(a), ay = Y(a), dx = X(b) - ax, dy = Y(b) - ay, L2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2)); best = Math.min(best, Math.hypot(ax + dx * t, ay + dy * t));
  }
  return best;
}
const lengthOf = pts => { let s = 0; for (let i = 1; i < pts.length; i++) s += Math.hypot((pts[i][0] - pts[i - 1][0]) * M, (pts[i][1] - pts[i - 1][1]) * M * Math.cos(pts[i][0] * Math.PI / 180)); return s; };
function inside(p, P) {
  let c = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a[0] > p[0]) !== (b[0] > p[0]) && p[1] < (b[1] - a[1]) * (p[0] - a[0]) / (b[0] - a[0]) + a[1]) c = !c; }
  return c;
}
/** m between two shapes (0 where one's point is inside the other area). */
function between(A, aRing, B, bRing) {
  let d = Infinity;
  for (const p of A) { if (bRing && B.length > 2 && inside(p, B)) return 0; d = Math.min(d, away(p, B, bRing)); }
  for (const p of B) { if (aRing && A.length > 2 && inside(p, A)) return 0; d = Math.min(d, away(p, A, aRing)); }
  return d;
}

const yes = v => v === 'yes' || v === 'designated';
/** A platform trains stop at: railway=platform, or a public_transport=platform for trains; not one only for trams,
 *  metros or buses, nor one disused. */
function railPlatform(t) {
  if (t.railway !== 'platform' && !(t.public_transport === 'platform' && (yes(t.train) || t.railway === 'platform'))) return false;
  if (yes(t.disused) || yes(t.abandoned) || t.construction) return false;
  if (!yes(t.train) && (yes(t.tram) || yes(t.subway) || yes(t.light_rail) || yes(t.bus) || yes(t.monorail))) return false;
  if (t.highway === 'platform' || t.highway === 'bus_stop') return false;
  return true;
}
/** A platform's number as the station signs it: ref, local_ref or railway:platform:ref, ";" between an island's two
 *  ("1-2", "1 & 2", "Voies 3 & 4"), without the word for platform or track round it (Spår 3, Andén 2, 1° marciapiede). */
const WORD = /^(?:platform|plattform|bahnsteig|gleis|quai|voies?|binario|marciapiede|spår|spor|peron|perón|andén|anden|kolej|tor|track)\s+|\s+(?:marciapiede|bahnsteig)$/i;
function refOf(t) {
  let r = String(t.ref ?? t.local_ref ?? t['railway:platform:ref'] ?? t.platform_ref ?? '').trim().replace(/°/g, '');
  for (let k = 0; k < 2; k++) r = r.replace(WORD, '').trim();
  return r.replace(/^(\d+[a-z]?)\s*(?:-|&|:|\+|\bet\b|\bund\b|\bi\b|\be\b|\by\b)\s*(\d+[a-z]?)$/i, '$1;$2').replace(/\s*[;,/]\s*/g, ';');
}
const num = v => { const n = parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : undefined; };
// the flags of a platform entry (src/sim/types.ts, SkeletonPlatform)
const SHELTER_F = 1, BENCH_F = 2, LIT_F = 4, COVERED_F = 8, TACTILE_F = 16, LINE_F = 32, RULE_ID_F = 64;

/** The stations' platforms, buildings and roofs from the cut features (stationParts above). */
export function stationParts(stations, feats, railsNear = () => []) {
  // a feature once (a closed way comes as a line and as an area: the area kept)
  const byKey = new Map();
  for (const f of feats) {
    const p = f.properties, key = `${p['@type']}/${p['@id']}`, was = byKey.get(key);
    if (!was || (isArea(f) && !isArea(was))) byKey.set(key, f);
  }
  // the stations by cell (about a kilometre square), to find a feature's nearest
  const cell = (lat, lon) => `${Math.floor(lat * 100)},${Math.floor(lon * 60)}`, grid = new Map();
  for (const s of stations) { const k = cell(s.lat, s.lon); (grid.get(k) ?? grid.set(k, []).get(k)).push(s); }
  const nearest = (pts, ring, reach) => {
    const [la, lo] = pts[0]; let best = null, bd = reach;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const s of grid.get(`${Math.floor(la * 100) + i},${Math.floor(lo * 60) + j}`) ?? []) {
      const d = away([s.lat, s.lon], pts, ring); if (d < bd) { bd = d; best = s; }
    }
    return best;
  };
  // the running tracks under an outline, in metres from its first point (the shed rule)
  const over = pts => {
    const [la, lo] = pts[0], k = Math.cos(la * Math.PI / 180), xz = ([a, b]) => ({ x: (b - lo) * M * k, z: (la - a) * M });
    const rails = railsNear(la, lo); if (!rails.length) return false;
    return overTracks(pts.map(xz), rails.map(r => r.map(xz)));
  };
  const out = new Map(), partsOf = s => out.get(s.ix) ?? out.set(s.ix, { s, pf: [], st: [] }).get(s.ix);
  const roofs = [], shelters = [];
  for (const f of byKey.values()) {
    const t = f.properties, pts = pointsOf(f), area = isArea(f), osm = `${t['@type']}/${t['@id']}`;
    if (pts.length < 1) continue;
    if (railPlatform(t)) {
      if (pts.length < 2 || lengthOf(pts) > MAX_LEN) continue;
      const s = nearest(pts, area, NEAR); if (!s) continue;
      partsOf(s).pf.push({ t, pts: simplify(pts, SIMPLIFY), area, osm });
    } else if (t.building === 'train_station' && area) {
      const s = nearest(pts, true, BUILDING); if (!s) continue;
      partsOf(s).st.push({ kind: shedKind(t, over(pts)), t, pts: simplify(pts, SIMPLIFY), osm });
    } else if (t.building === 'roof' && area) {
      // a roof over the tracks is a train shed (the station's, if near one); another, a canopy over a platform below
      const k = shedKind(t, over(pts));
      if (k === 'shed') { const s = nearest(pts, true, BUILDING); if (s) partsOf(s).st.push({ kind: 'shed', t, pts: simplify(pts, SIMPLIFY), osm }); }
      else roofs.push({ t, pts, osm });
    }
    else if (t.amenity === 'shelter') shelters.push({ pts, area });
  }
  // a roof over a platform of a station is its canopy (a petrol station's isn't), a shelter on one gives it a shelter
  const pfCell = new Map();
  for (const e of out.values()) for (const p of e.pf) { p.ring = p.pts; const k = cell(p.pts[0][0], p.pts[0][1]); (pfCell.get(k) ?? pfCell.set(k, []).get(k)).push({ e, p }); }
  const pfNear = pts => { const [la, lo] = pts[0], r = []; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) r.push(...(pfCell.get(`${Math.floor(la * 100) + i},${Math.floor(lo * 60) + j}`) ?? [])); return r; };
  for (const r of roofs) {
    const hit = pfNear(r.pts).find(({ p }) => between(r.pts, true, p.ring, p.area) <= ROOF); if (!hit) continue;
    hit.e.st.push({ kind: 'canopy', t: r.t, pts: simplify(r.pts, SIMPLIFY), osm: r.osm });
  }
  for (const sh of shelters) for (const { p } of pfNear(sh.pts)) if (between(sh.pts, sh.area, p.ring, p.area) <= SHELTER) p.shelter = true;

  // each station's entries, its platforms numbered where OSM gives none (after the highest it gives, nearest first)
  const res = {};
  for (const e of out.values()) {
    // a line along one of the station's areas is that area's edge, mapped twice (Acharnes' islands and their edges)
    const areas = e.pf.filter(p => p.area);
    e.pf = e.pf.filter(p => p.area || !areas.some(q => p.pts.every(pt => (q.ring.length > 2 && inside(pt, q.ring)) || away(pt, q.ring, true) <= EDGE_OF)));
    // the structures nearest the station, a few dozen at most (a big interchange's every bus-station roof isn't wanted)
    if (e.st.length > MAX_ST) e.st = e.st.map(x => [away([e.s.lat, e.s.lon], x.pts, true), x]).sort((a, b) => a[0] - b[0]).slice(0, MAX_ST).map(x => x[1]);
  }
  for (const { s, pf, st } of out.values()) {
    const used = new Set(pf.map(p => refOf(p.t)).filter(Boolean));
    let next = 1; const free = () => { while (used.has(String(next))) next++; used.add(String(next)); return String(next); };
    const order = [...pf].sort((a, b) => away([s.lat, s.lon], a.ring, a.area) - away([s.lat, s.lon], b.ring, b.area));
    const p = order.map(x => {
      const t = x.t, ref = refOf(t), id = ref || free(), w = num(t.width);
      const flags = (x.shelter || yes(t.shelter) ? SHELTER_F : 0) | (yes(t.bench) ? BENCH_F : 0) | (yes(t.lit) ? LIT_F : 0) | (yes(t.covered) ? COVERED_F : 0)
        | (yes(t.tactile_paving) ? TACTILE_F : 0) | (x.area ? 0 : LINE_F) | (ref ? 0 : RULE_ID_F);
      const e = [id, encode6(x.pts, s.lat, s.lon), flags, x.osm], o = {}, h = num(t.height);
      if (t['railway:track_ref']) o.track = t['railway:track_ref'];
      if (w && !x.area) o.width = w;
      if (h !== undefined && h > 0 && h < 2) o.height = h;
      if (Object.keys(o).length) e.push(o);
      return e;
    });
    const sx = st.map(x => {
      const t = x.t, e = [x.kind, encode6(x.pts, s.lat, s.lon), x.osm], o = {};
      if (t.name && x.kind === 'building') o.name = t.name;
      const h = num(t.height), lv = num(t['building:levels']), mh = num(t.min_height);
      if (h !== undefined) o.height = h; if (lv !== undefined) o.levels = lv; if (mh !== undefined) o.minHeight = mh;
      if (t['roof:shape']) o.roof = t['roof:shape'];
      const rh = num(t['roof:height']); if (rh !== undefined) o.roofHeight = rh;
      const mat = t['roof:material'] ?? t['building:material']; if (mat) o.material = mat;
      if (Object.keys(o).length) e.push(o);
      return e;
    });
    res[s.ix] = { ...(p.length ? { p } : {}), ...(sx.length ? { s: sx } : {}) };
  }
  return res;
}

/** A cut file's features that could be a station's (platforms, station buildings, roofs, shelters), read a line at a
 *  time (a big country's cut holds every tagged node of its platforms too). */
export async function readParts(file) {
  const { createReadStream, existsSync } = await import('node:fs'), { createInterface } = await import('node:readline');
  if (!existsSync(file)) return [];
  const out = [], rl = createInterface({ input: createReadStream(file), crlfDelay: Infinity });
  for await (const l of rl) {
    if (l.length < 3 || !/"(railway|public_transport)":"platform"|"building":"(train_station|roof)"|"amenity":"shelter"/.test(l)) continue;
    out.push(JSON.parse(l.replace(/^\x1e/, '')));
  }
  return out;
}

/** Write src/data/network/skeleton/platforms/<region>.json (or `dir`'s, for the countries `only`) from the written skeleton (its index and places files) and
 *  every country's cut (data/raw/skeleton/<cc>/platforms.geojsonseq): the bytes each country's stations take. */
export async function writePlatformFiles(root, { dir, only } = {}) {
  const { readFileSync, readdirSync, writeFileSync, rmSync, mkdirSync, existsSync } = await import('node:fs'), { join } = await import('node:path');
  // (with --add, the build's own output for the new countries only: tools/line/skeleton-merge.mjs merges it)
  const sk = dir ?? join(root, 'src/data/network/skeleton'), idx = JSON.parse(readFileSync(join(sk, 'index.json'), 'utf8'));
  const stations = new Map();
  for (const f of readdirSync(join(sk, 'places'))) {
    const cc = f.replace('.json', ''), pf = JSON.parse(readFileSync(join(sk, 'places', f), 'utf8'));
    for (const [ix, lat, lon] of pf.places) if (!stations.has(ix)) stations.set(ix, { ix, lat, lon, cc: idx.regions[idx.regionIds[idx.stations[ix][2]]]?.country ?? cc, region: idx.regionIds[idx.stations[ix][2]] });
  }
  const all = [...stations.values()], raw = join(root, 'data/raw/skeleton'), parts = {}, railsNear = railIndex(join(sk, 'regions'), readdirSync, readFileSync, join);
  for (const d of readdirSync(raw).filter(d => existsSync(join(raw, d, 'platforms.geojsonseq')) && (!only || only.includes(d.toUpperCase()))).sort()) {
    const cc = d.toUpperCase(), feats = await readParts(join(raw, d, 'platforms.geojsonseq'));
    // (a country's cut against its own stations and its neighbours' near the border)
    const mine = all.filter(s => s.cc === cc || feats.length && near(s, feats));
    const got = stationParts(mine, feats, railsNear);
    // a station both sides of a border cut: the parts of the country it's in
    for (const [ix, e] of Object.entries(got)) if (!parts[ix] || stations.get(Number(ix)).cc === cc) parts[ix] = e;
    console.log(`${cc}: ${feats.length} features, ${Object.keys(got).length} stations with parts`);
  }
  const byRegion = new Map();
  for (const [ix, e] of Object.entries(parts)) { const r = stations.get(Number(ix)).region; (byRegion.get(r) ?? byRegion.set(r, {}).get(r))[ix] = e; }
  const out = join(sk, 'platforms'); rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
  const bytes = {};
  for (const [r, st] of [...byRegion.entries()].sort()) {
    const t = JSON.stringify({ region: r, note: 'Each skeleton station\'s platforms and buildings from OpenStreetMap (ODbL, © OpenStreetMap contributors), by tools/line/skeleton-platforms.mjs; the page draws by rule what isn\'t mapped. Regenerated, never edited by hand.', stations: Object.fromEntries(Object.entries(st).sort((a, b) => a[0] - b[0])) }) + '\n';
    writeFileSync(join(out, `${r}.json`), t);
    const cc = idx.regions[r]?.country ?? '?'; bytes[cc] = (bytes[cc] ?? 0) + t.length;
  }
  const n = cc => all.filter(s => s.cc === cc).length, w = cc => Object.keys(parts).filter(ix => stations.get(Number(ix)).cc === cc).length;
  console.log(`platforms: ${Object.keys(parts).length} of ${all.length} stations, ${byRegion.size} region files`);
  for (const [cc, b] of Object.entries(bytes).sort()) console.log(`  ${cc}: ${w(cc)} of ${n(cc)} stations, ${(b / 1024).toFixed(0)} KB`);
  return bytes;
}
/** The skeleton's running tracks (its lines' bodies, src/data/network/skeleton/regions/), by cell: railsNear(lat, lon)
 *  gives the pieces within a cell or so of a point, as [lat, lon] lines. */
function railIndex(dir, readdirSync, readFileSync, join) {
  const decode = s => { const out = []; let i = 0, lat = 0, lon = 0; const next = () => { let r = 0, sh = 0, b; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32); return r & 1 ? ~(r >> 1) : r >> 1; }; while (i < s.length) { lat += next(); lon += next(); out.push([lat / 1e5, lon / 1e5]); } return out; };
  const C = 0.01, key = (a, b) => `${Math.floor(a / C)},${Math.floor(b / C / 1.6)}`, grid = new Map();
  for (const f of readdirSync(dir)) for (const c of Object.values(JSON.parse(readFileSync(join(dir, f), 'utf8')).corridors)) {
    if (!c.line) continue;
    const pts = decode(c.line); let piece = [], k0 = null;
    for (const p of pts) { const k = key(p[0], p[1]); if (k !== k0 && piece.length) { piece.push(p); (grid.get(k0) ?? grid.set(k0, []).get(k0)).push(piece); piece = []; } piece.push(p); k0 = k; }
    if (piece.length > 1) (grid.get(k0) ?? grid.set(k0, []).get(k0)).push(piece);
  }
  return (lat, lon) => { const a = Math.floor(lat / C), b = Math.floor(lon / C / 1.6), out = []; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) out.push(...(grid.get(`${a + i},${b + j}`) ?? [])); return out; };
}

/** Whether a station is within a few kilometres of a country's cut (its border stations). */
const boxes = new WeakMap();
function near(s, feats) {
  let b = boxes.get(feats);
  if (!b) { b = [90, 180, -90, -180]; for (const f of feats) { const [la, lo] = pointsOf(f)[0] ?? []; if (la === undefined) continue; b[0] = Math.min(b[0], la); b[1] = Math.min(b[1], lo); b[2] = Math.max(b[2], la); b[3] = Math.max(b[3], lo); } boxes.set(feats, b); }
  return s.lat > b[0] - 0.05 && s.lat < b[2] + 0.05 && s.lon > b[1] - 0.05 && s.lon < b[3] + 0.05;
}

if (process.argv[1]?.endsWith('skeleton-platforms.mjs')) {
  const { root } = await import('../osm-fetch.mjs');
  await writePlatformFiles(root);
}
