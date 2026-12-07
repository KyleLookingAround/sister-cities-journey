// The skeleton (tier 0, docs/decisions/ADR-2026-11-29-tiers.md): its compact form folds into the network with the built
// lines winning, its lines expand into corridors routeFor rides, and the planner routes across thousands of places
// through the stations lines share, quickly.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { addSkeleton, addSkeletonLines, addSkeletonPlaces, clipSkeleton, directoryOf, corridorOf, countriesBetween, idsOf, decodeLine, decodeLine6, densify, stationParts, encodeLine, metres, placeOf, reverseBody } from '../src/sim/skeleton.ts';
import { WALK_M, destinations, morning, needs, plan, routeFor, starts, type Parts } from '../src/sim/network.ts';
import { stationIndex } from '../src/sim/stations.ts';
import type { NetworkDef, SkeletonCorridorDef, SkeletonIndexDef, SkeletonLinesDef, SkeletonPlace, SkeletonPlacesDef, SkeletonRegionDef, SkeletonStation } from '../src/sim/types.ts';
import { net as builtNet, partsFor } from './net.ts';
// @ts-expect-error a plain Node tool, no types
import { encode6 } from '../tools/line/skeleton-platforms.mjs';
// @ts-expect-error a plain Node tool, no types
import { overTracks, shedKind } from '../tools/line/sheds.mjs';

test('skeleton: the encoded line goes and comes back to a metre', () => {
  const pts: [number, number][] = [[53.40545, -2.163044], [53.41, -2.17], [53.5, -2.3], [51.5, 0.1]];
  const back = decodeLine(encodeLine(pts));
  assert.equal(back.length, pts.length);
  back.forEach((p, i) => assert.ok(metres(p, pts[i]!) < 1.2));
  const body: SkeletonCorridorDef = { line: encodeLine([[53, -2], [53.01, -2], [53.02, -2]]), speeds: [[0, 40], [1500, 60]], stations: [['a', 0], ['b', 2226]], features: [['tunnel', 'T', 100, 300]] };
  const rev = reverseBody(body);
  assert.deepEqual(rev.stations.map(s => s[0]), ['b', 'a']);
  assert.deepEqual(rev.speeds, [[0, 60], [726, 40]]);
  assert.deepEqual(rev.features, [["tunnel", "T", 1926, 2126]]);
  const d = densify([[53, -2], [53.01, -2]], 20);
  assert.ok(d.length >= 56 && d.every((p, i) => !i || metres(d[i - 1]!, p) <= 20.01));
});

// a small skeleton: two lines meeting at Middle, a third all of whose stations a built line serves
type FullIndex = SkeletonIndexDef & SkeletonLinesDef & { places: SkeletonPlace[] };
const idx = (): FullIndex => ({
  version: 1,
  countries: { GB: { lang: 'en-GB', date: '2026-11-28', start: '09:10', fare: { currency: '£', base: 2, perKm: 0.3 } } },
  regions: { 'test-shire': { name: 'Testshire', country: 'GB', origin: { lat: 54, lon: -2 } } },
  places: [['north', 'North', 54.2, -2, 'test-shire', 'NTH'], ['middle', 'Middle', 54.1, -2, 'test-shire', ''], ['south', 'South', 54, -2, 'test-shire', ''], ['east', 'East', 54.1, -1.8, 'test-shire', '', ['Dwyrain'], ['town', 12000]], ['west', 'West', 54.1, -2.2, 'test-shire', '', [], ['hamlet']]],
  corridors: {
    'north-south': { name: 'North to South', region: 'test-shire', stations: ['north', 'middle', 'south'], km: 22, osm: 1 },
    'middle-east': { name: 'Middle to East', region: 'test-shire', stations: ['middle', 'east'], km: 13, osm: 2 },
    'copy-of-built': { name: 'Stockport to Piccadilly', region: 'manchester', stations: ['stockport', 'piccadilly'], km: 9, osm: 3 },
  },
  operators: { 'Test Rail': { country: 'GB', lang: 'en-GB' } },
  units: { 'Class 195': { cars: 2 } },
  patterns: [
    { id: 'test-rail-north-south', corridor: 'north-south', operator: 'Test Rail', headsign: 'South', unit: 'Class 195', cars: 2, calls: [[0, -1, 0], [1, 12, 13], [2, 25, -1]], minutes: [5, 35], hours: [6, 23] },
    { id: 'test-rail-middle-east', corridor: 'middle-east', operator: 'Test Rail', headsign: 'East', unit: 'Class 195', cars: 2, calls: [[0, -1, 0], [1, 10, -1]], minutes: [0, 30], hours: [6, 23] },
    { id: 'test-rail-copy', corridor: 'copy-of-built', operator: 'Test Rail', headsign: 'Manchester Piccadilly', unit: 'Class 195', cars: 2, calls: [[0, -1, 0], [1, 7, -1]], every: 10, hours: [6, 23] },
  ],
  announce: { 'en-GB': { board: 'This is {op} to {to}, calling at {calls}.', next: 'The next station is {next}.', last: '{next}, where this train terminates.', and: ' and ' } },
});
const fresh = (): NetworkDef => JSON.parse(JSON.stringify(builtNet)) as NetworkDef;

