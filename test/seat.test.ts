// A train beside its platform (src/sim/seat.ts; round 43): an island mapped with two numbers is told by the side the
// train's track is on; and on a skeleton line the track is eased onto the line beside the nearest platform's edge, the
// stopping point at its middle, a terminus's track running on beside it, so München Hauptbahnhof has its platform, Gare
// de Lyon one number, and Roma Termini and Venezia Santa Lucia their trains alongside a platform.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plan, routeFor, sleepersFrom } from '../src/sim/network.ts';
import { platformRef, shapeOf } from '../src/sim/seat.ts';
import { platformFit, platformNamed } from '../src/sim/platform.ts';
import { dressStations } from '../src/sim/tier0.ts';
import { EDGE } from '../src/sim/units.ts';
import { Track } from '../src/sim/route.ts';
import { toLatLon } from '../src/sim/geo.ts';
import { partsOf, routeOf, skeletonNet } from './skeleton-net.ts';
import type { PlatformDef, RouteDef } from '../src/sim/types.ts';

// (metres as [lat, lon] round 0, 0 for the made-up platforms: 1e-5 degrees about a metre)
const m = (x: number, y: number): [number, number] => [y * 1e-5, x * 1e-5], xy = (q: [number, number]): [number, number] => [q[1] * 1e5, q[0] * 1e5];
const island = (id: string, y: number): PlatformDef => ({ id, outline: [m(-100, y - 3), m(100, y - 3), m(100, y + 3), m(-100, y + 3)] });

test('an island with two numbers is told by the side the train\'s track is on', () => {
  // islands A;C at y = 0 and C;D at y = -9, track C between them, track A beyond A;C, D beyond C;D
  const ac = island('A;C', 0), cd = island('C;D', -9), all = [ac, cd];
  const s = shapeOf(ac, xy)!, toward = (y: number) => Math.sign((0 - s.cx) * s.vx + (y - s.cy) * s.vy);
  assert.equal(platformRef(ac, toward(-4.5), all, xy), 'C', 'the track between the islands');
  assert.equal(platformRef(ac, toward(4.5), all, xy), 'A', 'the track on its far side');
  assert.equal(platformRef(cd, -toward(-4.5) || 1, all, xy).length, 1);
  assert.equal(platformRef({ id: '4', outline: ac.outline! }, 1, all, xy), '4');
});

/** How far the train's stopping point at a place is from its platform's edge, and whether it's within its length. */
function beside(route: RouteDef, place: string): { platform?: string; gap: number; within: boolean } {
  const leg = route.legs.find(l => l.kind === 'rail')!, c = leg.calls.find(x => x.place === place)!, pl = route.places[place]!;
  const R = 6371000, rad = Math.PI / 180, k = Math.cos(pl.lat * rad) * R * rad, at = (q: [number, number]): [number, number] => [(q[1] - pl.lon) * k, (q[0] - pl.lat) * R * rad];
  // the stopping point: the track's point at its chainage, in the route's frame
  const T = new Track(leg.track, route.origin), q = T.at(c.at), ll = toLatLon(q.x, q.z, route.origin), here = at([ll.lat, ll.lon]);
  // (of the platforms with its number, the one it stands beside: two islands share the track between them)
  const best = pl.platforms!.filter(x => x.id.split(';').includes(c.platform ?? '')).map(p => { const sh = shapeOf(p, at)!; return { sh, v: Math.abs((here[0] - sh.cx) * sh.vx + (here[1] - sh.cy) * sh.vy) - sh.half }; }).sort((a, b) => Math.abs(a.v - EDGE) - Math.abs(b.v - EDGE))[0];
  if (!best) return { gap: Infinity, within: false };
  const sh = best.sh, u = (here[0] - sh.cx) * sh.ux + (here[1] - sh.cy) * sh.uy, v = Math.abs((here[0] - sh.cx) * sh.vx + (here[1] - sh.cy) * sh.vy);
  return { platform: c.platform!, gap: v - sh.half, within: u >= sh.u0 && u <= sh.u1 };
}

test('München to Roma: a platform at each end, the train beside it', () => {
  const r = routeOf(skeletonNet({ countries: ['DE', 'AT', 'IT'] }), 'munchen-hauptbahnhof', 'roma-termini', 13);
  for (const place of ['munchen-hauptbahnhof', 'roma-termini']) {
    const b = beside(r, place);
    assert.ok(b.platform && !b.platform.includes(';'), `${place}: ${b.platform}`);
    assert.ok(b.within && Math.abs(b.gap - EDGE) < 2, `${place}: ${JSON.stringify(b)}`);
  }
});

