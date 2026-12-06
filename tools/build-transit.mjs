#!/usr/bin/env node
// The skeleton's transit run (tier 0, docs/decisions/ADR-2026-11-29-tiers.md, docs/DESIGN.md, Trams and metros): every
// tram, light rail and metro line of a country (or a city's area) from OpenStreetMap in one unattended run, by the same
// rules the route builder uses for a built city line (tools/line/transit.mjs), written compact into
// src/data/network/skeleton/transit/ for the page to fold in after the national skeleton (src/sim/skeleton.ts). No
// terrain, world or stop detail: the relation's own track (simplified), its stops at their chainage, line speeds, wires,
// tunnels and viaducts, street-running where OSM tags it embedded, and a pattern every few minutes all day.
//
//    node tools/build-transit.mjs [--country GB] [--area "Nürnberg"] [--fetch | --cached]
//    node tools/build-transit.mjs --country GB --key london-bus --relations 3970115,3970116 --from "Waterloo Station" --to "Victoria Station"
//         (an icon's line: those relations only, from the main API, each cut between the two stops: London's red bus)
//
// 1. The relations: route=tram, light_rail and subway in the country (or the named area), their members in batches.
// 2. Each relation as a line (tools/line/transit.mjs, buildTransit): its stops a place each, the network's own where
//    one is within 150 m (400 m with a name alike: a built station or stop, or the national skeleton's station), else a
//    new stop in the region of the nearest place the network has (within 25 km; else a new region of its own, bare).
//    A relation with the same stops as another adds nothing; one all of whose stops a built city line serves in order
//    is left out at fold time (built wins).
// 3. One file of line bodies per region, `transit/<key>/<region>.json`, and the index `transit/<key>.json`, where key
//    is the country's code (and the area's), lower case. Regenerated, never edited by hand.
// Overpass is reached through a public mirror (OVERPASS_URL to change it); answers are cached in data/raw/transit/.
import { rawKeep, rawPull } from './rawstore.mjs';
import { register } from 'tsx/esm/api';
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { root } from './osm-fetch.mjs';
import { COUNTRIES, slug } from './line/core.mjs';
import { buildTransit, modeOf } from './line/transit.mjs';
import { writeTransit } from './line/transit-files.mjs';

register();
const { encodeLine, idsOf } = await import('../src/sim/skeleton.ts');

const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i < 0 ? d : args[i + 1]; };
const CC = opt('--country', 'GB'), AREA_NAME = opt('--area'), country = COUNTRIES[CC], ONLY = opt('--relations')?.split(',').map(Number), FROM = opt('--from'), TO = opt('--to'), BOTH = args.includes('--both');
if (!country) { console.error(`no rules for ${CC} yet (tools/line/core.mjs, COUNTRIES)`); process.exit(1); }
const KEY = slug([CC, opt('--key') ?? AREA_NAME].filter(Boolean).join('-'));
const OVERPASS = process.env.OVERPASS_URL ?? 'https://maps.mail.ru/osm/tools/overpass/api/interpreter';
const raw = join(root, 'data/raw/transit', KEY); mkdirSync(raw, { recursive: true });
const AREA = AREA_NAME ? `area["name"="${AREA_NAME}"]["boundary"="administrative"]->.c;` : `area["ISO3166-1"="${CC}"][admin_level=2]->.c;`;

async function overpass(name, q) {
  const f = join(raw, `${name}.json`), rel = `transit/${KEY}/${name}.json`;
  if (!args.includes('--fetch')) await rawPull(rel);   // (the shared raw store's copy, if it has one: tools/rawstore.mjs)
  if (existsSync(f) && !args.includes('--fetch')) return JSON.parse(readFileSync(f, 'utf8')).elements;
  if (args.includes('--cached')) return [];
  for (let tries = 0; ; tries++) {
    const r = await fetch(OVERPASS, { method: 'POST', body: new URLSearchParams({ data: q }), headers: { 'user-agent': 'window-seat transit builder (polite, cached)' } }).catch(() => null);
    const t = r?.ok ? await r.text() : '';
    if (t.startsWith('{')) { writeFileSync(f, t); await rawKeep(rel); return JSON.parse(t).elements; }
    if (tries > 5) throw new Error(`Overpass ${r?.status} for ${name}`);
    await new Promise(res => setTimeout(res, 20000 * (tries + 1)));
  }
}

