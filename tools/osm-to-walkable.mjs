#!/usr/bin/env node
// Where a passenger can walk in each station of a route, for walking to a chosen place on foot (first person, along the
// walkable area): the areas with their heights, the ticket barriers with their gates, and the named places to walk to.
// Written to src/data/routes/<route>.walkable.json beside the route; read by src/sim/walkable.ts (docs/DESIGN.md,
// Walking in a station). Everything comes from the route and its connections (themselves from OpenStreetMap) and
// OpenStreetMap's nodes in the station, by rules that apply to any station:
//
// - areas: every numbered platform (its OSM outline, at platform level); the concourse (the station building's
//   outline, where the route has one); where a terminus's platforms end short of its concourse, the platform ends
//   between them (the paid side of the gateline); and every stretch of the station's paths that has no floor of its
//   own (off the platforms and the concourse, or above or below them: the footbridge, the subway, ramps, stairs,
//   travelators) as a corridor 4.2 m wide, rising from the height at one end to the other.
// - barriers: the gateline along the concourse's side facing the platforms (a cabinet every 0.9 m, a passage between
//   each and a wide gate every eighth, as src/render/concourse.ts draws it), and one across the way to any platform
//   that's reached from the concourse without passing it (Piccadilly's 13 and 14: from memory, see its note).
// - places: each platform (a spot 3 m back from the middle of its edge, facing the track); the concourse's shops and
//   cafes (in front of each, facing it); and OSM's toilets, ticket office, exits (entrance=*), lifts and the tram stop
//   within the station.
// Heights (level) are metres above platform level, OSM's level tags taken as in tools/osm-to-connections.mjs.
//
//    node tools/osm-to-walkable.mjs [--write]
import { register } from 'tsx/esm/api';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fetchBox, boxAt, merge, root } from './osm-fetch.mjs';

register();
const { toXZ, toLatLon } = await import('../src/sim/geo.ts');
const { withConnections } = await import('../src/sim/connections.ts');

const TODAY = '2026-11-29';
const SRC = `OpenStreetMap contributors (ODbL), main API, ${TODAY}, tools/osm-to-walkable.mjs`;
const base = JSON.parse(readFileSync(join(root, 'src/data/routes/stockport-piccadilly.json'), 'utf8'));
const more = JSON.parse(readFileSync(join(root, 'src/data/routes/stockport-piccadilly.connections.json'), 'utf8'));
const route = withConnections(base, more);
const O = route.origin;
const xz = (lat, lon) => toXZ(lat, lon, O);
const r7 = v => +v.toFixed(7), r2 = v => +v.toFixed(2);
const ll = p => { const q = toLatLon(p.x, p.z, O); return [r7(q.lat), r7(q.lon)]; };
const LEVEL_H = { '-1': -9, '0': -4.5, '1': 0, '1.5': 2.5, '2': 5 };
/** The stations to cover, and how far round each to look for its places. */
const STATIONS = { stockport: 160, piccadilly: 260 };
/** What can't be read from the map, each with its note. */
const MEMORY = {
  piccadilly: {
    gate13: 'Gates by rule, not mapped in OSM: across each way that leaves the concourse floor without passing the main gateline (onto the ends of platforms 10 to 12, and up the travelator towards 13 and 14), where it leaves; that Piccadilly gates these ways is from memory, and the three gates are a stand-in.',
    ends: 'The platform ends between the buffer stops of platforms 1 to 12 and the gateline: the paid side of the concourse, its shape by rule (from the gateline out to the nearest platforms), not mapped in OSM.',
  },
};

