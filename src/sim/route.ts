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
  /** The chainage nearest a point, and how far off the track it is (positive to the right of travel). A long track
   *  looks only at the segments in the cells round the point (a grid made the first time it's asked), ring by ring
   *  until nothing nearer can be further out; the same answer as looking at every segment. Given `reach` (m), a point
   *  further than that from the track gets an offset of Infinity (and s NaN) without the look at every segment. */
  nearest(x: number, z: number, reach = Infinity): { s: number; offset: number } {
    const n = this.ss.length - 1;
    if (n < Track.GRID_FROM) return this.nearestOf(x, z, 0, n);
    const grid = this.grid ?? this.makeGrid(), C = Track.CELL, ci = Math.floor(x / C), cj = Math.floor(z / C);
    this.best = Infinity; this.bi = -1;
    // (every segment within `reach` of the point crosses a cell within this many rings of it)
    const rings = Math.min(Track.RINGS, Math.ceil(reach / C) + 1);
    for (let r = 0; r <= rings; r++) {
      for (let i = ci - r; i <= ci + r; i++) for (let j = cj - r; j <= cj + r; j++) {
        if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r) continue;
        const l = grid.get(i * 1_000_003 + j); if (l) for (const k of l) this.consider(k, x, z);
      }
      if (this.bi >= 0 && this.best <= r * C) break;
    }
    if (rings < Track.RINGS && (this.bi < 0 || this.best > reach)) return { s: NaN, offset: Infinity };
    if (this.bi < 0 || this.best > Track.RINGS * C) return this.nearestOf(x, z, 0, n);
    return this.answer(x, z);
  }
  private static readonly GRID_FROM = 512; private static readonly CELL = 200; private static readonly RINGS = 12;
  private grid: Map<number, number[]> | null = null;
  private best = Infinity; private bi = -1;
  private makeGrid(): Map<number, number[]> {
    const g = new Map<number, number[]>(), C = Track.CELL;
    for (let k = 0; k < this.ss.length - 1; k++) {
      const x0 = Math.min(this.xs[k]!, this.xs[k + 1]!), x1 = Math.max(this.xs[k]!, this.xs[k + 1]!), z0 = Math.min(this.zs[k]!, this.zs[k + 1]!), z1 = Math.max(this.zs[k]!, this.zs[k + 1]!);
      for (let i = Math.floor(x0 / C); i <= Math.floor(x1 / C); i++) for (let j = Math.floor(z0 / C); j <= Math.floor(z1 / C); j++) { const key = i * 1_000_003 + j; const l = g.get(key); if (l) l.push(k); else g.set(key, [k]); }
    }
    this.grid = g; return g;
  }
  /** Segment k against the best so far (the lower index on a tie, as a scan in order would keep). */
  private consider(k: number, x: number, z: number): void {
    const x0 = this.xs[k]!, z0 = this.zs[k]!, ex = this.xs[k + 1]! - x0, ez = this.zs[k + 1]! - z0;
    const L2 = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((x - x0) * ex + (z - z0) * ez) / L2));
    const d = Math.hypot(x - (x0 + ex * t), z - (z0 + ez * t));
    if (d < this.best || (d === this.best && k < this.bi)) { this.best = d; this.bi = k; }
  }
  private answer(x: number, z: number): { s: number; offset: number } {
    const k = this.bi, x0 = this.xs[k]!, z0 = this.zs[k]!, ex = this.xs[k + 1]! - x0, ez = this.zs[k + 1]! - z0;
    const L2 = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((x - x0) * ex + (z - z0) * ez) / L2)), d = this.best;
    return { s: this.ss[k]! + t * Math.sqrt(L2), offset: (ex * (z - z0) - ez * (x - x0)) > 0 ? d : -d };
  }
  private nearestOf(x: number, z: number, a: number, b: number): { s: number; offset: number } {
    this.best = Infinity; this.bi = 0;
    for (let k = a; k < b; k++) this.consider(k, x, z);
    return this.answer(x, z);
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
  const sp = leg.speeds, i = speedIndex(sp, s);
  return (i < 0 ? sp[0]?.[1] ?? 40 : sp[i]![1]) * MPH;
}
/** The index of the last speed run starting at or before s (-1 if none): by halving, a long line has thousands. */
export function speedIndex(sp: [number, number][], s: number): number {
  let lo = 0, hi = sp.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (sp[m]![0] <= s) lo = m + 1; else hi = m; }
  return lo - 1;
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
  if (!r || r === leg.services?.[0] && !r.track) {
    if (!r?.service) return leg;
    const out: RailLegDef = { ...leg, service: r.service };
    if (r.condense) out.condense = true; else delete out.condense;
    return out;
  }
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
  if (r.condense) out.condense = true; else delete out.condense;
  if (r.track) { if (r.borders) out.borders = r.borders; else delete out.borders; }
  return out;
}
