// Trees and hedges by rule from the map's areas (src/render/canopy-rule.ts): a wood filled with stands of trees inside
// it, a big one thinned in its middle; the same square the same every time; a big field split by hedges, a small one hedged round; no hedge on a wood's
// edge and nothing near the track; nothing outside the square, and no hedge where the square's border clipped a field.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canopyRule, CLEAR } from '../src/render/canopy-rule.ts';
import type { Cover } from '../src/render/world/tiles.ts';

const ring = (x0: number, z0: number, x1: number, z1: number): Float32Array => Float32Array.of(x0, z0, x1, z0, x1, z1, x0, z1);
const area = (cls: string, pts: Float32Array): Cover => ({ cls, w: 0, pts });
const far = () => Infinity;
const trees = (t: Float32Array) => Array.from({ length: t.length / 4 }, (_, k) => [t[k * 4]!, t[k * 4 + 1]!, t[k * 4 + 2]!, t[k * 4 + 3]!] as const);

test('a wood is filled with trees of a few stands, all inside it and the square', () => {
  const out = canopyRule({ x0: 0, z0: 0, size: 1000, cover: [area('w', ring(100, 100, 400, 300))], clear: far, style: {} });
  const t = trees(out.trees);
  assert.ok(t.length > 300 && t.length < 600, `${t.length} trees in 6 ha`);
  for (const [x, z, h] of t) { assert.ok(x > 95 && x < 405 && z > 95 && z < 305); assert.ok(h >= 7 && h <= 23); }
});

test('the same square comes out the same every time', () => {
  const inp = { x0: 0, z0: 0, size: 1000, cover: [area('f', ring(0, 0, 600, 500)), area('s', ring(700, 700, 900, 900))], clear: far, style: { hedges: 0.7 } };
  assert.deepEqual(canopyRule(inp), canopyRule(inp));
});

test('a big field is split by hedges, a small one only hedged round', () => {
  const big = canopyRule({ x0: 0, z0: 0, size: 1000, cover: [area('f', ring(0, 0, 800, 600))], clear: far, style: { hedges: 1, size: 200 } });
  const small = canopyRule({ x0: 0, z0: 0, size: 1000, cover: [area('f', ring(100, 100, 300, 250))], clear: far, style: { hedges: 1, size: 200 } });
  assert.equal(small.hedges.length, 4);
  assert.ok(big.hedges.length > 8, `${big.hedges.length} hedges`);
  assert.ok(trees(big.trees).length > 20, 'hedgerow trees along them');
});

test('no hedge along a wood, and nothing near the track', () => {
  const out = canopyRule({ x0: 0, z0: 0, size: 1000, cover: [area('f', ring(0, 0, 200, 150)), area('w', ring(200, 0, 400, 150))], clear: (x) => Math.abs(x - 100), style: { hedges: 1 } });
  for (const h of out.hedges) { const mx = (h.pts[0]! + h.pts[2]!) / 2; assert.ok(Math.abs(mx - 200) > 1, 'no hedge on the wood edge'); }
  for (const h of out.hedges) for (let k = 0; k < h.pts.length; k += 2) assert.ok(Math.abs(h.pts[k]! - 100) >= CLEAR + 2);
  for (const [x, , , s] of trees(out.trees)) assert.ok(Math.abs(x - 100) > CLEAR + s / 2);
});

test('only what falls in the square', () => {
  const out = canopyRule({ x0: 1000, z0: 0, size: 1000, cover: [area('f', ring(500, 0, 1500, 600)), area('p', ring(800, 100, 1200, 400))], clear: far, style: { hedges: 1 } });
  for (const h of out.hedges) for (let k = 0; k < h.pts.length; k += 2) assert.ok(h.pts[k]! >= 1000 - 1e-3);
  for (const [x] of trees(out.trees)) assert.ok(x >= 1000);
});

test("a field clipped by the square's border has no hedge along the border", () => {
  const out = canopyRule({ x0: 0, z0: 0, size: 1000, cover: [area('f', ring(800, 100, 1000, 250))], clear: far, style: { hedges: 1 } });
  assert.equal(out.hedges.length, 3);
  for (const h of out.hedges) assert.ok(!(h.pts[0]! > 999 && h.pts[2]! > 999), 'none on x = 1000');
});

test("a big wood is thinned in its middle, dense at its edge, its middle's crowns wider", () => {
  const out = canopyRule({ x0: 0, z0: 0, size: 1000, cover: [area('w', ring(0, 0, 1000, 1000))], clear: far, style: {} });
  // (the wood goes on past the square's border, so only its own edge inside the square, here x 600, is dense)
  const out2 = canopyRule({ x0: 0, z0: 0, size: 1000, cover: [area('w', ring(0, 0, 600, 1000))], clear: far, style: {} });
  const t2 = trees(out2.trees), atBorder = t2.filter(([x, z]) => x > 100 && x < 500 && z < 25), atEdge = t2.filter(([x, z]) => x > 575 && z > 100 && z < 900);
  assert.ok(atEdge.length / 0.2 > 2.5 * (atBorder.length / 1), `edge ${atEdge.length} in 2 ha, square's border ${atBorder.length} in 1 ha`);
  const t = trees(out.trees), edge = t2.filter(([x]) => x > 575), mid = t.filter(([x, z]) => x > 300 && x < 700 && z > 300 && z < 700);
  const perHa = (n: number, ha: number) => n / ha;
  assert.ok(t.length < 4000, `${t.length} trees in a square of wood`);
  assert.ok(perHa(edge.length, 2.5) > 3 * perHa(mid.length, 16), `edge ${edge.length}, middle ${mid.length}`);
  assert.ok(Math.min(...mid.map(m => m[3])) > Math.max(...edge.map(e => e[3])) * 0.9, "the middle's crowns wider");
});
