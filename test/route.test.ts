// The track (src/sim/route.ts): chainage, nearest point and the side a point is on. node:test, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Track, sideOf } from '../src/sim/route.ts';
import { toLatLon } from '../src/sim/geo.ts';

const o = { lat: 53.4, lon: -2.16 };
const ll = (x: number, z: number): [number, number] => { const p = toLatLon(x, z, o); return [p.lat, p.lon]; };

test('route: a straight track northwards measures its length, and east is on the right', () => {
  const t = new Track([ll(0, 0), ll(0, -500), ll(0, -1000)], o);
  assert.ok(Math.abs(t.length - 1000) < 0.01);
  const p = t.at(250); assert.ok(Math.abs(p.z + 250) < 0.01 && Math.abs(p.dz + 1) < 1e-9);
  assert.equal(sideOf(t, 30, -400), 'right');
  assert.equal(sideOf(t, -30, -400), 'left');
  assert.ok(Math.abs(t.nearest(30, -400).s - 400) < 0.01);
});

test('route: the nearest point within a reach agrees with the full look, and beyond it there is none', () => {
  // (a long winding track, so the grid is used: 2000 points over about 60 km)
  const pts: [number, number][] = []; for (let i = 0; i < 2000; i++) pts.push(ll(Math.sin(i / 40) * 3000, -i * 30));
  const t = new Track(pts, o);
  let seed = 7; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 400; k++) {
    const x = (r() - 0.5) * 12000, z = -r() * 60000, reach = [80, 150, 900][k % 3]!;
    const full = t.nearest(x, z), near = t.nearest(x, z, reach);
    if (Math.abs(full.offset) <= reach) { assert.equal(near.s, full.s); assert.equal(near.offset, full.offset); }
    else assert.equal(near.offset, Infinity);
  }
});

// ---- the Stockport to Piccadilly route (the network's, test/net.ts; its corridor from tools/osm-to-route.mjs) ----
import { stockport } from './net.ts';
import { runIds, runOf, lineSpeed } from '../src/sim/route.ts';
import { toXZ } from '../src/sim/geo.ts';
import type { RailLegDef, RouteDef } from '../src/sim/types.ts';

const R: RouteDef = stockport();
const leg = R.legs.find(l => l.kind === 'rail') as RailLegDef;
const trackOf = (l: RailLegDef) => new Track(l.track, R.origin);
const sideAt = (l: RailLegDef, lat: number, lon: number) => { const p = toXZ(lat, lon, R.origin); return sideOf(trackOf(l), p.x, p.z); };
const feature = (id: string) => { const f = leg.features.find(x => x.id === id); assert.ok(f, `feature ${id}`); return f!; };

test('route: every train calls in increasing chainage within its track, from Stockport to Piccadilly', () => {
  const ids = runIds(leg);
  assert.ok(ids.length >= 3, 'the stopper and two expresses');
  for (const id of ids) {
    const l = runOf(leg, id), t = trackOf(l);
    assert.equal(l.calls[0]!.place, 'stockport'); assert.equal(l.calls[l.calls.length - 1]!.place, 'piccadilly');
    for (let i = 1; i < l.calls.length; i++) assert.ok(l.calls[i]!.at > l.calls[i - 1]!.at, `${id}: ${l.calls[i]!.place} after ${l.calls[i - 1]!.place}`);
    for (const c of l.calls) assert.ok(c.at > 0 && c.at < t.length, `${id}: ${c.place} on the track`);
    for (const p of l.passes) assert.ok(p.at > l.calls[0]!.at && p.at < l.calls[l.calls.length - 1]!.at, `${id}: passes ${p.place} between its ends`);
    // the approach is seen: Stockport's platform starts a few hundred metres in
    assert.ok(l.calls[0]!.at > 300, `${id}: starts south of Stockport`);
    // its track's points are about 20 m apart
    for (let i = 1; i < l.track.length; i++) { const a = toXZ(...l.track[i - 1]!, R.origin), b = toXZ(...l.track[i]!, R.origin); assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 21, `${id}: point ${i}`); }
  }
});

