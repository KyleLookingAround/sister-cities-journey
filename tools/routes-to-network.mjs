// Folds route files (one journey each, with its own track: what tools/osm-to-route.mjs, osm-to-connections.mjs,
// osm-to-tracks.mjs, osm-to-walkable.mjs and de-heilbronn-route.mjs write) into the shared network
// (src/data/network/, docs/DESIGN.md, The network): places once each, corridors with the running lines their trains
// take (paths), the OpenStreetMap tracks beside them, and service patterns from which the planner generates the
// timetable (src/sim/network.ts). The runs a route lists become patterns: their minutes past the hour come from their
// times (or from FREQUENCY, where a service's note says how often it runs), so the same trains come out at the same
// times. Plain Node, no dependencies.
//    node tools/routes-to-network.mjs            reads data/routes/ and reports what it would write
//    node tools/routes-to-network.mjs --write    and writes src/data/network/
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const IN = join(root, 'data/routes');
if (!existsSync(IN) || !readdirSync(IN).some(f => f.endsWith('.json'))) { console.log('no route files in data/routes/: nothing to fold in'); process.exit(0); }
const OUT = join(root, 'src/data/network');
const read = f => (existsSync(join(IN, f)) ? JSON.parse(readFileSync(join(IN, f), 'utf8')) : null);

// The routes and what's beside each: which corridor each rail leg becomes, and the region it's in.
const ROUTES = [
  { id: 'stockport-piccadilly', region: 'manchester', corridors: { 'northern-to-piccadilly': 'stockport-piccadilly', 'castlefield-to-oxford-road': 'piccadilly-oxford-road' } },
  { id: 'heilbronn-approach', region: 'heilbronn', corridors: { 're8-to-heilbronn': 'neckarsulm-heilbronn' } },
];
const REGIONS = {
  manchester: { name: 'Greater Manchester', fare: { currency: '£', base: 2.4, perKm: 0.31 }, note: 'The frame of the Stockport tiles (src/data/world/, src/data/terrain/): its origin is the route file\'s, a point just north of Stockport station. The morning: a late-November Saturday, the passenger at the station at 09:10.' },
  heilbronn: { name: 'Heilbronn', tiles: 'heilbronn', fare: { currency: '€', base: 1.9, perKm: 0.23 }, credits: ['Terrain, buildings and trees: Datenquelle: LGL, www.lgl-bw.de, dl-de/by-2-0 (geändert).'], note: 'The Heilbronn tiles (src/data/regions/heilbronn/), origin at Heilbronn Hauptbahnhof. The morning: the passenger at Neckarsulm at 10:20.' },
};
// How often a service runs, where its own note says (minutes past each hour, through these hours); otherwise the
// minutes of its runs' times.
const FREQUENCY = {
  'northern-stopper': { minutes: [12, 42], hours: [6, 23], note: 'Two an hour, as the service\'s note says; first and last trains from memory.' },
  'avanti-euston': { minutes: [15, 35, 55], hours: [6, 22], note: 'Three an hour, as the service\'s note says (the same minutes as the traffic file\'s Avanti trains); first and last from memory.' },
  'crosscountry-bristol': { minutes: [19], hours: [7, 21], note: 'Hourly, from memory; first and last from memory.' },
  're8-stuttgart': { minutes: [24], hours: [6, 22], note: 'Roughly every hour, as the service\'s note says; first and last from memory.' },
};
const HOURS = [6, 23];
// What a ticket calls a place where it isn't its name: National Rail's station groups (from memory).
const TICKET = { piccadilly: 'Manchester Stns', 'oxford-road': 'Manchester Stns' };
const FARE_NOTE = 'The fare printed on the ticket, as texture: base plus so much a kilometre of the way, illustrative (£5.30 for Stockport to Manchester, as on an off-peak day single in 2026, from memory).';
const OPERATORS = {
  'Northern': { country: 'GB', lang: 'en-GB', livery: 'northern', staff: 'conductor' },
  'Avanti West Coast': { country: 'GB', lang: 'en-GB', livery: 'avanti', staff: 'train manager' },
  'CrossCountry': { country: 'GB', lang: 'en-GB', livery: 'crosscountry', staff: 'train manager' },
  'Transport for Wales': { country: 'GB', lang: 'en-GB', livery: 'tfw', staff: 'conductor' },
  'TransPennine Express': { country: 'GB', lang: 'en-GB', livery: 'tpe', staff: 'conductor' },
  'East Midlands Railway': { country: 'GB', lang: 'en-GB', livery: 'emr', staff: 'train manager' },
  'Go-Ahead Baden-Württemberg': { country: 'DE', lang: 'de-DE', livery: 'bwegt', staff: 'Zugbegleiter' },
  'Stagecoach': { country: 'GB', lang: 'en-GB', livery: 'bee-network' },
  'Rail replacement': { country: 'GB', lang: 'en-GB' },
};

