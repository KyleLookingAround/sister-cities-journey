// The start's steps that need nothing of the journey's state: its marks (for the checks and tools/loadtime.mjs), the
// scene's shaders compiled before the first frame, each station drawn once a route, the wait for the start screen's
// first frames, and the next journeys' starts fetched while the player chooses (docs/DESIGN.md, Loading).
import type * as THREE from 'three';
import { NET, prefetchStart } from '../app/network.ts';
import { prefetchTerrain } from '../render/world.ts';
import { toXZ } from '../sim/geo.ts';

/** When each step of the start came (ms since the page began), for the checks and tools/loadtime.mjs: made now, with
 *  the world's mark; the function returned marks each step's first time. */
export function startMarks(): (k: string) => void {
  const marks: Record<string, number> = ((window as unknown as { __marks?: Record<string, number> }).__marks = { world: Math.round(performance.now()) });
  return (k: string) => {
    if (marks[k] !== undefined) return; marks[k] = Math.round(performance.now());
    // (tools/loadtime.mjs: a request marking the moment, so what was asked for before it can be counted exactly)
    if ((window as { __markRequests?: boolean }).__markRequests) void fetch(`mark-${k}`).catch(() => null);
  };
}

/** The scene's shaders compiled, waiting for each to be ready (three's compileAsync, but a material disposed while it
 *  waits, as the world streams on a long journey, is let go rather than read: three's own throws in its timer). */
export const compiled = (renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): Promise<void> => new Promise<void>(done => {
  let left: Set<THREE.Material>;
  try { left = renderer.compile(scene, camera) as unknown as Set<THREE.Material>; } catch { done(); return; }
  const check = (): void => {
    for (const m of left) { const p = (renderer.properties.get(m) as { currentProgram?: { isReady(): boolean } }).currentProgram; if (!p || p.isReady()) left.delete(m); }
    if (!left.size) done(); else setTimeout(check, 10);   // cosmetic: how often to look
  };
  check();
});

/** Each station is drawn once a route, by the first rail leg whose tracks reach it (src/render/line/stations.ts,
 *  stationsDrawn), so every leg's set is its own stations: an empty set is all that goes (keeping only the first leg's
 *  set lost the journey's own stations whenever another line's leg came first: Piccadilly to Stockport had none). */
export function oneSetOfStations(line: THREE.Group): THREE.Group {
  const sets = line.children.flatMap(leg => leg.children.filter(c => c.name === 'stations'));
  for (const s of sets) if (!s.children.length) s.removeFromParent();
  return line;
}

/** After the start screen has drawn a few frames and a moment more (the background's parsing would hold up its first). */
export function afterFrames(f: () => void, n = 3): void { if (n > 0) requestAnimationFrame(() => afterFrames(f, n - 1)); else setTimeout(f, 1000); }   // cosmetic: when, not what

type Trip = { from: string; to: string };
/** While the player chooses, the starts of the journeys they're likeliest to pick next (the Daily journey, the one
 *  ridden before this), fetched an idle moment at a time into the device's cache (docs/DESIGN.md, Loading); not when
 *  the browser asks to save data. */
export async function prefetchOthers(daily: Trip | null | undefined, recent: Trip[], journey: Trip): Promise<void> {
  if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
  const next = [...(daily ? [daily] : []), ...recent].filter((c, i, all) => !(c.from === journey.from && c.to === journey.to) && all.findIndex(x => x.from === c.from && x.to === c.to) === i).slice(0, 2);
  for (const c of next) {
    const got = await prefetchStart({ from: c.from, to: c.to }); if (!got) continue;
    const r = NET.regions[NET.places[c.from]?.region ?? '']; if (!r || r.tier === 0 || r.bare) continue;
    const sets = [...new Set([...(r.tiles ? [r.tiles] : []), ...got.corridors.map(id => NET.corridors[id]?.tiles).filter((x): x is string => !!x && !!r.more?.includes(x))])];
    const idle = () => Promise.resolve();
    await prefetchTerrain(sets, toXZ(got.at[0], got.at[1], r.origin), idle);
  }
  Object.assign(window, { __prefetched: next.map(c => `${c.from}>${c.to}`) }); dispatchEvent(new Event('window-seat-prefetched'));
}
