// The world's data reads back right: the terrain tiles and the rail level (src/render/terrain.ts), and the world squares
// (src/render/buildings.ts), from the files tools/lidar-to-terrain.mjs and tools/osm-to-world.mjs write.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { decodeGrid, Heights } from '../src/render/terrain.ts';
import { BASE } from '../src/render/terrain-first.ts';
import { decodeWorld, SQUARE } from '../src/render/buildings.ts';
import { toXZ } from '../src/sim/geo.ts';
import { stockport } from './net.ts';
const route = stockport();

const dir = join(import.meta.dirname, '../src/data');
const at = (lat: number, lon: number) => toXZ(lat, lon, route.origin);

/** The tool's encoding (encodeGrid in tools/lidar-to-terrain.mjs), to check decodeGrid against. */
function encodeGrid(v: (number | null)[], w: number, h: number): string {
  const A: string[] = []; for (let k = 35; k <= 125; k++) if (k !== 92) A.push(String.fromCharCode(k));
  let out = '';
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = v[j * w + i]!;
    if (x === null) { let k = 1; while (k < 90 && i + k < w && v[j * w + i + k] === null) k++; out += '!' + A[k - 1]; i += k - 1; continue; }
    const L = i > 0 ? v[j * w + i - 1]! : null, U = j > 0 ? v[(j - 1) * w + i]! : null, UL = i > 0 && j > 0 ? v[(j - 1) * w + i - 1]! : null;
    const pred = L !== null && U !== null && UL !== null ? L + U - UL : L !== null ? L : U !== null ? U : 0, r = x - pred;
    if (r >= -44 && r <= 44) out += A[r + 44]; else { const q = r + 131072; out += A[89]! + A[(q >> 12) & 63] + A[(q >> 6) & 63] + A[q & 63]; }
  }
  return out;
}

test('decodeGrid reads back what the tool encodes, gaps and big steps included', () => {
  const w = 7, h = 5, v: (number | null)[] = [];
  for (let k = 0; k < w * h; k++) v.push(k % 11 === 3 ? null : Math.round(400 + Math.sin(k) * 300 + (k === 20 ? 9000 : 0)));
  const back = decodeGrid(encodeGrid(v, w, h), w, h);
  v.forEach((x, k) => x === null ? assert.ok(Number.isNaN(back[k])) : assert.equal(back[k], Math.fround(x / 10)));
});

test('every terrain tile decodes whole, with real heights', () => {
  const h = new Heights(BASE);
  assert.ok(h.far.size > 0 && h.near.size > 0);
  for (const g of [...h.far.values(), ...h.near.values()]) for (const y of g.v) assert.ok(y > 0 && y < 400, `height ${y}`);
  const files = readdirSync(join(dir, 'terrain/fine'));
  assert.equal(files.length, BASE.fine.length);
  for (const f of files) {
    const key = f.slice(0, -4), g = h.addFine(key, readFileSync(join(dir, 'terrain/fine', f), 'utf8'));
    for (const y of g.v) assert.ok(y > 0 && y < 400, `${f}: height ${y}`);
  }
});

test('the rail level runs from Stockport to Piccadilly, straight over the viaduct above the Mersey valley', () => {
  const h = new Heights(BASE);
  const stockport = at(53.40545, -2.163044), pic = at(53.47722, -2.23014);
  assert.ok(Math.abs(h.rail.level(stockport.x, stockport.z) - 67) < 3, `Stockport ${h.rail.level(stockport.x, stockport.z)}`);
  assert.ok(Math.abs(h.rail.level(pic.x, pic.z) - 48) < 1, `Piccadilly ${h.rail.level(pic.x, pic.z)}`);
  // the viaduct: from its south end to its north, the valley floor 25 m or more below the rail
  const river = at(53.40924, -2.16567), rail = h.rail.level(river.x, river.z);
  assert.ok(rail > 60, `rail over the Mersey ${rail}`);
  assert.ok(rail - h.heightAt(river.x, river.z) > 25, `the valley floor ${h.heightAt(river.x, river.z)} under the rail ${rail}`);
  // and a point 50 m off the line gives the nearest point's level
  assert.ok(Math.abs(h.rail.level(river.x + 50, river.z) - rail) < 1);
});

