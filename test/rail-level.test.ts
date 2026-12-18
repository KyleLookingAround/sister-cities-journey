// RailLine (src/render/terrain.ts) finds a cell's nearest stretches of line ring by ring from a grid of its segments;
// its answers must be exactly those of measuring every segment, as it did until 14 December (the reference below): the
// level and the distance at every point, at the legs' ends and where legs meet, with the rail added in stages as the
// streaming adds it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RailLine, type TerrainData } from '../src/render/terrain.ts';

type Rail = TerrainData['rail'];
/** RailLine as it was: every segment measured for each cell asked for. */
class Eager {
  private xs = new Float64Array(0); private zs = new Float64Array(0); private ys = new Float64Array(0); private last = new Uint8Array(0);
  private cells = new Map<number, Int32Array>(); private near = new Map<number, number>(); private static CELL = 200; private t = 0;
  constructor(rail: Rail) { this.add(rail); }
  add(rail: Rail): void {
    const was = this.xs.length, n = was + rail.reduce((s, r) => s + r.xyz.length / 3, 0); if (n === was) return;
    const grow = <T extends Float64Array | Uint8Array>(a: T, b: T): T => { b.set(a); return b; };
    this.xs = grow(this.xs, new Float64Array(n)); this.zs = grow(this.zs, new Float64Array(n)); this.ys = grow(this.ys, new Float64Array(n)); this.last = grow(this.last, new Uint8Array(n));
    let k = was, x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const r of rail) { if (!r.xyz.length) continue; for (let q = 0; q < r.xyz.length; q += 3, k++) { this.xs[k] = r.xyz[q]! / 10; this.zs[k] = r.xyz[q + 1]! / 10; this.ys[k] = r.xyz[q + 2]! / 100; x0 = Math.min(x0, this.xs[k]!); x1 = Math.max(x1, this.xs[k]!); z0 = Math.min(z0, this.zs[k]!); z1 = Math.max(z1, this.zs[k]!); } this.last[k - 1] = 1; }
    const C = Eager.CELL, half = C * Math.SQRT1_2;
    for (const [key, m] of this.near) {
      const i = Math.floor(key / 10000) - 5000, j = key % 10000 - 5000, cx = (i + 0.5) * C, cz = (j + 0.5) * C;
      if (Math.hypot(Math.max(x0 - cx, 0, cx - x1), Math.max(z0 - cz, 0, cz - z1)) <= m + 2 * half) { this.cells.delete(key); this.near.delete(key); }
    }
  }
  private d2(k: number, x: number, z: number): number {
    const ax = this.xs[k]!, az = this.zs[k]!, ex = this.xs[k + 1]! - ax, ez = this.zs[k + 1]! - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1e-9)));
    this.t = t; return (ax + ex * t - x) ** 2 + (az + ez * t - z) ** 2;
  }
  private list(i: number, j: number): Int32Array {
    const key = (i + 5000) * 10000 + (j + 5000); let l = this.cells.get(key); if (l) return l;
    const C = Eager.CELL, cx = (i + 0.5) * C, cz = (j + 0.5) * C, half = C * Math.SQRT1_2, n = this.xs.length;
    let m = Infinity; const d = new Float64Array(n);
    for (let k = 0; k < n - 1; k++) { if (this.last[k]) { d[k] = Infinity; continue; } d[k] = Math.sqrt(this.d2(k, cx, cz)); if (d[k]! < m) m = d[k]!; }
    const out: number[] = []; for (let k = 0; k < n - 1; k++) if (d[k]! <= m + 2 * half) out.push(k);
    l = Int32Array.from(out); this.cells.set(key, l); this.near.set(key, m); return l;
  }
  level(x: number, z: number): number {
    if (this.xs.length < 2) return this.ys[0] ?? 0;
    const l = this.list(Math.floor(x / Eager.CELL), Math.floor(z / Eager.CELL));
    let best = Infinity, bk = 0, bt = 0;
    for (let q = 0; q < l.length; q++) { const k = l[q]!, d = this.d2(k, x, z); if (d < best) { best = d; bk = k; bt = this.t; } }
    return this.ys[bk]! + (this.ys[bk + 1]! - this.ys[bk]!) * bt;
  }
  distance(x: number, z: number): number {
    const l = this.list(Math.floor(x / Eager.CELL), Math.floor(z / Eager.CELL));
    let best = Infinity; for (let q = 0; q < l.length; q++) best = Math.min(best, this.d2(l[q]!, x, z));
    return Math.sqrt(best);
  }
}

function lcg(seed: number): () => number { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32; }; }

/** Legs of rail (x, z in decimetres, level in centimetres, every ~10 m) from the seed: a long main line, branches leaving
 *  it at its own points (junctions), and lines elsewhere, some crossing it. */
