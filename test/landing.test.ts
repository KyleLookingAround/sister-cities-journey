// (test/landing.test.ts: landing by rule; test/landcover.test.ts is the land-cover rule's)
// Landing by rule (tools/land.mjs) in a throwaway repo with a local origin: a stream branch that holds the coordinator
// branch's head lands as a merge commit authored as the project notes require; one that's behind, or whose head moved,
// doesn't; main fast-forwards to the coordinator's head and not when it has diverged. node:test, git needed; nothing
// is started on GitHub (LAND_NO_DISPATCH).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const C = 'ccr-6f60bd2f-tyh2n9';

test('landing a stream branch, refusing what is behind or moved, and moving main', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'land-')), origin = join(tmp, 'origin.git'), work = join(tmp, 'work');
  const git = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const here = process.cwd();
  try {
    git(tmp, 'init', '-q', '--bare', '-b', 'main', origin);
    git(tmp, 'clone', '-q', origin, work);
    git(work, 'config', 'user.name', 'test'); git(work, 'config', 'user.email', 'test@example.com'); git(work, 'config', 'commit.gpgsign', 'false');
    const commit = (file: string) => { writeFileSync(join(work, file), file); git(work, 'add', file); git(work, 'commit', '-qm', file); return git(work, 'rev-parse', 'HEAD'); };
    const base = commit('base');
    git(work, 'push', '-q', 'origin', 'HEAD:refs/heads/main', `HEAD:refs/heads/${C}`);
    git(work, 'checkout', '-qb', 'old'); const old = commit('old'); git(work, 'push', '-q', 'origin', 'HEAD:refs/heads/stream/old');
    git(work, 'checkout', '-q', base); const a = commit('a'); git(work, 'push', '-q', 'origin', 'HEAD:refs/heads/stream/a');
    process.chdir(work); process.env.LAND_NO_DISPATCH = '1';
    const land = await import(join(root, 'tools/land.mjs'));
    assert.deepEqual(land.readyBranches(base).sort(), [['stream/a', a], ['stream/old', old]], 'the sweep finds the branches holding the coordinator head, by their whole names');
    assert.equal(land.landStream('stream/a', base, { checked: true }), false, 'a head that moved does not land');
    assert.equal(land.landStream('stream/a', a, { checked: true }), true, 'a branch holding the coordinator head lands');
    const ccr = git(work, 'rev-parse', `origin/${C}`);
    assert.deepEqual(git(work, 'log', '-1', '--format=%P', ccr).split(' '), [base, a], 'a merge of the two heads');
    assert.equal(git(work, 'log', '-1', '--format=%s|%an|%ae', ccr), `Land stream/a (${a.slice(0, 7)})|KyleLookingAround|KyleMck10@hotmail.com`);
    assert.equal(git(work, 'rev-parse', `${ccr}^{tree}`), git(work, 'rev-parse', `${a}^{tree}`), 'the stream head\'s tree');
    // a branch behind the coordinator lands too when it merges cleanly: a real merge, both sides' files in
    assert.equal(land.landStream('stream/old', old, { checked: true }), true, 'a branch behind that merges cleanly lands');
    const ccrOld = git(work, 'rev-parse', `origin/${C}`);
    assert.deepEqual(git(work, 'log', '-1', '--format=%P', ccrOld).split(' '), [ccr, old]);
    assert.equal(git(work, 'show', `${ccrOld}:a`) + git(work, 'show', `${ccrOld}:old`), 'aold', 'both sides\' files');
    // one behind that doesn't merge cleanly waits for its stream
    git(work, 'checkout', '-q', base); writeFileSync(join(work, 'a'), 'not a'); git(work, 'add', 'a'); git(work, 'commit', '-qm', 'clash');
    const clash = git(work, 'rev-parse', 'HEAD'); git(work, 'push', '-q', 'origin', 'HEAD:refs/heads/stream/clash');
    assert.equal(land.landStream('stream/clash', clash, { checked: true }), false, 'a branch that conflicts does not land');
    assert.equal(git(work, 'rev-parse', `origin/${C}`), ccrOld, 'and nothing was pushed');
    assert.equal(land.landStream('stream/a', a, { checked: true }), false, 'nor one already in');
    assert.equal(land.landMain(base, { checked: true }), false, 'main already has it');
    assert.equal(land.landMain(old, { checked: true }), false, 'main never moves to a branch commit merged into the coordinator branch');
    assert.equal(land.landMain(a, { checked: true }), false, 'nor to one that the coordinator branch holds through a landing');
    // another branch lands on top; the first landing's green Check still takes main to it, then the second's
    git(work, 'checkout', '-q', ccrOld); const b = commit('b'); git(work, 'push', '-q', 'origin', 'HEAD:refs/heads/stream/b');
    assert.equal(land.landStream('stream/b', b, { checked: true }), true, 'a second branch lands on top');
    const ccr2 = git(work, 'rev-parse', `origin/${C}`);
    assert.equal(land.landMain(ccr, { checked: true }), true, 'main fast-forwards to a green coordinator commit with more landed on top');
    assert.equal(git(work, 'rev-parse', 'origin/main'), ccr);
    assert.equal(land.landMain(ccr2, { checked: true }), true, 'then to the head when its Check is green');
    assert.equal(git(work, 'rev-parse', 'origin/main'), ccr2);
    git(work, 'checkout', '-q', base); commit('stray'); git(work, 'push', '-q', '-f', 'origin', 'HEAD:refs/heads/main');
    assert.equal(land.landMain(ccr2, { checked: true }), false, 'main that has diverged is left alone');
    // a round: two branches holding the coordinator head land together, the third conflicts with the first and waits
    git(work, 'fetch', '-q', 'origin');
    const top = git(work, 'rev-parse', `origin/${C}`);
    const branch = (name: string, file: string, text: string) => { git(work, 'checkout', '-q', top); writeFileSync(join(work, file), text); git(work, 'add', file); git(work, 'commit', '-qm', name); const sha = git(work, 'rev-parse', 'HEAD'); git(work, 'push', '-q', 'origin', `HEAD:refs/heads/stream/${name}`); return sha; };
    const c = branch('c', 'c', 'c'), d = branch('d', 'd', 'd'), e = branch('e', 'c', 'not c');
    assert.deepEqual(land.landRound(top, [['stream/c', c], ['stream/d', d], ['stream/e', e]]), ['stream/c', 'stream/d'], 'two land in one round, the conflicting one waits');
    const round = git(work, 'rev-parse', `origin/${C}`);
    assert.equal(git(work, 'log', '-1', '--format=%s', round), `Land stream/d (${d.slice(0, 7)})`);
    assert.deepEqual(git(work, 'log', '-1', '--format=%P', round).split(' ')[1], d);
    assert.equal(git(work, 'show', `${round}:c`), 'c', 'both branches\' files are in');
    assert.equal(git(work, 'show', `${round}:d`), 'd');
    assert.equal(git(work, 'rev-list', '--count', '--first-parent', `${top}..${round}`), '2', 'one landing commit each, first-parent');
    // a red full Check names what landed since main
    const red = land.redRound(round);
    assert.ok(/stream\/c/.test(red) && /stream\/d/.test(red) && /^RED/.test(red), red);
    // a branch that last met the coordinator more than MAX_BEHIND first-parent commits back waits for its stream
    git(work, 'checkout', '-q', round); const far = commit('far'); git(work, 'push', '-q', 'origin', 'HEAD:refs/heads/stream/far');
    git(work, 'checkout', '-q', round);
    for (let k = 0; k <= land.MAX_BEHIND; k++) git(work, 'commit', '-q', '--allow-empty', '-m', `step ${k}`);
    git(work, 'push', '-q', 'origin', `HEAD:refs/heads/${C}`);
    assert.equal(land.landStream('stream/far', far, { checked: true }), false, 'too far behind does not land');
    assert.ok(!land.readyBranches(git(work, 'rev-parse', `origin/${C}`)).some(([n]: string[]) => n === 'stream/far'), 'nor is it ready');
  } finally { process.chdir(here); delete process.env.LAND_NO_DISPATCH; rmSync(tmp, { recursive: true, force: true }); }
});

