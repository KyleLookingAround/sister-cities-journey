// The loop's clock: real seconds to sim seconds at the chosen rate (1x is true pace: one real second is one second of
// the journey; 4x and 16x hurry it along), held while the page is hidden, and never more than a quarter of a second of
// real time a frame, so a tab coming back or a slow frame doesn't throw the journey forwards. The sim only sees sim seconds.

export const RATES = [1, 4, 16] as const;
export type Rate = (typeof RATES)[number];
const MAX_FRAME = 0.25;   // real seconds a frame may count for

export class Clock {
  rate: Rate = 1;
  /** Held by the player (or a panel); a hidden page holds it too. */
  paused = false;
  private hidden = false;
  private last = -1;

  constructor() {
    if (typeof document !== 'undefined') {
      this.hidden = document.hidden;
      document.addEventListener('visibilitychange', () => { this.hidden = document.hidden; this.last = -1; });
    }
  }

  /** The frame's time (ms, requestAnimationFrame's argument) to real seconds since the last frame (0 the first). */
  real(now: number): number {
    const dt = this.last < 0 ? 0 : Math.min(MAX_FRAME, Math.max(0, (now - this.last) / 1000));
    this.last = now; return dt;
  }

  /** Real seconds to sim seconds at the rate; 0 while held or hidden. */
  sim(realDt: number): number { return this.paused || this.hidden ? 0 : realDt * this.rate; }
}
