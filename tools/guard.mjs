// What a branch's changes take away from the checks, said loudly so it can't happen unseen (7 December: a test file of
// the same name replaced another stream's tests, and nothing warned): against where the branch last met the coordinator
// branch, the test files it deletes or rewrites wholesale, how many `test(` cases it drops, the check groups it deletes,
// and the paths it drops from a group's `Covers:` line. A removal that a commit message on the branch owns up to (it
// names "test", "check" or "Covers" with "remove", "drop", "replace", "rename" or "merge") is listed but not warned.
// Prints one line per finding (nothing when there's none); the Check's `fresh` job puts them at the top of the summary as
// warnings, and tools/green.mjs adds a short note.
//   node tools/guard.mjs [<commit> [<base>]]     (HEAD; the merge-base with origin/ccr-6f60bd2f-tyh2n9)
import { execFileSync } from 'node:child_process';
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const git = (...a) => execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 26 }).trim();
const tryGit = (...a) => { try { return git(...a); } catch { return null; } };
const cases = text => (text.match(/^\s*test\(/gm) ?? []).length;
const names = text => [...text.matchAll(/^\s*test\((['"`])(.*?)\1/gm)].map(m => m[2]);
const covers = text => new Set(((text.split('\n').find(l => /^\/\/ Covers:/.test(l)) ?? '').replace(/^\/\/ Covers:/, '').trim().split(/\s+/).filter(Boolean)));

/** [{ what, owned }] for `sha` against `base`. */
export function guard(sha = 'HEAD', base = null) {
  base ??= tryGit('merge-base', sha, 'refs/remotes/origin/ccr-6f60bd2f-tyh2n9');
  if (!base) return [];
  const said = git('log', '--format=%B', `${base}..${sha}`);
  const owned = kind => new RegExp(`\\b(remov|drop|replac|renam|merg)\\w*\\b[^\\n]*\\b${kind}|\\b${kind}\\w*\\b[^\\n]*\\b(remov|drop|replac|renam|merg)`, 'i').test(said);
  const out = [], show = (p, at) => tryGit('show', `${at}:${p}`) ?? '';
  for (const line of git('diff', '--name-status', '-M', base, sha, '--', 'test/', 'tools/checks/').split('\n').filter(Boolean)) {
    const [st, a, b] = line.split('\t'), isTest = a.startsWith('test/');
    if (st === 'D') out.push({ what: `${isTest ? 'deletes the test file' : 'deletes the check group'} ${a}${isTest ? ` (${cases(show(a, base))} cases)` : ''}`, owned: owned(isTest ? 'test' : 'check') });
    else if (st === 'M' && isTest) {
      const old = show(a, base), now = show(a, sha), [, del] = git('diff', '--numstat', base, sha, '--', a).split('\t').map(Number);
      const lines = old.split('\n').length;
      const was = names(old), kept = was.filter(n => names(now).includes(n)).length;
      if ((lines > 20 && del > lines * 0.6) || (was.length >= 2 && kept < was.length * 0.4)) out.push({ what: `rewrites the test file ${a} (${del} of its ${lines} lines replaced, ${kept} of its ${was.length} cases kept by name)`, owned: owned('test') });
      else if (cases(now) < cases(old)) out.push({ what: `drops ${cases(old) - cases(now)} test cases from ${a}`, owned: owned('test') });
    } else if (st === 'M' && !isTest) {
      const gone = [...covers(show(a, base))].filter(w => !covers(show(a, sha)).has(w));
      if (gone.length) out.push({ what: `drops ${gone.join(' ')} from ${a}'s Covers: line`, owned: owned('covers') });
    } else if (st.startsWith('R') && isTest && cases(show(b, sha)) < cases(show(a, base))) out.push({ what: `renames ${a} to ${b} and drops ${cases(show(a, base)) - cases(show(b, sha))} test cases`, owned: owned('test') });
  }
  return out;
}

if (process.argv[1] && relative(process.argv[1], fileURLToPath(import.meta.url)) === '') {
  const [sha, base] = process.argv.slice(2);
  for (const f of guard(sha, base)) console.log(`${f.owned ? 'said so: ' : ''}this branch ${f.what}`);
}
