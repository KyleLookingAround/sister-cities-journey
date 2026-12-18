// The facts of a journey for its page (docs/DESIGN.md, Journey and station pages): the route the game plans, summed
// up by the sim's own module (src/sim/facts.ts, which the loading screen reads too), the rail's level from the
// terrain where the leg doesn't carry it, and what judges the ride (tools/pages/ride.json). Numbers and names only: the
// page's sentences are made from them (tools/pages/html.mjs). Plain Node; the sim through tsx.
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { register } from 'tsx/esm/api';

register();
const { Track } = await import('../../src/sim/route.ts');
const { toXZ } = await import('../../src/sim/geo.ts');
const { countryName } = await import('../../src/sim/zones.ts');
const { summarise } = await import('../../src/sim/facts.ts');
const { needs, plan, routeFor, morning } = await import('../../src/sim/network.ts');

export const root = join(import.meta.dirname, '../..');
const read = p => JSON.parse(readFileSync(join(root, p), 'utf8'));

/** The network as the pages see it: places, corridors (with their bodies), patterns and operators. */
export async function loadNetwork({ ride = true } = {}) {
  const net = read('src/data/network/network.json');
  const bodies = {};
  for (const id of Object.keys(net.corridors)) {
    const p = `src/data/network/corridors/${id}.json`; if (existsSync(join(root, p))) bodies[id] = read(p);
  }
  // the places as the facts read them: name, where, language, and the notes and secrets from their files
  const places = {};
  for (const [id, p] of Object.entries(net.places)) { const f = `src/data/network/places/${id}.json`, file = existsSync(join(root, f)) ? read(f) : null; places[id] = { name: p.name, lat: p.lat, lon: p.lon, lang: p.lang, ...(file?.secrets ? { secrets: file.secrets } : {}) }; }
  const wd = join(root, 'src/data/wikidata.json'), wikidata = existsSync(wd) ? JSON.parse(readFileSync(wd, 'utf8')).items : {};
  return { net, bodies, places, extra: {}, wikidata, cache: {}, rails: railIndex(), ride: ride ? await rideIndex(net, bodies) : null };
}

/** What judges a ride (tools/pages/ride.json): the corridors with a call off its platforms, the open findings with the
 *  places they name, and the places on a golden view's journey. */
async function rideIndex(net, bodies) {
  const rules = read('tools/pages/ride.json');
  const { LIMIT, callsByPath, checkPath } = await import('../line/stopping.mjs');
  const callsOff = new Set();
  for (const [key, calls] of callsByPath(net)) {
    const [cid, pid] = key.split('|'), c = bodies[cid]; if (!c || c.mode || c.tier === 0) continue;
    try { if (checkPath(c, pid || c.ref || 'main', calls).some(x => x.d > LIMIT)) callsOff.add(cid); } catch { /* a path the check can't read */ }
  }
  const text = readFileSync(join(root, rules.findingsFrom), 'utf8'), open = text.slice(text.indexOf(rules.findingsAfter));
  const bullets = open.split('\n## ')[0].split('\n').filter(l => l.startsWith('- ')).map(l => l.slice(2));
  const names = Object.entries(net.places).filter(([, p]) => (p.name ?? '').length >= 4).map(([id, p]) => [id, new RegExp(`(^|[^\\p{L}])${p.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}])`, 'iu')]);
  const findings = bullets.map(b => ({ text: b.split(':')[0].slice(0, 90), places: new Set(names.filter(([, re]) => re.test(b)).map(([id]) => id)) })).filter(f => f.places.size);
  const golden = new Set(read('tools/golden.json').views.flatMap(v => [v.from, v.to]));
  return { rules, callsOff, findings, golden };
}

/** Area-review's line ratings (src/data/ratings.json, its rubric and threshold: we read only `pass`), or null while
 *  there's no file: then the ride's part of the gate stays as below. */
export function loadRatings() {
  const f = join(root, 'src/data/ratings.json'); if (!existsSync(f)) return null;
  const j = JSON.parse(readFileSync(f, 'utf8')); return { lines: j.lines ?? {}, regions: j.regions ?? {} };
}
/** Whether every line a journey rides has a passing rating: its corridor's own entry, or its twin's (the other way),
 *  else its region's; none means not rated, so not listed. The lines that don't pass, for the report. */
