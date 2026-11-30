#!/usr/bin/env node
// A street walk between two places of the network (two stations in a city, as London Euston to St Pancras), by rule
// from OpenStreetMap: the shortest way along the ways a person can walk (footways, pavements, paths, pedestrian streets,
// crossings and the roads that aren't motorways), from the station node of one to the other's, at 1.3 m/s. Written as a
// walk link (src/data/network/links/<id>.json) and listed in the network's links; the planner doesn't offer walks
// between places yet (docs/ROADMAP.md), so it waits there for it.
//    node tools/line/walk.mjs <from place> <to place> [--id <link id>]
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchBox, merge } from '../osm-fetch.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2), [from, to] = args.filter(a => !a.startsWith('--')), opt = n => { const i = args.indexOf(n); return i < 0 ? undefined : args[i + 1]; };
const netFile = join(root, 'src/data/network/network.json'), net = JSON.parse(readFileSync(netFile, 'utf8'));
const A = net.places[from], B = net.places[to];
if (!A || !B) { console.error('usage: node tools/line/walk.mjs <from place> <to place> [--id <link id>]'); process.exit(1); }
const id = opt('--id') ?? `walk-${from}-${to}`;
const kLat = 111320, kLon = kLat * Math.cos(A.lat * Math.PI / 180), pad = 400 / kLat;
const box = [Math.min(A.lon, B.lon) - pad * kLat / kLon, Math.min(A.lat, B.lat) - pad, Math.max(A.lon, B.lon) + pad * kLat / kLon, Math.max(A.lat, B.lat) + pad];
// in boxes of at most 600 m, as the builder fetches (cached alike)
const lists = [], step = 600 / kLat;
for (let la = box[1]; la < box[3]; la += step) for (let lo = box[0]; lo < box[2]; lo += step * kLat / kLon) lists.push(await fetchBox([lo, la, Math.min(box[2], lo + step * kLat / kLon), Math.min(box[3], la + step)], 'osm-line'));
const els = merge(lists), nodes = new Map(els.filter(e => e.type === 'node').map(e => [e.id, e]));
const WALK = t => t.highway && !['motorway', 'motorway_link', 'trunk_link', 'construction', 'proposed', 'bus_guideway', 'raceway'].includes(t.highway) && t.foot !== 'no' && t.access !== 'private' && !(t.highway === 'trunk' && t.sidewalk === 'no');
const adj = new Map(), xy = id => { const n = nodes.get(id); return [(n.lon - A.lon) * kLon, (A.lat - n.lat) * kLat]; };
for (const w of els) if (w.type === 'way' && w.tags && WALK(w.tags)) {
  // pavements and paths before the roadway itself
  const cost = /footway|pedestrian|path|steps|living_street/.test(w.tags.highway) ? 1 : w.tags.sidewalk && w.tags.sidewalk !== 'no' ? 1.1 : 1.6;
  for (let i = 1; i < w.nodes.length; i++) {
    const a = w.nodes[i - 1], b = w.nodes[i]; if (!nodes.has(a) || !nodes.has(b)) continue;
    const [ax, az] = xy(a), [bx, bz] = xy(b), L = Math.hypot(bx - ax, bz - az);
    (adj.get(a) ?? adj.set(a, []).get(a)).push([b, L, cost]); (adj.get(b) ?? adj.set(b, []).get(b)).push([a, L, cost]);
  }
}
const nearest = p => { const px = (p.lon - A.lon) * kLon, pz = (A.lat - p.lat) * kLat; let best = null, bd = Infinity; for (const id of adj.keys()) { const [x, z] = xy(id), d = Math.hypot(x - px, z - pz); if (d < bd) { bd = d; best = id; } } return best; };
const s = nearest(A), g = nearest(B), D = new Map([[s, 0]]), prev = new Map(), open = [[0, s]];
while (open.length) {
  open.sort((x, y) => x[0] - y[0]); const [d, u] = open.shift(); if (u === g) break; if (d > (D.get(u) ?? Infinity)) continue;
  for (const [v, L, c] of adj.get(u) ?? []) { const nd = d + L * c; if (nd < (D.get(v) ?? Infinity)) { D.set(v, nd); prev.set(v, u); open.push([nd, v]); } }
}
if (!prev.has(g)) { console.error(`no way on foot from ${A.name} to ${B.name} in OSM's data`); process.exit(1); }
const ids = [g]; while (ids[0] !== s) ids.unshift(prev.get(ids[0]));
const path = ids.map(i => { const n = nodes.get(i); return [+n.lat.toFixed(6), +n.lon.toFixed(6)]; });
let len = 0; for (let i = 1; i < ids.length; i++) { const [ax, az] = xy(ids[i - 1]), [bx, bz] = xy(ids[i]); len += Math.hypot(bx - ax, bz - az); }
const link = { kind: 'walk', id, from, to, path, minutes: Math.ceil(len / 1.3 / 60),
  note: `By tools/line/walk.mjs from OpenStreetMap (© OpenStreetMap contributors, ODbL): the shortest way on foot from ${A.name} to ${B.name} along the ways a person can walk, pavements and paths first; ${Math.round(len)} m, at 1.3 m/s.` };
writeFileSync(join(root, 'src/data/network/links', id + '.json'), JSON.stringify(link) + '\n');
net.links[id] = { kind: 'walk', from, to };
writeFileSync(netFile, JSON.stringify(net, null, 1) + '\n');
console.log(`${id}: ${Math.round(len)} m, ${link.minutes} minutes, ${path.length} points`);
