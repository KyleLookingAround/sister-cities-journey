// A journey's legs one after another (src/sim/legs.ts, Trip; src/sim/network.ts): on journeys across the skeleton and
// the transit run (London Euston to Paris Gare du Nord, Stockport to Westminster Abbey by train, Tube and bus), at
// several times of day and seeds, each leg starts when the one before ends, every train leaves after the passenger
// reaches it (never one that has gone), and the journey arrives in hours, not a day. And Euston to St Pancras is a walk,
// not two Tube rides. The page folds the skeleton and the transit run in the same way (src/app/network.ts). (A route in
// one frame riding a line built in another region's, Stockport to Paris on the Eurostar, has it measured in the route's
// frame: every train's length and calls agree with its track.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { addSkeleton, addSkeletonLines, corridorOf, placeOf } from '../src/sim/skeleton.ts';
import { plan, morning, routeFor, needs, type Parts } from '../src/sim/network.ts';
import { Trip, framesOf } from '../src/sim/legs.ts';
import { hhmm } from '../src/sim/journey.ts';
import type { NetworkDef, RouteDef } from '../src/sim/types.ts';

const d = new URL('../src/data/network/', import.meta.url), json = (p: string) => JSON.parse(readFileSync(new URL(p, d), 'utf8'));
const has = (p: string) => existsSync(new URL(p, d));
const net = json('network.json') as NetworkDef, idx = json('skeleton/index.json');
addSkeleton(net, idx);
for (const cc of ['GB', 'FR', 'BE', 'NL', 'DE']) if (has(`skeleton/lines/${cc}.json`)) addSkeletonLines(net, idx, json(`skeleton/lines/${cc}.json`));
for (const key of ['gb', 'gb-london-bus', 'fr']) {
  const ti = json(`skeleton/transit/${key}.json`); addSkeleton(net, ti);
  for (const f of readdirSync(new URL(`skeleton/transit/lines/${key}/`, d))) addSkeletonLines(net, ti, json(`skeleton/transit/lines/${key}/${f}`));
}

// (a route depends on the journey and the time of day, not the seed: made once for the seeds that ride it)
const routes = new Map<string, RouteDef>();
function routeAt(from: string, to: string, hours: number, frames = false): RouteDef {
  const key = `${from}>${to}@${hours}${frames ? '+frames' : ''}`, have = routes.get(key); if (have) return have;
  const r = makeRoute(from, to, hours, frames); routes.set(key, r); return r;
}
function makeRoute(from: string, to: string, hours: number, frames: boolean): RouteDef {
  const clock = morning(net, from, hours), ways = plan(net, from, to, clock, 1);
  const n = needs(net, ways), parts: Parts = { places: {}, corridors: {}, tracks: {}, links: {} };
  for (const p of n.places) { if (has(`places/${p}.json`)) parts.places[p] = json(`places/${p}.json`); else { const q = placeOf(net, p); if (q) parts.places[p] = q; } }
  for (const c of n.corridors) {
    if (has(`corridors/${c}.json`)) { parts.corridors[c] = json(`corridors/${c}.json`); continue; }
    const cd = net.corridors[c]!, body = cd.body ? `skeleton/${cd.body}/${cd.file ?? cd.region}.json` : `skeleton/regions/${cd.file ?? cd.region}.json`;
    const k = has(body) && corridorOf(net, c, json(body)); if (k) parts.corridors[c] = k;
  }
  for (const l of n.links) parts.links[l] = json(`links/${l}.json`);
  return routeFor(net, parts, ways, { from, to, clock, frames });
}

