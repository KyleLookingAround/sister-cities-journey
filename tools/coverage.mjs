// The coverage numbers: reads the repo's data (the network, the terrain and world tiles, the packs, the sound packs) and
// the rubric (src/data/coverage-rubric.json: what each score counts, its weight and its target), and writes
// src/data/coverage.json for the Coverage page (coverage.html). Plain Node, no clock, no network: the same files always give
// the same numbers (test/coverage.test.ts), so it runs at the start of every build (tools/build.mjs) and nothing in
// the output is kept by hand. Every score is rough: what the data has over a target, capped at 100.
//   node tools/coverage.mjs        writes src/data/coverage.json and prints the regions' percentages
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { inUnit, loadUnits } from './coverage-shapes.mjs';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const rd = p => JSON.parse(readFileSync(join(root, p), 'utf8'));
const has = p => existsSync(join(root, p));
const list = (dir, ok) => existsSync(join(root, dir)) ? readdirSync(join(root, dir)).filter(ok).sort() : [];
const cap = (v, target) => target > 0 ? Math.min(1, v / target) * 100 : 0;
const mean = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0;
const r4 = v => Math.round(v * 1e4) / 1e4;

// metres between two [lat, lon]
function metres(a, b) {
  const k = Math.PI / 180, dy = (b[0] - a[0]) * 111320, dx = (b[1] - a[1]) * 111320 * Math.cos((a[0] + b[0]) / 2 * k);
  return Math.hypot(dx, dy);
}
const lengthKm = pts => pts.reduce((s, p, i) => i ? s + metres(pts[i - 1], p) : s, 0) / 1000;
// Douglas-Peucker on [lat, lon] with a tolerance in degrees
function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(); let far = -1, at = -1;
    const [ay, ax] = pts[a], [by, bx] = pts[b], dy = by - ay, dx = bx - ax, len = dx * dx + dy * dy;
    for (let i = a + 1; i < b; i++) {
      const [py, px] = pts[i], t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
      const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
      if (d > far) { far = d; at = i; }
    }
    if (far > tol) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
function inRing(lat, lon, ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [yi, xi] = ring[i], [yj, xj] = ring[j];
    if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
}

