#!/usr/bin/env node
// The skeleton builder (tier 0, docs/decisions/ADR-2026-11-29-tiers.md): every station and every passenger line of a
// country from OpenStreetMap in one unattended run, written compact into src/data/network/skeleton/ for the page to fold
// into the network (src/sim/skeleton.ts). No terrain, world or station detail: the real track (simplified), the
// stations at their chainage, line speeds, wires, gauge, tunnels and viaducts, and service patterns made up but
// realistic from the route relations. Built places and corridors win: a built place keeps its id and file, and a line
// all of whose stations a built corridor serves in order is left out.
//
//    node tools/build-network.mjs [--country GB] [--fetch | --cached]   (--fetch: fetch OSM again; --cached: only what's cached)
//
// 1. The stations: OSM's railway=station and halt in the country (Overpass), the national network's only (those with a
//    CRS code, or on National Rail or NI Railways), each with the ceremonial county (a lieutenancy area in Scotland,
//    a preserved county in Wales, a county in Northern Ireland) it stands in as its region; a built region of the same
//    name keeps its id (Greater Manchester is `manchester`).
// 2. The lines: OSM's route=train relations in the country, each a corridor: its stops matched to the stations (by
//    name, else the nearest within 400 m), its track the shortest way through its member ways from stop to stop
//    (straight across a gap the relation doesn't map), simplified to 3 m; the stations it runs through without
//    stopping, at their chainage; maxspeed (mph), electrified, gauge, tunnels and viaducts along it. A relation with
//    the same stops as another adds only its train.
// 3. The trains: a pattern per relation: its operator (as it is now), where it goes, the unit by rule from the country
//    and the wires (and fast for an intercity), run times from the line speeds and the unit, the trains an hour from
//    the relation's interval or the line's type, at minutes past the hour picked from its id.
// Overpass is reached through a public mirror (OVERPASS_URL to change it); the answers are cached in data/raw/skeleton/.
import { register } from 'tsx/esm/api';
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { root } from './osm-fetch.mjs';
import { COUNTRIES, OPERATOR_NOW, runTimes, slug, hash } from './line/core.mjs';

register();
const { encodeLine } = await import('../src/sim/skeleton.ts');

const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i < 0 ? d : args[i + 1]; };
const CC = opt('--country', 'GB'), country = COUNTRIES[CC];
const OVERPASS = process.env.OVERPASS_URL ?? 'https://maps.mail.ru/osm/tools/overpass/api/interpreter';
const raw = join(root, 'data/raw/skeleton'); mkdirSync(raw, { recursive: true });
const AREA = { GB: 'area["ISO3166-1"="GB"][admin_level=2]->.c;' }[CC];
if (!AREA || !country) { console.error(`no skeleton rules for ${CC} yet`); process.exit(1); }

async function overpass(name, q) {
  const f = join(raw, `${name}.json`);
  if (existsSync(f) && !args.includes('--fetch')) return JSON.parse(readFileSync(f, 'utf8')).elements;
  if (args.includes('--cached')) return [];
  for (let tries = 0; ; tries++) {
    const r = await fetch(OVERPASS, { method: 'POST', body: new URLSearchParams({ data: q }), headers: { 'user-agent': 'window-seat skeleton builder (polite, cached)' } });
    if (r.ok) { const t = await r.text(); writeFileSync(f, t); return JSON.parse(t).elements; }
    if (tries > 3) throw new Error(`Overpass ${r.status} for ${name}`);
    await new Promise(res => setTimeout(res, 30000 * (tries + 1)));
  }
}

const M = 111320, r5 = v => Math.round(v * 1e5) / 1e5;
const dist = (a, b) => Math.hypot((b[0] - a[0]) * M, (b[1] - a[1]) * M * Math.cos(a[0] * Math.PI / 180));

// ---------------------------------------------------------------------------------------------------------------
// 1. the stations and their regions
const stEls = await overpass('stations', `[out:json][timeout:900];${AREA}nwr[railway~"^(station|halt)$"](area.c)->.st;.st out tags center;
foreach.st->.s(.s out ids;.s is_in->.a;area.a[boundary=ceremonial]->.x;.x out tags;area.a[boundary=administrative][admin_level~"^(4|6)$"]->.d;.d out tags;);`);
const net = JSON.parse(readFileSync(join(root, 'src/data/network/network.json'), 'utf8'));
const NATIONAL = t => (t['ref:crs'] || /National Rail|NI Railways|Translink/i.test(`${t.network ?? ''};${t.operator ?? ''}`))
  && !['subway', 'light_rail', 'monorail', 'funicular', 'miniature', 'tram'].includes(t.station) && t['railway:preserved'] !== 'yes' && t.usage !== 'tourism'
  && !t.disused && !/^(disused|abandoned|proposed|construction)/.test(t.railway ?? '') && t.name;
