// The network (src/data/network/, src/sim/network.ts): it's consistent (every corridor in the index has its file and
// the same paths and stations in order along each track, every place a train calls at is a place, corridors meet at
// junctions at a station both serve, each platform a train stops at stands beside the track it stops on); the
// timetable is generated the same for the same seed and moves only the patterns not pinned to the minute; and the
// planner finds the expected ways (straight there, a change at Piccadilly, nothing between regions). node:test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { timetable, plan, starts, destinations, routeFor, morning, fareFor, daySeed, departuresFrom } from '../src/sim/network.ts';
import { Track } from '../src/sim/route.ts';
import { toXZ } from '../src/sim/geo.ts';
import type { CorridorDef, NetworkDef, PlaceFileDef } from '../src/sim/types.ts';
import { net, partsFor, routeOf } from './net.ts';
import { Journey } from '../src/sim/journey.ts';

const dir = new URL('../src/data/network/', import.meta.url);
const file = <T>(p: string): T => JSON.parse(readFileSync(new URL(p, dir), 'utf8')) as T;
const hm = (s: string) => { const [h = 0, m = 0] = s.split(':').map(Number); return h * 3600 + m * 60; };

test('network: every corridor has its file, with the index\'s paths, its stations in order and on the track', () => {
  for (const [id, c] of Object.entries(net.corridors)) {
    const f = file<CorridorDef>(`corridors/${id}.json`);
    assert.equal(f.region, c.region); assert.equal(f.ref, c.ref); assert.ok(f.paths[c.ref], `${id}: its reference path`);
    assert.deepEqual(Object.keys(f.paths).sort(), Object.keys(c.paths).sort(), `${id}: paths`);
    const origin = net.regions[c.region]!.origin;
    for (const [pid, p] of Object.entries(f.paths)) {
      assert.deepEqual(p.stations.map(s => s.place), c.paths[pid]!.stations, `${id}/${pid}: stations`);
      const t = new Track(p.track, origin);
      for (let i = 0; i < p.stations.length; i++) {
        const s = p.stations[i]!; assert.ok(net.places[s.place], `${id}/${pid}: ${s.place} is a place`);
        assert.ok(s.at > 0 && s.at < t.length, `${id}/${pid}: ${s.place} on the track`);
        if (i) assert.ok(s.at > p.stations[i - 1]!.at, `${id}/${pid}: ${s.place} after ${p.stations[i - 1]!.place}`);
        // the station stands by the track there
        const pl = net.places[s.place]!, q = toXZ(pl.lat, pl.lon, origin), near = t.nearest(q.x, q.z);
        assert.ok(Math.abs(near.offset) < 250 && Math.abs(near.s - s.at) < 600, `${id}/${pid}: ${s.place} is by the line (${near.offset.toFixed(0)} m off, ${(near.s - s.at).toFixed(0)} m along)`);
      }
    }
    for (const f2 of f.features) assert.ok(f2.from <= f2.to, `${id}: ${f2.id} runs forwards`);
  }
  for (const id of Object.keys(net.places)) assert.ok(existsSync(new URL(`places/${id}.json`, dir)), `${id}: its file`);
  for (const id of Object.keys(net.links)) assert.ok(existsSync(new URL(`links/${id}.json`, dir)), `${id}: its file`);
});

test('network: corridors join at junctions at a station each serves, in one region', () => {
  assert.ok(net.junctions.length >= 1);
  for (const j of net.junctions) {
    assert.ok(net.places[j.place], `${j.id}: its place`);
    assert.ok(j.corridors.length >= 2);
    for (const c of j.corridors) assert.ok(Object.values(net.corridors[c]!.paths).some(p => p.stations.includes(j.place)), `${j.id}: ${c} serves ${j.place}`);
    assert.equal(new Set(j.corridors.map(c => net.corridors[c]!.region)).size, 1);
  }
  // every pair of corridors that share a station is a junction
  const ids = Object.keys(net.corridors);
  for (let a = 0; a < ids.length; a++) for (let b = a + 1; b < ids.length; b++) {
    const sa = new Set(Object.values(net.corridors[ids[a]!]!.paths).flatMap(p => p.stations));
    const shared = Object.values(net.corridors[ids[b]!]!.paths).flatMap(p => p.stations).filter(s => sa.has(s));
    for (const p of new Set(shared)) assert.ok(net.junctions.some(j => j.place === p && j.corridors.includes(ids[a]!) && j.corridors.includes(ids[b]!)), `${ids[a]} and ${ids[b]} meet at ${p}`);
  }
});

