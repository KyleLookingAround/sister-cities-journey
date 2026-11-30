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
import type { RailLegDef, RouteDef } from '../sim/types.ts';
import { toLatLon, toXZ } from '../sim/geo.ts';
import { BASE, Heights, TerrainLayer, type TerrainData } from './terrain.ts';
import { BuildingsLayer, decodeWorld, SQUARE, type WorldSquare } from './buildings.ts';
import type { BuildStyle } from '../sim/packs.ts';
import { townsOf } from '../sim/tier0.ts';
import { demLoaded } from './tier0/dem.ts';
import { tier0Ground } from './tier0/ground.ts';
import { sceneryFor } from './tier0/scenery.ts';
import { OsmSource } from './tier0/osm.ts';

export interface World {
  group: THREE.Group;                       // add to the scene
  heightAt(x: number, z: number): number;   // ground height, m above datum (best data loaded so far)
  railLevel(x: number, z: number): number;  // the rail top level near the line at this point, m above datum
  update(camX: number, camZ: number, dirX: number, dirZ: number): void;  // call each frame (cheap)
  ready: Promise<void>;                     // resolves when the tiles round the route's start are in
  progress(): number;                       // 0 to 1: how many of those start tiles are in (for the loading screen)
  stats(): { tiles: number; drawCalls: number; pending: number; tier0?: string; osm?: { tiles: number; failed: number; squares: number } };
  /** Something else that dresses each square as it loads and drops (the decals by the line). */
  dress(d: { add(key: string, sq: WorldSquare): void; drop(key: string): void }): void;
}

const FINE_URLS = import.meta.glob<string>('../data/terrain/fine/*.txt', { query: '?url', import: 'default', eager: true });
const WORLD_URLS = import.meta.glob<string>('../data/world/*.txt', { query: '?url', import: 'default', eager: true });
// A route abroad names its region's tiles (route.region): they're in src/data/regions/<region>/ (the same formats, made
// by tools/de-bw-terrain.mjs and tools/de-bw-world.mjs, or tools/line/). A route with none uses the Stockport tiles
// above. A region can have more tile sets in the same frame (route.tileSets: the lines tools/build-line.mjs added), each
// with its base bundled and its fine ground and squares either bundled too or hosted elsewhere: its tiles.json says
// where (url) and which there are (fine, world). Where two sets have the same tile, the region's own comes first.
const REGION_FINE = import.meta.glob<string>('../data/regions/*/terrain/fine/*.txt', { query: '?url', import: 'default', eager: true });
const REGION_WORLD = import.meta.glob<string>('../data/regions/*/world/*.txt', { query: '?url', import: 'default', eager: true });
// each set's terrain base is its own chunk, loaded before the world is made (loadTerrain), so the main script carries
// only the Stockport tiles'
const REGION_BASE = import.meta.glob<() => Promise<TerrainData>>('../data/regions/*/terrain/base.json', { import: 'default' });
const BASES = new Map<string, TerrainData>();
/** Load the terrain bases a route's world needs (its region's and its region's other sets'): await before createWorld. */
export async function loadTerrain(route: Pick<RouteDef, 'region' | 'tileSets'>): Promise<void> {
  for (const set of [route.region, ...(route.tileSets ?? [])]) {
    const f = set ? REGION_BASE[`../data/regions/${set}/terrain/base.json`] : undefined;
    if (set && f && !BASES.has(set)) BASES.set(set, await f());
  }
}
/** A hosted set's manifest (tools/line/tiles.mjs): where it is, which tiles, and the folder its world squares are in (`world` unless a pass made them again into another, as tools/line/canopy.mjs's `world-canopy`). */
export interface TileManifest { url?: string; fine: string[]; world: string[]; worldDir?: string; bytes?: number; note?: string }
const REGION_TILES = import.meta.glob<TileManifest>('../data/regions/*/tiles.json', { import: 'default', eager: true });
const keyOf = (path: string) => path.slice(path.lastIndexOf('/') + 1, -4);
const tilesOf = (g: Record<string, string>, region?: string) => new Map(Object.entries(g).filter(([p]) => !region || p.includes(`/regions/${region}/`)).map(([p, u]) => [keyOf(p), u]));
/** A set's tiles of one kind: bundled ones, else those its manifest says are hosted at its url. */
function setTiles(set: string, kind: 'fine' | 'world'): Map<string, string> {
  const bundled = tilesOf(kind === 'fine' ? REGION_FINE : REGION_WORLD, set), man = REGION_TILES[`../data/regions/${set}/tiles.json`];
  if (man?.url) for (const k of man[kind]) if (!bundled.has(k)) bundled.set(k, `${man.url.replace(/\/$/, '')}/${kind === 'fine' ? 'terrain/fine' : man.worldDir ?? 'world'}/${k}.txt`);
  return bundled;
}
/** Two sets' terrain as one: the first's where both have a tile, the rail levels of both. */
export function mergeTerrain(a: TerrainData, b: TerrainData): TerrainData {
  if (a.cell !== b.cell || a.tile !== b.tile || a.farCell !== b.farCell || a.block !== b.block || a.fineCell !== b.fineCell) throw new Error(`the terrain of ${b.route} is on another grid than ${a.route}'s`);
  return { ...a, tiles: { ...b.tiles, ...a.tiles }, near: { ...b.near, ...a.near }, rail: [...a.rail, ...b.rail], fine: [...new Set([...a.fine, ...b.fine])] };
}

