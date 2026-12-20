// The walk inside the passenger's car (src/sim/inside.ts, Walk the train slice 1): from an aisle seat to a window on
// the other side, along the aisle, through the vestibule; the same every time; never through a cab or a gangway; none
// to another car or on a double-deck unit yet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aisleSpan, carWalk, freeSeats, standSpots } from '../src/sim/inside.ts';
import { EYE_SEAT, EYE_STAND, cabIn, carMiddle, roomDoor, seatsOf, unitFor } from '../src/sim/units.ts';
import MODEL_DATA from '../src/data/models.json';

const UNITS = [
  unitFor({ operator: 'Avanti West Coast', unit: 'Class 390 Pendolino', cars: 9, kind: 'intercity' } as Parameters<typeof unitFor>[0]),
  unitFor({ operator: 'Northern', unit: 'Class 323', cars: 3, kind: 'stopping' } as Parameters<typeof unitFor>[0]),
  unitFor({ operator: 'Northern', unit: 'Class 195', cars: 2, kind: 'regional' } as Parameters<typeof unitFor>[0]),
];

for (const u of UNITS) test(`${u.name}: from an aisle seat on the left to a window on the right, along the aisle`, () => {
  const k = Math.floor(u.cars / 2), seats = seatsOf(u, k);
  const from = seats.find(s => s.aisle && s.v < 0)!, to = seats.find(s => s.byWindow && s.v > 0 && Math.abs(s.u - from.u) > 3)!;
  assert.ok(from && to, 'seats to walk between');
  const keys = carWalk(u, { seat: from }, { seat: to })!;
  assert.ok(keys && keys.length >= 6);
  for (let i = 1; i < keys.length; i++) assert.ok(keys[i]!.t > keys[i - 1]!.t, 'time runs on');
  const [lo, hi] = aisleSpan(u, k), sm = carMiddle(u, k);
  for (const q of keys) assert.ok(q.u - sm >= lo - 0.2 && q.u - sm <= hi + 0.2, `within the car's aisle: ${q.u - sm}`);
  assert.ok(keys[0]!.seated && keys[0]!.h === EYE_SEAT && keys.at(-1)!.seated && keys.at(-1)!.h === EYE_SEAT);
  assert.ok(keys.some(q => q.walking && q.h === EYE_STAND && Math.abs(q.v - u.aisleV) < 1e-6), 'stands in the aisle on the way');
  assert.ok(Math.abs(keys.at(-1)!.u - (to.u + sm)) < 0.2 && keys.at(-1)!.v > 0, 'ends in the seat on the right');
  assert.ok(keys.at(-1)!.t < 30, `a few seconds, not ${keys.at(-1)!.t}`);
  assert.deepEqual(carWalk(u, { seat: from }, { seat: to }), keys, 'the same walk every time');
});

test('through the gangways to another car of the unit, never into another unit; none on a double-deck unit (its stairs: slice 5)', () => {
  const u = UNITS[0]!, a = seatsOf(u, 1)[0]!, b = seatsOf(u, 2)[0]!;
  const w = carWalk(u, { seat: a }, { seat: b })!;
  assert.ok(w, 'from car 1 to car 2 of one unit');
  const along = w.filter(k => k.h === EYE_STAND).map(k => k.u);
  assert.ok(Math.min(...along) <= a.u + carMiddle(u, 1) + 0.01 && Math.max(...along) >= b.u + carMiddle(u, 2) - 0.01, 'along the train from the one to the other');
  assert.ok(w.at(-1)!.seated && Math.abs(w.at(-1)!.u - (b.u + carMiddle(u, 2) + 0.12 * b.facing)) < 1e-6, 'and sat in the other car\'s seat');
  const pair = unitFor({ unit: 'Class 195', cars: 4, kind: 'stopping', operator: 'Northern', lang: 'en-GB' } as Parameters<typeof unitFor>[0]);
  assert.deepEqual(pair.units, [2, 2]);
  assert.ok(carWalk(pair, { seat: seatsOf(pair, 0)[0]! }, { seat: seatsOf(pair, 1)[0]! }), 'inside one 195');
  assert.equal(carWalk(pair, { seat: seatsOf(pair, 1)[0]! }, { seat: seatsOf(pair, 2)[0]! }), null, 'not from one 195 to the other');
  const dd = unitFor({ operator: 'SBB', unit: 'KISS', cars: 4, lang: 'de-CH' } as Parameters<typeof unitFor>[0]);
  if (dd.decks > 1) assert.equal(carWalk(dd, { seat: seatsOf(dd, 1)[0]! }, { seat: seatsOf(dd, 1)[1]! }), null);
});

