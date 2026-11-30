// The churches on lines already built, given the church kit's shape (tools/line/church.mjs): every landmark the route
// builder picked as a place of worship (its note says so) that has no shape yet, read again from OpenStreetMap's main
// API (the way with its tags, then what lies within its footprint, for a tower), and given `shape: church`, its tower
// (0 where none is mapped) and its stone, with a note; a mosque, temple or synagogue is left to the world's block.
// node tools/line/churches.mjs [corridor ...] (every rail corridor when none is named). One request at a time, each
// way read once (twins and shared lines name the same churches), so it's polite to the API. Writes the corridor files.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { churchDetail, isChurch } from './church.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..'), dir = join(root, 'src/data/network/corridors');
const API = 'https://api.openstreetmap.org/api/0.6';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const get = async url => {
  for (let k = 0; k < 4; k++) {
    try { const r = await fetch(url, { headers: { 'User-Agent': 'window-seat-route-builder' } }); if (r.ok) return await r.json(); if (r.status === 404 || r.status === 410) return null; } catch { /* again */ }
    await sleep(1500 * (k + 1));
  }
  return null;
};

const cache = new Map();
/** The church's detail from OSM, or null where it isn't one the kit draws. */
async function read(wayId) {
  if (cache.has(wayId)) return cache.get(wayId);
  let out = null;
  const full = await get(`${API}/way/${wayId}/full.json`); await sleep(250);
  const way = full?.elements?.find(e => e.type === 'way' && e.id === wayId);
  if (way && isChurch(way.tags)) {
    const nodes = new Map(full.elements.filter(e => e.type === 'node').map(e => [e.id, e]));
    const ring = way.nodes.map(id => nodes.get(id)).filter(Boolean).map(n => [n.lat, n.lon]);
    const la = ring.map(p => p[0]), lo = ring.map(p => p[1]);
    const inRing = (lat, lon) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [ay, ax] = ring[i], [by, bx] = ring[j]; if ((ay > lat) !== (by > lat) && lon < (bx - ax) * (lat - ay) / (by - ay) + ax) c = !c; } return c; };
    const map = await get(`${API}/map.json?bbox=${Math.min(...lo)},${Math.min(...la)},${Math.max(...lo)},${Math.max(...la)}`); await sleep(250);
    const inside = [];
    if (map?.elements) {
      const pos = new Map(map.elements.filter(e => e.type === 'node').map(e => [e.id, e]));
      for (const e of map.elements) {
        if (!e.tags || e.id === wayId) continue;
        if (e.type === 'node' && inRing(e.lat, e.lon)) inside.push(e.tags);
        if (e.type === 'way') { const ps = e.nodes.map(id => pos.get(id)).filter(Boolean); if (ps.length > 2) { const c = [ps.reduce((a, p) => a + p.lat, 0) / ps.length, ps.reduce((a, p) => a + p.lon, 0) / ps.length]; if (inRing(c[0], c[1])) inside.push(e.tags); } }
      }
    }
    out = churchDetail(way.tags, inside);
  }
  cache.set(wayId, out); return out;
}

const want = process.argv.slice(2);
const ids = readdirSync(dir).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5)).filter(id => !want.length || want.includes(id));
let changed = 0, churches = 0, towers = 0, left = 0;
for (const id of ids) {
  const p = join(dir, id + '.json'), c = JSON.parse(readFileSync(p, 'utf8'));
  if (c.mode === 'tram' || c.mode === 'metro' || c.tier === 0) continue;
  let any = false;
  for (const f of c.features) {
    if (f.kind !== 'landmark' || f.detail?.shape || !/^way\//.test(f.osm ?? '') || !/place_of_worship|church|cathedral|chapel/.test(f.note ?? '')) continue;
    const r = await read(Number(f.osm.slice(4)));
    if (!r) { left++; continue; }
    f.detail = { ...(f.detail ?? {}), ...r.detail }; f.note = `${f.note ?? ''} Drawn by the church kit: ${r.why} (OpenStreetMap contributors, ODbL, main API, tools/line/churches.mjs).`;
    any = true; churches++; if (r.detail.tower) towers++;
  }
  if (any) { writeFileSync(p, JSON.stringify(c) + '\n'); changed++; console.log(id); }
}
console.log(`${churches} churches given the kit (${towers} with a tower), ${left} left to the world's block, ${changed} corridors written, ${cache.size} ways read`);
