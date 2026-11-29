#!/usr/bin/env node
// Every track along a route's rail leg as OpenStreetMap maps it, for the renderer to draw (src/render/tracks.ts):
// each railway=rail way within reach of the line, at its full geometry (not resampled), split where ways meet so each
// piece runs from one junction node to the next, with its service (crossover, siding, yard), track_ref, wires,
// bridge or tunnel; and the nodes where track ends or divides (railway=switch with its railway:switch type,
// railway=crossing for a diamond, railway=buffer_stop, and any other node where three or more pieces meet).
// Near the stations named in STATIONS every track within their radius is kept whole (the throat, the platform roads,
// the sidings by the buffers). Written to src/data/routes/<route>.tracks.json beside the route, merged into the leg by
// src/sim/tracks.ts. OSM from the main API in small boxes, cached in data/raw/ (tools/osm-fetch.mjs).
//
//    node tools/osm-to-tracks.mjs            fetches what isn't cached, prints a summary
//    node tools/osm-to-tracks.mjs --write    and writes src/data/routes/stockport-piccadilly.tracks.json
import { register } from 'tsx/esm/api';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fetchBox, boxesAlong, boxAt, merge, GUIDE, root } from './osm-fetch.mjs';

register();
const { Track } = await import('../src/sim/route.ts');
const { toXZ } = await import('../src/sim/geo.ts');

const TODAY = '2026-11-29';
const SRC = `OpenStreetMap contributors (ODbL), main API, ${TODAY}, tools/osm-to-tracks.mjs`;
const ROUTE_FILE = join(root, 'src/data/routes/stockport-piccadilly.json');
const OUT = join(root, 'src/data/routes/stockport-piccadilly.tracks.json');
/** How far either side of any run's track a way is kept, m. */
const REACH = 60;
/** Station areas kept whole: [lat, lon, radius m]. Piccadilly from Ardwick Junction's crossovers to the buffers,
 *  with the through platforms 13 and 14 and the Mayfield side. */
const STATIONS = [{ id: 'piccadilly', lat: 53.4765, lon: -2.2275, radius: 520 }];

const route = JSON.parse(readFileSync(ROUTE_FILE, 'utf8'));
const O = route.origin;
const xz = (lat, lon) => toXZ(lat, lon, O);
const r7 = v => +v.toFixed(7);

const lists = [];
for (const b of boxesAlong(GUIDE)) lists.push(await fetchBox(b));
for (const s of STATIONS) for (const [dl, dn] of [[0, 0], [0.0025, 0.004], [-0.0025, 0.004], [0.0025, -0.004], [-0.0025, -0.004]]) lists.push(await fetchBox(boxAt(s.lat + dl, s.lon + dn, 420), 'osm-stations'));
const els = merge(lists);
const nodes = new Map(), ways = new Map();
for (const e of els) { if (e.type === 'node') nodes.set(e.id, e); else if (e.type === 'way') ways.set(e.id, e); }
const P = id => { const n = nodes.get(id); return n ? xz(n.lat, n.lon) : null; };

// the runs' tracks, to keep what's within reach
const runTracks = [];
for (const leg of route.legs) if (leg.kind === 'rail') {
  runTracks.push(new Track(leg.track, O));
  for (const s of leg.services ?? []) if (s.track) runTracks.push(new Track(s.track, O));
}
const stationsXZ = STATIONS.map(s => ({ ...s, ...xz(s.lat, s.lon) }));
const keep = p => stationsXZ.some(s => Math.hypot(p.x - s.x, p.z - s.z) < s.radius) || runTracks.some(t => { const q = t.nearest(p.x, p.z); return Math.abs(q.offset) < REACH && q.s > -REACH && q.s < t.length + REACH; });

const rail = [...ways.values()].filter(w => w.tags?.railway === 'rail' && w.nodes.every(id => nodes.has(id)));
// how many rail ways use each node (a node in the middle of one way counts once), and whether it ends one
const uses = new Map(), ends = new Map();
for (const w of rail) {
  for (const id of new Set(w.nodes)) uses.set(id, (uses.get(id) ?? 0) + 1);
  for (const id of [w.nodes[0], w.nodes[w.nodes.length - 1]]) ends.set(id, (ends.get(id) ?? 0) + 1);
}
const kept = new Map(); for (const w of rail) for (const id of w.nodes) if (!kept.has(id)) kept.set(id, keep(P(id)));
// a junction: where pieces meet (a way's end shared, or a node shared by two ways), or a tagged switch or crossing
const isJunction = id => (uses.get(id) ?? 0) > 1 || ['switch', 'crossing', 'railway_crossing', 'buffer_stop'].includes(nodes.get(id)?.tags?.railway);

