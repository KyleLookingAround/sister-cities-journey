#!/usr/bin/env node
// Build a route's rail leg from OpenStreetMap: the actual track the train uses, resampled every 20 m, with its calls,
// the stations it passes, the real line speeds and wires by chainage, every bridge over and under it, the junctions,
// depots and landmarks along it, the stations' platforms (their OSM outlines, and the edge and side the train stops
// at) and buildings, and the neighbouring tracks seen from the window. Adapted from The Commute's
// tools/osm-to-network.mjs (the rail graph and its shortest path) and tools/osm-to-sections.mjs (maxspeed and
// electrified); OSM comes from the main API in small boxes (tools/osm-fetch.mjs: Overpass is blocked here).
//
//    node tools/osm-to-route.mjs            fetches what isn't cached in data/raw/, prints a summary
//    node tools/osm-to-route.mjs --write    and writes src/data/routes/stockport-piccadilly.json
//
// The route's line, stations, landmarks, timetable and announcements are the ROUTE constant below: which OSM tracks
// the train keeps to (railway:track_ref DS, the down slow), which platform it uses at each end, and the things that
// aren't map data (the times, the words), each with a note saying where it came from.
import { register } from 'tsx/esm/api';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fetchBox, boxesAlong, boxAt, merge, GUIDE, root } from './osm-fetch.mjs';

register();
const { Track } = await import('../src/sim/route.ts');
const { toXZ, toLatLon } = await import('../src/sim/geo.ts');

const TODAY = '2026-11-28';
const SRC = `OpenStreetMap contributors (ODbL), main API, ${TODAY}, tools/osm-to-route.mjs`;
const COMMUTE = 'The Commute\'s network data (src/data/network.json), itself from the sources it names';

// ---------------------------------------------------------------------------------------------------------------
// The route: what the tool can't read from the map.
const ROUTE = {
  id: 'stockport-piccadilly', name: 'Stockport to Manchester Piccadilly',
  origin: { lat: 53.40545, lon: -2.163044 }, date: TODAY, start: '09:10',
  leg: { id: 'northern-to-piccadilly', from: 'stockport', to: 'piccadilly' },
  /** OSM's railway:track_ref the train keeps to where it can: DS, the down slow (Network Rail's line names). */
  keep: ['DS'],
  /** The platform the train leaves from and the one it arrives at, and the track_ref of the line along each. */
  board: { place: 'stockport', platform: '4', trackRef: '4' },
  alight: { place: 'piccadilly', platform: '5', trackRef: '5' },
  /** How far before the departure platform's south end the track starts, so the approach is seen. */
  before: 420,
  /** The stopping train: a three-car Class 323 is about 70 m (23.4 m cars, from memory); it stops with its front
   *  about 10 m short of Piccadilly's buffers, and in the middle of each through platform. */
  trainLength: 70, bufferGap: 10,
  stations: [
    { id: 'stockport', osmName: 'Stockport', radius: 260 },
    { id: 'heaton-chapel', osmName: 'Heaton Chapel', radius: 160, call: true },
    { id: 'levenshulme', osmName: 'Levenshulme', radius: 160, call: true },
    { id: 'ardwick', osmName: 'Ardwick', radius: 140, pass: true },
    { id: 'piccadilly', osmName: 'Manchester Piccadilly', radius: 330 },
  ],
  service: {
    operator: 'Northern', headsign: 'Manchester Piccadilly', unit: 'Class 323', cars: 3, lang: 'en-GB',
    note: 'Northern\'s stopping service from Crewe or Alderley Edge to Manchester Piccadilly through Heaton Chapel and Levenshulme, two an hour (Wikipedia, Heaton Chapel and Levenshulme stations, as read for The Commute 14 October 2026). The three-car Class 323 electric unit is from memory: Northern runs its 323s on these stoppers, sometimes as six cars; the owner may prefer another unit.',
  },
  /** An illustrative Saturday-morning stopper: Stockport 09:16, Heaton Chapel 09:20, Levenshulme 09:23, Piccadilly
   *  09:31. Not from a published timetable: the running times are from memory, about right for a stopper. */
  times: { stockport: { dep: '09:16' }, 'heaton-chapel': { arr: '09:20', dep: '09:20' }, levenshulme: { arr: '09:23', dep: '09:23' }, piccadilly: { arr: '09:31' } },
  timesNote: 'Illustrative, not a published timetable (none could be fetched here): a plausible Saturday-morning Northern stopper on 28 November 2026, about two an hour, with running times from memory (4 minutes to Heaton Chapel, 3 to Levenshulme, 8 to Piccadilly). Check against the real timetable before calling it real.',
};

/** Landmarks seen from the train: each from its OSM element (its outline's middle, its height tag) where OSM has it,
 *  fetched in a box round `near`; detail fills what OSM lacks, from the source the note gives. */
