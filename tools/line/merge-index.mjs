#!/usr/bin/env node
// Fold lines just built into the committed network index with the smallest change: their regions' tile sets, places,
// corridors, patterns (appended after the rest, in the order given), operators and units, and the junctions worked out
// again, leaving every other entry where it was. For a branch built beside others' work, so the index's diff is only the
// lines' own and merges cleanly.
//    node tools/line/merge-index.mjs <built network.json> <line id>...   (BASE_REF=<ref>: fold into that ref's index, not HEAD's)
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { junctionsOf } from './network.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const [builtFile, ...lines] = process.argv.slice(2);
const built = JSON.parse(readFileSync(builtFile, 'utf8'));
const base = JSON.parse(execFileSync('git', ['show', `${process.env.BASE_REF ?? 'HEAD'}:src/data/network/network.json`], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 }));
for (const id of lines) {
  const rec = JSON.parse(readFileSync(join(root, 'data/lines', id + '.json'), 'utf8')), o = rec.owns;
  if (o.region) base.regions[o.region] = built.regions[o.region];
  for (const [r, set] of Object.entries(o.tileSets ?? {})) { const m = base.regions[r].more ?? []; if (!m.includes(set)) m.push(set); base.regions[r].more = m; }
  for (const p of o.places) base.places[p] = built.places[p];
  for (const c of o.corridors) base.corridors[c] = built.corridors[c];
  base.patterns = [...base.patterns.filter(p => !o.corridors.includes(p.corridor)), ...built.patterns.filter(p => o.corridors.includes(p.corridor))];
  for (const k of o.operators) base.operators[k] ??= built.operators[k];
  for (const k of o.units) base.units[k] ??= built.units[k];
}
base.junctions = junctionsOf(base);
writeFileSync(join(root, 'src/data/network/network.json'), JSON.stringify(base, null, 1) + '\n');
console.log(`folded ${lines.join(', ')} into the committed index`);
