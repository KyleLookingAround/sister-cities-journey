// The map's side of the culture packs (docs/decisions/ADR-2026-11-29-packs-and-tags.md): the things near each line that
// give a place its tags (a stadium gives `football`, a university `student`, a canal `canal`, a brewery `brewery`, a
// market `market`, pubs, venues, heritage, vineyards, rivers, terraced streets), as points with their OSM names, one
// file per network region: src/data/packs/spots/<region>.json. src/sim/packs.ts reads them (tagsAt: within each
// tag's reach of a point). Fetched from the main OSM API in boxes along each corridor and round each place (cached in
// the git-ignored data/raw/osm-spots/), so a second run is quick.
//
//    node tools/osm-to-spots.mjs            every corridor and place in src/data/network/
//    node tools/osm-to-spots.mjs --region <id>   only that region's (a new line's, without fetching the others again)
// A long corridor (over 60 km: a crossing, a main line) is fetched only within 2.5 km of its stations.
//
// A line or area (a canal, a river, a park) becomes points about every 80 m along its line or at its middle, so
// "within reach" is a plain distance. Names are kept as OSM has them (real places as text, never logos).
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fetchBox, boxesAlong, root } from './osm-fetch.mjs';

const NET = JSON.parse(readFileSync(join(root, 'src/data/network/network.json'), 'utf8'));
const BAND = [-1000, -500, 0, 500, 1000];   // m either side of the line: the strips of boxes
const BOX = 560, EVERY = 480;
const kLat = 111320;
const LONG = 60000, NEAR = 2500;   // m: a corridor longer than LONG is fetched only within NEAR of its region's places
/** A polyline's length, m. */
function lengthOf(line) { let L = 0; for (let i = 1; i < line.length; i++) { const kLon = kLat * Math.cos(line[i][0] * Math.PI / 180); L += Math.hypot((line[i][1] - line[i - 1][1]) * kLon, (line[i][0] - line[i - 1][0]) * kLat); } return L; }

/** A polyline [lat, lon] moved `off` m to its right. */
function offset(line, off) {
  if (!off) return line;
  const kLon = kLat * Math.cos(line[0][0] * Math.PI / 180);
  return line.map((p, i) => {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)];
    const dx = (b[1] - a[1]) * kLon, dz = (b[0] - a[0]) * kLat, L = Math.hypot(dx, dz) || 1;
    // right of travel: (dz, -dx) in (east, north)
    return [p[0] + (-dx / L) * off / kLat, p[1] + (dz / L) * off / kLon];
  });
}
/** Thin a polyline to about every `step` m. */
function thin(line, step) {
  const out = [line[0]]; let acc = 0;
  for (let i = 1; i < line.length; i++) {
    const kLon = kLat * Math.cos(line[i][0] * Math.PI / 180);
    acc += Math.hypot((line[i][1] - line[i - 1][1]) * kLon, (line[i][0] - line[i - 1][0]) * kLat);
    if (acc >= step || i === line.length - 1) { out.push(line[i]); acc = 0; }
  }
  return out;
}

/** What an element says about the place round it: [tag, how it's placed: 'point' | 'line' (points along) | 'middle']. */
function classify(t) {
  const out = [];
  // nothing a poster shouldn't name
  if (/erotic|sex|strip|adult/i.test(`${t.name ?? ''} ${t.amenity ?? ''} ${t.shop ?? ''}`) || t.amenity === 'stripclub') return out;
  const name = t.name ?? '';
  if ((t.leisure === 'stadium' || t.building === 'stadium') && !/speedway|motor|athletics|ice_hockey|skating|roller/.test(t.sport ?? '') && !/arena|eisstadion|rollsport|speedway/i.test(name)) out.push([/rugby/.test(t.sport ?? '') ? 'rugby' : /cricket/.test(t.sport ?? '') ? 'cricket' : 'football', 'middle']);
  if (['university', 'college'].includes(t.amenity) || t.building === 'university') out.push(['student', 'middle']);
  if (t.waterway === 'canal') out.push(['canal', 'line']);
  if (t.waterway === 'river') out.push(['river', 'line']);
  if (t.craft === 'brewery' || t.industrial === 'brewery' || t.building === 'brewery' || /\b(brewery|brauerei)\b/i.test(name)) out.push(['brewery', 'middle']);
  if (t.craft === 'winery' || t.landuse === 'vineyard') out.push(['wine', t.landuse === 'vineyard' ? 'middle' : 'point']);
  if (t.amenity === 'marketplace' || t.building === 'market' || /\b(market hall|markthalle|marché)\b/i.test(name)) out.push(['market', 'middle']);
  if (['pub', 'bar', 'biergarten'].includes(t.amenity)) out.push(['pub', 'point']);
  if (['nightclub', 'theatre', 'arts_centre', 'music_venue', 'cinema'].includes(t.amenity)) out.push(['venue', 'middle']);
  if (t.building === 'terrace') out.push(['terrace', 'middle']);
  if (t.historic && !['no', 'memorial', 'wayside_cross', 'wayside_shrine', 'boundary_stone', 'stone', 'tomb', 'grave'].includes(t.historic) && name) out.push(['heritage', 'middle']);
  if (t.tourism === 'museum') out.push(['museum', 'middle']);
  if (t.amenity === 'place_of_worship' && name) out.push(['church', 'middle']);
  if (t.landuse === 'allotments') out.push(['allotment', 'middle']);
  if (t.leisure === 'park' && name) out.push(['park', 'middle']);
  if (t.shop === 'mall' || t.shop === 'department_store') out.push(['shopping', 'middle']);
  if (['fast_food', 'restaurant', 'cafe'].includes(t.amenity) && /fish|chip|chippy/i.test(`${name} ${t.cuisine ?? ''}`)) out.push(['chippy', 'point']);
  // street art: mapped murals and graffiti (tourism=artwork), and walls where painting is allowed (a legal wall, a hall of
  // fame: graffiti=yes or permitted on a wall, or one named so)
  if (t.tourism === 'artwork' && /mural|graffiti|street_art/.test(t.artwork_type ?? '')) out.push(['streetart', 'point']);
  if (['yes', 'permitted', 'legal'].includes(t.graffiti ?? '') || /\b(legal wall|hall of fame|graffiti wall)\b/i.test(name)) out.push(['legalwall', 'middle']);
  return out;
}

