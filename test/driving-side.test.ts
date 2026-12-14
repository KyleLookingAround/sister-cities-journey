// The side of the road a country drives on (src/sim/borders.ts drivesLeft, src/data/countries/borders.json): left in
// Britain and Ireland, right in France and Germany, read from a place's language tag as the page reads it; and the
// bus's lane on that side (src/sim/bus.ts). node:test, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countryOfLang, drivesLeft } from '../src/sim/borders.ts';
import { laneOffset, LANE } from '../src/sim/bus.ts';

test('Britain and Ireland drive on the left, France and Germany on the right', () => {
  assert.equal(drivesLeft('GB'), true);
  assert.equal(drivesLeft('IE'), true);
  assert.equal(drivesLeft('FR'), false);
  assert.equal(drivesLeft('DE'), false);
});

test("a place's language tag gives its side, whatever its case", () => {
  assert.equal(drivesLeft(countryOfLang('en-GB')), true);
  assert.equal(drivesLeft(countryOfLang('fr-FR')), false);
  assert.equal(drivesLeft('gb'), true);
});

test("a bus keeps to its country's side of the road's centre line", () => {
  assert.equal(laneOffset('GB'), LANE);
  assert.equal(laneOffset('FR'), -LANE);
});
