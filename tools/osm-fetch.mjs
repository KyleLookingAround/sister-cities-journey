// Fetch OpenStreetMap's data along a line, in small boxes from the main API (api.openstreetmap.org/api/0.6/map.json,
// one request a second, each cached in the git-ignored data/raw/), and merge them into one export. Overpass is blocked
// from the build sessions, so this is how the tools get their OSM data. Used by tools/osm-to-route.mjs; also runnable:
//
//    node tools/osm-fetch.mjs                     fetches the boxes along the Stockport to Piccadilly guide
//
// The main API returns every node and way touching a box, with all the nodes of those ways, so boxes overlap freely.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { rawKeep, rawPull } from './rawstore.mjs';
import { fileURLToPath } from 'node:url';

export const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const OSM = 'https://api.openstreetmap.org/api/0.6/map.json';
const UA = 'twin-towns-express osm tools (a passenger journey on the real line)';

/** OSM's elements in a box [w, s, e, n] (degrees), cached under data/raw/<dir>/. */
export async function fetchBox(bb, dir = 'osm-route') {
  const raw = join(root, 'data/raw', dir); mkdirSync(raw, { recursive: true });
  const key = bb.map(v => v.toFixed(5)).join(','), path = join(raw, key.replace(/,/g, '_') + '.json');
  await rawPull(`${dir}/${basename(path)}`);   // (the shared raw store's copy, if it has one: tools/rawstore.mjs)
  if (existsSync(path)) return JSON.parse(readFileSync(path, 'utf8')).elements;
  for (let tries = 0; ; tries++) {
    const r = await fetch(`${OSM}?bbox=${key}`, { headers: { 'user-agent': UA } });
    if (r.ok) { const text = await r.text(); writeFileSync(path, text); await rawKeep(`${dir}/${basename(path)}`); await new Promise(res => setTimeout(res, 1000)); return JSON.parse(text).elements; }
    // too many nodes for one answer (a city's middle; the API's limit is 50,000): the box as four quarters, each element
    // once, cached as the whole box
    if (r.status === 400 && bb[2] - bb[0] > 0.002) {
      const [w, s, e, n] = bb, mx = (w + e) / 2, my = (s + n) / 2, seen = new Set(), elements = [];
      for (const q of [[w, s, mx, my], [mx, s, e, my], [w, my, mx, n], [mx, my, e, n]])
        for (const el of await fetchBox(q, dir)) { const k = el.type + el.id; if (!seen.has(k)) { seen.add(k); elements.push(el); } }
      writeFileSync(path, JSON.stringify({ elements })); await rawKeep(`${dir}/${basename(path)}`); return elements;
    }
    if (tries > 3) throw new Error(`OSM ${r.status} for ${key}`);
    await new Promise(res => setTimeout(res, 5000 * (tries + 1)));
  }
}

const kLat = 111320;
/** Boxes `size` metres across every `every` metres along a guide polyline of [lat, lon]. */
export function boxesAlong(guide, size = 360, every = 260) {
  const out = [], kLon = kLat * Math.cos(guide[0][0] * Math.PI / 180), h = size / 2;
  const add = (lat, lon) => out.push([lon - h / kLon, lat - h / kLat, lon + h / kLon, lat + h / kLat]);
  add(...guide[0]); let carry = 0;
  for (let i = 1; i < guide.length; i++) {
    const [a0, o0] = guide[i - 1], [a1, o1] = guide[i], L = Math.hypot((o1 - o0) * kLon, (a1 - a0) * kLat);
    let t = every - carry;
    while (t <= L) { add(a0 + (a1 - a0) * t / L, o0 + (o1 - o0) * t / L); t += every; }
    carry = L - (t - every);
  }
  add(...guide[guide.length - 1]);
  return out;
}
/** A box `size` metres across round a point. */
export const boxAt = (lat, lon, size = 160) => boxesAlong([[lat, lon]], size)[0];

/** Merge the elements of many boxes, each node, way and relation once. */
export function merge(lists) {
  const seen = new Map();
  for (const els of lists) for (const e of els) seen.set(`${e.type}/${e.id}`, e);
  return [...seen.values()];
}

/** The guide along the line: the main line from 1 km south of Stockport to Piccadilly's buffers, every ~400 m, from
 *  The Commute's corridor (itself from OpenStreetMap). Only where to fetch, not the track. */
export const GUIDE = [[53.39531, -2.16441], [53.39937, -2.16346], [53.4033, -2.16279], [53.40712, -2.16399], [53.41145, -2.1675], [53.41516, -2.17055], [53.41942, -2.1739], [53.42396, -2.17764], [53.42876, -2.18164], [53.43353, -2.18556], [53.43771, -2.18905], [53.44154, -2.19155], [53.4456, -2.1933], [53.44993, -2.19505], [53.45408, -2.19678], [53.45787, -2.19867], [53.46135, -2.20127], [53.46503, -2.205], [53.46807, -2.20894], [53.47104, -2.21384], [53.47345, -2.21867], [53.47578, -2.22439], [53.47726, -2.22996], [53.47760, -2.23140]];

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const boxes = boxesAlong(GUIDE); let n = 0;
  for (const b of boxes) { await fetchBox(b); console.log(`box ${++n}/${boxes.length}`); }
}
