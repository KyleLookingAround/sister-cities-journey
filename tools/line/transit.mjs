// Trams, light rail and metros by the same data and rules as the trains (docs/DESIGN.md, Trams and metros): an
// OpenStreetMap route relation (route=tram, light_rail or subway) as a corridor of the network, its stops as places, by
// rule and without hands. tools/build-line.mjs calls it for such a relation (tier 1, with the line's world and terrain
// tiles); tools/build-network.mjs's transit run uses the same rules for the skeleton (tier 0). Plain Node.
//
// The rules, everywhere:
//   - the mode: route=tram and light_rail are a tram, route=subway a metro (MODE_OF);
//   - the track: the relation's own member ways in order, joined end to end (a tram's relation is its track), cut to the
//     stops asked (`from`, `to`), with a point at least every 8 m round its tight curves;
//   - the stops: the relation's stop members at their chainage along it; a stop within 150 m of a station already in the
//     network (400 m with a name alike) is that station, so a passenger changes there on foot; a new stop is a place of
//     kind `stop`;
//   - street-running: where the track runs within 4 m of a road or a pedestrian street and along it (OSM's highways), or
//     OSM tags the way embedded; segregated elsewhere;
//   - line speeds: OSM's maxspeed, else 20 mph in the street, 35 mph on a tram's own way, 50 mph on a metro;
//   - the wires: OSM's electrified (a tram's contact line is wired; a metro's third rail isn't drawn as overhead line);
//   - tunnels and viaducts from the ways' tunnel and bridge tags;
//   - the side a stop's platform is on, from its platform member's position across the track;
//   - the trains: every so often all day (OSM's interval, else every 12 minutes for a tram and 5 for a metro), from 6 to
//     23, a generic tram or metro unit by country (TRANSIT_UNITS) in its operator's colours, run times from the line
//     speeds with 20 s at each stop, announcements in the local language (ANNOUNCE_TRANSIT).
import { slug, hash, runTimes, OPERATOR_NOW } from './core.mjs';

// (a monorail: a suspension railway, the car hanging under its beam, as Wuppertal's Schwebebahn: docs/DESIGN.md, Trams and metros)
export const MODE_OF = { tram: 'tram', light_rail: 'tram', subway: 'metro', bus: 'bus', ferry: 'ferry', monorail: 'suspended' };
/** A relation's mode, or null for a train. */
export const modeOf = t => MODE_OF[t?.route] ?? null;
const TRANSIT_RAILS = new Set(['tram', 'light_rail', 'subway', 'rail', 'narrow_gauge', 'monorail']);
/** A way a city line's relation runs along: a railway's, or a road for a bus. */
const runsOn = t => TRANSIT_RAILS.has(t?.railway) || !!t?.highway || t?.route === 'ferry';

/** The generic tram and metro by country (src/sim/units.ts draws them by name: a low-floor articulated tram, a metro
 *  unit), from memory of what runs in each, not checked line by line. */
export const TRANSIT_UNITS = {
  tram: { unit: 'Tram', cars: 2, vmax: 50, accel: 1.2 },
  metro: { unit: 'Metro', cars: 4, vmax: 50, accel: 1.1 },
  bus: { unit: 'Bus', cars: 1, vmax: 30, accel: 0.9 },
  ferry: { unit: 'Ferry', cars: 1, vmax: 12, accel: 0.12 },
  suspended: { unit: 'Suspended car', cars: 2, vmax: 37, accel: 1.0 },
};
/** How often by rule where OSM gives no interval (minutes). */
const EVERY = { tram: 12, metro: 5, bus: 8, ferry: 30, suspended: 4 };
/** Line speeds by rule where OSM gives none (mph). */
/** s of each set of the street's lights in a tram's run times: what it costs on average (red a little under half the
 *  time, src/sim/journey.ts drawing each, then a wait of 4 to 40 s and the time lost braking and pulling away). */
export const SIGNAL_WAIT = 14;
const SPEED = { street: 20, tram: 35, metro: 50, bus: 14, ferry: 12, suspended: 37 };

/** What's said on board a tram or metro, by language (from memory of each country's style, not recordings). */
export const ANNOUNCE_TRANSIT = {
  'en-GB': { board: (op, to, bus) => bus ? `This is the ${op} to ${to}.` : `This is a ${op} service to ${to}.`, next: x => `The next stop is ${x}.`, last: x => `The next stop is ${x}, where this ${'{v}'} terminates. Please take all your belongings with you.`, change: x => `Change here for ${x}.`, v: { tram: 'tram', metro: 'train', bus: 'bus', ferry: 'ferry', suspended: 'train' } },
  'de-DE': { board: (op, to) => `${op} Richtung ${to}.`, next: x => `Nächster Halt: ${x}.`, last: x => `Nächster Halt: ${x}. Endstation. Bitte alle aussteigen.`, change: x => `Umsteigen zu ${x}.`, v: { tram: 'Straßenbahn', metro: 'U-Bahn', bus: 'Bus', ferry: 'Fähre', suspended: 'Schwebebahn' } },
  'fr-FR': { board: (op, to) => `${op}, direction ${to}.`, next: x => `Prochain arrêt : ${x}.`, last: x => `${x}, terminus. Tout le monde descend.`, change: x => `Correspondance : ${x}.`, v: { tram: 'tram', metro: 'métro', bus: 'bus', ferry: 'bac', suspended: 'monorail' } },
};
const announceOf = lang => ANNOUNCE_TRANSIT[lang] ?? ANNOUNCE_TRANSIT[lang.split('-')[0] + '-' + lang.split('-')[0].toUpperCase()] ?? ANNOUNCE_TRANSIT['en-GB'];

