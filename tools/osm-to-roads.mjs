#!/usr/bin/env node
// The road a bus or coach takes between two points, from OpenStreetMap's streets: adapted from The Commute's
// tools/osm-to-roads.mjs (the quickest path by road, main roads counting as shorter so it keeps to the A6 as a bus
// would), here also keeping to one-way streets the right way, and reading what a bus meets along the way: the line
// speeds (maxspeed), the traffic signals, and the bridges (where the road is carried over the ground, so the page
// takes it straight across rather than down the terrain model, which has no bridges). Used by
// tools/osm-to-connections.mjs; also runnable:
//
//    node tools/osm-to-roads.mjs --from 53.4107,-2.1644 --to 53.4810,-2.2370 [--guide "lat,lon;lat,lon;..."]
//
// It fetches the streets from OSM's main API (api.openstreetmap.org/api/0.6/map.json) in boxes along a guide (the
// straight line between the ends, or --guide), keeping the roads, their nodes and the signals, into the git-ignored
// data/raw/osm-roads/ (fetched once each, a second apart; Overpass isn't needed).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boxesAlong, root } from './osm-fetch.mjs';

const OSM = 'https://api.openstreetmap.org/api/0.6/map.json';
const UA = 'twin-towns-express osm tools (a passenger journey on the real line)';
const ROADS = /^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|busway|bus_guideway)(_link)?$/;
const KEEP = ['highway', 'name', 'ref', 'oneway', 'bridge', 'layer', 'maxspeed', 'junction', 'lanes', 'access', 'bus', 'psv', 'service', 'oneway:bus', 'busway'];

/** The streets in boxes `size` m across along a guide of [lat, lon]: { nodes: Map id -> {id, lat, lon, signals}, ways }. */
export async function streetsAlong(guide, size = 700, every = 450) {
  const dir = join(root, 'data/raw/osm-roads'); mkdirSync(dir, { recursive: true });
  const nodes = new Map(), ways = new Map();
  for (const bb of boxesAlong(guide, size, every)) {
    const key = bb.map(v => v.toFixed(5)).join(','), f = join(dir, key.replace(/,/g, '_') + '.json');
    if (!existsSync(f)) {
      let text = null;
      for (let tries = 0; tries < 5 && text === null; tries++) {
        const r = await fetch(`${OSM}?bbox=${key}`, { headers: { 'user-agent': UA } });
        if (r.ok) text = await r.text(); else await new Promise(res => setTimeout(res, 5000 * (tries + 1)));
      }
      if (text === null) throw new Error(`OSM's main API refused ${key}`);
      const all = JSON.parse(text).elements;
      const ws = all.filter(e => e.type === 'way' && ROADS.test(e.tags?.highway ?? ''));
      const used = new Set(ws.flatMap(w => w.nodes));
      const keep = all.filter(e => e.type === 'node' && (used.has(e.id) || e.tags?.highway === 'traffic_signals')).map(({ id, lat, lon, tags }) => ({ type: 'node', id, lat, lon, ...(tags?.highway === 'traffic_signals' || tags?.crossing === 'traffic_signals' ? { signals: true } : {}) }));
      writeFileSync(f, JSON.stringify({ elements: [...keep, ...ws.map(({ id, nodes, tags }) => ({ type: 'way', id, nodes, tags: Object.fromEntries(Object.entries(tags).filter(([k]) => KEEP.includes(k))) }))] }));
      console.error(`fetched roads ${key}`);
      await new Promise(res => setTimeout(res, 1000));
    }
    for (const e of JSON.parse(readFileSync(f, 'utf8')).elements) { if (e.type === 'node') nodes.set(e.id, e); else ways.set(e.id, e); }
  }
  return { nodes, ways };
}