export function build() {
  const rubric = rd('src/data/coverage-rubric.json'), T = rubric.targets;
  const net = rd('src/data/network/network.json');
  const placeFiles = Object.fromEntries(list('src/data/network/places', f => f.endsWith('.json')).map(f => [f.slice(0, -5), rd(`src/data/network/places/${f}`)]));
  const corridors = list('src/data/network/corridors', f => f.endsWith('.json')).map(f => rd(`src/data/network/corridors/${f}`));
  const iso = lang => String(lang || '').split('-')[1]?.toUpperCase() ?? '';
  const mode = (arr, key) => { const c = {}; for (const v of arr) c[key(v)] = (c[key(v)] || 0) + 1; return Object.entries(c).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? ''; };

  // the packs: path depth says the level (country, regional, local), `where` says where they apply
  const packs = [];
  const walkPacks = (dir, rel) => {
    for (const f of list(dir, () => true)) {
      const p = `${dir}/${f}`;
      if (f.endsWith('.json')) packs.push({ id: join(rel, f.slice(0, -5)), depth: 0, data: rd(p) });
      else if (f !== 'spots' && !f.includes('.')) walkPacks(p, join(rel, f));
    }
  };
  walkPacks('src/data/packs', '');
  for (const p of packs) p.depth = p.id.split('/').length - 1;
  const within = (w, pl) => {
    if (!w) return false;
    if (w.places?.includes(pl.id)) return true;
    if (w.box && pl.lat >= w.box[0] && pl.lon >= w.box[1] && pl.lat <= w.box[2] && pl.lon <= w.box[3]) return true;
    if (w.ring && inRing(pl.lat, pl.lon, w.ring)) return true;
    return (w.around || []).some(([la, lo, km]) => metres([la, lo], [pl.lat, pl.lon]) <= km * 1000);
  };
  const sound = rd('src/data/soundscape.json');
  const groups = { phrases: ['phrase', 'snippet'], posters: ['poster', 'notice'], papers: ['newspaper'], shops: ['shop'], sounds: ['chime', 'siren', 'bells'] };

  const regionIds = Object.keys(net.regions);
  const regions = [], placesOut = [], linesOut = [];
  for (const id of regionIds) {
    const reg = net.regions[id];
    const places = Object.entries(net.places).filter(([, p]) => p.region === id).map(([pid, p]) => ({ id: pid, ...p }));
    const full = places.map(p => ({ ...p, ...(placeFiles[p.id] || {}), id: p.id }));
    const stations = full.filter(p => p.kind === 'station');
    const cors = corridors.filter(c => c.region === id);
    const country = mode(places, p => iso(p.lang)) || 'XX';
    const lang = mode(places, p => p.lang);
    const parts = {};
    const facts = { stations: stations.length, stops: places.length - stations.length, corridors: cors.length };

    // ---- the lines to draw, one per line (the reverse direction is the same track)
    const seen = new Set(); let km = 0;
    for (const c of cors) {
      const st = (c.paths.main?.stations || []).map(s => s.place), key = [st[0], st[st.length - 1]].sort().join('|');
      const track = c.paths.main?.track || [];
      if (seen.has(key)) continue; seen.add(key); km += lengthKm(track);
      linesOut.push({ id: c.id, region: id, points: simplify(track, 0.0004).map(([a, b]) => [r4(a), r4(b)]) });
    }
    facts.km = Math.round(km * 10) / 10;

    // ---- map
    const tilesDir = reg.tiles ? `src/data/regions/${reg.tiles}` : 'src/data';
    const tnote = has(`${tilesDir}/terrain/base.json`) ? rd(`${tilesDir}/terrain/base.json`).note || '' : '';
    const tier = rubric.terrainTiers.find(t => new RegExp(t.match).test(tnote));
    const fineDir = `${tilesDir}/terrain/fine`, tilesJson = reg.tiles && has(`${tilesDir}/tiles.json`) ? rd(`${tilesDir}/tiles.json`) : null;
    facts.terrainTiles = list(fineDir, f => f.endsWith('.txt')).length || (tilesJson?.fine.length ?? 0);
    parts.terrain = { score: tier?.score ?? 0, detail: tier ? `${tier.label}; ${facts.terrainTiles} fine tiles` : 'no terrain read' };
    const worldFiles = list(`${tilesDir}/world`, f => f.endsWith('.txt'));
    facts.worldSquares = worldFiles.length || (tilesJson?.world.length ?? 0);
    if (worldFiles.length) {
      let total = 0, measured = 0, osm = 0, guessed = 0; const num = (s, re) => Number((s.match(re) || [])[1] || 0);
      for (const f of worldFiles) {
        const n = JSON.parse(readFileSync(join(root, tilesDir, 'world', f), 'utf8').split('\n')[0]).note || '';
        total += num(n, /^(\d+) buildings/); guessed += num(n, /guessed at \d+ storeys? for (\d+)/);
        osm += num(n, /OSM's height or levels for (\d+)/); measured += num(n, /(?:the LIDAR|LoD2 or the nDOM) for (\d+)/);
      }
      const w = rubric.buildingWeights, sum = measured + osm + guessed;
      parts.buildings = { score: sum ? (measured * w.measured + osm * w.osm + guessed * w.guessed) / sum * 100 : 0, detail: `${total} buildings: heights measured for ${measured}, from OSM for ${osm}, guessed for ${guessed}` };
    } else parts.buildings = { score: rubric.hostedBuildings.score, detail: rubric.hostedBuildings.label };
    const tr = cors.map(c => {
      const t = has(`src/data/network/tracks/${c.id}.json`) ? rd(`src/data/network/tracks/${c.id}.json`) : null;
      return { pieces: t?.pieces.length || 0, switches: (t?.nodes || []).filter(n => n.kind === 'switch').length, speeds: (c.paths.main?.speeds || []).length > 0, score: (t?.pieces.length ? 50 : 0) + (t?.nodes.some(n => n.kind === 'switch') ? 25 : 0) + ((c.paths.main?.speeds || []).length ? 25 : 0) };
    });
    facts.switches = tr.reduce((s, t) => s + t.switches, 0);
    parts.tracks = { score: mean(tr.map(t => t.score)), detail: `${tr.filter(t => t.pieces).length} of ${cors.length} corridors with OSM track; ${facts.switches} switches` };
    const hand = new Set(rubric.handCheckedStations);
    const stScores = stations.map(p => (p.platforms?.some(x => x.outline?.length) ? 25 : 0) + (p.structures?.length ? 15 : 0) + (p.walkable?.areas?.length ? 25 : 0) + (p.paths?.length ? 10 : 0) + (hand.has(p.id) ? 25 : 0));
    parts.stations = { score: mean(stScores), detail: `${stations.filter(p => p.platforms?.length).length} of ${stations.length} stations with platforms; ${stations.filter(p => p.walkable?.areas?.length).length} walkable; ${stations.filter(p => hand.has(p.id)).length} hand-checked` };
    // a reverse corridor repeats its twin's features: count one direction of each line
    const lmOne = linesOut.filter(l => l.region === id).flatMap(l => cors.find(c => c.id === l.id).features.filter(f => ['landmark', 'viaduct', 'tunnel'].includes(f.kind)));
    parts.landmarks = { score: cap(km ? lmOne.length / km : 0, T.landmarksPerKm), detail: `${lmOne.length} landmarks, viaducts and tunnels over ${facts.km} km` };

    // ---- culture
    const match = packs.filter(p => full.some(pl => within(p.data.where, pl)));
    const level = d => match.filter(p => p.depth === d || (d === 2 && p.depth > 2));
    const localCovered = stations.filter(pl => level(2).some(p => within(p.data.where, pl)));
    const hasC = level(0).length > 0, hasR = level(1).length > 0;
    parts.packs = { score: (hasC ? 40 : 0) + (hasR ? 30 : 0) + 30 * (stations.length ? localCovered.length / stations.length : 0), detail: `${hasC ? 'country' : 'no country'}, ${hasR ? 'regional' : 'no regional'}, ${level(2).length} local packs naming ${localCovered.length} of ${stations.length} stations` };
    const items = match.flatMap(p => p.data.items);
    const counts = Object.fromEntries(Object.entries(groups).map(([g, kinds]) => [g, items.filter(i => kinds.includes(i.kind)).length]));
    parts.items = { score: mean(Object.keys(groups).map(g => cap(counts[g], T[g]))), detail: Object.entries(counts).map(([g, n]) => `${n} ${g}`).join(', ') };
    const spots = has(`src/data/packs/spots/${id}.json`) ? rd(`src/data/packs/spots/${id}.json`).spots : [];
    const kinds = new Set(spots.map(s => s.tag));
    parts.spots = { score: mean([cap(spots.length, T.spots), cap(kinds.size, T.spotKinds)]), detail: `${spots.length} spots of ${kinds.size} kinds` };
    const clubs = items.filter(i => i.kind === 'club').length, matchLines = items.filter(i => (i.tags || []).includes('matchday')).length;
    const cal = items.filter(i => i.months || (i.tags || []).some(t => rubric.calendarTags.includes(t))).length;
    parts.calendar = { score: mean([cap(clubs + matchLines, T.matchDays), cap(cal, T.calendarItems)]), detail: `${clubs} clubs and ${matchLines} match-day lines; ${cal} calendar items` };

    // ---- network and trains
    const pats = net.patterns.filter(p => cors.some(c => c.id === p.corridor));
    const countryUnits = new Set(net.patterns.filter(p => net.operators[p.service.operator]?.country === country).map(p => p.service.unit));
    parts.places = { score: cap(stations.length, T.places), detail: `${stations.length} stations${facts.stops ? ` and ${facts.stops} stops` : ''}` };
    parts.corridors = { score: cap(cors.length, T.corridors), detail: `${cors.length} corridors, ${facts.km} km of line` };
    parts.patterns = { score: cap(pats.length, T.patterns), detail: `${pats.length} service patterns` };
    parts.units = { score: cap(countryUnits.size, T.units), detail: `${countryUnits.size} units for ${rubric.countryNames[country] || country}` };
    const spoken = pats.filter(p => (p.announcements || []).length && p.announcements.every(a => a.lang === p.service.lang)).length;
    const voice = rubric.voices[lang] || rubric.voices.default;
    parts.announcements = { score: 0.5 * (pats.length ? spoken / pats.length * 100 : 0) + 0.5 * voice.score, detail: `${spoken} of ${pats.length} patterns announce in ${lang}; voice: ${voice.label}` };

    // ---- other
    const secrets = cors.reduce((s, c) => s + (c.secrets || []).length, 0) + full.reduce((s, p) => s + (p.secrets || []).length, 0);
    parts.secrets = { score: cap(secrets, T.secrets), detail: `${secrets} secrets` };
    const sp = (sound.packs[country.toLowerCase()]?.items || []).length;
    parts.sounds = { score: cap(sp, T.soundPack), detail: `${sp} sounds in the ${rubric.countryNames[country] || country} pack` };
    const wet = [...cors, ...pats].filter(x => /tram|ferry/i.test(String(x.mode || x.service?.mode || '')) || /tram|ferry/i.test(String(x.service?.unit || ''))).length;
    parts.modes = { score: cap(wet, T.modes), detail: wet ? `${wet} tram or ferry services` : 'no trams or ferries yet' };

    // each built line on its own (the unit under a region): its track, its stations and its landmarks, a third each
    const stScore = new Map(stations.map((p, i) => [p.id, stScores[i]]));
    const lineList = linesOut.filter(l => l.region === id).map(l => {
      const c = cors.find(x => x.id === l.id), i = cors.indexOf(c), km1 = lengthKm(c.paths.main?.track || []);
      const ss = (c.paths.main?.stations || []).map(x => stScore.get(x.place)).filter(v => v !== undefined);
      const lm1 = c.features.filter(f => ['landmark', 'viaduct', 'tunnel'].includes(f.kind)).length;
      const sc = [tr[i].score, ...(ss.length ? [mean(ss)] : []), cap(km1 ? lm1 / km1 : 0, T.landmarksPerKm)];
      return { id: c.id, name: c.name, km: Math.round(km1 * 10) / 10, mode: net.corridors[c.id]?.mode ?? 'rail', score: Math.round(mean(sc)) };
    }).sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
    regions.push({ id, name: reg.name, country, lang, status: 'built', facts, lines: lineList, ...scoreOf(rubric, parts) });
    for (const p of places) placesOut.push({ id: p.id, name: p.name, lat: r4(p.lat), lon: r4(p.lon), region: id, kind: p.kind || 'station' });
  }

  // ---- planned regions: built ones drop out; a data folder for one makes it "in progress"
  const planned = rubric.planned.filter(p => !net.regions[p.id]).map(p => ({
    id: p.id, name: p.name, country: p.country, status: has(`src/data/regions/${p.dataDir || p.id}`) ? 'in progress' : p.status || 'planned', why: p.why, points: p.points,
  }));

  // ---- countries: the mean of their built regions, part by part
  const isos = [...new Set([...regions.map(r => r.country), ...planned.map(p => p.country)])].sort();
  const countries = isos.map(code => {
    const rs = regions.filter(r => r.country === code), ps = planned.filter(p => p.country === code);
    const out = { id: code, name: rubric.countryNames[code] || code, status: rs.length ? 'built' : (ps.some(p => p.status === 'in progress') ? 'in progress' : 'planned'), regions: rs.map(r => r.id), planned: ps.map(p => p.id) };
    if (!rs.length) return out;
    const cats = rs[0].categories.map((c, i) => ({ ...c, parts: c.parts.map((p, j) => ({ ...p, score: Math.round(mean(rs.map(r => r.categories[i].parts[j].score))), detail: rs.length > 1 ? `${rs.length} regions, ${p.detail}` : p.detail })) }));
    cats.forEach((c, i) => { c.score = Math.round(mean(rs.map(r => r.categories[i].score))); });
    return { ...out, overall: Math.round(mean(rs.map(r => r.overall))), categories: cats };
  });

  // ---- every region on the map, built or skeleton (docs/decisions/ADR-2026-11-29-tiers.md), and the files the page draws from
  const world = worldOf({ net, rubric, packs, within, regions, countries, corridors, units: loadUnits });

  return {
    // what each score counts (the rubric's words), once, for the page to read beside the scores
    categories: Object.entries(rubric.categories).map(([id, c]) => ({ id, label: c.label, weight: rubric.overall[id], parts: Object.entries(c.parts).map(([pid, d]) => ({ id: pid, label: d.label, weight: d.weight, how: d.how })) })),
    regions, planned, countries: world.countries, areas: world.areas, cells: world.cells, storage: world.storage,
    sources: ['Map data © OpenStreetMap contributors (ODbL).', 'Country and region outlines: Natural Earth, public domain.'],
    files: world.files,
  };
}

/** Every region of the world map, not only the built ones: the built regions, the skeleton's (rail, tier 0) and the transit
 *  run's, each with its stations, lines, packs and icons; which unit of each country's map every region holds (by the
 *  stations inside it); the lines and stations to draw, a file a country; and what the hosted tiles cost. Regions
 *  with nothing built are "skeleton": drawn, counted and named, never scored as if they had failed. */
function worldOf({ net, rubric, packs, within, regions, countries, corridors, units }) {
  const SK = 'src/data/network/skeleton', rank = { built: 2, rail: 1, transit: 0 };
  const sk = has(`${SK}/index.json`) ? rd(`${SK}/index.json`) : null;
  // the index keeps the stations, each country's lines file its lines and trains (src/sim/skeleton.ts reads them alike):
  // ids left out are the name's own, a line's stations by their place in the index, or its twin's the other way round
  if (sk) {
    const slugId = x => x.replace(/ß/g, 'ss').replace(/[æÆ]/g, 'ae').replace(/[øØ]/g, 'o').replace(/[œŒ]/g, 'oe').replace(/[đĐðÐ]/g, 'd').replace(/[łŁ]/g, 'l').replace(/ı/g, 'i').replace(/[þÞ]/g, 'th').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['\u2019]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    // (a version 3 index has every station in brief, each country's places in full in places/<country>.json)
    if (sk.stations) {
      const exact = new Map();
      for (const cc of Object.keys(sk.countries)) { const pf = `${SK}/places/${cc}.json`; if (has(pf)) for (const [i, lat, lon] of rd(pf).places) exact.set(i, [lat, lon]); }
      sk.places = sk.stations.map(([id, name, ri, lat, lon, alt], i) => [id, name, ...(exact.get(i) ?? [lat, lon]), sk.regionIds[ri], '', alt ?? []]);
    }
    const ids = sk.places.map(p => p[0] || slugId(p[1]));
    sk.places = sk.places.map((p, i) => [ids[i], ...p.slice(1)]);
    sk.corridors = { ...(sk.corridors ?? {}) }; sk.patterns = [...(sk.patterns ?? [])];
    const seen = new Set(sk.patterns.map(p => p.id));
    for (const cc of Object.keys(sk.countries)) {
      const lf = `${SK}/lines/${cc}.json`; if (!has(lf)) continue;
      const l = rd(lf);
      for (const [id, c] of Object.entries(l.corridors)) sk.corridors[id] ??= { ...c, stations: (c.stations ?? [...(l.corridors[c.twin]?.stations ?? [])].reverse()).map(x => (typeof x === 'number' ? ids[x] : x)) };
      for (const p of l.patterns) if (!seen.has(p.id)) { seen.add(p.id); sk.patterns.push(p); }
    }
  }
  // (a run's index, its stops, and its lines by region, `lines/<key>/<region>.json`, a line in each region it stops in;
  // an older run kept its lines in the index)
  const transit = list(SK + '/transit', f => f.endsWith('.json')).map(f => {
    const t = rd(`${SK}/transit/${f}`), key = f.slice(0, -5), ld = `${SK}/transit/lines/${key}`;
    if (t.corridors || !has(ld)) return { f: key, t };
    const corridors = {}; for (const r of list(ld, x => x.endsWith('.json'))) Object.assign(corridors, rd(`${ld}/${r}`).corridors);
    return { f: key, t: { ...t, corridors } };
  });
  const countryOfLang = lang => String(lang || '').split('-')[1]?.toUpperCase() ?? '';
  const areaMap = new Map(), areaOf = (id, name, country) => { let a = areaMap.get(id); if (!a) areaMap.set(id, a = { id, name, country, built: false, stations: 0, builtStations: 0, tramStops: 0, lines: 0, km: 0, builtLines: 0, builtKm: 0, tramLines: 0, tramKm: 0, patterns: 0, n: 0, lat: 0, lon: 0 }); if (!a.country && country) a.country = country; return a; };
  const regionCountry = new Map(regions.map(r => [r.id, r.country]));
  for (const [id, r] of Object.entries(net.regions)) { const a = areaOf(id, r.name, regionCountry.get(id) ?? ''); a.built = true; }
  if (sk) for (const [id, r] of Object.entries(sk.regions)) areaOf(id, r.name, r.country);
  for (const { t } of transit) for (const [id, r] of Object.entries(t.regions ?? {})) areaOf(id, r.name, r.country);

  // ---- every station once: the built place, else the skeleton's, else the transit run's
  const st = new Map();   // id -> { id, name, lat, lon, region, kind: 0 rail skeleton, 1 built rail, 2 tram or metro stop, country }
  const put = (id, name, lat, lon, region, kind, country) => { const o = st.get(id); if (o && o.rank >= rank[kind === 1 || kind === 3 ? 'built' : kind === 0 ? 'rail' : 'transit']) return; st.set(id, { id, name, lat, lon, region, kind: kind === 3 ? 2 : kind, country, rank: rank[kind === 1 || kind === 3 ? 'built' : kind === 0 ? 'rail' : 'transit'] }); };
  for (const [id, p] of Object.entries(net.places)) put(id, p.name, p.lat, p.lon, p.region, p.kind === 'stop' ? 3 : 1, countryOfLang(p.lang) || regionCountry.get(p.region) || '');
  if (sk) for (const [id, name, lat, lon, region] of sk.places) put(id, name, lat, lon, region, 0, sk.regions[region]?.country ?? '');
  for (const { t } of transit) for (const [id, name, lat, lon, region] of t.places) put(id, name, lat, lon, region, 2, t.regions?.[region]?.country ?? regionCountry.get(region) ?? '');
  for (const x of st.values()) {
    const a = areaOf(x.region, x.region, x.country); a.n++; a.lat += x.lat; a.lon += x.lon;
    if (x.kind === 2) a.tramStops++; else { a.stations++; if (x.kind === 1) a.builtStations++; }
    (a.cs ??= new Set()).add(x.country);
  }
  // a region over a border (London to Paris) keeps its lines in a file of their own, always loaded
  for (const a of areaMap.values()) { a.multi = [...(a.cs ?? [])].filter(Boolean).length > 1; delete a.cs; }
  // a region without a name of its own (an id seen only on a station) isn't drawn; one without stations has no place
  for (const a of [...areaMap.values()]) if (!a.n) areaMap.delete(a.id);

  // ---- lines: what's counted, and what's drawn (the track once: services share it, so a line is cut where it runs over
  // track already drawn, cells of about 500 m)
  const layers = new Map();   // country -> { lines: [] }
  const layer = c => { let l = layers.get(c); if (!l) layers.set(c, l = { lines: [], stations: [] }); return l; };
  const cellOf = ([a, o]) => `${Math.round(a * 220)},${Math.round(o * 140)}`;
  const drawn = { s: new Set(), t: new Set() };
  const emit = (tier, region, country, pts, count) => {
    const a = areaMap.get(region), dense = [];
    pts.forEach((p, i) => { if (i) { const q = pts[i - 1], n = Math.ceil(metres(q, p) / 250); for (let k = 1; k < n; k++) dense.push([q[0] + (p[0] - q[0]) * k / n, q[1] + (p[1] - q[1]) * k / n]); } dense.push(p); });
    let run = []; const mine = new Set();
    const flush = () => { if (run.length > 1) { if (a && count) { if (tier === 's') a.km += lengthKm(run); else if (tier === 't') a.tramKm += lengthKm(run); } layer(a?.multi ? '+' : country).lines.push({ tier, region, points: simplify(run, 0.002).map(([x, y]) => [Math.round(x * 1e3) / 1e3, Math.round(y * 1e3) / 1e3]) }); } run = []; };
    for (const p of dense) { const k = cellOf(p); mine.add(k); if (drawn[tier].has(k)) { if (run.length) { run.push(p); flush(); } continue; } run.push(p); }
    flush(); for (const k of mine) drawn[tier].add(k);
  };
  if (sk) {
    const bodies = new Map();
    for (const [id, c] of Object.entries(sk.corridors)) {
      const a = areaMap.get(c.region); if (!a) continue;
      if (!c.twin || id < c.twin) a.lines++;
      const bf = c.file ?? c.region;
      let b = bodies.get(bf); if (!b) bodies.set(bf, b = has(`${SK}/regions/${bf}.json`) ? rd(`${SK}/regions/${bf}.json`) : { corridors: {} });
      const body = b.corridors[id]; if (body?.line) emit('s', c.region, a.country, decode(body.line), true);
    }
    for (const p of sk.patterns) { const c = sk.corridors[p.corridor]; if (c && areaMap.get(c.region)) areaMap.get(c.region).patterns++; }
  }
  for (const { f, t } of transit) {
    const bodies = new Map();
    for (const [id, c] of Object.entries(t.corridors)) {
      const a = areaMap.get(c.region); if (!a) continue;
      if (!c.twin || id < c.twin) a.tramLines++;
      let b = bodies.get(c.region); if (!b) bodies.set(c.region, b = has(`${SK}/transit/${f}/${c.region}.json`) ? rd(`${SK}/transit/${f}/${c.region}.json`) : { corridors: {} });
      const body = b.corridors[id]; if (body?.line) emit('t', c.region, a.country, decode(body.line), true);
    }
  }
  // built lines, one a pair of directions; tram and metro ones are their own tier
  const seen = new Set();
  for (const c of corridors) {
    const meta = net.corridors[c.id] ?? {}, a = areaMap.get(c.region); if (!a) continue;
    const ids = (c.paths.main?.stations || []).map(x => x.place), key = `${c.region}|${[ids[0], ids[ids.length - 1]].sort().join('|')}`;
    if (seen.has(key)) continue; seen.add(key);
    const track = c.paths.main?.track || [], km = lengthKm(track), tram = /tram|metro/.test(meta.mode || '');
    if (tram) { a.tramLines++; a.tramKm += km; } else { a.builtLines++; a.builtKm += km; }
    layer(a.multi ? '+' : a.country).lines.push({ tier: tram ? 'T' : 'b', region: c.region, points: simplify(track, 0.0004).map(([x, y]) => [Math.round(x * 1e4) / 1e4, Math.round(y * 1e4) / 1e4]) });
  }

  // ---- the order the page indexes regions by, and each region's mean position
  const areas = [...areaMap.values()].sort((x, y) => x.country.localeCompare(y.country) || x.id.localeCompare(y.id));
  const idx = new Map(areas.map((a, i) => [a.id, i]));
  for (const a of areas) { a.lat = Math.round(a.lat / a.n * 1e3) / 1e3; a.lon = Math.round(a.lon / a.n * 1e3) / 1e3; a.km = Math.round(a.km); a.builtKm = Math.round(a.builtKm); a.tramKm = Math.round(a.tramKm); }
  const stationsOf = new Map(); for (const x of st.values()) (stationsOf.get(x.region) ?? stationsOf.set(x.region, []).get(x.region)).push(x);

  // ---- packs and icons that apply
  const iconsOf = (a, sample) => {
    const pts = sample.slice(0, 24).map(x => ({ id: x.id, lat: x.lat, lon: x.lon }));
    // a country's pack applies anywhere in it; a deeper one where it covers a third of the region's stations
    const match = packs.filter(p => pts.filter(pl => within(p.data.where, pl)).length >= (p.depth === 0 ? 1 : Math.max(1, pts.length / 3)));
    const words = s => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z]+/).filter(w => w.length >= 4);
    const near = new Set([...words(a.name), ...sample.flatMap(x => words(x.name))]);
    const icons = [];
    for (const p of match) for (const ic of p.data.icons ?? []) if (p.depth >= 1 || words(ic.where).some(w => near.has(w))) icons.push([ic.id, ic.name, ic.kind, ic.ride?.length ? 1 : 0]);
    return { packs: match.map(p => [p.depth, p.data.name]).sort((x, y) => x[0] - y[0] || x[1].localeCompare(y[1])).map(x => x[1]), icons };
  };
  for (const a of areas) { const sm = stationsOf.get(a.id) ?? [], step = Math.max(1, Math.floor(sm.length / 24)); Object.assign(a, iconsOf(a, [...sm.filter((_, i) => i % step === 0)])); }

  // ---- which unit of each country's map each region holds: the region with most of its stations
  const cells = {};
  for (const iso of [...new Set(areas.map(a => a.country))].filter(Boolean)) {
    const us = units(iso); if (!us.length) continue;
    const tally = us.map(() => new Map());
    for (const x of st.values()) if (x.country === iso || (!x.country && areaMap.get(x.region)?.country === iso)) {
      const i = us.findIndex(u => inUnit(u, x.lon, x.lat)); if (i < 0) continue;
      tally[i].set(x.region, (tally[i].get(x.region) ?? 0) + 1);
    }
    cells[iso] = tally.map(t => { const best = [...t.entries()].sort((p, q) => q[1] - p[1] || p[0].localeCompare(q[0]))[0]; return best ? idx.get(best[0]) : -1; });
  }

  // ---- one file of stations and lines a country (the page loads only the countries in view)
  const files = {};
  for (const x of st.values()) { const c = x.country || areaMap.get(x.region)?.country; if (c) layer(c).stations.push(x); }
  for (const [c, l] of [...layers.entries()].sort((p, q) => p[0].localeCompare(q[0]))) {
    files[c] = {
      stations: l.stations.sort((p, q) => p.id.localeCompare(q.id)).flatMap(x => [Math.round(x.lat * 1e3) / 1e3, Math.round(x.lon * 1e3) / 1e3, x.kind, idx.get(x.region) ?? -1]),
      lines: l.lines.map(x => ({ t: x.tier, r: idx.get(x.region) ?? -1, p: x.points.flat() })),
    };
  }

  // ---- the trains each country has: units its operators run in the game (built patterns and the skeleton's)
  const units0 = new Map();
  const addUnit = (country, unit) => { if (country && unit) (units0.get(country) ?? units0.set(country, new Set()).get(country)).add(unit); };
  for (const p of net.patterns) addUnit(net.operators[p.service.operator]?.country, p.service.unit);
  if (sk) for (const p of sk.patterns) addUnit(sk.operators[p.operator]?.country, p.unit);

  // ---- the countries: built ones keep their scores; the rest are skeleton (or planned) with their shares
  const names = {}; try { for (const c of rd('src/data/coverage-map.json').countries) names[c.iso] = c.name; } catch { /* the backdrop is optional */ }
  const out = [];
  const isos = [...new Set([...countries.map(c => c.id), ...areas.map(a => a.country).filter(Boolean)])].sort();
  for (const code of isos) {
    const old = countries.find(c => c.id === code), mine = areas.filter(a => a.country === code);
    const first = mine[0];
    const lons = mine.map(a => a.lon), lats = mine.map(a => a.lat);
    const country = packs.find(p => p.depth === 0 && p.id === code.toLowerCase());
    out.push({
      ...(old ?? { id: code, name: rubric.countryNames[code] ?? names[code] ?? code, regions: [], planned: [] }),
      name: rubric.countryNames[code] ?? old?.name ?? names[code] ?? code,
      status: old?.status ?? (mine.length ? 'skeleton' : 'planned'),
      areas: mine.length, builtAreas: mine.filter(a => a.built).length,
      stations: mine.reduce((s, a) => s + a.stations, 0), builtStations: mine.reduce((s, a) => s + a.builtStations, 0), tramStops: mine.reduce((s, a) => s + a.tramStops, 0),
      lines: mine.reduce((s, a) => s + a.lines, 0), builtLines: mine.reduce((s, a) => s + a.builtLines, 0), tramLines: mine.reduce((s, a) => s + a.tramLines, 0),
      units: [...(units0.get(code) ?? [])].sort(),
      icons: country ? (country.data.icons ?? []).map(ic => [ic.id, ic.name, ic.kind, ic.ride?.length ? 1 : 0]) : [],
      bbox: first ? [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)].map(v => Math.round(v * 100) / 100) : null,
      shapes: has(`src/data/coverage-map/${code}.json`),
    });
  }

  // ---- what the hosted tiles cost against the plan (Supabase's free 1 GB): every line's tiles.json, and the next batch
  // in docs/ROADMAP.md's ranking
  const hosted = [];
  for (const d of list('src/data/regions', () => true)) if (has(`src/data/regions/${d}/tiles.json`)) { const t = rd(`src/data/regions/${d}/tiles.json`); hosted.push({ id: d, bytes: t.bytes || 0, gzip: t.gzip || 0 }); }
  hosted.sort((p, q) => q.bytes - p.bytes || p.id.localeCompare(q.id));
  const next = [];
  if (has('docs/ROADMAP.md')) {
    const text = readFileSync(join(root, 'docs/ROADMAP.md'), 'utf8'), at = text.indexOf('| Rank | Line | New km | Est. MB');
    if (at >= 0) for (const row of text.slice(at).split('\n').slice(2)) { const c = row.split('|').map(x => x.trim()); if (c.length < 6 || !/^\d+$/.test(c[1] ?? '')) break; next.push({ name: c[2], mb: Number(c[4]) }); }
  }
  const storage = { plan: 1073741824, bytes: hosted.reduce((s, h) => s + h.bytes, 0), gzip: hosted.reduce((s, h) => s + h.gzip, 0), lines: hosted, next: next.slice(0, 3), nextMb: Math.round(next.slice(0, 3).reduce((s, n) => s + n.mb, 0) * 10) / 10 };
  return { areas: areas.map(({ n, multi, ...a }) => a), cells, countries: out, files, storage };
}
/** A Google encoded polyline to [lat, lon]. */
function decode(s) {
  const out = []; let i = 0, lat = 0, lon = 0;
  const next = () => { let r = 0, sh = 0, b; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32); return r & 1 ? ~(r >> 1) : r >> 1; };
  while (i < s.length) { lat += next(); lon += next(); out.push([lat / 1e5, lon / 1e5]); }
  return out;
}

