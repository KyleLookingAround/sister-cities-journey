// The rail's gradient kept to what the line can climb (tools/line/grade.mjs): a profile within the cap untouched, a dip
// or a hill out and back taken straight across, a step spread into one even ramp, a terminus read at the street under
// its deck at the line's level; and the built lines' levels as the rule leaves them (a second run changes nothing).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
// @ts-expect-error: plain Node, no types
import { capGrade, capOf, GRADE } from '../tools/line/grade.mjs';

const steepest = (ys: Float64Array, step: number) => { let g = 0; for (let k = 1; k < ys.length; k++) g = Math.max(g, Math.abs(ys[k]! - ys[k - 1]!) / step); return g; };
const line = (n: number, f: (k: number) => number) => Float64Array.from({ length: n }, (_, k) => f(k));

test('a profile within the cap is untouched', () => {
  const ys = line(200, k => 50 + k * 10 * 0.02);
  assert.deepEqual([...capGrade(ys, 10, GRADE.rail)], [...ys]);
});

test('a road under a bridge read as the rail, and a hill over a covered way: straight across', () => {
  const dip = line(200, k => (k >= 100 && k < 110 ? 39 : 49.5)), hill = line(200, k => (k >= 100 && k < 125 ? 8 + Math.min(k - 100, 125 - k) * 0.7 : 8));
  for (const ys of [dip, hill]) {
    const out = capGrade(ys, 10, GRADE.rail);
    assert.ok(steepest(out, 10) <= GRADE.rail + 1e-9, `${steepest(out, 10)}`);
    assert.ok(Math.abs(out[105]! - ys[0]!) < 0.2, `${out[105]} against ${ys[0]}`);
  }
});

test('a step in the middle of a line is spread into a ramp within the cap', () => {
  const ys = line(300, k => (k < 150 ? 40 : 48)), out = capGrade(ys, 10, GRADE.rail);
  assert.ok(steepest(out, 10) <= GRADE.rail + 1e-9);
  assert.ok(Math.abs(out[0]! - 40) < 0.1 && Math.abs(out[299]! - 48) < 0.1);
});

test('a terminus read at the street under its deck takes the line\'s level', () => {
  // (Piccadilly's: 40.8 at the buffers, 48.7 from 300 m on)
  const ys = line(100, k => (k < 28 ? 40.8 : 48.7)), out = capGrade(ys, 10, GRADE.rail);
  assert.ok(Math.abs(out[0]! - 48.7) < 0.1, `${out[0]}`);
});

test('the cap is the line\'s own: a tram and a mountain line climb harder, a rack or suspension line isn\'t capped', () => {
  const flat = line(500, () => 0), steep = line(500, k => k * 10 * 0.07);
  assert.equal(capOf({ mode: 'tram', features: [] }, flat, 10), GRADE.tram);
  assert.ok(capOf({ features: [] }, steep, 10) >= 0.07);
  assert.equal(capOf({ features: [{ kind: 'rack' }] }, flat, 10), null);
  assert.equal(capOf({ mode: 'suspended', features: [] }, flat, 10), null);
});

test('the built lines\' rail levels are as the rule leaves them: a second run changes nothing', () => {
  const out = execFileSync('node', [new URL('../tools/line/grade.mjs', import.meta.url).pathname], { encoding: 'utf8' });
  assert.match(out, / 0 with their level changed/, out.split('\n').slice(0, 4).join('\n'));
  assert.match(out, /^0 stations levelled/m, out.split('\n')[0]);
});
