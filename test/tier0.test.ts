// Skeleton lines, tier 0 (src/sim/tier0.ts, src/render/tier0/): the stations' missing parts by rule, the towns round
// them, the ground made from coarse heights or flat by rule (its rail level, formation and tiles read back by the same
// code as a built line's), and the world squares by rule (clear of the line, the same every time, in the style pack).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asSkeleton, dressStations, townsOf } from '../src/sim/tier0.ts';
import { platformFit } from '../src/sim/platform.ts';
import { Track } from '../src/sim/route.ts';
import { toLatLon, toXZ } from '../src/sim/geo.ts';
import { decodeGrid, Heights, seaRuns } from '../src/render/terrain.ts';
import { seaRunsOf, tier0Ground } from '../src/render/tier0/ground.ts';
import { sceneryFor } from '../src/render/tier0/scenery.ts';
import { clearOfTrack } from '../src/world/build/geometry.ts';
import { buildStyleAt, type Packs } from '../src/sim/packs.ts';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { RailLegDef } from '../src/sim/types.ts';
import { routeOf } from './net.ts';

const built = routeOf('stockport', 'hazel-grove');
const skel = dressStations(asSkeleton(built));
const rail = skel.legs.find((l): l is RailLegDef => l.kind === 'rail')!;

test('a skeleton route is marked tier 0 and loses what the import lacks', () => {
  const s = asSkeleton(built);
  assert.equal(s.tier, 0);
  for (const pl of Object.values(s.places)) { assert.equal(pl.structures, undefined); assert.ok((pl.platforms ?? []).every(p => !p.outline)); }
});

test('every station on the line gets platforms beside the track, a canopy, a building and a footbridge by rule', () => {
  const track = new Track(rail.track, skel.origin);
  for (const id of ['davenport', 'woodsmoor', 'hazel-grove']) {
    const pl = skel.places[id]!, at = rail.stations!.find(s => s.place === id)!.at;
    assert.ok(pl.platforms!.length >= 2, id);
    for (const p of pl.platforms!.slice(0, 2)) {
      assert.ok(p.outline && p.outline.length >= 4, `${id} ${p.id} has an outline`);
      const n = p.outline.map(([la, lo]) => { const q = toXZ(la, lo, skel.origin); return track.nearest(q.x, q.z); });
      const off = n.map(q => Math.abs(q.offset)), s = n.map(q => q.s);
      // beside the leg's own track, or the other line's beside it
      const lo = Math.min(...off), hi = Math.max(...off);
      assert.ok(lo > 1.2 && lo < 7 && Math.abs(hi - lo - 3.6) < 0.3, `${id} ${p.id} stands beside the track: ${lo.toFixed(2)}..${hi.toFixed(2)} m`);
      assert.ok(Math.min(...s) < at && Math.max(...s) > at, `${id} ${p.id} spans the stop`);
      assert.ok(p.note && /tier 0/.test(p.note));
    }
    const kinds = pl.structures!.map(s => s.kind);
    for (const k of ['canopy', 'building', 'footbridge'] as const) assert.ok(kinds.includes(k), `${id} has a ${k}`);
  }
});

