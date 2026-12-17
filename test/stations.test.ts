// The stations as the picker finds them (src/sim/stations.ts): every place a train calls at, with its country from
// its operators and where its trains go; the search ignores accents and case, ranks a name's start first, and finds a
// region's stations by its name; the groups put the country and region asked for first; a station's tier is read from
// its lines where they give one; and the iconic journeys (src/data/iconic.json) are well formed, the built ones
// plannable. node:test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fold, grouped, search, stationIndex, type Station } from '../src/sim/stations.ts';
import { destinations, starts } from '../src/sim/network.ts';
import { net } from './net.ts';

const list = stationIndex(net), byId = new Map(list.map(s => [s.id, s]));
const ids = (ss: Station[]) => ss.map(s => s.id);

test('stations: every place a train calls at, with its region, country and destinations', () => {
  const called = new Set(net.patterns.flatMap(p => p.calls.map(c => c.place)));
  assert.deepEqual(new Set(ids(list)), called);
  assert.ok(!byId.has('mersey-square'), 'a bus stop is not a station');
  assert.equal(byId.get('stockport')?.country, 'GB'); assert.equal(byId.get('neckarsulm')?.country, 'DE'); assert.equal(byId.get('beziers')?.country, 'FR');
  assert.equal(byId.get('beziers')?.regionName, 'Béziers');
  assert.ok(byId.get('stockport')!.to.includes('Manchester Piccadilly') && byId.get('stockport')!.to.includes('Buxton'));
  assert.ok(!byId.get('piccadilly')!.to.includes('Manchester Piccadilly'), 'not a station\'s own name');
});

test('stations: names fold without accents or case', () => {
  assert.equal(fold('Béziers'), 'beziers'); assert.equal(fold('Nürnberg Hbf'), 'nurnberg hbf'); assert.equal(fold('Großsachsen'), 'grosssachsen');
  assert.equal(fold("Provence-Alpes-Côte d'Azur"), 'provence alpes cote d azur');
});

test('stations: the search finds them however typed, a name\'s start first', () => {
  for (const q of ['beziers', 'BÉZIERS', 'Béz', ' bez ']) assert.equal(search(list, q)[0]?.id, 'beziers', q);
  assert.deepEqual(ids(search(list, 'manchester')).slice(0, 3).sort(), ['manchester-airport', 'oxford-road', 'piccadilly']);
  assert.equal(search(list, 'oxford')[0]?.id, 'oxford-road', 'a later word');
  assert.equal(search(list, 'AGDÉ')[0]?.id, 'agde');
  assert.ok(search(list, 'heaton ch').length === 1);
  assert.deepEqual(search(list, 'zzz'), []);
  // a region's or country's name finds its stations, after any name that matches
  assert.ok(ids(search(list, 'greater manchester')).includes('davenport'));
  assert.ok(ids(search(list, 'france', cc => (cc === 'FR' ? 'France' : cc))).includes('agde'));
  // another name in the data
  const alt = stationIndex({ ...net, places: { ...net.places, 'heilbronn-hbf': { ...net.places['heilbronn-hbf']!, alt: ['Heilbronn Hbf'] } } });
  assert.equal(search(alt, 'hbf')[0]?.id, 'heilbronn-hbf');
});

test('stations: grouped by country then region, the one asked for first, each by name', () => {
  const name = (cc: string) => new Intl.DisplayNames(['en-GB'], { type: 'region' }).of(cc) ?? cc;
  const g = grouped(list, name, { country: 'FR', region: 'beziers' });
  // the one asked for first, then the rest by name, whichever countries the network reaches
  assert.equal(g[0]!.country, 'FR');
  const rest = g.slice(1).map(c => name(c.country));
  assert.deepEqual(rest, [...rest].sort((a, b) => a.localeCompare(b)));
  const gb = g.find(c => c.country === 'GB')!.regions[0]!.stations.map(s => s.name);
  assert.deepEqual(gb, [...gb].sort((a, b) => a.localeCompare(b)));
});

test('stations: built in detail or outline, from their region\'s tier', () => {
  assert.ok(list.every(s => (net.regions[s.region]!.tier === 0 || !!net.regions[s.region]!.bare) === !s.detail));
  const regions = { ...net.regions, manchester: { ...net.regions.manchester!, tier: 0 } };
  const t = new Map(stationIndex({ ...net, regions }).map(s => [s.id, s.detail]));
  assert.equal(t.get('woodsmoor'), false, 'in a skeleton region');
  assert.equal(t.get('beziers'), true, 'in a built one');
});