const out = [];
for (const w of rail) {
  let run = [];
  const flush = () => {
    if (run.length > 1) {
      const t = w.tags, o = { points: run.map(id => { const n = nodes.get(id); return [r7(n.lat), r7(n.lon)]; }), osm: `way/${w.id}` };
      if (t['railway:track_ref']) o.ref = t['railway:track_ref'];
      if (t.service) o.service = t.service;
      if (t.usage) o.usage = t.usage;
      o.electrified = !!t.electrified && t.electrified !== 'no';
      if (t.bridge && t.bridge !== 'no') o.bridge = true;
      if (t.tunnel && t.tunnel !== 'no') o.tunnel = true;
      if (t.covered === 'yes') o.covered = true;
      if (t.layer) o.layer = +t.layer;
      if (t.maxspeed) o.maxspeed = t.maxspeed;
      out.push(o);
    }
    run = [];
  };
  for (let i = 0; i < w.nodes.length; i++) {
    const id = w.nodes[i];
    if (!kept.get(id)) { if (run.length) { run.push(id); flush(); } continue; }
    if (!run.length && i > 0 && !kept.get(w.nodes[i - 1])) run.push(w.nodes[i - 1]);
    run.push(id);
    if (run.length > 1 && isJunction(id) && i < w.nodes.length - 1) { flush(); run = [id]; }
  }
  flush();
}
// the nodes: switches, diamonds, buffers, and untagged meetings of three or more pieces
const meet = new Map();
for (const o of out) for (const p of [o.points[0], o.points[o.points.length - 1]]) { const k = p.join(','); meet.set(k, (meet.get(k) ?? 0) + 1); }
const outNodes = [];
for (const [id, n] of nodes) {
  if (!kept.get(id) || !uses.has(id)) continue;
  const t = n.tags ?? {}, k = `${r7(n.lat)},${r7(n.lon)}`, m = meet.get(k) ?? 0;
  let kind = null;
  if (t.railway === 'switch') kind = 'switch';
  else if (t.railway === 'crossing' || t.railway === 'railway_crossing') kind = 'crossing';
  else if (t.railway === 'buffer_stop') kind = 'buffer';
  else if (m >= 3) kind = m >= 4 ? 'crossing' : 'switch';
  if (!kind) continue;
  const o = { at: [r7(n.lat), r7(n.lon)], kind, osm: `node/${id}` };
  if (t['railway:switch']) o.type = t['railway:switch'];
  if (t.ref) o.ref = t.ref;
  if (!t.railway) o.note = `untagged in OSM: ${m} pieces of track meet here`;
  outNodes.push(o);
}

const counts = {}; for (const o of out) { const k = o.service ?? 'line'; counts[k] = (counts[k] ?? 0) + 1; }
const nk = {}; for (const n of outNodes) nk[n.kind] = (nk[n.kind] ?? 0) + 1;
console.log(`pieces: ${out.length} (${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(', ')}), ${out.reduce((a, o) => a + o.points.length, 0)} points; nodes: ${Object.entries(nk).map(([k, v]) => `${k} ${v}`).join(', ')}`);

const leg = route.legs.find(l => l.kind === 'rail');
const data = {
  route: route.id,
  note: `${SRC}: every railway=rail way within ${REACH} m of any run's track, and every one within ${STATIONS.map(s => `${s.radius} m of ${s.id}`).join(', ')}, at OSM's geometry, cut where ways meet; and the switches (railway=switch, railway:switch the type), diamond crossings, buffer stops and untagged meetings of three or more pieces among them. The renderer draws every track from these (src/render/tracks.ts); the runs' own tracks (resampled every 20 m) stay the trains' paths.`,
  legs: { [leg.id]: { pieces: out, nodes: outNodes } },
};
if (process.argv.includes('--write')) { writeFileSync(OUT, JSON.stringify(data, null, 1) + "\n"); console.log(`wrote ${OUT}`); }
