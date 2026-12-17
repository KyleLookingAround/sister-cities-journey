// The repository's map (tools/map.mjs) on the repository itself: it finds the owners in docs/OWNERS.md and the
// coordinator's directory, the check groups' Covers: lines, the imports, the tests that reach a file, the docs that
// name it and the tools that write a data file; and it stays quick enough to build at a session's start.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const TOOL = '../tools/map.mjs';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { build }: any = await import(TOOL);
const m = build();
const has = (a: string, k: string, b: string) => m.edges.some((e: [string, string, string]) => e[0] === a && e[1] === k && e[2] === b);

test('builds quickly, with a node of every kind', () => {
  assert.ok(m.ms < 5000, `${m.ms} ms`);
  const kinds = new Set(Object.values(m.nodes).map((n: unknown) => (n as { kind: string }).kind));
  for (const k of ['file', 'area', 'stream', 'group', 'test', 'section', 'decision', 'source', 'tool', 'symbol']) assert.ok(kinds.has(k), k);
});

test('owners from the owners table, and the directory\'s extras over it', () => {
  assert.equal(m.nodes['file:src/render/view/clearance.ts'].owner, 'area-review');
  assert.equal(m.nodes['file:src/render/line/line.ts'].owner, 'slice-polish');
  assert.match(m.nodes['stream:area-review'].session ?? '', /^session_/);
});

test('imports, the groups that cover a file and the tests that import it', () => {
  assert.ok(has('file:src/render/view/clearance.ts', 'imports', 'file:src/render/world/tiles.ts'));
  assert.ok(has('group:junctions', 'covers', 'file:src/render/world/bridges.ts'));
  assert.ok(has('test:test/packs.test.ts', 'covers', 'file:src/sim/packs.ts'));
  assert.ok(has('file:src/sim/packs.ts', 'defines', 'symbol:buildStyleAt'));
});

test('docs that name a path, decisions and the data sources with their licences', () => {
  assert.ok(m.edges.some((e: [string, string, string]) => e[0].startsWith('section:docs/REVIEW-TOOLS.md') && e[1] === 'describes' && e[2] === 'file:tools/golden.mjs'));
  assert.ok(m.nodes['decision:docs/decisions/ADR-2026-11-28-layers-and-seeded-sim.md']);
  assert.equal(m.nodes['source:OpenStreetMap'].licence, 'Open Database Licence (ODbL)');
  assert.ok(has('tool:tools/whats-new.mjs', 'builds', 'file:src/data/whats-new.json') || !m.nodes['file:src/data/whats-new.json']);
});

test('gaps are lists', () => {
  for (const k of ['unowned', 'uncovered', 'missing', 'unreferenced']) assert.ok(Array.isArray(m.gaps[k]), k);
});
