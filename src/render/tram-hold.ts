// The other trams drawn on the passenger's line (docs/DESIGN.md, Road traffic: trams): each runs its own journey (the
// day's other runs of the leg, src/sim/day.ts), and here, drawn only, it also stops at the street's traffic lights
// where its track passes a junction that has them (src/render/road-junctions.ts, the same lights the road traffic
// obeys), on the stage of the street it runs along (or, crossing one, the other stage), and keeps behind the tram
// ahead of it on the track, a tram's length and 15 m back. A wait at the lights delays the rest of its run by as long;
// the tram ahead it only follows. Pure: a function of the clock and the runs, the same moment the same trams. Nothing
// here changes the journey, the passenger's own tram included (it doesn't wait).
import { nextGreen, type Sig } from './road-junctions.ts';
import type { Track } from '../sim/route.ts';

/** A run drawn: its track, length, and where it is along it at a clock time (its journey, free of the lights). */
export interface TramRun { id: string; track: Track; length: number; dep: number; s(clock: number): number; on(clock: number): boolean; own?: boolean }
/** A stop line on a track at a set of lights: where along it and the stage it waits on. */
export interface TrackLight { s: number; sig: Sig; stage: number }

/** m short of the junction's middle a tram waits; m it keeps behind the tram ahead beyond that one's length. */
const STOP_BACK = 12, GAP = 15;

export class TramHold {
  private runs: TramRun[];
  private lights: TrackLight[] = []; private version = -1;
  /** Each run's moment of reaching each stop line, free of the lights before it: found once (pure). */
  private reach = new Map<string, number>();
  private s = new Map<string, number>(); private stamp = NaN;
  /** At the last clock looked at: trams waiting at the lights, held behind another, and the most overlap between two
   *  on the track (m; for the checks: 0). */
  readonly last = { atLights: 0, behind: 0, overlap: 0 };

  /** `lights(track)`: the stop lines on a track, and a number that changes when they may have (the squares). */
  constructor(runs: TramRun[], private lightsOf: (track: Track) => { version: number; lights: TrackLight[] }) {
    // (in the order they set off: each keeps behind the one before it on the track)
    this.runs = [...runs].sort((a, b) => a.dep - b.dep);
  }

  /** Where the run `id` is drawn at `clock` (s along its track), or null when it's not out. */
  at(id: string, clock: number): number | null {
    if (clock !== this.stamp) this.place(clock);
    return this.s.get(id) ?? null;
  }

  private place(clock: number): void {
    this.stamp = clock; this.s.clear(); const L = this.last; L.atLights = 0; L.behind = 0; L.overlap = 0;
    const first = this.runs[0]; if (!first) return;
    const got = this.lightsOf(first.track); if (got.version !== this.version) { this.version = got.version; this.lights = got.lights; this.reach.clear(); }
    let prev: { s: number; length: number } | null = null;
    for (const r of this.runs) {
      if (!r.on(clock)) continue;
      let s: number;
      if (r.own) s = r.s(clock);
      else {
        // its waits at the lights it's come to, in order along the track: each from when it would reach the stop line
        // (its own journey, put back by the waits before) to the next green on its stage
        let delay = 0, held = -1;
        for (let k = 0; k < this.lights.length; k++) {
          const li = this.lights[k]!, ta = this.reachAt(r, k, li.s) + delay; if (ta > clock) break;
          const te = nextGreen(li.sig, li.stage, ta);
          if (te > clock) { held = li.s; break; }
          delay += te - ta;
        }
        s = held >= 0 ? held : r.s(clock - delay);
        if (held >= 0) L.atLights++;
        // and behind the tram ahead on the track
        if (prev && s > prev.s - prev.length - GAP) { s = prev.s - prev.length - GAP; L.behind++; }
      }
      this.s.set(r.id, s); prev = { s, length: r.length };
    }
    // the passenger's own tram doesn't wait: the ones ahead of it are kept ahead of it, going on through the lights
    // rather than standing in its way
    // (from the last to set off, behind, to the first, ahead: the one just ahead of the passenger's, and so on while
    // each is pushed on)
    let behind: number | null = null;
    for (let i = this.runs.length - 1; i >= 0; i--) {
      const r = this.runs[i]!, s = this.s.get(r.id); if (s === undefined) continue;
      if (r.own) { behind = s; continue; }
      if (behind !== null && s < behind + r.length + GAP) { behind = behind + r.length + GAP; this.s.set(r.id, behind); }
      else behind = null;
    }
    // (and how far any two overlap on the track, for the checks)
    prev = null;
    for (const r of this.runs) { const s = this.s.get(r.id); if (s === undefined) continue; if (prev && s < prev.s) L.overlap = Math.max(L.overlap, s - (prev.s - prev.length)); prev = { s, length: r.length }; }
  }

  /** The first clock (to a hundredth of a second) at which run r, free of the lights, reaches s along its track, from
   *  ten minutes before it sets off to two hours after (+∞ if it never does): the same whenever it's asked. */
  private reachAt(r: TramRun, k: number, s: number): number {
    const key = `${r.id}|${k}`, hit = this.reach.get(key); if (hit !== undefined) return hit;
    let lo = r.dep - 600, hi = r.dep + 7200;
    if (r.s(hi) < s) { this.reach.set(key, Infinity); return Infinity; }
    if (r.s(lo) >= s) { this.reach.set(key, lo); return lo; }
    while (hi - lo > 0.01) { const m = (lo + hi) / 2; if (r.s(m) >= s) hi = m; else lo = m; }
    this.reach.set(key, hi); return hi;
  }
}

export { STOP_BACK };