const out = {};
for (const [id, radius] of Object.entries(STATIONS)) {
  const pl = route.places[id]; if (!pl) continue;
  const c = xz(pl.lat, pl.lon);
  const els = merge([await fetchBox(boxAt(pl.lat, pl.lon, radius * 2), 'osm-stations')]);
  const areas = [], barriers = [], places = [];
  const ring = o => o.map(([la, lo]) => xz(la, lo));
  const inPoly = (p, poly) => { let k = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a.z > p.z) !== (b.z > p.z) && p.x < (b.x - a.x) * (p.z - a.z) / (b.z - a.z) + a.x) k = !k; } return k; };
  const segD = (p, a, b) => { const ex = b.x - a.x, ez = b.z - a.z, L2 = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.z - a.z) * ez) / L2)); return Math.hypot(a.x + ex * t - p.x, a.z + ez * t - p.z); };
  const polyD = (p, poly) => { let d = Infinity; for (let i = 0; i < poly.length; i++) d = Math.min(d, segD(p, poly[i], poly[(i + 1) % poly.length])); return inPoly(p, poly) ? 0 : d; };
  const bearing = (dx, dz) => r2(((Math.atan2(dx, -dz) * 180 / Math.PI) + 360) % 360);   // compass, from north

  // platforms
  const plats = (pl.platforms ?? []).filter(p => /^\d+$/.test(p.id) && p.outline?.length > 2);
  for (const p of plats) {
    areas.push({ id: `platform-${p.id}`, kind: 'platform', outline: p.outline.map(([la, lo]) => [r7(la), r7(lo)]), level: 0, osm: p.osm });
    // its spot: 3 m back from the middle of its edge (or 1.5 m in from its outline's middle), facing the track
    const poly = ring(p.outline);
    const edge = p.edge?.length > 1 ? ring(p.edge) : null;
    let at, face;
    if (edge) {
      const run = [0]; for (let i = 1; i < edge.length; i++) run.push(run[i - 1] + Math.hypot(edge[i].x - edge[i - 1].x, edge[i].z - edge[i - 1].z));
      const half = run[run.length - 1] / 2; let i = 1; while (i < edge.length - 1 && run[i] < half) i++;
      const a = edge[i - 1], b = edge[i], t = (half - run[i - 1]) / ((run[i] - run[i - 1]) || 1), m = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
      const L = Math.hypot(b.x - a.x, b.z - a.z) || 1; let nx = -(b.z - a.z) / L, nz = (b.x - a.x) / L;
      if (!inPoly({ x: m.x + nx * 0.6, z: m.z + nz * 0.6 }, poly)) { nx = -nx; nz = -nz; }
      let d = 3; while (d > 0.8 && !inPoly({ x: m.x + nx * d, z: m.z + nz * d }, poly)) d -= 0.3;
      at = { x: m.x + nx * d, z: m.z + nz * d }; face = bearing(-nx, -nz);
    } else {
      at = poly.reduce((s, q) => ({ x: s.x + q.x / poly.length, z: s.z + q.z / poly.length }), { x: 0, z: 0 }); face = 0;
    }
    places.push({ id: `platform-${p.id}`, name: `Platform ${p.id}`, kind: 'platform', area: `platform-${p.id}`, at: ll(at), level: 0, facing: face, osm: p.osm });
  }

  // the concourse, its gateline, and the platform ends behind it
  const conc = pl.concourse;
  let concPoly = null, gateLine = null;
  if (conc?.outline?.length > 2) {
    concPoly = ring(conc.outline);
    areas.push({ id: 'concourse', kind: 'concourse', outline: conc.outline.map(([la, lo]) => [r7(la), r7(lo)]), level: 0, osm: conc.osm });
    // the sides facing the platforms (their middles within 14 m of one), inset 0.3 m, as the concourse draws them
    const cx = concPoly.reduce((s, q) => s + q.x, 0) / concPoly.length, cz = concPoly.reduce((s, q) => s + q.z, 0) / concPoly.length;
    const pp = plats.map(p => ring(p.outline));
    const sides = [];
    for (let i = 0; i < concPoly.length; i++) {
      const A = concPoly[i], B = concPoly[(i + 1) % concPoly.length], L = Math.hypot(B.x - A.x, B.z - A.z); if (L < 0.5) continue;
      const mid = { x: (A.x + B.x) / 2, z: (A.z + B.z) / 2 }; if (!pp.some(q => polyD(mid, q) < 14)) continue;
      const nx = -(B.z - A.z) / L, nz = (B.x - A.x) / L, inward = ((cx - A.x) * nx + (cz - A.z) * nz) > 0 ? 1 : -1;
      sides.push({ a: { x: A.x + nx * inward * 0.3, z: A.z + nz * inward * 0.3 }, b: { x: B.x + nx * inward * 0.3, z: B.z + nz * inward * 0.3 }, L, out: { x: -nx * inward, z: -nz * inward } });
    }
    sides.forEach((sd, k) => {
      // a passage between each pair of cabinets (0.25 m long, every 0.9 m from 0.6 m in), the wide gate every eighth
      const gates = [];
      for (let s = 0.6, i = 0; s < sd.L - 0.6; s += 0.9, i++) {
        const next = s + 0.9 < sd.L - 0.6 ? s + 0.9 : null; if (next === null) break;
        if (Math.floor(s / 0.9) % 8 === 4) continue;   // that cabinet isn't there: the wide gate runs from the one before
        gates.push([r2(s + 0.25), r2(Math.floor(next / 0.9) % 8 === 4 ? next + 0.9 : next)]);
      }
      barriers.push({ id: `gateline-${k + 1}`, line: [ll(sd.a), ll(sd.b)], level: 0, gates, between: ['concourse', 'platform-ends'], note: 'The gateline along the concourse\'s side facing the platforms (src/render/concourse.ts draws it): gates are the passages along the line, metres from its first point.' });
    });
    // the platform ends: from the gateline out to just past the nearest platform ends
    if (sides.length) {
      const lineDist = v => Math.min(...sides.map(sd => segD(v, sd.a, sd.b)));
      let reach = 0;
      for (const q of pp) { const d = Math.min(...q.map(lineDist)); if (d < 30) reach = Math.max(reach, d); }
      reach = Math.min(30, reach + 4);
      // one piece out from each side of the gateline, so none reaches back over the concourse
      sides.forEach((sd, k) => {
        const poly = [sd.a, sd.b, { x: sd.b.x + sd.out.x * reach, z: sd.b.z + sd.out.z * reach }, { x: sd.a.x + sd.out.x * reach, z: sd.a.z + sd.out.z * reach }];
        areas.push({ id: `platform-ends-${k + 1}`, kind: 'concourse', outline: poly.map(ll), level: 0, note: MEMORY[id]?.ends ?? 'By rule: from the gateline out to the nearest platform ends.' });
      });
      gateLine = sides.reduce((u, v) => (v.L > u.L ? v : u));
    }
  }

  // the paths' stretches with no floor of their own
  const floors = [concPoly, ...plats.map(p => ring(p.outline)), ...areas.filter(a => a.id.startsWith('platform-ends')).map(a => ring(a.outline))].filter(Boolean);
  const floored = (p, dy) => Math.abs(dy) < 1 && floors.some(f => inPoly(p, f));
  const seen = new Set(); let w = 0;
  for (const path of pl.paths ?? []) for (let i = 1; i < path.points.length; i++) {
    const [la0, lo0, d0 = 0] = path.points[i - 1], [la1, lo1, d1 = 0] = path.points[i];
    const key = [la0, lo0, la1, lo1].map(v => v.toFixed(6)).sort().join(); if (seen.has(key)) continue; seen.add(key);
    const a = xz(la0, lo0), b = xz(la1, lo1), L = Math.hypot(b.x - a.x, b.z - a.z); if (L < 0.3) continue;
    if (floored(a, d0) && floored(b, d1)) continue;
    const ux = (b.x - a.x) / L, uz = (b.z - a.z) / L, nx = -uz, nz = ux, hw = 2.1, A = { x: a.x - ux * 1.2, z: a.z - uz * 1.2 }, B = { x: b.x + ux * 1.2, z: b.z + uz * 1.2 };
    const kind = path.moving?.includes(i - 1) ? 'travelator' : path.steps?.includes(i - 1) ? 'stairs' : Math.abs(d1 - d0) > 0.3 ? 'ramp' : (d0 >= 1 ? 'bridge' : d0 <= -1 ? 'subway' : 'walkway');
    areas.push({ id: `walk-${++w}`, kind, outline: [{ x: A.x + nx * hw, z: A.z + nz * hw }, { x: B.x + nx * hw, z: B.z + nz * hw }, { x: B.x - nx * hw, z: B.z - nz * hw }, { x: A.x - nx * hw, z: A.z - nz * hw }].map(ll), level: [r2(d0), r2(d1)], along: [ll(a), ll(b)] });
  }

  // a gateline across every way off the concourse floor that doesn't pass the main one: onto platforms 10 to 12's
  // ends, and up the travelator towards 13 and 14 (where exactly is by rule; see its note)
  if (concPoly && gateLine) {
    const lineD = (p, b) => { const pts = b.line.map(([la, lo]) => xz(la, lo)); return segD(p, pts[0], pts[pts.length - 1]); };
    let k = 0;
    for (const path of pl.paths ?? []) for (let i = 1; i < path.points.length; i++) {
      const [la0, lo0, d0 = 0] = path.points[i - 1], [la1, lo1, d1 = 0] = path.points[i], a = xz(la0, lo0), b = xz(la1, lo1);
      const inA = inPoly(a, concPoly) && Math.abs(d0) < 1, inB = inPoly(b, concPoly) && Math.abs(d1) < 1;
      if (inA === inB) continue;
      const [p, q] = inA ? [a, b] : [b, a];
      // where it leaves the floor: the outline's crossing, or 1.5 m on if it climbs away inside the outline
      const L = Math.hypot(q.x - p.x, q.z - p.z) || 1, ux = (q.x - p.x) / L, uz = (q.z - p.z) / L;
      let t = 0; while (t < L && inPoly({ x: p.x + ux * t, z: p.z + uz * t }, concPoly)) t += 0.1;
      if (t >= L) t = Math.min(1.5, L / 2);
      const m = { x: p.x + ux * Math.max(0, t - 0.4), z: p.z + uz * Math.max(0, t - 0.4) };
      if (barriers.some(bb => lineD(m, bb) < 2.5)) continue;
      const hw = 2.6, p0 = { x: m.x - uz * hw, z: m.z + ux * hw }, p1 = { x: m.x + uz * hw, z: m.z - ux * hw };
      barriers.push({ id: `gates-${++k}`, line: [ll(p0), ll(p1)], level: 0, gates: [[0.9, 1.6], [2.1, 2.8], [3.3, 4.4]], between: ['concourse', `the way to platform ${path.to}`], note: MEMORY[id]?.gate13 ?? 'Where these gates stand is by rule.' });
    }
  }

  // places from OSM's nodes in the station
  const nodes = els.filter(e => e.type === 'node' && e.tags && Math.hypot(xz(e.lat, e.lon).x - c.x, xz(e.lat, e.lon).z - c.z) < radius);
  const levelOf = t => { const l = String(t.level ?? '1').split(';')[0]; return LEVEL_H[l] ?? 0; };
  const nearestArea = (p, lv) => { let best = null, bd = Infinity; for (const a of areas) { const lvA = Array.isArray(a.level) ? (a.level[0] + a.level[1]) / 2 : a.level; if (Math.abs(lvA - lv) > 3) continue; const d = polyD(p, ring(a.outline)); if (d < bd) { bd = d; best = a; } } return bd < 25 ? best : null; };
  const add = (kind, name, n, extra = {}) => {
    const p = xz(n.lat, n.lon), lv = levelOf(n.tags), a = nearestArea(p, lv);
    places.push({ id: `${kind}-${n.id}`, name, kind, area: a?.id ?? null, at: [r7(n.lat), r7(n.lon)], level: r2(lv), osm: `node/${n.id}`, ...extra });
  };
  for (const n of nodes) {
    const t = n.tags;
    if (t.amenity === 'toilets') add('toilets', 'Toilets', n);
    else if (t.shop === 'ticket' || t.amenity === 'ticket_office' || t.railway === 'ticket_office') add('tickets', t.name ?? 'Ticket office', n);
    else if (t.entrance && t.entrance !== 'no' && levelOf(t) === 0) add('exit', t.name ? `Exit: ${t.name}` : 'Exit', n);
    else if (t.highway === 'elevator') add('lift', 'Lift', n);
    else if (t.railway === 'tram_stop' || (t.public_transport === 'stop_position' && t.tram === 'yes')) { if (!places.some(q => q.kind === 'tram')) add('tram', `${t.name ?? 'Tram'} (${t.network ?? 'tram'})`, n, { note: 'The tram stop is below the station; the place is its stop as OSM maps it, reached by the lifts.' }); }
  }
  // the concourse's shops and cafes, a spot 2.5 m in front of each, facing it
  if (conc && concPoly) {
    const cx = concPoly.reduce((s, q) => s + q.x, 0) / concPoly.length, cz = concPoly.reduce((s, q) => s + q.z, 0) / concPoly.length;
    for (const s of conc.shops) {
      const p = xz(s.at[0], s.at[1]); let dx = cx - p.x, dz = cz - p.z; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
      const kind = s.kind === 'cafe' ? 'cafe' : s.kind === 'fast_food' || s.kind === 'restaurant' ? 'food' : /travel centre|ticket/i.test(s.name) ? 'tickets' : 'shop';
      if (kind === 'tickets' && places.some(q => q.kind === 'tickets' && q.osm === s.osm)) continue;
      places.push({ id: `${kind}-${(s.osm ?? s.name).replace(/\D+/g, '') || s.name.toLowerCase().replace(/\W+/g, '-')}`, name: s.name, kind, area: 'concourse', at: ll({ x: p.x + dx * 2.5, z: p.z + dz * 2.5 }), level: 0, facing: bearing(-dx, -dz), osm: s.osm });
    }
  }
  out[id] = { areas, barriers, places };
  console.log(`${id}: ${areas.length} areas (${[...new Set(areas.map(a => a.kind))].join(', ')}), ${barriers.length} barriers, ${places.length} places (${[...new Set(places.map(p => p.kind))].join(', ')})`);
}

const data = {
  route: route.id,
  note: `${SRC}, from the route, its connections and OSM's nodes in each station: the areas a passenger can walk (platforms, concourse, the platform ends, the station's footbridges, subways, ramps, stairs and travelators as 4.2 m corridors), the ticket barriers with their gates, and the places to walk to. Heights are metres above platform level (level 2 taken as 5 m up, from memory); a corridor's level is [at its first end, at its last], along gives its line. Anything by rule or from memory says so in its note.`,
  places: out,
};
if (process.argv.includes('--write')) { writeFileSync(join(root, 'src/data/routes/stockport-piccadilly.walkable.json'), JSON.stringify(data, null, 1) + '\n'); console.log('wrote src/data/routes/stockport-piccadilly.walkable.json'); }
