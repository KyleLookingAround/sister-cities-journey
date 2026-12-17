// Ask the repository's map (tools/map.mjs, build/map.json; rebuilt here when missing or older than HEAD) about a path,
// a symbol or a word, one line per answer:
//   node tools/where.mjs src/render/line/line.ts     who owns it, what checks and tests cover it (and the command), which
//                                                docs and decisions describe it, what it imports and what imports it,
//                                                which tool builds it from which source, and what a change may break
//   node tools/where.mjs buildStyleAt            a symbol: where it's defined, and the same for that file
//   node tools/where.mjs "platforms"             a word: the areas, groups, docs, decisions, tools and files it names
//   node tools/where.mjs --gaps                  files no row owns, src files no group covers, doc paths gone,
//                                                decisions nothing refers to
//   --json for tools (the same answers as data); --all lists in full rather than the first few.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { build, MAP } from './map.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const argv = process.argv.slice(2), json = argv.includes('--json'), full = argv.includes('--all');
const q = argv.filter(a => !a.startsWith('--')).join(' ').trim();

function load() {
  let head = ''; try { head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(); } catch {}
  if (existsSync(MAP)) { const m = JSON.parse(readFileSync(MAP, 'utf8')); if (m.head === head) return m; }
  const m = build(); mkdirSync(dirname(MAP), { recursive: true }); writeFileSync(MAP, JSON.stringify(m)); return m;
}
const m = load(), N = m.nodes;
const out = {
  from: new Map(), to: new Map(),
};
for (const e of m.edges) { const [a, k, b] = e; (out.from.get(a) ?? out.from.set(a, []).get(a)).push([k, b]); (out.to.get(b) ?? out.to.set(b, []).get(b)).push([k, a]); }
const fwd = (id, k) => (out.from.get(id) ?? []).filter(e => e[0] === k).map(e => e[1]);
const back = (id, k) => (out.to.get(id) ?? []).filter(e => e[0] === k).map(e => e[1]);
const name = id => id.replace(/^(file|tool|test):/, '');
const few = (list, n = 6) => list.length <= n || full ? list.join(', ') : `${list.slice(0, n).join(', ')} and ${list.length - n} more`;
const streamOf = s => N['stream:' + s];
const reach = s => { const st = streamOf(s); return st?.session ? `${s} (send_message ${st.session}${st.branch ? ', ' + st.branch : ''})` : s; };

/** Everything that imports `f`, directly or through others (the files a change to it can reach). */
function dependents(f, walls = new Set()) {
  const seen = new Set(), todo = [f];
  while (todo.length) { const x = todo.pop(); for (const y of back('file:' + x, 'imports').map(name)) if (!seen.has(y) && !walls.has(y)) { seen.add(y); todo.push(y); } }
  seen.delete(f); return [...seen];
}