test('mapped platforms beside the line are kept, nothing invented; mapped ones elsewhere get the rule kit beside it, numbered after them', () => {
  const bare = asSkeleton(built), real = built.places['woodsmoor']!.platforms!.filter(p => p.outline);
  const pfs = real.map(p => ({ id: p.id, outline: p.outline, osm: p.osm ?? 'way/1' }));
  const kept = dressStations({ ...bare, places: { ...bare.places, woodsmoor: { ...bare.places['woodsmoor']!, platforms: pfs } } }).places['woodsmoor']!;
  assert.deepEqual(kept.platforms!.map(p => p.id), pfs.map(p => p.id));
  assert.equal(kept.structures, undefined, 'a halt OSM maps with no building has none');
  // the same platforms 300 m off to the north: none beside the line, so the rule's two beside it, after them
  const far = pfs.map(p => ({ ...p, outline: p.outline!.map(([la, lo]) => [la + 0.0027, lo] as [number, number]) }));
  const d = dressStations({ ...bare, places: { ...bare.places, woodsmoor: { ...bare.places['woodsmoor']!, platforms: far } } }).places['woodsmoor']!;
  const rule = d.platforms!.filter(p => p.note?.startsWith('By rule'));
  assert.equal(rule.length, 2);
  for (const p of rule) assert.ok(!pfs.some(q => q.id.split(';').includes(p.id)) && /none of its mapped platforms/.test(p.note!), p.id);
  const ins = (q: [number, number], P: [number, number][]) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i]!, b = P[j]!; if ((a[0] > q[0]) !== (b[0] > q[0]) && q[1] < (b[1] - a[1]) * (q[0] - a[0]) / (b[0] - a[0]) + a[1]) c = !c; } return c; };
  for (const p of rule) for (const m of far) assert.ok(!p.outline!.some(q => ins(q, m.outline!)) && !m.outline!.some(q => ins(q, p.outline!)), `${p.id} clear of ${m.id}`);
  assert.equal(d.platforms!.length, pfs.length + 2);
  assert.ok(d.structures!.some(s => s.kind === 'building'));
});

test('a platform mapped as a line beside the track gets its outline away from the track, as wide as OSM says', () => {
  const bare = asSkeleton(built), at = rail.stations!.find(s => s.place === 'woodsmoor')!.at, track = new Track(rail.track, skel.origin);
  // a line 3 m left of the track along 100 m at the stop
  const edge: [number, number][] = [-60, -20, 20, 40].map(ds => { const p = track.at(at + ds), q = toLatLon(p.x + p.dz * 3, p.z - p.dx * 3, skel.origin); return [q.lat, q.lon]; });
  const d = dressStations({ ...bare, places: { ...bare.places, woodsmoor: { ...bare.places['woodsmoor']!, platforms: [{ id: '1', edge, width: 5, osm: 'way/2' }] } } }).places['woodsmoor']!;
  const p = d.platforms!.find(x => x.id === '1')!;
  assert.ok(p.outline && p.outline.length === 8);
  const off = p.outline.map(([la, lo]) => { const q = toXZ(la, lo, skel.origin); return track.nearest(q.x, q.z).offset; });
  assert.ok(off.every(v => v < 0), 'left of travel');
  assert.ok(Math.abs(Math.min(...off) + 8) < 0.2 && Math.abs(Math.max(...off) + 3) < 0.2, `3 to 8 m from the track: ${off.map(v => v.toFixed(1))}`);
  assert.equal(d.platforms!.filter(x => x.note?.startsWith('By rule')).length, 0);
});

test('the doors open on the platform made by rule', () => {
  const pl = skel.places['woodsmoor']!, call = rail.calls.find(c => c.place === 'woodsmoor')!;
  const p = pl.platforms!.find(x => x.id === call.platform) ?? pl.platforms![0]!, at = rail.stations!.find(s => s.place === 'woodsmoor')!.at;
  const fit = platformFit(skel, 'woodsmoor', p.id, new Track(rail.track, skel.origin), at - 30, 60);
  assert.ok(fit.measured, 'measured from the outline');
  assert.equal(fit.side, p.side);
  assert.ok(fit.depth > 3 && fit.depth < 4.5, `its depth ${fit.depth}`);
});

test('a station that has its own parts keeps them', () => {
  const d = dressStations(built);
  for (const [id, pl] of Object.entries(built.places)) assert.deepEqual(d.places[id], pl);
});

