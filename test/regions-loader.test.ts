// The region loader (tools/regions.mjs): one function hands a tool a region's files, the same wherever they came from.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const TOOL = '../tools/regions.mjs';
const regions: any = await import(TOOL);

test('a region hands back its files, relative and sorted, read on asking', async () => {
  const d = mkdtempSync(join(tmpdir(), 'regions-'));
  try {
    mkdirSync(join(d, 'r1/terrain/fine'), { recursive: true }); mkdirSync(join(d, 'r2'));
    writeFileSync(join(d, 'r1/tiles.json'), '{"fine":["1_2"]}'); writeFileSync(join(d, 'r1/terrain/base.json'), '{}'); writeFileSync(join(d, 'r1/terrain/fine/1_2.txt'), 'h');
    assert.deepEqual(await regions.regionIds(d), ['r1', 'r2']);
    const r = await regions.regionFiles('r1', d);
    assert.deepEqual(r.files, ['terrain/base.json', 'terrain/fine/1_2.txt', 'tiles.json']);
    assert.ok(r.has('tiles.json') && !r.has('world/x.txt'));
    assert.deepEqual(r.json('tiles.json'), { fine: ['1_2'] });
    assert.equal(r.read('terrain/fine/1_2.txt').toString(), 'h');
    assert.throws(() => r.read('world/x.txt'), /has no world\/x.txt/);
    assert.equal(await regions.regionFiles('nowhere', d), null);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('the committed regions all load, each with its terrain base', async () => {
  const ids: string[] = await regions.regionIds();
  assert.ok(ids.length > 10);
  for (const id of ids) assert.ok((await regions.regionFiles(id)).has('terrain/base.json'), id);
});
