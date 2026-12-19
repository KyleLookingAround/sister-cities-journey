// A train whose calls double back isn't run (doublesBack, src/sim/skeleton.ts; the build skips such a relation too,
// tools/build-network.mjs): Lyria's "Culoz to Nice-Ville", whose map relation lists several routes' stops as one,
// offered Lyon Part-Dieu to Genève in 33 minutes on the way to Nice, so Gare de Lyon to Lausanne at noon planned a
// chain of three trains heading for Milano and Nice. node:test, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { doublesBack } from '../src/sim/skeleton.ts';
import { plan } from '../src/sim/network.ts';
import { skeletonNet, has } from './skeleton-net.ts';

const LYON = { lat: 45.7606, lon: 4.8594 }, GENEVE = { lat: 46.2102, lon: 6.1424 }, PERRACHE = { lat: 45.7485, lon: 4.8261 };

test('doubles-back: back past a call made more than 60 km before is doubling back; a line or a loop is not', () => {
  assert.equal(doublesBack([LYON, GENEVE, PERRACHE]), true);
  assert.equal(doublesBack([LYON, GENEVE]), false);
  assert.equal(doublesBack([LYON, { lat: 46.0, lon: 5.5 }, GENEVE]), false);
  // a loop 20 km across back to where it started (a circle line) never went far enough to count
  const loop = Array.from({ length: 13 }, (_, k) => ({ lat: LYON.lat + 0.09 * Math.sin(k * Math.PI / 6), lon: LYON.lon + 0.13 * (1 - Math.cos(k * Math.PI / 6)) }));
  assert.equal(doublesBack(loop), false);
});

const skel = has('skeleton/index.json') && has('skeleton/lines/FR.json');

test('doubles-back: Gare de Lyon to Lausanne at noon is the Lyria, not a chain via Milano and Nice trains', { skip: !skel }, () => {
  const { net } = skeletonNet({ countries: ['FR', 'CH', 'IT'] });
  for (const p of net.patterns) if (net.corridors[p.corridor]?.tier === 0) assert.ok(!doublesBack(p.calls.map(c => net.places[c.place]!)), `${p.id} doubles back`);
  for (const h of [8, 12]) {
    const ways = plan(net, 'gare-de-lyon', 'lausanne', h * 3600, 1);
    assert.ok(ways.length, `a way at ${h}:00`);
    for (const w of ways) {
      assert.ok(w.rides.every(r => !/culoz-nice-ville|nice-ville-culoz/.test(r.corridor)), `${w.id} at ${h}:00 rides the Culoz to Nice line`);
      // (and a change never before the train in)
      for (let i = 1; i < w.rides.length; i++) assert.ok(w.rides[i]!.dep >= w.rides[i - 1]!.arr, `${w.id}: ride ${i} leaves before the last arrives`);
    }
    const fastest = ways.find(w => w.best.includes('fastest'))!;
    assert.ok(fastest.changes <= 1, `${fastest.id} at ${h}:00: ${fastest.rides.map(r => r.trip).join(', ')}`);
  }
});
