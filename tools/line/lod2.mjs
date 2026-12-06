#!/usr/bin/env node
// The Bavarian Vermessungsverwaltung's LoD2 buildings (3D building models from the cadastre and laser scanning;
// Creative Commons Attribution 4.0, "Bayerische Vermessungsverwaltung – www.geodaten.bayern.de") for a line in Bavaria:
// each building's height to its eaves, how far its roof rises above them and the shape of the roof, to give
// tools/osm-to-world.mjs real heights where OpenStreetMap has none (it joins them to OSM's outlines by which outline holds
// the LoD2 building's middle). The CityGML tiles are 2 km squares of 2 to 100 MB (downloaded one at a time from
// download1.bayernwolke.de, read, boiled down and deleted); what's kept is a few bytes a building in the git-ignored
// data/raw/bayern-lod2/<tile>.json: [easting, northing, ground area m2, wall height m, roof rise m, roof type].
//
//    node tools/line/lod2.mjs --line <id> [--corridor 900] [--fresh]
//
// Roof types are the AdV codes (1000 flat, 2100 and 2200 and 3800 skillion, 3100 gabled, 3200 hipped, 3300 half-hipped,
// 3400 mansard, 3500 pyramidal, 3600 cone, 3700 dome, 4000 and others mixed). A tile that isn't there (another Land's)
// is skipped. Not every building is in it, and what OSM tags itself wins.
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { toUTM } from '../de-bw.mjs';
import { rawKeep, rawPull } from '../rawstore.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
export const LOD2_DIR = join(root, 'data/raw/bayern-lod2');
export const ROOF_OF = { 1000: 'flat', 2100: 'skillion', 2200: 'skillion', 3800: 'skillion', 3100: 'gabled', 3200: 'hipped', 3300: 'half-hipped', 3400: 'mansard', 3500: 'pyramidal', 3600: 'cone', 3700: 'dome' };
/** The 2 km tiles (named by the south-west corner in km, both even) within `corridor` m of a polyline of [lat, lon]. */
export function tilesNear(track, corridor = 900) {
  const out = new Set(), pts = track.map(([la, lo]) => toUTM(la, lo));
  for (let k = 0; k < pts.length; k++) {
    const [E, N] = pts[k]; if (k && Math.hypot(E - pts[k - 1][0], N - pts[k - 1][1]) < 0 && false) continue;
    for (let dx = -corridor; dx <= corridor; dx += corridor / 2) for (let dz = -corridor; dz <= corridor; dz += corridor / 2) out.add(`${Math.floor((E + dx) / 2000) * 2}_${Math.floor((N + dz) / 2000) * 2}`);
  }
  return [...out].sort();
}
const ring = s => { const v = s.trim().split(/\s+/).map(Number), p = []; for (let i = 0; i + 2 < v.length; i += 3) p.push([v[i], v[i + 1]]); return p; };
const shoelace = p => { let a = 0; for (let i = 0; i < p.length - 1; i++) a += p[i][0] * p[i + 1][1] - p[i + 1][0] * p[i][1]; return a / 2; };

/** The buildings of one CityGML text: [E, N, area, wall, rise, roofType]. */
export function readBuildings(text) {
  const out = [];
  for (const block of text.split('<bldg:Building ').slice(1)) {
    const b = block.slice(0, block.indexOf('</bldg:Building>') + 1 || undefined);
    const attr = n => { const m = new RegExp(`name="${n}">\\s*<gen:value>([^<]*)`).exec(b); return m ? parseFloat(m[1]) : NaN; };
    const roof = +(/<bldg:roofType>(\d+)/.exec(b)?.[1] ?? 1000), top = attr('HoeheDach'), ground = attr('HoeheGrund'), eave = attr('NiedrigsteTraufeDesGebaeudes');
    const gs = []; for (const g of b.matchAll(/<bldg:GroundSurface[\s\S]*?<\/bldg:GroundSurface>/g)) for (const pl of g[0].matchAll(/<gml:posList[^>]*>([^<]*)</g)) gs.push(ring(pl[1]));
    if (!gs.length || !Number.isFinite(top) || !Number.isFinite(ground)) continue;
    let A = 0, cx = 0, cy = 0; for (const p of gs) { const a = Math.abs(shoelace(p)); A += a; cx += a * p.reduce((s, q) => s + q[0], 0) / p.length; cy += a * p.reduce((s, q) => s + q[1], 0) / p.length; }
    if (A < 1) continue;
    const e = Number.isFinite(eave) ? eave : top, wall = Math.max(2.5, e - ground), rise = roof === 1000 ? 0 : Math.max(0, top - e);
    out.push([Math.round(cx / A * 10) / 10, Math.round(cy / A * 10) / 10, Math.round(A), Math.round(wall * 10) / 10, Math.round(rise * 10) / 10, roof]);
  }
  return out;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i < 0 ? d : args[i + 1]; };
  const lineId = opt('--line'); if (!lineId) { console.error('usage: node tools/line/lod2.mjs --line <id> [--corridor 900] [--fresh]'); process.exit(1); }
  const rec = JSON.parse(readFileSync(join(root, 'data/lines', lineId + '.json'), 'utf8'));
  mkdirSync(LOD2_DIR, { recursive: true });
  const want = new Set();
  for (const id of rec.owns.corridors) for (const t of tilesNear(JSON.parse(readFileSync(join(root, 'src/data/network/corridors', id + '.json'), 'utf8')).paths.main.track, +opt('--corridor', 900))) want.add(t);
  console.log(`LoD2: ${want.size} tiles of 2 km`);
  let got = 0, missing = 0, n = 0;
  for (const key of [...want].sort()) {
    const file = join(LOD2_DIR, key + '.json');
    if (!args.includes('--fresh') && (existsSync(file) || await rawPull(`bayern-lod2/${key}.json`))) { got++; continue; }   // (or the shared raw store's: tools/rawstore.mjs)
    const r = await fetch(`https://download1.bayernwolke.de/a/lod2/citygml/${key}.gml`);
    if (!r.ok) { missing++; console.log(`  ${key}: none (${r.status})`); await sleep(300); continue; }
    const text = Buffer.from(await r.arrayBuffer()).toString('utf8'), list = readBuildings(text);
    writeFileSync(file, JSON.stringify(list)); await rawKeep(`bayern-lod2/${key}.json`); got++; n += list.length;
    console.log(`  ${key}: ${list.length} buildings (${(text.length / 1048576).toFixed(0)} MB read)`); await sleep(300);
  }
  console.log(`LoD2: ${got} tiles, ${missing} not there, ${n} new buildings`);
}