test('skeleton: a station\'s mapped platforms and buildings come back from its region\'s file, to a few centimetres', () => {
  const lat = 50.1234, lon = 8.5678, ring: [number, number][] = [[50.12341, 8.56781], [50.12361, 8.56811], [50.12358, 8.56815], [50.12338, 8.56785]];
  const back = decodeLine6(encode6(ring, lat, lon) as string, lat, lon);
  assert.equal(back.length, 4);
  for (let k = 0; k < 4; k++) assert.ok(metres(back[k]!, ring[k]!) < 0.15);
  const idx = { stations: [['', 'Somewhere', 0, 50.12, 8.57]], regions: {}, regionIds: ['r'], countries: {} } as unknown as SkeletonIndexDef;
  const file = { region: 'r', stations: { 0: { p: [['1;2', encode6(ring, lat, lon), 1 | 4 | 64, 'way/9'], ['3', encode6(ring.slice(0, 2), lat, lon), 32, 'way/10', { track: 'B', width: 4.5, height: 0.76 }]], s: [['building', encode6(ring, lat, lon), 'way/11', { name: 'Somewhere', levels: 2 }]] } } };
  const p = stationParts(idx, file as never, 'somewhere', { id: 'somewhere', name: 'Somewhere', lat, lon, lang: 'de-DE' });
  const [a, b] = p.platforms!;
  assert.equal(a!.id, '1;2'); assert.equal(a!.outline!.length, 4); assert.ok(a!.shelter && a!.lit && !a!.bench); assert.match(a!.note!, /Numbered by rule/);
  assert.equal(b!.edge!.length, 2); assert.equal(b!.outline, undefined); assert.equal(b!.track, 'B'); assert.equal(b!.width, 4.5); assert.equal(b!.height, 0.76);
  assert.deepEqual(p.structures!.map(s => [s.kind, s.name, s.levels, s.osm]), [['building', 'Somewhere', 2, 'way/11']]);
  assert.equal(stationParts(idx, { region: 'r', stations: {} }, 'somewhere', p), p, 'one with none unchanged');
});

test('sheds: a roof with 60 m of track more than 3 m inside is a shed; an island\'s canopy over its edges isn\'t', () => {
  const rect = (x0: number, x1: number, z0: number, z1: number) => [{ x: x0, z: z0 }, { x: x1, z: z0 }, { x: x1, z: z1 }, { x: x0, z: z1 }];
  const track = (z: number) => [{ x: -200, z }, { x: 200, z }];
  assert.equal(overTracks(rect(-100, 100, -20, 20), [track(0)]), true, 'a span over the line');
  assert.equal(overTracks(rect(-100, 100, -5, 5), [track(4)]), false, 'a canopy overhanging a track by a metre');
  assert.equal(overTracks(rect(-25, 25, -20, 20), [track(0)]), false, 'only 44 m deep inside');
  assert.equal(shedKind({ building: 'train_station' }, true), 'shed'); assert.equal(shedKind({ building: 'train_station' }, false), 'building');
  assert.equal(shedKind({ building: 'roof', 'roof:shape': 'round' }, false), 'shed'); assert.equal(shedKind({ building: 'roof' }, false), 'canopy');
});