const info = new Map(), areasOf = new Map();
let cur = null;
for (const e of stEls) {
  if (e.type === 'area') { if (cur) areasOf.get(cur).push(e.tags ?? {}); continue; }
  const key = `${e.type}/${e.id}`;
  if (e.tags) info.set(key, e); else { cur = key; areasOf.set(key, []); }
}
// the region by rule: in England the ceremonial county, else (where OSM maps none there, as round Manchester) the
// combined authority, else the county; in Wales and Scotland the principal or council area; Northern Ireland as one
const admin5 = (await overpass('admin5', `[out:json][timeout:300];${AREA}rel[boundary=administrative][admin_level=5](area.c);out geom;`))
  .map(r => ({ name: r.tags?.name, segs: r.members.filter(m => m.role !== 'inner' && m.geometry).flatMap(m => m.geometry.slice(1).map((g, i) => [m.geometry[i], g])) }));
const inside = (segs, lat, lon) => { let c = false; for (const [a, b] of segs) if ((a.lat > lat) !== (b.lat > lat) && lon < (b.lon - a.lon) * (lat - a.lat) / (b.lat - a.lat) + a.lon) c = !c; return c; };
const regionName = (as, lat, lon) => {
  const nation = as.find(a => a.admin_level === '4')?.name ?? '', l6 = as.find(a => a.admin_level === '6' && a.name)?.name;
  if (/Northern Ireland/.test(nation)) return 'Northern Ireland';
  if (/Wales|Scotland|Alba/.test(nation)) return l6 ?? nation.replace(/^.*\/ */, '');
  const cer = as.find(a => a.boundary === 'ceremonial' && a.name)?.name;
  if (cer) return cer.replace(/ \(Ceremonial\)$/i, '');
  return admin5.find(a => a.name && inside(a.segs, lat, lon))?.name ?? l6 ?? 'England';
};
const builtRegionByName = new Map(Object.entries(net.regions).map(([id, r]) => [r.name, id]));
const builtPlaces = Object.entries(net.places);
const stations = [], byId = new Map(), usedIds = new Set(Object.keys(net.places));
for (const [key, e] of [...info.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
  const t = e.tags; if (!NATIONAL(t)) continue;
  const lat = e.lat ?? e.center?.lat, lon = e.lon ?? e.center?.lon; if (lat === undefined) continue;
  const rname = regionName(areasOf.get(key) ?? [], lat, lon);
  const region = builtRegionByName.get(rname) ?? slug(rname);
  // a built place: within 150 m, or 400 m with a name one contains the other of
  const sn = slug(t.name), b = builtPlaces.find(([id, p]) => { const d = dist([lat, lon], [p.lat, p.lon]), bn = slug(p.name); return net.regions[p.region] && p.kind === 'station' && (d < 150 || (d < 400 && (sn.includes(bn) || bn.includes(sn) || sn.includes(id)))); });
  let id = b?.[0];
  if (!id) { id = sn; if (usedIds.has(id)) id = `${sn}-${slug(t['ref:crs'] ?? rname)}`; usedIds.add(id); }
  const alt = [...new Set(['name:cy', 'name:gd', 'name:ga', 'official_name', 'alt_name'].map(k => t[k]).filter(n => n && n !== t.name).flatMap(n => n.split(';')))];
  const s = { id, built: !!b, name: b ? b[1].name : t.name, lat: r5(lat), lon: r5(lon), region: b ? b[1].region : region, regionName: b ? net.regions[b[1].region].name : rname, code: t['ref:crs'] ?? '', alt, osm: key, keyName: sn };
  if (byId.has(id)) continue;
  stations.push(s); byId.set(id, s);
}
// a station outside every county's boundary (Ryde Pier Head, out on its pier): the region of the nearest that isn't
const NATIONS = new Set(['England', 'Wales', 'Scotland', 'Elsewhere']);
for (const s of stations.filter(x => NATIONS.has(x.regionName) && !x.built)) {
  const n = stations.filter(x => !NATIONS.has(x.regionName)).sort((a, b) => dist([s.lat, s.lon], [a.lat, a.lon]) - dist([s.lat, s.lon], [b.lat, b.lon]))[0];
  if (n) { s.region = n.region; s.regionName = n.regionName; }
}
// one station, one place: OSM maps some twice (a station node and its Elizabeth line node, a copy left behind), so two
// within 400 m are one when they share a code, or a name, or one's other names hold the other's ("London Paddington",
// also "Paddington"); the one that knows both names is kept. Two stations whose names only overlap stay two (Catford
// and Catford Bridge, the St Budeaux pair: different lines' stations side by side).
const sameStation = (a, b) => dist([a.lat, a.lon], [b.lat, b.lon]) < 400 && ((a.code && a.code === b.code) || a.name === b.name || a.alt.includes(b.name) || b.alt.includes(a.name));
for (let i = 0; i < stations.length; i++) for (let j = i + 1; j < stations.length; j++) {
  const a = stations[i], b = stations[j]; if (a.built || b.built || !sameStation(a, b)) continue;
  const drop = b.alt.includes(a.name) && !a.alt.includes(b.name) ? a : b;
  stations.splice(stations.indexOf(drop), 1); byId.delete(drop.id); if (drop === a) { i--; break; } j--;
}
console.log(`${stations.length} stations (${stations.filter(s => s.built).length} built already)`);
// the settlement round each station, a size hint for the town the scenery draws: OSM's nearest place node (city or
// town within 4 km, suburb, village or hamlet within 1.5 km, the biggest kind first) and its population where tagged
const KINDS = ['city', 'town', 'suburb', 'village', 'hamlet'], REACH = { city: 4000, town: 4000, suburb: 1500, village: 1500, hamlet: 1500 };
const settlements = [];
for (const k of KINDS) for (const e of await overpass(`places-${k}`, `[out:json][timeout:600];${AREA}node[place=${k}](area.c);out qt;`)) settlements.push({ kind: k, lat: e.lat, lon: e.lon, pop: parseInt(String(e.tags?.population ?? '').replace(/[, ]/g, ''), 10) || 0 });
const SG = 0.05, sgrid = new Map();
for (const p of settlements) { const key = `${Math.floor(p.lat / SG)},${Math.floor(p.lon / SG)}`; (sgrid.get(key) ?? sgrid.set(key, []).get(key)).push(p); }
const settlementOf = (lat, lon) => {
  const i0 = Math.floor(lat / SG), j0 = Math.floor(lon / SG), near = [];
  for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - 1; j <= j0 + 1; j++) for (const p of sgrid.get(`${i},${j}`) ?? []) { const d = dist([lat, lon], [p.lat, p.lon]); if (d <= REACH[p.kind]) near.push([p, d]); }
  // the biggest kind in reach, the nearest of that kind
  near.sort((a, b) => KINDS.indexOf(a[0].kind) - KINDS.indexOf(b[0].kind) || a[1] - b[1]);
  const p = near[0]?.[0]; return p ? (p.pop ? [p.kind, p.pop] : [p.kind]) : null;
};
for (const s of stations) s.settlement = settlementOf(s.lat, s.lon);
console.log(`${settlements.length} settlements; ${stations.filter(s => s.settlement).length} stations with one`);
// a grid of stations, for matching stops and the stations a line runs through
const G = 0.01, grid = new Map();
for (const s of stations) { const k = `${Math.floor(s.lat / G)},${Math.floor(s.lon / G)}`; (grid.get(k) ?? grid.set(k, []).get(k)).push(s); }
const near = (lat, lon, r) => {
  const out = [], i0 = Math.floor(lat / G), j0 = Math.floor(lon / G), n = Math.ceil(r / (G * M * 0.6));
  for (let i = i0 - n; i <= i0 + n; i++) for (let j = j0 - n; j <= j0 + n; j++) for (const s of grid.get(`${i},${j}`) ?? []) { const d = dist([lat, lon], [s.lat, s.lon]); if (d <= r) out.push([s, d]); }
  return out.sort((a, b) => a[1] - b[1]);
};