test('places to stand: by the doors and along the aisle, none in a cab; free seats are the ones not taken', () => {
  for (const u of UNITS) for (const k of [0, u.cars - 1]) {
    const [lo, hi] = aisleSpan(u, k), spots = standSpots(u, k);
    const inner = spots.filter(s => !s.end), ends = spots.filter(s => s.end);
    assert.ok(inner.length > 4 && inner.every(s => s.u >= lo && s.u <= hi), `${u.name} car ${k}`);
    // the cab door's window at each end of the train, the last of the car's places, by the cab wall facing it
    assert.equal(ends.length, 1, `${u.name} car ${k}: its end of the train`);
    assert.equal(ends[0]!.end, k === 0 ? -1 : 1); assert.equal(spots.at(-1), ends[0]);
    const wall = (k === 0 ? -1 : 1) * (u.car / 2 - cabIn(u));
    assert.ok(Math.abs(ends[0]!.u - wall) < 0.5 && (ends[0]!.u - wall) * ends[0]!.end! < 0, 'just short of the cab wall');
    assert.ok(k === 0 ? lo > -u.car / 2 + cabIn(u) - 1 : hi < u.car / 2 - cabIn(u) + 1, 'the cab is left out');
  }
  const u = UNITS[1]!, all = seatsOf(u, 1);
  assert.equal(freeSeats(u, 1, new Set(all.map((_, i) => i).filter(i => i % 2 === 0))).length, all.length - Math.ceil(all.length / 2));
  assert.deepEqual(standSpots(u, 1).map(s => s.id), standSpots(u, 1).map((_, i) => i), 'spots numbered in order, the same every time');
});

test('to a place to stand by a door, and back to a seat', () => {
  const u = UNITS[1]!, seat = seatsOf(u, 1).find(s => s.byWindow)!, spot = standSpots(u, 1)[0]!;
  const out = carWalk(u, { seat }, spot)!, back = carWalk(u, spot, { seat })!;
  assert.ok(!out.at(-1)!.seated && out.at(-1)!.h === EYE_STAND && Math.abs(out.at(-1)!.v - spot.v) < 1e-6);
  assert.ok(back[0]!.h === EYE_STAND && back.at(-1)!.seated);
});

test('inside: the end spots stand in front of the model\'s own cab door, for every family built as itself', () => {
  const MODELS = MODEL_DATA as Record<string, { cabWall: number }>;
  const services: Record<string, object> = {
    'class-390': { operator: 'Avanti West Coast', unit: 'Class 390 Pendolino', cars: 9, kind: 'intercity' },
    'class-323': { operator: 'Northern', unit: 'Class 323', cars: 3, kind: 'stopping' },
    'class-802': { operator: 'Great Western Railway', unit: 'Class 802 IET', cars: 5, kind: 'intercity' },
    'class-156': { operator: 'ScotRail', unit: 'Class 156 Super Sprinter', cars: 2, kind: 'regional' },
  };
  for (const [model, service] of Object.entries(services)) {
    const s = unitFor(service as never);
    assert.equal(s.model, model);
    assert.equal(s.cabWall, MODELS[model]!.cabWall, `${model}: its cab wall from its model's data`);
    const rear = standSpots(s, 0).find(p => p.end === -1)!, front = standSpots(s, s.cars - 1).find(p => p.end === 1)!;
    const wall = s.car / 2 - MODELS[model]!.cabWall;
    assert.ok(Math.abs(-rear.u - wall) < 0.5 && Math.abs(front.u - wall) < 0.5, `${model}: ${rear.u}, ${front.u} by the wall at ±${wall}`);
  }
});

// A sleeper's rooms (UnitSpec.rooms): the walk runs down the corridor, between the bodyside and the rooms' wall, and
// crosses that wall only through a room's door, out of the berth to a place in the corridor and back in to another
test('Mark 5 sleeper: down the corridor, through the rooms\' doors, never through their wall', () => {
  const u = unitFor({ operator: 'Caledonian Sleeper', unit: 'Mark 5 sleeper', cars: 8, kind: 'intercity' } as Parameters<typeof unitFor>[0]);
  const wall = u.rooms!.corridor, k = 3, sm = carMiddle(u, k), seats = seatsOf(u, k);
  assert.ok(u.aisleV > -u.inW + 0.3 && u.aisleV < wall - 0.3, `the aisle in the corridor's middle: ${u.aisleV}`);
  const r0 = seats[0]!.u - 0.5, r1 = seats.at(-1)!.u + u.rooms!.length - 0.5;
  for (const s of standSpots(u, k)) assert.ok(Math.abs(s.v) <= u.inW - 0.3 && (s.u < r0 || s.u > r1 || s.v < wall - 0.2), `none in a wall or a room: ${JSON.stringify(s)}`);
  const along = standSpots(u, k).find(s => Math.abs(s.v - u.aisleV) < 1e-6)!;
  const walks = [carWalk(u, { seat: seats[2]! }, along)!, carWalk(u, along, { seat: seats[6]! })!, carWalk(u, { seat: seats[2]! }, { seat: seats[6]! })!];
  for (const keys of walks) for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1]!, b = keys[i]!;
    if ((a.v - wall) * (b.v - wall) >= 0) continue;
    const x = a.u + (b.u - a.u) * (wall - a.v) / (b.v - a.v) - sm;
    assert.ok(seats.some(s => { const [d0, d1] = roomDoor(u, s.u); return x > d0 + 0.1 && x < d1 - 0.1; }), `through a door, at ${x.toFixed(2)}`);
  }
});