const M = 111320, r5 = v => Math.round(v * 1e5) / 1e5;
const dist = (a, b) => Math.hypot((b.lat - a.lat) * M, (b.lon - a.lon) * M * Math.cos(a.lat * Math.PI / 180));

// ---- what the network already has: the built index, the national skeleton's stations ----
const net = JSON.parse(readFileSync(join(root, 'src/data/network/network.json'), 'utf8'));
const skelFile = join(root, 'src/data/network/skeleton/index.json'), skel = existsSync(skelFile) ? JSON.parse(readFileSync(skelFile, 'utf8')) : { places: [], regions: {} };
const known = [
  ...Object.entries(net.places).map(([id, p]) => ({ id, name: p.name, lat: p.lat, lon: p.lon, region: p.region, kind: p.kind })),
  // (the index's ids: its own, or made from the name, as the page makes them: src/sim/skeleton.ts, idsOf)
  ...(() => { const ids = idsOf(skel); return skel.places.map(([, name, lat, lon, region], k) => ({ id: ids[k], name, lat, lon, region, kind: 'station' })); })(),
];
const G = 0.02, grid = new Map(); for (const k of known) { const key = `${Math.floor(k.lat / G)},${Math.floor(k.lon / G)}`; (grid.get(key) ?? grid.set(key, []).get(key)).push(k); }
const nearby = (lat, lon, r) => { const out = [], i0 = Math.floor(lat / G), j0 = Math.floor(lon / G), n = Math.ceil(r / (G * M * 0.6)); for (let i = i0 - n; i <= i0 + n; i++) for (let j = j0 - n; j <= j0 + n; j++) for (const k of grid.get(`${i},${j}`) ?? []) { const d = dist({ lat, lon }, k); if (d <= r) out.push([k, d]); } return out.sort((a, b) => a[1] - b[1]); };
const words = s => slug(s.split('/')[0]).split('-').filter(w => w && !['station', 'stop', 'tram', 'metrolink', 'bahnhof', 'u', 'metro'].includes(w));
const alike = (a, b) => { const A = words(a), B = words(b); const [x, y] = A.length <= B.length ? [A, B] : [B, A]; return x.length > 0 && x.every(w => y.includes(w)); };

// ---- 1. the relations ----
const relIds = ONLY ?? (await overpass('route-ids', `[out:json][timeout:300];${AREA}rel[type=route][route~"^(tram|light_rail|subway)$"](area.c);out ids;`)).map(e => e.id).sort((a, b) => a - b);
const rEls = [];
if (ONLY) for (const id of ONLY) {
  // an icon's relations from the main API, cached with the route builder's
  const f = join(root, 'data/raw/osm-line', `relation-${id}.json`); mkdirSync(join(root, 'data/raw/osm-line'), { recursive: true });
  await rawPull(`osm-line/relation-${id}.json`);
  if (!existsSync(f)) { const r = await fetch(`https://api.openstreetmap.org/api/0.6/relation/${id}/full.json`, { headers: { 'user-agent': 'window-seat transit builder (polite, cached)' } }); if (!r.ok) throw new Error(`OSM ${r.status} for relation ${id}`); writeFileSync(f, await r.text()); await rawKeep(`osm-line/relation-${id}.json`); }
  rEls.push(...JSON.parse(readFileSync(f, 'utf8')).elements);
}
for (let i = 0; !ONLY && i < relIds.length; i += 15) {
  const batch = relIds.slice(i, i + 15);
  rEls.push(...await overpass(`routes-${batch[0]}`, `[out:json][timeout:300];rel(id:${batch.join(',')})->.r;.r out body;way(r.r)->.w;.w out body;node(w.w)->.n;.n out skel qt;node(r.r)->.s;.s out body qt;`));
  process.stdout.write(`\rroutes ${Math.min(relIds.length, i + 15)}/${relIds.length}`);
}
process.stdout.write('\n');
const nodes = new Map(), ways = new Map(), rels = new Map();
for (const e of rEls) { if (e.type === 'node') nodes.set(e.id, { ...nodes.get(e.id), ...e, tags: e.tags ?? nodes.get(e.id)?.tags }); else if (e.type === 'way') ways.set(e.id, e); else if (e.type === 'relation') rels.set(e.id, e); }
console.log(`${rels.size} relations, ${ways.size} ways, ${nodes.size} nodes`);

