// Places on board (Walk the train, slice 3; src/sim/aboard.ts, src/data/aboard.json): the Pendolino's shop in coach C
// and first class at the London end, which end leads by where it's going; an ICE 4's Bordbistro in car 10; a TGV
// Duplex's bar upstairs in car 4; any other long-distance train's by rule; none on a regional train or a sleeper. And
// the seats they make: none where a café or galley stands, first class 2+1, a place to stand at each counter, and the
// passenger's car a standard class one with seats.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unitFor, seatsOf, rideCar, type UnitSpec } from '../src/sim/units.ts';
import { standSpots } from '../src/sim/inside.ts';

type In = Parameters<typeof unitFor>[0];
const unit = (s: Partial<In> & { unit: string; cars: number }, deck: 'upper' | 'lower' = 'upper'): UnitSpec => unitFor({ operator: '', ...s } as In, deck);
const cafeCar = (u: UnitSpec) => u.aboard?.find(p => p.kind === 'cafe');
const kinds = (u: UnitSpec, k: number) => (u.aboard ?? []).filter(p => p.car === k).map(p => p.kind).sort();

test('the Pendolino: the shop in coach C, first class in K and J at the London end, whichever way it runs', () => {
  const north = unit({ operator: 'Avanti West Coast', unit: 'Class 390 Pendolino', cars: 11, kind: 'intercity', headsign: 'Manchester Piccadilly', origin: 'London Euston' });
  const south = unit({ operator: 'Avanti West Coast', unit: 'Class 390 Pendolino', cars: 11, kind: 'intercity', headsign: 'London Euston' });
  // (from Euston, K trails: car 0, the rear; to Euston it leads: car 10)
  assert.deepEqual(kinds(north, 0), ['first', 'galley']); assert.deepEqual(kinds(north, 1), ['first']);
  assert.equal(cafeCar(north)?.car, 8); assert.equal(cafeCar(north)?.name, 'Shop');
  assert.deepEqual(kinds(south, 10), ['first', 'galley']); assert.equal(cafeCar(south)?.car, 2);
  assert.deepEqual(kinds(north, 10), ['quiet']);
  // the passenger rides coach F, standard, in the middle
  assert.equal(rideCar(north), 5); assert.ok(seatsOf(north, 5).every(s => !s.first));
});

test('an ICE 4: the Bordbistro in car 10 with first class past it; a TGV Duplex: the bar upstairs in car 4', () => {
  const ice = unit({ operator: 'DB Fernverkehr', unit: 'ICE 4', cars: 12, kind: 'intercity' });
  // (cars 1 to 7, 9 to 12 and 14 from the front: car 10 is the ninth, the sim's 3)
  const bistro = cafeCar(ice)!;
  assert.equal(bistro.car, 3); assert.equal(bistro.name, 'Bordbistro'); assert.deepEqual(kinds(ice, 3), ['cafe', 'first']);
  for (const k of [0, 1, 2]) assert.deepEqual(kinds(ice, k), ['first']);
  const up = unit({ operator: 'SNCF Voyageurs', unit: 'TGV inOui', cars: 8, kind: 'high-speed', decks: 2 }), down = unit({ operator: 'SNCF Voyageurs', unit: 'TGV inOui', cars: 8, kind: 'high-speed', decks: 2 }, 'lower');
  assert.equal(cafeCar(up)?.car, 4); assert.equal(cafeCar(up)?.name, 'Bar');
  assert.equal(cafeCar(down), undefined, 'the bar is upstairs');
  for (const k of [5, 6, 7]) assert.deepEqual(kinds(up, k), ['first']);
  // the bar car upstairs has no seats, so the passenger rides the next car
  assert.equal(seatsOf(up, 4).length, 0); assert.notEqual(rideCar(up), 4); assert.ok(seatsOf(up, rideCar(up)).length > 40);
});

test('any other long-distance train by rule; none on a regional train or a sleeper', () => {
  const ic = unit({ operator: 'Somewhere Rail', unit: 'Intercity', cars: 7, kind: 'intercity' });
  assert.deepEqual(kinds(ic, 6), ['first']); assert.ok(cafeCar(ic)); assert.deepEqual(kinds(ic, 0), ['quiet']);
  assert.equal(unit({ operator: 'Northern', unit: 'Class 323', cars: 3, kind: 'stopping' }).aboard, undefined);
  assert.equal(unit({ operator: 'Caledonian Sleeper', unit: 'Mark 5 sleeper', cars: 8, kind: 'intercity' }).aboard, undefined);
});

test('the seats: none at a counter or in the galley, first class 2+1, a place to stand at each counter', () => {
  const u = unit({ operator: 'Avanti West Coast', unit: 'Class 390 Pendolino', cars: 11, kind: 'intercity', origin: 'London Euston' });
  const shop = cafeCar(u)!, std = seatsOf(u, 5), inShop = seatsOf(u, shop.car);
  assert.ok(inShop.length < std.length && inShop.length > 20, `${inShop.length} seats in the shop's car`);
  assert.ok(inShop.every(s => s.u < shop.from - 0.4 || s.u > shop.to + 0.4), 'none at the counter');
  const rows = (ss: ReturnType<typeof seatsOf>) => new Map(ss.map(s => [s.u, ss.filter(q => q.u === s.u).length]));
  assert.ok([...rows(seatsOf(u, 1)).values()].every(n => n === 3), 'first class 2+1');
  assert.ok(seatsOf(u, 1).every(s => s.first) && seatsOf(u, 10).every(s => s.quiet && !s.first));
  const galley = u.aboard!.find(p => p.kind === 'galley')!;
  assert.ok(seatsOf(u, 0).every(s => s.u < galley.from - 0.4 || s.u > galley.to + 0.4), 'none in the galley');
  const at = standSpots(u, shop.car).filter(s => s.cafe);
  assert.equal(at.length, 1); assert.ok(at[0]!.u > shop.from && at[0]!.u < shop.to && Math.abs(at[0]!.v - u.aisleV) < 1e-9);
  assert.deepEqual(unit({ operator: 'Avanti West Coast', unit: 'Class 390 Pendolino', cars: 11, kind: 'intercity', origin: 'London Euston' }).aboard, u.aboard, 'the same every time');
});