test('network: every pattern calls at its path\'s stations in order, and each platform it stops at is beside its track', () => {
  for (const p0 of net.patterns) {
    // a train that runs on from one corridor to the next: each corridor with the calls on it (the junction's on both)
    const ends = (p0.then ?? []).map(t => t.call), segs = [{ corridor: p0.corridor, path: p0.path, from: 0 }, ...(p0.then ?? []).map(t => ({ corridor: t.corridor, path: t.path, from: t.call }))];
    for (const [k, sg] of segs.entries()) {
    const nx = p0.then?.[k], to = nx ? (p0.calls[nx.call]?.place === nx.from ? nx.call : nx.call - 1) : p0.calls.length - 1;
    const p = { ...p0, corridor: sg.corridor, path: sg.path, calls: p0.calls.slice(sg.from, to + 1), alts: k ? undefined : p0.alts };
    if (k) assert.ok(ends.includes(sg.from), `${p0.id}: joins at a call`);
    const c = file<CorridorDef>(`corridors/${p.corridor}.json`), origin = net.regions[c.region]!.origin;
    const paths = [p.path, ...(p.alts ?? []).map(a => a.path)];
    for (const pid of paths) {
      const P = c.paths[pid]; assert.ok(P, `${p.id}: path ${pid}`);
      const order = p.calls.map(x => P.stations.findIndex(s => s.place === x.place));
      assert.ok(order.every((k, i) => k >= 0 && (i === 0 || k > order[i - 1]!)), `${p.id}/${pid}: calls in the path's order`);
      const t = new Track(P.track, origin);
      for (const [ci, call] of p.calls.entries()) {
        // (a train that crosses over beyond the junction's platform stops beside the track it came in on, not this one's)
        if (ci === 0 && k && p0.then?.[k - 1]?.cross) continue;
        const alt = p.alts?.find(a => a.path === pid && a.place === call.place), platform = alt ? alt.platform : call.platform;
        if (!platform) continue;
        const pf = file<PlaceFileDef>(`places/${call.place}.json`).platforms?.find(x => x.id === platform);
        assert.ok(pf, `${p.id}: ${call.place} platform ${platform} is mapped`);
        const at = alt?.at?.[call.place] ?? (pid === p.path ? call.at : undefined) ?? P.stations.find(s => s.place === call.place)!.at;
        const stop = t.at(at), pts = (pf!.edge ?? pf!.outline ?? []).map(([la, lo]) => toXZ(la, lo, origin));
        const d = Math.min(...pts.map(q => Math.hypot(q.x - stop.x, q.z - stop.z)));
        // within half a long platform of where the train's middle stops, and beside the track (a body's width and a bit)
        const off = Math.min(...pts.map(q => Math.abs(t.nearest(q.x, q.z).offset)));
        assert.ok(d < 200 && off < 6, `${p.id}/${pid}: ${call.place} ${platform}: ${d.toFixed(0)} m from the stop, ${off.toFixed(1)} m from the track`);
      }
    }
    }
    for (const x of p0.calls.slice(1)) assert.ok((x.arr ?? x.dep ?? 0) > 0, `${p0.id}: later calls are later`);
  }
});