function fileAnswer(f) {
  const id = 'file:' + f, n = N[id] ?? {}, a = {};
  const area = back(id, 'owns').map(x => N[x])[0];
  a.owner = area ? `${reach(area.owner)}: ${area.name}` : n.owner ? `${reach(n.owner)} (not listed in docs/OWNERS.md; by ${n.via})` : 'no owner listed or inferred: ask the coordinator (docs/OWNERS.md)';
  const groups = back(id, 'covers').filter(x => x.startsWith('group:')).map(x => N[x]);
  const own = groups.filter(g => !g.broad).map(g => g.name), broad = groups.filter(g => g.broad).map(g => g.name);
  const tests = new Set(back(id, 'covers').filter(x => x.startsWith('test:')).map(name));
  const deps = dependents(f);
  for (const d of deps) for (const t of back('file:' + d, 'covers').filter(x => x.startsWith('test:'))) tests.add(name(t));
  const always = Object.values(N).filter(g => g.kind === 'group' && g.always).map(g => g.name);
  a.checks = `${own.length ? 'groups ' + own.join(', ') : 'no group names it in Covers:'}${broad.length ? `; broadly ${broad.join(', ')}` : ''}; every push also runs ${always.join(', ')}`;
  a.tests = tests.size ? few([...tests].sort()) : 'no test reaches it';
  const cmd = [];
  if (tests.size) cmd.push(`node --import tsx --test ${[...tests].sort().join(' ')}`);
  if (own.length) cmd.push(`node tools/check.mjs ${own.join(' ')}`);
  a.run = cmd.length ? cmd.join(' && ') : 'npm test (no group of its own: the push runs the always groups)';
  const desc = back(id, 'describes').map(x => N[x]).filter(Boolean).map(s => s.kind === 'decision' ? s.path : `${s.file} § ${s.title}`);
  for (const sym of fwd(id, 'defines')) for (const s of back(sym, 'describes').map(x => N[x]).filter(Boolean)) desc.push(`${s.kind === 'decision' ? s.path : s.file + ' § ' + s.title} (${sym.slice(7)})`);
  a.docs = desc.length ? few([...new Set(desc)], 5) : 'no doc names it';
  const decisions = fwd(id, 'refers').map(x => N[x]?.path); if (decisions.length) a.decisions = decisions.join(', ');
  const imports = fwd(id, 'imports').map(name), by = back(id, 'imports').map(name);
  a.imports = imports.length ? few(imports) : 'nothing in the repository';
  a.importedBy = by.length ? few(by) : 'nothing';
  const tools = back(id, 'builds').map(name);
  if (tools.length) a.builtBy = tools.map(t => { const src = fwd('tool:' + t, 'reads').map(s => N[s]).map(s => `${s.name}${s.licence ? ' (' + s.licence + ')' : ' (terms in docs/DATA.md)'}`); return src.length ? `${t} from ${few(src, 3)}` : t; }).join('; ');
  const wide = deps.length, groupsHit = new Set(own);
  for (const d of deps) for (const g of back('file:' + d, 'covers').filter(x => x.startsWith('group:')).map(x => N[x])) if (!g.broad) groupsHit.add(g.name);
  // what tools/check-plan.mjs picks for a change to this file alone (the always groups, every group whose Covers: line
  // matches, broad ones too, and its own file's group), and what it would pick by the import graph (the groups of
  // everything that imports it as well): the pipeline's question before selecting by imports
  const planned = new Set([...always, ...groups.map(g => g.name)]); if (f.startsWith('tools/checks/')) planned.add(f.slice(13, -4));
  const HUBS = new Set(['src/main.ts', 'src/boot.ts']);   // the page's hubs import everything: through them every group
  const byImports = new Set(planned); for (const d of dependents(f, HUBS)) for (const g of back('file:' + d, 'covers').filter(x => x.startsWith('group:'))) byImports.add(N[g].name);
  const extra = [...byImports].filter(g => !planned.has(g)).sort();
  a.plan = `check-plan picks ${planned.size}: ${[...planned].sort().join(', ')}; by imports ${byImports.size}${extra.length ? ` (+${extra.join(', ')})` : ' (the same)'}, not counting the page's hubs (src/main.ts, src/boot.ts)`;
  a.breaks = wide ? `${wide} file${wide === 1 ? '' : 's'} import it, directly or not (${few(deps.slice(0, 40), 4)}); their checks: ${few([...groupsHit].sort(), 10) || 'the always groups'}` : (f.startsWith('src/data/') || f.startsWith('data/') ? 'data: what reads it at run time (search its folder\'s name)' : 'nothing imports it');
  if (/^(src\/data|data)\//.test(f) && !tools.length) {
    const maybe = back(id, 'names').map(name);
    a.builtBy = maybe.length ? `no write names it; tools that name its path and write data: ${few(maybe, 5)}` : 'no tool names this path (hand-kept, or built under a pattern: try its folder)';
  }
  return a;
}