const LANDMARKS = [
  { id: 'pyramid', name: 'Stockport Pyramid', osm: 'way/32954436', near: [53.4085, -2.1765, 500], worth: true, detail: { shape: 'pyramid', height: 36, colour: 'blue glass' },
    note: 'OSM way 32954436 (old_name The Co-operative Bank; addr:housename Eamar Pyramid; named Royal Nawaab, an events venue, today): its footprint and middle. Its 36 m height is from photos (The Commute\'s landmark note: geograph 2350452, 3116288), not survey; built 1987-92 by Michael Hyde and Associates (same note).' },
  { id: 'plaza', name: 'The Plaza', osm: 'way/274262844', near: [53.40921, -2.16128, 200], detail: { shape: 'block', height: 18, colour: 'cream faience' },
    note: 'OSM way 274262844 (Plaza Theatre, Mersey Square): the 1932 art deco super cinema built into the sandstone cliff (The Commute\'s note: geograph 1974759, 5194359). Height from photos, not survey.' },
  { id: 'st-marys', name: 'St Mary\'s Church', osm: 'way/133668627', near: [53.41123, -2.15551, 200], detail: { shape: 'church', height: 20, colour: 'red sandstone' },
    note: 'OSM way 133668627 (Saint Mary\'s Church, height 20 in OSM): the red sandstone parish church on Stockport\'s Market Place, its tower at the west end (from memory).' },
  { id: 'town-hall', name: 'Stockport Town Hall', osm: 'way/136354479', near: [53.4048, -2.1586, 250], detail: { shape: 'clock tower', height: 40, colour: 'white stone' },
    note: 'OSM way 136354479. The white Edwardian town hall on Wellington Road South with its tall clock tower ("the wedding cake"); the tower\'s 40 m is from memory.' },
  { id: 'hat-works', name: 'Hat Works (Wellington Mill)', osm: 'way/977383978', near: [53.4097, -2.1625, 200], worth: true, detail: { shape: 'mill', height: 26, colour: 'red brick' },
    note: 'OSM way 977383978 (Wellington Mill, Wellington Road South; the Hat Works museum is node 9043881464 inside it): the 1830s brick mill by the viaduct\'s east end. OSM\'s height 41 likely includes the chimney; the mill\'s own height here is from memory.' },
  { id: 'weir-mill', name: 'Weir Mill', osm: 'way/951660317', near: [53.4085, -2.1640, 250], detail: { shape: 'mill', height: 20, colour: 'red brick' },
    note: 'OSM way 951660317 (Weir Mill, wikidata Q7978121), beside the viaduct over the Mersey, being turned into flats (OSM: construction, Weir Mill East). Height from memory.' },
  { id: 'merseyway', name: 'Merseyway', osm: 'way/1465606185', near: [53.4114, -2.16, 250], detail: { shape: 'precinct', height: 10 },
    note: 'OSM way 1465606185 (Merseyway Shopping Centre): the 1960s precinct built on a deck over the River Mersey (The Commute\'s note: geograph 7305032, 8287347).' },
  { id: 'stagecoach-stockport', name: 'Stagecoach Stockport depot', osm: 'way/135693024', near: [53.4085, -2.1640, 250], detail: { shape: 'shed', height: 8 },
    note: 'OSM way 135693024 (Stagecoach Manchester - Stockport Depot, Daw Bank), the bus garage under the viaduct\'s south end.' },
  { id: 'ardwick-depot', name: 'Ardwick depot', osm: 'way/1262317738', near: [53.4700, -2.2080, 300], kind: 'depot', detail: { shape: 'depot', height: 9 },
    note: 'OSM way 1262317738 (Ardwick Train Maintenance Depot, Siemens, wikidata Q16868973): where TransPennine Express\'s units are kept (from memory).' },
  { id: 'etihad', name: 'Etihad Stadium', osm: 'way/26329734', near: [53.4831, -2.2004, 300], detail: { shape: 'stadium', height: 50 },
    note: 'OSM way 26329734. Manchester City\'s ground, glimpsed north-east across Ardwick (from memory: whether it shows between the buildings is not checked); its roof masts\' height from memory.' },
  { id: 'gateway-house', name: 'Gateway House', osm: 'way/27942017', near: [53.4766, -2.2318, 200], detail: { shape: 'block', height: 34 },
    note: 'OSM way 27942017 (Gateway House, the "Lazy S", height 34, 9 levels in OSM): the curving 1960s office block on the station approach.' },
  { id: 'beetham', name: 'Beetham Tower', osm: 'way/29461262', near: [53.475278, -2.250278, 200], skyline: true, worth: true, detail: { shape: 'tower', height: 169 },
    note: 'OSM way 29461262 (Beetham Tower, height 169m in OSM), on Deansgate: the Hilton below, flats above, the glass blade on top.' },
  { id: 'deansgate-south', name: 'Deansgate Square South Tower', osm: 'way/605806360', near: [53.4727, -2.2533, 250], skyline: true, detail: { shape: 'tower', height: 200.5 },
    note: 'OSM way 605806360 (South Tower, height 200.5, 66 levels): Manchester\'s tallest.' },
  { id: 'deansgate-east', name: 'Deansgate Square East Tower', osm: 'way/647012954', near: [53.4731, -2.2521, 200], skyline: true, detail: { shape: 'tower', height: 157.9 }, note: 'OSM way 647012954 (East Tower, height 157.9).' },
  { id: 'deansgate-west', name: 'Deansgate Square West Tower', osm: 'way/605806361', near: [53.4727, -2.2533, 250], skyline: true, detail: { shape: 'tower', height: 140.4 }, note: 'OSM way 605806361 (West Tower, height 140.4).' },
  { id: 'deansgate-north', name: 'Deansgate Square North Tower', osm: 'way/647012955', near: [53.4727, -2.2533, 250], skyline: true, detail: { shape: 'tower', height: 122 }, note: 'OSM way 647012955 (North Tower, height 122).' },
  { id: 'three60', name: 'Three60', osm: 'way/1190223135', near: [53.4727, -2.2533, 250], skyline: true, detail: { shape: 'tower', height: 154 }, note: 'OSM way 1190223135 (Three60, height 154).' },
  { id: 'the-blade', name: 'The Blade', osm: 'way/1190223139', near: [53.4727, -2.2533, 250], skyline: true, detail: { shape: 'tower', height: 154 }, note: 'OSM way 1190223139 (The Blade, height 154).' },
  { id: 'viadux', name: 'Viadux', osm: 'way/1301001892', near: [53.475278, -2.250278, 200], skyline: true, detail: { shape: 'tower', height: 136 }, note: 'OSM way 1301001892 (Viadux, height 136).' },
  { id: 'city-tower', name: 'City Tower', osm: 'way/132090416', near: [53.48028, -2.23833, 200], skyline: true, detail: { shape: 'slab', height: 107 }, note: 'OSM way 132090416 (City Tower, Piccadilly Plaza, height 107).' },
  { id: 'cis-tower', name: 'CIS Tower', osm: 'way/961936122', near: [53.4869, -2.2393, 250], skyline: true, detail: { shape: 'slab', height: 118 },
    note: 'OSM way 961936122 (CIS Tower); its 118 m is from OSM\'s tallest part beside it (way 647038582, height 118).' },
  { id: 'one-angel-square', name: 'One Angel Square', osm: 'way/143947389', near: [53.4869, -2.2393, 250], skyline: true, detail: { shape: 'tower', height: 72.5 }, note: 'OSM way 143947389 (One Angel Square, height 72.5): the Co-op\'s headquarters.' },
];

/** Cuttings and embankments OSM doesn't tag on this line: from The Commute's kits, where it read the Environment
 *  Agency's LIDAR, placed by chainage from the station they're at. */
const EARTHWORKS = [
  { id: 'heaton-chapel-cutting', kind: 'cutting', name: 'Heaton Chapel cutting', at: 'heaton-chapel', from: -180, to: 200, detail: { depth: 7.5, depthNorth: 4.5, walls: 'low brick walls at the foot' },
    note: 'The Commute\'s Heaton Chapel kit note, from the Environment Agency\'s LIDAR: the line runs in a cutting about 7.5 m deep by the Heaton Moor Road bridge and 4 to 5 m at the north end, with low brick walls at its foot. Its length either side of the station is from memory.' },
];

/** What's said on board, Northern's automated voice (en-GB). The wording is from memory of Northern's announcements,
 *  not a recording. */
const ANNOUNCEMENTS = [
  { when: { board: true }, text: 'Welcome aboard this Northern service to Manchester Piccadilly. This train will call at Heaton Chapel, Levenshulme and Manchester Piccadilly.' },
  { when: { approach: 'heaton-chapel' }, text: 'The next station is Heaton Chapel. Please mind the gap between the train and the platform.' },
  { when: { atAfter: 'heaton-chapel', by: 300 }, id: 'see-it-say-it', text: 'If you see something that doesn\'t look right, text the British Transport Police on 61016, or call 0800 40 50 40. We\'ll sort it. See it. Say it. Sorted.' },
  { when: { approach: 'levenshulme' }, text: 'The next station is Levenshulme. Please mind the gap between the train and the platform.' },
  { when: { approach: 'piccadilly' }, text: 'We will shortly be arriving at Manchester Piccadilly, where this train terminates. Please make sure you take all your belongings with you when you leave the train. Change here for Metrolink tram services. Thank you for travelling with Northern.' },
];
const ANNOUNCE_NOTE = 'Northern\'s style from memory (the next-station call, "mind the gap", the terminus call with Metrolink); the British Transport Police\'s "See it. Say it. Sorted." campaign and its 61016 text number are real, its exact words here from memory.';