test('timetable: the same seed gives the same departures; a pattern pinned to its minutes never moves; one by `every` moves with the seed', () => {
  const a = timetable(net, hm('06:00'), hm('12:00'), 7), b = timetable(net, hm('06:00'), hm('12:00'), 7);
  assert.deepEqual(a.map(d => [d.id, d.calls]), b.map(d => [d.id, d.calls]));
  assert.deepEqual(timetable(net, hm('06:00'), hm('12:00'), 8).map(d => d.id), a.map(d => d.id), 'pinned patterns ignore the seed');
  assert.ok(a.every((d, i) => !i || d.dep >= a[i - 1]!.dep), 'in order of leaving');
  assert.ok(a.some(d => d.id === 'northern-stopper-0912') && a.some(d => d.id === 'northern-stopper-0942'), 'two stoppers an hour');
  // a pattern by `every`: its minute past the hour is drawn from the seed
  const loose: NetworkDef = { ...net, patterns: [{ ...net.patterns[0]!, id: 'loose', minutes: undefined, every: 20, hours: [7, 9] }] };
  const at = (seed: number) => timetable(loose, 0, 86400, seed).map(d => d.dep);
  assert.deepEqual(at(3), at(3));
  assert.ok([1, 2, 3, 4, 5, 6].some(s => JSON.stringify(at(s)) !== JSON.stringify(at(3))), 'another seed, another minute');
  for (const s of [1, 2, 3]) { const t = at(s); assert.equal(t.length, 9); assert.ok(t.every((x, i) => !i || x - t[i - 1]! === 1200)); }
  assert.equal(daySeed('2026-11-28'), daySeed('2026-11-28'));
});

test('planner: Stockport to Piccadilly is the train straight there; Oxford Road direct through platforms 13 and 14; the airport changes at Piccadilly', () => {
  const clock = morning(net, 'stockport');
  const direct = plan(net, 'stockport', 'piccadilly', clock, 1);
  assert.equal(direct.length, 1); assert.equal(direct[0]!.id, 'direct'); assert.deepEqual(direct[0]!.best, ['fastest', 'fewest changes']);
  assert.equal(direct[0]!.rides[0]!.trip, 'avanti-euston-0915', 'the fastest is the Avanti');
  // Oxford Road: the real trains through Piccadilly's platforms 13 and 14 (the owner's choice, 30 November)
  const or = plan(net, 'stockport', 'oxford-road', clock, 1)[0]!;
  assert.equal(or.changes, 0); assert.deepEqual(or.rides.map(r => [r.corridor, r.from, r.to]), [['stockport-oxford-road', 'stockport', 'oxford-road']]);
  // the airport: the Styal line leaves from the terminal, a change at Piccadilly
  const on = plan(net, 'stockport', 'manchester-airport', clock, 1)[0]!;
  assert.equal(on.id, 'via-piccadilly'); assert.equal(on.changes, 1);
  assert.deepEqual(on.rides.map(r => [r.corridor, r.from, r.to]), [['stockport-piccadilly', 'stockport', 'piccadilly'], ['piccadilly-manchester-airport', 'piccadilly', 'manchester-airport']]);
  assert.ok(on.rides[1]!.dep >= on.rides[0]!.arr + 15 * 60, 'Piccadilly\'s connection time kept');
  // only the stoppers serve Heaton Chapel and Levenshulme (the line's own, and Northern's through from Hazel Grove and
  // Alderley Edge)
  const local = plan(net, 'heaton-chapel', 'levenshulme', clock, 1);
  assert.equal(local.length, 1); assert.match(local[0]!.rides[0]!.trip, /^northern-/);
  // nothing between regions, nor anywhere no train goes
  assert.deepEqual(plan(net, 'stockport', 'heilbronn-hbf', clock, 1), []);
  assert.deepEqual(plan(net, 'stockport', 'stockport', clock, 1), []);
  assert.equal(plan(net, 'neckarsulm', 'heilbronn-hbf', morning(net, 'neckarsulm'), 1)[0]?.rides[0]!.trip, 're8-stuttgart-1024');
});

test('planner: the places to start from and go to', () => {
  const s = starts(net);
  for (const p of ['stockport', 'heaton-chapel', 'levenshulme', 'piccadilly', 'neckarsulm']) assert.ok(s.includes(p), p);
  assert.ok(!s.includes('ardwick') && !s.includes('mersey-square'));
  for (const p of ['heaton-chapel', 'levenshulme', 'piccadilly', 'oxford-road']) assert.ok(destinations(net, 'stockport').includes(p), p);
  assert.ok(!destinations(net, 'stockport').includes('neckarsulm'), 'nothing in another region');
  assert.deepEqual(destinations(net, 'neckarsulm'), ['heilbronn-hbf']);
});