// ---- 2. each relation as a line ----
// (and every other run's stops, so a stop named as one in another country, Temple in Paris and in London, gets its own id)
const otherRuns = readdirSync(join(root, 'src/data/network/skeleton/transit')).filter(f => f.endsWith('.json') && f !== `${KEY}.json`)
  .flatMap(f => { try { return JSON.parse(readFileSync(join(root, 'src/data/network/skeleton/transit', f), 'utf8')).places?.map(p => p[0]).filter(Boolean) ?? []; } catch { return []; } });
const places = new Map(), regions = {}, usedIds = new Set([...known.map(k => k.id), ...otherRuns]);
/** A stop's place: the network's there, a stop this run made, or a new one. */
const placeFor = (s, mode) => {
  // (a ferry's pier: a station within 500 m is the place, the walk between them out of sight: Pier Head, James Street)
  const near = nearby(s.lat, s.lon, mode === 'ferry' ? 500 : 400).find(([k, d]) => d < (mode === 'ferry' ? 500 : 150) || alike(s.name, k.name));
  if (near) return { id: near[0].id, name: near[0].name, existing: true };
  const mine = [...places.values()].find(p => dist(p, s) < 150 || (dist(p, s) < 400 && alike(s.name, p.name)));
  if (mine) return { id: mine.id, name: mine.name, existing: true };
  let id = slug(s.name.replace(/ß/g, 'ss')); if (usedIds.has(id)) id = `${id}-${mode}`; for (let n = 2; usedIds.has(id); n++) id = `${slug(s.name.replace(/ß/g, 'ss'))}-${mode}-${n}`;
  usedIds.add(id);
  // its region: the nearest place's the network has within 25 km, else one of its own (bare, by the line's network)
  const reg = nearby(s.lat, s.lon, 25000)[0]?.[0]?.region ?? null;
  const p = { id, name: s.name, lat: r5(s.lat), lon: r5(s.lon), region: reg, net: s.net };
  places.set(id, p);
  return { id, name: s.name, existing: true };
};
const nameOf = id => places.get(id)?.name ?? known.find(k => k.id === id)?.name ?? id;
const lines = new Map(), patterns = [], operators = {}, units = {}, skipped = { state: 0, short: 0, error: 0 };
// a ferry's terminals beside its course (amenity=ferry_terminal within 300 m), for a relation that lists no stops
const terminals = [];
if (ONLY) {
  const pts = rEls.filter(e => e.type === 'node'), lat = pts.map(p => p.lat), lon = pts.map(p => p.lon), pad = 0.004;
  const bb = [Math.min(...lat) - pad, Math.min(...lon) - pad * 1.6, Math.max(...lat) + pad, Math.max(...lon) + pad * 1.6].map(v => v.toFixed(4)).join(',');
  for (const e of await overpass(`terminals-${ONLY.join('-')}`, `[out:json][timeout:60];nwr["amenity"="ferry_terminal"](${bb});out center tags;`)) { const c = e.center ?? e; if (e.tags?.name) terminals.push({ name: e.tags.name, lat: c.lat, lon: c.lon, osm: e.type === 'node' ? e.id : 0 }); }
}
// --both: each relation also the other way between the two stops (a loop turned to start at the other)
const runs = [...rels.values()].sort((a, b) => a.id - b.id).flatMap(r => BOTH ? [[r, FROM, TO], [r, TO, FROM]] : [[r, FROM, TO]]);
for (const [rel, from, to] of runs) {
  const t = rel.tags ?? {};
  if (!relIds.includes(rel.id)) continue;
  if (t.disused || /proposed|construction/.test(t.state ?? '') || t['disused:route']) { skipped.state++; continue; }
  const els = [rel, ...rel.members.filter(m => m.type === 'way' && ways.has(m.ref)).map(m => ways.get(m.ref)), ...rel.members.filter(m => m.type === 'node' && nodes.has(m.ref)).map(m => nodes.get(m.ref))];
  const wn = new Set(els.filter(e => e.type === 'way').flatMap(w => w.nodes)); for (const id of wn) if (nodes.has(id)) els.push(nodes.get(id));
  let b;
  try { b = buildTransit({ els, relation: rel.id, from, to, terminals, highways: [], country, countryCode: CC, region: 'skeleton', src: `OpenStreetMap contributors (ODbL), Overpass, tools/build-transit.mjs`, placeFor: (s, m) => placeFor({ ...s, net: t.network ?? t.operator }, m), nameOf, id: 'line' }); }
  catch (e) { skipped[/fewer than two|no track/.test(e.message) ? 'short' : 'error']++; if (process.env.DEBUG) console.log('skip', rel.id, t.name, e.message); continue; }
  const P = b.corridor.paths.main, key = P.stations.map(s => s.place).join('>');
  if (lines.has(key)) { if (process.env.DEBUG) console.log('same as before', rel.id, key); continue; }
  const first = P.stations[0].place, last = P.stations[P.stations.length - 1].place;
  let id = slug(`${first}-${last}-${/^\d+$/.test(b.ref) ? `${b.mode}-${b.ref}` : b.ref || b.mode}`); for (let n = 2; [...lines.values()].some(l => l.id === id) || net.corridors[id]; n++) id = `${slug(`${first}-${last}`)}-${b.mode}-${n}`;
  // the body: the track simplified to 2 m (Douglas-Peucker), the rest as it is
  const keep = simplify(P.track, 2, P.stations.map(s => Math.round(s.at / 8)).filter(i => i > 0 && i < P.track.length - 1));
  const region = places.get(first)?.region ?? known.find(k => k.id === first)?.region ?? null;
  lines.set(key, { id, rel: rel.id, region, firstName: nameOf(first), lastName: nameOf(last), mode: b.mode, stations: P.stations.map(s => s.place),
    km: Math.round(b.L / 100) / 10, body: { line: encodeLine(P.track.filter((_, i) => keep[i])), speeds: P.speeds, ...(P.electrified?.some(e => e[1]) ? { electrified: P.electrified } : {}),
      stations: P.stations.map(s => [s.place, s.at]), ...(b.corridor.features.length ? { features: b.corridor.features.map(f => [f.kind, f.name, f.from, f.to]) } : {}), ...(P.street ? { street: P.street } : {}) } });
  const p = b.patterns[0], idx = new Map(P.stations.map((s, i) => [s.place, i]));
  let pid = slug(p.id.replace(/-(tram|metro)-/, `-${b.mode}-`)); for (let n = 2; patterns.some(x => x.id === pid); n++) pid = `${slug(p.id)}-${n}`;
  patterns.push({ id: pid, corridor: id, operator: p.service.operator, headsign: p.service.headsign, unit: p.service.unit, cars: p.service.cars,
    calls: p.calls.map(c => [idx.get(c.place), c.arr ?? -1, c.dep ?? -1]), minutes: p.minutes, hours: p.hours,
    note: `From OpenStreetMap's route relation ${rel.id}${t.name ? ` (${t.name})` : ''}: who runs it and its stops; every ${p.minutes.length > 1 ? 60 / p.minutes.length : 60} minutes by rule (tools/line/transit.mjs). The ${b.mode} is the generic one.` });
  for (const [k, v] of Object.entries(b.operators)) operators[k] ??= v;
  for (const [k, v] of Object.entries(b.units)) units[k] ??= v;
}
console.log(`${lines.size} lines, ${patterns.length} patterns, ${places.size} new stops; skipped ${JSON.stringify(skipped)}`);

