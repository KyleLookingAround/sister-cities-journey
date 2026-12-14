// The one world builder's shared rules (src/world/build/): what the tools and the page both decide by.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STOREY, buildingKind, isHouse, roofByRule, storeysByRule } from '../src/world/build/buildings.ts';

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
