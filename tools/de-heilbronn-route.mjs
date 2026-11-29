#!/usr/bin/env node
// Build the Heilbronn approach's route from OpenStreetMap: the last stretch of the Frankenbahn (DB line 4900) from
// Neckarsulm along the Neckar into Heilbronn Hauptbahnhof, the first region abroad. A copy of tools/osm-to-route.mjs
// with its ROUTE, RUNS, LANDMARKS and SECRETS set for Heilbronn, a new origin (the Hauptbahnhof's station node), and the
// few places where a German line differs: platforms OSM leaves without a ref take their track's railway:track_ref (the
// Gleis number), the arrival is a through station (the train stops at the platform's middle, the track runs on), the
// line speeds come in km/h (stored in mph like every route), and the words are German. Everything else, the rail
// graph, the shortest path, the bridges, signals and neighbouring tracks, is the same code: that is the point of the
// exercise (docs/DATA.md, Germany).
//
//    node tools/de-heilbronn-route.mjs            fetches what isn't cached in data/raw/, prints a summary
//    node tools/de-heilbronn-route.mjs --write    and writes src/data/routes/heilbronn-approach.json
import { register } from 'tsx/esm/api';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fetchBox, boxesAlong, boxAt, merge, root } from './osm-fetch.mjs';

register();
const { Track } = await import('../src/sim/route.ts');
const { toXZ, toLatLon } = await import('../src/sim/geo.ts');

const TODAY = '2026-11-28';
const SRC = `OpenStreetMap contributors (ODbL), main API, ${TODAY}, tools/de-heilbronn-route.mjs`;

// ---------------------------------------------------------------------------------------------------------------
// The route: what the tool can't read from the map.
const ROUTE = {
  id: 'heilbronn-approach', name: 'Neckarsulm to Heilbronn Hauptbahnhof',
  // the frame's origin: Heilbronn Hauptbahnhof's station node (OSM node 27385328); heights are metres above NHN
  // (DHHN2016), the German datum, as the LGL's terrain gives them
  origin: { lat: 49.14314, lon: 9.207664 }, date: TODAY, start: '10:20', lang: 'de-DE',
  leg: { id: 're8-to-heilbronn', from: 'neckarsulm', to: 'heilbronn-hbf' },
  /** How far before the departure platform's north end the track starts, so the approach is seen. */
  before: 420,
  /** How far the track runs on past the arrival platform (a through station), so the line ahead is drawn. */
  after: 350,
  /** Where to fetch: north of Neckarsulm, down the Neckar's east bank, over the river and into the Hauptbahnhof, every
   *  ~400 m, read off OSM's line 4900 (only where to fetch, not the track). */
  guide: [[49.1975, 9.2245], [49.1915, 9.2227], [49.1868, 9.2196], [49.1825, 9.2205], [49.1796, 9.2212], [49.1756, 9.2234], [49.1714, 9.2246], [49.1671, 9.2249], [49.1631, 9.2250], [49.1592, 9.2237], [49.1555, 9.2223], [49.1521, 9.2209], [49.1495, 9.2185], [49.1470, 9.2155], [49.1450, 9.2120], [49.1431, 9.2077], [49.1410, 9.2040], [49.1395, 9.2020]],
  stations: [
    { id: 'neckarsulm', osmName: 'Neckarsulm', radius: 200 },
    { id: 'neckarsulm-sued', osmName: 'Neckarsulm Süd', radius: 150 },
    { id: 'heilbronn-hbf', osmName: 'Heilbronn Hauptbahnhof', radius: 260 },
  ],
};
/** The train: keep is the railway:track_ref the train keeps to where it can (on line 4900 the running lines are
 *  numbered: at Neckarsulm 1 and 2, at the Hauptbahnhof its platform tracks); board and alight: the platform and its
 *  track. Times are made up but realistic (TIMES_NOTE). */
const RUNS = [
  {
    id: 're8-stuttgart', keep: ['1', '3'], board: { platform: '1', trackRef: '1' }, alight: { platform: '2;3', trackRef: '3' }, length: 74,
    service: { operator: 'Go-Ahead Baden-Württemberg', headsign: 'Stuttgart Hbf', unit: 'Stadler FLIRT 3', cars: 5, lang: 'de-DE', origin: 'Würzburg Hbf',
      note: 'From memory: the RE 8 Würzburg to Stuttgart over the Frankenbahn, run by Go-Ahead Baden-Württemberg since 2019 under the bwegt brand with five-car Stadler FLIRT 3 units (about 74 m), roughly every hour, some calling at Neckarsulm. Not checked against a timetable here.' },
    calls: ['neckarsulm', 'heilbronn-hbf'],
    times: { neckarsulm: { arr: '10:23', dep: '10:24' }, 'heilbronn-hbf': { arr: '10:30' } },
    announcements: [
      { when: { board: true }, text: 'Willkommen im RE 8 nach Stuttgart Hauptbahnhof. Nächster Halt: Heilbronn Hauptbahnhof.' },
      { when: { approach: 'heilbronn-hbf' }, text: 'Nächster Halt: Heilbronn Hauptbahnhof. Ausstieg in Fahrtrichtung {side}. Sie haben Anschluss an die Stadtbahn.' },
    ],
    announceNote: 'The automated German style from memory ("Nächster Halt", "Ausstieg in Fahrtrichtung links/rechts", the connections); the exit side is worked out from the arrival platform\'s side in the data, never written by hand. Not a recording.',
  },
];
const TIMES_NOTE = 'Made up but realistic, not a published timetable (none could be fetched here): a plausible late-morning RE 8 on Saturday 28 November 2026, about six minutes from Neckarsulm to Heilbronn Hauptbahnhof (from memory). Check against the real timetable before calling them real.';

/** Landmarks seen from the train: each from its OSM element, fetched in a box round `near`. */
const LANDMARKS = [
  { id: 'heizkraftwerk', name: 'Heizkraftwerk Heilbronn', osm: 'way/89183108', near: [49.1690, 9.2110, 700], worth: true, detail: { shape: 'power station', height: 250 },
    note: 'OSM way 89183108 (Heizkraftwerk Heilbronn, power=plant, wikidata Q318035): EnBW\'s coal-fired power station on the Neckar canal. Its tall chimney\'s 250 m is from memory, not survey.' },
  { id: 'experimenta', name: 'experimenta', osm: 'way/498688157', near: [49.1464, 9.2133, 300], worth: true, detail: { shape: 'museum', colour: 'glass' },
    note: 'OSM way 498688157 (experimenta, building=museum, wikidata Q14515904): the science centre on the Kraneninsel, its glass spiral building opened in 2019 (from memory).' },
  { id: 'hagenbucher', name: 'Hagenbucher', osm: 'way/34118435', near: [49.1464, 9.2133, 300], detail: { shape: 'silo', height: 25 },
    note: 'OSM way 34118435 (Hagenbucher, height 25, 6 levels): the old harbour warehouse beside the experimenta.' },
  { id: 'kilianskirche', name: 'Kilianskirche', osm: 'way/35445118', near: [49.1421, 9.2205, 300], worth: true, detail: { shape: 'church', height: 64, colour: 'sandstone' },
    note: 'OSM way 35445118 (Kilianskirche, wikidata Q878243): Heilbronn\'s Gothic church across the Neckar, its Renaissance west tower (1513 to 1529, by Hans Schweiner) about 64 m tall (from memory; LoD2 measures the building).' },
];

