// The data bundle (tools/data.mjs): packing is deterministic, the content hash follows the files and nothing else,
// and a fetched bundle unpacks to the same content, its sha256 checked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

const TOOL = '../tools/data.mjs';
const data: any = await import(TOOL);
const F = ['a', 'b/c'];

function tree(): string {
  const d = mkdtempSync(join(tmpdir(), 'bundle-'));
  mkdirSync(join(d, 'a'), { recursive: true }); mkdirSync(join(d, 'b/c/d'), { recursive: true });
  writeFileSync(join(d, 'a/one.json'), '{"x":1}'); writeFileSync(join(d, 'b/c/d/two.json'), '{"y":[1,2]}'); writeFileSync(join(d, 'b/c/three.txt'), 'z');
  writeFileSync(join(d, 'b/out.json'), 'not bundled');
  return d;
}

test('the content hash follows the bundled files only, not their times', () => {
  const d = tree();
  try {
    const h = data.contentHash(d, F);
    assert.equal(h.files, 3);
    writeFileSync(join(d, 'b/out.json'), 'changed, not bundled'); utimesSync(join(d, 'a/one.json'), 1, 1);
    assert.equal(data.contentHash(d, F).hash, h.hash, 'a file outside, and a time, change nothing');
    writeFileSync(join(d, 'a/one.json'), '{"x":2}');
    assert.notEqual(data.contentHash(d, F).hash, h.hash, 'a bundled file does');
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('a pack is the same bytes twice, and fetched it unpacks to the same content', async () => {
  const d = tree(), out = mkdtempSync(join(tmpdir(), 'unpack-'));
  try {
    const p1 = data.pack(join(d, 'x/1.tar.gz'), d, F), p2 = data.pack(join(d, 'x/2.tar.gz'), d, F);
    assert.equal(p1.sha256, p2.sha256);
    const gz = readFileSync(join(d, 'x/1.tar.gz'));
    const pin = { hash: p1.hash, sha256: p1.sha256, url: 'https://example.invalid/b.tar.gz', folders: F };
    const got = await data.fetchBundle(pin, out, async () => new Response(gz));
    assert.equal(got.hash, p1.hash);
    assert.equal(readFileSync(join(out, 'b/c/d/two.json'), 'utf8'), '{"y":[1,2]}');
    await assert.rejects(data.fetchBundle({ ...pin, sha256: createHash('sha256').update('x').digest('hex') }, out, async () => new Response(gz)), /sha256/);
  } finally { rmSync(d, { recursive: true, force: true }); rmSync(out, { recursive: true, force: true }); }
});
