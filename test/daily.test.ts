// The Daily journey and its streak (src/sim/daily.ts): the pick is the same for a date on every run and is one the
// network can plan; local dates follow the time zone across midnight and month ends; the streak counts days in a row,
// forgives a single missed day at most once a week, stays alive until the day after next, and resets quietly; and a
// ride counts from three quarters of the way. node:test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dailyPick, dayOf, riddenEnough, streakOf } from '../src/sim/daily.ts';
import { destinations, starts } from '../src/sim/network.ts';
import { net } from './net.ts';

const iconic = (JSON.parse(readFileSync(new URL('../src/data/iconic.json', import.meta.url), 'utf8')) as { journeys: { from: string; to: string; name: string }[] }).journeys
  .filter(j => starts(net).includes(j.from) && destinations(net, j.from).includes(j.to));

test('daily: the same journey for a date, every time, and one the network can plan', () => {
  assert.ok(iconic.length >= 3);
  for (const d of ['2026-11-29', '2026-12-31', '2027-01-01', '2028-02-29']) {
    const a = dailyPick(iconic, d), b = dailyPick([...iconic], d);
    assert.ok(a && a === iconic[iconic.indexOf(b!)], d);
    assert.ok(destinations(net, a.from).includes(a.to), `${d}: ${a.name}`);
  }
  assert.equal(dailyPick([], '2026-11-29'), null);
  // it changes from day to day: a month of days uses more than one journey
  const month = new Set(Array.from({ length: 30 }, (_, i) => dailyPick(iconic, `2026-12-${String(i + 1).padStart(2, '0')}`)!.name));
  assert.ok(month.size >= Math.min(3, iconic.length), [...month].join(', '));
});

test('daily: the local date follows the time zone across midnight and month ends', () => {
  const t = Date.parse('2026-11-30T23:30:00Z');
  assert.equal(dayOf(t, 0), '2026-11-30');
  assert.equal(dayOf(t, -60), '2026-12-01', 'UTC+1: already December');
  assert.equal(dayOf(t, 300), '2026-11-30', 'UTC-5: still the evening before');
  assert.equal(dayOf(Date.parse('2027-01-01T03:00:00Z'), 480), '2026-12-31', 'UTC-8: still New Year\'s Eve');
  assert.equal(dayOf(Date.parse('2028-02-28T22:00:00Z'), -180), '2028-02-29', 'a leap day');
});

test('daily: the streak counts days in a row, across month and year ends', () => {
  assert.deepEqual(streakOf([], '2026-11-29'), { current: 0, longest: 0, today: false, forgiven: [] });
  assert.equal(streakOf(['2026-11-29'], '2026-11-29').current, 1);
  const s = streakOf(['2026-11-29', '2026-11-30', '2026-12-01', '2026-11-30'], '2026-12-01');
  assert.deepEqual([s.current, s.longest, s.today], [3, 3, true]);
  assert.equal(streakOf(['2026-12-30', '2026-12-31', '2027-01-01'], '2027-01-01').current, 3, 'over the new year');
  assert.equal(streakOf(['2028-02-28', '2028-02-29', '2028-03-01'], '2028-03-01').current, 3, 'over a leap day');
  // alive until the day ends: ridden yesterday, not yet today
  const y = streakOf(['2026-11-28', '2026-11-29'], '2026-11-30');
  assert.deepEqual([y.current, y.today], [2, false]);
});

test('daily: a single missed day is forgiven at most once a week, and a broken streak resets quietly', () => {
  // missed the 30th: forgiven, so the run goes on (the missed day doesn't count)
  const f = streakOf(['2026-11-28', '2026-11-29', '2026-12-01'], '2026-12-01');
  assert.deepEqual([f.current, f.forgiven], [3, ['2026-11-30']]);
  // a second miss within the week breaks it
  const two = streakOf(['2026-11-28', '2026-11-29', '2026-12-01', '2026-12-02', '2026-12-04'], '2026-12-04');
  assert.deepEqual([two.current, two.longest], [1, 4]);
  // a week later another can be forgiven
  const later = streakOf(['2026-11-01', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07', '2026-11-08', '2026-11-09', '2026-11-11'], '2026-11-11');
  assert.deepEqual([later.current, later.forgiven], [9, ['2026-11-02', '2026-11-10']]);
  // two days missed in a row: broken, the longest kept
  const gone = streakOf(['2026-11-20', '2026-11-21', '2026-11-22'], '2026-11-26');
  assert.deepEqual([gone.current, gone.longest], [0, 3]);
  // missed yesterday: still alive today (yesterday can be forgiven), not the day after
  assert.equal(streakOf(['2026-11-27', '2026-11-28'], '2026-11-30').current, 2);
  assert.equal(streakOf(['2026-11-27', '2026-11-28'], '2026-12-01').current, 0);
  // days in the future (a clock set wrong) don't count
  assert.equal(streakOf(['2026-11-29', '2027-05-01'], '2026-11-29').current, 1);
});

test('daily: a ride counts from three quarters of the way between sitting down and arriving', () => {
  assert.equal(riddenEnough(100, 100, 500), false);
  assert.equal(riddenEnough(399, 100, 500), false);
  assert.equal(riddenEnough(400, 100, 500), true);
  assert.equal(riddenEnough(600, 100, 500), true);
});