test('a full Check on the coordinator branch starts Land itself, and Land sweeps on a push and on a timer', async () => {
  const { readFileSync } = await import('node:fs');
  // (d6d3514, 7 December: Land dispatched its full Check with its own token, so that run's end started no Land, and main
  // stayed put until some other Check ended or Land was run by hand)
  const check = readFileSync(join(root, '.github/workflows/check.yml'), 'utf8'), land = readFileSync(join(root, '.github/workflows/land.yml'), 'utf8');
  const job = check.slice(check.indexOf('\n  land:'));
  assert.ok(check.includes('\n  land:') && /needs: \[summary\]/.test(job) && /if: always\(\) && github\.ref == 'refs\/heads\/ccr-6f60bd2f-tyh2n9'/.test(job), 'the coordinator branch\'s Check has a last job that starts Land, whatever the verdict');
  assert.ok(/actions: write/.test(job) && /land\.yml\/dispatches/.test(job) && /inputs\[conclusion\]=\$RESULT/.test(job) && /inputs\[run\]=\$\{\{ github\.run_id \}\}/.test(job), 'with the verdict and its run id');
  assert.ok(/continue-on-error: true/.test(job), 'and never turns the run red');
  for (const k of ['branch', 'sha', 'conclusion', 'run']) assert.ok(new RegExp(`\\n      ${k}:`).test(land), `Land takes ${k}`);
  assert.ok(/push:\s*\n\s*branches: \[ccr-6f60bd2f-tyh2n9\]/.test(land), 'Land sweeps on a push to the coordinator branch');
  assert.ok(/schedule:\s*\n\s*- cron:/.test(land), 'and on a timer');
  assert.ok(/RUN_ID: \$\{\{ inputs\.run \}\}/.test(land), 'passing the run id on');
  // the run that started Land is still finishing: it isn't taken for a full Check running, so landing isn't held for it
  process.env.LAND_NO_DISPATCH = '1';
  try {
    const { pickRunning } = await import(join(root, 'tools/land.mjs'));
    const runs = [{ id: 7, head_sha: 'abc', status: 'in_progress' }, { id: 6, head_sha: 'old', status: 'in_progress' }];
    assert.equal(pickRunning(runs, 'abc', '7'), null, 'the reporting run is not a full Check running');
    assert.equal(pickRunning(runs, 'abc', '')?.id, 7, 'any other run on the head still holds landing');
    assert.equal(pickRunning([{ id: 8, head_sha: 'abc', status: 'queued' }, ...runs], 'abc', '7')?.id, 8, 'as does a second run on it');
    assert.equal(pickRunning([{ id: 7, head_sha: 'abc', status: 'completed' }], 'abc'), null, 'and none once it has ended');
  } finally { delete process.env.LAND_NO_DISPATCH; }
});

