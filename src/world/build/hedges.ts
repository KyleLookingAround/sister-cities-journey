// Hedges along field edges, by the one rule (docs/streams/world-on-device.md, One world builder, step 4): the map's
// hedges, and the edges of its fields where something grows along them (a survey's heights: 0.8 to 8 m over the
// ground within 1.5 m of the edge, no building), in runs of 12 m or more (a gap of up to 4 m bridged), each run at the
// median height grown along it, 1.2 to 3 m. Without a survey (by rule, in Britain), a field's edge is a hedgerow seven
// times in ten, 1.4 to 2.6 m tall, where no building stands. Pure: what grows at a point comes in as functions, so the
// tool that builds the hosted squares passes the LIDAR's and any other maker its own.
import { simplify, type P2 } from './geometry.ts';

/** An edge to hedge: its points (game m), and whether the map says it's a hedge (it stands whatever grows). */
export interface HedgeEdge { pts: P2[]; osm: boolean }
export interface HedgeRun { h: number; pts: P2[] }
export interface HedgeGround {
  /** By rule (no survey): edges hedged by the hash, where `clear`. */
  byRule: boolean;
  /** The tallest thing growing within 1.5 m of a point that isn't a building or a bridge, m (0 for none, NaN off the
   *  square). Read only with a survey. */
  grows(x: number, z: number): number;
  /** Whether a point is free of buildings: 1, 0 where one stands, NaN off the square. Read only by rule. */
  clear(x: number, z: number): number;
}
/** m between samples along an edge; the longest gap bridged; the shortest run kept. */
const STEP = 2, GAP = 4, MIN_RUN = 12;
const hash = (n: number, k: number): number => { const s = Math.sin(n * 12.9898 + k * 78.233) * 43758.5453; return s - Math.floor(s); };

/** The hedges along these edges (each sampled every STEP m within the square). */
export function hedgesAlong(edges: readonly HedgeEdge[], g: HedgeGround): HedgeRun[] {
  const out: HedgeRun[] = [];
  for (const { pts, osm } of edges) {
    const seed = Math.round(pts[0]![0] * 3.1 + pts[0]![1] * 7.7), hh = g.byRule && !osm && hash(seed, 11) < 0.7 ? 1.4 + hash(seed, 12) * 1.2 : 0;
    const at = (x: number, z: number): number => { if (!g.byRule) return g.grows(x, z); const c = g.clear(x, z); return c === 1 ? (osm ? 2 : hh) : c; };
    const smp: [number, number, number][] = [];
    for (let k = 1; k < pts.length; k++) {
      const [ax, az] = pts[k - 1]!, [bx, bz] = pts[k]!, L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(L / STEP));
      for (let q = k > 1 ? 1 : 0; q <= n; q++) { const x = ax + (bx - ax) * q / n, z = az + (bz - az) * q / n; smp.push([x, z, at(x, z)]); }
    }
    let run: [number, number, number][] = [], gap = 0;
    const flush = () => {
      while (run.length && !(run[run.length - 1]![2] > 0 || osm)) run.pop();
      const len = run.reduce((s, p, k) => k ? s + Math.hypot(p[0] - run[k - 1]![0], p[1] - run[k - 1]![1]) : 0, 0);
      if (len >= MIN_RUN) {
        const hs = run.map(p => p[2]).filter(v => v > 0).sort((a, b) => a - b), mid = hs.length ? hs[hs.length >> 1]! : 2;
        out.push({ h: Math.max(1.2, Math.min(3, mid)), pts: simplify(run.map(p => [p[0], p[1]] as P2), 0.8) });
      }
      run = []; gap = 0;
    };
    for (const p of smp) {
      if (Number.isNaN(p[2])) { flush(); continue; }
      if (p[2] > 0 || osm) { run.push(p); gap = 0; }
      else if (run.length && (gap += STEP) <= GAP) run.push(p);
      else flush();
    }
    flush();
  }
  return out;
}