test('skeleton: folds into the network, the built places and lines winning; its regions bare', () => {
  const net = addSkeleton(fresh(), idx());
  assert.equal(net.places.north?.region, 'test-shire');
  assert.equal(net.places.stockport?.region, builtNet.places.stockport!.region, 'a built place keeps its own record');
  assert.equal(net.regions['test-shire']?.bare, true);
  assert.equal(net.corridors['north-south']?.tier, 0);
  assert.equal(net.corridors['copy-of-built'], undefined, 'a line a built corridor serves all of is left out');
  assert.ok(!net.patterns.some(p => p.id === 'test-rail-copy'));
  const p = net.patterns.find(x => x.id === 'test-rail-north-south')!;
  assert.deepEqual(p.calls.map(c => c.place), ['north', 'middle', 'south']);
  assert.equal(p.announcements?.[0]?.text, 'This is Test Rail to South, calling at Middle and South.');
  assert.ok(stationIndex(net).some(s => s.id === 'east' && s.alt.includes('Dwyrain')));
  assert.equal(placeOf(net, 'east')?.name, 'East');
  assert.deepEqual(placeOf(net, 'east')?.settlement, { kind: 'town', population: 12000 }, 'the settlement round it, for the scenery');
  assert.deepEqual(placeOf(net, 'west')?.settlement, { kind: 'hamlet' });
  assert.equal(net.places.west?.alt, undefined);
});

test('skeleton: a station it has under another id near a built one is the built one (one id per station)', () => {
  const x = idx(), st = builtNet.places.stockport!;
  x.places.push(['stockport-and-edgeley', 'Stockport & Edgeley', st.lat + 0.0005, st.lon, 'test-shire', '']);
  x.corridors['south-stockport'] = { name: 'South to Stockport', region: 'test-shire', stations: ['south', 'stockport-and-edgeley'], km: 60, osm: 4 };
  x.patterns.push({ id: 'test-rail-stockport', corridor: 'south-stockport', operator: 'Test Rail', headsign: 'Stockport', unit: 'Class 195', cars: 2, calls: [[0, -1, 0], [1, 40, -1]], minutes: [10], hours: [6, 23] });
  const net = addSkeleton(fresh(), x);
  assert.equal(net.places['stockport-and-edgeley'], undefined, 'not a second station');
  assert.deepEqual(net.corridors['south-stockport']?.paths.main!.stations, ['south', 'stockport']);
  assert.deepEqual(net.patterns.find(p => p.id === 'test-rail-stockport')!.calls.map(c => c.place), ['south', 'stockport']);
});

test('skeleton: one station, one place within the skeleton (same code, name or other name within 400 m); overlapping names stay two', () => {
  const x = idx(), [, , lat, lon] = x.places.find(p => p[0] === 'north')!;
  x.places.push(['north-nth', 'North', lat + 0.001, lon, 'test-shire', 'NTH']);
  x.places.push(['big-junction', 'Big Junction', lat + 0.03, lon, 'test-shire', 'BJN', ['Junction']], ['junction', 'Junction', lat + 0.0305, lon, 'test-shire', 'JNX']);
  x.places.push(['junction-bridge', 'Junction Bridge', lat + 0.031, lon, 'test-shire', 'JNB']);
  const net = addSkeleton(fresh(), x);
  assert.equal(net.places['north-nth'], undefined, 'the same code: one station');
  assert.equal(net.places.junction, undefined, 'another name of a station: that station');
  assert.ok(net.places['big-junction'] && net.places['junction-bridge'], 'names that only overlap: two stations');
});