test('a red full Check names the change most likely to have done it', async () => {
  process.env.LAND_NO_DISPATCH = '1';
  try {
    const { suspects } = await import(join(root, 'tools/land.mjs'));
    const changes = [
      { name: 'stream/docs 1111111', files: ['docs/streams/x.md'] },
      { name: 'stream/camera 2222222', files: ['src/render/view/camera.ts'] },
      { name: 'stream/harness 3333333', files: ['tools/check.mjs'] },
      { name: 'stream/sound 4444444', files: ['src/sound/bells.ts', 'tools/checks/sound.mjs'] },
    ];
    const s = suspects(['camera'], changes);
    assert.equal(s[0].name, 'stream/camera 2222222', 'the change whose files a failed group covers comes first');
    assert.deepEqual(s.map((x: any) => x.name), ['stream/camera 2222222', 'stream/harness 3333333'], 'then one that changed the harness; docs and unrelated changes are left out');
    assert.equal(suspects(['sound', 'camera'], changes).slice(0, 1).map((x: any) => x.hits.length)[0], 2, 'one reaching more of the failed groups comes first');
    assert.deepEqual(suspects(['build'], changes).map((x: any) => x.name).sort(), ['stream/camera 2222222', 'stream/harness 3333333', 'stream/sound 4444444'], 'a failed build is reached by any code change');
    assert.deepEqual(suspects([], changes), [], 'nothing failed, nobody named');
  } finally { delete process.env.LAND_NO_DISPATCH; }
});

