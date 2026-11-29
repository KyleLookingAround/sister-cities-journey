// The maths of looking, apart from the camera so a test can run it: how far a swipe turns the view, the glide after
// the finger lifts, the limits on where a seated passenger can look, zoom by pinch and wheel (and about a point),
// the keys' easing, a device's tilt turned into a look, and the dead zones of a stick. No three.js, no DOM, no
// allocation in the per-frame functions. Nothing here changes the journey.

export const DEG = Math.PI / 180;
export interface Look { yaw: number; pitch: number }
export interface Limits { yawMin: number; yawMax: number; pitchMin: number; pitchMax: number }

export const clamp = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? hi : x);
export const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
export const smooth = (t: number): number => { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x); };
/** An exponential approach: the fraction of the way to go in dt seconds at `rate` per second. */
export const ease = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);

// ---- how far a swipe turns ----

/** The horizontal field of view, radians, from the vertical one in degrees and the aspect. */
export const hfov = (vfovDeg: number, aspect: number): number => 2 * Math.atan(Math.tan(vfovDeg * DEG / 2) * aspect);

/** Radians of turn for each CSS pixel dragged. A full-width swipe turns the view by its own width times a gain
 *  (1.6 on a touch screen, 1.15 with a mouse), kept between 90 and 170 degrees, so a 320 px phone and a 1440 px
 *  desktop both turn a sensible amount for the same fraction of the screen; `sens` (0.4 to 2.5) is the player's own
 *  setting. Pointer positions are CSS pixels, so the screen's pixel density is already out of it: `dpr` only matters
 *  where a device reports raw device pixels, and then the swipe is scaled back to CSS pixels. */
export function radPerPx(o: { width: number; vfov: number; aspect: number; coarse: boolean; sens: number; dpr?: number; deviceUnits?: boolean }): number {
  const w = Math.max(160, o.width) * (o.deviceUnits ? Math.max(1, o.dpr ?? 1) : 1);
  const turn = clamp(hfov(o.vfov, o.aspect) * (o.coarse ? 1.6 : 1.15), 90 * DEG, 170 * DEG);
  return turn * clamp(o.sens, 0.4, 2.5) / w;
}

// ---- inertia ----

/** A finger's velocity (radians a second), smoothed over the last few moves. */
export class Flick {
  yaw = 0; pitch = 0; last = 0;
  reset(): void { this.yaw = 0; this.pitch = 0; this.last = 0; }
  /** A move of (dyaw, dpitch) radians over dt seconds, at time `at` ms. */
  add(dyaw: number, dpitch: number, dt: number, at: number): void {
    if (dt <= 0) return;
    const f = dt > 0.05 ? 0.9 : 0.5;   // a long gap between moves says little about the speed before it
    this.yaw += (dyaw / dt - this.yaw) * f; this.pitch += (dpitch / dt - this.pitch) * f; this.last = at;
  }
  /** The velocity to glide on with when the finger lifts at `at` ms: nothing if it had stopped, and never wild. */
  release(at: number, max = 7): void {
    if (at - this.last > 90) { this.yaw = 0; this.pitch = 0; return; }
    const s = Math.hypot(this.yaw, this.pitch);
    if (s > max) { this.yaw *= max / s; this.pitch *= max / s; }
    if (s < 0.15) { this.yaw = 0; this.pitch = 0; }
  }
}

export const GLIDE_HALF_LIFE = 0.3;   // seconds for a flick to lose half its speed
/** A velocity after dt seconds of gliding to a stop; nothing once it's too slow to see. */
export function glide(v: number, dt: number, halfLife = GLIDE_HALF_LIFE): number {
  const r = v * Math.pow(0.5, dt / halfLife);
  return Math.abs(r) < 0.01 ? 0 : r;
}
/** The distance a flick of speed v travels in all: v * halfLife / ln 2. */
export const glideDistance = (v: number, halfLife = GLIDE_HALF_LIFE): number => v * halfLife / Math.LN2;

// ---- limits ----

/** Where a seated passenger can look, relative to the way their body faces. `w` is which way the window is (+1 on the
 *  left, -1 on the right of the body, as yaw turns left), `byWindow` whether they sit next to it. Turning to the
 *  window goes furthest from a window seat (the glass is at your shoulder), across the aisle from an aisle seat;
 *  never so far that the eyes look into the seat back, and less far up towards the luggage rack on the window side. */
export function seatYaw(w: number, byWindow: boolean, out: Limits): Limits {
  const toWindow = byWindow ? 142 * DEG : 112 * DEG, toAisle = byWindow ? 118 * DEG : 150 * DEG;
  if (w >= 0) { out.yawMin = -toAisle; out.yawMax = toWindow; } else { out.yawMin = -toWindow; out.yawMax = toAisle; }
  return out;
}
/** The pitch limits at a given yaw: down to 62 degrees, up to 56, and 14 less up when looking hard at the window
 *  side (the rack and roof are close there). Standing: 70 either way. */