export function ratingsPass(N, R, corridors) {
  const failing = [];
  for (const c of corridors) {
    const net = N.net.corridors[c] ?? {}, twin = net.twin, e = R.lines[c] ?? (twin ? R.lines[twin] : undefined) ?? R.regions[net.region ?? ''];
    if (!e?.pass) failing.push(`${c}${e ? '' : ' (not rated)'}`);
  }
  return { pass: failing.length === 0, failing };
}

/** A journey's ride score and the reasons (tools/pages/ride.json). */
export function rideScore(N, f) {
  const { rules, callsOff, findings, golden } = N.ride, body = N.bodies[f.corridor] ?? {}, ids = new Set(f.stops.map(s => s.id));
  let score = 0; const why = [];
  if (callsOff.has(f.corridor)) { score += rules.callsOffPlatform; why.push('calls off their platforms'); }
  // (a skeleton line's calls measured on the leg the game plays, iconicFacts; one with none to measure scores as unjudged)
  if (body.tier === 0 && f.legCalls?.off.length) { score += rules.callsOffPlatform; why.push(`calls off their platforms (${f.legCalls.off.map(x => `${x.name} ${x.d} m`).join(', ')})`); }
  else if (body.tier === 0 && !f.legCalls) { score += rules.skeleton; why.push('a skeleton line with no platforms to judge its calls by'); }
  for (const x of findings) if ([...x.places].some(p => ids.has(p))) { score += rules.openFinding; why.push(`open finding: ${x.text}`); }
  if ((body.paths?.main?.stations ?? []).some(s => golden.has(s.place))) score += rules.golden;
  return { score, why, pass: score >= rules.bar };
}

