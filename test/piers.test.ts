// Piers by rule (src/render/world/piers.ts, tools/line/coast.mjs): a pier mapped as a line is widened to its width and
// one mapped as an outline kept; its deck is level at the highest ground along it (the promenade), with piles under it
// only where it stands over lower ground (the beach and the sea), and a balustrade round its edge.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deckLevel, drawPier, inRing, pierRing } from '../src/render/world/piers.ts';
import { Builder } from '../src/render/world/builder.ts';

const TOOL = '../tools/line/coast.mjs';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const coast: any = await import(TOOL);

test('a pier line widened to its width, an outline kept as it is', () => {
  const r = pierRing({ kind: 'p', w: 10, pts: [0, 0, 100, 0] });
  assert.equal(r.length, 8);
  assert.ok(inRing(r, 50, 4) && !inRing(r, 50, 6) && inRing(r, 50, -4));
  const q = pierRing({ kind: 'q', w: 0, pts: [0, 0, 10, 0, 10, 10, 0, 10, 0, 0] });
  assert.equal(q.length, 8);
  const sp = coast.squarePiers([{ tags: { width: '9' }, pts: [[10, 10], [300, 10]], closed: false }, { tags: {}, pts: [[5000, 5000], [5100, 5000]], closed: false }, { tags: {}, pts: [[20, 20], [40, 20], [40, 40], [20, 20]], closed: true }], 0, 0, 1000, 1000);
  assert.deepEqual(sp.map((p: any) => [p.kind, p.w]), [['p', 9], ['q', 0]]);
});

test('the deck level at the promenade, piles only over the beach and the sea', () => {
  // a promenade at 7 m for x < 20, the beach falling to -2 m at x 200
  const ground = (x: number) => (x < 20 ? 7 : Math.max(-2, 7 - (x - 20) * 0.1));
  const ring = pierRing({ kind: 'p', w: 10, pts: [0, 0, 200, 0] }), deck = deckLevel(ring, ground);
  assert.ok(Math.abs(deck - 7.3) < 0.01, String(deck));
  const b = new Builder(), tris = drawPier(b, ring, deck, ground);
  assert.ok(tris > 100, String(tris));
  let low = Infinity; for (let k = 1; k < b.pos.length; k += 3) low = Math.min(low, b.pos[k]!);
  assert.ok(low < -2, `the piles reach the sea bed: ${low}`);
  const flat = new Builder(); drawPier(flat, ring, 7.3, () => 7);
  assert.ok(flat.triangles < tris / 2, 'no piles where it stands on the ground');
});