const SECRETS = [
  { id: 'kaethchen', name: 'Das Käthchen von Heilbronn', place: 'heilbronn-hbf', text: 'Heilbronn is Käthchen\'s town: Kleist\'s play of 1810 made the armourer\'s daughter famous, and the Käthchenhaus on the Marktplatz is named after her.',
    note: 'From memory: Heinrich von Kleist, Das Käthchen von Heilbronn oder Die Feuerprobe (1807 to 1808, first staged 1810); the Käthchenhaus on the Marktplatz carries her name.' },
  { id: 'kilian-tower', name: 'The Männle', leg: 're8-to-heilbronn', feature: 'kilianskirche', text: 'On the top of the Kilianskirche\'s tower stands the Männle, a stone soldier with a banner: one of the first Renaissance towers north of the Alps.',
    note: 'From memory (the "Männle" on the tower\'s lantern; the tower by Hans Schweiner, 1513 to 1529).' },
  { id: 'twinned', name: 'Twinned since 1982', place: 'heilbronn-hbf', text: 'Heilbronn and Stockport have been twin towns since 1982.', note: 'From the project notes: Heilbronn twinned with Stockport in 1982.' },
];

// ---------------------------------------------------------------------------------------------------------------
const O = ROUTE.origin;
const xz = (lat, lon) => toXZ(lat, lon, O);
const r6 = v => +v.toFixed(6);
const ll = (x, z) => { const p = toLatLon(x, z, O); return [r6(p.lat), r6(p.lon)]; };
const atLL = p => (([lat, lon]) => ({ lat, lon }))(ll(p.x, p.z));
const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// fetch
const lists = [];
for (const b of boxesAlong(ROUTE.guide, 600, 400)) lists.push(await fetchBox(b, 'osm-heilbronn'));
for (const l of LANDMARKS) lists.push(await fetchBox(boxAt(l.near[0], l.near[1], l.near[2]), 'osm-landmarks-de'));
const els = merge(lists);
const nodes = new Map(), ways = new Map();
for (const e of els) { if (e.type === 'node') nodes.set(e.id, e); else if (e.type === 'way') ways.set(e.id, e); }
const nxz = new Map(); for (const [id, n] of nodes) nxz.set(id, xz(n.lat, n.lon));
const P = id => nxz.get(id);
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const outlineOf = w => w.nodes.map(P).filter(Boolean);
const centroid = pts => ({ x: pts.reduce((a, p) => a + p.x, 0) / pts.length, z: pts.reduce((a, p) => a + p.z, 0) / pts.length });
const ringOf = w => { const pts = outlineOf(w); return pts.length > 3 && w.nodes[0] === w.nodes[w.nodes.length - 1] ? pts.slice(0, -1) : pts; };

// ---- geometry ----
function cross(a, b, c, d) {
  const r = { x: b.x - a.x, z: b.z - a.z }, q = { x: d.x - c.x, z: d.z - c.z }, den = r.x * q.z - r.z * q.x; if (Math.abs(den) < 1e-9) return null;
  const t = ((c.x - a.x) * q.z - (c.z - a.z) * q.x) / den, u = ((c.x - a.x) * r.z - (c.z - a.z) * r.x) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { x: a.x + r.x * t, z: a.z + r.z * t } : null;
}
function inPoly(p, poly) { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a.z > p.z) !== (b.z > p.z) && p.x < (b.x - a.x) * (p.z - a.z) / (b.z - a.z) + a.x) c = !c; } return c; }
function toSeg(p, a, b) { const ex = b.x - a.x, ez = b.z - a.z, L2 = ex * ex + ez * ez || 1, u = Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.z - a.z) * ez) / L2)); return { x: a.x + ex * u, z: a.z + ez * u }; }

