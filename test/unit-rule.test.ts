// The units of the built lines' trains by rule (tools/line/core.mjs unitFor): OSM's route tags, the line's own data,
// the operator's row, else the labelled generic stand-in; never a particular class nothing gave the train; and each
// train's times run from its unit by the builders' rules.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
// @ts-expect-error: plain Node, no types
import * as core from '../tools/line/core.mjs';
import type { NetworkDef } from '../src/sim/types.ts';

type Unit = { unit: string; cars: number; regional?: Unit; regionalDiesel?: Unit; diesel?: Unit };
type LineUnit = { operator?: string; class?: string; unit?: string; note: string };
const net = JSON.parse(readFileSync(new URL('../src/data/network/network.json', import.meta.url), 'utf8')) as NetworkDef;
const linesDir = new URL('../data/lines/', import.meta.url);
const lines = readdirSync(linesDir).filter(f => f.endsWith('.json')).map(f => JSON.parse(readFileSync(new URL(f, linesDir), 'utf8')) as { id: string; owns?: { corridors?: string[] }; units?: LineUnit[] });
const CLASSES = core.CLASSES as Record<string, Unit>, GENERIC = core.GENERIC as Record<string, Unit>;
// the patterns the route builder and the through trains made (the hand-written ones give their own sources)
const BUILT = /where it goes and which stations it stops at|laid over the network by tools\/line\/through\.mjs|No route relation over this line/;
const built = net.patterns.filter(p => BUILT.test(p.service.note ?? ''));
const lineUnits = (cs: string[]) => lines.filter(l => cs.some(c => l.owns?.corridors?.includes(c))).flatMap(l => l.units ?? []);

test('every built train says where its unit comes from', () => {
  assert.ok(built.length > 200, `${built.length} built patterns`);
  for (const p of built) assert.match(String((p.service as { unitFrom?: string }).unitFrom), /^(osm|line|operator|generic)$/, p.id);
});

test('no built train falls through to a class nothing gave it', () => {
  const generic = new Set(Object.values(GENERIC).map(u => u.unit));
  for (const p of built) {
    const sv = p.service as { unit: string; operator: string; unitFrom?: string }, cs = [p.corridor, ...(p.then ?? []).map(t => t.corridor)];
    if (sv.unitFrom === 'generic') { assert.ok(generic.has(sv.unit), `${p.id}: ${sv.unit} is a generic stand-in`); continue; }
    if (sv.unitFrom === 'operator') {
      const row = (core.rowOf as (op: string) => Unit | undefined)(sv.operator); assert.ok(row, `${p.id}: ${sv.operator} has a row`);
      assert.ok([row, row.regional, row.regionalDiesel, row.diesel].some(u => u?.unit === sv.unit), `${p.id}: ${sv.unit} is in ${sv.operator}'s row`);
      continue;
    }
    if (sv.unitFrom === 'line') {
      assert.ok(lineUnits(cs).some(x => (x.class ? CLASSES[x.class]?.unit : x.unit) === sv.unit && x.note), `${p.id}: ${sv.unit} is its line's own, with a source`);
      continue;
    }
    // (osm: the relation's own tags)
    assert.equal(sv.unitFrom, 'osm', p.id);
  }
});

test('a train with nothing to name its unit gets the stand-in, not a 323', () => {
  const u = core.unitFor({ op: 'Southeastern', kind: 'regional', wired: true });
  assert.equal(u.from, 'generic'); assert.equal(u.unit, GENERIC.electric!.unit); assert.match(u.why, /stand-in/);
  assert.equal(core.unitFor({ op: 'Nobody', kind: 'regional', wired: false }).unit, GENERIC.diesel!.unit);
  assert.equal(core.unitFor({ op: 'Nobody', kind: 'regional', wired: true, gauge: 1000 }).unit, GENERIC.narrow!.unit);
});

test('the order: OSM tags, then the line, then the operator', () => {
  const line = { id: 'x', units: [{ operator: 'Northern', class: '158', note: 'from memory' }] };
  assert.equal(core.unitFor({ op: 'Northern', kind: 'regional', wired: true, tags: { rolling_stock: 'Class 195' }, lines: [line] }).unit, 'Class 195');
  assert.equal(core.unitFor({ op: 'Northern', kind: 'regional', wired: true, lines: [line] }).unit, 'Class 158');
  assert.equal(core.unitFor({ op: 'Northern', kind: 'regional', wired: true }).unit, 'Class 331');
  assert.equal(core.unitFor({ op: 'Northern', kind: 'regional', wired: false }).unit, 'Class 195');
  // a fast train on a high-speed line: its operator's own high-speed unit, else the generic one, never a slower class
  assert.equal(core.unitFor({ op: 'Eurostar', kind: 'fast', wired: true, highSpeed: true }).unit, 'Class 374 e320');
  assert.equal(core.unitFor({ op: 'Avanti West Coast', kind: 'fast', wired: true, highSpeed: true }).unit, 'High-speed train');
  // a train over two lines takes a line's unit only where both give it, unless the line's says `any`
  const other = { id: 'y', units: [] };
  assert.equal(core.unitFor({ op: 'Northern', kind: 'regional', wired: true, lines: [line, other] }).unit, 'Class 331');
  assert.equal(core.unitFor({ op: 'Northern', kind: 'regional', wired: true, lines: [{ ...line, units: [{ ...line.units[0], any: true }] }, other] }).unit, 'Class 158');
});

