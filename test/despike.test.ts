// A line's track that runs out and back on itself where no train turns is cut at its base; one a train turns at, a call
// at its tip, stays (src/sim/skeleton.ts despike, applied by tools/build-network.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { despike } from '../src/sim/skeleton.ts';

// (points metres east and north of 50° N, 0° E, as [lat, lon])
const k = Math.cos(50 * Math.PI / 180) * 111320, m = (x: number, y: number): [number, number] => [50 + y / 111320, x / k];

/** A line east through a station at x = 0, with a stub off it at x = 500 out to the north and back (the track's way
 *  through the relation from a node on a siding), and its calls' indices. */
function withStub(): { pts: [number, number][]; base: number; tip: number; end: number } {
  const pts: [number, number][] = [];
  for (let x = -1000; x <= 500; x += 20) pts.push(m(x, 0));
  const base = pts.length - 1;
  for (let y = 20; y <= 600; y += 20) pts.push(m(500, y));
  const tip = pts.length - 1;
  for (let y = 580; y >= 0; y -= 20) pts.push(m(500 + 1, y));
  for (let x = 520; x <= 2000; x += 20) pts.push(m(x, 0));
  return { pts, base, tip, end: pts.length - 1 };
}

test('a stub the track runs out and back along with no call in it is cut at its base', () => {
  const { pts, tip, end } = withStub();
  const keep = despike(pts, [0, 50, end]);
  assert.ok(!keep.includes(tip), 'the tip is cut');
  assert.ok(keep.includes(0) && keep.includes(50) && keep.includes(end), 'every call is kept');
  const ys = keep.map(i => (pts[i]![0] - 50) * 111320);
  assert.ok(Math.max(...ys) < 25, `the track stays on the line, ${Math.max(...ys).toFixed(0)} m off it at most`);
  // (no gap where it's cut, and the kept points in order)
  const gap = Math.max(...keep.slice(1).map((i, j) => Math.hypot((pts[i]![0] - pts[keep[j]!]![0]) * 111320, (pts[i]![1] - pts[keep[j]!]![1]) * k)));
  assert.ok(gap < 60, `${gap.toFixed(0)} m across the cut`);
  assert.deepEqual(keep, [...keep].sort((a, b) => a - b));
});

test('a call at the tip is a train turning there: its track stays as it is', () => {
  const { pts, tip, end } = withStub();
  assert.equal(despike(pts, [0, tip, end]).length, pts.length);
});

test('a straight track and a gentle curve are left alone', () => {
  const pts: [number, number][] = []; for (let a = 0; a <= 90; a += 2) pts.push(m(1000 * Math.cos(a * Math.PI / 180), 1000 * Math.sin(a * Math.PI / 180)));
  assert.equal(despike(pts, [0, pts.length - 1]).length, pts.length);
});
