// The line for the route as drawn now (src/render/line/line.ts): built once the start's tiles are in, its sections built
// round the camera and dropped far off a few times a second, the stations' shelters dressed with posters as they come,
// and dropped whole at a frame seam (docs/decisions/ADR-2026-12-06-frame-seams.md). Read from the page's live parts.
import type * as THREE from 'three';
import type { RouteDef } from '../sim/types.ts';
import { buildLine, updateLine, FIRST_REACH } from '../render/line/line.ts';
import { shelterAdverts, type DecalAtlas, type Decor } from '../render/art/decals.ts';
import { oneSetOfStations } from './startup.ts';
import type { Page } from './page.ts';

/** What the line needs from the page besides its live parts. */
export interface LineDeps {
  decor: Decor;
  atlas: DecalAtlas;
  /** The route's line as drawn now (with frames, only the rail legs measured in the frame drawn). */
  lineRoute(r: RouteDef): RouteDef;
}

/** The line: `make` builds it, `tick` streams its sections, `drop` frees it (true if one was built). */
export function lineOf(pg: Page, d: LineDeps): { make(): void; tick(x: number, z: number, dt: number, all?: boolean, reach?: number): void; stale(): void; drop(): boolean; readonly root: THREE.Group | null } {
  /** The line for the route as drawn now (src/render/line/line.ts), its sections round the camera (all it can see) built at
   *  once, with the rail's level as it is, before the start screen. */
  function makeLine(): void {
    try { const line = oneSetOfStations(buildLine(d.lineRoute(pg.route), pg.ground, { decor: d.decor, atlas: d.atlas }, { whole: !!(window as { __lineWhole?: boolean }).__lineWhole })); pg.scene.add(line); dressShelters(line); pg.culler.scan(line); lineRoot = line; lineTick(pg.camera.position.x, pg.camera.position.z, 1, true, FIRST_REACH, true); } catch (e) { console.warn('the line could not be built', e); }
  }
  /** The stations' glass shelters' adshel posters (src/render/line/stations.ts records each shelter's frame on its station group's
   *  userData.stops), once a group, as the line's sections are built. */
  function dressShelters(g: THREE.Object3D): void {
    g.traverse(o => { if (o.userData.stops?.length && !o.userData.dressed && o.name.startsWith('station:')) { o.userData.dressed = true; try { shelterAdverts(o as THREE.Group, d.decor, d.atlas, pg.route.origin); } catch (e) { console.warn('the shelters could not be dressed', e); } } });
  }
  /** A long leg's sections built round the camera and dropped far off (src/render/line/line.ts, updateLine), a few times a
   *  second; the sections left to build are the world's pending too (window.__lineWaiting, for the checks). */
  let lineRoot: THREE.Group | null = null, lineAcc = 1;
  function lineTick(x: number, z: number, dt: number, all = false, reach?: number, now = false): void {
    lineAcc += dt; if (!lineRoot || (lineAcc < 0.2 && !all)) return; lineAcc = 0;
    const w = window as unknown as { __lineWaiting?: number; __lineBuilt?: number };
    w.__lineWaiting = updateLine(lineRoot, x, z, g => { dressShelters(g); pg.culler.scan(g); }, g => pg.culler.forget(g), all, reach, now);
    // (the most built of any one leg: the ways overlap, a joined leg over its parts' track, each track drawn once)
    const per = new Map<unknown, number>(); for (const s of (lineRoot.userData.sections ?? []) as { group: unknown; parent: unknown }[]) if (s.group) per.set(s.parent, (per.get(s.parent) ?? 0) + 1);
    w.__lineBuilt = Math.max(0, ...per.values());
  }
  /** After a jump along the journey: the sections left to build counted again at the next frame, where the camera has
   *  gone, and till then at least one (a check reading window.__lineWaiting straight after a jump read the count from
   *  before it, 0 at the old place, and looked before the sections at the new one were built: the express to Stockport,
   *  16 December). */
  function stale(): void {
    lineAcc = 1;
    if (lineRoot?.userData.sections?.length) { const w = window as unknown as { __lineWaiting?: number }; w.__lineWaiting = Math.max(1, w.__lineWaiting ?? 0); }
  }
  /** The line freed (at a seam, before the world is made again in the new frame). */
  function drop(): boolean {
    const old = lineRoot; lineRoot = null;
    if (old) { pg.culler.forget(old); old.removeFromParent(); old.traverse(o => { (o as THREE.Mesh).geometry?.dispose(); }); }
    return !!old;
  }
  return { make: makeLine, tick: lineTick, stale, drop, get root() { return lineRoot; } };
}
