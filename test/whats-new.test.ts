// What's new from its files (tools/whats-new.mjs): every file in src/data/whats-new/ is the right shape and named for its
// id, the ids are unique, and the combined list is newest first (by date, then order). node:test.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const TOOL = '../tools/whats-new.mjs';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const wn: any = await import(TOOL);

test('every entry file is well formed', () => {
  const { list, bad } = wn.entries();
  assert.deepEqual(bad, []);
  assert.ok(list.length > 0);
  assert.equal(new Set(list.map((e: { id: string }) => e.id)).size, list.length);
});

test('the combined list is newest first', () => {
  const { list } = wn.entries();
  for (let i = 1; i < list.length; i++) assert.ok(list[i - 1].date >= list[i].date, `${list[i - 1].id} before ${list[i].id}`);
  for (const e of list) assert.deepEqual(Object.keys(e), ['date', 'id', 'items']);
});
