// The walk and bus legs (src/sim/walk.ts, src/sim/bus.ts): a walk keeps to its path at walking pace, slower on stairs,
// and an out-of-sight one fades and takes its minutes; a bus pulls in to the stop, the passenger climbs to the top deck's
// front seat, it never goes over the speed limit, stands at each stop it calls at, rings the bell and arrives; the same
// seed gives the same ride. node:test, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Walk, WALK_PACE } from '../src/sim/walk.ts';
import { BusRide, blankBusSnap } from '../src/sim/bus.ts';
import { withConnections } from '../src/sim/connections.ts';
import { blankSnapshot } from '../src/sim/journey.ts';
import type { BusLegDef, RouteDef } from '../src/sim/types.ts';

const base = JSON.parse(readFileSync(new URL('../src/data/routes/stockport-piccadilly.json', import.meta.url), 'utf8')) as RouteDef;
const route = withConnections(base, JSON.parse(readFileSync(new URL('../src/data/routes/stockport-piccadilly.connections.json', import.meta.url), 'utf8')));
const bus192 = route.legs.find(l => l.id === 'bus-192') as BusLegDef;

test('walk: along the path at walking pace, slower up stairs', () => {
  const flat = new Walk([{ x: 0, z: 0, dy: 0 }, { x: 0, z: -100, dy: 0 }]);
  assert.ok(Math.abs(flat.duration - 100 / WALK_PACE) < 2);
  const stairs = new Walk([{ x: 0, z: 0, dy: 0 }, { x: 0, z: -10, dy: 5 }], { steps: [0] });
  assert.ok(stairs.duration > 10 / WALK_PACE * 1.5);
  const p = flat.at(flat.duration / 2, blankSnapshot().pax);
  assert.equal(p.where, 'world'); assert.ok(Math.abs(p.v + 50) < 3 && Math.abs(p.u) < 1e-6);
  assert.ok(Math.abs(p.yaw) < 1e-6, 'facing north along the path');
  assert.ok(p.walking);
  const end = flat.at(flat.duration + 5, blankSnapshot().pax);
  assert.ok(!end.walking && Math.abs(end.v + 100) < 1e-6);
});

test('walk: out of sight, it fades and takes its minutes', () => {
  const w = new Walk([{ x: 0, z: 0, dy: 0 }, { x: 50, z: 0, dy: 0 }], { hidden: true, minutes: 4, target: 'Station Road' });
  assert.equal(w.duration, 240);
  assert.ok(w.at(120, blankSnapshot().pax).fade > 0.99);
  assert.ok(w.at(0, blankSnapshot().pax).fade < 0.01 && w.at(240, blankSnapshot().pax).fade < 0.01);
});

for (const seed of [1, 2, 5]) test(`bus ${seed}: pulls in, top deck front seat, within the limits, calls, arrives`, () => {
  const r = new BusRide(route, bus192, seed, { arriveAt: 9 * 3600 + 15 * 60 });
  const r2 = new BusRide(route, bus192, seed, { arriveAt: 9 * 3600 + 15 * 60 });
  assert.deepEqual(r.stops.map(s => [s.arr, s.dep]), r2.stops.map(s => [s.arr, s.dep]));
  assert.ok(r.stops[0]!.arr > 0, 'the bus comes after the passenger');
  const snap = blankBusSnap();
  r.at(r.tSeated + 1, snap);
  assert.equal(snap.phase, 'seated'); assert.equal(snap.pax.where, 'train'); assert.ok(snap.pax.seated);
  assert.ok(snap.pax.h > r.spec.upper - r.spec.floor, 'upstairs');
  // never faster than the limit (with a hair), never backwards
  let prev = -Infinity, worst = 0;
  for (let t = r.tSeen; t < r.tArrived; t += 0.5) {
    const b = r.bus(t); assert.ok(b.s >= prev - 1e-6); prev = b.s;
    const s = b.s - r.offset; let mph = bus192.speeds[0]![1]; for (const [from, v] of bus192.speeds) if (from <= s) mph = v;
    worst = Math.max(worst, b.v - mph * 0.44704);
  }
  assert.ok(worst < 0.05, `over the limit by ${worst}`);
  for (const st of r.stops.filter(s => s.call && s.index < r.to)) assert.ok(st.dep - st.arr >= 5 && Math.abs(r.bus(st.arr + 2).s - st.at) < 0.05, `stands at ${st.name}`);
  const last = r.stops[r.to]!;
  assert.ok(r.bell < last.arr && r.bell > r.tSeated, 'the bell before the last stop');
  r.at(r.tArrived + 1, snap); assert.equal(snap.phase, 'arrived'); assert.equal(snap.pax.where, 'world');
  assert.ok(r.skip(0) !== null);
});
