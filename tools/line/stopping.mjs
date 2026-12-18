// A calling train stands at its platform (docs/DESIGN.md, The network): every pattern's call is checked against the
// station's mapped platforms, where the train stands (its path's track at the station's chainage) to the nearest
// platform's outline, and a path whose calls stand more than LIMIT m from one is a path through the fast lines (Heaton
// Chapel's stoppers, before this). For such a path the tool finds the way along OpenStreetMap's running lines from the
// path's start to its end that runs beside each calling platform in turn (tools/line/core.mjs's shortest, through each
// platform's edges, on the country's side, keeping to the old path elsewhere), and writes it as the path's stopping
// twin (`<path>-stopping`, `stopping` for the main path): its track, speeds and electrification carried over by
// chainage, its stations re-measured, the corridor's features measured along it (featureAt); and moves the patterns that
// call there onto it. By rule, for every rail corridor; nothing about a particular line here.
//
//    node tools/line/stopping.mjs [corridor ...]          reports each calling point that stands off its platform
//    node tools/line/stopping.mjs --write [corridor ...]  and writes the stopping paths (corridor files, network.json)
//
// OSM's data along each path comes from the main API in small boxes, cached in data/raw/osm-route/ (tools/osm-fetch.mjs).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fetchBox, boxesAlong, merge, root } from '../osm-fetch.mjs';
import { indexOsm, railGraph, shortest } from './core.mjs';

/** m from where a calling train stands to its mapped platform's outline, past which it's on the wrong track. */
export const LIMIT = 4;
/** m from a platform's outline a running line's segment must be to count as beside it (the edge is ~1.6 m from the
 *  track's middle). */
const BESIDE = 3.2;
/** Boxes fetched together; m of path past which a line is long, and only a stretch this far either side of each call
 *  off its platform is found again (the first that has a way: a stretch's end can fall where the old track's line
 *  has no running line's node near it, in a tunnel). */
const FETCH_AT_ONCE = 4, LONG = 40000, WINDOWS = [2000, 3000, 4000, 6000, 8000];

const R = join(root, 'src/data/network');
const cache = new Map();
const read = (dir, id) => { const f = join(R, dir, id + '.json'); if (!cache.has(f)) cache.set(f, existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null); return cache.get(f); };
const kLat = 111320;
// chainages (a station's `at`, the track's s) are measured in the region's frame, one east-west scale at its origin's
// latitude (src/sim/geo.ts toXZ, Track): laid out at another latitude, a line far from its region's origin drifts by
// a few per cent
const NETW = JSON.parse(readFileSync(join(R, 'network.json'), 'utf8'));
const latOf = (c, fallback) => NETW.regions?.[c.region]?.origin?.lat ?? fallback;
const frame = lat0 => { const kLon = kLat * Math.cos(lat0 * Math.PI / 180); return { xy: (la, lo) => ({ x: lo * kLon, z: -la * kLat }), ll: p => [+(-p.z / kLat).toFixed(6), +(p.x / kLon).toFixed(6)] }; };
const segD = (p, a, b) => { const ex = b.x - a.x, ez = b.z - a.z, L2 = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.z - a.z) * ez) / L2)); return Math.hypot(a.x + ex * t - p.x, a.z + ez * t - p.z); };
const inPoly = (p, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a.z > p.z) !== (b.z > p.z) && p.x < (b.x - a.x) * (p.z - a.z) / (b.z - a.z) + a.x) c = !c; } return c; };
const polyD = (p, poly) => { if (inPoly(p, poly)) return 0; let d = Infinity; for (let i = 0; i < poly.length; i++) d = Math.min(d, segD(p, poly[i], poly[(i + 1) % poly.length])); return d; };
/** Whether a point is beside the middle of a platform's length (its outline's longest side's direction, the end tenths
 *  left out): at a platform's end the lines past it, converging on it, come near its corners. */
