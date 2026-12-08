#!/usr/bin/env node
// Each country's quality on the skeleton (docs/DATA.md, The skeleton), after tools/build-network.mjs: a pass or fail a
// check, so a country lands when it passes and waits when it doesn't (the countries workflow,
// .github/workflows/countries.yml). The checks, from the built skeleton and the country's cut:
//   stations    its stations on the skeleton (at least 5)
//   served      the share of them some train calls at (OSM's routes reaching its stations)
//   platforms   the share with mapped platforms (tools/line/skeleton-platforms.mjs)
//   operators   its trains with an operator from OSM rather than the country's by rule (reported, a pass at any share)
//   colours     its trains in its operators' colours by rule (src/data/countries/trains.json has the country)
//   voice       an announcement template in its language (tools/line/countries.mjs, ANNOUNCE)
//   journeys    three journeys between its biggest towns' stations that plan, build and ride to arrival in the sim
//   borders     a journey across each border its trains run over (the index's links), planned and ridden to arrival
//   bytes       what it adds to the site (its lines and places files, its regions' line bodies and platforms), reported
// The pass marks are the worst of the 29 countries built first, measured when the checks were written (7 December 2026).
//
//    node tools/country-report.mjs <cc>[,<cc>...] [--json build/countries]   (all the skeleton's countries if none)
import { register } from 'tsx/esm/api';
import { readFileSync, readdirSync, statSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { root } from './osm-fetch.mjs';
import { COUNTRIES, ANNOUNCE } from './line/countries.mjs';

register();
const { skeletonNet, routeOf } = await import('../test/skeleton-net.ts');
const { idsOf } = await import('../src/sim/skeleton.ts');
const { Trip } = await import('../src/sim/legs.ts');
const { plan, morning } = await import('../src/sim/network.ts');

// (the worst of the 29: Bulgaria's 40 per cent served, Serbia's 38 per cent of stations with mapped platforms)
const MARKS = { stations: 5, served: 0.4, platforms: 0.35 };
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i < 0 ? d : args[i + 1]; };
const sk = join(root, 'src/data/network/skeleton');
const trains = JSON.parse(readFileSync(join(root, 'src/data/countries/trains.json'), 'utf8'));
const out = opt('--json', null);

