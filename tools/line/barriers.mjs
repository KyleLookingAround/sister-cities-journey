// Field and garden boundaries from data, for the world squares (tools/osm-to-world.mjs as it builds them, and
// tools/line/bounds.mjs for squares already built): OpenStreetMap's fences and walls (barrier=fence, wall,
// retaining_wall, city_wall, hedge_bank; dry-stone walls by wall=dry_stone or a stone wall), each with its kind (the B
// lines' letters, BoundKind in src/render/world/bounds.ts) and height, clipped to the square; and where there's no
// LIDAR, the hedges along field edges the global canopy height map shows (tools/line/chm.mjs): a run of 1 to 6 m canopy
// following the edge. The page lays the rest by rule (src/render/world/bounds.ts).

/** A barrier's kind from its tags, or null for none drawn (hedges come back as 'h' and 'e'; guard rails, kerbs, gates
 *  and the like are left out). */
export function barrierKind(t) {
  const b = t.barrier, mat = t.material ?? '', ft = t.fence_type ?? '', wall = t.wall ?? '';
  if (b === 'hedge') return 'h';
  if (b === 'hedge_bank') return 'e';
  if (b === 'retaining_wall') return 'r';
  if (b === 'city_wall') return 's';
  if (b === 'wall') {
    if (wall === 'dry_stone' || /dry_?stone/.test(mat)) return 'd';
    if (wall === 'brick' || mat === 'brick') return 'b';
    if (['stone', 'flint', 'pebblestone', 'gabion', 'castle_wall'].includes(wall) || ['stone', 'sandstone', 'limestone', 'granite', 'flint'].includes(mat)) return 's';
    if (['concrete', 'plaster', 'render'].includes(mat) || wall === 'concrete' || wall === 'jersey_barrier') return 'n';
    return 'w';
  }
  if (b === 'fence') {
    if (/wire|barbed|electric|pole|string/.test(ft)) return 'f';
    if (/chain|mesh|metal$|security|netting|grid|welded/.test(ft) || mat === 'metal' && !/bar|rail/.test(ft)) return 'c';
    if (/railing|bars|metal_bars/.test(ft)) return 'i';
    if (/split_rail|rail|paling|post_and_rail/.test(ft)) return 'l';
    if (/board|panel|wood|privacy|close|palisade|hurdle|slat/.test(ft) || mat === 'wood') return 'p';
    if (/picket|lattice/.test(ft)) return 'j';
    return 'g';
  }
  return null;
}
/** Each kind's height where OSM gives none, m (the page's own table, src/render/world/bounds.ts BOUND_H). */
const KIND_H = { h: 2, e: 2.6, d: 1.2, s: 1.6, b: 1.6, n: 1.8, r: 1.2, w: 1.5, p: 1.8, j: 1.0, l: 1.2, f: 1.2, c: 1.8, i: 1.4, g: 1.4 };
export const barrierHeight = (t, kind) => { const v = parseFloat(t.height); return v >= 0.3 && v <= 6 ? v : KIND_H[kind] ?? 1.4; };

/** The parts of a line (x, z pairs) inside the box [x0, x1) by [z0, z1), as lines. */
export function clipLine(pts, x0, z0, x1, z1) {
  const out = []; let cur = null;
  for (let k = 1; k < pts.length; k++) {
    let [ax, az] = pts[k - 1], [bx, bz] = pts[k], t0 = 0, t1 = 1;
    const dx = bx - ax, dz = bz - az, edges = [[-dx, ax - x0], [dx, x1 - ax], [-dz, az - z0], [dz, z1 - az]];
    let ok = true;
    for (const [p, q] of edges) {
      if (p === 0) { if (q < 0) { ok = false; break; } continue; }
      const r = q / p; if (p < 0) { if (r > t1) { ok = false; break; } if (r > t0) t0 = r; } else { if (r < t0) { ok = false; break; } if (r < t1) t1 = r; }
    }
    if (!ok) { if (cur) { out.push(cur); cur = null; } continue; }
    const a = [ax + dx * t0, az + dz * t0], b = [ax + dx * t1, az + dz * t1];
    if (cur && t0 === 0) cur.push(b); else { if (cur) out.push(cur); cur = [a, b]; }
    if (t1 < 1) { out.push(cur); cur = null; }
  }
  if (cur) out.push(cur);
  return out.filter(l => l.length >= 2 && l.reduce((s, p, i) => i ? s + Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) : 0, 0) >= 1.5);
}

/** A line's points (x, z pairs) with those that bend it less than `tol` m dropped. */
export function simplify(pts, tol) {
  if (pts.length <= 2) return pts;
  const [ax, az] = pts[0], [bx, bz] = pts[pts.length - 1], L = Math.hypot(bx - ax, bz - az) || 1e-9;
  let m = -1, at = -1; for (let k = 1; k < pts.length - 1; k++) { const [x, z] = pts[k], d = Math.abs((bx - ax) * (az - z) - (ax - x) * (bz - az)) / L; if (d > m) { m = d; at = k; } }
  return m > tol ? [...simplify(pts.slice(0, at + 1), tol).slice(0, -1), ...simplify(pts.slice(at), tol)] : [pts[0], pts[pts.length - 1]];
}

