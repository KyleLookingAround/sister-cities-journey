// Compact lines (src/sim/compact.ts): every corridor, link and place file comes back from its compact form exactly as
// it is on disk, so the sim on the page reads what the tests read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { compactLines, expandLines, encodeLine6, decodeLine6 } from '../src/sim/compact.ts';

const dir = new URL('../src/data/network/', import.meta.url);

test('a line round-trips exactly, negative and far east included', () => {
  const pts: [number, number][] = [[51.532704, -0.126396], [-33.8688, 151.2093], [0, 179.999999], [-89.5, -180], [64.1, -21.9]];
  assert.deepEqual(decodeLine6(encodeLine6(pts)), pts);
});

test('every corridor, link and place file comes back the same from its compact form', () => {
  let n = 0, before = 0, after = 0;
  for (const sub of ['corridors', 'links', 'places']) for (const f of readdirSync(new URL(sub + '/', dir))) {
    if (!f.endsWith('.json')) continue;
    const text = readFileSync(new URL(`${sub}/${f}`, dir), 'utf8'), o = JSON.parse(text), c = JSON.stringify(compactLines(o));
    assert.deepEqual(expandLines(JSON.parse(c)), o, `${sub}/${f}`);
    before += JSON.stringify(o).length; after += c.length; n++;
  }
  assert.ok(n > 100 && after < before * 0.8, `${n} files, ${before} → ${after} bytes`);
});
