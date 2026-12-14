// The Check workflow's job summary (.github/workflows/check.yml), in Markdown on stdout: from the shards' results
// (build/check/results-<i>.json, written by tools/check.mjs) and logs: whether it's green, each group with its shard,
// minutes and passes, every failure with its detail, the perf numbers (the perf and long groups' draw calls and
// triangles), the groups that were flaky (failed, then passed run once more), the machine's speed per shard, and MINUTES as measured, to paste into tools/check-plan.mjs when the shards
// drift out of balance. The jobs' results come in FRESH, BUILD and BROWSER.
//   node tools/check-summary.mjs [dir]    (dir: build/check)
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2] || 'build/check';
const files = existsSync(dir) ? readdirSync(dir) : [];
const runs = files.filter(f => /^results(-\d+)?\.json$/.test(f)).sort((a, b) => (+(a.match(/\d+/) ?? [0])[0]) - (+(b.match(/\d+/) ?? [0])[0]))
  .map(f => { try { return JSON.parse(readFileSync(join(dir, f), 'utf8')); } catch { return null; } }).filter(Boolean);
const groups = runs.flatMap(r => r.groups.map(g => ({ ...g, shard: r.shard ?? '' })));
const checks = runs.flatMap(r => r.checks);
const failed = checks.filter(c => !c.pass);
const jobs = { fresh: process.env.FRESH, build: process.env.BUILD, browser: process.env.BROWSER };
const bad = Object.entries(jobs).filter(([, v]) => v && v !== 'success' && v !== 'skipped');
const green = !bad.length && !failed.length && runs.length > 0;
const esc = s => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ').slice(0, 300);
const out = [];

out.push(`## ${green ? 'Green' : 'Red'}: ${checks.length - failed.length} of ${checks.length} checks passed in ${groups.length} groups`);
out.push('');
out.push(Object.entries(jobs).filter(([, v]) => v).map(([k, v]) => `${k}: **${v}**`).join(' · '));
// a shard with no results crashed or timed out before it could write them
const shards = new Set(runs.map(r => r.shard?.split('/')[0]));
const missing = Array.from({ length: Math.max(10, ...runs.map(r => +(r.shard?.split('/')[1] ?? 0))) }, (_, i) => i + 1).filter(i => !shards.has(String(i)) && files.includes(`shard-${i}.log`));
if (missing.length) out.push('', `Shards with no results (stopped before the end; see their logs): ${missing.join(', ')}`);