test('this morning replayed: hand pushes to the coordinator branch never starve the landings', async () => {
  // 05:07 a round landed (d6d3514) and its full Check ran; then six small pushes by hand (8037acf one line of
  // public/sw.js, five of docs), each starting a Check on the new head. Landings were held whenever a Check ran on the
  // head, so each push reset the wait and nothing landed for three hours; main fell behind a green commit too.
  const tmp = mkdtempSync(join(tmpdir(), 'land-')), origin = join(tmp, 'origin.git'), work = join(tmp, 'work');
  const git = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const here = process.cwd();
  try {
    git(tmp, 'init', '-q', '--bare', '-b', 'main', origin);
    git(tmp, 'clone', '-q', origin, work);
    git(work, 'config', 'user.name', 'test'); git(work, 'config', 'user.email', 'test@example.com'); git(work, 'config', 'commit.gpgsign', 'false');
    const commit = (file: string, msg = file) => { mkdirSync(dirname(join(work, file)), { recursive: true }); writeFileSync(join(work, file), msg); git(work, 'add', file); git(work, 'commit', '-qm', msg); return git(work, 'rev-parse', 'HEAD'); };
    const base = commit('base');
    git(work, 'push', '-q', 'origin', 'HEAD:refs/heads/main', `HEAD:refs/heads/${C}`);
    git(work, 'checkout', '-qb', 's'); const s = commit('src/s.ts'); git(work, 'push', '-q', 'origin', 'HEAD:refs/heads/stream/art-direction');
    process.chdir(work); process.env.LAND_NO_DISPATCH = '1';
    const land = await import(join(root, 'tools/land.mjs'));
    const plan = await import(join(root, 'tools/check-plan.mjs'));
    // the round lands, and while its run is going, it holds
    assert.equal(land.landStream('stream/art-direction', s, { checked: true }), true);
    git(work, 'fetch', '-q', 'origin'); git(work, 'checkout', '-q', `origin/${C}`);
    const round = git(work, 'rev-parse', 'HEAD'), subject = (c: string) => git(work, 'log', '-1', '--format=%s', c);
    const runs = [{ id: 1, head_sha: round, status: 'in_progress' }];
    assert.ok(land.holding(runs, round, subject(round)), 'a round\'s own run holds the next round');
    // six pushes by hand, each with its Check going on the new head
    const pushes = ['public/sw.js', 'docs/OWNERS.md', 'docs/COORDINATOR.md', 'docs/STREAM-BRIEF.md', 'docs/streams/x.md', 'docs/ROADMAP.md'].map((f, i) => {
      const c = commit(f, `hand push ${i + 1}`); git(work, 'push', '-q', 'origin', `HEAD:refs/heads/${C}`); runs.push({ id: 2 + i, head_sha: c, status: 'in_progress' }); return c;
    });
    for (const c of pushes) assert.equal(land.holding(runs, c, subject(c)), null, `a hand push (${subject(c)}) holds nothing, whatever runs on it`);
    // so a branch green meanwhile lands on top of the last one at once
    git(work, 'checkout', '-q', '-b', 't', pushes.at(-1)!); const t = commit('src/t.ts'); git(work, 'push', '-q', 'origin', 'HEAD:refs/heads/stream/trams');
    assert.equal(land.landStream('stream/trams', t, { checked: true }), true, 'a green branch lands while the hand pushes\' Checks run');
    // and the docs pushes cost no browser group: the round's run checks only what changed since main
    assert.deepEqual([...plan.groupsFor(['docs/OWNERS.md', 'docs/streams/x.md'])], [], 'docs alone: no browser group');
    assert.ok(plan.groupsFor(['public/sw.js'])!.size > 0, 'a line of the service worker: its groups');
    // main follows a green first-parent commit, even with newer runs going behind it
    assert.equal(land.landMain(pushes[3], { checked: true }), true, 'main takes a green hand push');
    assert.equal(git(work, 'rev-parse', 'origin/main'), pushes[3]);
  } finally { process.chdir(here); delete process.env.LAND_NO_DISPATCH; rmSync(tmp, { recursive: true, force: true }); }
});

test('a golden reference picture re-accepted on two branches lands, keeping the coordinator branch\'s', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'land-')), origin = join(tmp, 'origin.git'), work = join(tmp, 'work');
  const git = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const here = process.cwd();
  try {
    git(tmp, 'init', '-q', '--bare', '-b', 'main', origin);
    git(tmp, 'clone', '-q', origin, work);
    git(work, 'config', 'user.name', 'test'); git(work, 'config', 'user.email', 'test@example.com'); git(work, 'config', 'commit.gpgsign', 'false');
    const put = (file: string, text: string) => { mkdirSync(dirname(join(work, file)), { recursive: true }); writeFileSync(join(work, file), text); git(work, 'add', file); git(work, 'commit', '-qm', file); return git(work, 'rev-parse', 'HEAD'); };
    writeFileSync(join(work, '.gitattributes'), 'tools/golden/*.jpg merge=golden-ours\n'); git(work, 'add', '.gitattributes');
    const base = put('tools/golden/view.jpg', 'base\0');
    git(work, 'push', '-q', 'origin', `HEAD:refs/heads/main`, `HEAD:refs/heads/${C}`);
    git(work, 'checkout', '-qb', 'a'); const a = put('tools/golden/view.jpg', 'a\0'); git(work, 'push', '-q', 'origin', 'HEAD:refs/heads/stream/a');
    git(work, 'checkout', '-q', base); const b = put('tools/golden/view.jpg', 'b\0'); git(work, 'push', '-q', 'origin', 'HEAD:refs/heads/stream/b');
    process.chdir(work); process.env.LAND_NO_DISPATCH = '1';
    const land = await import(join(root, 'tools/land.mjs'));
    assert.deepEqual(land.landRound(base, [['stream/a', a], ['stream/b', b]]), ['stream/a', 'stream/b'], 'both land, the picture no longer a conflict');
    git(work, 'fetch', '-q', 'origin');
    assert.equal(git(work, 'show', `origin/${C}:tools/golden/view.jpg`).replace(/\0/g, ''), 'a', 'the coordinator branch\'s picture (landed first) is kept');
  } finally { process.chdir(here); delete process.env.LAND_NO_DISPATCH; rmSync(tmp, { recursive: true, force: true }); }
});

