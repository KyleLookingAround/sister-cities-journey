// The first region abroad: the Heilbronn approach (src/data/routes/heilbronn-approach.json, from
// tools/de-heilbronn-route.mjs) is a route like any other: its own origin at Heilbronn Hauptbahnhof, the train calls in
// order and arrives, the landmarks fall on the side the map puts them, and the exit side announced is the platform's.
// node:test, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Journey, blankSnapshot } from '../src/sim/journey.ts';
import { planDay } from '../src/sim/day.ts';
import { Track, sideOf, lineSpeed } from '../src/sim/route.ts';
import { toXZ } from '../src/sim/geo.ts';
import type { RailLegDef, RouteDef } from '../src/sim/types.ts';

const route = JSON.parse(readFileSync(new URL('../src/data/routes/heilbronn-approach.json', import.meta.url), 'utf8')) as RouteDef;
const leg = route.legs.find(l => l.kind === 'rail') as RailLegDef;
const track = new Track(leg.track, route.origin);

test('heilbronn: the frame is the Hauptbahnhof\'s, and the train stops at its platform', () => {
  const o = toXZ(route.places['heilbronn-hbf']!.lat, route.places['heilbronn-hbf']!.lon, route.origin);
  assert.ok(Math.hypot(o.x, o.z) < 1, 'the origin is the Hauptbahnhof');
  const last = leg.calls[leg.calls.length - 1]!, p = track.at(last.at);
  assert.equal(last.place, 'heilbronn-hbf');
  assert.ok(Math.hypot(p.x, p.z) < 250, 'the stop is in the station');
  assert.ok(track.length - last.at > 200, 'the track runs on through the station');
  assert.equal(route.places['heilbronn-hbf']!.lang, 'de-DE');
});

test('heilbronn: landmarks fall where the map puts them, and the exit side is the platform\'s', () => {
  const side = (id: string) => { const f = leg.features.find(x => x.id === id)!; const p = toXZ(f.at!.lat, f.at!.lon, route.origin); return sideOf(track, p.x, p.z); };
  // running south down the Neckar's east bank: the power station on the canal lies to the west, on the right; over the
  // river, the Kilianskirche stands to the south-east, on the left
  assert.equal(side('heizkraftwerk'), 'right');
  assert.equal(side('kilianskirche'), 'left');
  const neckar = leg.features.find(f => f.kind === 'river' && f.name === 'Neckar');
  assert.ok(neckar && neckar.from > 5000, 'the Neckar is crossed just before the Hauptbahnhof');
  const last = leg.calls[leg.calls.length - 1]!, pf = route.places['heilbronn-hbf']!.platforms!.find(p => p.id === last.platform)!;
  const say = leg.announcements!.find(a => 'approach' in a.when)!;
  assert.match(say.text, new RegExp(`Ausstieg in Fahrtrichtung ${pf.side === 'right' ? 'rechts' : 'links'}`));
});

for (const seed of [1, 2, 3]) test(`heilbronn ${seed}: the RE 8 calls in order, keeps to the line speed and arrives`, () => {
  const j = new Journey(route, seed), ss = j.samples();
  for (let i = 1; i < ss.length; i++) assert.ok(ss[i]!.s >= ss[i - 1]!.s - 1e-9);
  let worst = 0; for (const x of ss) if (x.s >= 0) worst = Math.max(worst, x.v - lineSpeed(j.leg, x.s));
  assert.ok(worst < 0.05, `over the line speed by ${worst.toFixed(3)} m/s`);
  assert.equal(j.stops[j.stops.length - 1]!.id, 'heilbronn-hbf');
  const snap = j.at(j.tArrived + 5, blankSnapshot());
  assert.equal(snap.phase, 'arrived');
  assert.ok(planDay(route, seed).plans.some(p => p.journey), 'the morning has a train to take');
});
