// The sea, by rule, from OpenStreetMap's coastline (natural=coastline): the map never draws the sea as an area, only
// the line where it meets the land, its ways joined end to end with the land on their left. So for each world square
// the coastline's chains are cut to the square's box (and 20 m round it), and each piece that crosses the box joined to
// the next along the box's edge, keeping the sea on the right, into the sea's areas; a chain wholly inside the box is an
// island (the land inside it) or, wound the other way, a lagoon; a box no coastline crosses is all sea or all land by
// which side of the nearest coastline its middle is on (no coastline near: land). The areas are written into the square
// as cover (`u` the sea, painted the water's colour; `l` an island, the land cut back out of the sea under it), with
// the map's beaches, sand and shingle (`n`) and its sea walls, breakwaters, groynes and cliffs as K lines.
// Pure: tools/line/junctions.mjs fetches the map and calls it; test/coast.test.ts checks the rule.

/** Coastline ways ({ pts, a, b }: points in metres, the first and last node's ids or keys) joined end to end into chains. */
export function chains(ways) {
  const byStart = new Map(); for (const w of ways) if (w.pts.length >= 2) byStart.set(w.a, [...(byStart.get(w.a) ?? []), w]);
  const used = new Set(), out = [];
  for (const w of ways) {
    if (used.has(w) || w.pts.length < 2) continue;
    // walk back to the chain's start (a way no other ends at), then forward
    let first = w; const back = new Set([w]);
    for (;;) { const prev = ways.find(v => !used.has(v) && !back.has(v) && v.b === first.a); if (!prev) break; back.add(prev); first = prev; }
    const pts = [...first.pts]; used.add(first); let end = first.b, closed = false;
    for (;;) {
      if (end === first.a) { closed = true; break; }
      const next = (byStart.get(end) ?? []).find(v => !used.has(v)); if (!next) break;
      used.add(next); pts.push(...next.pts.slice(1)); end = next.b;
    }
    out.push({ pts, closed });
  }
  return out;
}

const area2 = r => { let s = 0; for (let k = 0; k < r.length; k++) { const [ax, az] = r[k], [bx, bz] = r[(k + 1) % r.length]; s += ax * bz - bx * az; } return s / 2; };

/**
 * The sea's areas in the box x0..x1, z0..z1 from the coastline's chains (x east, z south; the land on each chain's left).
 * Returns { sea: rings, land: rings } (land: islands wholly in the box, to cut back out of the sea under them).
 */
