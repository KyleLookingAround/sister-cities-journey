// The jobs the background workers run (src/workers/pool.ts): each a pure function, plain data in and plain data with
// typed arrays out, nothing of three or the DOM (tools/boundaries.mjs). Each stays its owner's code, only named here:
// the world's squares decoded (junctions, src/render/world/tiles.ts). The same function runs inline where there are
// no workers, so a job's result never depends on where it ran.
import { decodeWorld } from '../render/world/tiles.ts';

export const JOBS = {
  /** A world square's text to its buildings, trees, cover and hedges (src/render/world/tiles.ts). */
  decodeWorld: (a: { key: string; text: string }) => decodeWorld(a.key, a.text),
};

export type Jobs = typeof JOBS;
export type JobName = keyof Jobs;
