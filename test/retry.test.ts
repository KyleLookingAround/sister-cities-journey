// Fetching with patience (src/app/retry.ts): a file that comes on a later try is returned; one that never comes is null
// and listed in givenUp(), under the caller's name or the last error.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { retrying, givenUp } from '../src/app/retry.ts';

test('a file given up is listed by name; one that comes late is not', async () => {
  let n = 0;
  assert.equal(await retrying(async () => { if (++n < 3) throw new Error('not yet'); return 'ok'; }, 4, 1), 'ok');
  assert.equal(givenUp().length, 0, 'nothing given up yet');
  assert.equal(await retrying(() => Promise.reject(new Error('503 terrain-1_2.json')), 3, 1, 'terrain base 1_2'), null);
  assert.equal(await retrying(() => Promise.reject(new Error('503 places/x.json')), 2, 1), null);
  assert.deepEqual(givenUp().map(g => [g.what, g.tries]), [['terrain base 1_2', 3], ['503 places/x.json', 2]]);
});
