// The units of the built lines' trains again by rule (tools/line/core.mjs unitFor): OSM's route tags, the line's own
// data (a line's `units`), the operator's row, else the labelled generic stand-in. For the patterns the route builder
// and tools/line/through.mjs made (those with an OSM relation, or a by-rule timetable), in src/data/network/network.json
// and those set aside in data/lines/_through.json; the hand-written ones (the Stockport slice's) keep the unit their
// notes give. Each pattern's run times again from its unit (its top speed and acceleration), by the rules that made them
// (core.mjs make() for a line's own trains, condensed where they were; through.mjs for those over several lines), the
// minute each leaves kept. (test/unit-rule.test.ts checks these are the builders' rules: a line's trains as built come
// out with the times they have.)
//
//   node tools/line/units.mjs [--write] [--list]     lists what changes; --write writes it
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { register } from 'tsx/esm/api';
import { unitFor, unitEntry, pathWired, runTimes, routeKind, farApartWith, intercityOnBoard } from './core.mjs';
register();
const { Condensed } = await import('../../src/sim/condense.ts');
const { Track } = await import('../../src/sim/route.ts');
import { lineRecords } from './network.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const netFile = join(root, 'src/data/network/network.json'), thrFile = join(root, 'data/lines/_through.json');
const net = JSON.parse(readFileSync(netFile, 'utf8')), thr = JSON.parse(readFileSync(thrFile, 'utf8'));
const recs = lineRecords(root).filter(r => r.id !== '_through');
const lineOf = new Map(); for (const r of recs) for (const c of r.owns?.corridors ?? []) lineOf.set(c, r);
// each relation's kind by the builder's rule (routeKind), again: a regional train between places far apart is an
// intercity (only ever up), its places found by name in the network's own places, else the skeleton's stations in its line's country
const skIdx = JSON.parse(readFileSync(join(root, 'src/data/network/skeleton/index.json'), 'utf8'));
const placeAt = (name, cc) => {
  const q = Object.values(net.places).find(x => x.name === name && x.lat !== undefined); if (q) return [q.lat, q.lon];
  const p = skIdx.stations.find(x => x[1] === name && skIdx.regions[skIdx.regionIds[x[2]]]?.country === cc); return p ? [p[3], p[4]] : null;
};
const relKind = new Map(), kindsChanged = [];
for (const r of recs) for (const rel of r.relations ?? []) {
  // (only ever up to an intercity: the record keeps a few of OSM's tags, so a fast or intercity kind they gave stays)
  const k = rel.kind === 'regional' ? routeKind(rel, farApartWith(n => placeAt(n, r.country))) === 'long' ? 'long' : rel.kind : rel.kind;
  if (k !== rel.kind) { kindsChanged.push(`${r.id} ${rel.id} ${rel.name ?? ''}: ${rel.kind} → ${k}`); rel.kind = k; r.__dirty = true; }
  relKind.set(rel.id, rel.kind);
}
// OSM's tags for the relations, where the raw store has them (tools/rawstore.mjs; the builder's own cache)
const tagsFile = join(root, 'build/reltags.json'), relTags = existsSync(tagsFile) ? JSON.parse(readFileSync(tagsFile, 'utf8')) : {};
const corridor = id => { const f = join(root, 'src/data/network/corridors', `${id}.json`); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null; };
const cache = new Map(), cor = id => { if (!cache.has(id)) cache.set(id, corridor(id)); return cache.get(id); };

