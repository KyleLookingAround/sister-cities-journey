// The passenger's tram at the street's lights (src/sim/journey.ts, streetSignals): the same seed waits at the same
// lights for as long; no wait is longer than a stage, short of a signal cycle; the waits stay off the calls; and the
// timetable carries their average, so the tram doesn't arrive late by rule.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Journey } from '../src/sim/journey.ts';
import type { RailLegDef } from '../src/sim/types.ts';
import { routeOf } from './net.ts';

const route = routeOf('piccadilly', 'deansgate');
const leg = route.legs.find((l): l is RailLegDef => l.kind === 'rail' && l.mode === 'tram')!;

test('a tram leg carries the street\'s lights along its track', () => {
  assert.ok(leg.streetSignals && leg.streetSignals.length >= 3, JSON.stringify(leg.streetSignals));
});

test('the same seed waits at the same lights for as long, and other seeds differently', () => {
  const a = new Journey(route, 7), b = new Journey(route, 7);
  assert.deepEqual(a.signalWaits, b.signalWaits);
  const differ = [1, 2, 3, 4, 5, 6, 8, 9].some(seed => JSON.stringify(new Journey(route, seed).signalWaits) !== JSON.stringify(a.signalWaits));
  assert.ok(differ);
});

test('no wait at the lights is longer than a stage (40 s, short of any cycle), and none is at a stop', () => {
  let waits = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const j = new Journey(route, seed);
    for (const w of j.signalWaits) {
      waits++;
      assert.ok(w.to - w.from <= 41, `${seed}: ${w.to - w.from}`);
      assert.ok(!j.stops.some(st => Math.abs(st.at - w.s) < 30), `${seed}: ${w.s}`);
      // standing at the line while it waits
      const mid = j.train((w.from + w.to) / 2); assert.ok(Math.abs(mid.s - w.s) < 0.5 && mid.v === 0, JSON.stringify(mid));
    }
    // the calls are the timetable's, the lights not among them
    assert.equal(j.stops.length, leg.calls.length);
  }
  assert.ok(waits > 20, `${waits} waits in 40 rides`);
});

test('the timetable carries the waits: on average the tram arrives on time, not late by rule', () => {
  let late = 0, n = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const j = new Journey(route, seed), last = j.stops[j.stops.length - 1]!;
    if (Number.isNaN(last.ttArr)) continue;
    // late against the timetable, less the delay it set off with
    const first = j.stops[0]!; late += last.arr - last.ttArr - Math.max(0, first.dep - first.ttDep); n++;
  }
  assert.ok(n > 10); assert.ok(late / n < 45, `${(late / n).toFixed(1)} s late on average`);
});
