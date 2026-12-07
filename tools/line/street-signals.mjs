#!/usr/bin/env node
// The street's lights on the tram lines already built (docs/DESIGN.md, Trams: waiting at the lights), without building
// them again: for each tram corridor in src/data/network/corridors/ that runs in the street, OpenStreetMap's roads and
// traffic signals along its track (fetched from OSM's main API in boxes, cached in the git-ignored data/raw/osm-roads/,
// as tools/osm-to-roads.mjs fetches them), its lights by the transit rule (tools/line/transit.mjs, streetSignalsOf)
// into its path's `streetSignals`, and the average wait at each (SIGNAL_WAIT s) into the run times of the patterns that
// run on it (src/data/network/network.json), to the half minute. A line built afresh by tools/build-line.mjs gets both
// from buildTransit; this is for the ones built before it. Running it again changes nothing (the patterns' times are
// shifted only where the corridor had no lights before).
//
//    node tools/line/street-signals.mjs [<corridor id>...]
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { root } from '../osm-fetch.mjs';
import { streetsAlong } from '../osm-to-roads.mjs';
import { streetSignalsOf, SIGNAL_WAIT } from './transit.mjs';

const dir = join(root, 'src/data/network/corridors'), netFile = join(root, 'src/data/network/network.json');
const only = process.argv.slice(2);
const net = JSON.parse(readFileSync(netFile, 'utf8'));
const M = 111320;
/** The roads whose junctions with a tram in the street have lights by rule: the main roads (a side street gives way). */
const MAIN = /^(trunk|primary|secondary|tertiary)(_link)?$/;
let changed = 0;
for (const f of readdirSync(dir).filter(n => n.endsWith('.json'))) {
  const file = join(dir, f), c = JSON.parse(readFileSync(file, 'utf8'));
  if (c.mode !== 'tram' || (only.length && !only.includes(c.id))) continue;
  const P = c.paths?.main; if (!P?.street?.some(r => r[1])) continue;
  if (P.streetSignals) { console.log(`${c.id}: has its lights already`); continue; }
  const T = P.track, lat0 = T[0][0], k = Math.cos(lat0 * Math.PI / 180);
  const xz = (lat, lon) => ({ x: (lon - T[0][1]) * M * k, z: -(lat - lat0) * M });
  const XY = T.map(([a, b]) => xz(a, b)), ss = [0];
  for (let i = 1; i < XY.length; i++) ss.push(ss[i - 1] + Math.hypot(XY[i].x - XY[i - 1].x, XY[i].z - XY[i - 1].z));
  // (in the street where its runs say, by chainage)
  const runs = P.street, street = ss.map(s => { let on = false; for (const [at, v] of runs) if (at <= s) on = v; return on; });
  const guide = T.filter((_, i) => i % 20 === 0).concat([T[T.length - 1]]);
  const { nodes, ways } = await streetsAlong(guide, 500, 350);
  const lit = [...nodes.values()].filter(n => n.signals).map(n => xz(n.lat, n.lon));
  const roads = [...ways.values()].filter(w => MAIN.test(w.tags.highway ?? '') && !(w.tags.bridge && w.tags.bridge !== 'no') && !(+(w.tags.layer ?? 0) !== 0)).map(w => w.nodes.map(id => nodes.get(id)).filter(Boolean).map(n => xz(n.lat, n.lon)));
  const sig = streetSignalsOf(XY, ss, street, lit, roads);
  console.log(`${c.id}: ${sig.length} sets of lights (${lit.length} mapped near, ${roads.length} roads)`);
  if (!sig.length) continue;
  P.streetSignals = sig;
  c.notes = { ...(c.notes ?? {}), streetSignals: `The street's lights the tram meets: OpenStreetMap's traffic signals within 10 m of the track, and where it runs in the street every main road crossing it with none mapped (by rule); one a place within 25 m. ${SIGNAL_WAIT} s each is in the run times (the average cost of a stop there). By tools/line/street-signals.mjs.` };
  writeFileSync(file, JSON.stringify(c) + '\n');
  // the patterns on it: each call later by the average waits before it (not within 30 m of a stop), to the half minute
  const stations = P.stations, counted = sig.filter(x => !stations.some(st => Math.abs(st.at - x) < 30));
  for (const pat of net.patterns.filter(p => p.corridor === c.id)) {
    let prev = 0;
    pat.calls.forEach((call, i) => {
      const st = stations.find(s => s.place === call.place); if (!st || i === 0) return;
      const extra = counted.filter(x => x < st.at - 30).length * SIGNAL_WAIT / 60;
      const shift = v => Math.round((v + extra) * 2) / 2;
      if (call.arr !== undefined) call.arr = Math.max(shift(call.arr), prev + 0.5);
      if (call.dep !== undefined) call.dep = Math.max(shift(call.dep), (call.arr ?? 0) + 0.5);
      prev = call.dep ?? call.arr ?? prev;
    });
  }
  changed++;
}
if (changed) writeFileSync(netFile, JSON.stringify(net, null, 1) + '\n');
console.log(`${changed} corridors given their lights`);
