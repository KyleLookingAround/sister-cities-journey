// A viaduct's height over its valley where the data gives none (viaductDrop, src/world/build/rules.ts): the one rule the
// built lines' ground and tier 0's carve by, on a coarse terrain model only. node:test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { viaductDrop } from '../src/world/build/rules.ts';

test('a named viaduct or one over water, on a coarse model: its arches\' rise from its bays', () => {
  // Spean Viaduct, about 117 m: eleven bays of 10.6 m, an arch's rise 0.8 of that over 2 m piers
  const h = viaductDrop(117, { coarse: true, name: 'Spean Viaduct' });
  assert.ok(Math.abs(h - (117 / 11) * 0.8 - 2) < 1e-9, `${h}`);
  assert.ok(viaductDrop(60, { coarse: true, river: true }) >= 6);
  assert.ok(Number.isFinite(viaductDrop(200, { coarse: true, crosses: 'River Lochy' })));
  assert.ok(viaductDrop(5000, { coarse: true, name: 'Long Viaduct' }) <= 30, 'held to 30 m');
});

test('never on survey ground, a tram\'s or metro\'s, nor one over nothing with no name of its own', () => {
  assert.ok(Number.isNaN(viaductDrop(117, { coarse: false, name: 'Spean Viaduct' })), 'LIDAR: the valley is the real one');
  assert.ok(Number.isNaN(viaductDrop(117, { coarse: true, mode: 'metro', name: 'Some Viaduct' })));
  assert.ok(Number.isNaN(viaductDrop(117, { coarse: true })));
  assert.ok(Number.isNaN(viaductDrop(117, { coarse: true, name: 'Viaduct' })), 'a name that only says what it is');
});