/** Douglas-Peucker in metres, keeping the indices asked. */
function simplify(pts, tol, keepIdx) {
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1; for (const i of keepIdx) keep[i] = 1;
  const k = Math.cos(pts[0][0] * Math.PI / 180), xy = pts.map(([a, b]) => [b * M * k, a * M]), stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(); if (b - a < 2) continue;
    const [ax, ay] = xy[a], [bx, by] = xy[b], dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1;
    let far = -1, at = -1;
    for (let i = a + 1; i < b; i++) { if (keep[i]) { far = Infinity; at = i; break; } const [px, py] = xy[i], u = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2)), d = Math.hypot(px - ax - u * dx, py - ay - u * dy); if (d > far) { far = d; at = i; } }
    if (far > tol) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  return keep;
}

// ---- regions for stops far from anything the network has: one per network, bare ----
for (const p of places.values()) if (!p.region) {
  const id = slug(`${p.net ?? 'transit'}-${CC}`); p.region = id;
  const r = regions[id] ??= { name: p.net ?? `Transit (${CC})`, country: CC, n: 0, lat: 0, lon: 0 }; r.n++; r.lat += p.lat; r.lon += p.lon;
}
for (const r of Object.values(regions)) { r.origin = { lat: r5(r.lat / r.n), lon: r5(r.lon / r.n) }; delete r.n; delete r.lat; delete r.lon; }
for (const l of lines.values()) l.region ??= places.get(l.stations[0])?.region;

