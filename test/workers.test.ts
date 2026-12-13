// The background workers' pool (src/workers/pool.ts) and its jobs (src/workers/jobs.ts): with no workers (Node, a
// test, before the start screen) a job runs inline and gives the very result the function gives; a result's typed
// arrays are found for transferring, each buffer once. node:test, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runJob, poolStats } from '../src/workers/pool.ts';
import { buffersOf } from '../src/workers/transfer.ts';
import { decodeWorld } from '../src/render/world/tiles.ts';

test('a job runs inline where there are no workers, with the same result as the function', async () => {
  const key = '-1_0', text = readFileSync(new URL(`../src/data/world/${key}.txt`, import.meta.url), 'utf8');
  const got = await runJob('decodeWorld', { key, text });
  assert.deepEqual(got, decodeWorld(key, text));
  assert.equal(poolStats().workers, 0);
  assert.ok(poolStats().inline >= 1);
});

test("a result's typed arrays are listed for transfer, each buffer once", () => {
  const a = new Float32Array(4), b = new Uint8Array(2), shared = new Float32Array(a.buffer, 4, 2);
  const list = buffersOf({ a, n: 1, s: 'x', more: [{ b }, { shared }], none: null });
  assert.equal(list.length, 2);
  assert.ok(list.includes(a.buffer as ArrayBuffer) && list.includes(b.buffer as ArrayBuffer));
});
