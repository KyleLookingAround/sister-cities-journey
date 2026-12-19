// Coupled units (Walk the train, slice 2): a train longer than one unit of its family is coupled units of the family's
// lengths, the fewest, the longest first; each unit has a cab at both ends (car 0 the rear), its inner cabs losing their
// seats like the outer ones; one unit where the lengths don't make it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cabOf, formation, seatsOf, unitFor, unitOfCar } from '../src/sim/units.ts';

test('formation: the fewest units of the family, the longest first', () => {
  assert.deepEqual(formation(6, [2, 3]), [3, 3]);
  assert.deepEqual(formation(4, [2, 3]), [2, 2]);
  assert.deepEqual(formation(5, [2, 3]), [3, 2]);
  assert.deepEqual(formation(7, [3, 4]), [4, 3]);
  assert.deepEqual(formation(11, [9, 11]), [11]);
  assert.deepEqual(formation(7, [9, 11]), [7], 'one unit where the lengths don\'t make it');
  assert.deepEqual(formation(3, []), [3]);
});

test('formation: two coupled 195s, a cab at each end of each, their seats lost there', () => {
  const s = unitFor({ unit: 'Class 195', cars: 4, kind: 'stopping', operator: 'Northern' } as never);
  assert.deepEqual(s.units, [2, 2]);
  assert.deepEqual([0, 1, 2, 3].map(k => cabOf(s, k)), [-1, 1, -1, 1]);
  assert.deepEqual([0, 1, 2, 3].map(k => unitOfCar(s, k)), [0, 0, 1, 1]);
  assert.equal(seatsOf(s, 1).length, seatsOf(s, 3).length, 'the inner front cab loses the seats the outer one does');
  const one = unitFor({ unit: 'Class 390 Pendolino', cars: 11, kind: 'intercity', operator: 'Avanti West Coast' } as never);
  assert.equal(one.units, undefined, 'an 11-car Pendolino is one unit');
  assert.deepEqual([0, 5, 10].map(k => cabOf(one, k)), [-1, 0, 1]);
});
