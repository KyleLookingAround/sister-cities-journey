// Landing by rule (tools/land.mjs) in a throwaway repo with a local origin: a stream branch that holds the coordinator
// branch's head lands as a merge commit authored as the project notes require; one that's behind, or whose head moved,
// doesn't; main fast-forwards to the coordinator's head and not when it has diverged. node:test, git needed; nothing
// is started on GitHub (LAND_NO_DISPATCH).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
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
