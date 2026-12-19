// Walk the train, slice 1 (docs/decisions/ADR-2026-12-18-walk-the-train.md): on the way, the passenger gets up from an
// aisle seat on the left and walks to a free window seat on the right of their car; the timeline is the same for the
// same moves; they can't move before they're seated, while walking, into a seat someone holds, or too late to be done
// before the end; going back and moving earlier replaces the later moves; and the moves, saved, make the same ride.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Journey, blankSnapshot } from '../src/sim/journey.ts';
import { stockport } from './net.ts';
import { planGuard, guardAt, type GuardPose } from '../src/sim/guard.ts';
import { carMiddle, seatsOf } from '../src/sim/units.ts';
import { carWalk } from '../src/sim/inside.ts';

const route = stockport();
const fresh = () => new Journey(route, 1, { seat: { side: 'left', aisle: true, facing: 'forward', table: false } });
const rightWindow = (j: Journey, t: number) => j.freeAt(t).find(i => j.seats[i]!.v > j.unit.aisleV && j.seats[i]!.byWindow)!;

test('walk the train: from an aisle seat on the left to a free window on the right', () => {
  const j = fresh(), seat0 = j.seat, t = j.tSeated + 30;
  assert.ok(j.seats[seat0]!.aisle && j.seats[seat0]!.v < j.unit.aisleV, 'an aisle seat on the left to start');
  const to = rightWindow(j, t);
  assert.ok(to !== undefined, 'a free window seat on the right');
  assert.ok(j.moveTo(t, { seat: to }));
  const before = j.at(t - 1), mid = j.at(t + 3), after = j.at(t + 60);
  assert.ok(before.pax.seated, 'seated before');
  assert.equal(j.seatAt(t - 1), seat0, 'their first seat before the move');
  assert.ok(mid.pax.walking && !mid.pax.seated, 'up and walking');
  assert.equal(j.seatAt(t + 60), to, 'the new seat after it');
  assert.equal(j.seat, seat0, 'and `seat` stays the one they boarded to: no present hidden in the journey');
  assert.ok(after.pax.seated && after.pax.v > j.unit.aisleV && after.pax.where === 'train', 'sat on the right');
  const end = j.at(j.tArrived + 1);
  assert.equal(end.phase, 'arrived'); assert.equal(end.pax.where, 'platform', 'and off at the end from the new seat');
});

test('walk the train: the same moves give the same ride', () => {
  const a = fresh(), b = fresh(), t = a.tSeated + 30, to = rightWindow(a, t);
  a.moveTo(t, { seat: to }); b.moveTo(t, { seat: to });
  for (let s = 0; s < a.tArrived; s += 7) assert.deepEqual(a.at(s, blankSnapshot()).pax, b.at(s, blankSnapshot()).pax);
});

test('walk the train: not before seated, not while walking, not into a held seat, not too late', () => {
  const j = fresh(), t = j.tSeated + 30, to = rightWindow(j, t);
  assert.equal(j.moveTo(j.tSeated - 5, { seat: to }), false, 'still boarding');
  assert.equal(j.moveTo(j.tStand - 3, { seat: to }), false, 'too near the end');
  const free = new Set(j.freeAt(t)), held = j.seats.findIndex((_, i) => !free.has(i) && i !== j.seat);
  if (held >= 0) assert.equal(j.moveTo(t, { seat: held }), false, 'someone holds it');
  assert.ok(j.moveTo(t, { seat: to }));
  assert.equal(j.moveTo(t + 2, { spot: 0 }), false, 'already walking');
});

test('walk the train: going back and moving earlier replaces the later moves; the moves saved make the same ride', () => {
  const j = fresh(), t = j.tSeated + 30, to = rightWindow(j, t);
  j.moveTo(t + 60, { seat: to });
  assert.ok(j.moveTo(t, { spot: j.spotsIn(j.car).findIndex(s => Math.abs(s.v - j.unit.aisleV) < 1e-6) }), 'to stand in the aisle, earlier');
  assert.equal(j.moved.length, 1, 'the later move is gone');
  assert.ok(!j.at(t + 90).pax.seated, 'standing');
  const k = fresh();
  for (const m of j.moved) assert.ok(k.moveTo(m.t, 'seat' in m ? { seat: m.seat } : { spot: m.spot }));
  for (let s = 0; s < j.tArrived; s += 11) assert.deepEqual(k.at(s, blankSnapshot()).pax, j.at(s, blankSnapshot()).pax);
});

test('walk the train: once they have left it, the seat they boarded to is free to go back to', () => {
  const j = fresh(), seat0 = j.seat, t = j.tSeated + 30, to = rightWindow(j, t);
  assert.ok(!j.freeAt(t).includes(seat0), 'not while they sit in it');
  assert.ok(j.moveTo(t, { seat: to }));
  const back = t + 40;
  assert.ok(j.freeAt(back).includes(seat0), 'free once they have left');
  assert.ok(j.moveTo(back, { seat: seat0 }));
  assert.equal(j.seatAt(back + 30), seat0);
});

