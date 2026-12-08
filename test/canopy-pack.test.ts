// A built square's trees and boundaries through the line's detail pack and back (tools/line/pack-canopy.mjs,
// src/render/canopy-pack.ts): the walls, fences, hedges and gates come back where they were, to the half metre; only
// the trees within the band of the line are packed, back to the decimetre; and canopyRule skips its trees near the
// line and its hedges when told the pack has them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeWorld } from '../src/render/world/tiles.ts';
import { unpackTreesAndWalls } from '../src/render/canopy-pack.ts';
import { canopyRule } from '../src/render/canopy-rule.ts';
// @ts-expect-error a plain Node tool
import { packTreesAndWalls } from '../tools/line/pack-canopy.mjs';

const key = '-5_-9', sq = decodeWorld(key, readFileSync(new URL(`../src/data/world/${key}.txt`, import.meta.url), 'utf8'));
const dist = (x: number) => Math.abs(x - (-5000 + 500));   // a line down the square's middle

test('walls, hedges and gates come back where they were; only the trees near the line, to the decimetre', () => {
  const pack = packTreesAndWalls(sq, { dist, band: 300 });
  const back = unpackTreesAndWalls(JSON.parse(JSON.stringify(pack)), -5, -9);
  assert.equal(back.bounds.length, sq.bounds!.length); assert.equal(back.hedges.length, sq.hedges.length); assert.equal(back.gates.length, sq.gates?.length ?? 0);
  for (let k = 0; k < sq.bounds!.length; k++) { const a = sq.bounds![k]!, b = back.bounds[k]!; assert.equal(b.kind, a.kind); for (let q = 0; q < a.pts.length; q++) assert.ok(Math.abs(a.pts[q]! - b.pts[q]!) <= 0.26); }
  for (let k = 0; k < (sq.gates ?? []).length; k++) assert.ok(Math.abs(sq.gates![k]!.x - back.gates[k]!.x) <= 0.26);
  const near = []; for (let q = 0; q < sq.trees.length; q += 4) if (dist(sq.trees[q]!) <= 300) near.push(q);
  assert.equal(back.trees.length / 4, near.length);
  assert.ok(near.length > 0 && near.length < sq.trees.length / 4);
  for (let q = 0; q < back.trees.length; q += 4) assert.ok(dist(back.trees[q]!) <= 300.06);
});

test('canopyRule skips its trees near the line, and its hedges, when the pack has them', () => {
  const ring = Float32Array.of(-5000, -9000, -4400, -9000, -4400, -8000, -5000, -8000);
  const inp = { x0: -5000, z0: -9000, size: 1000, cover: [{ cls: 'w', w: 0, pts: ring }, { cls: 'f', w: 0, pts: Float32Array.of(-4300, -8900, -4100, -8900, -4100, -8750, -4300, -8750) }], clear: () => Infinity, style: { hedges: 1 } };
  const all = canopyRule(inp), packed = canopyRule({ ...inp, skipTreesNear: { dist, band: 300 }, noHedges: true });
  assert.ok(all.hedges.length > 0); assert.equal(packed.hedges.length, 0);
  for (let q = 0; q < packed.trees.length; q += 4) assert.ok(dist(packed.trees[q]!) > 300);
  assert.ok(packed.trees.length > 0 && packed.trees.length < all.trees.length);
});
