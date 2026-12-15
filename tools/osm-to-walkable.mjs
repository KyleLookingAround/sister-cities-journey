#!/usr/bin/env node
// Where a passenger can walk in each station of a route, for walking to a chosen place on foot (first person, along the
// walkable area): the areas with their heights, the ticket barriers with their gates, and the named places to walk to.
// Written to data/routes/<route>.walkable.json beside the route; read by src/sim/walkable.ts (docs/DESIGN.md,
// Walking in a station). Everything comes from the route and its connections (themselves from OpenStreetMap) and
// OpenStreetMap's nodes in the station, by rules that apply to any station:
//
// - areas: every numbered platform (its OSM outline, at platform level); the concourse (the station building's
//   outline, where the route has one); where a terminus's platforms end short of its concourse, the platform ends
//   between them (the paid side of the gateline); and every stretch of the station's paths that has no floor of its
//   own (off the platforms and the concourse, or above or below them: the footbridge, the subway, ramps, stairs,
//   travelators) as a corridor 4.2 m wide, rising from the height at one end to the other.
// - barriers: the gateline along the concourse's side facing the platforms (a cabinet every 0.9 m, a passage between
//   each and a wide gate every eighth, as src/render/line/concourse.ts draws it), and one across the way to any platform
//   that's reached from the concourse without passing it (Piccadilly's 13 and 14: from memory, see its note).
//   A station with no concourse mapped (Stockport) walks by its own footways instead: OSM's indoor, tunnel and
//   level-tagged footways and steps in the station, each node's height from its way's level (a stair's end on a
//   platform at platform level, a landing between flights half way), as corridors where no floor carries them; and a
//   short gateline 3 m in from each entrance along its way in, the stub before it the unpaid side (see its note).
// - places: each platform (a spot 3 m back from the middle of its edge, facing the track; an island OSM maps as one,
//   "1;2", gets a spot on each face); the concourse's shops and cafes (in front of each, facing it), or with no
//   concourse OSM's named shops and cafes on the station's areas; OSM's toilets, ticket office, exits (entrance=*, named
//   by the nearest street), lifts and the tram stop within the station; and what OSM lacks from memory (MEMORY).
// Heights (level) are metres above platform level, OSM's level tags taken as in tools/osm-to-connections.mjs.
//
//    node tools/osm-to-walkable.mjs [--write]
import { register } from 'tsx/esm/api';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fetchBox, boxAt, merge, root } from './osm-fetch.mjs';

register();
const { toXZ, toLatLon } = await import('../src/sim/geo.ts');
const { withConnections } = await import('../src/sim/connections.ts');