test('skeleton: a built station is listed under the region the skeleton has it in, its frame kept', () => {
  const x = idx(), st = builtNet.places.stockport!;
  x.places.push(['stockport-and-edgeley', 'Stockport & Edgeley', st.lat + 0.0005, st.lon, 'test-shire', '']);
  const net = addSkeleton(fresh(), x), p = net.places.stockport!;
  assert.equal(p.area, 'test-shire');
  assert.equal(p.region, st.region, 'drawn in its own frame still');
});

test('planner: across two skeleton lines with a change where they meet', () => {
  const net = addSkeleton(fresh(), idx());
  const ways = plan(net, 'north', 'east', 9 * 3600, 1);
  assert.equal(ways.length, 1);
  assert.deepEqual(ways[0]!.rides.map(r => [r.corridor, r.from, r.to]), [['north-south', 'north', 'middle'], ['middle-east', 'middle', 'east']]);
  assert.ok(ways[0]!.rides[1]!.dep - ways[0]!.rides[0]!.arr >= 5 * 60, 'the change allows the connection time');
  assert.ok(destinations(net, 'north').includes('east') && starts(net).includes('middle'));
});

test('planner: a skeleton train is never offered between two places the built lines go between', () => {
  const net = fresh();
  net.places.marple = { name: 'Marple', lat: 53.3941, lon: -2.0624, lang: 'en-GB', region: 'manchester', kind: 'station' };
  net.corridors['marple-piccadilly'] = { name: 'Marple to Manchester Piccadilly', region: 'manchester', ref: 'main', paths: { main: { stations: ['marple', 'stockport', 'piccadilly'] } }, tier: 0 };
  net.patterns.push({ id: 'fast', corridor: 'marple-piccadilly', path: 'main', service: { operator: 'Northern', headsign: 'Manchester Piccadilly', unit: 'Class 195', cars: 2, lang: 'en-GB' },
    calls: [{ place: 'marple', dep: 0 }, { place: 'stockport', arr: 20, dep: 21 }, { place: 'piccadilly', arr: 27 }], every: 5, hours: [6, 23] });
  const w = plan(net, 'stockport', 'piccadilly', morning(net, 'stockport'), 1);
  assert.ok(w.length && w.every(x => x.rides.every(r => r.corridor === 'stockport-piccadilly')), 'Stockport to Piccadilly stays on the built corridor');
  const c = plan(net, 'marple', 'piccadilly', morning(net, 'stockport'), 1);
  assert.ok(c.some(x => x.rides[0]!.corridor === 'marple-piccadilly' && x.rides[0]!.from === 'marple'), 'from Marple the skeleton train goes through');
});

test('route: a skeleton journey builds from the region file, its legs tier 0 on flat ground', () => {
  const net = addSkeleton(fresh(), idx());
  const ways = plan(net, 'north', 'east', morning(net, 'north'), 1), n = needs(net, ways);
  const line = (a: [number, number], b: [number, number]) => encodeLine([a, [(a[0] + b[0]) / 2, a[1] + 0.001], b]);
  const file: SkeletonRegionDef = { region: 'test-shire', corridors: {
    'north-south': { line: line([54.2, -2], [54, -2]), speeds: [[0, 75]], electrified: [[0, false]], stations: [['north', 0], ['middle', 11135], ['south', 22270]], features: [['tunnel', 'Test Tunnel', 3000, 3400]] },
    'middle-east': { line: line([54.1, -2], [54.1, -1.8]), speeds: [[0, 60], [5000, 75]], stations: [['middle', 0], ['east', 13070]] },
  } };
  const parts: Parts = { places: {}, corridors: {}, tracks: {}, links: {} };
  for (const id of n.places) parts.places[id] = placeOf(net, id)!;
  for (const id of n.corridors) parts.corridors[id] = corridorOf(net, id, file)!;
  const route = routeFor(net, parts, ways, { from: 'north', to: 'east', clock: morning(net, 'north') });
  const rails = route.legs.filter(l => l.kind === 'rail');
  assert.equal(rails.length, 2);
  assert.ok(rails.every(l => l.kind === 'rail' && l.tier === 0 && l.track.length > 500));
  assert.equal(route.bare, true);
  assert.deepEqual(n.corridors.sort(), ['middle-east', 'north-south'], 'a skeleton journey loads only the lines it rides');
  const first = rails[0]!; assert.equal(first.kind === 'rail' && first.features[0]?.name, 'Test Tunnel');
});

