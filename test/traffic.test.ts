// The other trains (src/sim/traffic.ts) and the time of day (src/sim/timeofday.ts): the lanes lie on the real tracks
// beside the line, the same seed gives the same trains, every train keeps to the line speed and its stops, none runs
// on another's lane at the same place and time, the passenger's choices aren't doubled, and travelling later moves
// the whole timetable. node:test, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildLanes, drawTraffic, trafficAt, meetings, planObstacles, TRAFFIC } from '../src/sim/traffic.ts';
import { planDay } from '../src/sim/day.ts';
import { Journey, railLeg, secs } from '../src/sim/journey.ts';
import { Track, lineSpeed } from '../src/sim/route.ts';
import { routeAt, WHENS } from '../src/sim/timeofday.ts';
import type { RouteDef } from '../src/sim/types.ts';

const route = JSON.parse(readFileSync(new URL('../src/data/routes/stockport-piccadilly.json', import.meta.url), 'utf8')) as RouteDef;
const lanes = buildLanes(route);
const from = secs(route.start), to = from + 1500;

test('traffic: every lane is built, and lies beside the line, not on top of the default track (bar its own)', () => {
  for (const id of Object.keys(TRAFFIC.lanes)) assert.ok(lanes.get(id), `lane ${id}`);
  const base = new Track(railLeg(route).track, route.origin);
  for (const id of ['US', 'UF']) {
    const l = lanes.get(id)!;
    for (let s = 1500; s < 9000; s += 500) {
      const p = l.track.at(l.chain(s)), n = base.nearest(p.x, p.z);
      assert.ok(Math.abs(n.offset) > 2.5 && Math.abs(n.offset) < 20, `${id} at ${s}: ${n.offset.toFixed(1)} m across`);
    }
  }
});

test('traffic: the same seed gives the same trains, and seeds differ', () => {
  const a = drawTraffic(route, 5, from, to, lanes), b = drawTraffic(route, 5, from, to, lanes);
  assert.deepEqual(a.map(t => [t.id, t.t0, t.s.length]), b.map(t => [t.id, t.t0, t.s.length]));
  const differ = [1, 2, 3, 4, 6, 7].some(s => JSON.stringify(drawTraffic(route, s, from, to, lanes).map(t => [t.id, Math.round(t.t0)])) !== JSON.stringify(a.map(t => [t.id, Math.round(t.t0)])));
  assert.ok(differ);
  assert.ok(a.some(t => t.dir === 1) && a.some(t => t.dir === -1), 'trains both ways');
});

test('traffic: each train keeps under the line speed and stands at its stops', () => {
  const leg = railLeg(route);
  for (const tr of drawTraffic(route, 3, from, to, lanes)) {
    for (let i = 0; i < tr.s.length; i += 4) {
      const s = tr.s[i]!, v = tr.v[i]!;
      if (s < 0 || s > 10000) continue;
      // the limit at the middle, with a little slack for the ends of the train in a step
      assert.ok(v <= lineSpeed(leg, s) * 1.02 + 0.5 || v <= Math.max(lineSpeed(leg, s - tr.length / 2), lineSpeed(leg, s + tr.length / 2)) + 0.5, `${tr.id} at ${s.toFixed(0)}: ${v.toFixed(1)} m/s`);
    }
    const tmp = { s: 0, v: 0, on: false };
    for (const st of tr.stops) if (Number.isFinite(st.arr) && Number.isFinite(st.dep)) {
      trafficAt(tr, (st.arr + st.dep) / 2, tmp);
      assert.ok(Math.abs(tmp.s - st.s) < 0.5 && tmp.v === 0, `${tr.id} stands at ${st.place}`);
    }
  }
});

test('traffic: no two trains on one track at once within a train length of each other (outside Piccadilly\'s throat)', () => {
  const group = (lane: string) => TRAFFIC.lanes[lane]!.parts[0]!.src;
  for (const seed of [1, 2, 3]) {
    const day = planDay(route, seed), obs = planObstacles(day.plans), trs = drawTraffic(route, seed, from, to, lanes, obs), tmp = { s: 0, v: 0, on: false }, tmp2 = { s: 0, v: 0, on: false };
    for (let c = from; c < to; c += 5) for (let i = 0; i < trs.length; i++) for (let k = i + 1; k < trs.length; k++) {
      const a = trs[i]!, b = trs[k]!; if (group(a.lane) !== group(b.lane)) continue;
      trafficAt(a, c, tmp); trafficAt(b, c, tmp2);
      if (!tmp.on || !tmp2.on || tmp.s < 0 || tmp2.s < 0 || tmp.s > 9100 || tmp2.s > 9100) continue;
      assert.ok(Math.abs(tmp.s - tmp2.s) > (a.length + b.length) / 2, `seed ${seed}: ${a.id} and ${b.id} at ${tmp.s.toFixed(0)} and ${tmp2.s.toFixed(0)}`);
    }
    // nor into the trains the passenger could choose
    for (let c = from; c < to; c += 5) for (const o of obs) for (const a of trs) {
      if (TRAFFIC.lanes[a.lane]!.track !== o.track) continue;
      const os = o.at(c); trafficAt(a, c, tmp);
      if (os === null || !tmp.on || tmp.s < 0 || tmp.s > 9100 || os > 9100) continue;
      assert.ok(Math.abs(tmp.s - os) > a.length / 2 + 40, `seed ${seed}: ${a.id} runs into a chosen train at ${os.toFixed(0)}`);
    }
  }
});

test('traffic: the trains the passenger can choose are not doubled, and up trains pass the passenger', () => {
  const trs = drawTraffic(route, 1, from, to, lanes);
  assert.ok(!trs.some(t => t.pattern === 'avanti-down' && Math.abs(t.refTime - secs('09:15')) < 240));
  const j = new Journey(route, 1), tmp = { s: 0, v: 0, a: 0 };
  const met = meetings(lanes, trs, j.track, c => j.train(c - j.start, tmp), j.start + j.stops[0]!.dep, j.start + j.tArrived);
  assert.ok(met.length >= 1, 'meets another train');
});

test('time of day: moving the route moves every time by whole hours, and the trains follow', () => {
  const dusk = routeAt(route, 'dusk'), h = WHENS.find(w => w.id === 'dusk')!.hours;
  assert.equal(secs(dusk.start), secs(route.start) + h * 3600);
  assert.equal(secs(railLeg(dusk).calls[0]!.dep!), secs(railLeg(route).calls[0]!.dep!) + h * 3600);
  const j = new Journey(dusk, 2);
  assert.ok(Math.abs(j.start - new Journey(route, 2).start - h * 3600) < 1);
  const a = drawTraffic(route, 4, from, to, lanes), b = drawTraffic(dusk, 4, from + h * 3600, to + h * 3600, lanes);
  assert.ok(b.length > 0 && a.length > 0);
  assert.equal(routeAt(route, 'morning'), route);
});