test('stations: the iconic journeys are well formed, and those whose line is built can be planned', () => {
  const s = JSON.parse(readFileSync(new URL('../src/data/iconic.json', import.meta.url), 'utf8')) as { journeys: { from: string; to: string; name: string; why: string; country: string; tags: string[]; at?: string }[] };
  const ids = new Set<string>();
  for (const j of s.journeys) {
    assert.ok(j.name && j.why && /^[A-Z]{2}$/.test(j.country) && Array.isArray(j.tags), j.name);
    assert.ok(!ids.has(`${j.from}>${j.to}`), `${j.name}: once`); ids.add(`${j.from}>${j.to}`);
    // a journey whose stations both have trains is one its line has built: it must plan (one ridden at a clock of its
    // own, a sleeper over skeleton lines too, is planned with the skeleton from it: test/named-journeys.test.ts)
    const built = !j.at && starts(net).includes(j.from) && net.patterns.some(p => p.calls.some(c => c.place === j.to));
    if (built) assert.ok(destinations(net, j.from).includes(j.to), `${j.name}: ${j.from} to ${j.to}`);
  }
  for (const must of ['stockport>piccadilly', 'thusis>st-moritz', 'beziers>agde']) assert.ok(ids.has(must) && starts(net).includes(must.split('>')[0]!), must);
});

test('stations: the ratings keep their bars: a line listed at 3 or more, a journey iconic at 4.5 with its lines at 4', () => {
  type Line = { score: number; pass: boolean; round: number; date: string; why: string[]; checks: Record<string, boolean> };
  type Trip = { score: number; iconic: boolean; round: number; date: string; why: string[]; lines: string[]; checks: Record<string, boolean> };
  const r = JSON.parse(readFileSync(new URL('../src/data/ratings.json', import.meta.url), 'utf8')) as { lines: Record<string, Line>; regions: Record<string, Line>; journeys: Record<string, Trip> };
  const LINE = ['ride', 'world', 'phone', 'journey'], TRIP = ['why', 'hero', 'ends', 'ridden', 'lights', 'sound', 'page'];
  const half = (n: number) => Number.isInteger(n * 2) && n >= 1 && n <= 5;
  const dated = (x: { round: number; date: string; why: string[] }) => Number.isInteger(x.round) && /^\d{4}-\d{2}-\d{2}$/.test(x.date) && Array.isArray(x.why) && x.why.length > 0;
  /** Why a line's rating is wrong, or '' (listed only at 3 or more with every check passing). */
  const lineWrong = (l: Line): string => !half(l.score) ? 'a score of 1 to 5 in halves' : !dated(l) ? 'its round, date and why'
    : LINE.some(c => typeof l.checks?.[c] !== 'boolean') ? 'every check given' : l.pass && (l.score < 3 || LINE.some(c => !l.checks[c])) ? 'listed below 3 or with a check failing' : '';
  for (const [id, l] of [...Object.entries(r.lines), ...Object.entries(r.regions)]) assert.equal(lineWrong(l), '', id);
  assert.equal(lineWrong({ score: 2.5, pass: true, round: 1, date: '2026-12-08', why: ['a test'], checks: { ride: true, world: true, phone: true, journey: true } }), 'listed below 3 or with a check failing');
  // a journey is iconic only at 4.5 or more with every check passing and every line it rides at 4 or more
  const lineOf = (id: string) => r.lines[id] ?? r.lines[net.corridors?.[id]?.twin ?? ''];
  for (const [id, j] of Object.entries(r.journeys)) {
    assert.ok(half(j.score) && dated(j) && Array.isArray(j.lines) && TRIP.every(c => typeof j.checks?.[c] === 'boolean'), `${id}: its score, round, date, why, lines and checks`);
    if (j.iconic) {
      assert.ok(j.score >= 4.5 && TRIP.every(c => j.checks[c]), `${id}: iconic only at 4.5 with every check`);
      for (const c of j.lines) assert.ok((lineOf(c)?.score ?? 0) >= 4, `${id}: its line ${c} at 4 or more`);
    }
  }
  // the gate (src/app/network.ts, plannable): only a journey whose rating says iconic shows
  const s = JSON.parse(readFileSync(new URL('../src/data/iconic.json', import.meta.url), 'utf8')) as { journeys: { from: string; to: string }[] };
  const shown = s.journeys.filter(x => r.journeys[`${x.from}>${x.to}`]?.iconic);
  for (const x of shown) assert.ok(r.journeys[`${x.from}>${x.to}`]!.score >= 4.5, `${x.from}>${x.to}: shown, so iconic`);
});
