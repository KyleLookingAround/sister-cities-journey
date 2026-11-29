// The world round the line: the real ground (src/render/terrain.ts) and the real buildings, trees, hedges and cover
// (src/render/buildings.ts), streamed round the train. The page makes one with createWorld, adds its group to the scene
// and calls update() each frame with the camera; everything is real: x east and z south of the route's origin, y metres
// above Ordnance Datum (docs/DATA.md says where it all comes from).
// - Fine ground (2 m) is fetched within FINE_SHOW of a point a little ahead of the train and drawn there; kilometre
//   squares of buildings within SQUARE_LOAD of it, each once the fine ground under it is in (so its buildings stand on
//   the ground as drawn); both dropped once well behind. Their chunks are drawn in full within NEAR of the camera.
// - Once the start is in, every square's skyline is fetched in the background, nearest first, for the horizon.
// - update() is cheap: it looks again only every LOOK ms, and fetches a few tiles at a time.
import * as THREE from 'three';
import type { RouteDef } from '../sim/types.ts';
import { toXZ } from '../sim/geo.ts';
import { BASE, Heights, TerrainLayer, type TerrainData } from './terrain.ts';
import { BuildingsLayer, decodeWorld, SQUARE, type WorldSquare } from './buildings.ts';

export interface World {
  group: THREE.Group;                       // add to the scene
  heightAt(x: number, z: number): number;   // ground height, m above datum (best data loaded so far)
  railLevel(x: number, z: number): number;  // the rail top level near the line at this point, m above datum
  update(camX: number, camZ: number, dirX: number, dirZ: number): void;  // call each frame (cheap)
  ready: Promise<void>;                     // resolves when the tiles round the route's start are in
  stats(): { tiles: number; drawCalls: number; pending: number };
  /** Something else that dresses each square as it loads and drops (the decals by the line). */
  dress(d: { add(key: string, sq: WorldSquare): void; drop(key: string): void }): void;
}

const FINE_URLS = import.meta.glob<string>('../data/terrain/fine/*.txt', { query: '?url', import: 'default', eager: true });
const WORLD_URLS = import.meta.glob<string>('../data/world/*.txt', { query: '?url', import: 'default', eager: true });
// A route abroad names its region (route.region): its tiles are in src/data/regions/<region>/ (the same formats, made
// by tools/de-bw-terrain.mjs and tools/de-bw-world.mjs). A route with none uses the Stockport tiles above.
const REGION_FINE = import.meta.glob<string>('../data/regions/*/terrain/fine/*.txt', { query: '?url', import: 'default', eager: true });
const REGION_WORLD = import.meta.glob<string>('../data/regions/*/world/*.txt', { query: '?url', import: 'default', eager: true });
const REGION_BASE = import.meta.glob<TerrainData>('../data/regions/*/terrain/base.json', { import: 'default', eager: true });
const keyOf = (path: string) => path.slice(path.lastIndexOf('/') + 1, -4);
const tilesOf = (g: Record<string, string>, region?: string) => new Map(Object.entries(g).filter(([p]) => !region || p.includes(`/regions/${region}/`)).map(([p, u]) => [keyOf(p), u]));

const LOOK = 200;          // ms between looks round the train
const AHEAD = 300;         // m: the point the streaming is centred on, ahead of the camera in the direction of travel
const START = 700;         // m round the route's start that `ready` waits for
const FETCHES = 3;         // at once
/** The reaches, m from the point ahead: fine ground drawn, squares loaded; and from the camera: the fine ground at every
 * 2 m (beyond, every 4 m, then every 8 m), chunks of buildings drawn in full. Beyond a few hundred metres the 2 m ground and the
 * buildings' full detail are under a pixel, so they stop there (docs/reviews/perf-2026-11-29.md). */
const REACH = {
  high: { fineShow: 950, fine2m: 220, fine4m: 600, squareLoad: 2000, squareDrop: 2800, near: 400 },
  low: { fineShow: 850, fine2m: 200, fine4m: 450, squareLoad: 1300, squareDrop: 1900, near: 420 },
};

async function fetchText(url: string): Promise<string | null> {
  try { const res = await fetch(url); return res.ok ? await res.text() : null; } catch { return null; }
}
/** How far (x, z) is from a box. */
const boxDist = (x: number, z: number, x0: number, z0: number, size: number) => Math.hypot(Math.max(x0 - x, 0, x - x0 - size), Math.max(z0 - z, 0, z - z0 - size));

