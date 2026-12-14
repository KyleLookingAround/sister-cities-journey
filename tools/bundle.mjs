// The game's first-load bytes (docs/STREAM-BRIEF.md, CI): after a build, what the page fetches before it can start, the
// page's own files (index.html, its scripts, styles and preloads) and every chunk its entry may import (Vite's
// __vite__mapDeps list), gzipped as GitHub Pages serves them, with the largest of them by chunk. Against the coordinator
// branch's last green Check (its bundle.json, given with --base): a warning past +5 per cent, a failure past CEILING_KB
// (today's size plus headroom; raise it on purpose, in this file, when a change earns the bytes).
//   node tools/bundle.mjs [--json build/check/bundle.json] [--base <bundle.json>]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), dist = join(root, 'dist');
export const CEILING_KB = 1400, WARN = 0.05;   // (8 December 2026: 1122 KB, plus a quarter)

/** The modules src/boot.ts always imports before the start screen (its dynamic imports with no condition): with the
 *  page's entry, their static imports are the first load. A dynamic import anywhere else loads later, when it's wanted. */
export const START = ['src/main.ts', 'src/render/world.ts', 'src/app/packs.ts'];

/** { files: [{ file, raw, gz }] (largest first), raw, gz } for the built page in `dir`: from Vite's manifest, the page's
 *  own files, the entry's static imports and START's; without one, every chunk the entry may import. */
export function firstLoad(dir = dist) {
  const mf = join(dir, '.vite', 'manifest.json');
  if (existsSync(mf)) {
    const m = JSON.parse(readFileSync(mf, 'utf8')), seen = new Set(), files = new Set(['index.html']);
    const walk = key => { const e = m[key]; if (!e || seen.has(key)) return; seen.add(key); files.add(e.file); for (const c of e.css ?? []) files.add(c); for (const i of e.imports ?? []) walk(i); };
    walk('index.html'); for (const k of START) walk(k);
    const list = [...files].filter(f => existsSync(join(dir, f))).map(f => { const b = readFileSync(join(dir, f)); return { file: f, raw: b.length, gz: gzipSync(b, { level: 9 }).length }; }).sort((a, b) => b.gz - a.gz);
    return { files: list, raw: list.reduce((a, f) => a + f.raw, 0), gz: list.reduce((a, f) => a + f.gz, 0) };
  }
  const html = readFileSync(join(dir, 'index.html'), 'utf8');
  const local = p => p.replace(/^.*?\/assets\//, 'assets/');
  const own = [...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)].map(m => local(m[1]));
  const entry = own.find(f => f.endsWith('.js') && !/preload-helper/.test(f));
  const deps = entry ? (readFileSync(join(dir, entry), 'utf8').match(/__vite__mapDeps=[^[]*\[([^\]]*)\]/)?.[1] ?? '').split(',').map(s => s.trim().replace(/^["']|["']$/g, '')).filter(Boolean) : [];
  const all = ['index.html', ...new Set([...own, ...deps])].filter(f => existsSync(join(dir, f)));
  const files = all.map(f => { const b = readFileSync(join(dir, f)); return { file: f, raw: b.length, gz: gzipSync(b, { level: 9 }).length }; }).sort((a, b) => b.gz - a.gz);
  return { files, raw: files.reduce((a, f) => a + f.raw, 0), gz: files.reduce((a, f) => a + f.gz, 0) };
}

/** The verdict against a base (its gz bytes) and the ceiling: { state: 'ok' | 'warn' | 'fail', line }. */
export function judge(gz, baseGz = null, ceilingKB = CEILING_KB) {
  const kb = gz / 1024, grow = baseGz ? gz / baseGz - 1 : 0;
  const vs = baseGz ? ` (${grow >= 0 ? '+' : ''}${(grow * 100).toFixed(1)}% on the coordinator branch's last green ${(baseGz / 1024).toFixed(0)} KB)` : '';
  if (kb > ceilingKB) return { state: 'fail', line: `first load ${kb.toFixed(0)} KB gzipped${vs}: over its ceiling of ${ceilingKB} KB (tools/bundle.mjs): make it smaller, or raise the ceiling on purpose` };
  if (grow > WARN) return { state: 'warn', line: `first load ${kb.toFixed(0)} KB gzipped${vs}: grew more than ${WARN * 100}%` };
  return { state: 'ok', line: `first load ${kb.toFixed(0)} KB gzipped${vs}, under its ceiling of ${ceilingKB} KB` };
}

if (process.argv[1] && relative(process.argv[1], fileURLToPath(import.meta.url)) === '') {
  const argv = process.argv.slice(2), opt = k => { const i = argv.indexOf(k); return i < 0 ? null : argv[i + 1]; };
  const r = firstLoad(), basePath = opt('--base');
  let baseGz = null; try { if (basePath) baseGz = JSON.parse(readFileSync(basePath, 'utf8')).gz ?? null; } catch { /* no base */ }
  const v = judge(r.gz, baseGz);
  console.log(`bundle: ${v.line}; ${r.files.length} files, ${(r.raw / 1024).toFixed(0)} KB raw`);
  for (const f of r.files.slice(0, 8)) console.log(`  ${(f.gz / 1024).toFixed(0).padStart(6)} KB  ${f.file}`);
  if (opt('--json')) writeFileSync(opt('--json'), JSON.stringify({ ...r, baseGz, ceilingKB: CEILING_KB, state: v.state, line: v.line }, null, 1) + '\n');
  process.exit(v.state === 'fail' ? 1 : 0);
}