// ---- the rail graph ----
const rail = [...ways.values()].filter(w => w.tags?.railway === 'rail');
function graph(keep) {
  const costOf = w => keep.includes(w.tags['railway:track_ref']) ? 1 : !w.tags.service ? 1.6 : w.tags.service === 'crossover' ? 2.5 : 8;
  const adj = new Map();
  for (const w of rail) for (let i = 1; i < w.nodes.length; i++) {
    const a = w.nodes[i - 1], b = w.nodes[i]; if (!P(a) || !P(b)) continue;
    const c = dist(P(a), P(b)) * costOf(w);
    (adj.get(a) ?? adj.set(a, []).get(a)).push([b, c, w.id]); (adj.get(b) ?? adj.set(b, []).get(b)).push([a, c, w.id]);
  }
  return adj;
}
/** The cheapest path between two rail nodes: its nodes and the way each step is on. */
function shortest(adj, start, goal) {
  const D = new Map([[start, 0]]), prev = new Map(), done = new Set(), heap = [[0, start]];
  const push = (d, n) => { heap.push([d, n]); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  while (heap.length) {
    const [d, u] = pop(); if (done.has(u)) continue; done.add(u); if (u === goal) break;
    for (const [v, c, wid] of adj.get(u) ?? []) { const nd = d + c; if (nd < (D.get(v) ?? Infinity)) { D.set(v, nd); prev.set(v, [u, wid]); push(nd, v); } }
  }
  if (start !== goal && !prev.has(goal)) throw new Error(`no rail path ${start} -> ${goal}`);
  const seq = [goal]; while (prev.has(seq[seq.length - 1]) && seq[seq.length - 1] !== start) seq.push(prev.get(seq[seq.length - 1])[0]);
  seq.reverse(); return { nodes: seq, ways: seq.slice(1).map(n => prev.get(n)[1]) };
}

// ---- stations and platforms ----
const stationNodes = [...nodes.values()].filter(n => n.tags?.railway === 'station' || n.tags?.railway === 'halt');
const place = {};
for (const s of ROUTE.stations) {
  const n = stationNodes.find(n => n.tags.name === s.osmName); if (!n) throw new Error(`no station ${s.osmName}`);
  place[s.id] = { ...s, node: n, p: P(n.id) };
}
// the Stadtbahn's street stops in front of the Hauptbahnhof are tagged platform too (light_rail, a highway): left out
const platformWays = [...ways.values()].filter(w => w.tags?.railway === 'platform' && !w.tags.tram && !w.tags.bus && !w.tags.light_rail && !w.tags.highway);
/** A platform's number: OSM's ref, else (as at Neckarsulm, where OSM has none) its own track's railway:track_ref, the
 *  Gleis number. */
const platRef = w => w.tags.ref ?? w.tags.local_ref ?? (() => { const pts = outlineOf(w); if (!pts.length) return ''; const r = nearestRail(centroid(pts), x => !!x.tags['railway:track_ref']); return r && r.d < 12 ? r.w.tags['railway:track_ref'] : ''; })();
const platformsAt = pl => platformWays.filter(w => { const pts = outlineOf(w); return pts.length && dist(centroid(pts), pl.p) < pl.radius; });
/** The nearest point of any rail way to p, and that way. */
function nearestRail(p, filter = () => true) {
  let bd = Infinity, best = null;
  for (const r of rail) { if (!filter(r)) continue; for (let i = 1; i < r.nodes.length; i++) { const a = P(r.nodes[i - 1]), b = P(r.nodes[i]); if (!a || !b) continue; const q = toSeg(p, a, b), d = dist(p, q); if (d < bd) { bd = d; best = { q, d, w: r, a, b }; } } }
  return best;
}
/** A platform's outline in game metres: OSM's area; or, for a platform OSM draws as a line (Heaton Chapel's), its
 *  edge put 1.68 m from its track's centre and 4.8 m deep beyond (The Commute's Heaton Chapel kit: side platforms 1.68 m
 *  outside the slow lines, 4.8 m wide, from photos), since the line's place across the platform isn't known. */
function platformOutline(w) {
  const pts = outlineOf(w), closed = w.nodes[0] === w.nodes[w.nodes.length - 1] && pts.length > 3;
  if (closed) return { ring: pts.slice(0, -1), closed };
  const r = nearestRail(centroid(pts), x => !x.tags.service);
  const inner = [], outer = [];
  for (const p of pts) { const q = nearestRail(p, x => x === r.w).q, d = dist(p, q) || 1, nx = (p.x - q.x) / d, nz = (p.z - q.z) / d;
    inner.push({ x: q.x + nx * 1.68, z: q.z + nz * 1.68 }); outer.push({ x: q.x + nx * 6.48, z: q.z + nz * 6.48 }); }
  return { ring: [...inner, ...outer.reverse()], closed };
}
/** The running line with this track_ref nearest a platform's middle. */
function trackBy(ref, near) {
  let best = null, bd = Infinity;
  for (const w of rail) { if (w.tags['railway:track_ref'] !== ref || w.tags.service === 'siding') continue;
    for (const id of w.nodes) { const p = P(id); if (!p) continue; const d = dist(p, near); if (d < bd) { bd = d; best = { w, node: id }; } } }
  return best;
}
const platformByRef = (pid, ref) => platformsAt(place[pid]).find(w => platRef(w) === ref);

// ---- one run: its path through the rail graph, resampled every 20 m ----
function buildRun(spec, boardRef) {
  const adj = graph(spec.keep);
  const boardPl = place[ROUTE.leg.from];
  const boardPlat = platformByRef(ROUTE.leg.from, boardRef), alightPlat = platformByRef(ROUTE.leg.to, spec.alight.platform);
  if (!boardPlat || !alightPlat) throw new Error(`${spec.id}: platform ${boardRef} or ${spec.alight.platform} not in OSM`);
  const boardTrack = trackBy(boardRef, centroid(outlineOf(boardPlat))), alightTrack = trackBy(spec.alight.trackRef, centroid(outlineOf(alightPlat)));
  // a through station: the path runs on from the arrival platform's track to the line's nearest node to the guide's end
  const nearestNode = (g, ok) => { let bd = Infinity, best = null; for (const w of rail) if (ok(w)) for (const id of w.nodes) { const p = P(id); if (p && dist(p, g) < bd) { bd = dist(p, g); best = id; } } return best; };
  const startNode = nearestNode(xz(...ROUTE.guide[0]), w => spec.keep.includes(w.tags['railway:track_ref']) || (!w.tags.service && w.tags.usage === 'main'));
  const endNode = nearestNode(xz(...ROUTE.guide[ROUTE.guide.length - 1]), w => !w.tags.service && w.tags.usage === 'main');
  if (process.env.DEBUG) console.log({ startNode, endNode, board: boardTrack.node, boardWay: boardTrack.w.id, boardPlat: boardPlat.id, alight: alightTrack.node, alightWay: alightTrack.w.id });
  const parts = [shortest(adj, startNode, boardTrack.node), shortest(adj, boardTrack.node, alightTrack.node), shortest(adj, alightTrack.node, endNode)];
  const pathNodes = [], pathWays = [];
  for (const [k, l] of parts.entries()) { pathNodes.push(...(k ? l.nodes.slice(1) : l.nodes)); pathWays.push(...l.ways); }
  const dense = pathNodes.map(P), ds = [0]; for (let i = 1; i < dense.length; i++) ds.push(ds[i - 1] + dist(dense[i - 1], dense[i]));
  const nearestDense = p => { let best = Infinity, bs = 0; for (let i = 1; i < dense.length; i++) { const q = toSeg(p, dense[i - 1], dense[i]), d = dist(p, q); if (d < best) { best = d; bs = ds[i - 1] + dist(dense[i - 1], q); } } return bs; };
  const sStart = Math.min(...outlineOf(boardPlat).map(nearestDense)) - ROUTE.before, sEnd = Math.min(ds[ds.length - 1], Math.max(...outlineOf(alightPlat).map(nearestDense)) + ROUTE.after);
  const denseAt = s => { let i = 1; while (i < ds.length - 1 && ds[i] < s) i++; const t = (s - ds[i - 1]) / ((ds[i] - ds[i - 1]) || 1); return { x: dense[i - 1].x + (dense[i].x - dense[i - 1].x) * t, z: dense[i - 1].z + (dense[i].z - dense[i - 1].z) * t }; };
  const samples = []; for (let s = sStart; s < sEnd - 5; s += 20) samples.push(denseAt(s)); samples.push(denseAt(sEnd));
  const trackLL = samples.map(p => ll(p.x, p.z)), track = new Track(trackLL, O), L = track.length;
  const segs = [];
  for (let i = 1; i < pathNodes.length; i++) { const s0 = ds[i - 1] - sStart, s1 = ds[i] - sStart; if (s1 <= 0 || s0 >= L) continue;
    segs.push({ s0: Math.max(0, s0), s1: Math.min(L, s1), w: ways.get(pathWays[i - 1]), a: dense[i - 1], b: dense[i], na: pathNodes[i - 1], nb: pathNodes[i] }); }
  const mphOf = v => { if (!v) return null; const m = /^(\d+(?:\.\d+)?)\s*(mph)?/.exec(v.trim()); return m ? (m[2] ? +m[1] : Math.round(+m[1] / 1.609)) : null; };
  const speeds = []; for (const g of segs) { const v = mphOf(g.w.tags.maxspeed); if (v === null) continue; if (!speeds.length) speeds.push([0, v]); else if (speeds[speeds.length - 1][1] !== v) speeds.push([Math.round(g.s0), v]); }
  const electrified = []; for (const g of segs) { const v = !!g.w.tags.electrified && g.w.tags.electrified !== 'no'; if (!electrified.length) electrified.push([0, v]); else if (electrified[electrified.length - 1][1] !== v) electrified.push([Math.round(g.s0), v]); }
  const refs = [...new Set(segs.map(g => g.w.tags['railway:track_ref'] ?? '?'))];
  return { spec, boardRef, boardPlat, alightPlat, boardTrack, alightTrack, pathNodes, pathWays, segs, trackLL, track, L, speeds, electrified, refs,
    sOf: p => track.nearest(p.x, p.z).s, offOf: p => track.nearest(p.x, p.z).offset };
}

const runs = [];
for (const spec of RUNS) {
  runs.push(buildRun(spec, spec.board.platform));
}
const main = runs[0];
for (const r of runs) console.log(`${r.alt ? r.alt.of + '-p' + r.boardRef : r.spec.id}: ${(r.L / 1000).toFixed(2)} km, ${r.trackLL.length} points, track_refs ${r.refs.join(' ')}`);

// ---- features, along the default run's track ----
const { segs, track, L, sOf, offOf, pathWays } = main;
const crossings = (w) => { const out = [], pts = w.nodes.map(P);
  for (let i = 1; i < pts.length; i++) { const c = pts[i - 1], d = pts[i]; if (!c || !d) continue;
    for (const g of segs) { if (Math.max(c.x, d.x) < Math.min(g.a.x, g.b.x) - 1 || Math.min(c.x, d.x) > Math.max(g.a.x, g.b.x) + 1) continue; const p = cross(g.a, g.b, c, d); if (p) out.push({ p, s: sOf(p), seg: g }); } }
  return out; };
const layer = w => +(w.tags?.layer ?? (w.tags?.bridge ? 1 : w.tags?.tunnel ? -1 : 0));
const bridgeOutlines = [...ways.values()].filter(w => w.tags?.man_made === 'bridge').map(w => ({ w, poly: ringOf(w) }));
const bridgeAt = p => bridgeOutlines.find(b => b.poly.length > 2 && inPoly(p, b.poly))?.w;
const RANK = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'service', 'pedestrian', 'cycleway', 'footway', 'path', 'steps'];
const rank = w => { const h = (w.tags.highway ?? '').replace('_link', ''); const i = RANK.indexOf(h); return i < 0 ? (w.tags.railway ? 3 : 20) : i; };
const label = w => w.tags.ref && w.tags.name ? `${w.tags.name} (${w.tags.ref})` : w.tags.name ?? w.tags.ref ?? (w.tags.railway ? 'a railway' : /footway|path|steps/.test(w.tags.highway ?? '') ? 'a footpath' : 'a road');
const clipLL = (w, r = 60) => w.nodes.map(P).filter(p => p && Math.abs(offOf(p)) < r).map(p => ll(p.x, p.z));
const features = [];
// bridges carrying the train, and what they cross
{
  const runsB = []; let cur = null;
  for (const g of segs) { const b = g.w.tags.bridge; if (b && b !== 'no') { const key = g.w.tags['bridge:name'] ?? b; if (cur && cur.key === key && g.s0 - cur.s1 < 2) { cur.s1 = g.s1; cur.segs.push(g); } else runsB.push(cur = { key, s0: g.s0, s1: g.s1, segs: [g], w: g.w }); } else cur = null; }
  const under = [...ways.values()].filter(w => (w.tags?.highway || w.tags?.waterway || (w.tags?.railway && w.tags.railway !== 'platform')) && !pathWays.includes(w.id) && w.tags.highway !== 'construction' && !w.tags.indoor);
  for (const r of runsB) {
    const beneath = [];
    for (const w of under) { if (w.tags.bridge && layer(w) >= layer(r.w)) continue; if (layer(w) >= layer(r.w) && !w.tags.waterway && !w.tags.tunnel && !w.tags.highway && !w.tags.railway) continue; if (w.tags.railway && layer(w) >= layer(r.w)) continue; for (const c of crossings(w)) if (c.s >= r.s0 - 3 && c.s <= r.s1 + 3) beneath.push({ w, s: c.s, p: c.p }); }
    const names = [...new Set(beneath.sort((a, b) => a.s - b.s).filter(b => !(b.w.tags.footway === 'sidewalk')).map(b => label(b.w)))];
    const named = r.w.tags['bridge:name'];
    const mb = r.segs.map(g => bridgeAt({ x: (g.a.x + g.b.x) / 2, z: (g.a.z + g.b.z) / 2 })).find(Boolean);
    const len = r.s1 - r.s0, isVia = r.w.tags.bridge === 'viaduct' || len > 120;
    const nm = named ?? mb?.tags?.['bridge:name'] ?? mb?.tags?.name ?? (names.length ? (isVia ? `Viaduct over ${names.slice(0, 3).join(', ')}${names.length > 3 ? ' and more' : ''}` : `Bridge over ${names.slice(0, 2).join(' and ')}`) : isVia ? 'Viaduct' : 'Underbridge');
    const id = named ? slug(named) : `under-${Math.round(r.s0)}`;
    const detail = { crosses: names.join('; ') || 'nothing OSM marks', length: Math.round(len), osmBridge: r.w.tags.bridge };
    if (mb?.tags?.ref) detail.ref = mb.tags.ref; if (mb?.tags?.['bridge:structure']) detail.structure = mb.tags['bridge:structure'];
    const f = { id, kind: isVia ? 'viaduct' : 'bridge', name: nm, from: Math.round(r.s0), to: Math.round(r.s1), detail, osm: `way/${r.w.id}`,
      note: `${SRC}: the run of the train's track tagged bridge=${r.w.tags.bridge}${named ? ` (bridge:name ${named})` : ''}; what it crosses from the ways beneath it${mb ? `; its outline is way ${mb.id}` : ''}.` };
    if (mb) f.path = ringOf(mb).map(p => ll(p.x, p.z));
    features.push(f);
    for (const b of beneath) {
      const t = b.w.tags;
      if (!(t.waterway === 'river' || t.waterway === 'canal' || /^(motorway|trunk|primary)$/.test(t.highway ?? ''))) continue;
      const fid = slug(t.ref ?? t.name ?? 'crossing'); if (features.some(f => f.id === fid)) continue;
      features.push({ id: fid, kind: t.waterway ? 'river' : 'road', name: t.ref && t.name ? `${t.name} (${t.ref})` : t.name ?? t.ref, from: Math.round(b.s), to: Math.round(b.s), at: atLL(b.p),
        worth: t.waterway === 'river' || t.highway === 'motorway' || undefined, detail: { under: nm, ...(t.highway ? { highway: t.highway } : { waterway: t.waterway }) }, path: clipLL(b.w, 300), osm: `way/${b.w.id}`,
        note: `${SRC}: way ${b.w.id} (${t.waterway ?? t.highway}) where it passes under ${nm}.` });
    }
  }
}
// bridges over the train: bridged ways above its track, grouped where they cross within 20 m of each other
{
  const cs = [];
  for (const w of ways.values()) {
    const t = w.tags; if (!t || !(t.highway || t.railway || t.waterway) || pathWays.includes(w.id) || t.railway === 'platform' || t.indoor) continue;
    if (!(t.bridge && t.bridge !== 'no')) continue;
    for (const c of crossings(w)) { if (c.s < 1 || c.s > L - 1) continue; if (c.seg.w.tags.bridge && layer(c.seg.w) >= layer(w)) continue; cs.push({ ...c, w }); }
  }
  cs.sort((a, b) => a.s - b.s);
  const groups = []; for (const c of cs) { const g = groups[groups.length - 1]; if (g && c.s - g.s1 < 20) { g.s1 = c.s; g.cs.push(c); } else groups.push({ s0: c.s, s1: c.s, cs: [c] }); }
  for (const g of groups) {
    const byRank = g.cs.slice().sort((a, b) => rank(a.w) - rank(b.w)), top = byRank[0].w;
    const mb = g.cs.map(c => bridgeAt(c.p)).find(Boolean);
    const roads = [...new Set(byRank.map(c => label(c.w)))];
    const name = mb?.tags?.['bridge:name'] ?? (top.tags.name ? `${top.tags.name} bridge` : top.tags.railway ? 'Railway bridge' : rank(top) >= 9 ? 'Footbridge' : 'Road bridge');
    const widths = g.cs.map(c => +(c.w.tags.width ?? (rank(c.w) >= 9 ? 3 : 8)));
    const half = Math.max(...widths) / 2, mid = (g.s0 + g.s1) / 2;
    const f = { id: `over-${Math.round(mid)}`, kind: 'overbridge', name, from: Math.round(g.s0 - half), to: Math.round(g.s1 + half),
      detail: { carries: roads.join('; '), deck: Math.round(g.s1 - g.s0 + 2 * half), highway: top.tags.highway ?? top.tags.railway ?? '', ...(mb?.tags?.ref ? { ref: mb.tags.ref } : {}), ...(mb?.tags?.['bridge:structure'] ? { structure: mb.tags['bridge:structure'] } : {}) },
      path: clipLL(top, 40), osm: `way/${top.id}`,
      note: `${SRC}: ${g.cs.length} bridged way${g.cs.length > 1 ? 's' : ''} over the train's track (${[...new Set(g.cs.map(c => c.w.id))].join(', ')})${mb ? `, in the bridge outline way ${mb.id}` : ''}; its depth along the line from their widths (OSM's width, or 8 m a road and 3 m a path where it has none).` };
    if (mb) f.outline = ringOf(mb).map(p => ll(p.x, p.z));
    features.push(f);
  }
}
// tunnels on the train's track (OSM tags a wide overbridge so), with what runs over them
{
  let cur = null; const rs = [];
  for (const g of segs) { if (g.w.tags.tunnel === 'yes') { if (cur && g.s0 - cur.s1 < 2) cur.s1 = g.s1; else rs.push(cur = { s0: g.s0, s1: g.s1, w: g.w }); } else cur = null; }
  for (const r of rs) {
    const over = []; for (const w of ways.values()) if ((w.tags?.highway || w.tags?.building) && !w.tags.tunnel && !w.tags.indoor) for (const c of crossings(w)) if (c.s > r.s0 - 2 && c.s < r.s1 + 2) over.push(w);
    const names = [...new Set(over.sort((a, b) => rank(a) - rank(b)).map(w => w.tags.building ? (w.tags.name ?? 'a building') : label(w)))];
    features.push({ id: `tunnel-${Math.round(r.s0)}`, kind: 'tunnel', name: names.length ? `Under ${names[0]}` : 'Covered way', from: Math.round(r.s0), to: Math.round(r.s1), detail: { over: names.join('; '), length: Math.round(r.s1 - r.s0) }, osm: `way/${r.w.id}`,
      note: `${SRC}: the train's track is tagged tunnel=yes here (way ${r.w.id}); what is over it from the ways that cross it.` });
  }
}
// junctions near the track
{
  const seen = new Map();
  for (const n of nodes.values()) { const t = n.tags; if (!t || t.highway || !/Junction/.test(t.name ?? '')) continue;
    const p = P(n.id), q = track.nearest(p.x, p.z); if (Math.abs(q.offset) > 60 || q.s <= 0 || q.s >= L) continue;
    const prev = seen.get(t.name); if (!prev || Math.abs(q.offset) < Math.abs(prev.off)) seen.set(t.name, { n, s: q.s, off: q.offset }); }
  for (const [name, j] of seen) features.push({ id: slug(name), kind: 'junction', name, from: Math.round(j.s), to: Math.round(j.s), at: { lat: r6(j.n.lat), lon: r6(j.n.lon) }, osm: `node/${j.n.id}`, note: `${SRC}: node ${j.n.id} (railway=${j.n.tags.railway ?? '-'}).` });
}
// depots and named sidings within reach of the window
{
  for (const w of ways.values()) { const t = w.tags; if (!t?.name || /Junction/.test(t.name) || !(t.landuse === 'railway' || t.railway === 'yard' || t.railway === 'depot')) continue; if (LANDMARKS.some(l => l.osm === `way/${w.id}`)) continue;
    const pts = ringOf(w); if (pts.length < 3) continue; const c = centroid(pts), q = track.nearest(c.x, c.z); if (Math.abs(q.offset) > 300 || q.s <= 0 || q.s >= L) continue;
    const ss = pts.map(sOf); features.push({ id: slug(t.name), kind: 'depot', name: t.name, from: Math.round(Math.min(...ss)), to: Math.round(Math.max(...ss)), at: atLL(c), path: pts.map(p => ll(p.x, p.z)), osm: `way/${w.id}`, note: `${SRC}: way ${w.id} (${t.landuse ? 'landuse=' + t.landuse : 'railway=' + t.railway}).` }); }
  const named = new Map();
  for (const w of rail) { const t = w.tags; if (!t.service || !t.name || pathWays.includes(w.id) || !/Sidings|Depot|Shed/.test(t.name)) continue; const pts = outlineOf(w); if (!pts.length) continue; const c = centroid(pts), q = track.nearest(c.x, c.z); if (Math.abs(q.offset) > 150 || q.s <= 0 || q.s >= L) continue; const g = named.get(t.name) ?? named.set(t.name, { ss: [], ids: [], c }).get(t.name); g.ss.push(...pts.map(sOf)); g.ids.push(w.id); }
  for (const [name, g] of named) { const id = slug(name); if (features.some(f => f.id === id)) continue; features.push({ id, kind: 'depot', name, from: Math.round(Math.max(0, Math.min(...g.ss))), to: Math.round(Math.min(L, Math.max(...g.ss))), at: atLL(g.c), osm: `way/${g.ids[0]}`, note: `${SRC}: the sidings OSM names ${name} (ways ${g.ids.slice(0, 6).join(', ')}${g.ids.length > 6 ? ', ...' : ''}).` }); }
}
// landmarks
for (const l of LANDMARKS) {
  const [type, id] = l.osm.split('/'); const e = type === 'way' ? ways.get(+id) : nodes.get(+id);
  let pts = e ? (type === 'way' ? ringOf(e) : [P(e.id)]) : null; if (pts && !pts.length) pts = null;
  if (!pts) { console.warn(`landmark ${l.id}: ${l.osm} not in the fetched data, at its fallback point`); pts = [xz(l.near[0], l.near[1])]; }
  const c = centroid(pts), s = Math.round(sOf(c));
  const detail = { ...l.detail }; if (l.skyline) detail.skyline = 'yes';
  const f = { id: l.id, kind: l.kind ?? 'landmark', name: l.name, from: s, to: s, at: atLL(c), detail, osm: l.osm, note: l.note };
  if (l.worth) f.worth = true; if (pts.length > 2) f.path = pts.map(p => ll(p.x, p.z));
  features.push(f);
}