/** Who runs it, as a passenger says it: the network's short name (Metrolink, VAG), else its operator as it is now. */
export const TRANSIT_OPERATORS = {
  'Manchester Metrolink': 'Metrolink', 'Transport for Greater Manchester': 'Metrolink', 'Metrolink': 'Metrolink',
  'VAG Verkehrs-Aktiengesellschaft Nürnberg': 'VAG', 'Verkehrs-Aktiengesellschaft Nürnberg': 'VAG', 'VGN': 'VAG',
  'South Yorkshire Supertram': 'Supertram', 'Stagecoach Supertram': 'Supertram', 'Sheffield Supertram': 'Supertram',
  'West Midlands Metro': 'West Midlands Metro', 'Midland Metro': 'West Midlands Metro', 'West Midland Metro': 'West Midlands Metro',
  'Travel South Yorkshire': 'Supertram', 'South Yorkshire Future Trams': 'Supertram', 'Métro de Paris': 'RATP',
  'WSW mobil GmbH': 'WSW', 'WSW mobil': 'WSW', 'Wuppertaler Stadtwerke': 'WSW', 'WSW': 'WSW',
  'London Buses': 'London Buses', 'Transport for London': 'London Buses', 'RATP': 'RATP', 'Régie autonome des transports parisiens': 'RATP',
};
export const transitOperator = t => {
  for (const k of [t.network, t.operator, t.brand]) { const v = k?.split(';')[0].trim(); if (v && TRANSIT_OPERATORS[v]) return TRANSIT_OPERATORS[v]; }
  // (a relation naming no network or operator: its own name less the direction, "Blackpool Tramway Southbound")
  const v = (t.network ?? t.operator ?? t.brand ?? '').split(';')[0].trim() || (t.name ?? '').split(':')[0].replace(/\s+(north|south|east|west)bound$|\s*(=>|→).*$/i, '').trim();
  return OPERATOR_NOW[v] ?? (v || 'Tram');
};
/** The line's name as a passenger hears it: its ref (U1, the Bury line's colour has none), else the operator's. */
export const LINE_REF = /^[A-Z]{0,2}\d{1,2}[A-Z]?$/;
const lineName = (t, op) => t.ref && LINE_REF.test(t.ref) ? `${t.ref}` : op;
/** A stop's name without its platform or direction round it. */
export const stopName = n => (n ?? '').replace(/\s*\((mersey )?ferry\)$/i, '').replace(/^liverpool .*ferry terminal$/i, 'Pier Head').replace(/\s+ferry terminal$/i, '').replace(/\s*\((platform|stop|bay|gleis|steig)[^)]*\)$/i, '').replace(/\s*[-–,]\s*(platform|gleis|steig|bahnsteig)\s*\S+$/i, '').replace(/\s+(tram|metrolink)\s+stop$/i, '').replace(/\s+U-Bahnhof$/i, '').trim();

const M = 111320;
const r6 = v => +v.toFixed(6), r7 = v => +v.toFixed(7);
const llDist = (a, b) => Math.hypot((b[0] - a[0]) * M, (b[1] - a[1]) * M * Math.cos(a[0] * Math.PI / 180));
const mph = v => { if (!v) return null; const m = String(v).match(/^(\d+(?:\.\d+)?)\s*(mph)?/); if (!m) return null; return m[2] ? +m[1] : Math.round(+m[1] / 1.609); };

/** A relation's own track: its member ways (not platforms) in order, joined end to end: points [lat, lon], their
 *  chainage, and the way each step came by. A way that doesn't join the end (a gap in the relation) is joined straight. */
export function relationTrack(els, id) {
  const rel = els.find(e => e.type === 'relation' && e.id === id), nodes = new Map(), ways = new Map();
  for (const e of els) { if (e.type === 'node') nodes.set(e.id, e); else if (e.type === 'way') ways.set(e.id, e); }
  if (!rel) throw new Error(`no relation ${id}`);
  const list = rel.members.filter(m => m.type === 'way' && !/platform|stop/.test(m.role ?? '') && runsOn(ways.get(m.ref)?.tags)).map(m => ways.get(m.ref));
  const pts = [], wayOf = [], ids = [];
  for (const w of list) {
    let ns = w.nodes.filter(n => nodes.has(n)); if (ns.length < 2) continue;
    const end = pts[pts.length - 1];
    if (end) {
      const a = nodes.get(ns[0]), b = nodes.get(ns[ns.length - 1]);
      if (llDist(end, [b.lat, b.lon]) < llDist(end, [a.lat, a.lon])) ns = [...ns].reverse();
    } else if (list.length > 1) {
      const nx = list[1].nodes.filter(n => nodes.has(n)), first = nodes.get(ns[0]), last = nodes.get(ns[ns.length - 1]);
      const ends = [nx[0], nx[nx.length - 1]].map(n => nodes.get(n)).filter(Boolean);
      const dFirst = Math.min(...ends.map(e => llDist([first.lat, first.lon], [e.lat, e.lon]))), dLast = Math.min(...ends.map(e => llDist([last.lat, last.lon], [e.lat, e.lon])));
      if (dFirst < dLast) ns = [...ns].reverse();
    }
    for (const n of ns) { if (ids[ids.length - 1] === n) continue; const p = nodes.get(n); pts.push([p.lat, p.lon]); ids.push(n); wayOf.push(w.id); }
  }
  const ss = [0]; for (let i = 1; i < pts.length; i++) ss.push(ss[i - 1] + llDist(pts[i - 1], pts[i]));
  return { rel, pts, ss, ids, wayOf, ways, nodes, length: ss[ss.length - 1] ?? 0 };
}

/** The chainage nearest a point along points with chainage, searching from `from` on (stops come in order). */
function chainageOf(pts, ss, p, from = 0) {
  let best = Infinity, bs = from;
  for (let i = 1; i < pts.length; i++) {
    if (ss[i] < from - 5) continue;
    const a = pts[i - 1], b = pts[i], k = Math.cos(a[0] * Math.PI / 180);
    const ax = a[1] * M * k, az = a[0] * M, bx = b[1] * M * k, bz = b[0] * M, px = p[1] * M * k, pz = p[0] * M;
    const ex = bx - ax, ez = bz - az, L2 = ex * ex + ez * ez || 1, u = Math.max(0, Math.min(1, ((px - ax) * ex + (pz - az) * ez) / L2));
    const d = Math.hypot(ax + ex * u - px, az + ez * u - pz);
    if (d < best - 1e-6) { best = d; bs = ss[i - 1] + (ss[i] - ss[i - 1]) * u; }
  }
  return { s: bs, d: best };
}
/** The point at chainage s. */
function pointAt(pts, ss, s) {
  let i = 1; while (i < ss.length - 1 && ss[i] < s) i++;
  const t = (s - ss[i - 1]) / ((ss[i] - ss[i - 1]) || 1);
  return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t];
}
/** Runs of a value along the line: [chainage, value] where it changes, a run shorter than `min` m taking the one before. */
function runsOf(vals, ss, min) {
  const out = [];
  for (let i = 0; i < vals.length; i++) { const v = vals[i]; if (v === null || v === undefined) continue; if (!out.length || out[out.length - 1][1] !== v) out.push([Math.round(ss[i]), v]); }
  if (!out.length) return out;
  out[0][0] = 0;
  return out.filter((r, i) => i === 0 || i === out.length - 1 || out[i + 1][0] - r[0] >= min || r[1] === out[i - 1][1]).filter((r, i, a) => i === 0 || r[1] !== a[i - 1][1]);
}

