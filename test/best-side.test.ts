// A journey's best side (src/sim/journey.ts, bestSide) is worked out once for the trains of the day that run the same
// leg between the same two places on the same tracks, and remembered: every train's side must be the one working it out
// afresh gives, on the first slice both ways and on a journey of several legs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planDay } from '../src/sim/day.ts';
import { routeOf, stockport } from './net.ts';

const fresh = (j: unknown) => (j as { workOutBestSide(): string }).workOutBestSide();

test("every train's best side is the one worked out afresh", () => {
  const routes = [stockport(), routeOf('piccadilly', 'stockport'), routeOf('piccadilly', 'london-euston')];
  let n = 0;
  for (const route of routes) for (const seed of [1, 2, 7]) {
    for (const p of planDay(route, seed).plans) {
      const j = p.journey; if (!j) continue;
      assert.equal(j.seatSide, fresh(j), `${route.id} seed ${seed} ${p.state.id}`); n++;
    }
  }
  assert.ok(n >= 12, `${n} trains`);
});