const LOOK = 200;          // ms between looks round the train
const AHEAD = 300;         // m: the point the streaming is centred on, ahead of the camera in the direction of travel
const START = 700;         // m round the route's start that `ready` waits for
const FETCHES = 3;         // at once
const SKY_REACH = 7000, SKY_DROP = 9500;   // m: the skylines fetched round the camera, and forgotten beyond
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
/** Where each tile comes from: fetched from its url, or made on the spot (a skeleton line's, src/render/tier0/). */
type Source<T> = Map<string, () => Promise<T | null>>;
const fetched = (urls: Map<string, string>): Source<string> => new Map([...urls].map(([k, u]) => [k, () => fetchText(u)]));
/** A frame later, so making several tiles doesn't hold up one frame (cosmetic: when, not what). */
const soon = <T>(f: () => T): Promise<T> => new Promise(r => setTimeout(() => r(f()), 0));
/** How far (x, z) is from a box. */
const boxDist = (x: number, z: number, x0: number, z0: number, size: number) => Math.hypot(Math.max(x0 - x, 0, x - x0 - size), Math.max(z0 - z, 0, z - z0 - size));

/** The world's options: the quality; for skeleton lines (tier 0) the region's style pack at a point, and whether to
 *  fetch the map's buildings round them (src/render/tier0/osm.ts). */
export interface WorldOpts { quality: 'high' | 'low'; styleAt?: (lat: number, lon: number) => BuildStyle; osm?: boolean }

/** The rail legs drawn by rule: every one on a skeleton route, else those over skeleton lines (tier 0). */
export const ruleLegs = (route: RouteDef): RailLegDef[] => route.legs.filter((l): l is RailLegDef => l.kind === 'rail' && (route.tier === 0 || !!route.bare || l.tier === 0));

