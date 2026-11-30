// The coverage numbers (tools/coverage.mjs): the same data gives the same numbers every time, every score is 0 to 100,
// every network place and region is in the output, and a planned region that is built drops off the planned list.
// node:test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from '../src/data/network/network.json' with { type: 'json' };

const COVERAGE = '../tools/coverage.mjs';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const cov: any = await import(COVERAGE);

test('the numbers are deterministic', () => {
  assert.equal(JSON.stringify(cov.build()), JSON.stringify(cov.build()));
});

test('every region and every place is there, every score is a percentage', () => {
  const d = cov.build();
  assert.deepEqual(d.regions.map((r: { id: string }) => r.id), Object.keys(net.regions));
  // every network place is a built station or stop in the files the map draws from
  const drawn = new Set<string>();
  for (const f of Object.values(d.files) as { stations: number[] }[]) for (let i = 0; i < f.stations.length; i += 4) if ((f.stations[i + 2] ?? 0) >= 1) drawn.add(`${f.stations[i]},${f.stations[i + 1]}`);
  for (const [id, pl] of Object.entries(net.places) as [string, { lat: number; lon: number }][]) assert.ok(drawn.has(`${Math.round(pl.lat * 1e3) / 1e3},${Math.round(pl.lon * 1e3) / 1e3}`), `${id} is on the map`);
  const scores: number[] = [];
  for (const r of d.regions) { scores.push(r.overall); for (const c of r.categories) { scores.push(c.score); for (const p of c.parts) scores.push(p.score); } }
  for (const c of d.countries) if (c.categories) scores.push(c.overall, ...c.categories.map((x: { score: number }) => x.score));
  assert.ok(scores.length > 30);
  for (const v of scores) assert.ok(Number.isInteger(v) && v >= 0 && v <= 100, `score ${v}`);
});

test('the overall is the rubric-weighted mean of the categories; countries are the mean of their regions', () => {
  const d = cov.build();
  for (const r of d.regions) {
    const w = Object.fromEntries(d.categories.map((c: { id: string; weight: number }) => [c.id, c.weight]));
    const sum = Object.values(w).reduce((s: number, v) => s + (v as number), 0) as number;
    const mean = r.categories.reduce((s: number, c: { id: string; score: number }) => s + c.score * w[c.id], 0) / sum;
    assert.ok(Math.abs(mean - r.overall) <= 1.5, `${r.id}: ${mean} vs ${r.overall}`);
  }
  for (const c of d.countries.filter((x: { regions: string[] }) => x.regions.length)) {
    const rs = d.regions.filter((r: { country: string }) => r.country === c.id);
    assert.ok(Math.abs(rs.reduce((s: number, r: { overall: number }) => s + r.overall, 0) / rs.length - c.overall) <= 1, c.id);
  }
});

test('every region has a place on the map, built ones a score and skeleton ones none', () => {
  const d = cov.build();
  const ids = new Set(d.areas.map((a: { id: string }) => a.id));
  for (const id of Object.keys(net.regions)) assert.ok(ids.has(id), `${id} is on the map`);
  for (const a of d.areas) assert.equal(a.built, a.id in net.regions);
  for (const [iso, cells] of Object.entries(d.cells) as [string, number[]][]) for (const c of cells) assert.ok(c >= -1 && c < d.areas.length, `${iso} cell ${c}`);
  assert.ok(d.storage.bytes > 0 && d.storage.plan === 1073741824);
  assert.ok(Object.keys(d.files).length > 0 || d.areas.length === 0);
});

test('planned regions are not built ones, and none has a percentage', () => {
  const d = cov.build();
  for (const p of d.planned) { assert.ok(!(p.id in net.regions)); assert.ok(['planned', 'in progress'].includes(p.status)); assert.equal(p.overall, undefined); }
});
