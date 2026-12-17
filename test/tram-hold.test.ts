// The other trams drawn on a tram line (src/render/traffic/tram-hold.ts): each stops at the street's lights on its stage, its
// run put back by the wait, keeps behind the tram ahead, and never stands in the passenger's tram's way.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TramHold, type TramRun, type TrackLight } from '../src/render/traffic/tram-hold.ts';
import { green, type Sig } from '../src/render/traffic/road-junctions.ts';
import type { Track } from '../src/sim/route.ts';

const track = {} as Track;
/** A run at 10 m/s from s = 0, setting off at `dep`, out until s = 3000. */
const run = (id: string, dep: number, own = false): TramRun => ({ id, track, length: 30, dep, own, s: c => Math.max(0, Math.min(3000, (c - dep) * 10)), on: c => c >= dep && c <= dep + 300 });
const sig: Sig = { period: 60, offset: 0, split: 0.5, ped: false, x: 0, z: 0 };
const lights = (l: TrackLight[]) => () => ({ version: 1, lights: l });

test('a tram stops at a red light on its stage, waits for green, and its run goes on that much later', () => {
  // stage 1 is red from 0 to 30 s of each minute: the tram reaches the line (s 100) at 10 s
  const h = new TramHold([run('a', 0)], lights([{ s: 100, sig, stage: 1 }]));
  assert.ok(!green(sig, 1, 10));
  assert.equal(h.at('a', 20), 100); assert.equal(h.last.atLights, 1);
  assert.ok(Math.abs(h.at('a', 30)! - 100) < 0.2);
  // green from 30 s: 20 s late after it
  assert.ok(Math.abs(h.at('a', 40)! - 200) < 1, String(h.at('a', 40)));
  // on green when it gets there, it doesn't stop
  const g = new TramHold([run('b', 25)], lights([{ s: 100, sig, stage: 1 }]));
  assert.equal(g.at('b', 36), 110); assert.equal(g.last.atLights, 0);
});

test('the tram behind keeps a length and 15 m back from the one held ahead, and they never overlap', () => {
  const h = new TramHold([run('a', 0), run('b', 4)], lights([{ s: 100, sig, stage: 1 }]));
  for (let c = 0; c <= 120; c += 0.5) {
    const a = h.at('a', c), b = h.at('b', c);
    if (a !== null && b !== null && b > 0) assert.ok(b <= a - 30 - 15 + 1e-6, `${c}: ${a} ${b}`);
    assert.ok(h.last.overlap <= 0, `${c}: ${h.last.overlap}`);
  }
  assert.equal(h.at('b', 20), 100 - 45); assert.equal(h.last.behind, 1);
});

test("the passenger's tram doesn't wait: the one ahead of it is kept ahead, on through the light", () => {
  const h = new TramHold([run('a', 0), run('me', 4, true)], lights([{ s: 100, sig, stage: 1 }]));
  for (let c = 4; c <= 120; c += 0.5) { const a = h.at('a', c)!, me = h.at('me', c)!; assert.equal(me, Math.max(0, Math.min(3000, (c - 4) * 10))); assert.ok(a >= me + 45 - 1e-6, `${c}: ${a} ${me}`); }
});

test('the same moment places them the same', () => {
  const mk = () => new TramHold([run('a', 0), run('b', 4), run('c', 30)], lights([{ s: 100, sig, stage: 1 }, { s: 900, sig, stage: 0 }]));
  const h1 = mk(), h2 = mk();
  for (let c = 0; c < 200; c += 7) h1.at('a', c);
  for (const c of [33, 77.5, 150]) for (const id of ['a', 'b', 'c']) assert.equal(h1.at(id, c), h2.at(id, c));
});
