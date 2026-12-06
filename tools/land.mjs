// Landing by rule (.github/workflows/land.yml, docs/STREAM-BRIEF.md, Landing). Two steps, each only on a green Check:
//   1. stream branches whose Check is green at their current head, and whose head already holds the coordinator
//      branch's head (nothing behind), land in a round: each merged onto the one before (a merge commit, "Land <branch>
//      (<sha>)", authored as the project notes require; one that conflicts with those before it in the round is left
//      for its stream to merge again), one push, then one full Check started on the coordinator branch for the lot.
//      While a full Check is running on the coordinator's head, landings are held: they wait for the round after it,
//      so full Checks never pile up and main moves at least once a full run;
//   2. when the coordinator branch's full Check is green at one of its commits main doesn't have yet (its head, or one
//      more has landed on top of since), main is fast-forwarded to the newest such commit and the Pages publish is
//      started.
// Anything else (red, behind, the head moved, main not an ancestor) lands nothing and says why. Never forces, never
// rewrites history. Every Land run sweeps (step 2, then step 1), so a run that was replaced while queued loses
// nothing. A line per outcome goes to the run's summary; what landed is also the coordinator branch's history
// (`git log --first-parent --grep '^Land ' origin/ccr-6f60bd2f-tyh2n9`).
//   node tools/land.mjs run <branch> <sha> <conclusion>   what the Land workflow runs after a Check
//   node tools/land.mjs sweep                             step 2 then step 1 for whatever is ready
//   --dry-run: say what would be done, push and start nothing (safe to run in a session)
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { REPO, checkRuns, verdict } from './green.mjs';

export const COORDINATOR = 'ccr-6f60bd2f-tyh2n9';
const AUTHOR = { GIT_AUTHOR_NAME: 'KyleLookingAround', GIT_AUTHOR_EMAIL: 'KyleMck10@hotmail.com', GIT_COMMITTER_NAME: 'KyleLookingAround', GIT_COMMITTER_EMAIL: 'KyleMck10@hotmail.com' };
const argv = process.argv.slice(2), DRY = argv.includes('--dry-run'), args = argv.filter(a => a !== '--dry-run');
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...AUTHOR } }).trim();
const tryGit = (...a) => { try { return git(...a); } catch { return null; } };
const isAncestor = (a, b) => { try { git('merge-base', '--is-ancestor', a, b); return true; } catch { return false; } };
const gh = (...a) => execFileSync('gh', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const short = s => s.slice(0, 7), now = () => new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC';

const lines = [];
function say(line) {
  lines.push(line); console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `- ${line}\n`);
}
const fetch = (...refs) => git('fetch', '-q', 'origin', ...refs.map(r => `+refs/heads/${r}:refs/remotes/origin/${r}`));
const head = b => tryGit('rev-parse', '--verify', `refs/remotes/origin/${b}`);
function dispatch(workflow, ref) {
  if (DRY) return say(`(dry run) would start ${workflow} on ${ref}`);
  if (process.env.LAND_NO_DISPATCH) return;   // (the tests: no GitHub to start anything on)
  gh('api', '-X', 'POST', `repos/${REPO}/actions/workflows/${workflow}/dispatches`, '-f', `ref=${ref}`);
}

/** Step 1: land a stream branch's green head into the coordinator branch. Returns true if it landed. */
export function landStream(branch, sha, { checked = false } = {}) {
  fetch(branch, COORDINATOR);
  const tip = head(branch), base = head(COORDINATOR);
  if (!tip) return say(`${branch}: gone, nothing to land`), false;
  if (tip !== sha) return say(`${branch} ${short(sha)}: not landed, the branch has moved on to ${short(tip)} (its own Check decides that one)`), false;
  if (isAncestor(sha, base)) return say(`${branch} ${short(sha)}: already in ${COORDINATOR}`), false;
  if (!isAncestor(base, sha)) {
    const behind = git('rev-list', '--count', `${sha}..${base}`);
    return say(`${branch} ${short(sha)}: not landed, ${behind} commits behind ${COORDINATOR} (${short(base)}): merge it in (git fetch origin ${COORDINATOR} && git merge origin/${COORDINATOR}) and push again`), false;
  }
  if (!checked) { const v = verdict(sha); if (v.state !== 'green') return say(`${branch} ${short(sha)}: not landed, its Check is ${v.state}`), false; }
  if (DRY) { say(`(dry run) would land ${branch} ${short(sha)} into ${COORDINATOR} (${short(base)})`); return true; }
  // the merge made without touching the checkout the tool runs in: the coordinator's head is an ancestor of the
  // stream's, so the merged tree is the stream head's own, with both heads as parents
  const tree = git('rev-parse', `${sha}^{tree}`);
  const merged = git('commit-tree', tree, '-p', base, '-p', sha, '-m', `Land ${branch} (${short(sha)})`);
  try { git('push', '-q', 'origin', `${merged}:refs/heads/${COORDINATOR}`); }
  catch (e) { return say(`${branch} ${short(sha)}: not landed, ${COORDINATOR} moved while merging (the next Land run retries): ${String(e.stderr || e.message).split('\n')[0]}`), false; }
  say(`LANDED ${branch} ${short(sha)} into ${COORDINATOR} as ${short(merged)} at ${now()}; its full Check starts now, and main follows when that's green`);
  dispatch('check.yml', COORDINATOR);
  return true;
}