const secs = hm => { const [h = 0, m = 0, s = 0] = hm.split(':').map(Number); return h * 3600 + m * 60 + s; };
const slug = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const net = { note: 'The network (docs/DESIGN.md, The network): regions, the places the trains call at, the corridors they run on and how they join, the operators and units, the service patterns the timetable is generated from (src/sim/network.ts), and the walks and coaches between (their bodies in links/). Folded from the route files by tools/routes-to-network.mjs; each place, corridor and pattern keeps the notes saying where its numbers came from.', regions: {}, places: {}, corridors: {}, junctions: [], operators: OPERATORS, units: {}, patterns: [], interchanges: {}, links: {}, parked: [] };
const placeFiles = {}, corridorFiles = {}, trackFiles = {}, linkFiles = {};

for (const R of ROUTES) {
  let route = read(`${R.id}.json`); if (!route) continue;
  const conn = read(`${R.id}.connections.json`), tracks = read(`${R.id}.tracks.json`), walk = read(`${R.id}.walkable.json`);
  net.regions[R.region] = { ...REGIONS[R.region], origin: route.origin, date: route.date, start: route.start, fareNote: FARE_NOTE };
  // places, merged field by field with the connections' (as src/sim/connections.ts did)
  const places = structuredClone(route.places);
  for (const [id, add] of Object.entries(conn?.places ?? {})) {
    const was = places[id]; if (!was) { places[id] = add; continue; }
    const m = { ...was, ...add };
    if (add.platforms) { const by = new Map((was.platforms ?? []).map(p => [p.id, p])); for (const p of add.platforms) by.set(p.id, p); m.platforms = [...by.values()]; }
    if (add.paths) m.paths = [...(was.paths ?? []), ...add.paths];
    places[id] = m;
  }
  for (const [id, w] of Object.entries(walk?.places ?? {})) if (places[id]) places[id].walkable = w;
  const secrets = route.secrets ?? [];
  for (const [id, p] of Object.entries(places)) {
    const kind = p.naptan ? 'stop' : 'station';
    net.places[id] = { name: p.name, lat: p.lat, lon: p.lon, lang: p.lang, region: R.region, kind, ...(p.mct ? { mct: p.mct } : {}), ...(TICKET[id] ? { ticket: TICKET[id] } : {}) };
    const mine = secrets.filter(s => s.place === id && !s.leg);
    placeFiles[id] = { id, ...p, ...(mine.length ? { secrets: mine } : {}) };
  }
  const legs = [...route.legs, ...(conn?.legs ?? [])];
  for (const leg of legs) {
    if (leg.kind !== 'rail') continue;
    const cid = R.corridors[leg.id]; if (!cid) throw new Error(`no corridor named for ${leg.id}`);
    // the runs: the leg's own (the default) and the others, each with its own track or the leg's
    const runs = (leg.services?.length ? leg.services : [{ id: leg.id }]).map((s, i) => ({
      id: s.id, alt: s.alt ?? null, service: s.service ?? leg.service, own: !!s.track || i === 0,
      track: s.track ?? leg.track, speeds: s.speeds ?? leg.speeds, electrified: s.electrified ?? leg.electrified, profile: s.track ? s.profile : (s.profile ?? leg.profile),
      calls: s.calls ?? leg.calls, passes: s.passes ?? leg.passes ?? [], announcements: s.announcements ?? leg.announcements ?? [], featureAt: s.featureAt, notes: s.notes,
    }));
    // a path for each distinct track: the default run's is the corridor's reference
    const paths = {}, pathOf = new Map();
    for (const r of runs) {
      const key = JSON.stringify(r.track);
      let pid = [...Object.entries(paths)].find(([, p]) => JSON.stringify(p.track) === key)?.[0];
      if (!pid) {
        const first = r.calls[0], last = r.calls[r.calls.length - 1];
        pid = Object.keys(paths).length === 0 ? 'main' : `${slug(first.place)}-${slug(first.platform ?? '')}-${slug(last.place)}-${slug(last.platform ?? '')}`;
        while (paths[pid]) pid += '-b';
        paths[pid] = { track: r.track, speeds: r.speeds, ...(r.electrified ? { electrified: r.electrified } : {}), ...(r.profile ? { profile: r.profile } : {}), ...(r.featureAt ? { featureAt: r.featureAt } : {}), stations: [], ...(r.notes ? { notes: r.notes } : {}) };
      }
      pathOf.set(r.id, pid);
      const p = paths[pid], seen = new Map(p.stations.map(s => [s.place, s]));
      for (const x of [...r.calls.map(c => ({ place: c.place, at: c.at, platform: c.platform })), ...r.passes]) if (!seen.has(x.place)) { const s = { place: x.place, at: x.at, ...(x.platform ? { platform: x.platform } : {}) }; p.stations.push(s); seen.set(x.place, s); }
      p.stations.sort((a, b) => a.at - b.at);
    }
    const ref = 'main';
    const corridor = {
      id: cid, name: `${places[leg.from]?.name ?? leg.from} to ${places[leg.to]?.name ?? leg.to}`, region: R.region, ref,
      paths, features: leg.features, ...(leg.lines ? { lines: leg.lines } : {}), ...(leg.signals ? { signals: leg.signals } : {}),
      secrets: secrets.filter(s => s.leg === leg.id).map(({ leg: _, ...s }) => s),
      ...(leg.notes ? { notes: leg.notes } : {}), ...(leg.note ? { note: leg.note } : {}),
    };
    corridorFiles[cid] = corridor;
    net.corridors[cid] = { name: corridor.name, region: R.region, ref, paths: Object.fromEntries(Object.entries(paths).map(([k, p]) => [k, { stations: p.stations.map(s => s.place) }])) };
    if (tracks?.legs?.[leg.id]) trackFiles[cid] = { corridor: cid, ...tracks.legs[leg.id] };
    // the runs as patterns: base runs grouped by train, path and calls; each alteration kept with the run it alters
    const groups = [];
    for (const r of runs.filter(x => !x.alt)) {
      const c0 = r.calls[0], base = secs(c0.dep ?? c0.arr);
      const calls = r.calls.map(c => {
        const o = { place: c.place, ...(c.platform ? { platform: c.platform } : {}) };
        if (c.arr) o.arr = (secs(c.arr) - base) / 60; if (c.dep) o.dep = (secs(c.dep) - base) / 60;
        const st = paths[pathOf.get(r.id)].stations.find(s => s.place === c.place);
        if (st && st.at !== c.at) o.at = c.at;
        return o;
      });
      const alts = runs.filter(x => x.alt?.of === r.id).map(a => {
        const ac = a.calls.find(c => c.place === a.alt.place), st = paths[pathOf.get(a.id)].stations.find(s => s.place === a.alt.place);
        const atOver = a.calls.filter(c => { const s2 = paths[pathOf.get(a.id)].stations.find(s => s.place === c.place); return s2 && s2.at !== c.at; }).map(c => [c.place, c.at]);
        return { run: a.id, place: a.alt.place, platform: a.alt.platform, path: pathOf.get(a.id), ...(atOver.length ? { at: Object.fromEntries(atOver) } : {}),
          ...(!same(a.announcements, r.announcements) ? { announcements: a.announcements } : {}), ...(a.service.note !== r.service.note ? { note: a.service.note } : {}), _ac: ac, _st: st };
      });
      const key = JSON.stringify([r.service, pathOf.get(r.id), calls, r.announcements, alts.map(a => ({ ...a, run: undefined, _ac: undefined, _st: undefined }))]);
      let g = groups.find(x => x.key === key);
      if (!g) { g = { key, runs: [], r, calls, alts }; groups.push(g); }
      g.runs.push({ id: r.id, dep: base });
    }
    const timed = runs.some(r => /-\d{4}$/.test(r.id));
    for (const g of groups) {
      const svc = g.r.service, plat = g.calls[0].platform;
      const id = timed ? `${cid}-${slug(svc.operator)}-${slug(svc.headsign)}${plat ? '-p' + slug(plat) : ''}` : g.r.id;
      const run = timed ? g.r.id.replace(/-\d{4}$/, '') : id;
      const f = FREQUENCY[g.r.id];
      const minutes = f?.minutes ?? [...new Set(g.runs.map(x => Math.round(x.dep / 60) % 60))].sort((a, b) => a - b);
      net.patterns.push({
        id, ...(run !== id ? { run } : {}), corridor: cid, path: pathOf.get(g.r.id), service: svc, calls: g.calls,
        minutes, hours: f?.hours ?? HOURS, ...(g.alts.length ? { alts: g.alts.map(({ _ac, _st, ...a }) => ({ ...a, run: timed ? a.run.replace(/-\d{4}$/, '') : a.run })) } : {}),
        announcements: g.r.announcements,
        timesNote: f?.note ?? `Its minutes past each hour are its runs' times in ${R.id}'s route file (${g.runs.map(x => String(Math.floor(x.dep / 3600)).padStart(2, '0') + ':' + String(Math.round(x.dep / 60) % 60).padStart(2, '0')).join(', ')}), repeated through the day; first and last trains are a guess.`,
      });
      net.units[svc.unit] ??= { cars: svc.cars };
    }
  }
  // the walks and coaches: a station's change of platforms, the rail replacement, the parked ways
  for (const leg of legs) if (leg.kind !== 'rail') {
    if (leg.kind === 'walk' && leg.paths && leg.from === leg.to) net.interchanges[leg.from] = leg;
    else { linkFiles[leg.id] = leg; net.links[leg.id] = { kind: leg.kind, from: leg.from, to: leg.to, ...(leg.replacement ? { replacement: true } : {}) }; }
  }
  for (const w of conn?.ways ?? []) {
    if (w.parked) { net.parked.push({ ...w, from: legs.find(l => l.id === w.legs[0])?.from }); continue; }
    if (!w.replace) continue;
    const rail = legs.find(l => l.id === w.replace.legs[0]), cid = R.corridors[rail.id], c = net.corridors[cid];
    // replacing the train alone: the walk to the coach and the coach; replacing the train and the change after it:
    // the same, then the walk in to the next train (onward)
    c.replacement ??= { from: rail.from, to: rail.to, legs: [], ...(conn.blocked ? { blocked: conn.blocked } : {}) };
    if (w.replace.legs.length === 1) c.replacement.legs = w.replace.with;
    else c.replacement.onward = w.replace.with.slice(w.replace.with.length - (w.replace.legs.length - 1));
  }
}