test('the lines that give their own units: Manchester\'s south lines 323s, the Settle and Carlisle 158s', () => {
  const unitOf = (id: string) => net.patterns.find(p => p.id === id)?.service.unit;
  assert.equal(unitOf('northern-through-leeds-carlisle'), 'Class 158');
  assert.equal(unitOf('northern-through-manchester-piccadilly-crewe'), 'Class 323');
  assert.equal(unitOf('northern-through-hazel-grove-manchester-piccadilly'), 'Class 323');
  assert.equal(unitOf('northern-stopper'), 'Class 323');   // (the hand-written stopper, from its own note)
});

// The skeleton's trains by the same rule (tools/build-network.mjs calls unitFor for every country): each pattern's unit
// is a class OSM's tags can name, its operator's row's, a labelled generic stand-in or the generic sleeper coaches;
// never a class by country (the Class 323 every GB line once fell back to).
test('no skeleton train carries a class nothing gave it', () => {
  const dir = new URL('../src/data/network/skeleton/lines/', import.meta.url), rowOf = core.rowOf as (op: string) => Unit | undefined;
  const named = new Set(Object.values(CLASSES).map(u => u.unit)), generic = new Set([...Object.values(GENERIC).map(u => u.unit), 'Sleeper coaches']);
  let n = 0, fromRow = 0;
  for (const f of readdirSync(dir)) for (const p of (JSON.parse(readFileSync(new URL(f, dir), 'utf8')) as { patterns: { id: string; operator: string; unit: string }[] }).patterns) {
    n++;
    const row = rowOf(p.operator), mine = row ? [row, row.regional, row.regionalDiesel, row.diesel].some(u => u?.unit === p.unit) : false;
    if (mine) fromRow++;
    assert.ok(mine || generic.has(p.unit) || named.has(p.unit), `${f}: ${p.id} (${p.operator}) runs a ${p.unit} nothing gave it`);
  }
  assert.ok(n > 10000 && fromRow > 1000, `${n} skeleton patterns, ${fromRow} from their operator's row`);
  // (a Great Western stopper with nothing else to say runs its row's 387, never a 323)
  assert.equal(core.unitFor({ op: 'Great Western Railway', kind: 'regional', wired: true }).unit, 'Class 387 Electrostar');
});

test('the built trains\' units and times are the rule\'s: tools/line/units.mjs finds nothing to change', async () => {
  const { execFileSync } = await import('node:child_process');
  const out = execFileSync(process.execPath, [new URL('../tools/line/units.mjs', import.meta.url).pathname], { encoding: 'utf8' });
  assert.match(out, /^0 patterns change unit/m, out);
  assert.match(out, /^0 retimed from their units/m, out);
});

// intercity or regional by the service: OSM's tags first, then the skeleton's verdict on the same relation (which counts
// its whole run and its stops), never distance alone (routeKind); on board an intercity only where that gives it its
// operator's intercity unit (intercityOnBoard)
const SK = core.skeletonKinds(new URL('..', import.meta.url).pathname) as Map<number, string>;
const svc = (rel: number, op: RegExp) => built.filter(p => p.relation === rel && op.test(p.service.operator ?? ''));
test('far-running regional trains stay regional: Lindau to München, the Sicilian regionali, Cardiff to Exeter', () => {
  for (const [rel, t] of [[13058433, { name: 'RE 70: Lindau => Kempten => München', operator: 'DB Regio', from: 'Lindau', to: 'München Hbf' }],
    [13165007, { name: '99: Messina => Palermo (R)', operator: 'Trenitalia', from: 'Messina Centrale', to: 'Palermo Centrale' }],
    [20675710, { name: 'GWR: Cardiff Central → Exeter St Davids', operator: 'Great Western Railway', from: 'Cardiff Central', to: 'Exeter St Davids' }]] as const) {
    assert.equal(SK.get(rel), 'regional', `the skeleton's verdict on ${t.name}`);
    assert.equal(core.routeKind(t, SK.get(rel)), 'regional', t.name);
  }
  // (and a TER however far, and never down from what the tags give)
  assert.equal(core.routeKind({ name: 'TER 86985 : Avignon-Centre → Portbou', network: 'TER Occitanie' }, 'intercity'), 'regional');
  assert.equal(core.routeKind({ name: 'CrossCountry: Manchester Piccadilly → Bournemouth', operator: 'CrossCountry' }, 'regional'), 'long');
});

test('GWR\'s London Paddington to Penzance is an intercity by the skeleton\'s verdict: its 802s, not the 150s of its locals', () => {
  assert.equal(SK.get(125414), 'intercity');
  assert.equal(core.routeKind({ name: 'GWR: London Paddington → Penzance', operator: 'Great Western Railway', from: 'London Paddington', to: 'Penzance' }, SK.get(125414)), 'long');
  const ps = [...svc(125414, /Great Western/), ...svc(9774000, /Great Western/)];
  assert.ok(ps.length >= 2, `${ps.length} Penzance trains`);
  for (const p of ps) { assert.equal(p.service.unit, 'Class 802 IET', p.id); assert.equal(p.service.kind, 'intercity', p.id); }
});

test('East Midlands\' Liverpool to Norwich runs as far, and keeps its 158s as a regional train', () => {
  const ps = [...svc(9499296, /East Midlands/), ...svc(9498839, /East Midlands/)];
  assert.ok(ps.length >= 2, `${ps.length} Norwich trains`);
  for (const p of ps) { assert.equal(p.service.unit, 'Class 158', p.id); assert.notEqual(p.service.kind, 'intercity', p.id); }
});
