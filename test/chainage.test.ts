// A skeleton line's chainages are measured along the line it carries (tools/build-network.mjs, chainageOn): a
// structure's ends along the decoded body are where OpenStreetMap's own outline of it begins and ends, within 10 m,
// however far along a long line it is. (World-on-device found them drifting about 0.017 per cent, measured along the
// finer track before it was simplified: the Spean Viaduct 156 m past the River Spean, 907 km from Euston.) Each end is
// the outline's (OSM's man_made=bridge, whose name the skeleton gives the feature) vertex furthest along the line that
// way, projected onto it, so the train's track may run on either side of a double line.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { decodeLine, metres } from '../src/sim/skeleton.ts';

type LL = [number, number];
const BRIDGES: [string, string, LL, LL][] = [
  // [corridor, feature, its outline's first end, its last]: data/raw/skeleton/<cc>/bridges.geojsonseq, 17 December 2026
  ['london-euston-fort-william', 'Bushey Arches Railway Viaduct', [51.646553, -0.384634], [51.647899, -0.38395]],
  ['london-euston-fort-william', 'Wolverton Viaduct', [52.071678, -0.81134], [52.07314, -0.812641]],
  ['london-euston-fort-william', 'Ribble Viaduct', [53.74881, -2.705787], [53.750769, -2.706587]],
  ['london-euston-fort-william', 'Lamington Viaduct', [55.553605, -3.635622], [55.554528, -3.634672]],
  ['london-euston-fort-william', 'Slateford Viaduct', [55.922996, -3.251051], [55.924197, -3.24878]],
  ['london-euston-fort-william', 'Rannoch Viaduct', [56.689058, -4.576579], [56.690895, -4.576626]],
  ['london-euston-inverness', 'Culloden Viaduct', [57.475059, -4.061732], [57.479802, -4.063585]],
  ['munchen-hauptbahnhof-roma-termini', 'Traunsteiner Viadukt', [47.874145, 12.643785], [47.87456, 12.645078]],
  ['munchen-hauptbahnhof-roma-termini', 'Angertalbrücke', [47.14913, 13.102375], [47.147908, 13.103064]],
  ['munchen-hauptbahnhof-roma-termini', 'Pfaffenberg-Zwenberg-Brücke', [46.918002, 13.252299], [46.914976, 13.254906]],
];

type Body = { line: string; features?: [string, string, number, number][] };
const dir = new URL('../src/data/network/skeleton/regions/', import.meta.url), bodies = new Map<string, Body>();
for (const f of readdirSync(dir)) for (const [id, b] of Object.entries((JSON.parse(readFileSync(new URL(f, dir), 'utf8')) as { corridors: Record<string, Body> }).corridors)) if (BRIDGES.some(x => x[0] === id)) bodies.set(id, b);

/** A point's chainage along a decoded line, and how far off it it is. */
function project(pts: LL[], q: LL): { at: number; off: number } {
  let s = 0, best = Infinity, at = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!, b = pts[i]!, L = metres(a, b);
    const ax = metres(a, [a[0], q[1]]) * Math.sign(q[1] - a[1]), ay = metres(a, [q[0], a[1]]) * Math.sign(q[0] - a[0]);
    const bx = metres(a, [a[0], b[1]]) * Math.sign(b[1] - a[1]), by = metres(a, [b[0], a[1]]) * Math.sign(b[0] - a[0]);
    const u = L ? Math.max(0, Math.min(1, (ax * bx + ay * by) / (L * L))) : 0, d = Math.hypot(ax - bx * u, ay - by * u);
    if (d < best) { best = d; at = s + u * L; }
    s += L;
  }
  return { at, off: best };
}

test('a long skeleton line\'s structures sit where the map has them, within 10 m along it', () => {
  const off: string[] = [];
  for (const [id, name, p, q] of BRIDGES) {
    const body = bodies.get(id); assert.ok(body?.line, id);
    const f = body.features?.find(x => x[1] === name); assert.ok(f, `${id} has ${name}`);
    const pts = decodeLine(body.line) as LL[], a = project(pts, p), b = project(pts, q);
    assert.ok(a.off < 60 && b.off < 60, `${name}: the outline is beside the line (${Math.round(a.off)}, ${Math.round(b.off)} m)`);
    const d0 = Math.round(f[2] - a.at), d1 = Math.round(f[3] - b.at);
    if (Math.abs(d0) > 10 || Math.abs(d1) > 10) off.push(`${name} on ${id} at ${Math.round(a.at / 1000)} km: its ends ${d0} and ${d1} m along`);
  }
  assert.deepEqual(off, []);
});
