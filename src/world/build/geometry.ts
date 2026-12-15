// Plane geometry for the world builder (src/world/build/), in a square's metres: x, z pairs. Pure: the tools that build
// the hosted squares (tools/osm-to-world.mjs and its passes in tools/line/, through tsx) and the page share it.

export type P2 = [number, number];

/** A ring's signed area (m², positive when it runs anticlockwise in x, z). */
export function ringArea(pts: readonly P2[]): number {
  let s = 0;
  for (let k = 0; k < pts.length; k++) { const [ax, az] = pts[k]!, [bx, bz] = pts[(k + 1) % pts.length]!; s += ax * bz - bx * az; }
  return s / 2;
}

/** The convex hull of points (Andrew's monotone chain). */
export function hull(pts: readonly P2[]): P2[] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]), cr = (o: P2, a: P2, b: P2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: P2[] = [], up: P2[] = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2]!, lo[lo.length - 1]!, q) <= 0) lo.pop(); lo.push(q); }
  for (const q of p.reverse()) { while (up.length >= 2 && cr(up[up.length - 2]!, up[up.length - 1]!, q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

export interface Rect { area: number; x: number; z: number; w: number; d: number; yaw: number }
/** The smallest rectangle round the points, its long side w along yaw (0 to PI), d across; along `fixedYaw` if given. */
export function minRect(pts: readonly P2[], fixedYaw?: number): Rect {
  const h = hull(pts); let best: Rect | null = null;
  const yaws = fixedYaw !== undefined ? [fixedYaw] : h.map((a, k) => { const b = h[(k + 1) % h.length]!; return Math.atan2(b[1] - a[1], b[0] - a[0]); });
  for (const t of yaws) {
    const ux = Math.cos(t), uz = Math.sin(t); let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const [x, z] of h) { const a = x * ux + z * uz, b = -x * uz + z * ux; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); }
    const ar = (a1 - a0) * (b1 - b0);
    if (!best || ar < best.area) { const am = (a0 + a1) / 2, bm = (b0 + b1) / 2; best = { area: ar, x: am * ux - bm * uz, z: am * uz + bm * ux, w: a1 - a0, d: b1 - b0, yaw: t }; }
  }
  if (!best) return { area: 0, x: pts[0]?.[0] ?? 0, z: pts[0]?.[1] ?? 0, w: 0, d: 0, yaw: 0 };
  if (best.d > best.w) { const w = best.w; best.w = best.d; best.d = w; best.yaw += Math.PI / 2; }
  best.yaw = ((best.yaw % Math.PI) + Math.PI) % Math.PI;
  return best;
}

/** Whether a point is inside a ring (even-odd). */
export function inRing(x: number, z: number, pts: readonly P2[]): boolean {
  let k = false;
  for (let a = 0, b = pts.length - 1; a < pts.length; b = a++) { const [ax, az] = pts[a]!, [bx, bz] = pts[b]!; if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) k = !k; }
  return k;
}

/** A line's points with those that bend it less than `tol` m dropped (Douglas-Peucker). */
export function simplify(pts: readonly P2[], tol: number): P2[] {
  if (pts.length <= 2) return [...pts];
  const [ax, az] = pts[0]!, [bx, bz] = pts[pts.length - 1]!, L = Math.hypot(bx - ax, bz - az) || 1e-9;
  let m = -1, at = -1;
  for (let k = 1; k < pts.length - 1; k++) { const [x, z] = pts[k]!, d = Math.abs((bx - ax) * (az - z) - (ax - x) * (bz - az)) / L; if (d > m) { m = d; at = k; } }
  return m > tol ? [...simplify(pts.slice(0, at + 1), tol).slice(0, -1), ...simplify(pts.slice(at), tol)] : [pts[0]!, pts[pts.length - 1]!];
}

/** A closed ring simplified to `tol` m: split at the point furthest from the first, each half as a line (a ring's two
 *  ends are the same point, so the line rule alone would keep only them). */
export function simplifyRing(pts: readonly P2[], tol: number): P2[] {
  if (pts.length <= 4) return [...pts];
  let far = 0;
  for (let k = 1; k < pts.length; k++) if (Math.hypot(pts[k]![0] - pts[0]![0], pts[k]![1] - pts[0]![1]) > Math.hypot(pts[far]![0] - pts[0]![0], pts[far]![1] - pts[0]![1])) far = k;
  const ring = [...pts, pts[0]!];
  return [...simplify(ring.slice(0, far + 1), tol).slice(0, -1), ...simplify(ring.slice(far), tol).slice(0, -1)];
}

