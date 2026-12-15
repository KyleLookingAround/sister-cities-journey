// Trams and metros (docs/DESIGN.md, Trams and metros): the city lines the route builder made from OpenStreetMap's
// relations plan, change on foot with the trains, and get their stops and halls by rule.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { net, routeOf } from './net.ts';
import { plan, morning } from '../src/sim/network.ts';
import { Journey } from '../src/sim/journey.ts';
import { dressStops } from '../src/sim/stops.ts';
import { hallsOf } from '../src/render/line/tunnels.ts';
import { DEFAULT_SEAT, lowFloor, pickSeat, rideCar, seatsOf, unitFor } from '../src/sim/units.ts';
import { stationIndex } from '../src/sim/stations.ts';
import type { RailLegDef, WalkLegDef } from '../src/sim/types.ts';

test('transit: the city lines are corridors with a mode, their stops places', () => {
  const modes = Object.values(net.corridors).filter(c => c.mode);
  assert.ok(modes.some(c => c.mode === 'tram') && modes.some(c => c.mode === 'metro'), 'a tram and a metro');
  assert.equal(net.places['st-peters-square']?.kind, 'stop');
  assert.equal(net.places['plarrer']?.kind, 'stop');
  // a stop at a station is that station: the tram calls at Piccadilly, the U1 at Fürth Hbf
  const calls = (c: string) => net.patterns.filter(p => p.corridor === c).flatMap(p => p.calls.map(x => x.place));
  assert.ok(calls('piccadilly-deansgate-tram').includes('piccadilly'));
  assert.ok(calls('furth-bayern-hauptbahnhof-nurnberg-hauptbahnhof-u1').includes('furth-bayern-hauptbahnhof'));
  // pinned to minutes, every few minutes
  for (const p of net.patterns.filter(x => net.corridors[x.corridor]?.mode)) assert.ok((p.minutes?.length ?? 0) >= 4, `${p.id}: every few minutes`);
});

test('transit: Stockport to St Peter\'s Square is the train, a short walk out of sight, then the tram', () => {
  const r = routeOf('stockport', 'st-peters-square'), w = r.ways![0]!;
  const legs = w.legs.map(id => r.legs.find(l => l.id === id)!);
  assert.deepEqual(legs.map(l => l.kind), ['rail', 'walk', 'rail']);
  assert.equal((legs[0] as RailLegDef).mode, undefined);
  assert.equal((legs[2] as RailLegDef).mode, 'tram');
  const walk = legs[1] as WalkLegDef;
  assert.ok(walk.hidden && (walk.minutes ?? 99) <= 5 && walk.target === 'Tram stop', JSON.stringify(walk));
  assert.match(w.name, /Train, then tram at Manchester Piccadilly/);
  assert.ok((legs[2] as RailLegDef).street?.some(s => s[1]), 'the tram runs in the street');
});

test('transit: Cadolzburg to Nürnberg Hbf offers the U1 from Fürth beside the faster ways', () => {
  const ways = plan(net, 'cadolzburg', 'nurnberg-hauptbahnhof', morning(net, 'cadolzburg'), 1);
  const metro = ways.find(w => w.best.includes('by tram'));
  assert.ok(metro, ways.map(w => w.id).join(' '));
  assert.ok(metro.rides.some(r => net.corridors[r.corridor]?.mode === 'metro'));
  assert.ok(ways.some(w => w.best.includes('fastest')));
  // and a metro never hides a train: Fürth Hbf to Nürnberg Hbf is still the train, fastest
  const f = plan(net, 'furth-bayern-hauptbahnhof', 'nurnberg-hauptbahnhof', morning(net, 'furth-bayern-hauptbahnhof'), 1);
  assert.equal(net.corridors[f.find(w => w.best.includes('fastest'))!.rides[0]!.corridor]?.mode, undefined);
});

test('transit: every stop gets a platform by rule beside the city line, and a metro\'s stations a hall', () => {
  const r = dressStops(routeOf('piccadilly', 'st-peters-square')), leg = r.legs.find((l): l is RailLegDef => l.kind === 'rail' && l.mode === 'tram')!;
  for (const s of leg.stations!) {
    const pf = r.places[s.place]!.platforms!.find(p => p.id.startsWith('tram:'));
    assert.ok(pf, `${s.place}: a tram platform`);
    assert.ok(pf.machine && pf.shelter, `${s.place}: a shelter and a ticket machine`);
  }
  // Piccadilly keeps its rail platforms and gains the tram's
  assert.ok(r.places['piccadilly']!.platforms!.length > 2);
  const m = routeOf('furth-bayern-hauptbahnhof', 'plarrer'), mleg = m.legs.find((l): l is RailLegDef => l.kind === 'rail' && l.mode === 'metro')!;
  assert.equal(hallsOf(mleg).length, mleg.stations!.length, 'a hall at every metro station');
  const tram = hallsOf(leg); assert.ok(tram.length >= 1 && tram.length < leg.stations!.length, 'a tram\'s hall only under the ground (Piccadilly)');
});