// ---- twins ----
const byKey = new Map([...lines.values()].map(l => [l.stations.join('>'), l]));
for (const l of lines.values()) { const tw = byKey.get([...l.stations].reverse().join('>')); if (tw && tw !== l) l.twin = tw.id; }

// ---- 3. write ----
const sorted = [...lines.values()].sort((a, b) => a.rel - b.rel);
const served = new Set(sorted.flatMap(l => l.stations));
const index = {
  version: 1, placeKind: 'stop', key: `transit/${KEY}`,
  note: `The skeleton's transit run (tier 0) for ${AREA_NAME ?? CC}, by tools/build-transit.mjs from OpenStreetMap (ODbL, © OpenStreetMap contributors): every route=tram, light_rail and subway relation as a line, its stops as places (the network's own where it has one there). Made up but realistic timetables (every few minutes all day); generic units. Regenerated, never edited by hand.`,
  countries: { [CC]: { lang: country.lang, date: '2026-11-28', start: '10:00', fare: { currency: country.currency, ...country.fare } } },
  regions: Object.fromEntries(Object.entries(regions).sort((a, b) => a[0].localeCompare(b[0]))),
  places: [...places.values()].filter(p => served.has(p.id)).sort((a, b) => a.id.localeCompare(b.id)).map(p => [p.id, p.name, p.lat, p.lon, p.region, '']),
  corridors: Object.fromEntries(sorted.map(l => [l.id, { name: `${l.firstName} to ${l.lastName}`, region: l.region, stations: l.stations, km: l.km, osm: l.rel, mode: l.mode, ...(l.twin ? { twin: l.twin } : {}) }])),
  operators, units,
  patterns: patterns.sort((a, b) => a.id.localeCompare(b.id)),
  announce: {
    'en-GB': { board: 'This is a {op} service to {to}.', next: 'The next stop is {next}.', last: 'The next stop is {next}, where this service terminates. Please take all your belongings with you.', and: ' and ' },
    'de-DE': { board: '{op} Richtung {to}.', next: 'Nächster Halt: {next}.', last: 'Nächster Halt: {next}. Endstation. Bitte alle aussteigen.', and: ' und ' },
    'fr-FR': { board: '{op}, direction {to}.', next: 'Prochain arrêt : {next}.', last: '{next}, terminus. Tout le monde descend.', and: ' et ' },
  },
};
const out = join(root, 'src/data/network/skeleton/transit'); mkdirSync(out, { recursive: true }); rmSync(join(out, KEY), { recursive: true, force: true }); mkdirSync(join(out, KEY), { recursive: true });
// (the index, its stops, loaded with the skeleton; its lines and their trains by region, loaded for a journey starting or
// ending there: tools/line/transit-files.mjs)
writeTransit(out, KEY, CC, index, id => net.places[id]?.region);
const byRegion = new Map(); for (const l of sorted) (byRegion.get(l.region) ?? byRegion.set(l.region, {}).get(l.region))[l.id] = l.body;
let bytes = 0; for (const [r, corridors] of [...byRegion.entries()].sort()) { const t = JSON.stringify({ region: r, corridors }) + '\n'; bytes += t.length; writeFileSync(join(out, KEY, `${r}.json`), t); }
console.log(`wrote transit/${KEY}.json ${(JSON.stringify(index).length / 1024).toFixed(0)} KB (${index.places.length} stops, ${Object.keys(index.corridors).length} lines, ${index.patterns.length} patterns, ${Object.keys(index.regions).length} new regions), ${byRegion.size} region files ${(bytes / 1024).toFixed(0)} KB`);
void modeOf;