/** Step 2: fast-forward main to the coordinator branch's head once its Check is green there. Returns true if it moved. */
export function landMain(sha, { checked = false } = {}) {
  fetch(COORDINATOR, 'main');
  const base = head(COORDINATOR), main = head('main');
  // a coordinator commit whose full Check is green goes to main even if more has landed on top since (that goes to main
  // when its own full Check is green), so main never waits on a busy afternoon; never a commit off the branch
  if (sha !== base && !isAncestor(sha, base)) return say(`${short(sha)}: main not moved, not on ${COORDINATOR}`), false;
  if (main === sha || isAncestor(sha, main)) return say(`main already has ${COORDINATOR} ${short(sha)}`), false;
  if (!isAncestor(main, sha)) return say(`main not moved: it has commits ${COORDINATOR} lacks (main ${short(main)}); bring them into ${COORDINATOR} by hand`), false;
  if (!checked) { const v = verdict(sha); if (v.state !== 'green') return say(`${COORDINATOR} ${short(sha)}: main not moved, its Check is ${v.state}`), false; }
  if (DRY) { say(`(dry run) would fast-forward main ${short(main)} to ${short(sha)} and publish`); return true; }
  try { git('push', '-q', 'origin', `${sha}:refs/heads/main`); }
  catch (e) { return say(`main not moved: the push was refused (${String(e.stderr || e.message).split('\n')[0]})`), false; }
  say(`MAIN ${short(main)} → ${short(sha)} at ${now()} (${git('rev-list', '--count', '--first-parent', `${main}..${sha}`)} commits on ${COORDINATOR}); publishing`);
  dispatch('deploy.yml', 'main');
  return true;
}

/** The stream branches holding the coordinator's head `base` and not yet in it: [[`stream/<name>`, sha], ...]. */
export function readyBranches(base) {
  git('fetch', '-q', 'origin', '+refs/heads/stream/*:refs/remotes/origin/stream/*');
  // (strip=3 leaves refs/remotes/origin/ off: the names come out whole, stream/<name>)
  return git('for-each-ref', '--format=%(refname:strip=3) %(objectname)', 'refs/remotes/origin/stream/').split('\n').filter(Boolean)
    .map(l => l.split(' ')).filter(([, sha]) => sha !== base && !isAncestor(sha, base) && isAncestor(base, sha));
}

/** The coordinator's commits that have a green Check run of their own on the coordinator branch (always a full run). */
const fullGreen = sha => checkRuns(sha).some(r => r.head_branch === COORDINATOR && r.conclusion === 'success');
/** A Check run on the coordinator branch's head still going (queued or running), or null. */
function fullRunning(base) {
  const runs = JSON.parse(gh('api', `repos/${REPO}/actions/workflows/check.yml/runs?branch=${COORDINATOR}&per_page=30`)).workflow_runs;
  return runs.find(r => r.head_sha === base && r.status !== 'completed') ?? null;
}

/** One landing round onto the coordinator's head `base`: each [name, sha] in turn (each already green, each holding
 *  `base`), merged onto the one before (git's own three-way merge, no working tree), skipping one that conflicts with
 *  those landed before it in the round; one push, one full Check for the lot. Returns the names landed. */
