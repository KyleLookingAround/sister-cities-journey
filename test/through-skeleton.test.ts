// A through train over lines mapped apart (src/sim/skeleton.ts, a skeleton pattern's `then`): one train from Paris
// Gare de Lyon to Venezia over four of the skeleton's lines (to Lausanne, the Simplon to Milano, on to Verona and
// Venezia) plans as one ride, builds one route over them with the borders between, and, folded in before the lines it
// runs on beyond its own, waits for them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addSkeleton, addSkeletonLines, addSkeletonPlaces } from '../src/sim/skeleton.ts';
import { JOIN, corridorsOf, plan, routeFor } from '../src/sim/network.ts';
import { Journey } from '../src/sim/journey.ts';
import { has, json, partsOf, type SkeletonNet } from './skeleton-net.ts';
import type { NetworkDef, SkeletonIndexDef, SkeletonLinesDef, SkeletonPatternDef } from '../src/sim/types.ts';

const LINES = [['gare-de-lyon-lausanne', null], ['geneve-milano-centrale', 'lausanne'], ['milano-centrale-verona-porta-nuova', 'milano-centrale'], ['verona-porta-nuova-venezia-santa-lucia', 'verona-porta-nuova']] as const;
const CALLS = ['gare-de-lyon', 'lausanne', 'brig', 'domodossola', 'milano-centrale', 'verona-porta-nuova', 'venezia-santa-lucia'];

/** The network with France's, Switzerland's and Italy's places, their lines in the order given, and the through train's
 *  file folded in before the `when`-th (after them all at their number). */
function build(order: string[], when: number, through: SkeletonPatternDef | null = null): SkeletonNet {
  const net = json<NetworkDef>('network.json'), idx = json<SkeletonIndexDef>('skeleton/index.json');
  addSkeleton(net, idx);
  for (const cc of ['FR', 'CH', 'IT']) addSkeletonPlaces(net, idx, json(`skeleton/places/${cc}.json`));
  const fold = () => { if (through) addSkeletonLines(net, idx, { corridors: {}, patterns: [through] } as unknown as SkeletonLinesDef); };
  order.forEach((cc, k) => { if (k === when) fold(); if (has(`skeleton/lines/${cc}.json`)) addSkeletonLines(net, idx, json(`skeleton/lines/${cc}.json`)); });
  if (when >= order.length) fold();
  return { net, idx };
}
/** The through train, its calls indexed into the four lines' stations joined (the first's up to each junction, the
 *  next one's beyond it). */
const through = ((): SkeletonPatternDef => {
  const { net } = build(['FR', 'CH', 'IT'], 3);
  let sts: string[] = [];
  for (const [c, from] of LINES) { const s = net.corridors[c]!.paths.main!.stations; sts = from ? [...sts.slice(0, sts.lastIndexOf(from) + 1), ...s.slice(s.indexOf(from) + 1)] : [...s]; }
  return { id: 'test-through-paris-venezia', corridor: 'gare-de-lyon-lausanne', operator: 'SNCF', headsign: 'Venezia Santa Lucia', unit: 'TGV inOui', cars: 8, kind: 'intercity',
    calls: CALLS.map((p, k) => [sts.indexOf(p), k ? k * 30 : -1, k < CALLS.length - 1 ? k * 30 + 2 : -1] as [number, number, number]), minutes: [7], hours: [8, 8],
    then: LINES.slice(1).map(([corridor, from]) => ({ corridor, from: from! })) };
})();

test('a through train over four skeleton lines plans as one ride, and its route runs over them with the borders between', () => {
  const sk = build(['FR', 'CH', 'IT'], 3, through), { net } = sk;
  const p = net.patterns.find(x => x.id === 'test-through-paris-venezia')!;
  assert.ok(p, 'folded in');
  assert.deepEqual(p.then?.map(t => t.corridor), LINES.slice(1).map(([c]) => c));
  assert.deepEqual(p.calls.map(c => c.place), CALLS);
  // (its own train from the start, as the page's ?run= asks; its made-up times quick, so it's the way the whole way)
  const w = plan(net, 'gare-de-lyon', 'venezia-santa-lucia', 8 * 3600, 1, undefined, { first: 'test-through-paris-venezia-0807' })[0]!;
  assert.equal(w.rides.length, 1, w.rides.map(r => r.corridor).join(', '));
  assert.deepEqual(corridorsOf(w.rides[0]!.corridor), LINES.map(([c]) => c), `one ride over the four: ${w.rides[0]!.corridor}`);
  assert.ok(w.rides[0]!.corridor.includes(JOIN));
  const route = routeFor(net, partsOf(sk, [w]), [w], { from: 'gare-de-lyon', to: 'venezia-santa-lucia', clock: 8 * 3600 }), j = new Journey(route, 1, {});
  assert.deepEqual(j.stops.map(s => s.name), CALLS.map(c => net.places[c]!.name));
  // along the line in order, the junctions included, and the last by the track's end (each line measured in the frame
  // before it's joined: a skeleton line's chainage is along the ground, which put Venezia 5.8 km past it; now its
  // platform's middle, src/sim/seat.ts)
  for (let k = 1; k < j.stops.length; k++) assert.ok(j.stops[k]!.at > j.stops[k - 1]!.at, `${j.stops[k]!.name} after ${j.stops[k - 1]!.name}`);
  assert.ok(j.stops.at(-1)!.at <= j.track.length && j.track.length - j.stops.at(-1)!.at < 300, `Venezia at ${Math.round(j.stops.at(-1)!.at)}, the track ${Math.round(j.track.length)} m`);
  assert.deepEqual((j.leg.borders ?? []).map(b => b.to), ['CH', 'IT']);
  assert.ok(j.leg.borders![1]!.at > j.stops[2]!.at && j.leg.borders![1]!.at < j.stops[3]!.at, 'into Italy between Brig and Domodossola');
});

test('folded in before the lines it runs on are in, it waits for them', () => {
  const { net } = build(['FR', 'CH', 'IT'], 0, through);
  const p = net.patterns.find(x => x.id === 'test-through-paris-venezia');
  assert.ok(p?.then?.length === 3, 'in once Italy\'s lines are');
});