function wordAnswer(w) {
  // the word as given, and its stem (platforms → platform), so a plural finds the files and names of the singular
  const stem = w.length > 4 ? w.replace(/(ies|es|s)$/i, m => m.toLowerCase() === 'ies' ? 'y' : '') : w;
  const re = new RegExp([w, stem].map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'i'), a = {};
  const hit = (k, f) => Object.values(N).filter(n => n.kind === k && f(n));
  const areas = hit('area', n => re.test(n.name) || n.paths.some(p => re.test(p)));
  if (areas.length) a.areas = areas.map(n => `${n.name} → ${reach(n.owner)}`).join('; ');
  const groups = hit('group', n => re.test(n.name) || re.test(n.blurb ?? '') || (n.covers ?? []).some(p => re.test(p)));
  if (groups.length) a.groups = few(groups.map(n => n.name), 10) + ` (node tools/check.mjs ${groups.slice(0, 6).map(n => n.name).join(' ')})`;
  const secs = hit('section', n => re.test(n.title ?? ''));
  if (secs.length) a.docs = few(secs.map(n => `${n.file}:${n.line} § ${n.title}`), 6);
  const decs = hit('decision', n => re.test(n.title ?? '') || re.test(n.path));
  if (decs.length) a.decisions = decs.map(n => n.path).join(', ');
  const syms = hit('symbol', n => re.test(n.name));
  if (syms.length) a.symbols = few(syms.map(n => `${n.name} (${n.in.join(', ')})`), 6);
  const tools = hit('tool', n => re.test(n.path) || re.test(n.blurb ?? ''));
  if (tools.length) a.tools = few(tools.map(n => n.path), 8);
  const files = hit('file', n => re.test(n.path) && !n.path.startsWith('tools/') && !/^src\/data\/regions\//.test(n.path));
  if (files.length) a.files = few(files.map(n => n.path), 8);
  const sources = hit('source', n => re.test(n.name) || re.test(n.licence ?? ''));
  if (sources.length) a.sources = sources.map(n => `${n.name}${n.licence ? ' (' + n.licence + ')' : ' (terms in docs/DATA.md)'}`).join('; ');
  const streams = hit('stream', n => re.test(n.name) || re.test(n.label ?? ''));
  if (streams.length) a.streams = streams.map(n => reach(n.name)).join('; ');
  const cards = hit('card', n => re.test(n.name) || re.test(n.title ?? ''));
  if (cards.length) a.cards = few(cards.map(n => `${n.name} ${n.title ?? ''}`.trim()), 6);
  return Object.keys(a).length ? a : { none: `nothing in the map names "${w}"` };
}

let answer, head;
if (argv.includes('--gaps')) {
  const g = m.gaps; head = 'gaps';
  answer = { unowned: `${g.unowned.length}: ${few(g.unowned, full ? 9999 : 12)}`, uncovered: `${g.uncovered.length} src files no group names in Covers: (a change runs only the always groups): ${few(g.uncovered, full ? 9999 : 12)}`,
    missing: g.missing.length ? g.missing.map(x => `${x.doc} § ${x.at}: ${x.path}`).join('; ') : 'none', unreferenced: g.unreferenced.length ? g.unreferenced.join(', ') : 'none' };
} else if (!q) { console.log('usage: node tools/where.mjs <path | symbol | word> [--json] [--all], or --gaps'); process.exit(1); }
else {
  const path = q.replace(/^\.\//, '');
  const file = N['file:' + path] ? path : Object.values(N).filter(n => n.kind === 'file' && n.path.endsWith('/' + path)).map(n => n.path)[0];
  const sym = N['symbol:' + q];
  if (file) { head = file; answer = fileAnswer(file); }
  else if (sym) { head = `${q}: defined in ${sym.in.join(', ')}`; answer = fileAnswer(sym.in[0]); const d = back('symbol:' + q, 'describes').map(x => N[x]).map(s => s.kind === 'decision' ? s.path : `${s.file} § ${s.title}`); answer.named = d.length ? few(d, 6) : 'no doc names it'; }
  else { head = `"${q}"`; answer = wordAnswer(q); }
}
if (json) console.log(JSON.stringify({ query: q || '--gaps', head, ...answer }, null, 1));
else { console.log(head); for (const [k, v] of Object.entries(answer)) console.log(`  ${k.padEnd(11)} ${v}`); }
