// The repository's map: one generated graph of what the repository already states, so a session can ask where
// something is, who owns it, what covers it and what a change to it may break, without reading the tree. Never
// hand-kept and never committed: `node tools/map.mjs` writes build/map.json in a second or two, and tools/where.mjs
// answers questions from it (building it first when it's missing or older than the last commit).
//
// Nodes (id `kind:name`):
//   file      every tracked file (the regions' world and terrain tiles left out: thousands of data squares)
//   area      a row of an owner's table (docs/owners/<stream>.md, or docs/OWNERS.md): its owner and its paths (the backticked ones)
//   stream    a stream of docs/COORDINATOR.md's directory: its branch and session, its notes, the cards it serves
//   group     a browser check group (tools/checks/*.mjs) and its Covers: line (tools/check-plan.mjs's sets expanded)
//   test      a test file (test/*.test.ts)
//   section   a heading of a doc (docs/**/*.md, the project notes, README.md)
//   decision  a decision record (docs/decisions/*.md)
//   card      a roadmap card (an R id in docs/ROADMAP.md)
//   source    a data source of docs/DATA.md's Licences and attributions, with its licence
//   tool      a tool (tools/**/*.mjs)
//   symbol    a name exported from src/ (function, class, const, interface, type, enum)
// Edges [from, kind, to]:
//   owns      area → file              covers    group or test → file   imports   file → file
//   describes section/decision → file or symbol                          builds    tool → file (a data path it writes)
//   serves    stream → card             defines   file → symbol          reads     tool → source (its doc section names both)
//   refers    file → decision (a file naming the record)
//   names     tool → file (a data path a writing tool names; it may only read it: "may build" where nothing builds it)
// Plus `gaps`: files with no owner, src files no check group covers, docs naming paths that no longer exist, and
// decisions nothing refers to.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, normalize, posix, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { groups as GROUPS, ALWAYS } from './check-plan.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const MAP = join(root, 'build/map.json');

/** A glob (`*` within a folder, `**` across folders) as a regular expression. */
export const glob = g => new RegExp('^' + g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '\0').replace(/\*/g, '[^/]*').replace(/\0/g, '.*') + '$');
const read = p => { try { return readFileSync(join(root, p), 'utf8'); } catch { return ''; } };
const TEXT = /\.(ts|mjs|js|md|json|css|html|yml|yaml)$/;
const CODE = /\.(ts|mjs|js)$/;

