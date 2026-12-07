// The heights' source is data (src/data/terrain/heights.json): the one in use is read and checked, and a source
// described differently (another encoding, tile size or URL) is read from the data alone, nothing in code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeHeight, heightSource, tileUrl } from '../src/render/tier0/heights-source.ts';

test('the heights source in use is described fully', () => {
  const s = heightSource();
  assert.ok(s.credit.length > 20 && s.licence.length > 10, 'a credit and a licence');
  assert.ok(s.near > s.far, 'the near zoom is finer than the far');
  assert.match(tileUrl(s, 12, 2023, 1326), /\/12\/2023\/1326\b/);
});

test('a pixel decodes by the source encoding', () => {
  // terrarium: 32768 + h, as R * 256 + G + B / 256
  assert.equal(decodeHeight('terrarium', 128, 100, 128), 100.5);
  // mapbox terrain-RGB: (R * 65536 + G * 256 + B) / 10 - 10000
  assert.equal(decodeHeight('mapbox', 1, 134, 160), 0);
});

test('another source is a change to the data alone, and a bad one is refused', () => {
  const other = { name: 'x', url: 'https://example.org/t/{z}/{x}/{y}.webp', encoding: 'terrarium' as const, tile: 512, near: 13, far: 11, credit: 'Heights: somebody, a licence', licence: 'a licence' };
  const s = heightSource({ use: 'other', sources: { other } });
  assert.equal(s.tile, 512); assert.equal(tileUrl(s, 13, 1, 2), 'https://example.org/t/13/1/2.webp');
  assert.throws(() => heightSource({ use: 'none', sources: { other } }));
  assert.throws(() => heightSource({ use: 'other', sources: { other: { ...other, tile: 300 } } }));
  assert.throws(() => heightSource({ use: 'other', sources: { other: { ...other, url: 'https://example.org/t.png' } } }));
});