// ---- places: platforms (edge towards their own track), structures, walking paths ----
const places = {};
for (const s of ROUTE.stations) {
  const pl = place[s.id];
  const def = { name: pl.node.tags.name, lat: r6(pl.node.lat), lon: r6(pl.node.lon), lang: ROUTE.lang, osm: `node/${pl.node.id}`, platforms: [], structures: [] };
  for (const w of platformsAt(pl)) {
    const t = w.tags; if (outlineOf(w).length < 2) continue;
    const { ring, closed } = platformOutline(w);
    const id = platRef(w) || `w${w.id}`;
    const pd = { id, outline: ring.map(p => ll(p.x, p.z)), osm: `way/${w.id}` };
    if (t['abandoned:railway'] || t.disused) pd.abandoned = true;
    for (const k of ['shelter', 'bench', 'lit', 'covered']) if (t[k] === 'yes') pd[k] = true;
    if (t.tactile_paving === 'yes') pd.tactile = true;
    // the edge: the outline's points within 1.2 m of the nearest to its own track (the nearest rail way)
    // an island OSM maps as one platform ("2;3"): its edge is the face beside the track a train here uses (its
    // track_ref), else the face nearest any track
    const used = RUNS.flatMap(u => [s.id === ROUTE.leg.from ? u.board : null, s.id === ROUTE.leg.to ? u.alight : null]).find(u => u && u.platform === id);
    const own = used && id.includes(';') ? trackBy(used.trackRef, centroid(ring)) : null;
    const r = own ? nearestRail(centroid(ring), x => x === own.w) : nearestRail(centroid(ring));
    const dRail = p => { let bd = Infinity; for (let i = 1; i < r.w.nodes.length; i++) { const a = P(r.w.nodes[i - 1]), b = P(r.w.nodes[i]); if (a && b) bd = Math.min(bd, dist(p, toSeg(p, a, b))); } return bd; };
    const ds = ring.map(dRail), m = Math.min(...ds);
    if (m < 3.5) {
      const near = ring.filter((p, i) => ds[i] < m + 1.2).sort((a, b) => sOf(a) - sOf(b));
      pd.edge = near.map(p => ll(p.x, p.z));
      // which side of a train on that track running the way the leg runs: the platform's middle against the track
      const c = centroid(near), q = track.nearest(c.x, c.z), rq = nearestRail(c, x => x === r.w).q;
      const tp = track.at(q.s); pd.side = (tp.dx * (c.z - rq.z) - tp.dz * (c.x - rq.x)) > 0 ? 'right' : 'left';
      if (r.w.tags['railway:track_ref']) pd.track = r.w.tags['railway:track_ref'];
    }
    pd.note = `${SRC}: way ${w.id}${closed ? '' : ' (a line in OSM: its edge put 1.68 m from its track\'s centre and 4.8 m deep, from The Commute\'s Heaton Chapel kit)'}${pd.edge ? `; the edge is its outline's points within 1.2 m of the nearest to its own track (way ${r.w.id}${r.w.tags['railway:track_ref'] ? ', track_ref ' + r.w.tags['railway:track_ref'] : ''}), the side worked out from the track` : ''}.`;
    def.platforms.push(pd);
  }
  for (const w of ways.values()) {
    const t = w.tags; if (!t) continue; const pts = outlineOf(w); if (pts.length < 2 || dist(centroid(pts), pl.p) > pl.radius) continue;
    let kind = null;
    if (t.building === 'roof') kind = t['roof:shape'] === 'round' || +(t.height ?? 0) > 15 ? 'shed' : 'canopy';
    else if (t.building === 'train_station' || (t.building && /Station|Ticket/i.test(t.name ?? ''))) kind = 'building';
    else if (t.railway === 'signal_box') kind = 'signalbox';
    else if ((t.highway === 'footway' || t.highway === 'steps') && t.bridge === 'yes' && !t.footway) {
      if (!rail.some(r => { const rp = r.nodes.map(P); for (let i = 1; i < rp.length; i++) for (let k = 1; k < pts.length; k++) if (rp[i - 1] && rp[i] && cross(rp[i - 1], rp[i], pts[k - 1], pts[k])) return true; return false; })) continue;
      kind = 'footbridge';
    }
    if (!kind) continue;
    const st = { kind, osm: `way/${w.id}`, outline: (kind === 'footbridge' ? pts : ringOf(w)).map(p => ll(p.x, p.z)) };
    if (t.name) st.name = t.name; if (t.height) st.height = parseFloat(t.height); if (t.min_height) st.minHeight = parseFloat(t.min_height);
    if (t['building:levels']) st.levels = +t['building:levels']; if (t['roof:shape']) st.roof = t['roof:shape']; if (t['roof:height']) st.roofHeight = parseFloat(t['roof:height']);
    if (t.layer) st.layer = +t.layer; if (t.width) st.width = parseFloat(t.width); if (t['roof:material'] || t['building:material']) st.material = t['roof:material'] ?? t['building:material'];
    st.note = `${SRC}: way ${w.id} (${Object.entries(t).filter(([k]) => /^(building|roof:shape|height|railway|highway|bridge|layer)$/.test(k)).map(([k, v]) => `${k}=${v}`).join(', ')}).`;
    def.structures.push(st);
  }
  if (s.id === 'heilbronn-hbf') def.note = 'Platforms (Gleis) 1 to 7 from OSM: 1 the house platform by the station building, then the islands 2/3, 4/5 and 6/7. Which Gleis the RE 8 uses is a choice, not a timetable. The Stadtbahn\'s stops on the forecourt (Willy-Brandt-Platz) are left out.';
  if (s.id === 'neckarsulm') def.note = 'OSM maps the platforms without their numbers: each takes its own track\'s railway:track_ref (the Gleis number).';
  if (!def.structures.length) delete def.structures;
  places[s.id] = def;
}