const alongMiddle = poly => {
  let best = 0, ux = 1, uz = 0;
  for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length], l = Math.hypot(b.x - a.x, b.z - a.z); if (l > best) { best = l; ux = (b.x - a.x) / l; uz = (b.z - a.z) / l; } }
  const us = poly.map(p => p.x * ux + p.z * uz), u0 = Math.min(...us), u1 = Math.max(...us), cut = (u1 - u0) * 0.1;
  return p => { const u = p.x * ux + p.z * uz; return u > u0 + cut && u < u1 - cut; };
};
/** A polyline's running chainage, and the point at a chainage, and a point's chainage on it (its nearest). */
const runOf = pts => { const s = [0]; for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z)); return s; };
const pointAt = (pts, run, at) => { for (let i = 1; i < pts.length; i++) if (run[i] >= at) { const t = (at - run[i - 1]) / ((run[i] - run[i - 1]) || 1); return { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t, z: pts[i - 1].z + (pts[i].z - pts[i - 1].z) * t }; } return pts[pts.length - 1]; };
const chainOf = (pts, run, p) => { let best = Infinity, at = 0; for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], ex = b.x - a.x, ez = b.z - a.z, L2 = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.z - a.z) * ez) / L2)), d = Math.hypot(a.x + ex * t - p.x, a.z + ez * t - p.z); if (d < best) { best = d; at = run[i - 1] + t * (run[i] - run[i - 1]); } } return at; };

/** Each pattern's calls on each corridor path it runs: corridor|path -> Map(place -> platform asked). */
export function callsByPath(net) {
  const out = new Map();
  for (const pat of net.patterns) for (const sg of [{ corridor: pat.corridor, path: pat.path }, ...(pat.then ?? []).map(t => ({ corridor: t.corridor, path: t.path }))]) {
    const key = `${sg.corridor}|${sg.path ?? ''}`, m = out.get(key) ?? new Map(); out.set(key, m);
    for (const c of pat.calls) if (!m.has(c.place)) m.set(c.place, c.platform ?? '');
  }
  return out;
}

/** The calling points of a corridor's path and how far each stands from its nearest mapped platform. */
export function checkPath(c, pid, calls) {
  const P = c.paths[pid]; if (!P) return [];
  const out = [];
  for (const st of P.stations ?? []) {
    if (!calls.has(st.place) || typeof st.at !== 'number') continue;
    const pl = read('places', st.place), plats = (pl?.platforms ?? []).filter(q => q.outline?.length > 2); if (!plats.length) continue;
    const { xy } = frame(latOf(c, pl.lat)), tr = P.track.map(([la, lo]) => xy(la, lo)), run = runOf(tr), stop = pointAt(tr, run, st.at);
    let d = Infinity, nearest = null;
    for (const q of plats) { const e = polyD(stop, q.outline.map(([la, lo]) => xy(la, lo))); if (e < d) { d = e; nearest = q; } }
    out.push({ place: st.place, at: st.at, asked: calls.get(st.place), d, nearest: nearest.id, platforms: plats });
  }
  return out;
}

