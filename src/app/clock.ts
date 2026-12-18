// The loop's clock: real seconds to sim seconds at the chosen rate (1x is true pace: one real second is one second of
// the journey; 4x and 16x hurry it along), held while the page is hidden, and never more than a quarter of a second of
// real time a frame, so a tab coming back or a slow frame doesn't throw the journey forwards. The sim only sees sim seconds.
// On a train through the night the night's pace (src/sim/pace.ts) runs the time from its first fast stretch to its dawn:
// faster between its stretches of real time, as fast as the world keeps up with (the cap, eased), and at real time
// through them, whatever rate the player chose. The chosen rate is kept, not a floor (a floor kept the world from ever
// catching up), and is given back once the pace is over, through the world's hold (RateHold): a choice is never lost.
// Outside those hours, and once the pace is dropped (the player's 1×, another rate, the chip, the setting), the chosen
// rate, or the pace where it's faster.
import { PACE, type Pace } from '../sim/pace.ts';

export const RATES = [1, 4, 16] as const;
export type Rate = (typeof RATES)[number];
const MAX_FRAME = 0.25;   // real seconds a frame may count for

/** The world's hold on the chosen rate (src/page/loop.ts holdForWorld): when the train outruns the world at a fast
 *  rate, the rate drops to real time and is given back once the world is in. While the night's pace governs it leaves
 *  the rate alone (the pace's cap does the holding), so a rate chosen before the night comes back after its dawn,
 *  through the same hold. `held` is the rate to give back. */
export class RateHold {
  held: Rate | null = null;
  /** Told whether the world is behind at journey time t: true when it changed the clock's rate. */
  update(clock: Clock, behind: boolean, t: number): boolean {
    if (clock.pacing(t)) return false;
    if (behind && clock.rate > 1 && !this.held) { this.held = clock.rate; clock.rate = 1; return true; }
    if (!behind && this.held) { if (clock.rate === 1) clock.rate = this.held; this.held = null; return true; }
    return false;
  }
}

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

  /** The night's pace for the journey now (src/sim/pace.ts), or null; a new one starts from real time and eases up. */
  get pace(): Pace | null { return this.paced; }
  set pace(p: Pace | null) { if (p !== this.paced) { this.cap = 1; this.dropping = false; } this.paced = p; }
  private paced: Pace | null = null;
  /** Whether the world is behind the train (src/page/loop.ts, holdForWorld): the pace's cap eases down while it is. */
  worldBehind = false;
  /** How fast the world lets the pace run: PACE.max while it keeps up, eased down towards real time while it falls
   *  behind and back up after, in the log of the rate at PACE.easeReal real seconds from end to end: never a step. */
  private cap: number = PACE.max;
  /** How fast the world lets the pace run now (the cap above), for the checks. */
  get capNow(): number { return this.cap; }
  /** The rate the last frame ran at (journey seconds a real second), for what's ahead to be streamed (holdForWorld). */
  ran = 1;

  /** Easing the pace back to real time over PACE.dropReal seconds (the player's 1× or the night chip, or the setting
   *  turned off), then letting it go. */
  dropping = false;
  dropPace(): void { if (this.paced) this.dropping = true; }

  /** Whether the night's pace governs at journey time t: from its first fast stretch to its dawn, unless it's being
   *  dropped. The chosen rate is kept meanwhile, but isn't a floor. */
  pacing(t: number): boolean { return !!this.paced && !this.dropping && t >= this.paced.from && t < this.paced.over; }

  /** The journey seconds a frame of realDt real seconds moves journey time t on by: while the night's pace governs, the
   *  pace's (exact over its pieces) as far as the world's cap allows; else the chosen rate's, or the pace's where it's
   *  faster. */
  step(t: number, realDt: number): number {
    if (this.paused || this.hidden) { this.ran = 0; return 0; }
    const span = Math.log(PACE.max), k = span / (this.dropping ? PACE.dropReal : PACE.easeReal) * realDt;
    this.cap = Math.exp(Math.max(0, Math.min(span, Math.log(this.cap) + (this.worldBehind || this.dropping ? -k : k))));
    if (this.dropping && this.cap <= 1) { this.paced = null; this.dropping = false; }
    const own = realDt * this.rate, pr = this.pace ? this.pace.rate(t) : 1;
    let dt = own;
    if (this.pacing(t)) dt = this.cap >= pr ? this.paced!.advance(t, realDt) - t : realDt * Math.max(1, this.cap);
    else if (pr > this.rate) dt = this.cap >= pr ? this.paced!.advance(t, realDt) - t : realDt * Math.max(this.rate, this.cap);
    this.ran = realDt > 0 ? dt / realDt : this.ran;
    return dt;
  }
}
