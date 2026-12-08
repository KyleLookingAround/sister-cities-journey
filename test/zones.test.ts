// The clocks (src/sim/zones.ts): each country's offset from UTC through the year by its rule, the base clock shown
// local, the words a train says crossing onto other clocks, and the Channel crossing's timetable kept in London's
// clock with Paris shown an hour on; a country on several clocks (the USA's states), and a train across them saying
// so. node:test, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { utcOffset, shiftTo, shiftHm, summerTime, timeChangeWords, clockKey, hoursWords } from '../src/sim/zones.ts';
import { routeOf } from './net.ts';
import { Journey } from '../src/sim/journey.ts';
import { Trip } from '../src/sim/legs.ts';
import ZONES from '../src/data/countries/zones.json';
import { rand } from '../src/sim/random.ts';
import { skeletonNet, routeOf as skeletonRoute, has } from './skeleton-net.ts';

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
  assert.ok(/13 h 05/.test(timeChangeWords('GB', 'FR', '2026-11-28', 12 * 3600 + 5 * 60, 'GB', 'fr-FR')!.text));
  assert.ok(/\b15 h,/.test(timeChangeWords('GB', 'FR', '2026-11-28', 14 * 3600, 'GB', 'fr-FR')!.text));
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

test('zones: a country on several clocks keeps each region on its own, and the summer rules by name', () => {
  const H = 3600, la = clockKey('US', 'us-california'), chicago = clockKey('US', 'us-illinois'), toronto = clockKey('CA', 'ca-ontario');
  // Los Angeles to Chicago is two hours on, all year; Toronto stays on Eastern
  assert.equal(shiftTo(la, chicago, '2026-11-28'), 2 * H); assert.equal(shiftTo(la, chicago, '2026-07-01'), 2 * H);
  assert.equal(toronto, 'America/Toronto'); assert.equal(utcOffset(toronto, '2026-11-28'), -5 * H); assert.equal(utcOffset(toronto, '2026-07-01'), -4 * H);
  assert.equal(clockKey('US', 'us-nowhere'), 'US', 'a region not listed keeps its country\'s clock'); assert.equal(clockKey('fr', 'fr-paris'), 'FR');
  // Sydney's summer is over the new year; Brisbane keeps one time
  assert.equal(utcOffset(clockKey('AU', 'au-new-south-wales'), '2027-01-15'), 11 * H); assert.equal(utcOffset(clockKey('AU', 'au-queensland'), '2027-01-15'), 10 * H);
  assert.equal(utcOffset(clockKey('AU', 'au-new-south-wales'), '2026-07-01'), 10 * H);
  // half hours, and no summer time inside countries that have it
  assert.equal(utcOffset('IN', '2026-07-01'), 5.5 * H); assert.equal(utcOffset(clockKey('CA', 'ca-newfoundland-and-labrador'), '2026-11-28'), -3.5 * H);
  assert.equal(utcOffset(clockKey('AU', 'au-south-australia'), '2027-01-15'), 10.5 * H); assert.equal(utcOffset(clockKey('AU', 'au-northern-territory'), '2027-01-15'), 9.5 * H);
  assert.equal(utcOffset(clockKey('US', 'us-arizona'), '2026-07-01'), -7 * H); assert.equal(utcOffset(clockKey('US', 'us-colorado'), '2026-07-01'), -6 * H);
  assert.equal(utcOffset(clockKey('CA', 'ca-saskatchewan'), '2026-07-01'), -6 * H); assert.equal(utcOffset('NZ', '2027-01-15'), 13 * H); assert.equal(utcOffset('JP', '2026-07-01'), 9 * H);
  // the changes at their hour: New York's at 02:00 local on 8 March and 1 November 2026; Sydney's on 4 October
  assert.equal(utcOffset('America/New_York', '2026-03-08', 6.5), -5 * H); assert.equal(utcOffset('America/New_York', '2026-03-08', 7.5), -4 * H);
  assert.equal(utcOffset('America/New_York', '2026-11-01', 5.5), -4 * H); assert.equal(utcOffset('America/New_York', '2026-11-01', 6.5), -5 * H);
  assert.equal(summerTime('2026-10-03', 15.5, 'au', 10), false); assert.equal(summerTime('2026-10-03', 16.5, 'au', 10), true);
  assert.equal(summerTime('2026-09-27', 12, 'nz', 12), true); assert.equal(summerTime('2026-09-25', 12, 'nz', 12), false);
});

test('zones: other clocks inside a country are said as at a border, half hours too', () => {
  const w = timeChangeWords('America/Chicago', 'America/Denver', '2026-11-28', 12 * 3600, 'America/Chicago', 'en-US');
  assert.ok(w && /11:00/.test(w.text) && /one hour behind Central time/.test(w.text), w?.text);
  const nl = timeChangeWords('America/Halifax', 'America/St_Johns', '2026-11-28', 12 * 3600, 'America/Halifax', 'en-CA');
  assert.ok(nl && /12:30/.test(nl.text) && /half an hour ahead of Atlantic time/.test(nl.text), nl?.text);
  assert.equal(hoursWords(1), 'one hour'); assert.equal(hoursWords(-2.5), 'two and a half hours'); assert.equal(hoursWords(0.5), 'half an hour');
  assert.equal(timeChangeWords('America/New_York', 'America/Toronto', '2026-11-28', 0, 'America/New_York', 'en-US'), null);
});

