// Which browser check groups to run and how to share them out: used by tools/check.mjs (--changed, --shard) and by the
// Check workflow's plan job (.github/workflows/check.yml), which runs it with no build to pick the groups a stream push
// can break and how many parallel jobs they need.
//   node tools/check-plan.mjs [--changed <commit>] [--graph <madge json>] [--max <shards>] [--per <minutes>] [--full <minutes>:<shards>]
// (a full run: every group in up to 16 shards of about 11 reference minutes, no single part longer, so the slowest shard
// on a usual runner ends within about a quarter of an hour; a stream push in at most 8, so the stream branches' runs
// leave room for each other: runners are shared, and 20 shards queued for 16 minutes in a busy hour, 7 December)
// prints, for $GITHUB_OUTPUT: groups=<names, space-separated> shards=<n> matrix=<[1..n] as JSON> and a line on stderr.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const groups = readdirSync(join(root, 'tools/checks')).filter(f => f.endsWith('.mjs')).sort().map(f => f.slice(0, -4));

// Minutes per group on the reference machine (an unloaded 4-core web session, SLOW 1), as the Check workflow's summary
// measures them (its MINUTES, each group's minutes on a CI runner divided by that runner's SLOW); update from it when
// the shards drift out of balance. A group not listed counts as UNLISTED minutes (a new group is often a heavy one, and
// one counted light can sink a shard: roads did) until its measured minutes are added.
// (from the full run of 14 December 2026 on db66944b, run 49351053127, each unit's minutes over the SLOW it ran under:
// roads, chain, online and camera had grown to about twice what was planned and overran their shards)
export const MINUTES = { 'a11y': 2.5, aboard: 2.6, camera: 14.7, chain: 6.4, concourse: 2.7, coverage: 1.1, crossing: 0.7, crowd: 0.6, europe: 7.9, fetch: 7.9, junctions: 0.5, layout: 9.5, 'layout-chrome': 3.2, 'layout-portrait': 4.5, life: 2.5, liveries: 1.9, loading: 1.1, long: 10.2, menus: 5.3, night: 2.5, 'night-ride': 32.8, online: 8.2, onward: 1.1, pages: 0.7, perf: 13.1, 'perf-desktop': 23.2, picker: 12.4, pose: 0.5, report: 2, ride: 7.2, 'ride-lines': 0.9, roads: 31, rules: 0.1, seams: 10, sections: 5.1, sheds: 3, slice: 9.4, sound: 2.2, start: 6.4, stream: 16.2, 'tier0': 5.4, track: 14.4, transit: 6.3, waking: 6.5, 'walk-in': 1.4, 'walk-train': 2.5, whatsnew: 2 };
export const UNLISTED = 8;
export const minutes = g => MINUTES[g] ?? UNLISTED;

// A heavy group can run as parts on different shards: part k of n runs every nth of its side-by-side pages (the k-th,
// the k+n-th, ...; tools/check.mjs, side), and only part 1 runs what a group does outside side() (a group listed here
// keeps its work inside side(), or guards the rest with `first`). A unit is a group, or a part of one: `camera#2`.
export const PARTS = { 'perf-desktop': 3, perf: 2, camera: 3, stream: 2, roads: 2, europe: 2, 'night-ride': 5, picker: 2, transit: 2, slice: 2 };
// a part's own minutes where its group's pages aren't even (from a run's summary, MINUTES as measured), else its share
export const PART_MINUTES = { 'camera#1': 5.6, 'camera#2': 7.4, 'camera#3': 1.7, 'europe#1': 3.8, 'europe#2': 4.1, 'night-ride#1': 3.9, 'night-ride#2': 11.6, 'night-ride#3': 9, 'night-ride#4': 3.9, 'night-ride#5': 4.4, 'perf-desktop#1': 7.5, 'perf-desktop#2': 6.1, 'perf-desktop#3': 9.6, 'perf#1': 7.6, 'perf#2': 5.5, 'picker#1': 9.2, 'picker#2': 3.2, 'roads#1': 18.3, 'roads#2': 12.7, 'slice#1': 5.7, 'slice#2': 3.7, 'stream#1': 10.6, 'stream#2': 5.6, 'transit#1': 1.3, 'transit#2': 5 };
export const units = list => list.flatMap(g => PARTS[g] ? Array.from({ length: PARTS[g] }, (_, i) => `${g}#${i + 1}`) : [g]);
/** A unit's group and part: `camera#2` → ['camera', 2, 2]; `rules` → ['rules', 1, 1]. */
export const unitOf = u => { const [g, k] = u.split('#'); return [g, Number(k) || 1, k ? PARTS[g] ?? 1 : 1]; };
export const unitMinutes = u => PART_MINUTES[u] ?? (([g, , n]) => minutes(g) / n)(unitOf(u));
// The machine's slowness from the reference scene's time (ms) against the reference machine's (ref), never under 1 nor
// over 8: timed at the start and again before each unit, the larger of the two, so a runner that slows mid-run is
// stretched for it and one that speeds up keeps its start's stretch.
export const stretch = (startMs, nowMs, ref) => Math.min(8, Math.max(1, startMs / ref, nowMs / ref));
// A unit's time limits, stretched by the machine's slowness: three times its group's minutes over its parts (ten at
// least) is what it should take at most; past that it's slow, and a unit that then finishes with every check it reported
// passed is a pass with a warning on the summary, not a failure, and isn't run again. Half as long again, it's stopped
// and fails by name rather than holding the shard until the job's own limit, which reports nothing.
export const limits = (g, n, slow) => { const soft = Math.round(Math.max(10, 3 * minutes(g) / n) * 60000 * slow); return { soft, hard: Math.round(soft * 1.5) }; };
// run(task) against them: resolves with how long it took and whether it was late (past soft); rejects at hard. Only a
// task that finished counts: one stopped at hard never ran the rest of its checks.
export function bounded(task, { soft, hard }) {
  const t0 = Date.now(); let timer;
  const stop = new Promise((_, no) => { timer = setTimeout(() => no(new Error(`it took longer than ${+(hard / 60000).toFixed(1)} min (slow past ${+(soft / 60000).toFixed(1)})`)), hard); });
  return Promise.race([stop, Promise.resolve().then(task).then(() => { const ms = Date.now() - t0; return { ms, late: ms > soft }; })]).finally(() => clearTimeout(timer));
}

