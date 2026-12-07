// Mapterhorn's terrain for the build tools (tools/line/mapterhorn.mjs), offline: a tile's id in a PMTiles archive is the
// tiles of every zoom before it, then its place along the Hilbert curve (the spec's own examples); National Grid metres
// turn back into latitude and longitude that tools/line/ea.mjs puts where they came from; and the zoom for a sample
// spacing is the coarsest within 1.6 times it, from the planet archive's last (12).
import { test } from 'node:test';
import assert from 'node:assert/strict';

// @ts-expect-error (plain Node tooling, no types)
const mh: any = await import('../tools/line/mapterhorn.mjs');
// @ts-expect-error (plain Node tooling, no types)
const ea: any = await import('../tools/line/ea.mjs');

test('a tile id follows the Hilbert curve, zoom by zoom', () => {
  assert.equal(mh.tileId(0, 0, 0), 0);
  assert.deepEqual([[0, 0], [0, 1], [1, 1], [1, 0]].map(([x, y]) => mh.tileId(1, x, y)), [1, 2, 3, 4]);
  assert.equal(mh.tileId(2, 0, 0), 5);
  assert.equal(mh.tileId(12, 3423, 1763), 19078479);
  // every tile of a zoom gets its own id, all after the zoom before's
  const ids = new Set<number>(); for (let x = 0; x < 8; x++) for (let y = 0; y < 8; y++) ids.add(mh.tileId(3, x, y));
  assert.equal(ids.size, 64); assert.equal(Math.min(...ids), 21); assert.equal(Math.max(...ids), 84);
});

test('National Grid metres turn back into the latitude and longitude they came from', () => {
  for (const [E, N] of [[512750, 189250], [359800, 172300], [133000, 25000], [338250, 557000]] as [number, number][]) {
    const [lat, lon] = mh.fromBNG(E, N), [e, n] = ea.toBNG(lat, lon);
    assert.ok(Math.hypot(e - E, n - N) < 0.001, `${E},${N}: ${e},${n}`);
  }
});

test('the zoom for a spacing is the coarsest within 1.6 times it', () => {
  assert.equal(mh.zoomFor(1, 51.4), 15);
  assert.equal(mh.zoomFor(4, 51.4), 13);
  assert.equal(mh.zoomFor(8, 51.4), 12);
  assert.equal(mh.zoomFor(32, 51.4), 12);
});
