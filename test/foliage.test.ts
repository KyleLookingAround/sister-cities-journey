// The leaves through the year (src/sim/foliage.ts): bare in winter, budding in spring, full in summer, turning in
// autumn; later in spring and earlier in autumn the further north and the higher up. node:test, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { foliageAt } from '../src/sim/foliage.ts';

test('foliage: bare in winter, fresh in spring, full in summer, turning in autumn', () => {
  const man = (date: string) => foliageAt(date, 53.4, 60);
  assert.ok(man('2027-01-15').leaf < 0.1, 'January bare');
  const may = man('2027-05-15'); assert.ok(may.leaf > 0.8 && may.fresh > 0.5, JSON.stringify(may));
  const jul = man('2027-07-15'); assert.equal(jul.leaf, 1); assert.equal(jul.turn, 0); assert.equal(jul.fresh, 0);
  const oct = man('2026-10-15'); assert.ok(oct.leaf > 0.5 && oct.turn > 0.5, JSON.stringify(oct));
  assert.ok(man('2026-11-28').leaf < 0.5, 'late November mostly bare');
});

test('foliage: later spring and earlier autumn further north and higher up', () => {
  assert.ok(foliageAt('2027-04-25', 43.3, 10).leaf > foliageAt('2027-04-25', 56.5, 10).leaf, 'the south first');
  assert.ok(foliageAt('2027-05-10', 46.5, 1800).leaf < foliageAt('2027-05-10', 46.5, 300).leaf, 'the valleys first');
  assert.ok(foliageAt('2026-10-10', 46.5, 1800).turn > foliageAt('2026-10-10', 46.5, 300).turn, 'the heights turn first');
  assert.ok(foliageAt('2027-02-21', 46.5, 1500).leaf < 0.05, 'the Alps in February bare');
});