test('transit: the picker says which stops are a tram\'s or a metro\'s', () => {
  const st = stationIndex(net), sps = st.find(s => s.id === 'st-peters-square')!, pic = st.find(s => s.id === 'piccadilly')!;
  assert.ok(sps.stop && sps.modes.includes('tram'));
  assert.ok(!pic.stop && pic.modes.includes('tram'));
  assert.ok(st.find(s => s.id === 'plarrer')!.modes.includes('metro'));
});

test('transit: the skeleton\'s transit run folds in after the national skeleton, built winning', async () => {
  const { readFileSync, readdirSync } = await import('node:fs');
  const { addSkeleton, addSkeletonLines } = await import('../src/sim/skeleton.ts');
  const d = new URL('../src/data/network/', import.meta.url), json = (p: string) => JSON.parse(readFileSync(new URL(p, d), 'utf8'));
  const n = json('network.json');
  addSkeleton(n, json('skeleton/index.json')); { const ti = json('skeleton/transit/gb.json'); addSkeleton(n, ti); for (const f of readdirSync(new URL('skeleton/transit/lines/gb/', d))) addSkeletonLines(n, ti, json(`skeleton/transit/lines/gb/${f}`)); }
  const bury = Object.keys(n.places).find(id => n.places[id].name === 'Bury')!;
  const ways = plan(n, 'stockport', bury, morning(n, 'stockport'), 1);
  assert.ok(ways.some(w => w.rides.some(r => n.corridors[r.corridor]?.mode === 'tram' && n.corridors[r.corridor]?.tier === 0)), 'a skeleton tram to Bury');
  // a built city line wins: no skeleton tram is offered where the built ones go
  const pv = plan(n, 'piccadilly', 'manchester-victoria', morning(n, 'piccadilly'), 1);
  assert.ok(pv.every(w => w.rides.every(r => n.corridors[r.corridor]?.tier !== 0)), pv.map(w => w.rides.map(r => r.corridor).join('+')).join(' '));
  assert.ok(Object.values(n.places).some((p: any) => p.kind === 'stop' && !net.places[p.name]), 'the run\'s stops are places of kind stop');
});

test('transit: London\'s red bus is an icon\'s line to ride: Stockport to Westminster Abbey by train, Tube and bus', async () => {
  const { readFileSync, readdirSync } = await import('node:fs');
  const { addSkeleton, addSkeletonLines } = await import('../src/sim/skeleton.ts');
  const { unitFor } = await import('../src/sim/units.ts');
  const d = new URL('../src/data/network/', import.meta.url), json = (p: string) => JSON.parse(readFileSync(new URL(p, d), 'utf8'));
  const n = json('network.json');
  addSkeleton(n, json('skeleton/index.json')); { const ti = json('skeleton/transit/gb.json'); addSkeleton(n, ti); for (const f of readdirSync(new URL('skeleton/transit/lines/gb/', d))) addSkeletonLines(n, ti, json(`skeleton/transit/lines/gb/${f}`)); } { const ti = json('skeleton/transit/gb-london-bus.json'); addSkeleton(n, ti); for (const f of readdirSync(new URL('skeleton/transit/lines/gb-london-bus/', d))) addSkeletonLines(n, ti, json(`skeleton/transit/lines/gb-london-bus/${f}`)); }
  const ways = plan(n, 'stockport', 'westminster-abbey', morning(n, 'stockport'), 1);
  assert.ok(ways.some(w => n.corridors[w.rides[w.rides.length - 1]!.corridor]?.mode === 'bus'), ways.map(w => w.rides.map(r => r.corridor).join('+')).join(' '));
  // the bus: a double-decker, upstairs, the passenger's seat the front one
  const bus = unitFor({ unit: 'Bus', cars: 1, operator: 'London Buses', lang: 'en-GB' });
  assert.equal(bus.decks, 2); assert.equal(bus.deck, 1); assert.equal(bus.livery.body, 'londonbus-body');
});