function railFrom(seed: number): { legs: Rail; ends: [number, number][] } {
  const r = lcg(seed), legs: Rail = [], ends: [number, number][] = [];
  const leg = (x: number, z: number, h: number, n: number, y0: number, name: string) => {
    const xyz: number[] = []; let y = y0;
    for (let k = 0; k < n; k++) { xyz.push(Math.round(x * 10), Math.round(z * 10), Math.round(y * 100)); h += (r() - 0.5) * 0.06; x += Math.cos(h) * 10; z += Math.sin(h) * 10; y += (r() - 0.5) * 0.4; }
    legs.push({ leg: name, step: 10, xyz }); ends.push([xyz[0]! / 10, xyz[1]! / 10], [xyz.at(-3)! / 10, xyz.at(-2)! / 10]);
    return xyz;
  };
  const main = leg((r() - 0.5) * 4000, (r() - 0.5) * 4000, r() * 6.28, 1500, 50, 'main');
  for (let b = 0; b < 4; b++) { const k = Math.floor(r() * 1400) * 3; leg(main[k]! / 10, main[k + 1]! / 10, r() * 6.28, 100 + Math.floor(r() * 300), main[k + 2]! / 100, `branch${b}`); }
  for (let o = 0; o < 3; o++) leg((r() - 0.5) * 20000, (r() - 0.5) * 20000, r() * 6.28, 200 + Math.floor(r() * 400), 20 + r() * 100, `other${o}`);
  return { legs, ends };
}

for (const seed of [3, 11, 58, 1234]) {
  test(`RailLine answers as measuring every segment did (seed ${seed}), the rail added in stages`, () => {
    const { legs, ends } = railFrom(seed), r = lcg(seed * 7 + 1);
    // (added as the streaming adds it: a first part, then the rest in two goes, asked about between)
    const cut = [1, 3, legs.length];
    const a = new Eager(legs.slice(0, cut[0])), b = new RailLine(legs.slice(0, cut[0]));
    const ask = (n: number) => {
      for (let q = 0; q < n; q++) {
        let x: number, z: number;
        const pick = r();
        if (pick < 0.3) { const e = ends[Math.floor(r() * ends.length)]!; x = e[0] + (r() - 0.5) * 60; z = e[1] + (r() - 0.5) * 60; }
        else if (pick < 0.85) { const l = legs[Math.floor(r() * legs.length)]!.xyz, k = Math.floor(r() * (l.length / 3)) * 3; x = l[k]! / 10 + (r() - 0.5) * 800; z = l[k + 1]! / 10 + (r() - 0.5) * 800; }
        else { x = (r() - 0.5) * 120000; z = (r() - 0.5) * 120000; }
        assert.equal(b.level(x, z), a.level(x, z), `level at (${x}, ${z})`);
        assert.equal(b.distance(x, z), a.distance(x, z), `distance at (${x}, ${z})`);
      }
    };
    ask(3000);
    for (let s = 1; s < cut.length; s++) { const more = legs.slice(cut[s - 1], cut[s]); a.add(more); b.add(more); ask(3000); }
  });
}

test('RailLine with no rail, and with one point', () => {
  const a = new Eager([]), b = new RailLine([]);
  assert.equal(b.level(5, 5), a.level(5, 5)); assert.equal(b.distance(5, 5), a.distance(5, 5));
  const one: Rail = [{ leg: 'x', step: 10, xyz: [100, 200, 4200] }];
  assert.equal(new RailLine(one).level(0, 0), new Eager(one).level(0, 0));
});

test('RailLine with a reach answers none where no rail in yet is near, not the nearest rail kilometres off', () => {
  // two stretches of one line 5 km apart, the second streamed in later; a point by the second asked before it's in
  const at = (x0: number, y: number): Rail[number] => ({ leg: 'a', step: 10, xyz: Array.from({ length: 11 }, (_, k) => [(x0 + k * 10) * 10, 0, y * 100]).flat() });
  const r = new RailLine([at(0, 32.26)]);
  assert.equal(r.level(5050, 5), 32.26, 'without a reach: the nearest rail in, however far (as the world draws it)');
  assert.ok(Number.isNaN(r.level(5050, 5, 30)), 'with a reach: none, the stretch not in yet');
  assert.ok(Math.abs(r.level(50, 5, 30) - 32.26) < 1e-9, 'by the rail in: its level');
  r.add([at(5000, 45.7)]);
  assert.ok(Math.abs(r.level(5050, 5, 30) - 45.7) < 1e-9, 'once its stretch is in: its own level');
  assert.ok(Number.isNaN(r.level(2500, 400, 30)), 'between them, far from both: none');
  assert.ok(Number.isNaN(new RailLine([]).level(0, 0, 30)), 'no rail at all: none');
});
