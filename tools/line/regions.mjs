// A country's regions at an administrative level from OpenStreetMap's boundaries (© OpenStreetMap contributors, ODbL),
// for the data tools: which region a point is in. One source for the skeleton (tools/build-network.mjs) and the built
// lines (tools/line/core.mjs): a French regional train is the TER of the région holding most of its stops.
//
//    prepareRegions(cc, pbf, dir, level)   cut the country's boundaries at that level into dir/regions-<level>.geojsonseq
//                                          (once, unless the extract is newer), and write the small copy below
//    pullRegions(cc, level)                fetch the small copy, data/raw/regions/<cc>-<level>.json (the boundaries at
//                                          that level only, simplified to 50 m, about 1.4 MB for France), from the
//                                          shared raw store when it isn't here (tools/rawstore.mjs): no extract needed
//    regionAt(dir, level)                  (lat, lon) => the region's name (its `name`), or null; read once, from the
//                                          small copy where there is one, else the cut in dir
//
// Needs osmium-tool, as tools/line/skeleton-osm.mjs does.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { RAW, rawGet, rawPull } from '../rawstore.mjs';

const osmium = (...a) => execFileSync('osmium', a, { stdio: ['ignore', 'ignore', 'inherit'], maxBuffer: 1 << 30 });
const fresh = (f, src) => existsSync(f) && statSync(f).mtimeMs >= statSync(src).mtimeMs;

/** Cut a country's boundaries at an administrative level, as polygons. */
export function prepareRegions(cc, pbf, dir, level, again = false) {
  const out = join(dir, `regions-${level}.geojsonseq`), cut = join(dir, `regions-${level}.pbf`);
  if (!again && fresh(out, pbf)) return out;
  console.log(`${cc}: cutting the level ${level} boundaries from ${pbf}`);
  osmium('tags-filter', pbf, `r/admin_level=${level}`, '-O', '-o', cut);
  osmium('export', cut, '-f', 'geojsonseq', '-a', 'type,id', '-O', '-o', out, '--geometry-types=polygon');
  return out;
}

const TOL = 0.0005;   // degrees (about 50 m): the small copy's simplification, plenty to tell which region a station is in
/** Douglas-Peucker on an open ring of [lon, lat]. */
function simplify(pts) {
  if (pts.length < 4) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1; const st = [[0, pts.length - 1]];
  while (st.length) {
    const [i, j] = st.pop(), [ax, ay] = pts[i], [bx, by] = pts[j], dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1; let b = -1, bi = -1;
    for (let k = i + 1; k < j; k++) { const d = Math.abs((pts[k][0] - ax) * dy - (pts[k][1] - ay) * dx) / L; if (d > b) { b = d; bi = k; } }
    if (b > TOL) { keep[bi] = 1; st.push([i, bi], [bi, j]); }
  }
  return pts.filter((_, k) => keep[k]);
}
/** The boundaries at a level from a cut, as the small copy: { level, regions: [{ name, polys }] } (rings closed). */
function compactOf(file, level) {
  const regions = [];
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (line.length < 3) continue;
    const g = JSON.parse(line.replace(/^\x1e/, '')), p = g.properties;
    // (the cut carries the boundaries' members too, the levels below: only the level asked)
    if (p.boundary !== 'administrative' || !p.name || String(p.admin_level) !== String(level)) continue;
    const polys = (g.geometry.type === 'Polygon' ? [g.geometry.coordinates] : g.geometry.coordinates)
      .map(poly => poly.map(r => { const q = simplify(r.slice(0, -1).map(([x, y]) => [+x.toFixed(5), +y.toFixed(5)])); return [...q, q[0]]; })).filter(poly => poly[0].length >= 4);
    regions.push({ name: p.name, polys });
  }
  return { level: Number(level), regions };
}
const compactRel = (cc, level) => `regions/${cc.toLowerCase()}-${level}.json`;
/** Write the small copy from a cut, and put it in the shared raw store. */
export async function keepRegions(cc, dir, level) {
  const cut = join(dir, `regions-${level}.geojsonseq`); if (!existsSync(cut)) return false;
  return (await rawGet(compactRel(cc, level), () => JSON.stringify(compactOf(cut, level)), { fresh: true })) !== null;
}
/** Fetch the small copy from the shared raw store when it isn't here (true when it's here after). */
export const pullRegions = (cc, level) => rawPull(compactRel(cc, level));

/** Whether [lon, lat] is in a polygon's rings (the outer, less its holes). */
function inRings(x, y, rings) {
  let c = false;
  for (const ring of rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}
const cache = new Map();
/** The region a point is in, by name, from the cut (point in polygon over each boundary's bounding box first). */
export function regionAt(dir, level) {
  const key = `${dir}|${level}`; let fn = cache.get(key);
  if (fn) return fn;
  const f = join(dir, `regions-${level}.geojsonseq`), regions = [], small = join(RAW, compactRel(basename(dir), level));
  if (existsSync(small)) for (const r of JSON.parse(readFileSync(small, 'utf8')).regions) regions.push(boxed(r.name, r.polys));
  else if (existsSync(f)) for (const line of readFileSync(f, 'utf8').split('\n')) {
    if (line.length < 3) continue;
    const g = JSON.parse(line.replace(/^\x1e/, '')), p = g.properties;
    // (the cut carries the boundaries' members too, the levels below: only the level asked)
    if (p.boundary !== 'administrative' || !p.name || String(p.admin_level) !== String(level)) continue;
    const polys = g.geometry.type === 'Polygon' ? [g.geometry.coordinates] : g.geometry.coordinates;
    regions.push(boxed(p.name, polys));
  }
  fn = (lat, lon) => {
    for (const r of regions) { const [x0, y0, x1, y1] = r.box; if (lon < x0 || lon > x1 || lat < y0 || lat > y1) continue; if (r.polys.some(poly => inRings(lon, lat, poly))) return r.name; }
    return null;
  };
  cache.set(key, fn);
  return fn;
}

function boxed(name, polys) {
  let x0 = 180, y0 = 90, x1 = -180, y1 = -90;
  for (const poly of polys) for (const [x, y] of poly[0]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  return { name, polys, box: [x0, y0, x1, y1] };
}

/** The region holding most of a list of points (ties to the first point's), or null. */
export function mostOf(at, points) {
  const n = new Map(); let first = null;
  for (const [lat, lon] of points) { const r = at(lat, lon); if (!r) continue; first ??= r; n.set(r, (n.get(r) ?? 0) + 1); }
  let best = first, bn = first ? n.get(first) : 0;
  for (const [r, k] of n) if (k > bn) { best = r; bn = k; }
  return best;
}
