// Turns Natural Earth's boundaries (public domain, https://www.naturalearthdata.com) into the compact files the Coverage
// map draws from, by rule and with no dependency:
//   src/data/coverage-map.json       the backdrop: Europe's countries (admin-0, 1:50m) as simplified rings
//   src/data/coverage-map/<ISO>.json  one file a country (admin-1, 1:10m: England's districts, Scotland's and Wales's
//                                    council areas, France's départements, Germany's Länder, Switzerland's cantons...),
//                                    lazy-loaded by the page only for the countries it has data for
// Each country file is a topology, as TopoJSON is: every border between two units (or between a unit and the sea or its
// neighbour) is one arc shared by both, simplified once, so neighbouring units still meet exactly and the page can
// draw a region's border where the regions differ and nothing where they don't. Coordinates are integers in hundredths of
// a degree, an arc as [lon, lat, dlon, dlat, ...].
//   node tools/natural-earth.mjs <ne_50m_admin_0_countries.geojson> <ne_10m_admin_1_states_provinces.geojson>
// Get the inputs from https://github.com/nvkelso/natural-earth-vector (geojson/). The result is committed, so the build
// never needs the download.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [a0, a1] = process.argv.slice(2);
if (!a0 || !a1) { console.log('usage: node tools/natural-earth.mjs <ne_50m_admin_0_countries.geojson> <ne_10m_admin_1_states_provinces.geojson>'); process.exit(1); }
// the box the map can show (lon west, lat south, lon east, lat north), how far a simplified line may stray in degrees
// (the backdrop, the units), and the smallest ring kept (square degrees)
const BOX = [-25, 33, 45, 72], TOL0 = 0.09, TOL1 = 0.012, MIN0 = 0.06, MIN1 = 0.0003;
// outside Europe's rail map, or too large to be worth carrying
const SKIP = new Set(['RU', 'GL', 'IR', 'IQ', 'SY', 'JO', 'IL', 'LB', 'LY', 'DZ', 'TN', 'MA', 'AM', 'AZ', 'GE', 'CY', 'N. Cyprus', 'FO', 'AX', 'IM']);

// Douglas-Peucker on a list of [lon, lat], the ends kept
function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(); let far = -1, at = -1;
    const [ax, ay] = pts[a], [bx, by] = pts[b], dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = pts[i], t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
      const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
      if (d > far) { far = d; at = i; }
    }
    if (far > tol) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
const area = r => Math.abs(r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
const inBox = r => r.some(([x, y]) => x >= BOX[0] && x <= BOX[2] && y >= BOX[1] && y <= BOX[3]);
const polys = g => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates);
const flat = pts => { const o = []; let px = 0, py = 0; pts.forEach(([x, y], i) => { const ix = Math.round(x * 100), iy = Math.round(y * 100); o.push(i ? ix - px : ix, i ? iy - py : iy); px = ix; py = iy; }); return o; };

// ---- the backdrop: every country in the box, as plain rings
{
  const gj = JSON.parse(readFileSync(a0, 'utf8')), countries = [];
  for (const f of gj.features) {
    const p = f.properties; if (SKIP.has(p.ISO_A2) || SKIP.has(p.ISO_A2_EH) || SKIP.has(p.NAME)) continue;
    const rings = [];
    for (const poly of polys(f.geometry)) {
      const outer = poly[0]; if (!inBox(outer)) continue;
      const s = simplify(outer.map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]), TOL0);
      if (s.length >= 4 && area(s) >= MIN0) rings.push(s.flatMap(([x, y]) => [Math.round(x * 100), Math.round(y * 100)]));
    }
    const iso = p.ISO_A2 && p.ISO_A2 !== '-99' ? p.ISO_A2 : (p.ISO_A2_EH && p.ISO_A2_EH !== '-99' ? p.ISO_A2_EH : p.NAME);
    if (rings.length) countries.push({ iso, name: p.NAME, rings });
  }
  countries.sort((a, b) => a.iso.localeCompare(b.iso));
  const out = { source: 'Natural Earth 1:50m Admin 0 Countries, public domain (naturalearthdata.com), simplified by tools/natural-earth.mjs', unit: 0.01, box: BOX, countries };
  writeFileSync(join(root, 'src/data/coverage-map.json'), JSON.stringify(out) + '\n');
  console.log(`backdrop: ${countries.length} countries, ${(JSON.stringify(out).length / 1024).toFixed(0)} KB`);
}

