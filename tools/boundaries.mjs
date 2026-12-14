// The module boundaries (docs/decisions/ADR-2026-12-13-architecture.md), from madge's import graph of src/: what may
// import what beyond the four layers the rules already hold (tools/rules.mjs, layers).
//   - the page's entry (src/boot.ts) is imported by nothing, and the start-up file (src/main.ts) by the entry alone;
//   - the start-up file's feature modules (src/page/) are wired by src/main.ts alone (and each other);
//   - a background worker (src/workers/*.worker.ts) is loaded as a worker, never imported, and nothing it reaches,
//     directly or not, imports three or the panels (src/ui/) or names the document: plain data in, typed arrays out;
//   - the one world builder (src/world/build/, world-on-device's) is pure: it imports only src/sim, src/data and itself
//     (no three, no panels, no app, no renderer, no document, no fetch), and src/sim and src/data don't import it (the
//     renderer, the workers and the tools do);
//   - no import cycles, but for the known ones listed in KNOWN with their owner (each to be broken, then dropped here).
//   node tools/boundaries.mjs        exits 1 with one line per fault
// The rules (tools/rules.mjs) run it as one of theirs: `check()` returns the faults.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import madge from 'madge';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Cycles known and owned, as madge prints them (from src/): each goes when its owner breaks it. */
const KNOWN = new Map([]);


/** Every fault, as one line. */
export async function check() {
  const m = await madge(join(root, 'src'), { fileExtensions: ['ts'], tsConfig: join(root, 'tsconfig.json'), excludeRegExp: [/\.json$/, /\.css$/] });
  const graph = m.obj(), out = [];
  // (a source file madge couldn't parse is a fault: its imports would be missing from the graph; data and styles it
  // can't open don't matter, and the generated data, src/data/coverage.json and whats-new.json, isn't there before a build)
  for (const f of m.warnings().skipped ?? []) if (/\.ts$/.test(f)) out.push(`boundaries: madge couldn't read ${f}`);
  for (const [file, deps] of Object.entries(graph)) {
    for (const d of deps) {
      if (d === 'boot.ts' || (d === 'main.ts' && file !== 'boot.ts')) out.push(`src/${file} imports src/${d}: the page's entry is imported by nothing, and the start-up file by the entry alone`);
      if (d.startsWith('page/') && file !== 'main.ts' && !file.startsWith('page/')) out.push(`src/${file} imports src/${d}: the start-up file's modules are wired by src/main.ts alone`);
      if (/\.worker\.ts$/.test(d)) out.push(`src/${file} imports src/${d}: a worker is loaded as a worker (new Worker(new URL(...))), not imported`);
    }
  }
  // the world builder: pure, and below the view
  for (const [file, deps] of Object.entries(graph)) {
    if (file.startsWith('world/build/')) {
      for (const d of deps) if (!/^(sim|data|world\/build)\//.test(d)) out.push(`src/${file} imports src/${d}: the world builder imports only src/sim, src/data and itself`);
      const text = readFileSync(join(root, 'src', file), 'utf8'), code = text.replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, '');
      if (/^\s*import\b[^'"]*['"]three['"/]/m.test(text)) out.push(`src/${file} imports three: the world builder is plain data in, plain data out`);
      if (/\bdocument\.|\bfetch\(/.test(code)) out.push(`src/${file} names the document or fetch: the world builder is given its data`);
    } else if (/^(sim|data)\//.test(file)) {
      for (const d of deps) if (d.startsWith('world/build/')) out.push(`src/${file} imports src/${d}: the sim and its data sit below the world builder`);
    }
  }
  // what each worker reaches: no three, no panels, no document
  for (const w of Object.keys(graph).filter(f => /^workers\/.*\.worker\.ts$/.test(f))) {
    const reach = new Set([w]), todo = [w];
    while (todo.length) for (const d of graph[todo.pop()] ?? []) if (!reach.has(d)) { reach.add(d); todo.push(d); }
    for (const f of reach) {
      if (f.startsWith('ui/')) out.push(`src/${w} reaches src/${f}: a worker reaches nothing of the panels`);
      const text = readFileSync(join(root, 'src', f), 'utf8');
      if (/^\s*import\b[^'"]*['"]three['"/]/m.test(text)) out.push(`src/${w} reaches src/${f}, which imports three: a worker's jobs are plain data in, typed arrays out`);
      if (/\bdocument\./.test(text.replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, ''))) out.push(`src/${w} reaches src/${f}, which names the document: a worker has none`);
    }
  }
  const seen = new Set();
  for (const c of m.circular()) {
    const key = c.join(' > '); seen.add(key);
    if (!KNOWN.has(key)) out.push(`import cycle: ${key} (break it, or list it in tools/boundaries.mjs KNOWN with its owner)`);
  }
  // (a known cycle that's gone is a note, not a fault: its owner's fix and this list land on different branches)
  for (const k of KNOWN.keys()) if (!seen.has(k)) console.log(`boundaries: the known cycle ${k} is gone: drop it from KNOWN in tools/boundaries.mjs`);
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const t = Date.now(), faults = await check();
  for (const f of faults) console.log(f);
  console.log(faults.length ? `boundaries: ${faults.length} faults` : `boundaries: every module keeps them (${Date.now() - t} ms)`);
  process.exit(faults.length ? 1 : 0);
}