// ---------------------------------------------------------------------------------------------------------------
// 2. the lines
// the relations' ids, then their members in batches (one query for the whole country is too much for a public mirror)
const relIds = (await overpass('route-ids', `[out:json][timeout:300];${AREA}rel[type=route][route=train](area.c);out ids;`)).map(e => e.id).sort((a, b) => a - b);
const rEls = [];
for (let i = 0; i < relIds.length; i += 40) {
  const batch = relIds.slice(i, i + 40);
  rEls.push(...await overpass(`routes-${batch[0]}`, `[out:json][timeout:300];rel(id:${batch.join(',')})->.r;.r out body;way(r.r)->.w;.w out body geom qt;node(r.r)->.n;.n out body qt;`));
  process.stdout.write(`\rroutes ${Math.min(relIds.length, i + 40)}/${relIds.length}`);
}
process.stdout.write('\n');
const rels = rEls.filter(e => e.type === 'relation' && relIds.includes(e.id)).sort((a, b) => a.id - b.id);
const relSeen = new Set(); const rels2 = rels.filter(r => !relSeen.has(r.id) && relSeen.add(r.id));
const ways = new Map(rEls.filter(e => e.type === 'way').map(e => [e.id, e])), nodes = new Map(rEls.filter(e => e.type === 'node').map(e => [e.id, e]));
console.log(`${rels2.length} route relations, ${ways.size} ways, ${nodes.size} member nodes`);

const mph = v => { if (!v) return null; const m = String(v).match(/^(\d+(?:\.\d+)?)\s*(mph)?/); if (!m) return null; return m[2] ? +m[1] : Math.round(+m[1] / 1.609); };
const wired = t => t.electrified === undefined ? null : !['no', 'none'].includes(t.electrified);

/** A stop's station: one of that name within 1.5 km, else the nearest within 400 m. */
function stationOf(lat, lon, name) {
  const cands = near(lat, lon, 1500), sn = name && slug(name.replace(/\b(platform|platforms) .*$/i, ''));
  return (sn && cands.find(([s]) => s.keyName === sn || slug(s.name) === sn || sn.startsWith(s.keyName) || s.keyName.startsWith(sn))?.[0]) ?? cands.find(([, d]) => d <= 400)?.[0] ?? null;
}

