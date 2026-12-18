// The one world builder's shared rules (src/world/build/): what the tools and the page both decide by.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STOREY, buildingKind, colourByRule, isHouse, roofByRule, storeysByRule } from '../src/world/build/buildings.ts';
import { buildStyleAt, type Packs } from '../src/sim/packs.ts';
import { readFileSync } from 'node:fs';

test('a building with a type is what its tags say, whatever its size', () => {
  assert.equal(buildingKind({ building: 'church' }, NaN, 400, 30, 13), 'w');
  assert.equal(buildingKind({ building: 'terrace' }, NaN, 80, 10, 8), 't');
  assert.equal(buildingKind({ building: 'warehouse' }, 14, 3000, 80, 40), 'm');
  assert.equal(buildingKind({ building: 'warehouse', 'building:material': 'metal' }, 14, 3000, 80, 40), 'i');
  assert.equal(buildingKind({ building: 'office' }, 40, 900, 40, 22), 'o');
  assert.equal(buildingKind({ building: 'train_station' }, NaN, 900, 60, 15), 'x');
});

test('a building without a type is what its size and shape say', () => {
  assert.equal(buildingKind({}, NaN, 30, 6, 5), 'g', 'a garage');
  assert.equal(buildingKind({ building: 'yes' }, NaN, 80, 10, 8), 'h', 'a house');
  assert.equal(buildingKind({}, NaN, 150, 30, 5), 't', 'a long, shallow row');
  assert.equal(buildingKind({}, NaN, 2000, 60, 34), 'i', 'a big low shed');
  assert.equal(buildingKind({}, 24, 600, 40, 15), 'a', 'a tall block');
  assert.ok(isHouse({}, 200, 12) && !isHouse({}, 200, 18) && !isHouse({ building: 'retail' }, 100, 8));
});

test('storeys by rule follow the style pack, and roofs where none is tagged', () => {
  assert.equal(storeysByRule({}, 90, 'h', { storeys: { home: 3 } }), 3);
  assert.equal(storeysByRule({ building: 'bungalow' }, 90, 'h'), 1);
  assert.equal(storeysByRule({}, 700, 'y', { storeys: { shop: 2 } }), 3);
  assert.equal(STOREY, 3);
  assert.equal(roofByRule('h', 2, 8, false), 'f', 'an outline that is no rectangle is flat');
  assert.equal(roofByRule('i', 2, 20, true), 'f', 'a shed is flat');
  assert.equal(roofByRule('y', 2, 18, true), 'h', 'a deep block is hipped');
  assert.equal(roofByRule('t', 2, 8, true, { hip: 1 }), 'p', 'a terrace is never hipped');
  assert.equal(roofByRule('h', 2, 8, true, { hip: 1 }), 'h');
  assert.equal(roofByRule('h', 2, 8, true, {}, 0, true), 'f', 'a flat top by survey');
});

test("a building's colours: its tags first, else its place's style pack for what it is", () => {
  const pack = (k: string) => JSON.parse(readFileSync(new URL(`../src/data/packs/${k}.json`, import.meta.url), 'utf8')) as Packs[string];
  const packs: Packs = { gb: pack('gb'), fr: pack('fr'), 'fr/occitanie': pack('fr/occitanie') };
  const stockport = buildStyleAt(packs, { lat: 53.405, lon: -2.163 }), beziers = buildStyleAt(packs, { lat: 43.34, lon: 3.22 });
  assert.deepEqual(colourByRule({ 'building:material': 'stone', 'roof:material': 'slate' }, 'h', 'p', 6, beziers, 1), { wall: 's', top: 'l' }, 'the tags win');
  assert.equal(colourByRule({ roof_color: '#a0522d' }, 'h', 'p', 6, stockport, 1).top, 't', "Overture's roof colour");
  assert.equal(colourByRule({}, 'i', 'f', 7, stockport, 1).top, colourByRule({}, 'i', 'f', 7, stockport, 1).wall === 'm' ? 'm' : 'f', 'a flat roof felt, or metal on a shed');
  // over many houses, each place's own mix: Stockport's brick, the Languedoc's render and Roman tile
  const share = (style: typeof stockport, f: (c: { wall: string; top: string }) => boolean) => { let n = 0; for (let i = 0; i < 400; i++) if (f(colourByRule({}, 'h', 'p', 6, style, i * 7919))) n++; return n / 400; };
  assert.ok(share(stockport, c => c.wall === 'b' || c.wall === 'd') > 0.6, 'Stockport mostly brick');
  assert.ok(share(beziers, c => c.wall === 'b' || c.wall === 'd') < 0.1, 'the Languedoc hardly any');
  assert.ok(share(beziers, c => c.top === 't') > 0.85, 'the Languedoc nearly all tile');
  assert.ok(share(stockport, c => c.top === 'l') > 0.5, 'Stockport mostly slate');
  // a tall block glass and concrete where the pack says nothing of tall ones
  for (let i = 0; i < 20; i++) assert.ok(['g', 'c', 'u'].includes(colourByRule({}, 'a', 'f', 40, stockport, i).wall));
});

