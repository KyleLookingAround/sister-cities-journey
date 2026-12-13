// A vineyard's rows and an orchard's trees by rule (src/render/world/bounds.ts ruleBounds, src/render/canopy-rule.ts):
// rows 2.5 m apart along the vineyard's longest side, only near the line and never on the railway's land; an orchard's
// trees in rows 6 m apart, one every 4.5 m, small.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ruleBounds, BOUNDS_GB } from '../src/render/world/bounds.ts';
import { canopyRule } from '../src/render/canopy-rule.ts';
import type { WorldSquare } from '../src/render/world/tiles.ts';

const ring = (x0: number, z0: number, x1: number, z1: number) => Float32Array.of(x0, z0, x1, z0, x1, z1, x0, z1);
const square = (cls: string, pts: Float32Array): WorldSquare => ({ head: { square: '0_0' }, pieces: [], trees: new Float32Array(0), chimneys: new Float32Array(0), cover: [{ cls, w: 0, pts }], hedges: [] });
const ctx = (near: (x: number, z: number) => boolean, rail = (_x: number, _z: number) => 999) => ({ styleAt: () => BOUNDS_GB, heightAt: () => 0, near, rail });

test("a vineyard's rows run along its longest side, 2.5 m apart", () => {
  const { vines } = ruleBounds(square('V', ring(100, 100, 300, 150)), ctx(() => true));
  const zs = new Set<number>(); let along = 0;
  for (let k = 0; k < vines.length; k += 4) { assert.ok(Math.abs(vines[k + 1]! - vines[k + 3]!) < 1e-3, 'along x'); zs.add(Math.round(vines[k + 1]! * 10) / 10); along += Math.abs(vines[k + 2]! - vines[k]!); }
  assert.ok(zs.size >= 18 && zs.size <= 21, `${zs.size} rows across 50 m`);
  assert.ok(along > 18 * 190, `${along.toFixed(0)} m of rows`);
});

test('only near the line, and never on its land', () => {
  const far = ruleBounds(square('V', ring(100, 100, 300, 150)), ctx(() => false));
  assert.equal(far.vines.length, 0);
  const byLine = ruleBounds(square('V', ring(100, 100, 300, 150)), ctx(() => true, (x) => Math.abs(x - 200)));
  for (let k = 0; k < byLine.vines.length; k += 4) assert.ok(Math.abs((byLine.vines[k]! + byLine.vines[k + 2]!) / 2 - 200) >= 10);
});

test("an orchard's trees stand in rows, small", () => {
  const out = canopyRule({ x0: 0, z0: 0, size: 1000, cover: [{ cls: 'O', w: 0, pts: ring(100, 100, 220, 160) }], clear: () => Infinity, style: {} });
  const n = out.trees.length / 4; assert.ok(n > 200 && n < 320, `${n} trees in 0.72 ha`);
  const zs = new Set<number>(); for (let k = 0; k < out.trees.length; k += 4) { zs.add(Math.round(out.trees[k + 1]!)); assert.ok(out.trees[k + 2]! <= 5 && out.trees[k + 3]! <= 2.6); }
  assert.ok(zs.size >= 9 && zs.size <= 11, `${zs.size} rows across 60 m`);
});
