// The stations as the picker finds them (src/sim/stations.ts): every place a train calls at, with its country from
// its operators and where its trains go; the search ignores accents and case, ranks a name's start first, and finds a
// region's stations by its name; the groups put the country and region asked for first; and every suggested journey
// (src/data/suggested.json) is one the network can plan. node:test.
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
  assert.deepEqual(ids(search(list, 'manchester')).slice(0, 2).sort(), ['oxford-road', 'piccadilly']);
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

test('stations: every suggested journey can be planned', () => {
  const s = JSON.parse(readFileSync(new URL('../src/data/suggested.json', import.meta.url), 'utf8')) as { journeys: { from: string; to: string; name: string }[] };
  assert.ok(s.journeys.length >= 3);
  for (const j of s.journeys) assert.ok(starts(net).includes(j.from) && destinations(net, j.from).includes(j.to), `${j.name}: ${j.from} to ${j.to}`);
});
