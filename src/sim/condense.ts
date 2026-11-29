// Shorter journeys (docs/DESIGN.md, Shorter journeys): a long train's dull stretches play shorter than they are, so a
// trip like London to Paris takes a sensible time and stays continuous from station to station, never a cut. Two tools:
//
// - **Seams in the dark**: in a long tunnel the train runs a little way in, then carries on from a little way short of
//   the far end, its own real track either side: the passenger's car is in the tunnel both sides of the jump, so the
//   window shows the same wall before and after (the Channel Tunnel's twenty minutes of dark play in under one).
// - **Hurrying**: on a long run between calls, away from anything worth seeing (a station passed, a viaduct, a call's
//   approach), the train covers its real track faster than its speed, eased up and down over a few kilometres; the
//   speedometer, sound and motion stay the line's. How much depends on the gap between the calls (a stopper's short
//   hops stay true; a long non-stop run hurries most), so time seems faster without a jump.
//
// By rule, never by hand, from the leg's own data: its tunnels and viaducts (features), its calls and the stations it
// passes. Everything here looks only between two calls at a time, so a train's condensing depends only on its own calls
// and the line, and the timetable a tool made with the same rule (tools/line/core.mjs, runTimes) is what the sim runs.
// Pure: the sim, the builder and the tests read the same.
import type { FeatureDef } from './types.ts';

/** A jump along a track: the train's middle reaching chainage `from` carries on from chainage `to` (to > from). */
export interface Seam { from: number; to: number }

export const CONDENSE = {
  /** A tunnel at least this long holds a seam: the dark kept either side, and what it leaves out, m. */
  darkKeep: 700, minSkip: 1500,
  /** Tunnels closer than this together are one stretch of dark (a short gap under a road between bores), m. */
  merge: 40,
  /** How near a call, a station passed or a long viaduct the train runs true, and over how far it eases up, m. */
  callMargin: 3000, passMargin: 1500, viaductMargin: 600, ease: 3000,
  /** How far from a call a seam may start or end (the stop, pulling away and the approach are always played), m. */
  seamMargin: 1500,
  /** A viaduct at least this long is worth seeing at true pace, m. */
  viaductMin: 300,
  /** The most a stretch hurries, and the gap between calls (m) that earns it: less in proportion below that, none
   *  below `hurryFrom`. */
  hurryMax: 3, hurryGap: 150_000, hurryFrom: 20_000,
};

type Feat = Pick<FeatureDef, 'kind' | 'from' | 'to'>;

/** The stretches of dark along a leg: its tunnels, merged where they nearly touch. */
export function darkSpans(features: Feat[], c = CONDENSE): [number, number][] {
  const t = features.filter(f => f.kind === 'tunnel' && f.to > f.from).map(f => [f.from, f.to] as [number, number]).sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  for (const s of t) { const last = out[out.length - 1]; if (last && s[0] - last[1] <= c.merge) last[1] = Math.max(last[1], s[1]); else out.push([s[0], s[1]]); }
  return out;
}

const smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

/** A leg's condensing for one train: where it jumps (seams), how much each stretch hurries, and the distance it is
 *  felt to travel (played) from one chainage to another, from a table every STEP m. */
export class Condensed {
  static readonly STEP = 25;
  readonly seams: Seam[] = [];
  private readonly p: Float64Array;
  private readonly k: Float32Array;
  constructor(features: Feat[], calls: number[], passes: number[], readonly length: number, c = CONDENSE) {
    const n = Math.max(2, Math.ceil(length / Condensed.STEP) + 1), step = Condensed.STEP;
    this.k = new Float32Array(n).fill(1); this.p = new Float64Array(n);
    const viaducts = features.filter(f => f.kind === 'viaduct' && f.to - f.from >= c.viaductMin);
    const dark = darkSpans(features, c);
    for (let j = 0; j + 1 < calls.length; j++) {
      const a = calls[j]!, b = calls[j + 1]!, gap = b - a;
      // seams: the middle of each long tunnel between the calls, clear of their approaches
      for (const [x, y] of dark) {
        const from = x + c.darkKeep, to = y - c.darkKeep;
        if (to - from >= c.minSkip && from > a + c.seamMargin && to < b - c.seamMargin) this.seams.push({ from, to });
      }
      // hurrying: the gap's share of the most, eased to true near what's worth seeing
      const most = gap < c.hurryFrom ? 1 : 1 + (c.hurryMax - 1) * Math.min(1, (gap - c.hurryFrom) / (c.hurryGap - c.hurryFrom));
      if (most <= 1) continue;
      const keep: [number, number, number][] = [[a, a, c.callMargin], [b, b, c.callMargin],
        ...passes.filter(s => s > a && s < b).map(s => [s, s, c.passMargin] as [number, number, number]),
        ...viaducts.filter(f => f.to > a && f.from < b).map(f => [f.from, f.to, c.viaductMargin] as [number, number, number])];
      for (let i = Math.max(0, Math.floor(a / step)); i < n && i * step <= b; i++) {
        const s = i * step; let d = Infinity;
        for (const [x, y, m] of keep) d = Math.min(d, (s < x ? x - s : s > y ? s - y : 0) - m);
        this.k[i] = 1 + (most - 1) * smooth(d / c.ease);
      }
    }
    this.seams.sort((x, y) => x.from - y.from);
    for (let i = 1; i < n; i++) {
      const s0 = (i - 1) * step, s1 = i * step, inSeam = this.seams.some(m => s0 >= m.from && s1 <= m.to);
      this.p[i] = this.p[i - 1]! + (inSeam ? 0 : step * 2 / (this.k[i - 1]! + this.k[i]!));
    }
  }
  /** How many times faster than its speed the train covers its track at chainage s (1 where it runs true). */
  hurry(s: number): number { const i = Math.max(0, Math.min(this.k.length - 1, Math.round(s / Condensed.STEP))); return this.k[i]!; }
  /** The distance felt from chainage 0 to s: the track less what the seams leave out, each stretch over its hurry. */
  played(s: number): number {
    const x = Math.max(0, s) / Condensed.STEP, i = Math.min(this.p.length - 2, Math.floor(x)), f = Math.min(1, x - i);
    return this.p[i]! + (this.p[i + 1]! - this.p[i]!) * f;
  }
  /** Whether chainage s is in a stretch a seam leaves out. */
  skipped(s: number): boolean { return this.seams.some(m => s > m.from && s < m.to); }
  /** Where a train at s moving ds along its track (felt) comes to: hurried, and carried over any seam it reaches. */
  advance(s: number, ds: number): number {
    let t = s + ds * this.hurry(s);
    for (const m of this.seams) if (s < m.from && t >= m.from) t = m.to + (t - m.from);
    return t;
  }
  /** Whether it does anything at all. */
  get active(): boolean { return this.seams.length > 0 || this.k.some(v => v > 1); }
}