test('the towns: one a station, the bigger station the bigger town, the line\'s heading through it', () => {
  const towns = townsOf(skel), stk = towns.find(t => t.id === 'stockport')!, dav = towns.find(t => t.id === 'davenport')!;
  const onLine = new Set(skel.legs.flatMap(l => (l.kind === 'rail' ? (l.stations ?? []).map(s => s.place) : [])));
  assert.equal(towns.length, Object.keys(skel.places).filter(id => onLine.has(id)).length);
  assert.ok(stk.reach > dav.reach);
  assert.ok(Number.isFinite(dav.heading));
});

test('flat by rule: the rail level, the formation under it, the tiles read back as a built line\'s', () => {
  const g = tier0Ground(skel, null), h = new Heights(g.data, skel);
  assert.equal(g.source, 'flat');
  assert.ok(Object.keys(g.data.tiles).length > 0 && Object.keys(g.data.near).length > 0 && g.fineKeys.length > 0);
  const p = toXZ(rail.track[40]![0], rail.track[40]![1], skel.origin), level = h.rail.level(p.x, p.z);
  assert.ok(Math.abs(level - 40) < 0.01, `the rail is level: ${level}`);
  assert.ok(Math.abs(g.groundAt(p.x, p.z) - (level - 0.6)) < 0.05, 'the formation is 0.6 m under the rail');
  const key = g.fineKeys[0]!, v = decodeGrid(g.fineTile(key), 129, 129);
  assert.ok(v.every(x => Number.isFinite(x)), 'a fine tile reads back whole');
  // well away from the line the ground lies a few metres either way
  const far = Array.from({ length: 50 }, (_, k) => g.groundAt(p.x + 400 + k * 37, p.z + 600)), spread = Math.max(...far) - Math.min(...far);
  assert.ok(spread > 1 && spread < 14, `the flat ground rises and falls a little: ${spread.toFixed(1)} m`);
});

test('from coarse heights: the rail is the lower envelope, straight across a viaduct, and the ground meets it', () => {
  // a valley 20 m deep across the line, a viaduct over it
  const track = new Track(rail.track, skel.origin), mid = track.length / 2;
  const leg = { ...rail, features: [{ id: 'v', kind: 'viaduct' as const, name: 'V', from: mid - 120, to: mid + 120 }] };
  const route = { ...skel, legs: skel.legs.map(l => (l === rail ? leg : l)) };
  const valley = (lat: number, lon: number) => { const q = toXZ(lat, lon, skel.origin), n = track.nearest(q.x, q.z); return 80 - 20 * Math.max(0, 1 - Math.abs(n.s - mid) / 150) + Math.sin(q.x / 50) * 0.5; };
  const g = tier0Ground(route, { at: valley, tiles: 1, failed: 0 }), h = new Heights(g.data, route);
  const at = (s: number) => { const p = track.at(s); return { x: p.x, z: p.z }; };
  const a = at(mid), y = h.rail.level(a.x, a.z), y0 = h.rail.level(at(mid - 400).x, at(mid - 400).z);
  assert.ok(Math.abs(y - y0) < 3, `straight across the viaduct: ${y.toFixed(1)} against ${y0.toFixed(1)}`);
  assert.ok(g.groundAt(a.x + 40, a.z) < y - 10, 'the valley stays under the viaduct');
});

const PACKS: Packs = {};
const pdir = join(import.meta.dirname, '../src/data/packs');
for (const f of readdirSync(pdir)) if (f.endsWith('.json')) PACKS[f.slice(0, -5)] = JSON.parse(readFileSync(join(pdir, f), 'utf8'));

test('the style pack by country: brick and slate in England, render and tile in France', () => {
  const gb = buildStyleAt(PACKS, { lat: 53.4, lon: -2.16 }), fr = buildStyleAt(PACKS, { lat: 43.34, lon: 3.22 });
  assert.ok((gb.walls?.home?.b ?? 0) > (gb.walls?.home?.r ?? 0));
  assert.ok((fr.walls?.home?.r ?? 0) > (fr.walls?.home?.b ?? 0));
  assert.ok((gb.homes?.terrace ?? 0) > (fr.homes?.terrace ?? 0));
});

