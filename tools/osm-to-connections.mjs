#!/usr/bin/env node
// Build a route's connections from OpenStreetMap and NaPTAN: the legs beyond the first train and the other ways to go,
// written beside the route as src/data/routes/<route>.connections.json and merged into it by src/sim/connections.ts
// (docs/DESIGN.md, Connections). For Stockport to Manchester Piccadilly:
//
// - the walk across Piccadilly from each of platforms 1 to 12 to platforms 13 and 14: the shortest way through OSM's
//   footways, corridors, steps and travelators, at the levels OSM tags them, with the concourse as a place (the station
//   building's outline, the shops and cafes by name, the travelators) for the page to draw;
// - the train on from platform 13 or 14 over the Castlefield corridor viaducts to Manchester Oxford Road: its track for
//   each platform (the shortest path through OSM's rail ways, resampled every 20 m), its line speeds and wires, the
//   viaducts and what they cross, Oxford Road's platforms and buildings, the neighbouring tracks; and the departures
//   from 13 and 14 over the next hour (illustrative, see TIMES_NOTE);
// - the 192 bus from Mersey Square in Stockport along the A6 to Piccadilly Gardens: its road (tools/osm-to-roads.mjs),
//   its stops from NaPTAN (each stop beside the road facing the way the bus goes), the walk there from Stockport
//   station through OSM's footways;
// - the rail replacement coach for a blocked line: Stockport station's Station Road stop, then the stop nearest each
//   station's road side, to Piccadilly, along the roads beside the line.
//
//    node tools/osm-to-connections.mjs [--write]
//
// OSM comes from the main API in small boxes into the git-ignored data/raw/ (tools/osm-fetch.mjs, osm-to-roads.mjs);
// NaPTAN's Greater Manchester stops (area 180) from the DfT's NaPTAN API into data/raw/naptan/180.csv.
import { register } from 'tsx/esm/api';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fetchBox, boxesAlong, boxAt, merge, root } from './osm-fetch.mjs';
import { streetsAlong, roadBetween } from './osm-to-roads.mjs';

register();
const { Track } = await import('../src/sim/route.ts');
const { toXZ, toLatLon } = await import('../src/sim/geo.ts');

const TODAY = '2026-11-28';
const SRC = `OpenStreetMap contributors (ODbL), main API, ${TODAY}, tools/osm-to-connections.mjs`;
const NAPTAN = `NaPTAN (Department for Transport, Open Government Licence v3.0), ${TODAY}`;
const base = JSON.parse(readFileSync(join(root, 'src/data/routes/stockport-piccadilly.json'), 'utf8'));
const O = base.origin;

// ---------------------------------------------------------------------------------------------------------------
// What the tool can't read from the map.
/** Where to fetch along the Castlefield corridor (only where, not the track): Ardwick to Deansgate. */
const CASTLE_GUIDE = [[53.4728, -2.2160], [53.4752, -2.2245], [53.4765, -2.2300], [53.4755, -2.2360], [53.4742, -2.2420], [53.4742, -2.2470], [53.4741, -2.2520]];
/** Manchester Piccadilly's minimum connection time: 15 minutes in the national timetable's interchange data, from
 *  memory (National Rail Enquiries' station page gives it). */
const MCT_PICCADILLY = 15;
/** The departures from platforms 13 and 14 westbound through Oxford Road. */
const DEPARTURES = [
  { dep: '09:31', platform: '14', operator: 'Northern', headsign: 'Liverpool Lime Street', unit: 'Class 195', cars: 2 },
  { dep: '09:36', platform: '13', operator: 'Transport for Wales', headsign: 'Llandudno', unit: 'Class 197', cars: 2 },
  { dep: '09:40', platform: '14', operator: 'Northern', headsign: 'Blackpool North', unit: 'Class 331', cars: 3 },
  { dep: '09:44', platform: '13', operator: 'TransPennine Express', headsign: 'Liverpool Lime Street', unit: 'Class 185', cars: 3 },
  { dep: '09:48', platform: '14', operator: 'Northern', headsign: 'Wigan North Western', unit: 'Class 331', cars: 3 },
  { dep: '09:53', platform: '13', operator: 'East Midlands Railway', headsign: 'Liverpool Lime Street', unit: 'Class 158', cars: 2 },
  { dep: '09:57', platform: '14', operator: 'Northern', headsign: 'Chester', unit: 'Class 195', cars: 2 },
  { dep: '10:02', platform: '13', operator: 'Northern', headsign: 'Liverpool Lime Street', unit: 'Class 195', cars: 2 },
  { dep: '10:06', platform: '14', operator: 'Transport for Wales', headsign: 'Chester', unit: 'Class 197', cars: 2 },
  { dep: '10:11', platform: '13', operator: 'Northern', headsign: 'Blackpool North', unit: 'Class 331', cars: 3 },
  { dep: '10:16', platform: '14', operator: 'TransPennine Express', headsign: 'Liverpool Lime Street', unit: 'Class 185', cars: 3 },
  { dep: '10:21', platform: '13', operator: 'Northern', headsign: 'Wigan North Western', unit: 'Class 331', cars: 3 },
];
const TIMES_NOTE = 'Illustrative, not a published timetable (none could be fetched here): the operators that run west from Piccadilly\'s platforms 13 and 14 through Oxford Road on a Saturday morning (Northern to Liverpool, Blackpool, Wigan and Chester; Transport for Wales to Llandudno and Chester; TransPennine Express and East Midlands Railway to Liverpool), from memory, every four or five minutes as the corridor is busy; which of 13 and 14 each uses alternates. Two to three minutes to Oxford Road, from memory. The units are from memory; the page draws a stand-in for any it has no model of.';
/** The 192: from Stockport's Mersey Square stop AA (Wellington Road North, northbound) to Piccadilly Gardens stop R. */
const BUS = {
  id: 'bus-192', route: '192', from: { atco: '1800SG09261' }, to: { atco: '1800EB13651' },
  guide: [[53.410662, -2.164402], [53.4250, -2.1735], [53.4440, -2.1920], [53.4580, -2.2010], [53.4710, -2.2230], [53.4770, -2.2300], [53.48095, -2.235646]],
  service: { operator: 'Stagecoach', network: 'Bee Network', route: '192', headsign: 'Manchester Piccadilly Gardens', vehicle: 'double-decker', lang: 'en-GB',
    note: 'The 192, Hazel Grove to Manchester along the A6 through Stockport, Levenshulme, Longsight and Ardwick, every few minutes through the day; a Bee Network route (Greater Manchester\'s franchised buses, yellow) run by Stagecoach since the Stockport franchise started in January 2025, all from memory. The stops it calls at and where it starts and ends here (Mersey Square, Piccadilly Gardens) are from memory too.' },
  first: '09:06', every: 7, last: '10:30',
  timesNote: 'Illustrative: a bus every seven minutes, the 192\'s daytime frequency from memory; the time between stops is the sim\'s, from the road\'s length, its speed limits, the signals and the stops.',
};
/** The rail replacement coach: Stockport's Station Road stop, then each station's road side, to Piccadilly. */
const REPLACEMENT = {
  id: 'rail-replacement', stops: [
    { place: 'stockport', atco: '1800SG15291', name: 'Stockport station, Station Road' },
    { place: 'heaton-chapel', near: [53.4259, -2.1793], name: 'Heaton Chapel station' },
    { place: 'levenshulme', near: [53.4449, -2.1930], name: 'Levenshulme station' },
    { place: 'piccadilly', atco: '1800EB07051', name: 'Manchester Piccadilly, Fairfield Street' },
  ],
  service: { operator: 'Rail replacement', route: 'Rail replacement', headsign: 'Manchester Piccadilly', vehicle: 'coach', lang: 'en-GB',
    note: 'A coach hired in for a blocked line, signed "Rail Replacement" in the window, calling at every station\'s road side as the real ones do (from memory). Where it stops at Heaton Chapel and Levenshulme is the NaPTAN bus stop nearest each station facing the coach\'s way; at Stockport the stop outside the station on Station Road; at Piccadilly the stop by the Fairfield Street entrance.' },
  every: 10,
};

