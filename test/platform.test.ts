// Which side the platform is (src/sim/platform.ts, and the journey's stops and walks that use it): for every call of
// every run the side is the side the platform's outline in the map is on, beside the train's own track where it stands,
// and the passenger's walk off the train at the end, and on at the start, stays on the platform. node:test, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Journey, railLeg, blankSnapshot, frameXZ } from '../src/sim/journey.ts';
import { Track, runIds, runOf } from '../src/sim/route.ts';
import { platformFit, outlineXZ, inside } from '../src/sim/platform.ts';
import { unitFor, trainLength } from '../src/sim/units.ts';
import { runsOf } from '../src/sim/services.ts';
import type { RouteDef } from '../src/sim/types.ts';

const route = JSON.parse(readFileSync(new URL('../src/data/routes/stockport-piccadilly.json', import.meta.url), 'utf8')) as RouteDef;
const leg = railLeg(route);
// m: how far off a mapped outline counts as on it (OpenStreetMap's platforms are drawn to about this)
const SLACK = 0.75;
const away = (x: number, z: number, P: { x: number; z: number }[]) => {
  let d = Infinity;
  for (let i = 0; i < P.length; i++) {
    const a = P[i]!, b = P[(i + 1) % P.length]!, ex = b.x - a.x, ez = b.z - a.z, L2 = ex * ex + ez * ez || 1;
    const t = Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.z) * ez) / L2));
    d = Math.min(d, Math.hypot(x - a.x - ex * t, z - a.z - ez * t));
  }
  return d;
};

test('platform: every call of every run has the side its outline is on, beside its own track', () => {
  let checked = 0;
  for (const id of runIds(leg)) {
    const r = runOf(leg, id), track = new Track(r.track, route.origin), length = trainLength(unitFor(r.service));
    for (const c of r.calls) {
      const pf = route.places[c.place]?.platforms?.find(p => p.id === c.platform);
      const P = pf ? outlineXZ(route, pf) : [];
      if (P.length < 3) continue;
      // the outline's nearest point to the track, alongside the train: the side it's on
      let best = Infinity, off = 0;
      for (let i = 0; i < P.length; i++) {
        const a = P[i]!, b = P[(i + 1) % P.length]!, n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z)));
        for (let k = 0; k <= n; k++) {
          const x = a.x + (b.x - a.x) * k / n, z = a.z + (b.z - a.z) * k / n, q = track.nearest(x, z);
          if (Math.abs(q.s - c.at) > length / 2) continue;
          if (Math.abs(q.offset) < best) { best = Math.abs(q.offset); off = q.offset; }
        }
      }
      assert.ok(best < 6, `${id} at ${c.place} ${c.platform}: its platform is ${best.toFixed(1)} m from the train`);
      const fit = platformFit(route, c.place, c.platform, track, c.at, length);
      assert.ok(fit.measured, `${id} at ${c.place} ${c.platform}: side measured from the outline`);
      assert.equal(fit.side, off >= 0 ? 'right' : 'left', `${id} at ${c.place} platform ${c.platform}`);
      checked++;
    }
  }
  assert.ok(checked > 10, `checked ${checked} calls`);
});

test('platform: the journey opens its doors on that side, and the passenger walks on and off on the platform', () => {
  for (const run of runsOf(leg).filter(r => !r.alt)) for (const alter of [false, true]) {
    const j = new Journey(route, 3, { run: run.id, alter });
    j.stops.forEach((st, i) => {
      const fit = platformFit(route, st.id, st.platform, j.track, st.at, j.length);
      assert.equal(st.side, fit.side, `${j.leg.id} ${st.name}`);
      const snap = j.at(st.doorsOpen + 3, blankSnapshot());
      if (i > 0 || snap.at === i) assert.equal(snap.doorSide, fit.side, `${j.leg.id} ${st.name}: the doors open on the platform side`);
    });
    const snap = blankSnapshot();
    for (let t = 0; t <= j.tArrived; t += 0.25) {
      j.at(t, snap); const p = snap.pax;
      if (p.where !== 'platform' || p.fade > 0.05) continue;
      const f = j.frames[p.frame]!, pf = route.places[f.place]?.platforms?.find(q => q.id === f.platform);
      const P = pf ? outlineXZ(route, pf) : [];
      if (P.length < 3) continue;
      const xz = frameXZ(f, p.u, p.v);
      assert.ok(inside(xz.x, xz.z, P) || away(xz.x, xz.z, P) < SLACK, `${j.leg.id}${alter ? ' (altered)' : ''}: at ${t}s the passenger is off platform ${f.platform} at ${f.place} (u ${p.u.toFixed(1)}, v ${p.v.toFixed(1)})`);
    }
  }
});