test('walk the train: the guard comes to where they sit now, turns for where they go, and moves on if they get up', () => {
  let checked = 0, turned = 0, left = 0;
  for (let seed = 1; seed <= 30 && checked < 3; seed++) {
    const mk = () => new Journey(route, seed, { run: 'avanti-euston', seat: { side: 'left', aisle: true, facing: 'forward', table: false } });
    const j = mk(), p0 = planGuard(j);
    if (!p0 || p0.tEnter - j.tSeated < 15) continue;
    // moved before the guard comes in: they come to the new seat
    const t = j.tSeated + 5, to = j.freeAt(t).filter(i => Math.abs(j.seats[i]!.u - j.seats[j.seat]!.u) > 4)[0];
    if (to === undefined || !j.moveTo(t, { seat: to })) continue;
    const p = planGuard(j)!, s = j.seats[to]!;
    assert.ok(p, `${seed}: still comes`);
    assert.ok(Math.abs(p.uRow - s.u) < 1, `${seed}: to the new seat (row ${p.uRow.toFixed(2)}, seat ${s.u.toFixed(2)})`);
    assert.ok(Math.abs(p.uRow - p0.uRow) > 2, `${seed}: not the seat they boarded to`);
    // set off while the guard is on the way: they turn for the new place, from where they are then
    const k = mk(), mid = (p0.tEnter + p0.tReach) / 2, to2 = k.freeAt(mid).filter(i => Math.abs(k.seats[i]!.u - p0.uRow) > 3)[0];
    if (to2 !== undefined && p0.tReach - p0.tEnter > 4 && k.moveTo(mid, { seat: to2 })) {
      const q = planGuard(k)!, pose = { visible: false, u: 0, v: 0, yaw: 0, walking: false, phase: 'away' as const } as GuardPose;
      assert.ok(Math.abs(q.uRow - k.seats[to2]!.u) < 1, `${seed}: turned for the seat they went to`);
      assert.ok(Math.abs(guardAt(q, mid, null, pose).u - guardAt(p0, mid, null, pose).u) < 1e-6, `${seed}: from where they were`);
      turned++;
    }
    // up while asked: the guard moves on then
    const a = mk(), up = p0.tReach + 5;
    if (a.moveTo(up, { spot: a.spotsIn(a.car)[0]!.id })) { assert.equal(planGuard(a)!.askFor, 5, `${seed}: moves on when they get up`); left++; }
    checked++;
  }
  assert.ok(checked >= 1 && turned >= 1 && left >= 1, `journeys to look at (${checked}, turned ${turned}, left ${left})`);
});

test('walk the train, slice 2: through the gangways to another car of the unit, and the save keeps the car', () => {
  const j = new Journey(route, 1, { run: 'avanti-euston' }), t = j.tSeated + 20, back = 0;
  assert.ok(j.unit.cars >= 9 && !j.unit.units, 'a Pendolino, one unit');
  const to = j.freeAt(t, back)[0]!;
  assert.ok(j.moveTo(t, { car: back, seat: to }), 'to a seat in the rear car');
  assert.equal(j.carAt(t + 1), back, 'in the rear car from setting off');
  const far = j.at(t + 400).pax;
  assert.ok(far.seated, 'sat down at the end of it');
  assert.ok(Math.abs(far.u - (j.seatsIn(back)[to]!.u + carMiddle(j.unit, back))) < 0.2, 'in that seat');
  assert.deepEqual(j.moved, [{ t, car: back, seat: to }]);
  const k = new Journey(route, 1, { run: 'avanti-euston' });
  for (const m of j.moved) k.moveTo(m.t, m);
  assert.deepEqual(k.at(t + 400).pax, j.at(t + 400).pax, 'the save makes the same ride');
  const end = j.at(j.tArrived + 1);
  assert.equal(end.pax.where, 'platform', 'and off at the end by a door of that car');
});

test('walk the train, slice 2: no way through from one unit to the other', () => {
  const j = new Journey(route, 1, { run: 'avanti-euston' }), u = { ...j.unit, units: [5, j.unit.cars - 5] };
  // (the same journey on a train of two units: the walk is the inside's, src/sim/inside.ts)
  const a = seatsOf(u, 4)[0]!, b = seatsOf(u, 5)[0]!;
  assert.equal(carWalk(u, { seat: a }, { seat: b }), null);
  assert.ok(carWalk(u, { seat: seatsOf(u, 3)[0]! }, { seat: a }));
});

test('walk the train: at the rear cab door, the guard comes from the car\'s other end, behind them', () => {
  let looked = 0;
  for (let seed = 1; seed <= 30 && looked < 2; seed++) {
    const j = new Journey(route, seed, { run: 'avanti-euston' }), p0 = planGuard(j);
    if (!p0) continue;
    const rear = j.spotsIn(0).find(s => s.end === -1)!;
    if (!j.moveTo(j.tSeated + 2, { car: 0, spot: rear.id })) continue;
    const p = planGuard(j);
    if (!p || p.car !== 0) continue;
    assert.equal(p.dir, -1, `${seed}: walking towards the rear`);
    assert.ok(p.keys[0]!.u > 0, `${seed}: in from the front end of the car (u ${p.keys[0]!.u.toFixed(1)})`);
    looked++;
  }
  assert.ok(looked >= 1, 'a journey to look at');
});