/** Every built line's rail level (src/data/regions/<tiles>/terrain/base.json `rail`), by leg: metres along it, every `step`. */
function railIndex() {
  const out = {}, dir = join(root, 'src/data/regions');
  for (const r of readdirSync(dir)) {
    const f = join(dir, r, 'terrain/base.json'); if (!existsSync(f)) continue;
    const t = JSON.parse(readFileSync(f, 'utf8'));
    for (const leg of t.rail ?? []) {
      const ys = []; for (let i = 2; i < leg.xyz.length; i += 3) ys.push(leg.xyz[i] / 100);
      out[leg.leg] = { step: leg.step, ys, source: (t.note ?? '').split(/[:(]/)[0].replace(/^From /, '').trim() };
    }
  }
  return out;
}

/** A place's country (ISO code), from its language tag (en-GB is GB): the network keeps no other. */
export const countryOf = place => (place?.lang ?? 'en-GB').split('-')[1] ?? 'GB';
export const countryWords = cc => countryName(cc);
/** A country's name to stand on its own (a crumb, a heading's start): without a leading "the". */
export const countryShort = cc => countryName(cc).replace(/^the /, '');

/** A journey's facts: the route the game itself plans for it (src/sim/network.ts, the morning's first train), summed up
 *  by the module the loading screen reads too (src/sim/facts.ts), so the page and the game never disagree; plus the
 *  line it runs on. Null where the planner finds no train or the route has no rail leg. */
export function journeyFacts(N, from, to, base = null) {
  const cut = base && within(base, from, to);
  // (a part cut from another run that doesn't sum up, a joined line's, is planned on its own)
  if (cut) { const f = factsOfRoute(N, cut, from, to); if (f) return f; }
  const route = planned(N, from, to);
  return route ? factsOfRoute(N, route, from, to) : null;
}
function factsOfRoute(N, route, from, to, bodies = N.bodies) {
  // (a skeleton place, which the built network's places don't have, as the route carries it)
  const places = { ...Object.fromEntries(Object.entries(route.places ?? {}).map(([id, p]) => [id, { name: p.name, lat: p.lat, lon: p.lon, lang: p.lang }])), ...N.places };
  const sum = summarise(route, places, leg => profileOf(N, leg));
  if (!sum || sum.from !== from || sum.to !== to) return null;
  // Wikidata's facts on the landmarks (src/data/wikidata.json, CC0): the year, height and length where the map has none,
  // and their names in the pages' languages
  for (const x of sum.sights) {
    const w = x.qid && N.wikidata[x.qid]; if (!w) continue;
    x.detail = { ...(w.year ? { built: w.year } : {}), ...(w.height ? { height: w.height } : {}), ...(w.length ? { length: w.length } : {}), ...(x.detail ?? {}) };
    if (w.names) x.names = w.names;
  }
  // (a through train's leg runs on joined lines, 'a+b': the first names the journey's line, and each counts as ridden)
  const rail = route.legs.find(l => l.kind === 'rail' && (!route.ways?.length || route.ways[0].legs.includes(l.id))), corridor = rail?.corridor?.split('+')[0] ?? null, body = corridor ? bodies[corridor] : null; if (!body) return null;
  const corridors = [...new Set(route.legs.filter(l => l.kind === 'rail' && (!route.ways?.length || route.ways[0].legs.includes(l.id))).flatMap(l => l.corridor?.split('+') ?? []))];
  return { ...sum, corridor, corridors, line: body.name, notes: { times: body.notes?.times ?? null, unit: /memory/i.test(rail.service?.note ?? '') ? 'from memory' : null } };
}

/** An iconic journey's facts (src/data/iconic.json), built or skeleton, planned as its card plans it: from its own clock
 *  (`at`: a sleeper's evening departure) where it has one, else the morning's first train, with the skeleton's lines of
 *  the countries between its ends folded in as the page folds them (test/skeleton-net.ts, the one loader). Null where
 *  it doesn't plan. */
export async function iconicFacts(N, j) {
  const { skeletonNet, partsOf } = await import('../../test/skeleton-net.ts');
  const { countriesBetween } = await import('../../src/sim/skeleton.ts');
  try {
    const brief = skeletonNet({ countries: [] }), where = id => countryOf(brief.net.places[id]);
    const sk = skeletonNet({ countries: countriesBetween(brief.idx, where(j.from), where(j.to)) });
    const [h = 0, m = 0] = (j.at ?? '').split(':').map(Number), clock = j.at ? h * 3600 + m * 60 : morning(sk.net, j.from, 0);
    const ways = plan(sk.net, j.from, j.to, clock, 1); if (!ways.length) return null;
    const parts = partsOf(sk, ways), route = routeFor(sk.net, parts, ways, { from: j.from, to: j.to, clock });
    // (the skeleton's lines and places it rides kept with the network's, for its stations' and line's pages)
    for (const [c, b] of Object.entries(parts.corridors)) if (b && !N.bodies[c]) N.bodies[c] = { ...b, tier: 0 };
    for (const [id, p] of Object.entries(route.places ?? {})) if (!N.net.places[id]) N.extra[id] = { name: p.name, lat: p.lat, lon: p.lon, lang: p.lang ?? sk.net.places[id]?.lang };
    const skeleton = l => l.kind === 'rail' && (l.tier === 0 || (l.corridor ?? '').split('+').every(c => N.bodies[c]?.tier === 0));
    const played = { ...route, legs: route.legs.map(l => (skeleton(l) ? { ...l, features: [...l.features, ...landmarksAlong(N, l, route.origin)] } : l)) };
    const f = factsOfRoute(N, played, j.from, j.to);
    return f && { ...f, at: j.at ?? null, legCalls: callsOnLeg(played, skeleton), ...(route.legs.some(l => l.sleeper) ? { night: await nightOf(route, f) } : {}) };
  } catch (e) { console.log(`pages: ${j.from} to ${j.to} doesn't plan (${e.message})`); return null; }
}

/** How far each call of a skeleton (tier 0) leg stands from its station's mapped platforms, on the leg the game plays
 *  (its track in its frame, as src/sim/journey.ts lays it; the platforms the route carries, an outline or a mapped
 *  edge): the same measure tools/line/stopping.mjs makes of a built line's paths, which reads only built places. Null
 *  where no call of such a leg has a platform to measure against. */
function callsOnLeg(route, skeleton) {
  const ways = route.ways?.length ? route.ways[0].legs : null, out = { of: 0, off: [] }, p = { x: 0, z: 0, dx: 0, dz: 0 };
  for (const leg of route.legs) {
    if (!skeleton(leg) || (ways && !ways.includes(leg.id))) continue;
    const origin = leg.frame?.origin ?? route.origin, track = new Track(leg.track, origin), xz = ([la, lo]) => toXZ(la, lo, origin);
    for (const c of leg.calls) {
      const plats = (route.places?.[c.place]?.platforms ?? []).filter(q => q.outline?.length > 2 || q.edge?.length > 1); if (!plats.length) continue;
      track.at(c.at, p);
      const d = Math.min(...plats.map(q => (q.outline?.length > 2 ? polyD(p, q.outline.map(xz)) : Math.min(...q.edge.slice(1).map((b, i) => segD(p, xz(q.edge[i]), xz(b)))))));
      out.of++; if (d > LIMIT) out.off.push({ place: c.place, name: route.places[c.place].name, d: Math.round(d * 10) / 10 });
    }
  }
  return out.of ? out : null;
}
const LIMIT = 4;
const segD = (p, a, b) => { const ex = b.x - a.x, ez = b.z - a.z, L2 = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.z - a.z) * ez) / L2)); return Math.hypot(a.x + ex * t - p.x, a.z + ez * t - p.z); };
const inPoly = (p, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a.z > p.z) !== (b.z > p.z) && p.x < (b.x - a.x) * (p.z - a.z) / (b.z - a.z) + a.x) c = !c; } return c; };
const polyD = (p, poly) => { if (inPoly(p, poly)) return 0; let d = Infinity; for (let i = 0; i < poly.length; i++) d = Math.min(d, segD(p, poly[i], poly[(i + 1) % poly.length])); return d; };