/** A relation's stops in order: name, position, and its platform's position where the relation lists one near it. */
export function relationStops(rt) {
  const { rel, nodes, ways } = rt, out = [];
  const platforms = rel.members.filter(m => /platform/.test(m.role ?? '')).map(m => {
    if (m.type === 'node') { const n = nodes.get(m.ref); return n && { lat: n.lat, lon: n.lon, name: n.tags?.name }; }
    const w = ways.get(m.ref); if (!w) return null; const ps = w.nodes.map(n => nodes.get(n)).filter(Boolean); if (!ps.length) return null;
    return { lat: ps.reduce((a, p) => a + p.lat, 0) / ps.length, lon: ps.reduce((a, p) => a + p.lon, 0) / ps.length, name: w.tags?.name };
  }).filter(Boolean);
  for (const m of rel.members) {
    if (m.type !== 'node') continue;
    const n = nodes.get(m.ref); if (!n) continue;
    // a stop by its role, or a named stop node the relation lists without one (the West Midlands Metro's)
    const t = n.tags ?? {}, stopNode = !!t.name && (['stop_position', 'stop'].includes(t.public_transport) || ['tram_stop', 'stop', 'halt', 'station'].includes(t.railway));
    if (!/^stop/.test(m.role ?? '') && !(!m.role && stopNode)) continue;
    const name = stopName(n.tags?.name ?? n.tags?.['name:en'] ?? '');
    if (!name || out.some(s => slug(s.name) === slug(name))) continue;
    const plat = platforms.map(p => ({ p, d: llDist([n.lat, n.lon], [p.lat, p.lon]) })).filter(x => x.d < 45).sort((a, b) => a.d - b.d)[0]?.p ?? null;
    out.push({ name, lat: n.lat, lon: n.lon, osm: n.id, platform: plat });
  }
  // a relation that lists its platforms more fully than its stop positions (the West Midlands Metro's): the platforms,
  // each where it stands, as the stops
  const named = platforms.filter((p, i) => p.name && platforms.findIndex(q => slug(stopName(q.name)) === slug(stopName(p.name))) === i);
  if (named.length > out.length * 1.5) return named.map(p => ({ name: stopName(p.name), lat: p.lat, lon: p.lon, osm: 0, platform: p }));
  return out;
}

/** Whether each point runs along a street: within 9 m of a road's centreline or 5 m of a pavement, footway or pedestrian
 *  street (OSM highways, each [reach, points]), near parallel. */
function streetFlags(pts, highways) {
  const G = 30, grid = new Map(), key = (i, j) => i * 100003 + j, k0 = Math.cos((pts[0]?.[0] ?? 50) * Math.PI / 180);
  const xy = ([lat, lon]) => [lon * M * k0, lat * M];
  const segs = [];
  for (const [reach, h] of highways) for (let i = 1; i < h.length; i++) segs.push([xy(h[i - 1]), xy(h[i]), reach]);
  segs.forEach(([a, b], k) => {
    const i0 = Math.floor(Math.min(a[0], b[0]) / G), i1 = Math.floor(Math.max(a[0], b[0]) / G), j0 = Math.floor(Math.min(a[1], b[1]) / G), j1 = Math.floor(Math.max(a[1], b[1]) / G);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const l = grid.get(key(i, j)); if (l) l.push(k); else grid.set(key(i, j), [k]); }
  });
  return pts.map((p, n) => {
    const [px, pz] = xy(p), q = xy(pts[Math.min(pts.length - 1, n + 1)]), o = xy(pts[Math.max(0, n - 1)]), dx = q[0] - o[0], dz = q[1] - o[1], L = Math.hypot(dx, dz) || 1;
    for (let gi = -1; gi <= 1; gi++) for (let gj = -1; gj <= 1; gj++) for (const k of grid.get(key(Math.floor(px / G) + gi, Math.floor(pz / G) + gj)) ?? []) {
      const [a, b, reach] = segs[k], ex = b[0] - a[0], ez = b[1] - a[1], L2 = ex * ex + ez * ez || 1, u = Math.max(0, Math.min(1, ((px - a[0]) * ex + (pz - a[1]) * ez) / L2));
      if (Math.hypot(a[0] + ex * u - px, a[1] + ez * u - pz) > reach) continue;
      if (Math.abs(dx * ex + dz * ez) / (L * Math.sqrt(L2)) > 0.85) return true;
    }
    return false;
  });
}
/** The roads and the pavements and pedestrian streets a tram can run along (OSM highway ways): [reach m, [lat, lon]
 *  line] each, a road's centreline reaching further than a pavement's. */
const ROADS = /^(trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|busway)(_link)?$/, WALKS = /^(pedestrian|footway|cycleway|path)$/;
export function highwaysOf(els) {
  const nodes = new Map(els.filter(e => e.type === 'node').map(e => [e.id, e]));
  return els.filter(e => e.type === 'way' && (ROADS.test(e.tags?.highway ?? '') || WALKS.test(e.tags?.highway ?? '')) && e.tags.area !== 'yes' && !(e.tags.tunnel && e.tags.tunnel !== 'no'))
    .map(w => [ROADS.test(w.tags.highway) ? 9 : 5, w.nodes.map(n => nodes.get(n)).filter(Boolean).map(n => [n.lat, n.lon])]).filter(([, l]) => l.length > 1);
}

/** The street's lights a tram meets along a track (XY points {x, z}, ss their chainage, street whether each runs in the
 *  street), from the lights mapped (lit: {x, z}) and the roads (lines of {x, z}): each mapped within 10 m of the track,
 *  and, where it runs in the street, every road given (the callers pass the main roads: a side street gives way to the
 *  tram) crossing it there (not along it) with none mapped within 25 m, by rule; one a place within 25 m; chainage, rounded. */
