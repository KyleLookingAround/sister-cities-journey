// The data's schemas (src/data/schema/, tools/schemas.mjs): every data file keeps its schema and the references
// between the files hold, and a malformed corridor, place index or pattern is caught. node:test, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// @ts-expect-error: plain Node tool, no types
import { check, faultsOf } from '../tools/schemas.mjs';

const corridor = JSON.parse(readFileSync(new URL('../src/data/network/corridors/stockport-piccadilly.json', import.meta.url), 'utf8'));

test('every data file keeps its schema', () => {
  assert.deepEqual(check(), []);
});

test('a well-formed corridor passes', () => {
  assert.deepEqual(faultsOf('corridor', corridor), []);
});

test('a corridor with a broken track, an unknown feature kind or a misspelt key is caught', () => {
  const path = Object.values(corridor.paths)[0] as { track: unknown[] };
  const broken = { ...corridor, paths: { ...corridor.paths, bad: { ...path, track: [[53.4, 'x']] } } };
  assert.ok(faultsOf('corridor', broken).some((f: string) => f.startsWith('/paths/bad/track')));
  const kind = { ...corridor, features: [{ id: 'x', kind: 'aqueduct', name: 'X', from: 0, to: 1 }] };
  assert.ok(faultsOf('corridor', kind).some((f: string) => f.includes('/features/0/kind')));
  const typo = { ...corridor, featurs: [] };
  assert.ok(faultsOf('corridor', typo).some((f: string) => f.includes('featurs')));
});

test('a place outside the world or a pattern with one call is caught in the index', () => {
  const net = JSON.parse(readFileSync(new URL('../src/data/network/network.json', import.meta.url), 'utf8'));
  const id = Object.keys(net.places)[0]!;
  const far = { ...net, places: { ...net.places, [id]: { ...net.places[id], lat: 123 } } };
  assert.ok(faultsOf('network', far).some((f: string) => f.startsWith(`/places/${id}/lat`)));
  const short = { ...net, patterns: [{ ...net.patterns[0], calls: [net.patterns[0].calls[0]] }] };
  assert.ok(faultsOf('network', short).some((f: string) => f.startsWith('/patterns/0/calls')));
});