// the squares' encoding (tools/osm-to-world.mjs): base-90 digits, a line's points the first every 0.25 m from the
// square's corner less 500 m, then each the step from the last in whole metres ('~' and the point in full beyond 44 m)
const ALPHA = []; for (let k = 35; k <= 125; k++) if (k !== 92) ALPHA.push(String.fromCharCode(k));
const num = (v, digits) => { let n = Math.max(0, Math.min(90 ** digits - 1, Math.round(v))), s = ''; for (let k = 0; k < digits; k++) { s = ALPHA[n % 90] + s; n = Math.floor(n / 90); } return s; };
export function pointsCode(list, si, sj, SQ = 1000) {
  const TX = si * SQ - 500, TZ = sj * SQ - 500; let out = '', px = 0, pz = 0;
  list.forEach(([x, z], k) => {
    let qx = Math.round(x - TX), qz = Math.round(z - TZ);
    if (k && Math.abs(qx - px) <= 44 && Math.abs(qz - pz) <= 44) out += ALPHA[qx - px + 44] + ALPHA[qz - pz + 44];
    else { const fx = Math.round((x - TX) * 4), fz = Math.round((z - TZ) * 4); out += (k ? '~' : '') + num(fx, 2) + num(fz, 2); qx = Math.round(fx / 4); qz = Math.round(fz / 4); }
    px = qx; pz = qz;
  });
  return out;
}
/** A boundary's B line, and a hedge's H line. */
export const boundLine = (b, si, sj) => 'B' + b.kind + num(b.h * 10, 1) + num(Math.min(b.pts.length, 8099), 2) + pointsCode(b.pts.slice(0, 8099), si, sj);
export const hedgeLine = (d, si, sj) => 'H' + num(d.h * 10, 1) + num(Math.min(d.pts.length, 8099), 2) + pointsCode(d.pts.slice(0, 8099), si, sj);

/** A square's barriers from OSM ways (each `{ tags, pts }`, pts in the frame): the fences and walls, and the hedges
 *  apart (OSM's own, to stand with the canopy's where there's no LIDAR). */
export function squareBarriers(ways, si, sj, SQ = 1000) {
  const x0 = si * SQ, z0 = sj * SQ, bounds = [], hedges = [];
  for (const w of ways) {
    const kind = barrierKind(w.tags); if (!kind) continue;
    const h = barrierHeight(w.tags, kind);
    for (const part of clipLine(w.pts, x0, z0, x0 + SQ, z0 + SQ)) {
      const pts = simplify(part, 0.4);
      if (kind === 'h' || kind === 'e') hedges.push({ h: Math.min(3, h), pts }); else bounds.push({ kind, h, pts });
    }
  }
  return { bounds, hedges };
}

/**
 * The hedges along a square's field edges that the canopy height map shows (`grid`: canopyGrid's over the square and
 * MARGIN round it, `blocked` blockedCells' over the same): every field edge (`fields`: rings of x, z pairs, each edge
 * once), sampled every 2 m, growing where the canopy within 1.5 m stands 1 to 6 m; runs of 12 m or more (gaps of up to
 * 4 m bridged), each at its median height, 1.2 to 3 m. Only the stretches within the square.
 */
export function canopyHedges(grid, blocked, fields, si, sj, MARGIN, SQ = 1000) {
  const n = SQ + 2 * MARGIN, X = si * SQ - MARGIN, Z = sj * SQ - MARGIN, STEP = 2;
  const grows = (x, z) => {
    if (x < si * SQ || x >= (si + 1) * SQ || z < sj * SQ || z >= (sj + 1) * SQ) return NaN;
    const a0 = Math.floor(x - X), b0 = Math.floor(z - Z); let m = 0;
    for (let b = Math.max(0, b0 - 1); b <= Math.min(n - 1, b0 + 1); b++) for (let a = Math.max(0, a0 - 1); a <= Math.min(n - 1, a0 + 1); a++) {
      const k = b * n + a; if (blocked?.[k]) continue; const v = grid[k]; if (v >= 1 && v <= 6) m = Math.max(m, v);
    }
    return m;
  };
  const seen = new Set(), q = v => Math.round(v * 2), out = [];
  for (const ring of fields) for (let k = 0; k < ring.length; k++) {
    const [ax, az] = ring[k], [bx, bz] = ring[(k + 1) % ring.length], key = [`${q(ax)},${q(az)}`, `${q(bx)},${q(bz)}`].sort().join('|');
    if (seen.has(key)) continue; seen.add(key);
    const L = Math.hypot(bx - ax, bz - az); if (L < 12) continue;
    const m = Math.max(1, Math.round(L / STEP)); let run = [], gap = 0;
    const flush = () => {
      while (run.length && !(run[run.length - 1][2] > 0)) run.pop();
      const len = run.length > 1 ? Math.hypot(run[run.length - 1][0] - run[0][0], run[run.length - 1][1] - run[0][1]) : 0;
      if (len >= 12) { const hs = run.map(p => p[2]).filter(v => v > 0).sort((a, b) => a - b); out.push({ h: Math.max(1.2, Math.min(3, hs[hs.length >> 1])), pts: [[run[0][0], run[0][1]], [run[run.length - 1][0], run[run.length - 1][1]]] }); }
      run = []; gap = 0;
    };
    for (let i = 0; i <= m; i++) {
      const x = ax + (bx - ax) * i / m, z = az + (bz - az) * i / m, v = grows(x, z);
      if (Number.isNaN(v)) { flush(); continue; }
      if (v > 0) { run.push([x, z, v]); gap = 0; } else if (run.length && (gap += STEP) <= 4) run.push([x, z, 0]); else flush();
    }
    flush();
  }
  return out;
}

