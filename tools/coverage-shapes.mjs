// Reads a country's units back from its topology file (src/data/coverage-map/<ISO>.json, written by
// tools/natural-earth.mjs): each unit's rings as [lon, lat] points and its bounding box. Shared by the coverage numbers
// (which unit a station stands in) and the tests; the page decodes the same files itself (src/coverage.ts).
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const hasShapes = iso => existsSync(join(root, `src/data/coverage-map/${iso}.json`));
/** The arcs of a topology as absolute [lon, lat] lists. */
export function arcsOf(t) {
  return t.arcs.map(a => { const o = []; let x = 0, y = 0; for (let i = 0; i < a.length; i += 2) { x += a[i]; y += a[i + 1]; o.push([x * t.unit, y * t.unit]); } return o; });
}
/** A unit's rings from its arc references (a negative one is the arc run the other way). */
export function ringsOf(arcs, refs) {
  return refs.map(ref => { const pts = []; for (const r of ref) { const a = r < 0 ? [...arcs[~r]].reverse() : arcs[r]; for (let i = pts.length ? 1 : 0; i < a.length; i++) pts.push(a[i]); } return pts; });
}
export function loadUnits(iso) {
  if (!hasShapes(iso)) return [];
  const t = JSON.parse(readFileSync(join(root, `src/data/coverage-map/${iso}.json`), 'utf8')), arcs = arcsOf(t);
  return t.units.map(([id, name, refs]) => {
    const rings = ringsOf(arcs, refs), all = rings.flat();
    return { id, name, rings, bbox: [Math.min(...all.map(p => p[0])), Math.min(...all.map(p => p[1])), Math.max(...all.map(p => p[0])), Math.max(...all.map(p => p[1]))] };
  });
}
/** Whether a point is inside a unit (its rings by the even-odd rule, so holes are holes). */
export function inUnit(u, lon, lat) {
  const [x0, y0, x1, y1] = u.bbox; if (lon < x0 || lon > x1 || lat < y0 || lat > y1) return false;
  let c = false;
  for (const r of u.rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
}
/** The unit a point stands in, or else the one nearest it within `km` (a station at a fjord head or on a quay that the
 *  simplified coast leaves in the water), or -1. */
export function unitAt(us, lon, lat, km = 8) {
  const i = us.findIndex(u => inUnit(u, lon, lat)); if (i >= 0) return i;
  const cos = Math.cos(lat * Math.PI / 180), pad = km / 111;
  let best = -1, bd = (km / 111) ** 2;
  us.forEach((u, k) => {
    const [x0, y0, x1, y1] = u.bbox; if (lon < x0 - pad / cos || lon > x1 + pad / cos || lat < y0 - pad || lat > y1 + pad) return;
    for (const r of u.rings) for (const [x, y] of r) { const d = ((x - lon) * cos) ** 2 + (y - lat) ** 2; if (d < bd) { bd = d; best = k; } }
  });
  return best;
}
