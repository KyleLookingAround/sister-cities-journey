// A built square's trees and boundaries for a line's detail pack (the world-on-device stream's tools/line/detail-pack.mjs,
// docs/decisions/ADR-2026-12-06-world-on-device.md): what the hosted square has that the open map tiles don't, so the
// device can draw it once the square is retired. Plain JSON numbers (the pack is served gzipped).
//   w: its walls, fences and hedges, and its gates: [kind, height dm, x0, z0, x1, z1, ...] with the points in half metres
//      from the square's corner (kind a B letter, tools/line/barriers.mjs barrierKind; h a hedge), and for a gate
//      ['G' + its letter, yaw in degrees, x, z]
//   t: its trees within `band` m of the line (the LIDAR's or the canopy height map's crowns, where the passenger can tell
//      them from rule-made ones; canopyRule lays the woods beyond from the map's areas), flat: x, z, height, spread, all
//      in dm, x and z from the square's corner, sorted by x then z
// src/render/canopy-pack.ts reads it back (unpackTreesAndWalls).
const SQ = 1000;

/** The pack's fields for one decoded square (src/render/world/tiles.ts decodeWorld): `dist(x, z)` the distance in m to
 *  the line's nearest track, `band` how near the line its trees are kept. */
export function packTreesAndWalls(sq, { dist, band = 300 }) {
  const [si, sj] = String(sq.head.square).split('_').map(Number), X = si * SQ, Z = sj * SQ;
  const hm = (v, o) => Math.round((v - o) * 2);
  const line = (kind, h, pts) => { const out = [kind, Math.round(h * 10)]; for (let k = 0; k < pts.length; k += 2) out.push(hm(pts[k], X), hm(pts[k + 1], Z)); return out; };
  const w = [
    ...(sq.bounds ?? []).map(b => line(b.kind, b.h, b.pts)),
    ...sq.hedges.map(h => line('h', h.h, h.pts)),
    ...(sq.gates ?? []).map(g => ['G' + g.kind, Math.round(g.yaw * 180 / Math.PI), hm(g.x, X), hm(g.z, Z)]),
  ];
  const rows = [];
  for (let q = 0; q < sq.trees.length; q += 4) {
    const x = sq.trees[q], z = sq.trees[q + 1];
    if (dist(x, z) <= band) rows.push([Math.round((x - X) * 10), Math.round((z - Z) * 10), Math.round(sq.trees[q + 2] * 10), Math.round(sq.trees[q + 3] * 10)]);
  }
  rows.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return { w, t: rows.flat() };
}