/** Why the line might be blocked for the morning (made up but plausible, finishing "This is due to ..."); the odds,
 *  three mornings in a hundred, made up too. */
const BLOCKED_CAUSES = ['a broken-down train blocking the line at Heaton Norris', 'a landslip near Levenshulme', 'damage to the overhead electric wires between Stockport and Heaton Chapel', 'emergency engineering work on Stockport Viaduct'];

// ---------------------------------------------------------------------------------------------------------------
const xz = (lat, lon) => toXZ(lat, lon, O);
const r6 = v => +v.toFixed(6);
const ll = (x, z) => { const p = toLatLon(x, z, O); return [r6(p.lat), r6(p.lon)]; };
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const centroid = pts => ({ x: pts.reduce((a, p) => a + p.x, 0) / pts.length, z: pts.reduce((a, p) => a + p.z, 0) / pts.length });
function toSeg(p, a, b) { const ex = b.x - a.x, ez = b.z - a.z, L2 = ex * ex + ez * ez || 1, u = Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.z - a.z) * ez) / L2)); return { x: a.x + ex * u, z: a.z + ez * u }; }
function inPoly(p, poly) { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a.z > p.z) !== (b.z > p.z) && p.x < (b.x - a.x) * (p.z - a.z) / (b.z - a.z) + a.x) c = !c; } return c; }
function cross(a, b, c, d) {
  const r = { x: b.x - a.x, z: b.z - a.z }, q = { x: d.x - c.x, z: d.z - c.z }, den = r.x * q.z - r.z * q.x; if (Math.abs(den) < 1e-9) return null;
  const t = ((c.x - a.x) * q.z - (c.z - a.z) * q.x) / den, u = ((c.x - a.x) * r.z - (c.z - a.z) * r.x) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { x: a.x + r.x * t, z: a.z + r.z * t } : null;
}
/** Dijkstra over adj: Map node -> [[node, cost, tag]]. */
function shortest(adj, start, goals) {
  const goal = new Set(Array.isArray(goals) ? goals : [goals]);
  const D = new Map([[start, 0]]), prev = new Map(), done = new Set(), heap = [[0, start]];
  const push = (d, n) => { heap.push([d, n]); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  let end = null;
  while (heap.length) {
    const [d, u] = pop(); if (done.has(u)) continue; done.add(u); if (goal.has(u)) { end = u; break; }
    for (const [v, c, tag] of adj.get(u) ?? []) { const nd = d + c; if (nd < (D.get(v) ?? Infinity)) { D.set(v, nd); prev.set(v, [u, tag]); push(nd, v); } }
  }
  if (end === null) return null;
  const seq = [end], tags = []; while (seq[seq.length - 1] !== start) { const [u, tag] = prev.get(seq[seq.length - 1]); seq.push(u); tags.push(tag); }
  return { nodes: seq.reverse(), tags: tags.reverse(), cost: D.get(end) };
}

// ---- OSM along the corridor and round Piccadilly and Stockport ----
const lists = [];
for (const b of boxesAlong(CASTLE_GUIDE, 400, 280)) lists.push(await fetchBox(b, 'osm-conn'));
lists.push(await fetchBox(boxAt(53.4774, -2.2309, 500), 'osm-conn'));
for (const b of boxesAlong([[53.4058, -2.1628], [53.4085, -2.1638], [53.4107, -2.1644]], 400, 250)) lists.push(await fetchBox(b, 'osm-conn'));
const els = merge(lists);
const nodes = new Map(), ways = new Map();
for (const e of els) { if (e.type === 'node') nodes.set(e.id, e); else if (e.type === 'way') ways.set(e.id, e); }
const nxz = new Map(); for (const [id, n] of nodes) nxz.set(id, xz(n.lat, n.lon));
const P = id => nxz.get(id);
const outlineOf = w => w.nodes.map(P).filter(Boolean);
const ringOf = w => { const pts = outlineOf(w); return pts.length > 3 && w.nodes[0] === w.nodes[w.nodes.length - 1] ? pts.slice(0, -1) : pts; };

// ---- NaPTAN ----
async function naptan() {
  const dir = join(root, 'data/raw/naptan'), f = join(dir, '180.csv'); mkdirSync(dir, { recursive: true });
  if (!existsSync(f)) {
    const r = await fetch('https://naptan.api.dft.gov.uk/v1/access-nodes?dataFormat=csv&atcoAreaCodes=180');
    if (!r.ok) throw new Error(`NaPTAN said ${r.status}`);
    writeFileSync(f, await r.text());
  }
  const lines = readFileSync(f, 'utf8').split(/\r?\n/), head = parseCsv(lines[0]);
  const ix = k => head.indexOf(k), out = [];
  for (const line of lines.slice(1)) {
    if (!line) continue; const c = parseCsv(line);
    if (c[ix('Status')] !== 'active' || !/^(BCT|BCS)$/.test(c[ix('StopType')])) continue;
    out.push({ atco: c[ix('ATCOCode')], name: c[ix('CommonName')], indicator: c[ix('Indicator')], street: c[ix('Street')], bearing: c[ix('Bearing')], lat: +c[ix('Latitude')], lon: +c[ix('Longitude')] });
  }
  return out;
}
function parseCsv(line) { const out = []; let cur = '', q = false; for (let i = 0; i < line.length; i++) { const ch = line[i]; if (q) { if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; } else if (ch === '"') q = true; else if (ch === ',') { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out; }
const stops = await naptan();
const stopBy = atco => { const s = stops.find(x => x.atco === atco); if (!s) throw new Error(`no NaPTAN stop ${atco}`); return s; };
const BEARING = { N: 0, NE: 45, E: 90, SE: 135, S: 180, SW: 225, W: 270, NW: 315 };
const stopName = s => s.indicator && /^Stop /.test(s.indicator) ? `${s.name} (${s.indicator})` : s.name;

// =================================================================================================================
// 1. The train on from 13 and 14 to Oxford Road
// =================================================================================================================
const rail = [...ways.values()].filter(w => w.tags?.railway === 'rail');
const adjRail = new Map();
for (const w of rail) {
  const c0 = !w.tags.service ? 1 : w.tags.service === 'crossover' ? 2.5 : 8;
  for (let i = 1; i < w.nodes.length; i++) {
    const a = w.nodes[i - 1], b = w.nodes[i]; if (!P(a) || !P(b)) continue;
    const c = dist(P(a), P(b)) * c0;
    (adjRail.get(a) ?? adjRail.set(a, []).get(a)).push([b, c, w.id]); (adjRail.get(b) ?? adjRail.set(b, []).get(b)).push([a, c, w.id]);
  }
}
const stationNodes = [...nodes.values()].filter(n => n.tags?.railway === 'station');
const stationAt = name => { const n = stationNodes.find(n => n.tags.name === name); if (!n) throw new Error(`no station ${name}`); return n; };
const STATIONS = { piccadilly: stationAt('Manchester Piccadilly'), 'oxford-road': stationAt('Manchester Oxford Road'), deansgate: stationAt('Deansgate') };
const platformWays = [...ways.values()].filter(w => w.tags?.railway === 'platform' && !w.tags.tram && !w.tags.bus);
const platRef = w => w.tags.ref ?? (w.tags.name ?? '').replace(/^Platform\s*/i, '');
const platformsNear = (id, radius) => platformWays.filter(w => { const pts = outlineOf(w); return pts.length && dist(centroid(pts), P(STATIONS[id].id)) < radius; });
/** The running rail way nearest a platform's outline (the least mean distance from its points). */
function ownTrack(w) {
  const pts = ringOf(w); let best = null, bd = Infinity;
  for (const r of rail) {
    if (r.tags.service === 'siding') continue;
    const rp = r.nodes.map(P).filter(Boolean); if (rp.length < 2) continue;
    let sum = 0; for (const p of pts) { let m = Infinity; for (let i = 1; i < rp.length; i++) m = Math.min(m, dist(p, toSeg(p, rp[i - 1], rp[i]))); sum += m; }
    if (sum / pts.length < bd) { bd = sum / pts.length; best = r; }
  }
  return best;
}
const nearestNodeOn = (w, p) => w.nodes.reduce((a, b) => (P(b) && dist(P(b), p) < dist(P(a) ?? { x: 1e9, z: 1e9 }, p) ? b : a));
function nearestRailNode(p) { let best = null, bd = Infinity; for (const id of adjRail.keys()) { const d = dist(P(id), p); if (d < bd) { bd = d; best = id; } } return best; }

const picPlat = { 13: platformsNear('piccadilly', 400).find(w => platRef(w) === '13'), 14: platformsNear('piccadilly', 400).find(w => platRef(w) === '14') };
const oxPlats = platformsNear('oxford-road', 250);
const startNode = nearestRailNode(xz(53.4728, -2.2165));
const endNode = nearestRailNode(P(STATIONS.deansgate.id));
const BEFORE = 780, AFTER = 380;
function buildRun(pref) {
  const plat = picPlat[pref], own = ownTrack(plat), pc = centroid(ringOf(plat)), pn = nearestNodeOn(own, pc);
  // to Oxford Road: the run's own platform track there is the one the path reaches
  const a = shortest(adjRail, startNode, pn), b = shortest(adjRail, pn, endNode);
  if (!a || !b) throw new Error(`no rail path through platform ${pref}`);
  const pathNodes = [...a.nodes, ...b.nodes.slice(1)], pathWays = [...a.tags, ...b.tags];
  const dense = pathNodes.map(P), ds = [0]; for (let i = 1; i < dense.length; i++) ds.push(ds[i - 1] + dist(dense[i - 1], dense[i]));
  const sOnDense = p => { let best = Infinity, bs = 0; for (let i = 1; i < dense.length; i++) { const q = toSeg(p, dense[i - 1], dense[i]), d = dist(p, q); if (d < best) { best = d; bs = ds[i - 1] + dist(dense[i - 1], q); } } return bs; };
  const picS = (() => { const ss = ringOf(plat).map(sOnDense); return (Math.min(...ss) + Math.max(...ss)) / 2; })();
  // Oxford Road: the platform whose outline lies within 3.5 m of the path
  const oxCand = oxPlats.map(w => { const r = ringOf(w); const near = r.filter(p => { const s = sOnDense(p); const q = denseAt(s); return dist(p, q) < 3.5; }); return { w, near }; }).filter(c => c.near.length >= 2);
  function denseAt(s) { let i = 1; while (i < ds.length - 1 && ds[i] < s) i++; const t = (s - ds[i - 1]) / ((ds[i] - ds[i - 1]) || 1); return { x: dense[i - 1].x + (dense[i].x - dense[i - 1].x) * t, z: dense[i - 1].z + (dense[i].z - dense[i - 1].z) * t }; }
  if (!oxCand.length) throw new Error(`run via ${pref}: no Oxford Road platform beside the path`);
  oxCand.sort((x, y) => y.near.length - x.near.length);
  const ox = oxCand[0], oxSs = ox.near.map(sOnDense), oxS = (Math.min(...oxSs) + Math.max(...oxSs)) / 2;
  const s0 = picS - BEFORE, s1 = Math.min(ds[ds.length - 1], oxS + AFTER);
  const samples = []; for (let s = s0; s < s1 - 5; s += 20) samples.push(denseAt(s)); samples.push(denseAt(s1));
  const trackLL = samples.map(p => ll(p.x, p.z)), track = new Track(trackLL, O), L = track.length;
  const segs = [];
  for (let i = 1; i < pathNodes.length; i++) { const a0 = ds[i - 1] - s0, a1 = ds[i] - s0; if (a1 <= 0 || a0 >= L) continue; segs.push({ s0: Math.max(0, a0), s1: Math.min(L, a1), w: ways.get(pathWays[i - 1]), a: dense[i - 1], b: dense[i] }); }
  const mphOf = v => { if (!v) return null; const m = /^(\d+(?:\.\d+)?)\s*(mph)?/.exec(v.trim()); return m ? (m[2] ? +m[1] : Math.round(+m[1] / 1.609)) : null; };
  const speeds = []; for (const g of segs) { const v = mphOf(g.w.tags.maxspeed); if (v === null) continue; if (!speeds.length) speeds.push([0, v]); else if (speeds[speeds.length - 1][1] !== v) speeds.push([Math.round(g.s0), v]); }
  if (!speeds.length) speeds.push([0, 30]);
  const electrified = []; for (const g of segs) { const v = !!g.w.tags.electrified && g.w.tags.electrified !== 'no'; if (!electrified.length) electrified.push([0, v]); else if (electrified[electrified.length - 1][1] !== v) electrified.push([Math.round(g.s0), v]); }
  const refs = [...new Set(segs.map(g => g.w.tags['railway:track_ref'] ?? '?'))];
  return { pref, plat, own, ox, picAt: Math.round(BEFORE), oxAt: Math.round(oxS - s0), trackLL, track, L, segs, speeds, electrified, refs, pathNodes, pathWays,
    sOf: p => track.nearest(p.x, p.z).s, offOf: p => track.nearest(p.x, p.z).offset };
}
const runs = { 13: buildRun('13'), 14: buildRun('14') };
for (const r of Object.values(runs)) console.log(`via ${r.pref}: ${(r.L / 1000).toFixed(2)} km, ${r.trackLL.length} points, calls at ${r.picAt} and ${r.oxAt} (Oxford Road platform ${platRef(r.ox.w)}), refs ${r.refs.join(' ')}`);

// which side of the train each platform is, the train running towards Oxford Road
function platformDef(w, r, id) {
  const ring = ringOf(w), t = w.tags, own = ownTrack(w);
  const pd = { id, outline: ring.map(p => ll(p.x, p.z)), osm: `way/${w.id}` };
  for (const k of ['shelter', 'bench', 'lit', 'covered']) if (t[k] === 'yes') pd[k] = true;
  if (t.tactile_paving === 'yes') pd.tactile = true;
  const dRail = p => { let bd = Infinity; for (let i = 1; i < own.nodes.length; i++) { const a = P(own.nodes[i - 1]), b = P(own.nodes[i]); if (a && b) bd = Math.min(bd, dist(p, toSeg(p, a, b))); } return bd; };
  const ds = ring.map(dRail), m = Math.min(...ds);
  if (m < 3.5) {
    const near = ring.filter((p, i) => ds[i] < m + 1.2).sort((a, b) => r.sOf(a) - r.sOf(b));
    pd.edge = near.map(p => ll(p.x, p.z));
    const c = centroid(near), q = r.track.nearest(c.x, c.z), tp = r.track.at(q.s);
    // the platform's middle against its own track
    let rq = null, rb = Infinity; for (let i = 1; i < own.nodes.length; i++) { const a = P(own.nodes[i - 1]), b = P(own.nodes[i]); if (!a || !b) continue; const s = toSeg(c, a, b); if (dist(c, s) < rb) { rb = dist(c, s); rq = s; } }
    pd.side = (tp.dx * (c.z - rq.z) - tp.dz * (c.x - rq.x)) > 0 ? 'right' : 'left';
    if (own.tags['railway:track_ref']) pd.track = own.tags['railway:track_ref'];
  }
  pd.note = `${SRC}: way ${w.id}; its edge is the outline's points within 1.2 m of the nearest to its own track (way ${own.id}), and its side is worked out from the westbound run's track.`;
  return pd;
}

// ---- features along the run via 14 (the default): viaducts and what they cross, roads and canals under ----
const main = runs['14'];
const features = [];
{
  const under = [...ways.values()].filter(w => (w.tags?.highway || w.tags?.waterway || w.tags?.railway === 'light_rail' || w.tags?.railway === 'tram') && !w.tags.indoor && !(w.tags.bridge && w.tags.bridge !== 'no'));
  const label = w => w.tags.ref && w.tags.name ? `${w.tags.name} (${w.tags.ref})` : w.tags.name ?? w.tags.ref ?? (w.tags.waterway ? 'a canal' : w.tags.railway ? 'the Metrolink' : 'a street');
  const runsB = []; let cur = null;
  for (const g of main.segs) { const b = g.w.tags.bridge; if (b && b !== 'no') { if (cur && g.s0 - cur.s1 < 3) { cur.s1 = g.s1; cur.segs.push(g); } else runsB.push(cur = { s0: g.s0, s1: g.s1, segs: [g], w: g.w }); } else cur = null; }
  for (const r of runsB) {
    const beneath = [];
    for (const w of under) { const pts = w.nodes.map(P); for (let i = 1; i < pts.length; i++) { const c = pts[i - 1], d = pts[i]; if (!c || !d) continue; for (const g of r.segs) { const p = cross(g.a, g.b, c, d); if (p) beneath.push({ w, s: main.sOf(p), p }); } } }
    const names = [...new Set(beneath.filter(b => !b.w.tags.footway && !/footway|path|cycleway|steps|service/.test(b.w.tags.highway ?? '')).sort((a, b) => a.s - b.s).map(b => label(b.w)))];
    const len = r.s1 - r.s0, isVia = r.w.tags.bridge === 'viaduct' || len > 120;
    const named = r.w.tags['bridge:name'];
    const name = named ?? (names.length ? (isVia ? `Viaduct over ${names.slice(0, 3).join(', ')}${names.length > 3 ? ' and more' : ''}` : `Bridge over ${names.slice(0, 2).join(' and ')}`) : isVia ? 'Viaduct' : 'Underbridge');
    features.push({ id: `castlefield-under-${Math.round(r.s0)}`, kind: isVia ? 'viaduct' : 'bridge', name, from: Math.round(r.s0), to: Math.round(r.s1),
      ...(isVia && len > 200 ? { worth: true } : {}), detail: { crosses: names.join('; ') || 'nothing OSM marks', length: Math.round(len), osmBridge: r.w.tags.bridge, material: 'blue and red brick arches and iron spans' }, osm: `way/${r.w.id}`,
      note: `${SRC}: the run of the train's track tagged bridge=${r.w.tags.bridge} (way ${r.w.id}); what it crosses from the ways beneath. The corridor's brick arches and iron spans are the Manchester South Junction and Altrincham Railway's of 1849 (from memory).` });
    for (const b of beneath) {
      const t = b.w.tags; if (!(t.waterway === 'canal' || t.waterway === 'river' || /^(trunk|primary)$/.test(t.highway ?? ''))) continue;
      const fid = 'castlefield-' + (t.ref ?? t.name ?? 'crossing').toLowerCase().replace(/[^a-z0-9]+/g, '-'); if (features.some(f => f.id === fid)) continue;
      const at = ll(b.p.x, b.p.z);
      features.push({ id: fid, kind: t.waterway ? 'river' : 'road', name: label(b.w), from: Math.round(b.s), to: Math.round(b.s), at: { lat: at[0], lon: at[1] }, ...(t.waterway ? { worth: true } : {}), detail: { under: name, ...(t.highway ? { highway: t.highway } : { waterway: t.waterway }) }, osm: `way/${b.w.id}`, note: `${SRC}: way ${b.w.id} where it passes under ${name}.` });
    }
  }
  features.sort((a, b) => a.from - b.from);
}
const featureAt = r => Object.fromEntries(features.map(f => {
  if (f.from === f.to && f.at) { const s = Math.round(r.sOf(xz(f.at.lat, f.at.lon))); return [f.id, [s, s]]; }
  return [f.id, [Math.round(r.sOf(main.track.at(f.from))), Math.round(r.sOf(main.track.at(f.to)))]];
}));
// the neighbouring tracks: every rail way within 40 m of the run's track, less what the two runs run on
const lines = [];
{
  const onRun = new Set(); for (const r of Object.values(runs)) for (let i = 1; i < r.pathNodes.length; i++) { onRun.add(`${r.pathNodes[i - 1]},${r.pathNodes[i]}`); onRun.add(`${r.pathNodes[i]},${r.pathNodes[i - 1]}`); }
  for (const w of rail) {
    let run = [];
    const flush = () => { if (run.length > 1) { const t = w.tags, o = { points: run.map(p => ll(p.x, p.z)), osm: `way/${w.id}` }; if (t['railway:track_ref']) o.ref = t['railway:track_ref']; if (t.service) o.service = t.service; o.electrified = !!t.electrified && t.electrified !== 'no'; if (t.bridge && t.bridge !== 'no') o.bridge = true; lines.push(o); } run = []; };
    for (let i = 0; i < w.nodes.length; i++) {
      const p = P(w.nodes[i]); if (!p) { flush(); continue; }
      if (i > 0 && onRun.has(`${w.nodes[i - 1]},${w.nodes[i]}`)) { flush(); run.push(p); continue; }
      const q = main.track.nearest(p.x, p.z); if (Math.abs(q.offset) < 40 && q.s > 600 && q.s < main.L + 1) run.push(p); else { if (run.length && i > 0) run.push(p); flush(); }
    }
    flush();
  }
}

// ---- places: Oxford Road (platforms, buildings), Piccadilly's 13 and 14 sided for this leg ----
const places = {};
function structuresNear(id, radius) {
  const out = [], c0 = P(STATIONS[id].id);
  for (const w of ways.values()) {
    const t = w.tags; if (!t) continue; const pts = outlineOf(w); if (pts.length < 3 || dist(centroid(pts), c0) > radius) continue;
    let kind = null;
    if (t.building === 'roof') kind = +(t.height ?? 0) > 15 || t['roof:shape'] === 'round' ? 'shed' : 'canopy';
    else if (t.building === 'train_station') kind = 'building';
    if (!kind) continue;
    const st = { kind, osm: `way/${w.id}`, outline: ringOf(w).map(p => ll(p.x, p.z)) };
    if (t.name) st.name = t.name; if (t.height) st.height = parseFloat(t.height); if (t.min_height) st.minHeight = parseFloat(t.min_height);
    if (t['building:levels']) st.levels = +t['building:levels']; if (t['roof:shape']) st.roof = t['roof:shape']; if (t.layer) st.layer = +t.layer;
    st.note = `${SRC}: way ${w.id} (${Object.entries(t).filter(([k]) => /^(building|roof:shape|height|layer)$/.test(k)).map(([k, v]) => `${k}=${v}`).join(', ')}).`;
    out.push(st);
  }
  return out;
}
{
  const n = STATIONS['oxford-road'];
  places['oxford-road'] = { name: 'Manchester Oxford Road', lat: r6(n.lat), lon: r6(n.lon), lang: 'en-GB', osm: `node/${n.id}`,
    platforms: oxPlats.filter(w => ringOf(w).length > 2).map(w => platformDef(w, main, platRef(w) || `w${w.id}`)),
    structures: structuresNear('oxford-road', 160),
    note: 'Platforms and buildings from OSM. Oxford Road is the 1960 station on the viaduct with its curved timber roofs (conoid shells of laminated wood, listed Grade II), from memory; the page draws the roofs OSM maps.' };
  const pic = {};
  for (const ref of ['13', '14']) pic[ref] = platformDef(picPlat[ref], runs[ref], ref);
  const was = base.places.piccadilly.platforms.filter(p => p.id === '13' || p.id === '14');
  for (const p of was) if (p.side !== pic[p.id].side) console.warn(`platform ${p.id}: the base route sides it ${p.side}, this leg ${pic[p.id].side}`);
  places.piccadilly = { platforms: [pic['13'], pic['14']] };
}

// ---- the leg and its departures ----
const callsFor = (r, d) => [{ place: 'piccadilly', at: r.picAt, platform: d.platform, dep: d.dep }, { place: 'oxford-road', at: r.oxAt, platform: platRef(r.ox.w), arr: hhmmAdd(d.dep, 3) }];
function hhmmAdd(hm, m) { const [h, mm] = hm.split(':').map(Number), t = h * 60 + mm + m; return `${String(Math.floor(t / 60) % 24).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; }
const say = d => [
  { when: { board: true }, lang: 'en-GB', text: `Welcome aboard this ${d.operator} service to ${d.headsign}. Our next stop is Manchester Oxford Road.` },
  { when: { approach: 'oxford-road' }, lang: 'en-GB', text: `We are now approaching Manchester Oxford Road. Please mind the gap between the train and the platform.${d.operator === 'Northern' ? ' Change here for buses to the universities.' : ''}` },
];
const svcOf = d => ({ operator: d.operator, headsign: d.headsign, unit: d.unit, cars: d.cars, lang: 'en-GB', note: `${d.operator} to ${d.headsign}, from platform ${d.platform}: illustrative (the leg's times note). The ${d.unit} is from memory.` });
const runId = d => `castlefield-${d.dep.replace(':', '')}`;
const first = DEPARTURES[0], firstRun = runs[first.platform];
const trackNote = r => `${SRC}: the shortest path through OSM's rail ways from near Ardwick through Piccadilly's platform ${r.pref} (OSM way ${r.plat.id}, its own track way ${r.own.id}) to Deansgate, cut ${BEFORE} m before platform ${r.pref}'s middle and ${AFTER} m past Oxford Road's; track_refs ${r.refs.join(', ')}; every 20 m.`;
const services = DEPARTURES.map((d, i) => {
  const r = runs[d.platform], o = { id: runId(d), service: svcOf(d) };
  if (!i) return o;
  o.calls = callsFor(r, d); o.announcements = say(d);
  if (r !== firstRun) Object.assign(o, { track: r.trackLL, speeds: r.speeds, electrified: r.electrified, featureAt: featureAt(r), notes: { track: trackNote(r) } });
  return o;
});
const leg = {
  kind: 'rail', id: 'castlefield-to-oxford-road', from: 'piccadilly', to: 'oxford-road', service: svcOf(first),
  track: firstRun.trackLL, speeds: firstRun.speeds, electrified: firstRun.electrified, calls: callsFor(firstRun, first), passes: [], features: firstRun === main ? features : features.map(f => ({ ...f, from: featureAt(firstRun)[f.id][0], to: featureAt(firstRun)[f.id][1] })),
  announcements: say(first), services, lines,
  notes: { track: trackNote(firstRun), speeds: `${SRC}: maxspeed of the ways the track runs on, mph.`, electrified: `${SRC}: electrified on the ways the track runs on.`, times: TIMES_NOTE,
    calls: 'Stopping points: the middle of the platform edge beside the track at Piccadilly\'s 13 or 14 and at Oxford Road.', lines: `${SRC}: rail ways within 40 m of the track beyond Piccadilly, clipped there, less what the runs run on.` },
  note: 'From Piccadilly\'s through platforms 13 and 14 west over the Castlefield corridor\'s viaducts to Manchester Oxford Road; the departures every few minutes, so a missed connection means the next one.',
};

// =================================================================================================================
// 2. The walk across Piccadilly to 13 and 14, and the concourse
// =================================================================================================================
const picC = P(STATIONS.piccadilly.id);
// heights above platform level (OSM level 1 here: the platforms and the concourse): level 2, the bridge to 13 and 14
// and the mezzanine, 5 m up; level 0 the undercroft 4.5 m down; -1 the Metrolink 9 m down (all from memory)
const LEVEL_H = { '-1': -9, '0': -4.5, '1': 0, '1.5': 2.5, '2': 5 };
const levelH = l => LEVEL_H[String(l)] ?? 0;
const foot = [...ways.values()].filter(w => w.tags && /^(footway|corridor|steps|pedestrian|path|elevator)$/.test(w.tags.highway ?? '') && outlineOf(w).some(p => dist(p, picC) < 420));
const fadj = new Map(), nodeLevels = new Map();
for (const w of foot) {
  const lv = String(w.tags.level ?? '1').split(';'), conv = w.tags.conveying && w.tags.conveying !== 'no', steps = w.tags.highway === 'steps';
  const oneway = w.tags.oneway === 'yes' ? (w.tags.incline === 'down' ? 1 : 1) : 0;
  for (let i = 0; i < w.nodes.length; i++) {
    const id = w.nodes[i], h = lv.length > 1 ? (i === 0 ? levelH(lv[0]) : i === w.nodes.length - 1 ? levelH(lv[lv.length - 1]) : null) : levelH(lv[0]);
    if (h !== null && !(steps && lv.length === 1 && w.tags.level === undefined)) { const s = nodeLevels.get(id) ?? []; s.push(h); nodeLevels.set(id, s); }
  }
  for (let i = 1; i < w.nodes.length; i++) {
    const a = w.nodes[i - 1], b = w.nodes[i]; if (!P(a) || !P(b)) continue;
    // travelators count quicker; stairs slower; a one-way travelator or escalator only its own way
    const k = conv && !steps ? 0.55 : steps ? (conv ? 1.1 : 1.6) : w.tags.indoor === 'yes' || w.tags.level ? 1 : 1.25;
    const c = dist(P(a), P(b)) * k, tag = { w: w.id, conv, steps };
    (fadj.get(a) ?? fadj.set(a, []).get(a)).push([b, c, tag]);
    if (!oneway || !conv) (fadj.get(b) ?? fadj.set(b, []).get(b)).push([a, c, tag]);
  }
}
const nodeH = id => { const s = nodeLevels.get(id); if (!s || !s.length) return 0; return s.sort((a, b) => a - b)[Math.floor(s.length / 2)]; };
/** Footway nodes on a platform at platform level (inside its outline or within 4 m). */
function onPlatform(w) {
  const R = ringOf(w);
  return [...fadj.keys()].filter(id => Math.abs(nodeH(id)) < 0.5 && (inPoly(P(id), R) || Math.min(...R.map((p, i) => dist(P(id), toSeg(P(id), p, R[(i + 1) % R.length])))) < 4));
}
const picPlats = platformsNear('piccadilly', 400).filter(w => /^([1-9]|1[0-2])$/.test(platRef(w)));
const toThrough = { 13: onPlatform(picPlat[13]), 14: onPlatform(picPlat[14]) };
const paths = [];
for (const w of picPlats) {
  const ref = platRef(w), from = onPlatform(w); if (!from.length) { console.warn(`platform ${ref}: no footway on it`); continue; }
  for (const to of ['13', '14']) {
    let best = null;
    for (const x of from) { const r = shortest(fadj, x, toThrough[to]); if (r && (!best || r.cost < best.cost)) best = r; }
    if (!best) { console.warn(`no way on foot from ${ref} to ${to}`); continue; }
    // trim to the last node on the platform it leaves from
    let i0 = 0; for (let i = 0; i < best.nodes.length; i++) if (from.includes(best.nodes[i])) i0 = i;
    const ns = best.nodes.slice(i0), tags = best.tags.slice(i0);
    const points = ns.map(id => { const p = P(id); return [...ll(p.x, p.z), nodeH(id)]; });
    const steps = [], moving = [];
    tags.forEach((t, i) => { if (t.steps && !t.conv) steps.push(i); if (t.conv) moving.push(i); });
    const len = ns.reduce((a, id, i) => i ? a + dist(P(ns[i - 1]), P(id)) : 0, 0);
    paths.push({ from: ref, to, points, ...(steps.length ? { steps } : {}), ...(moving.length ? { moving } : {}),
      note: `${SRC}: the shortest way on foot (${Math.round(len)} m) through the station's footways, corridors, travelators and escalators (${[...new Set(tags.map(t => t.w))].join(', ')}); heights are above platform level from OSM's level tags (level 2 taken as 5 m up, from memory). moving lists the travelators and escalators.` });
  }
}
console.log(`piccadilly paths: ${paths.length} (${paths.map(p => `${p.from}->${p.to} ${p.points.length}`).join(', ')})`);
places.piccadilly.paths = paths;
places.piccadilly.mct = MCT_PICCADILLY;
// the concourse: the station building, the travelators, and the shops and cafes OSM places on platform level
{
  const bld = ways.get(137862323) ?? [...ways.values()].find(w => w.tags?.building === 'train_station' && /^Manchester Piccadilly/.test(w.tags.name ?? ''));
  const shopsAt = [...nodes.values()].filter(n => n.tags && (n.tags.shop || /^(cafe|fast_food|restaurant|pub|bar)$/.test(n.tags.amenity ?? '')) && n.tags.name && String(n.tags.level ?? '') === '1' && dist(P(n.id), picC) < 260)
    .map(n => ({ name: n.tags.name, kind: n.tags.shop ? 'shop' : n.tags.amenity, at: ll(P(n.id).x, P(n.id).z), osm: `node/${n.id}` }));
  const movers = foot.filter(w => w.tags.conveying && w.tags.conveying !== 'no').map(w => ({ kind: w.tags.highway === 'steps' ? 'escalator' : 'travelator', points: w.nodes.map(id => { const p = P(id); return [...ll(p.x, p.z), nodeH(id)]; }), osm: `way/${w.id}` }));
  const mezz = [...ways.values()].filter(w => w.tags?.building && w.tags.level === '2' && dist(centroid(ringOf(w)), picC) < 300).map(w => ({ name: w.tags.name ?? w.tags.description ?? 'Waiting area', outline: ringOf(w).map(p => ll(p.x, p.z)), minHeight: +(w.tags.min_height ?? 9), height: +(w.tags.height ?? 14), osm: `way/${w.id}` }));
  places.piccadilly.concourse = {
    outline: bld ? ringOf(bld).map(p => ll(p.x, p.z)) : [], height: bld ? +(bld.tags.height ?? 14.7) : 14.7, osm: bld ? `way/${bld.id}` : undefined,
    shops: shopsAt, movers, rooms: mezz,
    note: `${SRC}: the concourse is the station building (way ${bld?.id}: glass, 14.7 m); the shops and cafes are OSM's nodes on level 1 (platform and concourse level) with their names; the travelators and escalators OSM's conveying ways. Where the departure boards hang (over the concourse facing the platforms, and on the bridge to 13 and 14) is from memory.`,
  };
  console.log(`concourse: ${shopsAt.length} shops, ${movers.length} moving ways, ${mezz.length} rooms`);
}

// =================================================================================================================
// 3. The 192, the walk to it, and the rail replacement coach
// =================================================================================================================
const streets = await streetsAlong(BUS.guide);
const kLon = 111320 * Math.cos(O.lat * Math.PI / 180);
const bearingOf = (a, b) => (Math.atan2((b[1] - a[1]) * kLon, (b[0] - a[0]) * 111320) * 180 / Math.PI + 360) % 360;
/** The stops beside a road facing its way: within 22 m of it and pointing within 60 degrees of its direction there. */
function stopsAlong(road, pts, keep = () => true) {
  const tr = new Track(pts, O), out = [];
  for (const s of stops) {
    const p = xz(s.lat, s.lon), q = tr.nearest(p.x, p.z); if (Math.abs(q.offset) > 22 || q.s < 0 || q.s > tr.length) continue;
    const b = BEARING[s.bearing]; if (b === undefined) continue;
    const t = tr.at(q.s), dir = (Math.atan2(t.dx, -t.dz) * 180 / Math.PI + 360) % 360, diff = Math.abs(((b - dir + 540) % 360) - 180);
    if (diff > 60 || !keep(s)) continue;
    out.push({ s, at: Math.round(q.s), side: q.offset >= 0 ? 'right' : 'left' });
  }
  out.sort((a, b) => a.at - b.at);
  return out.filter((x, i) => !i || x.at - out[i - 1].at > 30 || x.s.name !== out[i - 1].s.name);
}
void bearingOf;
const busStops = [];
let busLeg;
{
  const A = stopBy(BUS.from.atco), B = stopBy(BUS.to.atco);
  const road = roadBetween(streets, A, B);
  const along = stopsAlong(road, road.points);
  for (const x of along) busStops.push({ name: stopName(x.s), naptan: x.s.atco, at: x.at, lat: r6(x.s.lat), lon: r6(x.s.lon), side: x.side, street: x.s.street });
  if (!busStops.length || busStops[0].naptan !== A.atco) busStops.unshift({ name: stopName(A), naptan: A.atco, at: 0, lat: r6(A.lat), lon: r6(A.lon), side: 'left', street: A.street });
  if (busStops[busStops.length - 1].naptan !== B.atco) busStops.push({ name: stopName(B), naptan: B.atco, at: road.length, lat: r6(B.lat), lon: r6(B.lon), side: 'left', street: B.street });
  busStops[0].at = 0; busStops[busStops.length - 1].at = road.length;
  console.log(`192: ${(road.length / 1000).toFixed(2)} km, ${road.points.length} points, ${busStops.length} stops, ${road.signals.length} signals; by ${road.names.join(', ')}`);
  busLeg = {
    kind: 'bus', id: BUS.id, from: 'mersey-square', to: 'piccadilly-gardens', service: BUS.service,
    road: road.points, speeds: road.speeds, signals: road.signals, bridges: road.bridges, stops: busStops,
    timetable: { first: BUS.first, every: BUS.every, last: BUS.last },
    notes: {
      road: `${SRC}: the quickest way by road from the first stop to the last for a bus (tools/osm-to-roads.mjs: main roads counted shorter, one-way streets kept the right way, the bus gate on Piccadilly open to it), by ${road.names.join(', ')}; every 15 m.`,
      stops: `${NAPTAN}: every active bus stop within 22 m of the road facing within 60 degrees of the bus\'s way; the first and last as named. Which the bus stops at on the day is the sim\'s, drawn from the seed (someone waiting, or the bell).`,
      speeds: `${SRC}: maxspeed on the ways the road takes, mph.`, signals: `${SRC}: the traffic signals the road passes (highway=traffic_signals nodes), metres along it.`,
      bridges: `${SRC}: where the road is carried on a bridge (bridge=* on its ways), metres along it: the page takes the road straight across between the bridge's ends.`, times: BUS.timesNote,
    },
    note: 'The 192 along the A6 from Mersey Square in Stockport to Piccadilly Gardens, on the top deck at the front.',
  };
}
// the walk from Stockport station to Mersey Square: the shortest way through OSM's footways and quiet streets
let busWalk;
{
  const A = stopBy('1800SG15291'), B = stopBy(BUS.from.atco);
  const ok = w => w.tags && /^(footway|pedestrian|path|steps|living_street|residential|service|unclassified|tertiary|secondary|primary|trunk|cycleway)$/.test(w.tags.highway ?? '') && w.tags.access !== 'private' && !w.tags.indoor;
  const sadj = new Map();
  for (const w of ways.values()) if (ok(w)) {
    const k = /footway|pedestrian|path|steps/.test(w.tags.highway) ? 1 : /trunk|primary/.test(w.tags.highway) && !w.tags.sidewalk ? 1.6 : 1.15;
    for (let i = 1; i < w.nodes.length; i++) { const a = w.nodes[i - 1], b = w.nodes[i]; if (!P(a) || !P(b)) continue; const c = dist(P(a), P(b)) * k; (sadj.get(a) ?? sadj.set(a, []).get(a)).push([b, c, w.id]); (sadj.get(b) ?? sadj.set(b, []).get(b)).push([a, c, w.id]); }
  }
  const near = p => { let best = null, bd = Infinity; for (const id of sadj.keys()) { const d = dist(P(id), p); if (d < bd) { bd = d; best = id; } } return best; };
  const pa = xz(A.lat, A.lon), pb = xz(B.lat, B.lon), r = shortest(sadj, near(pa), near(pb));
  if (!r) throw new Error('no walk from Stockport station to Mersey Square');
  const pts = [pa, ...r.nodes.map(P), pb];
  const steps = [], bridges = [];
  r.tags.forEach((id, i) => { const t = ways.get(id)?.tags ?? {}; if (t.highway === 'steps') steps.push(i + 1); if (t.bridge && t.bridge !== 'no') { const last = bridges[bridges.length - 1]; if (last && last[1] === i + 1) last[1] = i + 2; else bridges.push([i + 1, i + 2]); } });
  const len = pts.reduce((a, p, i) => i ? a + dist(pts[i - 1], p) : 0, 0);
  const streetsBy = [...new Set(r.tags.map(id => ways.get(id)?.tags.name).filter(Boolean))];
  console.log(`walk to Mersey Square: ${Math.round(len)} m by ${streetsBy.join(', ')}`);
  busWalk = { kind: 'walk', id: 'walk-to-mersey-square', from: 'stockport', to: 'mersey-square', path: pts.map(p => ll(p.x, p.z)), street: true, ...(steps.length ? { steps } : {}), ...(bridges.length ? { bridges } : {}), target: 'Mersey Square, stop AA',
    note: `${SRC}: the shortest way on foot from the stop outside Stockport station (Station Road) to Mersey Square stop AA through OSM's footways and streets (${streetsBy.join(', ')}), ${Math.round(len)} m; at street level, so the page sets it on the ground, and straight across between the ends of each bridge (bridges: point indices).` };
}
// the rail replacement coach
let replacementLeg;
{
  const pts = REPLACEMENT.stops.map(s => {
    if (s.atco) { const n = stopBy(s.atco); return { ...s, lat: n.lat, lon: n.lon, naptan: n.atco }; }
    return { ...s, lat: s.near[0], lon: s.near[1] };
  });
  const guide = pts.map(p => [p.lat, p.lon]);
  const more = await streetsAlong(guide), st2 = { nodes: new Map([...streets.nodes, ...more.nodes]), ways: new Map([...streets.ways, ...more.ways]) };
  // each stop between the ends: the NaPTAN stop nearest the station facing the coach's way
  const legs = [], road = { points: [], speeds: [], signals: [], bridges: [], names: [], length: 0 };
  const coachStops = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (!p.naptan) {
      const next = pts[i + 1], prev = pts[i - 1], dir = bearingOf([prev.lat, prev.lon], [next.lat, next.lon]);
      const cand = stops.filter(s => BEARING[s.bearing] !== undefined && Math.abs(((BEARING[s.bearing] - dir + 540) % 360) - 180) < 70)
        .map(s => ({ s, d: Math.hypot((s.lon - p.lon) * kLon, (s.lat - p.lat) * 111320) })).filter(c => c.d < 350).sort((a, b) => a.d - b.d);
      if (cand.length) { const s = cand[0].s; Object.assign(p, { lat: s.lat, lon: s.lon, naptan: s.atco, street: s.street }); }
    }
  }
  for (let i = 1; i < pts.length; i++) legs.push(roadBetween(st2, pts[i - 1], pts[i]));
  for (const [k, r] of legs.entries()) {
    const off = road.length, skip = k ? 1 : 0;
    road.points.push(...r.points.slice(skip));
    for (const [s, v] of r.speeds) if (!road.speeds.length || road.speeds[road.speeds.length - 1][1] !== v) road.speeds.push([Math.round(s + off), v]);
    road.signals.push(...r.signals.map(s => s + off)); road.bridges.push(...r.bridges.map(([a, b]) => [a + off, b + off]));
    for (const nm of r.names) if (road.names[road.names.length - 1] !== nm) road.names.push(nm);
    road.length += r.length;
  }
  // chainage of each stop from the joined road
  const tr = new Track(road.points, O);
  pts.forEach((p, i) => { const q = tr.nearest(...Object.values(xz(p.lat, p.lon))); coachStops.push({ name: p.name, place: p.place, ...(p.naptan ? { naptan: p.naptan } : {}), at: i === 0 ? 0 : i === pts.length - 1 ? Math.round(tr.length) : Math.round(q.s), lat: r6(p.lat), lon: r6(p.lon), side: 'left' }); });
  console.log(`replacement: ${(tr.length / 1000).toFixed(2)} km, stops ${coachStops.map(s => `${s.name} @${s.at}`).join(', ')}; by ${road.names.join(', ')}`);
  replacementLeg = {
    kind: 'bus', id: REPLACEMENT.id, from: 'stockport', to: 'piccadilly', replacement: true, service: REPLACEMENT.service,
    road: road.points, speeds: road.speeds, signals: road.signals, bridges: road.bridges, stops: coachStops, timetable: { every: REPLACEMENT.every },
    notes: { road: `${SRC}: the quickest way by road between each stop and the next (tools/osm-to-roads.mjs), by ${road.names.join(', ')}.`, stops: `${NAPTAN}, and the note on the service.` },
    note: 'The coach that replaces the trains when the line is blocked: from Stockport station along the roads beside the line, calling at each station\'s road side, to Piccadilly.',
  };
}
// the walks to and from the replacement coach, out of sight (the way through each station isn't mapped here)
const replaceWalks = [
  { kind: 'walk', id: 'walk-to-replacement', from: 'stockport', to: 'stockport', path: [], hidden: true, target: 'Rail replacement coaches, Station Road', minutes: 4, note: 'Down from the platform through the subway and out to the coaches on Station Road: out of sight, four minutes (from memory).' },
  { kind: 'walk', id: 'walk-from-replacement', from: 'piccadilly', to: 'piccadilly', path: [], hidden: true, target: 'Platforms 13 and 14', minutes: 6, note: 'In from the Fairfield Street entrance, up to the concourse and over to platforms 13 and 14: out of sight, six minutes (from memory).' },
];

// places for the bus stops
places['mersey-square'] = { name: busStops[0].name, lat: busStops[0].lat, lon: busStops[0].lon, lang: 'en-GB', naptan: busStops[0].naptan, note: `${NAPTAN}: stop ${busStops[0].naptan}.` };
places['piccadilly-gardens'] = { name: busStops[busStops.length - 1].name, lat: busStops[busStops.length - 1].lat, lon: busStops[busStops.length - 1].lon, lang: 'en-GB', naptan: busStops[busStops.length - 1].naptan, note: `${NAPTAN}: stop ${busStops[busStops.length - 1].naptan}.` };

const concourseWalk = { kind: 'walk', id: 'piccadilly-concourse', from: 'piccadilly', to: 'piccadilly', path: [], paths: 'piccadilly', target: 'platform',
  note: 'Across Piccadilly\'s concourse from the platform the first train came in at to the connection\'s platform, 13 or 14: the way is the place\'s paths (from OSM), chosen once the platforms are known.' };

const out = {
  note: `Built by tools/osm-to-connections.mjs from OpenStreetMap (© OpenStreetMap contributors, ODbL) and NaPTAN (Open Government Licence v3.0), ${TODAY}: the legs beyond the first train and the other ways to go, merged into stockport-piccadilly by src/sim/connections.ts. Each place, leg and stop says where it came from; anything from memory says so.`,
  route: 'stockport-piccadilly',
  places,
  blocked: { chance: 0.03, causes: BLOCKED_CAUSES },
  legs: [concourseWalk, leg, busWalk, busLeg, replaceWalks[0], replacementLeg, replaceWalks[1]],
  ways: [
    { id: 'train', name: 'Train to Piccadilly', blurb: 'The stopping train to Manchester Piccadilly', legs: ['northern-to-piccadilly'],
      replace: { legs: ['northern-to-piccadilly'], with: ['walk-to-replacement', 'rail-replacement'] } },
    { id: 'oxford-road', name: 'On to Oxford Road', blurb: 'Change at Piccadilly: across the concourse for a train on to Oxford Road', legs: ['northern-to-piccadilly', 'piccadilly-concourse', 'castlefield-to-oxford-road'],
      replace: { legs: ['northern-to-piccadilly', 'piccadilly-concourse'], with: ['walk-to-replacement', 'rail-replacement', 'walk-from-replacement'] } },
    // parked (the owner, 29 November 2026): trains and ferries first, buses later; the 192's legs stay but aren't offered
    { id: 'bus', name: 'The 192', blurb: 'Slower, but every few minutes', legs: ['walk-to-mersey-square', 'bus-192'], parked: true },
  ],
};

if (process.argv.includes('--write')) {
  const file = join(root, 'src/data/routes/stockport-piccadilly.connections.json');
  const text = JSON.stringify(out, null, 1).replace(/\[\s+(-?[\d.]+),\s+(-?[\d.]+)(?:,\s+(-?[\d.]+))?\s+\]/g, (m, a, b, c) => c !== undefined ? `[${a}, ${b}, ${c}]` : `[${a}, ${b}]`);
  JSON.parse(text); writeFileSync(file, text + '\n');
  console.log(`wrote ${file} (${(text.length / 1024).toFixed(0)} kB)`);
}
