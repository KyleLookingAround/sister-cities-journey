// The coverage numbers: reads the repo's data (the network, the terrain and world tiles, the packs, the sound packs) and
// the rubric (src/data/coverage-rubric.json: what each score counts, its weight and its target), and writes
// src/data/coverage.json for the Coverage page (coverage.html). Plain Node, no clock, no network: the same files always give
// the same numbers (test/coverage.test.ts), so it runs at the start of every build (tools/build.mjs) and nothing in
// the output is kept by hand. Every score is rough: what the data has over a target, capped at 100.
//   node tools/coverage.mjs        writes src/data/coverage.json and prints the regions' percentages
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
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

    regions.push({ id, name: reg.name, country, lang, status: 'built', facts, ...scoreOf(rubric, parts) });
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

  // ---- the skeleton (tier 0, docs/decisions/ADR-2026-11-29-tiers.md): its stations and lines by region, beside what's built
  const skeleton = skeletonOf(net, rubric);

  return {
    // what each score counts (the rubric's words), once, for the page to read beside the scores
    categories: Object.entries(rubric.categories).map(([id, c]) => ({ id, label: c.label, weight: rubric.overall[id], parts: Object.entries(c.parts).map(([pid, d]) => ({ id: pid, label: d.label, weight: d.weight, how: d.how })) })),
    regions, planned, countries,
    places: placesOut, lines: linesOut, skeleton,
    sources: ['Map data © OpenStreetMap contributors (ODbL).', 'Country outlines: Natural Earth, public domain.'],
  };
}

/** The skeleton by region: its stations and lines (tier 0) beside the built ones there, the lines simplified for the
 *  map (one direction of each), and every skeleton station as a point. */
function skeletonOf(net, rubric) {
  const f = 'src/data/network/skeleton/index.json'; if (!has(f)) return null;
  const sk = rd(f), regs = new Map();
  // the index's station ids (one left out is its name's, as src/sim/skeleton.ts works it out), for the lines' stations
  const slugId = x => x.replace(/ß/g, 'ss').replace(/[æÆ]/g, 'ae').replace(/[øØ]/g, 'o').replace(/[œŒ]/g, 'oe').replace(/[đĐðÐ]/g, 'd').replace(/[łŁ]/g, 'l').replace(/ı/g, 'i').replace(/[þÞ]/g, 'th').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['\u2019]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const ids = sk.places.map(p => p[0] || slugId(p[1]));
  // each country's lines (a line over a border is in both files: once here)
  sk.corridors = { ...(sk.corridors ?? {}) }; sk.patterns = [...(sk.patterns ?? [])];
  const seenP = new Set(sk.patterns.map(p => p.id));
  for (const cc of Object.keys(sk.countries)) {
    const lf = `src/data/network/skeleton/lines/${cc}.json`; if (!has(lf)) continue;
    const l = rd(lf);
    for (const [id, c] of Object.entries(l.corridors)) sk.corridors[id] = { ...c, stations: (c.stations ?? [...(l.corridors[c.twin]?.stations ?? [])].reverse()).map(x => (typeof x === 'number' ? ids[x] : x)) };
    for (const p of l.patterns) if (!seenP.has(p.id)) { seenP.add(p.id); sk.patterns.push(p); }
  }
  const reg = id => { let r = regs.get(id); if (!r) { const b = net.regions[id], s = sk.regions[id]; r = { id, name: b?.name ?? s?.name ?? id, country: s?.country ?? (b ? 'GB' : ''), stations: 0, corridors: 0, km: 0, patterns: 0, builtStations: 0, builtCorridors: 0 }; regs.set(id, r); } return r; };
  for (const [, , , , region] of sk.places) reg(region).stations++;
  const onSkeleton = new Set(Object.values(sk.corridors).flatMap(c => c.stations));
  for (const [id, p] of Object.entries(net.places)) if (regs.has(p.region) || onSkeleton.has(id)) reg(p.region).builtStations++;
  for (const c of Object.values(net.corridors)) if (regs.has(c.region)) reg(c.region).builtCorridors++;
  // the track once: services share it, so each line is cut where it runs over track already drawn (cells of about
  // 500 m), and the network's length is what's drawn
  const lines = [], cells = new Set(), bodies = new Map(), cellOf = ([a, o]) => `${Math.round(a * 220)},${Math.round(o * 140)}`;
  for (const [id, c] of Object.entries(sk.corridors)) {
    const r = reg(c.region); r.corridors++;
    const bf = c.file ?? c.region;
    let b = bodies.get(bf); if (!b) { b = has(`src/data/network/skeleton/regions/${bf}.json`) ? rd(`src/data/network/skeleton/regions/${bf}.json`) : { corridors: {} }; bodies.set(bf, b); }
    // (a line run the other way by rule is the same track as the one it reverses)
    const body = b.corridors[id]; if (!body?.line) continue;
    const pts = decode(body.line), dense = [];
    pts.forEach((p, i) => { if (i) { const q = pts[i - 1], n = Math.ceil(metres(q, p) / 250); for (let k = 1; k < n; k++) dense.push([q[0] + (p[0] - q[0]) * k / n, q[1] + (p[1] - q[1]) * k / n]); } dense.push(p); });
    let run = [];
    const flush = () => { if (run.length > 1) { r.km += lengthKm(run); lines.push({ region: c.region, points: simplify(run, 0.004).map(([a, o]) => [Math.round(a * 1e3) / 1e3, Math.round(o * 1e3) / 1e3]) }); } run = []; };
    const mine = new Set();
    for (const p of dense) { const k = cellOf(p); mine.add(k); if (cells.has(k)) { if (run.length) { run.push(p); flush(); } continue; } run.push(p); }
    flush(); for (const k of mine) cells.add(k);
  }
  for (const p of sk.patterns) { const c = sk.corridors[p.corridor]; if (c) reg(c.region).patterns++; }
  const regions = [...regs.values()].map(r => ({ ...r, km: Math.round(r.km) })).sort((a, b) => a.country.localeCompare(b.country) || a.name.localeCompare(b.name));
  // and by country: its regions' sums
  const countries = [...new Set(regions.map(r => r.country))].filter(Boolean).sort().map(id => {
    const rs = regions.filter(r => r.country === id), sum = k => rs.reduce((a, r) => a + r[k], 0);
    return { id, name: rubric.countryNames[id] || id, stations: sum('stations'), corridors: sum('corridors'), km: sum('km'), patterns: sum('patterns'), regions: rs.length };
  });
  return {
    countries,
    totals: { stations: sk.places.length, corridors: Object.keys(sk.corridors).length, patterns: sk.patterns.length, km: regions.reduce((s, r) => s + r.km, 0), regions: regions.length },
    regions, lines, places: sk.places.map(p => [Math.round(p[2] * 1e3) / 1e3, Math.round(p[3] * 1e3) / 1e3]),
    how: rubric.skeletonNote ?? '',
  };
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

export function write() {
  const data = build();
  writeFileSync(join(root, 'src/data/coverage.json'), JSON.stringify(data) + '\n');
  return data;
}

if (process.argv[1] && relative(process.argv[1], fileURLToPath(import.meta.url)) === '') {
  const d = write();
  for (const r of d.regions) console.log(`${r.name.padEnd(20)} ${String(r.overall).padStart(3)}%  ` + r.categories.map(c => `${c.id} ${c.score}`).join(' · '));
  for (const c of d.countries) console.log(`${c.name.padEnd(20)} ${c.overall === undefined ? c.status : c.overall + '%'}`);
  for (const p of d.planned) console.log(`${p.name.padEnd(20)} ${p.status}`);
}