export function seaAreas(list, x0, z0, x1, z1) {
  const W = x1 - x0, H = z1 - z0, P = 2 * (W + H), eps = 1e-6;
  const inside = ([x, z]) => x > x0 && x < x1 && z > z0 && z < z1;
  // a point on the box's edge as its distance round it, clockwise as the map is drawn (north up: z grows downwards),
  // from the north-west corner: along the north edge east, down the east edge, along the south edge west, up the west
  const perim = ([x, z]) => {
    if (Math.abs(z - z0) < eps) return x - x0;
    if (Math.abs(x - x1) < eps) return W + (z - z0);
    if (Math.abs(z - z1) < eps) return W + H + (x1 - x);
    return 2 * W + H + (z1 - z);
  };
  const CORNERS = [[W, [x1, z0]], [W + H, [x1, z1]], [2 * W + H, [x0, z1]], [P, [x0, z0]]];
  const pieces = [], sea = [], land = [];
  for (const c of list) {
    const pts = c.pts;
    if (c.closed && pts.every(inside)) {
      const r = pts.slice(0, -1); if (r.length < 3) continue;
      // the land on the left: with z downwards, a ring with its inside on its left has a negative signed area (x z)
      (area2(r) < 0 ? land : sea).push(r);
      continue;
    }
    // cut into the runs inside the box, each from where it comes in to where it goes out
    let cur = null;
    for (let k = 1; k < pts.length; k++) {
      const [ax, az] = pts[k - 1], [bx, bz] = pts[k], dx = bx - ax, dz = bz - az;
      let t0 = 0, t1 = 1, ok = true;
      for (const [p, q] of [[-dx, ax - x0], [dx, x1 - ax], [-dz, az - z0], [dz, z1 - az]]) {
        if (p === 0) { if (q < 0) { ok = false; break; } continue; }
        const r = q / p; if (p < 0) { if (r > t1) { ok = false; break; } if (r > t0) t0 = r; } else { if (r < t0) { ok = false; break; } if (r < t1) t1 = r; }
      }
      if (!ok || t1 - t0 < 1e-12) { if (cur) { pieces.push(cur); cur = null; } continue; }
      const a = [ax + dx * t0, az + dz * t0], b = [ax + dx * t1, az + dz * t1];
      if (cur && t0 === 0) cur.push(b); else { if (cur) pieces.push(cur); cur = [a, b]; }
      if (t1 < 1) { pieces.push(cur); cur = null; }
    }
    if (cur) pieces.push(cur);
  }
  // only the pieces that come in and go out across the edge (a chain that stops inside the box is the map unfinished)
  const onEdge = p => !inside(p);
  const runs = pieces.filter(p => p.length >= 2 && onEdge(p[0]) && onEdge(p[p.length - 1])).map(p => ({ pts: p, tin: perim(p[0]), tout: perim(p[p.length - 1]), used: false }));
  for (const start of runs) {
    if (start.used) continue;
    const ring = []; let r = start, guard = 0;
    for (;;) {
      r.used = true; ring.push(...r.pts);
      // along the edge clockwise (the sea on the right) to the next run that comes in
      let best = null, gap = Infinity;
      for (const q of runs) { if (q.used && q !== start) continue; let d = q.tin - r.tout; if (d < 0) d += P; if (d < gap) { gap = d; best = q; } }
      if (!best) break;
      // the box's corners passed on the way, in the order they're reached
      const passed = []; for (const [t, c] of CORNERS) { let d = t - r.tout; if (d <= 0) d += P; if (d < gap) passed.push([d, c]); }
      passed.sort((a, b) => a[0] - b[0]); for (const [, c] of passed) ring.push(c);
      if (best === start || ++guard > 1000) break;
      r = best;
    }
    if (ring.length >= 3) sea.push(ring);
  }
  return { sea, land, runs: runs.length };
}

/** Which side of the nearest coastline a point is on: true in the sea (on the chains' right), false on land, null if no
 *  coastline is within `reach` m. */
export function inSea(list, x, z, reach = 6000) {
  let best = reach, side = null;
  for (const c of list) for (let k = 1; k < c.pts.length; k++) {
    const [ax, az] = c.pts[k - 1], [bx, bz] = c.pts[k], ex = bx - ax, ez = bz - az, L2 = ex * ex + ez * ez || 1e-12;
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / L2)), px = ax + ex * t, pz = az + ez * t, d = Math.hypot(x - px, z - pz);
    if (d < best - 1e-9) {
      best = d;
      // the land on the left: with z downwards, left of (ex, ez) is (ez, -ex)
      const cross = ex * (z - az) - ez * (x - ax);
      side = cross > 0;
    }
  }
  return side;
}