/** Shards balanced by minutes, heaviest first onto the lightest shard: unit (a group, or a part of one) → shard index
 *  (0-based). */
export function assign(list, n) {
  const shardOf = new Map(), load = Array(n).fill(0);
  for (const u of [...list].sort((a, b) => unitMinutes(b) - unitMinutes(a) || a.localeCompare(b))) {
    const i = load.indexOf(Math.min(...load)); shardOf.set(u, i); load[i] += unitMinutes(u);
  }
  return shardOf;
}

// --changed <commit>: only the groups whose opening comment's "Covers:" line matches a file changed since that commit
// (globs, with @page for what every page loads and @sim for the game), plus ALWAYS, plus any group whose own file
// changed. A group with no Covers line always runs, and so does every group when the harness, the packages or the
// workflow changed, or the commit can't be read (then it's a full run). Changes only to docs (docs/**, *.md) run no
// browser group at all: the rules, the tests and the build are enough for them. ALWAYS runs only when something the page
// is built from changed (PAGE): a push to test/ or tools/ alone runs just the groups its Covers lines name.
export const PAGE = /^(src\/|public\/|index\.html$|vite\.config\.ts$)/;
export const ALWAYS = new Set(['perf', 'perf-desktop', 'ride', 'ride-lines', 'slice', 'start']);
export const SETS = {
  '@page': ['src/main.ts', 'index.html', 'src/ui/**', 'src/app/**', 'src/render/scene.ts', 'src/render/pick.ts', 'src/render/palette.ts', 'vite.config.ts', 'public/**'],
  '@sim': ['src/sim/**', 'src/data/network/**'],
};
const EVERYTHING = ['tools/check.mjs', 'tools/check-plan.mjs', 'tools/throttle.mjs', 'package.json', 'package-lock.json', '.github/workflows/check.yml', '.github/actions/data/action.yml', 'tools/build.mjs', 'tools/generate.mjs', 'vite.config.ts', 'tsconfig.json'];
const DOCS = /^docs\/|\.md$/;
const glob = g => new RegExp('^' + g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '\0').replace(/\*/g, '[^/]*').replace(/\0/g, '.*') + '$');

/** The groups the changes since `since` can break, or null for every group; and the files and why. */
export function select(since, graph = null) {
  let files;
  try { files = execFileSync('git', ['diff', '--name-only', ...(since.includes('..') ? [since] : [since, 'HEAD'])], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean); }
  catch { return { selected: null, files: null, why: `can't read ${since}: every group` }; }
  let removed = [];
  if (files.includes('data/incoming/removed.txt')) try { removed = readFileSync(join(root, 'data/incoming/removed.txt'), 'utf8').split('\n').filter(Boolean); } catch { /* removed since */ }
  const selected = groupsFor(files, { graph, removed });
  return { selected, files, why: selected === null ? `the harness or the build changed: every group` : !selected.size ? `only docs changed: no browser group` : `${files.length} files changed` };
}

/** Staged generated data (data/incoming/<path>, docs/DATA.md, The data bundle) counts as the file it stages,
 *  src/data/<path>, and the paths its removed.txt lists (`removed`) as changed too. */
