// Gates and stiles on boundaries (src/render/world/bounds.ts): a gate makes its own width's gap in the boundary it stands
// on, a stile only in a hedge; a path's crossing takes the region's choice (a gap where it gives none); a line with no
// gaps is left whole, and a gap at a bend cuts both sides of it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cutGaps, gatesToBounds, BOUNDS_GB } from '../src/render/world/bounds.ts';

const len = (f: Float32Array) => { let s = 0; for (let k = 2; k < f.length; k += 2) s += Math.hypot(f[k]! - f[k - 2]!, f[k + 1]! - f[k - 1]!); return s; };

test('a gate makes a gap its width, a stile only in a hedge', () => {
  const { bounds, gaps } = gatesToBounds([{ kind: 'g', x: 50, z: 0, yaw: 0 }, { kind: 's', x: 80, z: 0, yaw: 0 }], () => BOUNDS_GB);
  assert.deepEqual(bounds.map(b => b.kind), ['t', 'y']);
  assert.ok(Math.abs(len(bounds[0]!.pts) - 3.6) < 1e-4);
  const fence = cutGaps(Float32Array.of(0, 0, 100, 0), gaps.filter(g => !g.hedgeOnly)), hedge = cutGaps(Float32Array.of(0, 0, 100, 0), gaps);
  assert.equal(fence.length, 2); assert.ok(Math.abs(fence.reduce((s, f) => s + len(f), 0) - 96.4) < 1e-3);
  assert.equal(hedge.length, 3); assert.ok(Math.abs(hedge.reduce((s, f) => s + len(f), 0) - 95.2) < 1e-3);
});

test("a path's crossing takes the region's choice, a gap where it has none", () => {
  const xs = Array.from({ length: 200 }, (_, k) => ({ kind: 'x', x: k * 7.3, z: k * 3.1, yaw: 0 }));
  const gb = gatesToBounds(xs, () => BOUNDS_GB), none = gatesToBounds(xs, () => ({}));
  const kinds = new Set(gb.bounds.map(b => b.kind)); assert.ok(kinds.has('y') && kinds.has('v') && kinds.has('t'));
  assert.ok(gb.bounds.length > 150 && gb.bounds.length < 200);
  assert.equal(none.bounds.length, 0); assert.equal(none.gaps.length, 200);
});

test('no gaps leave a line whole; a gap at a bend cuts both sides', () => {
  const l = Float32Array.of(0, 0, 50, 0, 50, 50);
  assert.deepEqual(cutGaps(l, []), [l]);
  const cut = cutGaps(l, [{ x: 50, z: 0, r: 2 }]);
  assert.equal(cut.length, 2); assert.ok(Math.abs(len(cut[0]!) - 48) < 1e-3 && Math.abs(len(cut[1]!) - 48) < 1e-3);
  assert.equal(cutGaps(l, [{ x: 25, z: 10, r: 2 }]).length, 1, 'a point off the line cuts nothing');
});
