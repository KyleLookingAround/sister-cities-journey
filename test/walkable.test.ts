// Where a passenger can walk in the stations (src/data/routes/stockport-piccadilly.walkable.json, src/sim/walkable.ts):
// at Piccadilly every train's platform reaches the concourse only through the gates, platforms 13 and 14 are reached
// from both, and every place to walk to stands on an area that's reachable.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { RouteDef, WalkableDef } from '../src/sim/types.ts';
import { routeBetween, walkGraph, withWalkable, type WalkableFileDef } from '../src/sim/walkable.ts';
import { withConnections } from '../src/sim/connections.ts';

const base = JSON.parse(readFileSync(new URL('../src/data/routes/stockport-piccadilly.json', import.meta.url), 'utf8')) as RouteDef;
const conn = JSON.parse(readFileSync(new URL('../src/data/routes/stockport-piccadilly.connections.json', import.meta.url), 'utf8'));
const walk = JSON.parse(readFileSync(new URL('../src/data/routes/stockport-piccadilly.walkable.json', import.meta.url), 'utf8')) as WalkableFileDef;
const route = withWalkable(withConnections(base, conn), walk);
const picc = route.places.piccadilly!.walkable!;
const g = walkGraph(picc, route.origin);
const shut: WalkableDef = { ...picc, barriers: picc.barriers.map(b => ({ ...b, gates: [] })) };
const gShut = walkGraph(shut, route.origin);
// the platforms the passenger's trains use at Piccadilly (each run's last call)
const leg = route.legs.find(l => l.kind === 'rail')!;
const arrivals = new Set<string>();
if (leg.kind === 'rail') { const last = leg.calls[leg.calls.length - 1]; if (last?.platform) arrivals.add(last.platform); for (const s of leg.services ?? []) { const c = s.calls?.[s.calls.length - 1]; if (c?.platform) arrivals.add(c.platform); } }

test('every train\'s platform at Piccadilly reaches the concourse, and only through the gates', () => {
  assert.ok(arrivals.size >= 2, `arrival platforms: ${[...arrivals]}`);
  for (const p of arrivals) {
    assert.ok(routeBetween(g, `platform-${p}`, 'concourse'), `platform ${p} doesn't reach the concourse`);
    assert.equal(routeBetween(gShut, `platform-${p}`, 'concourse'), null, `platform ${p} reaches the concourse without a gate`);
  }
});

test('platforms 13 and 14 are reached from the trains\' platforms and from the concourse (through its gates)', () => {
  for (const to of ['platform-13', 'platform-14']) {
    for (const p of arrivals) assert.ok(routeBetween(g, `platform-${p}`, to), `platform ${p} doesn't reach ${to}`);
    assert.ok(routeBetween(g, 'concourse', to), `the concourse doesn't reach ${to}`);
    assert.equal(routeBetween(gShut, 'concourse', to), null, `the concourse reaches ${to} without a gate`);
  }
});

test('every platform 1 to 14 is a place to walk to, and every place stands on a reachable area', () => {
  for (let i = 1; i <= 14; i++) assert.ok(picc.places.some(p => p.id === `platform-${i}`), `platform ${i} isn't a place`);
  assert.ok(picc.places.some(p => p.kind === 'tram'), 'no Metrolink stop');
  assert.ok(picc.places.filter(p => ['shop', 'cafe', 'food'].includes(p.kind)).length >= 8, 'too few shops and cafes');
  for (const p of picc.places) {
    if (!p.area) continue;   // below or above the areas drawn (the tram stop, the toilets upstairs): reached by its lift
    assert.ok(g.has(p.area), `${p.name}: no area ${p.area}`);
    assert.ok(routeBetween(g, 'concourse', p.area), `${p.name} (${p.area}) can't be reached from the concourse`);
  }
});

const st = route.places.stockport!.walkable!, gs = walkGraph(st, route.origin);
const gsShut = walkGraph({ ...st, barriers: st.barriers.map(b => ({ ...b, gates: [] })) }, route.origin);
const placeArea = (id: string) => st.places.find(p => p.id === id)?.area ?? null;

test("Stockport's platforms 0 to 4 are each a place, and all join through the subway inside the gates", () => {
  const plats = ['0', '1', '2', '3', '4'].map(n => placeArea(`platform-${n}`));
  plats.forEach((a, i) => assert.ok(a && gs.has(a), `platform ${i} isn't a place on an area`));
  for (const a of plats) for (const b of plats) if (a !== b) {
    assert.ok(routeBetween(gs, a!, b!), `${a} doesn't reach ${b}`);
    assert.ok(routeBetween(gsShut, a!, b!), `${a} reaches ${b} only through the gates`);
  }
  // the subway and its stairs are walked
  assert.ok(st.areas.some(a => a.kind === 'subway') && st.areas.some(a => a.kind === 'stairs'));
});

test("Stockport's exits and ticket office are reached from every platform, and only through the gates", () => {
  const exits = st.places.filter(p => p.kind === 'exit');
  assert.ok(exits.length >= 3, `${exits.length} exits`);
  for (const want of [/Station Road/, /Edgeley/, /Grand Central/]) assert.ok(exits.some(e => want.test(e.name)), `no exit ${want}`);
  const tickets = st.places.find(p => p.kind === 'tickets');
  assert.ok(tickets?.area && tickets.level === -4.5, 'no ticket office at street level');
  for (const n of ['0', '1', '2', '3', '4']) {
    const from = placeArea(`platform-${n}`)!;
    const targets: string[] = [String(tickets?.area), ...exits.map(e => String(e.area))];
    for (const to of targets) {
      assert.ok(routeBetween(gs, from, to), `platform ${n} doesn't reach ${to}`);
      assert.equal(routeBetween(gsShut, from, to), null, `platform ${n} reaches ${to} without a gate`);
    }
  }
});

test("Stockport's places to walk to: the cafes and shop from OSM, the toilets, the ticket office, the lifts", () => {
  for (const kind of ['cafe', 'shop', 'toilets', 'tickets', 'lift']) assert.ok(st.places.some(p => p.kind === kind), `no ${kind}`);
  assert.ok(st.places.some(p => p.name === 'Starbucks') && st.places.some(p => p.name === 'WHSmith'));
  for (const p of st.places) if (p.area) { assert.ok(gs.has(p.area), `${p.name}: no area ${p.area}`); assert.ok(routeBetween(gs, placeArea('platform-4')!, p.area), `${p.name} can't be reached from platform 4`); }
});
