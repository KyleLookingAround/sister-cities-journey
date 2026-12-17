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
import { rawKeep, rawPull } from '../rawstore.mjs';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { COUNTRIES, ANNOUNCE, listOf, runTimes, unitFor, unitEntry, pathWired, headsignOf, slug, hash, operatorNow, nameOnBoard, isSleeper, SLEEPER_RUN } from './core.mjs';
import { lineRecords, junctionsOf } from './network.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i < 0 ? d : args[i + 1]; };
const regionId = opt('--region', 'manchester');
const netFile = join(root, 'src/data/network/network.json'), net = JSON.parse(readFileSync(netFile, 'utf8'));
const recFile = join(root, 'data/lines/_through.json');
// each line's record by the corridors it owns: a line's own units (its `units`) for the trains that run over it
const lineOf = new Map();
for (const rec of lineRecords(root)) for (const c of rec.owns?.corridors ?? []) lineOf.set(c, rec);
const before = existsSync(recFile) ? JSON.parse(readFileSync(recFile, 'utf8')) : { owns: { patterns: [] } };
// the patterns made last time go; they're made again from the relations
// and the patterns they replaced come back (set aside in the record), so each run starts from the lines' own
// (this region's only: the record keeps every region's, and a run for one leaves the others' as they are)
const regionOf = p => net.corridors[p.corridor]?.region;
const ownsHere = new Set((before.owns?.patterns ?? []).filter(id => regionOf(net.patterns.find(p => p.id === id) ?? {}) === regionId));
const ownsElsewhere = (before.owns?.patterns ?? []).filter(id => !ownsHere.has(id) && net.patterns.some(p => p.id === id));
const asideHere = (before.aside ?? []).filter(a => regionOf(a) === regionId), asideElsewhere = (before.aside ?? []).filter(a => regionOf(a) !== regionId);
net.patterns = [...net.patterns.filter(p => !ownsHere.has(p.id)), ...asideHere.filter(a => net.corridors[a.corridor] && !net.patterns.some(p => p.id === a.id))];

const corridorFile = id => JSON.parse(readFileSync(join(root, 'src/data/network/corridors', id + '.json'), 'utf8'));
const files = new Map(); const fileOf = id => files.get(id) ?? files.set(id, corridorFile(id)).get(id);
// a pattern set aside comes back as its corridor's path now runs: each call at the path's own platform there (its line,
// built again since, can have moved them: a train back at Stockport's platform 0 that the path no longer passes; none
// where the path names none)
for (const a of asideHere) {
  if (!net.patterns.includes(a)) continue;
  const c = fileOf(a.corridor), P = c.paths?.[a.path ?? c.ref ?? 'main']; if (!P) continue;
  for (const x of a.calls) { const st = P.stations?.find(s => s.place === x.place); if (!st) continue; if (st.platform) x.platform = st.platform; else delete x.platform; }
  // and its welcome names it as a train names itself now (core.mjs nameOnBoard), not by a code it was set aside with
  for (const an of a.announcements ?? []) if (an.when?.board) an.text = an.text.replace(/^(Welcome aboard this )(.+?)( service to )/, (_, x, nm, y) => `${x}${nameOnBoard(nm, a.service.operator, 'GB')}${y}`);
}
const corridors = Object.entries(net.corridors).filter(([, c]) => c.region === regionId).map(([id, c]) => ({ id, stations: c.paths[fileOf(id).ref].stations }));
const places = Object.entries(net.places).filter(([, p]) => p.region === regionId && p.kind === 'station');
const kLat = 111320, near = (lat, lon) => {
  let best = null, bd = 400; const kLon = kLat * Math.cos(lat * Math.PI / 180);
  for (const [id, p] of places) { const d = Math.hypot((p.lat - lat) * kLat, (p.lon - lon) * kLon); if (d < bd) { bd = d; best = id; } }
  return best;
};

/** The corridors a list of places runs along: at each place the corridor that carries the train furthest through the
 *  list in order, the next one from where it leaves off: a station both serve, where the train stops (a call) or runs
 *  through (`pass`, a station on the corridor beyond its last call where another corridor carries it on). */