export function streetSignalsOf(XY, ss, street, lit, roads) {
  const nearest = (p) => { let best = Infinity, bs = 0; for (let i = 1; i < XY.length; i++) { const a = XY[i - 1], b = XY[i], ex = b.x - a.x, ez = b.z - a.z, L2 = ex * ex + ez * ez || 1, u = Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.z - a.z) * ez) / L2)), d = Math.hypot(a.x + ex * u - p.x, a.z + ez * u - p.z); if (d < best) { best = d; bs = ss[i - 1] + (ss[i] - ss[i - 1]) * u; } } return [best, bs]; };
  const mapped = []; for (const p of lit) { const [d, at] = nearest(p); if (d < 10) mapped.push(at); }
  const ruled = [];
  for (const P of roads) for (let j = 1; j < P.length; j++) {
    const c = P[j - 1], d = P[j], fx = d.x - c.x, fz = d.z - c.z;
    for (let i = 1; i < XY.length; i++) {
      if (!street[i]) continue;
      const a = XY[i - 1], b = XY[i], ex = b.x - a.x, ez = b.z - a.z, den = ex * fz - ez * fx; if (Math.abs(den) < 1e-6) continue;
      const u = ((c.x - a.x) * fz - (c.z - a.z) * fx) / den, v = ((c.x - a.x) * ez - (c.z - a.z) * ex) / den;
      if (u < 0 || u > 1 || v < 0 || v > 1) continue;
      const cos = Math.abs(ex * fx + ez * fz) / (Math.hypot(ex, ez) * Math.hypot(fx, fz) || 1); if (cos > 0.8) continue;
      ruled.push(ss[i - 1] + (ss[i] - ss[i - 1]) * u);
    }
  }
  const out = [];
  for (const at of [...mapped, ...ruled.filter(x => !mapped.some(m => Math.abs(m - x) < 25))].sort((a, b) => a - b)) if (!out.length || at - out[out.length - 1] >= 25) out.push(Math.round(at));
  return out;
}

/** A point at least every `step` m. */
function densify(pts, step) {
  const out = [];
  for (let i = 0; i < pts.length; i++) { const p = pts[i]; if (i) { const q = pts[i - 1], n = Math.ceil(llDist(q, p) / step); for (let k = 1; k < n; k++) out.push([q[0] + (p[0] - q[0]) * k / n, q[1] + (p[1] - q[1]) * k / n]); } out.push(p); }
  return out;
}

/** One direction of a tram or metro line from its relation: the corridor, its new stops' files, its tracks and its trains.
 *  ctx: { els (the relation's own elements, and the map round it), relation (id), from, to (stop names to cut at),
 *  highways ([lat, lon] lines), placeFor(stop) → { id, name, existing } (the network's station there, or a new id),
 *  country, countryCode, region, src, nameOf(id), id (the corridor's id) } */
