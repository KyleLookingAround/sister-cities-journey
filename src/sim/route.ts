// A leg's track as a polyline in game metres, measured in chainage from the leg's first point: where a chainage is and
// which way the line runs there, the nearest chainage to a point, which side of the train a point is on, and the line
// speed; and the several trains a leg offers (runOf). Pure: the sim, the tests and the view all read the same track.
import { toXZ } from './geo.ts';
import type { LatLon, RailLegDef } from './types.ts';

export interface TrackPoint { x: number; z: number; /** unit direction of travel */ dx: number; dz: number }

export class Track {
  readonly xs: Float64Array; readonly zs: Float64Array; readonly ss: Float64Array;
  readonly length: number;
  constructor(points: [number, number][], origin: LatLon) {
    const n = points.length; if (n < 2) throw new Error('a track needs two points');
    this.xs = new Float64Array(n); this.zs = new Float64Array(n); this.ss = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const [lat, lon] = points[i]!; const p = toXZ(lat, lon, origin);
      this.xs[i] = p.x; this.zs[i] = p.z;
      if (i) this.ss[i] = this.ss[i - 1]! + Math.hypot(p.x - this.xs[i - 1]!, p.z - this.zs[i - 1]!);
    }
    this.length = this.ss[n - 1]!;
  }
  /** The segment index i with ss[i] <= s < ss[i+1] (clamped). */
  private seg(s: number): number {
    let lo = 0, hi = this.ss.length - 2;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (this.ss[mid]! <= s) lo = mid; else hi = mid - 1; }
    return lo;
  }
  /** Where chainage s is, and the direction of travel there; out is reused to save allocating. */
  at(s: number, out: TrackPoint = { x: 0, z: 0, dx: 0, dz: 0 }): TrackPoint {
    const i = this.seg(Math.max(0, Math.min(this.length, s)));
    const x0 = this.xs[i]!, z0 = this.zs[i]!, x1 = this.xs[i + 1]!, z1 = this.zs[i + 1]!;
    const L = this.ss[i + 1]! - this.ss[i]! || 1, t = Math.max(0, Math.min(1, (s - this.ss[i]!) / L));
    out.x = x0 + (x1 - x0) * t; out.z = z0 + (z1 - z0) * t;
    out.dx = (x1 - x0) / L; out.dz = (z1 - z0) / L;
    return out;
  }
  /** The segments by grid cell (CELL m a side), built the first time nearest is asked on a long track. */
  private grid: Map<number, number[]> | null = null;
  private static CELL = 200;
  private cellsOf(): Map<number, number[]> {
    if (this.grid) return this.grid;
    const g = new Map<number, number[]>(), C = Track.CELL;
    for (let i = 0; i < this.ss.length - 1; i++) {
      const x0 = Math.floor(Math.min(this.xs[i]!, this.xs[i + 1]!) / C), x1 = Math.floor(Math.max(this.xs[i]!, this.xs[i + 1]!) / C);
      const z0 = Math.floor(Math.min(this.zs[i]!, this.zs[i + 1]!) / C), z1 = Math.floor(Math.max(this.zs[i]!, this.zs[i + 1]!) / C);
      for (let a = x0; a <= x1; a++) for (let b = z0; b <= z1; b++) { const k = (a + 50000) * 100000 + (b + 50000); const l = g.get(k); if (l) l.push(i); else g.set(k, [i]); }
    }
    return (this.grid = g);
  }
  /** The chainage nearest a point, and how far off the track it is (positive to the right of travel). A long track
   *  looks only in the grid's cells round the point, ring by ring, until no nearer segment can be further out. */
  nearest(x: number, z: number): { s: number; offset: number } {
    let best = Infinity, bs = 0, bo = 0;
    const seg = (i: number) => {
      const x0 = this.xs[i]!, z0 = this.zs[i]!, ex = this.xs[i + 1]! - x0, ez = this.zs[i + 1]! - z0;
      const L2 = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((x - x0) * ex + (z - z0) * ez) / L2));
      const px = x0 + ex * t, pz = z0 + ez * t, d = Math.hypot(x - px, z - pz);
      if (d < best) { best = d; bs = this.ss[i]! + t * Math.sqrt(L2); bo = (ex * (z - z0) - ez * (x - x0)) > 0 ? d : -d; }
    };
    const n = this.ss.length - 1;
    if (n < 400) { for (let i = 0; i < n; i++) seg(i); return { s: bs, offset: bo }; }
    const g = this.cellsOf(), C = Track.CELL, ci = Math.floor(x / C), cj = Math.floor(z / C);
    for (let r = 0; r < 5000; r++) {
      // every cell on ring r; once a segment is nearer than the ring's inner edge, nothing further out can beat it
      if (best < (r - 1) * C) break;
      for (let a = ci - r; a <= ci + r; a++) for (let b = cj - r; b <= cj + r; b++) {
        if (Math.max(Math.abs(a - ci), Math.abs(b - cj)) !== r) continue;
        const l = g.get((a + 50000) * 100000 + (b + 50000)); if (l) for (const i of l) seg(i);
      }
      if (r > 50 && best === Infinity) { for (let i = 0; i < n; i++) seg(i); break; }
    }
    return { s: bs, offset: bo };
  }
}

/** Which side of a train running along the track a point is on. With x east and z south, travelling north (-z) a point
 *  to the east (+x) is on the right. */
export function sideOf(track: Track, x: number, z: number): 'left' | 'right' {
  return track.nearest(x, z).offset >= 0 ? 'right' : 'left';
}

const MPH = 0.44704;
/** The line speed at chainage s, m/s. */
export function lineSpeed(leg: RailLegDef, s: number): number {
  let mph = leg.speeds[0]?.[1] ?? 40;
  for (const [from, v] of leg.speeds) { if (from <= s) mph = v; else break; }
  return mph * MPH;
}

/** The ids of the trains a rail leg offers, the default first (just the leg's own id if it lists none). */
export function runIds(leg: RailLegDef): string[] {
  return leg.services?.length ? leg.services.map(r => r.id) : [leg.id];
}

/** One of a leg's trains (by its id, or a service pattern's id for its first train) as a full leg: its own service, track, calls, passes, speeds, wires and announcements, and
 *  the leg's features measured along its track (featureAt). The default run, an unknown id or a leg with no services
 *  gives the leg itself. Track, sideOf and lineSpeed take the result as they take any leg. */
export function runOf(leg: RailLegDef, id: string): RailLegDef {
  const r = leg.services?.find(x => x.id === id) ?? leg.services?.find(x => x.pattern === id && !x.alt);
  if (!r || r === leg.services?.[0] && !r.track) return r?.service ? { ...leg, service: r.service } : leg;
  const at = r.featureAt;
  const out: RailLegDef = {
    ...leg, service: r.service ?? leg.service, track: r.track ?? leg.track,
    speeds: r.speeds ?? leg.speeds, calls: r.calls ?? leg.calls, passes: r.passes ?? leg.passes,
    features: at ? leg.features.map(f => { const a = at[f.id]; return a ? { ...f, from: a[0], to: a[1] } : f; }) : leg.features,
  };
  // a run with its own track has its own height profile, or none
  if (r.track) delete out.profile;
  if (r.profile) out.profile = r.profile;
  if (r.electrified ?? leg.electrified) out.electrified = r.electrified ?? leg.electrified;
  if (r.announcements ?? leg.announcements) out.announcements = r.announcements ?? leg.announcements;
  if (r.notes) out.notes = { ...leg.notes, ...r.notes };
  return out;
}