test('every world square decodes, its counts as its header says and its buildings in it', () => {
  const files = readdirSync(join(dir, 'world')).filter(f => f.endsWith('.txt'));
  assert.ok(files.length >= 40);
  for (const f of files) {
    const key = f.slice(0, -4), sq = decodeWorld(key, readFileSync(join(dir, 'world', f), 'utf8'));
    const n = sq.head.n as Record<string, number>, [i, j] = key.split('_').map(Number) as [number, number];
    assert.equal(sq.pieces.length, n.pieces, `${key}: pieces`);
    assert.equal(sq.trees.length / 4, n.trees, `${key}: trees`);
    assert.match(String(sq.head.src), /OpenStreetMap.*ODbL.*Environment Agency/);
    for (const p of sq.pieces) {
      assert.ok(p.x > i * SQUARE - 60 && p.x < (i + 1) * SQUARE + 60 && p.z > j * SQUARE - 60 && p.z < (j + 1) * SQUARE + 60, `${key}: a piece at ${p.x}, ${p.z}`);
      assert.ok(p.h >= 0.5 && p.h < 300 && 'fphy'.includes(p.roof) && 'tshamircowxpgvy'.includes(p.kind) && p.lift >= 0);
    }
  }
});

test('the formation is carved out of the ground: under every track and platform the ground is below the rail', () => {
  const h = new Heights(BASE, route as never), leg = route.legs[0]!;
  for (const f of BASE.fine) h.addFine(f, readFileSync(join(dir, 'terrain/fine', f + '.txt'), 'utf8'));
  const pts = (leg as { track: [number, number][] }).track;
  for (let k = 0; k < pts.length; k += 5) {
    const p = at(...pts[k]!), d = h.heightAt(p.x, p.z) - h.rail.level(p.x, p.z);
    assert.ok(d <= -0.59, `ground ${d.toFixed(2)} m from the rail at ${pts[k]}`);
  }
  for (const place of Object.values(route.places) as unknown as { platforms?: { outline?: [number, number][] }[] }[]) for (const pf of place.platforms ?? []) {
    if (!pf.outline) continue;
    // its edge, below the rail (where the easing out starts; a platform's middle may be outside its outline, as an
    // L-shaped one's is)
    for (const c of pf.outline) { const p = at(c[0], c[1]); assert.ok(h.heightAt(p.x, p.z) - h.rail.level(p.x, p.z) <= 0, `a platform's ground at ${c}`); }
  }
});

test('the coarse blocks are carved too: a track beyond the fine tiles has its bed above the ground drawn', () => {
  const h = new Heights(BASE, route as never), leg = route.legs[0]!, pts = (leg as { track: [number, number][] }).track;
  let n = 0;
  for (let k = 0; k < pts.length; k += 7) {
    const p = at(...pts[k]!), key = `${Math.floor(p.x / h.nearSize)},${Math.floor(p.z / h.nearSize)}`, g = h.near.get(key); if (!g) continue;
    const c = h.carvedBlock(g);
    // the block's vertices round the track: never raised, and over the bed (at the rail less the formation's depth, give
    // or take the cell's slope) wherever the track passes within a third of a cell
    for (let q = 0; q < g.v.length; q++) assert.ok(c.v[q]! <= g.v[q]! + 1e-4, `a vertex raised in ${key}`);
    const a = Math.round((p.x - g.x0) / g.cell), b = Math.round((p.z - g.z0) / g.cell), vx = g.x0 + a * g.cell, vz = g.z0 + b * g.cell;
    if (a < 0 || b < 0 || a >= g.n || b >= g.n || Math.hypot(vx - p.x, vz - p.z) > g.cell / 3) continue;
    assert.ok(c.v[b * g.n + a]! <= h.rail.level(vx, vz) - 0.5, `the vertex by the track at ${pts[k]} at ${c.v[b * g.n + a]!.toFixed(2)}, the rail ${h.rail.level(vx, vz).toFixed(2)}`);
    n++;
  }
  assert.ok(n > 3, `${n} vertices by the track checked`);
});

