// The Check workflow's verdict for one exact commit, in one line with the run's link, for a report to quote
// (docs/STREAM-BRIEF.md): green, red, still running, or no run yet. Only the Check workflow's runs count (never Golden
// views or any other), and only a run of that very commit, so a report can't point at an older or another branch's run.
// Exit 0 only when green. A commit that wouldn't merge cleanly onto the coordinator's branch as last fetched gets "but
// conflicts with … in <files>" added (it won't land until that's merged). Uses the gh CLI (REST).
//   node tools/green.mjs [commit]     (HEAD unless given; a branch name or short hash works)
import { execFileSync } from 'node:child_process';
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const sh = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
export const REPO = process.env.GITHUB_REPOSITORY || (sh('git', ['config', '--get', 'remote.origin.url']).match(/github\.com[:/]([^/]+\/[^/.]+?)(\.git)?$/) || [])[1]
  || 'KyleLookingAround/sister-cities-journey';
const api = path => JSON.parse(sh('gh', ['api', path]));

/** The Check runs of one commit, newest first: [{ id, status, conclusion, html_url, head_branch, event, run_attempt }]. */
export function checkRuns(sha) {
  return api(`repos/${REPO}/actions/workflows/check.yml/runs?head_sha=${sha}&per_page=20`).workflow_runs
    .filter(r => r.head_sha === sha).sort((a, b) => b.id - a.id);
}

/** The verdict for a commit: { state: 'green' | 'red' | 'running' | 'none', run, line }. */
export function verdict(sha) {
  const runs = checkRuns(sha), short = sha.slice(0, 7);
  // the same commit can be on several branches: a green run wins, then one still going, then one that finished, and a
  // cancelled run (replaced by a newer push, often on another branch) only when there's nothing else
  const run = runs.find(r => r.conclusion === 'success') ?? runs.find(r => r.status !== 'completed')
    ?? runs.find(r => r.conclusion !== 'cancelled') ?? runs[0];
  if (!run) return { state: 'none', run: null, line: `none: no Check run for ${short} yet (pushed? runs start a few seconds after a push)` };
  const where = `${run.head_branch} ${short}, ${run.html_url}`;
  // (the state stays 'running' for the callers; the line says whether it has started: a waiting run is replaced by the
  // branch's next push, a running one isn't)
  if (run.status !== 'completed') return { state: 'running', run, line: `${run.status === 'in_progress' ? 'running' : 'waiting'}: Check on ${where}` };
  if (run.conclusion === 'success') return { state: 'green', run, line: `green: Check on ${where}` };
  return { state: 'red', run, line: `${run.conclusion}: Check on ${where}` };
}

/** The newest Publish run on main (.github/workflows/deploy.yml): { state: 'green' | 'red' | 'running' | 'none', line }.
 *  A cancelled publish is red: its deploy and smoke check never ran, and the live site stayed where it was (7 December:
 *  five cancelled in a row unseen). Shown for main's head by the CLI, in every Land run's summary and atop the digest. */
export function publishVerdict() {
  const run = api(`repos/${REPO}/actions/workflows/deploy.yml/runs?branch=main&per_page=1`).workflow_runs[0];
  if (!run) return { state: 'none', line: 'no Publish run on main yet' };
  const at = `${run.head_sha.slice(0, 7)}, ${run.html_url}`;
  if (run.status !== 'completed') return { state: 'running', run, line: `publishing: ${at}` };
  if (run.conclusion === 'success') return { state: 'green', run, line: `published: ${at}` };
  return { state: 'red', run, line: `PUBLISH ${String(run.conclusion).toUpperCase()}: ${at}; the live site didn't move to it and its smoke check didn't run` };
}

/** The published site's size: the Pages artifact of the newest green Publish on main, in bytes as packed (GitHub Pages
 *  holds a site to 1 GB), and that run; null when there's none. */
export function siteSize() {
  const run = api(`repos/${REPO}/actions/workflows/deploy.yml/runs?branch=main&status=success&per_page=1`).workflow_runs[0];
  if (!run) return null;
  const art = api(`repos/${REPO}/actions/runs/${run.id}/artifacts`).artifacts.find(a => a.name === 'github-pages');
  return art ? { bytes: art.size_in_bytes, run } : null;
}

if (process.argv[1] && relative(process.argv[1], fileURLToPath(import.meta.url)) === '') {
  const ref = process.argv[2] || 'HEAD';
  let sha;
  try { sha = sh('git', ['rev-parse', '--verify', `${ref}^{commit}`]); }
  catch { try { sha = sh('git', ['rev-parse', '--verify', `origin/${ref}^{commit}`]); } catch { console.log(`no commit ${ref} here (fetch it first)`); process.exit(2); } }
  const v = verdict(sha);
  // and, for a stream branch's commit, whether it would merge cleanly onto the coordinator's branch as fetched here (one
  // that doesn't won't land, however green)
  let clash = '';
  try {
    const base = sh('git', ['rev-parse', '--verify', 'refs/remotes/origin/ccr-6f60bd2f-tyh2n9']);
    try { sh('git', ['merge-tree', '--write-tree', '--name-only', base, sha]); }
    catch (e) { const files = String(e.stdout ?? '').split('\n').slice(1).filter(Boolean).filter(l => !/^(Auto-merging|CONFLICT)/.test(l)).slice(0, 8); clash = `, but conflicts with ccr-6f60bd2f-tyh2n9 in ${files.join(' ') || 'some files'}: merge it in to land`; }
  } catch { /* no coordinator branch fetched here */ }
  // and what the branch takes away from the checks without saying so (tools/guard.mjs)
  let taken = '';
  try { const g = (await import('./guard.mjs')).guard(sha).filter(f => !f.owned); if (g.length) taken = `; it ${g.map(f => f.what).join('; ')} without saying so`; } catch { /* nothing to compare with here */ }
  console.log(v.line + clash + taken);
  // main's head: how its publish went too (a red or cancelled one is easy to miss: nothing else says so)
  try { if (sha === sh('git', ['rev-parse', '--verify', 'refs/remotes/origin/main'])) console.log(publishVerdict().line); } catch { /* no main here */ }
  process.exit(v.state === 'green' ? 0 : 1);
}
