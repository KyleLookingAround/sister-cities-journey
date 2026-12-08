// The workflows' time limits (.github/workflows/*.yml): every step's limit is below its job's, and its steps' limits
// together leave the job room for its unlimited steps, so a slow step fails by itself rather than the job being cancelled
// whole (7 December: the pictures step had 40 minutes in a 20-minute build job, so every publish from 15:52 was
// cancelled, and the deploy and its smoke check never ran). A job with steps that have limits must have its own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', '.github', 'workflows');

/** Each job's limit and its steps' limits, by indentation (jobs at 2 spaces, their keys at 4, steps' keys at 8). */
function limits(text: string) {
  const jobs: { name: string; limit: number | null; steps: number[] }[] = [];
  let inJobs = false, job: (typeof jobs)[number] | null = null;
  for (const line of text.split('\n')) {
    if (/^jobs:\s*$/.test(line)) { inJobs = true; continue; }
    if (!inJobs) continue;
    if (/^\S/.test(line)) { inJobs = false; continue; }
    const j = line.match(/^ {2}([\w-]+):\s*$/); if (j) { job = { name: j[1]!, limit: null, steps: [] }; jobs.push(job); continue; }
    const t = line.match(/^( +)timeout-minutes:\s*(\d+)/); if (!t || !job) continue;
    if (t[1]!.length === 4) job.limit = Number(t[2]); else if (t[1]!.length >= 8) job.steps.push(Number(t[2]));
  }
  return jobs;
}

test('every step\'s time limit fits inside its job\'s', () => {
  const files = readdirSync(dir).filter(f => /\.ya?ml$/.test(f));
  assert.ok(files.includes('deploy.yml') && files.includes('check.yml'));
  for (const f of files) for (const j of limits(readFileSync(join(dir, f), 'utf8'))) {
    if (!j.steps.length) continue;
    assert.ok(j.limit !== null, `${f}: the job ${j.name} has steps with limits, so it needs its own`);
    for (const s of j.steps) assert.ok(s < j.limit!, `${f}: a step in ${j.name} may take ${s} minutes, its job only ${j.limit}`);
    const sum = j.steps.reduce((a, b) => a + b, 0);
    assert.ok(sum + 5 <= j.limit!, `${f}: ${j.name}'s steps may take ${sum} minutes together, leaving its ${j.limit} too little for the rest`);
  }
});