test('a square by rule: a town round the station, fields beyond, nothing on the line, the same every time', () => {
  const g = tier0Ground(skel, null), towns = townsOf(skel), style = buildStyleAt(PACKS, skel.origin);
  const ctx = { towns, track: g.trackDistance, styleAt: () => style };
  const dav = towns.find(t => t.id === 'davenport')!, key = `${Math.floor(dav.x / 1000)}_${Math.floor(dav.z / 1000)}`;
  const sq = sceneryFor(key, ctx), again = sceneryFor(key, ctx);
  assert.deepEqual(again.pieces.map(p => [p.x, p.z, p.kind]), sq.pieces.map(p => [p.x, p.z, p.kind]));
  assert.ok(sq.pieces.length > 150 && sq.pieces.length < 2500, `${sq.pieces.length} buildings round Davenport`);
  assert.ok(sq.pieces.every(p => g.trackDistance(p.x, p.z) > 14), 'none on the line');
  assert.ok(sq.cover.some(c => c.cls === 'r'), 'streets');
  for (let k = 0; k < sq.trees.length; k += 4) assert.ok(g.trackDistance(sq.trees[k]!, sq.trees[k + 1]!) > 9);
  const walls = sq.pieces.filter(p => p.kind === 't' || p.kind === 's' || p.kind === 'h').map(p => p.wall);
  assert.ok(walls.filter(w => w === 'b' || w === 'd').length > walls.length * 0.5, 'the homes mostly brick');
  // a square well out of town: fields and hedges, few buildings
  const out = sceneryFor(`${Math.floor(dav.x / 1000) + 6}_${Math.floor(dav.z / 1000) + 6}`, ctx);
  assert.ok(out.cover.filter(c => c.cls === 'f' || c.cls === 'e' || c.cls === 'w').length > 5 && out.hedges.length > 5 && out.pieces.length < 40);
});

test('a town\'s size from the settlement round it where the import gives one, else the platforms', async () => {
  const { sizeOf } = await import('../src/sim/tier0.ts');
  const base = { name: 'X', lat: 0, lon: 0, lang: 'en-GB' };
  assert.equal(sizeOf({ ...base, settlement: { kind: 'city' } }), 3);
  assert.equal(sizeOf({ ...base, settlement: { kind: 'village', population: 25000 } }), 2);
  assert.equal(sizeOf({ ...base, settlement: { kind: 'hamlet' } }), 0);
  assert.equal(sizeOf(base), 1);
  assert.equal(sizeOf({ ...base, platforms: [{ id: '1' }] }), 0);
});

// ---- the map's tiles at runtime (src/render/tier0/mvt.ts) ----
/** A protocol buffer writer, just enough for a vector tile. */
const varint = (n: number): number[] => { const o: number[] = []; while (n > 127) { o.push((n & 127) | 128); n = Math.floor(n / 128); } o.push(n); return o; };
const field = (f: number, w: number, body: number[]): number[] => [...varint(f * 8 + w), ...(w === 2 ? varint(body.length) : []), ...body];
const str = (s: string): number[] => [...new TextEncoder().encode(s)];
const zz = (n: number) => (n << 1) ^ (n >> 31);

