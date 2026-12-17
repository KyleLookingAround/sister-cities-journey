// A train names itself on board as its operator, its brand or its line (the Jacobite, RE 10), never as its route's
// timetable code (tools/line/core.mjs, nameOnBoard): "this VT E service" is a ref read out, not a train. node:test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
// @ts-expect-error plain Node tool, no types
import { isRefName, isLineRef, nameOnBoard } from '../tools/line/core.mjs';

const net = JSON.parse(readFileSync(join(fileURLToPath(new URL('.', import.meta.url)), '../src/data/network/network.json'), 'utf8'));
const BOARD: [RegExp, string][] = [[/^Welcome aboard this (.+?) service to /, 'GB'], [/^Bienvenue à bord de ce train (.+?) à destination /, 'FR'], [/^Willkommen im (.+?) nach /, 'DE']];

test('announce: a timetable code is never read out as the train\'s name', () => {
  assert.equal(nameOnBoard('VT E', 'Avanti West Coast', 'GB'), 'Avanti West Coast');
  assert.equal(nameOnBoard('BMH–MAN', 'CrossCountry', 'GB'), 'CrossCountry');
  assert.equal(nameOnBoard('SN1', 'Southern', 'GB'), 'Southern');
  assert.equal(nameOnBoard('86966', 'TER Occitanie', 'FR'), 'TER Occitanie');
  assert.equal(nameOnBoard('Jacobite', 'West Coast Railways', 'GB'), 'Jacobite');
  assert.equal(nameOnBoard('Elizabeth', 'Elizabeth line', 'GB'), 'Elizabeth line');
  assert.equal(nameOnBoard('RE 10', 'DB Regio', 'DE'), 'RE 10');
  const bad: string[] = [];
  for (const p of net.patterns) for (const a of p.announcements ?? []) {
    if (!a.when?.board) continue;
    for (const [rx, cc] of BOARD) {
      const m = rx.exec(a.text); if (!m) continue;
      const name = m[1]!, op = p.service?.operator ?? '';
      if (!(name === op || isRefName(name) || (cc !== 'GB' && a.lang !== 'en-GB' && isLineRef(name)))) bad.push(`${p.id}: "${name}"`);
      break;
    }
  }
  assert.deepEqual(bad, []);
});
