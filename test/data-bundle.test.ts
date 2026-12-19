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

test('staged data over the pin: what a writer stages, a fresh tree gets from the pin and data/incoming', async () => {
  const d = tree(), inc = mkdtempSync(join(tmpdir(), 'incoming-')), out = mkdtempSync(join(tmpdir(), 'fresh-'));
  try {
    const p = data.pack(join(d, 'x/b.tar.gz'), d, F), gz = readFileSync(join(d, 'x/b.tar.gz'));
    const pin = { hash: p.hash, sha256: p.sha256, url: 'https://example.invalid/b.tar.gz', folders: F }, manifest = p.lines;
    const get = async () => new Response(gz);
    // nothing staged: the tree should be the pin, and nothing is staged from it
    assert.equal(data.expectedHash(pin, data.incoming(inc, F), manifest), p.hash);
    assert.deepEqual(data.stage(manifest, d, inc, F), { changed: [], removed: [] });
    // a writer changes one file, adds one and removes one
    writeFileSync(join(d, 'a/one.json'), '{"x":3}'); writeFileSync(join(d, 'a/new.json'), '[]'); rmSync(join(d, 'b/c/three.txt'));
    const s = data.stage(manifest, d, inc, F);
    assert.deepEqual([s.changed.sort(), s.removed], [['a/new.json', 'a/one.json'], ['b/c/three.txt']]);
    const staged = data.incoming(inc, F), want = data.expectedHash(pin, staged, manifest);
    assert.equal(want, data.contentHash(d, F).hash, 'the pin with the staged data applied is the writer\'s tree');
    // a fresh tree: fetched, the staged data applied, and checked
    const r = await data.materialise(pin, staged, out, get, manifest);
    assert.ok(r.fetched);
    assert.equal(data.contentHash(out, F).hash, want);
    assert.equal(readFileSync(join(out, 'a/new.json'), 'utf8'), '[]');
    // again: nothing to do; and a stale staged copy over a tree at the pin is applied without a download
    assert.equal((await data.materialise(pin, staged, out, async () => { throw new Error('no download expected'); }, manifest)).fetched, false);
    // a stale manifest can't vouch for staged data
    assert.throws(() => data.expectedHash({ ...pin, hash: 'f'.repeat(64) }, staged, manifest), /manifest/);
  } finally { for (const x of [d, inc, out]) rmSync(x, { recursive: true, force: true }); }
});

test('staged data over the pin: a folder bundled since the pin is staged and checked too', async () => {
  const d = tree(), inc = mkdtempSync(join(tmpdir(), 'incoming-')), out = mkdtempSync(join(tmpdir(), 'fresh-'));
  try {
    const p = data.pack(join(d, 'x/b.tar.gz'), d, F), gz = readFileSync(join(d, 'x/b.tar.gz'));
    const pin = { hash: p.hash, sha256: p.sha256, url: 'https://example.invalid/b.tar.gz', folders: F }, manifest = p.lines;
    // (descriptions joined BUNDLED after this pin: a branch stages its files, and a fresh tree gets them)
    const more = [...F, 'descriptions'];
    mkdirSync(join(d, 'descriptions'), { recursive: true }); writeFileSync(join(d, 'descriptions/GB.json'), '{"langs":["en"],"items":{}}');
    data.stage(manifest, d, inc, more);
    const staged = data.incoming(inc, more), want = data.expectedHash(pin, staged, manifest);
    assert.equal(want, data.contentHash(d, more).hash);
    const r = await data.materialise(pin, staged, out, async () => new Response(gz), manifest);
    assert.equal(r.hash, want);
    assert.equal(readFileSync(join(out, 'descriptions/GB.json'), 'utf8'), '{"langs":["en"],"items":{}}');
    // and with nothing staged, a tree left holding that folder is brought back to the pin
    assert.equal((await data.materialise(pin, data.incoming(join(inc, 'none'), more), out, async () => new Response(gz), manifest)).hash, p.hash);
  } finally { for (const x of [d, inc, out]) rmSync(x, { recursive: true, force: true }); }
});

test('missing data is named: a folder absent or empty, and nothing before anything is pinned', () => {
  const d = tree();
  try {
    assert.deepEqual(data.missing({ folders: F }, d), []);
    rmSync(join(d, 'a'), { recursive: true }); mkdirSync(join(d, 'a'));
    rmSync(join(d, 'b/c'), { recursive: true });
    assert.deepEqual(data.missing({ folders: F }, d), ['a', 'b/c']);
    assert.deepEqual(data.missing(null, d), []);
  } finally { rmSync(d, { recursive: true, force: true }); }
});