// ---- each run's calls, passes, announcements, and where the features fall on its track ----
function callsOf(r) {
  const out = [], callAt = {};
  for (const pid of r.spec.calls) {
    const t = r.spec.times[pid] ?? {};
    let at, platform;
    {
      // the platform beside this run's track: its edge's points within 3.5 m of the track
      const want = pid === ROUTE.leg.from ? r.boardRef : pid === ROUTE.leg.to ? r.spec.alight.platform : null;
      const cand = places[pid].platforms.filter(p => p.edge && !p.abandoned && (!want || p.id === want)).map(p => { const e = p.edge.map(([lat, lon]) => xz(lat, lon)); const q = e.map(x => r.track.nearest(x.x, x.z)); return { p, q }; }).filter(c => Math.min(...c.q.map(q => Math.abs(q.offset))) < 3.5);
      if (!cand.length) throw new Error(`${r.spec.id}: no platform beside the track at ${pid}`);
      const ss = cand[0].q.map(q => q.s); at = Math.round((Math.min(...ss) + Math.max(...ss)) / 2); platform = cand[0].p.id;
    }
    callAt[pid] = at; out.push({ place: pid, at, platform, ...t });
  }
  const passes = ROUTE.stations.filter(s => !r.spec.calls.includes(s.id)).map(s => ({ place: s.id, at: Math.round(r.sOf(place[s.id].p)) }));
  // the side to get out on: the arrival platform's side of the train, from the data (rechts or links)
  const sideOf = pid => { const c = out.find(x => x.place === pid), pf = places[pid].platforms.find(q => q.id === c?.platform); return pf?.side === 'right' ? 'rechts' : pf?.side === 'left' ? 'links' : null; };
  const announcements = r.spec.announcements.map(a => {
    const side = a.when.approach ? sideOf(a.when.approach) : null;
    const text = a.text.replace(' Ausstieg in Fahrtrichtung {side}.', side ? ` Ausstieg in Fahrtrichtung ${side}.` : '');
    const o = { when: a.when.after ? { at: callAt[a.when.after] + a.when.by } : a.when, lang: ROUTE.lang, text }; if (a.id) o.id = a.id; return o;
  });
  return { calls: out, passes, announcements, callAt };
}
const mainCalls = callsOf(main);
features.sort((a, b) => a.from - b.from || a.to - b.to);
/** Where each feature falls on another run's track: a point feature by its own position, a stretch by its ends'
 *  places on the default track. */