const want = process.argv.slice(2).filter(a => !a.startsWith('--')), write = process.argv.includes('--write');
if (process.argv[1]?.endsWith('stopping.mjs')) {
  const net = JSON.parse(readFileSync(join(R, 'network.json'), 'utf8')), calls = callsByPath(net);
  let far = 0, all = 0, made = 0;
  for (const [key, m] of calls) {
    const [cid, pid0] = key.split('|'); if (want.length && !want.includes(cid)) continue;
    const c = read('corridors', cid); if (!c || c.mode || c.tier === 0) continue;
    // a stopping twin a rebuild lost (it writes the corridor afresh, its twins left out): its calls are measured on the
    // path it was made from, and the twin made again from that, or its trains moved back onto that path where it now
    // stands at every platform (a through train's twin on another line's corridor is lost the same way)
    const want0 = pid0 || c.ref || 'main', lost = !c.paths[want0] && /(^|-)stopping$/.test(want0);
    const pid = lost ? (want0 === 'stopping' ? c.ref || 'main' : want0.replace(/-stopping$/, '')) : want0;
    const res = checkPath(c, pid, m); all += res.length;
    const bad = res.filter(r => r.d > LIMIT); far += bad.length;
    for (const r of bad) console.log(`FAR ${r.d.toFixed(1).padStart(6)} m  ${cid} [${pid}] ${r.place} (platform ${r.asked || '?'}, nearest mapped ${r.nearest})`);
    if (lost && !bad.length) {
      console.log(`  ${cid} [${want0}]: no longer a path; its trains stand at every platform on [${pid}]${write ? ', so they run on it' : ''}`);
      if (!write) continue;
      for (const pat of net.patterns) {
        if (pat.corridor === cid && pat.path === want0) pat.path = pid;
        for (const t of pat.then ?? []) if (t.corridor === cid && t.path === want0) t.path = pid;
      }
      delete net.corridors[cid]?.paths?.[want0]; made++; continue;
    }
    if (!bad.length || !write) continue;
    const sid = pid === (c.ref || 'main') ? 'stopping' : `${pid}-stopping`;
    let made1 = await stoppingPath(c, pid, sid, res), cut = null;
    // (no way on past the platform to the line's far end: where every train calling there on this path ends its run on
    // the line there, the stopping path ends at its platform; where every one starts there, it starts at it)
    if (!made1) {
      const places = new Set(bad.map(r => r.place)), segs = net.patterns.flatMap(pat => [{ corridor: pat.corridor, path: pat.path, calls: pat.calls }]).filter(x => x.corridor === cid && [pid, want0].includes(x.path ?? c.ref ?? 'main') && x.calls.some(k => places.has(k.place)));   // (on this path, or its twin a rebuild lost)
      const ends = segs.every(x => places.has(x.calls.at(-1).place) && [...places].every(p => !x.calls.slice(0, -1).some(k => k.place === p)));
      const starts = segs.every(x => places.has(x.calls[0].place) && [...places].every(p => !x.calls.slice(1).some(k => k.place === p)));
      cut = segs.length && places.size === 1 ? (ends ? 'end' : starts ? 'start' : null) : null;
      if (cut) made1 = await stoppingPath(c, pid, sid, res, cut);
    }
    if (!made1) { console.log(`  ${cid} [${pid}]: no way beside every calling platform in OSM's running lines; left as it is`); continue; }
    if (cut) console.log(`  ${cid} [${sid}]: ${cut === 'end' ? 'ends' : 'starts'} at ${bad[0].place}'s platform, its trains' run on the line ${cut === 'end' ? 'ending' : 'starting'} there`);
    // the patterns that call at one of the stations it now stands at move onto it
    const fixed = new Set(bad.map(r => r.place));
    for (const pat of net.patterns) {
      if (pat.corridor === cid && (pat.path ?? c.ref ?? 'main') === pid && pat.calls.some(x => fixed.has(x.place))) pat.path = sid;
      for (const t of pat.then ?? []) if (t.corridor === cid && (t.path ?? 'main') === pid && pat.calls.some(x => fixed.has(x.place))) t.path = sid;
    }
    net.corridors[cid].paths[sid] = { stations: c.paths[sid].stations.map(s => s.place) };
    writeFileSync(join(R, 'corridors', cid + '.json'), JSON.stringify(c) + '\n');
    made++; console.log(`  wrote ${cid} [${sid}]`);
  }
  if (made) writeFileSync(join(R, 'network.json'), JSON.stringify(net, null, 1) + '\n');
  console.log(`${far} of ${all} calling points stand more than ${LIMIT} m from a mapped platform${write ? `; ${made} stopping paths written` : ''}`);
}

