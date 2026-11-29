// The world's data reads back right: the terrain tiles and the rail level (src/render/terrain.ts), and the world squares
// (src/render/buildings.ts), from the files tools/lidar-to-terrain.mjs and tools/osm-to-world.mjs write.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { BASE, decodeGrid, Heights } from '../src/render/terrain.ts';
import { decodeWorld, SQUARE } from '../src/render/buildings.ts';
import { toXZ } from '../src/sim/geo.ts';
import route from '../src/data/routes/stockport-piccadilly.json' with { type: 'json' };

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
  const h = new Heights();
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
  const h = new Heights();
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
  const pts = leg.track as [number, number][];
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
