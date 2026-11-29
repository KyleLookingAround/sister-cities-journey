#!/usr/bin/env node
// The automatic route builder (docs/decisions/ADR-2026-11-29-any-journey-anywhere.md: coverage grows by running tools,
// not modelling). One command takes a line and builds everything the game needs for it, end to end without hands:
//
//    node tools/build-line.mjs --stations "Stockport, Davenport, Woodsmoor, Hazel Grove" [--both] [--write]
//    node tools/build-line.mjs --relation 1234567 [--write]          (an OSM route=train relation: its stops and ways)
//    node tools/build-line.mjs --bbox w,s,e,n [--write]              (the stations in a box, in order along the line)
//    node tools/build-line.mjs data/lines/<id>.json [--write]        (again, from a line's record)
//  options: --id <line id>  --region <id> (default: the region of a station already in the network, else a new one
//           at the first station)  --country GB|FR|DE|CH|AT (default: from Nominatim)  --both (both directions)
//           --tiles bundled|remote  (a record may carry `split`: { at, throughHours, note }, see below)  --no-terrain  --no-world  --upload (the tiles to Supabase Storage)  --fresh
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
import { indexOsm, stationsOf, buildDirection, slug, COUNTRIES, RAILS } from './line/core.mjs';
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
async function nominatim(q, near) {
  const params = new URLSearchParams({ q, format: 'jsonv2', limit: '10', addressdetails: '1' });
  if (near) { const d = 0.6; params.set('viewbox', `${near.lon - d},${near.lat + d},${near.lon + d},${near.lat - d}`); params.set('bounded', '1'); }
  const file = join(rawDir, 'nominatim', slug(params.toString()).slice(0, 180) + '.json');
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  const r = await fetch(`https://nominatim.openstreetmap.org/search?${params}`, { headers: { 'user-agent': UA } });
  if (!r.ok) throw new Error(`Nominatim ${r.status} for ${q}`);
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
const COUNTRY_OF = { gb: 'GB', fr: 'FR', de: 'DE', ch: 'CH', at: 'AT' };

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
    const isStation = h => h.category === 'railway' && ['station', 'halt'].includes(h.type);
    let hits = (await nominatim(`${name} station`, prev)).filter(isStation);
    // a small station Nominatim doesn't find with "station" after it (a halt in the hills): its bare name
    if (!hits.length) {
      const any = await nominatim(name, prev); hits = any.filter(isStation);
      // still none (Nominatim folds a station into its village): the map round the place of that name, its station
      // node by name (or the nearest station to the place)
      const at = !hits.length && (any.find(h => slug(h.name) === slug(name)) ?? any[0]);
      if (at) {
        const els = await fetchBox(boxAt(+at.lat, +at.lon, 2500), 'osm-line');
        const st = els.filter(e => e.type === 'node' && ['station', 'halt'].includes(e.tags?.railway) && e.tags?.name && !e.tags.subway);
        const d = e => Math.hypot(e.lat - +at.lat, (e.lon - +at.lon) * 0.7);
        const n = st.filter(e => slug(e.tags.name) === slug(name))[0] ?? st.sort((a, b) => d(a) - d(b))[0];
        if (n) hits = [{ name: n.tags.name, lat: n.lat, lon: n.lon, osm_type: 'node', osm_id: n.id, address: at.address }];
      }
    }
    const hit = hits.find(h => slug(h.name) === slug(name)) ?? hits[0];
    if (!hit) throw new Error(`Nominatim found no station called ${name}${prev ? ' near the one before' : ''}`);
    countryCode ??= COUNTRY_OF[hit.address?.country_code];
    specs.push({ name: hit.name, at: { lat: +hit.lat, lon: +hit.lon }, osm: hit.osm_type === 'node' ? +hit.osm_id : undefined });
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
  credits: countryCode === 'GB' ? [] : [...(rec.credits ?? []).filter(c => !/Copernicus/.test(c)), 'Terrain: Copernicus DEM GLO-30, © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA; all rights reserved.'],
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
  const adj = new Map(); for (const w of O.ways.values()) if (RAILS.has(w.tags?.railway)) for (let i = 1; i < w.nodes.length; i++) { const x = w.nodes[i - 1], y = w.nodes[i]; (adj.get(x) ?? adj.set(x, []).get(x)).push(y); (adj.get(y) ?? adj.set(y, []).get(y)).push(x); }
  const near = s => [...adj.keys()].filter(id => { const nd = O.nodes.get(id); return nd && Math.hypot((nd.lat - s.at.lat) * kLat, (nd.lon - s.at.lon) * kLon) < 250; });
  const A = near(a), B = new Set(near(b)), seen = new Set(A), q = [...A];
  while (q.length) { const x = q.pop(); if (B.has(x)) return true; for (const y of adj.get(x) ?? []) if (!seen.has(y)) { seen.add(y); q.push(y); } }
  return false;
};
for (let round = 1; round <= 4; round++) {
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
// rec.prefer: an OSM route relation whose ways the track follows where there's a choice (the S-Bahn's own tracks beside the main ones)
const preferEls = rec.prefer ? await fetchRelation(rec.prefer) : null;
const ctx = { O, Track, toXZ, toLatLon, spec: rec, country, countryCode, region: regionId, existing, src: SRC, otherTracks, nameOf, members: relEls ? new Set(relEls.filter(e => e.type === 'way').map(e => e.id)) : preferEls ? new Set(preferEls.filter(e => e.type === 'way').map(e => e.id)) : null };
const dirs = [stations, ...(rec.both ? [[...stations].reverse()] : [])];
const built = dirs.map(st => buildDirection(ctx, st, { matches: t => slug(t.to ?? '') !== slug(st[0].name) }));
for (const b of built) {
  console.log(`${b.corridor.id}: ${(b.L / 1000).toFixed(2)} km, ${b.corridor.paths.main.track.length} points, ${b.wired ? 'electrified' : 'not electrified'} ${b.lineType}; stops ${b.stops.map(s => `${s.place} ${s.at}${s.platform ? ' p' + s.platform : ''}`).join(', ')}`);
  console.log(`  features: ${b.corridor.features.map(f => `${f.kind} ${f.name}`).join('; ').slice(0, 600)}`);
  console.log(`  ${b.corridor.signals.length} signals, ${b.corridor.lines.length} neighbouring lines, ${b.tracks.pieces.length} track pieces`);
  for (const p of b.patterns) console.log(`  pattern ${p.id}: ${p.service.operator} ${p.service.unit} to ${p.service.headsign} at :${p.minutes.join(', :')}; ${p.calls.map(c => `${c.place}${c.platform ? ' p' + c.platform : ''} ${c.arr ?? ''}/${c.dep ?? ''}`).join(', ')}`);
}

// ---- a line that splits where another begins (rec.split: { at, throughHours, note }) ----
// A through train over the whole line is the odd one out: most trains end where the other line takes over (a passenger changes
// there, on a second line built beside), so the through train runs only in `throughHours` and the short service over the branch
// (the side with more stations) is added where OSM's relations gave none. The note carries the uncertainty into the data.
if (rec.split) {
  const sp = rec.split;
  for (const b of built) {
    const n = b.corridor.paths.main.stations.length;
    const T = b.patterns.find(p => p.calls.length === n && p.calls[0].place !== sp.at && p.calls[p.calls.length - 1].place !== sp.at && p.calls.some(c => c.place === sp.at));
    if (!T) continue;
    const idx = T.calls.findIndex(c => c.place === sp.at), headFirst = idx > T.calls.length / 2;
    const short = headFirst ? T.calls.slice(0, idx + 1) : T.calls.slice(idx);
    const hasShort = b.patterns.some(p => p !== T && (headFirst ? p.calls[p.calls.length - 1].place === sp.at : p.calls[0].place === sp.at));
    if (!hasShort) {
      const t0 = short[0].dep ?? short[0].arr ?? 0, calls = short.map((c, i) => { const o = { place: c.place, ...(c.platform ? { platform: c.platform } : {}) }; if (i) o.arr = Math.round(((c.arr ?? c.dep) - t0) * 10) / 10; if (i < short.length - 1) o.dep = i ? Math.round((c.dep - t0) * 10) / 10 : 0; return o; });
      const name = id => nameOf(id);
      const minute = ((T.minutes?.[0] ?? 0) + 21 + (headFirst ? 0 : Math.round(t0))) % 60;
      b.patterns.push({ ...T, id: `${T.id}-short`, service: { ...T.service, headsign: headFirst ? name(sp.at) : T.service.headsign, origin: headFirst ? T.service.origin : name(sp.at), note: `${T.service.note ?? ''} The short service over the branch, made by rule: ${sp.note}` }, calls, minutes: [minute], timesNote: `Made up but realistic, by rule: hourly over the branch to ${name(sp.at)}. ${sp.note}` });
    }
    // a sensible connection at the junction: the short service's arrival lands CONNECT minutes before a departure of the busiest
    // other line's train from there (or, running the other way, it leaves CONNECT minutes after that line's arrival)
    const mineIds = new Set(built.map(x => x.corridor.id)), CONNECT = sp.connect ?? 7;
    const S = b.patterns.find(p => p !== T && (headFirst ? p.calls[p.calls.length - 1].place === sp.at : p.calls[0].place === sp.at));
    const trunks = net.patterns.filter(p => !mineIds.has(p.corridor) && !(ownRec?.owns?.corridors ?? []).includes(p.corridor) && (headFirst ? p.calls[0].place === sp.at : p.calls[p.calls.length - 1].place === sp.at) && p.minutes?.length).sort((a, c) => c.minutes.length - a.minutes.length || (a.id < c.id ? -1 : 1));
    const trunk = trunks[0];
    if (S && trunk) {
      // coming off the trunk, the passenger's first train from the start of the hour (the morning starts on the hour) is the earliest to arrive
      const arrMin = p => p.minutes.map(m => m + Math.round(p.calls[p.calls.length - 1].arr ?? 0)), early = trunks.flatMap(arrMin).reduce((a, c) => Math.min(a, c), 60);
      const D = headFirst ? trunk.minutes[0] : early;
      S.minutes = headFirst ? [(((D - CONNECT - Math.ceil(S.calls[S.calls.length - 1].arr ?? 0)) % 60) + 60) % 60] : [(D + CONNECT) % 60];
      S.timesNote = `${S.timesNote ?? ''} Timed by rule to connect at ${nameOf(sp.at)}: ${headFirst ? `it arrives ${CONNECT} minutes before the ${trunk.service.headsign} train leaves` : `it leaves ${CONNECT} minutes after the ${trunk.service.origin ?? 'trunk'} train arrives`} (${trunk.id}). Not a published timetable.`;
    }
    T.hours = sp.throughHours; T.timesNote = `${T.timesNote ?? ''} A through train only in the hours ${sp.throughHours[0]} to ${sp.throughHours[1]}, by rule. ${sp.note}`;
  }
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
  stations: rec.stations, ...(rec.skipRefs ? { skipRefs: rec.skipRefs } : {}), ...(rec.prefer ? { prefer: rec.prefer } : {}), ...(rec.credits ? { credits: rec.credits } : {}), ...(rec.split ? { split: rec.split } : {}), ...(rec.relation ? { relation: rec.relation } : {}), ...(rec.bbox ? { bbox: rec.bbox } : {}), region: regionId, country: countryCode, both: !!rec.both, tiles: rec.tiles ?? 'remote', fetched: fetchedOn,
  owns: { ...(regionDef ? { region: regionId } : { tileSets: { [regionId]: lineId } }), places: Object.keys(placeFiles), corridors: out.corridors.map(c => c.id), operators: Object.keys(out.operators), units: Object.keys(out.units) },
  ...(rec.tileBase ? { tileBase: rec.tileBase } : {}), ...(rec.sizes ? { sizes: rec.sizes } : {}),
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
