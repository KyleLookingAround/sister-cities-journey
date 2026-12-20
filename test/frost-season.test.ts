// Frost by the season (src/sim/climate.ts, src/sim/weather.ts): a Highland glen at midsummer draws no frost on a
// morning hours after sunrise, nor many more frosts for its height on a mild June night; a winter's night there still
// freezes on some seeds. node:test, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drawWeather } from '../src/sim/weather.ts';
import { climateAt } from '../src/sim/climate.ts';

const TYNDRUM = { lat: 56.43, lon: -4.7, height: 250 };

test('no frost on a midsummer morning at 08:20, four hours after sunrise', () => {
  for (let seed = 1; seed <= 300; seed++) assert.equal(drawWeather(seed, '2026-06-21', 82800 + 30000, 'seeded', TYNDRUM).frost, false, `seed ${seed}`);
});

test("a glen's height adds frosts to winter nights, not to June's", () => {
  const june = climateAt(56.43, -4.7, 6, 250), juneSea = climateAt(56.43, -4.7, 6, 0);
  assert.ok(june.frost - juneSea.frost < 0.01, `June ${june.frost} against ${juneSea.frost} at sea level`);
  const jan = climateAt(56.43, -4.7, 1, 250), janSea = climateAt(56.43, -4.7, 1, 0);
  assert.ok(jan.frost > janSea.frost + 0.02, `January ${jan.frost} against ${janSea.frost}`);
});

test('a winter night in the glen still freezes on some seeds', () => {
  let frosts = 0;
  for (let seed = 1; seed <= 200; seed++) if (drawWeather(seed, '2026-01-15', 3 * 3600, 'seeded', TYNDRUM).frost) frosts++;
  assert.ok(frosts > 10, `${frosts} of 200`);
});