function chain(stops) {
  const out = []; let p = 0;
  const reach = (c, at, p0) => { let q = p0, k = at; while (q + 1 < stops.length) { const n = c.stations.indexOf(stops[q + 1], k + 1); if (n < 0) break; q++; k = n; } return q; };
  while (p < stops.length - 1) {
    let best = null;
    for (const c of corridors) {
      const at = c.stations.indexOf(stops[p]); if (at < 0) continue;
      const q = reach(c, at, p);
      // the longest reach; on a tie, the corridor that starts here (a line built from this station) before one passing it
      if (q > p && (!best || q > best.q || (q === best.q && at === 0 && best.at !== 0))) best = { c, q, at };
    }
    if (best) { out.push({ corridor: best.c.id, from: p, to: best.q, join: p ? stops[p] : null, pass: false }); p = best.q; continue; }
    // no corridor from here to the next stop: run on through stations further along, over up to three corridors with no
    // call (Stockport by Cheadle Hulme onto the Stoke line; Stoke by Stone, Colwich and the Trent Valley to Rugby), the
    // fewest first, then the furthest reach
    const last = out[out.length - 1], c0 = last && corridors.find(c => c.id === last.corridor);
    // (from the last corridor on past the call, or from a corridor that leaves the call's station itself: at the first
    // stop, only those)
    let frontier = c0 ? [{ c: c0, k: c0.stations.indexOf(stops[p]), hops: [] }] : [], on = null;
    const seen = new Set(c0 ? [c0.id] : []);
    for (const c of corridors) { const k = c.stations.indexOf(stops[p]); if (c.id !== c0?.id && k >= 0 && k < c.stations.length - 1) { seen.add(c.id); frontier.push({ c, k, hops: [{ c, J: stops[p], call: true }] }); } }
    for (let depth = 0; depth < 4 && !on && frontier.length; depth++) {
      const next = [];
      for (const f of frontier) for (const J of f.c.stations.slice(f.k + 1)) for (const c of corridors) {
        if (c.id === f.c.id) continue; const at = c.stations.indexOf(J); if (at < 0) continue;
        const n = c.stations.indexOf(stops[p + 1], at + 1);
        if (n >= 0) { const q = reach(c, n, p + 1); if (!on || q > on.q) on = { c, J, q, hops: f.hops }; }
        else if (!seen.has(c.id) && at < c.stations.length - 1) { seen.add(c.id); next.push({ c, k: at, hops: [...f.hops, { c, J }] }); }
      }
      frontier = next;
    }
    // (not a detour: along the corridors run through, at most 1.6 times as far as the crow flies between the two calls)
    if (on) {
      const at = (c, place) => fileOf(c.id).paths[fileOf(c.id).ref].stations.find(x => x.place === place)?.at ?? 0;
      const legs = [...on.hops.map((h, i) => [h.c, h.J, on.hops[i + 1]?.J ?? on.J]), [on.c, on.J, stops[p + 1]]];
      const first = c0 && !on.hops[0]?.call ? [[c0, stops[p], on.hops[0]?.J ?? on.J]] : [];
      const along = [...first, ...legs].reduce((a, [c, x, y]) => a + Math.abs(at(c, y) - at(c, x)), 0);
      const A = net.places[stops[p]], B = net.places[stops[p + 1]];
      const crow = A && B ? Math.hypot((A.lat - B.lat) * kLat, (A.lon - B.lon) * kLat * Math.cos(A.lat * Math.PI / 180)) : Infinity;
      if (along > 1.6 * crow + 2000) on = null;
    }
    if (!on) break;
    // the corridors it only runs through (no call: from past the last call to before the next), then the one it calls on
    for (const h of on.hops) out.push(h.call ? { corridor: h.c.id, from: p, to: p, join: out.length ? h.J : null, pass: false } : { corridor: h.c.id, from: p + 1, to: p, join: h.J, pass: true });
    out.push({ corridor: on.c.id, from: p + 1, to: on.q, join: on.J, pass: true }); p = on.q;
  }
  return out;
}