const SECRETS = [
  { id: 'platform-0', name: 'Platform 0', place: 'stockport', text: 'Stockport has a platform 0: the bay at the south end for the trains to Hazel Grove and Buxton, one of a handful of platform zeros in Britain.',
    note: 'The platform is OSM way 155562377 (ref 0). That it is one of only a few platform zeros in Britain is from memory.' },
  { id: 'see-it-say-it', name: 'See it. Say it. Sorted.', leg: 'northern-to-piccadilly', text: 'The British Transport Police\'s announcement, heard on every train in Britain until locals can recite it.', note: 'From memory: the campaign started in 2016.' },
  { id: 'viaduct-bricks', name: 'Eleven million bricks', leg: 'northern-to-piccadilly', feature: 'stockport-viaduct', text: 'Stockport Viaduct took about eleven million bricks, among the largest brick structures in Europe; L. S. Lowry painted it.', note: 'From memory (Wikipedia, Stockport Viaduct, not read here).' },
  { id: 'pyramid-bank', name: 'The Co-op\'s pyramid', leg: 'northern-to-piccadilly', feature: 'pyramid', text: 'The blue glass pyramid by the M60 was the Co-operative Bank\'s for years; OSM now names it Royal Nawaab, a banqueting venue.', note: 'OSM way 32954436 (old_name The Co-operative Bank, name Royal Nawaab); the bank\'s years there from memory.' },
  { id: 'hat-works', name: 'Hat Works', leg: 'northern-to-piccadilly', feature: 'hat-works', text: 'Stockport was a hatting town: Wellington Mill by the viaduct is Hat Works, the UK\'s museum of hatting.', note: 'OSM node 9043881464 (Hat Works, a local museum in Wellington Mill); "the UK\'s only hat museum" is from memory, so it is left at "the UK\'s museum of hatting".' },
  { id: 'merseyway-river', name: 'The hidden Mersey', leg: 'northern-to-piccadilly', feature: 'merseyway', text: 'The Mersey runs under Merseyway: the shopping precinct was built on a deck over the river in the 1960s.', note: 'OSM tags the Mersey\'s way 566699469 tunnel=yes under the precinct; the date from The Commute\'s note.' },
  { id: 'ardwick-quiet', name: 'Ardwick', place: 'ardwick', text: 'Ardwick station sees only a few trains a day and is among the least used stations in Greater Manchester; almost everything runs straight through.', note: 'From memory (the Office of Rail and Road\'s station usage figures, not read here).' },
  { id: 'platforms-13-14', name: 'Platforms 13 and 14', place: 'piccadilly', text: 'Piccadilly\'s through platforms 13 and 14, on the far side from here, are among the busiest in Britain and the bottleneck of the north\'s railway.', note: 'Platforms 13 and 14 are OSM ways 187804328 and 187804327; the rest is from memory.' },
];

// ---------------------------------------------------------------------------------------------------------------
const O = ROUTE.origin;
const xz = (lat, lon) => toXZ(lat, lon, O);
const r6 = v => +v.toFixed(6), r1 = v => Math.round(v * 10) / 10;
const ll = (x, z) => { const p = toLatLon(x, z, O); return [r6(p.lat), r6(p.lon)]; };

// fetch
const boxes = boxesAlong(GUIDE);
const lists = [];
for (const b of boxes) lists.push(await fetchBox(b));
for (const l of LANDMARKS) lists.push(await fetchBox(boxAt(l.near[0], l.near[1], l.near[2]), 'osm-landmarks'));
const els = merge(lists);
const nodes = new Map(), ways = new Map();
for (const e of els) { if (e.type === 'node') nodes.set(e.id, e); else if (e.type === 'way') ways.set(e.id, e); }
const nxz = new Map(); for (const [id, n] of nodes) nxz.set(id, xz(n.lat, n.lon));
const P = id => nxz.get(id);
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// ---- the rail graph and the train's path ----
const rail = [...ways.values()].filter(w => w.tags?.railway === 'rail');
/** Cost per metre: the kept lines cheapest, other running lines dearer, crossovers and sidings dearer still, so the
 *  shortest path keeps to the down slow wherever the platforms allow. */
