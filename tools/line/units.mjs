// The units of the built lines' trains again by rule (tools/line/core.mjs unitFor): OSM's route tags, the line's own
// data (a line's `units`), the operator's row, else the labelled generic stand-in. For the patterns the route builder
// and tools/line/through.mjs made (those with an OSM relation, or a by-rule timetable), in src/data/network/network.json
// and those set aside in data/lines/_through.json; the hand-written ones (the Stockport slice's) keep the unit their
// notes give. A pattern's times stay as they are (they were run from the old unit's speed and acceleration: a line
// built again times them from the new one).
//
//   node tools/line/units.mjs [--write]      lists what changes; --write writes it
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unitFor, unitEntry, pathWired } from './core.mjs';
import { lineRecords } from './network.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const netFile = join(root, 'src/data/network/network.json'), thrFile = join(root, 'data/lines/_through.json');
const net = JSON.parse(readFileSync(netFile, 'utf8')), thr = JSON.parse(readFileSync(thrFile, 'utf8'));
const recs = lineRecords(root).filter(r => r.id !== '_through');
const lineOf = new Map(); for (const r of recs) for (const c of r.owns?.corridors ?? []) lineOf.set(c, r);
const relKind = new Map(); for (const r of recs) for (const rel of r.relations ?? []) relKind.set(rel.id, rel.kind);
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
  const note = OLD.reduce((n, rx) => n.replace(rx, u.why), sv.note).replace(/(No unit known|The line's own unit|The unit from memory of what|OSM's route relation names it|The generic high-speed train)[^]*$/, m => OLD.some(rx => rx.test(sv.note)) ? m : u.why);
  Object.assign(sv, { unit: u.unit, cars: u.cars, unitFrom: u.from, note });
  if (!net.units[u.unit]) {
    net.units[u.unit] = unitEntry(u);
    const owner = lineOf.get(p.corridor); if (owner && !recs.some(r => r.owns?.units?.includes(u.unit))) (owner.owns.units ??= []).push(u.unit), owner.__dirty = true;
  }
  (was !== u.unit ? changed : kept).push({ id: p.id, where, op: sv.operator, was, now: u.unit, from: u.from });
}
for (const p of net.patterns) redo(p, 'network');
for (const p of thr.aside ?? []) redo(p, 'aside');
const by = {}; for (const c of changed) { const k = `${c.op}: ${c.was} → ${c.now} (${c.from})`; by[k] = (by[k] ?? 0) + 1; }
console.log(`${changed.length} patterns change unit, ${kept.length} keep theirs (by rule now, their source noted):`);
for (const [k, n] of Object.entries(by).sort((a, b) => b[1] - a[1])) console.log(`  ${n} × ${k}`);
if (process.argv.includes('--list')) for (const c of changed) console.log(`  ${c.where} ${c.id}: ${c.was} → ${c.now}`);
if (!process.argv.includes('--write')) process.exit(0);
writeFileSync(netFile, JSON.stringify(net, null, 1) + '\n');
writeFileSync(thrFile, JSON.stringify(thr, null, 1) + '\n');
for (const r of recs) if (r.__dirty) { delete r.__dirty; writeFileSync(join(root, 'data/lines', `${r.id}.json`), JSON.stringify(r, null, 1) + '\n'); }