/** The path of corridor c that runs on from a track (the train's, its junction stop `at`) at the place: the one that
 *  comes nearest it within 700 m of the stop, the reference path on a tie. */
function runsOn(prev, c, place, calls = false, lim) {
  const O = net.regions[regionId].origin, kLon = kLat * Math.cos(O.lat * Math.PI / 180), xz = ([la, lo]) => [(lo - O.lon) * kLon, (O.lat - la) * kLat];
  const pts = prev.track.map(xz), cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  // where the train calls at the junction, the next path must pass its stop; where it runs through, anywhere near
  const near = pts.filter((_, i) => Math.abs(cum[i] - prev.at) < (calls ? 15 : 700));
  // the train's heading at the junction: a path running the other way there is a reversal, not a run on
  let j = cum.findIndex(v => v >= prev.at); if (j < 1) j = 1; if (j > pts.length - 1) j = pts.length - 1;
  const hx = pts[j][0] - pts[j - 1][0], hz = pts[j][1] - pts[j - 1][1];
  let best = c.ref, bd = Infinity; const ds = [];
  for (const [id, P] of Object.entries(c.paths)) {
    if (!P.stations.some(s => s.place === place)) continue;
    const q = P.track.map(xz); let d = Infinity;
    for (const [x, z] of near) for (let i = 1; i < q.length; i++) { const [ax, az] = q[i - 1], ex = q[i][0] - ax, ez = q[i][1] - az; if (ex * hx + ez * hz < 0) continue; const L2 = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / L2)); d = Math.min(d, Math.hypot(ax + ex * t - x, az + ez * t - z)); }
    ds.push([id, d]);
    if (d < bd - 0.5 || (Math.abs(d - bd) <= 0.5 && id === c.ref)) { bd = d; best = id; }
  }
  // and the others that run on as well (another platform road from the same track)
  if (process.env.THROUGH_DEBUG) runsOn.ds = ds;
  runsOn.alike = ds.filter(([id, d]) => id !== best && d <= bd + 1).map(([id]) => id);
  // no path of it runs on from the train's track (they never come within 3 m there, 5 m where it runs through without
  // calling: OSM's two lines' ways a few metres apart through Rugeley Trent Valley): no join
  return bd <= (lim ?? (calls ? 3 : 5)) ? best : null;
}
const CROSS = 10;   // m: the farthest apart two platform roads a train crosses between beyond a junction's platform
/** Whether a point is within 150 m of any of the region's corridors' tracks (a grid of their points every ~100 m). */
let trackGrid = null;
function onBuiltTrack(lat, lon) {
  if (!trackGrid) {
    trackGrid = new Map();
    for (const c of corridors) for (const P of Object.values(fileOf(c.id).paths)) for (const [la, lo] of P.track ?? []) { const k = `${Math.round(la * 500)},${Math.round(lo * 300)}`; (trackGrid.get(k) ?? trackGrid.set(k, []).get(k)).push([la, lo]); }
  }
  const a = Math.round(lat * 500), b = Math.round(lon * 300), kLon = kLat * Math.cos(lat * Math.PI / 180);
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [la, lo] of trackGrid.get(`${a + i},${b + j}`) ?? []) if (Math.hypot((la - lat) * kLat, (lo - lon) * kLon) < 150) return true;
  return false;
}
/** The first of a chain's corridors that doesn't run on from the one before (no path of it from the train's track at the
 *  junction, or its stations out of order), -1 if every one does: the joins as the timing below makes them. */
