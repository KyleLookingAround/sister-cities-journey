// The world for the route as drawn now (src/render/world.ts), and the frame seams (docs/decisions/ADR-2026-12-06-frame-seams.md):
// at a seam the world and the line are made again in the next region's frame, the old ones freed, and the trip's clock
// waits (`swapping`) until the new world is ready, 20 s at most. Read from the page's live parts.
import type * as THREE from 'three';
import type { FrameDef, RouteDef } from '../sim/types.ts';
import { loadTerrain, type World } from '../render/world.ts';
import type { WorldSquare } from '../render/world/tiles.ts';
import type { Page } from './page.ts';

type Dresser = { add(key: string, sq: WorldSquare): void; drop(key: string): void };
type At = { x: number; z: number; leg: string };

/** What the world and the seams need from the page besides its live parts. */
export interface SeamDeps {
  /** A world for a route, started at a leg (the page's quality, styles and streamed tracks). */
  makeWorld(r: RouteDef, start?: string): World;
  /** What dresses each world's squares (the decals, the clearance, the road traffic), given every new world. */
  dressers(): Dresser[];
  /** Into a frame: the page's route and frame now that frame's. */
  setFrame(f: FrameDef): void;
  /** The line: dropped at a seam (true if one was built), made again once the new world is ready. */
  line: { drop(): boolean; make(): void };
}

/** The world (`world`, null if it failed), made at the start (`first`) and again at a seam (`remake`, `swap`). */
export function seamsOf(pg: Page, d: SeamDeps): {
  readonly world: World | null; readonly swapping: Promise<void> | null;
  first(scene: THREE.Scene): void; remake(r: RouteDef, at?: At): Promise<void>; settled(): Promise<void>;
  frameOfStep(i: number): { frame: FrameDef; at: At } | undefined; swap(f: FrameDef, at: At): void;
} {
  let world: World | null = null, swapping: Promise<void> | null = null;
  const fail = (e: unknown): void => {
    // (never silent: the error the checks count, and the loading screen's way out, src/boot.ts; a world that failed to
    // build once rode unseen, a long route's ground cover more than the GPU held)
    console.error('the world could not be built', e); globalThis.reportError?.(e);
  };
  /** The start's world. */
  function first(scene: THREE.Scene): void {
    try { world = d.makeWorld(pg.route); scene.add(world.group); } catch (e) { fail(e); }
  }
  /** The world made again for a route (another region's frame at a seam): the old one's squares dropped from the
   *  dressers and everything it made freed, the dressers given the new one. */
  async function remake(r: RouteDef, at?: At): Promise<void> {
    world?.dispose(); world = null;
    // (another region's terrain base, and its chunks round where the journey goes on, first: as at the start)
    if (at) await loadTerrain(r, at).catch(e => console.warn('the terrain could not be loaded', e));
    try { world = d.makeWorld(r, at?.leg); pg.scene.add(world.group); for (const x of d.dressers()) world.dress(x); } catch (e) { fail(e); }
    // (and, at a seam, the tracks round there streamed in: the line's sections are cut from them)
    const w = world; await w?.ready;
    for (let k = 0; at && w && w === world && w.behind() && k < 100; k++) await new Promise(r => setTimeout(r, 100));   // cosmetic: how often to look
  }
  /** Once the world being made now is ready (a world swapped at a seam meanwhile, the new one's). */
  async function settled(): Promise<void> { let w: World | null; do { w = world; await w?.ready; } while (w !== world); }
  /** The frame a step is drawn in, a rail step's own, a walk's or coach's the next rail step's (else the last one's);
   *  and where in it that train starts, at its first call. */
  function frameOfStep(i: number): { frame: FrameDef; at: At } | undefined {
    const steps = pg.trip.steps;
    const of = (s: (typeof steps)[number]) => { if (s.kind !== 'rail' || !s.leg.frame) return undefined; const p = s.journey.track.at(s.journey.stops[0]?.at ?? 0); return { frame: s.leg.frame, at: { x: p.x, z: p.z, leg: s.leg.id } }; };
    for (let k = i; k < steps.length; k++) { const s = steps[k]!; if (s.kind === 'rail') return of(s); }
    for (let k = i - 1; k >= 0; k--) { const s = steps[k]!; if (s.kind === 'rail') return of(s); }
    return undefined;
  }
  /** Into frame f at a seam: the world and the line made again in it, the old ones freed; the clock held until the new
   *  world is ready (at most 20 s). */
  function swap(f: FrameDef, at: At): void {
    d.setFrame(f);
    const built = d.line.drop();
    const ready = remake(pg.route, at);
    const done: Promise<void> = Promise.race([ready, new Promise<void>(r => setTimeout(r, 20000))]).then(() => { if (swapping === done) { if (built) d.line.make(); swapping = null; } });
    swapping = done;
  }
  return { get world() { return world; }, get swapping() { return swapping; }, first, remake, settled, frameOfStep, swap };
}