test('a vector tile reads back: its layers, tags and rings', async () => {
  const { readTile } = await import('../src/render/tier0/mvt.ts');
  // a 10 by 20 square from (100, 100), clockwise with y down, tagged render_height 9
  const geom = [9, zz(100), zz(100), 26, zz(10), zz(0), zz(0), zz(20), zz(-10), zz(0), 15];
  const feature = [...field(1, 0, varint(7)), ...field(2, 2, [0, 0]), ...field(3, 0, varint(3)), ...field(4, 2, geom.flatMap(varint))];
  const val = field(4, 2, [...varint(5 * 8 + 0), ...varint(9)]);
  const layer = [...field(15, 0, varint(2)), ...field(1, 2, str('building')), ...field(2, 2, feature), ...field(3, 2, str('render_height')), ...val, ...field(5, 0, varint(4096))];
  const other = [...field(1, 2, str('poi')), ...field(5, 0, varint(4096))];
  const tile = new Uint8Array([...field(3, 2, layer), ...field(3, 2, other)]);
  const all = readTile(tile), only = readTile(tile, ['building']);
  assert.deepEqual(all.map(l => l.name), ['building', 'poi']);
  assert.equal(only.length, 1);
  const f = only[0]!.features[0]!;
  assert.equal(f.type, 3); assert.equal(f.tags.render_height, 9);
  assert.deepEqual(f.geom, [[100, 100, 110, 100, 110, 120, 100, 120, 100, 100]]);
});

test('a journey from tiled lines onto skeleton ones keeps the tiles, its skeleton legs marked', async () => {
  const { plan, routeFor, morning } = await import('../src/sim/network.ts');
  const { net, partsFor } = await import('./net.ts');
  const clock = morning(net, 'stockport'), ways = plan(net, 'stockport', 'hazel-grove', clock, 1), parts = partsFor(ways);
  parts.corridors['stockport-hazel-grove'] = { ...parts.corridors['stockport-hazel-grove']!, tier: 0 };
  const r = routeFor(net, parts, ways, { from: 'stockport', to: 'hazel-grove', clock });
  assert.equal(r.tier, undefined, 'not drawn by rule throughout');
  const rails = r.legs.filter((l): l is RailLegDef => l.kind === 'rail');
  assert.ok(rails.some(l => l.corridor === 'stockport-hazel-grove' && l.tier === 0));
  assert.ok(rails.some(l => l.corridor === 'stockport-piccadilly' && l.tier === undefined));
  // the rule-made rail meets the built rail's level where the skeleton leg runs beside it
  const built = { leg: 'built', step: 10, xyz: [] as number[] }, hz = rails.find(l => l.tier === 0)!;
  for (const [la, lo] of hz.track.slice(0, 20)) { const q = toXZ(la, lo, r.origin); built.xyz.push(Math.round(q.x * 10), Math.round(q.z * 10), 5555); }
  const g = tier0Ground(r, null, { legs: [hz], prior: [built] }), h = new Heights(g.data, r);
  const p = toXZ(hz.track[5]![0], hz.track[5]![1], r.origin);
  assert.ok(Math.abs(h.rail.level(p.x, p.z) - 55.55) < 0.6, `meets the built rail: ${h.rail.level(p.x, p.z)}`);
});

test('a map building: a rectangle where it nearly is one, its height from the map or the pack, its kind by size (by tag where it has one)', async () => {
  const { building } = await import('../src/render/tier0/osm.ts');
  const style = buildStyleAt(PACKS, { lat: 53.4, lon: -2.16 });
  // a 10 by 8 m house turned 30 degrees, no height mapped (OpenMapTiles' 5 m default)
  const c = Math.cos(Math.PI / 6), s = Math.sin(Math.PI / 6), corner = (u: number, v: number) => [u * c - v * s, u * s + v * c];
  const house = building([...corner(-5, -4), ...corner(5, -4), ...corner(5, 4), ...corner(-5, 4)], 5, 0, style, 1)!;
  assert.ok(house && !house.ring, 'a rectangle');
  assert.ok(Math.abs(house.w - 10) < 0.01 && Math.abs(house.d - 8) < 0.01);
  // (two of the pack's storeys at the one building rule's storey, src/world/build/buildings.ts)
  const { STOREY } = await import('../src/world/build/buildings.ts');
  assert.ok(['h', 's'].includes(house.kind) && house.roof !== 'f' && Math.abs(house.h - 2 * STOREY) < 0.01, `${house.kind} ${house.roof} ${house.h}`);
  // an L-shaped block 24 m tall: its outline, flat, flats
  const block = building([0, 0, 40, 0, 40, 15, 15, 15, 15, 40, 0, 40], 24, 0, style, 2)!;
  assert.ok(block.ring && block.roof === 'f' && block.kind === 'a' && block.h === 24);
  // a big low shed
  const shed = building([0, 0, 60, 0, 60, 40, 0, 40], 5, 0, style, 3)!;
  assert.equal(shed.kind, 'i');
  assert.equal(building([0, 0, 3, 0, 3, 3, 0, 3], 5, 0, style, 4), null, 'too small to draw');
  // a typed building (Overture's class): its kind by its tag, not its size
  assert.equal(building([0, 0, 30, 0, 30, 14, 0, 14], 0, 0, style, 5, { building: 'church' })!.kind, 'w');
  assert.equal(building([0, 0, 9, 0, 9, 7, 0, 7], 0, 0, style, 6, { building: 'garage' })!.kind, 'g');
});

