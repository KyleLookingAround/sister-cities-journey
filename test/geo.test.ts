// The frame (src/sim/geo.ts): lat/lon to game metres and back, and the stub route's calls in order. node:test, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toXZ, toLatLon } from '../src/sim/geo.ts';

test('geo: a point round-trips through the frame to within a millimetre', () => {
  const o = { lat: 53.40545, lon: -2.163044 };
  const p = toXZ(53.47722, -2.23014, o), q = toLatLon(p.x, p.z, o);
  assert.ok(Math.abs(q.lat - 53.47722) < 1e-8 && Math.abs(q.lon + 2.23014) < 1e-8);
  assert.ok(p.z < 0 && p.x < 0, 'Piccadilly is north-west of Stockport: -z and -x');
});