const costOf = w => ROUTE.keep.includes(w.tags['railway:track_ref']) ? 1 : !w.tags.service ? 1.6 : w.tags.service === 'crossover' ? 2.5 : 8;
const adj = new Map();
for (const w of rail) for (let i = 1; i < w.nodes.length; i++) {
  const a = w.nodes[i - 1], b = w.nodes[i]; if (!P(a) || !P(b)) continue;
  const c = dist(P(a), P(b)) * costOf(w);
  (adj.get(a) ?? adj.set(a, []).get(a)).push([b, c, w.id]); (adj.get(b) ?? adj.set(b, []).get(b)).push([a, c, w.id]);
}
function shortest(start, goal) {
  const D = new Map([[start, 0]]), prev = new Map(), done = new Set(); const heap = [[0, start]];
  const push = (d, n) => { heap.push([d, n]); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  while (heap.length) {
    const [d, u] = pop(); if (done.has(u)) continue; done.add(u); if (u === goal) break;
    for (const [v, c, wid] of adj.get(u) ?? []) { const nd = d + c; if (nd < (D.get(v) ?? Infinity)) { D.set(v, nd); prev.set(v, [u, wid]); push(nd, v); } }
  }
  if (!prev.has(goal) && start !== goal) throw new Error(`no rail path ${start} -> ${goal}`);
  const out = [[goal, null]]; for (let u = goal; prev.has(u); u = prev.get(u)[0]) { out[out.length - 1][1] = prev.get(u)[1]; out.push([prev.get(u)[0], null]); }
  return out.reverse().map(([n], i, a) => [n, i < a.length - 1 ? null : null]).map(([n], i) => n) && (() => {
    const seq = []; for (let u = goal; ; u = prev.get(u)[0]) { seq.push(u); if (!prev.has(u)) break; } seq.reverse();
    const wids = seq.slice(1).map(n => prev.get(n)[1]); return { nodes: seq, ways: wids };
  })();
}

// stations and their platforms
const stationNodes = [...nodes.values()].filter(n => n.tags?.railway === 'station');
const place = {};
for (const s of ROUTE.stations) {
  const n = stationNodes.find(n => n.tags.name === s.osmName); if (!n) throw new Error(`no station ${s.osmName}`);
  place[s.id] = { ...s, node: n, p: P(n.id) };
}
const outlineOf = w => w.nodes.map(P).filter(Boolean);
const centroid = pts => ({ x: pts.reduce((a, p) => a + p.x, 0) / pts.length, z: pts.reduce((a, p) => a + p.z, 0) / pts.length });
const platformWays = [...ways.values()].filter(w => w.tags?.railway === 'platform' && !w.tags.tram && !w.tags.bus && w.tags.highway !== 'bus_stop');
const platRef = w => w.tags.ref ?? (w.tags.name ?? '').replace(/^Platform\s*/i, '') ?? '';
function platformsAt(pl) {
  return platformWays.filter(w => { const pts = outlineOf(w); return pts.length && dist(centroid(pts), pl.p) < pl.radius; });
}
/** The running line with this track_ref nearest a platform. */
function trackBy(ref, near) {
  let best = null, bd = Infinity;
  for (const w of rail) {
    if (w.tags['railway:track_ref'] !== ref || w.tags.service === 'siding') continue;
    for (const id of w.nodes) { const p = P(id); if (!p) continue; const d = dist(p, near); if (d < bd) { bd = d; best = { w, node: id }; } }
  }
  return best;
}
const boardPl = place[ROUTE.board.place], alightPl = place[ROUTE.alight.place];
const boardPlat = platformsAt(boardPl).find(w => platRef(w) === ROUTE.board.platform);
const alightPlat = platformsAt(alightPl).find(w => platRef(w) === ROUTE.alight.platform);
if (!boardPlat || !alightPlat) throw new Error('departure or arrival platform not found in OSM');
const boardTrack = trackBy(ROUTE.board.trackRef, centroid(outlineOf(boardPlat)));
const alightTrack = trackBy(ROUTE.alight.trackRef, centroid(outlineOf(alightPlat)));
// the far (buffer) end of the arrival line: follow its track_ref ways to a node with one neighbour
let bufferNode = null;
{
  const seen = new Set(); const stack = [alightTrack.w]; const ends = [];
  while (stack.length) { const w = stack.pop(); if (seen.has(w.id)) continue; seen.add(w.id); for (const id of [w.nodes[0], w.nodes[w.nodes.length - 1]]) { if ((adj.get(id) ?? []).length === 1) ends.push(id); for (const [, , wid] of adj.get(id) ?? []) { const o = ways.get(wid); if (o?.tags['railway:track_ref'] === ROUTE.alight.trackRef) stack.push(o); } } }
  // the end nearest the platform's far end from Stockport: farthest from the departure station
  bufferNode = ends.sort((a, b) => dist(P(b), boardPl.p) - dist(P(a), boardPl.p))[0];
}
// a start well south: the kept line's node nearest the guide's first point
let startNode = null; { let bd = Infinity; const g = xz(...GUIDE[0]); for (const w of rail) if (ROUTE.keep.includes(w.tags['railway:track_ref'])) for (const id of w.nodes) { const p = P(id); if (p && dist(p, g) < bd) { bd = dist(p, g); startNode = id; } } }
const legs = [shortest(startNode, boardTrack.node), shortest(boardTrack.node, alightTrack.node), shortest(alightTrack.node, bufferNode)];
const pathNodes = [], pathWays = [];
for (const [k, l] of legs.entries()) { pathNodes.push(...(k ? l.nodes.slice(1) : l.nodes)); pathWays.push(...l.ways); }
const pathSet = new Set(pathNodes);

// dense chainage along the path, then trim to start `before` m short of the departure platform's south end
const dense = pathNodes.map(P); const ds = [0]; for (let i = 1; i < dense.length; i++) ds.push(ds[i - 1] + dist(dense[i - 1], dense[i]));
const denseTrack = { s: ds };
function nearestDense(p) { let best = Infinity, bs = 0; for (let i = 1; i < dense.length; i++) { const a = dense[i - 1], b = dense[i], ex = b.x - a.x, ez = b.z - a.z, L2 = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.z - a.z) * ez) / L2)); const d = Math.hypot(p.x - a.x - ex * t, p.z - a.z - ez * t); if (d < best) { best = d; bs = ds[i - 1] + t * Math.sqrt(L2); } } return bs; }
const boardS = outlineOf(boardPlat).map(nearestDense); const sStart = Math.min(...boardS) - ROUTE.before;
const sEnd = ds[ds.length - 1];
function denseAt(s) { let i = 1; while (i < ds.length - 1 && ds[i] < s) i++; const t = (s - ds[i - 1]) / ((ds[i] - ds[i - 1]) || 1); return { x: dense[i - 1].x + (dense[i].x - dense[i - 1].x) * t, z: dense[i - 1].z + (dense[i].z - dense[i - 1].z) * t }; }
const samples = []; for (let s = sStart; s < sEnd - 5; s += 20) samples.push(denseAt(s)); samples.push(denseAt(sEnd));
const trackLL = samples.map(p => ll(p.x, p.z));
const track = new Track(trackLL, O);
const L = track.length;
const sOf = p => track.nearest(p.x, p.z).s;
const offOf = p => track.nearest(p.x, p.z).offset;
console.log(`track: ${(L / 1000).toFixed(2)} km, ${trackLL.length} points, from ${ROUTE.before} m before Stockport's platform ${ROUTE.board.platform}`);
denseTrack.trim = sStart;

// ---- per-segment tags along the path: speeds, wires, bridges ----
const segs = []; // {s0, s1, w, a, b}
for (let i = 1; i < pathNodes.length; i++) {
  const a = P(pathNodes[i - 1]), b = P(pathNodes[i]); const s0 = ds[i - 1] - sStart, s1 = ds[i] - sStart;
  if (s1 <= 0 || s0 >= L) continue;
  segs.push({ s0: Math.max(0, s0), s1: Math.min(L, s1), w: ways.get(pathWays[i - 1]), a, b, na: pathNodes[i - 1], nb: pathNodes[i] });
}
const mphOf = v => { if (!v) return null; const m = /^(\d+(?:\.\d+)?)\s*(mph)?/.exec(v.trim()); return m ? (m[2] ? +m[1] : Math.round(+m[1] / 1.609)) : null; };
const speeds = []; for (const g of segs) { const v = mphOf(g.w.tags.maxspeed); if (v === null) continue; if (!speeds.length) speeds.push([0, v]); else if (speeds[speeds.length - 1][1] !== v) speeds.push([Math.round(g.s0), v]); }
const electrified = []; for (const g of segs) { const v = !!g.w.tags.electrified && g.w.tags.electrified !== 'no'; if (!electrified.length) electrified.push([0, v]); else if (electrified[electrified.length - 1][1] !== v) electrified.push([Math.round(g.s0), v]); }
const refsUsed = [...new Set(segs.map(g => g.w.tags['railway:track_ref'] ?? '?'))];

// ---- geometry helpers ----
function cross(a, b, c, d) { // segment ab with cd: the point, or null
  const r = { x: b.x - a.x, z: b.z - a.z }, q = { x: d.x - c.x, z: d.z - c.z }, den = r.x * q.z - r.z * q.x; if (Math.abs(den) < 1e-9) return null;
  const t = ((c.x - a.x) * q.z - (c.z - a.z) * q.x) / den, u = ((c.x - a.x) * r.z - (c.z - a.z) * r.x) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { x: a.x + r.x * t, z: a.z + r.z * t } : null;
}
function inPoly(p, poly) { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a.z > p.z) !== (b.z > p.z) && p.x < (b.x - a.x) * (p.z - a.z) / (b.z - a.z) + a.x) c = !c; } return c; }
/** Where a way crosses the train's track: [{ p, s, seg }]. */
function crossings(w) {
  const out = []; const pts = w.nodes.map(P);
  for (let i = 1; i < pts.length; i++) { const c = pts[i - 1], d = pts[i]; if (!c || !d) continue;
    for (const g of segs) { if (Math.max(c.x, d.x) < Math.min(g.a.x, g.b.x) - 1 || Math.min(c.x, d.x) > Math.max(g.a.x, g.b.x) + 1) continue; const p = cross(g.a, g.b, c, d); if (p) out.push({ p, s: sOf(p), seg: g }); } }
  return out;
}
const layer = w => +(w.tags?.layer ?? (w.tags?.bridge ? 1 : w.tags?.tunnel ? -1 : 0));
const bridgeOutlines = [...ways.values()].filter(w => w.tags?.man_made === 'bridge').map(w => ({ w, poly: outlineOf(w) }));
const bridgeAt = p => bridgeOutlines.find(b => b.poly.length > 2 && inPoly(p, b.poly))?.w;
const RANK = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'service', 'pedestrian', 'cycleway', 'footway', 'path', 'steps'];
const rank = w => { const h = (w.tags.highway ?? '').replace('_link', ''); const i = RANK.indexOf(h); return i < 0 ? (w.tags.railway ? 3 : 20) : i; };
const label = w => w.tags.ref && w.tags.name ? `${w.tags.name} (${w.tags.ref})` : w.tags.name ?? w.tags.ref ?? (w.tags.railway ? 'a railway' : w.tags.highway === 'footway' || w.tags.highway === 'path' ? 'a footpath' : 'a road');
const clipLL = (w, r = 60) => w.nodes.map(P).filter(p => p && Math.abs(offOf(p)) < r).map(p => ll(p.x, p.z));

