// The culture packs a journey fetches (src/sim/packs.ts packsMeeting, src/app/packs.ts): only those its stops and the
// stretches between them meet, and leaving the rest out never changes which packs a point of the journey gets.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chainAt, packsMeeting, type Packs, type LatLon } from '../src/sim/packs.ts';

const TOOL = '../tools/packs-index.mjs';
const tool: any = await import(TOOL);
const { packs: index } = tool.index();
const ALL: Packs = Object.fromEntries(Object.keys(index).map(k => [k, JSON.parse(readFileSync(new URL(`../src/data/packs/${k}.json`, import.meta.url), 'utf8'))]));
const places = JSON.parse(readFileSync(new URL('../src/data/network/network.json', import.meta.url), 'utf8')).places as Record<string, LatLon>;
const ids = Object.keys(places).sort();

test('a journey gets the same packs at every point from only the packs it meets', () => {
  let n = 0, s = 7;
  const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let k = 0; k < 120; k++) {
    // a journey of two to four stops picked from the network (some far apart: a long line with no stop between)
    const stops = Array.from({ length: 2 + Math.floor(rnd() * 3) }, () => ids[Math.floor(rnd() * ids.length)]!);
    const route = Object.fromEntries(stops.map(id => [id, places[id]!]));
    const some = Object.fromEntries(packsMeeting(index, route).map(k => [k, ALL[k]!]));
    const pts = Object.entries(route);
    for (let i = 0; i < pts.length; i++) {
      const [id, a] = pts[i]!, b = pts[i + 1]?.[1] ?? a;
      assert.deepEqual(chainAt(some, a, id), chainAt(ALL, a, id), `at ${id}`);
      for (let f = 0.1; f < 1; f += 0.2) { const p = { lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f }; assert.deepEqual(chainAt(some, p), chainAt(ALL, p), `${stops.join('-')} at ${f.toFixed(1)}`); n++; }
    }
  }
  assert.ok(n > 300, `${n} points`);
});

test('Stockport to Piccadilly fetches the English packs, not the Alps\'', () => {
  const got = packsMeeting(index, { stockport: places.stockport!, piccadilly: places.piccadilly! });
  assert.ok(got.includes('gb') && got.some(k => k.startsWith('gb/')), got.join(' '));
  assert.ok(!got.some(k => /^(ch|at|de|fr|it)(\/|$)/.test(k)), got.join(' '));
  assert.ok(got.length < Object.keys(index).length / 2, `${got.length} of ${Object.keys(index).length}`);
});
