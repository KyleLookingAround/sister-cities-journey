#!/usr/bin/env node
// Trains that run on from one corridor to the next (corridors that join part-way; docs/decisions/
// ADR-2026-11-29-network-as-data.md): each OpenStreetMap route relation the lines' records hold (tools/build-line.mjs keeps
// every relation over a line, with its stops in order) is laid over the network: its stops as the places the network has
// within 400 m, and the corridors they run along in turn, each joining the next at a station both serve. Where that takes
// two corridors or more, the relation becomes one pattern (`then`: the corridors it runs on to) in place of the patterns it
// made on each corridor alone, so a Hazel Grove train runs through Stockport to Piccadilly, and a London train from
// Manchester runs on past Crewe. Run times from each corridor's line speeds and the unit, as tools/line/core.mjs does; the
// minutes past the hour picked from its id. What it writes is listed in data/lines/_through.json, so the fold
// (tools/routes-to-network.mjs) and the lines built again keep it.
//    node tools/line/through.mjs [--region manchester] [--dry]
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { COUNTRIES, ANNOUNCE, listOf, runTimes, unitOf, headsignOf, slug, hash } from './core.mjs';
import { lineRecords, junctionsOf } from './network.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i < 0 ? d : args[i + 1]; };
const regionId = opt('--region', 'manchester');
const netFile = join(root, 'src/data/network/network.json'), net = JSON.parse(readFileSync(netFile, 'utf8'));
const recFile = join(root, 'data/lines/_through.json');
const before = existsSync(recFile) ? JSON.parse(readFileSync(recFile, 'utf8')) : { owns: { patterns: [] } };
// the patterns made last time go; they're made again from the relations
net.patterns = net.patterns.filter(p => !(before.owns?.patterns ?? []).includes(p.id));

const corridorFile = id => JSON.parse(readFileSync(join(root, 'src/data/network/corridors', id + '.json'), 'utf8'));
const files = new Map(); const fileOf = id => files.get(id) ?? files.set(id, corridorFile(id)).get(id);
const corridors = Object.entries(net.corridors).filter(([, c]) => c.region === regionId).map(([id, c]) => ({ id, stations: c.paths[fileOf(id).ref].stations }));
const places = Object.entries(net.places).filter(([, p]) => p.region === regionId && p.kind === 'station');
const kLat = 111320, near = (lat, lon) => {
  let best = null, bd = 400; const kLon = kLat * Math.cos(lat * Math.PI / 180);
  for (const [id, p] of places) { const d = Math.hypot((p.lat - lat) * kLat, (p.lon - lon) * kLon); if (d < bd) { bd = d; best = id; } }
  return best;
};

/** The corridors a list of places runs along: at each place the corridor that carries the train furthest through the
 *  list in order, the next one from where it leaves off (a station both serve). */
function chain(stops) {
  const out = []; let p = 0;
  while (p < stops.length - 1) {
    let best = null;
    for (const c of corridors) {
      const at = c.stations.indexOf(stops[p]); if (at < 0) continue;
      let q = p, k = at;
      while (q + 1 < stops.length) { const n = c.stations.indexOf(stops[q + 1], k + 1); if (n < 0) break; q++; k = n; }
      // the longest reach; on a tie, the corridor that starts here (a line built from this station) before one passing it
      if (q > p && (!best || q > best.q || (q === best.q && at === 0 && best.at !== 0))) best = { c, q, at };
    }
    if (!best) break;
    out.push({ corridor: best.c.id, from: p, to: best.q }); p = best.q;
  }
  return out;
}

/** The path of corridor c that runs on from a track (the train's, its junction stop `at`) at the place: the one that
 *  comes nearest it within 700 m of the stop, the reference path on a tie. */
