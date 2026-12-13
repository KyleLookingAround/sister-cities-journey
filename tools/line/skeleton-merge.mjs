// Countries added to the skeleton already written, without building it again (tools/build-network.mjs --add; the
// countries workflow, .github/workflows/countries.yml): the skeleton's stations stand in the build as built places, and
// what it writes for the new countries (in data/raw/skeleton-add/) is merged into src/data/network/skeleton/. Nothing of
// the countries already there is read from OpenStreetMap again, and the stations' places in the index don't move, so
// every file already written stays right.
//
//    fixedStations(sk, net)          the skeleton's stations as built places (into net.places and net.regions) and as
//                                    stations for the build's stop matching
//    boxOf(stations, pad)            the stations' bounds, padded (degrees)
//    mergeAdded(add, sk, ccs)        the new countries' index, lines, places, line bodies and platforms into the skeleton
import { existsSync, readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const read = f => JSON.parse(readFileSync(f, 'utf8'));
const write = (f, v) => writeFileSync(f, JSON.stringify(v) + '\n');
const M = 111320, dist = (a, b) => Math.hypot((b[0] - a[0]) * M, (b[1] - a[1]) * M * Math.cos(a[0] * Math.PI / 180));

/** The skeleton's station ids in its index's order, by the builder's own rule ('' for the name's own, slugged). */
function idsOf(idx, slug) { return idx.stations.map(s => s[0] || slug(s[1])); }

/** The skeleton's stations as built places: each into net.places (name, position, region, language) with its region
 *  into net.regions (with its country), and as a station of the build's (built, so it's never written again). */
export function fixedStations(sk, net, slug) {
  const idx = read(join(sk, 'index.json')), ids = idsOf(idx, slug), pos = new Map();
  for (const f of readdirSync(join(sk, 'places'))) for (const [k, lat, lon, code, st] of read(join(sk, 'places', f)).places) if (!pos.has(k)) pos.set(k, { lat, lon, code, st });
  const out = [];
  idx.stations.forEach((s, k) => {
    const id = ids[k], region = idx.regionIds[s[2]], r = idx.regions[region] ?? net.regions[region], cc = r?.country ?? idx.regions[region]?.country;
    if (!region || !cc || net.places[id]) return;
    const p = pos.get(k) ?? { lat: s[3], lon: s[4], code: '' }, lang = idx.countries[cc]?.lang ?? 'en-GB';
    net.regions[region] ??= { name: r.name, country: cc, origin: r.origin, skeleton: true };
    net.places[id] = { name: s[1], lat: p.lat, lon: p.lon, region, lang, kind: 'station', skeleton: true };
    out.push({ id, built: true, fixed: true, name: s[1], lat: p.lat, lon: p.lon, region, regionName: r.name, cc, area: region, areaName: r.name, code: p.code ?? '',
      alt: s[5] ?? [], osm: `skeleton/${id}`, keyName: slug(s[1]), rank: 2e6, settlement: p.st?.length ? p.st : null });
  });
  return out;
}

/** Every skeleton station's id, those in the built network's regions too (which fixedStations leaves to it), so a new
 *  station never takes one: a Fairfield in Connecticut beside Manchester's. */
export function skeletonIds(sk, slug) { return idsOf(read(join(sk, 'index.json')), slug); }

/** The bounds of a list of stations, padded by `pad` degrees: [lat0, lon0, lat1, lon1]. */
export function boxOf(stations, pad) {
  const b = [90, 180, -90, -180];
  for (const s of stations) if (!s.built) { b[0] = Math.min(b[0], s.lat); b[1] = Math.min(b[1], s.lon); b[2] = Math.max(b[2], s.lat); b[3] = Math.max(b[3], s.lon); }
  return [b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad];
}

/** The new countries (written by the build into `add`) merged into the skeleton in `sk`. */
export function mergeAdded(add, sk, ccs, slug) {
  const E = read(join(sk, 'index.json')), A = read(join(add, 'index.json')), base = E.stations.length;
  // its regions, then its stations after the skeleton's (their places in the index are the files' references)
  const rIx = new Map();
  A.regionIds.forEach((r, i) => { if (!E.regions[r] && A.regions[r]) { E.regions[r] = A.regions[r]; } let j = E.regionIds.indexOf(r); if (j < 0) { E.regionIds.push(r); j = E.regionIds.length - 1; } rIx.set(i, j); });
  for (const s of A.stations) { const t = [...s]; t[2] = rIx.get(s[2]) ?? -1; E.stations.push(t); }
  const at = k => (typeof k === 'number' ? base + k : k);
  // its countries, their links both ways, what its trains only pass, the operators, units and announcements
  for (const cc of ccs) if (A.countries[cc]) E.countries[cc] = A.countries[cc];
  for (const [cc, c] of Object.entries(A.countries)) for (const o of c.links ?? []) if (E.countries[o]) E.countries[o].links = [...new Set([...(E.countries[o].links ?? []), cc])].sort();
  for (const cc of ccs) if (E.countries[cc]) E.countries[cc].links = [...new Set(E.countries[cc].links ?? [])].sort();
  E.passed = [...new Set([...E.passed, ...A.passed])].sort();
  E.areas = { ...E.areas, ...A.areas };
  for (const k of ['operators', 'units', 'announce']) E[k] = Object.fromEntries(Object.entries({ ...E[k], ...A[k] }).sort((a, b) => a[0].localeCompare(b[0])));
  E.note = E.note.replace(/of (.*?), by tools/, (m, list) => `of ${[...new Set([...list.split(', '), ...ccs])].join(', ')}, by tools`);

  // the lines files: the new countries' new, a neighbour's with the lines over its border added (a line or train of an
  // id the skeleton already has renamed; a relation it already has kept as it is unless the new one calls at more)
  const existingOsm = new Map(), existingIds = new Set(), existingPats = new Set();
  const stOf = (L, c) => c.stations ?? L.corridors[c.twin]?.stations ?? [];
  for (const f of readdirSync(join(sk, 'lines'))) { const L = read(join(sk, 'lines', f)); for (const [id, c] of Object.entries(L.corridors)) { existingIds.add(id); if (c.osm !== undefined) existingOsm.set(c.osm, { id, n: stOf(L, c).length }); } for (const p of L.patterns) existingPats.add(p.id); }
  const idRen = new Map(), drop = new Set(), replaced = new Set();
  const Afiles = readdirSync(join(add, 'lines')).map(f => [f, read(join(add, 'lines', f))]);
  // (a line all of whose stations the skeleton has already is its own line, from a relation over the border)
  const allOld = (L, c) => { const st = stOf(L, c); return st.length > 0 && st.every(x => typeof x === 'string'); };
  // (a renamed line's new id taken by no other: the skeleton's, the build's own, or another renamed)
  const taken = new Set([...existingIds, ...Afiles.flatMap(([, L]) => Object.keys(L.corridors))]);
  const wasOf = new Map();
  for (const [, L] of Afiles) for (const [id, c] of Object.entries(L.corridors)) {
    // (a relation the skeleton has replaced where the new one calls at more, as a country built again under a new rule
    // does: Genova to La Spezia, now on to La Spezia; else left out)
    const was = c.osm !== undefined ? existingOsm.get(c.osm) : undefined;
    if (was) { wasOf.set(id, was.id); if (stOf(L, c).length > was.n) replaced.add(was.id); else drop.add(id); }
    else if (allOld(L, c)) drop.add(id);
  }
  // (a line's two directions replaced together: the one without stations of its own reads them from its twin)
  for (const [, L] of Afiles) for (const [id, c] of Object.entries(L.corridors)) {
    if (!c.twin) continue;
    const a = wasOf.get(id), b = wasOf.get(c.twin);
    if ((a && replaced.has(a)) || (b && replaced.has(b))) for (const [n, o] of [[id, a], [c.twin, b]]) { if (o) replaced.add(o); drop.delete(n); }
  }
  for (const f of readdirSync(join(sk, 'lines'))) for (const [id, c] of Object.entries(read(join(sk, 'lines', f)).corridors)) if (c.twin && replaced.has(c.twin)) replaced.add(id);
  for (const [, L] of Afiles) for (const id of Object.keys(L.corridors)) {
    if (drop.has(id)) continue;
    if (existingIds.has(id) && !replaced.has(id)) { let n = 2; while (taken.has(`${id}-${n}`)) n++; idRen.set(id, `${id}-${n}`); taken.add(`${id}-${n}`); }
  }
  const nid = id => idRen.get(id) ?? id;
  // (a replaced line gone from every lines file that has it, its trains too: a line over a border is in each)
  const gonePats = new Set();
  if (replaced.size) for (const f of readdirSync(join(sk, 'lines'))) {
    const L = read(join(sk, 'lines', f)); if (!Object.keys(L.corridors).some(id => replaced.has(id))) continue;
    for (const r of replaced) delete L.corridors[r];
    L.patterns = L.patterns.filter(p => { if (!replaced.has(p.corridor)) return true; gonePats.add(p.id); return false; });
    write(join(sk, 'lines', f), L);
  }
  // the line bodies: a file of the build's whose name the skeleton already has is renamed, the lines naming it after
  const ren = new Map();
  for (const f of readdirSync(join(add, 'regions'))) {
    const name = f.replace(/\.json$/, ''); let to = name;
    for (let k = 1; existsSync(join(sk, 'regions', `${to}.json`)); k++) to = `${name}-${ccs.join('').toLowerCase()}${k > 1 ? k : ''}`;
    const body = read(join(add, 'regions', f)); body.region = to;
    // (its lines by their ids in the skeleton: a renamed one's new id, and the reverse it names)
    const all = Object.entries(body.corridors ?? {}), kept = new Set(all.filter(([id]) => !drop.has(id)).flatMap(([id, c]) => [id, ...(c?.reverse ? [c.reverse] : [])]));
    // (a dropped line's body left out, unless a kept one is its reverse)
    body.corridors = Object.fromEntries(all.filter(([id]) => kept.has(id)).map(([id, c]) => [nid(id), c && typeof c === 'object' && 'reverse' in c ? { ...c, reverse: nid(c.reverse) } : c])); write(join(sk, 'regions', `${to}.json`), body); if (to !== name) ren.set(name, to);
  }
  const fix = c => ({ ...c, ...(c.stations ? { stations: c.stations.map(at) } : {}), ...(c.twin ? { twin: nid(c.twin) } : {}), ...(ren.has(c.file ?? c.region) ? { file: ren.get(c.file ?? c.region) } : {}) });
  for (const [f, L] of Afiles) {
    const corridors = Object.fromEntries(Object.entries(L.corridors).filter(([id]) => !drop.has(id)).map(([id, c]) => [nid(id), fix(c)]));
    const patterns = L.patterns.filter(p => !drop.has(p.corridor)).map(p => ({ ...p, corridor: nid(p.corridor), id: existingPats.has(p.id) && !gonePats.has(p.id) ? `${p.id}-${ccs.join('').toLowerCase()}` : p.id }));
    const file = join(sk, 'lines', f);
    if (existsSync(file)) {
      const old = read(file);
      for (const r of replaced) delete old.corridors[r];
      old.corridors = { ...old.corridors, ...corridors };
      old.patterns = [...old.patterns.filter(p => !replaced.has(p.corridor)), ...patterns].sort((a, b) => a.id.localeCompare(b.id));
      write(file, old);
    } else write(file, { ...L, corridors, patterns });
  }
  // the places files: the new countries', and a neighbour's with the stations over its border its new lines call at
  for (const f of readdirSync(join(add, 'places'))) {
    const P = read(join(add, 'places', f)), places = P.places.map(([k, ...r]) => [at(k), ...r]), file = join(sk, 'places', f);
    if (existsSync(file)) { const old = read(file), have = new Set(old.places.map(p => p[0])); old.places = [...old.places, ...places.filter(p => !have.has(p[0]))].sort((a, b) => a[0] - b[0]); write(file, old); }
    else write(file, { ...P, places });
  }
  // the platforms: the new stations' by their places in the index, into their regions' files
  mkdirSync(join(sk, 'platforms'), { recursive: true });
  if (existsSync(join(add, 'platforms'))) for (const f of readdirSync(join(add, 'platforms'))) {
    const P = read(join(add, 'platforms', f)), stations = Object.fromEntries(Object.entries(P.stations).map(([k, v]) => [String(base + Number(k)), v])), file = join(sk, 'platforms', f);
    if (existsSync(file)) { const old = read(file); old.stations = { ...old.stations, ...stations }; write(file, old); } else write(file, { ...P, stations });
  }
  // the parts no train joins to the rest, again: the skeleton's as they were, joined by the new lines and by a walk of a
  // kilometre between stations (the planner's rule)
  const ids = idsOf(E, slug), parent = new Map(), find = x => { let r = x; while (parent.has(r) && parent.get(r) !== r) r = parent.get(r); parent.set(x, r); return r; };
  const join2 = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); };
  const inPart = new Set(E.parts.flat());
  for (const p of E.parts) for (let i = 1; i < p.length; i++) join2(p[0], p[i]);
  const passedSet = new Set(E.passed), main = ids.slice(0, base).find(id => !inPart.has(id) && !passedSet.has(id)); if (main) for (const id of ids.slice(0, base)) if (!inPart.has(id)) join2(main, id);
  const posOf = new Map(); for (const f of readdirSync(join(sk, 'places'))) for (const [k, lat, lon] of read(join(sk, 'places', f)).places) posOf.set(ids[k], [lat, lon]);
  const named = k => (typeof k === 'number' ? ids[base + k] : k);
  // (by the places its trains call at, as the build joins them: a line passing a station without a stop joins nothing)
  for (const [, L] of Afiles) for (const p of L.patterns ?? []) { const c = L.corridors[p.corridor], cs = c?.stations ?? (c?.twin ? [...(L.corridors[c.twin]?.stations ?? [])].reverse() : []); const st = p.calls.map(k => named(cs[k[0]])).filter(x => x !== undefined); st.forEach(find); for (let i = 1; i < st.length; i++) join2(st[i - 1], st[i]); }
  const fresh = ids.slice(base);
  for (const a of fresh) { const pa = posOf.get(a); if (!pa || !parent.has(a)) continue; for (const [b, pb] of posOf) if (b !== a && parent.has(b) && Math.abs(pb[0] - pa[0]) < 0.01 && dist(pa, pb) <= 1000) join2(a, b); }
  const comps = new Map(); for (const id of parent.keys()) { const r = find(id); (comps.get(r) ?? comps.set(r, []).get(r)).push(id); }
  E.parts = [...comps.values()].sort((a, b) => b.length - a.length).slice(1).map(c => c.sort());
  write(join(sk, 'index.json'), E);
  console.log(`merged ${ccs.join(', ')}: ${A.stations.length} stations, ${Afiles.length} lines files, ${drop.size} lines the skeleton has, ${replaced.size} replaced, ${idRen.size} renamed; ${E.parts.length} parts apart`);
}
