// The clocks (src/sim/zones.ts): each country's offset from UTC through the year by its rule, the base clock shown
// local, the words a train says crossing onto other clocks, and the Channel crossing's timetable kept in London's
// clock with Paris shown an hour on. node:test, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { utcOffset, shiftTo, shiftHm, summerTime, timeChangeWords } from '../src/sim/zones.ts';
import { routeOf } from './net.ts';
import { Journey } from '../src/sim/journey.ts';

test('zones: summer time from the last Sunday of March to the last Sunday of October, at 01:00 UTC', () => {
  assert.equal(summerTime('2026-03-28'), false); assert.equal(summerTime('2026-03-29', 0.5), false); assert.equal(summerTime('2026-03-29', 1.5), true);
  assert.equal(summerTime('2026-07-01'), true); assert.equal(summerTime('2026-10-25', 0.5), true); assert.equal(summerTime('2026-10-25', 2), false);
  assert.equal(summerTime('2026-11-28'), false);
});

test('zones: each country by its rule; unknown ones on Central European Time', () => {
  assert.equal(utcOffset('GB', '2026-11-28'), 0); assert.equal(utcOffset('GB', '2026-07-01'), 3600);
  assert.equal(utcOffset('FR', '2026-11-28'), 3600); assert.equal(utcOffset('DE', '2026-07-01'), 7200);
  assert.equal(utcOffset('CH', '2026-01-10'), 3600); assert.equal(utcOffset('FI', '2026-11-28'), 7200);
  assert.equal(utcOffset('TR', '2026-07-01'), 10800); assert.equal(utcOffset('XX', '2026-11-28'), 3600);
  assert.equal(shiftTo('GB', 'FR', '2026-11-28'), 3600); assert.equal(shiftTo('FR', 'GB', '2026-07-01'), -3600); assert.equal(shiftTo('DE', 'FR', '2026-11-28'), 0);
  assert.equal(shiftHm('10:42', 3600), '11:42'); assert.equal(shiftHm('23:30:15', 3600), '00:30'); assert.equal(shiftHm('00:10', -3600), '23:10'); assert.equal(shiftHm('09:05:30', 0), '09:05');
});

test("zones: crossing onto other clocks is said once, in the train's language; the same clocks say nothing", () => {
  const w = timeChangeWords('GB', 'FR', '2026-11-28', 12 * 3600 + 5 * 60, 'GB', 'en-GB');
  assert.ok(w && /13:05/.test(w.text) && /one hour ahead of the United Kingdom/.test(w.text), w?.text);
  const back = timeChangeWords('FR', 'GB', '2026-11-28', 12 * 3600, 'FR', 'en-GB');
  assert.ok(back && /11:00/.test(back.text) && /behind France/.test(back.text), back?.text);
  assert.equal(timeChangeWords('FR', 'BE', '2026-11-28', 0, 'FR', 'en-GB'), null);
  assert.ok(/13:05/.test(timeChangeWords('GB', 'FR', '2026-11-28', 12 * 3600 + 5 * 60, 'GB', 'fr-FR')!.text));
});

test("zones: London to Paris keeps London's clock, says the hour on once, and Paris trains run on Paris time", () => {
  const route = routeOf('london-st-pancras-international', 'paris-gare-du-nord');
  assert.equal(route.base, 'GB');
  const j = new Journey(route, 1);
  const last = j.stops[j.stops.length - 1]!;
  assert.equal(j.countryAt(j.stops[0]!.at), 'GB'); assert.equal(j.countryAt(last.at), 'FR');
  const said = j.announcements.filter(a => /local time/.test(a.text));
  assert.equal(said.length, 1, JSON.stringify(said));   // the train's English, and France's French
  assert.ok(j.announcements.some(a => a.lang === 'fr-FR' && /heure locale/.test(a.text)));
  const fr = j.announcements.find(a => /France/.test(a.text) && a.lang === 'fr-FR')!;
  assert.ok(said[0]!.t > fr.t && said[0]!.t < last.arr, 'after the welcome, before Paris');
  // the time said is the base clock then, an hour on
  const hm = said[0]!.text.match(/(\d\d):(\d\d)/)!, shown = Number(hm[1]) * 3600 + Number(hm[2]) * 60, base = j.start + said[0]!.t;
  assert.ok(Math.abs(shown - (base + 3600) % 86400) < 60, `${said[0]!.text} at base ${base}`);
  // the way back: from Paris on Paris's clock, its first trains leave Paris in its hours (local), London an hour back
  const back = routeOf('paris-gare-du-nord', 'london-st-pancras-international');
  assert.equal(back.base, 'FR');
  const jb = new Journey(back, 1), words = jb.announcements.filter(a => /local time|heure locale/.test(a.text));
  assert.equal(words.length, 2, JSON.stringify(words));   // the train's French, then Britain's English
  assert.ok(words[0]!.lang === 'fr-FR' && /behind France/.test(words[1]!.text), words[1]!.text);
});

test('zones: a time past midnight on a journey into the next day is shown on the 24-hour clock', () => {
  assert.equal(shiftHm('31:09', 0), '07:09');
  assert.equal(shiftHm('23:30', 3600), '00:30');
  assert.equal(shiftHm('09:15', 0), '09:15');
});