/** The landmarks a skeleton (tier 0) leg passes where it runs on a built line (the skeleton itself maps none): each
 *  built corridor's landmark worth a sight, where that corridor's track, at its nearest to the landmark, lies on the
 *  leg's within ALONG m, measured to the leg's chainage there. By rule, for every leg; the side comes from where the
 *  landmark stands, as for a built line's (src/sim/facts.ts). */
function landmarksAlong(N, leg, routeOrigin) {
  const ALONG = 25, origin = leg.frame?.origin ?? routeOrigin, track = new Track(leg.track, origin), seen = new Set(), out = [];
  for (const [id, b] of Object.entries(N.bodies)) {
    if (b.tier === 0 || b.mode || !N.net.corridors[id]) continue;
    const marks = (b.features ?? []).filter(f => f.kind === 'landmark' && f.worth && f.at && f.name && !seen.has(f.name)); if (!marks.length) continue;
    const path = b.paths?.[b.ref ?? 'main'] ?? b.paths?.main; if (!path?.track?.length) continue;
    const first = toXZ(path.track[0][0], path.track[0][1], origin); if (Math.abs(track.nearest(first.x, first.z).offset) > 50_000) continue;
    const own = new Track(path.track, origin), q = { x: 0, z: 0, dx: 0, dz: 0 };
    for (const f of marks) {
      const m = toXZ(f.at.lat, f.at.lon, origin); own.at(own.nearest(m.x, m.z).s, q);
      const on = track.nearest(q.x, q.z, ALONG); if (!Number.isFinite(on.s) || Math.abs(on.offset) > ALONG) continue;
      const half = Math.max(0, (f.to - f.from) / 2); seen.add(f.name);
      out.push({ ...f, id: `${id}:${f.id}`, from: on.s - half, to: on.s + half });
    }
  }
  return out;
}

/** A sleeper's night as the game plays it (src/sim/journey.ts): when it leaves and arrives on the clock, the stop it
 *  calls at first after the morning call (where you wake), and the countries it runs through, in order. */
async function nightOf(route, f) {
  const { Journey } = await import('../../src/sim/journey.ts');
  const { dawnOf } = await import('../../src/sim/dawn.ts');
  const jn = new Journey(route, 1, { alter: false }), hm = t => { const c = Math.round(((jn.start + t) % 86400 + 86400) % 86400 / 60); return `${String(Math.floor(c / 60) % 24).padStart(2, '0')}:${String(c % 60).padStart(2, '0')}`; };
  const first = jn.stops[0], last = jn.stops.at(-1), morning = jn.morningAt(), wake = morning === null ? null : jn.stops.find(st => st !== first && st.arr >= morning) ?? null;
  const countries = []; for (const st of f.stops) { const cc = countryOf(route.places[st.id]); if (countries.at(-1) !== cc) countries.push(cc); }
  // the night in order, as the game plays it: each call by the clock, the borders crossed, first light at the train (the
  // sun past civil twilight, src/sim/dawn.ts) and the morning call
  const steps = [{ t: first.dep, what: 'leave', name: first.name }];
  for (const st of jn.stops.slice(1, -1)) steps.push({ t: st.arr, what: 'call', name: st.name });
  for (const b of jn.leg.borders ?? []) steps.push({ t: jn.timeAt(b.at), what: 'border', country: b.to });
  const dawn = dawnOf(jn); if (dawn !== null) steps.push({ t: dawn, what: 'dawn' });
  if (morning !== null) steps.push({ t: morning, what: 'morning' });
  steps.push({ t: last.arr, what: 'arrive', name: last.name });
  const order = { leave: 0, call: 1, border: 2, dawn: 3, morning: 4, arrive: 5 };
  const timeline = steps.filter(x => Number.isFinite(x.t)).sort((a, b) => a.t - b.t || order[a.what] - order[b.what]).map(({ t, ...x }) => ({ clock: hm(t), ...x }));
  return { leaves: hm(first.dep), arrives: hm(last.arr), wake: wake && wake !== last ? wake.name : null, wakeIn: wake === last, countries, ...(dawn !== null ? { dawn: hm(dawn) } : {}), timeline };
}