export const staged = (files, removed = []) => files.flatMap(f => f === 'data/incoming/removed.txt' ? removed.map(r => `src/data/${r}`) : f.startsWith('data/incoming/') ? [`src/data/${f.slice(14)}`] : [f]);

/** The groups a list of changed files can break (each group's Covers: line, plus ALWAYS unless `always` is false or nothing the page is built from changed), or
 *  null for every group (the harness or the build changed); none for docs alone. */
export function groupsFor(files, { always = true, graph = null, removed = [] } = {}) {
  files = staged(files, removed);
  if (files.some(f => EVERYTHING.includes(f))) return null;
  if (files.every(f => DOCS.test(f))) return new Set();
  // (with the import graph: a changed file counts as changing every file that imports it too, so a group covering an
  // importer runs: sky.ts changed runs what covers world.ts)
  if (graph) files = [...new Set([...files, ...importersOf(files, graph)])];
  const page = files.some(f => PAGE.test(f));
  return new Set(groups.filter(g => {
    if ((always && page && ALWAYS.has(g)) || files.includes(`tools/checks/${g}.mjs`)) return true;
    const line = readFileSync(join(root, 'tools/checks', g + '.mjs'), 'utf8').split('\n').find(l => /^\/\/ Covers:/.test(l));
    if (!line) return true;
    const pats = line.replace(/^\/\/ Covers:/, '').trim().split(/\s+/).flatMap(w => SETS[w] ?? [w]).map(glob);
    return files.some(f => pats.some(p => p.test(f)));
  }));
}

/** The source files that import any of `files`, directly or through others, from madge's graph (`npx madge --json
 *  --extensions ts src`: each file, relative to src/, to what it imports), stopping at src/main.ts and src/boot.ts (through
 *  them every file reaches every group; a group that's about the whole page names them in its Covers line already). */
export const STOP = new Set(['src/main.ts', 'src/boot.ts']);
export function importersOf(files, graph) {
  const by = new Map();
  for (const [f, deps] of Object.entries(graph)) for (const d of deps) { const k = 'src/' + d; if (!by.has(k)) by.set(k, []); by.get(k).push('src/' + f); }
  const seen = new Set(), todo = files.filter(f => f.startsWith('src/'));
  while (todo.length) { const f = todo.pop(); for (const i of by.get(f) ?? []) if (!seen.has(i) && !STOP.has(i)) { seen.add(i); todo.push(i); } }
  return [...seen];
}

/** How many shards a list of groups needs: about `per` reference minutes each (its parts shared out), at most `max`,
 *  at least one, and never more than it has units. With `full` (a most and its cap, `{ per, max }`): where `max` shards
 *  would carry more than `full.per` reference minutes each, as many more as bring them to it, up to `full.max` (a stream
 *  push is held to 8 shards, but a change that runs every group put 308 minutes on them, 39 a shard, past the jobs' 75
 *  minutes on a slow runner; up to 12, not 16: about 20 jobs at once are shared by every stream, the coordinator, 18
 *  December). */
export const shardsFor = (list, max = 16, per = 11, full = null) => {
  if (!list.length) return 0;
  const total = list.reduce((s, g) => s + minutes(g), 0), n = units(list).length;
  let k = Math.max(1, Math.min(max, n, Math.ceil(total / per)));
  if (full && total / k > full.per) k = Math.max(k, Math.min(full.max, n, Math.ceil(total / full.per)));
  return k;
};

if (process.argv[1] && relative(process.argv[1], fileURLToPath(import.meta.url)) === '') {
  const argv = process.argv.slice(2), opt = k => { const i = argv.indexOf(k); return i < 0 ? null : argv[i + 1]; };
  const since = opt('--changed'), max = Number(opt('--max') ?? 16), per = Number(opt('--per') ?? 11);
  // (--full <minutes>:<shards>: past that many reference minutes a shard at --max, more shards, up to that many)
  const fullArg = opt('--full'), full = fullArg ? { per: Number(fullArg.split(':')[0]), max: Number(fullArg.split(':')[1]) } : null;
  let graph = null; try { if (opt('--graph')) graph = JSON.parse(readFileSync(opt('--graph'), 'utf8')); } catch { /* no graph: Covers lines alone */ }
  const s = since ? select(since, graph) : { selected: null, why: 'every group' };
  const list = s.selected ? groups.filter(g => s.selected.has(g)) : groups;
  const n = shardsFor(list, max, per, full);
  console.error(`plan: ${s.why}; ${list.length} of ${groups.length} groups, about ${Math.round(list.reduce((t, g) => t + minutes(g), 0))} reference minutes, in ${n} shard${n === 1 ? '' : 's'}${s.selected ? ': ' + list.join(' ') : ''}`);
  console.log(`groups=${list.join(' ')}`);
  console.log(`shards=${n}`);
  console.log(`matrix=${JSON.stringify(Array.from({ length: n }, (_, i) => i + 1))}`);
}