// (the longest: hours each, through the Channel Tunnel; Stockport to Paris and Manchester to Fürth ride lines built in other
// regions' frames, measured in Manchester's: src/sim/skeleton.ts, reframe)
// (Manchester to Fürth, eleven trains a case, at two times of day, the afternoon's by the Nightjet from Köln and the first
// train on from Nürnberg; the rest at four)
for (const [from, to, most, at0] of [['london-euston', 'paris-gare-du-nord', 8], ['stockport', 'westminster-abbey', 8], ['london-euston', 'london-waterloo', 8], ['stockport', 'paris-gare-du-nord', 10], ['piccadilly', 'furth-bayern-hauptbahnhof', 15, [0, 6]]] as const) {
  test(`chain: ${from} to ${to}: each leg after the last, every train after the passenger reaches it`, () => {
    for (const hours of (at0 ?? [0, 2.5, 6, 9]) as readonly number[]) for (const seed of [1, 2, 3]) {
      const route = routeAt(from, to, hours), trip = new Trip(route, undefined, seed, null), at = `${hours} h, seed ${seed}`;
      assert.ok(trip.steps.length > 0, `${at}: a journey`);
      for (let i = 0; i < trip.steps.length; i++) {
        const s = trip.steps[i]!, end = s.start + s.end;
        if (i) assert.ok(s.start >= trip.endOf(i - 1) - 1, `${at}: step ${i} (${s.kind}) starts ${hhmm(s.start)}, the one before ends ${hhmm(trip.endOf(i - 1))}`);
        if (s.kind === 'rail') {
          const dep = s.journey.stops[0]!.dep;
          assert.ok(dep >= 0, `${at}: step ${i}'s train (${s.leg.from} to ${s.leg.to}) leaves ${Math.round(-dep)} s before the passenger reaches it`);
          // (a sleeper's night longer: the Köln Nightjet to Nürnberg, waited for and ridden, about six hours)
          assert.ok(s.end < (s.leg.sleeper ? 8 : 6) * 3600, `${at}: step ${i}'s train takes ${Math.round(s.end / 60)} minutes`);
          // (its calls on its own track, in the route's frame: the Eurostar's 494 km in the Channel's frame is 477 in Manchester's)
          const last = s.journey.stops[s.journey.stops.length - 1]!;
          assert.ok(last.at <= s.journey.track.length + 1, `${at}: step ${i}'s train (${s.leg.from} to ${s.leg.to}) calls at ${Math.round(last.at)} m on a track of ${Math.round(s.journey.track.length)} m`);
        }
        assert.ok(Number.isFinite(end), `${at}: step ${i} ends`);
      }
      assert.ok(trip.arrives - trip.startClock < most * 3600, `${at}: the journey takes ${Math.round((trip.arrives - trip.startClock) / 60)} minutes`);
    }
  });
}

test('chain: London Euston to St Pancras for the Eurostar is a walk, not two Tube rides', () => {
  const route = routeAt('london-euston', 'paris-gare-du-nord', 0), legs = route.ways![0]!.legs.map(id => route.legs.find(l => l.id === id)!);
  assert.equal(legs[0]!.kind, 'walk', legs.map(l => l.id).join(' '));
  assert.equal(legs.filter(l => l.kind === 'rail').length, 1, legs.map(l => l.id).join(' '));
});

test('chain: two stops of one name in two countries are two places (Temple in London and in Paris)', () => {
  const london = Object.entries(net.places).filter(([, p]) => p.name === 'Temple');
  assert.ok(london.length >= 2, JSON.stringify(london.map(([id, p]) => [id, p.lat, p.lon])));
  assert.notEqual(london[0]![0], london[1]![0]);
});

test('chain: Stockport to Paris with frames: the Eurostar in the Channel\'s frame, one seam at the walk to St Pancras', () => {
  for (const hours of [0, 6]) {
    const route = routeAt('stockport', 'paris-gare-du-nord', hours, true), trip = new Trip(route, undefined, 1, null), at = `${hours} h`;
    const rails = trip.steps.filter(s => s.kind === 'rail');
    assert.deepEqual(framesOf(route).map(f => f.id).slice(0, 2), ['manchester', 'channel'], `${at}: the frames`);
    assert.equal(trip.seams.length, 1, `${at}: one seam`);
    const seam = trip.seams[0]!, step = trip.steps[seam.step]!;
    assert.equal(seam.frame.id, 'channel'); assert.ok(step.kind === 'walk', `${at}: the seam is at a walk (${step.kind})`);
    assert.ok(seam.step > 0 && trip.steps[seam.step - 1]!.kind === 'rail' && trip.steps[seam.step + 1]!.kind === 'rail', `${at}: between two rail steps`);
    for (const s of rails) if (s.kind === 'rail') {
      const last = s.journey.stops[s.journey.stops.length - 1]!;
      assert.ok(last.at <= s.journey.track.length + 1, `${at}: ${s.leg.id} calls at ${Math.round(last.at)} m on a track of ${Math.round(s.journey.track.length)} m`);
    }
    // the Eurostar measured in its own frame, at its own length (494 km), not Manchester's 477
    const eurostar = rails.find(s => s.leg.id.startsWith('london-st-pancras'))!;
    assert.ok(eurostar.kind === 'rail' && eurostar.journey.track.length > 490000 && eurostar.leg.frame?.id === 'channel', `${at}: the Eurostar's own frame`);
  }
  // and without frames, as before: no seams
  assert.equal(new Trip(routeAt('stockport', 'paris-gare-du-nord', 0), undefined, 1, null).seams.length, 0);
});
