// The sights' descriptions (src/sim/descriptions.ts, tools/descriptions.mjs): a line in the language asked for, else
// English, else any; and the files themselves, where the data's here, in shape and within Europe's 20 MB.
// node:test, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { describe } from '../src/sim/descriptions.ts';
import type { DescriptionsDef } from '../src/sim/types.ts';

const def: DescriptionsDef = { langs: ['en', 'de'], items: { Q1: [40, 'cathedral in Cologne', 'Kathedrale in Köln'], Q2: [3, '', 'Burg in der Eifel'] } };

test('descriptions: in the language asked for, else English, else any it has', () => {
  assert.deepEqual(describe(def, 'Q1', 'de-DE'), { text: 'Kathedrale in Köln', lang: 'de', known: 40 });
  assert.equal(describe(def, 'Q1', 'fr-FR')?.text, 'cathedral in Cologne');
  assert.equal(describe(def, 'Q2', 'en-GB')?.text, 'Burg in der Eifel');
  assert.equal(describe(def, 'Q3'), null);
  assert.equal(describe(null, 'Q1'), null);
});

const dir = new URL('../src/data/descriptions/', import.meta.url);
test('descriptions: each country\'s file in shape, Europe within 20 MB', { skip: !existsSync(dir) }, () => {
  let bytes = 0;
  for (const f of readdirSync(dir)) {
    const u = new URL(f, dir), d = JSON.parse(readFileSync(u, 'utf8')) as DescriptionsDef; bytes += statSync(u).size;
    assert.equal(d.langs[0], 'en', f);
    for (const [q, it] of Object.entries(d.items)) {
      assert.match(q, /^Q\d+$/, f);
      assert.ok(it.length === d.langs.length + 1 && Number.isInteger(it[0]) && it.slice(1).some(x => x), `${f} ${q}`);
    }
  }
  assert.ok(bytes < 20e6, `${(bytes / 1e6).toFixed(1)} MB`);
});