// the real skeleton, where it's been built
const dir = new URL('../src/data/network/skeleton/', import.meta.url);
const real = existsSync(new URL('index.json', dir));
/** The real skeleton's index with every country's lines folded in. */
const realNet = (sk: SkeletonIndexDef): { net: NetworkDef; lines: SkeletonLinesDef } => {
  const net = addSkeleton(fresh(), sk), lines: SkeletonLinesDef = { corridors: { ...sk.corridors }, patterns: [...(sk.patterns ?? [])] };
  for (const cc of Object.keys(sk.countries)) {
    const pf = new URL(`places/${cc}.json`, dir); if (existsSync(pf)) addSkeletonPlaces(net, sk, JSON.parse(readFileSync(pf, 'utf8')) as SkeletonPlacesDef);
    const f = new URL(`lines/${cc}.json`, dir); if (!existsSync(f)) continue;
    const l = JSON.parse(readFileSync(f, 'utf8')) as SkeletonLinesDef;
    addSkeletonLines(net, sk, l); Object.assign(lines.corridors, l.corridors); lines.patterns.push(...l.patterns);
  }
  return { net, lines };
};
test('skeleton: Great Britain plans across lines quickly, and the built journeys are as they were', { skip: !real && 'no skeleton built' }, () => {
  const sk = JSON.parse(readFileSync(new URL('index.json', dir), 'utf8')) as SkeletonIndexDef;
  const { net, lines } = realNet(sk);
  assert.ok(Object.keys(net.places).length > 2000, 'thousands of stations');
  const id = (name: string) => Object.entries(net.places).find(([, p]) => p.name === name)?.[0] ?? '';
  const t0 = performance.now();
  // (and the longest: Penzance to Thurso runs on into the next day; Manchester to Fürth over five countries' lines)
  const pairs = [['stockport', 'Edinburgh Waverley'], ['Liverpool Lime Street', 'Norwich'], ['London Euston', 'Glasgow Central'], ['Cardiff Central', 'York'], ['Penzance', 'Thurso'], ['piccadilly', 'Fürth (Bayern) Hauptbahnhof']];
  for (const [a, b] of pairs) {
    const from = net.places[a!] ? a! : id(a!), to = id(b!);
    assert.ok(from && to, `${a} and ${b} are stations`);
    const ways = plan(net, from, to, morning(net, from), 1);
    assert.ok(ways.length, `${a} to ${b} plans`);
    // each change where the train before arrives, or a short walk from it
    for (const w of ways) for (let k = 1; k < w.rides.length; k++) { const a = net.places[w.rides[k - 1]!.to]!, b = net.places[w.rides[k]!.from]!; assert.ok(metres([a.lat, a.lon], [b.lat, b.lon]) <= WALK_M, 'each change is where the train before arrives, or a walk away'); }
  }
  const ms = (performance.now() - t0) / pairs.length;
  assert.ok(ms < 600, `a plan takes ${ms.toFixed(0)} ms`);
  // the built journey: straight there on the built corridor
  const w = plan(net, 'stockport', 'piccadilly', morning(net, 'stockport'), 1);
  assert.ok(w.every(x => x.rides.every(r => r.corridor === 'stockport-piccadilly')));
  // every skeleton line has its body in its region's file, its stations in order along its track
  const bodies = new Map<string, SkeletonRegionDef>();
  const ids = idsOf(sk);
  for (const [cid, c] of Object.entries(lines.corridors)) {
    const file = c.file ?? c.region;
    let f = bodies.get(file);
    if (!f) { f = JSON.parse(readFileSync(new URL(`regions/${file}.json`, dir), 'utf8')) as SkeletonRegionDef; bodies.set(file, f); }
    const raw = f.corridors[cid]; assert.ok(raw, `${cid} has its body`);
    const b = 'reverse' in raw ? reverseBody(f.corridors[raw.reverse] as SkeletonCorridorDef) : raw;
    const own = c.stations ?? [...(lines.corridors[c.twin ?? '']?.stations ?? [])].reverse();
    assert.deepEqual(b.stations.map(s => s[0]), own.map(s => (typeof s === 'number' ? ids[s] : s)));
    assert.ok(b.stations.every((s, i) => !i || s[1] > b.stations[i - 1]![1]), `${cid}'s stations in order`);
  }
  void partsFor;
});

