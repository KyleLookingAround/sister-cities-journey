// The world squares' writer (src/world/build/format.ts) against the page's reader (decodeWorld): every line read back
// as written, to the format's steps.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { areaLine, boundLine, bridgeLine, chimneyLine, coastLine, gateLine, hedgeLine, otherLine, piecesText, signalLine, streetLine, treeLine, waterwayLine } from '../src/world/build/format.ts';
import { clipLine, clipRing, minRect, ringArea, simplifyRing } from '../src/world/build/geometry.ts';
import { decodeWorld } from '../src/render/world/tiles.ts';

const near = (a: number, b: number, tol: number, what: string) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} against ${b}`);

test('a square written by the builder reads back as written', () => {
  const si = 3, sj = -41, X = si * 1000, Z = sj * 1000;
  const ring: [number, number][] = [[X + 100, Z + 100], [X + 130, Z + 100], [X + 130, Z + 112], [X + 100, Z + 112]];
  const lshape: [number, number][] = [[X + 200, Z + 200], [X + 240, Z + 200], [X + 240, Z + 210], [X + 215, Z + 210], [X + 215, Z + 240], [X + 200, Z + 240]];
  const base = { ring, fill: 1, roof: 'p', wall: 'b', top: 'l', flags: 5, kind: 't' };
  const pieces = [
    { ...base, rect: { x: X + 115, z: Z + 106, w: 30, d: 12, yaw: 0.3 }, h: 6, lift: 0, rise: 0 },
    { ...base, rect: { x: X + 415, z: Z + 606, w: 20, d: 10, yaw: 2.9 }, h: 9.5, lift: 3, rise: 2.4, kind: 'a' },
    { ...base, ring: lshape, fill: 0.6, rect: minRect(lshape), h: 12, lift: 1, rise: 0, roof: 'f', wall: 'c', top: 'f', kind: 'i' },
  ];
  const street: [number, number][] = [[X - 15, Z + 500], [X + 300, Z + 520], [X + 310, Z + 900], [X + 1015, Z + 905]];
  const text = [JSON.stringify({ v: 3, square: `${si}_${sj}` }), piecesText(pieces, si, sj),
    treeLine([{ x: X + 10, z: Z + 990, h: 12.5, r: 4.2 }], si, sj), chimneyLine([{ x: X + 120, z: Z + 104, h: 1.5, r: 0.4 }], si, sj),
    areaLine('f', ring, si, sj), streetLine({ w: 8, pts: street, ow: 1 }, si, sj), signalLine([[X + 300, Z + 520]], si, sj),
    hedgeLine({ h: 1.8, pts: street }, si, sj), boundLine({ kind: 'w', h: 1.2, pts: street }, si, sj), gateLine({ kind: 'k', x: X + 50, z: Z + 60, yaw: 1 }, si, sj),
    bridgeLine({ w: 9, layer: 1, pts: street }, si, sj), otherLine({ kind: 'r', w: 8, layer: 2, pts: street }, si, sj),
    waterwayLine({ kind: 'c', w: 10, pts: street }, si, sj), coastLine({ kind: 'w', w: 4, pts: street }, si, sj)].join('\n');
  const sq = decodeWorld(`${si}_${sj}`, text);
  assert.equal(sq.pieces.length, 3);
  const [p0, p1, p2] = sq.pieces as [typeof sq.pieces[0], typeof sq.pieces[0], typeof sq.pieces[0]];
  near(p0.x, X + 115, 0.25, 'x'); near(p0.z, Z + 106, 0.25, 'z'); near(p0.w, 30, 0.1, 'w'); near(p0.yaw, 0.3, 0.001, 'yaw'); near(p0.h, 6, 0.1, 'h');
  assert.deepEqual([p0.roof, p0.wall, p0.top, p0.flags, p0.kind], ['p', 'b', 'l', 5, 't']);
  near(p1.lift, 3, 0.1, 'lift'); near(p1.rise, 2.4, 0.1, 'rise'); assert.equal(p1.kind, 'a');
  assert.ok(p2.ring && p2.ring.length === lshape.length * 2, 'an outline as its ring'); near(p2.lift, 1, 0.1, 'outline lift'); assert.equal(p2.wall, 'c');
  near(sq.trees[0]!, X + 10, 0.63, 'tree x'); near(sq.trees[1]!, Z + 990, 0.63, 'tree z'); near(sq.trees[2]!, 12.5, 0.25, 'tree h');
  near(sq.chimneys[2]!, 1.5, 0.05, 'chimney h');
  const road = sq.cover.find(c => c.cls === 'r')!; assert.equal(road.ow, 1); near(road.w, 8, 0.25, 'street width');
  for (let q = 0; q < street.length; q++) { near(road.pts[q * 2]!, street[q]![0], 0.5, 'street x'); near(road.pts[q * 2 + 1]!, street[q]![1], 0.5, 'street z'); }
  assert.equal(sq.cover.find(c => c.cls === 'f')!.pts.length, 8);
  near(sq.signals![0]!, X + 300, 0.25, 'signal');
  near(sq.hedges[0]!.h, 1.8, 0.05, 'hedge'); assert.equal(sq.bounds![0]!.kind, 'w');
  near(sq.gates![0]!.yaw, 1, Math.PI / 90, 'gate'); near(sq.gates![0]!.x, X + 50, 0.25, 'gate x');
  assert.equal(sq.bridges![0]!.layer, 1); assert.equal(sq.others![0]!.layer, 2); assert.equal(sq.waterways![0]!.kind, 'c'); assert.equal(sq.coast![0]!.kind, 'w');
});

test("the builder's geometry: rectangles, rings and clipping", () => {
  const sq: [number, number][] = [[0, 0], [10, 0], [10, 4], [0, 4]];
  assert.equal(ringArea(sq), 40);
  const r = minRect([[0, 0], [10, 10], [11, 9], [1, -1]]);
  near(r.w, Math.hypot(10, 10), 0.01, 'long side'); near(r.d, Math.SQRT2, 0.01, 'short side'); near(r.yaw, Math.PI / 4, 0.01, 'yaw');
  assert.equal(simplifyRing([[0, 0], [5, 0.01], [10, 0], [10, 4], [0, 4]], 0.4).length, 4, 'a straight point dropped, the corners kept');
  assert.equal(clipRing(sq, 5, -1, 20, 20).length, 4);
  assert.deepEqual(clipLine([[-5, 2], [15, 2]], 0, 0, 10, 10), [[[0, 2], [10, 2]]]);
});