const features = [];
// ---- bridges carrying the train (runs of path segments with a bridge tag), and what they cross ----
{
  const runs = []; let cur = null;
  for (const g of segs) { const b = g.w.tags.bridge; if (b && b !== 'no') { const key = g.w.tags['bridge:name'] ?? b; if (cur && cur.key === key && g.s0 - cur.s1 < 2) { cur.s1 = g.s1; cur.segs.push(g); } else runs.push(cur = { key, s0: g.s0, s1: g.s1, segs: [g], w: g.w }); } else cur = null; }
  const under = [...ways.values()].filter(w => (w.tags?.highway || w.tags?.waterway || (w.tags?.railway && w.tags.railway !== 'platform')) && !pathWays.includes(w.id) && w.tags.highway !== 'construction');
  for (const r of runs) {
    const beneath = [];
    for (const w of under) { if (layer(w) >= layer(r.w) && !(w.tags.tunnel || w.tags.waterway)) continue; if (w.tags.bridge && layer(w) >= layer(r.w)) continue; for (const c of crossings(w)) if (c.s >= r.s0 - 3 && c.s <= r.s1 + 3) beneath.push({ w, s: c.s, p: c.p }); }
    const names = [...new Set(beneath.sort((a, b) => a.s - b.s).filter(b => !(b.w.tags.highway === 'footway' && b.w.tags.footway === 'sidewalk')).map(b => label(b.w)))];
    const named = r.w.tags['bridge:name'], mb = bridgeAt(r.segs[0].a) ?? bridgeAt(r.segs[r.segs.length - 1].b) ?? bridgeAt({ x: (r.segs[0].a.x + r.segs[0].b.x) / 2, z: (r.segs[0].a.z + r.segs[0].b.z) / 2 });
    const len = r.s1 - r.s0, isVia = r.w.tags.bridge === 'viaduct' || len > 120;
    const nm = named ?? mb?.tags?.['bridge:name'] ?? mb?.tags?.name ?? (names.length ? (isVia ? `Viaduct over ${names.slice(0, 3).join(', ')}${names.length > 3 ? ' and more' : ''}` : `Bridge over ${names.slice(0, 2).join(' and ')}`) : isVia ? 'Viaduct' : 'Underbridge');
    const id = (named ?? nm).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + (named ? '' : `-${Math.round(r.s0)}`);
    const detail = { carries: 'the line', crosses: names.join('; ') || 'nothing OSM marks', length: Math.round(len), osmBridge: r.w.tags.bridge };
    if (mb?.tags?.ref) detail.ref = mb.tags.ref; if (mb?.tags?.['bridge:structure']) detail.structure = mb.tags['bridge:structure'];
    const f = { id, kind: isVia ? 'viaduct' : 'bridge', name: nm, from: Math.round(r.s0), to: Math.round(r.s1), detail, osm: `way/${r.w.id}`,
      note: `${SRC}: the run of the train's track tagged bridge=${r.w.tags.bridge}${named ? ` (bridge:name ${named})` : ''}; what it crosses from the ways beneath it${mb ? `; the bridge outline is way ${mb.id}` : ''}.` };
    if (mb) f.path = outlineOf(mb).map(p => ll(p.x, p.z));
    features.push(f);
    // the river and the big roads it crosses, as their own features
    for (const b of beneath) {
      const t = b.w.tags;
      if (t.waterway === 'river' || t.waterway === 'canal' || /^(motorway|trunk|primary)$/.test(t.highway ?? '')) {
        const fid = (t.ref ?? t.name ?? 'crossing').toLowerCase().replace(/[^a-z0-9]+/g, '-');
        if (features.some(f => f.id === fid)) continue;
        features.push({ id: fid, kind: t.waterway ? 'river' : 'road', name: t.ref && t.name ? `${t.name} (${t.ref})` : t.name ?? t.ref, from: Math.round(b.s), to: Math.round(b.s), at: { lat: r6(nodes.get(b.w.nodes[0]) ? toLatLon(b.p.x, b.p.z, O).lat : 0), lon: r6(toLatLon(b.p.x, b.p.z, O).lon) },
          worth: !!(t.waterway === 'river' || t.highway === 'motorway'), detail: { under: nm, ...(t.highway ? { highway: t.highway, lanes: t.lanes ?? '' } : { waterway: t.waterway }) }, path: clipLL(b.w, 250), osm: `way/${b.w.id}`,
          note: `${SRC}: way ${b.w.id} (${t.waterway ?? t.highway}) where it passes under ${nm}.` });
      }
    }
  }
}
// the viaduct's own detail: OSM gives where it is; the rest from the sources The Commute cites
{
  const v = features.find(f => f.name === 'Stockport Viaduct');
  if (v) {
    Object.assign(v.detail, { arches: 27, height: 34, built: '1839-40', widened: '1887-89, on its west side, to four tracks', material: 'red brick', floodlit: 'yes' });
    v.worth = true;
    v.note += ` Its 27 arches and 34 m over the Mersey, its building in 1839-40 by George Watson Buck and widening in 1887-89 on the west side: ${COMMUTE} (geograph 1073460, 8038086; Commons: Category:Stockport Viaduct).`;
  }
}
// ---- bridges over the train: every bridged way above its track, grouped where they cross within 20 m ----
{
  const cs = [];
  for (const w of ways.values()) {
    const t = w.tags; if (!t || !(t.highway || t.railway || t.waterway) || pathWays.includes(w.id) || t.railway === 'platform') continue;
    if (!(t.bridge && t.bridge !== 'no') && !(t.highway && t.layer && +t.layer > 0)) continue;
    for (const c of crossings(w)) { if (c.s < 1 || c.s > L - 1) continue; if (c.seg.w.tags.bridge && layer(c.seg.w) >= layer(w)) continue; if (t.indoor) continue; cs.push({ ...c, w }); }
  }
  cs.sort((a, b) => a.s - b.s);
  const groups = []; for (const c of cs) { const g = groups[groups.length - 1]; if (g && c.s - g.s1 < 20) { g.s1 = c.s; g.cs.push(c); } else groups.push({ s0: c.s, s1: c.s, cs: [c] }); }
  for (const g of groups) {
    const main = g.cs.slice().sort((a, b) => rank(a.w) - rank(b.w))[0].w;
    const mb = g.cs.map(c => bridgeAt(c.p)).find(Boolean);
    const roads = [...new Set(g.cs.slice().sort((a, b) => rank(a.w) - rank(b.w)).map(c => label(c.w)))];
    const name = mb?.tags?.['bridge:name'] ?? (main.tags.name ? `${main.tags.name} bridge` : main.tags.railway ? 'Railway bridge' : rank(main) >= 10 ? 'Footbridge' : 'Road bridge');
    const widths = g.cs.map(c => +(c.w.tags.width ?? (rank(c.w) >= 9 ? 3 : 8)));
    const deck = Math.max(...widths, g.s1 - g.s0 + Math.max(...widths));
    const f = { id: `over-${Math.round((g.s0 + g.s1) / 2)}`, kind: 'overbridge', name, from: Math.round(g.s0 - deck / 2 + (g.s1 - g.s0) / 2), to: Math.round(g.s1 + deck / 2 - (g.s1 - g.s0) / 2),
      detail: { carries: roads.join('; '), deck: Math.round(deck), ...(mb?.tags?.ref ? { ref: mb.tags.ref } : {}), ...(mb?.tags?.['bridge:structure'] ? { structure: mb.tags['bridge:structure'] } : {}), highway: main.tags.highway ?? main.tags.railway ?? '' },
      path: clipLL(main, 40), osm: `way/${main.id}`,
      note: `${SRC}: ${g.cs.length} bridged way${g.cs.length > 1 ? 's' : ''} over the train's track (${g.cs.map(c => c.w.id).join(', ')})${mb ? `, inside the bridge outline way ${mb.id}` : ''}; its depth along the line from their widths (OSM's width tag, or 8 m a road and 3 m a path where none).` };
    if (mb) f.outline = outlineOf(mb).map(p => ll(p.x, p.z));
    features.push(f);
  }
}
// tunnels on the train's own track (OSM tags a wide overbridge so), with what runs over them
{
  let cur = null; const runs = [];
  for (const g of segs) { if (g.w.tags.tunnel === 'yes') { if (cur && g.s0 - cur.s1 < 2) cur.s1 = g.s1; else runs.push(cur = { s0: g.s0, s1: g.s1, w: g.w }); } else cur = null; }
  for (const r of runs) {
    const over = []; for (const w of ways.values()) if (w.tags?.highway && !pathWays.includes(w.id) && !w.tags.tunnel) for (const c of crossings(w)) if (c.s > r.s0 - 2 && c.s < r.s1 + 2) over.push(w);
    const names = [...new Set(over.sort((a, b) => rank(a) - rank(b)).map(label))];
    const nm = names.length ? `Under ${names[0]}` : 'Covered way';
    features.push({ id: `tunnel-${Math.round(r.s0)}`, kind: 'tunnel', name: nm, from: Math.round(r.s0), to: Math.round(r.s1), detail: { over: names.join('; '), length: Math.round(r.s1 - r.s0) }, osm: `way/${r.w.id}`,
      note: `${SRC}: the train's track is tagged tunnel=yes here (way ${r.w.id}); what runs over it from the ways that cross it.` });
  }
}
// ---- junctions near the track ----
{
  const seen = new Map();
  for (const n of nodes.values()) { const t = n.tags; if (!t || !/Junction/.test(t.name ?? '') || !(t.railway === 'junction' || t.railway === 'switch' || !t.highway)) continue; if (t.highway) continue;
    const p = P(n.id), q = track.nearest(p.x, p.z); if (Math.abs(q.offset) > 60 || q.s <= 0 || q.s >= L) continue;
    const prev = seen.get(t.name); if (!prev || Math.abs(q.offset) < Math.abs(prev.off)) seen.set(t.name, { n, s: q.s, off: q.offset }); }
  for (const [name, j] of seen) features.push({ id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, ''), kind: 'junction', name, from: Math.round(j.s), to: Math.round(j.s), at: { lat: r6(j.n.lat), lon: r6(j.n.lon) }, osm: `node/${j.n.id}`, note: `${SRC}: node ${j.n.id} (railway=${j.n.tags.railway ?? '-'}).` });
}
// ---- depots and sidings: named railway land within 300 m ----
{
  for (const w of ways.values()) { const t = w.tags; if (!t?.name || !(t.landuse === 'railway' || t.railway === 'yard' || t.railway === 'depot')) continue; if (LANDMARKS.some(l => l.osm === `way/${w.id}`)) continue;
    const pts = outlineOf(w); if (pts.length < 3) continue; const c = centroid(pts), q = track.nearest(c.x, c.z); if (Math.abs(q.offset) > 300 || q.s <= 0 || q.s >= L) continue;
    const ss = pts.map(sOf); features.push({ id: t.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), kind: 'depot', name: t.name, from: Math.round(Math.min(...ss)), to: Math.round(Math.max(...ss)), at: (([lat, lon]) => ({ lat, lon }))(ll(c.x, c.z)), path: pts.map(p => ll(p.x, p.z)), osm: `way/${w.id}`, note: `${SRC}: way ${w.id} (${t.landuse ? 'landuse=' + t.landuse : 'railway=' + t.railway}).` }); }
  // the sidings by name, where the lines along the track are named and not running lines
  const named = new Map();
  for (const w of rail) { const t = w.tags; if (!t.service || !t.name || pathWays.includes(w.id) || !/Sidings|Depot|Shed/.test(t.name)) continue; const pts = outlineOf(w); if (!pts.length) continue; const c = centroid(pts), q = track.nearest(c.x, c.z); if (Math.abs(q.offset) > 150 || q.s <= 0 || q.s >= L) continue; const g = named.get(t.name) ?? named.set(t.name, { ss: [], ids: [], c }).get(t.name); g.ss.push(...pts.map(sOf)); g.ids.push(w.id); }
  for (const [name, g] of named) { const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-'); if (features.some(f => f.id === id)) continue; features.push({ id, kind: 'depot', name, from: Math.round(Math.max(0, Math.min(...g.ss))), to: Math.round(Math.min(L, Math.max(...g.ss))), at: (([lat, lon]) => ({ lat, lon }))(ll(g.c.x, g.c.z)), osm: `way/${g.ids[0]}`, note: `${SRC}: the sidings OSM names ${name} (ways ${g.ids.slice(0, 6).join(', ')}${g.ids.length > 6 ? ', ...' : ''}).` }); }
}
// ---- landmarks ----
for (const l of LANDMARKS) {
  const [type, id] = l.osm.split('/'); const e = type === 'way' ? ways.get(+id) : nodes.get(+id);
  let pts = e && type === 'way' ? outlineOf(e) : e ? [P(e.id)] : null; if (pts && !pts.length) pts = null;
  if (!pts) { console.warn(`landmark ${l.id}: ${l.osm} not in the fetched data, at its fallback point`); pts = [xz(l.near[0], l.near[1])]; }
  const c = centroid(pts.length > 1 && dist(pts[0], pts[pts.length - 1]) < 0.5 ? pts.slice(0, -1) : pts), s = Math.round(sOf(c));
  const detail = { ...l.detail }; if (e?.tags?.height && !detail.height) detail.height = parseFloat(e.tags.height);
  if (l.skyline) detail.skyline = 'yes';
  const f = { id: l.id, kind: l.kind ?? 'landmark', name: l.name, from: s, to: s, at: (([lat, lon]) => ({ lat, lon }))(ll(c.x, c.z)), detail, osm: l.osm, note: l.note };
  if (l.worth) f.worth = true; if (pts.length > 2) f.path = pts.map(p => ll(p.x, p.z));
  features.push(f);
}
// ---- earthworks ----
const callAt = {}; // filled below; earthworks need the stations' chainage, so they come after the calls