/** A ring clipped to a box (Sutherland-Hodgman), as tools/osm-to-world.mjs's. */
export function clipRing(ring, x0, z0, x1, z1) {
  let pts = ring;
  for (const [axis, v, keep] of [[0, x0, 1], [0, x1, -1], [1, z0, 1], [1, z1, -1]]) {
    const out = [];
    for (let k = 0; k < pts.length; k++) {
      const a = pts[k], b = pts[(k + 1) % pts.length], ina = (a[axis] - v) * keep >= 0, inb = (b[axis] - v) * keep >= 0;
      if (ina) out.push(a);
      if (ina !== inb) { const t = (v - a[axis]) / (b[axis] - a[axis]); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
    }
    pts = out; if (pts.length < 3) return [];
  }
  return pts;
}

/** What a coastal way is, from its tags: 'coast' the coastline, 'n' a beach, sand or shingle (an area), a K line's kind
 *  (w a sea wall or dyke, b a breakwater or groyne, c a cliff) with its width where the map gives none; null otherwise. */
export function coastKind(t) {
  if (t.natural === 'coastline') return { kind: 'coast' };
  if (['beach', 'sand', 'shingle'].includes(t.natural)) return { kind: 'n', area: true };
  if (/^(sea_?wall|dyke)$/.test(t.man_made ?? '') || /sea/.test(t.wall ?? '')) return { kind: 'w', w: 4 };
  if (/^(breakwater|groyne)$/.test(t.man_made ?? '')) return { kind: 'b', w: 3 };
  if (t.natural === 'cliff') return { kind: 'c', w: 5 };
  return null;
}
/** The Overpass query for a box's coast (bb: south, west, north, east). */
export const coastQuery = bb => `[out:json][timeout:180];(way["natural"~"^(coastline|beach|sand|shingle|cliff)$"](${bb});relation["natural"~"^(beach|sand|shingle)$"](${bb});way["man_made"~"^(sea_wall|seawall|dyke|breakwater|groyne)$"](${bb});way["wall"~"sea"](${bb}););out tags geom;`;

/** The Overpass query for a box's piers (man_made=pier: lines and outlines, multipolygons). */
export const pierQuery = bb => `[out:json][timeout:180];(way["man_made"="pier"](${bb});relation["man_made"="pier"](${bb}););out tags geom;`;
/** A square's piers from the map's pier ways ({ tags, pts, closed }): each whole (the page needs all of it for the deck's
 *  level), in every square it touches (a building on it is lifted onto the deck wherever its square is): `p` a centre
 *  line with its width (OSM's, else 6 m), `q` an outline. */
export function squarePiers(ways, x0, z0, x1, z1) {
  const out = [];
  for (const w of ways) {
    if (!w.pts.some(([x, z]) => x >= x0 - 20 && x <= x1 + 20 && z >= z0 - 20 && z <= z1 + 20)) continue;
    const t = w.tags ?? {}, v = parseFloat(t.width ?? ''), area = w.closed || t.area === 'yes';
    out.push(area ? { kind: 'q', w: 0, pts: w.pts } : { kind: 'p', w: v > 1 && v < 60 ? v : 6, pts: w.pts });
  }
  return out;
}

// ---- the sea on a terrain base's far tiles and blocks (beyond the world squares) ----

/** The sea and islands in a box from the coastline's chains, a box no coast crosses all sea or all land by its middle's
 *  side of the nearest (within `reach`); as each world square's (tools/line/junctions.mjs, squareCoast). */
export function boxSea(coast, x0, z0, x1, z1, reach = 6000) {
  let { sea, land } = seaAreas(coast, x0, z0, x1, z1);
  const box = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
  if (!sea.length && !land.length) { if (inSea(coast, (x0 + x1) / 2, (z0 + z1) / 2, reach)) sea = [box]; }
  else if (!sea.length && land.length) sea = [box];
  return { sea, land };
}
const inside = (r, x, z) => { let c = false; for (let a = 0, b = r.length - 1; a < r.length; b = a++) { const [ax, az] = r[a], [bx, bz] = r[b]; if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) c = !c; } return c; };

/** Which of a grid's n × n samples (from x0, z0, `cell` m apart) are at sea: 1, else 0. */
export function seaMask(coast, x0, z0, cell, n, reach = 6000) {
  const pad = cell, { sea, land } = boxSea(coast, x0 - pad, z0 - pad, x0 + cell * (n - 1) + pad, z0 + cell * (n - 1) + pad, reach);
  const m = new Uint8Array(n * n); if (!sea.length) return m;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = x0 + i * cell, z = z0 + j * cell; if (sea.some(r => inside(r, x, z)) && !land.some(r => inside(r, x, z))) m[j * n + i] = 1; }
  return m;
}

/** A mask as runs, alternately land and sea from land, in base 36 joined by dots ("" when none is sea); and back. */
export function maskRuns(m) {
  if (!m.some(v => v)) return '';
  const out = []; let cur = 0, run = 0;
  for (const v of m) { if (v === cur) run++; else { out.push(run.toString(36)); cur = v; run = 1; } }
  out.push(run.toString(36)); return out.join('.');
}
export function runsMask(s, len) {
  const m = new Uint8Array(len); let k = 0, v = 0;
  for (const r of s.split('.')) { const n = parseInt(r, 36); if (v) m.fill(1, k, Math.min(len, k + n)); k += n; v ^= 1; }
  return m;
}
/** Only the chains with a point within `reach` of a box (the rest can't touch it or be its nearest coast). */
export function chainsNear(list, x0, z0, x1, z1, reach) {
  return list.filter(c => c.pts.some(([x, z]) => x > x0 - reach && x < x1 + reach && z > z0 - reach && z < z1 + reach));
}