export function build() {
  const t0 = Date.now();
  const all = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
  const files = all.filter(f => !/^src\/data\/regions\/[^/]+\/(world|terrain|fine)\//.test(f));
  const fileSet = new Set(files), allSet = new Set(all);
  const nodes = {}, edges = [];
  const node = (id, o = {}) => (nodes[id] ??= { id, ...o });
  const seenEdge = new Set(), edge = (a, k, b) => { const key = a + '\0' + k + '\0' + b; if (!seenEdge.has(key)) { seenEdge.add(key); edges.push([a, k, b]); } };
  for (const f of files) node('file:' + f, { kind: 'file', path: f });

  // areas, from the owners' tables: docs/owners/<stream>.md, one file per stream (and any rows still in docs/OWNERS.md)
  const areas = [];
  const ownerFiles = ['docs/OWNERS.md', ...all.filter(f => /^docs\/owners\/[^/]+\.md$/.test(f)).sort()];
  for (const line of ownerFiles.flatMap(f => read(f).split('\n'))) {
    const m = line.match(/^\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*(.+?)\s*\|\s*$/); if (!m || /^-+$/.test(m[2]) || m[2] === 'Owner') continue;
    const owner = m[2].match(/^[a-z][a-z0-9-]*/)?.[0] ?? m[2], paths = [...m[3].matchAll(/`([^`]+)`/g)].map(x => x[1]).filter(p => /[/.]/.test(p) && !/\s/.test(p));
    const a = { id: 'area:' + m[1], kind: 'area', name: m[1], owner, ownerNote: m[2], paths, res: paths.map(p => glob(p.endsWith('/') ? p + '**' : p)) };
    areas.push(a);
  }
  // streams, from docs/COORDINATOR.md's directory (stream, branch, session)
  for (const line of read('docs/COORDINATOR.md').split('\n')) {
    const m = line.match(/^\|\s*([a-z][a-z0-9-]*)[^|]*\|\s*`(stream\/[^`]+)`\s*\|\s*`(session_[A-Za-z0-9]+)`/); if (!m) continue;
    const label = line.split('|')[1].trim();
    node('stream:' + m[1], { kind: 'stream', name: m[1], branch: m[2], session: m[3], label });
    // "(also `path`)": a file the directory gives a stream beyond its OWNERS.md row
    const also = [...(label.match(/\(also ([^)]*)\)/)?.[1] ?? '').matchAll(/`([^`]+)`/g)].map(x => x[1]);
    if (also.length) areas.push({ id: 'area:' + m[1] + ' (the coordinator\'s directory)', kind: 'area', name: `${m[1]}'s own files (docs/COORDINATOR.md)`, owner: m[1], ownerNote: m[1], paths: also, res: also.map(p => glob(p)) });
  }
  // the directory's extras win over a broader OWNERS.md row
  areas.sort((a, b) => (b.id.includes('(the coordinator') ? 1 : 0) - (a.id.includes('(the coordinator') ? 1 : 0));
  for (const a of areas) node(a.id, { kind: 'area', name: a.name, owner: a.owner, ownerNote: a.ownerNote, paths: a.paths });
  for (const f of files.filter(f => /^docs\/streams\/[^/]+\.md$/.test(f) && !f.endsWith('README.md'))) {
    const name = posix.basename(f, '.md'), s = node('stream:' + name, { kind: 'stream', name }), text = read(f);
    s.notes = f;
    const serves = text.match(/^Serves:\s*(.+)$/m)?.[1]; if (serves) for (const r of serves.match(/\bR\d+\b/g) ?? []) edge(s.id, 'serves', 'card:' + r);
    const next = text.split(/^## /m).find(b => /^[^\n]*Next/.test(b)); if (next) s.next = next.split('\n').slice(1).join(' ').replace(/\s+/g, ' ').trim().slice(0, 240);
  }
  for (const a of areas) if (!nodes['stream:' + a.owner]) node('stream:' + a.owner, { kind: 'stream', name: a.owner });

  // roadmap cards
  for (const line of read('docs/ROADMAP.md').split('\n')) for (const r of line.matchAll(/\b(R\d+)\b[\s:.)—-]*([^|]*)/g)) {
    const c = node('card:' + r[1], { kind: 'card', name: r[1] }); if (!c.title && r[2].trim()) c.title = r[2].replace(/[*#`]/g, '').trim().slice(0, 120);
  }

  // check groups and what they cover
  const plan = read('tools/check-plan.mjs'), setsSrc = plan.match(/const SETS = (\{[\s\S]*?\n\});/)?.[1] ?? '{}';
  let SETS = {}; try { SETS = JSON.parse(setsSrc.replace(/'/g, '"').replace(/([{,]\s*)([@\w-]+)\s*:/g, '$1"$2":').replace(/,(\s*[}\]])/g, '$1')); } catch {}
  const groupRes = [];
  for (const g of GROUPS) {
    const text = read(`tools/checks/${g}.mjs`), line = text.split('\n').find(l => /^\/\/ Covers:/.test(l));
    const covers = line ? line.replace(/^\/\/ Covers:/, '').trim().split(/\s+/) : null;
    const res = covers ? covers.flatMap(w => SETS[w] ?? [w]).map(glob) : [];
    node('group:' + g, { kind: 'group', name: g, covers, always: ALWAYS.has(g), file: `tools/checks/${g}.mjs`, blurb: text.match(/^\/\/ (.+)/)?.[1]?.slice(0, 200) });
    groupRes.push([g, res]);
  }

  // imports, symbols and the tools' writes, from the code
  const exportsOf = {}, resolveFrom = (from, spec) => {
    if (!spec.startsWith('.') && !spec.startsWith('/')) return null;
    const base = normalize(join(dirname(from), spec)).replace(/\\/g, '/');
    for (const c of [base, base + '.ts', base + '.mjs', base + '.js', base + '/index.ts', base.replace(/\.js$/, '.ts')]) if (allSet.has(c)) return c;
    return null;
  };
  for (const f of files.filter(f => CODE.test(f))) {
    const text = read(f);
    for (const m of text.matchAll(/(?:^|[\s;])(?:import|export)\s[^'"`;]*?from\s*['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)|require\(\s*['"]([^'"]+)['"]\s*\)|^import\s+['"]([^'"]+)['"]/gm)) {
      const to = resolveFrom(f, m[1] ?? m[2] ?? m[3] ?? m[4]); if (to && to !== f) edge('file:' + f, 'imports', 'file:' + to);
    }
    if (f.startsWith('src/')) for (const m of text.matchAll(/^export\s+(?:default\s+)?(?:async\s+)?(?:abstract\s+)?(?:function\*?|class|const|let|interface|type|enum)\s+([A-Za-z_$][\w$]*)/gm)) {
      const id = 'symbol:' + m[1]; node(id, { kind: 'symbol', name: m[1] }); (nodes[id].in ??= []).push(f); edge('file:' + f, 'defines', id); (exportsOf[f] ??= []).push(m[1]);
    }
    if (f.startsWith('tools/')) {
      node('tool:' + f, { kind: 'tool', path: f, blurb: text.match(/^\/\/ (.+)/)?.[1]?.slice(0, 200) });
      if (/write(File)?Sync|createWriteStream|writeFile\(/.test(text)) {
        // a data path it writes: named on a write's own line, or held by a name (const out = join(root, '...')) that a
        // write's line uses; in full ('src/data/x.json', `data/lines/${id}.json`) or a folder joined to a file name
        // (join(root, 'src/data/network/corridors', `${id}.json`)). A path it only reads isn't counted.
        const PATH = /['"`]((?:src\/data|data\/lines|data\/network|public)\/[\w\-./${}]*)['"`](\s*,\s*[^,;\n]*?\.(json|txt|bin|png|jpg|webp|woff2)\b)?/g;
        const pathsIn = l => [...l.matchAll(PATH)].map(m => { const p = m[1].replace(/\$\{[^}]*\}/g, '*'); return /\.\w{2,5}$/.test(p) ? p : m[3] ? p.replace(/\/$/, '') + '/*.' + m[3] : null; }).filter(Boolean);
        const lines = text.split('\n'), held = new Map();
        for (const l of lines) for (const d of l.matchAll(/(?:const|let|var)\s+([A-Za-z_$][\w$]{2,})\s*=\s*([^;]*)/g)) { if (/read\w*\(/.test(d[2])) continue; const ps = pathsIn(d[2]); if (ps.length) held.set(d[1], ps); }
        const seen = new Set();
        // and every data path it names at all, for "may build it" where no write names one
        for (const p of new Set(pathsIn(text))) { const re = glob(p); for (const x of files.filter(x => re.test(x)).slice(0, 400)) edge('tool:' + f, 'names', 'file:' + x); }
        for (const l of lines) {
          if (!/write(File)?Sync|createWriteStream|writeFile\(|writeJson|save\w*\(/.test(l)) continue;
          const ps = pathsIn(l); for (const [v, vp] of held) if (new RegExp('\\b' + v.replace(/\$/g, '\\$') + '\\b').test(l)) ps.push(...vp);
          for (const p of ps) {
            if (seen.has(p)) continue; seen.add(p);
            const re = glob(p);
            for (const x of files.filter(x => re.test(x)).slice(0, 400)) edge('tool:' + f, 'builds', 'file:' + x);
            (nodes['tool:' + f].writes ??= []).push(p);
          }
        }
      }
    }
  }
  // the tests cover what they import, directly
  for (const f of files.filter(f => /^test\/.*\.test\.ts$/.test(f))) node('test:' + f, { kind: 'test', path: f });
  for (const [a, k, b] of edges.slice()) if (k === 'imports' && nodes['test:' + a.slice(5)]) edge('test:' + a.slice(5), 'covers', b);

  // ownership and coverage per file: an area's paths first; then, for a file no row names, the owner of the tool that
  // builds it, then the owner most of what it imports (a test) or of what imports it (a source file) has. The inferred
  // owner is recorded with how (`via`); OWNERS.md's rule is that an unlisted file belongs to the area it serves.
  const owned = new Map(), via = new Map();
  for (const f of files) {
    const a = areas.find(a => a.res.some(r => r.test(f))); if (a) { edge(a.id, 'owns', 'file:' + f); owned.set(f, a.owner); }
  }
  // a group covers a file its Covers: line matches; one that matches most of src/ (the rules, the long ride) is counted
  // as broad, and a file only broad groups cover counts as covered by no group of its own
  const srcCount = files.filter(f => /^src\/(?!data\/).*\.ts$/.test(f)).length;
  for (const [g, res] of groupRes) {
    let n = 0; for (const f of files) if (res.some(r => r.test(f))) { edge('group:' + g, 'covers', 'file:' + f); if (/^src\/(?!data\/).*\.ts$/.test(f)) n++; }
    nodes['group:' + g].broad = n > srcCount * 0.4;
  }

  const imp = new Map(), impBy = new Map(), builtBy = new Map(), namedBy = new Map();
  for (const [a, k, b] of edges) {
    if (k === 'imports') { const x = a.slice(5), y = b.slice(5); (imp.get(x) ?? imp.set(x, []).get(x)).push(y); (impBy.get(y) ?? impBy.set(y, []).get(y)).push(x); }
    if (k === 'builds') { const y = b.slice(5); (builtBy.get(y) ?? builtBy.set(y, []).get(y)).push(a.slice(5)); }
    if (k === 'names') { const y = b.slice(5); (namedBy.get(y) ?? namedBy.set(y, []).get(y)).push(a.slice(5)); }
  }
  const HUBS = new Set(['src/main.ts', 'src/boot.ts']);
  const most = list => { const c = new Map(); for (const f of list) { const o = owned.get(f); if (o) c.set(o, (c.get(o) ?? 0) + 1); } let best = null, n = 0; for (const [o, k] of c) if (k > n) { best = o; n = k; } return best; };
  for (let pass = 0; pass < 3; pass++) for (const f of files) {
    if (owned.has(f)) continue;
    let o = most(builtBy.get(f) ?? []), how = 'the tool that builds it';
    if (!o && f.startsWith('test/')) { o = most(imp.get(f) ?? []); how = 'what it tests'; }
    if (!o && /^(src\/data|data)\//.test(f)) { o = most(namedBy.get(f) ?? []); how = 'the tools that name its path (a guess)'; }
    // the page's hubs import everything, so they say nothing about who a file serves
    if (!o) { o = most((impBy.get(f) ?? []).filter(x => !HUBS.has(x))); how = 'what imports it (a guess)'; }
    if (!o && f.startsWith('tools/checks/')) { o = most((nodes['group:' + posix.basename(f, '.mjs')] ? edges.filter(e => e[0] === 'group:' + posix.basename(f, '.mjs') && e[1] === 'covers').map(e => e[2].slice(5)) : [])); how = 'what it covers'; }
    if (o) { owned.set(f, o); via.set(f, how); }
  }
  for (const f of files) { const n = nodes['file:' + f]; if (owned.has(f)) n.owner = owned.get(f); if (via.has(f)) n.via = via.get(f); }
  // docs: sections, decisions, what they name; data sources
  const docs = files.filter(f => f.endsWith('.md') && (f.startsWith('docs/') || !f.includes('/')));
  const symbols = new Set(Object.values(exportsOf).flat()), missing = [];
  const refersTo = new Map();
  for (const f of files.filter(f => TEXT.test(f) && f.length < 200)) {
    if (/^src\/data\//.test(f) && f.endsWith('.json')) continue;
    const text = read(f); for (const m of text.matchAll(/ADR-\d{4}-\d{2}-\d{2}-[a-z0-9-]+/g)) { const d = `docs/decisions/${m[0]}.md`; if (d !== f) { (refersTo.get(d) ?? refersTo.set(d, new Set()).get(d)).add(f); } }
  }
  for (const f of docs) {
    const text = read(f), isDecision = f.startsWith('docs/decisions/'), chunks = [];
    if (isDecision) { node('decision:' + f, { kind: 'decision', path: f, title: text.match(/^#\s+(.+)/m)?.[1] }); chunks.push(['decision:' + f, text]); }
    else {
      let cur = { id: `section:${f}#`, title: posix.basename(f), lines: [] };
      const flush = () => { if (cur.lines.length || cur.title) { node(cur.id, { kind: 'section', file: f, title: cur.title, line: cur.line ?? 1 }); chunks.push([cur.id, cur.lines.join('\n')]); } };
      text.split('\n').forEach((l, i) => { const h = l.match(/^#{1,4}\s+(.+)/); if (h && !/^```/.test(l)) { flush(); cur = { id: `section:${f}#${h[1].trim()}`, title: h[1].trim(), line: i + 1, lines: [] }; } else cur.lines.push(l); });
      flush();
    }
    for (const [id, body] of chunks) {
      const named = new Set();
      for (const m of body.matchAll(/`([^`\s]+)`|(?<![\w/.:-])((?:src|tools|test|docs|data|public|\.github)\/[\w\-./*]+)/g)) {
        let p = (m[1] ?? m[2]).replace(/[.,;:)]+$/, '').replace(/^\.\//, ''); if (named.has(p)) continue; named.add(p);
        const sym = p.replace(/\(\)$/, '');
        if (!p.includes('/') && symbols.has(sym)) { edge(id, 'describes', 'symbol:' + sym); continue; }
        if (!/^(src|tools|test|docs|data|public|\.github)\//.test(p)) continue;
        if (/[*{]|<|\$/.test(p)) { const re = glob(p.replace(/<[^>]*>/g, '*').replace(/\{[^}]*\}/g, '*')); for (const x of files) if (re.test(x)) edge(id, 'describes', 'file:' + x); continue; }
        if (fileSet.has(p)) edge(id, 'describes', 'file:' + p);
        else if (allSet.has(p) || all.some(x => x.startsWith(p.replace(/\/$/, '') + '/'))) { /* a folder or a tile: fine */ }
        else if (/\.\w{1,5}$/.test(p) && !/^docs\/reviews\//.test(f) && !/^(data\/raw|build|dist)\//.test(p) && !/^src\/data\/(coverage|whats-new)\.json$/.test(p)) missing.push({ doc: f, at: id.split('#')[1] ?? '', path: p });
      }
    }
  }
  for (const [d, by] of refersTo) for (const f of by) if (nodes['decision:' + d]) edge('file:' + f, 'refers', 'decision:' + d);
  // data sources: DATA.md's licence list, each tied to the tools and data paths named in the sections that name it
  const data = read('docs/DATA.md'), lic = data.split(/^## /m).find(b => b.startsWith('Licences')) ?? '';
  const sources = [];
  for (const m of lic.matchAll(/^- \*\*([^*]+)\*\*([^\n]*)/gm)) {
    // the licence after the name's opening aside (its parenthesis can name another source's terms)
    // (unless the aside opens with the terms themselves: "(public domain, ...)")
    let rest = m[2]; if (rest.trimStart().startsWith('(')) { let d = 0, i = rest.indexOf('('); for (; i < rest.length; i++) { if (rest[i] === '(') d++; else if (rest[i] === ')' && --d === 0) break; } const aside = rest.slice(rest.indexOf('(') + 1, i); rest = /^(public domain|CC|ODbL|Open (Government|Database))/i.test(aside) ? aside.split(',')[0] : rest.slice(i + 1); }
    let l = rest.match(/(Open Database Licence(?: \(ODbL\))?|ODbL|Open Government Licence(?: v\d\.\d)?|CC BY(?:-SA)?(?: \d\.\d)?|public domain|Swiss OGD|Datenlizenz Deutschland[^,.;)]*|dl-de[\w/.-]*|SIL Open Font Licen[cs]e|OFL)/i)?.[1];
    const s = { id: 'source:' + m[1].trim(), kind: 'source', name: m[1].trim(), licence: l?.trim() ?? null };
    sources.push(s); node(s.id, s);
    for (const t of m[2].matchAll(/`((?:tools|src)\/[^`]+)`/g)) if (nodes['tool:' + t[1]]) edge('tool:' + t[1], 'reads', s.id); else if (fileSet.has(t[1])) edge(s.id, 'feeds', 'file:' + t[1]);
  }
  const words = s => s.name.split(/[\s(]/)[0].replace(/[^\w-]/g, '');
  for (const sec of data.split(/^#{2,3} /m)) for (const s of sources) {
    const key = words(s); if (key.length < 3 || !new RegExp('\\b' + key + '\\b').test(sec)) continue;
    for (const t of sec.matchAll(/`(tools\/[^`]+\.mjs)`/g)) if (nodes['tool:' + t[1]]) edge('tool:' + t[1], 'reads', s.id);
  }

  // gaps
  const covered = new Set(edges.filter(e => e[1] === 'covers' && !(nodes[e[0]]?.broad)).map(e => e[2].slice(5)));
  const gaps = {
    unowned: files.filter(f => /^(src|tools|test)\//.test(f) && !/^src\/data\/(regions|whats-new)\//.test(f) && !owned.has(f)),
    inferred: files.filter(f => via.has(f)).length,
    uncovered: files.filter(f => /^src\/.*\.ts$/.test(f) && !covered.has(f)),
    missing,
    unreferenced: Object.values(nodes).filter(n => n.kind === 'decision' && !refersTo.get(n.path)?.size).map(n => n.path),
  };
  const out = { built: new Date().toISOString(), head: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(), ms: 0, nodes, edges, gaps };
  out.ms = Date.now() - t0;
  return out;
}

if (process.argv[1] && relative(process.argv[1], fileURLToPath(import.meta.url)) === '') {
  const m = build(); mkdirSync(dirname(MAP), { recursive: true }); writeFileSync(MAP, JSON.stringify(m));
  const kinds = {}; for (const n of Object.values(m.nodes)) kinds[n.kind] = (kinds[n.kind] ?? 0) + 1;
  console.log(`map: ${Object.values(m.nodes).length} nodes (${Object.entries(kinds).map(([k, v]) => `${v} ${k}`).join(', ')}), ${m.edges.length} edges in ${m.ms} ms → build/map.json`);
  console.log(`gaps: ${m.gaps.unowned.length} unowned, ${m.gaps.uncovered.length} src files no group covers, ${m.gaps.missing.length} doc paths gone, ${m.gaps.unreferenced.length} decisions unreferenced (node tools/where.mjs --gaps)`);
}
