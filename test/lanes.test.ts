// The paths the trains are drawn on (src/sim/traffic.ts lanes, and the runs' own tracks): every one is continuous,
// with no jump, kink or doubling back where it crosses over to another track; a train's cars, spaced along the path
// at their pitch, stand that far apart with their bogies on it; and no two trains (the other trains, the passenger's
// and the ones not chosen) are ever on top of each other, on the plain line or in Piccadilly's throat and platforms.
// node:test, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildLanes, drawTraffic, trafficAt, planObstacles, fouls, PLAN_STAND, type Lane } from '../src/sim/traffic.ts';
import { planDay } from '../src/sim/day.ts';
import { railLeg, secs } from '../src/sim/journey.ts';
import { Track, runIds, runOf } from '../src/sim/route.ts';
import { unitFor } from '../src/sim/units.ts';
import type { RouteDef } from '../src/sim/types.ts';

const route = JSON.parse(readFileSync(new URL('../src/data/routes/stockport-piccadilly.json', import.meta.url), 'utf8')) as RouteDef;
const lanes = buildLanes(route);
const leg = railLeg(route);
const MAX_TURN = 0.6;          // degrees per metre: tighter than any curve a train takes here (a 95 m radius)

/** The worst turn per metre along a polyline, its longest and shortest steps, and whether it ever doubles back. */
function shape(t: Track): { turn: number; long: number; short: number; back: boolean } {
  let turn = 0, long = 0, short = Infinity, back = false;
  for (let i = 1; i < t.xs.length; i++) {
    const ax = t.xs[i]! - t.xs[i - 1]!, az = t.zs[i]! - t.zs[i - 1]!, la = Math.hypot(ax, az);
    long = Math.max(long, la); short = Math.min(short, la);
    if (i + 1 >= t.xs.length) break;
    const bx = t.xs[i + 1]! - t.xs[i]!, bz = t.zs[i + 1]! - t.zs[i]!, lb = Math.hypot(bx, bz);
    const a = Math.acos(Math.max(-1, Math.min(1, (ax * bx + az * bz) / (la * lb || 1)))) * 180 / Math.PI;
    if (a > 90) back = true;
    turn = Math.max(turn, a / Math.max(1, (la + lb) / 2));
  }
  return { turn, long, short, back };
}

test('paths: every lane and every run\'s track is continuous: no jumps, kinks or doubling back', () => {
  for (const [id, lane] of lanes) {
    const sh = shape(lane.track);
    assert.ok(!sh.back, `lane ${id} doubles back`);
    assert.ok(sh.turn < MAX_TURN, `lane ${id} turns ${sh.turn.toFixed(2)} degrees a metre`);
    assert.ok(sh.long < 30 && sh.short > 10, `lane ${id}: steps of ${sh.short.toFixed(1)} to ${sh.long.toFixed(1)} m`);
    // its chainage runs on smoothly with the line's
    for (let s = lane.s0; s < lane.s1 - 20; s += 10) { const d = lane.chain(s + 10) - lane.chain(s); assert.ok(d > 7 && d < 14, `lane ${id} at ${s}: ${d.toFixed(1)} m for 10`); }
  }
  for (const id of runIds(leg)) {
    const sh = shape(new Track(runOf(leg, id).track, route.origin));
    assert.ok(!sh.back, `run ${id} doubles back`);
    assert.ok(sh.turn < MAX_TURN, `run ${id} turns ${sh.turn.toFixed(2)} degrees a metre`);
  }
});

test('paths: a train\'s cars stand their pitch apart along the path, each on its two bogies', () => {
  const unit = unitFor({ unit: 'Class 221', cars: 5, operator: '' }), half = unit.car / 2 - 3.0;
  const paths: [string, Track][] = [...[...lanes].map(([id, l]) => [id, l.track] as [string, Track]), ...runIds(leg).map(id => [id, new Track(runOf(leg, id).track, route.origin)] as [string, Track])];
  for (const [id, track] of paths) {
    for (let c = 200; c < track.length - 200; c += 37) {
      for (let k = 0; k < unit.cars; k++) {
        const m = c + (k - (unit.cars - 1) / 2) * unit.car, a = track.at(m + half), b = track.at(m - half);
        const bog = Math.hypot(a.x - b.x, a.z - b.z);
        assert.ok(Math.abs(bog - 2 * half) < 0.02 * 2 * half, `${id} at ${c}: car ${k}'s bogies ${bog.toFixed(2)} m apart, not ${(2 * half).toFixed(2)}`);
        if (k) {
          const p = track.at(m), q = track.at(m - unit.car), d = Math.hypot(p.x - q.x, p.z - q.z);
          assert.ok(d > unit.car * 0.985 && d <= unit.car + 1e-6, `${id} at ${c}: cars ${k - 1} and ${k} ${d.toFixed(2)} m apart, not ${unit.car}`);
        }
      }
    }
  }
});

for (const seed of [1, 2, 3, 4, 5, 6]) test(`paths ${seed}: no two trains are ever on top of each other`, () => {
  const { plans } = planDay(route, seed);
  const t0 = secs(route.start), trains = drawTraffic(route, seed, t0, t0 + 2400, lanes, planObstacles(plans));
  const tmp = { s: 0, v: 0, on: false }, pj = { s: 0, v: 0, a: 0 };
  type Who = { id: string; path: { track: Track; chain(s: number): number }; length: number; at(c: number): number | null; plan: boolean };
  const who: Who[] = [
    ...trains.map(tr => ({ id: tr.id, path: lanes.get(tr.lane) as Lane, length: tr.length, plan: false, at: (c: number) => { trafficAt(tr, c, tmp); return tmp.on ? tmp.s : null; } })),
    ...plans.flatMap(p => { const j = p.journey; if (!j) return []; return [{ id: 'plan:' + p.state.id, path: { track: j.track, chain: (s: number) => s }, length: j.length, plan: true,
      at: (c: number) => { const t = c - j.start; return t < j.tSeen || t > j.tArrived + PLAN_STAND ? null : j.train(t, pj).s; } }]; }),
  ];
  for (let c = t0 - 600; c < t0 + 4800; c += 2) {
    const now = who.map(w => w.at(c));
    for (let i = 0; i < who.length; i++) for (let k = i + 1; k < who.length; k++) {
      const a = now[i], b = now[k]; if (a == null || b == null) continue;
      const A = who[i]!, B = who[k]!;
      assert.ok(!fouls(A.path, a, A.length, B.path, b, B.length), `${A.id} (s ${a.toFixed(0)}) and ${B.id} (s ${b.toFixed(0)}) on top of each other at ${(c / 3600).toFixed(3)}h`);
    }
  }
});
