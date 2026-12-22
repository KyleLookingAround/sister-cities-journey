// The ground's blocks drawn again when more track, rail or water comes in beside them (src/render/terrain.ts,
// TerrainLayer.drawnGroup): only those drawn, and only where the formation or the water reaches them. Counting every
// block in the new rail's box (22 December: 29 at once on the West Coast Main Line, none of them drawn again) put the
// world's pending over what the long line's check allows at speed, one run in several. node:test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Heights, TerrainLayer, type TerrainData } from '../src/render/terrain.ts';
import type { RouteDef } from '../src/sim/types.ts';

const route = { origin: { lat: 56.9, lon: -4.9 }, legs: [], places: {} } as unknown as RouteDef;
// blocks 256 m a side over 12 km, each one flat
const flat = 'O'.repeat(9 * 9);
const data = (): TerrainData => {
  const near: Record<string, string> = {};
  for (let i = 0; i < 48; i++) for (let j = -2; j < 2; j++) near[`${i},${j}`] = flat;
  return { route: 't', cell: 32, tile: 64, farCell: 128, block: 8, fineCell: 4, fineBand: 0, fine: [], tiles: {}, near, rail: [] };
};

test('a block is drawn again only where it is drawn and the new track or water reaches it', () => {
  const h = new Heights(data(), route), t = new TerrainLayer(h, 'low');
  t.update(0, 0);
  assert.equal(t.drawnGroup('0,0'), null, 'drawn, with nothing on it to carve');
  // a river along the first kilometre, and one 11 km off, past the blocks drawn
  h.formation!.addWater([[0, -20, 1000, -20, 1000, 20, 0, 20], [11000, -20, 11500, -20, 11500, 20, 11000, 20]]);
  assert.equal(t.drawnGroup('0,0'), '0,0');
  assert.equal(t.drawnGroup('3,0'), '1,0', 'the group of two by two it is drawn in');
  assert.equal(t.drawnGroup('10,1'), null, 'drawn, out of the water\'s reach');
  assert.equal(t.drawnGroup('43,0'), null, 'in, under the far river, but not drawn: carved when it is');
  assert.equal(t.drawnGroup('99,0'), null, 'not in');
});