export function buildTransit(ctx) {
  const rt = relationTrack(ctx.els, ctx.relation), t = rt.rel.tags ?? {}, mode = modeOf(t) ?? ctx.mode ?? 'tram';
  if (rt.pts.length < 2) throw new Error(`relation ${ctx.relation} has no track`);
  let stops = relationStops(rt);
  // a relation listing no stops (a ferry's, often one way across the water): the terminals the builder found beside it
  if (stops.length < 2 && ctx.terminals?.length) stops = ctx.terminals.map(s => ({ ...s, name: stopName(s.name), platform: null })).filter(s => s.name);
  // a loop (a ferry round its piers, the Mersey Ferry's): turned to start where the stop asked for to start from is
  if (ctx.from && rt.pts.length > 3 && llDist(rt.pts[0], rt.pts[rt.pts.length - 1]) < 40) {
    const want = stops.find(s => slug(s.name).startsWith(slug(ctx.from.split('|')[0])));
    if (want) {
      const k = chainageOf(rt.pts, rt.ss, [want.lat, want.lon]).s, i0 = Math.max(0, rt.ss.findIndex(x => x >= k));
      const body = rt.pts.slice(0, -1), w = rt.wayOf.slice(0, -1), ids = rt.ids.slice(0, -1);
      rt.pts = [...body.slice(i0), ...body.slice(0, i0 + 1)]; rt.wayOf = [...w.slice(i0), ...w.slice(0, i0 + 1)]; rt.ids = [...ids.slice(i0), ...ids.slice(0, i0 + 1)];
      rt.ss = [0]; for (let i = 1; i < rt.pts.length; i++) rt.ss.push(rt.ss[i - 1] + llDist(rt.pts[i - 1], rt.pts[i])); rt.length = rt.ss[rt.ss.length - 1];
      // the start's stop also ends the loop
      stops = [...stops.map(s => (s === want ? { ...s, loopStart: true } : s)), { ...want, loopEnd: true }];
    }
  }
  // the stops at their chainage, in order along the track (a relation may list a few out of order)
  for (const s of stops) { const c = chainageOf(rt.pts, rt.ss, [s.lat, s.lon], 0); s.s = s.loopStart ? 0 : s.loopEnd ? rt.length : c.s; s.d = c.d; }
  // (a ferry's piers stand back from its course, out over the water)
  stops = stops.filter(s => s.d < (mode === 'ferry' ? 200 : 60)).sort((a, b) => a.s - b.s);
  // (a cut may name alternatives, "Victoria Station|Eccleston Bridge": the way back's stops are often named apart)
  const cutAt = (names, dflt) => { if (!names) return dflt; for (const name of names.split('|')) { const e = stops.findIndex(s => slug(s.name) === slug(name)), i = e >= 0 ? e : stops.findIndex(s => slug(s.name).startsWith(slug(name))); if (i >= 0) return i; } const name = names;
    const e = -1, i = -1; if (i < 0) throw new Error(`no stop ${name} on relation ${ctx.relation} (${stops.map(s => s.name).join(', ')})`); return i; };
  const i0 = cutAt(ctx.from, 0), i1 = cutAt(ctx.to, stops.length - 1), allStops = stops;
  // where the real trains go: the relation's last stop (a line cut short runs on beyond the last stop built)
  // (a loop's front names where it's going: it runs round, not on)
  const runsOn = Math.max(i0, i1) < stops.length - 1 && !stops.some(x => x.loopEnd), realEnd = stops[stops.length - 1].name;
  stops = stops.slice(Math.min(i0, i1), Math.max(i0, i1) + 1);
  if (stops.length < 2) throw new Error(`relation ${ctx.relation}: fewer than two stops between ${ctx.from} and ${ctx.to}`);
  // the track from a little before the first stop to a little beyond the last (the tram's length past its stop, and a
  // little more to see down the street), with a point at least every 8 m
  const BEYOND = 60, sA = Math.max(0, stops[0].s - BEYOND), sB = Math.min(rt.length, stops[stops.length - 1].s + BEYOND);
  const cut = [], cutWay = [];
  cut.push(pointAt(rt.pts, rt.ss, sA)); cutWay.push(rt.wayOf[Math.max(0, rt.ss.findIndex(x => x > sA))] ?? rt.wayOf[0]);
  for (let i = 0; i < rt.pts.length; i++) if (rt.ss[i] > sA && rt.ss[i] < sB) { cut.push(rt.pts[i]); cutWay.push(rt.wayOf[i]); }
  cut.push(pointAt(rt.pts, rt.ss, sB)); cutWay.push(rt.wayOf[Math.max(0, rt.ss.findIndex(x => x >= sB))] ?? rt.wayOf[rt.wayOf.length - 1]);
  // densified, each point remembering the way it's on
  const track = [], wayAt = [];
  for (let i = 0; i < cut.length; i++) {
    if (i) { const q = cut[i - 1], p = cut[i], n = Math.ceil(llDist(q, p) / 8); for (let k = 1; k < n; k++) { track.push([q[0] + (p[0] - q[0]) * k / n, q[1] + (p[1] - q[1]) * k / n]); wayAt.push(cutWay[i]); } }
    if (i && llDist(cut[i - 1], cut[i]) < 0.3) continue;
    track.push(cut[i]); wayAt.push(cutWay[i]);
  }
  // a stop at the very end of the relation (a terminus it reverses at): the track carried straight on 20 m beyond it, so
  // the tram stops on track (by rule; noted on the corridor)
  const stub = (a, b) => { const d = llDist(a, b) || 1, k = 30 / d; return [b[0] + (b[0] - a[0]) * k, b[1] + (b[1] - a[1]) * k]; };
  const stubbed = [];
  if (stops[0].s - sA < 15 && track.length > 1) { track.unshift(stub(track[1], track[0])); wayAt.unshift(wayAt[0]); stubbed.push('start'); }
  if (sB - stops[stops.length - 1].s < 15 && track.length > 1) { track.push(stub(track[track.length - 2], track[track.length - 1])); wayAt.push(wayAt[wayAt.length - 1]); stubbed.push('end'); }
  // chainage in the region's frame where it's given (ctx.xz), as the route measures it: a city far from the frame's
  // origin (Birmingham, 100 km from Greater Manchester's) stretches a little
  // a bus keeps to its lane: 1.75 m off the road's centreline, to the side the country drives on
  if (mode === 'bus') {
    const sg = (ctx.country.running ?? 'left') === 'left' ? -1 : 1, src = track.map(p => [...p]);
    for (let i = 0; i < track.length; i++) {
      const a = src[Math.max(0, i - 1)], b = src[Math.min(src.length - 1, i + 1)], k = Math.cos(a[0] * Math.PI / 180);
      const dx = (b[1] - a[1]) * M * k, dz = (b[0] - a[0]) * M, L = Math.hypot(dx, dz) || 1;
      // right of travel, x east and z north: (dz, -dx)
      track[i] = [src[i][0] + (-dx / L) * sg * 1.75 / M, src[i][1] + (dz / L) * sg * 1.75 / (M * k)];
    }
  }
  const T = track.map(([a, b]) => [r6(a), r6(b)]), XY = T.map(([a, b]) => ctx.xz ? ctx.xz(a, b) : { x: b * M * Math.cos(a * Math.PI / 180), z: -a * M });
  const ss = [0]; for (let i = 1; i < T.length; i++) ss.push(ss[i - 1] + Math.hypot(XY[i].x - XY[i - 1].x, XY[i].z - XY[i - 1].z));
  /** A point's chainage along the track, in the same frame. */
  const along = (lat, lon) => {
    const p = ctx.xz ? ctx.xz(lat, lon) : { x: lon * M * Math.cos(lat * Math.PI / 180), z: -lat * M }; let best = Infinity, bs = 0;
    for (let i = 1; i < XY.length; i++) { const a = XY[i - 1], b = XY[i], ex = b.x - a.x, ez = b.z - a.z, L2 = ex * ex + ez * ez || 1, u = Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.z - a.z) * ez) / L2)), d = Math.hypot(a.x + ex * u - p.x, a.z + ez * u - p.z); if (d < best) { best = d; bs = ss[i - 1] + (ss[i] - ss[i - 1]) * u; } }
    return bs;
  };
  const L = ss[ss.length - 1];
  const tagAt = i => rt.ways.get(wayAt[i])?.tags ?? {};
  // street-running and segregated
  const embedded = T.map((_, i) => { const e = tagAt(i).embedded ?? tagAt(i)['embedded_rails']; return e ? e !== 'no' : null; });
  const near = mode === 'tram' ? streetFlags(T, ctx.highways ?? []) : T.map(() => false);
  const tunnelAt = i => { const v = tagAt(i).tunnel; return !!v && v !== 'no'; };
  // (a bus is in the street throughout)
  const street = T.map((_, i) => mode === 'bus' || (mode !== 'suspended' && !tunnelAt(i) && (embedded[i] ?? near[i])));
  const streetRuns = runsOf(street, ss, 40);
  // the street's lights a tram meets (streetSignals): OSM's traffic signals and tram level crossings within 10 m of the
  // track, and, where it runs in the street, every road crossing it there that has none mapped (by rule: a tram in the
  // street has its own lights at every junction); one a place (within 25 m)
  let sigS = [];
  if (mode === 'tram') {
    const xzOf = (lat, lon) => ctx.xz ? ctx.xz(lat, lon) : { x: lon * M * Math.cos(lat * Math.PI / 180), z: -lat * M };
    const nodes = new Map(ctx.els.filter(e => e.type === 'node').map(e => [e.id, e]));
    const lit = ctx.els.filter(e => e.type === 'node' && e.tags && (e.tags.highway === 'traffic_signals' || e.tags.railway === 'tram_level_crossing' || e.tags.railway === 'tram_crossing' || e.tags['crossing:signals'] === 'yes' || e.tags.crossing === 'traffic_signals')).map(e => xzOf(e.lat, e.lon));
    const roads = ctx.els.filter(w => w.type === 'way' && /^(trunk|primary|secondary|tertiary)(_link)?$/.test(w.tags?.highway ?? '') && w.tags.area !== 'yes' && !(w.tags.tunnel && w.tags.tunnel !== 'no') && !(w.tags.bridge && w.tags.bridge !== 'no'))
      .map(w => w.nodes.map(n => nodes.get(n)).filter(Boolean).map(n => xzOf(n.lat, n.lon)));
    sigS = streetSignalsOf(XY, ss, street, lit, roads);
  }
  // line speeds (mph): OSM's, else by rule
  // (a bus in a city's traffic: never more than 14 mph, as its average in central London is less)
  const spd = T.map((_, i) => mode === 'ferry' ? SPEED.ferry : mode === 'bus' ? Math.min(SPEED.bus, mph(tagAt(i).maxspeed) ?? SPEED.bus) : mph(tagAt(i).maxspeed) ?? (mode === 'metro' ? SPEED.metro : mode === 'suspended' ? SPEED.suspended : street[i] ? SPEED.street : SPEED.tram));
  const speeds = runsOf(spd.map(v => Math.max(5, Math.round(v / 5) * 5)), ss, 60);
  const wired = T.map((_, i) => { if (mode === 'bus' || mode === 'ferry' || mode === 'suspended') return false; const e = tagAt(i).electrified; return e === undefined ? mode === 'tram' : e === 'contact_line' || e === 'yes'; });
  const electrified = runsOf(wired, ss, 60);
  // tunnels and viaducts
  const features = []; let open = null;
  for (let i = 1; i < T.length; i++) {
    const tg = tagAt(i), k = tunnelAt(i) ? 'tunnel' : tg.bridge && tg.bridge !== 'no' ? 'viaduct' : null;
    const name = k === 'tunnel' ? (tg['tunnel:name'] ?? '') : k ? (tg['bridge:name'] ?? (/viaduct|bridge|brücke/i.test(tg.name ?? '') ? tg.name : '')) : '';
    if (open && (open.kind !== k)) { features.push(open); open = null; }
    if (k && !open) open = { kind: k, name, from: ss[i - 1], to: ss[i], material: tg['bridge:material'] ?? tg.material };
    else if (k) { open.to = ss[i]; open.name ||= name; }
  }
  if (open) features.push(open);
  const feats = features.filter(f => f.to - f.from >= (f.kind === 'tunnel' ? 50 : 30)).map((f, k) => ({
    id: `${f.kind}-${k + 1}`, kind: f.kind, name: f.name || (f.kind === 'tunnel' ? (mode === 'metro' ? 'Tunnel' : 'Tunnel') : 'Viaduct'), from: Math.round(f.from), to: Math.round(f.to), ...(f.material ? { detail: { material: f.material } } : {}),
  }));
  // the stops along it: the network's station there or a new stop; the side of the platform across the track
  const Tk = Math.cos(T[0][0] * Math.PI / 180), xyOf = ([la, lo]) => [lo * M * Tk, la * M];
  const stations = [], files = {}, made = [];
  for (const s of stops) {
    const at = along(s.lat, s.lon), place = ctx.placeFor(s, mode);
    // a place once only (a station's two stops, York Road's and Upper Taxi Road's at Waterloo)
    if (stations.some(x => x.place === place.id)) continue;
    let side;
    if (s.platform) {
      const a = xyOf(pointAt(T, ss, Math.max(0, at - 5))), b = xyOf(pointAt(T, ss, Math.min(L, at + 5))), p = xyOf([s.platform.lat, s.platform.lon]);
      // x east, z north here: the cross product's sign says left or right of travel
      const cr = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
      if (Math.abs(cr) > 1e-3) side = cr > 0 ? 'left' : 'right';
    }
    stations.push({ place: place.id, at: Math.round(at), ...(side ? { side } : {}) });
    if (!place.existing) {
      const kind = place.kind ?? 'stop';
      files[place.id] = { id: place.id, name: place.name, lat: r6(s.lat), lon: r6(s.lon), lang: ctx.country.lang, region: ctx.region, kind, ...(s.osm ? { osm: `node/${s.osm}` } : {}),
        note: `A ${mode} stop from OpenStreetMap's route relation ${ctx.relation} (${ctx.src}): its name and where the ${mode} stops.` };
      made.push(place.id);
    }
  }
  // stations at one chainage (two stop positions close together): moved on a metre
  for (let i = 1; i < stations.length; i++) if (stations[i].at <= stations[i - 1].at) stations[i].at = stations[i - 1].at + 1;
  // landmarks by rule, as a railway's (tools/line/core.mjs): what OpenStreetMap links to Wikidata and stands out within
  // 700 m of the line, from the map round it (ctx.around); a lattice tower (man_made=tower, tower:construction=lattice:
  // the Eiffel Tower) drawn as one by src/render/line/landmarks.ts, the rest the world's
  if (ctx.around) {
    const nodes = new Map(ctx.around.filter(e => e.type === 'node').map(e => [e.id, e]));
    const STANDS = t => t.amenity === 'place_of_worship' || ['castle', 'tower', 'monument', 'fort', 'city_gate', 'aqueduct'].includes(t.historic) || ['tower', 'lighthouse', 'windmill', 'water_tower'].includes(t.man_made) || t.leisure === 'stadium' || ['cathedral', 'church'].includes(t.building) || t.tourism === 'attraction';
    const near = (lat, lon) => { const p = ctx.xz ? ctx.xz(lat, lon) : { x: lon * M * Math.cos(lat * Math.PI / 180), z: -lat * M }; let best = Infinity, bs = 0;
      for (let i = 1; i < XY.length; i++) { const a = XY[i - 1], b = XY[i], ex = b.x - a.x, ez = b.z - a.z, L2 = ex * ex + ez * ez || 1, u = Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.z - a.z) * ez) / L2)), d = Math.hypot(a.x + ex * u - p.x, a.z + ez * u - p.z); if (d < best) { best = d; bs = ss[i - 1] + u * Math.sqrt(L2); } }
      return { d: best, s: bs }; };
    const seen = new Set(), cands = [];
    for (const e of ctx.around) {
      const t = e.tags; if (!t?.wikidata || !t.name || !STANDS(t) || seen.has(e.type + e.id)) continue; seen.add(e.type + e.id);
      const pts = e.type === 'way' ? (e.nodes ?? []).map(id => nodes.get(id)).filter(Boolean).map(n => [n.lat, n.lon]) : e.type === 'node' ? [[e.lat, e.lon]] : [];
      if (!pts.length) continue;
      const c = [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length], q = near(c[0], c[1]);
      if (q.d < 700 && q.s > 0 && q.s < L) cands.push({ e, t, pts, c, q });
    }
    // the most famous first (OSM's importance, then a tall one), then the nearest
    const rank = c => (c.t.importance === 'international' ? -2000 : c.t.importance === 'national' ? -1000 : 0) + (parseFloat(c.t.height) >= 100 ? -500 : 0) + c.q.d;
    cands.sort((a, b) => rank(a) - rank(b) || (a.e.type + a.e.id).localeCompare(b.e.type + b.e.id));
    const wd = new Set();
    for (const { e, t, pts, c, q } of cands.slice(0, 12)) {
      if (wd.has(t.wikidata)) continue; wd.add(t.wikidata);
      const lattice = t.man_made === 'tower' && t['tower:construction'] === 'lattice', h = parseFloat(t.height);
      feats.push({ id: slug(t.name), kind: 'landmark', name: t.name, from: Math.round(q.s), to: Math.round(q.s), at: { lat: r6(c[0]), lon: r6(c[1]) },
        ...(q.d < 450 ? { worth: true } : {}), detail: { ...(Number.isFinite(h) ? { height: h } : {}), ...(lattice ? { shape: 'lattice' } : {}) },
        ...(pts.length > 2 ? { path: pts.map(([a, b]) => [r6(a), r6(b)]) } : {}), osm: `${e.type}/${e.id}`,
        note: `${ctx.src}: ${e.type} ${e.id} (wikidata ${t.wikidata}), picked by rule: it has a Wikidata link and stands out, within 700 m of the line${lattice ? '; a lattice tower, drawn as one by rule (src/render/line/landmarks.ts), its 3D parts left out of the world (tools/osm-to-world.mjs)' : ''}.` });
    }
    feats.sort((a, b) => a.from - b.from || a.to - b.to || a.id.localeCompare(b.id));
  }
  const op = transitOperator(t), lname = lineName(t, op), unit = TRANSIT_UNITS[mode];
  const id = ctx.id;
  const corridor = {
    id, name: `${ctx.nameOf(stations[0].place)} to ${ctx.nameOf(stations[stations.length - 1].place)}`, region: ctx.region, ref: 'main', mode,
    paths: { main: { track: T, speeds, electrified, ...(streetRuns.some(r => r[1]) ? { street: streetRuns } : {}), ...(sigS.length ? { streetSignals: sigS } : {}), stations } },
    features: feats, lines: [], signals: [],
    notes: {
      track: `${ctx.src}: the route relation ${ctx.relation}'s own member ways in order, joined end to end, from ${BEYOND} m before its first stop to ${BEYOND} m beyond its last, a point at least every 8 m${stubbed.length ? `; at its ${stubbed.join(' and ')}, where the relation ends at the stop, carried straight on 30 m by rule` : ''}.`,
      street: mode === 'tram' ? 'Street-running where the track runs within 4 m of a road or a pedestrian street and along it (OpenStreetMap\'s highways), or OSM tags the way embedded; segregated elsewhere. By rule (tools/line/transit.mjs).' : 'A metro runs on its own way throughout.',
      ...(sigS.length ? { streetSignals: `The street's lights the tram meets: OpenStreetMap's traffic signals and tram level crossings within 10 m of the track, and where it runs in the street every road crossing it with none mapped (by rule); one a place within 25 m. ${SIGNAL_WAIT} s each is in the run times (the average cost of a stop there), by tools/line/transit.mjs.` } : {}),
      speeds: `OpenStreetMap's maxspeed on each way; where it has none, ${mode === 'metro' ? `${SPEED.metro} mph` : `${SPEED.street} mph in the street and ${SPEED.tram} mph on the tram's own way`}, by rule.`,
      electrified: 'OpenStreetMap\'s electrified: contact_line is overhead wire; a third rail is not drawn as overhead line.',
      stations: 'The relation\'s stop positions at their chainage; a stop within 150 m of a station already in the network (400 m with a name alike) is that station. The side of each platform from the relation\'s platform member across the track.',
    },
    note: `A ${mode} line from OpenStreetMap's route relation ${ctx.relation}${t.name ? ` (${t.name})` : ''}, by tools/line/transit.mjs${runsOn ? `; built as far as ${ctx.nameOf(stations[stations.length - 1].place)}, its trains running on to ${stopName(t.to ?? realEnd)}` : ''}.`,
  };
  // the trains: every so often all day
  const iv = (() => { const v = t.interval; if (!v) return null; const m = String(v).match(/^(?:(\d+):)?(\d+)/); if (!m) return null; const n = m[1] !== undefined ? +m[1] * 60 + +m[2] : +m[2]; return n >= 2 && n <= 60 ? n : null; })();
  const every = iv ?? EVERY[mode];
  const callStops = stations.map((s, k) => ({ at: s.at, dwell: k === stations.length - 1 ? 0 : mode === 'ferry' ? 120 : mode === 'bus' ? 30 : 20 }));
  const times = runTimes(callStops, speeds, unit);
  // (and the average wait at each of the street's lights before a stop, so a tram that waits keeps time on average:
  // not those within 30 m of a stop, where it would be standing anyway)
  const signalsTo = k => sigS.filter(x => x < stations[k].at - 30 && !stations.some(st => Math.abs(st.at - x) < 30)).length;
  for (let k = 1; k < times.length; k++) times[k] += SIGNAL_WAIT * signalsTo(k);
  const calls = []; let prevDep = 0;
  stations.forEach((s, k) => {
    if (k === 0) { calls.push({ place: s.place, dep: 0 }); return; }
    // to the half minute, as a tram's timetable is close to (the next stop rarely more than a couple of minutes on)
    const arr = Math.max(Math.round(times[k] / 30) / 2, prevDep + 0.5), dep = k < stations.length - 1 ? arr + 0.5 : undefined;
    calls.push({ place: s.place, arr, ...(dep !== undefined ? { dep } : {}) }); prevDep = dep ?? arr;
  });
  const headsign = runsOn ? stopName(t.to ?? realEnd) : ctx.nameOf(stations[stations.length - 1].place), lang = ctx.country.lang, W = announceOf(lang);
  const announcements = [{ when: { board: true }, lang, text: W.board(lname, headsign, mode === 'bus') }];
  stations.slice(1).forEach((s, k) => {
    const end = k === stations.length - 2 && !runsOn;
    announcements.push({ when: { approach: s.place }, lang, text: (end ? W.last(ctx.nameOf(s.place)) : W.next(ctx.nameOf(s.place))).replace('{v}', W.v[mode]) });
  });
  const pid0 = slug(`${op}-${LINE_REF.test(t.ref ?? '') ? t.ref : mode}-${ctx.nameOf(stations[0].place)}-${ctx.nameOf(stations[stations.length - 1].place)}`.replace(/ß/g, 'ss'));
  const pid = pid0, offset = hash(pid) % every, minutes = []; for (let m = offset; m < 60; m += every) minutes.push(m);
  const pattern = {
    id: pid, corridor: id, path: 'main', relation: ctx.relation,
    service: { operator: op, headsign, unit: unit.unit, cars: unit.cars, ...(LINE_REF.test(t.ref ?? '') ? { line: t.ref } : {}), lang, ...(t.from ? { origin: stopName(t.from) } : {}),
      note: `From OpenStreetMap's route relation ${ctx.relation} (${[t.name, t.ref && `ref ${t.ref}`, t.operator && `operator ${t.operator}`].filter(Boolean).join(', ')}): who runs it and its stops. The ${mode} is the generic one by rule (src/sim/units.ts) in the operator's colours, not the real fleet.` },
    calls, minutes, hours: [6, 23], announcements,
    timesNote: `Made up but realistic, by rule: every ${every} minutes${iv ? ' (OpenStreetMap\'s interval)' : ` (a ${mode}'s usual, by rule)`} from 6 to 23, leaving at a minute past the hour picked from its name; run times from the line speeds and a ${mode}'s acceleration, with 20 seconds at each stop. Not a published timetable.`,
  };
  const operators = { [op]: { country: ctx.countryCode, lang, staff: mode === 'metro' ? 'none' : 'conductor', livery: slug(op), note: `From OpenStreetMap's route relation ${ctx.relation}: ${t.network ?? t.operator ?? op}.` } };
  const units = { [unit.unit]: { cars: unit.cars, note: `The generic ${mode} by rule (tools/line/transit.mjs, src/sim/units.ts), from memory, no one model.` } };
  // the tracks drawn: the relation's ways (and the way back's) within reach of the cut track, at OSM's geometry
  const tracks = { corridor: id, pieces: tracksNear(ctx.els, T, ctx.back ?? []), nodes: [], note: `${ctx.src}: the route relation's ways${ctx.back ? ' and the way back\'s' : ''} within 40 m of the line, at OSM's geometry.` };
  // what a passenger sees: all of it in the open; in a metro's tunnels, nothing beyond the stations
  const dark = feats.filter(f => f.kind === 'tunnel');
  const kept = []; let a = 0;
  for (const d of dark) { if (d.from - a > 20) kept.push([Math.round(a), Math.round(Math.min(L, d.from + 100))]); a = Math.max(a, d.to >= L - 1 ? L : d.to - 100); }
  if (L - a > 20) kept.push([Math.round(a), Math.round(L)]);
  return { corridor, tracks, files, made, patterns: [pattern], operators, units, L, mode, kept, ref: LINE_REF.test(t.ref ?? '') ? t.ref : '',
    stops: stations, wired: electrified.some(r => r[1]), lineType: mode, relations: [] };
}

/** The relation ways (and the way back's) within 40 m of a track, as track pieces at OSM's geometry. */
function tracksNear(els, T, backEls) {
  const nodes = new Map(), ways = new Map();
  for (const e of [...els, ...backEls]) { if (e.type === 'node') nodes.set(e.id, e); else if (e.type === 'way') ways.set(e.id, e); }
  const G = 0.0006, grid = new Set(); for (const [a, b] of T) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) grid.add(`${Math.floor(a / G) + i},${Math.floor(b / G) + j}`);
  const nearT = n => grid.has(`${Math.floor(n.lat / G)},${Math.floor(n.lon / G)}`) && T.some(p => llDist(p, [n.lat, n.lon]) < 40);
  const out = [];
  for (const w of ways.values()) {
    const tg = w.tags ?? {}; if (!TRANSIT_RAILS.has(tg.railway) || ['abandoned', 'disused', 'construction', 'proposed'].includes(tg.usage ?? '')) continue;
    let run = [];
    const flush = () => {
      if (run.length > 1) { const o = { points: run.map(n => [r7(n.lat), r7(n.lon)]), osm: `way/${w.id}` }; if (tg.electrified) o.electrified = tg.electrified === 'contact_line' || tg.electrified === 'yes'; if (tg.tunnel && tg.tunnel !== 'no') o.tunnel = true; if (tg.bridge && tg.bridge !== 'no') o.bridge = true; if (tg.maxspeed) o.maxspeed = tg.maxspeed; if (tg.embedded && tg.embedded !== 'no') o.usage = 'embedded'; if (tg.service) o.service = tg.service; out.push(o); }
      run = [];
    };
    for (const id of w.nodes) { const n = nodes.get(id); if (n && nearT(n)) run.push(n); else { if (n && run.length) run.push(n); flush(); } }
    flush();
  }
  const seen = new Set(); return out.filter(p => { const k = p.osm + p.points[0].join(','); if (seen.has(k)) return false; seen.add(k); return true; });
}