/** A relation's member ways as a graph of nodes: neighbours with the metres and the way between. */
function graphOf(rel) {
  const adj = new Map(), pos = new Map();
  for (const m of rel.members) {
    if (m.type !== 'way' || /platform|stop/.test(m.role ?? '')) continue;
    const w = ways.get(m.ref); if (!w?.geometry || !w.nodes) continue;
    for (let i = 0; i < w.nodes.length; i++) {
      const g = w.geometry[i]; if (!g) continue; pos.set(w.nodes[i], [g.lat, g.lon]);
      if (i) { const a = w.nodes[i - 1], b = w.nodes[i], d = dist(pos.get(a), pos.get(b));
        (adj.get(a) ?? adj.set(a, []).get(a)).push([b, d, w.id]); (adj.get(b) ?? adj.set(b, []).get(b)).push([a, d, w.id]); }
    }
  }
  return { adj, pos };
}
/** The shortest way between two nodes of the graph: [node, way it came by] in order, or null. */
function shortest(g, from, to) {
  if (from === to) return [[from, null]];
  const best = new Map([[from, 0]]), prev = new Map(), heap = [[0, from]];
  const push = x => { heap.push(x); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= x[0]) break; heap[i] = heap[p]; i = p; } heap[i] = x; };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < (m === i ? last[0] : heap[m][0])) m = l; if (r < heap.length && heap[r][0] < (m === i ? last[0] : heap[m][0])) m = r; if (m === i) break; heap[i] = heap[m]; i = m; } heap[i] = last; } return top; };
  while (heap.length) {
    const [d, n] = pop(); if (d > (best.get(n) ?? Infinity)) continue;
    if (n === to) break;
    for (const [m, w, way] of g.adj.get(n) ?? []) { const e = d + w; if (e < (best.get(m) ?? Infinity)) { best.set(m, e); prev.set(m, [n, way]); push([e, m]); } }
  }
  if (!prev.has(to)) return null;
  const out = []; let n = to; while (n !== from) { const [p, way] = prev.get(n); out.unshift([n, way]); n = p; } out.unshift([from, null]);
  return out;
}
const nearestNode = (g, lat, lon) => { let b = null, bd = Infinity; for (const [n, p] of g.pos) { const d = dist([lat, lon], p); if (d < bd) { bd = d; b = n; } } return bd < 800 ? b : null; };

/** The stations along a relation's ways (within 60 m of its nodes), in order along the way between the two furthest
 *  apart. */
function lineStations(g) {
  const found = new Set(); let k = 0;
  for (const p of g.pos.values()) if (k++ % 3 === 0) for (const [s] of near(p[0], p[1], 60)) found.add(s);
  const st = [...found]; if (st.length < 2) return [];
  let a = st[0], b = st[1], far = -1;
  for (const x of st) for (const y of st) { const d = dist([x.lat, x.lon], [y.lat, y.lon]); if (d > far) { far = d; a = x; b = y; } }
  // the west or north end first, so the same line always comes out the same way round
  if (a.lon > b.lon) [a, b] = [b, a];
  const na = nearestNode(g, a.lat, a.lon), nb = nearestNode(g, b.lat, b.lon), path = na && nb ? shortest(g, na, nb) : null;
  if (!path) return [];
  const at = new Map(); let sAt = 0;
  path.forEach(([n], i) => { const p = g.pos.get(n); if (i) sAt += dist(g.pos.get(path[i - 1][0]), p); for (const [s] of near(p[0], p[1], 60)) if (!at.has(s)) at.set(s, sAt); });
  return [...at.entries()].sort((x, y) => x[1] - y[1]).map(([s]) => s);
}
/** Douglas-Peucker in metres, keeping the indices asked. */
function simplify(pts, tol, keepIdx) {
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1; for (const i of keepIdx) keep[i] = 1;
  const k = Math.cos(pts[0][0] * Math.PI / 180), xy = pts.map(([a, b]) => [b * M * k, a * M]);
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(); if (b - a < 2) continue;
    const [ax, ay] = xy[a], [bx, by] = xy[b], dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1;
    let far = -1, at = -1;
    for (let i = a + 1; i < b; i++) { const [px, py] = xy[i], t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2)), d = Math.hypot(px - ax - t * dx, py - ay - t * dy); if (d > far || keep[i]) { if (keep[i]) { far = Infinity; at = i; break; } far = d; at = i; } }
    if (far > tol) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  return keep;
}
/** Runs of a value along the line: [chainage, value] where it changes, a run shorter than `min` m taking the one before. */
function runs(vals, ss, min) {
  const out = [];
  for (let i = 0; i < vals.length; i++) { const v = vals[i]; if (v === null || v === undefined) continue; if (!out.length || out[out.length - 1][1] !== v) out.push([Math.round(ss[i]), v]); }
  if (!out.length) return out;
  out[0][0] = 0;
  return out.filter((r, i) => i === 0 || i === out.length - 1 || out[i + 1][0] - r[0] >= min || r[1] === out[i - 1][1]).filter((r, i, a) => i === 0 || r[1] !== a[i - 1][1]);
}