/** The path's stopping twin: OSM's running lines from its start to its end, beside each calling platform in turn. */
async function stoppingPath(c, pid, sid, res, cut = null) {
  const P = c.paths[pid], lat0 = latOf(c, P.track[0][0]), { xy, ll } = frame(lat0);
  const old = P.track.map(([la, lo]) => xy(la, lo)), oldRun = runOf(old), oldL = oldRun[oldRun.length - 1];
  const running = c.drive === 'right' ? 'right' : 'left';
  let pts, mapS;
  if (oldL <= LONG) {
    // the whole path at once, from its start to its end
    pts = await routeBeside(P.track, res, 60, oldL - 60, xy, running, lat0, cut); if (!pts) return false;
    const scale = runOf(pts).at(-1) / oldL; mapS = s => s * scale;
  } else {
    // a long line: only a stretch round each call off its platform is found again, the old path kept between (the whole
    // line's graph at once is too big to hold)
    const calls = [...res].filter(r => r.d > LIMIT).sort((a, b) => a.at - b.at);
    let done = null;
    for (const W of WINDOWS) {
      const wins = [];
      for (const r of calls) { const w = [Math.max(0, r.at - W), Math.min(oldL, r.at + W)], last = wins.at(-1); if (last && w[0] <= last[1]) last[1] = w[1]; else wins.push(w); }
      const ways = [];
      for (const [w0, w1] of wins) {
        const i0 = oldRun.findIndex(s => s >= w0), i1 = oldRun.findIndex(s => s >= w1), j1 = i1 < 0 ? old.length - 1 : i1, s0 = oldRun[i0], len = oldRun[j1] - s0;
        const inWin = res.filter(r => r.at >= s0 && r.at <= s0 + len).map(r => ({ ...r, at: r.at - s0 }));
        const way = await routeBeside(P.track.slice(i0, j1 + 1), inWin, i0 === 0 ? 60 : 0, len - (j1 === old.length - 1 ? 60 : 0), xy, running, lat0);
        if (!way) break; ways.push([i0, j1, way]);
      }
      if (ways.length === wins.length) { done = ways; break; }
      if (process.env.DEBUG) console.log(`  no way within ${W} m`);
    }
    if (!done) return false;
    pts = []; const marks = []; let from = 0;
    for (const [i0, j1, way] of done) {
      pts.push(...old.slice(from, i0)); marks.push([oldRun[i0], runOf([...pts, way[0]]).at(-1)]);
      pts.push(...way); marks.push([oldRun[j1], runOf(pts).at(-1)]); from = j1 + 1;
    }
    pts.push(...old.slice(from));
    // (a chainage between the stretches keeps its offset from the last stretch's end; within one, it's scaled)
    mapS = s => { let a = [0, 0]; for (const m of marks) { if (m[0] > s) { const t = (s - a[0]) / ((m[0] - a[0]) || 1); return a[1] + t * (m[1] - a[1]); } a = m; } return a[1] + (s - a[0]); };
  }
  const run = runOf(pts);
  const carry = list => list?.map(([s, v]) => [Math.round(mapS(s)), v]);
  const ends = cut ? [...res].filter(r => r.d > LIMIT).map(r => r.at) : [], first = Math.min(...ends), last = Math.max(...ends);
  const stations = P.stations.filter(st => cut !== 'end' || st.at <= last).filter(st => cut !== 'start' || st.at >= first).map(st => {
    const at = Math.round(chainOf(pts, run, pointAt(old, oldRun, st.at))), r = res.find(x => x.place === st.place);
    const fixed = r && r.d > LIMIT ? { platform: String(r.platforms.reduce((b, q) => { const d = polyD(pointAt(pts, run, at), q.outline.map(([la, lo]) => xy(la, lo))); return d < b.d ? { d, id: q.id } : b; }, { d: Infinity, id: r.nearest }).id) } : {};
    return { ...st, at, ...fixed };
  });
  // the corridor's features along it: each one's ends on the reference path, found on this one
  const ref = c.paths[c.ref || 'main'], refPts = ref.track.map(([la, lo]) => xy(la, lo)), refRun = runOf(refPts), featureAt = {};
  for (const f of c.features ?? []) { if (typeof f.from !== 'number') continue; const a = Math.round(chainOf(pts, run, pointAt(refPts, refRun, f.from))), b = Math.round(chainOf(pts, run, pointAt(refPts, refRun, f.to ?? f.from))); featureAt[f.id] = [Math.min(a, b), Math.max(a, b)]; }
  c.paths[sid] = { track: pts.map(ll), speeds: carry(P.speeds), ...(P.electrified ? { electrified: carry(P.electrified) } : {}), stations, featureAt,
    notes: { ...(P.notes ?? {}), stopping: `The stopping path (tools/line/stopping.mjs): OpenStreetMap's running lines beside each calling platform (OpenStreetMap contributors, ODbL); speeds and electrification carried over from ${pid} by chainage.` } };
  return true;
}

/** OSM's running lines along `track` (a path or a stretch of one, lat, lon) from its start to its end, beside each
 *  calling platform in `res` whose chainage is between lo and hi (a station at the stretch's own end is where it starts
 *  or ends: no way past it to look for), on the country's side, keeping to the old track's ways elsewhere; its points
 *  in the frame, or null where there's none. */
