// The sea from the coastline (tools/line/coast.mjs): a straight coast across a square, land on the left of its way, gives
// the sea on the right as an area bounded by the coast and the box's edge with the right corners; the same coast the
// other way round gives the other half; a bay entering and leaving by one edge; an island wholly in the box is land
// (wound with the land on its left); a box with no coastline in it is sea or land by the nearest coast's side; ways
// joined end to end into one chain, and a closed ring found closed. A terrain grid's samples at sea (the base's sea,
// beyond the squares) as a mask, and the mask as runs and back, the page's reading the same.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const TOOL = '../tools/line/coast.mjs';
const coast: any = await import(TOOL);
type Pt = [number, number];
const area = (r: Pt[]) => { let s = 0; for (let k = 0; k < r.length; k++) { const [ax, az] = r[k]!, [bx, bz] = r[(k + 1) % r.length]!; s += ax * bz - bx * az; } return Math.abs(s / 2); };
const centroidZ = (r: Pt[]) => r.reduce((a, p) => a + p[1], 0) / r.length;

test('a straight coast across the box: the sea on its right', () => {
  // running west to east along z = 400 (x east, z south): the land on the left is the north (z < 400), the sea south
  const { sea, land } = coast.seaAreas([{ pts: [[-50, 400], [1050, 400]], closed: false }], 0, 0, 1000, 1000);
  assert.equal(land.length, 0); assert.equal(sea.length, 1);
  assert.ok(Math.abs(area(sea[0]) - 600000) < 1, String(area(sea[0])));
  assert.ok(centroidZ(sea[0]) > 400);
  // the same coast running east to west: the sea is the north
  const back = coast.seaAreas([{ pts: [[1050, 400], [-50, 400]], closed: false }], 0, 0, 1000, 1000);
  assert.ok(Math.abs(area(back.sea[0]) - 400000) < 1); assert.ok(centroidZ(back.sea[0]) < 400);
});

test('a bay coming in and going out by the south edge', () => {
  // up from the south edge at x 300, along z 600, back down at x 700: land on the left (west, then north, then east)
  // means the sea is inside the bay
  const { sea } = coast.seaAreas([{ pts: [[300, 1100], [300, 600], [700, 600], [700, 1100]], closed: false }], 0, 0, 1000, 1000);
  assert.equal(sea.length, 1); assert.ok(Math.abs(area(sea[0]) - 400 * 400) < 1, String(area(sea[0])));
});

test('an island wholly in the box is land, the box round it sea', () => {
  // wound with the land on its left: east along its south side, north up its east side
  const ring: Pt[] = [[400, 600], [600, 600], [600, 400], [400, 400], [400, 600]];
  const r = coast.seaAreas([{ pts: ring, closed: true }], 0, 0, 1000, 1000);
  assert.equal(r.land.length, 1); assert.equal(r.sea.length, 0);
  assert.equal(coast.inSea([{ pts: ring, closed: true }], 100, 100), true);
  assert.equal(coast.inSea([{ pts: ring, closed: true }], 500, 500), false);
});

test('a box with no coast in it: by the nearest coast\'s side, land with none near', () => {
  const c = [{ pts: [[-5000, 1500], [5000, 1500]], closed: false }];   // the sea south of z 1500
  assert.equal(coast.inSea(c, 500, 3000), true);
  assert.equal(coast.inSea(c, 500, 500), false);
  assert.equal(coast.inSea([], 500, 500), null);
});

test('ways joined end to end into chains', () => {
  const ch = coast.chains([{ a: 2, b: 3, pts: [[1, 0], [2, 0]] }, { a: 1, b: 2, pts: [[0, 0], [1, 0]] }, { a: 5, b: 5, pts: [[0, 5], [1, 5], [0, 6], [0, 5]] }]);
  assert.equal(ch.length, 2);
  const open = ch.find((c: any) => !c.closed);
  assert.deepEqual(open.pts, [[0, 0], [1, 0], [2, 0]]);
  assert.ok(ch.some((c: any) => c.closed));
});

test('the samples of a grid at sea, as runs and back', async () => {
  const { seaRuns } = await import('../src/render/terrain.ts');
  // the coast west to east along z = 100: samples every 32 m from z 0, 9 a side; rows at z 128 and on are at sea
  const line = [{ pts: [[-500, 100], [1000, 100]], closed: false }];
  const m: Uint8Array = coast.seaMask(line, 0, 0, 32, 9);
  for (let j = 0; j < 9; j++) for (let i = 0; i < 9; i++) assert.equal(m[j * 9 + i], j * 32 > 100 ? 1 : 0, `${i},${j}`);
  const runs: string = coast.maskRuns(m);
  assert.deepEqual([...coast.runsMask(runs, 81)], [...m]);
  assert.deepEqual([...seaRuns(runs, 81)], [...m]);
  // none at sea: no runs; far out at sea (no coast crosses the grid, the nearest's sea side): all of it
  assert.equal(coast.maskRuns(new Uint8Array(81)), '');
  assert.ok(coast.seaMask(line, 0, 2000, 32, 9).every((v: number) => v === 1));
  assert.ok(coast.seaMask(line, 0, -2000, 32, 9).every((v: number) => v === 0));
});