export function createWorld(route: RouteDef, opts: { quality: 'high' | 'low' }): World {
  const o = route.origin, region = route.region;
  const fineUrls = region ? tilesOf(REGION_FINE, region) : tilesOf(FINE_URLS), worldUrls = region ? tilesOf(REGION_WORLD, region) : tilesOf(WORLD_URLS);
  const base = region ? REGION_BASE[`../data/regions/${region}/terrain/base.json`] : undefined;
  if (region && !base) throw new Error(`no terrain for the region ${region}`);
  if (!region && Math.abs(o.lat - 53.40545) > 1e-6 && typeof console !== 'undefined') console.warn(`the terrain tiles are for ${BASE.route}'s frame, not ${route.id}'s`);
  const R = REACH[opts.quality], heights = new Heights(base, route), terrain = new TerrainLayer(heights, opts.quality);
  const squareKeys = [...worldUrls.keys()];
  const buildings = new BuildingsLayer(heights, squareKeys, terrain.material, opts.quality === 'low', o);
  const group = new THREE.Group(); group.name = 'world'; group.add(terrain.group, buildings.group);
  const F = heights.fineSize;

  // ---- fine ground ----
  const fineData = new Map<string, Promise<boolean>>();
  /** A fine tile's samples, fetched once (true once they're in). */
  const loadFine = (key: string): Promise<boolean> => {
    let p = fineData.get(key);
    if (!p) {
      const url = fineUrls.get(key);
      p = url ? fetchText(url).then(t => { if (t === null || !fineData.has(key)) { fineData.delete(key); return false; } heights.addFine(key, t); return true; }) : Promise.resolve(false);
      fineData.set(key, p);
    }
    return p;
  };
  const fineStep = new Map<string, number>();
  const dropFine = (key: string) => { terrain.hideFine(key); fineStep.delete(key); heights.dropFine(key); fineData.delete(key); };

  // ---- squares ----
  const dressers: { add(key: string, sq: WorldSquare): void; drop(key: string): void }[] = [];
  const squares = new Map<string, Promise<void>>();
  const loadSquare = (key: string): Promise<void> => {
    let p = squares.get(key);
    if (!p) {
      const [i, j] = key.split('_').map(Number) as [number, number];
      const under: string[] = [];
      for (let a = Math.floor(i * SQUARE / F); a <= Math.floor(((i + 1) * SQUARE - 0.01) / F); a++) for (let b = Math.floor(j * SQUARE / F); b <= Math.floor(((j + 1) * SQUARE - 0.01) / F); b++) if (fineUrls.has(`${a}_${b}`)) under.push(`${a}_${b}`);
      p = Promise.all(under.map(loadFine)).then(() => fetchText(worldUrls.get(key)!)).then(t => {
        if (!squares.has(key)) return;
        if (t === null) { squares.delete(key); return; }
        const sq = buildings.add(key, t); if (sq) for (const d of dressers) d.add(key, sq);
      });
      squares.set(key, p);
    }
    return p;
  };
  const dropSquare = (key: string) => { buildings.drop(key); squares.delete(key); for (const d of dressers) d.drop(key); };

  // ---- the skyline, in the background ----
  let skyQueue: string[] | null = null, skyBusy = false;
  const skyNext = () => {
    if (!skyQueue || skyBusy) return;
    const key = skyQueue.find(k => !buildings.hasSkyline(k)); if (!key) { skyQueue = null; return; }
    skyBusy = true;
    void fetchText(worldUrls.get(key)!).then(t => { skyBusy = false; if (t === null) { skyQueue = skyQueue?.filter(k => k !== key) ?? null; return; } buildings.addSkyline(key, decodeWorld(key, t)); });
  };

  // ---- looking round ----
  let last = -Infinity, inFlight = 0, pending = 0;
  const cam = { x: 0, z: 0, dx: 0, dz: -1 };
  const look = () => {
    const fx = cam.x + cam.dx * AHEAD, fz = cam.z + cam.dz * AHEAD;
    // fine ground: drawn near, its data kept while a square might still want it
    const fineWant: [string, number][] = [];
    for (const key of fineUrls.keys()) {
      const [i, j] = key.split('_').map(Number) as [number, number], d = boxDist(fx, fz, i * F, j * F, F);
      if (d < R.fineShow) fineWant.push([key, d]);
      else if (d > R.fineShow + 200) { terrain.hideFine(key); fineStep.delete(key); }
      if (d > R.squareDrop && fineData.has(key)) dropFine(key);
    }
    fineWant.sort((a, b) => a[1] - b[1]);
    for (const [key] of fineWant) {
      if (heights.fine.has(key)) {
        // every 2 m near the camera, every 4 m further off (a little slack either way, so a tile doesn't flicker between)
        const [i, j] = key.split('_').map(Number) as [number, number], dc = boxDist(cam.x, cam.z, i * F, j * F, F), was = fineStep.get(key);
        const step = dc < R.fine2m - (was === 2 ? 40 : 0) || (was === 1 && dc < R.fine2m + 60) ? 1
          : dc < R.fine4m - (was === 4 ? 40 : 0) || (was === 2 && dc < R.fine4m + 60) ? 2 : 4;
        fineStep.set(key, step); terrain.showFine(key, step);
      }
      else if (!fineData.has(key) && inFlight < FETCHES) { inFlight++; void loadFine(key).then(ok => { inFlight--; if (ok) last = -Infinity; }); }
    }
    // squares
    const sqWant: [string, number][] = [];
    for (const key of squareKeys) {
      const [i, j] = key.split('_').map(Number) as [number, number], d = boxDist(fx, fz, i * SQUARE, j * SQUARE, SQUARE);
      if (d < R.squareLoad) sqWant.push([key, d]); else if (d > R.squareDrop && squares.has(key)) dropSquare(key);
    }
    sqWant.sort((a, b) => a[1] - b[1]);
    for (const [key] of sqWant) if (!squares.has(key) && inFlight < FETCHES) { inFlight++; void loadSquare(key).then(() => { inFlight--; last = -Infinity; }); }
    // what's still wanted round here and not yet in (for the checks and tools: the world has settled at 0)
    pending = inFlight + fineWant.filter(([k]) => !heights.fine.has(k)).length + sqWant.filter(([k]) => !buildings.has(k)).length;
    buildings.near(cam.x, cam.z, R.near);
    if (inFlight === 0) skyNext();
  };

  // ---- the start ----
  const leg = route.legs.find(l => l.kind === 'rail');
  const first = leg && leg.kind === 'rail' ? leg.track : [];
  const s0 = first[0] ? toXZ(first[0][0], first[0][1], o) : { x: 0, z: 0 }, s1 = first[1] ? toXZ(first[1][0], first[1][1], o) : { x: s0.x, z: s0.z - 1 };
  const L0 = Math.hypot(s1.x - s0.x, s1.z - s0.z) || 1;
  cam.x = s0.x; cam.z = s0.z; cam.dx = (s1.x - s0.x) / L0; cam.dz = (s1.z - s0.z) / L0;
  const startFine = [...fineUrls.keys()].filter(k => { const [i, j] = k.split('_').map(Number) as [number, number]; return boxDist(s0.x, s0.z, i * F, j * F, F) < START; });
  const startSquares = squareKeys.filter(k => { const [i, j] = k.split('_').map(Number) as [number, number]; return boxDist(s0.x, s0.z, i * SQUARE, j * SQUARE, SQUARE) < START; });
  const ready = Promise.all([...startFine.map(loadFine), ...startSquares.map(loadSquare)]).then(() => {
    for (const k of startFine) { const [i, j] = k.split('_').map(Number) as [number, number], dc = boxDist(cam.x, cam.z, i * F, j * F, F), s = dc < R.fine2m ? 1 : dc < R.fine4m ? 2 : 4; fineStep.set(k, s); terrain.showFine(k, s); }
    buildings.near(cam.x, cam.z, R.near, 64);
    skyQueue = [...squareKeys].sort((a, b) => {
      const d = (k: string) => { const [i, j] = k.split('_').map(Number) as [number, number]; return Math.hypot((i + 0.5) * SQUARE - s0.x, (j + 0.5) * SQUARE - s0.z); };
      return d(a) - d(b);
    });
    last = -Infinity;
  });

  return {
    group,
    heightAt: (x, z) => heights.heightAt(x, z),
    railLevel: (x, z) => heights.rail.level(x, z),
    update(camX, camZ, dirX, dirZ) {
      cam.x = camX; cam.z = camZ;
      const L = Math.hypot(dirX, dirZ); if (L > 1e-6) { cam.dx = dirX / L; cam.dz = dirZ / L; }
      const now = performance.now(); if (now - last < LOOK) return; last = now;   // cosmetic: when to look again
      look();
    },
    ready,
    dress(d) { dressers.push(d); },
    stats() {
      // the meshes switched on in the world (before the camera's frustum culls those out of view: about half are drawn)
      let drawCalls = 0;
      const walk = (o: THREE.Object3D) => { if (!o.visible) return; if (o instanceof THREE.Mesh && o.geometry.index?.count !== 0) drawCalls++; for (const c of o.children) walk(c); };
      walk(group);
      return { tiles: terrain.fineShown + buildings.loaded, drawCalls, pending };
    },
  };
}