test('a skeleton station\'s town from how built up the land round it is (GHSL), where there is an entry', async () => {
  const { builtupTown, builtupKey } = await import('../src/sim/tier0.ts');
  const { readFileSync } = await import('node:fs');
  const hr = JSON.parse(readFileSync(new URL('../src/data/builtup/HR.json', import.meta.url), 'utf8')).stations as Record<string, number[]>;
  // Split: a town reaching about a kilometre and a bit
  const split = builtupTown(hr[builtupKey(43.5072, 16.44)] ?? hr['43.5279,16.4841']!)!;
  assert.ok(split.size >= 2 && split.reach >= 1000 && split.reach <= 1300, `Split ${JSON.stringify(split)}`);
  // a village whose 2 km ring catches the next town: its reach stops at its own built-up rings
  assert.equal(builtupTown([6, 3, 2, 25])!.reach, 700);
  // a halt in the fields: no town at all
  assert.equal(builtupTown([0, 0, 0, 0, 25]), null);
  // the key rounds the same on both sides
  assert.equal(builtupKey(45.24689, 16.72771), '45.2469,16.7277');
});

test('a station with no built-up entry keeps its town by settlement and platforms, unchanged', async () => {
  const { sizeOf } = await import('../src/sim/tier0.ts');
  const route = skel;
  const before = townsOf(route).map(t => [t.id, t.size, t.reach]);
  for (const [id, , reach] of before) { const pl = route.places[id as string]!; assert.equal(pl.builtup, undefined); assert.ok(reach === [380, 700, 1100, 1700][sizeOf(pl)]); }
});

test("the map's boundaries and hedges are cut where they cross the line, not where they run beside it", () => {
  const track = (_x: number, z: number) => Math.abs(z);   // a straight line along z = 0
  const across = { kind: 'w', h: 1.2, pts: Float32Array.from([10, -40, 10, 40]) };
  const beside = { kind: 'f', h: 1.4, pts: Float32Array.from([-50, 5, 50, 5]) };
  const down = { kind: 'f', h: 1.4, pts: Float32Array.from([-50, 0.7, 50, 0.7]) };
  const out = clearOfTrack([across, beside, down], track, 3.5);
  assert.equal(out.length, 3, 'the crossing boundary in two pieces, the lineside fence whole, the one down the line gone');
  const pieces = out.filter(l => l.kind === 'w');
  assert.equal(pieces.length, 2);
  for (const l of pieces) for (let k = 1; k < l.pts.length; k += 2) assert.ok(Math.abs(l.pts[k]!) > 3.4, 'no point of it within the bed');
  assert.deepEqual([...out.find(l => l.kind === 'f')!.pts], [-50, 5, 50, 5]);
});

