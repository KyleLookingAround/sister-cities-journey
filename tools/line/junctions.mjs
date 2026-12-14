#!/usr/bin/env node
// Where things meet, from data, for lines already built (the same rules tools/osm-to-world.mjs and tools/line/core.mjs
// apply as they build): OpenStreetMap's roads on bridges (highway=* with bridge=* or a layer above the ground, not in a
// tunnel) as Q lines in the world squares, so the page draws each a deck, parapets and abutments (src/render/
// junctions.ts) where before the street simply stopped at both ends; its rivers, canals, streams and drains mapped as
// lines (waterway=*, not culverted) as W lines, so water mapped only as a line shows and the bridges have something to
// span; and its level crossings (railway=level_crossing, crossing, tram_level_crossing on the line's own tracks) as
// `crossing` features of the corridors, with the road's line, width and barriers, so the page lays the road across the
// rails, the barriers and the lights by country. And the sea, which the map draws only as its coastline: closed against
// each square's edge into areas of sea (tools/line/coast.mjs), with the beaches, sea walls, breakwaters and cliffs.
// Fetched through Overpass (the public mirror at maps.mail.ru, OVERPASS_URL to change it; one query a 4 km block, cached
// in data/raw/junctions-<region>/), as tools/line/bounds.mjs does.
//    node tools/line/junctions.mjs --line <id> [--line ...] [--upload]   a hosted set, read from where it's hosted (its
//                                                                      manifest's worldDir); with --upload put in Supabase
//                                                                      Storage under <line>/world-coast/ and the  
//                                                                      manifest pointed there (the folder before left)
//    node tools/line/junctions.mjs --all [--upload]                     every line in data/lines/, and the bundled sets
//    node tools/line/junctions.mjs --bundled                            the bundled sets (src/data/world, src/data/regions/*/world)
//    node tools/line/junctions.mjs --crossings [--region <id> ...]      only the corridors' level crossings (every region, or those)
// Rerunning replaces what an earlier run added (Q and W lines, crossing features), so it's safe to run again.
import { RAW, rawKeep, rawPull } from '../rawstore.mjs';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { BUCKET, PUBLIC, put } from './storage.mjs';
import { clipLine, simplify, pointsCode } from './barriers.mjs';
import { chains, chainsNear, clipRing, coastKind, coastQuery, inSea, maskRuns, pierQuery, seaAreas, seaMask, squarePiers } from './coast.mjs';
import { decodeGrid, encodeGrid } from './grid.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2), opts = n => args.flatMap((a, i) => a === n ? [args[i + 1]] : []);
const SQ = 1000, BLOCK = 4, POOL = 4, DIR = 'world-coast';
const OVERPASS = process.env.OVERPASS_URL ?? 'https://maps.mail.ru/osm/tools/overpass/api/interpreter';
const UA = 'window-seat world builder (a passenger journey simulator; polite, cached)';
const net = JSON.parse(readFileSync(join(root, 'src/data/network/network.json'), 'utf8'));

// the rules, shared with tools/osm-to-world.mjs and tools/line/core.mjs
/** A street's width by its class (tools/osm-to-world.mjs's STREET), and the paths' that cross water on footbridges. */
export const STREET = { motorway: 22, trunk: 16, primary: 14, secondary: 12, tertiary: 10, unclassified: 8, residential: 8, living_street: 6, pedestrian: 6, motorway_link: 8, trunk_link: 8, primary_link: 8, secondary_link: 7, tertiary_link: 7, service: 5, track: 4, footway: 3, path: 2.5, cycleway: 3, bridleway: 3 };
/** A waterway's width where OSM gives none: r river, c canal, s stream, d drain or ditch. */
export const WATER = { river: ['r', 14], canal: ['c', 10], stream: ['s', 3], drain: ['d', 2], ditch: ['d', 1.5] };
/** Whether a way is a road on a bridge (not a tunnel): bridge=* (not no) or a layer of 1 or more. */
export const onBridge = t => !!STREET[t.highway] && !(t.tunnel && t.tunnel !== 'no') && t.area !== 'yes' && ((t.bridge && t.bridge !== 'no') || +(t.layer ?? 0) >= 1) && t.highway !== 'construction';
/** A waterway drawn as a line: not culverted or in a tunnel, and not on a bridge (an aqueduct is a structure, below). */
export const waterLine = t => !!WATER[t.waterway] && !(t.tunnel && t.tunnel !== 'no') && t.location !== 'underground' && !(t.bridge && t.bridge !== 'no');
/** Another bridge's kind: r a railway's (any line but the one ridden, which the page draws itself), w an aqueduct
 *  (a waterway on a bridge); null for none. */
export const otherBridge = t => !(t.bridge && t.bridge !== 'no') ? null : /^(rail|light_rail|narrow_gauge|tram|subway|disused|preserved)$/.test(t.railway ?? '') ? 'r' : WATER[t.waterway] ? 'w' : null;
/** The streets drawn as the ground's cover (tools/osm-to-world.mjs's L and M lines): their class's width; not on a
 *  bridge or in a tunnel, not above the ground, not an area. */
export const COVER_STREET = { motorway: 22, trunk: 16, primary: 14, secondary: 12, tertiary: 10, unclassified: 8, residential: 8, living_street: 6, pedestrian: 6, motorway_link: 8, trunk_link: 8, primary_link: 8, secondary_link: 7, tertiary_link: 7 };
export const coverStreet = t => !!COVER_STREET[t.highway] && !t.bridge && !t.tunnel && !(+(t.layer ?? 0) > 0) && t.area !== 'yes';
/** Which way a street's traffic runs: 1 along its points, -1 against them, 0 both ways. One-way by oneway=yes, 1, true or
 *  -1, or a roundabout (junction=roundabout or circular) unless oneway=no; oneway:bus and the like say nothing of cars. */