test('route: the stopper calls at Heaton Chapel and Levenshulme and passes Ardwick; the expresses pass them all', () => {
  const stop = runOf(leg, 'northern-stopper');
  assert.deepEqual(stop.calls.map(c => c.place), ['stockport', 'heaton-chapel', 'levenshulme', 'piccadilly']);
  assert.deepEqual(stop.passes.map(p => p.place), ['ardwick']);
  assert.equal(stop.calls[0]!.platform, '4'); assert.equal(stop.calls[3]!.platform, '5');
  for (const id of ['avanti-euston', 'crosscountry-bristol']) {
    const l = runOf(leg, id);
    assert.equal(l.calls.length, 2); assert.equal(l.calls[0]!.platform, '3');
    assert.deepEqual(l.passes.map(p => p.place), ['heaton-chapel', 'levenshulme', 'ardwick']);
  }
  // each train has its platform alteration at Stockport, to the other face of the island
  for (const s of leg.services!.filter(s => s.alt)) {
    const l = runOf(leg, s.id); assert.equal(l.calls[0]!.platform, s.alt!.platform);
  }
});

test('route: the features lie on the track, in order, and the viaduct is where OSM has it', () => {
  const L = trackOf(leg).length;
  for (const f of leg.features) { assert.ok(f.from >= 0 && f.to <= L + 1 && f.from <= f.to, `${f.id} ${f.from}-${f.to}`); }
  for (let i = 1; i < leg.features.length; i++) assert.ok(leg.features[i]!.from >= leg.features[i - 1]!.from);
  const v = feature('stockport-viaduct');
  assert.equal(v.kind, 'viaduct'); assert.equal(v.detail?.arches, 27);
  // about 550 m long (Wikipedia: 1,786 ft), just north of the platforms, and it crosses the Mersey and the M60
  assert.ok(v.to - v.from > 450 && v.to - v.from < 650, `${v.to - v.from} m`);
  for (const id of ['river-mersey', 'm60']) { const f = feature(id); assert.ok(f.from > v.from && f.to < v.to, `${id} under the viaduct`); }
  const sp = runOf(leg, 'northern-stopper').calls[0]!.at; assert.ok(v.from > sp && v.from < sp + 400);
  // every run sees each feature at a place on its own track
  for (const id of runIds(leg)) { const l = runOf(leg, id), Lr = trackOf(l).length; for (const f of l.features) assert.ok(f.from >= -1 && f.to <= Lr + 1, `${id}: ${f.id}`); }
});

test('route: landmarks come out on the side they stand, from their OSM positions', () => {
  // northwards out of Stockport the Pyramid (west, by the M60) is on the left, the town centre (east) on the right
  const at = (id: string) => feature(id).at!;
  const side = (id: string) => sideAt(leg, at(id).lat, at(id).lon);
  assert.equal(side('pyramid'), 'left');
  assert.ok(at('pyramid').lon < -2.17, 'the Pyramid stands well west of the line');
  assert.equal(side('st-marys'), 'right');
  assert.equal(side('town-hall'), 'right');
  assert.equal(side('plaza'), 'right');
  // the Etihad is north-east of Ardwick; Deansgate Square south-west of Piccadilly as the train turns west into it
  assert.equal(side('etihad'), 'right');
  assert.equal(side('deansgate-south'), 'left');
  // and the same from an express on the fast line
  const ex = runOf(leg, 'avanti-euston');
  assert.equal(sideAt(ex, at('pyramid').lat, at('pyramid').lon), 'left');
});

test('route: platforms are on the side the train meets them, worked out from OSM', () => {
  const pf = (place: string, id: string) => R.places[place]!.platforms!.find(p => p.id === id)!;
  // Stockport 4 is the west island's west face: northbound on the down slow, it is on the right; 3, its east face, on the left of the down fast
  assert.equal(pf('stockport', '4').side, 'right');
  assert.equal(pf('stockport', '3').side, 'left');
  // Heaton Chapel's and Levenshulme's down platforms are west of the down slow: the left
  for (const p of ['heaton-chapel', 'levenshulme']) { const c = runOf(leg, 'northern-stopper').calls.find(x => x.place === p)!; assert.equal(pf(p, c.platform!).side, 'left'); }
  // a way across Stockport's island from 4 to 3, flat
  const path = R.places.stockport!.paths!.find(p => p.from === '3' && p.to === '4')!;
  assert.ok(path && path.points.every(q => q[2] === 0));
});

test('route: line speeds come from OSM, slow through the stations and 75 mph or more on the open line', () => {
  const stop = runOf(leg, 'northern-stopper');
  const mph = (s: number) => lineSpeed(stop, s) / 0.44704;
  assert.ok(mph(stop.calls[1]!.at) >= 75, 'Heaton Chapel is on the 75 mph line');
  assert.ok(mph(stop.calls[0]!.at) <= 40, 'slow through Stockport');
  const ex = runOf(leg, 'avanti-euston');
  assert.ok(lineSpeed(ex, ex.passes[0]!.at) / 0.44704 >= 90, 'the fast line is 90 mph by Heaton Chapel');
});