const kindOf = t => /high_speed/.test(t.service ?? '') || /Pendolino|Avanti|Azuma|LNER|Lumo/i.test(`${t.name} ${t.brand} ${t.operator}`) ? 'fast'
  : /long_distance|night/.test(t.service ?? '') || /Intercity|CrossCountry|Caledonian Sleeper|Night Riviera|TransPennine/i.test(`${t.name} ${t.brand} ${t.operator}`) ? 'long' : 'regional';
// who runs it: OSM's operator as it is now (an infrastructure manager named as operator gives way to the brand)
const opOf = t => { const o = [t.operator, t.brand].map(x => x?.split(';')[0].trim()).find(x => x && !/^Network Rail$/i.test(x)); return o ? OPERATOR_NOW[o] ?? o : 'National Rail'; };
const intervalOf = t => { const v = t.interval; if (!v) return null; const m = String(v).match(/^(?:(\d+):)?(\d+)/); if (!m) return null; const n = m[1] !== undefined ? +m[1] * 60 + +m[2] : +m[2]; return n >= 10 && n <= 120 ? n : null; };

const lines = new Map(), patterns = [], operators = {}, units = {}, skipped = { stops: 0, built: 0, tourism: 0, track: 0 };
const builtPaths = Object.values(net.corridors).flatMap(c => Object.values(c.paths).map(p => p.stations));
const withinBuilt = st => builtPaths.some(b => { let k = -1; return st.every(s => { const j = b.indexOf(s, k + 1); k = j; return j >= 0; }); });
let gaps = 0, lineRels = 0;
for (const rel of rels2) {
  const t = rel.tags ?? {};
  if (t.disused || t.state === 'proposed' || /tourism|heritage/.test(t.service ?? '') || t['railway:preserved'] === 'yes') { skipped.tourism++; continue; }
  // the stops, as stations, in order
  const stopM = rel.members.filter(m => /^stop/.test(m.role ?? '') && m.type === 'node');
  const platM = rel.members.filter(m => /^platform/.test(m.role ?? ''));
  const pts = (stopM.length >= 2 ? stopM : platM).map(m => {
    if (m.type === 'node') { const n = nodes.get(m.ref); return n && { lat: n.lat, lon: n.lon, name: n.tags?.name }; }
    const w = ways.get(m.ref); if (!w?.geometry) return null; const g = w.geometry, c = g.reduce((s, p) => [s[0] + p.lat / g.length, s[1] + p.lon / g.length], [0, 0]); return { lat: c[0], lon: c[1], name: w.tags?.name };
  }).filter(Boolean);
  const stops0 = [];
  for (const p of pts) { const s = stationOf(p.lat, p.lon, p.name); if (s && stops0[stops0.length - 1] !== s && !stops0.includes(s)) stops0.push(s); }
  const g = graphOf(rel); if (g.pos.size < 2) { skipped.track++; continue; }
  // a relation of a line with no stops (the Cumbrian Coast Line): every station along its ways, from the two furthest
  // apart, both ways
  let variants = [stops0];
  if (!pts.length) { const all = lineStations(g); variants = all.length >= 2 ? [all, [...all].reverse()] : []; if (all.length >= 2) lineRels++; }
  if (variants[0]?.length < 2 || !variants.length) { skipped.stops++; if (process.env.DEBUG) console.log('skip', rel.id, t.name, pts.length, pts.slice(0, 3).map(p => p.name)); continue; }
  for (const stops of variants) {
  // the track: stop to stop through the member ways
  const track = [], wayAt = [], stopIdx = [];
  for (let k = 0; k < stops.length; k++) {
    const s = stops[k], n = nearestNode(g, s.lat, s.lon);
    if (k === 0) { const p = n ? g.pos.get(n) : [s.lat, s.lon]; track.push(p); wayAt.push(null); stopIdx.push(0); s._n = n; continue; }
    const prevN = stops[k - 1]._n, path = prevN && n ? shortest(g, prevN, n) : null;
    if (path) for (const [node, way] of path.slice(1)) { track.push(g.pos.get(node)); wayAt.push(way); }
    else { gaps++; track.push(n ? g.pos.get(n) : [s.lat, s.lon]); wayAt.push(null); }
    stopIdx.push(track.length - 1); s._n = n;
  }
  for (const s of stops) delete s._n;
  // drop repeated points
  const P = [], W = [], idxMap = new Map();
  track.forEach((p, i) => { if (P.length && dist(P[P.length - 1], p) < 0.5) { idxMap.set(i, P.length - 1); return; } idxMap.set(i, P.length); P.push(p); W.push(wayAt[i]); });
  if (P.length < 2) { skipped.track++; continue; }
  const ss = [0]; for (let i = 1; i < P.length; i++) ss.push(ss[i - 1] + dist(P[i - 1], P[i]));
  const at = stopIdx.map(i => ss[idxMap.get(i)]);
  if (at.some((a, i) => i && a <= at[i - 1])) { skipped.track++; continue; }
  // the stations it runs through without stopping
  const passes = [], stopSet = new Set(stops);
  for (let i = 0; i < P.length; i += 1) {
    if (i && ss[i] - ss[i - 1] < 1 && i % 5) continue;
    for (const [s, d] of near(P[i][0], P[i][1], 60)) if (!stopSet.has(s) && !passes.some(x => x.s === s)) passes.push({ s, at: ss[i], d });
  }
  const all = [...stops.map((s, k) => ({ s, at: at[k], stop: true })), ...passes.filter(x => x.at > 0 && x.at < at[at.length - 1]).map(x => ({ s: x.s, at: x.at, stop: false }))].sort((a, b) => a.at - b.at);
  // two stations at one chainage (St Pancras's two nodes): a passed one gives way, a called one is moved on a metre
  for (let i = 1; i < all.length; i++) if (Math.round(all[i].at) <= Math.round(all[i - 1].at)) { if (!all[i].stop) { all.splice(i--, 1); continue; } if (!all[i - 1].stop) { all.splice(i - 1, 1); i--; continue; } all[i].at = Math.round(all[i - 1].at) + 1; }
  const stIds = all.map(x => x.s.id);
  if (new Set(stIds).size !== stIds.length) { skipped.track++; continue; }
  if (withinBuilt(stops.map(s => s.id))) { skipped.built++; continue; }
  // what's along it, from the ways
  const tag = i => ways.get(W[i])?.tags ?? {};
  const spd = W.map((w, i) => i ? mph(tag(i).maxspeed) : null), ele = W.map((w, i) => i ? wired(tag(i)) : null);
  const known = spd.filter(v => v), wiredLen = ele.reduce((s, v, i) => s + (v ? ss[i] - ss[i - 1] : 0), 0), total = ss[ss.length - 1];
  const isWired = wiredLen > 0.6 * total, kind = kindOf(t);
  const dflt = known.length ? Math.round(known.reduce((a, b) => a + b, 0) / known.length / 5) * 5 : (isWired ? 75 : 60);
  if (spd[1] === null) spd[1] = dflt;
  const speeds = runs(spd.map(v => v === null ? null : Math.max(15, Math.round(v / 5) * 5)), ss, 250);
  if (!speeds.length) speeds.push([0, dflt]);
  const electrified = runs(ele.map((v, i) => i ? (v ?? null) : null), ss, 250);
  const gauges = W.map((w, i) => +tag(i).gauge || 0).filter(Boolean), gauge = gauges.length ? gauges.sort((a, b) => gauges.filter(x => x === b).length - gauges.filter(x => x === a).length)[0] : 1435;
  const features = [];
  for (let i = 1; i < P.length; i++) {
    const tg = tag(i), k = tg.tunnel && tg.tunnel !== 'no' ? 'tunnel' : tg.bridge === 'viaduct' || (/viaduct/i.test(tg['bridge:name'] ?? tg.name ?? '') && tg.bridge && tg.bridge !== 'no') ? 'viaduct' : tg.bridge && tg.bridge !== 'no' ? 'bridge' : null;
    if (!k) continue;
    const name = k === 'tunnel' ? (tg['tunnel:name'] ?? (/tunnel/i.test(tg.name ?? '') ? tg.name : '') ?? '') : (tg['bridge:name'] ?? (/viaduct|bridge/i.test(tg.name ?? '') ? tg.name : '') ?? '');
    const last = features[features.length - 1];
    if (last && last.k === k && last.way === W[i] || last && last.k === k && Math.abs(last.to - ss[i - 1]) < 1 && (last.name === name || !name || !last.name)) { last.to = ss[i]; last.name ||= name; last.way = W[i]; continue; }
    features.push({ k, name, from: ss[i - 1], to: ss[i], way: W[i] });
  }
  const feats = features.filter(f => f.to - f.from >= (f.k === 'tunnel' ? 50 : f.k === 'viaduct' ? 40 : 120)).map(f => [f.k === 'bridge' ? 'viaduct' : f.k, f.name || (f.k === 'tunnel' ? 'Tunnel' : f.k === 'viaduct' ? 'Viaduct' : 'Bridge'), Math.round(f.from), Math.round(f.to)]);
  // the line: one per stopping sequence; the same stations as another relation adds only its train
  const key = stIds.join('>');
  let line = lines.get(key);
  if (!line) {
    const keep = simplify(P, 3, all.map(x => ss.indexOf(x.at)).filter(i => i >= 0));
    const kept = P.filter((_, i) => keep[i]);
    line = { key, stations: all, ids: stIds, first: stops[0], last: stops[stops.length - 1], osm: rel.id, km: Math.round(total / 100) / 10,
      body: { line: encodeLine(kept), speeds, ...(electrified.length ? { electrified } : {}), stations: all.map(x => [x.s.id, Math.round(x.at)]), ...(gauge !== 1435 ? { gauge } : {}), ...(feats.length ? { features: feats } : {}) },
      region: stops[0].region, name: `${stops[0].name} to ${stops[stops.length - 1].name}` };
    lines.set(key, line);
  }
  // the train
  const op = opOf(t), u = kind === 'fast' ? country.units.fast : isWired ? country.units.electric : country.units.diesel;
  const callIdx = stops.map(s => line.ids.indexOf(s.id));
  const callStops = callIdx.map((i, k) => ({ at: line.stations[i].at, dwell: k === callIdx.length - 1 ? 0 : 40 }));
  const times = runTimes(callStops, speeds, u);
  const calls = []; let prevDep = 0;
  callStops.forEach((_, k) => {
    if (k === 0) { calls.push([callIdx[0], -1, 0]); return; }
    const arr = Math.max(Math.ceil((times[k] - 10) / 60), prevDep + 1), dep = k < callStops.length - 1 ? arr + (k % 3 === 0 ? 1 : 0) : -1;
    calls.push([callIdx[k], arr, dep]); prevDep = dep;
  });
  const every = intervalOf(t) ?? (kind === 'regional' ? (isWired ? 30 : 60) : 60);
  const pid0 = slug(`${op}-${stops[0].name}-${stops[stops.length - 1].name}`);
  if (patterns.some(p => p.key === `${key}|${op}`)) continue;
  let pid = pid0; for (let n = 2; patterns.some(p => p.id === pid); n++) pid = `${pid0}-${n}`;
  const off = hash(pid) % every, minutes = []; for (let m = off; m < 60; m += every) minutes.push(m);
  const head = stops[stops.length - 1].name;
  patterns.push({ key: `${key}|${op}`, line, u, every, rel: rel.id, id: pid, operator: op, headsign: stops.find(s => slug(s.name) === slug(head))?.name ?? head, unit: u.unit, cars: u.cars, kind: kind === 'regional' ? 'regional' : 'intercity', calls,
    minutes, hours: kind === 'regional' ? [6, 23] : [7, 21],
    note: `From OpenStreetMap's route relation ${rel.id}${t.name ? ` (${t.name})` : ''}: who runs it, its stops and where it goes. The unit is by rule from the country and the wires (${isWired ? 'electrified' : 'not electrified'}${kind === 'fast' ? ', a fast train' : ''}), not checked for this line.` });
  operators[op] ??= { country: CC, lang: country.lang, staff: country.staff, note: 'From OpenStreetMap\'s route relations (the skeleton, tools/build-network.mjs).' };
  units[u.unit] ??= { cars: u.cars, note: 'By rule from the country and the wires (tools/line/core.mjs, COUNTRIES), from memory.' };
  }
}
console.log(`${lines.size} lines, ${patterns.length} patterns; skipped ${JSON.stringify(skipped)}; ${lineRels} relations without stops taken as all-stations lines; ${gaps} gaps crossed straight`);