test('route: a journey boarding mid-line rides the corridor\'s track from its own call, offering the trains that serve both ends', () => {
  const r = routeOf('heaton-chapel', 'levenshulme');
  const leg = r.legs[0]!; assert.ok(leg.kind === 'rail');
  if (leg.kind !== 'rail') return;
  assert.equal(leg.corridor, 'stockport-piccadilly');
  assert.deepEqual(leg.calls.map(c => c.place), ['heaton-chapel', 'levenshulme']);
  assert.ok(leg.calls[0]!.at > 3000, 'the train runs in along the line from Stockport');
  assert.ok((leg.services ?? []).every(s => /^northern-/.test(s.pattern ?? '')), 'the stoppers only');
  assert.ok((leg.services ?? []).some(s => s.pattern === 'northern-stopper'));
  assert.equal(r.ways![0]!.replace, undefined, 'no coach: it replaces Stockport to Piccadilly only');
  assert.equal(r.name, 'Heaton Chapel to Levenshulme');
});

test('route: the ticket\'s fare follows the distance, in the region\'s money', () => {
  assert.equal(fareFor(net, routeOf('stockport', 'piccadilly')), '£5.30');
  assert.match(fareFor(net, routeOf('heaton-chapel', 'levenshulme')), /^£[23]\.\d0$/);
  assert.match(fareFor(net, routeOf('neckarsulm', 'heilbronn-hbf')), /^€\d\.\d0$/);
});

test('route: a time of day with no train falls back to none, and the files a route needs are enough', () => {
  const ways = plan(net, 'stockport', 'piccadilly', hm('03:00'), 1);
  assert.ok(ways.length === 1 && ways[0]!.dep >= hm('06:00'), 'the first train of the day');
  const r = routeFor(net, partsFor(ways), ways, { from: 'stockport', to: 'piccadilly', clock: hm('03:00') });
  assert.ok(r.legs.some(l => l.kind === 'rail'));
});