// the categories' scores, from each part's raw score, by the rubric's weights
function scoreOf(rubric, parts) {
  const categories = Object.entries(rubric.categories).map(([cid, cat]) => {
    const ps = Object.entries(cat.parts).map(([pid, def]) => ({ id: pid, weight: def.weight, score: Math.round(parts[pid].score), detail: parts[pid].detail, raw: parts[pid].score }));
    return { id: cid, weight: rubric.overall[cid], score: ps.reduce((s, p) => s + p.raw * p.weight, 0), parts: ps };
  });
  const overall = Math.round(categories.reduce((s, c) => s + c.score * c.weight, 0));
  for (const c of categories) { c.score = Math.round(c.score); for (const p of c.parts) { delete p.raw; delete p.weight; } delete c.weight; }
  return { overall, categories };
}

/** Writes the numbers (src/data/coverage.json, git-ignored: made at every build) and the stations and lines of each country
 *  (src/data/coverage/<ISO>.json, git-ignored: bigger, and rebuilt every time). */
export function write() {
  const { files, ...data } = build();
  writeFileSync(join(root, 'src/data/coverage.json'), JSON.stringify(data) + '\n');
  const dir = join(root, 'src/data/coverage'); rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  for (const [c, f] of Object.entries(files)) writeFileSync(join(dir, `${c}.json`), JSON.stringify(f) + '\n');
  return { ...data, files };
}

if (process.argv[1] && relative(process.argv[1], fileURLToPath(import.meta.url)) === '') {
  const d = write();
  for (const r of d.regions) console.log(`${r.name.padEnd(20)} ${String(r.overall).padStart(3)}%  ` + r.categories.map(c => `${c.id} ${c.score}`).join(' · '));
  for (const c of d.countries) console.log(`${c.name.padEnd(20)} ${c.overall === undefined ? c.status : c.overall + '%'}`);
  for (const p of d.planned) console.log(`${p.name.padEnd(20)} ${p.status}`);
}
