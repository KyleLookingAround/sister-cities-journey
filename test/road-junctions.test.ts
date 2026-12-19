// The road traffic's junctions (src/render/traffic/road-junctions.ts): where streets cross or one ends on another, lights or
// giving way, and the lights' stages, from streets laid out by hand.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { junctionStops, green, nextGreen, ALL_RED, type JWay } from '../src/render/traffic/road-junctions.ts';

let next = 1;
function way(w: number, pts: number[], ow = false): JWay {
  const P = Float32Array.from(pts), n = P.length / 2, cum = new Float32Array(n); let L = 0;
  for (let i = 1; i < n; i++) { L += Math.hypot(P[i * 2]! - P[i * 2 - 2]!, P[i * 2 + 1]! - P[i * 2 - 1]!); cum[i] = L; }
  const xs = pts.filter((_, i) => i % 2 === 0), zs = pts.filter((_, i) => i % 2 === 1);
  return { id: next++, pts: P, cum, L, w, ow, minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
}

test('two main roads crossing have lights by rule where the squares carry none', () => {
  const a = way(14, [-200, 0, 200, 0]), b = way(12, [0, -200, 0, 200]);
  const stops = junctionStops([a, b], null);
  for (const w of [a, b]) for (const lane of stops.get(w)!) { assert.equal(lane.length, 1); assert.ok(lane[0]!.sig); assert.ok(lane[0]!.u > 180 && lane[0]!.u < 200, String(lane[0]!.u)); }
  // the main road on the first stage, the other on the second
  assert.equal(stops.get(a)![0][0]!.stage, 0); assert.equal(stops.get(b)![0][0]!.stage, 1);
});

test('with the map saying where the lights are, a crossing without any gives way: the lesser road to the greater', () => {
  const a = way(14, [-200, 0, 200, 0]), b = way(8, [0, -200, 0, 200]);
  const stops = junctionStops([a, b], new Float32Array(0));
  assert.equal(stops.get(a), undefined);
  const lanes = stops.get(b)!; assert.equal(lanes[0].length, 1); assert.equal(lanes[1].length, 1);
  assert.equal(lanes[0][0]!.sig, null); assert.equal(lanes[0][0]!.yields[0]!.way, a); assert.ok(Math.abs(lanes[0][0]!.yields[0]!.s - 200) < 1);
});

test('a side street ending on a road gives way coming to it, and its traffic coming out waits unseen', () => {
  const a = way(10, [-200, 0, 200, 0]), b = way(8, [30, 150, 30, 0.5]);
  const lanes = junctionStops([a, b], new Float32Array(0)).get(b)!;
  assert.equal(lanes[0].length, 1); assert.ok(!lanes[0][0]!.entry); assert.ok(lanes[0][0]!.u < b.L - 5);
  assert.equal(lanes[1].length, 1); assert.ok(lanes[1][0]!.entry); assert.ok(lanes[1][0]!.u < 0);
});

test("the same road going on (or two of the squares' copies of it overlapping) is no junction", () => {
  const a = way(10, [-200, 0, 0, 0]), b = way(10, [0, 0, 200, 1]), c = way(10, [-150, 0.5, 150, 0.5]);
  assert.equal(junctionStops([a, b, c], new Float32Array(0)).size, 0);
});

test("the map's lights away from a junction are a pedestrian crossing's, a stop each way", () => {
  const a = way(10, [-200, 0, 200, 0]);
  const lanes = junctionStops([a], Float32Array.from([50, 4])).get(a)!;
  assert.equal(lanes[0].length, 1); assert.equal(lanes[1].length, 1); assert.ok(lanes[0][0]!.sig!.ped);
});

test('a one-way street has a stop only in the way it runs', () => {
  const a = way(14, [-200, 0, 200, 0]), b = way(8, [0, -200, 0, 200], true);
  const lanes = junctionStops([a, b], new Float32Array(0)).get(b)!;
  assert.equal(lanes[0].length, 1); assert.equal(lanes[1].length, 0);
});

test('the stages never have green together, with all red between, and nextGreen finds the next', () => {
  const a = way(14, [-200, 0, 200, 0]), b = way(12, [0, -200, 0, 200]);
  const sig = junctionStops([a, b], null).get(a)![0][0]!.sig!;
  let both = 0, none = 0;
  for (let t = 0; t < sig.period * 3; t += 0.25) { const g0 = green(sig, 0, t), g1 = green(sig, 1, t); if (g0 && g1) both++; if (!g0 && !g1) none++; }
  assert.equal(both, 0); assert.ok(none >= 2 * ALL_RED * 4 * 3 - 4, String(none));
  for (const t of [0, 13.3, 40, 77.7]) for (const st of [0, 1]) { const g = nextGreen(sig, st, t); assert.ok(g >= t && green(sig, st, g + 1e-6), `${st} ${t} ${g}`); assert.ok(g === t || !green(sig, st, (t + g) / 2)); }
});

test('two ways meeting end to end round a bend are the same road going on', () => {
  const a = way(14, [-265, -519, -238, -538]), b = way(14, [-238, -538, -252, -504]);
  assert.equal(junctionStops([a, b], null).size, 0);
});

test('a junction a tram line runs through has lights, though the map has none there', () => {
  const a = way(8, [-200, 0, 200, 0]), b = way(8, [0, -200, 0, 200]);
  // (the two alike: one of them gives way, by rank)
  const plain = junctionStops([a, b], new Float32Array(0)); assert.equal(plain.size, 1);
  for (const lanes of plain.values()) assert.ok(!lanes[0][0]!.sig && lanes[0][0]!.yields.length === 1);
  const tram = Float32Array.from([-10, 1, -5, 1, 0, 1, 5, 1, 10, 1]), lit = junctionStops([a, b], new Float32Array(0), tram);
  assert.equal(lit.size, 2); for (const lanes of lit.values()) assert.ok(lanes[0][0]!.sig);
});

test("the passenger's tram's hold: its stage red for the wait, the other green, and on at its end", () => {
  const a = way(14, [-200, 0, 200, 0]), b = way(12, [0, -200, 0, 200]);
  const sig = junctionStops([a, b], null).get(a)![0][0]!.sig!;
  const t0 = 1000; let s0 = t0; while (!green(sig, 0, s0)) s0 += 0.5;
  sig.holds = [{ from: s0, to: s0 + 20, stage: 0 }];
  assert.ok(!green(sig, 0, s0 + 5) && green(sig, 1, s0 + 5));
  assert.ok(nextGreen(sig, 0, s0 + 5) >= s0 + 20);
  assert.equal(nextGreen(sig, 1, s0 + 5), s0 + 5);
  delete sig.holds;
  assert.ok(green(sig, 0, s0));
});

test("a junction whose own square carries none of the map's lights has them by rule, though other squares carry some", () => {
  const a = way(14, [-200, 0, 200, 0]), b = way(12, [0, -200, 0, 200]);
  // (some square far off carries a light; this junction's square doesn't carry the map's lights at all)
  const far = Float32Array.from([5000, 5000]);
  assert.ok(junctionStops([a, b], far, undefined, undefined, () => true).get(a)![0][0]!.sig);
  // and where its square does carry them (none here), none by rule
  const mapped = junctionStops([a, b], far, undefined, undefined, () => false);
  assert.ok([...mapped.values()].every(l => l.every(lane => lane.every(st => !st.sig))));
});
