// What a branch takes away from the checks (tools/guard.mjs), in a throwaway repo: a test file rewritten wholesale (as
// test/land.test.ts was, 7 December), test cases dropped, a check group deleted and a path dropped from a Covers: line are
// each named; a commit message that owns up to a removal turns its warning into a note.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('a branch that takes tests away is named, unless it says so', async () => {
  const work = mkdtempSync(join(tmpdir(), 'guard-')), here = process.cwd();
  const git = (...a: string[]) => execFileSync('git', a, { cwd: work, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const put = (f: string, t: string) => { mkdirSync(dirname(join(work, f)), { recursive: true }); writeFileSync(join(work, f), t); git('add', '-A'); };
  const cases = (n: number, tag: string) => Array.from({ length: n }, (_, i) => `test('${tag} ${i}', () => {\n  // a line\n  // another\n});`).join('\n');
  try {
    git('init', '-q', '-b', 'main'); git('config', 'user.name', 't'); git('config', 'user.email', 't@e'); git('config', 'commit.gpgsign', 'false');
    put('test/land.test.ts', cases(8, 'land cover')); put('test/keep.test.ts', cases(4, 'keep'));
    put('tools/checks/a.mjs', '// A group.\n// Covers: src/a.ts src/b.ts\nexport default async () => {};\n'); put('tools/checks/b.mjs', '// B.\n// Covers: src/b.ts\n');
    git('commit', '-qm', 'base'); const base = git('rev-parse', 'HEAD');
    put('test/land.test.ts', cases(9, 'landing')); put('test/keep.test.ts', cases(3, 'keep'));
    put('tools/checks/a.mjs', '// A group.\n// Covers: src/a.ts\nexport default async () => {};\n'); git('rm', '-q', 'tools/checks/b.mjs');
    git('commit', '-qm', 'Land green stream branches by rule');
    process.chdir(work);
    const { guard } = await import(join(root, 'tools/guard.mjs'));
    const found = guard('HEAD', base), text = found.map((f: any) => f.what).join(' | ');
    assert.ok(/rewrites the test file test\/land\.test\.ts/.test(text), text);
    assert.ok(/drops 1 test cases from test\/keep\.test\.ts/.test(text), text);
    assert.ok(/deletes the check group tools\/checks\/b\.mjs/.test(text), text);
    assert.ok(/drops src\/b\.ts from tools\/checks\/a\.mjs's Covers: line/.test(text), text);
    assert.ok(found.every((f: any) => !f.owned), 'none of it said so');
    git('commit', '-q', '--allow-empty', '-m', 'Replace the old land tests, and remove the check b');
    assert.ok(guard('HEAD', base).filter((f: any) => /test file|check group/.test(f.what)).every((f: any) => f.owned), 'said so in a commit message: a note, not a warning');
  } finally { process.chdir(here); rmSync(work, { recursive: true, force: true }); }
});
