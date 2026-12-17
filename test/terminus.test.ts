// A train at either end of its leg stands on the track drawn: at a terminus it draws up to the buffers (END_GAP short of
// the track's end), never past them, whatever its length (src/sim/journey.ts standAt). Every built train's first and
// last calls, by the same rule the sim stands it with, and journeys into and out of termini as the sim plays them, on
// built lines and skeleton ones.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { Journey, standAt, END_GAP } from '../src/sim/journey.ts';
import { unitFor, trainLength } from '../src/sim/units.ts';
import { Track } from '../src/sim/route.ts';
import { net, routeOf } from './net.ts';
import { skeletonNet, routeOf as skeletonRoute } from './skeleton-net.ts';
import type { CorridorDef } from '../src/sim/types.ts';

const cor = (id: string): CorridorDef | null => { const f = new URL(`../src/data/network/corridors/${id}.json`, import.meta.url); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) as CorridorDef : null; };

test('standAt: the mark where the train fits, else drawn up short of the track\'s end', () => {
  assert.equal(standAt(500, 200, 2000, 'first'), 500);
  assert.equal(standAt(27, 215, 9900, 'first'), 107.5 + END_GAP);
  assert.equal(standAt(9850, 215, 9900, 'last'), 9900 - 107.5 - END_GAP);
  assert.equal(standAt(40, 400, 300, 'first'), 40);   // (a track shorter than the train: the mark)
});

test('no built train stands past the end of its drawn track at its first or last call', () => {
  const past: string[] = [];
  for (const p of net.patterns) {
    const segs = [{ corridor: p.corridor, path: p.path }, ...(p.then ?? [])], c0 = cor(segs[0]!.corridor), c1 = cor(segs.at(-1)!.corridor);
    if (!c0 || !c1) continue;
    const P0 = c0.paths[segs[0]!.path ?? c0.ref]!, P1 = c1.paths[segs.at(-1)!.path ?? c1.ref]!;
    const len = trainLength(unitFor(p.service)), L0 = new Track(P0.track, net.regions[c0.region]!.origin).length, L1 = new Track(P1.track, net.regions[c1.region]!.origin).length;
    const a0 = P0.stations.find(s => s.place === p.calls[0]!.place)?.at, a1 = P1.stations.find(s => s.place === p.calls.at(-1)!.place)?.at;
    if (a0 !== undefined && L0 >= len + 2 * END_GAP && standAt(a0, len, L0, 'first') - len / 2 < 0) past.push(`${p.id} at ${p.calls[0]!.place}`);
    if (a1 !== undefined && L1 >= len + 2 * END_GAP && standAt(a1, len, L1, 'last') + len / 2 > L1) past.push(`${p.id} at ${p.calls.at(-1)!.place}`);
  }
  assert.deepEqual(past, []);
});

for (const [from, to] of [['stockport', 'piccadilly'], ['london-st-pancras-international', 'paris-gare-du-nord'], ['piccadilly', 'manchester-airport']] as const) {
  test(`${from} to ${to}: the train stands on its track at both ends`, () => {
    const j = new Journey(routeOf(from, to), 7);
    const first = j.stops[0]!, last = j.stops.at(-1)!;
    assert.ok(first.at - j.length / 2 >= 0, `rear ${(first.at - j.length / 2).toFixed(1)} m at ${first.id}`);
    assert.ok(last.at + j.length / 2 <= j.track.length, `front ${(j.track.length - last.at - j.length / 2).toFixed(1)} m short of the end at ${last.id}`);
  });
}

// and on skeleton lines, the same rule: a skeleton track begins or ends where OSM's route does, often at the station's
// mark (Clacton-on-Sea's 0 m: the train stood half its length off the end before the rule)
const sk = skeletonNet({ countries: ['GB', 'IT'] });
for (const [from, to] of [['clacton-on-sea', 'thorpe-le-soken'], ['fort-william', 'spean-bridge'], ['firenze-santa-maria-novella', 'roma-termini'], ['venezia-mestre', 'venezia-santa-lucia']] as const) {
  test(`skeleton: ${from} to ${to}: the train stands on its track at both ends`, () => {
    const j = new Journey(skeletonRoute(sk, from, to, 3), 1, {});
    const first = j.stops[0]!, last = j.stops.at(-1)!;
    assert.equal(first.id, from); assert.equal(last.id, to);
    assert.ok(first.at - j.length / 2 >= 0, `rear ${(first.at - j.length / 2).toFixed(1)} m at ${first.id}`);
    assert.ok(last.at + j.length / 2 <= j.track.length, `front ${(j.track.length - last.at - j.length / 2).toFixed(1)} m short of the end at ${last.id}`);
  });
}
