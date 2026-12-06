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
    assert.equal(land.landStream('stream/a', base, { checked: true }), false, 'a head that moved does not land');
    assert.equal(land.landStream('stream/a', a, { checked: true }), true, 'a branch holding the coordinator head lands');
    const ccr = git(work, 'rev-parse', `origin/${C}`);
    assert.deepEqual(git(work, 'log', '-1', '--format=%P', ccr).split(' '), [base, a], 'a merge of the two heads');
    assert.equal(git(work, 'log', '-1', '--format=%s|%an|%ae', ccr), `Land stream/a (${a.slice(0, 7)})|KyleLookingAround|KyleMck10@hotmail.com`);
    assert.equal(git(work, 'rev-parse', `${ccr}^{tree}`), git(work, 'rev-parse', `${a}^{tree}`), 'the stream head\'s tree');
    assert.equal(land.landStream('stream/old', old, { checked: true }), false, 'a branch behind the coordinator does not land');
    assert.equal(land.landStream('stream/a', a, { checked: true }), false, 'nor one already in');
    assert.equal(land.landMain(base, { checked: true }), false, 'main does not follow an old coordinator head');
    assert.equal(land.landMain(ccr, { checked: true }), true, 'main fast-forwards to the coordinator head');
    assert.equal(git(work, 'rev-parse', 'origin/main'), ccr);
    git(work, 'checkout', '-q', base); commit('stray'); git(work, 'push', '-q', '-f', 'origin', 'HEAD:refs/heads/main');
    assert.equal(land.landMain(ccr, { checked: true }), false, 'main that has diverged is left alone');
  } finally { process.chdir(here); delete process.env.LAND_NO_DISPATCH; rmSync(tmp, { recursive: true, force: true }); }
});
