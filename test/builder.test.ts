// The route builder's core (tools/line/core.mjs), on a small made-up line: a straight double track 3.2 km long with three
// stations, a platform beside each track at each, and a route relation over it. The same elements give the same
// corridor every time; a train keeps to the country's side (left in Britain, right in Germany); each station's stop is
// at its platform beside the train's track, in order; the run times grow; the relation's operator and stops become the
// pattern. node:test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Track } from '../src/sim/route.ts';
import { toXZ, toLatLon } from '../src/sim/geo.ts';

const CORE = '../tools/line/core.mjs';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const core: any = await import(CORE);
const origin = { lat: 50, lon: 0 };
const kLon = 111320 * Math.cos(50 * Math.PI / 180);
const at = (x: number, z: number) => ({ lat: 50 - z / 111320, lon: x / kLon });

/** The made-up line's OSM elements: two tracks 4 m apart (north and south of the line), nodes every 100 m. */
function elements(): object[] {
  const els: object[] = []; let id = 1;
  const node = (x: number, z: number, tags?: Record<string, string>) => { const n = { type: 'node', id: id++, ...at(x, z), ...(tags ? { tags } : {}) }; els.push(n); return n.id; };
  const way = (nodes: number[], tags: Record<string, string>) => { const w = { type: 'way', id: id++, nodes, tags }; els.push(w); return w.id; };
  const north: number[] = [], south: number[] = [];
  for (let x = -400; x <= 3600; x += 100) { north.push(node(x, -2)); south.push(node(x, 2)); }
  const tags = { railway: 'rail', usage: 'main', electrified: 'contact_line', maxspeed: '100' };
  const wn = way(north, tags), ws = way(south, tags);
  const stations = [['Ayton', 500], ['Beeford', 1600], ['Ceely', 2700]] as const;
  const stops: { type: string; ref: number; role: string }[] = [];
  for (const [name, x] of stations) {
    const s = node(x, 30, { railway: 'station', name }); stops.push({ type: 'node', ref: s, role: 'stop' });
    // a platform north of the north track and south of the south track, 120 m long and 5 m deep, edge 1.7 m off
    const pn = [node(x - 60, -3.7), node(x + 60, -3.7), node(x + 60, -8.7), node(x - 60, -8.7)]; way([...pn, pn[0]!], { railway: 'platform', ref: '1' });
    const ps = [node(x - 60, 3.7), node(x + 60, 3.7), node(x + 60, 8.7), node(x - 60, 8.7)]; way([...ps, ps[0]!], { railway: 'platform', ref: '2' });
  }
  els.push({ type: 'relation', id: id++, tags: { type: 'route', route: 'train', operator: 'Northern Rail', to: 'Ceely', from: 'Ayton', name: 'Ayton - Ceely' }, members: [{ type: 'way', ref: wn, role: '' }, { type: 'way', ref: ws, role: '' }, ...stops] });
  return els;
}

function build(country: 'GB' | 'DE', reverse = false, els: object[] = elements()) {
  const O = core.indexOsm(els, origin, toXZ);
  const specs = [{ id: 'ayton', name: 'Ayton' }, { id: 'beeford', name: 'Beeford' }, { id: 'ceely', name: 'Ceely' }];
  const st = core.stationsOf(O, specs);
  const ctx = { O, Track, toXZ, toLatLon, spec: {}, country: core.COUNTRIES[country], countryCode: country, region: 'test', existing: {}, src: 'test', otherTracks: new Set(), nameOf: (i: string) => specs.find(s => s.id === i)!.name };
  return core.buildDirection(ctx, reverse ? [...st].reverse() : st, { matches: () => true });
}

test('builder: the same elements build the same line', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(build('GB'))), JSON.parse(JSON.stringify(build('GB'))));
});