test('skeleton: a country\'s lines fold in after the index, a line over a border once from either file', () => {
  const x = idx(), { corridors, patterns, ...index } = x;
  const net = addSkeleton(fresh(), { ...index, version: 2 });
  assert.equal(net.places.north?.region, 'test-shire', 'the stations come with the index');
  assert.equal(net.corridors['north-south'], undefined, 'the lines wait for their country\'s file');
  const a: SkeletonLinesDef = { country: 'GB', corridors: { 'north-south': corridors['north-south']! }, patterns: patterns.filter(p => p.corridor === 'north-south') };
  const b: SkeletonLinesDef = { country: 'FR', corridors: { 'north-south': corridors['north-south']!, 'middle-east': corridors['middle-east']! }, patterns: patterns.filter(p => p.corridor !== 'copy-of-built') };
  addSkeletonLines(net, x, a); addSkeletonLines(net, x, b);
  assert.equal(net.patterns.filter(p => p.id === 'test-rail-north-south').length, 1);
  assert.ok(net.corridors['middle-east'] && plan(net, 'north', 'east', 9 * 3600, 1).length === 1);
});

test('skeleton: a journey loads the lines of the countries on the shortest ways between its ends\'', () => {
  const c = (links: string[]) => ({ lang: 'en-GB', date: '2026-11-28', start: '09:10', fare: { currency: '€', base: 1, perKm: 0.1 }, links });
  const sk = { ...idx(), version: 2 as const, countries: { GB: c(['FR', 'BE']), FR: c(['GB', 'BE', 'DE', 'CH']), BE: c(['GB', 'FR', 'NL', 'DE']), NL: c(['BE', 'DE']), DE: c(['FR', 'BE', 'NL', 'CH']), CH: c(['FR', 'DE']) } };
  assert.deepEqual(countriesBetween(sk, 'GB', 'DE'), ['BE', 'DE', 'FR', 'GB']);
  assert.deepEqual(countriesBetween(sk, 'GB', 'CH'), ['CH', 'FR', 'GB']);
  assert.deepEqual(countriesBetween(sk, 'BE', 'NL'), ['BE', 'NL']);
  assert.deepEqual(countriesBetween(sk, 'FR', 'FR'), ['FR']);
  assert.deepEqual(countriesBetween(sk, 'FR', 'US'), ['FR'], 'a country it doesn\'t cover has no lines');
});

test('planner: a walk to a station near by that no train joins (Euston to St Pancras), out of sight', () => {
  const x = idx();
  // Middle Road, 500 m from East, on a line of its own to Far
  x.places.push(['middle-road', 'Middle Road', 54.1, -1.7923, 'test-shire', ''], ['far', 'Far', 54.1, -1.6, 'test-shire', '']);
  x.corridors['middle-road-far'] = { name: 'Middle Road to Far', region: 'test-shire', stations: ['middle-road', 'far'], km: 12, osm: 5 };
  x.patterns.push({ id: 'test-rail-far', corridor: 'middle-road-far', operator: 'Test Rail', headsign: 'Far', unit: 'Class 195', cars: 2, calls: [[0, -1, 0], [1, 12, -1]], minutes: [10, 40], hours: [6, 23] });
  const net = addSkeleton(fresh(), x);
  const ways = plan(net, 'north', 'far', 9 * 3600, 1);
  assert.ok(ways.length >= 1);
  const w = ways[0]!;
  assert.deepEqual(w.rides.map(r => [r.from, r.to]), [['north', 'middle'], ['middle', 'east'], ['middle-road', 'far']]);
  assert.ok(w.rides[2]!.dep - w.rides[1]!.arr >= 7 * 60, 'the walk and the connection time between');
  assert.equal(plan(net, 'north', 'middle-road', 9 * 3600, 1).length, 0, 'never a walk to the end');
});