// a train OSM names no operator for (a line's relation): the commonest operator of the trains calling at its stations
for (const p of patterns.filter(x => x.operator === 'National Rail')) {
  const mine = new Set(p.calls.map(c => p.line.ids[c[0]])), count = new Map();
  for (const q of patterns) if (q.operator !== 'National Rail') { const n = q.calls.filter(c => mine.has(q.line.ids[c[0]])).length; if (n >= 2) count.set(q.operator, (count.get(q.operator) ?? 0) + n); }
  const best = [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0];
  if (best) { p.operator = best; p.note += ` OSM names no operator: ${best}, the commonest at its stations.`; }
}
for (const p of patterns) operators[p.operator] ??= { country: CC, lang: country.lang, staff: country.staff, note: 'From OpenStreetMap\'s route relations (the skeleton, tools/build-network.mjs).' };
for (const k of Object.keys(operators)) if (!patterns.some(p => p.operator === k)) delete operators[k];

// ---------------------------------------------------------------------------------------------------------------
// a line OSM maps one way only (Scarborough, Looe): the other way by rule, its body the first's reversed (stored as a
// reference, `reverse`, in the same region's file) and its trains the same, their times run again the other way
/** Runs [from, value] along a line of length L, the other way round. */
const reverseRuns = (rs, L) => rs.map((r, i) => [Math.round(L - (rs[i + 1]?.[0] ?? L)), r[1]]).reverse().map((r, i) => (i ? r : [0, r[1]]));
let reversed = 0;
for (const l of [...lines.values()]) {
  const rkey = [...l.ids].reverse().join('>'); if (lines.has(rkey)) continue;
  const L = l.stations[l.stations.length - 1].at;
  const st = [...l.stations].reverse().map(x => ({ ...x, at: L - x.at }));
  const r = { key: rkey, stations: st, ids: st.map(x => x.s.id), first: l.last, last: l.first, osm: l.osm + 0.5, km: l.km, body: { reverse: l }, region: l.region, name: `${l.last.name} to ${l.first.name}`, speedsRev: reverseRuns(l.body.speeds, L) };
  lines.set(rkey, r); reversed++;
  for (const p of patterns.filter(x => x.line === l)) {
    const n = l.ids.length, callIdx = p.calls.map(c => n - 1 - c[0]).reverse();
    const callStops = callIdx.map((i, k) => ({ at: st[i].at, dwell: k === callIdx.length - 1 ? 0 : 40 })), times = runTimes(callStops, r.speedsRev, p.u);
    const calls = []; let prevDep = 0;
    callStops.forEach((_, k) => { if (k === 0) { calls.push([callIdx[0], -1, 0]); return; } const arr = Math.max(Math.ceil((times[k] - 10) / 60), prevDep + 1), dep = k < callStops.length - 1 ? arr + (k % 3 === 0 ? 1 : 0) : -1; calls.push([callIdx[k], arr, dep]); prevDep = dep; });
    const pid0 = slug(`${p.operator}-${r.first.name}-${r.last.name}`); let pid = pid0; for (let k = 2; patterns.some(x => x.id === pid); k++) pid = `${pid0}-${k}`;
    const off = hash(pid) % p.every, minutes = []; for (let m = off; m < 60; m += p.every) minutes.push(m);
    patterns.push({ ...p, key: `${rkey}|${p.operator}`, line: r, id: pid, headsign: r.last.name, calls, minutes, note: `${p.note} OSM has this line one way only (relation ${p.rel}): this is the other way, by rule.` });
  }
}
console.log(`${reversed} lines OSM maps one way only, run the other way too`);