test('transit: the Mersey Ferry sails from Pier Head (James Street) to Seacombe and Woodside, and back', async () => {
  const { readFileSync, readdirSync } = await import('node:fs');
  const { addSkeleton, addSkeletonLines } = await import('../src/sim/skeleton.ts');
  const { unitFor } = await import('../src/sim/units.ts');
  const d = new URL('../src/data/network/', import.meta.url), json = (p: string) => JSON.parse(readFileSync(new URL(p, d), 'utf8'));
  const n = json('network.json');
  addSkeleton(n, json('skeleton/index.json')); { const ti = json('skeleton/transit/gb.json'); addSkeleton(n, ti); for (const f of readdirSync(new URL('skeleton/transit/lines/gb/', d))) addSkeletonLines(n, ti, json(`skeleton/transit/lines/gb/${f}`)); } { const ti = json('skeleton/transit/gb-mersey-ferry.json'); addSkeleton(n, ti); for (const f of readdirSync(new URL('skeleton/transit/lines/gb-mersey-ferry/', d))) addSkeletonLines(n, ti, json(`skeleton/transit/lines/gb-mersey-ferry/${f}`)); }
  const out = plan(n, 'liverpool-james-street', 'seacombe', morning(n, 'liverpool-james-street'), 1);
  assert.ok(out.some(w => w.rides.length === 1 && n.corridors[w.rides[0]!.corridor]?.mode === 'ferry'), out.map(w => w.rides.map(r => r.corridor).join('+')).join(' '));
  assert.ok(plan(n, 'hamilton-square', 'liverpool-james-street', morning(n, 'hamilton-square'), 1).length > 0, 'and back from Woodside');
  const boat = unitFor({ unit: 'Ferry', cars: 1, operator: 'Mersey Ferry', lang: 'en-GB' });
  assert.equal(boat.id, 'ferry'); assert.equal(boat.livery.body, 'merseyferry-body');
});

test('transit: every seat on the bus looks out of a window, upstairs and down', () => {
  const bus = unitFor({ unit: 'Bus', operator: 'London Buses', cars: 1, lang: 'en-GB' });
  assert.equal(bus.id, 'bus');
  for (const r of bus.rows) assert.ok(bus.windows.some(w => Math.abs(r.u - w.c) < w.w / 2 - 0.1), `row at ${r.u.toFixed(2)} by a window`);
});

test('transit: Supertram wears its own colours, not the railway\'s', () => {
  assert.equal(unitFor({ unit: 'Tram', operator: 'Supertram', cars: 2, lang: 'en-GB' }).livery.body, 'supertram-body');
});

test('transit: trams are low-floor by rule, their stops low kerbs with a white line; Metrolink\'s are high-floor', () => {
  assert.equal(lowFloor({ unit: 'Tram', operator: 'Supertram', cars: 2, lang: 'en-GB' }), true);
  assert.equal(lowFloor({ unit: 'Tram', operator: 'Metrolink', cars: 2, lang: 'en-GB' }), false);
  assert.equal(lowFloor({ unit: 'Metro', operator: 'RATP', cars: 4, lang: 'fr-FR' }), false);
  const stopOf = (from: string, to: string) => {
    const r = dressStops(routeOf(from, to));
    return Object.values(r.places).flatMap(p => p.platforms ?? []).filter(p => p.id.startsWith('tram:'));
  };
  const sheffield = stopOf('sheffield', 'university-of-sheffield'), manchester = stopOf('piccadilly', 'st-peters-square');
  assert.ok(sheffield.length && sheffield.every(p => p.low), 'Supertram\'s stops are low');
  assert.ok(manchester.length && manchester.every(p => !p.low), 'Metrolink\'s are not');
});

test('transit: the best seat by rule is the front row of the leading car, a metro\'s only without a driver', () => {
  const tram = unitFor({ unit: 'Tram', operator: 'Metrolink', cars: 2, lang: 'en-GB' });
  assert.equal(tram.best, 'front'); assert.equal(tram.cabView, true);
  assert.equal(unitFor({ unit: 'Metro', operator: 'RATP', cars: 4, lang: 'fr-FR', line: '4' }).best, undefined);
  assert.equal(unitFor({ unit: 'Metro', operator: 'RATP', cars: 4, lang: 'fr-FR', line: '1' }).best, 'front');
  assert.equal(unitFor({ unit: 'Class 323', operator: 'Northern', cars: 3, lang: 'en-GB' }).best, undefined);
  // on the tram: the leading car, its front row
  const car = rideCar(tram, true), seats = seatsOf(tram, car), i = pickSeat(tram, seats, DEFAULT_SEAT, 'left');
  assert.equal(car, tram.cars - 1);
  assert.ok(seats[i]!.u >= Math.max(...seats.map(s => s.u)) - 2, `the front row (${seats[i]!.u.toFixed(2)})`);
  assert.equal(rideCar(tram, false), Math.floor(tram.cars / 2));
  // a route: Piccadilly to St Peter's Square sits the passenger at the front of the tram
  const j = new Journey(routeOf('piccadilly', 'st-peters-square'), 1);
  assert.equal(j.car, j.unit.cars - 1); assert.equal(j.frontKept, j.car);
});

test('transit: a suspension railway\'s car hangs under its beam, its best seat at the front', () => {
  const u = unitFor({ unit: 'Suspended car', operator: 'WSW', cars: 2, lang: 'de-DE' });
  assert.equal(u.id, 'suspended'); assert.equal(u.best, 'front'); assert.equal(u.livery.body, 'wsw-body');
  assert.ok(u.halfW < 1.2, 'narrow: 2.2 m across');
});