const dist = (a, b) => { const kx = 111320 * Math.cos(a.lat * Math.PI / 180); return Math.hypot((a.lon - b.lon) * kx, (a.lat - b.lat) * 111320); };
/** How much longer a bus counts each kind of road: main roads shorter, so it keeps to them. */
const WEIGHT = { motorway: 3, trunk: 0.7, primary: 0.72, secondary: 0.85, tertiary: 0.95, unclassified: 1.15, residential: 1.3, living_street: 1.8, service: 2.2, busway: 0.7, bus_guideway: 0.7 };
const mphOf = v => { if (!v) return null; const m = /^(\d+(?:\.\d+)?)\s*(mph)?/.exec(String(v).trim()); return m ? (m[2] ? +m[1] : Math.round(+m[1] / 1.609)) : null; };

/** The road between two points for a bus: { points [lat, lon] about every `every` m, names, speeds [[s, mph]], signals
 *  [s], bridges [[s0, s1]], length }. `avoid` lists names of roads not to use (a bus's own diversions). */
export function roadBetween(streets, A, B, opts = {}) {
  const every = opts.every ?? 15;
  const { nodes, ways } = streets, adj = new Map();
  const add = (p, q, c, w) => { if (!adj.has(p)) adj.set(p, []); adj.get(p).push([q, c, w]); };
  for (const w of ways.values()) {
    const t = w.tags; if (['private', 'no'].includes(t.access) && t.bus !== 'yes' && t.psv !== 'yes') continue;
    if (t.highway === 'service' && t.service && t.service !== 'bus') continue;
    if ((opts.avoid ?? []).includes(t.name)) continue;
    const k = WEIGHT[t.highway.replace('_link', '')] ?? 2;
    const ow = t['oneway:bus'] === 'no' ? 0 : t.oneway === 'yes' || t.oneway === '1' || t.junction === 'roundabout' ? 1 : t.oneway === '-1' ? -1 : 0;
    for (let i = 0; i < w.nodes.length - 1; i++) {
      const a = w.nodes[i], b = w.nodes[i + 1], na = nodes.get(a), nb = nodes.get(b); if (!na || !nb) continue;
      const c = dist(na, nb) * k;
      if (ow >= 0) add(a, b, c, w); if (ow <= 0) add(b, a, c, w);
    }
  }
  // each end joins the nearest stretch of road (not only at a node: a long straight street has few)
  const join = (pt, id, out) => {
    let best = null, bd = Infinity;
    for (const [a, list] of adj) for (const [b, , w] of list) {
      if (w.tags.highway === 'service' || /motorway/.test(w.tags.highway)) continue;
      const na = nodes.get(a), nb = nodes.get(b), kx = 111320 * Math.cos(pt.lat * Math.PI / 180);
      const ax = (na.lon - pt.lon) * kx, ay = (na.lat - pt.lat) * 111320, bx = (nb.lon - pt.lon) * kx, by = (nb.lat - pt.lat) * 111320, dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
      const f = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0, d = Math.hypot(ax + dx * f, ay + dy * f);
      if (d < bd) { bd = d; best = { a, b, w, lat: na.lat + (nb.lat - na.lat) * f, lon: na.lon + (nb.lon - na.lon) * f }; }
    }
    if (!best) throw new Error('no streets near ' + JSON.stringify(pt));
    const n = { id, lat: best.lat, lon: best.lon }; nodes.set(id, n); adj.set(id, adj.get(id) ?? []);
    // along the stretch's own way: from it towards b (and a, if two-way), or into it from a
    if (out) { add(id, best.b, dist(n, nodes.get(best.b)), best.w); if ((adj.get(best.b) ?? []).some(([q]) => q === best.a)) add(id, best.a, dist(n, nodes.get(best.a)), best.w); }
    else { add(best.a, id, dist(n, nodes.get(best.a)), best.w); if ((adj.get(best.b) ?? []).some(([q]) => q === best.a)) add(best.b, id, dist(n, nodes.get(best.b)), best.w); }
    return id;
  };
  const start = join(A, 'start', true), goal = join(B, 'goal', false);
  // Dijkstra with a binary heap
  const D = new Map([[start, 0]]), prev = new Map(), heap = [[0, start]], done = new Set();
  const push = (d, n) => { heap.push([d, n]); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  while (heap.length) {
    const [d, u] = pop(); if (done.has(u)) continue; done.add(u); if (u === goal) break;
    for (const [v, c, w] of adj.get(u) ?? []) { const nd = d + c; if (nd < (D.get(v) ?? Infinity)) { D.set(v, nd); prev.set(v, [u, w]); push(nd, v); } }
  }
  if (!prev.has(goal)) throw new Error('no road between these points in the streets fetched');
  const seq = [goal], wseq = []; while (seq[seq.length - 1] !== start) { const [u, w] = prev.get(seq[seq.length - 1]); seq.push(u); wseq.push(w); }
  seq.reverse(); wseq.reverse();
  // along the path: chainage of every node, then what's on each step
  const pts = seq.map(id => nodes.get(id)), ds = [0];
  for (let i = 1; i < pts.length; i++) ds.push(ds[i - 1] + dist(pts[i - 1], pts[i]));
  const length = ds[ds.length - 1];
  const speeds = [], bridges = [], signals = [], names = [];
  for (let i = 0; i < wseq.length; i++) {
    const t = wseq[i].tags, s0 = Math.round(ds[i]);
    const v = mphOf(t.maxspeed) ?? (/motorway|trunk/.test(t.highway) ? 40 : 30);
    if (!speeds.length || speeds[speeds.length - 1][1] !== v) speeds.push([speeds.length ? s0 : 0, v]);
    if (t.bridge && t.bridge !== 'no') { const last = bridges[bridges.length - 1]; if (last && s0 - last[1] < 2) last[1] = Math.round(ds[i + 1]); else bridges.push([s0, Math.round(ds[i + 1])]); }
    const nm = t.ref && t.name ? `${t.name} (${t.ref})` : t.name ?? t.ref; if (nm && names[names.length - 1] !== nm) names.push(nm);
  }
  for (let i = 1; i < pts.length - 1; i++) if (pts[i].signals) { const s = Math.round(ds[i]); if (!signals.length || s - signals[signals.length - 1] > 25) signals.push(s); }
  // resampled every `every` m along the real streets, keeping every corner
  const out = [[+pts[0].lat.toFixed(6), +pts[0].lon.toFixed(6)]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], L = ds[i] - ds[i - 1], n = Math.floor(L / every);
    for (let k = 1; k <= n; k++) { const f = k * every / L; if (L - k * every < every * 0.4) break; out.push([+(a.lat + (b.lat - a.lat) * f).toFixed(6), +(a.lon + (b.lon - a.lon) * f).toFixed(6)]); }
    out.push([+b.lat.toFixed(6), +b.lon.toFixed(6)]);
  }
  return { points: out, names, speeds, signals, bridges, length: Math.round(length) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), opt = n => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
  const ll = s => { const [lat, lon] = s.split(',').map(Number); return { lat, lon }; };
  const A = ll(opt('--from') ?? ''), B = ll(opt('--to') ?? '');
  if (!Number.isFinite(A.lat) || !Number.isFinite(B.lat)) { console.error('usage: node tools/osm-to-roads.mjs --from lat,lon --to lat,lon [--guide "lat,lon;lat,lon"]'); process.exit(1); }
  const guide = opt('--guide') ? opt('--guide').split(';').map(s => s.split(',').map(Number)) : [[A.lat, A.lon], [B.lat, B.lon]];
  const r = roadBetween(await streetsAlong(guide), A, B);
  console.log(`${(r.length / 1000).toFixed(2)} km, ${r.points.length} points, ${r.signals.length} signals, bridges ${JSON.stringify(r.bridges)}\nby ${r.names.join(', ')}\nspeeds ${JSON.stringify(r.speeds)}`);
}
