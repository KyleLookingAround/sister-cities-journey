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
  assert.deepEqual(d.places.map((p: { id: string }) => p.id).sort(), Object.keys(net.places).sort());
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

test('planned regions are not built ones, and none has a percentage', () => {
  const d = cov.build();
  for (const p of d.planned) { assert.ok(!(p.id in net.regions)); assert.ok(['planned', 'in progress'].includes(p.status)); assert.equal(p.overall, undefined); }
});