async function routeBeside(track, res, lo, hi, xy, running, lat0, cut = null) {
  // (a few boxes at a time: a long line has thousands, and all at once they time out)
  const boxes = boxesAlong(track, 360, 260), got = [];
  for (let i = 0; i < boxes.length; i += FETCH_AT_ONCE) got.push(...await Promise.all(boxes.slice(i, i + FETCH_AT_ONCE).map(b => fetchBox(b, 'osm-route'))));
  const O = indexOsm(merge(got), { lat: lat0, lon: 0 }, (la, lo) => xy(la, lo)), graph = railGraph(O);
  const old = track.map(([la, lo]) => xy(la, lo));
  // the old track's ways, kept to elsewhere
  const members = new Set();
  for (const w of O.ways.values()) { const ps = w.nodes.map(O.P).filter(Boolean); if (ps.length > 1 && ps.filter(p => { let d = Infinity; for (let i = 1; i < old.length; i++) d = Math.min(d, segD(p, old[i - 1], old[i])); return d < 1.5; }).length >= ps.length * 0.6) members.add(w.id); }
  const near = (p, r) => { const m = new Map(); for (const id of graph.adj.keys()) { const q = O.P(id), d = Math.hypot(q.x - p.x, q.z - p.z); if (d < r) m.set(id, d); } return m; };
  // the ends: the nodes within 6 m, else both ends of the nearest running line's segment within 10 m (a resampled
  // track's end can fall between OSM's nodes, far apart on a long straight viaduct)
  const ends = p => {
    const m = near(p, 6); if (m.size) return m;
    let best = null, bd = 10;
    for (const [a, es] of graph.adj) for (const e of es) { const d = segD(p, O.P(a), O.P(e.to)); if (d < bd) { bd = d; best = [a, e.to]; } }
    return new Map(best ? best.map(id => [id, Math.hypot(O.P(id).x - p.x, O.P(id).z - p.z)]) : []);
  };
  const start = ends(old[0]), goalM = ends(old[old.length - 1]); if (!start.size || !goalM.size) { if (process.env.DEBUG) console.log('  no ends', start.size, goalM.size); return null; }
  // each calling platform in turn: the running lines' segments beside it
  const vias = [];
  for (const r of [...res].sort((a, b) => a.at - b.at).filter(r => r.at > lo && r.at < hi)) {
    // (a call that already stands at a platform keeps to that one; one that doesn't goes to the one asked for, else the nearest)
    const q = (r.d <= LIMIT ? null : r.platforms.find(x => r.asked && String(x.id).split(';').some(n => String(r.asked).split(';').includes(n)))) ?? r.platforms.find(x => x.id === r.nearest);
    const poly = q.outline.map(([la, lo]) => xy(la, lo)), set = new Set(), mid = alongMiddle(poly);
    for (const [a, es] of graph.adj) for (const e of es) { const pa = O.P(a), pb = O.P(e.to), m = { x: (pa.x + pb.x) / 2, z: (pa.z + pb.z) / 2 }; if (!e.w.tags.service && mid(m) && polyD(m, poly) > 0.2 && polyD(m, poly) < BESIDE) set.add(`${a}>${e.to}`); }
    if (!set.size) { if (process.env.DEBUG) console.log('  nothing beside', r.place, q.id); return null; }
    vias.push(set);
  }
  // (cut: the path ends at the last calling platform, or starts at the first, for trains whose run on the line ends or
  // starts there: no way on beside it to the line's far end)
  const edgeNodes = (set, i) => new Map([...set].map(k => [Number(k.split('>')[i]), 0]));
  const s0 = cut === 'start' ? edgeNodes(vias.shift(), 0) : start, g0 = cut === 'end' ? { edges: vias.pop() } : goalM;
  const way = shortest(O, graph, s0, g0, running, members, 0.5, vias); if (!way) { if (process.env.DEBUG) console.log('  no way', vias.map(v => v.size)); return null; }
  // (along the rest of the platform: on through the edges beside it, the way it runs)
  const along = (nodes, set, back) => {
    const seen = new Set(nodes);
    for (;;) {
      const at = back ? nodes[0] : nodes.at(-1), next = (graph.adj.get(at) ?? []).find(e => !seen.has(e.to) && (back ? set.has(`${e.to}>${at}`) : set.has(`${at}>${e.to}`)));
      if (!next) return nodes; seen.add(next.to); back ? nodes.unshift(next.to) : nodes.push(next.to);
    }
  };
  if (cut === 'end') along(way.nodes, g0.edges, false);
  if (cut === 'start') { const set = new Set([...s0.keys()].flatMap(a => (graph.adj.get(a) ?? []).map(e => `${e.to}>${a}`))); along(way.nodes, set, true); }
  return way.nodes.map(O.P);
}