export const oneWay = t => (t.oneway === '-1' ? -1 : ['yes', '1', 'true'].includes(t.oneway) ? 1 : t.oneway !== 'no' && ['roundabout', 'circular'].includes(t.junction) ? 1 : 0);
/** A traffic light on a street: highway=traffic_signals, or crossing=traffic_signals (a signalled crossing on it). */
export const signalNode = t => t.highway === 'traffic_signals' || t.crossing === 'traffic_signals';
const widthOf = (t, fallback) => { const v = parseFloat(t.width ?? t.est_width ?? ''); return v > 0.5 && v < 60 ? v : fallback; };
// the squares' encoding (as tools/line/barriers.mjs's)
const ALPHA = []; for (let k = 35; k <= 125; k++) if (k !== 92) ALPHA.push(String.fromCharCode(k));
const num = (v, digits) => { let n = Math.max(0, Math.min(90 ** digits - 1, Math.round(v))), s = ''; for (let k = 0; k < digits; k++) { s = ALPHA[n % 90] + s; n = Math.floor(n / 90); } return s; };
/** A bridged road's Q line: its width every 0.5 m, its layer (+10), and its whole line (not clipped: the page needs both ends). */
export const bridgeLine = (b, si, sj) => 'Q' + num(b.w * 2, 1) + num(b.layer + 10, 1) + num(Math.min(b.pts.length, 8099), 2) + pointsCode(b.pts.slice(0, 8099), si, sj);
/** Another bridge's J line: its kind (r a railway, w an aqueduct), width every 0.5 m, layer (+10) and whole line. */
export const otherLine = (b, si, sj) => 'J' + b.kind + num(b.w * 2, 1) + num(b.layer + 10, 1) + num(Math.min(b.pts.length, 8099), 2) + pointsCode(b.pts.slice(0, 8099), si, sj);
/** A waterway's W line: its kind, width every 0.5 m, and its line clipped to the square and 20 m round it. */
/** A cover area's A line: its class and ring. */
export const areaLine = (cls, ring, si, sj) => 'A' + cls + num(Math.min(ring.length, 8099), 2) + pointsCode(ring.slice(0, 8099), si, sj);
/** A coast line's K line: its kind (w a sea wall, b a breakwater or groyne, c a cliff), width every 0.5 m, and its line
 *  clipped to the square and 20 m round it. */
export const coastLine = (c, si, sj) => 'K' + c.kind + num(c.w * 2, 1) + num(Math.min(c.pts.length, 8099), 2) + pointsCode(c.pts.slice(0, 8099), si, sj);
/** A street's cover line: L both ways, M one-way (its points running with the traffic); its width every 0.5 m, its line. */
export const streetLine = (r, si, sj) => (r.ow ? 'M' : 'L') + num(r.w * 2, 1) + num(Math.min(r.pts.length, 8099), 2) + pointsCode(r.pts.slice(0, 8099), si, sj);
/** A square's traffic lights' S line: each x, z every 0.25 m from the square's corner less 500 m (as the pieces). */
export const signalLine = (pts, si, sj) => 'S' + pts.map(([x, z]) => num((x - si * SQ + 500) * 4, 2) + num((z - sj * SQ + 500) * 4, 2)).join('');
/** A square's cover streets (each whole, where any point is within the square and 20 m round it; reversed where one-way
 *  against its points) and the traffic lights on them inside it, from ways `{ tags, pts, keys }` (keys: each point's
 *  latitude and longitude as text) and nodes `{ tags, p, key }`. */
export function squareStreets(ways, nodes, si, sj) {
  const x0 = si * SQ - 20, z0 = sj * SQ - 20, x1 = (si + 1) * SQ + 20, z1 = (sj + 1) * SQ + 20, streets = [], on = new Set();
  for (const w of ways) {
    if (!coverStreet(w.tags) || w.pts.length < 2 || !w.pts.some(([x, z]) => x > x0 && x < x1 && z > z0 && z < z1)) continue;
    const ow = oneWay(w.tags), pts = simplify(ow < 0 ? [...w.pts].reverse() : w.pts, 1.2);
    streets.push({ w: COVER_STREET[w.tags.highway], pts, ...(ow ? { ow: 1 } : {}) });
    for (const k of w.keys ?? []) on.add(k);
  }
  const signals = nodes.filter(n => signalNode(n.tags) && on.has(n.key) && n.p[0] >= si * SQ && n.p[0] < (si + 1) * SQ && n.p[1] >= sj * SQ && n.p[1] < (sj + 1) * SQ).map(n => n.p);
  return { streets, signals };
}
export const waterwayLine = (w, si, sj) => 'W' + w.kind + num(w.w * 2, 1) + num(Math.min(w.pts.length, 8099), 2) + pointsCode(w.pts.slice(0, 8099), si, sj);

/** A square's bridged roads (each whole, in the square its middle is in) and waterways (clipped), from ways `{ tags, pts }`. */
export function squareJunctions(ways, si, sj) {
  const x0 = si * SQ, z0 = sj * SQ, bridges = [], waters = [], others = [];
  for (const w of ways) {
    const ok = otherBridge(w.tags);
    if (onBridge(w.tags) || ok) {
      const m = w.pts[w.pts.length >> 1], a = w.pts[0], b = w.pts[w.pts.length - 1];
      const mx = w.pts.length % 2 ? m[0] : (a[0] + b[0]) / 2, mz = w.pts.length % 2 ? m[1] : (a[1] + b[1]) / 2;
      if (mx < x0 || mx >= x0 + SQ || mz < z0 || mz >= z0 + SQ) continue;
      const len = w.pts.reduce((s, p, i) => i ? s + Math.hypot(p[0] - w.pts[i - 1][0], p[1] - w.pts[i - 1][1]) : 0, 0); if (len < 3 || len > 1400) continue;
      const layer = Math.max(-9, Math.min(9, Math.round(+(w.tags.layer ?? 1)) || 1));
      if (ok) others.push({ kind: ok, w: Math.min(30, widthOf(w.tags, ok === 'r' ? (w.tags.railway === 'tram' ? 6 : 8) : WATER[w.tags.waterway][1] + 4)), layer, pts: simplify(w.pts, 0.3) });
      else bridges.push({ w: Math.min(30, widthOf(w.tags, STREET[w.tags.highway])), layer, pts: simplify(w.pts, 0.3) });
    } else if (waterLine(w.tags)) {
      const [kind, wd] = WATER[w.tags.waterway];
      for (const part of clipLine(w.pts, x0 - 20, z0 - 20, x0 + SQ + 20, z0 + SQ + 20)) waters.push({ kind, w: Math.min(40, widthOf(w.tags, wd)), pts: simplify(part, 0.6) });
    }
  }
  return { bridges, waters, others };
}