test("the passes over a square's buildings: rows joined, wings split, one standing on another's roof", async () => {
  const { joinRows, splitHouse, standOn, rowKinds } = await import('../src/world/build/pieces.ts');
  const { minRect } = await import('../src/world/build/geometry.ts');
  const house = (id: number, x0: number, nodes: number[], extra: Partial<Parameters<typeof standOn>[0][number]> = {}) => {
    const ring: [number, number][] = [[x0, 0], [x0 + 5, 0], [x0 + 5, 9], [x0, 9]];
    return { id, tags: { building: 'house' }, ring, nodes, rect: minRect(ring), fill: 1, h: 6, lift: 0, rise: 0, roof: 'p' as const, wall: 'b', top: 'l', flags: 4, kind: 'h' as const, house: true, ...extra };
  };
  // four houses in a row, each sharing two nodes with the next
  const row = [house(1, 0, [1, 2, 3, 4]), house(2, 5, [3, 4, 5, 6]), house(3, 10, [5, 6, 7, 8]), house(4, 15, [7, 8, 9, 10])];
  const joined = joinRows(row);
  assert.equal(joined.length, 1, 'one row'); assert.equal(joined[0]!.joined, 4); assert.ok(Math.abs(joined[0]!.rect.w - 20) < 0.01);
  rowKinds(joined, [], {});
  assert.equal(joined[0]!.kind, 't', 'four joined are a terrace');
  // an L-shaped house: its main block and its back wing
  const L: [number, number][] = [[0, 0], [8, 0], [8, 6], [4, 6], [4, 12], [0, 12]];
  const parts = splitHouse({ ...house(5, 0, [1]), ring: L, rect: minRect(L), fill: 0.75 });
  assert.equal(parts.length, 2); assert.ok(parts[1]!.wing && parts[1]!.h < parts[0]!.h, 'the wing lower');
  // a pavilion on a deck's roof
  const deck = { ...house(6, 0, []), ring: [[0, 0], [60, 0], [60, 40], [0, 40]] as [number, number][], h: 8, house: false };
  deck.rect = minRect(deck.ring);
  const pav = { ...house(7, 20, []), tags: { building: 'yes', layer: '1' }, house: false };
  assert.equal(standOn([deck, pav]), 1); assert.equal(pav.lift, 8); assert.equal(pav.on, 6);
});

test("a square's areas: water over the land covers across it, a tidal flat as water, roads last", async () => {
  const { coverOrder, OSM_AREA, OMT_LANDCOVER } = await import('../src/world/build/rules.ts');
  // the Venetian lagoon: a lake under a wetland of the same size, both clipped to the square
  const list = [{ cls: 'r', a: 10 }, { cls: 'a', a: 1e6 }, { cls: 's', a: 1e6 }, { cls: 'a', a: 300 }, { cls: 'p', a: 2000 }];
  // (and a field reaching into it, smaller than the water: under it all the same)
  list.push({ cls: 'f', a: 90000 });
  assert.deepEqual([...list].sort(coverOrder).map(c => `${c.cls}${c.a}`), ['s1000000', 'f90000', 'p2000', 'a1000000', 'a300', 'r10']);
  const cls = (t: Record<string, string>) => OSM_AREA.find(([f]) => f(t))?.[1];
  assert.equal(cls({ natural: 'wetland', wetland: 'tidalflat' }), 'a');
  assert.equal(cls({ natural: 'wetland', wetland: 'saltmarsh' }), 's');
  assert.equal(OMT_LANDCOVER.tidalflat, 'a');
});

test('a building described: by its tags, by the survey over it, newer than the survey, or by rule', async () => {
  const { describeBuilding, NO_SURVEY } = await import('../src/world/build/describe.ts');
  const box = (w: number, d: number): [number, number][] => [[0, 0], [w, 0], [w, d], [0, d]];
  const b = (tags: Record<string, string>, w = 20, d = 12) => ({ id: 7, ring: box(w, d), nodes: [], tags });
  // tagged: its height less its roof's rise
  const tagged = describeBuilding(b({ building: 'apartments', height: '20', 'roof:shape': 'flat' }), {});
  assert.equal(tagged.h, 20); assert.equal(tagged.roof, 'f'); assert.equal(tagged.flags & 4, 0);
  // the survey's heights over it, 12 m up: its walls under that, less a pitched roof's rise
  const survey = { standing: () => Array.from({ length: 40 }, () => 12), covered: true };
  const surveyed = describeBuilding(b({ building: 'yes' }), {}, survey);
  assert.equal(surveyed.flags & 2, 2); assert.ok(surveyed.h > 8 && surveyed.h <= 12, String(surveyed.h));
  // the survey shows only ground where the map has a station: newer, three storeys by what it is
  const newer = describeBuilding(b({ building: 'train_station' }), {}, { standing: () => Array.from({ length: 40 }, () => 0.1), covered: true });
  assert.equal(newer.flags & 3, 3); assert.equal(newer.h, 9);
  // no survey: storeys by rule; a roof on posts is a slab
  assert.equal(describeBuilding(b({ building: 'house' }, 9, 7), {}, NO_SURVEY).flags & 1, 1);
  const shelter = describeBuilding(b({ building: 'roof', height: '5' }), {});
  assert.equal(shelter.kind, 'v'); assert.equal(shelter.lift, 4.5);
});