test('network: a train runs on from one corridor to the next, as one leg with its chainage carried through the join', () => {
  // the Hazel Grove stopper running on through Stockport to Piccadilly (corridors that join part-way)
  const through: NetworkDef = structuredClone(net);
  const hg = through.patterns.find(p => p.corridor === 'hazel-grove-stockport')!;
  through.patterns = through.patterns.filter(p => p !== hg);
  through.patterns.push({ ...hg, id: 'test-through', then: [{ corridor: 'stockport-piccadilly', path: 'stockport-3-piccadilly-5', from: 'stockport', call: 3 }],
    calls: [...hg.calls.slice(0, 3), { place: 'stockport', platform: '3', arr: 7, dep: 8 }, { place: 'heaton-chapel', arr: 11, dep: 11 }, { place: 'piccadilly', arr: 19 }] });
  const clock = morning(through, 'hazel-grove'), ways = plan(through, 'hazel-grove', 'piccadilly', clock, 1);
  const way = ways.find(w => w.changes === 0);
  assert.ok(way, 'a way with no change');
  assert.equal(way.rides[0]!.corridor, 'hazel-grove-stockport+stockport-piccadilly');
  // a ride within the first corridor is that corridor alone, one within the second the second alone
  const local = plan(through, 'woodsmoor', 'stockport', clock, 1)[0]!;
  assert.equal(local.rides[0]!.corridor, 'hazel-grove-stockport');
  const on = plan(through, 'stockport', 'heaton-chapel', clock, 1).find(w => w.rides[0]!.trip.startsWith('test-through'));
  if (on) assert.equal(on.rides[0]!.corridor, 'stockport-piccadilly');
  // the route: one rail leg from Hazel Grove to Piccadilly over the stitched track
  const parts = partsFor(ways);
  assert.ok(parts.corridors['hazel-grove-stockport'] && parts.corridors['stockport-piccadilly'], 'both corridors loaded');
  const r = routeFor(through, parts, ways, { from: 'hazel-grove', to: 'piccadilly', clock });
  const leg = r.legs.find(l => l.kind === 'rail' && l.corridor === 'hazel-grove-stockport+stockport-piccadilly');
  assert.ok(leg && leg.kind === 'rail', 'the joined leg');
  const t = new Track(leg.track, r.origin);
  assert.ok(t.length > 14000 && t.length < 17500, `the joined track is both corridors' length less the overlap (${t.length.toFixed(0)} m)`);
  for (let i = 1; i < leg.track.length; i++) { const a = toXZ(...leg.track[i - 1]!, r.origin), b = toXZ(...leg.track[i]!, r.origin); assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 40, `no jump in the track at point ${i}`); }
  const ats = leg.calls.map(c => c.at);
  assert.deepEqual(leg.calls.map(c => c.place), ['hazel-grove', 'woodsmoor', 'davenport', 'stockport', 'heaton-chapel', 'piccadilly']);
  for (let i = 1; i < ats.length; i++) assert.ok(ats[i]! > ats[i - 1]!, `calls in order along the joined track (${ats.join(', ')})`);
  // each call stands by the joined track where it says
  for (const c of leg.calls) { const pl = through.places[c.place]!, q = toXZ(pl.lat, pl.lon, r.origin), n = t.nearest(q.x, q.z); assert.ok(Math.abs(n.s - c.at) < 400 && Math.abs(n.offset) < 200, `${c.place} at ${c.at} by the track (${n.s.toFixed(0)}, ${n.offset.toFixed(0)} m off)`); }
  const ids = leg.features.map(f => f.id); assert.equal(new Set(ids).size, ids.length, 'each feature once');
  for (const f of leg.features) assert.ok(f.from >= 0 && f.to <= t.length + 1 && f.from <= f.to, `${f.id} within the track`);
  assert.equal(r.ways?.find(w => w.id === 'direct')?.legs.length, 1, 'one leg, no walk');
});

test('the next trains out: soonest first from the clock, each going on, and a plan on one rides that very train', () => {
  const clock = hm('10:00'), seed = daySeed('2026-11-28'), deps = departuresFrom(net, 'piccadilly', clock, 6, seed);
  assert.ok(deps.length >= 3, `${deps.length} trains out of Piccadilly`);
  for (let k = 1; k < deps.length; k++) assert.ok(deps[k]!.dep >= deps[k - 1]!.dep);
  for (const d of deps) { assert.ok(d.dep >= clock && d.dep < clock + 7200); assert.notEqual(d.to, 'piccadilly'); assert.ok(d.headsign); }
  assert.equal(new Set(deps.map(d => d.run)).size, deps.length, 'each train once');
  for (const d of deps.slice(0, 3)) {
    const w = plan(net, 'piccadilly', d.to, d.dep - 60, seed, undefined, { first: d.run })[0];
    assert.ok(w, `a way on ${d.run}`);
    assert.equal(w.rides[0]!.trip, d.run); assert.equal(w.rides[0]!.dep, d.dep);
  }
  // past midnight it carries on into the night (or the morning's first)
  assert.ok(departuresFrom(net, 'piccadilly', hm('23:30'), 3, seed, undefined, 10 * 3600).every(d => d.dep >= hm('23:30')));
});

test('a terminus under its own roof is the station, not a tunnel: Paddington\'s shed and Victoria\'s platforms', () => {
  // (OSM tags the tracks under each roof tunnel=yes; read as a bore it darkened the platform and hid the sky)
  for (const [a, b, upTo] of [['london-paddington', 'bristol-temple-meads', 150], ['london-victoria', 'brighton', 300]] as const) {
    const j = new Journey(routeOf(a, b), 1, {}), bores = j.leg.features.filter(f => f.kind === 'tunnel' && f.to - f.from >= 80 && f.from < upTo);
    assert.equal(bores.length, 0, `${a}: ${JSON.stringify(bores.map(f => [f.id, Math.round(f.from), Math.round(f.to)]))}`);
  }
});
