// When a journey is set (src/sim/season.ts): the best time to visit the destination by rule (the most clear and fair
// days in comfortable warmth), a pack's own best time where it names one (the Alps in February, Nuremberg in December,
// Paris in May), a season chosen kept to its months, and the same date for everyone on the same journey and day.
// node:test, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Packs } from '../src/sim/packs.ts';
import { fields, foliage, journeyDate } from '../src/sim/season.ts';

const root = fileURLToPath(new URL('../src/data/packs/', import.meta.url));
const packs: Packs = {};
const walk = (d: string): void => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) { if (f !== 'spots') walk(p); } else packs[relative(root, p).replace(/\.json$/, '')] = JSON.parse(readFileSync(p, 'utf8')); } };
walk(root);
const TODAY = '2026-11-30';
const at = (lat: number, lon: number, height?: number) => ({ lat, lon, ...(height ? { height } : {}) });
const month = (d: string) => Number(d.slice(5, 7));

test('season: the best time by rule: warm, sunny months in the south, summer in Manchester', () => {
  const agde = journeyDate(packs, { from: 'beziers', to: 'agde', at: at(43.31, 3.47, 10), season: 'best', today: TODAY });
  assert.ok([5, 6, 7, 8, 9].includes(agde.month), JSON.stringify(agde));
  const man = journeyDate(packs, { from: 'stockport', to: 'piccadilly', at: at(53.48, -2.23, 40), season: 'best', today: TODAY });
  assert.ok([6, 7, 8].includes(man.month), JSON.stringify(man));
});

test('season: a pack names its own best time, and the most specific pack wins', () => {
  assert.equal(journeyDate(packs, { from: 'thusis', to: 'st-moritz', at: at(46.4985, 9.8456, 1775), season: 'best', today: TODAY }).month, 2);
  assert.equal(journeyDate(packs, { from: 'cadolzburg', to: 'nurnberg-hauptbahnhof', at: at(49.4459, 11.0826), season: 'best', today: TODAY }).month, 12);
  // Fürth, in Franconia but not Nuremberg's pack, takes the rule
  assert.notEqual(journeyDate(packs, { from: 'cadolzburg', to: 'furth-bayern-hauptbahnhof', at: at(49.4699, 10.9902), season: 'best', today: TODAY }).month, 12);
  assert.equal(journeyDate(packs, { from: 'london-st-pancras-international', to: 'paris-gare-du-nord', at: at(48.8804, 2.355), season: 'best', today: TODAY }).month, 5);
});

test('season: a season chosen keeps to its months, the pack\'s month if it falls in them', () => {
  for (const [s, ms] of [['winter', [12, 1, 2]], ['spring', [3, 4, 5]], ['summer', [6, 7, 8]], ['autumn', [9, 10, 11]]] as const) {
    const d = journeyDate(packs, { from: 'stockport', to: 'piccadilly', at: at(53.48, -2.23), season: s, today: TODAY });
    assert.ok((ms as readonly number[]).includes(d.month), `${s}: ${d.date}`);
  }
  assert.equal(journeyDate(packs, { from: 'thusis', to: 'st-moritz', at: at(46.4985, 9.8456, 1775), season: 'summer', today: TODAY }).month === 2, false);
});

test('season: the same date for the same journey and day, the next time the month comes round', () => {
  const o = { from: 'stockport', to: 'piccadilly', at: at(53.48, -2.23), season: 'winter' as const, today: TODAY };
  assert.deepEqual(journeyDate(packs, o), journeyDate(packs, o));
  const d = journeyDate(packs, o), y = Number(d.date.slice(0, 4));
  assert.equal(y, month(d.date) >= 11 ? 2026 : 2027, d.date);
  const day = Number(d.date.slice(8, 10)); assert.ok(day >= 1 && day <= 31);
});

test('season: the leaves by the date and the place, by rule (foliage)', () => {
  const sum = (f: ReturnType<typeof foliage>) => f.bare + f.fresh + f.green + f.bronze + f.rust;
  for (const d of ['2026-01-20', '2026-04-25', '2026-05-10', '2026-07-15', '2026-10-20', '2026-11-28', '2026-12-28']) assert.ok(Math.abs(sum(foliage(d, 53.4)) - 1) < 1e-9, d);
  // Manchester: bare in winter, fresh in May, full green in July, turning in October, half bare in late November
  assert.ok(foliage('2026-01-20', 53.4).bare > 0.85);
  assert.ok(foliage('2026-05-10', 53.4).fresh > 0.4);
  assert.ok(foliage('2026-07-15', 53.4).green > 0.95);
  const oct = foliage('2026-10-20', 53.4); assert.ok(oct.bronze + oct.rust > 0.1 && oct.green > 0.5, JSON.stringify(oct));
  const nov = foliage('2026-11-28', 53.4); assert.ok(nov.bare > 0.3 && nov.bare < 0.7 && nov.bronze > nov.green, JSON.stringify(nov));
  // the far north later into leaf, the hills later still, the south of the world half a year on, the tropics always green
  assert.ok(foliage('2026-05-01', 60).bare > foliage('2026-05-01', 53.4).bare);
  assert.ok(foliage('2026-05-01', 53.4, 400).bare > foliage('2026-05-01', 53.4).bare);
  assert.ok(foliage('2026-01-15', -37.8).green > 0.95 && foliage('2026-07-15', -37.8).bare > 0.85);
  assert.equal(foliage('2026-01-15', 5).green, 1);
});

test('season: the fields by the month, by rule (fields)', () => {
  for (const m of ['01', '04', '05', '07', '08', '09', '11']) { const f = fields(`2026-${m}-15`, 53.4); assert.ok(Math.abs(Object.values(f).reduce((a, b) => a + b, 0) - 1) < 1e-9, m); }
  assert.ok(fields('2026-05-15', 53.4).rape > 0 && fields('2026-11-15', 53.4).rape === 0, 'rape flowers in May');
  assert.ok(fields('2026-07-15', 53.4).corn > 0.1 && fields('2026-07-15', 53.4).hay > 0.1, 'corn and hay in July');
  assert.ok(fields('2026-09-15', 53.4).stubble > 0.2, 'stubble after the harvest');
  assert.ok(fields('2026-01-15', 53.4).plough > fields('2026-07-15', 53.4).plough, 'ploughland in winter');
  assert.deepEqual(fields('2026-01-15', -37.8), fields('2026-07-15', 53.4), 'the south half a year on');
});