function featureAt(r) {
  const o = {};
  for (const f of features) {
    if (f.from === f.to && f.at) { const p = xz(f.at.lat, f.at.lon), s = Math.round(r.sOf(p)); o[f.id] = [s, s]; continue; }
    const a = track.at(f.from), b = track.at(f.to);
    o[f.id] = [Math.round(r.sOf(a)), Math.round(r.sOf(b))];
  }
  return o;
}

// ---- signals: OSM's railway=signal nodes on the rail ways within 40 m of the default run's track ----
const signals = [];
{
  const wayOf = new Map(); for (const w of rail) w.nodes.forEach((id, i) => { if (!wayOf.has(id)) wayOf.set(id, { w, i }); });
  for (const n of nodes.values()) {
    const t = n.tags; if (t?.railway !== 'signal' || !wayOf.has(n.id)) continue;
    const p = P(n.id), q = track.nearest(p.x, p.z); if (Math.abs(q.offset) > 40 || q.s < 0 || q.s > L) continue;
    const { w, i } = wayOf.get(n.id), a = P(w.nodes[Math.max(0, i - 1)]), b = P(w.nodes[Math.min(w.nodes.length - 1, i + 1)]);
    const tp = track.at(q.s), along = (b.x - a.x) * tp.dx + (b.z - a.z) * tp.dz;
    // which way it faces: OSM's direction is along the way; 'with' faces a train running the leg's way
    const fwd = (t['railway:signal:direction'] ?? 'forward') !== 'backward';
    const faces = (along >= 0) === fwd ? 'with' : 'against';
    const states = (t['railway:signal:main:states'] ?? '').split(';').filter(Boolean).length;
    const sg = { at: { lat: r6(n.lat), lon: r6(n.lon) }, s: Math.round(q.s), faces, position: t['railway:signal:position'] ?? 'left', aspects: states || 4, osm: `node/${n.id}` };
    if (t.ref) sg.ref = t.ref; if (t['railway:signal:route:design']) sg.route = t['railway:signal:route:design'];
    if (t['railway:signal:main:form'] && t['railway:signal:main:form'] !== 'light') sg.form = t['railway:signal:main:form'];
    signals.push(sg);
  }
  signals.sort((a, b) => a.s - b.s);
}

