// A country's regions at an administrative level from OpenStreetMap's boundaries (© OpenStreetMap contributors, ODbL),
// for the data tools: which region a point is in. One source for the skeleton (tools/build-network.mjs) and the built
// lines (tools/line/core.mjs): a French regional train is the TER of the région holding most of its stops.
//
//    prepareRegions(cc, pbf, dir, level)   cut the country's boundaries at that level into dir/regions-<level>.geojsonseq
//                                          (once, unless the extract is newer)
//    regionAt(dir, level)                  (lat, lon) => the region's name (its `name`), or null; the cut read once
//
// Needs osmium-tool, as tools/line/skeleton-osm.mjs does.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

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
  const f = join(dir, `regions-${level}.geojsonseq`), regions = [];
  if (existsSync(f)) for (const line of readFileSync(f, 'utf8').split('\n')) {
    if (line.length < 3) continue;
    const g = JSON.parse(line.replace(/^\x1e/, '')), p = g.properties;
    // (the cut carries the boundaries' members too, the levels below: only the level asked)
    if (p.boundary !== 'administrative' || !p.name || String(p.admin_level) !== String(level)) continue;
    const polys = g.geometry.type === 'Polygon' ? [g.geometry.coordinates] : g.geometry.coordinates;
    let x0 = 180, y0 = 90, x1 = -180, y1 = -90;
    for (const poly of polys) for (const [x, y] of poly[0]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    regions.push({ name: p.name, polys, box: [x0, y0, x1, y1] });
  }
  fn = (lat, lon) => {
    for (const r of regions) { const [x0, y0, x1, y1] = r.box; if (lon < x0 || lon > x1 || lat < y0 || lat > y1) continue; if (r.polys.some(poly => inRings(lon, lat, poly))) return r.name; }
    return null;
  };
  cache.set(key, fn);
  return fn;
}

/** The region holding most of a list of points (ties to the first point's), or null. */
export function mostOf(at, points) {
  const n = new Map(); let first = null;
  for (const [lat, lon] of points) { const r = at(lat, lon); if (!r) continue; first ??= r; n.set(r, (n.get(r) ?? 0) + 1); }
  let best = first, bn = first ? n.get(first) : 0;
  for (const [r, k] of n) if (k > bn) { best = r; bn = k; }
  return best;
}
