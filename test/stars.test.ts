// The night sky's turn (src/sim/sun.ts siderealAngle, as src/render/sky.ts uses it): the pole star stands due north at
// about the latitude's height, and the sun put on the celestial sphere by its right ascension and declination lands
// where the sun's own position has it. node:test, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moonVector, siderealAngle, sunVector } from '../src/sim/sun.ts';

/** A star (degrees) in the game's axes (x east, y up, z south), by the same turn as the sky's. */
function inSky(date: string, utc: number, lat: number, lon: number, raD: number, decD: number) {
  const L = siderealAngle(date, utc, lon), p = lat * Math.PI / 180, ra = raD * Math.PI / 180, dec = decD * Math.PI / 180;
  const a = Math.cos(dec) * Math.cos(ra), b = Math.cos(dec) * Math.sin(ra), c = Math.sin(dec);
  const cL = Math.cos(L), sL = Math.sin(L), cp = Math.cos(p), sp = Math.sin(p);
  return { x: -sL * a + cL * b, y: cL * cp * a + sL * cp * b + sp * c, z: cL * sp * a + sL * sp * b - cp * c };
}

test('Polaris stands due north, as high as the latitude to within a degree', () => {
  for (const [lat, lon] of [[54.5, -2.66], [47.26, 11.4], [41.9, 12.5]] as const) {
    for (const utc of [0, 6 * 3600, 21 * 3600]) {
      const s = inSky('2026-12-19', utc, lat, lon, 37.95, 89.26);
      assert.ok(Math.abs(Math.asin(s.y) * 180 / Math.PI - lat) < 1, `altitude at ${lat}`);
      assert.ok(s.z < 0 && Math.abs(s.x) < 0.02, 'north');
    }
  }
});

test('the sun by its right ascension and declination is where the sun is', () => {
  const s = inSky('2026-12-19', 12 * 3600, 51.5, 0, 267.5, -23.4), sun = { x: 0, y: 0, z: 0 };
  sunVector('2026-12-19', 12 * 3600, 51.5, 0, sun);
  assert.ok(Math.hypot(s.x - sun.x, s.y - sun.y, s.z - sun.z) < 0.02);
});

test('the moon is full, opposite the sun, on 24 December 2026, and new on 9 December', () => {
  const m = { x: 0, y: 0, z: 0 }, s = { x: 0, y: 0, z: 0 };
  assert.ok(moonVector('2026-12-24', 1.5 * 3600, 51.5, 0, m) > 0.97);
  sunVector('2026-12-24', 1.5 * 3600, 51.5, 0, s);
  assert.ok(m.x * s.x + m.y * s.y + m.z * s.z < -0.97, 'opposite the sun');
  assert.ok(m.y > 0.7, 'a winter full moon rides high at midnight');
  assert.ok(moonVector('2026-12-09', 3600, 51.5, 0, m) < 0.03);
});