// ---- the neighbouring tracks seen from the window: every OSM rail way within 60 m of any run's track, less the
// segments a run runs on (the renderer draws those from the runs' tracks) ----
const lines = [];
{
  const onRun = new Set(); for (const r of runs) for (let i = 1; i < r.pathNodes.length; i++) { onRun.add(`${r.pathNodes[i - 1]},${r.pathNodes[i]}`); onRun.add(`${r.pathNodes[i]},${r.pathNodes[i - 1]}`); }
  for (const w of rail) {
    let run = [];
    const flush = () => { if (run.length > 1) { const o = { points: run.map(p => ll(p.x, p.z)), osm: `way/${w.id}` }; const t = w.tags;
      if (t['railway:track_ref']) o.ref = t['railway:track_ref']; if (t.name) o.name = t.name; if (t.service) o.service = t.service;
      o.electrified = !!t.electrified && t.electrified !== 'no'; if (t.bridge && t.bridge !== 'no') o.bridge = true; if (t.tunnel === 'yes') o.tunnel = true; if (t.covered === 'yes') o.covered = true; lines.push(o); } run = []; };
    for (let i = 0; i < w.nodes.length; i++) {
      const p = P(w.nodes[i]); if (!p) { flush(); continue; }
      if (i > 0 && onRun.has(`${w.nodes[i - 1]},${w.nodes[i]}`)) { flush(); run.push(p); continue; }
      const q = track.nearest(p.x, p.z); if (Math.abs(q.offset) < 60 && q.s > -1 && q.s < L + 1) run.push(p); else { if (run.length && i > 0) run.push(p); flush(); }
    }
    flush();
  }
}