test('Paris to Venezia: one number at Gare de Lyon, the train beside its platform at Venezia', () => {
  const sk = skeletonNet({ countries: ['FR', 'IT'] }), t = sleepersFrom(sk.net, 'gare-de-lyon', 'venezia-santa-lucia', 1)[0]!, ways = plan(sk.net, 'gare-de-lyon', 'venezia-santa-lucia', t, 1);
  const r = routeFor(sk.net, partsOf(sk, ways), ways, { from: 'gare-de-lyon', to: 'venezia-santa-lucia', clock: t });
  assert.equal(r.legs.find(l => l.kind === 'rail')!.tier, 0, 'skeleton lines joined are a skeleton leg');
  for (const place of ['gare-de-lyon', 'venezia-santa-lucia']) {
    const b = beside(r, place);
    assert.ok(b.platform && !b.platform.includes(';'), `${place}: ${b.platform}`);
    assert.ok(b.within && Math.abs(b.gap - EDGE) < 2, `${place}: ${JSON.stringify(b)}`);
  }
  // and at a call on the way, within the built lines' 4 m of its platform (Venezia Mestre's track ran 4.3 m off it, and a
  // track that near was left where the map had it: SEAT.beside)
  const mestre = beside(r, 'venezia-mestre');
  assert.ok(mestre.within && mestre.gap <= 4, `venezia-mestre: ${JSON.stringify(mestre)}`);
});

test('a call\'s number finds its platform whole or as one of an island\'s, the nearest of two that share it', () => {
  const pfs = [{ id: '18;19', d: 5 }, { id: 'A;C', d: 9 }, { id: 'C;D', d: 2 }, { id: '4', d: 0 }];
  assert.equal(platformNamed(pfs, '18')?.id, '18;19');
  assert.equal(platformNamed(pfs, '4')?.id, '4');
  assert.equal(platformNamed(pfs, 'C', p => p.d)?.id, 'C;D');
  assert.equal(platformNamed(pfs, '7'), undefined);
});

test('at Venezia Santa Lucia the platform the train stops at is drawn beside it, its line-mapped edge running on past the track\'s end', () => {
  const sk = skeletonNet({ countries: ['FR', 'IT'] }), t = sleepersFrom(sk.net, 'gare-de-lyon', 'venezia-santa-lucia', 1)[0]!, ways = plan(sk.net, 'gare-de-lyon', 'venezia-santa-lucia', t, 1);
  const r = dressStations(routeFor(sk.net, partsOf(sk, ways), ways, { from: 'gare-de-lyon', to: 'venezia-santa-lucia', clock: t, frames: true }));
  const leg = r.legs.find(l => l.kind === 'rail')!, c = leg.calls.at(-1)!, fit = platformFit(r, c.place, c.platform, new Track(leg.track, r.origin), c.at);
  assert.ok(fit.measured, `${c.platform}: beside the train, not guessed`);
  assert.ok(Math.abs(fit.depth - 3.6) < 0.5, `as deep as it's made (${fit.depth})`);
});

test('a track already beside its platform stays where the map has it: Cork Kent\'s still runs under its train shed', () => {
  const r = routeOf(skeletonNet({ countries: ['IE'] }), 'dublin-heuston', 'cork-kent', 0), leg = r.legs.find(l => l.kind === 'rail')!, pl = r.places['cork-kent']!;
  const R = 6371000, rad = Math.PI / 180, k = Math.cos(pl.lat * rad) * R * rad, at = (q: [number, number]): [number, number] => [(q[1] - pl.lon) * k, (q[0] - pl.lat) * R * rad];
  const shed = pl.structures!.find(s => s.kind === 'shed')!.outline.map(at);
  const inside = (x: number, y: number) => { let c = false; for (let i = 0, j = shed.length - 1; i < shed.length; j = i++) { const [xi, yi] = shed[i]!, [xj, yj] = shed[j]!; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
  const pts = leg.track.map(at).filter(([x, y]) => Math.hypot(x, y) < 600);
  let run = 0; for (let i = 1; i < pts.length; i++) if (inside(...pts[i]!) && inside(...pts[i - 1]!)) run += Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
  // (the shed is spanned along the running track inside it: src/render/line/stations.ts, trackRun, 40 m at least)
  assert.ok(run >= 70, `${Math.round(run)} m of track under the shed`);
});
