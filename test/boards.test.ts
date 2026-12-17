// Boards, clocks and announcements by country (src/sim/boards.ts, src/sim/announce.ts, src/data/countries/signs.json and
// announce.json): each country's board look, words, clock and way of writing times; a station's departures from the
// timetable; and the journey's own announcements in the station's language. node:test, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { boardKit, departuresAt, fmtTime, infoOf } from '../src/sim/boards.ts';
import { fill, sayTime, sayingsFor } from '../src/sim/announce.ts';
import { signStyle } from '../src/render/line/signs.ts';
import { planDay } from '../src/sim/day.ts';
import SIGNS from '../src/data/countries/signs.json';
import { routeOf, stockport } from './net.ts';

test('boards: each country its look, words, clock and times', () => {
  const kit = (place: string, lang: string) => boardKit(signStyle(place, lang).id);
  assert.equal(kit('woodsmoor', 'en-GB').id, 'dotmatrix');
  assert.equal(kit('somewhere', 'en-GB').id, 'lcd');
  assert.equal(kit('heilbronn-hbf', 'de-DE').words.title, 'Abfahrt');
  assert.equal(kit('heilbronn-hbf', 'de-DE').words.plat, 'Gleis');
  assert.equal(kit('beziers', 'fr-FR').words.plat, 'Voie');
  assert.equal(kit('beziers', 'fr-FR').time, 'HHhMM');
  assert.equal(kit('utrecht-centraal', 'nl-NL').words.plat, 'Spoor');
  assert.equal(kit('utrecht-centraal', 'nl-NL').look.head, 'board-ns-head');
  assert.equal(kit('wien-hbf', 'de-AT').id, 'obb');
  const swiss = kit('thusis', 'de-CH');
  assert.equal(swiss.clockId, 'sbb'); assert.ok(swiss.clock.second && swiss.clock.disc && swiss.clock.stop);
  assert.equal(fmtTime(9 * 3600 + 21 * 60), '09:21'); assert.equal(fmtTime(9 * 3600 + 21 * 60, 'HHhMM'), '09h21'); assert.equal(fmtTime(86400 + 60), '00:01');
  const de = kit('heilbronn-hbf', 'de-DE').words;
  assert.equal(infoOf(de, 0), ''); assert.equal(infoOf(de, 300), 'ca. +5'); assert.equal(infoOf(de, 0, true), 'fällt aus');
  assert.equal(infoOf(kit('x', 'en-GB').words, 180, false, '09:24'), 'Exp 09:24');
});

test('boards: every board and clock colour is a token', () => {
  const css = readFileSync(new URL('../src/ui/styles/tokens.css', import.meta.url), 'utf8');
  const F = SIGNS as unknown as { boards: Record<string, Record<string, string>>; clocks: Record<string, Record<string, unknown>> };
  for (const b of Object.values(F.boards)) for (const k of ['bg', 'panel', 'ink', 'time', 'dim', 'late', 'head', 'headInk']) if (b[k]) assert.ok(css.includes(`--map-${b[k]}:`), String(b[k]));
  for (const c of Object.values(F.clocks)) for (const k of ['face', 'ink', 'case', 'second']) if (typeof c[k] === 'string') assert.ok(css.includes(`--map-${c[k]}:`), String(c[k]));
});

test('boards: a station\'s departures from the timetable, in time order, each train once', () => {
  const deps = departuresAt(stockport(), 'stockport');
  assert.ok(deps.length >= 3);
  for (let i = 1; i < deps.length; i++) assert.ok(deps[i]!.dep >= deps[i - 1]!.dep);
  assert.equal(new Set(deps.map(d => d.id)).size, deps.length);
  assert.ok(deps.some(d => /Piccadilly|Euston|Bristol|Manchester/.test(d.dest)));
  assert.deepEqual(departuresAt(stockport(), 'piccadilly').filter(d => d.dest === ''), []);
});

test('announcements: in the station\'s language, times said its way', () => {
  assert.equal(sayTime('09:12', 'HH:MM'), '09:12'); assert.equal(sayTime('09:12', 'H Uhr MM'), '9 Uhr 12'); assert.equal(sayTime('09:12', 'H h MM'), '9 h 12');
  assert.equal(sayingsFor('de-LI').lang, 'de-DE'); assert.equal(sayingsFor('xx-YY').lang, 'en-GB');
  assert.match(fill(sayingsFor('de-DE').arrive, { platform: 'Gleis 2', op: 'RB 11', to: 'Fürth', time: '9 Uhr 12', calls: 'Zirndorf' }), /^Auf Gleis 2 fährt ein: RB 11 nach Fürth/);
  // a German line's platform announcement is German, a French one's French, a British one's English
  for (const [from, to, word] of [['cadolzburg', 'nurnberg-hauptbahnhof', /fährt ein/], ['beziers', 'agde', /va entrer en gare/], ['stockport', 'piccadilly', /The next train to arrive/]] as const) {
    const { plans } = planDay(routeOf(from, to), 1, {}), j = plans.find(p => p.journey)!.journey!;
    const plat = j.announcements.find(a => a.where === 'platform' && !/alteration|wechsel|changement/i.test(a.text));
    assert.ok(plat && word.test(plat.text), `${from}: ${plat?.text}`);
  }
});