// ---- assemble ----
const trackNote = r => `${SRC}: the shortest path through OSM's rail ways keeping to railway:track_ref ${r.spec.keep.join('/')} where it can (track_refs used: ${r.refs.join(', ')}), from ${ROUTE.before} m before the north end of Neckarsulm's Gleis ${r.boardRef} (OSM way ${r.boardPlat.id}) along its line (track_ref ${r.boardRef}, way ${r.boardTrack.w.id}) through Heilbronn Hauptbahnhof's Gleis ${r.spec.alight.trackRef} (platform way ${r.alightPlat.id}; its line way ${r.alightTrack.w.id}) and ${ROUTE.after} m on past it, resampled every 20 m. Chainage 0 is its first point.`;
const speedNote = `${SRC}: maxspeed of the OSM ways the track runs on, in mph, each from where it starts (a way without one holds the speed before it): the line's permitted speeds, not what a train reaches between close stations.`;
const callNote = r => `Stopping points: the middle of the platform edge beside the track at each station (the ${r.spec.length} m unit's length from memory).`;
const runId = r => r.alt ? `${r.alt.of}-p${r.alt.platform}` : r.spec.id;
const serviceOf = r => r.spec.service;
const services = runs.map((r, i) => {
  const c = i ? callsOf(r) : mainCalls;
  if (!i) return { id: runId(r), service: serviceOf(r) };
  const o = { id: runId(r), service: serviceOf(r) };
  if (r.alt) o.alt = r.alt;
  Object.assign(o, { track: r.trackLL, speeds: r.speeds, electrified: r.electrified, calls: c.calls, passes: c.passes, announcements: c.announcements, featureAt: featureAt(r),
    notes: { track: trackNote(r), speeds: speedNote, calls: callNote(r), times: TIMES_NOTE, announcements: r.spec.announceNote } });
  return o;
});
const leg = {
  kind: 'rail', id: ROUTE.leg.id, from: ROUTE.leg.from, to: ROUTE.leg.to, service: serviceOf(main),
  track: main.trackLL, speeds: main.speeds, electrified: main.electrified, calls: mainCalls.calls, passes: mainCalls.passes, features, announcements: mainCalls.announcements,
  services, lines, signals,
  notes: {
    signals: `${SRC}: railway=signal nodes on the rail ways within 40 m of the default run's track: where each stands, its ref, its position (left, right, or bridge for a gantry), and whether it faces a train running the leg's way (with) or the other (against), from OSM's railway:signal:direction against the way's direction.`,
    track: trackNote(main), speeds: speedNote,
    electrified: `${SRC}: electrified=contact_line on the ways the track runs on (15 kV 16.7 Hz overhead, as OSM's voltage and frequency say).`,
    calls: callNote(main), times: TIMES_NOTE, announcements: main.spec.announceNote,
    services: 'One train for now, the RE 8: the leg\'s own fields.',
    lines: `${SRC}: every railway=rail way within 60 m of the default run's track, clipped there, less the segments any run runs on: the other lines of the four-track railway, the junctions, the sidings and depots.`,
  },
  note: 'From Neckarsulm, past the Audi works, along the Neckar past the harbour and the power station, into Heilbronn Hauptbahnhof: the RE 8 to Stuttgart. Which side each landmark is on is worked out from its position and the track (src/sim/route.ts, sideOf).',
};
const secrets = SECRETS.map(s => { const o = { ...s }; if (s.id === 'see-it-say-it') o.at = mainCalls.announcements.find(a => a.id === 'see-it-say-it').when.at; if (s.feature) { const f = features.find(f => f.id === s.feature); if (f) o.at = f.from; else console.warn(`secret ${s.id}: no feature ${s.feature}`); delete o.feature; } return o; });
const out = {
  id: ROUTE.id, name: ROUTE.name, region: 'heilbronn', origin: O, date: ROUTE.date, start: ROUTE.start,
  note: `Built by tools/de-heilbronn-route.mjs from OpenStreetMap (${SRC}; © OpenStreetMap contributors, ODbL). Each place, platform, structure and feature has a note saying where it came from; anything from memory says so.`,
  places, legs: [leg], secrets,
};

// summary
for (const [i, r] of runs.entries()) { const c = i ? callsOf(r) : mainCalls; console.log(`${runId(r)}: ${c.calls.map(x => `${x.place} ${x.at} p${x.platform}`).join(', ')}; passes ${c.passes.map(p => `${p.place} ${p.at}`).join(', ')}; speeds ${r.speeds.map(([s, v]) => `${s}:${v}`).join(' ')}`); }
for (const f of features) console.log(`  ${String(f.from).padStart(5)}-${String(f.to).padEnd(5)} ${f.kind.padEnd(10)} ${f.name}${f.detail?.crosses ? ' | ' + f.detail.crosses.slice(0, 80) : f.detail?.carries ? ' | ' + f.detail.carries.slice(0, 80) : ''}`);
for (const [id, p] of Object.entries(places)) console.log(`  ${id}: platforms ${(p.platforms ?? []).map(q => q.id + (q.side ? `(${q.side}${q.track ? ' ' + q.track : ''})` : '')).join(' ')}; structures ${(p.structures ?? []).map(s => s.kind).join(' ')}`);
console.log(`signals: ${signals.length} (${signals.filter(x => x.faces === 'with').length} facing the train)`);
console.log(`lines: ${lines.length} runs, ${lines.reduce((a, l) => a + l.points.length, 0)} points`);

if (process.argv.includes('--write')) {
  const file = join(root, 'src/data/routes', ROUTE.id + '.json');
  const text = JSON.stringify(out, null, 1).replace(/\[\s+(-?[\d.]+),\s+(-?[\d.]+)(?:,\s+(-?[\d.]+))?\s+\]/g, (m, a, b, c) => c !== undefined ? `[${a}, ${b}, ${c}]` : `[${a}, ${b}]`);
  JSON.parse(text); writeFileSync(file, text + '\n');
  console.log(`wrote ${file} (${(text.length / 1024).toFixed(0)} kB)`);
}