test('builder: the train keeps to the country\'s side, and stops at the platform beside it', () => {
  const zOf = (b: { corridor: { paths: { main: { track: [number, number][] } } } }) => { const t = b.corridor.paths.main.track; const p = toXZ(t[Math.floor(t.length / 2)]![0], t[Math.floor(t.length / 2)]![1], origin); return p.z; };
  // eastbound: on the left (north, z < 0) in Britain, on the right (south) in Germany; westbound the other way
  const gb = build('GB'), de = build('DE'), gbBack = build('GB', true);
  assert.ok(zOf(gb) < 0, 'Britain, eastbound: the north track'); assert.ok(zOf(de) > 0, 'Germany, eastbound: the south track'); assert.ok(zOf(gbBack) > 0, 'Britain, westbound: the south track');
  assert.deepEqual(gb.stops.map((s: { platform: string }) => s.platform), ['1', '1', '1']);
  assert.deepEqual(gbBack.stops.map((s: { platform: string }) => s.platform), ['2', '2', '2']);
  const ats = gb.stops.map((s: { at: number }) => s.at);
  assert.ok(ats.every((a: number, i: number) => !i || a > ats[i - 1]), 'stops in order');
  assert.ok(Math.abs(ats[1] - ats[0] - 1100) < 30, 'a kilometre and a bit between the first two');
  // carried on beyond each end
  assert.ok(ats[0] >= 400 && gb.L - ats[2] >= 340, 'the approach and the line ahead');
});

test('builder: an unnumbered platform takes the number of the stop position beside it (Woodsmoor\'s way 136086103)', () => {
  // as at Woodsmoor: OSM numbers neither platform, and the stop position for trains to Hazel Grove, on their track by the
  // platform's edge, says 1 (node 2782935427); the rest are numbered in order across the line, whichever way it's built
  const els = elements() as { type: string; id: number; lat?: number; lon?: number; tags?: Record<string, string> }[];
  const beeford = els.filter(e => e.type === 'way' && e.tags?.railway === 'platform').slice(2, 4);
  for (const w of beeford) delete w.tags!.ref;
  els.push({ type: 'node', id: 99999, ...at(1600, 2), tags: { railway: 'stop', public_transport: 'stop_position', ref: '1', train: 'yes' } });
  for (const reverse of [false, true]) {
    const pl = build('GB', reverse, els).files.beeford.platforms as { id: string; osm: string; note: string }[];
    const south = pl.find(p => p.osm === `way/${beeford[1]!.id}`)!, north = pl.find(p => p.osm === `way/${beeford[0]!.id}`)!;
    assert.equal(south.id, '1', 'the south platform, by its stop position');
    assert.match(south.note, /stop position/);
    assert.equal(north.id, '2', 'the other, by rule after it');
  }
});

test('builder: the trains come from the route relation, run times grow, operators are as they are now', () => {
  const b = build('GB'), p = b.patterns[0];
  assert.equal(b.patterns.length, 1);
  assert.equal(p.service.operator, 'Northern', 'Northern Rail is Northern now');
  assert.equal(p.service.headsign, 'Ceely');
  assert.deepEqual(p.calls.map((c: { place: string }) => c.place), ['ayton', 'beeford', 'ceely']);
  const t = p.calls.map((c: { arr?: number; dep?: number }) => c.arr ?? c.dep);
  assert.ok(t.every((x: number, i: number) => !i || x > t[i - 1]));
  assert.deepEqual(p.minutes.length, 2, 'an electrified main line\'s stopper: every half hour');
  const r = core.runTimes([{ at: 0 }, { at: 1000, dwell: 30 }, { at: 3000 }], [[0, 60]], { vmax: 100, accel: 0.8 });
  assert.ok(r[1] > 60 && r[2] - r[1] > r[1], 'longer between further stops');
});

test('builder: a platform is beside only tracks as deep as it, and the Elizabeth line is its own operator', () => {
  // two levels or more below ground (OSM's layer, else its level): a deep-level line and its platforms, not a main line
  // under a station's roof tagged a tunnel (layer -1) nor a platform a floor down
  assert.equal(core.deep({ tunnel: 'yes', layer: '-2', level: '-2' }), true, "the Elizabeth line's tracks under Paddington");
  assert.equal(core.deep({ railway: 'platform', level: '-5', tunnel: 'yes' }), true, 'its platforms A and B');
  assert.equal(core.deep({ tunnel: 'yes', layer: '-1' }), false, "the main line's tracks under the shed");
  assert.equal(core.deep({ railway: 'platform', level: '-1' }), false, 'a platform a floor down');
  assert.equal(core.deep({ railway: 'rail' }), false, 'on the ground');
  assert.equal(core.OPERATOR_NOW['GTS Rail Operations'], 'Elizabeth line');
  assert.ok(core.OPERATOR_UNITS['Elizabeth line']);
});
