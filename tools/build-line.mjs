#!/usr/bin/env node
// The automatic route builder (docs/decisions/ADR-2026-11-29-any-journey-anywhere.md: coverage grows by running tools,
// not modelling). One command takes a line and builds everything the game needs for it, end to end without hands:
//
//    node tools/build-line.mjs --stations "Stockport, Davenport, Woodsmoor, Hazel Grove" [--both] [--write]
//    node tools/build-line.mjs --relation 1234567 [--write]          (an OSM route=train relation: its stops and ways)
//    node tools/build-line.mjs --bbox w,s,e,n [--write]              (the stations in a box, in order along the line)
//    node tools/build-line.mjs data/lines/<id>.json [--write]        (again, from a line's record)
//  options: --id <line id>  --region <id> (default: the region of a station already in the network, else a new one
//           at the first station)  --country GB|FR|DE (default: from Nominatim)  --both (both directions)
//           --tiles bundled|remote  --no-terrain  --no-world  --upload (the tiles to Supabase Storage)  --fresh
//
// 1. The stations: those already in the network by name, the rest found by name through Nominatim (cached, a second
//    apart; a station near the one before it), or a relation's stops, or a box's stations.
// 2. OpenStreetMap from the main API (tools/osm-fetch.mjs: 600 m boxes every 400 m along the stations, a second apart,
//    cached in the git-ignored data/raw/osm-line/; Overpass isn't reachable from the build sessions).
// 3. Each direction by rule (tools/line/core.mjs): the corridor, its stations and platforms, tracks, signals, features,
//    the new places with walkable areas, and service patterns made up but realistic from the line's type and OSM's
//    route relations.
// 4. Written into the network (tools/line/network.mjs): src/data/network/ and the line's record data/lines/<id>.json
//    (what was asked, and what it owns, so tools/routes-to-network.mjs keeps it).
// 5. The terrain (tools/line/terrain.mjs: England's EA LIDAR where it covers, else Copernicus GLO-30) and the world
//    (tools/osm-to-world.mjs, with the LIDAR in England, by rule elsewhere) as a tile set of the region
//    (src/data/regions/<set>/), and with --upload to Supabase Storage (tools/line/tiles.mjs), the page fetching them
//    from there (src/render/world.ts).
import { register } from 'tsx/esm/api';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fetchBox, boxesAlong, boxAt, merge, root } from './osm-fetch.mjs';
import { indexOsm, stationsOf, buildDirection, slug, COUNTRIES, RUNNABLE } from './line/core.mjs';
import { writeLine } from './line/network.mjs';

register();
const { Track } = await import('../src/sim/route.ts');
const { toXZ, toLatLon } = await import('../src/sim/geo.ts');

const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i < 0 ? d : args[i + 1]; }, has = n => args.includes(n);
const UA = 'window-seat route builder (a passenger journey simulator; polite, cached)';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const netFile = join(root, 'src/data/network/network.json');
const net = JSON.parse(readFileSync(netFile, 'utf8'));

