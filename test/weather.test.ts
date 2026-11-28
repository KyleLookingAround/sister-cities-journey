// The weather (src/sim/weather.ts): the same seed gives the same weather, the player's choice fixes it, the seeded
// days follow the climate's odds (late November in Manchester: mostly grey, often wet, rarely foggy), and the rain
// comes and goes but stays within its bounds. node:test, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drawWeather, rainAt } from '../src/sim/weather.ts';

const DATE = '2026-11-28', NINE = 9 * 3600;

test('weather: the same seed gives the same weather, and the choice fixes it', () => {
  assert.deepEqual(drawWeather(9, DATE, NINE), drawWeather(9, DATE, NINE));
  assert.equal(drawWeather(9, DATE, NINE, 'rain').kind, 'rain');
  assert.equal(drawWeather(9, DATE, NINE, 'clear').kind, 'clear');
  const fog = drawWeather(9, DATE, NINE, 'fog');
  assert.equal(fog.kind, 'fog'); assert.ok(fog.fog < 600);
});

test('weather: seeded days follow the climate: grey and wet more often than clear, fog rare', () => {
  const n: Record<string, number> = {};
  for (let s = 1; s <= 2000; s++) { const k = drawWeather(s, DATE, NINE).kind; n[k] = (n[k] ?? 0) + 1; }
  const wet = (n['drizzle'] ?? 0) + (n['rain'] ?? 0), grey = (n['overcast'] ?? 0) + wet;
  assert.ok(grey > 1000, `grey days ${grey}`);
  assert.ok((n['clear'] ?? 0) < 400 && (n['clear'] ?? 0) > 100, `clear ${n['clear']}`);
  assert.ok((n['fog'] ?? 0) < 300 && (n['fog'] ?? 0) > 50, `fog ${n['fog']}`);
});

test('weather: the rain comes and goes within its bounds, and none falls on a dry day', () => {
  const w = drawWeather(3, DATE, NINE, 'rain');
  let lo = 1, hi = 0;
  for (let c = NINE; c < NINE + 1800; c += 10) { const r = rainAt(w, c); lo = Math.min(lo, r); hi = Math.max(hi, r); assert.ok(r >= 0 && r <= 1); }
  assert.ok(hi - lo > 0.15, 'showers and lulls');
  assert.equal(rainAt(drawWeather(3, DATE, NINE, 'clear'), NINE), 0);
  assert.ok(drawWeather(3, DATE, NINE, 'rain').wet === 1);
});
