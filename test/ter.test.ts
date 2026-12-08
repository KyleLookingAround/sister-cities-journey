// A French regional train is the TER of the région holding most of its stops (tools/line/core.mjs terName, with
// tools/line/regions.mjs mostOf), not whatever OSM's network tag says: the three relations OSM tags TER
// Provence-Alpes-Côte d'Azur between Narbonne or Portbou and Avignon-Centre (4684541, 4684542, 11792137; their stop
// nodes in test/fixtures/ter-stops.json, from OSM on 7 December 2026) have all but their last stop in Occitanie, so
// they are TER Occitanie. The région lookup here is a stand-in for the cut of OSM's boundaries, the Rhône at Avignon
// as the line between the two (the stops either side of it are kilometres away); Île-de-France's are Transilien.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CORE = '../tools/line/core.mjs', REGIONS = '../tools/line/regions.mjs';
const core: any = await import(CORE);
const regions: any = await import(REGIONS);
const fixture: Record<string, { name: string; network: string; stops: [number, number][] }> = JSON.parse(readFileSync(new URL('./fixtures/ter-stops.json', import.meta.url), 'utf8'));
const lookup = (lat: number, lon: number) => (lon > 4.78 && lat > 43.8 ? 'Provence-Alpes-Côte d\'Azur' : lat > 42.45 && lat < 45 && lon < 4.85 ? 'Occitanie' : null);

test('the Narbonne and Portbou to Avignon trains are TER Occitanie, whatever their tag', () => {
  for (const [id, r] of Object.entries(fixture)) {
    assert.equal(r.network, 'TER Provence-Alpes-Côte d\'Azur', `${id}'s tag`);
    assert.ok(r.stops.length >= 10, `${id}'s stops`);
    assert.equal(core.terName(regions.mostOf(lookup, r.stops), r.network), 'TER Occitanie', `${id} ${r.name}`);
  }
});

test('a tie goes to the first stop\'s région, and Île-de-France is Transilien', () => {
  assert.equal(regions.mostOf(lookup, [[43.94, 4.805], [43.6, 3.88]]), 'Provence-Alpes-Côte d\'Azur');
  assert.equal(core.terName('Île-de-France', 'TER Hauts-de-France'), 'Transilien');
});

test('without a région, OSM\'s TER tag stands, else plain TER', () => {
  assert.equal(core.terName(null, 'TER Occitanie'), 'TER Occitanie');
  assert.equal(core.terName(null, 'SNCF'), 'TER');
  assert.equal(core.terName(undefined, undefined), 'TER');
});

test('a Renfe-SNCF train tagged high-speed is a fast one, a TER a regional one', () => {
  assert.equal(core.kindOfRoute({ name: 'Renfe-SNCF 9736 : Barcelona-Sants → Lyon-Part-Dieu', network: 'TGV Europe', operator: 'Renfe / SNCF Voyageurs', highspeed: 'yes', service: 'international' }), 'fast');
  assert.equal(core.kindOfRoute({ name: 'X 1 : A → B', service: 'international' }), 'long');
  assert.equal(core.kindOfRoute({ name: 'TER 86966 : Narbonne → Avignon-Centre', network: 'TER Provence-Alpes-Côte d\'Azur', operator: 'SNCF Voyageurs' }), 'regional');
});