/** The route the game plans for a journey (the morning's first train), or null. */
export function planned(N, from, to) {
  try { const clock = morning(N.net, from, 0), ways = plan(N.net, from, to, clock, 1); return ways.length ? routeFor(N.net, partsFor(N, ways), ways, { from, to, clock }) : null; } catch { return null; }
}
/** A part of a planned route: the same train from one of its stops to a later one (its one rail leg cut there), or null
 *  where the route isn't one train calling at both. Planning each part again gives the same train; this is faster. */
function within(route, from, to) {
  const ways = route.ways?.length ? route.ways : null, legs = route.legs.filter(l => l.kind === 'rail' && (!ways || ways[0].legs.includes(l.id)));
  if (legs.length !== 1) return null;
  const leg = legs[0], i = leg.calls.findIndex(c => c.place === from), j = leg.calls.findIndex((c, k) => k > i && c.place === to);
  if (i < 0 || j < 0) return null;
  return { ...route, ways: [{ id: 'part', name: 'Train', legs: [leg.id] }], legs: [{ ...leg, from, to }] };
}

/** The files a planned journey needs (as the page loads them, test/net.ts partsFor), read once. */
function partsFor(N, ways) {
  const n = needs(N.net, ways), parts = { places: {}, corridors: {}, tracks: {}, links: {} };
  const once = (k, p) => (N.cache[k] ??= existsSync(join(root, p)) ? read(p) : null);
  for (const p of n.places) parts.places[p] = once(`p:${p}`, `src/data/network/places/${p}.json`);
  for (const c of n.corridors) { parts.corridors[c] = once(`c:${c}`, `src/data/network/corridors/${c}.json`); const t = once(`t:${c}`, `src/data/network/tracks/${c}.json`); if (t) parts.tracks[c] = t; }
  for (const l of n.links) parts.links[l] = once(`l:${l}`, `src/data/network/links/${l}.json`);
  return parts;
}

/** A leg's rail level from its corridor's terrain (every 10 m along the corridor's main track), at the leg's own
 *  chainage: each 50 m of the leg found on the corridor's track. */
function profileOf(N, leg) {
  const rail = N.rails[leg.corridor], body = N.bodies[leg.corridor]; if (!rail?.ys?.length || !body?.paths?.main?.track) return null;
  const origin = { lat: leg.track[0][0], lon: leg.track[0][1] }, own = new Track(leg.track, origin);
  const ref = new Track(body.paths.main.track, origin), pts = [], p = { x: 0, z: 0, dx: 0, dz: 0 };
  for (let s = 0; s <= own.length; s += 50) { own.at(s, p); const c = ref.nearest(p.x, p.z); const k = Math.min(rail.ys.length - 1, Math.max(0, Math.round(c.s / rail.step))); pts.push([s, rail.ys[k]]); }
  return { points: pts, source: rail.source };
}

/** A page's score: how much real content it carries (the gate: docs/DESIGN.md, Journey and station pages). */
export function journeyScore(f) {
  // (a sleeper's night: its timeline by the clock, where you wake, first light, each border it crosses: up to 6)
  const n = f.night, night = n ? 2 + (n.wake || n.wakeIn ? 1 : 0) + (n.dawn ? 1 : 0) + Math.min(2, n.countries.length - 1) : 0;
  return night + Math.min(6, f.sights.filter(s => s.kind === 'landmark').length) + Math.min(2, f.sights.filter(s => s.kind === 'river').length) * 0.5
    + Math.min(3, f.structures.length) + (f.profile ? 2 : 0) + (f.stops.length >= 3 ? 1 : 0) + (f.distanceKm >= 3 ? 1 : 0) + 1;
}
export const JOURNEY_BAR = 12;
