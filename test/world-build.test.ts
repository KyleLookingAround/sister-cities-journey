// The one world builder's shared rules (src/world/build/): what the tools and the page both decide by.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STOREY, buildingKind, colourByRule, isHouse, roofByRule, storeysByRule } from '../src/world/build/buildings.ts';
import { buildStyleAt, type Packs } from '../src/sim/packs.ts';
import { readFileSync } from 'node:fs';

test('a building with a type is what its tags say, whatever its size', () => {
  assert.equal(buildingKind({ building: 'church' }, NaN, 400, 30, 13), 'w');
  assert.equal(buildingKind({ building: 'terrace' }, NaN, 80, 10, 8), 't');
  assert.equal(buildingKind({ building: 'warehouse' }, 14, 3000, 80, 40), 'm');
  assert.equal(buildingKind({ building: 'warehouse', 'building:material': 'metal' }, 14, 3000, 80, 40), 'i');
  assert.equal(buildingKind({ building: 'office' }, 40, 900, 40, 22), 'o');
  assert.equal(buildingKind({ building: 'train_station' }, NaN, 900, 60, 15), 'x');
});

test('a building without a type is what its size and shape say', () => {
  assert.equal(buildingKind({}, NaN, 30, 6, 5), 'g', 'a garage');
  assert.equal(buildingKind({ building: 'yes' }, NaN, 80, 10, 8), 'h', 'a house');
  assert.equal(buildingKind({}, NaN, 150, 30, 5), 't', 'a long, shallow row');
  assert.equal(buildingKind({}, NaN, 2000, 60, 34), 'i', 'a big low shed');
  assert.equal(buildingKind({}, 24, 600, 40, 15), 'a', 'a tall block');
  assert.ok(isHouse({}, 200, 12) && !isHouse({}, 200, 18) && !isHouse({ building: 'retail' }, 100, 8));
});

test('storeys by rule follow the style pack, and roofs where none is tagged', () => {
  assert.equal(storeysByRule({}, 90, 'h', { storeys: { home: 3 } }), 3);
  assert.equal(storeysByRule({ building: 'bungalow' }, 90, 'h'), 1);
  assert.equal(storeysByRule({}, 700, 'y', { storeys: { shop: 2 } }), 3);
  assert.equal(STOREY, 3);
  assert.equal(roofByRule('h', 2, 8, false), 'f', 'an outline that is no rectangle is flat');
  assert.equal(roofByRule('i', 2, 20, true), 'f', 'a shed is flat');
  assert.equal(roofByRule('y', 2, 18, true), 'h', 'a deep block is hipped');
  assert.equal(roofByRule('t', 2, 8, true, { hip: 1 }), 'p', 'a terrace is never hipped');
  assert.equal(roofByRule('h', 2, 8, true, { hip: 1 }), 'h');
  assert.equal(roofByRule('h', 2, 8, true, {}, 0, true), 'f', 'a flat top by survey');
});

test("a building's colours: its tags first, else its place's style pack for what it is", () => {
  const pack = (k: string) => JSON.parse(readFileSync(new URL(`../src/data/packs/${k}.json`, import.meta.url), 'utf8')) as Packs[string];
  const packs: Packs = { gb: pack('gb'), fr: pack('fr'), 'fr/occitanie': pack('fr/occitanie') };
  const stockport = buildStyleAt(packs, { lat: 53.405, lon: -2.163 }), beziers = buildStyleAt(packs, { lat: 43.34, lon: 3.22 });
  assert.deepEqual(colourByRule({ 'building:material': 'stone', 'roof:material': 'slate' }, 'h', 'p', 6, beziers, 1), { wall: 's', top: 'l' }, 'the tags win');
  assert.equal(colourByRule({ roof_color: '#a0522d' }, 'h', 'p', 6, stockport, 1).top, 't', "Overture's roof colour");
  assert.equal(colourByRule({}, 'i', 'f', 7, stockport, 1).top, colourByRule({}, 'i', 'f', 7, stockport, 1).wall === 'm' ? 'm' : 'f', 'a flat roof felt, or metal on a shed');
  // over many houses, each place's own mix: Stockport's brick, the Languedoc's render and Roman tile
  const share = (style: typeof stockport, f: (c: { wall: string; top: string }) => boolean) => { let n = 0; for (let i = 0; i < 400; i++) if (f(colourByRule({}, 'h', 'p', 6, style, i * 7919))) n++; return n / 400; };
  assert.ok(share(stockport, c => c.wall === 'b' || c.wall === 'd') > 0.6, 'Stockport mostly brick');
  assert.ok(share(beziers, c => c.wall === 'b' || c.wall === 'd') < 0.1, 'the Languedoc hardly any');
  assert.ok(share(beziers, c => c.top === 't') > 0.85, 'the Languedoc nearly all tile');
  assert.ok(share(stockport, c => c.top === 'l') > 0.5, 'Stockport mostly slate');
  // a tall block glass and concrete where the pack says nothing of tall ones
  for (let i = 0; i < 20; i++) assert.ok(['g', 'c', 'u'].includes(colourByRule({}, 'a', 'f', 40, stockport, i).wall));
});
