// Writing what tools/build-line.mjs builds into the network (src/data/network/), and keeping it there when
// tools/routes-to-network.mjs folds the route files in again: each line's record (data/lines/<id>.json) lists what it
// owns, and both tools keep those entries. Plain Node.
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/** Where corridors meet: one junction at each station two or more corridors of a region serve. */
export function junctionsOf(net) {
  const by = new Map();
  for (const [id, c] of Object.entries(net.corridors)) for (const p of new Set(Object.values(c.paths).flatMap(x => x.stations))) {
    const key = `${c.region}:${p}`; const l = by.get(key) ?? []; l.push(id); by.set(key, l);
  }
  // where trains run on from one corridor to the next (a pattern's `then`)
  const through = new Map();
  for (const p of net.patterns) { let prev = p.corridor; for (const t of p.then ?? []) { const key = `${net.corridors[t.corridor]?.region}:${t.from}`, l = through.get(key) ?? new Set(); l.add(`${prev}>${t.corridor}`); through.set(key, l); prev = t.corridor; } }
  const out = [];
  for (const [key, cs] of by) {
    if (cs.length < 2) continue;
    const p = key.slice(key.indexOf(':') + 1), th = [...(through.get(key) ?? [])].sort().map(x => x.split('>'));
    out.push({ id: p, place: p, corridors: cs, ...(th.length ? { through: th } : {}), note: `${net.places[p]?.name ?? p}: ${cs.length === 2 ? 'both' : 'these'} corridors' trains call here, so a passenger changes between them on foot${th.length ? `, and ${th.length === 1 ? 'a train runs' : 'trains run'} on from one to the next` : ''}.` });
  }
  return out;
}

/** The lines' records, each listing what it owns. */
export function lineRecords(root) {
  const dir = join(root, 'data/lines'); if (!existsSync(dir)) return [];
  return readdirSync(dir).filter(f => f.endsWith('.json')).sort().map(f => JSON.parse(readFileSync(join(dir, f), 'utf8')));
}

/** Carry the entries the lines own from one network index into another (the one routes-to-network just built). */
export function keepLines(root, from, to) {
  for (const rec of lineRecords(root)) {
    const o = rec.owns ?? {};
    if (o.region && from.regions[o.region]) to.regions[o.region] = from.regions[o.region];
    for (const [r, set] of Object.entries(o.tileSets ?? {})) if (to.regions[r]) { const m = new Set(to.regions[r].more ?? []); m.add(set); to.regions[r].more = [...m]; }
    for (const p of o.places ?? []) if (from.places[p]) to.places[p] = from.places[p];
    for (const c of o.corridors ?? []) if (from.corridors[c]) to.corridors[c] = from.corridors[c];
    const mine = p => (o.corridors ?? []).includes(p.corridor) || (o.patterns ?? []).includes(p.id);
    to.patterns = [...to.patterns.filter(p => !mine(p)), ...from.patterns.filter(mine)];
    for (const k of o.operators ?? []) if (from.operators[k]) to.operators[k] ??= from.operators[k];
    for (const k of o.units ?? []) if (from.units[k]) to.units[k] ??= from.units[k];
  }
  to.junctions = junctionsOf(to);
}

/** Write one line's output into the network: its region (new, or a tile set added to an existing one), places (new
 *  ones only: a place already there keeps its file), corridors, tracks and patterns; the junctions worked out again. */
export function writeLine(root, out) {
  const dir = join(root, 'src/data/network'), file = join(dir, 'network.json');
  const net = JSON.parse(readFileSync(file, 'utf8'));
  if (out.region.def) net.regions[out.region.id] = out.region.def;
  if (out.region.tileSet) { const r = net.regions[out.region.id]; const m = new Set(r.more ?? []); m.add(out.region.tileSet); r.more = [...m]; }
  for (const [id, p] of Object.entries(out.placeIndex)) net.places[id] = p;
  const cids = out.corridors.map(c => c.id);
  for (const c of out.corridors) net.corridors[c.id] = { name: c.name, region: c.region, ref: c.ref, paths: Object.fromEntries(Object.entries(c.paths).map(([k, p]) => [k, { stations: p.stations.map(s => s.place) }])), ...(out.corridors.length === 2 ? { twin: out.corridors.find(x => x !== c).id } : {}), ...(out.region.tileSet ? { tiles: out.region.tileSet } : {}), ...(c.mode ? { mode: c.mode } : {}) };
  // the lines' patterns after the rest, line by line in order of their ids, so the index is the same however often or in
  // whatever order the lines are built again
  net.patterns = [...net.patterns.filter(p => !cids.includes(p.corridor)), ...out.patterns];
  const lineOf = new Map(); for (const r of lineRecords(root)) for (const c of r.owns?.corridors ?? []) lineOf.set(c, r.id);
  for (const c of cids) lineOf.set(c, out.id);
  const rank = p => lineOf.has(p.corridor) ? lineOf.get(p.corridor) : '';
  net.patterns = net.patterns.map((p, i) => [p, i]).sort((a, b) => (rank(a[0]) < rank(b[0]) ? -1 : rank(a[0]) > rank(b[0]) ? 1 : a[1] - b[1])).map(([p]) => p);
  for (const [k, v] of Object.entries(out.operators)) net.operators[k] ??= v;
  for (const [k, v] of Object.entries(out.units)) net.units[k] ??= v;
  net.junctions = junctionsOf(net);
  for (const d of ['places', 'corridors', 'tracks']) mkdirSync(join(dir, d), { recursive: true });
  writeFileSync(file, JSON.stringify(net, null, 1) + '\n');
  for (const [id, p] of Object.entries(out.placeFiles)) writeFileSync(join(dir, 'places', id + '.json'), JSON.stringify(p) + '\n');
  for (const c of out.corridors) writeFileSync(join(dir, 'corridors', c.id + '.json'), JSON.stringify(c) + '\n');
  for (const t of out.tracks) writeFileSync(join(dir, 'tracks', t.corridor + '.json'), JSON.stringify(t) + '\n');
  return net;
}

/** The region's tile sets (other than the line's own) with a world square within `width` m of any of these tracks
 *  ([lat, lon] lists): what a journey on the line must load beside its own set. Squares are 1 km in the region's frame
 *  (tools/osm-to-world.mjs). */
export function setsShown(root, regionId, lineId, tracks, width, origin, toXZ) {
  const net = JSON.parse(readFileSync(join(root, 'src/data/network/network.json'), 'utf8')), region = net.regions[regionId], SQ = 1000;
  const want = new Set();
  for (const T of tracks) for (const [lat, lon] of T) { const p = toXZ(lat, lon, origin); for (let i = Math.floor((p.x - width) / SQ); i <= Math.floor((p.x + width) / SQ); i++) for (let j = Math.floor((p.z - width) / SQ); j <= Math.floor((p.z + width) / SQ); j++) want.add(`${i}_${j}`); }
  const out = [];
  for (const set of region.more ?? []) {
    if (set === lineId) continue;
    const man = join(root, 'src/data/regions', set, 'tiles.json'), dir = join(root, 'src/data/regions', set, 'world');
    const sq = existsSync(man) ? JSON.parse(readFileSync(man, 'utf8')).world ?? [] : existsSync(dir) ? readdirSync(dir).filter(f => f.endsWith('.txt')).map(f => f.slice(0, -4)) : [];
    if (sq.some(k => want.has(k))) out.push(set);
  }
  return out.sort();
}