// ---------------------------------------------------------------------------------------------------------------
// ids and twins, deterministic: by the first relation's id
const used = new Set(Object.keys(net.corridors));
const sorted = [...lines.values()].sort((a, b) => a.osm - b.osm);
for (const l of sorted) { const base = slug(`${l.first.name}-${l.last.name}`); let id = base; for (let n = 2; used.has(id); n++) id = `${base}-${n}`; used.add(id); l.id = id; }
const byKey = new Map(sorted.map(l => [l.ids.join('>'), l]));
for (const l of sorted) { const tw = byKey.get([...l.ids].reverse().join('>')); if (tw && tw !== l) l.twin = tw.id; }

// only the stations a line serves, and their regions
const served = new Set(sorted.flatMap(l => l.ids));
const places = stations.filter(s => served.has(s.id) && !s.built);
const regions = {};
for (const s of stations.filter(x => served.has(x.id))) {
  if (net.regions[s.region]) continue;
  const r = regions[s.region] ??= { name: s.regionName, country: CC, n: 0, lat: 0, lon: 0 };
  r.n++; r.lat += s.lat; r.lon += s.lon;
}
for (const r of Object.values(regions)) { r.origin = { lat: r5(r.lat / r.n), lon: r5(r.lon / r.n) }; delete r.n; delete r.lat; delete r.lon; }