// the sentence each builder wrote about the unit, which the new one replaces
const OLD = [/The unit is by the line's type \(electrified or not, regional or fast\), from memory of what runs on such lines in the country, not checked for this line\./, /The unit from memory of what the operator runs\./];
const KIND = { 'high-speed': 'fast', intercity: 'long', stopping: 'regional', regional: 'regional', metre: 'regional' };
const changed = [], kept = [];
function redo(p, where) {
  const sv = p.service; if (!sv || !OLD.some(rx => rx.test(sv.note ?? '')) && !sv.unitFrom) return;
  const cs = [p.corridor, ...(p.then ?? []).map(t => t.corridor)], files = cs.map(cor);
  if (files.some(f => !f)) return;
  const paths = files.map((f, i) => f.paths[i ? p.then[i - 1].path : p.path] ?? f.paths[f.ref]);
  const wired = paths.every(pathWired), highSpeed = paths.some(pa => (pa.speeds ?? []).some(([, v]) => v >= 155));
  const kind = (p.relation && relKind.get(p.relation)) ?? KIND[sv.kind] ?? 'regional';
  const u = unitFor({ op: sv.operator, kind, wired, gauge: Math.min(...files.map(f => f.gauge ?? 1435)), tags: relTags[p.relation], relation: p.relation, lines: [...new Set(cs.map(c => lineOf.get(c)).filter(Boolean))], highSpeed });
  const was = sv.unit;
  // (a train the rule moves onto its operator's intercity row is an intercity on board too: intercityOnBoard)
  if (kind === 'long' && intercityOnBoard(sv.operator, u) && (sv.kind === 'regional' || sv.kind === 'stopping')) sv.kind = 'intercity';
  const note = OLD.reduce((n, rx) => n.replace(rx, u.why), sv.note).replace(/(No unit known|The line's own unit|The unit from memory of what|OSM's route relation names it|The generic high-speed train)[^]*$/, m => OLD.some(rx => rx.test(sv.note)) ? m : u.why);
  Object.assign(sv, { unit: u.unit, cars: u.cars, unitFrom: u.from, note });
  if (!net.units[u.unit]) {
    net.units[u.unit] = unitEntry(u);
    const owner = lineOf.get(p.corridor); if (owner && !recs.some(r => r.owns?.units?.includes(u.unit))) (owner.owns.units ??= []).push(u.unit), owner.__dirty = true;
  }
  (was !== u.unit ? changed : kept).push({ id: p.id, where, op: sv.operator, was, now: u.unit, from: u.from });
  retime(p, u, paths, files, where);
}

/** The pattern's times from its unit, by the rule that made them; how many minutes its run changes, in `retimed`. */
const retimed = [];
function retime(p, u, paths, files, where) {
  const through = /through\.mjs/.test(p.timesNote ?? ''), calls = p.calls, mins = [{ dep: 0 }];
  if (!through) {
    if (p.then?.length) return;
    const P = paths[0], at = calls.map(c => P.stations.find(s => s.place === c.place)?.at);
    if (at.some(a => a === undefined)) return;
    // (the dwell as the builder gave it: a minute at a bigger station, where the train leaves a minute after it arrives)
    const st = calls.map((c, i) => ({ at: at[i], place: c.place, dwell: i === calls.length - 1 ? 0 : c.dep - (c.arr ?? c.dep) >= 1 ? 60 : 30 }));
    let condensed = null;
    if (p.condense) {
      const called = new Set(calls.map(c => c.place)), L = new Track(P.track, net.regions[files[0].region]?.origin ?? { lat: P.track[0][0], lon: P.track[0][1] }).length;   // (measured in its region's frame, as the builder does)
      condensed = new Condensed(files[0].features ?? [], at, P.stations.filter(s => !called.has(s.place) && s.at > at[0] && s.at < at[at.length - 1]).map(s => s.at), L);
      if (!condensed.active) condensed = null;
    }
    const times = runTimes(st, P.speeds, u, condensed);
    st.forEach((s, k) => {
      if (!k) return;
      const arr = Math.max(Math.ceil((times[k] - 10) / 60), (mins[k - 1].dep ?? 0) + 1);
      mins.push({ arr, ...(k < st.length - 1 ? { dep: arr + (s.dwell >= 60 ? 1 : 0) } : {}) });
    });
  } else {
    // each corridor's stretch on its own path, from the call it starts at (or the junction it runs through) to the next
    const segs = [{ path: paths[0], from: 0, join: null }, ...(p.then ?? []).map((t, k) => ({ path: paths[k + 1], from: t.call, join: t.from }))];
    segs.forEach((g, k) => { const nx = segs[k + 1]; g.pass = !!g.join && calls[g.from]?.place !== g.join; g.to = nx ? (nx.join && calls[nx.from]?.place !== nx.join ? nx.from - 1 : nx.from) : calls.length - 1; });
    let t0 = 0;
    for (const [k, g] of segs.entries()) {
      const next = segs[k + 1];
      const pts = [...(g.pass ? [{ place: g.join, n: -1 }] : []), ...calls.slice(g.from, g.to + 1).map((c, i) => ({ place: c.place, n: g.from + i })), ...(next?.pass ? [{ place: next.join, n: -1 }] : [])];
      const here = pts.map(x => g.path.stations.find(s => s.place === x.place));
      if (here.some(s => !s)) return;
      const st = here.map((s, i) => ({ at: s.at, dwell: i === here.length - 1 || pts[i].n < 0 ? 0 : (s.platform ? 45 : 30) }));
      const times = runTimes(st, g.path.speeds, u);
      pts.forEach((x, i) => {
        if (x.n < 0 || i === 0) return;
        const before = mins.slice(0, x.n).reverse().find(Boolean) ?? { dep: 0 };
        const arr = Math.max(Math.ceil((t0 + times[i] - 10) / 60), (before.dep ?? before.arr ?? 0) + 1);
        mins[x.n] = { arr, ...(x.n < calls.length - 1 ? { dep: arr + (st[i].dwell >= 45 ? 1 : 0) } : {}) };
      });
      t0 = next?.pass ? t0 + times[times.length - 1] : (mins[g.to].dep ?? mins[g.to].arr) * 60;
    }
  }
  if (mins.length !== calls.length || mins.some(m => !m)) return;
  const end = c => c.arr ?? c.dep, d = end(mins[mins.length - 1]) - end(calls[calls.length - 1]);
  if (calls.every((c, i) => c.arr === mins[i].arr && c.dep === mins[i].dep)) return;
  calls.forEach((c, i) => { if (i) { c.arr = mins[i].arr; if (mins[i].dep !== undefined) c.dep = mins[i].dep; else delete c.dep; } });
  retimed.push({ id: p.id, where, unit: u.unit, d, run: end(mins[mins.length - 1]) });
}
for (const p of net.patterns) redo(p, 'network');
for (const p of thr.aside ?? []) redo(p, 'aside');
console.log(`${kindsChanged.length} relations change kind by rule`); if (process.argv.includes('--list')) for (const k of kindsChanged) console.log(`  ${k}`);
const by = {}; for (const c of changed) { const k = `${c.op}: ${c.was} → ${c.now} (${c.from})`; by[k] = (by[k] ?? 0) + 1; }
console.log(`${changed.length} patterns change unit, ${kept.length} keep theirs (by rule now, their source noted):`);
for (const [k, n] of Object.entries(by).sort((a, b) => b[1] - a[1])) console.log(`  ${n} × ${k}`);
if (process.argv.includes('--list')) for (const c of changed) console.log(`  ${c.where} ${c.id}: ${c.was} → ${c.now}`);
console.log(`${retimed.length} retimed from their units, ${retimed.filter(r => r.d).length} of them a minute or more longer or shorter end to end:`);
if (process.argv.includes('--list')) for (const r of retimed) if (r.d) console.log(`  ${r.where} ${r.id} (${r.unit}): ${r.d > 0 ? '+' : ''}${r.d} min, ${r.run} min in all`);

if (!process.argv.includes('--write')) process.exit(0);
writeFileSync(netFile, JSON.stringify(net, null, 1) + '\n');
writeFileSync(thrFile, JSON.stringify(thr, null, 1) + '\n');
for (const r of recs) if (r.__dirty) { delete r.__dirty; writeFileSync(join(root, 'data/lines', `${r.id}.json`), JSON.stringify(r, null, 1) + '\n'); }