// ---- stations: platforms, structures, calls, passes ----
const places = {}; const calls = [], passes = [];
for (const s of ROUTE.stations) {
  const pl = place[s.id];
  const def = { name: pl.node.tags.name, lat: r6(pl.node.lat), lon: r6(pl.node.lon), lang: 'en-GB', osm: `node/${pl.node.id}`, platforms: [], structures: [] };
  let ourPlat = null, ourS = null;
  for (const w of platformsAt(pl)) {
    const t = w.tags; const pts = outlineOf(w); if (pts.length < 2) continue;
    const closed = w.nodes[0] === w.nodes[w.nodes.length - 1] && pts.length > 3;
    // a platform drawn as a line: give it a 4 m width away from the nearest running line (OSM has none)
    let outline = closed ? pts.slice(0, -1) : null;
    if (!outline) {
      const nearRail = p => { let bd = Infinity, bp = null; for (const r of rail) for (let i = 1; i < r.nodes.length; i++) { const a = P(r.nodes[i - 1]), b = P(r.nodes[i]); if (!a || !b) continue; const ex = b.x - a.x, ez = b.z - a.z, L2 = ex * ex + ez * ez || 1, u = Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.z - a.z) * ez) / L2)); const q = { x: a.x + ex * u, z: a.z + ez * u }, d = dist(p, q); if (d < bd) { bd = d; bp = q; } } return bp; };
      const mid = centroid(pts), q = nearRail(mid), nx = (mid.x - q.x) / (dist(mid, q) || 1), nz = (mid.z - q.z) / (dist(mid, q) || 1);
      outline = [...pts, ...pts.slice().reverse().map(p => ({ x: p.x + nx * 4, z: p.z + nz * 4 }))];
    }
    const id = platRef(w) || `w${w.id}`;
    const pd = { id, outline: outline.map(p => ll(p.x, p.z)), osm: `way/${w.id}` };
    if (t['abandoned:railway'] || t.disused) pd.abandoned = true;
    for (const k of ['shelter', 'bench', 'lit', 'covered']) if (t[k] === 'yes') pd[k] = true;
    if (t.tactile_paving === 'yes') pd.tactile = true;
    // the edge facing the train's track, where the platform is beside it
    const offs = outline.map(p => ({ p, q: track.nearest(p.x, p.z) }));
    const minOff = Math.min(...offs.map(o => Math.abs(o.q.offset)));
    if (minOff < 3.2) {
      const near = offs.filter(o => Math.abs(o.q.offset) < minOff + 1.2).sort((a, b) => a.q.s - b.q.s);
      pd.edge = near.map(o => ll(o.p.x, o.p.z)); pd.side = near.reduce((a, o) => a + o.q.offset, 0) > 0 ? 'right' : 'left';
      pd.note = `${SRC}: way ${w.id}${closed ? '' : ' (a line in OSM, given 4 m width away from its track)'}; the edge is its outline's points within 1.2 m of the nearest to the train's track, and the side is worked out from the track.`;
      const ss = near.map(o => o.q.s); const span = [Math.min(...ss), Math.max(...ss)];
      if (span[1] - span[0] > 40 && (!ourPlat || (s.id === ROUTE.board.place && id === ROUTE.board.platform) || (s.id === ROUTE.alight.place && id === ROUTE.alight.platform))) { ourPlat = pd; ourS = span; }
    } else pd.note = `${SRC}: way ${w.id}${closed ? '' : ' (a line in OSM, given 4 m width away from its track)'}; not beside the train's track.`;
    def.platforms.push(pd);
  }
  // the station's buildings, canopies, train shed, signal boxes and footbridges, from OSM
  for (const w of ways.values()) {
    const t = w.tags; if (!t) continue; const pts = outlineOf(w); if (pts.length < 2) continue; const c = centroid(pts); if (dist(c, pl.p) > pl.radius) continue;
    let kind = null;
    if (t.building === 'roof') kind = t['roof:shape'] === 'round' || +(t.height ?? 0) > 15 ? 'shed' : 'canopy';
    else if (t.building === 'train_station' || (t.building && /Station|Ticket/i.test(t.name ?? ''))) kind = 'building';
    else if (t.railway === 'signal_box') kind = 'signalbox';
    else if ((t.highway === 'footway' || t.highway === 'steps') && t.bridge === 'yes' && !t.footway) {
      if (!rail.some(r => { const rp = r.nodes.map(P); for (let i = 1; i < rp.length; i++) for (let k = 1; k < pts.length; k++) if (rp[i - 1] && rp[i] && cross(rp[i - 1], rp[i], pts[k - 1], pts[k])) return true; return false; })) continue;
      kind = 'footbridge';
    }
    if (!kind) continue;
    const st = { kind, osm: `way/${w.id}`, outline: (kind === 'footbridge' ? pts : pts.slice(0, -1)).map(p => ll(p.x, p.z)) };
    if (t.name) st.name = t.name; if (t.height) st.height = parseFloat(t.height); if (t.min_height) st.minHeight = parseFloat(t.min_height);
    if (t['building:levels']) st.levels = +t['building:levels']; if (t['roof:shape']) st.roof = t['roof:shape']; if (t['roof:height']) st.roofHeight = parseFloat(t['roof:height']);
    if (t.layer) st.layer = +t.layer; if (t['roof:material'] || t['building:material']) st.material = t['roof:material'] ?? t['building:material'];
    st.note = `${SRC}: way ${w.id} (${Object.entries(t).filter(([k]) => /^(building|roof:shape|height|railway|highway|bridge)$/.test(k)).map(([k, v]) => `${k}=${v}`).join(', ')}).`;
    def.structures.push(st);
  }
  if (s.id === 'heaton-chapel') def.note = 'From The Commute\'s kit note (photos: geograph 7949299, 4005063 and others): the line runs in a brick-walled cutting; the Heaton Moor Road bridge at the south end is dark brick on segmental arches; no footbridge (passengers cross on the road bridge); a two-storey Victorian brick booking office at road level; curved-roofed canopies on blue posts. Platforms from OSM.';
  if (s.id === 'stockport') def.note = 'Platforms 0 to 4 from OSM: west to east, 4 and 3 on the west island, 2 and 1 on the east, 0 the bay (The Commute\'s layout note agrees). The train boards at 4, on the island\'s west face.';
  if (s.id === 'piccadilly') def.note = 'Platforms 1 to 14 and the train shed (two round glass roofs, 22 m high, OSM ways 137862300 and 137862338) from OSM; 13 and 14 are the through platforms on the south side. The stopper uses 5 (The Commute\'s platformNote: 5 to 9 the longest, used by long-distance trains; 5 is a game choice for the stopper there, kept here).';
  if (!def.platforms.length) delete def.platforms; if (!def.structures.length) delete def.structures;
  places[s.id] = def;
  if (s.pass) { passes.push({ place: s.id, at: Math.round(sOf(pl.p)) }); continue; }
  let at;
  if (s.id === ROUTE.alight.place) at = Math.round(L - ROUTE.bufferGap - ROUTE.trainLength / 2);
  else { if (!ourPlat) throw new Error(`no platform beside the track at ${s.id}`); at = Math.round((ourS[0] + ourS[1]) / 2); }
  callAt[s.id] = at;
  calls.push({ place: s.id, at, platform: ourPlat?.id ?? ROUTE.alight.platform, ...ROUTE.times[s.id] });
}
for (const e of EARTHWORKS) { const c = callAt[e.at] ?? 0; features.push({ id: e.id, kind: e.kind, name: e.name, from: Math.max(0, Math.round(c + e.from)), to: Math.min(Math.round(L), Math.round(c + e.to)), detail: e.detail, note: e.note }); }
features.sort((a, b) => a.from - b.from || a.to - b.to);

