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
import { rawGet, rawKeep, rawPull } from './rawstore.mjs';
import { register } from 'tsx/esm/api';
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fetchBox, boxesAlong, boxAt, merge, root } from './osm-fetch.mjs';
import { indexOsm, stationsOf, buildDirection, slug, COUNTRIES, RAILS, RUNNABLE, farApartWith } from './line/core.mjs';
import { writeLine, setsShown } from './line/network.mjs';
import { buildTransit, modeOf, highwaysOf } from './line/transit.mjs';

register();
const { Track } = await import('../src/sim/route.ts');
const { toXZ, toLatLon } = await import('../src/sim/geo.ts');
const { Condensed } = await import('../src/sim/condense.ts');
const { idsOf } = await import('../src/sim/skeleton.ts');
/** The skeleton's index with every place's id filled in (an index of version 2 leaves most to be made from the name, as
 *  the page makes them: src/sim/skeleton.ts, idsOf). */
const withIds = idx => {
  // version 3: every station in brief ([id, name, region's place in regionIds, lat, lon to 0.01 degrees, other names]),
  // the exact positions and codes in places/<country>.json ([its place in stations, lat, lon, code, settlement]): made
  // into the places' shape the tools read, [id, name, lat, lon, region, code, other names]
  if (idx?.stations && !idx.places) {
    const exact = new Map(), dir = join(root, 'src/data/network/skeleton/places');
    if (existsSync(dir)) for (const f of readdirSync(dir).filter(f => f.endsWith('.json'))) for (const q of JSON.parse(readFileSync(join(dir, f), 'utf8')).places ?? []) exact.set(q[0], q);
    idx.places = idx.stations.map((st, k) => { const q = exact.get(k); return [st[0], st[1], q?.[1] ?? st[3], q?.[2] ?? st[4], idx.regionIds?.[st[2]] ?? '', q?.[3] ?? '', st[5] ?? [], q?.[4]]; });
  }
  if (idx?.places) { const ids = idsOf(idx); idx.places.forEach((p, k) => { p[0] = ids[k]; }); }
  return idx;
};

const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i < 0 ? d : args[i + 1]; }, has = n => args.includes(n);
const UA = 'window-seat route builder (a passenger journey simulator; polite, cached)';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const netFile = join(root, 'src/data/network/network.json');
const net = JSON.parse(readFileSync(netFile, 'utf8'));