/** A level crossing's feature on a corridor: the node at chainage s, the road through it (its line clipped 30 m each
 *  way, its class and width) and its barriers and lights as OSM tags them. */
export function crossingFeature(n, road, s, ll, src) {
  const t = n.tags ?? {}, detail = { crossing: t.railway };
  if (t['crossing:barrier']) detail.barrier = t['crossing:barrier'];
  if (t['crossing:light']) detail.light = t['crossing:light'];
  if (t['crossing:bell']) detail.bell = t['crossing:bell'];
  if (road) { detail.highway = road.tags.highway; detail.width = widthOf(road.tags, STREET[road.tags.highway] ?? 6); }
  const f = { id: `crossing-${Math.round(s)}`, kind: 'crossing', name: road?.tags?.name ? `${road.tags.name} level crossing` : 'Level crossing', from: Math.round(s), to: Math.round(s), at: ll, detail, osm: `node/${n.id}`,
    note: `${src}: node ${n.id} (railway=${t.railway}${t['crossing:barrier'] ? `, crossing:barrier=${t['crossing:barrier']}` : ''}) on the track${road ? `; the road through it is way ${road.id}` : ''}.` };
  if (road?.path) f.path = road.path;
  return f;
}

const frame = O => { const kLat = 111320, kLon = 111320 * Math.cos(O.lat * Math.PI / 180); return { toLatLon: (x, z) => [O.lat - z / kLat, O.lon + x / kLon], toGame: (lat, lon) => [(lon - O.lon) * kLon, (O.lat - lat) * kLat] }; };
const r6 = v => Math.round(v * 1e6) / 1e6;