test('zones: the Southwest Chief says the clocks go back on its way west, in Chicago\'s base clock', { skip: !has('skeleton/places/US.json') && 'no USA in the skeleton' }, () => {
  const sk = skeletonNet({ countries: ['US'] }), route = skeletonRoute(sk, 'chicago-union-station', 'los-angeles-union-station');
  assert.equal(route.base, 'America/Chicago');
  const said = new Trip(route, undefined, 1, null).steps.flatMap(s => (s.kind === 'rail' ? s.journey.announcements : [])).filter(a => /local time/.test(a.text)).map(a => a.text);
  assert.ok(said.some(t => /behind Central time/.test(t)) && said.some(t => /behind Mountain time/.test(t)), said.join(' | '));
});

// Seeded sweeps (the sim's own rand, a fixed seed, so a failure repeats): every clock on any day and hour gives a
// whole number of half hours between UTC-12 and UTC+14, its standard time or an hour on; each summer rule changes the
// clocks exactly twice a year, at its instants, and a clock with none never does.
const keys = [...Object.keys(ZONES.countries), ...Object.keys(ZONES.iana)];
test('zones: any clock on any day and hour is a valid offset, standard or an hour on', () => {
  const g = { rngState: 20261208 }, H = 3600;
  for (let n = 0; n < 4000; n++) {
    const key = keys[Math.floor(rand(g) * keys.length)]!, y = 2026 + Math.floor(rand(g) * 4), day = Math.floor(rand(g) * 365), hour = rand(g) * 24;
    const date = new Date(Date.UTC(y, 0, 1 + day)).toISOString().slice(0, 10), off = utcOffset(key, date, hour);
    const z = (key.includes('/') ? (ZONES.iana as Record<string, { utc: number }>)[key] : (ZONES.countries as Record<string, { utc: number }>)[key])!;
    assert.ok(Number.isInteger(off / 1800) && off >= -12 * H && off <= 14 * H, `${key} ${date} ${hour}: ${off}`);
    assert.ok(off === Math.round(z.utc * H) || off === Math.round(z.utc * H) + H, `${key} ${date} ${hour}: ${off} against ${z.utc}`);
  }
});
test('zones: each summer rule changes the clocks twice a year at its instants, and none never', () => {
  const sample: Record<string, string> = { eu: 'FR', na: 'America/Chicago', au: 'Australia/Sydney', nz: 'Pacific/Auckland', none: 'Asia/Kolkata' };
  for (const [rule, key] of Object.entries(sample)) for (const y of [2026, 2027, 2028]) {
    const changes: string[] = []; let was = utcOffset(key, `${y}-01-01`, 0);
    for (let d = 0; d < 365; d++) for (let h = 0; h < 24; h += 0.5) {
      const date = new Date(Date.UTC(y, 0, 1 + d)).toISOString().slice(0, 10), off = utcOffset(key, date, h);
      if (off !== was) { changes.push(`${date} ${h}`); was = off; }
    }
    assert.equal(changes.length, rule === 'none' ? 0 : 2, `${rule} ${y}: ${changes.join(', ')}`);
  }
  // the instants: New York at 07:00 UTC on 8 March 2026 (02:00 EST) and 06:00 UTC on 1 November (02:00 EDT)
  assert.equal(utcOffset('America/New_York', '2026-03-08', 6.99), -5 * 3600); assert.equal(utcOffset('America/New_York', '2026-03-08', 7), -4 * 3600);
  assert.equal(utcOffset('America/New_York', '2026-11-01', 5.99), -4 * 3600); assert.equal(utcOffset('America/New_York', '2026-11-01', 6), -5 * 3600);
});
test('zones: two places on one clock never show a jump, whatever the day', () => {
  const g = { rngState: 7 }, regions = Object.entries(ZONES.countries.US.regions);
  for (let n = 0; n < 500; n++) {
    const [ra, za] = regions[Math.floor(rand(g) * regions.length)]!, [rb, zb] = regions[Math.floor(rand(g) * regions.length)]!;
    const date = new Date(Date.UTC(2026, 0, 1 + Math.floor(rand(g) * 365))).toISOString().slice(0, 10), shift = shiftTo(clockKey('US', ra), clockKey('US', rb), date);
    if (za === zb) assert.equal(shift, 0, `${ra} ${rb} ${date}`); else assert.ok(Math.abs(shift) <= 4 * 3600, `${ra} ${rb} ${date}: ${shift}`);
  }
});