export function createWorld(route: RouteDef, opts: WorldOpts): World {
  const ruleMade = new Set<string>();
  // a skeleton route is drawn by rule throughout; a journey from tiled lines onto skeleton ones has each leg by its tier:
  // the tiles where they are, the rule-made ground and world round the skeleton legs beyond them
  const whole = route.tier === 0 || !!route.bare, legs0 = ruleLegs(route);
  const o = route.origin, region = whole ? undefined : route.region, sets = whole ? [] : (route.tileSets ?? []).filter(x => x !== region);
  let fineUrls: Source<string>, worldUrls: Source<string | WorldSquare>, base: TerrainData | undefined, info = '';
  let osm: OsmSource | null = null;
  if (!whole) {
    const fu = region ? setTiles(region, 'fine') : tilesOf(FINE_URLS), wu = region ? setTiles(region, 'world') : tilesOf(WORLD_URLS);
    base = region ? BASES.get(region) : undefined;
    if (region && !base) throw new Error(`no terrain for the region ${region}`);
    if (!region && Math.abs(o.lat - 53.40545) > 1e-6 && typeof console !== 'undefined') console.warn(`the terrain tiles are for ${BASE.route}'s frame, not ${route.id}'s`);
    for (const set of sets) {
      const b = BASES.get(set); if (!b) continue;
      base = mergeTerrain(base ?? BASE, b);
      for (const [k, u] of setTiles(set, 'fine')) if (!fu.has(k)) fu.set(k, u);
      for (const [k, u] of setTiles(set, 'world')) if (!wu.has(k)) wu.set(k, u);
    }
    fineUrls = fetched(fu); worldUrls = fetched(wu);
  } else { fineUrls = new Map(); worldUrls = new Map(); }
  if (legs0.length) {
    // skeleton legs: the ground and the world made by rule round their track (src/render/tier0/), the coarse heights
    // already in (src/boot.ts), the map's buildings fetched square by square as the train nears them; on a mixed
    // journey the tiles win where both have one, and the rule-made rail meets the built rail's level
    const built = whole ? undefined : base ?? BASE;
    const g = tier0Ground(route, demLoaded(), { legs: legs0, prior: built?.rail }), towns = townsOf({ ...route, legs: legs0 }), styles = new Map<string, BuildStyle>();
    const styleAt = (x: number, z: number): BuildStyle => {
      const k = `${Math.floor(x / 5000)}_${Math.floor(z / 5000)}`; let st = styles.get(k);
      if (!st) { const p = toLatLon(x, z, o); st = opts.styleAt?.(p.lat, p.lon) ?? {}; styles.set(k, st); }
      return st;
    };
    base = built ? mergeTerrain(built, g.data) : g.data; info = g.source;
    if (opts.osm !== false && typeof fetch !== 'undefined') { osm = new OsmSource(o, styleAt); info += '+osm'; }
    const ctx = { towns, track: g.trackDistance, styleAt }, src = osm;
    for (const k of g.fineKeys) if (!fineUrls.has(k)) fineUrls.set(k, () => soon(() => g.fineTile(k)));
    for (const k of g.squares) if (!worldUrls.has(k)) {
      worldUrls.set(k, src ? () => src.square(k).catch(() => null).then(real => sceneryFor(k, ctx, real)) : () => soon(() => sceneryFor(k, ctx)));
      ruleMade.add(k);
    }
  }
  const R = REACH[opts.quality], heights = new Heights(base, route), terrain = new TerrainLayer(heights, opts.quality);
  const squareKeys = [...worldUrls.keys()];
  // the skyline (tall buildings far off) only from built squares: a rule-made one has none, and the map's are fetched
  // only as the train nears them
  const houseStyleAt = opts.styleAt ? (x: number, z: number): BuildStyle => { const p = toLatLon(x, z, o); return opts.styleAt!(p.lat, p.lon); } : undefined;
  const buildings = new BuildingsLayer(heights, squareKeys, terrain.material, opts.quality === 'low', o, houseStyleAt);
  const group = new THREE.Group(); group.name = 'world'; group.add(terrain.group, buildings.group);
  const F = heights.fineSize;

  // ---- fine ground ----
  const fineData = new Map<string, Promise<boolean>>();
  /** A fine tile's samples, fetched once (true once they're in). */
  const loadFine = (key: string): Promise<boolean> => {
    let p = fineData.get(key);
    if (!p) {
      const load = fineUrls.get(key);
      p = load ? load().then(t => { if (t === null || !fineData.has(key)) { fineData.delete(key); return false; } heights.addFine(key, t); return true; }) : Promise.resolve(false);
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
      p = Promise.all(under.map(loadFine)).then(() => worldUrls.get(key)!()).then(t => {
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
  // on a long line only the skylines within SKY_REACH of the camera are fetched (nearest first) and those beyond SKY_DROP
  // forgotten; the camera sees 9 km
  const sqDist = (k: string) => { const [i, j] = k.split('_').map(Number) as [number, number]; return boxDist(cam.x, cam.z, i * SQUARE, j * SQUARE, SQUARE); };
  let skyLook = 0;
  const skyNext = () => {
    if (!skyQueue || skyBusy) return;
    if (++skyLook % 10 === 0) {
      skyQueue.sort((a, b) => sqDist(a) - sqDist(b));
      for (const k of [...buildings.skylines]) if (sqDist(k) > SKY_DROP) buildings.dropSkyline(k);
    }
    const key = skyQueue.find(k => !buildings.hasSkyline(k) && sqDist(k) < SKY_REACH); if (!key) return;
    skyBusy = true;
    void worldUrls.get(key)!().then(t => { skyBusy = false; if (t === null) { skyQueue = skyQueue?.filter(k => k !== key) ?? null; return; } buildings.addSkyline(key, typeof t === 'string' ? decodeWorld(key, t) : t); });
  };

  // ---- looking round ----
  let last = -Infinity, inFlight = 0, pending = 0;
  const cam = { x: 0, z: 0, dx: 0, dz: -1 };
  const look = () => {
    const fx = cam.x + cam.dx * AHEAD, fz = cam.z + cam.dz * AHEAD;
    terrain.update(cam.x, cam.z);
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
  terrain.update(cam.x, cam.z);
  const startFine = [...fineUrls.keys()].filter(k => { const [i, j] = k.split('_').map(Number) as [number, number]; return boxDist(s0.x, s0.z, i * F, j * F, F) < START; });
  const startSquares = squareKeys.filter(k => { const [i, j] = k.split('_').map(Number) as [number, number]; return boxDist(s0.x, s0.z, i * SQUARE, j * SQUARE, SQUARE) < START; });
  let startDone = 0;
  const counted = (p: Promise<unknown>) => p.then(v => { startDone++; return v; });
  const ready = Promise.all([...startFine.map(k => counted(loadFine(k))), ...startSquares.map(k => counted(loadSquare(k)))]).then(() => {
    for (const k of startFine) { const [i, j] = k.split('_').map(Number) as [number, number], dc = boxDist(cam.x, cam.z, i * F, j * F, F), s = dc < R.fine2m ? 1 : dc < R.fine4m ? 2 : 4; fineStep.set(k, s); terrain.showFine(k, s); }
    buildings.near(cam.x, cam.z, R.near, 64);
    skyQueue = squareKeys.filter(k => !ruleMade.has(k)).sort((a, b) => {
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
    progress: () => { const n = startFine.length + startSquares.length; return n ? startDone / n : 1; },
    dress(d) { dressers.push(d); },
    stats() {
      // the meshes switched on in the world (before the camera's frustum culls those out of view: about half are drawn)
      let drawCalls = 0;
      const walk = (o: THREE.Object3D) => { if (!o.visible) return; if (o instanceof THREE.Mesh && o.geometry.index?.count !== 0) drawCalls++; for (const c of o.children) walk(c); };
      walk(group);
      return { tiles: terrain.fineShown + buildings.loaded, drawCalls, pending, ...(legs0.length ? { tier0: info, ...(osm ? { osm: { ...osm.counts } } : {}) } : {}) };
    },
  };
}
