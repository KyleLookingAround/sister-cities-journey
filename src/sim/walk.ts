// A walk leg as a timeline: the passenger on foot along a path of points in game metres (x, z, and dy, metres above
// the level the walk starts at: a platform's surface, or the street), at walking pace, slower up and down stairs, a
// little quicker along a travelator and standing still on an escalator, easing round the corners. An out-of-sight walk
// (a way through a station the data doesn't map) fades the screen while it takes its minutes. Pure: the same path
// gives the same walk, in a test and on the page. t is seconds from the walk's start.
import { EYE_STAND } from './units.ts';

/** Where the passenger is: on a platform (frames[frame]: u, v from its stopping point, h the eye above the platform),
 *  in the train (u from the train's middle, v across, h the eye above the floor), or walking through the station
 *  (world: u is x, v is z in game metres, h the eye above platform level there). yaw is the way they face from the
 *  way the train runs (in the world, from north), positive turning left. fade is 1 while they're out of sight. */
export interface Pax { where: 'platform' | 'train' | 'world'; frame: number; u: number; v: number; h: number; yaw: number; walking: boolean; seated: boolean; fade: number }

export const WALK_PACE = 1.3;        // m/s on the level
const STAIRS = 0.55;                 // of the pace, along the slope
const TRAVELATOR = 0.65;             // m/s a travelator adds
const ESCALATOR = 0.5;               // m/s along an escalator's slope, standing
const TURN = 0.45;                   // s to turn through a right angle
const FADE = 1.2;                    // s to fade in and out of an out-of-sight walk

export interface WalkPoint { x: number; z: number; dy: number }
export interface WalkOptions {
  /** Segment indices (points[i] to points[i+1]) that are stairs, and that move (travelators, escalators). */
  steps?: number[]; moving?: number[];
  /** Out of sight: the screen fades, `minutes` long (or the path's length at walking pace). */
  hidden?: boolean; minutes?: number;
  /** The goal shown on screen ("Platform 13"). */
  target?: string;
  /** In the street: heights are the ground's (the view's), and `bridges` the point ranges carried over it. */
  street?: boolean; bridges?: [number, number][];
  /** Segments that climb as a ramp or an inclined travelator, walked at the level pace (and quicker when moving). */
  ramps?: number[];
  /** Quicken the long level stretches (over 12 m, not stairs or moving) by this much: a long walk condensed. */
  brisk?: number;
}

interface WKey { t: number; x: number; z: number; dy: number; yaw: number; walking: boolean; fade: number; seg: number }

/** A world heading (dx, dz) as a yaw from north (-z), positive turning left: Pax's in the world. */
export const yawOf = (dx: number, dz: number): number => Math.atan2(-dx, -dz);
const wrap = (a: number) => a - Math.round(a / (Math.PI * 2)) * Math.PI * 2;

export class Walk {
  readonly points: WalkPoint[];
  readonly length: number;
  readonly duration: number;
  readonly hidden: boolean; readonly street: boolean;
  readonly target: string;
  readonly bridges: [number, number][];
  /** The chainage of each point along the path. */
  readonly ss: number[];
  private keys: WKey[] = [];