// announcements: the approach call 600 m before each stop (or at the stop's start for the first)
const announcements = ANNOUNCEMENTS.map(a => {
  const out = { lang: 'en-GB', text: a.text };
  if (a.id) out.id = a.id;
  if (a.when.atAfter) out.when = { at: callAt[a.when.atAfter] + a.when.by };
  else out.when = a.when;
  return out;
});
const secrets = SECRETS.map(s => { const o = { ...s }; if (s.id === 'see-it-say-it') o.at = announcements.find(a => a.id === 'see-it-say-it').when.at; if (s.feature) { const f = features.find(f => f.id === s.feature); if (f) o.at = f.from; delete o.feature; } return o; });

// ---- the neighbouring tracks seen from the window: every OSM rail way within 60 m, less the train's own ----
const lines = [];
{
  const onPath = new Set(); for (let i = 1; i < pathNodes.length; i++) onPath.add(`${pathNodes[i - 1]},${pathNodes[i]}`), onPath.add(`${pathNodes[i]},${pathNodes[i - 1]}`);
  for (const w of rail) {
    let run = [];
    const flush = () => { if (run.length > 1) { const o = { points: run.map(p => ll(p.x, p.z)), osm: `way/${w.id}` }; const t = w.tags; if (t['railway:track_ref']) o.ref = t['railway:track_ref']; if (t.name) o.name = t.name; if (t.service) o.service = t.service; o.electrified = !!t.electrified && t.electrified !== 'no'; if (t.bridge && t.bridge !== 'no') o.bridge = true; if (t.tunnel === 'yes') o.tunnel = true; if (t.covered === 'yes') o.covered = true; lines.push(o); } run = []; };
    for (let i = 0; i < w.nodes.length; i++) {
      const p = P(w.nodes[i]); if (!p) { flush(); continue; }
      const q = track.nearest(p.x, p.z); const near = Math.abs(q.offset) < 60 && q.s > -1 && q.s < L + 1;
      const shared = i > 0 && onPath.has(`${w.nodes[i - 1]},${w.nodes[i]}`);
      if (shared) { flush(); run.push(p); continue; }
      if (near) run.push(p); else flush();
    }
    flush();
  }
}
// drop runs that are only a node of our own track
const linesOut = lines.filter(l => l.points.length > 1);