/** A gate's or stile's kind from its tags (G lines' letters: g a gate, s a stile, k a kissing gate, w a swing gate), or
 *  null. */
export function accessKind(t) {
  const b = t.barrier;
  return b === 'gate' || b === 'lift_gate' && t.access === 'private' ? 'g' : b === 'stile' ? 's' : b === 'kissing_gate' ? 'k' : b === 'swing_gate' ? 'w' : null;
}
/** Whether a way is a path across country (highway footway, path or bridleway, not a pavement or a crossing). */
export const isPath = t => /^(footway|path|bridleway)$/.test(t.highway ?? '') && !/^(sidewalk|crossing|traffic_island)$/.test(t.footway ?? '') && t.access !== 'private';

/** The nearest point on a set of lines (each a list of x, z pairs) to (x, z) within `r` m: the point, the line's
 *  direction there (radians), or null. */
function snap(lines, x, z, r) {
  let best = null, bd = r;
  for (const pts of lines) for (let k = 1; k < pts.length; k++) {
    const [ax, az] = pts[k - 1], [bx, bz] = pts[k], ex = bx - ax, ez = bz - az, L2 = ex * ex + ez * ez; if (!L2) continue;
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / L2)), px = ax + ex * t, pz = az + ez * t, d = Math.hypot(px - x, pz - z);
    if (d <= bd) { bd = d; best = { x: px, z: pz, yaw: Math.atan2(ez, ex) }; }
  }
  return best;
}
/**
 * A square's gates and stiles: OSM's (`nodes`: { tags, x, z }) where they stand on one of its boundaries or hedges
 * (`lines`: lists of x, z pairs; within 3 m, snapped onto it, with its direction), and where a path across country
 * (`paths`: { tags, pts }) crosses one with nothing mapped within 6 m, an `x` (the page picks a stile, a kissing gate or
 * a gap by the region's pack). Only those in the square.
 */
export function squareAccess(nodes, paths, lines, si, sj, SQ = 1000) {
  const x0 = si * SQ, z0 = sj * SQ, inSq = (x, z) => x >= x0 && x < x0 + SQ && z >= z0 && z < z0 + SQ, gates = [];
  for (const n of nodes) {
    const kind = accessKind(n.tags); if (!kind || !inSq(n.x, n.z)) continue;
    const s = snap(lines, n.x, n.z, 3); if (s) gates.push({ kind, ...s });
  }
  const mapped = gates.slice();
  for (const p of paths) {
    if (!isPath(p.tags)) continue;
    for (let k = 1; k < p.pts.length; k++) {
      const [ax, az] = p.pts[k - 1], [bx, bz] = p.pts[k];
      for (const pts of lines) for (let m = 1; m < pts.length; m++) {
        const [cx, cz] = pts[m - 1], [dx, dz] = pts[m], den = (bx - ax) * (dz - cz) - (bz - az) * (dx - cx); if (Math.abs(den) < 1e-9) continue;
        const t = ((cx - ax) * (dz - cz) - (cz - az) * (dx - cx)) / den, u = ((cx - ax) * (bz - az) - (cz - az) * (bx - ax)) / den;
        if (t < 0 || t > 1 || u < 0 || u > 1) continue;
        const x = ax + (bx - ax) * t, z = az + (bz - az) * t; if (!inSq(x, z)) continue;
        if (gates.some(g => Math.hypot(g.x - x, g.z - z) < 6)) continue;
        gates.push({ kind: 'x', x, z, yaw: Math.atan2(dz - cz, dx - cx) });
      }
    }
  }
  return { gates, mapped: mapped.length, crossings: gates.length - mapped.length };
}
/** A gate's G line: its kind, its boundary's direction in 2° steps (0 to 178: the same either way round), its place. */
export const gateLine = (g, si, sj) => 'G' + g.kind + num((Math.round(((g.yaw % Math.PI) + Math.PI) % Math.PI / Math.PI * 90)) % 90, 1) + pointsCode([[g.x, g.z]], si, sj);