// the skeleton in Node as the page has it, every country (a journey may cross a border)
const net = skeletonNet(), idx = net.idx, skIds = idsOf(idx);
const want = (args.find(a => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--json') ?? Object.keys(idx.countries).join(',')).split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
const regionOf = k => idx.regionIds[idx.stations[k][2]], ccOf = k => idx.regions[regionOf(k)]?.country;
const passed = new Set(idx.passed);
const withParts = new Set();
for (const f of existsSync(join(sk, 'platforms')) ? readdirSync(join(sk, 'platforms')) : []) for (const [k, e] of Object.entries(JSON.parse(readFileSync(join(sk, 'platforms', f), 'utf8')).stations)) if (e.p?.length) withParts.add(Number(k));

let failed = 0;
const reports = [];
for (const cc of want) {
  const mine = idx.stations.map((_, k) => k).filter(k => ccOf(k) === cc);
  const n = mine.length, served = n ? mine.filter(k => !passed.has(skIds[k])).length / n : 0, platforms = n ? mine.filter(k => withParts.has(k)).length / n : 0;
  const lines = existsSync(join(sk, 'lines', `${cc}.json`)) ? JSON.parse(readFileSync(join(sk, 'lines', `${cc}.json`), 'utf8')) : { patterns: [] };
  const own = lines.patterns;
  const fallback = COUNTRIES[cc]?.operator, fromOsm = own.length ? own.filter(p => p.operator !== fallback).length / own.length : 0;
  const lang = COUNTRIES[cc]?.lang, voice = !!(lang && ANNOUNCE[lang]), colours = !!trains.countries[cc.toLowerCase()];
  // three journeys between its five biggest towns' stations (by the settlement OSM gives them)
  // (one station a town: the biggest settlements first, each at least 15 km from those already taken)
  const cand = mine.filter(k => !passed.has(skIds[k]) && net.net.places[skIds[k]]).map(k => ({ id: skIds[k], p: net.net.places[skIds[k]] }))
    .sort((a, b) => (b.p.settlement?.population ?? 0) - (a.p.settlement?.population ?? 0)), big = [];
  const km = (a, b) => Math.hypot((a.lat - b.lat) * 111.32, (a.lon - b.lon) * 111.32 * Math.cos(a.lat * Math.PI / 180));
  // (a town's station on the main network where it has one: a short line apart in its suburbs, Sapporo's Hachiken, says
  // nothing of the country's)
  // (its own main network: the part of the world's network holding most of its stations, the largest unlisted)
  const partOf = new Map(idx.parts.flatMap((p, i) => p.map(x => [x, i]))), count = new Map();
  for (const c of cand) { const k = partOf.get(c.id) ?? -1; count.set(k, (count.get(k) ?? 0) + 1); }
  const ownPart = [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? -1;
  cand.sort((a, b) => ((partOf.get(a.id) ?? -1) === ownPart ? 0 : 1) - ((partOf.get(b.id) ?? -1) === ownPart ? 0 : 1));
  for (const c of cand) { if (big.length >= 5) break; if (big.every(b => km(b.p, c.p) > 15)) big.push(c); }
  const bigIds = big.map(b => b.id);
  const rides = [];
  const ride = (from, to, nb) => {
    const r = { from, to, ...(nb ? { country: nb } : {}), ok: false, why: '' };
    try {
      if (!plan(net.net, from, to, morning(net.net, from), 1).length) { r.why = 'no way planned'; return r; }
      const route = routeOf(net, from, to), trip = new Trip(route, undefined, 1, null);
      const bad = trip.steps.map((s, k) => (!Number.isFinite(s.start + s.end) ? `step ${k} has no end` : s.kind === 'rail' && s.journey.stops[0].dep < 0 ? `step ${k} leaves before the passenger` : '')).filter(Boolean);
      // (and no faster than 300 km/h as the crow flies: a journey that is, ends somewhere other than its town)
      const mins = (trip.arrives - trip.startClock) / 60, crow = km(net.net.places[from], net.net.places[to]), kmh = crow / Math.max(1, mins) * 60;
      if (kmh > 300) bad.push(`${Math.round(crow)} km in ${Math.round(mins)} min`);
      r.ok = trip.steps.length > 0 && !bad.length && Number.isFinite(trip.arrives); r.why = bad.join('; ') || (trip.steps.length ? `${Math.round(mins)} min` : 'no steps');
    } catch (e) { r.why = String(e?.message ?? e).slice(0, 120); }
    return r;
  };
  for (let i = 0; i < bigIds.length && rides.length < 3; i++) for (let j = i + 1; j < bigIds.length && rides.length < 3; j++) rides.push(ride(bigIds[i], bigIds[j]));
  // the bytes it adds to the site: its lines and places files, and the line bodies and platforms of its regions
  const regs = new Set(mine.map(regionOf)), fsz = f => (existsSync(f) ? statSync(f).size : 0);
  const files = (dir, base) => existsSync(join(sk, dir)) ? readdirSync(join(sk, dir)).filter(f => regs.has(f.replace(/\.json$/, '')) || regs.has(f.replace(/-\d+\.json$/, ''))).map(f => join(sk, dir, f)) : [];
  const bytes = fsz(join(sk, 'lines', `${cc}.json`)) + fsz(join(sk, 'places', `${cc}.json`)) + [...files('regions'), ...files('platforms')].reduce((a, f) => a + fsz(f), 0);
  // across each border its trains run over (the index's links): from its biggest station to the nearest of the
  // neighbour's five biggest, planned and ridden to arrival like the journeys above
  const borders = [];
  const from = big[0], fromPart = from ? partOf.get(from.id) ?? -1 : -1;
  for (const nb of idx.countries[cc]?.links ?? []) {
    const theirs = idx.stations.map((_, k) => k).filter(k => ccOf(k) === nb && !passed.has(skIds[k]) && net.net.places[skIds[k]]).map(k => ({ id: skIds[k], p: net.net.places[skIds[k]] }))
      // (on the network part its own biggest station is on where they have one: Brooklyn's Atlantic Terminal, on a line
      // OSM leaves apart, says nothing of the border)
      .sort((a, b) => ((partOf.get(a.id) ?? -1) === fromPart ? 0 : 1) - ((partOf.get(b.id) ?? -1) === fromPart ? 0 : 1) || (b.p.settlement?.population ?? 0) - (a.p.settlement?.population ?? 0)).slice(0, 5);
    if (!from || !theirs.length) continue;
    const to = theirs.sort((a, b) => km(from.p, a.p) - km(from.p, b.p))[0];
    borders.push(ride(from.id, to.id, nb));
  }
  const checks = {
    stations: { value: n || (existsSync(join(root, 'data/raw/skeleton', cc.toLowerCase(), 'rail.pbf')) ? 0 : 'cut failed'), pass: n >= MARKS.stations },
    served: { value: +served.toFixed(3), pass: served >= MARKS.served },
    platforms: { value: +platforms.toFixed(3), pass: platforms >= MARKS.platforms },
    operators: { value: +fromOsm.toFixed(3), pass: true },
    colours: { value: colours, pass: colours },
    voice: { value: voice, pass: voice },
    journeys: { value: rides, pass: rides.length > 0 && rides.every(r => r.ok) },
    borders: { value: borders, pass: borders.every(r => r.ok) },
    bytes: { value: bytes, pass: true },
  };
  const pass = Object.values(checks).every(c => c.pass); if (!pass) failed++;
  reports.push({ country: cc, pass, checks });
  const fmt = (k, c) => `${c.pass ? '✓' : '✗'} ${k} ${typeof c.value === 'number' ? (k === 'bytes' ? `${(c.value / 1e6).toFixed(1)} MB` : c.value <= 1 && k !== 'stations' ? `${Math.round(c.value * 100)}%` : c.value) : Array.isArray(c.value) ? (c.value.length ? c.value.map(r => `${r.country ? r.country + ': ' : ''}${r.from}>${r.to} ${r.ok ? 'ok' : 'FAIL'} (${r.why})`).join(', ') : 'none') : c.value}`;
  console.log(`${cc} ${pass ? 'PASS' : 'FAIL'}: ${Object.entries(checks).map(([k, c]) => fmt(k, c)).join(' | ')}`);
  if (out) { mkdirSync(join(root, out, cc.toLowerCase()), { recursive: true }); writeFileSync(join(root, out, cc.toLowerCase(), 'report.json'), JSON.stringify({ country: cc, pass, checks }, null, 1) + '\n'); }
}
process.exit(failed ? 1 : 0);
