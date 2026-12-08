// Landing by rule (.github/workflows/land.yml, docs/STREAM-BRIEF.md, Landing). Two steps, each only on a green Check:
//   1. stream branches whose Check is green at their current head land in a round if they merge cleanly onto the
//      coordinator branch, however far behind, as long as they last met it at most MAX_BEHIND first-parent commits back:
//      each merged onto the one before (git's own three-way merge into a real merge commit, "Land <branch> (<sha>)",
//      authored as the project notes require; one that conflicts is left for its stream to merge again), one push,
//      then one full Check started on the coordinator branch for the lot, which judges them together.
//      While a full Check is running on the coordinator's head, landings are held: they wait for the round after it,
//      so full Checks never pile up and main moves at least once a full run;
//   2. when the coordinator branch's full Check is green at one of its commits main doesn't have yet (its head, or one
//      more has landed on top of since), main is fast-forwarded to the newest such commit and the Pages publish is
//      started.
// Main only ever takes a commit on the coordinator branch's own (first-parent) line whose full Check is green; a red full
// run names the branches landed since main. Anything else (red, conflicting, too far behind, the head moved, main not an
// ancestor) lands nothing and says why. Never forces, never
// rewrites history. Every Land run sweeps (step 2, then step 1), so a run that was replaced while queued loses
// nothing. A line per outcome goes to the run's summary; what landed is also the coordinator branch's history
// (`git log --first-parent --grep '^Land ' origin/ccr-6f60bd2f-tyh2n9`).
// A Check run the Land workflow starts (with its own token) starts no workflow when it ends, GitHub's rule against runs
// starting runs, so the coordinator branch's Check starts Land itself from its last job with its verdict (and its run
// id, RUN_ID, so that run, still finishing, isn't taken for a full Check running); Land also runs on a push to the
// coordinator branch and every quarter of an hour, so nothing ready waits for an unrelated Check to end.
//   node tools/land.mjs run <branch> <sha> <conclusion>   what the Land workflow runs after a Check
//   node tools/land.mjs sweep                             step 2 then step 1 for whatever is ready
//   node tools/land.mjs nightly                           start a Check of every group on the coordinator's branch
//   --dry-run: say what would be done, push and start nothing (safe to run in a session)
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { REPO, checkRuns, publishVerdict, verdict } from './green.mjs';
import { groupsFor } from './check-plan.mjs';
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

export const COORDINATOR = 'ccr-6f60bd2f-tyh2n9';
const AUTHOR = { GIT_AUTHOR_NAME: 'KyleLookingAround', GIT_AUTHOR_EMAIL: 'KyleMck10@hotmail.com', GIT_COMMITTER_NAME: 'KyleLookingAround', GIT_COMMITTER_EMAIL: 'KyleMck10@hotmail.com' };
const argv = process.argv.slice(2), DRY = argv.includes('--dry-run'), args = argv.filter(a => a !== '--dry-run');
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...AUTHOR } }).trim();
const tryGit = (...a) => { try { return git(...a); } catch { return null; } };
const isAncestor = (a, b) => { try { git('merge-base', '--is-ancestor', a, b); return true; } catch { return false; } };
// how far behind a stream branch may be and still land: the first-parent commits on the coordinator branch since it
// last met it (a branch further back merges the coordinator branch in first)
export const MAX_BEHIND = 60;
const distance = (sha, base) => { const mb = tryGit('merge-base', sha, base); return mb ? Number(git('rev-list', '--count', '--first-parent', `${mb}..${base}`)) : Infinity; };
const gh = (...a) => execFileSync('gh', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const short = s => s.slice(0, 7), now = () => new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC';

const lines = [];
function say(line) {
  lines.push(line); console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `- ${line}\n`);
}
const fetch = (...refs) => git('fetch', '-q', 'origin', ...refs.map(r => `+refs/heads/${r}:refs/remotes/origin/${r}`));
const head = b => tryGit('rev-parse', '--verify', `refs/remotes/origin/${b}`);
function dispatch(workflow, ref, inputs = {}) {
  if (DRY) return say(`(dry run) would start ${workflow} on ${ref}`);
  if (process.env.LAND_NO_DISPATCH) return;   // (the tests: no GitHub to start anything on)
  gh('api', '-X', 'POST', `repos/${REPO}/actions/workflows/${workflow}/dispatches`, '-f', `ref=${ref}`, ...Object.entries(inputs).flatMap(([k, v]) => ['-f', `inputs[${k}]=${v}`]));
}

