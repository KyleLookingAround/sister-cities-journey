// The resolution governor: on a phone that can't keep up, fewer pixels a frame (docs/decisions/ADR-2026-12-13-architecture.md).
// It reads the measured frame rate (src/app/vitals.ts fps) over long windows while the journey runs and steps the
// pixels per CSS pixel down a notch at a time, 2 → 1.5 → 1.25 → 1, never below the device's own or above the settings'
// cap; it never steps back up in a visit (no see-sawing), and waits after each step for the rate to settle. Pure: the
// page asks it each second and applies what it says (src/page/loop.ts); the tools switch it off.

/** The pixel ratios it steps through, sharpest first. */
export const STEPS = [2, 1.5, 1.25, 1] as const;

export interface GovernorOpts {
  /** Frames a second below which a window counts as slow. */
  low?: number;
  /** ms a window lasts: the rate must stay low this long before a step down. */
  window?: number;
  /** ms after a step before the next window starts (the new size's first frames are slower). */
  settle?: number;
}

export class Governor {
  private cap: number;
  private since = NaN;
  private slow = 0;
  private quietUntil = 0;
  readonly low: number; readonly window: number; readonly settle: number;
  /** Steps taken this visit, for the checks. */
  steps = 0;

  /** `cap` the settings' most pixels per CSS pixel (prefs.ts pixelCap), clamped to the device's own ratio. */
  constructor(cap: number, deviceRatio: number, o: GovernorOpts = {}) {
    this.cap = Math.min(cap, Math.max(1, deviceRatio));
    this.low = o.low ?? 40; this.window = o.window ?? 8000; this.settle = o.settle ?? 4000;
  }

  /** The pixel ratio now. */
  get ratio(): number { return this.cap; }

  /** Told the frame rate (null while unknown) at `now` ms: the new pixel ratio when it steps down, else null. */
  update(now: number, fps: number | null): number | null {
    if (fps === null || now < this.quietUntil) { this.since = NaN; return null; }
    if (Number.isNaN(this.since)) { this.since = now; this.slow = 0; }
    if (fps < this.low) this.slow++; else { this.since = now; this.slow = 0; return null; }
    if (now - this.since < this.window) return null;
    const next = STEPS.find(s => s < this.cap - 1e-6);
    this.since = NaN;
    if (next === undefined) return null;
    this.cap = next; this.steps++; this.quietUntil = now + this.settle;
    return next;
  }
}