  constructor(points: WalkPoint[], opts: WalkOptions = {}) {
    // drop points on top of each other
    const pts: WalkPoint[] = [];
    for (const p of points) { const q = pts[pts.length - 1]; if (!q || Math.hypot(p.x - q.x, p.z - q.z) > 0.05 || Math.abs(p.dy - q.dy) > 0.05) pts.push(p); }
    if (!pts.length) pts.push({ x: 0, z: 0, dy: 0 });
    this.points = pts; this.hidden = !!opts.hidden; this.street = !!opts.street; this.target = opts.target ?? '';
    this.bridges = opts.bridges ?? [];
    this.ss = [0];
    for (let i = 1; i < pts.length; i++) this.ss.push(this.ss[i - 1]! + Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.z - pts[i - 1]!.z));
    this.length = this.ss[this.ss.length - 1]!;
    const steps = new Set(opts.steps ?? []), moving = new Set(opts.moving ?? []), ramps = new Set(opts.ramps ?? []);
    const first = pts[0]!;
    let yaw = pts.length > 1 ? yawOf(pts[1]!.x - first.x, pts[1]!.z - first.z) : 0, t = 0;
    const key = (x: number, z: number, dy: number, walking: boolean, seg: number) => this.keys.push({ t, x, z, dy, yaw, walking, fade: 0, seg });
    key(first.x, first.z, first.dy, false, 0);
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!, b = pts[i]!, d = Math.hypot(b.x - a.x, b.z - a.z), climb = Math.abs(b.dy - a.dy);
      const ny = d > 0.05 ? yawOf(b.x - a.x, b.z - a.z) : yaw, turn = Math.abs(wrap(ny - yaw));
      if (turn > 0.35) { t += TURN * turn / (Math.PI / 2); yaw = yaw + wrap(ny - yaw); key(a.x, a.z, a.dy, true, i - 1); }
      yaw = yaw + wrap(ny - yaw);
      const slope = Math.hypot(d, climb), seg = i - 1;
      let v = WALK_PACE;
      if (ramps.has(seg)) v = WALK_PACE * (opts.brisk && d > 12 ? opts.brisk : 1) + (moving.has(seg) ? TRAVELATOR : 0);
      else if (moving.has(seg)) v = climb > 0.3 ? ESCALATOR : WALK_PACE + TRAVELATOR;
      else if (steps.has(seg) || climb > 0.3) v = WALK_PACE * STAIRS;
      else if (opts.brisk && d > 12) v = WALK_PACE * opts.brisk;
      t += slope / v;
      key(b.x, b.z, b.dy, ramps.has(seg) || !(moving.has(seg) && climb > 0.3), seg);
    }
    // a moment to stop at the end
    t += 0.6; key(pts[pts.length - 1]!.x, pts[pts.length - 1]!.z, pts[pts.length - 1]!.dy, false, pts.length - 2);
    if (this.hidden) {
      // out of sight: the walk's own minutes, the screen dark between fading out and in
      const want = opts.minutes ? opts.minutes * 60 : t, k = want / Math.max(t, 1e-6);
      for (const q of this.keys) q.t *= k;
      t = want;
      const end = this.keys[this.keys.length - 1]!;
      this.keys = [{ ...this.keys[0]!, t: 0, fade: 0 }, { ...this.keys[0]!, t: FADE, fade: 1 }, { ...end, t: Math.max(FADE * 2, t - FADE), fade: 1 }, { ...end, t: Math.max(FADE * 3, t), fade: 0 }];
      t = Math.max(FADE * 3, t);
    }
    this.duration = t;
  }

  /** Where the passenger is at t, into out: in the world (u is x, v is z), h the eye above the walk's level. */
  at(t: number, out: Pax): Pax {
    const ks = this.keys;
    let lo = 0, hi = ks.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (ks[mid]!.t <= t) lo = mid; else hi = mid - 1; }
    const a = ks[lo]!, b = ks[lo + 1] ?? a, f = b.t > a.t ? Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t))) : 1;
    out.where = 'world'; out.frame = 0;
    out.u = a.x + (b.x - a.x) * f; out.v = a.z + (b.z - a.z) * f; out.h = EYE_STAND + a.dy + (b.dy - a.dy) * f;
    out.yaw = a.yaw + wrap(b.yaw - a.yaw) * f;
    out.walking = t < this.duration - 0.3 && (b.walking || a.walking) && (Math.hypot(b.x - a.x, b.z - a.z) > 0.01);
    out.seated = false; out.fade = a.fade + (b.fade - a.fade) * f;
    return out;
  }

  /** Which segment the passenger is on at t and how far along it (0 to 1), by distance. */
  progress(t: number): { seg: number; f: number; s: number } {
    const p = this.at(t, { where: 'world', frame: 0, u: 0, v: 0, h: 0, yaw: 0, walking: false, seated: false, fade: 0 });
    let best = 0, bd = Infinity, bf = 0;
    for (let i = 0; i < this.points.length - 1; i++) {
      const a = this.points[i]!, b = this.points[i + 1]!, ex = b.x - a.x, ez = b.z - a.z, L2 = ex * ex + ez * ez || 1;
      const u = Math.max(0, Math.min(1, ((p.u - a.x) * ex + (p.v - a.z) * ez) / L2)), d = Math.hypot(a.x + ex * u - p.u, a.z + ez * u - p.v);
      if (d < bd) { bd = d; best = i; bf = u; }
    }
    return { seg: best, f: bf, s: (this.ss[best] ?? 0) + bf * ((this.ss[best + 1] ?? 0) - (this.ss[best] ?? 0)) };
  }

  /** Seconds of walking left at t, rounded up to whole minutes for the screen. */
  minutesLeft(t: number): number { return Math.max(1, Math.ceil((this.duration - t) / 60)); }
}