export function landRound(base, list) {
  let cur = base; const landed = [];
  for (const [name, sha] of list) {
    let tree;
    if (cur === base) tree = git('rev-parse', `${sha}^{tree}`);   // the first: base is its ancestor, so its own tree
    else {
      try { tree = git('merge-tree', '--write-tree', cur, sha).split('\n')[0]; }
      catch { say(`${name} ${short(sha)}: not landed, it conflicts with ${landed.map(l => l[0]).join(', ')} landed just before it in this round: merge ${COORDINATOR} in and push again`); continue; }
    }
    cur = git('commit-tree', tree, '-p', cur, '-p', sha, '-m', `Land ${name} (${short(sha)})`);
    landed.push([name, sha, cur]);
  }
  if (!landed.length) return [];
  if (DRY) { for (const [n, sha] of landed) say(`(dry run) would land ${n} ${short(sha)} into ${COORDINATOR}`); return landed.map(l => l[0]); }
  try { git('push', '-q', 'origin', `${cur}:refs/heads/${COORDINATOR}`); }
  catch (e) { say(`not landed (${landed.map(l => l[0]).join(', ')}): ${COORDINATOR} moved while merging; the next Land run retries (${String(e.stderr || e.message).split('\n')[0]})`); return []; }
  for (const [n, sha, m] of landed) say(`LANDED ${n} ${short(sha)} into ${COORDINATOR} as ${short(m)} at ${now()}`);
  say(`${landed.length === 1 ? 'Its' : `One for all ${landed.length}: their`} full Check starts now on ${short(cur)}; main follows when that's green`);
  dispatch('check.yml', COORDINATOR);
  return landed.map(l => l[0]);
}

/** Whatever is ready: main up to the newest coordinator commit with a green full Check; then, unless a full Check is
 *  still running on the coordinator's head (landings are held, so full Checks don't pile up and main moves at least once
 *  a full run), one round landing every stream branch that's green and holds the coordinator's head. */
export function sweep() {
  fetch(COORDINATOR, 'main');
  let base = head(COORDINATOR); const main = head('main');
  if (main !== base && isAncestor(main, base)) {
    const ahead = git('rev-list', '--first-parent', '--max-count=40', `${main}..${base}`).split('\n').filter(Boolean);
    const green = ahead.find(fullGreen);
    if (green) landMain(green, { checked: true });
    else say(`main stays at ${short(main)}: none of the ${ahead.length} ${COORDINATOR} commits ahead of it has a green full Check yet`);
  }
  const running = fullRunning(base);
  if (running) { say(`landing held: a full Check is running on ${COORDINATOR}'s head ${short(base)} (${running.html_url}); branches ready then land together in the round after it`); return; }
  const ready = readyBranches(base);
  const green = ready.map(([name, sha]) => ({ name, sha, v: verdict(sha) })).filter(r => r.v.state === 'green')
    .sort((a, b) => String(a.v.run.updated_at).localeCompare(String(b.v.run.updated_at)));
  const notYet = ready.filter(([n]) => !green.some(g => g.name === n)).map(([n]) => n);
  if (green.length) landRound(base, green.map(g => [g.name, g.sha]));
  else if (!ready.length) say(`sweep: no stream branch holds ${COORDINATOR}'s head ${short(base)} and is unlanded`);
  if (notYet.length) say(`sweep: up to date but not green yet: ${notYet.join(', ')}`);
}

if (process.argv[1] && relative(process.argv[1], fileURLToPath(import.meta.url)) === '') {
  const [mode, branch, sha, conclusion] = args;
  if (process.env.LAND === 'off') { say('Landing is off (repository variable LAND=off): nothing landed'); process.exit(0); }
  if (mode === 'run') {
    if (conclusion === 'cancelled') say(`${branch} ${short(sha)}: that Check was replaced by a newer one on the branch (the newer run decides)`);
    else if (conclusion !== 'success') say(`${branch} ${short(sha)}: its Check ended ${conclusion}, nothing to land`);
    else if (branch === COORDINATOR) landMain(sha, { checked: true });
    else if (!branch.startsWith('stream/')) say(`${branch}: not a stream branch, nothing to land`);
    // a stream branch lands in the sweep, with any others ready (and not while a full Check runs on the coordinator)
    sweep();
  } else if (mode === 'sweep') sweep();
  else { console.log('usage: node tools/land.mjs run <branch> <sha> <conclusion> | sweep  [--dry-run]'); process.exit(2); }
}
