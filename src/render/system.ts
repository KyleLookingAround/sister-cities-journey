// The renderer's systems (docs/decisions/ADR-2026-12-13-architecture.md, job 5): each folder of src/render/ is a
// system the frame loop drives, with one small shape (start, update, tidy up) and a budget it reports: the time its
// update takes a frame, and the draw calls and triangles of the scene's top-level groups that are its own (the perf
// report's rows, src/render/perf.ts). The loop times each system's part of the frame where it already calls it
// (begin, end: two clock reads, nothing made a frame), so how a system is driven doesn't change; window.__view.systems()
// reads the budgets for the perf check and the review.
import type { PerfReport } from './perf.ts';

/** A part of the renderer as the frame loop sees it. `F` is what its update reads each frame. */
export interface RenderSystem<F = unknown> {
  readonly name: string;
  /** Made ready (its kit built, its files asked for) before the start screen; nothing of it drawn yet. */
  start?(): void | Promise<void>;
  /** Each frame, before the render. */
  update?(f: F): void;
  /** Let go of what it holds (geometry, materials, listeners) when the journey ends or the page is swapped. */
  tidy?(): void;
}

/** The systems the loop times, in the order it runs them, and the scene's top-level groups each draws. */
export const SYSTEMS = [
  { name: 'train', groups: ['train'] },
  { name: 'traffic', groups: ['traffic', 'road-traffic', 'legs'] },
  { name: 'light', groups: ['HemisphereLight', 'DirectionalLight', 'PointLight'] },
  { name: 'weather', groups: [] },
  { name: 'people', groups: ['crowd'] },
  { name: 'ground', groups: ['world', 'world-decals'] },
  { name: 'line', groups: ['line'] },
  { name: 'view', groups: [] },
  { name: 'render', groups: [] },
  { name: 'sound', groups: [] },
] as const;
export type SystemName = typeof SYSTEMS[number]['name'];
const INDEX = new Map<string, number>(SYSTEMS.map((s, i) => [s.name, i]));

/** One system's budget as reported: ms a frame (a running mean over about a second of frames), and its share of what the
 *  last perf report counted. */
export interface SystemBudget { name: string; ms: number; calls: number; triangles: number }

/** Times each system's part of the frame: begin(name) … end() (a system timed in two places adds them), and frame() at
 *  each frame's start folds the last frame's into a running mean per system. */
export class SystemClock {
  private ms = new Float64Array(SYSTEMS.length);
  private acc = new Float64Array(SYSTEMS.length);
  private at = 0; private k = -1;
  frame(): void { for (let i = 0; i < this.ms.length; i++) { this.ms[i] = this.ms[i]! + (this.acc[i]! - this.ms[i]!) * 0.05; this.acc[i] = 0; } }
  begin(name: SystemName): void { this.k = INDEX.get(name)!; this.at = performance.now(); }
  end(): void {
    if (this.k < 0) return;
    this.acc[this.k] = this.acc[this.k]! + performance.now() - this.at; this.k = -1;
  }
  /** Each system's ms, calls and triangles (the perf report's rows by their top-level group; the rest as `other`). */
  report(perf: PerfReport): SystemBudget[] {
    const out: SystemBudget[] = SYSTEMS.map((s, i) => ({ name: s.name, ms: Math.round(this.ms[i]! * 100) / 100, calls: 0, triangles: 0 }));
    const other: SystemBudget = { name: 'other', ms: 0, calls: 0, triangles: 0 };
    for (const r of perf.rows) {
      const top = r.key.split('/')[0]!, k = SYSTEMS.findIndex(s => (s.groups as readonly string[]).includes(top));
      const b = k < 0 ? other : out[k]!; b.calls += r.calls; b.triangles += r.triangles;
    }
    return [...out, other];
  }
}