test("a square's cover from the map: areas clipped and ordered, a way taken once, streets turned with their traffic", async () => {
  const { coverAreas, coverStreets } = await import('../src/world/build/cover.ts');
  const box = { x0: -20, z0: -20, x1: 1020, z1: 1020 };
  const sq = (x: number, z: number, s: number): [number, number][] => [[x, z], [x + s, z], [x + s, z + s], [x, z + s], [x, z]];
  const areas = coverAreas([
    { id: 1, tags: { natural: 'water' }, pts: sq(100, 100, 300), closed: true },
    { id: 2, tags: { landuse: 'farmland' }, pts: sq(0, 0, 500), closed: true },
    { id: 2, tags: { natural: 'water' }, pts: sq(0, 0, 500), closed: true },                  // (taken already)
    { id: 3, tags: { landuse: 'farmland' }, pts: sq(900, 900, 400), closed: true },            // (clipped to the box)
    { id: 4, tags: { leisure: 'park' }, pts: sq(600, 600, 50), closed: false },                // (not closed)
    { id: 5, tags: { leisure: 'garden', 'garden:type': 'roof_garden' }, pts: sq(700, 700, 40), closed: true },
  ], box);
  assert.deepEqual(areas.map(a => a.cls), ['f', 'f', 'a']);
  assert.equal(Math.round(areas[1]!.a), 120 * 120);
  const { streets, taken } = coverStreets([
    { tags: { highway: 'residential', oneway: '-1' }, pts: [[10, 10], [200, 10]] },
    { tags: { highway: 'footway' }, pts: [[10, 20], [200, 20]] },
    { tags: { highway: 'primary', bridge: 'yes' }, pts: [[10, 30], [200, 30]] },
    { tags: { highway: 'primary' }, pts: [[2000, 30], [2200, 30]] },
  ], box);
  assert.deepEqual(taken, [true, false, false, false]);
  assert.deepEqual(streets, [{ w: 8, pts: [[200, 10], [10, 10]], ow: 1 }]);
});

test('hedges along field edges: where something grows, by rule without a survey, the map\'s own whatever grows', async () => {
  const { hedgesAlong } = await import('../src/world/build/hedges.ts');
  const edge = (osm: boolean): { pts: [number, number][]; osm: boolean } => ({ pts: [[0, 0], [60, 0]], osm });
  // a survey: growth 2 m along the first 30 m, nothing after: one run of about 30 m at 2 m
  const surveyed = hedgesAlong([edge(false)], { byRule: false, grows: x => (x <= 30 ? 2 : 0), clear: () => 1 });
  assert.equal(surveyed.length, 1); assert.equal(surveyed[0]!.h, 2); assert.ok(Math.abs(surveyed[0]!.pts[1]![0] - 30) < 2.1);
  // the map's hedge stands where nothing grows, at 2 m (its height by default), and stops off the square
  const mapped = hedgesAlong([edge(true)], { byRule: false, grows: x => (x < 50 ? 0 : NaN), clear: () => 1 });
  assert.equal(mapped.length, 1); assert.equal(mapped[0]!.h, 2);
  // by rule: a run of 12 m or more stands where no building is, and none where one is all along it
  assert.ok(hedgesAlong([edge(true)], { byRule: true, grows: () => 0, clear: () => 1 }).length === 1);
  assert.equal(hedgesAlong([edge(true)], { byRule: true, grows: () => 0, clear: () => 0 }).length, 1);
  assert.equal(hedgesAlong([edge(false)], { byRule: true, grows: () => 0, clear: () => 0 }).length, 0);
});

test('a square put together: hedgerow trees by rule in the square and apart, and its text in decodeWorld\'s order', async () => {
  const { hedgerowTrees, squareText } = await import('../src/world/build/square.ts');
  const trees = [{ x: 500, z: 500, h: 10, r: 3 }];
  const n = hedgerowTrees([{ pts: [[0, 500], [1200, 500]] }], trees, 0, 0, 1000);
  assert.ok(n > 5 && n < 30, String(n));
  assert.ok(trees.every(t => t.x >= 0 && t.x < 1000));
  assert.ok(trees.slice(1).every(t => Math.abs(t.x - 500) >= 6 || Math.abs(t.z - 500) >= 6));
  const text = squareText({ v: 3, square: '0_0' }, { pieces: [], trees: [], chimneys: [], cover: ['A1', 'A2'], hedges: ['H1'], bounds: ['B1'] }, 0, 0);
  const lines = text.split('\n');
  assert.equal(JSON.parse(lines[0]!).square, '0_0');
  assert.deepEqual(lines.slice(-5), ['A1', 'A2', 'H1', 'B1', '']);
});