// ---- the units, a topology a country
{
  const gj = JSON.parse(readFileSync(a1, 'utf8')), by = new Map();
  for (const f of gj.features) {
    const iso = f.properties.iso_a2; if (!/^[A-Z]{2}$/.test(iso || '') || SKIP.has(iso)) continue;
    (by.get(iso) ?? by.set(iso, []).get(iso)).push(f);
  }
  const dir = join(root, 'src/data/coverage-map'); rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  let total = 0; const index = [];
  for (const [iso, feats] of [...by.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    // units with their rings at 0.001 degree, inside the box
    const Q = 1000, units = [];
    feats.sort((a, b) => String(a.properties.adm1_code).localeCompare(String(b.properties.adm1_code)));
    for (const f of feats) {
      const rings = [];
      for (const poly of polys(f.geometry)) {
        if (!inBox(poly[0])) continue;
        for (const r of poly) {
          const pts = r.slice(0, -1).map(([x, y]) => [Math.round(x * Q), Math.round(y * Q)]).filter((p, i, a) => i === 0 || p[0] !== a[i - 1][0] || p[1] !== a[i - 1][1]);
          if (pts.length >= 3 && area(pts) / (Q * Q) >= MIN1) rings.push(pts);
        }
      }
      if (rings.length) units.push({ id: String(f.properties.adm1_code), name: f.properties.name, rings });
    }
    if (!units.length) continue;
    // which units use each segment
    const k = p => p[0] * 4194304 + p[1], seg = (a, b) => { const x = k(a), y = k(b); return x < y ? `${x}|${y}` : `${y}|${x}`; };
    const users = new Map();
    units.forEach((u, ui) => u.rings.forEach(r => r.forEach((p, i) => { const s = seg(p, r[(i + 1) % r.length]); let set = users.get(s); if (!set) users.set(s, set = new Set()); set.add(ui); })));
    const sigOf = (r, i) => [...users.get(seg(r[i], r[(i + 1) % r.length]))].sort((a, b) => a - b).join(',');
    // cut each ring into arcs where the set of units sharing its segments changes, and share an arc between its units
    const arcs = [], sides = [], arcAt = new Map();
    const addArc = (pts, sig, ring) => {   // pts of one arc; returns its reference (index, or ~index if run the other way)
      const fwd = pts.map(k), rev = [...fwd].reverse();
      let f = fwd, closed = fwd[0] === fwd[fwd.length - 1];
      if (closed) {   // a closed arc starts anywhere: begin at the smallest vertex, going the way that reads smaller
        const body = fwd.slice(0, -1), m = body.indexOf(Math.min(...body)), rot = [...body.slice(m), ...body.slice(0, m)];
        const rr = [rot[0], ...rot.slice(1).reverse()];
        f = (rot[1] ?? 0) <= (rr[1] ?? 0) ? rot : rr; f = [...f, f[0]];
      }
      const key = closed ? f.join('|') : (fwd.join('|') <= rev.join('|') ? fwd.join('|') : rev.join('|'));
      let at = arcAt.get(key);
      if (at === undefined) {
        at = arcs.length; arcAt.set(key, at); arcs.push(closed ? pts : pts); sides.push(sig.split(',').map(Number));
        return { idx: at, flip: false, pts };
      }
      const stored = arcs[at], same = k(stored[0]) === k(pts[0]) && (stored.length < 2 || k(stored[1]) === k(pts[1]));
      return { idx: at, flip: !same, pts };
    };
    for (const u of units) {
      u.arcRefs = [];
      for (const r of u.rings) {
        const n = r.length, sigs = r.map((_, i) => sigOf(r, i));
        let s0 = sigs.findIndex((s, i) => s !== sigs[(i + n - 1) % n]); const whole = s0 < 0; if (whole) s0 = 0;
        const refs = [];
        if (whole) { const ref = addArc([...r.slice(s0), ...r.slice(0, s0), r[s0]], sigs[0], r); refs.push(ref.flip ? ~ref.idx : ref.idx); }
        else {
          let i = s0, run = [r[s0]];
          for (let c = 0; c < n; c++) {
            const j = (s0 + c) % n; run.push(r[(j + 1) % n]);
            if (sigs[(j + 1) % n] !== sigs[j] || c === n - 1) { const ref = addArc(run, sigs[j], r); refs.push(ref.flip ? ~ref.idx : ref.idx); run = [r[(j + 1) % n]]; }
          }
          void i;
        }
        u.arcRefs.push(refs);
      }
    }
    // simplify each arc once (its ends kept), and write
    const outArcs = arcs.map(pts => {
      const s = simplify(pts.map(([x, y]) => [x / Q, y / Q]), TOL1), o = [];
      let px = 0, py = 0, first = true;
      for (const [x, y] of s) { const ix = Math.round(x * 100), iy = Math.round(y * 100); if (!first && ix === px && iy === py) continue; o.push(first ? ix : ix - px, first ? iy : iy - py); px = ix; py = iy; first = false; }
      return o;
    });
    // the sides of an arc: the units on each side (one for a coast or a country's edge), by index in the file
    const out = { iso, unit: 0.01, units: units.map(u => [u.id, u.name, u.arcRefs]), arcs: outArcs, sides };
    const text = JSON.stringify(out); total += text.length; index.push(iso);
    writeFileSync(join(dir, `${iso}.json`), text + '\n');
  }
  writeFileSync(join(dir, 'index.json'), JSON.stringify({ source: 'Natural Earth 1:10m Admin 1 States, Provinces, public domain (naturalearthdata.com), by tools/natural-earth.mjs', countries: index }) + '\n');
  console.log(`units: ${index.length} countries, ${(total / 1024).toFixed(0)} KB in all`);
}
