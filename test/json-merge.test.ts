// The JSON merge driver (tools/json-merge.mjs, .gitattributes) on fake concurrent changes in a throwaway repo: two
// branches each add a corridor and its pattern to the network's index, and each add an item to the same culture pack
// list (with ids, and without); a real merge with the driver registered is clean, keeps both sides' additions, and the
// index's junctions are worked out again from both. A value changed differently on both sides still stops the merge
// with conflict markers. Also merge3 on its own. node:test, git needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const TOOL = '../tools/json-merge.mjs', NET = '../tools/line/network.mjs';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const jm: any = await import(TOOL);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { junctionsOf }: any = await import(NET);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = any;

function repo() {
  const dir = mkdtempSync(join(tmpdir(), 'json-merge-'));
  const git = (...a: string[]) => execFileSync('git', a, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', process.env.MERGE_DEBUG ? 'inherit' : 'pipe'] });
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'test'); git('config', 'user.email', 'test@example.com'); git('config', 'commit.gpgsign', 'false');
  git('config', 'merge.json-by-id.driver', `node ${join(root, 'tools/json-merge.mjs')} %O %A %B %P`);
  writeFileSync(join(dir, '.gitattributes'), readFileSync(join(root, '.gitattributes')));
  for (const f of ['src/data/network/network.json', 'src/data/packs/de.json', 'src/data/packs/at.json']) {
    mkdirSync(join(dir, dirname(f)), { recursive: true }); writeFileSync(join(dir, f), readFileSync(join(root, f)));
  }
  git('add', '-A'); git('commit', '-qm', 'base');
  const edit = (f: string, fn: (d: J) => void, indent: number | string) => { const p = join(dir, f), d = JSON.parse(readFileSync(p, 'utf8')); fn(d); writeFileSync(p, JSON.stringify(d, null, indent) + '\n'); };
  return { dir, git, edit, read: (f: string) => readFileSync(join(dir, f), 'utf8'), done: () => rmSync(dir, { recursive: true, force: true }) };
}

// a made-up corridor between two real places, so it meets the network at them
function corridor(net: J, id: string, stations: string[]) {
  const like = Object.values(net.corridors)[0] as J;
  net.corridors[id] = { ...like, name: id, paths: { main: { ...(Object.values(like.paths)[0] as J), stations } } };
  net.patterns.push({ ...net.patterns[0], id: `p-${id}`, corridor: id, path: 'main' });
  net.junctions = junctionsOf(net);
}

test('two branches adding to the network index and the packs merge cleanly', () => {
  const r = repo();
  try {
    const net0 = JSON.parse(r.read('src/data/network/network.json'));
    const like = Object.values(net0.corridors)[0] as J, [p0, p1] = (Object.values(like.paths)[0] as J).stations as [string, string];
    r.git('checkout', '-qb', 'a');
    r.edit('src/data/network/network.json', d => corridor(d, 'test-line-a', [p0, p1]), 1);
    r.edit('src/data/packs/de.json', d => { d.items.push({ kind: 'poster', id: 'test-a', box: [0, 0, 1, 1], paths: [] }); }, 2);
    r.edit('src/data/packs/at.json', d => { d.items.push({ kind: 'phrase', text: 'from a', weight: 1 }); d.tags.push('test-a'); }, 2);
    r.git('commit', '-qam', 'a');
    r.git('checkout', '-q', 'main'); r.git('checkout', '-qb', 'b');
    r.edit('src/data/network/network.json', d => corridor(d, 'test-line-b', [p1, p0]), 1);
    r.edit('src/data/packs/de.json', d => { d.items.push({ kind: 'poster', id: 'test-b', box: [0, 0, 2, 2], paths: [] }); d.name += ' (b)'; }, 2);
    r.edit('src/data/packs/at.json', d => { d.items.push({ kind: 'phrase', text: 'from b', weight: 1 }); d.tags.push('test-b'); }, 2);
    r.git('commit', '-qam', 'b');
    r.git('merge', '-q', '--no-edit', 'a');   // throws if the merge stops
    const net = JSON.parse(r.read('src/data/network/network.json'));
    assert.ok(net.corridors['test-line-a'] && net.corridors['test-line-b'], 'both corridors');
    assert.equal(Object.keys(net.corridors).length, Object.keys(net0.corridors).length + 2);
    assert.ok(net.patterns.some((p: J) => p.id === 'p-test-line-a') && net.patterns.some((p: J) => p.id === 'p-test-line-b'), 'both patterns');
    assert.deepEqual(net.junctions, junctionsOf(net), 'the junctions worked out from both');
    const de = JSON.parse(r.read('src/data/packs/de.json')), at = JSON.parse(r.read('src/data/packs/at.json'));
    assert.ok(de.items.some((i: J) => i.id === 'test-a') && de.items.some((i: J) => i.id === 'test-b') && de.name.endsWith('(b)'));
    assert.ok(at.items.some((i: J) => i.text === 'from a') && at.items.some((i: J) => i.text === 'from b'));
    assert.ok(at.tags.includes('test-a') && at.tags.includes('test-b'));
  } finally { r.done(); }
});

test('a value changed differently on both sides stops the merge with conflict markers', () => {
  const r = repo();
  try {
    r.git('checkout', '-qb', 'a'); r.edit('src/data/packs/de.json', d => { d.name = 'A'; d.lang = 'x'; }, 2); r.git('commit', '-qam', 'a');
    r.git('checkout', '-q', 'main'); r.git('checkout', '-qb', 'b'); r.edit('src/data/packs/de.json', d => { d.name = 'B'; d.lang = 'y'; }, 2); r.git('commit', '-qam', 'b');
    assert.throws(() => r.git('merge', '-q', '--no-edit', 'a'));
    assert.match(r.read('src/data/packs/de.json'), /<<<<<<< /);
  } finally { r.done(); }
});

test('merge3: by key, by id, lists as sets, and conflicts', () => {
  assert.deepEqual(jm.merge3({ a: 1, b: 2 }, { a: 1, b: 3 }, { a: 4, b: 2 }), { a: 4, b: 3 });
  assert.deepEqual(jm.merge3([{ id: 'x', v: 1 }], [{ id: 'x', v: 1 }, { id: 'o' }], [{ id: 't' }, { id: 'x', v: 2 }]), [{ id: 't' }, { id: 'x', v: 2 }, { id: 'o' }]);
  assert.deepEqual(jm.merge3(['a', 'b'], ['a', 'b', 'c'], ['b', 'd']), ['b', 'd', 'c']);
  assert.throws(() => jm.merge3({ a: 1 }, { a: 2 }, { a: 3 }));
  assert.throws(() => jm.merge3([1, 2], [1, 3], [4, 2]));
});