// ---- what was asked: a record, or the command line ----
const recFile = args.find(a => a.endsWith('.json'));
const rec = recFile ? JSON.parse(readFileSync(join(root, recFile.replace(/^\.?\//, '')), 'utf8')) : {
  id: opt('--id'), stations: opt('--stations')?.split(',').map(s => s.trim()).filter(Boolean), relation: opt('--relation') ? +opt('--relation') : undefined,
  bbox: opt('--bbox')?.split(',').map(Number), region: opt('--region'), country: opt('--country'), both: has('--both'), tiles: opt('--tiles', 'remote'),
};
if (!rec.stations && !rec.relation && !rec.bbox) { console.error('usage: node tools/build-line.mjs (--stations "A, B, C" | --relation <id> | --bbox w,s,e,n | data/lines/<id>.json) [--both] [--write] [--upload]'); process.exit(1); }

// ---- Nominatim, politely, cached ----
const rawDir = join(root, 'data/raw'); mkdirSync(join(rawDir, 'nominatim'), { recursive: true });
async function nominatim(q, near, cc) {
  const params = new URLSearchParams({ q, format: 'jsonv2', limit: '10', addressdetails: '1', ...(cc ? { countrycodes: cc.toLowerCase() } : {}) });
  if (near) { const d = 0.6; params.set('viewbox', `${near.lon - d},${near.lat + d},${near.lon + d},${near.lat - d}`); params.set('bounded', '1'); }
  const file = join(rawDir, 'nominatim', slug(params.toString()).slice(0, 180) + '.json');
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  // (a refusal or an odd status under load passes: wait and ask again, a few times)
  let r;
  for (let tries = 1; ; tries++) {
    r = await fetch(`https://nominatim.openstreetmap.org/search?${params}`, { headers: { 'user-agent': UA } }).catch(() => null);
    if (r?.ok || tries >= 6 || (r && r.status >= 400 && r.status < 429)) break;
    console.error(`  Nominatim ${r?.status ?? 'unreachable'}: retrying`); await sleep(5000 * tries);
  }
  if (!r?.ok) throw new Error(`Nominatim ${r?.status} for ${q}`);
  const j = await r.json(); writeFileSync(file, JSON.stringify(j)); await sleep(1100); return j;
}
async function fetchRelation(id) {
  const file = join(rawDir, 'osm-line', `relation-${id}.json`); mkdirSync(join(rawDir, 'osm-line'), { recursive: true });
  if (!existsSync(file)) { const r = await fetch(`https://api.openstreetmap.org/api/0.6/relation/${id}/full.json`, { headers: { 'user-agent': UA } }); if (!r.ok) throw new Error(`OSM ${r.status} for relation ${id}`); writeFileSync(file, await r.text()); await sleep(1000); }
  return JSON.parse(readFileSync(file, 'utf8')).elements;
}
// the line's own record, if it was built before: the places it owns are built again, not taken as already there
const ownRec = (() => { const id = recFile ? JSON.parse(readFileSync(join(root, recFile.replace(/^\.?\//, '')), 'utf8')).id : opt('--id'); const f = id && join(root, 'data/lines', id + '.json'); return f && existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null; })();
const owned = new Set(ownRec?.owns?.places ?? []);
const placeByName = name => Object.entries(net.places).find(([id, p]) => slug(p.name) === slug(name) && p.kind === 'station' && !owned.has(id));
const COUNTRY_OF = { gb: 'GB', fr: 'FR', de: 'DE' };
/** A station's name without "station", "railway station" or "Bahnhof" round it. */
const cleanName = n => (n ?? '').replace(/\s+(railway\s+)?station$/i, '').replace(/^(gare de |bahnhof )/i, '').trim();

// ---- 1. the stations ----
let specs = [], countryCode = rec.country, relEls = null;
if (rec.relation) {
  relEls = await fetchRelation(rec.relation);
  const rel = relEls.find(e => e.type === 'relation' && e.id === rec.relation), nodes = new Map(relEls.filter(e => e.type === 'node').map(e => [e.id, e]));
  for (const m of rel.members) {
    if (!/stop/.test(m.role ?? '') || m.type !== 'node') continue;
    const n = nodes.get(m.ref); if (!n) continue;
    const name = n.tags?.name ?? rel.tags?.name; if (specs.some(s => s.name === name)) continue;
    specs.push({ name, at: { lat: n.lat, lon: n.lon } });
  }
  rec.stations ??= specs.map(s => s.name);
} else if (rec.bbox) {
  const [w, s, e, n] = rec.bbox, els = await fetchBox([w, s, e, n], 'osm-line');
  const st = els.filter(x => x.type === 'node' && ['station', 'halt'].includes(x.tags?.railway) && x.tags?.name && !x.tags.subway && x.tags.station !== 'subway' && x.tags.station !== 'light_rail');
  // in order along the box's longer side
  const wide = (e - w) * Math.cos((s + n) / 2 * Math.PI / 180) > n - s;
  st.sort((a, b) => wide ? a.lon - b.lon : b.lat - a.lat);
  specs = st.map(x => ({ name: x.tags.name, at: { lat: x.lat, lon: x.lon }, osm: x.id }));
  rec.stations ??= specs.map(s => s.name);
} else {
  let prev = null;
  for (const name of rec.stations) {
    const have = placeByName(name);
    if (have) { const [id, p] = have; specs.push({ id, name: p.name, at: { lat: p.lat, lon: p.lon }, existing: true }); prev = { lat: p.lat, lon: p.lon }; continue; }
    // a station node first, else a public transport station, else the station's building (OSM sometimes has only that
    // in Nominatim's index); the station node itself is found again in the OSM fetched (stationsOf)
    // failing those, anything Nominatim finds by the name (a tram stop, the station's bus stops, a cafe on the
    // concourse) as a hint of where it is: the station node itself is found by name in the OSM fetched round it
    const rank = h => h.category === 'railway' && ['station', 'halt'].includes(h.type) ? 0 : h.category === 'public_transport' && h.type === 'station' ? 1 : h.category === 'building' && h.type === 'train_station' ? 2
      : slug(h.name ?? '').includes(slug(name)) || slug(h.display_name ?? '').includes(slug(name)) ? 5 : 9;
    // "<name> railway station" is Nominatim's phrase for railway=station; "<name> station" finds shops and bus stops as often
    let hits = (await nominatim(`${name} railway station`, prev, rec.country)).filter(h => rank(h) < 9).sort((a, b) => rank(a) - rank(b));
    if (!hits.length) hits = (await nominatim(`${name} station`, prev, rec.country)).filter(h => rank(h) < 9).sort((a, b) => rank(a) - rank(b));
    const hit = hits.find(h => slug(cleanName(h.name)) === slug(name)) ?? hits[0];
    if (!hit) throw new Error(`Nominatim found no station called ${name}${prev ? ' near the one before' : ''}`);
    countryCode ??= COUNTRY_OF[hit.address?.country_code];
    specs.push({ name: rank(hit) < 5 ? cleanName(hit.name) || name : name, at: { lat: +hit.lat, lon: +hit.lon }, osm: hit.osm_type === 'node' ? +hit.osm_id : undefined });
    prev = { lat: +hit.lat, lon: +hit.lon };
  }
}
// existing places by name for relation and box lines too
for (const s of specs) if (!s.id) { const have = placeByName(s.name); if (have && Math.hypot((have[1].lat - s.at.lat) * 111, (have[1].lon - s.at.lon) * 70) < 1) { s.id = have[0]; s.existing = true; s.name = have[1].name; } }
for (const s of specs) s.id ??= slug(s.name);
if (!countryCode) {
  const first = specs[0], h = await nominatim(`${first.name}`, first.at);
  countryCode = COUNTRY_OF[h.find(x => x.address?.country_code)?.address?.country_code] ?? (net.places[first.id] ? (net.places[first.id].lang === 'de-DE' ? 'DE' : 'GB') : 'GB');
}
const country = COUNTRIES[countryCode]; if (!country) throw new Error(`no rules yet for the country ${countryCode} (tools/line/core.mjs, COUNTRIES)`);
const lineId = rec.id ?? `${specs[0].id}-${specs[specs.length - 1].id}`;
console.log(`line ${lineId} (${countryCode}): ${specs.map(s => `${s.name}${s.existing ? ' (in the network)' : ''}`).join(', ')}`);

// ---- the region: an existing station's, else the one asked for, else a new one at the first station ----
const existingRegion = specs.map(s => net.places[s.id]?.region).find(Boolean);
const regionId = rec.region ?? existingRegion ?? slug(specs[0].name.split(/[ -]/)[0] ?? specs[0].name);
const today = rec.date ?? new Date().toISOString().slice(0, 10);
// the line's own region (made by it before, or new now) is written again; another's gets the line as a tile set
const ownsRegion = !net.regions[regionId] || ownRec?.owns?.region === regionId;
let regionDef = !ownsRegion ? null : {
  name: specs[0].name.replace(/\s+(station|gare|hbf|hauptbahnhof)$/i, ''), origin: { lat: +specs[0].at.lat.toFixed(6), lon: +specs[0].at.lon.toFixed(6) },
  tiles: lineId, date: '2026-11-28', start: '10:00', fare: { currency: country.currency, ...country.fare },
  credits: countryCode === 'GB' ? [] : ['Terrain: Copernicus DEM GLO-30, © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA; all rights reserved.'],
  note: `Built by tools/build-line.mjs for ${lineId}: its origin is the first station's node, its tiles the line's set (src/data/regions/${lineId}/). The morning: the passenger at the first station at 10:00.`,
  fareNote: 'The fare printed on the ticket, as texture: base plus so much a kilometre of the way, illustrative, by country (tools/line/core.mjs).',
};
const origin = (regionDef ?? net.regions[regionId]).origin;

// ---- 2. OpenStreetMap along the stations ----
const guide = specs.map(s => [s.at.lat, s.at.lon]);
const lists = [];
const boxes = [...boxesAlong(guide, 700, 450), ...specs.map(s => boxAt(s.at.lat, s.at.lon, 900))];
let nb = 0; for (const b of boxes) { lists.push(await fetchBox(b, 'osm-line')); if (++nb % 10 === 0) process.stdout.write(`${nb}/${boxes.length} `); }
if (relEls) lists.push(relEls);
let els = merge(lists), O = indexOsm(els, origin, toXZ);
// where two stations aren't joined by the rails fetched (the line curves away from the straight line between them),
// fetch on either side of it, further each round
const kLat = 111320, kLon = kLat * Math.cos(origin.lat * Math.PI / 180);
const joined = (a, b) => {
  const adj = new Map(); for (const w of O.ways.values()) if (RUNNABLE(w.tags)) for (let i = 1; i < w.nodes.length; i++) { const x = w.nodes[i - 1], y = w.nodes[i]; (adj.get(x) ?? adj.set(x, []).get(x)).push(y); (adj.get(y) ?? adj.set(y, []).get(y)).push(x); }
  const near = s => [...adj.keys()].filter(id => { const nd = O.nodes.get(id); return nd && Math.hypot((nd.lat - s.at.lat) * kLat, (nd.lon - s.at.lon) * kLon) < 250; });
  const A = near(a), B = new Set(near(b)), seen = new Set(A), q = [...A];
  while (q.length) { const x = q.pop(); if (B.has(x)) return true; for (const y of adj.get(x) ?? []) if (!seen.has(y)) { seen.add(y); q.push(y); } }
  return false;
};
for (let round = 1; round <= 6; round++) {
  const gaps = specs.slice(1).map((b, k) => [specs[k], b]).filter(([a, b]) => !joined(a, b));
  if (!gaps.length) break;
  for (const [a, b] of gaps) {
    const dx = (b.at.lon - a.at.lon) * kLon, dz = (b.at.lat - a.at.lat) * kLat, L = Math.hypot(dx, dz) || 1, off = 550 * round;
    for (const sgn of [-1, 1]) {
      const nx = -dz / L * off * sgn, nz = dx / L * off * sgn, g = [[a.at.lat + nz / kLat, a.at.lon + nx / kLon], [b.at.lat + nz / kLat, b.at.lon + nx / kLon]];
      for (const bx of boxesAlong(g, 700, 450)) lists.push(await fetchBox(bx, 'osm-line'));
    }
    console.log(`\n${a.name} and ${b.name} aren't joined by the rails fetched: fetching ${550 * round} m either side`);
  }
  els = merge(lists); O = indexOsm(els, origin, toXZ);
}
console.log(`\nOSM: ${els.length} elements`);
const fetchedOn = rec.fetched ?? today;
const SRC = `OpenStreetMap contributors (ODbL), main API, ${fetchedOn}, tools/build-line.mjs`;

// ---- 3. each direction ----
const existing = {};
for (const s of specs) if (s.existing) existing[s.id] = JSON.parse(readFileSync(join(root, 'src/data/network/places', s.id + '.json'), 'utf8'));
// what the region's other corridors already draw (their OSM tracks), so a station both serve isn't drawn twice
const otherTracks = new Set(), mine = new Set([...(ownRec?.owns?.corridors ?? []), `${specs[0].id}-${specs[specs.length - 1].id}`, `${specs[specs.length - 1].id}-${specs[0].id}`]);
for (const [cid, c] of Object.entries(net.corridors)) {
  if (c.region !== regionId) continue; const f = join(root, 'src/data/network/tracks', cid + '.json');
  if (existsSync(f) && !mine.has(cid)) for (const p of JSON.parse(readFileSync(f, 'utf8')).pieces) for (const q of p.points) otherTracks.add(q.join(','));
}
const stations = stationsOf(O, specs);
const nameOf = id => specs.find(s => s.id === id)?.name ?? net.places[id]?.name ?? id;
const placeName = n => Object.values(net.places).find(p => p.kind === 'station' && slug(p.name) === slug(n))?.name ?? specs.find(s => slug(s.name) === slug(n))?.name;
const ctx = { placeName, O, Track, toXZ, toLatLon, spec: rec, country, countryCode, region: regionId, existing, src: SRC, otherTracks, nameOf, members: relEls ? new Set(relEls.filter(e => e.type === 'way').map(e => e.id)) : null };
const dirs = [stations, ...(rec.both ? [[...stations].reverse()] : [])];
// the new stations' files are made once, by the first direction (platforms OSM doesn't number are numbered across the
// line, which would come out the other way round from the other side), and the second stops at their faces
const built = [];
ctx.madeHere = new Set();
for (const st of dirs) { const b = buildDirection(ctx, st, { matches: t => slug(t.to ?? '') !== slug(st[0].name) }); built.push(b); Object.assign(ctx.existing, b.files); for (const id of Object.keys(b.files)) ctx.madeHere.add(id); }
for (const b of built) {
  console.log(`${b.corridor.id}: ${(b.L / 1000).toFixed(2)} km, ${b.corridor.paths.main.track.length} points, ${b.wired ? 'electrified' : 'not electrified'} ${b.lineType}; stops ${b.stops.map(s => `${s.place} ${s.at}${s.platform ? ' p' + s.platform : ''}`).join(', ')}`);
  console.log(`  features: ${b.corridor.features.map(f => `${f.kind} ${f.name}`).join('; ').slice(0, 600)}`);
  console.log(`  ${b.corridor.signals.length} signals, ${b.corridor.lines.length} neighbouring lines, ${b.tracks.pieces.length} track pieces`);
  for (const p of b.patterns) console.log(`  pattern ${p.id}: ${p.service.operator} ${p.service.unit} to ${p.service.headsign} at :${p.minutes.join(', :')}; ${p.calls.map(c => `${c.place}${c.platform ? ' p' + c.platform : ''} ${c.arr ?? ''}/${c.dep ?? ''}`).join(', ')}`);
}

// ---- 4. into the network ----
const placeFiles = Object.assign({}, ...built.map(b => b.files));
const placeIndex = Object.fromEntries(Object.values(placeFiles).map(p => [p.id, { name: p.name, lat: p.lat, lon: p.lon, lang: p.lang, region: regionId, kind: 'station' }]));
const out = {
  id: lineId, region: { id: regionId, def: regionDef, tileSet: regionDef ? null : lineId },
  placeIndex, placeFiles, corridors: built.map(b => b.corridor), tracks: built.map(b => b.tracks), patterns: built.flatMap(b => b.patterns),
  operators: Object.assign({}, ...built.map(b => b.operators)), units: Object.assign({}, ...built.map(b => b.units)),
};
const record = {
  id: lineId, note: 'The route builder\'s record of a line (tools/build-line.mjs): what was asked, so it can be built again the same, and what it owns in the network, so tools/routes-to-network.mjs keeps it.',
  stations: rec.stations, ...(rec.relation ? { relation: rec.relation } : {}), ...(rec.bbox ? { bbox: rec.bbox } : {}), region: regionId, country: countryCode, both: !!rec.both, tiles: rec.tiles ?? 'remote', fetched: fetchedOn,
  owns: { ...(regionDef ? { region: regionId } : { tileSets: { [regionId]: lineId } }), places: Object.keys(placeFiles), corridors: out.corridors.map(c => c.id), operators: Object.keys(out.operators), units: Object.keys(out.units) },
  // (the tiles' sizes and where they're hosted carry over from the line's record when this run doesn't make them again)
  ...(() => { const was = existsSync(join(root, 'data/lines', lineId + '.json')) ? JSON.parse(readFileSync(join(root, 'data/lines', lineId + '.json'), 'utf8')) : {}; const tb = rec.tileBase ?? was.tileBase, sz = rec.sizes ?? was.sizes; return { ...(tb ? { tileBase: tb } : {}), ...(sz ? { sizes: sz } : {}) }; })(),
  // the OSM route relations over the line and their stops, for the trains that run on beyond it (tools/line/through.mjs)
  relations: Object.values(Object.fromEntries(built.flatMap(b => b.relations).map(r => [r.id, r]))).sort((a, b) => a.id - b.id),
};
if (!has('--write')) { console.log('(not written: add --write)'); process.exit(0); }
writeLine(root, out);
mkdirSync(join(root, 'data/lines'), { recursive: true });
const recPath = join(root, 'data/lines', lineId + '.json');
writeFileSync(recPath, JSON.stringify(record, null, 1) + '\n');
console.log(`wrote the network (${out.corridors.length} corridors, ${Object.keys(placeFiles).length} new places, ${out.patterns.length} patterns) and ${recPath}`);

// ---- 5. the tiles ----
const run = (tool, a) => execFileSync(process.execPath, [join(root, 'tools', tool), ...a], { stdio: 'inherit' });
const setArgs = ['--line', lineId, '--region', regionId, ...(has('--fresh') ? ['--fresh'] : [])];
if (!has('--no-terrain')) run('line/terrain.mjs', setArgs);
if (!has('--no-world')) run('line/world.mjs', setArgs);
if (has('--upload')) run('line/tiles.mjs', ['upload', lineId]);
else if (!has('--no-world') || !has('--no-terrain')) run('line/tiles.mjs', ['manifest', lineId]);
