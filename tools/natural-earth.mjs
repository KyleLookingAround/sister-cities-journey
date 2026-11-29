// Turns Natural Earth's 50 m country outlines (public domain, https://www.naturalearthdata.com) into the small file
// the Coverage page draws its map from (src/data/coverage-map.json): Europe's countries as simplified rings, to 0.01
// degree. Run once, or when the box or the tolerance changes; the result is committed, so the build never needs the
// download.
//   node tools/natural-earth.mjs <ne_50m_admin_0_countries.geojson>
// Get the input from https://github.com/nvkelso/natural-earth-vector (geojson/ne_50m_admin_0_countries.geojson).
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = process.argv[2];
if (!src) { console.log('usage: node tools/natural-earth.mjs <ne_50m_admin_0_countries.geojson>'); process.exit(1); }
// the box the map can show (lon west, lat south, lon east, lat north) and how far a simplified line may stray, degrees
const BOX = [-25, 33, 45, 72], TOL = 0.09, MIN_AREA = 0.06;
// outside Europe's rail map, or too large to be worth carrying
const SKIP = new Set(['RU', 'GL', 'IR', 'IQ', 'SY', 'JO', 'IL', 'LB', 'LY', 'DZ', 'TN', 'MA', 'AM', 'AZ', 'GE', 'CY', 'N. Cyprus', 'FO', 'AX', 'IM']);

// Douglas-Peucker on a ring of [lon, lat]
function simplify(pts, tol) {
  if (pts.length < 4) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(); let far = -1, at = -1;
    const [ax, ay] = pts[a], [bx, by] = pts[b], dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = pts[i];
      const t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
      const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
      if (d > far) { far = d; at = i; }
    }
    if (far > tol) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
const area = r => Math.abs(r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
const inBox = r => r.some(([x, y]) => x >= BOX[0] && x <= BOX[2] && y >= BOX[1] && y <= BOX[3]);

const gj = JSON.parse(readFileSync(src, 'utf8'));
const countries = [];
for (const f of gj.features) {
  const p = f.properties, g = f.geometry;
  if (SKIP.has(p.ISO_A2) || SKIP.has(p.ISO_A2_EH) || SKIP.has(p.NAME)) continue;
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  const rings = [];
  for (const poly of polys) {
    const outer = poly[0]; if (!inBox(outer)) continue;
    const s = simplify(outer.map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]), TOL);
    if (s.length < 4 || area(s) < MIN_AREA) continue;
    // integers in hundredths of a degree, flat: lon, lat, lon, lat...
    rings.push(s.flatMap(([x, y]) => [Math.round(x * 100), Math.round(y * 100)]));
  }
  // France's overseas parts and the like fall outside the box and drop out above; a country with no ring left is skipped
  const iso = p.ISO_A2 && p.ISO_A2 !== '-99' ? p.ISO_A2 : (p.ISO_A2_EH && p.ISO_A2_EH !== '-99' ? p.ISO_A2_EH : p.NAME);
  if (rings.length) countries.push({ iso, name: p.NAME, rings });
}
countries.sort((a, b) => a.iso.localeCompare(b.iso));
const out = { source: 'Natural Earth 1:50m Admin 0 Countries, public domain (naturalearthdata.com), simplified by tools/natural-earth.mjs', unit: 0.01, box: BOX, countries };
writeFileSync(join(root, 'src/data/coverage-map.json'), JSON.stringify(out) + '\n');
console.log(`${countries.length} countries, ${(JSON.stringify(out).length / 1024).toFixed(0)} KB`);
