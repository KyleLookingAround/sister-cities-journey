// The ground's cover through the year (src/sim/land.ts): the grass dormant in a cold winter and burnt in a dry southern
// summer, the farm year earlier in the south, a region's vines and orchards. node:test, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { climateAt } from '../src/sim/climate.ts';
import { FIELD_KINDS, farmShift, landAt, pickField } from '../src/sim/land.ts';

const at = (lat: number, lon: number, month: number, style = {}, height?: number) => landAt(month, lat, climateAt(lat, lon, month, height), style);

test('land: the grass by climate and month', () => {
  assert.ok(at(43.34, 3.22, 7).dry > 0.4, 'Béziers in July burnt');
  assert.ok(at(53.4, -2.2, 7).dry < 0.1, 'Manchester in July green');
  assert.ok(at(49.47, 10.99, 1).dormant > at(53.4, -2.2, 1).dormant, 'Franconia dormant deeper than the North West in January');
  assert.ok(at(53.4, -2.2, 7).dormant === 0, 'nothing dormant in July');
  assert.ok(at(49.47, 10.99, 5).fresh > 0.4, 'a fresh May in Franconia');
});

test('land: the fields by month and region', () => {
  const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
  for (const m of [1, 4, 7, 10]) assert.ok(Math.abs(sum(at(50, 2, m, { arable: 0.6 }).fields) - 1) < 1e-9);
  assert.ok(at(50, 2, 7, { arable: 0.6 }).fields.ripe > 0.2, 'July: ripe cereal');
  assert.ok(at(50, 2, 4, { arable: 0.6 }).fields.rape > 0.05, 'April: rape in flower');
  assert.ok(at(50, 2, 11, { arable: 0.6 }).fields.plough > at(50, 2, 11, { arable: 0.6 }).fields.ripe, 'November ploughed, nothing ripe');
  assert.ok(farmShift(43) > 0 && farmShift(57) < 0, 'earlier south, later north');
  const lang = at(43.34, 3.22, 7, { arable: 0.2, vines: 0.4 });
  assert.ok(lang.fields.vines > 0.3 && lang.vineLeaf > 0.9, 'the Languedoc: vines in leaf');
  assert.ok(at(43.34, 3.22, 12, { vines: 0.4 }).vineLeaf < 0.1, 'vines bare in December');
  assert.ok(at(43.34, 3.22, 10, { vines: 0.4 }).vineTurn > 0.5, 'vines turning in October');
  // the same share picks the same kind, and every kind can be picked
  const land = at(50, 2, 7, { arable: 0.5, vines: 0.1, orchards: 0.1 });
  assert.equal(pickField(land, 0.37), pickField(land, 0.37));
  assert.ok(FIELD_KINDS.includes(pickField(land, 0.999)));
});

test('land: a region\'s own soil comes through, else none', () => {
  assert.equal(at(50.6, -3.45, 3, { soil: 'soil-red' }).soil, 'soil-red', 'South Devon\'s red ploughland');
  assert.equal(at(53.4, -2.2, 3).soil, undefined, 'the brown everywhere else has');
});

test('land: a second flush after the autumn rains where the autumn stays mild', () => {
  assert.ok(at(43.34, 3.22, 11).fresh > 0.4, 'Béziers in November green again');
  assert.ok(at(53.4, -2.2, 11).fresh < 0.1, 'Manchester in November too cool for it');
});

test('climate: a mountain cell\'s temperatures moved from its valley floor, the lowlands and coasts unchanged', async () => {
  const { climateAt } = await import('../src/sim/climate.ts');
  const thusis = climateAt(46.7, 9.44, 11, 700), chur = climateAt(46.85, 9.53, 11, 556);
  assert.ok(thusis.high > 6 && thusis.high < 9.5 && thusis.low < 2 && thusis.frost > 0.3, `Thusis in November ${thusis.high.toFixed(1)}/${thusis.low.toFixed(1)}, frost ${thusis.frost.toFixed(2)}`);
  assert.ok(Math.abs(chur.high - 9.6) < 1.5 && Math.abs(chur.low - 1.6) < 1.5, 'Chur near its measured normals');
  const man = climateAt(53.48, -2.24, 11, 40), pz = climateAt(50.12, -5.53, 11, 20);
  assert.ok(Math.abs(man.high - 11.7) < 0.2 && Math.abs(man.low - 6.6) < 0.2, 'Manchester as before');
  assert.ok(Math.abs(pz.high - 13.3) < 0.2 && Math.abs(pz.low - 10.9) < 0.2, 'the Cornish coast as before');
});

test('foliage: higher up the leaves are gone sooner', async () => {
  const { foliageAt } = await import('../src/sim/foliage.ts');
  assert.ok(foliageAt('2026-11-15', 46.6, 1300).leaf < 0.1, 'Bergün bare by mid-November');
  assert.ok(foliageAt('2026-11-28', 53.48, 50).leaf > 0.3, 'Manchester\'s oaks still holding theirs in late November');
});

test('foliage: by late autumn the leaves left are the held bronze, not the early gold', async () => {
  const { foliageAt } = await import('../src/sim/foliage.ts');
  assert.ok(foliageAt('2026-10-10', 49.45, 310).held < 0.1, 'Nuremberg in early October: the gold still up');
  assert.ok(foliageAt('2026-11-28', 49.45, 310).held > 0.6, 'late November: mostly the held bronze');
});

test('land: autumn-sown cereal is thin rows over its soil through the winter, closed over by April', () => {
  const nov = at(50.0, 2.8, 11), may = at(50.0, 2.8, 5);
  assert.ok(nov.cerealCover < 0.45, `Picardy in November ${nov.cerealCover.toFixed(2)}`);
  assert.equal(may.cerealCover, 1, 'closed over in May');
});