const TODAY = '2026-12-06';
// the ground and the rail's level (src/data/terrain: the Environment Agency's LIDAR, the base and the fine tiles), for
// footways the map gives no level; the platform's top over the rail (src/render/line/stations.ts)
const { Heights } = await import('../src/render/terrain.ts');
const GROUND = (() => {
  try {
    const dir = join(root, 'src/data/terrain'), h = new Heights(JSON.parse(readFileSync(join(dir, 'base.json'), 'utf8')));
    for (const f of readdirSync(join(dir, 'fine'))) if (f.endsWith('.txt')) h.addFine(f.slice(0, -4), readFileSync(join(dir, 'fine', f), 'utf8'));
    return h;
  } catch { return null; }
})();
const PLATFORM_TOP = 0.915;
const SRC = `OpenStreetMap contributors (ODbL), main API, ${TODAY}, tools/osm-to-walkable.mjs`;
const base = JSON.parse(readFileSync(join(root, 'data/routes/stockport-piccadilly.json'), 'utf8'));
const more = JSON.parse(readFileSync(join(root, 'data/routes/stockport-piccadilly.connections.json'), 'utf8'));
const route = withConnections(base, more);
const O = route.origin;
const xz = (lat, lon) => toXZ(lat, lon, O);
const r7 = v => +v.toFixed(7), r2 = v => +v.toFixed(2);
const ll = p => { const q = toLatLon(p.x, p.z, O); return [r7(q.lat), r7(q.lon)]; };
const LEVEL_H = { '-1': -9, '0': -4.5, '1': 0, '1.5': 2.5, '2': 5 };
/** The stations to cover, and how far round each to look for its places. */
const STATIONS = { stockport: 160, piccadilly: 260, 'heaton-chapel': 120, levenshulme: 120 };
/** What can't be read from the map, each with its note. */
const MEMORY = {
  stockport: {
    entryGates: 'By rule: a short gateline 3 m in from each entrance, along the station\'s way in (the main entrance on Station Road, the Edgeley side at the subway\'s west end, the upper entrance by platform 0). That Stockport is gated is from memory; where and how wide the gates are is a stand-in, not mapped in OSM.',
    tickets: 'Not mapped in OSM: the booking office is in the main building by the Station Road entrance (from memory); the spot is by rule, between the entrance and its gates.',
    exits: {
      1495839281: { name: 'Exit: Station Road, for the town centre and the Interchange', note: 'The main entrance (OSM node 1495839281) on the town side; that it leads to the town centre and the bus Interchange, about ten minutes on foot, is from memory.' },
      2360700611: { name: 'Exit: Edgeley', note: 'The secondary entrance (OSM node 2360700611) at the subway\'s west end, on the Edgeley side (from memory and OSM\'s layout).' },
      2522366786: { name: 'Exit: Grand Central', note: 'The upper entrance by platform 0 (OSM node 2522366786), towards Grand Central and Stockport Exchange on the east side.' },
    },
  },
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
  // an island OSM maps as one ("1;2") is one area with a place for each number: the one of its own track beside the
  // edge, the other on the far face
  const plats = (pl.platforms ?? []).filter(p => /^\d+(;\d+)*$/.test(p.id) && p.outline?.length > 2);
  const areaId = p => `platform-${p.id.replace(/;/g, '-')}`;
  for (const p of plats) {
    areas.push({ id: areaId(p), kind: 'platform', outline: p.outline.map(([la, lo]) => [r7(la), r7(lo)]), level: 0, osm: p.osm });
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
      const nums = p.id.split(';'), own = nums.length > 1 && nums.includes(p.track) ? p.track : nums[0];
      places.push({ id: `platform-${own}`, name: `Platform ${own}`, kind: 'platform', area: areaId(p), at: ll(at), level: 0, facing: face, osm: p.osm });
      // the far face: across the platform's width and 3 m back from it
      for (const n of nums) if (n !== own) {
        let W = d; while (W < 40 && inPoly({ x: m.x + nx * (W + 0.3), z: m.z + nz * (W + 0.3) }, poly)) W += 0.3;
        const back = Math.max(W / 2, W - 3), q = { x: m.x + nx * back, z: m.z + nz * back };
        places.push({ id: `platform-${n}`, name: `Platform ${n}`, kind: 'platform', area: areaId(p), at: ll(q), level: 0, facing: bearing(nx, nz), osm: p.osm, note: 'The far face of the island OSM maps as one platform: the spot 3 m back from the face away from the mapped edge.' });
      }
    } else {
      at = poly.reduce((s, q) => ({ x: s.x + q.x / poly.length, z: s.z + q.z / poly.length }), { x: 0, z: 0 }); face = 0;
      for (const n of p.id.split(';')) places.push({ id: `platform-${n}`, name: `Platform ${n}`, kind: 'platform', area: areaId(p), at: ll(at), level: 0, facing: face, osm: p.osm });
    }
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
      barriers.push({ id: `gateline-${k + 1}`, line: [ll(sd.a), ll(sd.b)], level: 0, gates, between: ['concourse', 'platform-ends'], note: 'The gateline along the concourse\'s side facing the platforms (src/render/line/concourse.ts draws it): gates are the passages along the line, metres from its first point.' });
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

  // a station with no concourse mapped walks by its own footways: OSM's indoor, tunnel and level-tagged footways and
  // steps in the station (the subway, its stairs, the passages from the entrances), each node's height from its way's
  // level, a stair's ends from what they meet (a platform: platform level), a landing between flights half way
  const OSMN = new Map(els.filter(e => e.type === 'node').map(e => [e.id, e]));
  // the platforms' own level in OSM's numbering (most stations map them as 1, Levenshulme's on its embankment as 2, the
  // street under it 1): every height is from there
  const platLv = (() => { const n = {}; for (const e of els) if (e.type === 'way' && e.tags?.railway === 'platform' && LEVEL_H[e.tags.level] !== undefined && e.nodes.some(i => { const q = OSMN.get(i); if (!q) return false; const p = xz(q.lat, q.lon); return Math.hypot(p.x - c.x, p.z - c.z) < radius; })) n[e.tags.level] = (n[e.tags.level] ?? 0) + 1; return Object.entries(n).sort((a, b) => b[1] - a[1])[0]?.[0] ?? '1'; })();
  // and how far apart the levels are: where the entrances are mapped on another level, the street there is the ground
  // (the LIDAR) and the levels between are spread evenly from it to the platforms; else 4.5 m a level (LEVEL_H)
  const scale = (() => {
    if (!GROUND) return 1;
    // an entrance's level: its own, else the lowest of the ways it's on (the foot of a flight mapped "0,1")
    const entLv = e => { if (e.tags.level !== undefined) return String(e.tags.level).split(';')[0]; const ls = els.filter(w => w.type === 'way' && w.tags?.level !== undefined && w.nodes.includes(e.id)).flatMap(w => String(w.tags.level).split(/[;,]/)).filter(l => LEVEL_H[l] !== undefined); return ls.sort((a, b) => LEVEL_H[a] - LEVEL_H[b])[0]; };
    const ents = els.filter(e => e.type === 'node' && e.tags?.entrance && e.tags.entrance !== 'no' && (() => { const p = xz(e.lat, e.lon); return Math.hypot(p.x - c.x, p.z - c.z) < radius; })()).map(e => ({ e, l: entLv(e) })).filter(({ l }) => l !== undefined && LEVEL_H[l] !== LEVEL_H[platLv]).map(({ e, l }) => ({ ...e, tags: { ...e.tags, level: l } }));
    // (only where the platforms aren't on level 1: a station mapped as Piccadilly is keeps LEVEL_H as it is)
    if (!ents.length || platLv === '1') return 1;
    const k = ents.map(e => { const p = xz(e.lat, e.lon), d = LEVEL_H[String(e.tags.level).split(';')[0]] - LEVEL_H[platLv]; return (GROUND.heightAt(p.x, p.z) - GROUND.rail.level(p.x, p.z) - PLATFORM_TOP) / d; }).filter(v => Number.isFinite(v) && v > 0.3 && v < 3);
    return k.length ? k.reduce((a, b) => a + b, 0) / k.length : 1;
  })();
  const height = new Map(), fways = [], spare = [];
  if (!conc) {
    const lv = v => { const l = String(v).split(/[;,-]/)[0]; return LEVEL_H[l] === undefined ? undefined : (LEVEL_H[l] - LEVEL_H[platLv]) * scale; };
    for (const e of els) {
      if (e.type !== 'way' || !e.tags?.highway || !/^(footway|steps|pedestrian|corridor)$/.test(e.tags.highway)) continue;
      const t = e.tags, ps = e.nodes.map(i => OSMN.get(i)); if (ps.some(q => !q) || !ps.some(q => { const p = xz(q.lat, q.lon); return Math.hypot(p.x - c.x, p.z - c.z) < radius; })) continue;
      // the station's own: indoor, in a tunnel or on a level (Stockport's subway), any flight of steps, or a path that
      // reaches a platform (a small station's ramp or stairs from the street); the pavements join them below
      const onPlat = ps.some(q => { const p = xz(q.lat, q.lon); return plats.some(pp => polyD(p, ring(pp.outline)) < 2); });
      const strict = !!(t.indoor || t.tunnel || t.level !== undefined || t.layer);
      (strict ? fways : spare).push({ strict, onPlat, lvl: t.level !== undefined, cov: !!(t.indoor && t.indoor !== 'no') || !!(t.tunnel && t.tunnel !== 'no') || t.covered === 'yes' || Number(t.layer) < 0, span: t.highway === 'steps' && /^-?[\d.]+[;,]-?[\d.]+$/.test(String(t.level ?? '')) ? String(t.level).split(/[;,]/).map(lv).filter(v => v !== undefined) : null, id: e.id, nodes: e.nodes, steps: t.highway === 'steps', side: /sidewalk|crossing/.test(t.footway ?? ''), fixed: t.highway !== 'steps' && t.level !== undefined && !/[;,]/.test(t.level) ? lv(t.level) : undefined });
    }
    // where the map gives none of a station's footways a level (a small station: Heaton Chapel, Levenshulme), its flights
    // of steps and the paths reaching its platforms are its own; and a path joined to those (not a pavement or a
    // crossing) is the way on to them: once round, not out into the streets
    var small = !fways.some(w => w.lvl);
    if (small) {
      for (let k = spare.length - 1; k >= 0; k--) if (spare[k].steps || spare[k].onPlat) fways.push(...spare.splice(k, 1));
      const seed = new Set(fways.flatMap(w => w.nodes));
      for (const w of spare) if (!w.side && w.nodes.some(i => seed.has(i))) fways.push(w);
    }
    const platPolys = plats.map(p => ring(p.outline)), at = id => { const n = OSMN.get(id); return xz(n.lat, n.lon); };
    const waysAt = new Map(); for (const w of fways) for (const id of w.nodes) { const l = waysAt.get(id) ?? []; l.push(w); waysAt.set(id, l); }
    for (const w of fways) if (w.fixed !== undefined) for (const id of w.nodes) height.set(id, w.fixed);
    // a stair's end on a platform (and on no other way) is at platform level
    for (const w of fways) if (w.steps) for (const id of [w.nodes[0], w.nodes[w.nodes.length - 1]]) if (!height.has(id) && platPolys.some(q => inPoly(at(id), q)) && waysAt.get(id).length === 1) height.set(id, 0);
    for (let pass = 0; pass < 6; pass++) {
      for (const w of fways) {
        const a = w.nodes[0], b = w.nodes[w.nodes.length - 1];
        // a level-less flat way takes its neighbours' height
        if (!w.steps && w.fixed === undefined) { const k = w.nodes.find(i => height.has(i)); if (k !== undefined) for (const i of w.nodes) if (!height.has(i)) height.set(i, height.get(k)); }
        // a flight mapped between two levels ("0,1"): its far end at the other one
        if (w.span?.length === 2) for (const [x, y] of [[a, b], [b, a]]) if (height.has(x) && !height.has(y)) { const hx = height.get(x), o = w.span.find(v => Math.abs(v - hx) > 0.5); if (o !== undefined) height.set(y, o); }
        // a landing joining flights: half way between the lowest and highest of their far ends
        for (const id of [a, b]) {
          if (height.has(id)) continue; const ws = waysAt.get(id); if (ws.length < 2 || !ws.every(o => o.steps)) continue;
          const far = ws.map(o => height.get(o.nodes[0] === id ? o.nodes[o.nodes.length - 1] : o.nodes[0])).filter(v => v !== undefined);
          if (far.length >= 2 && Math.max(...far) - Math.min(...far) > 1) height.set(id, (Math.max(...far) + Math.min(...far)) / 2);
        }
      }
    }
    // what the map gives no level at a small station: the ground's own height there, over the platform's (the LIDAR terrain, the same the
    // page draws), so a small station's ramp or stairs from the street rises or falls as the ground does; on or by a
    // platform, the platform's (the ground there is the formation carved under it)
    for (const w of fways) for (const id of w.nodes) if (!height.has(id) && small && GROUND) { const p = at(id), gy = GROUND.heightAt(p.x, p.z), ry = GROUND.rail.level(p.x, p.z); if (Number.isFinite(gy) && Number.isFinite(ry)) height.set(id, plats.some(pp => polyD(p, ring(pp.outline)) < 2) ? 0 : r2(gy - ry - PLATFORM_TOP)); }
    // a flight's middle nodes along it, by distance
    for (const w of fways) {
      const a = w.nodes[0], b = w.nodes[w.nodes.length - 1]; if (!height.has(a) || !height.has(b)) continue;
      const P = w.nodes.map(at), run = [0]; for (let i = 1; i < P.length; i++) run.push(run[i - 1] + Math.hypot(P[i].x - P[i - 1].x, P[i].z - P[i - 1].z));
      w.nodes.forEach((id, i) => { if (!height.has(id) || (w.steps && i > 0 && i < P.length - 1)) height.set(id, height.get(a) + (height.get(b) - height.get(a)) * run[i] / (run[run.length - 1] || 1)); });
    }
  }

  // the stretches of the paths and footways with no floor of their own, as corridors
  const floors = [...(concPoly ? [{ poly: concPoly, level: 0 }] : []), ...plats.map(p => ({ poly: ring(p.outline), level: 0 })), ...areas.filter(a => a.id.startsWith('platform-ends')).map(a => ({ poly: ring(a.outline), level: 0 }))];
  const floored = (p, dy) => floors.some(f => Math.abs(dy - f.level) < 1 && inPoly(p, f.poly));
  const seen = new Set(); let w = 0;
  const corridor = (a, b, d0, d1, kind0, open = false) => {
    const L = Math.hypot(b.x - a.x, b.z - a.z); if (L < 0.3) return;
    if (floored(a, d0) && floored(b, d1)) return;
    const ux = (b.x - a.x) / L, uz = (b.z - a.z) / L, nx = -uz, nz = ux, hw = 2.1, A = { x: a.x - ux * 1.2, z: a.z - uz * 1.2 }, B = { x: b.x + ux * 1.2, z: b.z + uz * 1.2 };
    const kind = kind0 ?? (Math.abs(d1 - d0) > 0.3 ? 'ramp' : (d0 >= 1 ? 'bridge' : d0 <= -1 ? 'subway' : 'walkway'));
    areas.push({ id: `walk-${++w}`, kind, outline: [{ x: A.x + nx * hw, z: A.z + nz * hw }, { x: B.x + nx * hw, z: B.z + nz * hw }, { x: B.x - nx * hw, z: B.z - nz * hw }, { x: A.x - nx * hw, z: A.z - nz * hw }].map(ll), level: [r2(d0), r2(d1)], along: [ll(a), ll(b)], ...(open ? { open: true } : {}) });
  };
  const segKey = (la0, lo0, la1, lo1) => [la0, lo0, la1, lo1].map(v => v.toFixed(6)).sort().join();
  for (const path of pl.paths ?? []) for (let i = 1; i < path.points.length; i++) {
    const [la0, lo0, d0 = 0] = path.points[i - 1], [la1, lo1, d1 = 0] = path.points[i];
    const key = segKey(la0, lo0, la1, lo1); if (seen.has(key)) continue; seen.add(key);
    corridor(xz(la0, lo0), xz(la1, lo1), d0, d1, path.moving?.includes(i - 1) ? 'travelator' : path.steps?.includes(i - 1) ? 'stairs' : undefined);
  }
  // the footways, split where a gate stands 3 m in from each entrance (by rule: see its note), on the way in (one
  // whose far end goes on, to another of the station's ways or onto a floor)
  const entryGates = [];
  const goesOn = (fw, id) => { const n = OSMN.get(id), p = xz(n.lat, n.lon); return fways.filter(o => o.nodes.includes(id)).length > 1 || floors.some(f => inPoly(p, f.poly)); };
  for (const fw of fways) {
    if (!fw.nodes.every(i => height.has(i))) continue;
    let pts = fw.nodes.map(i => { const n = OSMN.get(i); return { p: xz(n.lat, n.lon), h: height.get(i), id: i, ent: !!n.tags?.entrance && n.tags.entrance !== 'no' }; });
    const len = pts.reduce((s, q, i) => i ? s + Math.hypot(q.p.x - pts[i - 1].p.x, q.p.z - pts[i - 1].p.z) : 0, 0);
    const split = (list, end) => {
      // a point 3 m along from the list's first point, put in, and the gate there
      let run = 0;
      for (let i = 1; i < list.length; i++) {
        const a = list[i - 1], b = list[i], L = Math.hypot(b.p.x - a.p.x, b.p.z - a.p.z);
        if (run + L < 3) { run += L; continue; }
        const t = (3 - run) / (L || 1), m = { p: { x: a.p.x + (b.p.x - a.p.x) * t, z: a.p.z + (b.p.z - a.p.z) * t }, h: a.h + (b.h - a.h) * t, gate: true };
        entryGates.push({ m: m.p, ux: (b.p.x - a.p.x) / (L || 1), uz: (b.p.z - a.p.z) / (L || 1), level: m.h, entrance: list[0].id, end });
        return [...list.slice(0, i), m, ...list.slice(i)];
      }
      return list;
    };
    // open to the sky: a way OSM doesn't map as indoor, in a tunnel, covered or under ground, unless it comes up into a
    // platform (a flight up through one is in its stairwell however it's tagged): the steps up from the street outside
    const open = !fw.cov && !plats.some(q => { const poly = ring(q.outline); return [pts[0].p, pts[pts.length - 1].p].some(e => inPoly(e, poly)); });
    if (len > 4 && pts[0].ent && goesOn(fw, pts[pts.length - 1].id)) pts = split(pts, 0);
    if (len > 4 && pts[pts.length - 1].ent && goesOn(fw, pts[0].id)) pts = split(pts.reverse(), 1).reverse();
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], la = ll(a.p), lb = ll(b.p), key = segKey(la[0], la[1], lb[0], lb[1]); if (seen.has(key)) continue; seen.add(key);
      corridor(a.p, b.p, a.h, b.h, fw.steps ? 'stairs' : undefined, open);
    }
  }
  // a path at platform level that stops short of the platform (OSM's platform a line, the route's outline shorter than
  // the footway along it: Levenshulme): on along the level to the platform's nearest point, where that's within 40 m
  if (!concPoly) {
    const platRings = plats.map(p => ring(p.outline)), ends = [];
    for (const a of areas) if (a.along && Array.isArray(a.level)) a.along.forEach((q, k) => ends.push({ a, p: xz(q[0], q[1]), lv: a.level[k] }));
    for (const e of ends) {
      if (Math.abs(e.lv) > 0.5 || platRings.some(r => polyD(e.p, r) < 1.3)) continue;
      // a dead end: no other corridor meets it
      if (ends.some(o => o.a !== e.a && Math.hypot(o.p.x - e.p.x, o.p.z - e.p.z) < 1.3)) continue;
      let best = null, bd = 40;
      for (const r of platRings) for (let i = 0; i < r.length; i++) { const A = r[i], B = r[(i + 1) % r.length], ex = B.x - A.x, ez = B.z - A.z, L2 = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((e.p.x - A.x) * ex + (e.p.z - A.z) * ez) / L2)), q = { x: A.x + ex * t, z: A.z + ez * t }, d = Math.hypot(q.x - e.p.x, q.z - e.p.z); if (d < bd) { bd = d; best = q; } }
      if (best) corridor(e.p, best, e.lv, 0, 'walkway');
    }
  }
  // each gate's stub: the corridor between it and its entrance, the unpaid side
  for (const g of entryGates) {
    const e = OSMN.get(g.entrance), pe = xz(e.lat, e.lon); let bd = Infinity;
    for (const a of areas) {
      if (!a.along) continue; const [A, B] = a.along.map(([la, lo]) => xz(la, lo));
      const atA = Math.hypot(A.x - g.m.x, A.z - g.m.z) < 0.05, atB = Math.hypot(B.x - g.m.x, B.z - g.m.z) < 0.05; if (!atA && !atB) continue;
      const o = atA ? B : A, d = Math.hypot(o.x - pe.x, o.z - pe.z); if (d < bd) { bd = d; g.stub = a.id; }
    }
  }
  entryGates.forEach((g, k) => {
    const hw = 2.6, p0 = { x: g.m.x - g.uz * hw, z: g.m.z + g.ux * hw }, p1 = { x: g.m.x + g.uz * hw, z: g.m.z - g.ux * hw };
    barriers.push({ id: `entrance-gates-${k + 1}`, line: [ll(p0), ll(p1)], level: r2(g.level), gates: [[0.9, 1.6], [2.1, 2.8], [3.3, 4.4]], between: ['street', 'station'], note: MEMORY[id]?.entryGates ?? `By rule: a short gateline 3 m in from the entrance (OSM node ${g.entrance}), where the station's footway leaves it; not mapped in OSM.` });
  });

  // a gateline across every way off the concourse floor that doesn't pass the main one: onto platforms 10 to 12's
  // ends, and up the travelator towards 13 and 14 (where exactly is by rule; see its note)
  const gFloor = concPoly && gateLine ? { poly: concPoly, level: 0 } : null;
  if (gFloor) {
    const lineD = (p, b) => { const pts = b.line.map(([la, lo]) => xz(la, lo)); return segD(p, pts[0], pts[pts.length - 1]); };
    let k = 0;
    // every stretch of the paths and footways, as [a, b, height at a, at b, where it leads]
    const segs = [];
    for (const path of pl.paths ?? []) for (let i = 1; i < path.points.length; i++) { const [la0, lo0, d0 = 0] = path.points[i - 1], [la1, lo1, d1 = 0] = path.points[i]; segs.push([xz(la0, lo0), xz(la1, lo1), d0, d1, `the way to platform ${path.to}`]); }
    for (const fw of fways) for (let i = 1; i < fw.nodes.length; i++) { const ia = fw.nodes[i - 1], ib = fw.nodes[i]; if (!height.has(ia) || !height.has(ib)) continue; const na = OSMN.get(ia), nb = OSMN.get(ib); segs.push([xz(na.lat, na.lon), xz(nb.lat, nb.lon), height.get(ia), height.get(ib), 'the way to the platforms']); }
    const concPoly2 = gFloor.poly, lvF = gFloor.level;
    for (const [a, b, d0, d1, to] of segs) {
      const inA = inPoly(a, concPoly2) && Math.abs(d0 - lvF) < 1, inB = inPoly(b, concPoly2) && Math.abs(d1 - lvF) < 1;
      if (inA === inB) continue;
      const [p, q] = inA ? [a, b] : [b, a];
      // where it leaves the floor: the outline's crossing, or 1.5 m on if it climbs away inside the outline
      const L = Math.hypot(q.x - p.x, q.z - p.z) || 1, ux = (q.x - p.x) / L, uz = (q.z - p.z) / L;
      let t = 0; while (t < L && inPoly({ x: p.x + ux * t, z: p.z + uz * t }, concPoly2)) t += 0.1;
      if (t >= L) t = Math.min(1.5, L / 2);
      const m = { x: p.x + ux * Math.max(0, t - 0.4), z: p.z + uz * Math.max(0, t - 0.4) };
      if (barriers.some(bb => lineD(m, bb) < 2.5)) continue;
      const hw = 2.6, p0 = { x: m.x - uz * hw, z: m.z + ux * hw }, p1 = { x: m.x + uz * hw, z: m.z - ux * hw };
      barriers.push({ id: `gates-${++k}`, line: [ll(p0), ll(p1)], level: r2(lvF), gates: [[0.9, 1.6], [2.1, 2.8], [3.3, 4.4]], between: ['concourse', to], note: MEMORY[id]?.gate13 ?? 'Where these gates stand is by rule.' });
    }
  }

  // places from OSM's nodes in the station; an exit is named by the nearest named street (within 60 m)
  const streets = els.filter(e => e.type === 'way' && e.tags?.name && /^(trunk|primary|secondary|tertiary|unclassified|residential|pedestrian|living_street|service)$/.test(e.tags.highway ?? '') && !e.tags.indoor && e.nodes.every(i => OSMN.has(i)));
  const exitTo = n => {
    // the nearest street, a main road counting as that much nearer (a station is named for the road it fronts, not a
    // back lane a little closer)
    const p = xz(n.lat, n.lon); let best = null, bd = 60;
    const pull = { trunk: 25, primary: 25, secondary: 18, tertiary: 12 };
    for (const w of streets) for (let i = 1; i < w.nodes.length; i++) { const a = OSMN.get(w.nodes[i - 1]), b = OSMN.get(w.nodes[i]), d0 = segD(p, xz(a.lat, a.lon), xz(b.lat, b.lon)), d = d0 - (pull[w.tags.highway] ?? 0); if (d0 < 60 && d < bd) { bd = d; best = w.tags.name; } }
    return best;
  };
  const nodes = els.filter(e => e.type === 'node' && e.tags && Math.hypot(xz(e.lat, e.lon).x - c.x, xz(e.lat, e.lon).z - c.z) < radius);
  const levelOf = t => { const l = String(t.level ?? platLv).split(';')[0]; return ((LEVEL_H[l] ?? LEVEL_H[platLv]) - LEVEL_H[platLv]) * scale; };
  const nearestArea = (p, lv) => { let best = null, bd = Infinity; for (const a of areas) { const lvA = Array.isArray(a.level) ? (a.level[0] + a.level[1]) / 2 : a.level; if (Math.abs(lvA - lv) > 3) continue; const d = polyD(p, ring(a.outline)); if (d < bd) { bd = d; best = a; } } return bd < 25 ? best : null; };
  const add = (kind, name, n, extra = {}) => {
    const p = xz(n.lat, n.lon), lv = height.get(n.id) ?? levelOf(n.tags), a = nearestArea(p, lv);
    places.push({ id: `${kind}-${n.id}`, name, kind, area: a?.id ?? null, at: [r7(n.lat), r7(n.lon)], level: r2(lv), osm: `node/${n.id}`, ...extra });
  };
  for (const n of nodes) {
    const t = n.tags;
    if (t.amenity === 'toilets') add('toilets', 'Toilets', n);
    else if (t.shop === 'ticket' || t.amenity === 'ticket_office' || t.railway === 'ticket_office') add('tickets', t.name ?? 'Ticket office', n);
    else if (t.entrance && t.entrance !== 'no' && (height.has(n.id) || (!fways.length && levelOf(t) === 0))) add('exit', `Exit${t.name ? `: ${t.name}` : exitTo(n) ? `: ${exitTo(n)}` : ''}`, n, MEMORY[id]?.exits?.[n.id] ? { name: MEMORY[id].exits[n.id].name, note: MEMORY[id].exits[n.id].note } : {});
    else if (fways.length && (/^(cafe|fast_food|restaurant|pub|bar)$/.test(t.amenity ?? '') || (t.shop && t.shop !== 'ticket')) && t.name) {
      // a station with no concourse: its shops and cafes on the platforms and in the hall
      const p = xz(n.lat, n.lon), lv = levelOf(t), a = nearestArea(p, lv);
      if (a && polyD(p, ring(a.outline)) < 3) add(t.amenity === 'cafe' ? 'cafe' : t.amenity ? 'food' : 'shop', t.name, n);
    }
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
  // what OSM doesn't map: the ticket office, from memory, by the main entrance before its gates
  const mainGate = entryGates.find(g => OSMN.get(g.entrance)?.tags?.entrance === 'main' && g.stub);
  if (mainGate && !places.some(q => q.kind === 'tickets') && MEMORY[id]?.tickets) {
    const e = OSMN.get(mainGate.entrance), p = xz(e.lat, e.lon), q = { x: (p.x + mainGate.m.x) / 2, z: (p.z + mainGate.m.z) / 2 };
    places.push({ id: 'tickets-hall', name: 'Ticket office', kind: 'tickets', area: mainGate.stub, at: ll(q), level: r2(mainGate.level), note: MEMORY[id].tickets });
  }
  out[id] = { areas, barriers, places };
  console.log(`${id}: ${areas.length} areas (${[...new Set(areas.map(a => a.kind))].join(', ')}), ${barriers.length} barriers, ${places.length} places (${[...new Set(places.map(p => p.kind))].join(', ')})`);
}

const data = {
  route: route.id,
  note: `${SRC}, from the route, its connections and OSM's nodes in each station: the areas a passenger can walk (platforms, concourse, the platform ends, the station's footbridges, subways, ramps, stairs and travelators as 4.2 m corridors), the ticket barriers with their gates, and the places to walk to. Heights are metres above platform level (level 2 taken as 5 m up, from memory); a corridor's level is [at its first end, at its last], along gives its line. Anything by rule or from memory says so in its note.`,
  places: out,
};
if (process.argv.includes('--write')) { writeFileSync(join(root, 'data/routes/stockport-piccadilly.walkable.json'), JSON.stringify(data, null, 1) + '\n'); console.log('wrote data/routes/stockport-piccadilly.walkable.json'); }
