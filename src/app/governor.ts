// The resolution governor: on a phone that can't keep up, fewer pixels a frame (docs/decisions/ADR-2026-12-13-architecture.md).
// It reads the measured frame times (src/app/vitals.ts frameSpread: the median and the worst 5% over the last few
// seconds) while the journey runs, never the user agent, and steps the pixels per CSS pixel down a notch at a time,
// 2 → 1.5 → 1.25 → 1, never below the device's own or above the settings' cap. A slow spell (a slow median, or a worst
// 5% that stutters while the median looks fine) must last a window before a step, and it waits after each step for the
// times to settle; it never steps back up in a visit (no see-sawing). Pure: the page asks it each second and applies
// what it says (src/page/loop.ts); the tools switch it off.
// (Drawing the far tier less far first was tried and measured, 18 December: at 62% of its distance it saved 2 to 5% of
// the draw calls and 1 to 2% of the triangles at Stockport and on the Nightjet's morning, the world being only a
// kilometre or two deep, and spending the slow windows on it left the pixels up longer: the frames came out slower.)

/** The pixel ratios it steps through, sharpest first. */
export const STEPS = [2, 1.5, 1.25, 1] as const;

export interface GovernorOpts {
  /** ms a frame (the median over the spread's window) over which a window counts as slow: 25, 40 frames a second. */
  slowMs?: number;
  /** ms a frame for the worst 5% over which a window counts as slow too (the stutter a median hides): 50. */
  stutterMs?: number;
  /** ms a slow spell lasts before a step down. */
  window?: number;
  /** ms after a step before the next window starts (the new size's first frames are slower). */
  settle?: number;
}

/** A frame-time spread (ms): the median and the worst 5%. */
export interface Spread { median: number; p95: number }

export class Governor {
  private cap: number;
  private since = NaN;
  private quietUntil = 0;
  readonly slowMs: number; readonly stutterMs: number; readonly window: number; readonly settle: number;
  /** Steps taken this visit, for the checks. */
  steps = 0;

  /** `cap` the settings' most pixels per CSS pixel (prefs.ts pixelCap), clamped to the device's own ratio. */
  constructor(cap: number, deviceRatio: number, o: GovernorOpts = {}) {
    this.cap = Math.min(cap, Math.max(1, deviceRatio));
    this.slowMs = o.slowMs ?? 25; this.stutterMs = o.stutterMs ?? 50; this.window = o.window ?? 8000; this.settle = o.settle ?? 4000;
  }

  /** The pixel ratio now. */
  get ratio(): number { return this.cap; }

  /** Told the frame-time spread (null while unknown) at `now` ms: the new pixel ratio when it steps down, else null. */
  update(now: number, spread: Spread | null): number | null {
    if (spread === null || now < this.quietUntil) { this.since = NaN; return null; }
    if (spread.median <= this.slowMs && spread.p95 <= this.stutterMs) { this.since = NaN; return null; }
    if (Number.isNaN(this.since)) this.since = now;
    if (now - this.since < this.window) return null;
    const next = STEPS.find(s => s < this.cap - 1e-6);
    this.since = NaN;
    if (next === undefined) return null;
    this.cap = next; this.steps++; this.quietUntil = now + this.settle;
    return next;
  }
}
