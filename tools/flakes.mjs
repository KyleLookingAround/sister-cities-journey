// The checks that were flaky (failed, then passed when their group ran once more, tools/check.mjs) in the Check runs
// since a date, counted per check, worst first: from each run's `flaky` artifact (tools/check-summary.mjs writes it), one
// listing of the repository's artifacts by that name and one small download each. Read by the daily digest
// (tools/digest.mjs); uses the gh CLI (REST) and unzip, and gives nothing where they aren't.
//   node tools/flakes.mjs [--since YYYY-MM-DD]     (yesterday by default)
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { REPO } from './green.mjs';

const sh = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 26, ...opts });

/** [{ group, name, count, last: { branch, sha, run } }], worst first, for the runs since `since` (YYYY-MM-DD). */
export function flakes(since) {
  const arts = JSON.parse(sh('gh', ['api', `repos/${REPO}/actions/artifacts?name=flaky&per_page=100`])).artifacts
    .filter(a => !a.expired && a.created_at >= `${since}T00:00:00Z`);
  const by = new Map(), tmp = mkdtempSync(join(tmpdir(), 'flaky-')), zip = join(tmp, 'a.zip');
  try { for (const a of arts) {
    let j; try { writeFileSync(zip, execFileSync('gh', ['api', `repos/${REPO}/actions/artifacts/${a.id}/zip`], { maxBuffer: 1 << 26 })); j = JSON.parse(sh('unzip', ['-p', zip, 'flaky.json'])); } catch { continue; }
    for (const f of j.flaky ?? []) for (const c of f.failed ?? []) {
      const k = `${f.group}\0${c.name}`, e = by.get(k) ?? { group: f.group, name: c.name, count: 0, last: null };
      e.count++; e.last ??= { branch: j.branch, sha: j.sha?.slice(0, 7), run: j.run }; by.set(k, e);
    }
  } } finally { rmSync(tmp, { recursive: true, force: true }); }
  return [...by.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

if (process.argv[1] && relative(process.argv[1], fileURLToPath(import.meta.url)) === '') {
  const i = process.argv.indexOf('--since'), since = i > 0 ? process.argv[i + 1] : new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  const list = flakes(since);
  if (!list.length) console.log(`no flaky checks since ${since}`);
  for (const f of list) console.log(`${String(f.count).padStart(3)}  ${f.group}: ${f.name}  (last: ${f.last.branch} ${f.last.sha}, run ${f.last.run})`);
}