const corridorFiles = readdirSync(join(root, 'src/data/network/corridors')).filter(f => f.endsWith('.json'));
const byRegion = new Map();
for (const f of corridorFiles) {
  const c = JSON.parse(readFileSync(join(root, 'src/data/network/corridors', f), 'utf8'));
  const track = c.paths[c.ref]?.track; if (!track?.length) continue;
  const list = byRegion.get(c.region) ?? []; list.push({ id: c.id, track }); byRegion.set(c.region, list);
}
mkdirSync(join(root, 'src/data/packs/spots'), { recursive: true });
const only = process.argv.includes('--region') ? process.argv[process.argv.indexOf('--region') + 1] : null;
for (const [region, corridors] of byRegion) {
  if (only && region !== only) continue;
  const boxes = [];
  // a long corridor (over LONG) only near its stations: a place's tags are what's round it, and hundreds of kilometres of
  // open line would be thousands of boxes for nothing a station's posters would name
  const placesHere = Object.values(NET.places).filter(p => p.region === region);
  const nearPlace = b => { const lat = (b[1] + b[3]) / 2, lon = (b[0] + b[2]) / 2, kLon = kLat * Math.cos(lat * Math.PI / 180); return placesHere.some(p => Math.hypot((p.lat - lat) * kLat, (p.lon - lon) * kLon) < NEAR); };
  for (const c of corridors) {
    const long = lengthOf(c.track) > LONG;
    for (const off of BAND) boxes.push(...boxesAlong(offset(thin(c.track, 200), off), BOX, EVERY).filter(b => !long || nearPlace(b)));
  }
  for (const [, p] of Object.entries(NET.places).filter(([, p]) => p.region === region)) for (const dx of [-700, 0, 700]) for (const dz of [-700, 0, 700]) {
    const kLon = kLat * Math.cos(p.lat * Math.PI / 180); boxes.push(...boxesAlong([[p.lat + dz / kLat, p.lon + dx / kLon]], BOX, EVERY).slice(0, 1));
  }
  const nodes = new Map(), ways = [], seenWay = new Set(), seenNode = new Set();
  let n = 0;
  for (const b of boxes) {
    let els; try { els = await fetchBox(b, 'osm-spots'); } catch (e) { console.warn(`box ${b.join(',')}: ${e.message}`); continue; }
    for (const e of els) {
      if (e.type === 'node') { nodes.set(e.id, e); if (e.tags && !seenNode.has(e.id)) { seenNode.add(e.id); } }
      else if (e.type === 'way' && e.tags && !seenWay.has(e.id)) { seenWay.add(e.id); ways.push(e); }
    }
    if (++n % 20 === 0) console.log(`${region}: ${n}/${boxes.length} boxes`);
  }
  const spots = [], key = new Set();
  const add = (tag, name, lat, lon, osm) => {
    const k = `${tag}:${lat.toFixed(4)}:${lon.toFixed(4)}`; if (key.has(k)) return; key.add(k);
    const s = { tag, lat: +lat.toFixed(6), lon: +lon.toFixed(6) }; if (name) s.name = name; s.osm = osm; spots.push(s);
  };
  for (const id of seenNode) { const e = nodes.get(id); for (const [tag] of classify(e.tags)) add(tag, e.tags.name, e.lat, e.lon, `node/${e.id}`); }
  for (const w of ways) {
    const cls = classify(w.tags); if (!cls.length) continue;
    const pts = w.nodes.map(id => nodes.get(id)).filter(Boolean).map(nd => [nd.lat, nd.lon]); if (!pts.length) continue;
    for (const [tag, how] of cls) {
      if (how === 'line') for (const p of thin(pts, 80)) add(tag, w.tags.name, p[0], p[1], `way/${w.id}`);
      else { const lat = pts.reduce((a, p) => a + p[0], 0) / pts.length, lon = pts.reduce((a, p) => a + p[1], 0) / pts.length; add(tag, w.tags.name, lat, lon, `way/${w.id}`); }
    }
  }
  spots.sort((a, b) => a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : a.lat - b.lat || a.lon - b.lon);
  const counts = {}; for (const s of spots) counts[s.tag] = (counts[s.tag] ?? 0) + 1;
  const out = {
    note: `What's near the lines of the ${region} region, from OpenStreetMap (© OpenStreetMap contributors, ODbL), by tools/osm-to-spots.mjs: the things that give a place its tags (src/sim/packs.ts), ${Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(', ')}. Lines (canals, rivers) as points about every 80 m, areas at their middle.`,
    spots,
  };
  writeFileSync(join(root, 'src/data/packs/spots', `${region}.json`), JSON.stringify(out, null, 0).replace(/\},\{/g, '},\n{') + '\n');
  console.log(`${region}: ${spots.length} spots`, counts);
}
