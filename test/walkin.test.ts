// The walk in through the station at the start (src/sim/walkin.ts): by the station's walkable data where it has a way
// from an entrance (Stockport's subway, Piccadilly's concourse and bridge), from the platform's end where it hasn't
// (Neckarsulm); it ends on the platform before the train comes in, starts the clock that much earlier, is the same for
// the same seed, leaves the train's crowd as it was, and never happens on a leg reached from another.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Journey, blankSnapshot } from '../src/sim/journey.ts';
import { routeOf, stockport, heilbronn } from './net.ts';
import { toXZ } from '../src/sim/geo.ts';
import { polyDist } from '../src/sim/walkable.ts';

const route = stockport();

test('Stockport walks in from Station Road through the subway and up to the platform, before the train', () => {
  const j = new Journey(route, 3, { walkIn: true }), w = j.walkIn!;
  assert.equal(w.by, 'walkable');
  assert.match(w.from, /Station Road/);
  assert.ok(w.kinds.includes('subway') && w.kinds.includes('stairs'), w.kinds.join());
  assert.ok(w.walk && w.walk.length > 40 && w.walk.length < 250, String(w.walk?.length));
  // below platform level on the way (the subway), on foot in the world
  const lows = [0.2, 0.4, 0.6].map(f => j.at(j.tPlatform * f).pax);
  assert.ok(lows.every(p => p.where === 'world'));
  assert.ok(lows.some(p => p.h < 0), lows.map(p => p.h.toFixed(1)).join());
  // then on the platform, waiting, with time to spare before the train
  const s = j.at(j.tReady + 0.1);
  assert.equal(s.pax.where, 'platform'); assert.equal(s.phase, 'waiting');
  assert.ok(j.stops[0]!.arr - j.tReady > 30, `${j.tReady} ${j.stops[0]!.arr}`);
  assert.equal(j.skip(1)!.name, j.walkTarget);
  assert.equal(j.skip(j.tReady)!.name, 'Train arrives');
});

test('the walk in starts the clock earlier by about its length, the train and the crowd unchanged', () => {
  const a = new Journey(route, 3, {}), b = new Journey(route, 3, { walkIn: true });
  const shift = a.start - b.start;
  assert.ok(shift > b.tPlatform && shift < b.tPlatform + 90, `${shift} ${b.tPlatform}`);
  // the train comes in at the same clock time either way
  assert.ok(Math.abs((a.start + a.stops[0]!.arr) - (b.start + b.stops[0]!.arr)) < 0.2);
  assert.equal(a.passengers.trips.length, b.passengers.trips.length);
  assert.ok(b.passengers.passers.length >= 3 && a.passengers.passers.length === 0);
  // the same seed, the same walk
  const c = new Journey(route, 3, { walkIn: true }), sb = blankSnapshot(), sc = blankSnapshot();
  for (const t of [5, 30, 60]) { b.at(t, sb); c.at(t, sc); assert.deepEqual(sb.pax, sc.pax); }
});

test('Piccadilly walks in across the concourse and over the bridge, quickened to stay short', () => {
  const j = new Journey(routeOf('piccadilly', 'oxford-road'), 1, { walkIn: true }), w = j.walkIn!;
  assert.equal(w.by, 'walkable');
  assert.ok(w.kinds.includes('concourse') && w.kinds.includes('bridge'), w.kinds.join());
  assert.ok(j.tPlatform < 170, String(j.tPlatform));
  assert.ok(j.stops[0]!.arr > j.tReady);
});

test('Piccadilly\'s walk in keeps to its floors: round the inside of the concourse\'s curved front, never outside the glass', () => {
  // (the concourse is a crescent behind a curved glass front; crossed in a straight line from Store Street to the
  // travelator, the walk went outside the glass on a floor of its own)
  const r = routeOf('piccadilly', 'stockport'), j = new Journey(r, 1, { walkIn: true }), w = j.walkIn!, pl = r.places['piccadilly']!;
  const polys = pl.walkable!.areas.map(a => a.outline.map(ll => toXZ(ll[0], ll[1], r.origin)));
  const pts = w.walk!.points, off: string[] = [];
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1]!, b = pts[k]!, L = Math.hypot(b.x - a.x, b.z - a.z);
    for (let d = 0; d <= L; d += 1) {
      const p = { x: a.x + (b.x - a.x) * d / (L || 1), z: a.z + (b.z - a.z) * d / (L || 1) };
      const near = Math.min(...polys.map(P => polyDist(p, P)));
      if (near > 1.5) off.push(`${Math.round(p.x)},${Math.round(p.z)} ${near.toFixed(1)} m off`);
    }
  }
  assert.equal(off.length, 0, off.slice(0, 5).join('; '));
});

test('a station with no way through in its data starts at the platform\'s end and walks along it', () => {
  const j = new Journey(heilbronn(), 1, { walkIn: true }), w = j.walkIn!;
  assert.equal(w.by, 'platform-end'); assert.equal(w.walk, null);
  assert.equal(j.at(0).pax.where, 'platform');
  assert.ok(j.tReady > 2 && j.tReady < 60, String(j.tReady));
});

test('a platform alteration after the walk in: shown platform first, then on to the new one', () => {
  const j = new Journey(route, 3, { walkIn: true, alter: true });
  assert.ok(j.alteration && j.alteration.t > j.tPlatform && j.alteration.walked > j.tReady);
  assert.equal(j.at(j.tReady + 0.1).pax.frame, j.frames.length - 1);
  assert.equal(j.at(j.alteration.walked + 1).pax.frame, 0);
});

test('a leg reached from another never walks in', () => {
  const j = new Journey(route, 3, { walkIn: true, arriveAt: 9 * 3600 });
  assert.equal(j.walkIn, null); assert.equal(j.tPlatform, 0);
});