function firstBad(segs, calls) {
  let prevTrack = null;
  for (const [k, g] of segs.entries()) {
    const c = fileOf(g.corridor), next = segs[k + 1];
    const pathId = k ? runsOn(prevTrack, c, g.join, !g.pass) ?? (!g.pass ? runsOn(prevTrack, c, g.join, false, CROSS) : null) : c.ref;
    if (!pathId) { if (process.env.THROUGH_DEBUG == firstBad.rel) console.log("debug: no join onto", g.corridor, "at", g.join, JSON.stringify(runsOn.ds ?? [])); return k; }
    const P = c.paths[pathId];
    const pts = [...(g.pass ? [g.join] : []), ...calls.slice(g.from, g.to + 1), ...(next?.pass ? [next.join] : [])];
    const here = pts.map(pl => P.stations.find(x => x.place === pl));
    if (here.some(x => !x) || here.some((x, i) => i && x.at <= here[i - 1].at)) return k;
    prevTrack = { track: P.track, at: P.stations.find(x => x.place === (next?.pass ? next.join : calls[g.to]))?.at ?? 0 };
  }
  return -1;
}
// ---- platforms: no two trains at one platform at once ----
// Each platform's occupied minutes of the hour (mod 60): a call from when it arrives to a minute after it leaves, a terminus for STAND minutes after (the game takes a train it stood there away two minutes before the next is due in, src/sim/traffic.ts planStand), an origin from three
// minutes before it leaves. A through train leaves at the first minute from the one its id picks at which none of its
// calls meets another train's at the same platform: the timetable made up, but never two trains on one platform.
const STAND = 4, held = new Map();
// (a train that runs on beyond the network, its headsign a place further on, doesn't stand at its last call here)
const spans = (calls, m0, ends = true) => calls.flatMap((c, n) => {
  if (!c.platform) return [];
  const a = n === 0 ? (c.dep ?? 0) - 3 : (c.arr ?? c.dep), b = n === calls.length - 1 ? (c.arr ?? 0) + (ends ? STAND : 1) : (c.dep ?? c.arr) + 1;
  return [{ key: `${c.place}|${c.platform}`, a: m0 + a, b: m0 + b }];
});
const clash = (key, a, b) => (held.get(key) ?? []).some(([x, y]) => { for (const k of [-60, 0, 60]) if (a < y + k && x + k < b) return true; return false; });
const hold = (calls, m0, ends = true) => { for (const sp of spans(calls, m0, ends)) { const l = held.get(sp.key) ?? []; l.push([((sp.a % 60) + 60) % 60, ((sp.a % 60) + 60) % 60 + (sp.b - sp.a)]); held.set(sp.key, l); } };
function freeMinute(m0, options, ends) {
  for (let d = 0; d < 60; d++) for (let o = 0; o < options.length; o++) {
    const m = (m0 + d) % 60, calls = options[o];
    if (spans(calls, m, ends).every(sp => { const a = ((sp.a % 60) + 60) % 60; return !clash(sp.key, a, a + sp.b - sp.a); })) { hold(calls, m, ends); return [m, o]; }
  }
  return null;
}
// the other patterns hold their platforms first, at each minute they leave
const endsAt = (headsign, place) => slug(headsign ?? '') === slug(net.places[place]?.name ?? place);
for (const p of net.patterns) for (const m of p.minutes ?? []) hold(p.calls, m, endsAt(p.service.headsign, p.calls[p.calls.length - 1].place));
const country = COUNTRIES.GB, AN = ANNOUNCE[country.lang];
const relations = new Map();
for (const r of lineRecords(root)) for (const rel of r.relations ?? []) relations.set(rel.id, rel);
// each relation's stops in full (a line's record has only those in the OSM it fetched): the relation from the main API,
// cached in data/raw/osm-line/, a second apart
const UA = 'window-seat route builder (a passenger journey simulator; polite, cached)';
mkdirSync(join(root, 'data/raw/osm-line'), { recursive: true });
for (const rel of relations.values()) {
  const f = join(root, 'data/raw/osm-line', `relation-${rel.id}.json`);
  await rawPull(`osm-line/relation-${rel.id}.json`);   // (the shared raw store's copy, if it has one: tools/rawstore.mjs)
  if (!existsSync(f)) {
    const r = await fetch(`https://api.openstreetmap.org/api/0.6/relation/${rel.id}/full.json`, { headers: { 'user-agent': UA } });
    if (!r.ok) { console.log(`relation ${rel.id}: ${r.status}, its stops as the line saw them`); continue; }
    writeFileSync(f, await r.text()); await rawKeep(`osm-line/relation-${rel.id}.json`); await new Promise(res => setTimeout(res, 1000));
  }
  const els = JSON.parse(readFileSync(f, 'utf8')).elements, R = els.find(e => e.type === 'relation' && e.id === rel.id), nodes = new Map(els.filter(e => e.type === 'node').map(e => [e.id, e]));
  const stops = (R?.members ?? []).filter(m => /stop/.test(m.role ?? '') && m.type === 'node' && nodes.get(m.ref)).map(m => { const n = nodes.get(m.ref); return [+n.lat.toFixed(6), +n.lon.toFixed(6), n.tags?.name ?? '']; });
  if (stops.length >= 2) rel.stops = stops;
}
const made = [], replaced = new Set(), keys = new Set();
for (const rel of [...relations.values()].sort((a, b) => a.id - b.id)) {
  const stops = [], onNet = rel.stops.map(([lat, lon]) => near(lat, lon));
  for (const id of onNet) if (id && stops[stops.length - 1] !== id && !stops.includes(id)) stops.push(id);
  if (stops.length < 2) continue;
  // a stop the network hasn't got between two it has: the train runs off the built lines there (Liverpool to Euston by
  // Runcorn, Crewe to Stafford by Alsager), so it isn't laid over lines it doesn't take
  // (a stop beside a built corridor's track that isn't one of its stations, Horwich Parkway on the Bolton line, is run
  // through: the train is still on the built lines)
  const i0 = onNet.findIndex(Boolean), i1 = onNet.length - 1 - [...onNet].reverse().findIndex(Boolean);
  if (onNet.slice(i0, i1 + 1).some((x, k) => !x && !onBuiltTrack(rel.stops[i0 + k][0], rel.stops[i0 + k][1]))) continue;
  let segs = chain(stops);
  if (process.env.THROUGH_DEBUG && String(rel.id) === process.env.THROUGH_DEBUG) console.log('debug:', stops.join(' '), JSON.stringify(segs));
  // where a join doesn't run on (the airport line leaves Piccadilly's terminal, not platforms 13 and 14), the train is
  // kept as far as the joins before it carry it, as it was before that line was built, its corridors with no call after
  // the last one dropped
  firstBad.rel = rel.id; const bad = firstBad(segs, stops);
  if (bad >= 0) { segs = segs.slice(0, bad); while (segs.length && segs[segs.length - 1].to < segs[segs.length - 1].from) segs.pop(); }
  if (segs.length < 2) continue;
  const calls = stops.slice(0, segs[segs.length - 1].to + 1);
  const op = operatorNow(rel.operator), kind = rel.kind, night = isSleeper({ name: rel.name, service: rel.service }, op);
  const key = `${op}|${kind}|${calls.join(',')}`; if (keys.has(key)) { replaced.add(rel.id); continue; }
  // run times: each corridor's stretch on its own reference path, the train stopping at each call
  const wired = segs.every(g => pathWired(fileOf(g.corridor).paths[fileOf(g.corridor).ref]));   // (each corridor wired as the builder takes it)
  const u = unitFor({ op, kind, wired, relation: rel.id, lines: [...new Set(segs.map(g => lineOf.get(g.corridor)).filter(Boolean))] });
  const mins = [{ dep: 0 }]; let t0 = 0, ok = true;
  const platforms = []; const then = []; let prevTrack = null;
  segs.forEach((g, k) => {
    // the path through the next corridor that runs on from the track the train is on (a platform road of its own at the
    // junction, as Stockport's platform 3 to Piccadilly), else its reference path
    const c = fileOf(g.corridor);
    // (calling at the junction, the next path from the same platform; else one its track meets beyond the platform: the
    // train calls at the platform it came in on and crosses over after, as at Stoke-on-Trent going north)
    let pathId = k ? runsOn(prevTrack, c, g.join, !g.pass) : c.ref, cross = false;
    // (crossing over beyond the platform: the platform roads of a through station lie up to about 10 m apart, Preston's
    // from Blackpool and on to Bolton 7 m)
    if (k && !pathId && !g.pass) { pathId = runsOn(prevTrack, c, g.join, false, CROSS); cross = !!pathId; }
    if (!pathId) { if (process.env.THROUGH_DEBUG == rel.id) console.log('debug: no path on', g.corridor, 'from', g.join, JSON.stringify(runsOn.ds)); ok = false; return; }
    const P = c.paths[pathId], next = segs[k + 1];
    // its points: a junction it runs through first and last (no call there), its calls between
    const pts = [...(g.pass ? [{ place: g.join, n: -1 }] : []), ...calls.slice(g.from, g.to + 1).map((pl, i) => ({ place: pl, n: g.from + i })), ...(next?.pass ? [{ place: next.join, n: -1 }] : [])];
    const here = pts.map(x => P.stations.find(s => s.place === x.place));
    if (here.some(s => !s) || here.some((s, i) => i && s.at <= here[i - 1].at)) { if (process.env.THROUGH_DEBUG == rel.id) console.log('debug: stations out of order on', g.corridor, pathId, JSON.stringify(pts), JSON.stringify(here.map(h => h?.at))); ok = false; return; }
    const st = here.map((s, i) => ({ at: s.at, dwell: i === here.length - 1 || pts[i].n < 0 ? 0 : (s.platform ? 45 : 30) }));
    const times = runTimes(st, P.speeds, u);
    pts.forEach((x, i) => {
      if (x.n < 0) return;
      if (i === 0) { if (!(x.n in platforms)) platforms[x.n] = here[i].platform; return; }   // (at a join, the platform it came in at, even none: it stands where it arrived)
      platforms[x.n] = here[i].platform;
      // (after the last call timed: a stretch run through a junction can leave a gap)
      const before = mins.slice(0, x.n).reverse().find(Boolean) ?? { dep: 0 };
      const arr = Math.max(Math.ceil((t0 + times[i] - 10) / 60), (before.dep ?? before.arr ?? 0) + 1);
      mins[x.n] = { arr, ...(x.n < calls.length - 1 ? { dep: arr + (st[i].dwell >= 45 ? 1 : 0) } : {}) };
    });
    // on from the junction: the time it runs through it, or leaves its call there
    t0 = next?.pass ? t0 + times[times.length - 1] : (mins[g.to].dep ?? mins[g.to].arr) * 60;
    if (k) then.push({ corridor: g.corridor, path: pathId, from: g.join, call: g.from, ...(cross ? { cross: true } : {}), alike: runsOn.alike ?? [] });
    prevTrack = { track: P.track, at: P.stations.find(s => s.place === (next?.pass ? next.join : calls[g.to]))?.at ?? 0 };
  });
  if (!ok) continue;
  const nameOf = id => net.places[id]?.name ?? id;
  const lastName = rel.stops[rel.stops.length - 1][2];
  let headsign = headsignOf(lastName) || nameOf(calls[calls.length - 1]);
  const mapped = near(rel.stops[rel.stops.length - 1][0], rel.stops[rel.stops.length - 1][1]); if (mapped) headsign = nameOf(mapped);
  if (slug(headsign) === slug(nameOf(calls[0]))) headsign = nameOf(calls[calls.length - 1]);
  const id = slug(`${op}-${kind === 'regional' ? 'through' : kind}-${nameOf(calls[0])}-${headsign}`) + (made.some(m => m.id.startsWith(slug(`${op}-${kind === 'regional' ? 'through' : kind}-${nameOf(calls[0])}-${headsign}`))) ? `-${rel.id}` : '');
  // the minute it leaves, and on the last corridor the platform road, so that no platform holds two trains at once
  const last = then[then.length - 1], lastSeg = segs[segs.length - 1], c1 = fileOf(lastSeg.corridor);
  const options = [last.path, ...last.alike].map(pid => calls.map((pl, n) => ({ place: pl, platform: n > lastSeg.from || (n === lastSeg.from && !last.cross) ? c1.paths[pid].stations.find(x => x.place === pl)?.platform : platforms[n], ...mins[n] })));
  const fit = freeMinute(hash(id) % 60, options, endsAt(headsign, calls[calls.length - 1]));
  if (!fit) {
    const busy = [...new Set(options.flatMap(o => spans(o, 0, endsAt(headsign, calls[calls.length - 1])).filter(sp => [...Array(60).keys()].every(m => clash(sp.key, ((sp.a + m) % 60 + 60) % 60, ((sp.a + m) % 60 + 60) % 60 + sp.b - sp.a))).map(sp => sp.key)))];
    console.log(`${id}: no minute with its platforms free (always taken: ${busy.join(', ') || 'none alone, only together'}); left out`); continue;
  }
  const [offset, choice] = fit; last.path = [last.path, ...last.alike][choice]; options[choice].forEach((c, n) => { platforms[n] = c.platform; });
  for (const t of then) delete t.alike;
  keys.add(key); replaced.add(rel.id);
  const callNames = calls.slice(1).map(nameOf), lname = nameOnBoard(rel.ref, op, 'GB'), endsHere = headsign === nameOf(calls[calls.length - 1]);
  const announcements = [{ when: { board: true }, lang: country.lang, text: AN.board(lname, headsign, listOf(callNames, AN.and)) },
    ...calls.slice(1).map((pl, k) => ({ when: { approach: pl }, lang: country.lang, text: k === calls.length - 2 && endsHere ? AN.last(nameOf(pl), op) : AN.next(nameOf(pl), null) }))];
  made.push({
    id, corridor: segs[0].corridor, path: fileOf(segs[0].corridor).ref, then, relation: rel.id,
    service: { operator: op, headsign, unit: u.unit, cars: u.cars, unitFrom: u.from, lang: country.lang, ...(rel.from ? { origin: rel.from } : {}),
      note: `From OpenStreetMap's route relation ${rel.id} (${[rel.name, rel.ref && `ref ${rel.ref}`].filter(Boolean).join(', ')}), laid over the network by tools/line/through.mjs: its stops as the network's places, running on from ${segs.map(g => g.corridor).join(' to ')}. ${u.why}` },
    calls: calls.map((pl, n) => ({ place: pl, ...(platforms[n] ? { platform: platforms[n] } : {}), ...mins[n] })),
    minutes: [offset], hours: night ? [SLEEPER_RUN.hour, SLEEPER_RUN.hour] : kind === 'regional' ? [6, 23] : [7, 21], ...(night ? { minRide: SLEEPER_RUN.minRide } : {}), announcements,
    timesNote: 'Made up but realistic, by rule (tools/line/through.mjs): hourly, leaving at a minute past the hour picked from its id; run times from each corridor\'s line speeds and the unit, stopping at each call. Not a published timetable.',
  });
  net.units[u.unit] ??= unitEntry(u);
  console.log(`${id}: ${calls.map(nameOf).join(', ')} (${segs.map(g => g.corridor).join(' + ')}) to ${headsign}, ${mins[mins.length - 1].arr} min`);
}
// the relations' own patterns on each corridor alone give way to the through trains
const dropped = net.patterns.filter(p => p.relation && replaced.has(p.relation));
net.patterns = [...net.patterns.filter(p => !(p.relation && replaced.has(p.relation))), ...made];
net.junctions = junctionsOf(net);
console.log(`${made.length} through trains from ${relations.size} relations; ${dropped.length} patterns on single corridors replaced`);
if (args.includes('--dry')) process.exit(0);
writeFileSync(netFile, JSON.stringify(net, null, 1) + '\n');
writeFileSync(recFile, JSON.stringify({ id: '_through', note: 'The trains tools/line/through.mjs lays over the network from the lines\' OSM route relations, running on from one corridor to the next; listed so the fold and the lines built again keep them, and made again each run. `aside`: the patterns on single corridors they replaced, put back at the start of the next run.', owns: { patterns: [...ownsElsewhere, ...made.map(p => p.id)] }, aside: [...asideElsewhere, ...dropped] }, null, 1) + '\n');
