// The browser checks' plan (tools/check-plan.mjs): most groups with measured minutes, a heavy group shared out as parts,
// each unit on exactly one shard, a full run in at most 20 shards of about 8 reference minutes, and no shard more
// than half as heavy again as the lightest.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const TOOL = '../tools/check-plan.mjs';
const plan: any = await import(TOOL);

test('every unit on one shard, the shards near even', () => {
  // (a new group without measured minutes is planned at UNLISTED and named in the run's summary, so it isn't a failure here)
  assert.ok(plan.groups.filter((g: string) => !(g in plan.MINUTES)).length <= 5, 'most groups have measured minutes');
  const u = plan.units(plan.groups);
  for (const [g, n] of Object.entries(plan.PARTS)) {
    assert.ok(plan.groups.includes(g), `${g} is a group`);
    assert.deepEqual(u.filter((x: string) => x.split('#')[0] === g), Array.from({ length: n as number }, (_, i) => `${g}#${i + 1}`), `${g} in ${n} parts`);
  }
  assert.deepEqual(plan.unitOf('camera#2'), ['camera', 2, plan.PARTS.camera]);
  assert.deepEqual(plan.unitOf('rules'), ['rules', 1, 1]);
  const n = plan.shardsFor(plan.groups);
  assert.ok(n <= 20 && n >= 10, `${n} shards`);
  const a = plan.assign(u, n), load = Array(n).fill(0);
  for (const x of u) { assert.ok(a.get(x) >= 0 && a.get(x) < n, x); load[a.get(x)] += plan.unitMinutes(x); }
  assert.ok(Math.max(...load) < Math.min(...load) * 1.5, load.map((x: number) => x.toFixed(1)).join(' '));
  // a stream push's few groups still get a shard each part needs, never more shards than units
  assert.equal(plan.shardsFor(['rules']), 1);
  const pd = plan.shardsFor(['perf-desktop'], 8);
  assert.ok(pd >= 2 && pd <= plan.PARTS['perf-desktop'], `perf-desktop alone in ${pd} shards, at most one a part`);
  assert.equal(plan.shardsFor([]), 0);
  // a stream push held to 8 shards takes more, up to 12, where 8 would carry over 25 reference minutes each (every
  // group); a lighter one stays within its 8
  const every = plan.shardsFor(plan.groups, 8, 11, { per: 25, max: 12 }), total = plan.groups.reduce((t: number, g: string) => t + plan.minutes(g), 0);
  assert.ok(every > 8 && every <= 12 && (every === 12 || total / every <= 25), `every group: ${every} shards for ${total.toFixed(0)} minutes`);
  const few = plan.groups.slice(0, 6);
  assert.equal(plan.shardsFor(few, 8, 11, { per: 25, max: 12 }), plan.shardsFor(few, 8, 11), 'a lighter push: no more than before');
});

test('a change counts for every file that imports it, but not through the page\'s entry', () => {
  const graph = { 'render/sky.ts': [], 'render/world.ts': ['render/sky.ts'], 'render/scene.ts': ['render/world.ts'], 'main.ts': ['render/scene.ts', 'ui/hud.ts'], 'ui/hud.ts': [] };
  assert.deepEqual(plan.importersOf(['src/render/sky.ts'], graph).sort(), ['src/render/scene.ts', 'src/render/world.ts'], 'its importers, all the way up, not main.ts');
  assert.deepEqual(plan.importersOf(['docs/x.md'], graph), [], 'nothing outside src/');
  const by = plan.groupsFor(['src/render/sky.ts'], { always: false, graph }), plain = plan.groupsFor(['src/render/sky.ts'], { always: false });
  assert.ok([...plain].every((g: string) => by.has(g)) && by.size >= plain.size, 'by imports: at least the groups its Covers lines pick');
});

test('the always-run groups run only when something the page is built from changed', () => {
  const always = [...plan.ALWAYS] as string[];
  const page = plan.groupsFor(['src/ui/hud.ts']);
  assert.ok(always.every(g => page.has(g)), 'a change under src/ runs every always-run group');
  for (const f of ['public/sw.js', 'index.html']) assert.ok(always.every(g => plan.groupsFor([f]).has(g)), f);
  const tests = plan.groupsFor(['test/route.test.ts']);
  assert.deepEqual(always.filter(g => tests.has(g)), [], 'a change to test/ alone runs none of them');
  assert.ok(plan.groupsFor(['tools/checks/stream.mjs']).has('stream'), 'a changed group still runs');
  assert.ok(!plan.groupsFor(['tools/checks/stream.mjs']).has('perf'), 'and only it, of the always-run groups');
  assert.equal(plan.groupsFor(['tools/check.mjs']), null, 'the harness still runs every group');
});

test('staged generated data picks the groups its tree paths would', () => {
  assert.deepEqual(plan.staged(['data/incoming/regions/london-paris/tiles.json', 'src/x.ts']), ['src/data/regions/london-paris/tiles.json', 'src/x.ts']);
  const tree = plan.groupsFor(['src/data/regions/london-paris/tiles.json'], { always: false });
  assert.ok(tree.has('crossing'));
  assert.deepEqual([...plan.groupsFor(['data/incoming/regions/london-paris/tiles.json'], { always: false })].sort(), [...tree].sort());
  assert.ok(plan.groupsFor(['data/incoming/removed.txt'], { always: false, removed: ['regions/london-paris/world/1_2.txt'] }).has('crossing'));
});

test('a unit past its limit: slow if it finishes, stopped and failed at half as long again', async () => {
  const roads1 = plan.limits('roads', 2, 1.23);
  assert.equal(roads1.soft, Math.round(3 * plan.MINUTES.roads / 2 * 60000 * 1.23));
  assert.equal(roads1.hard, Math.round(roads1.soft * 1.5));
  assert.equal(plan.limits('crossing', 1, 1).soft, 600000, 'ten minutes at least');
  const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
  // (timers can fire a hair early and a busy runner late, so each case leaves its limits far from its wait)
  assert.equal((await plan.bounded(() => wait(5), { soft: 60000, hard: 90000 })).late, false, 'in time');
  const late = await plan.bounded(() => wait(60), { soft: 20, hard: 60000 });
  assert.ok(late.late && late.ms > 20, 'past soft but finished: slow, not stopped');
  await assert.rejects(plan.bounded(() => wait(400), { soft: 20, hard: 60 }), /took longer than/, 'past hard: stopped');
  await assert.rejects(plan.bounded(async () => { throw new Error('boom'); }, { soft: 20, hard: 60 }), /boom/, 'a group that throws still fails');
});

test('the stretch: the larger of the start\'s timing and the latest, between 1 and 8', () => {
  assert.equal(plan.stretch(1100, 1100, 900), 1100 / 900, 'one timing');
  assert.equal(plan.stretch(1100, 2700, 900), 3, 'a runner that slows mid-run gets its stretch');
  assert.equal(plan.stretch(2700, 1100, 900), 3, 'one that speeds up keeps its start\'s');
  assert.equal(plan.stretch(500, 600, 900), 1, 'never under 1');
  assert.equal(plan.stretch(900, 9000, 900), 8, 'nor over 8');
});