const index = {
  version: 1,
  note: `The skeleton (tier 0) of ${CC}'s railway, by tools/build-network.mjs from OpenStreetMap (ODbL, © OpenStreetMap contributors): every national-network station a passenger line serves, and a corridor and its trains for every route=train relation. Made up but realistic timetables; units by rule. Regenerated, never edited by hand.`,
  countries: { [CC]: { lang: country.lang, date: '2026-11-28', start: '09:10', fare: { currency: country.currency, ...country.fare } } },
  regions: Object.fromEntries(Object.entries(regions).sort((a, b) => a[0].localeCompare(b[0]))),
  places: places.sort((a, b) => a.id.localeCompare(b.id)).map(s => [s.id, s.name, s.lat, s.lon, s.region, s.code, ...(s.alt.length || s.settlement ? [s.alt] : []), ...(s.settlement ? [s.settlement] : [])]),
  corridors: Object.fromEntries(sorted.map(l => [l.id, { name: l.name, region: l.region, stations: l.ids, km: l.km, osm: l.osm, ...(l.twin ? { twin: l.twin } : {}) }])),
  operators, units,
  patterns: patterns.sort((a, b) => a.id.localeCompare(b.id)).map(({ key, line, u, every, rel, ...p }) => ({ id: p.id, corridor: line.id, ...p })),
  announce: { 'en-GB': { board: 'Welcome aboard this {op} service to {to}. This train will call at {calls}.', next: 'The next station is {next}.', last: 'We will shortly be arriving at {next}, where this train terminates. Please take all your belongings with you. Thank you for travelling with {op}.', and: ' and ' } },
};
const out = join(root, 'src/data/network/skeleton'); rmSync(join(out, 'regions'), { recursive: true, force: true }); mkdirSync(join(out, 'regions'), { recursive: true });
writeFileSync(join(out, 'index.json'), JSON.stringify(index) + '\n');
const byRegion = new Map();
for (const l of sorted) (byRegion.get(l.region) ?? byRegion.set(l.region, {}).get(l.region))[l.id] = l.body.reverse ? { reverse: l.body.reverse.id } : l.body;
let bytes = 0;
for (const [r, corridors] of [...byRegion.entries()].sort()) { const t = JSON.stringify({ region: r, corridors }) + '\n'; bytes += t.length; writeFileSync(join(out, 'regions', `${r}.json`), t); }
const ib = JSON.stringify(index).length;
console.log(`wrote index ${(ib / 1024).toFixed(0)} KB (${index.places.length} places, ${Object.keys(index.corridors).length} corridors, ${index.patterns.length} patterns, ${Object.keys(index.regions).length} new regions), ${byRegion.size} region files ${(bytes / 1024).toFixed(0)} KB`);
