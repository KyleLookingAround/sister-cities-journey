// trackDistance (src/render/device/square.ts) makes its 100 m cells a tile at a time as points are asked for; the answers
// must be exactly those of filing every segment up front, as it did until 14 December (the reference below), at every
// point: near and far, either side of zero, and asked for in any order.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { trackDistance } from '../src/render/device/square.ts';

type P = { x: number; z: number };
/** The eager index as it was: every segment filed under every 100 m cell within `reach` of it, up front. */
function eager(tracks: P[][], reach = 320): (x: number, z: number) => number {
  const C = 100, cells = new Map<number, number[]>(), key = (i: number, j: number) => (i + 30000) * 60000 + (j + 30000);
  for (const t of tracks) for (let q = 1; q < t.length; q++) {
    const a = t[q - 1]!, b = t[q]!;
    for (let i = Math.floor((Math.min(a.x, b.x) - reach) / C); i <= Math.floor((Math.max(a.x, b.x) + reach) / C); i++)
      for (let j = Math.floor((Math.min(a.z, b.z) - reach) / C); j <= Math.floor((Math.max(a.z, b.z) + reach) / C); j++) {
        const k = key(i, j); let c = cells.get(k); if (!c) { c = []; cells.set(k, c); } c.push(a.x, a.z, b.x, b.z);
      }
  }
  return (x, z) => {
    const c = cells.get(key(Math.floor(x / C), Math.floor(z / C))); if (!c) return Infinity;
    let best = Infinity;
    for (let k = 0; k < c.length; k += 4) {
      const ax = c[k]!, az = c[k + 1]!, dx = c[k + 2]! - ax, dz = c[k + 3]! - az, L = dx * dx + dz * dz;
      const t = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L)) : 0, d = Math.hypot(x - ax - t * dx, z - az - t * dz);
      if (d < best) best = d;
    }
    return best;
  };
}

/** A seeded number in [0, 1) (the test's own, so its tracks are the same every run). */
function lcg(seed: number): () => number { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32; }; }

/** Wandering tracks: a long one across tens of km (as a skeleton journey's), and short ones about, from the seed. */
function tracksFrom(seed: number): P[][] {
  const r = lcg(seed), out: P[][] = [];
  for (let n = 0; n < 6; n++) {
    let x = (r() - 0.5) * 40000, z = (r() - 0.5) * 40000, h = r() * Math.PI * 2; const t: P[] = [{ x, z }];
    const steps = n === 0 ? 2000 : 20 + Math.floor(r() * 200);
    for (let k = 0; k < steps; k++) { h += (r() - 0.5) * 0.4; const len = 5 + r() * 120; x += Math.cos(h) * len; z += Math.sin(h) * len; t.push({ x, z }); }
    out.push(t);
  }
  // (and a point repeated, a zero-length segment)
  out[1]!.push({ ...out[1]!.at(-1)! });
  return out;
}

for (const [seed, reach] of [[1, 320], [7, 320], [42, 1200], [99, 60]] as const) {
  test(`trackDistance answers as the eager index did (seed ${seed}, reach ${reach} m)`, () => {
    const tracks = tracksFrom(seed), a = eager(tracks, reach), b = trackDistance(tracks, reach), r = lcg(seed * 31 + 5);
    let near = 0;
    for (let k = 0; k < 20000; k++) {
      // a point near a track's point (most) or anywhere in the area, asked for in no order
      const t = tracks[Math.floor(r() * tracks.length)]!, p = t[Math.floor(r() * t.length)]!;
      const [x, z] = r() < 0.8 ? [p.x + (r() - 0.5) * 3 * reach, p.z + (r() - 0.5) * 3 * reach] : [(r() - 0.5) * 120000, (r() - 0.5) * 120000];
      const want = a(x, z), got = b(x, z);
      if (Number.isFinite(want)) near++;
      assert.equal(got, want, `at (${x}, ${z})`);
    }
    assert.ok(near > 5000, `${near} points near a track`);
  });
}

test('trackDistance with no tracks is Infinity everywhere', () => {
  const d = trackDistance([]);
  assert.equal(d(0, 0), Infinity); assert.equal(d(-12345, 67890), Infinity);
});
