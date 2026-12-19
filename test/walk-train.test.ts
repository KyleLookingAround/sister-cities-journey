// Walk the train, slice 1 (docs/decisions/ADR-2026-12-18-walk-the-train.md): on the way, the passenger gets up from an
// aisle seat on the left and walks to a free window seat on the right of their car; the timeline is the same for the
// same moves; they can't move before they're seated, while walking, into a seat someone holds, or too late to be done
// before the end; going back and moving earlier replaces the later moves; and the moves, saved, make the same ride.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Journey, blankSnapshot } from '../src/sim/journey.ts';
import { stockport } from './net.ts';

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
  assert.ok(j.moveTo(t, { spot: j.spots.findIndex(s => Math.abs(s.v - j.unit.aisleV) < 1e-6) }), 'to stand in the aisle, earlier');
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
