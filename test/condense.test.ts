// Shorter journeys (src/sim/condense.ts), on made-up legs: a long tunnel between two far-apart calls holds a seam that
// keeps the dark either side and stays clear of the calls; the open line hurries only on a long run, eased to true pace
// near a call, a station passed and a viaduct; the distance felt only grows; the same data gives the same seams; and a
// short stopper's leg isn't touched. The route builder's run times (tools/line/core.mjs) shrink by the same rule.
// node:test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONDENSE, Condensed, darkSpans } from '../src/sim/condense.ts';
import { borderWords, countryOfLang } from '../src/sim/borders.ts';

const tunnel = (from: number, to: number) => ({ kind: 'tunnel' as const, from, to });

test('tunnels nearly touching are one stretch of dark', () => {
  assert.deepEqual(darkSpans([tunnel(100, 400), tunnel(420, 900), tunnel(2000, 2100)]), [[100, 900], [2000, 2100]]);
});

test('a long tunnel between far calls holds one seam, the dark kept either side', () => {
  const c = new Condensed([tunnel(60_000, 110_000)], [0, 300_000], [], 300_000);
  assert.equal(c.seams.length, 1);
  assert.equal(c.seams[0]!.from, 60_000 + CONDENSE.darkKeep);
  assert.equal(c.seams[0]!.to, 110_000 - CONDENSE.darkKeep);
  assert.ok(c.skipped(80_000) && !c.skipped(60_100) && !c.skipped(109_900));
  // carried across it: a step reaching the seam lands as far past its far side
  const h = c.hurry(c.seams[0]!.from - 10);
  assert.equal(c.advance(c.seams[0]!.from - 10, 30), c.seams[0]!.to + 30 * h - 10);
});

test('no seam near a call, and none in a tunnel too short to leave anything out', () => {
  assert.equal(new Condensed([tunnel(500, 9000)], [0, 50_000], [], 50_000).seams.length, 0, 'starts inside the call\'s margin');
  assert.equal(new Condensed([tunnel(20_000, 22_000)], [0, 50_000], [], 50_000).seams.length, 0, 'too short');
});

test('a long run hurries away from calls, stations passed and viaducts, and runs true near them', () => {
  const c = new Condensed([{ kind: 'viaduct', from: 150_000, to: 151_000 }], [0, 300_000], [80_000], 300_000);
  assert.equal(c.hurry(1000), 1, 'leaving the call');
  assert.equal(c.hurry(299_500), 1, 'arriving');
  assert.equal(c.hurry(80_000), 1, 'passing a station');
  assert.equal(c.hurry(150_500), 1, 'on the viaduct');
  assert.equal(c.hurry(40_000), CONDENSE.hurryMax, 'out in the country');
  for (let s = 0; s < 300_000; s += 997) assert.ok(c.played(s + 997) >= c.played(s), 'felt distance only grows');
  assert.ok(c.played(300_000) < 300_000 / 2, 'the run plays in well under half its length');
});

test('a stopper\'s short hops are left as they are', () => {
  const c = new Condensed([tunnel(3000, 3400)], [0, 4000, 9000, 15_000], [], 15_000);
  assert.equal(c.active, false);
  assert.equal(c.played(12_345), 12_345);
});

test('the same data gives the same seams and hurry', () => {
  const a = new Condensed([tunnel(40_000, 90_000), tunnel(120_000, 123_000)], [0, 200_000], [100_000], 200_000);
  const b = new Condensed([tunnel(40_000, 90_000), tunnel(120_000, 123_000)], [0, 200_000], [100_000], 200_000);
  assert.deepEqual(a.seams, b.seams); assert.equal(a.played(200_000), b.played(200_000));
});

test('the route builder\'s run times shrink by the same rule', async () => {
  const CORE = '../tools/line/core.mjs';
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const core: any = await import(CORE);
  const stops = [{ at: 0 }, { at: 300_000 }], speeds: [number, number][] = [[0, 186]], unit = { vmax: 186, accel: 0.45 };
  const c = new Condensed([tunnel(60_000, 110_000)], [0, 300_000], [], 300_000);
  const full = core.runTimes(stops, speeds, unit)[1], short = core.runTimes(stops, speeds, unit, c)[1];
  assert.ok(short < full * 0.6, `${Math.round(short / 60)} min condensed against ${Math.round(full / 60)} min`);
});

test('crossing a border: the welcome in the country\'s languages, then the train\'s own', () => {
  assert.equal(countryOfLang('fr-BE'), 'BE'); assert.equal(countryOfLang('en-GB'), 'GB');
  assert.deepEqual(borderWords('FR', 'en-GB').map(w => w.lang), ['fr-FR', 'en-GB']);
  assert.deepEqual(borderWords('BE', 'en-GB').map(w => w.lang), ['fr-BE', 'nl-BE', 'en-GB']);
  assert.deepEqual(borderWords('GB', 'en-GB').map(w => w.lang), ['en-GB']);
  assert.deepEqual(borderWords('XX', 'en-GB'), []);
});

test('station signs by country, a place\'s own on top', async () => {
  const { signStyle } = await import('../src/render/line/signs.ts');
  assert.equal(signStyle('lille-europe', 'fr-FR').platform, 'Voie');
  assert.equal(signStyle('bruxelles-midi', 'fr-BE').id, 'sncb');
  assert.equal(signStyle('stockport', 'en-GB').id, 'avanti');
  assert.equal(signStyle('woodsmoor', 'en-GB').id, 'northern');
  assert.equal(signStyle('somewhere', 'xx-ZZ').id, 'nr');
  assert.equal(signStyle('somewhere', 'en-GB', 'highland').id, 'scotrail');
  assert.equal(signStyle('somewhere', 'en-GB', 'gwynedd').id, 'tfw');
});
