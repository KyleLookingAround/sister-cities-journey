// The mouths of the map's railway tunnels round a skeleton line (src/render/tier0/osm.ts's mouths) and their headwalls
// (src/render/world/portals.ts): a tunnel's end is a mouth where an open railway's line ends at it (not a join inside the
// hill, nor where the tile's buffer cut it), facing out; two bores side by side are one portal; a short tunnel whole in
// the tile has none; a headwall stands only where the ground rises over the bore. node:test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mouths } from '../src/render/tier0/osm.ts';
import { drawPortal } from '../src/render/world/portals.ts';
import { Builder } from '../src/render/world/builder.ts';

// a tunnel running east from x = 0 to x = 300, with open railway coming up to its west end and leaving its east end
const tunnel = { pts: [0, 0, 150, 0, 300, 0], ends: [true, true] as [boolean, boolean] };
const open = [[-200, 0, 0, 0], [300, 0, 500, 0]];

test('a tunnel with open line at both ends has a mouth at each, facing out', () => {
  const m = mouths([tunnel], open);
  assert.equal(m.length, 2);
  assert.deepEqual([m[0]!.x, m[0]!.z, Math.round(m[0]!.dx)], [0, 0, -1]);
  assert.deepEqual([m[1]!.x, m[1]!.z, Math.round(m[1]!.dx)], [300, 0, 1]);
});

test('an end the tile cut, or with no open line, or a short tunnel whole in the tile, has none', () => {
  assert.equal(mouths([{ ...tunnel, ends: [true, false] }], open).length, 1);
  assert.equal(mouths([tunnel], [open[0]!]).length, 1);
  assert.equal(mouths([{ pts: [0, 0, 50, 0], ends: [true, true] }], [[-100, 0, 0, 0], [50, 0, 200, 0]]).length, 0);
  // (a join between two tunnel ways inside the hill: no open line ends there)
  assert.equal(mouths([{ pts: [0, 0, 150, 0], ends: [true, true] }, { pts: [150, 0, 300, 0], ends: [true, true] }], open).length, 2);
});

test('two bores side by side are one portal, wide enough for both', () => {
  const twin = { pts: [0, 4, 300, 4], ends: [true, true] as [boolean, boolean] };
  const m = mouths([tunnel, twin], [...open, [-200, 4, 0, 4], [300, 4, 500, 4]]);
  assert.equal(m.length, 2);
  // (the west mouth faces -x: its right is -z, so the twin 4 m to +z is at -4)
  assert.deepEqual([m[0]!.lo, m[0]!.hi], [-4, 0]);
  assert.deepEqual([m[1]!.lo, m[1]!.hi], [0, 4]);
});

test('a headwall stands only where the ground rises over the bore', () => {
  const p = { x: 0, z: 0, dx: -1, dz: 0, lo: 0, hi: 0 };
  const flat = new Builder();
  assert.equal(drawPortal(flat, p, () => 10, 'stone'), 0);
  assert.equal(flat.idx.length, 0);
  // a hillside rising 1 in 3 into the tunnel (east)
  const hill = new Builder(), n = drawPortal(hill, p, (x) => 10 + Math.max(0, x) / 3, 'stone');
  assert.ok(n > 20, `${n} triangles`);
  // no higher than the hill over it HILL_IN in (12 m: 4 m of hill, so its least, the crown and 2.8 m)
  let top = -Infinity; for (let k = 1; k < hill.pos.length; k += 3) top = Math.max(top, hill.pos[k]!);
  assert.ok(top > 10 + 8.7 && top < 10 + 8.8 + 0.5, `top ${top}`);
});