test('skeleton: a version 3 index holds every station in brief, each country\'s places in full when they come', () => {
  const x = idx(), { corridors, patterns, places, ...rest } = x, regionIds = ['test-shire'];
  const v3: SkeletonIndexDef = { ...rest, version: 3, regionIds, stations: places.map(([id, name, lat, lon, , , alt]) => [id, name, 0, Math.round(lat * 100) / 100, Math.round(lon * 100) / 100, ...(alt?.length ? [alt] : [])] as SkeletonStation) };
  const net = addSkeleton(fresh(), v3);
  assert.equal(net.places.east?.name, 'East', 'in brief at once, for the picker');
  assert.deepEqual(directoryOf(v3).find(d => d.id === 'east'), { id: 'east', name: 'East', region: 'test-shire', country: 'GB', alt: ['Dwyrain'] });
  const file: SkeletonPlacesDef = { country: 'GB', places: places.map(([, , lat, lon, , code, , st], i) => [i, lat, lon, code, st ?? []]) };
  addSkeletonPlaces(net, v3, file);
  assert.deepEqual(net.places.east?.settlement, { kind: 'town', population: 12000 }, 'in full once its country comes');
  addSkeletonLines(net, v3, { corridors, patterns });
  assert.equal(plan(net, 'north', 'east', 9 * 3600, 1).length, 1);
});

test('skeleton: a journey to a station just past the end of its line\'s track still runs there (Mallaig)', () => {
  const track: [number, number][] = [[57, -5.9], [57.01, -5.9], [57.02, -5.9]];
  const c = { name: 'Line', region: 'test-shire', ref: 'main', tier: 0 as const, features: [],
    paths: { main: { track, speeds: [[0, 60]] as [number, number][], stations: [{ place: 'morar', at: 1000 }, { place: 'mallaig', at: 2300 }] } } } as unknown as Parameters<typeof clipSkeleton>[0];
  const cut = clipSkeleton(c, 'morar', 'mallaig', { lat: 57, lon: -5.9 }), st = cut.paths.main!.stations;
  assert.deepEqual(st.map(x => x.place), ['morar', 'mallaig']);
  assert.ok(st[1]!.at - st[0]!.at > 800, `Morar to Mallaig is ${Math.round(st[1]!.at - st[0]!.at)} m`);
});

test('planner: a sleeper sells no short hops (its least ride)', () => {
  const net = fresh();
  const at = (lat: number) => ({ lat, lon: 14.4, lang: 'cs-CZ', region: 'manchester', kind: 'station' as const });
  net.places['sl-a'] = { name: 'A', ...at(50) }; net.places['sl-b'] = { name: 'B', ...at(50.05) }; net.places['sl-c'] = { name: 'C', ...at(48.2) };
  net.corridors['sl-line'] = { name: 'A to C', region: 'manchester', ref: 'main', paths: { main: { stations: ['sl-a', 'sl-b', 'sl-c'] } }, tier: 0 };
  net.patterns.push({ id: 'sleeper', corridor: 'sl-line', path: 'main', service: { operator: 'Night', headsign: 'C', unit: 'Sleeper coaches', cars: 12, lang: 'cs-CZ' },
    calls: [{ place: 'sl-a', dep: 0 }, { place: 'sl-b', arr: 7, dep: 10 }, { place: 'sl-c', arr: 420 }], minutes: [30], hours: [22, 22], minRide: 120 });
  const clock = 21 * 3600;
  assert.equal(plan(net, 'sl-a', 'sl-b', clock, 1).length, 0, 'not A to B, seven minutes on a sleeper');
  assert.ok(plan(net, 'sl-a', 'sl-c', clock, 1).length, 'A to C overnight');
  assert.ok(plan(net, 'sl-b', 'sl-c', clock, 1).length, 'B to C overnight');
});