// ---- what was asked: a record, or the command line ----
const recFile = args.find(a => a.endsWith('.json'));
const rec = recFile ? JSON.parse(readFileSync(join(root, recFile.replace(/^\.?\//, '')), 'utf8')) : {
  id: opt('--id'), from: opt('--from'), to: opt('--to'), mode: opt('--mode'), ...(opt('--corridor') ? { corridorWidth: +opt('--corridor') } : {}), stations: opt('--stations')?.split(',').map(s => s.trim()).filter(Boolean), relation: opt('--relation') ? +opt('--relation') : undefined,
  bbox: opt('--bbox')?.split(',').map(Number), region: opt('--region'), ...(opt('--region-name') ? { regionName: opt('--region-name') } : {}), country: opt('--country'), both: has('--both'), tiles: opt('--tiles', 'remote'),
  ...(opt('--back') ? { back: +opt('--back') } : {}), ...(opt('--origin') ? { origin: (([lat, lon]) => ({ lat, lon }))(opt('--origin').split(',').map(Number)) } : {}),
};
if (!rec.stations && !rec.relation && !rec.bbox) { console.error('usage: node tools/build-line.mjs (--stations "A, B, C" | --relation <id> | --bbox w,s,e,n | data/lines/<id>.json) [--both] [--write] [--upload]'); process.exit(1); }

// ---- the skeleton's stations, by name ----
const skFile = join(root, 'src/data/network/skeleton/index.json');
const SKELETON = existsSync(skFile) ? withIds(JSON.parse(readFileSync(skFile, 'utf8'))) : null;
// (the line's own country first, and never a namesake in another country when there's no station before it or it's half
// a world from that one: the skeleton may hold only the other Tamworth, or Rugby, North Dakota)
function skeletonByName(name, near, cc) {
  if (!SKELETON) return null;
  const s = slug(name), hits = SKELETON.places.filter(p => slug(p[1]) === s || slug(p[1].replace(/\s*\(.*\)$/, '')) === s || (p[6] ?? []).some(a => slug(a) === s));
  const d = p => near ? Math.hypot(p[2] - near.lat, (p[3] - near.lon) * 0.6) : 0;
  const away = p => cc && SKELETON.regions[p[4]]?.country !== cc ? 1 : 0;
  const best = hits.sort((a, b) => away(a) - away(b) || d(a) - d(b))[0];
  return best && !(away(best) && (!near || d(best) > 5)) ? best : null;
}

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
  await rawPull(`osm-line/relation-${id}.json`);   // (the shared raw store's copy, if it has one: tools/rawstore.mjs)
  if (!existsSync(file)) { const r = await fetch(`https://api.openstreetmap.org/api/0.6/relation/${id}/full.json`, { headers: { 'user-agent': UA } }); if (!r.ok) throw new Error(`OSM ${r.status} for relation ${id}`); writeFileSync(file, await r.text()); await rawKeep(`osm-line/relation-${id}.json`); await sleep(1000); }
  return JSON.parse(readFileSync(file, 'utf8')).elements;
}
/** A route relation's stop nodes, as [lat, lon] in its order: its members, then those nodes' positions (cached). */
async function relationStops(id) {
  const rel = `osm-line/relation-${id}-stops.json`, file = join(rawDir, rel);
  const got = await rawGet(rel, async () => {
    const get = async u => { for (let tries = 1; ; tries++) { const r = await fetch(u, { headers: { 'user-agent': UA } }).catch(() => null); if (r?.ok) return r.json(); if (tries >= 4 || (r && r.status >= 400 && r.status < 429)) return null; await sleep(3000 * tries); } };
    const j = await get(`https://api.openstreetmap.org/api/0.6/relation/${id}.json`); await sleep(1000);
    const ids = (j?.elements?.[0]?.members ?? []).filter(m => m.type === 'node' && /stop/.test(m.role ?? '')).map(m => m.ref);
    if (!ids.length) return JSON.stringify([]);
    const n = await get(`https://api.openstreetmap.org/api/0.6/nodes.json?nodes=${ids.slice(0, 200).join(',')}`); await sleep(1000);
    const at = new Map((n?.elements ?? []).map(e => [e.id, [e.lat, e.lon]]));
    return JSON.stringify(ids.map(i => at.get(i)).filter(Boolean));
  });
  return got ? JSON.parse(got.toString('utf8')) : [];
}
/** A line set's bytes a km against the budget agreed on 7 December 2026 (docs/streams/cities.md: 120 KB a km, 250 for a
 *  line under 20 km; a rebuild under its old size): its tiles in data/tiles/<line>/ over its longest corridor. Over it,
 *  nothing is uploaded unless --over-budget. */
function withinBudget(lineId, corridors, was) {
  const walk = d => existsSync(d) ? readdirSync(d, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? walk(join(d, e.name)) : statSync(join(d, e.name)).size), 0) : 0;
  const bytes = walk(join(root, 'data/tiles', lineId)), km = Math.max(...corridors.map(c => c.paths.main.stations.at(-1)?.at ?? 0)) / 1000;
  const cap = km < 20 ? 250 : 120, per = km ? bytes / 1024 / km : 0, old = was?.sizes?.bytes;
  const over = per > cap || (old && bytes > old);
  console.log(`the set: ${(bytes / 1048576).toFixed(1)} MB over ${km.toFixed(1)} km, ${per.toFixed(0)} KB a km against ${cap}${old ? `, ${(old / 1048576).toFixed(1)} MB before` : ''}${over ? ': over the budget' : ''}`);
  return !over || has('--over-budget');
}
// the line's own record, if it was built before: the places it owns are built again, not taken as already there
const ownRec = (() => { const id = recFile ? JSON.parse(readFileSync(join(root, recFile.replace(/^\.?\//, '')), 'utf8')).id : opt('--id'); const f = id && join(root, 'data/lines', id + '.json'); return f && existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null; })();
const owned = new Set(ownRec?.owns?.places ?? []);
const placeByName = name => Object.entries(net.places).find(([id, p]) => slug(p.name) === slug(name) && p.kind === 'station' && !owned.has(id));
const COUNTRY_OF = { gb: 'GB', fr: 'FR', de: 'DE', be: 'BE', ch: 'CH', at: 'AT' };
const LANG_COUNTRY = { 'en-GB': 'GB', 'fr-FR': 'FR', 'de-DE': 'DE', 'fr-BE': 'BE', 'nl-BE': 'BE', 'de-CH': 'CH', 'de-AT': 'AT' };
/** A station's name without "station", "railway station" or "Bahnhof" round it. */
const cleanName = n => (n ?? '').replace(/\s+(railway\s+)?station$/i, '').replace(/^(gare de |bahnhof )/i, '').trim();

// ---- a route relation's own track: its ways in order, joined end to end, with chainage and its tunnels ----
function relationTrack(els, id) {
  const rel = els.find(e => e.type === 'relation' && e.id === id), nodes = new Map(), ways = new Map();
  for (const e of els) { if (e.type === 'node') nodes.set(e.id, e); else if (e.type === 'way') ways.set(e.id, e); }
  const list = rel.members.filter(m => m.type === 'way' && !/platform/.test(m.role ?? '') && ways.get(m.ref)?.tags?.railway).map(m => ways.get(m.ref));
  const pts = [], ss = [], dark = [], kLatR = 111320;
  const step = (a, b) => Math.hypot((b.lat - a.lat) * kLatR, (b.lon - a.lon) * kLatR * Math.cos(a.lat * Math.PI / 180));
  for (const w of list) {
    let ids = w.nodes.filter(n => nodes.has(n)); if (ids.length < 2) continue;
    const end = pts[pts.length - 1];
    if (end) { const a = nodes.get(ids[0]), b = nodes.get(ids[ids.length - 1]); if (step(end, b) < step(end, a)) ids = [...ids].reverse(); }
    const s0 = ss.length ? ss[ss.length - 1] : 0;
    for (const n of ids) { const p = nodes.get(n), q = pts[pts.length - 1]; if (q && q.id === n) continue; ss.push(q ? ss[ss.length - 1] + step(q, p) : 0); pts.push({ id: n, lat: p.lat, lon: p.lon }); }
    if (w.tags.tunnel && w.tags.tunnel !== 'no') dark.push({ kind: 'tunnel', from: s0, to: ss[ss.length - 1] });
  }
  const length = ss[ss.length - 1] ?? 0;
  const at = s => { let i = 1; while (i < ss.length - 1 && ss[i] < s) i++; const t = (s - ss[i - 1]) / ((ss[i] - ss[i - 1]) || 1); return [pts[i - 1].lat + (pts[i].lat - pts[i - 1].lat) * t, pts[i - 1].lon + (pts[i].lon - pts[i - 1].lon) * t]; };
  const sOf = (lat, lon) => { let best = Infinity, bs = 0; for (let i = 0; i < pts.length; i++) { const d = step(pts[i], { lat, lon }); if (d < best) { best = d; bs = ss[i]; } } return bs; };
  return { pts, ss, length, dark, at, sOf };
}
/** The stretches of a relation's track a train is seen on: all of it less what its seams leave out (its stops as the
 *  calls, src/sim/condense.ts), each a guide to fetch along, a little into the dark either side. */
function keptAlong(rt, specs) {
  const calls = [specs[0], specs[specs.length - 1]].map(sp => rt.sOf(sp.at.lat, sp.at.lon)).sort((a, b) => a - b);
  const seams = new Condensed(rt.dark, calls, [], rt.length).seams, INTO = 600, out = [];
  let a = 0;
  for (const m of [...seams, { from: rt.length + INTO, to: Infinity }]) {
    const b = Math.min(rt.length, m.from + INTO);
    if (b > a) { const g = []; for (let s = a; s < b; s += 200) g.push(rt.at(s)); g.push(rt.at(b)); g.km = (b - a) / 1000; out.push(g); }
    a = Math.max(0, m.to - INTO);
  }
  return out;
}

// ---- 1. the stations ----
let specs = [], countryCode = rec.country, relEls = null;
if (rec.relation) relEls = await fetchRelation(rec.relation);
if (rec.relation && !rec.stations) {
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
    if (have) { const [id, p] = have; specs.push({ id, name: p.name, at: { lat: p.lat, lon: p.lon }, existing: true, country: p.country ?? LANG_COUNTRY[p.lang] }); prev = { lat: p.lat, lon: p.lon }; continue; }
    // the skeleton's station of that name (src/data/network/skeleton/index.json: every station of its countries, from
    // OSM), the nearest to the one before (an Adlington in Cheshire, not Lancashire's): its id, so built and skeleton are
    // one station from the start
    const sk = skeletonByName(name, prev, rec.country);
    // (the index leaves out an id that is the name's own: src/sim/skeleton.ts, idsOf)
    if (sk) { specs.push({ id: sk[0] || slug(sk[1]), name: sk[1], at: { lat: sk[2], lon: sk[3] }, country: SKELETON.regions[sk[4]]?.country }); prev = { lat: sk[2], lon: sk[3] }; continue; }
    // a station node first, else a public transport station, else the station's building (OSM sometimes has only that
    // in Nominatim's index); the station node itself is found again in the OSM fetched (stationsOf)
    // failing those, anything Nominatim finds by the name (a tram stop, the station's bus stops, a cafe on the
    // concourse) as a hint of where it is: the station node itself is found by name in the OSM fetched round it
    const rank = h => h.category === 'railway' && ['station', 'halt'].includes(h.type) ? 0 : h.category === 'public_transport' && h.type === 'station' ? 1 : h.category === 'building' && h.type === 'train_station' ? 2
      : slug(h.name ?? '').includes(slug(name)) || slug(h.display_name ?? '').includes(slug(name)) ? 5 : 9;
    const isStation = h => rank(h) === 0;
    // "<name> railway station" is Nominatim's phrase for railway=station; "<name> station" finds shops and bus stops as often
    let hits = (await nominatim(`${name} railway station`, prev, rec.country)).filter(h => rank(h) < 9).sort((a, b) => rank(a) - rank(b));
    if (!hits.length) hits = (await nominatim(`${name} station`, prev, rec.country)).filter(h => rank(h) < 9).sort((a, b) => rank(a) - rank(b));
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
        if (n) hits = [{ category: 'railway', type: 'station', name: n.tags.name, lat: n.lat, lon: n.lon, osm_type: 'node', osm_id: n.id, address: at.address }];
      }
    }
    // a long line's next station can be far off: anywhere, with and without "station"
    for (const q of [`${name} station`, name]) if (!hits.length) hits = (await nominatim(q)).filter(isStation);
    // (the nearest to the one before among the best: a name can be several towns' within the search's box)
    const far = h => prev ? Math.hypot(+h.lat - prev.lat, (+h.lon - prev.lon) * 0.6) : 0, byNear = (a, b) => far(a) - far(b);
    const hit = hits.filter(h => slug(cleanName(h.name)) === slug(name)).sort(byNear)[0] ?? hits.filter(h => rank(h) === rank(hits[0])).sort(byNear)[0];
    if (!hit) throw new Error(`Nominatim found no station called ${name}${prev ? ' near the one before' : ''}`);
    countryCode ??= COUNTRY_OF[hit.address?.country_code];
    specs.push({ name: rank(hit) < 5 ? cleanName(hit.name) || name : name, at: { lat: +hit.lat, lon: +hit.lon }, osm: hit.osm_type === 'node' ? +hit.osm_id : undefined, country: COUNTRY_OF[hit.address?.country_code] });
    prev = { lat: +hit.lat, lon: +hit.lon };
  }
}
// existing places by name for relation and box lines too
for (const s of specs) if (!s.id) { const have = placeByName(s.name); if (have && Math.hypot((have[1].lat - s.at.lat) * 111, (have[1].lon - s.at.lon) * 70) < 1) { s.id = have[0]; s.existing = true; s.name = have[1].name; } }
for (const s of specs) s.id ??= slug(s.name);
countryCode ??= specs.find(x => !x.existing && x.country)?.country;
if (!countryCode) {
  const first = specs[0], h = await nominatim(`${first.name}`, first.at);
  countryCode = COUNTRY_OF[h.find(x => x.address?.country_code)?.address?.country_code] ?? (LANG_COUNTRY[net.places[first.id]?.lang] ?? 'GB');
}
const country = COUNTRIES[countryCode]; if (!country) throw new Error(`no rules yet for the country ${countryCode} (tools/line/core.mjs, COUNTRIES)`);
// each station's own country (a line can cross a border): Nominatim's, else the line's
for (const s of specs) { s.country ??= countryCode; if (!COUNTRIES[s.country]) throw new Error(`no rules yet for the country ${s.country} (tools/line/core.mjs, COUNTRIES)`); }
const crosses = new Set(specs.map(s => s.country)).size > 1;
const lineId = rec.id ?? `${specs[0].id}-${specs[specs.length - 1].id}`;
console.log(`line ${lineId} (${countryCode}): ${specs.map(s => `${s.name}${s.existing ? ' (in the network)' : ''}`).join(', ')}`);

const COPERNICUS_CREDIT = 'Terrain: Copernicus DEM GLO-30, © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA; all rights reserved.';
const EA_CREDIT = 'Contains Environment Agency information © Environment Agency and/or database right (Open Government Licence).';
const NAPTAN_CREDIT = 'Bus stops from NaPTAN, Department for Transport (Open Government Licence).';
/** England, less Wales (as tools/line/terrain.mjs draws it): where the EA's LIDAR is the terrain. */
const ENGLAND = ({ lat, lon }) => lat > 49.9 && lat < 55.8 && lon > -5.8 && lon < 1.8 && !(lat > 51.35 && lon < -2.65 && lat < 53.45 && lon < -3.0);
// ---- the region: an existing station's, else the one asked for, else a new one at the first station ----
const existingRegion = specs.map(s => net.places[s.id]?.region).find(Boolean);
const regionId = rec.region ?? existingRegion ?? slug(specs[0].name.split(/[ -]/)[0] ?? specs[0].name);
const today = rec.date ?? new Date().toISOString().slice(0, 10);
// the line's own region (made by it before, or new now) is written again; another's gets the line as a tile set
const ownsRegion = !net.regions[regionId] || ownRec?.owns?.region === regionId;
// (on top of the region as it stands, so what other lines and tools added to it stays: the tile sets in `more` that a
// tram or metro line in its frame put there, which a rebuild of London to Paris dropped and with them Paris's Métro)
let regionDef = !ownsRegion ? null : {
  ...(net.regions[regionId] ?? {}),
  // a region made before keeps its name (London to Paris, not its first station's) unless the record asks for another
  name: rec.regionName ?? net.regions[regionId]?.name ?? specs[0].name.replace(/\s+(station|gare|hbf|hauptbahnhof)$/i, ''), origin: rec.origin ?? { lat: +specs[0].at.lat.toFixed(6), lon: +specs[0].at.lon.toFixed(6) },
  tiles: lineId, date: '2026-11-28', start: '10:00', fare: { currency: country.currency, ...country.fare },
  // a region's credits stand in for the page's own (the EA's, NaPTAN's: src/main.ts), so a British region names its
  // terrain's source itself: the EA's LIDAR in England, Copernicus in Scotland and Wales (tools/line/terrain.mjs); and
  // keeps what was added to it since (the canopy's, Mapterhorn's where the EA refused)
  credits: [...new Set([...(specs.every(sp => sp.country === 'GB')
    ? [...(specs.some(sp => ENGLAND(sp.at)) ? [EA_CREDIT] : []), ...(specs.some(sp => !ENGLAND(sp.at)) ? [COPERNICUS_CREDIT] : []), NAPTAN_CREDIT]
    : [...(rec.credits ?? []).filter(c => !/Copernicus/.test(c)), COPERNICUS_CREDIT]), ...(net.regions[regionId]?.credits ?? [])])],
  note: `Built by tools/build-line.mjs for ${lineId}: its origin ${rec.origin ? 'the one asked for' : 'is the first station\'s node'}, its tiles the line's set (src/data/regions/${lineId}/). The morning: the passenger at the first station at 10:00.`,
  fareNote: 'The fare printed on the ticket, as texture: base plus so much a kilometre of the way, illustrative, by country (tools/line/core.mjs).',
};
const origin = (regionDef ?? net.regions[regionId]).origin;

// ---- a tram, light rail or metro relation: its own rules (tools/line/transit.mjs), then the network and the tiles ----
const relTags = relEls?.find(e => e.type === 'relation' && e.id === rec.relation)?.tags;
if (rec.relation && (rec.mode || modeOf(relTags))) { await transitLine(); process.exit(0); }
async function transitLine() {
  const backEls = rec.back ? await fetchRelation(rec.back) : null;
  const fetchedOn = rec.fetched ?? today, SRC = `OpenStreetMap contributors (ODbL), main API, ${fetchedOn}, tools/build-line.mjs`;
  const skel = SKELETON ?? { places: [] };
  const words = s => slug(s).split('-').filter(w => w && !['station', 'stop', 'tram', 'metrolink', 'bahnhof', 'u'].includes(w));
  const alike = (a, b) => { const A = words(a), B = words(b); const [x, y] = A.length <= B.length ? [A, B] : [B, A]; return x.length > 0 && x.every(w => y.includes(w)); };
  const km = (a, b) => Math.hypot((a.lat - b.lat) * 111320, (a.lon - b.lon) * 111320 * Math.cos(a.lat * Math.PI / 180));
  const ownPlaces = new Set(ownRec?.owns?.places ?? []), takenIds = new Set(Object.keys(net.places).filter(id => !ownPlaces.has(id)));
  const chosen = new Map();
  /** A stop's place: a station of the network there (built, or the skeleton's), else a new stop. */
  const placeFor = (s, mode) => {
    const key = `${s.name}@${s.lat.toFixed(4)},${s.lon.toFixed(4)}`; if (chosen.has(key)) return chosen.get(key);
    const near = (p, name) => { const d = km(s, p); return d < 150 || (d < 400 && alike(s.name, name)); };
    let r = null;
    const built = Object.entries(net.places).filter(([id, p]) => p.kind === 'station' && !ownPlaces.has(id) && near(p, p.name)).sort((a, b) => km(s, a[1]) - km(s, b[1]))[0];
    if (built) r = { id: built[0], name: built[1].name, existing: true };
    const sk = !r && skel.places.filter(([, name, lat, lon]) => near({ lat, lon }, name)).sort((a, b) => km(s, { lat: a[2], lon: a[3] }) - km(s, { lat: b[2], lon: b[3] }))[0];
    if (sk) r = { id: sk[0], name: sk[1], existing: false, kind: 'station' };
    // (a stop of a line built before by this record keeps its id)
    const mineBefore = !r && [...ownPlaces].find(id => net.places[id] && km(s, net.places[id]) < 60);
    if (mineBefore) r = { id: mineBefore, name: net.places[mineBefore].name, existing: false };
    if (!r) { let id = slug(s.name.replace(/ß/g, 'ss')); if (takenIds.has(id) || [...chosen.values()].some(x => x.id === id && x.name !== s.name)) id = `${id}-${mode}`; r = { id, name: s.name, existing: false }; }
    chosen.set(key, r); return r;
  };
  const nameOf = id => [...chosen.values()].find(x => x.id === id)?.name ?? net.places[id]?.name ?? id;
  const dirs = [{ relation: rec.relation, els: relEls, from: rec.from, to: rec.to, back: backEls }, ...(rec.both && backEls ? [{ relation: rec.back, els: backEls, from: rec.to, to: rec.from, back: relEls }] : [])];
  const base = { country, countryCode, region: regionId, src: SRC, placeFor, nameOf, mode: rec.mode, xz: (lat, lon) => toXZ(lat, lon, origin) };
  // first by the relations alone, for where to fetch the map: along what a passenger sees (a metro's tunnels need none)
  const first = dirs.map(d => buildTransit({ ...base, ...d, id: 'probe', highways: [] }));
  const boxes = [];
  for (const b of first) for (const [a, z] of b.kept) { const P = b.corridor.paths.main.track, g = []; for (let i = 0; i < P.length; i += 25) { const s = i * 8; if (s >= a - 50 && s <= z + 50) g.push(P[i]); } if (g.length > 1) boxes.push(...boxesAlong(g, 700, 450)); }
  console.log(`a ${first[0].mode} line: ${first[0].stops.length} stops, ${(first[0].L / 1000).toFixed(2)} km, ${first[0].kept.length} stretches in the open; fetching ${boxes.length} boxes of the map`);
  const lists = [];
  for (const b of boxes) lists.push(await fetchBox(b, 'osm-line'));
  const els = merge([...lists, relEls, ...(backEls ? [backEls] : [])]), highways = highwaysOf(els);
  // the landmarks within 700 m of the open stretches (the boxes are narrower): what OSM links to Wikidata, with the nodes of
  // their outlines, from Overpass (the public mirror), cached
  const lmFile = join(rawDir, 'osm-line', `landmarks-${slug(rec.id ?? String(rec.relation))}.json`);
  let lmEls = [];
  if (existsSync(lmFile)) lmEls = JSON.parse(readFileSync(lmFile, 'utf8')).elements ?? [];
  else {
    const pts = []; for (const b of first) for (const [a, z] of b.kept) { const P = b.corridor.paths.main.track; for (let i = 0; i < P.length; i += 25) { const s = i * 8; if (s >= a - 50 && s <= z + 50) pts.push(P[i]); } }
    if (pts.length > 1) {
      const line = pts.map(([la, lo]) => `${la.toFixed(5)},${lo.toFixed(5)}`).join(',');
      const q = `[out:json][timeout:120];nwr(around:700,${line})[wikidata][name];out body;>;out skel qt;`;
      const r = await fetch(process.env.OVERPASS_URL ?? 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', { method: 'POST', body: new URLSearchParams({ data: q }), headers: { 'user-agent': UA } }).catch(() => null);
      const t = r?.ok ? await r.text() : '';
      if (t.startsWith('{')) { writeFileSync(lmFile, t); lmEls = JSON.parse(t).elements ?? []; }
      else console.log('  (no landmarks: Overpass answered ' + (r?.status ?? 'nothing') + ')');
    }
  }
  // (an element twice, its body and then bare as a member of another: one, its tags kept)
  const lmOne = new Map(); for (const e of lmEls) { const k = `${e.type}/${e.id}`; lmOne.set(k, { ...lmOne.get(k), ...e, ...(lmOne.get(k)?.tags && !e.tags ? { tags: lmOne.get(k).tags } : {}) }); }
  const around = merge([els, [...lmOne.values()]]);
  chosen.clear();
  const built = dirs.map(d => { const b0 = buildTransit({ ...base, ...d, id: 'probe', highways }), ids = b0.stops; return buildTransit({ ...base, ...d, id: `${ids[0].place}-${ids[ids.length - 1].place}-${slug(/^\d+$/.test(b0.ref) ? `${b0.mode}-${b0.ref}` : b0.ref || b0.mode)}`, highways, around }); });
  for (const b of built) {
    const P = b.corridor.paths.main;
    console.log(`${b.corridor.id}: ${(b.L / 1000).toFixed(2)} km, ${b.mode}; stops ${P.stations.map(s => `${s.place} ${s.at}${s.side ? ' ' + s.side[0] : ''}`).join(', ')}`);
    console.log(`  street: ${(P.street ?? []).map(([s, v]) => `${v ? 'street' : 'own'} from ${s}`).join(', ') || 'none'}; features: ${b.corridor.features.map(f => `${f.kind} ${f.from}-${f.to}`).join(', ') || 'none'}`);
    for (const p of b.patterns) console.log(`  pattern ${p.id}: ${p.service.operator} ${p.service.unit} to ${p.service.headsign} every ${p.every}; ${p.calls.map(c => `${c.place} ${c.arr ?? ''}/${c.dep ?? ''}`).join(', ')}`);
  }
  const placeFiles = Object.assign({}, ...built.map(b => b.files));
  const placeIndex = Object.fromEntries(Object.values(placeFiles).map(p => [p.id, { name: p.name, lat: p.lat, lon: p.lon, lang: p.lang, region: regionId, kind: p.kind }]));
  const out = { id: lineId, region: { id: regionId, def: regionDef, tileSet: regionDef ? null : lineId }, placeIndex, placeFiles, corridors: built.map(b => b.corridor), tracks: built.map(b => b.tracks), patterns: built.flatMap(b => b.patterns),
    operators: Object.assign({}, ...built.map(b => b.operators)), units: Object.assign({}, ...built.map(b => b.units)) };
  const was = existsSync(join(root, 'data/lines', lineId + '.json')) ? JSON.parse(readFileSync(join(root, 'data/lines', lineId + '.json'), 'utf8')) : {};
  const record = {
    id: lineId, note: 'The route builder\'s record of a line (tools/build-line.mjs): what was asked, so it can be built again the same, and what it owns in the network, so tools/routes-to-network.mjs keeps it.',
    relation: rec.relation, ...(rec.back ? { back: rec.back } : {}), ...(rec.from ? { from: rec.from } : {}), ...(rec.to ? { to: rec.to } : {}), mode: built[0].mode, corridorWidth: rec.corridorWidth ?? 400,
    region: regionId, country: countryCode, both: !!rec.both, tiles: rec.tiles ?? 'remote', fetched: fetchedOn,
    owns: { ...(regionDef ? { region: regionId } : { tileSets: { [regionId]: lineId } }), places: Object.keys(placeFiles), corridors: out.corridors.map(c => c.id), operators: Object.keys(out.operators), units: Object.keys(out.units) },
    ...(was.tileBase ? { tileBase: was.tileBase } : {}), ...(was.sizes ? { sizes: was.sizes } : {}),
    relations: [], kept: Object.fromEntries(built.map(b => [b.corridor.id, b.kept])),
  };
  if (!has('--write')) { console.log('(not written: add --write)'); return; }
  writeLine(root, out);
  mkdirSync(join(root, 'data/lines'), { recursive: true });
  writeFileSync(join(root, 'data/lines', lineId + '.json'), JSON.stringify(record, null, 1) + '\n');
  console.log(`wrote the network (${out.corridors.length} corridors, ${Object.keys(placeFiles).length} new places, ${out.patterns.length} patterns)`);
  const run = (tool, a) => execFileSync(process.execPath, [join(root, 'tools', tool), ...a], { stdio: 'inherit' });
  const setArgs = ['--line', lineId, '--region', regionId, ...(has('--fresh') ? ['--fresh'] : [])];
  if (!has('--no-terrain')) run('line/terrain.mjs', setArgs);
  if (!has('--no-world')) run('line/world.mjs', [...setArgs, '--corridor', String(record.corridorWidth)]);
  if (has('--upload')) run('line/tiles.mjs', ['upload', lineId]);
  else if (!has('--no-world') || !has('--no-terrain')) run('line/tiles.mjs', ['manifest', lineId]);
  // the region's other sets whose world squares the line shows (a city's tram runs through squares a railway built
  // before it already made): a journey on it loads them too (src/sim/network.ts, routeFor)
  const shows = setsShown(root, regionId, lineId, out.corridors.map(c => c.paths.main.track), record.corridorWidth, origin, toXZ);
  const netNow = JSON.parse(readFileSync(netFile, 'utf8'));
  for (const c of out.corridors) { if (shows.length) netNow.corridors[c.id].shows = shows; else delete netNow.corridors[c.id].shows; }
  writeFileSync(netFile, JSON.stringify(netNow, null, 1) + '\n');
  console.log(`it shows the world squares of ${shows.join(', ') || 'no other set'}`);
}

// ---- 2. OpenStreetMap along the line ----
// along the stations; or, given a route relation, along its own track, and there only where a train will be seen: the
// stretches a seam leaves out (src/sim/condense.ts, the relation's stops as its calls) need no more than the relation's
// own ways, which carry the rails, speeds, wires and tunnels (the line's record keeps what was kept, for the tiles)
const relTrack = relEls ? relationTrack(relEls, rec.relation) : null;
const guides = relTrack ? keptAlong(relTrack, specs) : [specs.map(s => [s.at.lat, s.at.lon])];
const lists = [];
const boxes = [...guides.flatMap(g => boxesAlong(g, 700, 450)), ...specs.map(s => boxAt(s.at.lat, s.at.lon, 900))];
if (relTrack) console.log(`the relation's track: ${(relTrack.length / 1000).toFixed(1)} km, ${relTrack.dark.length} stretches of dark; fetching along ${(guides.reduce((a, g) => a + g.km, 0)).toFixed(1)} km of it`);
// only what the line's corridor reads (a long line's boxes hold millions of elements, mostly houses and streets far
// from any station): the railway, every way within reach of a station, bridges, tunnels, main roads and rivers, and
// what could be a landmark; and the nodes those need. The world tool reads its own copy of the map.
const NEAR_STATION = 1500, kLatS = 111320;
const nearStation = (lat, lon) => specs.some(sp => Math.abs(sp.at.lat - lat) * kLatS < NEAR_STATION && Math.abs(sp.at.lon - lon) * kLatS * Math.cos(lat * Math.PI / 180) < NEAR_STATION);
const MAJOR = /^(motorway|trunk|primary|secondary|tertiary)(_link)?$/;
function slim(els) {
  const nodes = new Map(); for (const e of els) if (e.type === 'node') nodes.set(e.id, e);
  const keep = new Set(), out = [];
  for (const e of els) {
    if (e.type !== 'way') continue;
    const t = e.tags ?? {}, n0 = nodes.get(e.nodes[0]);
    const want = t.railway || t.public_transport || t.waterway || t.wikidata || t.bridge || t.tunnel || t['man_made'] === 'bridge' || MAJOR.test(t.highway ?? '') || (n0 && nearStation(n0.lat, n0.lon));
    if (!want) continue; out.push(e); for (const id of e.nodes) keep.add(id);
  }
  for (const e of els) {
    if (e.type === 'relation') out.push(e);
    else if (e.type === 'node' && (keep.has(e.id) || (e.tags && !e.tags.natural && (e.tags.railway || e.tags.public_transport || e.tags.wikidata || e.tags.name || nearStation(e.lat, e.lon))))) out.push(e);
  }
  return out;
}
let nb = 0; for (const b of boxes) { lists.push(slim(await fetchBox(b, 'osm-line'))); if (++nb % 10 === 0) process.stdout.write(`${nb}/${boxes.length} `); }
if (relEls) lists.push(relEls);
const backEls = rec.back ? await fetchRelation(rec.back) : null;
if (backEls) lists.push(backEls);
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
      for (const bx of boxesAlong(g, 700, 450)) lists.push(slim(await fetchBox(bx, 'osm-line')));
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
const placeName = n => Object.values(net.places).find(p => p.kind === 'station' && slug(p.name) === slug(n))?.name ?? specs.find(s => slug(s.name) === slug(n))?.name;
// the places a corridor already built (not this line's own) serves in this order, on one of its paths
const ownCorridors = new Set(ownRec?.owns?.corridors ?? []);
const servedTogether = ids => Object.entries(net.corridors).some(([cid, c]) => !ownCorridors.has(cid) && Object.values(c.paths ?? {}).some(P => { let k = -1; return ids.every(id => (k = (P.stations ?? []).indexOf(id, k + 1)) >= 0); }));
// whether two places a relation names (its from and to) are more than 150 km apart, by the skeleton's stations
// (a place by name in the skeleton's stations, else the network's own places: a built terminus such as London
// Paddington isn't in the skeleton's index)
const farApart = farApartWith(name => {
  const p = skeletonByName(name, null, rec.country); if (p) return [p[2], p[3]];
  const q = Object.values(net.places).find(x => x.name === name && x.lat !== undefined); return q ? [q.lat, q.lon] : null;
});
// a French regional train is the TER of the région holding most of its stops (tools/line/regions.mjs, one rule with the
// skeleton): each route=train relation's stop nodes, wherever they are (two small requests a relation, cached in
// data/raw/osm-line/), placed in the régions cut from OSM's boundaries (or their small copy in the shared raw store); without either, OSM's network tag stands
const terRegion = new Map();
{ const frDir = join(rawDir, 'skeleton', 'fr');
  const regions = specs.some(sp => sp.country === 'FR') ? await import('./line/regions.mjs') : null;
  // (the régions' small copy from the shared raw store where the full cut isn't here: no extract needed)
  if (regions && (existsSync(join(frDir, 'regions-4.geojsonseq')) || await regions.pullRegions('fr', 4))) {
    const { regionAt, mostOf } = regions, at = regionAt(frDir, 4);
    for (const r of O.rels.values()) {
      const t = r.tags ?? {}; if (t.type !== 'route' || t.route !== 'train') continue;
      const pts = await relationStops(r.id); if (!pts.length) continue;
      const name = mostOf(at, pts); if (name) terRegion.set(r.id, name);
    }
    if (terRegion.size) console.log(`the régions of ${terRegion.size} trains' stops: ${[...new Set(terRegion.values())].join(', ')}`);
  }
}
const ctx = { servedTogether, farApart, placeName, O, Track, Condensed, toXZ, toLatLon, spec: rec, country, countryCode, region: regionId, existing, src: SRC, otherTracks, nameOf, terRegion, members: relEls ? new Set(relEls.filter(e => e.type === 'way').map(e => e.id)) : preferEls ? new Set(preferEls.filter(e => e.type === 'way').map(e => e.id)) : null };
const dirs = [stations, ...(rec.both ? [[...stations].reverse()] : [])];
// each direction on its own relation's ways where there's one (a double-track line's other track for the way back);
// the new stations' files are made once, by the first direction (platforms OSM doesn't number are numbered across the
// line, which would come out the other way round from the other side), and the second stops at their faces
const built = [];
ctx.madeHere = new Set();
for (const [k, st] of dirs.entries()) {
  const members = k && backEls ? new Set(backEls.filter(e => e.type === 'way').map(e => e.id)) : ctx.members;
  const c = { ...ctx, members }; const b = buildDirection(c, st, { matches: t => slug(t.to ?? '') !== slug(st[0].name) }); built.push(b); ctx.graph ??= c.graph;
  Object.assign(ctx.existing, b.files); for (const id of Object.keys(b.files)) ctx.madeHere.add(id);
}
// ---- borders: where the track crosses from one station's country into the next's, by OpenStreetMap's boundaries
// (Nominatim's reverse lookup, cached, halving the track between them till the crossing is within 40 m) ----
async function countryAt(lat, lon) {
  const params = new URLSearchParams({ lat: lat.toFixed(5), lon: lon.toFixed(5), format: 'jsonv2', zoom: '3' });
  const file = join(rawDir, 'nominatim', 'reverse-' + slug(params.toString()).slice(0, 160) + '.json');
  if (!existsSync(file)) {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?${params}`, { headers: { 'user-agent': UA } });
    if (!r.ok) throw new Error(`Nominatim ${r.status} reversing ${lat},${lon}`);
    writeFileSync(file, await r.text()); await sleep(1100);
  }
  return COUNTRY_OF[JSON.parse(readFileSync(file, 'utf8')).address?.country_code] ?? null;
}
const countryOfPlace = id => specs.find(sp => sp.id === id)?.country;
for (const b of built) {
  const P = b.corridor.paths.main, st = P.stations, borders = [];
  for (let k = 1; k < st.length; k++) {
    const A = countryOfPlace(st[k - 1].place), B = countryOfPlace(st[k].place); if (!A || !B || A === B) continue;
    const idx = s => Math.max(0, Math.min(P.track.length - 1, Math.round(s / 20)));
    let lo = idx(st[k - 1].at), hi = idx(st[k].at);
    while (hi - lo > 2) { const mid = (lo + hi) >> 1, [la, lo2] = P.track[mid]; if ((await countryAt(la, lo2)) === A) lo = mid; else hi = mid; }
    borders.push({ at: Math.round(((lo + hi) / 2) * 20), to: B });
  }
  if (borders.length) {
    P.borders = borders;
    b.corridor.notes.borders = 'Where the track crosses into another country: halving the track between two stations in different countries by OpenStreetMap\'s boundaries (Nominatim\'s reverse lookup), to within 40 m.';
    console.log(`${b.corridor.id}: borders ${borders.map(x => `${x.to} at ${(x.at / 1000).toFixed(1)} km`).join(', ')}`);
  }
}
// ---- what a train is seen on: every corridor's track less what every train over it leaves out (the tiles need only
// that, src/sim/condense.ts) ----
const keptOf = b => {
  const P = b.corridor.paths.main, L = b.L, step = 100, seams = b.patterns.map(p => {
    const at = p.calls.map(c => P.stations.find(s => s.place === c.place)?.at ?? 0), called = new Set(p.calls.map(c => c.place));
    return p.condense ? new Condensed(b.corridor.features, at, P.stations.filter(s => !called.has(s.place) && s.at > at[0] && s.at < at[at.length - 1]).map(s => s.at), L).seams : [];
  });
  const out = []; let open = null;
  for (let s = 0; s <= L + step; s += step) {
    const seen = s <= L && !seams.every(list => list.some(m => s > m.from + 600 && s < m.to - 600));
    if (seen && open === null) open = s; else if (!seen && open !== null) { out.push([open, Math.min(L, s)]); open = null; }
  }
  return out;
};
for (const b of built) {
  console.log(`${b.corridor.id}: ${(b.L / 1000).toFixed(2)} km, ${b.corridor.paths.main.track.length} points, ${b.wired ? 'electrified' : 'not electrified'} ${b.lineType}; stops ${b.stops.map(s => `${s.place} ${s.at}${s.platform ? ' p' + s.platform : ''}`).join(', ')}`);
  console.log(`  features: ${b.corridor.features.map(f => `${f.kind} ${f.name}`).join('; ').slice(0, 600)}`);
  console.log(`  ${b.corridor.signals.length} signals, ${b.corridor.lines.length} neighbouring lines, ${b.tracks.pieces.length} track pieces`);
  console.log(`  seen on: ${keptOf(b).map(([x, y]) => `${(x / 1000).toFixed(1)}–${(y / 1000).toFixed(1)}`).join(', ')} km`);
  for (const p of b.patterns) console.log(`  pattern ${p.id}${p.condense ? ' (condensed)' : ''}: ${p.service.operator} ${p.service.unit} to ${p.service.headsign} at :${p.minutes.join(', :')}; ${p.calls.map(c => `${c.place}${c.platform ? ' p' + c.platform : ''} ${c.arr ?? ''}/${c.dep ?? ''}`).join(', ')}`);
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
  stations: rec.stations, ...(rec.skipRefs ? { skipRefs: rec.skipRefs } : {}), ...(rec.prefer ? { prefer: rec.prefer } : {}), ...(rec.units ? { units: rec.units } : {}), ...(rec.credits ? { credits: rec.credits } : {}), ...(rec.split ? { split: rec.split } : {}), ...(rec.relation ? { relation: rec.relation } : {}), ...(rec.bbox ? { bbox: rec.bbox } : {}), region: regionId, country: countryCode, both: !!rec.both, tiles: rec.tiles ?? 'remote', fetched: fetchedOn,
  owns: { ...(regionDef ? { region: regionId } : { tileSets: { [regionId]: lineId } }), places: Object.keys(placeFiles), corridors: out.corridors.map(c => c.id), operators: Object.keys(out.operators), units: Object.keys(out.units) },
  // (the tiles' sizes and where they're hosted carry over from the line's record when this run doesn't make them again)
  ...(() => { const was = existsSync(join(root, 'data/lines', lineId + '.json')) ? JSON.parse(readFileSync(join(root, 'data/lines', lineId + '.json'), 'utf8')) : {}; const tb = rec.tileBase ?? was.tileBase, sz = rec.sizes ?? was.sizes; return { ...(tb ? { tileBase: tb } : {}), ...(sz ? { sizes: sz } : {}) }; })(),
  // the OSM route relations over the line and their stops, for the trains that run on beyond it (tools/line/through.mjs)
  relations: Object.values(Object.fromEntries(built.flatMap(b => b.relations).map(r => [r.id, r]))).sort((a, b) => a.id - b.id),
  ...(rec.back ? { back: rec.back } : {}), ...(rec.origin ? { origin: rec.origin } : {}),
  kept: Object.fromEntries(built.map(b => [b.corridor.id, keptOf(b)])),
};
if (!has('--write')) { console.log('(not written: add --write)'); process.exit(0); }
writeLine(root, out);
mkdirSync(join(root, 'data/lines'), { recursive: true });
const recPath = join(root, 'data/lines', lineId + '.json');
writeFileSync(recPath, JSON.stringify(record, null, 1) + '\n');
console.log(`wrote the network (${out.corridors.length} corridors, ${Object.keys(placeFiles).length} new places, ${out.patterns.length} patterns) and ${recPath}`);
// every calling train beside its platform (tools/line/stopping.mjs): a rebuild writes the corridors afresh, so the
// stopping paths that put calls on platforms the main path passes by are made again here, not lost (London to Paris's)
execFileSync(process.execPath, [join(root, 'tools/line/stopping.mjs'), '--write', ...out.corridors.map(c => c.id)], { stdio: 'inherit' });

// ---- 5. the tiles ----
const run = (tool, a) => execFileSync(process.execPath, [join(root, 'tools', tool), ...a], { stdio: 'inherit' });
const setArgs = ['--line', lineId, '--region', regionId, ...(has('--fresh') ? ['--fresh'] : [])];
if (!has('--no-terrain')) run('line/terrain.mjs', setArgs);
if (!has('--no-world')) run('line/world.mjs', [...setArgs, ...args.flatMap((a, i) => a === '--extract' ? ['--extract', args[i + 1]] : [])]);
if (has('--upload') && withinBudget(lineId, out.corridors, ownRec)) run('line/tiles.mjs', ['upload', lineId]);
else if (!has('--no-world') || !has('--no-terrain')) { if (has('--upload')) console.log('not uploaded: over the budget (--over-budget to send it all the same)'); run('line/tiles.mjs', ['manifest', lineId]); }