test('the hill stays whole over a bore whose track is one long straight segment', async () => {
  // (a tunnel's track is often a few points far apart: a segment from just outside the mouth once carved the formation
  // through the whole hill, rail level less 0.6 m all the way)
  const { asSkeleton } = await import('../src/sim/tier0.ts');
  const { tier0Ground } = await import('../src/render/tier0/ground.ts');
  const { Track } = await import('../src/sim/route.ts');
  const { routeOf } = await import('./net.ts');
  const skel = asSkeleton(routeOf('stockport', 'hazel-grove'));
  const rail = skel.legs.find(l => l.kind === 'rail')!;
  if (rail.kind !== 'rail') throw new Error('no rail leg');
  const full = new Track(rail.track, skel.origin), mid = full.length / 2;
  // the track thinned to one segment from 600 m before the middle to 600 m after it
  const keep = rail.track.filter((_, k) => Math.abs(full.ss[k]! - mid) > 600);
  const thin = new Track(keep, skel.origin), m = thin.length / 2;
  const leg = { ...rail, track: keep, services: undefined, features: [{ id: 't', kind: 'tunnel' as const, name: 'T', from: m - 500, to: m + 500 }] };
  const route = { ...skel, legs: skel.legs.map(l => (l === rail ? leg : l)) };
  // a hill 40 m high over the middle
  const hill = (lat: number, lon: number) => { const q = toXZ(lat, lon, skel.origin), n = thin.nearest(q.x, q.z); return 60 + 40 * Math.max(0, 1 - Math.abs(n.s - m) / 700); };
  const g = tier0Ground(route, { at: hill, tiles: 1, failed: 0 }), h = new Heights(g.data, route);
  const c = thin.at(m), y = h.rail.level(c.x, c.z);
  assert.ok(h.heightAt(c.x, c.z) > y + 5, `over the bore's middle the ground ${h.heightAt(c.x, c.z).toFixed(1)} stands well above the rail ${y.toFixed(1)}`);
  // and outside the tunnel the formation is still cut
  const o = thin.at(m - 560);
  assert.ok(h.heightAt(o.x, o.z) <= h.rail.level(o.x, o.z) - 0.5, 'by the mouth the formation is cut');
});

test('one-way streets and traffic lights: written by the tools as M and S lines, read back by the page', async () => {
  // @ts-expect-error (plain Node tooling, no types)
  const j = await import('../tools/line/junctions.mjs');
  const F = (x: number, z: number): [number, number] => [x, z];
  const ways = [
    { tags: { highway: 'residential', oneway: '-1' }, pts: [F(100, 100), F(300, 100)], keys: ['a', 'b'] },
    { tags: { highway: 'primary', junction: 'roundabout' }, pts: [F(400, 400), F(420, 420), F(400, 440)], keys: ['c', 'd', 'e'] },
    { tags: { highway: 'tertiary', junction: 'roundabout', oneway: 'no' }, pts: [F(500, 500), F(600, 500)], keys: ['f', 'g'] },
    { tags: { highway: 'secondary', 'oneway:bus': 'yes' }, pts: [F(700, 700), F(800, 700)], keys: ['h', 'i'] },
  ];
  const nodes = [{ tags: { highway: 'traffic_signals' }, p: F(300, 100), key: 'b' }, { tags: { crossing: 'traffic_signals' }, p: F(420, 420), key: 'd' }, { tags: { highway: 'traffic_signals' }, p: F(50, 50), key: 'z' }];
  const { streets, signals } = j.squareStreets(ways, nodes, 0, 0);
  assert.deepEqual(streets.map((r: { ow?: 1 }) => r.ow ?? 0), [1, 1, 0, 0], 'oneway=-1 and a roundabout one-way; oneway=no and oneway:bus not');
  assert.deepEqual(streets[0].pts[0], [300, 100], 'oneway=-1 reversed: its points run with the traffic');
  assert.equal(signals.length, 2, 'the lights on streets, not one on no street');
  const text = [JSON.stringify({ v: 3, square: '0_0' }), ...streets.map((r: unknown) => j.streetLine(r, 0, 0)), j.signalLine(signals, 0, 0)].join('\n') + '\n';
  const sq = decodeWorld('0_0', text);
  assert.deepEqual(sq.cover.map(c => [c.cls, c.ow ?? 0]), [['r', 1], ['r', 1], ['r', 0], ['r', 0]]);
  assert.deepEqual([...sq.cover[0]!.pts.slice(0, 4)], [300, 100, 100, 100]);
  assert.deepEqual([...(sq.signals ?? [])], [300, 100, 420, 420]);
});

test('where nothing grows: water, the sea and a beach are bare, an island in the sea and a field are not', async () => {
  const { bareIndex, bareIn } = await import('../src/render/world/bare.ts');
  const box = (cls: string, x0: number, z0: number, x1: number, z1: number) => ({ cls, w: 0, pts: Float32Array.from([x0, z0, x1, z0, x1, z1, x0, z1]) });
  const b = bareIndex({ cover: [box('u', 0, 0, 1000, 400), box('l', 100, 100, 200, 200), box('n', 0, 400, 1000, 450), box('a', 500, 700, 560, 760), box('f', 0, 450, 1000, 1000)] });
  assert.equal(bareIn(b, 600, 200), true, 'the sea');
  assert.equal(bareIn(b, 150, 150), false, 'an island in it');
  assert.equal(bareIn(b, 300, 420), true, 'the beach');
  assert.equal(bareIn(b, 530, 730), true, 'a pond');
  assert.equal(bareIn(b, 300, 800), false, 'a field');
});