export function pitchLimits(seated: boolean, w: number, yaw: number, out: Limits): Limits {
  if (!seated) { out.pitchMin = -70 * DEG; out.pitchMax = 70 * DEG; return out; }
  const towards = clamp(yaw * w / (100 * DEG), 0, 1);
  out.pitchMin = -62 * DEG; out.pitchMax = (56 - 14 * smooth(towards)) * DEG;
  return out;
}
export function limitsFor(seated: boolean, w: number, byWindow: boolean, yaw: number, out: Limits): Limits {
  if (seated) seatYaw(w, byWindow, out); else { out.yawMin = -Math.PI * 4; out.yawMax = Math.PI * 4; }
  return pitchLimits(seated, w, yaw, out);
}

/** Move `cur` by `d`, but never further out past [lo, hi] than it already is: inside the range it stops at the edge,
 *  and a value left outside it (after the place changed) can still move back in. No snap. */
export function limitMove(cur: number, d: number, lo: number, hi: number): number {
  const n = cur + d;
  if (n > hi) return d > 0 ? Math.max(cur, hi) : n;
  if (n < lo) return d < 0 ? Math.min(cur, lo) : n;
  return n;
}
/** How far to ease back into [lo, hi] this frame from outside it (0 when inside). */
export function springBack(cur: number, lo: number, hi: number, dt: number, rate = 7): number {
  const over = cur > hi ? hi - cur : cur < lo ? lo - cur : 0;
  return over * ease(rate, dt);
}

// ---- the body's moves: absorbing a snap ----

/** What a frame's move of the body is, set against what a person could walk: the part beyond it (a snap), kept to
 *  be eased out, or the whole move when it's too big to be anything but a cut. */
export function snapPart(move: number, dt: number, walk: number, cut: number): number {
  const allow = walk * dt + 0.04;
  const m = Math.abs(move);
  if (m <= allow || m > cut) return 0;
  return Math.sign(move) * (m - allow);
}

// ---- zoom ----

export const ZOOM_EYES: [number, number] = [0.5, 2.6];
export const clampZoom = (z: number, r: [number, number] = ZOOM_EYES): number => clamp(z, r[0], r[1]);
/** A new zoom from a pinch: the fingers' distance went from d0 to d1. */
export const pinchZoom = (z: number, d0: number, d1: number): number => (d0 > 8 && d1 > 8 ? z * d1 / d0 : z);
/** A zoom factor from a wheel (or trackpad pinch, which comes as ctrl+wheel and needs more): positive deltaY zooms out. */
export function wheelFactor(deltaY: number, deltaMode: number, ctrl: boolean): number {
  const px = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 400 : deltaY;
  return Math.exp(-clamp(px, -400, 400) * (ctrl ? 0.01 : 0.0013));
}
/** Zooming an orbit camera from `dist` to `next` metres about a point on screen at (nx, ny) in -1..1: how far (right,
 *  up, in metres) to move what it looks at so that the point under the pointer stays under it. */
export function zoomShift(nx: number, ny: number, dist: number, next: number, vfovDeg: number, aspect: number, out: { x: number; y: number }): { x: number; y: number } {
  const t = Math.tan(vfovDeg * DEG / 2), k = dist - next;
  out.x = nx * t * aspect * k; out.y = ny * t * k;
  return out;
}

// ---- keys, sticks and tilt ----

/** A key's push, approached rather than jumped to: the new velocity after dt seconds. */
export const keyVelocity = (v: number, target: number, dt: number): number => v + (target - v) * ease(9, dt);
/** A stick's value with its dead zone taken out and the rest rescaled, with a gentle curve for fine control. */
export function stick(x: number, dead = 0.14): number {
  const a = Math.abs(x);
  if (a <= dead) return 0;
  const r = (a - dead) / (1 - dead);
  return Math.sign(x) * r * r * (0.4 + 0.6 * r);
}

/** Where a phone's back camera points, from the device orientation angles in degrees (W3C: alpha about the vertical
 *  from north, beta front to back, gamma side to side): yaw as this game turns (positive left, from north) and pitch up. */
export function deviceLook(alpha: number, beta: number, gamma: number, out: Look): Look {
  const a = alpha * DEG, b = beta * DEG, g = gamma * DEG;
  const east = -Math.sin(g) * Math.cos(a) - Math.cos(g) * Math.sin(b) * Math.sin(a);
  const north = -Math.sin(g) * Math.sin(a) + Math.cos(g) * Math.sin(b) * Math.cos(a);
  const up = -Math.cos(g) * Math.cos(b);
  out.yaw = Math.atan2(-east, north); out.pitch = Math.asin(clamp(up, -1, 1));
  return out;
}

/** The zoom range the field of view can actually show: from the widest view (85 degrees) to the narrowest (30), given
 *  the base field of view for the screen (82 - 16 * aspect upright, else 60). A zoom beyond it does nothing, and the
 *  wheel would then seem stuck when winding back out. */
export function zoomRange(aspect: number, fovMin = 30, fovMax = 85): [number, number] {
  const base = aspect < 1 ? 82 - 16 * aspect : 60;
  return [base / fovMax, base / fovMin];
}