test('a stream head whose push started no Check gets one from the sweep', async () => {
  process.env.LAND_NO_DISPATCH = '1';
  try {
    const { strandedHeads, STRANDED } = await import(join(root, 'tools/land.mjs'));
    const now = 1_000_000_000, at: Record<string, number> = { old: now - STRANDED - 60000, older: now - 3 * STRANDED, fresh: now - 60000, ran: now - 5 * STRANDED };
    const v = (name: string, state: string) => ({ name: `stream/${name}`, sha: name, v: { state } });
    const got = strandedHeads([v('old', 'none'), v('fresh', 'none'), v('ran', 'green'), v('older', 'none')], (sha: string) => at[sha]!, now);
    assert.deepEqual(got.map((r: any) => r.name), ['stream/older', 'stream/old'], 'heads with no run, pushed a while ago, oldest first; not a fresh push (its run may be on its way), not one that ran');
  } finally { delete process.env.LAND_NO_DISPATCH; }
});

test('a red round: a clear culprit is reverted after an hour, an unclear one has its groups run once more', async () => {
  process.env.LAND_NO_DISPATCH = '1';
  try {
    const { redAction, REVERT_AFTER } = await import(join(root, 'tools/land.mjs'));
    const now = 10 * REVERT_AFTER, s = (name: string, hits: string[], broad = false) => ({ name, hits, broad, files: [] });
    const clear = [s('stream/camera 2222222', ['camera', 'layout']), s('stream/sound 4444444', ['camera'])];
    assert.equal(redAction({ sus: clear, redSince: now - REVERT_AFTER - 1, now }).kind, 'revert', 'a clear culprit, red over an hour: reverted');
    assert.equal(redAction({ sus: clear, redSince: now - REVERT_AFTER - 1, now }).landing, 'stream/camera 2222222');
    assert.equal(redAction({ sus: clear, redSince: now - 60000, now }).kind, 'wait', 'red only a minute: it waits');
    assert.equal(redAction({ sus: clear, redSince: now - 2 * REVERT_AFTER, now, landedSince: ['stream/camera'] }).kind, 'none', 'the stream landed again since: its new run decides');
    const tied = [s('stream/camera 2222222', ['camera']), s('stream/sound 4444444', ['camera'])];
    assert.equal(redAction({ sus: tied, redSince: 0, now }).kind, 'rerun', 'two suspects alike: not clear, so the failed groups run once more');
    assert.equal(redAction({ sus: tied, redSince: 0, now, attempt: 2 }).kind, 'none', 'and only once');
    assert.equal(redAction({ sus: [s('stream/harness 3333333', ['camera'], true)], redSince: 0, now }).kind, 'rerun', 'a culprit only through the harness or the build is not clear');
    assert.equal(redAction({ sus: [s('abc1234 "Fix docs" (pushed by hand)', ['camera'])], redSince: 0, now }).kind, 'rerun', 'a hand push is never reverted by Land');
    assert.equal(redAction({ sus: [], redSince: 0, now }).kind, 'rerun', 'no suspect at all: likely flaky');
  } finally { delete process.env.LAND_NO_DISPATCH; }
});

