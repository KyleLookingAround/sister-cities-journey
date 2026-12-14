// Field and garden boundaries from data, for the world squares (tools/osm-to-world.mjs as it builds them, and
// tools/line/bounds.mjs for squares already built): OpenStreetMap's fences and walls (barrier=fence, wall,
// retaining_wall, city_wall, hedge_bank; dry-stone walls by wall=dry_stone or a stone wall), each with its kind (the B
// lines' letters, BoundKind in src/render/world/bounds.ts) and height, clipped to the square; and where there's no
// LIDAR, the hedges along field edges the global canopy height map shows (tools/line/chm.mjs): a run of 1 to 6 m canopy
// following the edge. The page lays the rest by rule (src/render/world/bounds.ts).

// The kinds and heights are the shared rules' (src/world/build/rules.ts), the page's too.
import { register } from 'tsx/esm/api';
register();
const RULES_T = await import('../../src/world/build/rules.ts');
export const barrierKind = RULES_T.barrierKind, barrierHeight = RULES_T.barrierHeight;
// the geometry and the squares' lines are the builder's (src/world/build/geometry.ts, format.ts)
const GEO = await import('../../src/world/build/geometry.ts'), FMT = await import('../../src/world/build/format.ts');
export const { clipLine, simplify } = GEO;
export const { pointsCode, boundLine, hedgeLine, gateLine } = FMT;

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