// junctions: where corridors meet, at a station both serve (the end of one, any call of the other)
const ends = Object.entries(net.corridors).map(([id, c]) => ({ id, places: new Set(Object.values(c.paths).flatMap(p => p.stations)) }));
for (let i = 0; i < ends.length; i++) for (let k = i + 1; k < ends.length; k++) {
  const a = ends[i], b = ends[k];
  for (const p of a.places) if (b.places.has(p)) net.junctions.push({ id: `${p}`, place: p, corridors: [a.id, b.id], note: `${net.places[p]?.name ?? p}: both corridors' trains call here, so a passenger changes between them on foot.` });
}

const count = { places: Object.keys(placeFiles).length, corridors: Object.keys(corridorFiles).length, tracks: Object.keys(trackFiles).length, patterns: net.patterns.length, links: Object.keys(net.links).length, junctions: net.junctions.length };
console.log(JSON.stringify(count));
for (const p of net.patterns) console.log(`  ${p.id}${p.run ? ` (${p.run})` : ''} on ${p.corridor}/${p.path} at :${p.minutes.join(', :')}`);
if (process.argv.includes('--write')) {
  for (const d of ['places', 'corridors', 'tracks', 'links']) mkdirSync(join(OUT, d), { recursive: true });
  writeFileSync(join(OUT, 'network.json'), JSON.stringify(net, null, 1) + '\n');
  for (const [id, p] of Object.entries(placeFiles)) writeFileSync(join(OUT, 'places', id + '.json'), JSON.stringify(p) + '\n');
  for (const [id, c] of Object.entries(corridorFiles)) writeFileSync(join(OUT, 'corridors', id + '.json'), JSON.stringify(c) + '\n');
  for (const [id, l] of Object.entries(linkFiles)) writeFileSync(join(OUT, 'links', id + '.json'), JSON.stringify(l) + '\n');
  for (const [id, t] of Object.entries(trackFiles)) writeFileSync(join(OUT, 'tracks', id + '.json'), JSON.stringify(t) + '\n');
  console.log('wrote src/data/network/');
}