// ---- OSM's bridges, waterways and level crossings, a block of BLOCK squares each way a query, one at a time ----
let lastQuery = 0;
const blocks = new Map();
async function overpass(q) {
  for (let tries = 0; ; tries++) {
    const wait = lastQuery + 1500 - Date.now(); if (wait > 0) await new Promise(r => setTimeout(r, wait));
    lastQuery = Date.now();
    const r = await fetch(OVERPASS, { method: 'POST', headers: { 'user-agent': UA, 'content-type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(q) }).catch(() => null);
    if (r?.ok) { const t = await r.text(); try { return JSON.parse(t); } catch { /* a timeout page: try again */ } }
    if (tries >= 9) throw new Error(`Overpass: ${r?.status}`);
    await new Promise(res => setTimeout(res, 5000 * (tries + 1)));
  }
}
async function blockData(region, F, bi, bj) {
  const key = `${region}:${bi}_${bj}`; if (blocks.has(key)) return blocks.get(key);
  const p = (async () => {
    const dir = join(root, 'data/raw', `junctions2-${region}`), file = join(dir, `${bi}_${bj}.json`); mkdirSync(dir, { recursive: true });
    await rawPull(relative(RAW, file));   // (the shared raw store's copy, if it has one: tools/rawstore.mjs)
    let data = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
    if (!data) {
      const m = 60, [n, w] = F.toLatLon(bi * BLOCK * SQ - m, bj * BLOCK * SQ - m), [s, e] = F.toLatLon((bi + 1) * BLOCK * SQ + m, (bj + 1) * BLOCK * SQ + m);
      const bb = `${s.toFixed(6)},${w.toFixed(6)},${n.toFixed(6)},${e.toFixed(6)}`;
      const q = `[out:json][timeout:180];(way["highway"]["bridge"](${bb});way["highway"]["layer"~"^[1-9]"](${bb});way["railway"]["bridge"](${bb});way["waterway"~"^(river|canal|stream|drain|ditch)$"](${bb}););out tags geom;node["railway"~"^(level_crossing|crossing|tram_level_crossing)$"](${bb})->.c;.c out;way(bn.c)["highway"];out tags geom;`;
      data = await overpass(q);
      writeFileSync(file, JSON.stringify(data)); await rawKeep(relative(RAW, file));
    }
    const ways = [], roads = [], nodes = [];
    for (const e of data.elements) {
      if (e.type === 'node') nodes.push({ id: e.id, tags: e.tags ?? {}, lat: e.lat, lon: e.lon, p: F.toGame(e.lat, e.lon) });
      else if (e.type === 'way' && e.geometry) { const w = { id: e.id, tags: e.tags ?? {}, geom: e.geometry, pts: e.geometry.map(g => F.toGame(g.lat, g.lon)) }; (onBridge(w.tags) || waterLine(w.tags) || otherBridge(w.tags) ? ways : roads).push(w); }
    }
    return { ways, roads, nodes };
  })();
  blocks.set(key, p); return p;
}

// ---- the streets (cover lines, one-way, traffic lights), a block a query as above, cached in data/raw/streets-<region>/ ----
const streetBlocks = new Map();
const llKey = (lat, lon) => `${lat.toFixed(7)},${lon.toFixed(7)}`;
async function streetData(region, F, bi, bj) {
  const key = `${region}:${bi}_${bj}`; if (streetBlocks.has(key)) return streetBlocks.get(key);
  const p = (async () => {
    const dir = join(root, 'data/raw', `streets-${region}`), file = join(dir, `${bi}_${bj}.json`); mkdirSync(dir, { recursive: true });
    await rawPull(relative(RAW, file));
    let data = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
    if (!data) {
      const m = 60, [n, w] = F.toLatLon(bi * BLOCK * SQ - m, bj * BLOCK * SQ - m), [s, e] = F.toLatLon((bi + 1) * BLOCK * SQ + m, (bj + 1) * BLOCK * SQ + m);
      const bb = `${s.toFixed(6)},${w.toFixed(6)},${n.toFixed(6)},${e.toFixed(6)}`;
      data = await overpass(`[out:json][timeout:180];way["highway"~"^(${Object.keys(COVER_STREET).join('|')})$"](${bb});out tags geom;(node["highway"="traffic_signals"](${bb});node["crossing"="traffic_signals"](${bb}););out;`);
      writeFileSync(file, JSON.stringify(data)); await rawKeep(relative(RAW, file));
    }
    const ways = [], nodes = [];
    for (const e of data.elements) {
      if (e.type === 'node') nodes.push({ tags: e.tags ?? {}, p: F.toGame(e.lat, e.lon), key: llKey(e.lat, e.lon) });
      else if (e.type === 'way' && e.geometry) ways.push({ id: e.id, tags: e.tags ?? {}, pts: e.geometry.map(g => F.toGame(g.lat, g.lon)), keys: e.geometry.map(g => llKey(g.lat, g.lon)) });
    }
    return { ways, nodes };
  })();
  streetBlocks.set(key, p); return p;
}

// ---- vineyards and orchards (cover V and O, as tools/osm-to-world.mjs's AREA), a block a query, cached in data/raw/crops-<region>/ ----
const cropBlocks = new Map();
async function cropData(region, F, bi, bj) {
  const key = `${region}:${bi}_${bj}`; if (cropBlocks.has(key)) return cropBlocks.get(key);
  const p = (async () => {
    const dir = join(root, 'data/raw', `crops-${region}`), file = join(dir, `${bi}_${bj}.json`); mkdirSync(dir, { recursive: true });
    await rawPull(relative(RAW, file));
    let data = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
    if (!data) {
      const m = 60, [n, w] = F.toLatLon(bi * BLOCK * SQ - m, bj * BLOCK * SQ - m), [s, e] = F.toLatLon((bi + 1) * BLOCK * SQ + m, (bj + 1) * BLOCK * SQ + m);
      const bb = `${s.toFixed(6)},${w.toFixed(6)},${n.toFixed(6)},${e.toFixed(6)}`;
      data = await overpass(`[out:json][timeout:180];(way["landuse"~"^(vineyard|orchard)$"](${bb});relation["landuse"~"^(vineyard|orchard)$"]["type"="multipolygon"](${bb}););out tags geom;`);
      writeFileSync(file, JSON.stringify(data)); await rawKeep(relative(RAW, file));
    }
    const out = [], g = geom => geom.map(q => F.toGame(q.lat, q.lon));
    for (const e of data.elements) {
      const cls = e.tags?.landuse === 'vineyard' ? 'V' : e.tags?.landuse === 'orchard' ? 'O' : null; if (!cls) continue;
      if (e.type === 'way' && e.geometry?.length >= 4) out.push({ id: `w${e.id}`, cls, ring: g(e.geometry).slice(0, -1) });
      else if (e.type === 'relation') for (const mb of e.members ?? []) if (mb.type === 'way' && mb.role === 'outer' && mb.geometry?.length >= 4) out.push({ id: `r${e.id}w${mb.ref}`, cls, ring: g(mb.geometry).slice(0, -1) });
    }
    return out;
  })();
  cropBlocks.set(key, p); return p;
}
const ringArea = r => Math.abs(r.reduce((a, p, k) => { const q = r[(k + 1) % r.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;

// ---- the coast (tools/line/coast.mjs), a block a query as above, cached in data/raw/coast-<region>/ ----
const coasts = new Map();
async function coastData(region, F, bi, bj) {
  const key = `${region}:${bi}_${bj}`; if (coasts.has(key)) return coasts.get(key);
  const p = (async () => {
    const dir = join(root, 'data/raw', `coast-${region}`), file = join(dir, `${bi}_${bj}.json`); mkdirSync(dir, { recursive: true });
    await rawPull(relative(RAW, file));   // (the shared raw store's copy, if it has one: tools/rawstore.mjs)
    let data = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
    if (!data) {
      const m = 60, [n, w] = F.toLatLon(bi * BLOCK * SQ - m, bj * BLOCK * SQ - m), [s, e] = F.toLatLon((bi + 1) * BLOCK * SQ + m, (bj + 1) * BLOCK * SQ + m);
      data = await overpass(coastQuery(`${s.toFixed(6)},${w.toFixed(6)},${n.toFixed(6)},${e.toFixed(6)}`));
      writeFileSync(file, JSON.stringify(data)); await rawKeep(relative(RAW, file));
    }
    const out = [];
    const g = geom => geom.map(q => F.toGame(q.lat, q.lon)), k = q => `${q.lat.toFixed(7)},${q.lon.toFixed(7)}`;
    for (const e of data.elements) {
      const t = e.tags ?? {}, c = coastKind(t); if (!c) continue;
      if (e.type === 'way' && e.geometry?.length >= 2) out.push({ id: `w${e.id}`, tags: t, c, pts: g(e.geometry), a: k(e.geometry[0]), b: k(e.geometry[e.geometry.length - 1]) });
      else if (e.type === 'relation' && c.area) for (const m of e.members ?? []) if (m.type === 'way' && m.role === 'outer' && m.geometry?.length >= 4) out.push({ id: `r${e.id}w${m.ref}`, tags: t, c, pts: g(m.geometry) });
    }
    return out;
  })();
  coasts.set(key, p); return p;
}
/** A line simplified, a closed one (its last point its first) as a ring, closed again (simplify alone would take its
 *  two ends as one point and keep nothing between). */
const simplifyAny = (pts, tol) => { const n = pts.length; if (n > 3 && pts[0][0] === pts[n - 1][0] && pts[0][1] === pts[n - 1][1]) { const r = simplify(pts.slice(0, -1), tol); return [...r, r[0]]; } return simplify(pts, tol); };
// the piers, a block a query, cached in data/raw/piers-<region>/
const pierBlocks = new Map();
async function pierData(region, F, bi, bj) {
  const key = `${region}:${bi}_${bj}`; if (pierBlocks.has(key)) return pierBlocks.get(key);
  const p = (async () => {
    const dir = join(root, 'data/raw', `piers-${region}`), file = join(dir, `${bi}_${bj}.json`); mkdirSync(dir, { recursive: true });
    await rawPull(relative(RAW, file));   // (the shared raw store's copy, if it has one: tools/rawstore.mjs)
    let data = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
    if (!data) {
      const m = 60, [n, w] = F.toLatLon(bi * BLOCK * SQ - m, bj * BLOCK * SQ - m), [s, e] = F.toLatLon((bi + 1) * BLOCK * SQ + m, (bj + 1) * BLOCK * SQ + m);
      data = await overpass(pierQuery(`${s.toFixed(6)},${w.toFixed(6)},${n.toFixed(6)},${e.toFixed(6)}`));
      writeFileSync(file, JSON.stringify(data)); await rawKeep(relative(RAW, file));
    }
    const out = [], g = geom => geom.map(q => F.toGame(q.lat, q.lon)), same = (a, b) => a.lat === b.lat && a.lon === b.lon;
    for (const e of data.elements) {
      if (e.type === 'way' && e.geometry?.length >= 2) out.push({ id: `w${e.id}`, tags: e.tags ?? {}, pts: simplifyAny(g(e.geometry), 0.4), closed: e.geometry.length > 3 && same(e.geometry[0], e.geometry[e.geometry.length - 1]) });
      else if (e.type === 'relation') for (const m of e.members ?? []) if (m.type === 'way' && m.role === 'outer' && m.geometry?.length >= 4) out.push({ id: `r${e.id}w${m.ref}`, tags: e.tags ?? {}, pts: simplifyAny(g(m.geometry), 0.4), closed: true });
    }
    return out;
  })();
  pierBlocks.set(key, p); return p;
}
/** A square's sea (and islands), beaches and coast lines from the coast's ways round it. */
export function squareCoast(ways, si, sj) {
  const x0 = si * SQ - 20, z0 = sj * SQ - 20, x1 = (si + 1) * SQ + 20, z1 = (sj + 1) * SQ + 20;
  const coast = chains(ways.filter(w => w.c.kind === 'coast').map(w => ({ ...w, pts: simplifyAny(w.pts, 0.8) })));
  let { sea, land } = seaAreas(coast, x0, z0, x1, z1);
  // no coast across the box: all sea or all land by the nearest coast's side
  if (!sea.length && !land.length) { if (inSea(coast, (x0 + x1) / 2, (z0 + z1) / 2)) sea = [[[x0, z0], [x1, z0], [x1, z1], [x0, z1]]]; }
  else if (!sea.length && land.length) sea = [[[x0, z0], [x1, z0], [x1, z1], [x0, z1]]];
  const sand = [], lines = [];
  for (const w of ways) {
    if (w.c.area) { if (w.pts.length >= 4) { const r = clipRing(simplifyAny(w.pts, 0.8).slice(0, -1), x0, z0, x1, z1); if (r.length >= 3) sand.push(r); } }
    else if (w.c.kind !== 'coast') for (const part of clipLine(w.pts, x0, z0, x1, z1)) lines.push({ kind: w.c.kind, w: Math.min(30, widthOf(w.tags, w.c.w)), pts: simplify(part, 0.6) });
  }
  return { sea, land, sand, lines };
}

/** One square's text with its bridged roads and waterways from data, and what was added. */
async function remake(key, text, region, F) {
  const [si, sj] = key.split('_').map(Number), lines = text.split('\n'), head = JSON.parse(lines[0]);
  const d = await blockData(region, F, Math.floor(si / BLOCK), Math.floor(sj / BLOCK));
  const near = d.ways.filter(w => w.pts.some(([x, z]) => x >= si * SQ - 1500 && x < (si + 1) * SQ + 1500 && z >= sj * SQ - 1500 && z < (sj + 1) * SQ + 1500));
  // a bridge whose middle is in this square but whose block is the next one: look there too
  const more = [];
  for (const [di, dj] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) { const bi = Math.floor((si + di) / BLOCK), bj = Math.floor((sj + dj) / BLOCK); if (bi !== Math.floor(si / BLOCK) || bj !== Math.floor(sj / BLOCK)) more.push(...(await blockData(region, F, bi, bj)).ways); }
  const seen = new Set(near.map(w => w.id)), all = [...near, ...more.filter(w => !seen.has(w.id) && (seen.add(w.id), true))];
  const { bridges, waters, others } = squareJunctions(all, si, sj);
  // the coast: the square's block and the eight round it (a chain through the square is whole in its block's answer;
  // the neighbours give the nearest coast for a square no coast crosses)
  const cw = new Map(); for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (const w of await coastData(region, F, Math.floor(si / BLOCK) + di, Math.floor(sj / BLOCK) + dj)) cw.set(w.id, w);
  const co = squareCoast([...cw.values()], si, sj);
  // the piers touching the square (its block's answer has every pier crossing the block; the neighbours' for one that
  // starts in the next block and reaches this square)
  const pw = new Map(); for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (const w of await pierData(region, F, Math.floor(si / BLOCK) + di, Math.floor(sj / BLOCK) + dj)) pw.set(w.id, w);
  co.lines.push(...squarePiers([...pw.values()], si * SQ, sj * SQ, (si + 1) * SQ, (sj + 1) * SQ));
  // the streets afresh (one-way ones as M lines) and their traffic lights, from the square's block and those beside it
  const sw = new Map(), sn = new Map();
  for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) { const b = await streetData(region, F, Math.floor(si / BLOCK) + di, Math.floor(sj / BLOCK) + dj); for (const w of b.ways) sw.set(w.id, w); for (const n of b.nodes) sn.set(n.key, n); }
  const st = squareStreets([...sw.values()], [...sn.values()], si, sj);
  // the vineyards and orchards in the square (and 20 m round it), its block's and those beside it
  const cw2 = new Map(); for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (const c of await cropData(region, F, Math.floor(si / BLOCK) + di, Math.floor(sj / BLOCK) + dj)) cw2.set(c.id, c);
  const crops = [...cw2.values()].map(c => ({ cls: c.cls, ring: clipRing(simplify(c.ring, 1.0), si * SQ - 20, sj * SQ - 20, (si + 1) * SQ + 20, (sj + 1) * SQ + 20) })).filter(c => c.ring.length >= 3 && ringArea(c.ring) > 40).sort((a, b) => ringArea(b.ring) - ringArea(a.ring));
  const keep = lines.slice(1).filter(l => l && l[0] !== 'Q' && l[0] !== 'W' && l[0] !== 'J' && l[0] !== 'K' && l[0] !== 'L' && l[0] !== 'M' && l[0] !== 'S' && !/^A[ulnVO]/.test(l));
  // the sea first and the islands cut out of it (the land's own cover paints over), the beaches after the rest
  const out = [...co.sea.map(r => areaLine('u', r, si, sj)), ...co.land.map(r => areaLine('l', r, si, sj)), ...keep, ...crops.map(c => areaLine(c.cls, c.ring, si, sj)), ...st.streets.map(r => streetLine(r, si, sj)), ...(st.signals.length ? [signalLine(st.signals, si, sj)] : []), ...co.sand.map(r => areaLine('n', r, si, sj)), ...co.lines.map(c => coastLine(c, si, sj)),
    ...bridges.map(b => bridgeLine(b, si, sj)), ...others.map(b => otherLine(b, si, sj)), ...waters.map(w => waterwayLine(w, si, sj))];
  head.v = Math.max(+(head.v ?? 2), 3);
  if (crops.length) head.crops = `${crops.length} vineyards and orchards from OSM (through Overpass) by tools/line/junctions.mjs`; else delete head.crops;
  head.streets = `${st.streets.length} streets (${st.streets.filter(r => r.ow).length} one-way) and ${st.signals.length} traffic lights from OSM (through Overpass) by tools/line/junctions.mjs`;
  head.junctions = `${bridges.length} roads on bridges, ${others.length} railway bridges and aqueducts, and ${waters.length} waterways from OSM (through Overpass) by tools/line/junctions.mjs`;
  if (co.sea.length || co.sand.length || co.lines.length) head.coast = `the sea from OSM's coastline (${co.sea.length} areas, ${co.land.length} islands), ${co.sand.length} beaches and ${co.lines.length} sea walls, breakwaters and cliffs, by tools/line/coast.mjs`;
  else delete head.coast;
  return { text: [JSON.stringify(head), ...out].join('\n') + '\n', bridges: bridges.length, waters: waters.length, sea: co.sea.length };
}

/** The sea on a line's terrain base (src/data/regions/<line>/terrain/base.json), beyond its world squares: each far tile
 *  and block a mask of its samples at sea from OSM's coastline (the chains closed against the grid's box, as a square's
 *  are), its runs in the base's `sea` (src/render/terrain.ts paints them the water's colour), and those samples set to
 *  one level, the sea's: the median of the base's own sea samples within a few metres of the datum (a terrain model's
 *  sea bed, or a tile's fill, is no surface). The coastline a half degree cell a query, cached in data/raw/coastline/. */
async function seaBase(line) {
  const rec = JSON.parse(readFileSync(join(root, 'data/lines', line + '.json'), 'utf8')), file = join(root, 'src/data/regions', line, 'terrain/base.json');
  if (!existsSync(file)) { console.log(`${line}: no terrain base`); return; }
  const O = net.regions[rec.region]?.origin; if (!O) throw new Error(`no region ${rec.region}`);
  const F = frame(O), d = JSON.parse(readFileSync(file, 'utf8')), FT = d.cell * d.tile, NB = d.cell * d.block, nF = FT / d.farCell + 1, nN = d.block + 1;
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const k of Object.keys(d.tiles)) { const [i, j] = k.split(',').map(Number); x0 = Math.min(x0, i * FT); z0 = Math.min(z0, j * FT); x1 = Math.max(x1, (i + 1) * FT); z1 = Math.max(z1, (j + 1) * FT); }
  const R = 20000, [n, w] = F.toLatLon(x0 - R, z0 - R), [s, e] = F.toLatLon(x1 + R, z1 + R), ways = new Map();
  const dir = join(root, 'data/raw/coastline'); mkdirSync(dir, { recursive: true });
  for (let la = Math.floor(s * 2) / 2; la < n; la += 0.5) for (let lo = Math.floor(w * 2) / 2; lo < e; lo += 0.5) {
    const cf = join(dir, `${la.toFixed(1)}_${lo.toFixed(1)}.json`);
    let data = existsSync(cf) ? JSON.parse(readFileSync(cf, 'utf8')) : null;
    if (!data) { data = await overpass(`[out:json][timeout:300];way["natural"="coastline"](${la},${lo},${la + 0.5},${lo + 0.5});out geom;`); writeFileSync(cf, JSON.stringify(data)); }
    for (const el of data.elements) if (el.type === 'way' && el.geometry?.length >= 2 && !ways.has(el.id)) {
      const k = q => `${q.lat.toFixed(7)},${q.lon.toFixed(7)}`;
      ways.set(el.id, { id: `w${el.id}`, pts: simplify(el.geometry.map(q => F.toGame(q.lat, q.lon)), 4), a: k(el.geometry[0]), b: k(el.geometry[el.geometry.length - 1]) });
    }
  }
  const coast = chains([...ways.values()]);
  const sea = { far: {}, near: {} }, masks = [];
  const each = (grids, size, cell, nn, out) => { for (const [key, text] of Object.entries(grids)) {
    const [i, j] = key.split(',').map(Number), gx = i * size, gz = j * size, near = chainsNear(coast, gx, gz, gx + size, gz + size, R);
    if (!near.length) continue;
    const m = seaMask(near, gx, gz, cell, nn, R); if (!m.some(v => v)) continue;
    out[key] = maskRuns(m); masks.push({ grids, key, m, nn });
  } };
  each(d.tiles, FT, d.farCell, nF, sea.far); each(d.near, NB, d.cell, nN, sea.near);
  // the sea's level: the median of its samples within 6 m of the datum, else the datum
  const lv = []; for (const { grids, key, m, nn } of masks) { const v = decodeGrid(grids[key], nn, nn); for (let k = 0; k < m.length; k++) if (m[k] && v[k] !== null && Math.abs(v[k]) <= 60) lv.push(v[k]); }
  lv.sort((a, b) => a - b); const level = lv.length ? lv[Math.floor(lv.length / 2)] : 0;
  for (const { grids, key, m, nn } of masks) { const v = decodeGrid(grids[key], nn, nn); for (let k = 0; k < m.length; k++) if (m[k]) v[k] = level; grids[key] = encodeGrid(v, nn, nn); }
  const nf = Object.keys(sea.far).length, nn2 = Object.keys(sea.near).length;
  if (!nf && !nn2) { console.log(`${line}: no sea within reach`); return; }
  d.sea = { ...sea, level: level / 10, note: `The sea from OSM's coastline (OpenStreetMap contributors, ODbL), by tools/line/junctions.mjs --sea: ${nf} far tiles and ${nn2} blocks, each a mask of its samples at sea as runs (land first, base 36), those samples at the sea's level, ${(level / 10).toFixed(1)} m.` };
  writeFileSync(file, JSON.stringify(d));
  console.log(`${line}: the sea on ${nf} far tiles and ${nn2} blocks, at ${(level / 10).toFixed(1)} m (${coast.length} coastline chains)`);
}

async function pool(items, fn) { let i = 0; await Promise.all(Array.from({ length: POOL }, async () => { while (i < items.length) { const k = items[i++]; await fn(k); } })); }
const byBlock = keys => [...keys].sort((a, b) => { const [ai, aj] = a.split('_').map(Number), [bi, bj] = b.split('_').map(Number); return Math.floor(ai / BLOCK) - Math.floor(bi / BLOCK) || Math.floor(aj / BLOCK) - Math.floor(bj / BLOCK); });

async function runSet(name, region, keys, read, write) {
  const O = net.regions[region]?.origin; if (!O) throw new Error(`no region ${region}`);
  const F = frame(O); let done = 0, nb = 0, nw = 0, ns = 0; const t0 = Date.now();
  keys = byBlock(keys);
  await pool(keys, async key => {
    const text = await read(key); if (text == null) return;
    const r = await remake(key, text, region, F); write(key, r.text); nb += r.bridges; nw += r.waters; if (r.sea) ns++;
    if (++done % 25 === 0) process.stdout.write(` ${done}/${keys.length}`);
  });
  console.log(`\n${name}: ${nb} roads on bridges, ${nw} waterways from OSM, the sea in ${ns} squares; ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}

// ---- the corridors' level crossings ----
async function crossings(region) {
  const O = net.regions[region]?.origin; if (!O) return;
  const F = frame(O), dir = join(root, 'src/data/network/corridors');
  for (const file of readdirSync(dir).filter(f => f.endsWith('.json')).sort()) {
    const c = JSON.parse(readFileSync(join(dir, file), 'utf8')); if (c.region !== region || c.tier === 0) continue;
    const tr = c.paths.main.track.map(([la, lo]) => F.toGame(la, lo)), S = [0];
    for (let i = 1; i < tr.length; i++) S.push(S[i - 1] + Math.hypot(tr[i][0] - tr[i - 1][0], tr[i][1] - tr[i - 1][1]));
    const nearest = (x, z) => { let best = Infinity, bs = 0; for (let i = 1; i < tr.length; i++) { const [ax, az] = tr[i - 1], ex = tr[i][0] - ax, ez = tr[i][1] - az, L2 = ex * ex + ez * ez || 1e-9, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / L2)), d = Math.hypot(ax + ex * t - x, az + ez * t - z); if (d < best) { best = d; bs = S[i - 1] + t * (S[i] - S[i - 1]); } } return { d: best, s: bs }; };
    const blocksWanted = new Set(); for (const [x, z] of tr) blocksWanted.add(`${Math.floor(x / SQ / BLOCK)}_${Math.floor(z / SQ / BLOCK)}`);
    const found = new Map();
    for (const b of [...blocksWanted].sort()) {
      const [bi, bj] = b.split('_').map(Number), d = await blockData(region, F, bi, bj);
      for (const n of d.nodes) {
        const q = nearest(n.p[0], n.p[1]); if (q.d > 6 || q.s < 5 || q.s > S[S.length - 1] - 5 || found.has(n.id)) continue;
        // one crossing a road: the same road's nodes on the tracks beside the line's are the same crossing
        if ([...found.values()].some(f => Math.abs(f.from - q.s) < 10 && f.detail.crossing === n.tags.railway)) continue;
        // the road through it: the highway way with the node, its line 30 m each side
        const road = d.roads.find(w => w.geom.some(g => Math.abs(g.lat - n.lat) < 1e-7 && Math.abs(g.lon - n.lon) < 1e-7));
        let path;
        if (road) path = road.pts.filter(([x, z]) => Math.hypot(x - n.p[0], z - n.p[1]) < 30).map(([x, z]) => F.toLatLon(x, z).map(r6));
        found.set(n.id, crossingFeature(n, road ? { ...road, path: path?.length >= 2 ? path : undefined } : null, q.s, { lat: r6(n.lat), lon: r6(n.lon) }, 'OpenStreetMap through Overpass, by tools/line/junctions.mjs'));
      }
    }
    const before = c.features.filter(f => f.kind === 'crossing').length;
    c.features = [...c.features.filter(f => f.kind !== 'crossing'), ...found.values()].sort((a, b) => a.from - b.from || a.to - b.to || a.id.localeCompare(b.id));
    // ids unique on the corridor
    const ids = new Set(); for (const f of c.features) { let id = f.id, k = 2; while (ids.has(id)) id = `${f.id}-${k++}`; f.id = id; ids.add(id); }
    if (found.size || before) { writeFileSync(join(dir, file), JSON.stringify(c) + '\n'); console.log(`${file}: ${found.size} level crossings (before ${before})`); }
  }
}

async function runLine(line, upload) {
  const rec = JSON.parse(readFileSync(join(root, 'data/lines', line + '.json'), 'utf8')), manFile = join(root, 'src/data/regions', line, 'tiles.json');
  if (!existsSync(manFile)) { console.log(`${line}: no hosted tiles`); return; }
  const man = JSON.parse(readFileSync(manFile, 'utf8')), dir = join(root, 'data/tiles', line, DIR);
  if (!man.world?.length) { console.log(`${line}: no world squares`); return; }
  mkdirSync(dir, { recursive: true });
  const after = new Map(), from = man.worldDir ?? 'world';
  const read = async key => {
    for (let tries = 0; ; tries++) {
      const r = await fetch(`${man.url}/${from}/${key}.txt`).catch(() => null);
      if (r?.ok) return r.text();
      if (tries >= 8) throw new Error(`${line} ${key}: ${r?.status}`);
      await new Promise(res => setTimeout(res, (r?.status === 429 ? 10000 : 1000) * (tries + 1)));
    }
  };
  await runSet(line, rec.region, man.world, read, (key, text) => { writeFileSync(join(dir, `${key}.txt`), text); after.set(key, text); });
  const bytes = [...after.values()].reduce((a, t) => a + Buffer.byteLength(t), 0);
  console.log(`${line}: world squares ${(bytes / 1048576).toFixed(2)} MB`);
  if (!upload) return;
  let n = 0; const keys = [...after.keys()];
  await pool(keys, async key => { await put(`${line}/${DIR}/${key}.txt`, after.get(key)); if (++n % 50 === 0) process.stdout.write(` ${n}/${keys.length}`); });
  // the public URL answers (a busy bucket says 429 for a while: wait and ask again)
  for (let tries = 0; ; tries++) {
    const probe = await fetch(`${PUBLIC}/${line}/${DIR}/${keys[0]}.txt`).catch(() => null); if (probe?.ok) break;
    if (tries >= 8) throw new Error(`the public URL answered ${probe?.status}`);
    await new Promise(res => setTimeout(res, 10000 * (tries + 1)));
  }
  const gz = keys.reduce((a, k) => a + gzipSync(after.get(k)).length, 0);
  man.url = `${PUBLIC}/${line}`; man.worldDir = DIR;
  if (man.fineBytes != null) { man.bytes = man.fineBytes + bytes; man.gzip = man.fineGzip + gz; }
  // (made again into the same folder: the folder before stays the one before that)
  const before = from === DIR ? (`${man.note ?? ''}`.match(/\(before: ([^)]+)\/\)/)?.[1] ?? from) : from;
  man.note = `${man.note ?? ''}`.replace(/ Roads on bridges.*$/, '') + ` Roads on bridges, waterways and the sea from OSM (tools/line/junctions.mjs, tools/line/coast.mjs), served from ${DIR}/ (before: ${before}/).`;
  writeFileSync(manFile, JSON.stringify(man) + '\n');
  if (man.fineBytes != null) rec.sizes = { ...(rec.sizes ?? {}), bytes: man.bytes, gzip: man.gzip };
  writeFileSync(join(root, 'data/lines', line + '.json'), JSON.stringify(rec, null, 1) + '\n');
  console.log(`\n${line}: uploaded ${keys.length} squares to ${BUCKET}/${line}/${DIR}/ (the folder before, ${from}/, left for the page's older builds)`);
}

async function runBundled() {
  const sets = [['src/data/world', 'manchester']];
  for (const [id, r] of Object.entries(net.regions)) if (r.tiles && existsSync(join(root, 'src/data/regions', r.tiles, 'world'))) sets.push([`src/data/regions/${r.tiles}/world`, id]);
  for (const [d, region] of sets) {
    const dir = join(root, d), keys = readdirSync(dir).filter(f => /^-?\d+_-?\d+\.txt$/.test(f)).map(f => f.slice(0, -4));
    await runSet(d, region, keys, async k => readFileSync(join(dir, `${k}.txt`), 'utf8'), (k, t) => writeFileSync(join(dir, `${k}.txt`), t));
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const upload = args.includes('--upload');
  let lines = opts('--line');
  if (args.includes('--all')) lines = readdirSync(join(root, 'data/lines')).filter(f => f.endsWith('.json') && !f.startsWith('_')).map(f => f.slice(0, -5));
  if (!lines.length && !args.includes('--bundled') && !args.includes('--all') && !args.includes('--crossings')) { console.error('usage: node tools/line/junctions.mjs --line <id> [--upload] | --all [--upload] | --bundled | --crossings'); process.exit(1); }
  if (args.includes('--sea')) { for (const l of lines) await seaBase(l); process.exit(0); }
  for (const l of lines) await runLine(l, upload);
  if (args.includes('--bundled') || args.includes('--all')) await runBundled();
  if (args.includes('--crossings') || args.includes('--all')) for (const r of opts('--region').length ? opts('--region') : Object.keys(net.regions)) await crossings(r);
}
