// Which browser check groups to run and how to share them out: used by tools/check.mjs (--changed, --shard) and by the
// Check workflow's plan job (.github/workflows/check.yml), which runs it with no build to pick the groups a stream push
// can break and how many parallel jobs they need.
//   node tools/check-plan.mjs [--changed <commit>] [--max <shards>] [--per <minutes>]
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
export const MINUTES = { aboard: 2.2, camera: 20.3, chain: 0.5, coverage: 0.6, crossing: 0.7, crowd: 0.6, europe: 5.1, fetch: 2, junctions: 1.7, layout: 8, 'layout-chrome': 3, 'layout-portrait': 5, life: 2.1, loading: 1, long: 10.3, menus: 5.4, online: 0.4, perf: 16, 'perf-desktop': 16, picker: 7.8, ride: 8.6, roads: 10, rules: 0.1, slice: 5.2, sound: 0.4, start: 3.5, stream: 8.4, tier0: 4.5, transit: 6.1, 'walk-in': 2.1, whatsnew: 2.5 };
export const UNLISTED = 8;
export const minutes = g => MINUTES[g] ?? UNLISTED;

/** Shards balanced by minutes, heaviest first onto the lightest shard: group → shard index (0-based). */
export function assign(list, n) {
  const shardOf = new Map(), load = Array(n).fill(0);
  for (const g of [...list].sort((a, b) => minutes(b) - minutes(a) || a.localeCompare(b))) {
    const i = load.indexOf(Math.min(...load)); shardOf.set(g, i); load[i] += minutes(g);
  }
  return shardOf;
}

// --changed <commit>: only the groups whose opening comment's "Covers:" line matches a file changed since that commit
// (globs, with @page for what every page loads and @sim for the game), plus ALWAYS, plus any group whose own file
// changed. A group with no Covers line always runs, and so does every group when the harness, the packages or the
// workflow changed, or the commit can't be read (then it's a full run). Changes only to docs (docs/**, *.md) run no
// browser group at all: the rules, the tests and the build are enough for them.
export const ALWAYS = new Set(['perf', 'perf-desktop', 'ride', 'slice', 'start']);
const SETS = {
  '@page': ['src/main.ts', 'index.html', 'src/ui/**', 'src/app/**', 'src/render/scene.ts', 'src/render/pick.ts', 'src/render/palette.ts', 'vite.config.ts', 'public/**'],
  '@sim': ['src/sim/**', 'src/data/network/**'],
};
const EVERYTHING = ['tools/check.mjs', 'tools/check-plan.mjs', 'tools/throttle.mjs', 'package.json', 'package-lock.json', '.github/workflows/check.yml', 'tools/build.mjs', 'tools/generate.mjs', 'vite.config.ts', 'tsconfig.json'];
const DOCS = /^docs\/|\.md$/;
const glob = g => new RegExp('^' + g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '\0').replace(/\*/g, '[^/]*').replace(/\0/g, '.*') + '$');

/** The groups the changes since `since` can break, or null for every group; and the files and why. */
export function select(since) {
  let files;
  try { files = execFileSync('git', ['diff', '--name-only', ...(since.includes('..') ? [since] : [since, 'HEAD'])], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean); }
  catch { return { selected: null, files: null, why: `can't read ${since}: every group` }; }
  if (files.some(f => EVERYTHING.includes(f))) return { selected: null, files, why: `the harness or the build changed: every group` };
  if (files.every(f => DOCS.test(f))) return { selected: new Set(), files, why: `only docs changed: no browser group` };
  const selected = new Set(groups.filter(g => {
    if (ALWAYS.has(g) || files.includes(`tools/checks/${g}.mjs`)) return true;
    const line = readFileSync(join(root, 'tools/checks', g + '.mjs'), 'utf8').split('\n').find(l => /^\/\/ Covers:/.test(l));
    if (!line) return true;
    const pats = line.replace(/^\/\/ Covers:/, '').trim().split(/\s+/).flatMap(w => SETS[w] ?? [w]).map(glob);
    return files.some(f => pats.some(p => p.test(f)));
  }));
  return { selected, files, why: `${files.length} files changed` };
}

/** How many shards a list needs: about `per` reference minutes each, at most `max`, at least one. */
export const shardsFor = (list, max = 10, per = 15) => list.length ? Math.max(1, Math.min(max, Math.ceil(list.reduce((s, g) => s + minutes(g), 0) / per))) : 0;

if (process.argv[1] && relative(process.argv[1], fileURLToPath(import.meta.url)) === '') {
  const argv = process.argv.slice(2), opt = k => { const i = argv.indexOf(k); return i < 0 ? null : argv[i + 1]; };
  const since = opt('--changed'), max = Number(opt('--max') ?? 10), per = Number(opt('--per') ?? 15);
  const s = since ? select(since) : { selected: null, why: 'every group' };
  const list = s.selected ? groups.filter(g => s.selected.has(g)) : groups;
  const n = shardsFor(list, max, per);
  console.error(`plan: ${s.why}; ${list.length} of ${groups.length} groups, about ${Math.round(list.reduce((t, g) => t + minutes(g), 0))} reference minutes, in ${n} shard${n === 1 ? '' : 's'}${s.selected ? ': ' + list.join(' ') : ''}`);
  console.log(`groups=${list.join(' ')}`);
  console.log(`shards=${n}`);
  console.log(`matrix=${JSON.stringify(Array.from({ length: n }, (_, i) => i + 1))}`);
}
