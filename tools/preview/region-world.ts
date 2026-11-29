// A dev-only adapter: src/render/world.ts's createWorld, but with a region's tiles passed in instead of the Stockport
// tiles it imports itself (src/data/terrain/ and src/data/world/). Everything else is the page's own code: the same
// Heights, TerrainLayer (src/render/terrain.ts) and BuildingsLayer (src/render/buildings.ts), the same streaming. The
// changes world.ts would need to take a region the same way are listed in docs/DATA.md (Germany, What the page needs).
import * as THREE from 'three';
import type { RouteDef } from '../../src/sim/types.ts';
import { toXZ } from '../../src/sim/geo.ts';
import { Heights, TerrainLayer, type TerrainData } from '../../src/render/terrain.ts';
import { BuildingsLayer, decodeWorld, SQUARE } from '../../src/render/buildings.ts';
import type { World } from '../../src/render/world.ts';

/** A region's tiles: its terrain's base, and the URLs of its fine terrain tiles and world squares by key "i_j". */
export interface RegionTiles { base: TerrainData; fine: Map<string, string>; world: Map<string, string> }

const LOOK = 200, AHEAD = 300, START = 700, FETCHES = 3;
const REACH = {
  high: { fineShow: 800, squareLoad: 2000, squareDrop: 2800, near: 650 },
  low: { fineShow: 750, squareLoad: 1300, squareDrop: 1900, near: 420 },
};
async function fetchText(url: string): Promise<string | null> {
  try { const res = await fetch(url); return res.ok ? await res.text() : null; } catch { return null; }
}
const boxDist = (x: number, z: number, x0: number, z0: number, size: number) => Math.hypot(Math.max(x0 - x, 0, x - x0 - size), Math.max(z0 - z, 0, z - z0 - size));

/** createWorld (src/render/world.ts) with the tiles as a parameter; the body is world.ts's. */
export function createRegionWorld(route: RouteDef, opts: { quality: 'high' | 'low' }, tiles: RegionTiles): World {
  const o = route.origin, fineUrls = tiles.fine, worldUrls = tiles.world;
  const R = REACH[opts.quality], heights = new Heights(tiles.base, route), terrain = new TerrainLayer(heights, opts.quality);
  const squareKeys = [...worldUrls.keys()];
  const buildings = new BuildingsLayer(heights, squareKeys, terrain.material, opts.quality === 'low', o);
  const group = new THREE.Group(); group.name = 'world'; group.add(terrain.group, buildings.group);
  const F = heights.fineSize;
  const fineData = new Map<string, Promise<boolean>>();
  const loadFine = (key: string): Promise<boolean> => {
    let p = fineData.get(key);
    if (!p) {
      const url = fineUrls.get(key);
      p = url ? fetchText(url).then(t => { if (t === null || !fineData.has(key)) { fineData.delete(key); return false; } heights.addFine(key, t); return true; }) : Promise.resolve(false);
      fineData.set(key, p);
    }
    return p;
  };
  const dropFine = (key: string) => { terrain.hideFine(key); heights.dropFine(key); fineData.delete(key); };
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
        buildings.add(key, t);
      });
      squares.set(key, p);
    }
    return p;
  };
  const dropSquare = (key: string) => { buildings.drop(key); squares.delete(key); };
  let skyQueue: string[] | null = null, skyBusy = false;
  const skyNext = () => {
    if (!skyQueue || skyBusy) return;
    const key = skyQueue.find(k => !buildings.hasSkyline(k)); if (!key) { skyQueue = null; return; }
    skyBusy = true;
    void fetchText(worldUrls.get(key)!).then(t => { skyBusy = false; if (t === null) { skyQueue = skyQueue?.filter(k => k !== key) ?? null; return; } buildings.addSkyline(key, decodeWorld(key, t)); });
  };
  let last = -Infinity, inFlight = 0;
  const cam = { x: 0, z: 0, dx: 0, dz: -1 };
  const look = () => {
    const fx = cam.x + cam.dx * AHEAD, fz = cam.z + cam.dz * AHEAD;
    const fineWant: [string, number][] = [];
    for (const key of fineUrls.keys()) {
      const [i, j] = key.split('_').map(Number) as [number, number], d = boxDist(fx, fz, i * F, j * F, F);
      if (d < R.fineShow) fineWant.push([key, d]);
      else if (d > R.fineShow + 200) terrain.hideFine(key);
      if (d > R.squareDrop && fineData.has(key)) dropFine(key);
    }
    fineWant.sort((a, b) => a[1] - b[1]);
    for (const [key] of fineWant) {
      if (heights.fine.has(key)) terrain.showFine(key);
      else if (!fineData.has(key) && inFlight < FETCHES) { inFlight++; void loadFine(key).then(ok => { inFlight--; if (ok) last = -Infinity; }); }
    }
    const sqWant: [string, number][] = [];
    for (const key of squareKeys) {
      const [i, j] = key.split('_').map(Number) as [number, number], d = boxDist(fx, fz, i * SQUARE, j * SQUARE, SQUARE);
      if (d < R.squareLoad) sqWant.push([key, d]); else if (d > R.squareDrop && squares.has(key)) dropSquare(key);
    }
    sqWant.sort((a, b) => a[1] - b[1]);
    for (const [key] of sqWant) if (!squares.has(key) && inFlight < FETCHES) { inFlight++; void loadSquare(key).then(() => { inFlight--; last = -Infinity; }); }
    buildings.near(cam.x, cam.z, R.near);
    if (inFlight === 0) skyNext();
  };
  const leg = route.legs.find(l => l.kind === 'rail');
  const first = leg && leg.kind === 'rail' ? leg.track : [];
  const s0 = first[0] ? toXZ(first[0][0], first[0][1], o) : { x: 0, z: 0 }, s1 = first[1] ? toXZ(first[1][0], first[1][1], o) : { x: s0.x, z: s0.z - 1 };
  const L0 = Math.hypot(s1.x - s0.x, s1.z - s0.z) || 1;
  cam.x = s0.x; cam.z = s0.z; cam.dx = (s1.x - s0.x) / L0; cam.dz = (s1.z - s0.z) / L0;
  const startFine = [...fineUrls.keys()].filter(k => { const [i, j] = k.split('_').map(Number) as [number, number]; return boxDist(s0.x, s0.z, i * F, j * F, F) < START; });
  const startSquares = squareKeys.filter(k => { const [i, j] = k.split('_').map(Number) as [number, number]; return boxDist(s0.x, s0.z, i * SQUARE, j * SQUARE, SQUARE) < START; });
  const ready = Promise.all([...startFine.map(loadFine), ...startSquares.map(loadSquare)]).then(() => {
    for (const k of startFine) terrain.showFine(k);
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
      const now = performance.now(); if (now - last < LOOK) return; last = now;
      look();
    },
    ready,
    stats() {
      let drawCalls = 0;
      const walk = (ob: THREE.Object3D) => { if (!ob.visible) return; if (ob instanceof THREE.Mesh && ob.geometry.index?.count !== 0) drawCalls++; for (const c of ob.children) walk(c); };
      walk(group);
      return { tiles: terrain.fineShown + buildings.loaded, drawCalls };
    },
  };
}