function runsOn(prev, c, place) {
  const O = net.regions[regionId].origin, kLon = kLat * Math.cos(O.lat * Math.PI / 180), xz = ([la, lo]) => [(lo - O.lon) * kLon, (O.lat - la) * kLat];
  const pts = prev.track.map(xz), cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const near = pts.filter((_, i) => Math.abs(cum[i] - prev.at) < 700);
  let best = c.ref, bd = Infinity;
  for (const [id, P] of Object.entries(c.paths)) {
    if (!P.stations.some(s => s.place === place)) continue;
    const q = P.track.map(xz); let d = Infinity;
    for (const [x, z] of near) for (let i = 1; i < q.length; i++) { const [ax, az] = q[i - 1], ex = q[i][0] - ax, ez = q[i][1] - az, L2 = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / L2)); d = Math.min(d, Math.hypot(ax + ex * t - x, az + ez * t - z)); }
    if (d < bd - 0.5 || (Math.abs(d - bd) <= 0.5 && id === c.ref)) { bd = d; best = id; }
  }
  return best;
}
const country = COUNTRIES.GB, AN = ANNOUNCE[country.lang];
const relations = new Map();
for (const r of lineRecords(root)) for (const rel of r.relations ?? []) relations.set(rel.id, rel);
const made = [], replaced = new Set(), keys = new Set();
for (const rel of [...relations.values()].sort((a, b) => a.id - b.id)) {
  const stops = []; for (const [lat, lon] of rel.stops) { const id = near(lat, lon); if (id && stops[stops.length - 1] !== id && !stops.includes(id)) stops.push(id); }
  if (stops.length < 2) continue;
  const segs = chain(stops); if (segs.length < 2) continue;
  const calls = stops.slice(0, segs[segs.length - 1].to + 1);
  const op = rel.operator, kind = rel.kind;
  const key = `${op}|${kind}|${calls.join(',')}`; if (keys.has(key)) { replaced.add(rel.id); continue; }
  // run times: each corridor's stretch on its own reference path, the train stopping at each call
  const wired = segs.every(g => (fileOf(g.corridor).paths[fileOf(g.corridor).ref].electrified ?? []).some(([, v]) => v));
  const u = unitOf(country, op, kind, wired);
  const mins = [{ dep: 0 }]; let t0 = 0, ok = true;
  const platforms = []; const then = []; let prevTrack = null;
  segs.forEach((g, k) => {
    // the path through the next corridor that runs on from the track the train is on (a platform road of its own at the
    // junction, as Stockport's platform 3 to Piccadilly), else its reference path
    const c = fileOf(g.corridor), pathId = k ? runsOn(prevTrack, c, calls[g.from]) : c.ref, P = c.paths[pathId], here = calls.slice(g.from, g.to + 1).map(pl => P.stations.find(s => s.place === pl));
    if (here.some(s => !s) || here.some((s, i) => i && s.at <= here[i - 1].at)) { ok = false; return; }
    const st = here.map((s, i) => ({ at: s.at, dwell: i === here.length - 1 ? 0 : (s.platform ? 45 : 30) }));
    const times = runTimes(st, P.speeds, u);
    here.forEach((s, i) => {
      const n = g.from + i;
      if (k && i === 0) { platforms[n] ??= s.platform; return; }
      platforms[n] = s.platform;
      if (i === 0) return;
      const arr = Math.max(Math.ceil((t0 + times[i] - 10) / 60), (mins[n - 1].dep ?? mins[n - 1].arr ?? 0) + 1);
      mins[n] = { arr, ...(n < calls.length - 1 ? { dep: arr + (st[i].dwell >= 45 ? 1 : 0) } : {}) };
    });
    t0 = (mins[g.to].dep ?? mins[g.to].arr) * 60;
    if (k) then.push({ corridor: g.corridor, path: pathId, from: calls[g.from], call: g.from });
    prevTrack = { track: P.track, at: P.stations.find(s => s.place === calls[g.to])?.at ?? 0 };
  });
  if (!ok) continue;
  keys.add(key); replaced.add(rel.id);
  const nameOf = id => net.places[id]?.name ?? id;
  const lastName = rel.stops[rel.stops.length - 1][2];
  let headsign = headsignOf(lastName) || nameOf(calls[calls.length - 1]);
  const mapped = near(rel.stops[rel.stops.length - 1][0], rel.stops[rel.stops.length - 1][1]); if (mapped) headsign = nameOf(mapped);
  if (slug(headsign) === slug(nameOf(calls[0]))) headsign = nameOf(calls[calls.length - 1]);
  const id = slug(`${op}-${kind === 'regional' ? 'through' : kind}-${nameOf(calls[0])}-${headsign}`) + (made.some(m => m.id.startsWith(slug(`${op}-${kind === 'regional' ? 'through' : kind}-${nameOf(calls[0])}-${headsign}`))) ? `-${rel.id}` : '');
  const every = 60, offset = hash(id) % every;
  const callNames = calls.slice(1).map(nameOf), lname = rel.ref ?? op, endsHere = headsign === nameOf(calls[calls.length - 1]);
  const announcements = [{ when: { board: true }, lang: country.lang, text: AN.board(lname, headsign, listOf(callNames, AN.and)) },
    ...calls.slice(1).map((pl, k) => ({ when: { approach: pl }, lang: country.lang, text: k === calls.length - 2 && endsHere ? AN.last(nameOf(pl), op) : AN.next(nameOf(pl), null) }))];
  made.push({
    id, corridor: segs[0].corridor, path: fileOf(segs[0].corridor).ref, then, relation: rel.id,
    service: { operator: op, headsign, unit: u.unit, cars: u.cars, lang: country.lang, ...(rel.from ? { origin: rel.from } : {}),
      note: `From OpenStreetMap's route relation ${rel.id} (${[rel.name, rel.ref && `ref ${rel.ref}`].filter(Boolean).join(', ')}), laid over the network by tools/line/through.mjs: its stops as the network's places, running on from ${segs.map(g => g.corridor).join(' to ')}. The unit from memory of what the operator runs.` },
    calls: calls.map((pl, n) => ({ place: pl, ...(platforms[n] ? { platform: platforms[n] } : {}), ...mins[n] })),
    minutes: [offset], hours: kind === 'regional' ? [6, 23] : [7, 21], announcements,
    timesNote: 'Made up but realistic, by rule (tools/line/through.mjs): hourly, leaving at a minute past the hour picked from its id; run times from each corridor\'s line speeds and the unit, stopping at each call. Not a published timetable.',
  });
  console.log(`${id}: ${calls.map(nameOf).join(', ')} (${segs.map(g => g.corridor).join(' + ')}) to ${headsign}, ${mins[mins.length - 1].arr} min`);
}
// the relations' own patterns on each corridor alone give way to the through trains
const dropped = net.patterns.filter(p => p.relation && replaced.has(p.relation));
net.patterns = [...net.patterns.filter(p => !(p.relation && replaced.has(p.relation))), ...made];
net.junctions = junctionsOf(net);
console.log(`${made.length} through trains from ${relations.size} relations; ${dropped.length} patterns on single corridors replaced`);
if (args.includes('--dry')) process.exit(0);
writeFileSync(netFile, JSON.stringify(net, null, 1) + '\n');
writeFileSync(recFile, JSON.stringify({ id: '_through', note: 'The trains tools/line/through.mjs lays over the network from the lines\' OSM route relations, running on from one corridor to the next; listed so the fold and the lines built again keep them, and made again each run.', owns: { patterns: made.map(p => p.id) } }, null, 1) + '\n');
