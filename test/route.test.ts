// The track (src/sim/route.ts): chainage, nearest point and the side a point is on. node:test, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Track, sideOf } from '../src/sim/route.ts';
import { toLatLon } from '../src/sim/geo.ts';

const o = { lat: 53.4, lon: -2.16 };
const ll = (x: number, z: number): [number, number] => { const p = toLatLon(x, z, o); return [p.lat, p.lon]; };

test('route: a straight track northwards measures its length, and east is on the right', () => {
  const t = new Track([ll(0, 0), ll(0, -500), ll(0, -1000)], o);
  assert.ok(Math.abs(t.length - 1000) < 0.01);
  const p = t.at(250); assert.ok(Math.abs(p.z + 250) < 0.01 && Math.abs(p.dz + 1) < 1e-9);
  assert.equal(sideOf(t, 30, -400), 'right');
  assert.equal(sideOf(t, -30, -400), 'left');
  assert.ok(Math.abs(t.nearest(30, -400).s - 400) < 0.01);
});
