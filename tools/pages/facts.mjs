// The facts of a journey and a station, from the network's data only (docs/DESIGN.md, Journey and station pages): the
// stops, the distance and the usual pattern's time, the sights in order with the side they're on (the sim's sideOf,
// from their position and the track), tunnels and viaducts, the rail's highest point and its profile (the terrain's
// rail level), and the sunny side by time of day (the sim's sun against the track's heading). Numbers and names only:
// the page's sentences are made from them (tools/pages/html.mjs). Plain Node; the sim through tsx.
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { register } from 'tsx/esm/api';

register();
const { Track, sideOf } = await import('../../src/sim/route.ts');
const { sunAt } = await import('../../src/sim/sun.ts');
const { utcOffset, countryName } = await import('../../src/sim/zones.ts');
const { toXZ } = await import('../../src/sim/geo.ts');

export const root = join(import.meta.dirname, '../..');
const read = p => JSON.parse(readFileSync(join(root, p), 'utf8'));

/** The network as the pages see it: places, corridors (with their bodies), patterns and operators. */
export async function loadNetwork() {
  const net = read('src/data/network/network.json');
  const bodies = {};
  for (const id of Object.keys(net.corridors)) {
    const p = `src/data/network/corridors/${id}.json`; if (existsSync(join(root, p))) bodies[id] = read(p);
  }
  return { net, bodies, rails: railIndex(), ride: await rideIndex(net, bodies) };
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

/** A journey's ride score and the reasons (tools/pages/ride.json). */
export function rideScore(N, f) {
  const { rules, callsOff, findings, golden } = N.ride, body = N.bodies[f.corridor] ?? {}, ids = new Set(f.stops.map(s => s.id));
  let score = 0; const why = [];
  if (callsOff.has(f.corridor)) { score += rules.callsOffPlatform; why.push('calls off their platforms'); }
  if (body.tier === 0) { score += rules.skeleton; why.push('a skeleton line'); }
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

/** A journey's facts from a pattern's calls between two of its stops (i and j, i before j), or null where the data
 *  can't place them on the line. */
export function journeyFacts(N, pattern, i, j) {
  const { net, bodies, rails } = N, body = bodies[pattern.corridor]; if (!body) return null;
  const main = body.paths?.main, path = body.paths?.[pattern.path] ?? main; if (!main?.track || main.track.length < 2) return null;
  const at = new Map(main.stations.map(s => [s.place, s.at]));
  const calls = pattern.calls.slice(i, j + 1); if (calls.length < 2) return null;
  const a = calls[0], b = calls[calls.length - 1];
  if (!at.has(a.place) || !at.has(b.place)) return null;
  const s0 = at.get(a.place), s1 = at.get(b.place), dir = s1 >= s0 ? 1 : -1, lo = Math.min(s0, s1), hi = Math.max(s0, s1);
  const origin = { lat: main.track[0][0], lon: main.track[0][1] }, track = new Track(main.track, origin);
  const km = s => Math.round(Math.abs(s - s0) / 100) / 10;
  const flip = side => (dir > 0 ? side : side === 'left' ? 'right' : 'left');
  const place = id => net.places[id] ?? { name: id };
  // the sights: the named landmarks worth a look, on the side they stand; the named rivers crossed
  const sights = [], structures = [];
  for (const f of body.features ?? []) {
    const mid = (f.from + f.to) / 2; if (mid < lo || mid > hi || !f.name) continue;
    // (a name that's only a code, "D 20", "VII", a kilometre post's or a pier's, isn't a sight)
    if (f.kind === 'landmark' && /^([A-Z]{1,3} ?\d{0,3}|[IVXLC]+|\d+)$/.test(f.name.trim())) continue;
    if (f.kind === 'landmark' && f.worth && f.at) { const q = toXZ(f.at.lat, f.at.lon, origin); sights.push({ name: f.name, km: km(mid), side: flip(sideOf(track, q.x, q.z)), kind: 'landmark', ...(f.note && /memory|stand-in/i.test(f.note) ? { note: f.note } : {}) }); }
    else if (f.kind === 'river' && !/^an? (river|stream|burn|brook|canal|drain|ditch)$/i.test(f.name)) sights.push({ name: f.name, km: km(mid), side: null, kind: 'river' });
    // (a short viaduct with no name of its own, "Viaduct over a road", is a bridge to the eye: under 40 m it's left out)
    else if (f.kind === 'viaduct' && f.to - f.from < 40 && /^viaduct\b/i.test(f.name)) continue;
    else if (f.kind === 'tunnel' || f.kind === 'viaduct') structures.push({ name: f.name, kind: f.kind, km: km(Math.min(Math.max(dir > 0 ? f.from : f.to, lo), hi)), length: Math.round(f.to - f.from) });
  }
  sights.sort((x, y) => x.km - y.km); structures.sort((x, y) => x.km - y.km);
  // the map splits a long viaduct or tunnel into several ways: pieces of one kind within 25 m of each other are one,
  // named by its longest named piece
  const merged = [];
  for (const st of structures) {
    const last = merged[merged.length - 1], end = l => l.km + l.length / 1000;
    if (last && last.kind === st.kind && st.km - end(last) < 0.025) {
      const longer = st.length > last.longest && !new RegExp(`^${st.kind}$`, 'i').test(st.name);
      last.length = Math.round((Math.max(end(last), st.km + st.length / 1000) - last.km) * 1000); if (longer) { last.name = st.name; last.longest = st.length; }
    } else merged.push({ ...st, longest: st.length });
  }
  structures.length = 0; for (const m of merged) { delete m.longest; structures.push(m); }
  // the rail's profile over the journey (every 10 m in the data; kept to about 160 points), its highest and lowest
  const rail = rails[pattern.corridor];
  let profile = null, highest = null, lowest = null;
  if (rail?.ys?.length) {
    const pts = []; const k0 = Math.max(0, Math.floor(lo / rail.step)), k1 = Math.min(rail.ys.length - 1, Math.ceil(hi / rail.step));
    const every = Math.max(1, Math.round((k1 - k0) / 160));
    for (let k = k0; k <= k1; k += every) pts.push([km(k * rail.step), Math.round(rail.ys[k] * 10) / 10]);
    if (dir < 0) pts.reverse();
    if (pts.length > 2) {
      profile = { points: pts, source: rail.source };
      highest = pts.reduce((m, p) => (p[1] > m[1] ? p : m)); lowest = pts.reduce((m, p) => (p[1] < m[1] ? p : m));
    }
  }
  // the sunny side, by local hour on midsummer's and midwinter's day: how much of the run (by distance) has the sun on
  // each side, more than 3° up and more than 30° off the line ahead or behind
  const cc = countryOf(place(a.place)), ll = { lat: (place(a.place).lat + place(b.place).lat) / 2, lon: (place(a.place).lon + place(b.place).lon) / 2 };
  const sun = [];
  for (const date of ['2026-06-21', '2026-12-21']) for (const h of [8, 11, 14, 17, 20]) {
    const utc = h * 3600 - utcOffset(cc, date), s = sunAt(date, utc, ll.lat, ll.lon);
    if (s.elevation < 3 * Math.PI / 180) { sun.push({ date, hour: h, side: 'down' }); continue; }
    const sx = Math.sin(s.azimuth), sz = -Math.cos(s.azimuth); let L = 0, R = 0;
    const p = { x: 0, z: 0, dx: 0, dz: 0 };
    for (let c = lo; c < hi; c += 50) {
      track.at(c, p); const dx = p.dx * dir, dz = p.dz * dir, along = sx * dx + sz * dz, right = sx * -dz + sz * dx;
      if (Math.abs(along) > Math.cos(30 * Math.PI / 180)) continue;
      if (right > 0) R += 50; else L += 50;
    }
    const t = L + R; sun.push({ date, hour: h, side: !t ? 'ahead' : R > 0.65 * t ? 'right' : L > 0.65 * t ? 'left' : 'both', right: t ? Math.round(R / (hi - lo) * 100) : 0, left: t ? Math.round(L / (hi - lo) * 100) : 0 });
  }
  const op = pattern.service ?? {};
  return {
    corridor: pattern.corridor, line: body.name, pattern: pattern.id,
    from: a.place, to: b.place, fromName: place(a.place).name, toName: place(b.place).name,
    country: cc, lang: place(a.place).lang,
    stops: calls.map(c => ({ id: c.place, name: place(c.place).name, km: at.has(c.place) ? km(at.get(c.place)) : null, minutes: (c.arr ?? c.dep ?? 0) - (a.dep ?? 0), platform: c.platform ?? null })),
    distanceKm: km(s1), minutes: (b.arr ?? b.dep ?? 0) - (a.dep ?? 0),
    operator: op.operator ?? null, unit: op.unit ?? null, kind: op.kind ?? null,
    sights, structures, profile, highest, lowest, sun,
    notes: { times: body.notes?.times ?? null, track: body.notes?.track ?? body.note ?? null, unit: op.note && /memory/i.test(op.note) ? 'The train is by the line\'s type, from memory, not checked for this line.' : null },
    path: path ? pattern.path : 'main',
  };
}

/** A page's score: how much real content it carries (the gate: docs/DESIGN.md, Journey and station pages). */
export function journeyScore(f) {
  return Math.min(6, f.sights.filter(s => s.kind === 'landmark').length) + Math.min(2, f.sights.filter(s => s.kind === 'river').length) * 0.5
    + Math.min(3, f.structures.length) + (f.profile ? 2 : 0) + (f.stops.length >= 3 ? 1 : 0) + (f.distanceKm >= 3 ? 1 : 0) + 1;
}
export const JOURNEY_BAR = 12;