/** A ring clipped to the box [x0, x1] by [z0, z1] (Sutherland-Hodgman); [] when less than a triangle is left. */
export function clipRing(ring: readonly P2[], x0: number, z0: number, x1: number, z1: number): P2[] {
  let pts: P2[] = [...ring];
  for (const [axis, v, keep] of [[0, x0, 1], [0, x1, -1], [1, z0, 1], [1, z1, -1]] as const) {
    const out: P2[] = [];
    for (let k = 0; k < pts.length; k++) {
      const a = pts[k]!, b = pts[(k + 1) % pts.length]!, ina = (a[axis] - v) * keep >= 0, inb = (b[axis] - v) * keep >= 0;
      if (ina) out.push(a);
      if (ina !== inb) { const t = (v - a[axis]) / (b[axis] - a[axis]); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
    }
    pts = out; if (pts.length < 3) return [];
  }
  return pts;
}

/** The parts of a line inside the box [x0, x1) by [z0, z1) (Liang-Barsky), as lines, each at least 1.5 m long. */
export function clipLine(pts: readonly P2[], x0: number, z0: number, x1: number, z1: number): P2[][] {
  const out: P2[][] = []; let cur: P2[] | null = null;
  for (let k = 1; k < pts.length; k++) {
    const [ax, az] = pts[k - 1]!, [bx, bz] = pts[k]!; let t0 = 0, t1 = 1, ok = true;
    const dx = bx - ax, dz = bz - az;
    for (const [p, q] of [[-dx, ax - x0], [dx, x1 - ax], [-dz, az - z0], [dz, z1 - az]] as const) {
      if (p === 0) { if (q < 0) { ok = false; break; } continue; }
      const r = q / p; if (p < 0) { if (r > t1) { ok = false; break; } if (r > t0) t0 = r; } else { if (r < t0) { ok = false; break; } if (r < t1) t1 = r; }
    }
    if (!ok) { if (cur) { out.push(cur); cur = null; } continue; }
    const a: P2 = [ax + dx * t0, az + dz * t0], b: P2 = [ax + dx * t1, az + dz * t1];
    if (cur && t0 === 0) cur.push(b); else { if (cur) out.push(cur); cur = [a, b]; }
    if (t1 < 1) { out.push(cur); cur = null; }
  }
  if (cur) out.push(cur);
  return out.filter(l => l.length >= 2 && l.reduce((s, p, i) => i ? s + Math.hypot(p[0] - l[i - 1]![0], p[1] - l[i - 1]![1]) : 0, 0) >= 1.5);
}

/** Lines (a boundary's, a hedge's: x and z pairs) with what lies within `clear` m of a track left out, by `track` (m from
 *  the nearest track at a point): each step read every metre, a line split where it crosses, the pieces under 2 m dropped. */
export function clearOfTrack<T extends { pts: Float32Array }>(lines: readonly T[], track: (x: number, z: number) => number, clear: number): T[] {
  const out: T[] = [];
  for (const l of lines) {
    // (nowhere near, as it is: every point of a step is within half its length of an end, so a step whose nearer end is
    // further than `clear` and half its length can't come within it)
    const p = l.pts, d = (k: number) => track(p[k]!, p[k + 1]!); let away = p.length < 4 ? d(0) > clear : true;
    for (let k = 2; k + 1 < p.length && away; k += 2) if (Math.min(d(k - 2), d(k)) - Math.hypot(p[k]! - p[k - 2]!, p[k + 1]! - p[k - 1]!) / 2 <= clear) away = false;
    if (away) { out.push(l); continue; }
    let run: number[] = [];
    const flush = () => { let len = 0; for (let k = 2; k < run.length; k += 2) len += Math.hypot(run[k]! - run[k - 2]!, run[k + 1]! - run[k - 1]!); if (run.length >= 4 && len >= 2) out.push({ ...l, pts: Float32Array.from(run) }); run = []; };
    for (let k = 0; k + 1 < p.length; k += 2) {
      const bx = p[k]!, bz = p[k + 1]!;
      if (k === 0) { if (track(bx, bz) > clear) run.push(bx, bz); continue; }
      const ax = p[k - 2]!, az = p[k - 1]!, n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az)));
      for (let q = 1; q <= n; q++) {
        const x = ax + (bx - ax) * q / n, z = az + (bz - az) * q / n, ok = track(x, z) > clear;
        if (ok) { if (!run.length) run.push(x, z); else if (q === n) run.push(x, z); }
        else if (run.length) { run.push(ax + (bx - ax) * (q - 1) / n, az + (bz - az) * (q - 1) / n); flush(); }
      }
    }
    flush();
  }
  return out;
}