// groups that failed and then passed when run once more (tools/check.mjs, RETRY): green, but named, and kept for the
// daily digest's count per check (flaky.json, uploaded as the run's `flaky` artifact; tools/digest.mjs)
const flaky = runs.flatMap(r => (r.flaky ?? []).map(f => ({ ...f, shard: r.shard ?? '' })));
if (flaky.length) {
  out.push('', '### Flaky', '', `Failed, then passed when run once more (the run is still green; each is counted in the daily digest and its owner told):`, '');
  for (const f of flaky) out.push(`- **${esc(f.group)}${f.part ? ` (part ${f.part})` : ''}**, shard ${f.shard}: ${f.failed.map(c => esc(c.name) + (c.info ? ` — ${esc(c.info).slice(0, 160)}` : '')).join('; ')}`);
  writeFileSync(join(dir, 'flaky.json'), JSON.stringify({ sha: process.env.GITHUB_SHA ?? null, branch: process.env.GITHUB_REF_NAME ?? null, run: process.env.GITHUB_RUN_ID ?? null, at: new Date().toISOString(), flaky }, null, 1) + '\n');
}
// groups that ran past their time limit but finished with every check passed (tools/check.mjs, limits): green, a warning
const late = runs.flatMap(r => (r.late ?? []).map(l => ({ slow: r.slow, ...l, shard: r.shard ?? '' })));
if (late.length) {
  out.push('', '### Slow', '', 'Ran past their time limit but finished with every check passed (the run is still green; not run again):', '');
  for (const l of late) out.push(`- **${esc(l.group)}${l.part ? ` (part ${l.part})` : ''}**, shard ${l.shard}: ${l.minutes} min against ${l.limit} (machine x${l.slow}), ${l.checks} checks`);
}
if (existsSync(join(dir, 'build.log'))) {
  const b = readFileSync(join(dir, 'build.log'), 'utf8').split('\n').filter(l => /^(FAIL|not ok|build:)|error TS\d+|# fail [1-9]/.test(l.trim()));
  if (b.length) out.push('', '### Rules, tests and build', '', ...b.slice(0, 20).map(l => '- `' + esc(l.trim()) + '`'));
}

// the sim's test coverage (c8, no threshold yet) and the unused code knip finds (warnings)
try {
  const c = JSON.parse(readFileSync(join(dir, 'coverage', 'coverage-summary.json'), 'utf8')).total;
  out.push('', '### Test coverage of src/sim', '', `Lines ${c.lines.pct}% · branches ${c.branches.pct}% · functions ${c.functions.pct}% (c8, from npm test; no threshold yet).`);
} catch { /* none */ }
if (existsSync(join(dir, 'knip.txt'))) {
  const k = readFileSync(join(dir, 'knip.txt'), 'utf8').split('\n').filter(Boolean);
  const heads = k.filter(l => /^[A-Z].*\(\d+\)$/.test(l));
  if (heads.length) out.push('', '### Unused code (knip, warnings)', '', heads.join(' · '), '', '<details><summary>What</summary>', '', '```', ...k.slice(0, 120), '```', '', '</details>');
}

// the first load (tools/bundle.mjs): its verdict, and its largest files
if (existsSync(join(dir, 'bundle.json'))) {
  try {
    const b = JSON.parse(readFileSync(join(dir, 'bundle.json'), 'utf8'));
    out.push('', '### First load', '', `${b.state === 'fail' ? '**Over its ceiling**: ' : b.state === 'warn' ? '**Grew**: ' : ''}${esc(b.line)}`, '', '| KB gzipped | file |', '| --- | --- |', ...b.files.slice(0, 8).map(f => `| ${(f.gz / 1024).toFixed(0)} | ${esc(f.file)} |`));
  } catch { /* unreadable */ }
}

if (failed.length) {
  out.push('', '### Failures', '');
  for (const c of failed.slice(0, 40)) out.push(`- **${esc(c.name)}**${c.info ? ' — ' + esc(c.info) : ''}`);
  if (failed.length > 40) out.push(`- and ${failed.length - 40} more`);
}

const perf = checks.filter(c => c.group === 'perf' || c.group === 'long').filter(c => /calls/.test(c.info));
if (perf.length) {
  out.push('', '### Perf', '', '| | moment | budget | measured |', '| --- | --- | --- | --- |');
  for (const c of perf) {
    const m = c.name.match(/^(\w+): (\S+) (.*?) within (.*)$/);
    out.push(`| ${c.pass ? '✓' : '✗'} | ${esc(m ? `${m[2]} ${m[3]}` : c.name)} | ${esc(m ? m[4] : '')} | ${esc(c.info.split(';')[0])} |`);
  }
}

if (groups.length) {
  out.push('', '### Groups', '', '| group | shard | minutes | passed | failed |', '| --- | --- | --- | --- | --- |');
  for (const g of [...groups].sort((a, b) => a.group.localeCompare(b.group) || String(a.part).localeCompare(String(b.part)))) out.push(`| ${g.group}${g.part ? ` (part ${g.part})` : ''} | ${g.shard} | ${g.minutes.toFixed(1)} | ${g.passed} | ${g.failed ? '**' + g.failed + '**' : 0} |`);
  const load = new Map();
  for (const g of groups) load.set(g.shard, (load.get(g.shard) ?? 0) + g.minutes);
  out.push('', 'Minutes per shard: ' + [...load].sort().map(([s, m]) => `${s} ${m.toFixed(1)}`).join(' · '));
  out.push('', 'Machine speed per shard (timeouts stretched by): ' + runs.map(r => `${r.shard ?? 'all'} x${r.slow}${r.calibrationMs ? ` (${r.calibrationMs} ms)` : ''}`).join(' · '));
  // as measured, divided by the shard's speed, for MINUTES in tools/check-plan.mjs (a group's parts added up)
  const sums = new Map();
  for (const g of groups) { const slow = runs.find(r => (r.shard ?? '') === g.shard)?.slow || 1; sums.set(g.group, (sums.get(g.group) ?? 0) + g.minutes / (g.slow || slow)); }
  const per = Object.fromEntries([...sums].sort((a, b) => a[0].localeCompare(b[0])).map(([g, m]) => [g, Math.max(0.1, Math.round(m * 10) / 10)]));
  // groups with no minutes in tools/check-plan.mjs are balanced as a guess: add them
  let listed = null; try { listed = new Set([...(readFileSync(new URL('./check-plan.mjs', import.meta.url), 'utf8').match(/const MINUTES = \{([^}]*)\}/)?.[1] ?? '').matchAll(/'?([\w-]+)'?:/g)].map(m => m[1])); } catch { /* not there */ }
  const unlisted = listed ? [...new Set(groups.map(g => g.group))].filter(g => !listed.has(g)) : [];
  if (unlisted.length) out.push('', `**Groups with no minutes in tools/check-plan.mjs** (balanced as a guess; add them from below): ${unlisted.join(', ')}`);
  // and a part's own, where a group ran in parts (PART_MINUTES)
  const parts = Object.fromEntries(groups.filter(g => g.part).sort((a, b) => a.group.localeCompare(b.group) || a.part.localeCompare(b.part)).map(g => [`${g.group}#${g.part.split('/')[0]}`, Math.max(0.1, Math.round(g.minutes / (g.slow || runs.find(r => (r.shard ?? '') === g.shard)?.slow || 1) * 10) / 10)]));
  out.push('', '<details><summary>MINUTES as measured (for tools/check-plan.mjs)</summary>', '', '```js', ...(Object.keys(parts).length ? [`const PART_MINUTES = ${JSON.stringify(parts).replace(/"([\w#-]+)":/g, "'$1': ").replace(/,/g, ', ')};`] : []), `const MINUTES = ${JSON.stringify(per).replace(/"(\w+)":/g, (_, k) => /^[a-z]\w*$/.test(k) ? `${k}: ` : `'${k}': `).replace(/"([\w-]+)":/g, "'$1': ").replace(/,/g, ', ')};`, '```', '', '</details>');
}
console.log(out.join('\n'));
