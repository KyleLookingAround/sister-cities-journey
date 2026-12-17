// Where a point is along a skeleton leg's track (src/sim/network.ts, alongOf, which coverStations uses): its segments
// filed by 60 m cells, a point looking only at its cell and the eight round it; the answer must be measuring every
// segment's, within 60 m or none, of segments as near the first in the track's order, near the track, far off and on it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alongOf } from '../src/sim/network.ts';

function lcg(seed: number): () => number { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32; }; }

/** Every segment measured, as coverStations did with 200 m cells before 16 December (the same projection). */
function every(track: [number, number][]): (q: [number, number]) => number | null {
  const R = 6371000, rad = Math.PI / 180, lat0 = track[0]![0], k = Math.cos(lat0 * rad) * R * rad;
  const xy = (q: [number, number]): [number, number] => [(q[1] - track[0]![1]) * k, (q[0] - lat0) * R * rad];
  const T = track.map(xy), S: number[] = [0];
  for (let i = 1; i < T.length; i++) S.push(S[i - 1]! + Math.hypot(T[i]![0] - T[i - 1]![0], T[i]![1] - T[i - 1]![1]));
  return q => {
    const [x, y] = xy(q); let best: number | null = null, bd = 60;
    for (let i = 1; i < T.length; i++) {
      const [ax, ay] = T[i - 1]!, [bx, by] = T[i]!, dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2));
      const d = Math.hypot(ax + dx * t - x, ay + dy * t - y); if (d < bd) { bd = d; best = S[i - 1]! + Math.sqrt(L2) * t; }
    }
    return best;
  };
}

test('alongOf answers as measuring every segment', () => {
  for (const seed of [1, 5, 42, 2026]) {
    const r = lcg(seed), track: [number, number][] = [];
    let lat = 50 + r() * 6, lon = -4 + r() * 4, h = r() * 6.28;
    // a wandering line with short and long segments, doubling back once (segments near each other: ties and near-ties)
    for (let k = 0; k < 600; k++) { track.push([lat, lon]); if (k === 300) h += Math.PI * 0.97; h += (r() - 0.5) * 0.3; const step = (k % 7 ? 15 : 400) * (0.5 + r()); lat += Math.sin(h) * step / 111000; lon += Math.cos(h) * step / (111000 * Math.cos(lat * Math.PI / 180)); }
    const a = alongOf(track), b = every(track);
    let near = 0;
    for (let n = 0; n < 6000; n++) {
      const p = track[Math.floor(r() * track.length)]!, off = (n % 3 === 0 ? 0 : (r() - 0.5) * (n % 3 === 1 ? 0.0012 : 0.004));
      const q: [number, number] = n % 11 === 0 ? p : [p[0] + off, p[1] + (r() - 0.5) * 0.0015];
      const x = a(q), y = b(q); if (y !== null) near++;
      assert.equal(x, y, `seed ${seed} at ${q}`);
    }
    assert.ok(near > 1000, `seed ${seed}: ${near} near the track`);
  }
});