test("a skeleton station's platforms are drawn on the side each says, whatever order its file lists them", () => {
  const bare = asSkeleton(built), track = new Track(rail.track, skel.origin);
  const meanOffset = (p: { outline?: [number, number][] }) => { const n = p.outline!.map(([la, lo]) => { const q = toXZ(la, lo, skel.origin); return track.nearest(q.x, q.z).offset; }); return n.reduce((a, b) => a + b, 0) / n.length; };
  const listed = (order: { id: string; side: 'left' | 'right' }[]) => dressStations({ ...bare, places: { ...bare.places, woodsmoor: { ...bare.places['woodsmoor']!, platforms: order } } }).places['woodsmoor']!;
  const a = listed([{ id: '1', side: 'left' }, { id: '2', side: 'right' }]), b = listed([{ id: '2', side: 'right' }, { id: '1', side: 'left' }]);
  for (const id of ['1', '2']) {
    const pa = a.platforms!.find(p => p.id === id)!, pb = b.platforms!.find(p => p.id === id)!;
    assert.equal(Math.sign(meanOffset(pa)), Math.sign(meanOffset(pb)), `platform ${id} on the same side either way`);
    assert.equal(pa.side, pb.side);
  }
  assert.notEqual(Math.sign(meanOffset(a.platforms!.find(p => p.id === '1')!)), Math.sign(meanOffset(a.platforms!.find(p => p.id === '2')!)), 'the two on opposite sides');
});

test("tier 0's water marks read back as the terrain reads the sea", () => {
  for (const m of [Uint8Array.from([0, 0, 1, 1, 1, 0]), Uint8Array.from([1, 1, 0, 1]), Uint8Array.from(Array.from({ length: 900 }, (_, k) => (k % 37 < 12 ? 1 : 0)))]) assert.deepEqual([...seaRuns(seaRunsOf(m), m.length)], [...m]);
});

test("the map's water followed out from the line's band: a lagoon's, not a pond's, within the line's cap", async () => {
  const { DemStream } = await import('../src/render/tier0/dem.ts');
  // a line of 1 km (the cap: 12 tiles), not fetching (no queue run)
  const d = new DemStream([[[45.45, 12.29], [45.459, 12.29]]]) as unknown as { queue: { key: string }[]; spreading: boolean; spreadTiles: number; spreadFrom(k: string, t: unknown): void };
  d.queue = []; d.spreading = true;
  const tile = (wet: (i: number, j: number) => boolean, cls: string) => { const mask = new Uint16Array(65536); for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) if (wet(i, j)) mask[j * 256 + i] = 1; return { mask, dist: new Float32Array(65536), nid: new Uint16Array(65536), waters: [{ cls, pts: [] }] }; };
  // a pond in the middle: nothing; a lake over the east half: the tiles it runs into (east, and along the top and the
  // bottom); a river over all of it: nothing
  d.spreadFrom('w14/100/100', tile((i, j) => Math.hypot(i - 128, j - 128) < 60, 'lake'));
  assert.equal(d.queue.length, 0);
  d.spreadFrom('w14/100/100', tile(i => i > 128, 'lake'));
  assert.deepEqual(d.queue.map(q => q.key), ['w14/100/99', 'w14/100/101', 'w14/101/100']);
  d.spreadFrom('w14/200/200', tile(() => true, 'river'));
  assert.equal(d.queue.length, 3);
  // the sea over all of a tile: every side, and on from those up to two tiles out, and never past the cap
  d.spreadFrom('w14/300/300', tile(() => true, 'ocean'));
  assert.deepEqual(d.queue.slice(3).map(q => q.key), ['w14/300/299', 'w14/300/301', 'w14/299/300', 'w14/301/300']);
  for (let k = 0; k < 20; k++) d.spreadFrom(`w14/${400 + k * 5}/400`, tile(() => true, 'ocean'));
  assert.equal(d.spreadTiles, 12);
  d.spreadFrom('w14/300/299', tile(() => true, 'ocean'));
  assert.equal(d.spreadTiles, 12);
});
