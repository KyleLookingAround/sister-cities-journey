// The units built in Blender (tools/models/, docs/DATA.md): each unit whose spec names a model has its files, near and
// far, and the cars it draws with a pantograph are middle cars of the train.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { unitFor } from '../src/sim/units.ts';

const built = [
  { operator: 'Northern', unit: 'Class 323', cars: 3, kind: 'stopping', model: 'class-323' },
  { operator: 'Avanti West Coast', unit: 'Class 390 Pendolino', cars: 9, kind: 'intercity', model: 'class-390' },
  { operator: 'Avanti West Coast', unit: 'Class 390 Pendolino', cars: 11, kind: 'intercity', model: 'class-390' },
  { operator: 'RhB', unit: 'Stadler Capricorn', cars: 4, model: 'rhb-capricorn' },
];
for (const sv of built) test(`${sv.unit}, ${sv.cars} cars: drawn from ${sv.model}`, () => {
  const spec = unitFor(sv as Parameters<typeof unitFor>[0]);
  assert.equal(spec.model, sv.model);
  for (const f of [`${sv.model}.glb`, `${sv.model}-far.glb`]) assert.ok(existsSync(new URL(`../public/models/${f}`, import.meta.url)), f);
  for (const k of spec.pans ?? []) assert.ok(k > 0 && k < spec.cars - 1, `pantograph car ${k} of ${spec.cars} is a middle car`);
});

test('a Pendolino carries its pantographs on the third car from each end', () => {
  assert.deepEqual(unitFor({ operator: 'Avanti West Coast', unit: 'Class 390 Pendolino', cars: 9, kind: 'intercity' } as Parameters<typeof unitFor>[0]).pans, [2, 6]);
});

test('the other metre-gauge units stay procedural', () => {
  assert.equal(unitFor({ operator: 'RhB', unit: 'Stadler Allegra', cars: 3 } as Parameters<typeof unitFor>[0]).model, undefined);
});
