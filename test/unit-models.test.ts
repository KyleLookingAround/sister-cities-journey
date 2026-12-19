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
  { operator: 'Great Western Railway', unit: 'Class 150 Sprinter', cars: 2, kind: 'regional', model: 'class-150' },
  { operator: 'Great Western Railway', unit: 'Class 150 Sprinter', cars: 4, kind: 'regional', model: 'class-150' },
  { operator: 'Northern', unit: 'Class 158', cars: 2, model: 'class-158' },
  { operator: 'East Midlands Railway', unit: 'Class 158', cars: 2, kind: 'regional', model: 'class-158' },
  { operator: 'Southern', unit: 'Class 377 Electrostar', cars: 8, kind: 'stopping', model: 'class-377' },
  { operator: 'ScotRail', unit: 'Class 156 Super Sprinter', cars: 2, kind: 'regional', model: 'class-156' },
  { operator: 'Northern', unit: 'Class 195', cars: 2, kind: 'regional', model: 'class-195' },
  { operator: 'Transport for Wales', unit: 'Class 197', cars: 2, kind: 'regional', model: 'class-195' },
  { operator: 'Northern', unit: 'Class 331', cars: 3, kind: 'regional', model: 'class-331' },
  { operator: 'Northern', unit: 'Class 331', cars: 4, kind: 'regional', model: 'class-331' },
  { operator: 'Great Western Railway', unit: 'Class 802 IET', cars: 5, kind: 'intercity', model: 'class-802' },
  { operator: 'TransPennine Express', unit: 'Class 802 Nova 1', cars: 5, model: 'class-802' },
  { operator: 'LNER', unit: 'Class 800 Azuma', cars: 9, model: 'class-802' },
  { operator: 'Lumo', unit: 'Class 803', cars: 5, model: 'class-802' },
  { operator: 'ScotRail', unit: 'Class 385', cars: 3, kind: 'regional', model: 'class-385' },
  { operator: 'ScotRail', unit: 'Class 385', cars: 7, kind: 'regional', model: 'class-385' },
  { operator: 'London Northwestern Railway', unit: 'Class 350 Desiro', cars: 4, kind: 'regional', model: 'class-350' },
  { operator: 'London Northwestern Railway', unit: 'Class 350 Desiro', cars: 8, kind: 'stopping', model: 'class-350' },
  { operator: 'West Midlands Railway', unit: 'Class 730 Aventra', cars: 3, kind: 'regional', model: 'class-730' },
  { operator: 'West Midlands Railway', unit: 'Class 730 Aventra', cars: 5, kind: 'regional', model: 'class-730' },
  { operator: 'CrossCountry', unit: 'Class 220 Voyager', cars: 4, kind: 'intercity', model: 'class-220' },
  { operator: 'CrossCountry', unit: 'Class 221 Super Voyager', cars: 5, kind: 'intercity', model: 'class-220' },
  { operator: 'TER Occitanie', unit: 'Régiolis (Coradia Polyvalent)', cars: 4, kind: 'regional', lang: 'fr-FR', model: 'regiolis' },
  { operator: 'TER Occitanie', unit: 'Régiolis (Coradia Polyvalent)', cars: 6, kind: 'regional', lang: 'fr-FR', model: 'regiolis' },
  { operator: 'RhB', unit: 'Stadler Capricorn', cars: 4, model: 'rhb-capricorn' },
  { operator: 'Eurostar', unit: 'Class 374 e320', cars: 16, kind: 'high-speed', model: 'eurostar-e320' },
  { operator: 'Eurostar', unit: 'Class 374 e320', cars: 8, kind: 'high-speed', model: 'eurostar-e320' },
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

test('an e320 carries its pantographs on the second and seventh car of each half', () => {
  assert.deepEqual(unitFor({ operator: 'Eurostar', unit: 'Class 374 e320', cars: 16, kind: 'high-speed' } as Parameters<typeof unitFor>[0]).pans, [1, 6, 9, 14]);
});

test('the other metre-gauge units stay procedural', () => {
  assert.equal(unitFor({ operator: 'RhB', unit: 'Stadler Allegra', cars: 3 } as Parameters<typeof unitFor>[0]).model, undefined);
});
