// The way ahead along the line, for streaming (docs/DESIGN.md, Loading): each rail leg's track sampled every STEP m in
// the route's frame; from a point and a heading, the samples on the nearest leg in the direction of travel, up to a
// distance. The world asks for what lies there (terrain chunks, the heights round skeleton lines) before the train gets
// there, the distance set by the time it will take at the current speed and rate, not by a fixed reach.
import type { RouteDef } from '../../sim/types.ts';
import { toXZ } from '../../sim/geo.ts';

const STEP = 500;   // m between samples

export class TrackAhead {
  private legs: { xs: Float64Array; zs: Float64Array }[] = [];
  /** The points ahead found by the last call to along(): x, z pairs, `count` of them. */
  readonly pts = new Float64Array(2 * 1024); count = 0;
  constructor(route: RouteDef, legs = route.legs) {
    for (const l of legs) {
      if (l.kind !== 'rail' || l.track.length < 2) continue;
      const xs: number[] = [], zs: number[] = []; let since = STEP, px = 0, pz = 0;
      l.track.forEach(([la, lo], k) => {
        const p = toXZ(la, lo, route.origin);
        if (k) since += Math.hypot(p.x - px, p.z - pz);
        if (since >= STEP || k === l.track.length - 1) { xs.push(p.x); zs.push(p.z); since = 0; }
        px = p.x; pz = p.z;
      });
      this.legs.push({ xs: Float64Array.from(xs), zs: Float64Array.from(zs) });
    }
  }
  /** The samples within `dist` m ahead of (x, z) heading (dx, dz), along the nearest leg (within 2 km; none if none):
   *  into pts. Returns how many. */
  along(x: number, z: number, dx: number, dz: number, dist: number): number {
    let best = 4e6, bl = -1, bk = 0;
    this.legs.forEach((l, li) => { for (let k = 0; k < l.xs.length; k++) { const d = (l.xs[k]! - x) ** 2 + (l.zs[k]! - z) ** 2; if (d < best) { best = d; bl = li; bk = k; } } });
    this.count = 0; if (bl < 0) return 0;
    const l = this.legs[bl]!, n = l.xs.length;
    // which way along: the samples' direction against the heading
    const a = Math.max(0, bk - 1), b = Math.min(n - 1, bk + 1), dir = (l.xs[b]! - l.xs[a]!) * dx + (l.zs[b]! - l.zs[a]!) * dz >= 0 ? 1 : -1;
    const max = Math.min(this.pts.length / 2, Math.ceil(dist / STEP) + 1);
    for (let k = bk; k >= 0 && k < n && this.count < max; k += dir) { this.pts[this.count * 2] = l.xs[k]!; this.pts[this.count * 2 + 1] = l.zs[k]!; this.count++; }
    return this.count;
  }
}
