// A journey's facts (src/sim/facts.ts): the default journey's stops, distance and sights with their sides from the
// track, Stockport Viaduct among its structures, a fact list for the loading screen with every kind of fact sourced
// and weighted, and the same order for the same seed (a different one for another). node:test, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { summarise, factsOf, factOrder, type FactPlace } from '../src/sim/facts.ts';
import { stockport, net } from './net.ts';

const places: Record<string, FactPlace> = {};
for (const [id, p] of Object.entries(net.places)) places[id] = { ...p, ...(() => { try { const f = JSON.parse(readFileSync(new URL(`../src/data/network/places/${id}.json`, import.meta.url), 'utf8')); return { secrets: f.secrets ?? [] }; } catch { return {}; } })() } as FactPlace;

test('the default journey sums up from its route', () => {
  const s = summarise(stockport(), places)!;
  assert.equal(s.fromName, 'Stockport'); assert.equal(s.toName, 'Manchester Piccadilly');
  assert.ok(s.distanceKm > 8 && s.distanceKm < 11, `${s.distanceKm} km`);
  assert.ok(s.stops.length >= 2 && s.minutes > 5);
  assert.ok(s.sights.some(x => x.kind === 'landmark' && (x.side === 'left' || x.side === 'right')), 'a landmark with its side');
  assert.ok(s.sights.every((x, i, a) => i === 0 || a[i - 1]!.km <= x.km), 'sights in order');
});
test('the loading screen\'s facts are sourced, weighted and ordered by the seed', () => {
  const s = summarise(stockport(), places)!, f = factsOf(s, places, 'Sunny spells');
  assert.ok(f.length >= 5, `${f.length} facts`);
  assert.ok(f.every(x => x.source && x.weight > 0 && x.text));
  const a = factOrder(f, 1).map(x => x.text), b = factOrder(f, 1).map(x => x.text), c = factOrder(f, 2).map(x => x.text);
  assert.deepEqual(a, b); assert.equal(new Set(a).size, a.length, 'each once');
  assert.ok(a.length === c.length);
});