test('the red issue: the newest finished run decides, and a newer green one closes it while another run goes', async () => {
  const { redWatch } = await import(join(root, 'tools/land.mjs'));
  const r = (id: number, status: string, conclusion: string | null = null, run_attempt = 1) => ({ id, status, conclusion, run_attempt });
  assert.equal(redWatch([]), null, 'no run: nothing');
  assert.deepEqual(redWatch([r(1, 'completed', 'failure'), r(2, 'completed', 'success')]), { kind: 'green', run: r(2, 'completed', 'success') }, 'the newest finished green closes it');
  assert.equal(redWatch([r(1, 'completed', 'success'), r(2, 'completed', 'failure')])?.kind, 'red', 'the newest finished red opens it');
  assert.deepEqual(redWatch([r(1, 'completed', 'failure'), r(2, 'completed', 'success'), r(3, 'in_progress')]), { kind: 'green', run: r(2, 'completed', 'success') }, 'a newer run going: the green after the red still closes it');
  assert.equal(redWatch([r(1, 'completed', 'success'), r(2, 'completed', 'failure'), r(3, 'in_progress')]), null, 'the newest finished is red and a newer run goes: wait for it');
  assert.equal(redWatch([r(1, 'completed', 'success'), r(2, 'in_progress', null, 2)]), null, 'a red run being rerun, newer than the green: wait for the rerun');
  assert.equal(redWatch([r(1, 'completed', 'success'), r(2, 'completed', 'cancelled'), r(3, 'in_progress')])?.kind, 'green', 'cancelled runs count for nothing');
});

test('a dependency update lands as one commit of the project\'s own, and a breaking three update is held', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'land-')), origin = join(tmp, 'origin.git'), work = join(tmp, 'work');
  const git = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const here = process.cwd();
  try {
    git(tmp, 'init', '-q', '--bare', '-b', 'main', origin);
    git(tmp, 'clone', '-q', origin, work);
    git(work, 'config', 'user.name', 'dependabot[bot]'); git(work, 'config', 'user.email', 'bot@example.com'); git(work, 'config', 'commit.gpgsign', 'false');
    const put = (f: string, t: string) => { writeFileSync(join(work, f), t); git(work, 'add', f); git(work, 'commit', '-qm', f); return git(work, 'rev-parse', 'HEAD'); };
    const base = put('package.json', '{"v":1}');
    git(work, 'push', '-q', 'origin', 'HEAD:refs/heads/main', `HEAD:refs/heads/${C}`);
    git(work, 'checkout', '-qb', 'd'); const d = put('package.json', '{"v":2}'); git(work, 'push', '-q', 'origin', 'HEAD:refs/heads/dependabot/npm_and_yarn/vite-6.1.0');
    process.chdir(work); process.env.LAND_NO_DISPATCH = '1';
    const land = await import(join(root, 'tools/land.mjs'));
    assert.deepEqual(land.readyBranches(base).map((r: string[]) => r[0]), ['dependabot/npm_and_yarn/vite-6.1.0'], 'a dependency branch is ready like a stream\'s');
    assert.deepEqual(land.landRound(base, [['dependabot/npm_and_yarn/vite-6.1.0', d]]), ['dependabot/npm_and_yarn/vite-6.1.0']);
    git(work, 'fetch', '-q', 'origin'); const top = git(work, 'rev-parse', `origin/${C}`);
    assert.deepEqual(git(work, 'log', '-1', '--format=%P', top).split(' '), [base], 'one parent: the bot\'s commits stay out of the history');
    assert.equal(git(work, 'log', '-1', '--format=%an <%ae>', top), 'KyleLookingAround <KyleMck10@hotmail.com>', 'authored as the project notes require');
    assert.equal(git(work, 'show', `${top}:package.json`), '{"v":2}', 'with the update in');
    assert.deepEqual(land.readyBranches(top), [], 'and once in, the branch isn\'t ready again');
    // three across a version that can break the game is held; within one, it may land
    assert.equal(land.threeSafe('0.169.0', '0.169.4'), true);
    assert.equal(land.threeSafe('0.169.0', '0.170.0'), false, 'a minor while three is 0.x: held');
    assert.equal(land.threeSafe('1.2.0', '1.3.0'), true);
    assert.equal(land.threeSafe('1.9.0', '2.0.0'), false, 'a major: held');
  } finally { process.chdir(here); delete process.env.LAND_NO_DISPATCH; rmSync(tmp, { recursive: true, force: true }); }
});

test('the newest green commit below a head that is not green yet', async () => {
  const land = await import(join(root, 'tools/land.mjs'));
  const v: Record<string, string> = { c3: 'running', c2: 'red', c1: 'green', c0: 'green' };
  const got = land.newestGreen(['c2', 'c1', 'c0'], (s: string) => ({ state: v[s] }));
  assert.equal(got?.sha, 'c1', 'the newest green one, not an older');
  assert.equal(land.newestGreen(['c2'], (s: string) => ({ state: v[s] })), null, 'none green: nothing');
});