/** Step 1 for one branch (a round of one): its green head, merged onto the coordinator's head. Returns true if it landed. */
export function landStream(branch, sha, { checked = false } = {}) {
  fetch(branch, COORDINATOR);
  const tip = head(branch), base = head(COORDINATOR);
  if (!tip) return say(`${branch}: gone, nothing to land`), false;
  if (tip !== sha) return say(`${branch} ${short(sha)}: not landed, the branch has moved on to ${short(tip)} (its own Check decides that one)`), false;
  if (isAncestor(sha, base)) return say(`${branch} ${short(sha)}: already in ${COORDINATOR}`), false;
  const far = distance(sha, base);
  if (far > MAX_BEHIND) return say(`${branch} ${short(sha)}: not landed, it last met ${COORDINATOR} ${far} commits back (at most ${MAX_BEHIND}): merge it in and push again`), false;
  if (!checked) { const v = verdict(sha); if (v.state !== 'green') return say(`${branch} ${short(sha)}: not landed, its Check is ${v.state}`), false; }
  return landRound(base, [[branch, sha]]).length === 1;
}

/** Step 2: fast-forward main to the coordinator branch's head once its Check is green there. Returns true if it moved. */
export function landMain(sha, { checked = false } = {}) {
  fetch(COORDINATOR, 'main');
  const base = head(COORDINATOR), main = head('main');
  // a coordinator commit whose full Check is green goes to main even if more has landed on top since (that goes to main
  // when its own full Check is green), so main never waits on a busy afternoon; never a commit off the branch
  if (sha !== base && !git('rev-list', '--first-parent', base).split('\n').includes(sha)) return say(`${short(sha)}: main not moved, not on ${COORDINATOR}'s own line (a branch's commit merged into it never goes to main by itself)`), false;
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

/** The stream branches not yet in the coordinator's head `base` that last met it at most MAX_BEHIND first-parent
 *  commits back: [[`stream/<name>`, sha], ...]. (Whether one merges cleanly is found when its round merges it.) */
export function readyBranches(base) {
  git('fetch', '-q', 'origin', '+refs/heads/stream/*:refs/remotes/origin/stream/*');
  // (strip=3 leaves refs/remotes/origin/ off: the names come out whole, stream/<name>)
  return git('for-each-ref', '--format=%(refname:strip=3) %(objectname)', 'refs/remotes/origin/stream/').split('\n').filter(Boolean)
    .map(l => l.split(' ')).filter(([, sha]) => sha !== base && !isAncestor(sha, base) && distance(sha, base) <= MAX_BEHIND);
}

/** The coordinator's commits that have a green Check run of their own on the coordinator branch (always a full run). */
const fullGreen = sha => checkRuns(sha).some(r => r.head_branch === COORDINATOR && r.conclusion === 'success');
/** Of a list of Check runs, one on the coordinator's head `base` still going (queued or running), or null; never the
 *  run `self` (RUN_ID: the run that started this Land from its own last job, so still going while it reports, its
 *  verdict already given). */
export const pickRunning = (runs, base, self = '') => runs.find(r => r.head_sha === base && r.status !== 'completed' && String(r.id) !== String(self)) ?? null;
/** What holds a round: a Check still going on the coordinator's head, and only when that head is a landing round's
 *  (`Land …`): a commit pushed by hand there (docs, a fix) never holds landings, so pushes can't keep resetting the
 *  wait (7 December: six hand pushes held every landing for three hours), and as only a round starts a round's run, a
 *  branch ready now waits at most for the run in flight, never for a newer one behind it. */
export const holding = (runs, base, subject, self = '') => /^Land /.test(subject) ? pickRunning(runs, base, self) : null;
function fullRunning(base) {
  const runs = JSON.parse(gh('api', `repos/${REPO}/actions/workflows/check.yml/runs?branch=${COORDINATOR}&per_page=30`)).workflow_runs;
  return holding(runs, base, git('log', '-1', '--format=%s', base), process.env.RUN_ID);
}

/** One landing round onto the coordinator's head `base`: each [name, sha] in turn (each already green), merged onto
 *  the one before (git's own three-way merge, no working tree, a real merge commit), skipping one that doesn't merge
 *  cleanly; one push, one full Check for the lot. Returns the names landed. */
/** The merge drivers .gitattributes names (the session-start hook registers them in a session's clone; Land's runner
 *  has none): the JSON files by key and id, and a golden reference picture changed on both sides keeps the coordinator's. */
function drivers() {
  tryGit('config', 'merge.json-by-id.driver', 'node tools/json-merge.mjs %O %A %B %P');
  tryGit('config', 'merge.golden-ours.driver', 'true');
}
export function landRound(base, list) {
  drivers();
  let cur = base; const landed = [];
  for (const [name, sha] of list) {
    let tree;
    if (isAncestor(cur, sha)) tree = git('rev-parse', `${sha}^{tree}`);   // it holds everything so far: its own tree
    else {
      // git's own three-way merge, onto the coordinator's head and whatever landed before it in this round
      try { tree = git('merge-tree', '--write-tree', cur, sha).split('\n')[0]; }
      catch { say(`${name} ${short(sha)}: not landed, it doesn't merge cleanly onto ${COORDINATOR}${landed.length ? ` with ${landed.map(l => l[0]).join(', ')} landed just before it` : ''}: merge ${COORDINATOR} in, settle the conflict and push again`); continue; }
    }
    // golden reference pictures this branch re-accepted that the coordinator's side changed too: the coordinator's kept
    const mb = tryGit('merge-base', cur, sha);
    if (mb) {
      const pics = d => new Set(git('diff', '--name-only', mb, d, '--', 'tools/golden/').split('\n').filter(f => f.endsWith('.jpg')));
      const ours = pics(cur), kept = [...pics(sha)].filter(f => ours.has(f));
      if (kept.length) say(`${name} ${short(sha)}: re-accepted golden views the coordinator branch had changed too, so its own were kept: ${kept.map(f => f.replace(/^tools\/golden\/|\.jpg$/g, '')).join(', ')} (the Golden views run after this round shows them; accept them again if they're still meant)`);
    }
    cur = git('commit-tree', tree, '-p', cur, '-p', sha, '-m', `Land ${name} (${short(sha)})`);
    landed.push([name, sha, cur]);
  }
  if (!landed.length) return [];
  if (DRY) { for (const [n, sha] of landed) say(`(dry run) would land ${n} ${short(sha)} into ${COORDINATOR}`); return landed.map(l => l[0]); }
  try { git('push', '-q', 'origin', `${cur}:refs/heads/${COORDINATOR}`); }
  catch (e) { say(`not landed (${landed.map(l => l[0]).join(', ')}): ${COORDINATOR} moved while merging; the next Land run retries (${String(e.stderr || e.message).split('\n')[0]})`); return []; }
  for (const [n, sha, m] of landed) say(`LANDED ${n} ${short(sha)} into ${COORDINATOR} as ${short(m)} at ${now()}`);
  say(`${landed.length === 1 ? 'Its' : `One for all ${landed.length}: their`} full Check starts now on ${short(cur)} (the groups the changes since main can break); main follows when that's green`);
  dispatch('check.yml', COORDINATOR);
  // (the round's push starts no workflow by itself: the golden views on the coordinator's branch are started here)
  dispatch('golden.yml', COORDINATOR);
  return landed.map(l => l[0]);
}

/** Which of the changes since main most likely turned a full Check red: each change ({ name, files }) with the failed
 *  groups its files can reach (each group's Covers: line, tools/check-plan.mjs), most reached first; one that changed
 *  the harness or the build reaches every group but ranks after one that reaches them by name. A failure in the build
 *  (rules, tests, types) is reached by any change to code. */
export function suspects(failed, changes) {
  const fail = new Set(failed);
  return changes.map(c => {
    const g = groupsFor(c.files, { always: false }), code = c.files.some(f => !/^docs\/|\.md$/.test(f));
    const hits = [...fail].filter(f => f === 'build' ? code : g === null || g.has(f));
    return { ...c, hits, broad: g === null };
  }).filter(c => c.hits.length).sort((a, b) => b.hits.length - a.hits.length || Number(a.broad) - Number(b.broad));
}

/** The groups that failed in a Check run (from its shards' results), and 'build' when the build job failed. */
function failedGroups(run) {
  const jobs = JSON.parse(gh('api', `repos/${REPO}/actions/runs/${run}/jobs?per_page=100`)).jobs;
  const out = new Set(jobs.filter(j => j.name === 'build' && j.conclusion === 'failure').map(() => 'build'));
  const arts = JSON.parse(gh('api', `repos/${REPO}/actions/runs/${run}/artifacts?per_page=100`)).artifacts.filter(a => /^check-\d+$/.test(a.name));
  const tmp = mkdtempSync(join(tmpdir(), 'red-')), zip = join(tmp, 'a.zip');
  try {
    for (const a of arts) {
      try {
        writeFileSync(zip, execFileSync('gh', ['api', `repos/${REPO}/actions/artifacts/${a.id}/zip`], { maxBuffer: 1 << 28 }));
        const names = execFileSync('unzip', ['-Z1', zip], { encoding: 'utf8' }).split('\n').filter(n => /^results-\d+\.json$/.test(n));
        for (const n of names) for (const g of JSON.parse(execFileSync('unzip', ['-p', zip, n], { encoding: 'utf8', maxBuffer: 1 << 28 })).groups) if (g.failed) out.add(g.group);
      } catch { /* a shard with no results: its job's failure says so */ }
    }
  } finally { rmSync(tmp, { recursive: true, force: true }); }
  return [...out];
}

/** The stream heads with no Check run of their own (verdict 'none') whose commit is over STRANDED ms old, oldest first:
 *  the ones whose push started nothing. `when` gives a commit's time in ms. */
export const STRANDED = 10 * 60000;
export function strandedHeads(verdicts, when, now = Date.now()) {
  return verdicts.filter(r => r.v.state === 'none' && now - when(r.sha) > STRANDED).sort((a, b) => when(a.sha) - when(b.sha));
}

/** For a full Check that ended red on a coordinator commit: which branches it brought in, all landed since main, and
 *  which of them (or of the commits pushed by hand) most likely did it. */
export function redRound(sha, conclusion = 'failure', run = process.env.RUN_ID) {
  fetch(COORDINATOR, 'main');
  const main = head('main');
  const line = git('log', '--first-parent', '--format=%H %s', `${main}..${sha}`).split('\n').filter(Boolean).map(l => [l.slice(0, 40), l.slice(41)]);
  const lands = line.map(([, s]) => s.match(/^Land (\S+) \((\w+)\)$/)).filter(Boolean).map(m => `${m[1]} ${m[2]}`);
  let blame = '';
  if (!run && process.env.LAND_NO_DISPATCH) return `RED full Check (${conclusion}) on ${COORDINATOR} ${short(sha)}: main stays at ${short(main)}. Landed since then: ${lands.length ? lands.join(', ') : 'nothing by Land (pushed by hand)'}.`;
  try {
    run ||= checkRuns(sha).find(r => r.head_branch === COORDINATOR && r.status === 'completed' && r.conclusion !== 'success')?.id;
    const failed = run ? failedGroups(run) : [];
    const changes = line.map(([c, s]) => { const m = s.match(/^Land (\S+) \((\w+)\)$/); return { name: m ? `${m[1]} ${m[2]}` : `${short(c)} "${s.slice(0, 60)}" (pushed by hand)`, files: git('diff', '--name-only', `${c}^1`, c).split('\n').filter(Boolean) }; });
    const sus = suspects(failed, changes);
    // the nightly run (every group): what failed there that the rounds' own runs let through, and the landings since the
    // night before that could have done it, so the group's Covers line can be made to catch it
    if (process.env.FULL === 'true' && failed.length) {
      const day = git('log', '--first-parent', '--since=26 hours ago', '--format=%H %s', sha).split('\n').filter(Boolean).map(l => [l.slice(0, 40), l.slice(41)]);
      const recent = day.map(([c, s2]) => ({ name: (s2.match(/^Land (\S+ \(\w+\))$/) ?? [, `${short(c)} (pushed by hand)`])[1], files: git('diff', '--name-only', `${c}^1`, c).split('\n').filter(f => f && !/^docs\/|\.md$/.test(f)) })).filter(c => c.files.length);
      return `RED nightly full Check on ${COORDINATOR} ${short(sha)}: main stays at ${short(main)}. Failed: ${failed.join(', ')}. ${recent.length ? `A round's run didn't pick ${failed.length > 1 ? 'these groups' : 'that group'}, so ${failed.map(g => `tools/checks/${g}.mjs`).join(', ')} should cover a file one of these changed: ${recent.slice(0, 8).map(c => `${c.name}: ${c.files.slice(0, 4).join(' ')}${c.files.length > 4 ? ' …' : ''}`).join('; ')}. Tell the group's owner.` : 'Nothing but docs landed in the last day: a flaky check, or the world it reads changed.'}`;
    }
    if (failed.length) blame = ` Failed: ${failed.join(', ')}. ${sus.length ? `Most likely ${sus[0].name} (its changes reach ${sus[0].hits.join(', ')}${sus[0].broad ? ', through the harness or the build' : ''})${sus.length > 1 ? `; then ${sus.slice(1, 4).map(x => `${x.name} (${x.hits.join(', ')})`).join('; ')}` : ''}.` : 'None of the changes since main reaches those groups by their Covers lines: a flaky check, or one whose Covers line misses a file.'}`;
  } catch (e) { blame = ` (couldn't read which groups failed: ${String(e.message).split('\n')[0]})`; }
  return `RED full Check (${conclusion}) on ${COORDINATOR} ${short(sha)}: main stays at ${short(main)}. Landed since then: ${lands.length ? lands.join(', ') : 'nothing by Land (pushed by hand)'}.${blame}`;
}

/** Whatever is ready: main up to the newest coordinator commit with a green full Check; then, unless a full Check is
 *  still running on the coordinator's head (landings are held, so full Checks don't pile up and main moves at least once
 *  a full run), one round landing every stream branch that's green and holds the coordinator's head. */
export function sweep() {
  fetch(COORDINATOR, 'main');
  // the live site: a publish that failed or was cancelled is said at every sweep until one goes green
  try { const p = publishVerdict(); if (p.state === 'red') say(p.line); } catch { /* no GitHub here */ }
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
  const verdicts = ready.map(([name, sha]) => ({ name, sha, v: verdict(sha) }));
  // a stream head with no Check run at all, pushed a while ago: its push event was lost (7 December: art-direction's
  // eb3886f started none), so its Check is started here, a few a sweep, and it lands in a later round once green
  for (const r of strandedHeads(verdicts, sha => Number(git('log', '-1', '--format=%ct', sha)) * 1000).slice(0, 3)) {
    say(`${r.name} ${short(r.sha)}: no Check ever started for it (its push event was lost?); starting one now`);
    dispatch('check.yml', r.name);
  }
  const green = verdicts.filter(r => r.v.state === 'green')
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
    else if (conclusion !== 'success' && branch === COORDINATOR) say(redRound(sha, conclusion));
    else if (conclusion !== 'success') say(`${branch} ${short(sha)}: its Check ended ${conclusion}, nothing to land`);
    else if (branch === COORDINATOR) landMain(sha, { checked: true });
    else if (!branch.startsWith('stream/')) say(`${branch}: not a stream branch, nothing to land`);
    // a stream branch lands in the sweep, with any others ready (and not while a full Check runs on the coordinator)
    sweep();
  } else if (mode === 'sweep') sweep();
  else if (mode === 'nightly') { say(`nightly: every group on ${COORDINATOR}'s head`); dispatch('check.yml', COORDINATOR, { full: 'true' }); sweep(); }
  else { console.log('usage: node tools/land.mjs run <branch> <sha> <conclusion> | sweep | nightly  [--dry-run]'); process.exit(2); }
}