const leg = {
  kind: 'rail', id: ROUTE.leg.id, from: ROUTE.leg.from, to: ROUTE.leg.to, service: ROUTE.service,
  track: trackLL, speeds, electrified, calls, passes, features, announcements, lines: linesOut,
  notes: {
    track: `${SRC}: the shortest path through OSM's rail ways keeping to railway:track_ref ${ROUTE.keep.join('/')} (the down slow) where it can (track_refs used: ${refsUsed.join(', ')}), from ${ROUTE.before} m before the south end of Stockport's platform ${ROUTE.board.platform} (OSM way ${boardPlat.id}) along its line (track_ref ${ROUTE.board.trackRef}, way ${boardTrack.w.id}) to the buffer stops of Piccadilly's platform ${ROUTE.alight.platform} (way ${alightPlat.id}; its line way ${alightTrack.w.id}), resampled every 20 m. Chainage 0 is its first point.`,
    speeds: `${SRC}: maxspeed of the OSM ways the track runs on, in mph, each from where it starts (a way without one holds the speed before it). These are the permitted speeds of the line, not what a stopper reaches between close stations.`,
    electrified: `${SRC}: electrified=contact_line on the ways the track runs on (25 kV overhead, frequency 50 in OSM).`,
    calls: `The stopping points: the middle of the platform edge beside the track at each through station, and ${ROUTE.bufferGap} m plus half a ${ROUTE.trainLength} m train short of Piccadilly's buffers (a three-car Class 323's length, from memory).`,
    times: ROUTE.timesNote,
    announcements: ANNOUNCE_NOTE,
    lines: `${SRC}: every railway=rail way within 60 m of the train's track, clipped there, less the train's own segments: the other lines of the four-track railway, the junctions' lines, the sidings and depots.`,
  },
  note: 'A Northern stopper from Stockport\'s platform 4 over Stockport Viaduct, calling at Heaton Chapel and Levenshulme, passing Ardwick, into Manchester Piccadilly\'s platform 5. Which side each landmark is on is worked out from its position and the track (src/sim/route.ts, sideOf).',
};
const out = {
  id: ROUTE.id, name: ROUTE.name, origin: O, date: ROUTE.date, start: ROUTE.start,
  note: `Built by tools/osm-to-route.mjs from OpenStreetMap (${SRC}); © OpenStreetMap contributors, ODbL. Each place, platform, structure and feature has a note saying where it came from; anything from memory says so.`,
  places, legs: [leg], secrets,
};

// summary
console.log(`calls: ${calls.map(c => `${c.place} ${c.at} (p${c.platform})`).join(', ')}; passes ${passes.map(p => `${p.place} ${p.at}`).join(', ')}`);
console.log(`speeds: ${speeds.map(([s, v]) => `${s}:${v}`).join(' ')}`);
console.log(`electrified: ${JSON.stringify(electrified)}`);
for (const f of features) console.log(`  ${String(f.from).padStart(5)}-${String(f.to).padEnd(5)} ${f.kind.padEnd(10)} ${f.name}${f.detail?.crosses ? ' — ' + f.detail.crosses.slice(0, 90) : f.detail?.carries ? ' — ' + f.detail.carries.slice(0, 90) : ''}`);
for (const [id, p] of Object.entries(places)) console.log(`  ${id}: platforms ${(p.platforms ?? []).map(q => q.id + (q.side ? `(${q.side})` : '')).join(' ')}; structures ${(p.structures ?? []).map(s => s.kind).join(' ')}`);
console.log(`lines: ${linesOut.length} runs, ${linesOut.reduce((a, l) => a + l.points.length, 0)} points`);

if (process.argv.includes('--write')) {
  const file = join(root, 'src/data/routes', ROUTE.id + '.json');
  // compact: one array of numbers per line, so the file diffs and reads
  const text = JSON.stringify(out, null, 1).replace(/\[\s+(-?[\d.]+),\s+(-?[\d.]+)\s+\]/g, '[$1, $2]');
  JSON.parse(text); writeFileSync(file, text + '\n');
  console.log(`wrote ${file} (${(text.length / 1024).toFixed(0)} kB)`);
}
