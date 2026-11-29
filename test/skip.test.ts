// What Skip offers on every built route (src/sim/journey.ts, skippableName): stations and features a passenger would
// know by name, never a numeral, a ref, a bare saint's name or a bridge's description. node:test, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planDay } from '../src/sim/day.ts';
import { skippableName } from '../src/sim/journey.ts';
import { readFileSync } from 'node:fs';
import { net, routeOf } from './net.ts';

test('skip: the names that are not worth a button are turned away, the real ones kept', () => {
  for (const bad of ['VII', 'D', 'X', 'St. Paul', 'St. Josef', 'Bridge over a road', 'Bridge over Schwabacher Straße (St 2242)', 'Road bridge', 'Footbridge', 'A6', 'N 4', 'Bridge 12', 'Underbridge']) assert.equal(skippableName(bad), false, bad);
  for (const good of ['Stockport Viaduct', 'Siebenbogenbrücke', 'Quelle-Turm', 'Frauentorturm', 'Handwerkerhof', 'River Mersey', "St Mary's Church", 'Stockport Town Hall']) assert.equal(skippableName(good), true, good);
});

test('skip: no feature offered on any built route is a numeral or ref', () => {
  let seen = 0;
  for (const id of Object.keys(net.corridors)) {
    const c = JSON.parse(readFileSync(new URL(`../src/data/network/corridors/${id}.json`, import.meta.url), 'utf8')) as { paths: Record<string, { stations: { place: string }[] }> };
    const st = c.paths['main']!.stations, from = st[0]!.place, to = st[st.length - 1]!.place;
    let route; try { route = routeOf(from, to); } catch { continue; }
    const { plans } = planDay(route, 1, {});
    for (const p of plans) for (const e of p.journey?.events ?? []) if (e.kind === 'feature') {
      seen++;
      assert.ok(!/^[IVXLCDM]+$/.test(e.name) && !/\d/.test(e.name) && e.name.replace(/[^\p{L}]/gu, '').length >= 4, `${from} to ${to}: ${e.name}`);
    }
  }
  assert.ok(seen > 0, 'some features are offered');
});
