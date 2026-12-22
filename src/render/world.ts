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
import { shapedPoints } from './line/landmark-shapes.ts';
import type { RailLegDef, RouteDef } from '../sim/types.ts';
import { toLatLon, toXZ } from '../sim/geo.ts';
import { bareIn, bareIndex, type BareIndex } from './world/bare.ts';
import { deviceFine } from './device/fine.ts';
import { deviceSquares, trackDistance, type SquarePack } from './device/square.ts';
import { OvertureSource } from './device/overture.ts';
import { Heights, TerrainLayer, type TerrainData } from './terrain.ts';
import { BuildingsLayer, decodeWorld, SQUARE, type WorldSquare } from './buildings.ts';
import type { BuildStyle } from '../sim/packs.ts';
import { townsOf } from '../sim/tier0.ts';
import { demLoaded } from './tier0/dem.ts';
import { Tier0Stream } from './tier0/stream.ts';
import { sceneryFor, stationBuildings } from './tier0/scenery.ts';
import { OsmSource } from './tier0/osm.ts';
import { TrackAhead } from './view/ahead.ts';
import { retrying } from '../app/retry.ts';
import { hostedText } from './world/hosted.ts';

export interface World {
  group: THREE.Group;                       // add to the scene
  heightAt(x: number, z: number): number;   // ground height, m above datum (best data loaded so far)
  /** The rail top level near the line at this point, m above datum: the nearest rail in so far, however far; with
   *  `reach`, NaN where none in yet is within that many metres (RailLine.level). */
  railLevel(x: number, z: number, reach?: number): number;
  update(camX: number, camZ: number, dirX: number, dirZ: number): void;  // call each frame (cheap)
  ready: Promise<void>;                     // resolves when the tiles round the route's start are in
  /** How far ahead along the line to stream, m: the page sets it from the speed and the rate (docs/DESIGN.md, Loading). */
  setAhead(m: number): void;
  /** Whether what the ground round the camera needs is still on its way (the page holds the fast-forward till it's in). */
  behind(): boolean;
  /** Whether the rail's level in a box (x0, z0, x1, z1) is in, every streamed base chunk under it (asked for if not): a
   *  line's section waits for it, or its viaducts and bridges stand at a level the rail streamed in later moves off. */
  railIn(x0: number, z0: number, x1: number, z1: number): boolean;
  /** Whether nothing grows at (x, z): water, the sea or a beach in a loaded square's cover (classes a, u and n, an
   *  island's l cut out of the sea), else the terrain base's sea; for the lineside's bushes and the like. */
  bareAt(x: number, z: number): boolean;
  /** More of the legs' tracks streamed in: carved into the ground as they are. */
  addTracks(pieces: { points: [number, number][]; tunnel?: boolean; bridge?: boolean }[]): void;
  /** The world squares drawn now (for the checks). */
  drawn(): string[];
  /** Every tree's base (x, y, z) within r m of (x, z), as placed (for the checks). */
  treeBases(x: number, z: number, r: number): number[];
  /** The ground at a point as it's drawn now (src/render/terrain.ts, TerrainLayer.drawnAt). */
  drawnAt(x: number, z: number): number;
  progress(): number;                       // 0 to 1: how many of those start tiles are in (for the loading screen)
  stats(): { tiles: number; drawCalls: number; pending: number; waiting?: Record<string, number>; tier0?: string; stretches?: { made: number; total: number; heights: number }; chunks?: { in: number; asked: number }; osm?: { tiles: number; failed: number; squares: number } };
  /** Something else that dresses each square as it loads and drops (the decals by the line). */
  dress(d: { add(key: string, sq: WorldSquare): void; drop(key: string): void }): void;
  /** Everything it made freed (geometries, materials, textures) and its fetches' answers ignored, for a world made again in
   *  another frame at a seam (docs/decisions/ADR-2026-12-06-frame-seams.md). Take its group out of the scene first. */
  dispose(): void;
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
// each set's terrain base is streamed (docs/DESIGN.md, Loading): a small index of its own (vite.config.ts, chunkedBases)
// and a chunk per 8 km square of the frame, those round the start loaded before the world is made (loadTerrain), the
// rest as the train nears them (createWorld's look); so the main script carries only the Stockport tiles'
type BasePart = Pick<TerrainData, 'tiles' | 'near' | 'rail' | 'sea'>;
interface ChunkedBase { meta: TerrainData; size: number; chunks: Record<string, string | (() => Promise<BasePart>)> }
const REGION_BASE = import.meta.glob('../data/regions/*/terrain/base.json', { query: '?chunked', import: 'default' }) as Record<string, () => Promise<ChunkedBase>>;
const BASES = new Map<string, ChunkedBase>();
/** The chunks of each set's base in (or on their way), by set and chunk. */
const PARTS = new Map<string, Map<string, Promise<BasePart | null>>>();
const fetchJson = async <T>(url: string): Promise<T> => { const r = await fetch(url); if (!r.ok) throw new Error(`${r.status} ${url}`); return await r.json() as T; };
/** One chunk of a set's base, fetched once (tried again on failure). */
function basePart(set: string, key: string): Promise<BasePart | null> {
  let m = PARTS.get(set); if (!m) { m = new Map(); PARTS.set(set, m); }
  let p = m.get(key);
  if (!p) {
    const c = BASES.get(set)?.chunks[key];
    p = c ? retrying(() => (typeof c === 'string' ? fetchJson<BasePart>(c) : c()), 4, 800, `terrain ${set} ${key}`) : Promise.resolve(null);
    m.set(key, p); void p.then(v => { if (!v) m!.delete(key); });
  }
  return p;
}
const START_BASE = 12000;   // m round the start: the base's chunks loaded before the world is made
const TRACK_REACH = 6000, TRACK_HOLD = 4000;   // m: the tracks asked for round each point ahead, and those the camera must have (the line's sections build within 3.2 km)
/** m round a line's section whose base chunks it waits for (the rail's nearest point can lie a little beyond it). */
const RAIL_PAD = 300;
/** m the camera moves between two looks that counts as a jump (a step, a chosen moment), not a ride: more than the
 *  fastest ride covers in a slow look (16 times on a phone at a frame a second is under 1.5 km). */
const JUMP = 3000;
const BASE_REACH = 12000, BASE_HOLD = 7000, BASE_AHEAD = 4500;   // m: chunks asked for round the camera, those it must have, and round each point ahead
/** ms before a base chunk given up after its tries is asked for again. */
const GIVEN_UP_RETRY = 60000;
/** The chunks of a set within `reach` m of (x, z). */
const chunksNear = (b: ChunkedBase, x: number, z: number, reach: number): string[] => Object.keys(b.chunks).filter(k => {
  const [i, j] = k.split('_').map(Number) as [number, number]; return boxDist(x, z, i * b.size, j * b.size, b.size) < reach;
});
/** Load the terrain bases a route's world needs (its region's and its other sets'): their manifests, their indexes and
 *  the chunks round the start (at (x, z) in the route's frame); await before createWorld. The rest stream in as the train goes. */
export async function loadTerrain(route: Pick<RouteDef, 'region' | 'tileSets' | 'tier' | 'bare'>, at: { x: number; z: number } = { x: 0, z: 0 }): Promise<void> {
  const sets = [route.region, ...(route.tileSets ?? [])].filter((x): x is string => !!x);
  // (a route with no region of its own, not drawn wholly by rule, stands on the first slice's base)
  if (!route.region && route.tier !== 0 && !route.bare && !FIRST) FIRST = await retrying(() => import('./terrain-first.ts').then(m => m.BASE));
  await Promise.all(sets.map(async set => {
    const f = REGION_BASE[`../data/regions/${set}/terrain/base.json`];
    await Promise.all([loadManifest(set), f && !BASES.has(set) ? retrying(f).then(b => { if (b) BASES.set(set, b); }) : null]);
    const b = BASES.get(set); if (!b) return;
    await Promise.all(chunksNear(b, at.x, at.z, START_BASE).map(k => basePart(set, k)));
  }));
}
/** Fetch the chunks of these sets' bases within START_BASE of (x, z), for another journey's start (the device's cache
 *  keeps them, public/sw.js), together once the page is idle: nothing is kept here. */
export async function prefetchTerrain(sets: string[], at: { x: number; z: number }, idle: () => Promise<void>): Promise<void> {
  for (const set of sets) {
    const t = REGION_TILES[`../data/regions/${set}/tiles.json`]; if (t) await retrying(t, 2);
    const f = REGION_BASE[`../data/regions/${set}/terrain/base.json`]; if (!f) continue;
    await idle(); const b = BASES.get(set) ?? await retrying(f, 2); if (!b) continue;
    await Promise.all(chunksNear(b, at.x, at.z, START_BASE).map(k => b.chunks[k]).filter(c => !!c).map(c => retrying<unknown>(() => (typeof c === 'string' ? fetch(c) : c!()), 2)));
  }
}
/** A hosted set's manifest (tools/line/tiles.mjs): where it is, which tiles, and the folder its world squares are in (`world` unless a pass made them again into another, as tools/line/canopy.mjs's `world-canopy`). */
export interface TileManifest { url?: string; fine: string[]; world: string[]; worldDir?: string; bytes?: number; note?: string;
  /** 'device': its fine terrain made on the device from the open heights (src/render/device/fine.ts,
   *  docs/decisions/ADR-2026-12-06-world-on-device.md, stage C) instead of fetched from `url`, the hosted folder kept. */
  fineSource?: 'device';
  /** Once its hosted fine tiles were removed where the device makes them (tools/line/retire-fine.mjs): the keys still
   *  hosted, where the device has nothing that fine. */
  fineHosted?: string[];
  /** 'device': its world squares made on the device (src/render/device/square.ts, stage E) from the open map and its
   *  detail pack (tools/line/detail-pack.mjs, at `url`/detail/<key>.json), the hosted square where the map fails. */
  worldSource?: 'device' }
/** The sets whose world squares are made on the device on this page whatever their manifests say (a proof's switch,
 *  `globalThis.__deviceSquares`: a list of sets, or true for every set). */
const deviceSquaresFor = (set: string, m?: TileManifest): boolean => {
  const f = (globalThis as { __deviceSquares?: boolean | string[] }).__deviceSquares;
  return m?.worldSource === 'device' || f === true || (Array.isArray(f) && f.includes(set));
};
/** Each hosted set's manifest, fetched with its terrain (loadTerrain) rather than every set's in the page's first load
 *  (all of them were 64 KB gzipped there, 14 December); `TILES` holds those fetched. */
const REGION_TILES = import.meta.glob('../data/regions/*/tiles.json', { import: 'default' }) as unknown as Record<string, () => Promise<TileManifest>>;
const TILES = new Map<string, TileManifest>();
/** The first slice's terrain base, once loadTerrain has fetched it (src/render/terrain-first.ts). */
let FIRST: TerrainData | null = null;
const firstBase = (): TerrainData => { if (!FIRST) throw new Error('the first slice\'s terrain is not loaded (loadTerrain)'); return FIRST; };
const manifestOf = (set: string): TileManifest | undefined => TILES.get(set);
/** Fetch a set's manifest, if it has one and it isn't in yet. */
async function loadManifest(set: string): Promise<void> {
  const f = REGION_TILES[`../data/regions/${set}/tiles.json`]; if (!f || TILES.has(set)) return;
  const m = await retrying(f); if (m) TILES.set(set, m);
}
const keyOf = (path: string) => path.slice(path.lastIndexOf('/') + 1, -4);
const tilesOf = (g: Record<string, string>, region?: string) => new Map(Object.entries(g).filter(([p]) => !region || p.includes(`/regions/${region}/`)).map(([p, u]) => [keyOf(p), u]));
/** A set's tiles of one kind: bundled ones, else those its manifest says are hosted at its url. */
function setTiles(set: string, kind: 'fine' | 'world'): Map<string, string> {
  const bundled = tilesOf(kind === 'fine' ? REGION_FINE : REGION_WORLD, set), man = manifestOf(set);
  if (man?.url) for (const k of man[kind]) if (!bundled.has(k)) bundled.set(k, `${man.url.replace(/\/$/, '')}/${kind === 'fine' ? 'terrain/fine' : man.worldDir ?? 'world'}/${k}.txt`);
  return bundled;
}
/** Two sets' terrain as one: the first's where both have a tile, the rail levels of both. */
export function mergeTerrain(a: TerrainData, b: TerrainData): TerrainData {
  if (a.cell !== b.cell || a.tile !== b.tile || a.farCell !== b.farCell || a.block !== b.block || a.fineCell !== b.fineCell) throw new Error(`the terrain of ${b.route} is on another grid than ${a.route}'s`);
  return { ...a, tiles: { ...b.tiles, ...a.tiles }, near: { ...b.near, ...a.near }, rail: [...a.rail, ...b.rail], fine: [...new Set([...a.fine, ...b.fine])] };
}

const LOOK = 200;          // ms between looks round the train
/** ms of ground built a look (src/render/terrain.ts update), the rest next frame (FORCED): a share of the frame as it
 *  has lately run, between LOOK_MIN and LOOK_MAX, so a device whose frames are long anyway (drawn in software) still
 *  builds at the pace it did, and a quick one keeps its frames short. */
const LOOK_SHARE = 0.25, LOOK_MIN = 8, LOOK_MAX = 40;
/** While the camera stands still (the start, a stop, a jump paused), ms a look builds, every part at least one piece
 *  each look as before the spreading: nothing moves, so a long frame shows as nothing, and the world comes in as fast
 *  as it did (17 December: spread while standing, the checks' settle took 10 to 25 s longer). STILL m of movement or
 *  less since the last look counts as standing. */
const LOOK_STILL = 40, STILL = 0.5;
/** Looks a part of the look (the blocks and far tiles, the fine ground, the squares' adding, the near buildings) can go
 *  without building anything before it builds one piece past the budget, so a slow device still moves on (17 December:
 *  each part building one at least every look took a look to 40 ms on average at the night's pace, 280 at worst). */
const FORCED = 4;
/** What a fine tile's building and a step of a square's adding have been taking lately, ms (a running mean): one starts
 *  only while that much of the look's budget is left (or half of it, for one dearer than that: so one still starts on a
 *  fresh look), so the budget holds instead of each look running a piece over. */
const COST = { fine: 4, step: 4 };
const costed = (k: keyof typeof COST, t0: number) => { COST[k] += (performance.now() - t0 - COST[k]) * 0.1; };
const fits = (k: keyof typeof COST, until: number, budget: number) => performance.now() + Math.min(COST[k], budget / 2) <= until;
const AHEAD = 300;         // m: the point the streaming is centred on, ahead of the camera in the direction of travel
/** m round the camera itself (not the point ahead the streaming centres on) within which a fine tile or square still
 *  to come holds the world behind (WorldLayer.behind): with
 *  only the base and the rail's level counted, the night's pace ran on at 20x with the ground round the train empty, 0
 *  tiles drawn and 30 waiting, the Caledonian Sleeper past 1 am, 17 December. */
const NEAR_HOLD = 250;
const START = 400;         // m round the route's start that `ready` waits for (the rest streams in behind the start screen)
const FETCHES = 3;         // at once
const EARLY = 6;           // squares still to come asked ahead (askEarly), nearest first
const SKY_REACH = 7000, SKY_DROP = 9500;   // m: the skylines fetched round the camera, and forgotten beyond
/** The reaches, m from the point ahead: fine ground drawn, squares loaded; and from the camera: the fine ground at every
 * 2 m (beyond, every 4 m, then every 8 m), chunks of buildings drawn in full. Beyond a few hundred metres the 2 m ground and the
 * buildings' full detail are under a pixel, so they stop there (docs/reviews/perf-2026-11-29.md). */
const REACH = {
  high: { fineShow: 950, fine2m: 220, fine4m: 600, squareLoad: 2000, squareDrop: 2800, near: 400 },
  low: { fineShow: 850, fine2m: 200, fine4m: 450, squareLoad: 1300, squareDrop: 1900, near: 420 },
};

/** A hosted tile (src/render/world/hosted.ts): asked again after a while when the host is busy (429), failing (5xx) or
 *  out of reach; one it hasn't got (404, or Supabase's 400 not_found) remembered as absent for the session, so the
 *  square stays bare ground without being asked for again. */
const fetchText = (url: string): Promise<string | null> => hostedText(url);
/** Where each tile comes from: fetched from its url, or made on the spot (a skeleton line's, src/render/tier0/). */
type Source<T> = Map<string, () => Promise<T | null>>;
const fetched = (urls: Map<string, string>): Source<string> => new Map([...urls].map(([k, u]) => [k, () => fetchText(u)]));
/** A frame later, so making several tiles doesn't hold up one frame (cosmetic: when, not what). */
/** Every geometry, material and texture under a group, once each. */
function disposeAll(root: THREE.Object3D): void {
  const mats = new Set<THREE.Material>(), texs = new Set<THREE.Texture>();
  root.traverse(o => {
    const m = o as THREE.Mesh; if (!m.geometry) return;
    m.geometry.dispose();
    for (const x of Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) mats.add(x);
    if (o instanceof THREE.InstancedMesh) o.dispose();
  });
  for (const m of mats) { for (const v of Object.values(m)) if (v instanceof THREE.Texture) texs.add(v); const u = (m as THREE.ShaderMaterial).uniforms; if (u) for (const x of Object.values(u)) if (x?.value instanceof THREE.Texture) texs.add(x.value); m.dispose(); }
  for (const t of texs) t.dispose();
}
const soon = <T>(f: () => T): Promise<T> => new Promise(r => setTimeout(() => r(f()), 0));
/** How far (x, z) is from a chunk "i_j" `size` m a side. */
const boxDistKey = (k: string, size: number, x: number, z: number) => { const [i, j] = k.split('_').map(Number) as [number, number]; return boxDist(x, z, i * size, j * size, size); };
/** How far (x, z) is from a box. */
const boxDist = (x: number, z: number, x0: number, z0: number, size: number) => Math.hypot(Math.max(x0 - x, 0, x - x0 - size), Math.max(z0 - z, 0, z - z0 - size));

/** The world's options: the quality; for skeleton lines (tier 0) the region's style pack at a point, and whether to
 *  fetch the map's buildings round them (src/render/tier0/osm.ts). */
export interface WorldOpts { quality: 'high' | 'low'; styleAt?: (lat: number, lon: number) => BuildStyle; osm?: boolean;
  /** The legs' tracks along the way ahead (lat, lon points, the camera's first) asked for within `reach` m; whether all
   *  within `hold` m of the camera are in (src/app/network.ts, streamTracks). */
  tracks?: (pts: [number, number][], reach: number, hold: number) => boolean;
  /** The rail leg whose first point the world starts round (`ready`, the first look, the tracks streamed first): a
   *  world made at a seam starts where the journey goes on, not at the route's start; else the route's first rail leg. */
  start?: string }

/** A built leg's track out in the open, as x, z lines: its tunnels cut out (what's above one is built on and grows). */
function openTrack(l: RailLegDef, o: { lat: number; lon: number }): { x: number; z: number }[][] {
  const tunnels = l.features.filter(f => f.kind === 'tunnel' && f.to > f.from), out: { x: number; z: number }[][] = [];
  let run: { x: number; z: number }[] = [], s = 0, prev: { x: number; z: number } | null = null;
  for (const p of l.track) {
    const q = toXZ(p[0], p[1], o); if (prev) s += Math.hypot(q.x - prev.x, q.z - prev.z); prev = q;
    if (tunnels.some(f => s > f.from && s < f.to)) { if (run.length > 1) out.push(run); run = []; } else run.push(q);
  }
  if (run.length > 1) out.push(run);
  return out;
}
/** Whether skeleton lines read Overture's archives (on unless the page says not: `globalThis.__overture = false`). */
/** m from a square's middle to the track within which Overture's buildings (zoom 14) are read, and its base theme (zoom 13:
 *  walls, hedges, trees, car parks; its tiles are the bigger, and what they add is seen near the line). */
const OVERTURE_NEAR = 1000, OVERTURE_BASE = 700;
/** Fewer of the map's buildings than this in a square and Overture's are read for it. */
const OSM_FEW = 30;
const overtureOn = () => (globalThis as { __overture?: boolean }).__overture !== false;
/** Whether a built line's gaps are drawn on the device (off until proved with the downloads failing:
 *  `globalThis.__deviceGaps = true` on a page). */
const gapsOn = () => (globalThis as { __deviceGaps?: boolean }).__deviceGaps === true;
/** The squares within GAP m of these tracks that have no world square: where a built line would run through a gap. */
const GAP = 300;
function gapSquares(tracks: { x: number; z: number }[][], have: Map<string, unknown>): string[] {
  const out = new Set<string>();
  for (const t of tracks) for (const p of t) for (let i = Math.floor((p.x - GAP) / SQUARE); i <= Math.floor((p.x + GAP) / SQUARE); i++) for (let j = Math.floor((p.z - GAP) / SQUARE); j <= Math.floor((p.z + GAP) / SQUARE); j++) {
    const k = `${i}_${j}`; if (!have.has(k) && boxDist(p.x, p.z, i * SQUARE, j * SQUARE, SQUARE) <= GAP) out.add(k);
  }
  return [...out];
}

/** The rail legs drawn by rule: every one on a skeleton route, else those over skeleton lines (tier 0). */
export const ruleLegs = (route: RouteDef): RailLegDef[] => route.legs.filter((l): l is RailLegDef => l.kind === 'rail' && (route.tier === 0 || !!route.bare || l.tier === 0));

export function createWorld(route: RouteDef, opts: WorldOpts): World {
  const ruleMade = new Set<string>();
  // the squares filling a built line's gaps (no skyline of their own), and the skylines not read from the squares' tiles
  const gaps = new Set<string>(), skylineUrls: Source<WorldSquare> = new Map();
  let dead = false;   // disposed: answers still on their way are dropped
  // a skeleton route is drawn by rule throughout; a journey from tiled lines onto skeleton ones has each leg by its tier:
  // the tiles where they are, the rule-made ground and world round the skeleton legs beyond them
  const whole = route.tier === 0 || !!route.bare, legs0 = ruleLegs(route);
  const o = route.origin, region = whole ? undefined : route.region, sets = whole ? [] : (route.tileSets ?? []).filter(x => x !== region);
  let fineUrls: Source<string>, worldUrls: Source<string | WorldSquare>, base: TerrainData | undefined, info = '';
  /** Asked of a square as soon as it's wanted, before a slot frees for it (Overture's tiles ahead, on skeleton lines). */
  let askEarly: ((key: string) => void) | null = null;
  let osm: OsmSource | null = null, stream: Tier0Stream | null = null, heightsRef: Heights | null = null;
  if (!whole) {
    const fu = region ? setTiles(region, 'fine') : tilesOf(FINE_URLS), wu = region ? setTiles(region, 'world') : tilesOf(WORLD_URLS);
    // the fine keys of the sets whose fine terrain is made on the device (their manifest's fineSource)
    const onDevice = new Set<string>(), noHosted = new Set<string>(), flag = (set: string, keys: Iterable<string>) => {
      const m = manifestOf(set); if (m?.fineSource !== 'device') return;
      const kept = m.fineHosted ? new Set(m.fineHosted) : null;
      for (const k of keys) { onDevice.add(k); if (kept && !kept.has(k)) noHosted.add(k); }
    };
    if (region) flag(region, fu.keys());
    base = region ? BASES.get(region)?.meta : undefined;
    if (region && !base) throw new Error(`no terrain for the region ${region}`);
    if (!region && Math.abs(o.lat - 53.40545) > 1e-6 && typeof console !== 'undefined') console.warn(`the terrain tiles are for ${firstBase().route}'s frame, not ${route.id}'s`);
    for (const set of sets) {
      const b = BASES.get(set)?.meta; if (!b) continue;
      base = mergeTerrain(base ?? firstBase(), b);
      const sf = setTiles(set, 'fine'); flag(set, [...sf.keys()].filter(k => !fu.has(k)));
      for (const [k, u] of sf) if (!fu.has(k)) fu.set(k, u);
      for (const [k, u] of setTiles(set, 'world')) if (!wu.has(k)) wu.set(k, u);
    }
    fineUrls = fetched(fu); worldUrls = fetched(wu);
    // the sets whose world squares the device makes from the open map plus the set's detail pack (the hosted square if
    // the map fails), and the squares near a built line that no set has (over a tunnel a set left out): the open map's
    // alone, so a line never runs through a gap (`globalThis.__deviceGaps = true` turns it on)
    const drawn = [region, ...sets].filter((s): s is string => !!s && deviceSquaresFor(s, manifestOf(s)));
    if ((drawn.length || gapsOn()) && opts.styleAt && opts.osm !== false && typeof fetch !== 'undefined') {
      const st = opts.styleAt, rails = route.legs.filter((l): l is RailLegDef => l.kind === 'rail' && l.tier !== 0);
      const open = rails.flatMap(l => openTrack(l, o)), all = rails.map(l => l.track.map(p => toXZ(p[0], p[1], o)));
      const packOf = new Map<string, string>();
      const dev = deviceSquares({
        origin: o, track: trackDistance(open), near: trackDistance(all), station: stationBuildings(route),
        styleAt: (x, z) => { const p = toLatLon(x, z, o); return st(p.lat, p.lon); },
        pack: async key => { const set = packOf.get(key), u = set && manifestOf(set)?.url; if (!u) return null; const t = await fetchText(`${u.replace(/\/$/, '')}/detail/${key}.json`); return t ? JSON.parse(t) as SquarePack : null; },
      });
      for (const set of drawn) for (const k of manifestOf(set)?.world ?? []) {
        if (packOf.has(k)) continue; packOf.set(k, set);
        const hosted = worldUrls.get(k);
        worldUrls.set(k, () => dev.square(k).then(sq => sq ?? hosted?.() ?? null));
        skylineUrls.set(k, () => dev.skyline(k));
      }
      if (drawn.length) info += '+device-squares';
      if (gapsOn()) for (const k of gapSquares(all, worldUrls)) {
        // (where the map can't be had, bare ground once: a gap never asked for again and again, so the ride goes on)
        worldUrls.set(k, () => dev.square(k).catch(() => null).then(sq => sq ?? { head: { v: 2, square: k, src: 'bare: the map not had' }, pieces: [], trees: new Float32Array(0), chimneys: new Float32Array(0), cover: [], hedges: [] }));
        gaps.add(k);
      }
    }
    // (where the device has no survey this fine, Mapterhorn's GLO-30 only, the tile's hosted loader still: the coordinator's rule, tile by tile)
    if (onDevice.size) { const B = base ?? firstBase(), read = deviceFine(o, B.fineCell * B.tile, B.tile + 1, (x, z) => heights.baseAt(x, z)); for (const k of onDevice) { const hosted = noHosted.has(k) ? undefined : fineUrls.get(k); fineUrls.set(k, () => read(k).then(t => t ?? hosted?.() ?? null)); } }
  } else { fineUrls = new Map(); worldUrls = new Map(); }
  if (legs0.length) {
    // skeleton legs: the ground and the world made by rule round their track (src/render/tier0/), the coarse heights
    // already in (src/boot.ts), the map's buildings fetched square by square as the train nears them; on a mixed
    // journey the tiles win where both have one, and the rule-made rail meets the built rail's level
    const built = whole ? undefined : base ?? firstBase();
    // made a stretch at a time as the heights come in (src/render/tier0/stream.ts); the keys from the track at once
    stream = new Tier0Stream(route, demLoaded(), legs0, () => heightsRef);
    const g = stream.shape, towns = townsOf({ ...route, legs: legs0 }), styles = new Map<string, BuildStyle>();
    const styleAt = (x: number, z: number): BuildStyle => {
      const k = `${Math.floor(x / 5000)}_${Math.floor(z / 5000)}`; let st = styles.get(k);
      if (!st) { const p = toLatLon(x, z, o); st = opts.styleAt?.(p.lat, p.lon) ?? {}; styles.set(k, st); }
      return st;
    };
    // (on a journey from tiled lines onto skeleton ones the tiles' base wins: the rule-made one goes in after it, ranked last)
    const shape = { ...g.data, tiles: {}, near: {}, rail: [] };
    base = built ? mergeTerrain(built, shape) : shape;
    info = demLoaded() ? 'dem' : 'flat';
    if (opts.osm !== false && typeof fetch !== 'undefined') { osm = new OsmSource(o, styleAt); info += '+osm'; }
    const ctx = { towns, track: g.trackDistance, road: g.besideRoad, underBridge: g.underBridge, station: stationBuildings(route), styleAt }, src = osm;
    const st = stream, F0 = base.fineCell * base.tile;
    // Overture's buildings and base theme round the skeleton legs, where the page reads the map at all
    const ov = src && overtureOn() ? new OvertureSource(o, styleAt, g.trackDistance) : null; if (ov) info += '+overture';
    // (only the squares near the track: beyond, its detail is under a pixel and a city's tiles are hundreds of KB, so
    // the open map's alone)
    const lineDist = ov ? trackDistance(legs0.map(l => l.track.map(p => toXZ(p[0], p[1], o))), OVERTURE_NEAR) : null;
    const lineFrom = (k: string) => { const [i, j] = k.split('_').map(Number) as [number, number]; return lineDist?.((i + 0.5) * SQUARE, (j + 0.5) * SQUARE) ?? Infinity; };
    for (const k of g.fineKeys) if (!fineUrls.has(k)) fineUrls.set(k, () => {
      const [i, j] = k.split('_').map(Number) as [number, number];
      return st.whenMade(st.pieceAt((i + 0.5) * F0, (j + 0.5) * F0)).then(m => m?.fineTile(k) ?? null);
    });
    const asked = new Set<string>();
    // (and the open map's tiles under it: a square waited for the heights under it before it asked for its map, so the
    // downloads ran one after the other; asked here they come while the heights do, 14 December. Only the skeleton
    // legs' squares, ruleMade, and only the nearest EARLY: they go through the map's own queue, not FETCHES' slots, so
    // a built line's squares aren't kept waiting)
    if (src) askEarly = k => { if (asked.has(k) || !ruleMade.has(k)) return; asked.add(k); src.prefetch(k); const d = ov ? lineFrom(k) : Infinity; if (ov && d < OVERTURE_NEAR) ov.prefetch(k, d < OVERTURE_BASE); };
    for (const k of g.squares) if (!worldUrls.has(k)) {
      worldUrls.set(k, src ? () => { askEarly?.(k); return src.square(k).catch(() => null).then(async real => {
        // Overture's buildings only where the map has few (where OpenStreetMap lacks them, as across much of America and
        // Australia: elsewhere Overture's are the same map's again), its base theme for the squares the line crosses
        const d = ov ? lineFrom(k) : Infinity, few = !real || real.buildings < OSM_FEW;
        const extra = ov && d < OVERTURE_NEAR && (few || d < OVERTURE_BASE) ? await ov.square(k, d < OVERTURE_BASE, few).catch(() => null) : null;
        return [real, extra] as const;
      }).then(([real, extra]) => {
        // Overture's share where it answered: its buildings for the map's, its car parks, and its boundaries, gates and
        // mapped trees (src/render/device/overture.ts)
        if (real && extra) { if (extra.pieces) { real.pieces = extra.pieces; real.buildings = extra.pieces.length; } real.cover.push(...extra.parking); }
        return sceneryFor(k, ctx, real, real && extra ? { trees: extra.trees, bounds: extra.bounds, hedges: extra.hedges, gates: extra.gates, band: 0, ruleHedges: extra.ruleHedges } : undefined);
      }); } : () => soon(() => sceneryFor(k, ctx)));
      ruleMade.add(k);
    }
  }
  const R = REACH[opts.quality], heights = new Heights(base ?? firstBase(), route), terrain = new TerrainLayer(heights, opts.quality);
  heightsRef = heights;
  // the sets' bases, streamed: what's in already (round the start), then each chunk as the train nears it, the region's
  // own ranked first (where two sets have a tile, its stays)
  const streamed = whole ? [] : [region, ...sets].filter((x): x is string => !!x && BASES.has(x));
  const want = new Map<string, number>();   // "set|chunk" asked for: the rank it goes in at
  // (a chunk given up after its tries, src/app/retry.ts, counts as settled for the hold, the ground there flat by rule,
  // and is asked for again only after GIVEN_UP_RETRY ms: asked again at once it was never in, and with every download
  // failing the ride was held at real time for good, 13 December 2026)
  const addPart = (set: string, key: string, rank: number) => {
    const id = `${set}|${key}`; if (want.has(id)) return;
    const failed = gaveUp.get(id); if (failed !== undefined && performance.now() - failed < GIVEN_UP_RETRY) return;
    want.set(id, rank);
    void basePart(set, key).then(part => { if (dead) return; if (part) { heights.addBase(part, rank); inBase.add(id); gaveUp.delete(id); } else { want.delete(id); gaveUp.set(id, performance.now()); } });
  };
  const inBase = new Set<string>(), gaveUp = new Map<string, number>();
  streamed.forEach((set, rank) => { for (const k of PARTS.get(set)?.keys() ?? []) addPart(set, k, rank); });
  /** The chunks round (x, z) asked for; whether all within `hold` m are in. */
  const baseNear = (x: number, z: number, reach: number, hold: number): boolean => {
    let all = true;
    streamed.forEach((set, rank) => {
      const b = BASES.get(set)!;
      for (const k of chunksNear(b, x, z, reach)) { addPart(set, k, rank); if (!inBase.has(`${set}|${k}`) && !gaveUp.has(`${set}|${k}`) && hold > 0 && boxDistKey(k, b.size, x, z) < hold) all = false; }
    });
    return all;
  };
  const squareKeys = [...worldUrls.keys()];
  // the skyline (tall buildings far off) only from built squares: a rule-made one has none, and the map's are fetched
  // only as the train nears them
  const houseStyleAt = opts.styleAt ? (x: number, z: number): BuildStyle => { const p = toLatLon(x, z, o); return opts.styleAt!(p.lat, p.lon); } : undefined;
  // the trees in leaf, turned or bare by the journey's date and where each stands (src/sim/foliage.ts)
  const buildings = new BuildingsLayer(heights, squareKeys, terrain.material, opts.quality === 'low', o, houseStyleAt, route.date);
  // the trees on the ground as drawn, and set on it again as it changes (a fine tile in, out or at another step)
  buildings.groundAt = (x, z) => terrain.drawnAt(x, z);
  terrain.onDrawn = (x0, z0, x1, z1) => buildings.reground(x0, z0, x1, z1);
  buildings.onRoads = route.legs.some(l => l.kind === 'rail' && (l.mode === 'bus' || l.mode === 'tram'));
  buildings.skipAlso(route.legs.flatMap(l => (l.kind === 'rail' ? shapedPoints(l.features, (lat, lon) => toXZ(lat, lon, o)) : [])));
  // a depot's sheds over its sidings stay (Longsight's): the depots on the legs, and the tracks the trains run on (the
  // runs and the running lines beside them: OSM's lines with no `service`, so not a siding, yard or spur)
  {
    const xz = (p: [number, number]) => toXZ(p[0], p[1], o), rails = route.legs.filter(l => l.kind === 'rail');
    buildings.setDepots(
      rails.flatMap(l => l.features.filter(f => f.kind === 'depot' && (f.path?.length ?? 0) > 2).map(f => f.path!.map(p => xz(p as [number, number])))),
      rails.flatMap(l => [l.track, ...(l.services ?? []).map(sv => sv.track).filter((t): t is [number, number][] => !!t), ...(l.lines ?? []).filter(n => !n.service).map(n => n.points)]).map(t => (t as [number, number][]).map(xz)));
  }
  const group = new THREE.Group(); group.name = 'world'; group.add(terrain.group, buildings.group);
  const F = heights.fineSize;

  /** Whether the base and its rail level are in over a box (every streamed base chunk under it, asked for if not, and a
   *  skeleton line's rule-made stretches): what a fine tile is carved against and a section stands on. */
  const baseIn = (x0: number, z0: number, x1: number, z1: number, failedIn = true): boolean =>
    builtIn(x0, z0, x1, z1, failedIn) && (!stream || stream.madeIn(x0, z0, x1, z1, RAIL_PAD));
  /** baseIn's streamed base chunks alone (the tiles' sets), without the rule-made stretches. */
  const builtIn = (x0: number, z0: number, x1: number, z1: number, failedIn = true): boolean => {
    let all = true;
    streamed.forEach((set, rank) => {
      const b = BASES.get(set)!, S = b.size;
      for (const k of Object.keys(b.chunks)) {
        const [i, j] = k.split('_').map(Number) as [number, number];
        if (i * S > x1 + RAIL_PAD || (i + 1) * S < x0 - RAIL_PAD || j * S > z1 + RAIL_PAD || (j + 1) * S < z0 - RAIL_PAD) continue;
        // (a chunk that couldn't be had counts as in, at once: what waits on it goes on without it, never held)
        addPart(set, k, rank); if (!inBase.has(`${set}|${k}`) && !(failedIn && gaveUp.has(`${set}|${k}`))) all = false;
      }
    });
    return all;
  };
  // (a rule-made stretch waits for the built chunks beside it: their rail is its `prior`)
  if (stream && streamed.length) stream.builtIn = (x0, z0, x1, z1) => builtIn(x0, z0, x1, z1);
  /** BASE_WAIT looks at most (BASE_LOOK ms apart) for the rail under a fine tile before it's carved anyway (a chunk given
   *  up on; the rail's coming later still carves it again: onRail). */
  const BASE_WAIT = 60, BASE_LOOK = 150;
  const railUnder = async (key: string, S = heights.fineSize): Promise<void> => {
    const [i, j] = key.split('_').map(Number) as [number, number];
    for (let n = 0; n < BASE_WAIT && !dead && !baseIn(i * S, j * S, (i + 1) * S, (j + 1) * S); n++) await new Promise(r => setTimeout(r, BASE_LOOK));   // cosmetic: when, not what
  };

  // ---- fine ground ----
  const fineData = new Map<string, Promise<boolean>>(), fineGone = new Set<string>();   // (gone: none to be had, never waited for)
  /** A fine tile's samples, fetched once (true once they're in). */
  const loadFine = (key: string): Promise<boolean> => {
    let p = fineData.get(key);
    if (!p) {
      const load = fineUrls.get(key);
      // (carved only once the rail beside it is in: carved against a rail level not in yet, the ground kept a bank a metre
      // deep beside the Hope Valley's track when its squares or tiles came late, 19 December)
      p = load ? load().then(async t => { if (dead) return false; if (t === null || !fineData.has(key)) { if (t === null) fineGone.add(key); fineData.delete(key); return false; } await railUnder(key); if (dead || !fineData.has(key)) return false; heights.addFine(key, t); return true; }, () => { fineGone.add(key); fineData.delete(key); return false; }) : Promise.resolve(false);
      fineData.set(key, p);
    }
    return p;
  };
  const fineStep = new Map<string, number>();
  /** Fine tiles to carve again, the tracks under them streamed in after them (addTracks), and the blocks' groups to draw
   *  again (only those drawn, with the formation in them: Terrain.drawnGroup). */
  const recarve = new Set<string>(), reblock = new Set<string>(); let recarveTimer: ReturnType<typeof setTimeout> | null = null, recarving = 0;
  /** The fine tiles and blocks already in, carved before something they're carved against came (tracks streamed after
   *  their ground, or the rail level beside them in a later base chunk): carved again, their fine samples again from
   *  the loader (the browser's cache has them). Gathered a moment (they come in many small batches); counted in
   *  pending, so nothing reads as settled while a carve is due (19 December: with the squares or the fine tiles late,
   *  a tile carved against a rail level not in yet kept a bank a metre deep beside the Hope Valley's track). */
  const carveAgain = (fine: Iterable<string>, blocks: Iterable<string>): void => {
    for (const key of fine) if (heights.fine.has(key)) recarve.add(key);
    for (const key of blocks) { const g = terrain.drawnGroup(key); if (g) reblock.add(g); }
    if ((recarve.size || reblock.size) && !recarveTimer) recarveTimer = setTimeout(() => {   // cosmetic: when, not what
      recarveTimer = null; const keys = [...recarve]; recarve.clear();
      if (!dead) terrain.redrawGroups(reblock); reblock.clear();
      for (const key of keys) {
        const load = fineUrls.get(key); if (!load) continue;
        recarving++;
        void load().then(t => { if (dead || t === null || !heights.fine.has(key)) return; heights.addFine(key, t); if (fineStep.has(key)) terrain.showFine(key, fineStep.get(key), true); }).catch(() => {}).finally(() => { recarving--; });
      }
    }, 400);
  };
  // the rail level beside a fine tile or block in after it was carved (a later base chunk's rail): carved again
  heights.onRail = (x0, z0, x1, z1) => {
    const S = heights.fineSize, B = heights.nearSize, R = 60, fine: string[] = [], blocks: string[] = [];
    for (const key of heights.fine.keys()) { const [i, j] = key.split('_').map(Number) as [number, number]; if ((i + 1) * S >= x0 - R && i * S <= x1 + R && (j + 1) * S >= z0 - R && j * S <= z1 + R) fine.push(key); }
    for (const key of heights.near.keys()) { const [i, j] = key.split(',').map(Number) as [number, number]; if ((i + 1) * B >= x0 - R && i * B <= x1 + R && (j + 1) * B >= z0 - R && j * B <= z1 + R) blocks.push(key); }
    carveAgain(fine, blocks);
    // (and the retaining walls where the line's formations stack: their levels are the rail's)
    buildings.rewall(x0, z0, x1, z1);
  };
  const dropFine = (key: string) => { terrain.hideFine(key); fineStep.delete(key); heights.dropFine(key); fineData.delete(key); };

  // ---- squares ----
  const dressers: { add(key: string, sq: WorldSquare): void; drop(key: string): void }[] = [];
  // the water on a square made by rule (tier 0's map: its lakes and rivers on a coarse model) levelled in the ground
  // (Formation.addWater), and what was carved under it before carved again; a built square's LIDAR has its water level
  const watered = new Set<string>();
  dressers.push({
    add(key, sq) {
      if (!ruleMade.has(key) || watered.has(key)) return; watered.add(key);
      const box = heights.formation?.addWater(sq.cover.filter(c => c.cls === 'a').map(c => c.pts)); if (box) heights.onRail?.(...box);
    },
    drop() { /* (kept: a square back again reads the same water) */ },
  });
  // where nothing grows (bareAt): each loaded square's water, sea, beach and island areas (src/render/world/bare.ts)
  const bare = new Map<string, BareIndex>(), noSquare = new Set<string>();   // (and the squares the set has none of after all)
  dressers.push({ add(key, sq) { bare.set(key, bareIndex(sq)); }, drop(key) { bare.delete(key); } });
  const squares = new Map<string, Promise<void>>();
  const loadSquare = (key: string): Promise<void> => {
    let p = squares.get(key);
    if (!p) {
      const [i, j] = key.split('_').map(Number) as [number, number];
      const under: string[] = [];
      for (let a = Math.floor(i * SQUARE / F); a <= Math.floor(((i + 1) * SQUARE - 0.01) / F); a++) for (let b = Math.floor(j * SQUARE / F); b <= Math.floor(((j + 1) * SQUARE - 0.01) / F); b++) if (fineUrls.has(`${a}_${b}`)) under.push(`${a}_${b}`);
      // (and the base under the whole square: its buildings stand on the ground they're placed on, so placed on the far
      // tiles before the blocks there came, the Hope Valley's farms on the hill stood under the ground that came after,
      // one run in three, 19 December)
      p = Promise.all([...under.map(loadFine), railUnder(key, SQUARE)]).then(() => (dead ? null : worldUrls.get(key)!())).then(t => {
        if (dead || !squares.has(key)) return;
        if (t === null) { squares.delete(key); noSquare.add(key); return; }
        // (once the start is in, a square's buildings go up in the look, a few milliseconds a look: they still count as
        // pending till then, buildings.has; before it, at once, for the first frame)
        if (opened) { addQueue.set(key, t); last = -Infinity; } else addSquare(key, t);
      });
      squares.set(key, p);
    }
    return p;
  };
  const addSquare = (key: string, t: string | WorldSquare) => { const sq = buildings.add(key, t); if (sq) for (const d of dressers) d.add(key, sq); };
  const addQueue = new Map<string, string | WorldSquare>();
  /** The squares being added, a step a look (Buildings.adding), by key. */
  const adding = new Map<string, Generator<void, WorldSquare | null>>();
  /** Squares a section of the line is waiting for (railIn): added whole as soon as they're in, not spread over frames,
   *  since the section, its platforms with it, waits on them. */
  const urgent = new Set<string>();
  let opened = false;
  const dropSquare = (key: string) => { addQueue.delete(key); adding.delete(key); urgent.delete(key); buildings.drop(key); squares.delete(key); for (const d of dressers) d.drop(key); };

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
    void (skylineUrls.get(key) ?? worldUrls.get(key)!)().then(t => { skyBusy = false; if (dead) return; if (t === null) { skyQueue = skyQueue?.filter(k => k !== key) ?? null; return; } buildings.addSkyline(key, typeof t === 'string' ? decodeWorld(key, t) : t); });
  };

  // ---- the base ahead (streamed chunks; the rule-made ground's stretches) ----
  const way = new TrackAhead(route);
  let aheadM = 4000, held = false, nearShort = false;
  const streamAhead = () => {
    let ok = !streamed.length || baseNear(cam.x, cam.z, BASE_REACH, BASE_HOLD);
    const n = way.along(cam.x, cam.z, cam.dx, cam.dz, aheadM);
    if (streamed.length) for (let k = 0; k < n; k++) ok = baseNear(way.pts[k * 2]!, way.pts[k * 2 + 1]!, BASE_AHEAD, 0) && ok;
    if (stream && stream.update(cam.x, cam.z, way.pts, n, performance.now())) ok = false;
    if (opts.tracks) {
      const c = toLatLon(cam.x, cam.z, o), pts: [number, number][] = [[c.lat, c.lon]];
      for (let k = 0; k < n; k += 4) { const q = toLatLon(way.pts[k * 2]!, way.pts[k * 2 + 1]!, o); pts.push([q.lat, q.lon]); }
      if (!opts.tracks(pts, TRACK_REACH, TRACK_HOLD)) ok = false;
    }
    held = !ok;
  };

  // ---- looking round ----
  let last = -Infinity, inFlight = 0, pending = 0;
  /** Looks each part has gone without building (FORCED): the ground's blocks and far tiles, fine tiles, squares, near. */
  const starved = [0, 0, 0, 0];
  /** How long a frame has lately taken, ms (a running mean of the time between updates), for the look's budget. */
  let frameMs = 16, frameAt = 0;
  /** Where the camera was at the last look (whether it stands still). */
  const lookedAt = { x: NaN, z: NaN };
  /** What `pending` is made of, for the checks and tools (stats().waiting). */
  const waiting = { fetching: 0, deferred: 0, fine: 0, squares: 0, adding: 0, painting: 0, carving: 0, near: 0 };
  const cam = { x: 0, z: 0, dx: 0, dz: -1 };
  const look = () => {
    streamAhead();
    const fx = cam.x + cam.dx * AHEAD, fz = cam.z + cam.dz * AHEAD;
    // (the ground built a little at a time, a share of the frame a look, nearest first: after a jump or a step's world it was
    // every block and fine tile in one frame, seconds on a phone, 14 December; what's left counts as pending, and the next
    // frame looks again)
    const moved = Math.hypot(cam.x - lookedAt.x, cam.z - lookedAt.z), still = moved <= STILL, jumped = moved > JUMP; lookedAt.x = cam.x; lookedAt.z = cam.z;
    const budget = still ? Math.max(LOOK_STILL, frameMs * LOOK_SHARE) : Math.min(LOOK_MAX, Math.max(LOOK_MIN, frameMs * LOOK_SHARE));
    const until = performance.now() + budget, force = starved.map(n => still || n >= FORCED);
    const ground = terrain.update(cam.x, cam.z, until, force[0]!);
    starved[0] = terrain.built || ground ? 0 : starved[0]! + 1;
    let more = !ground, deferred = ground ? 0 : 1, fineBuilt = 0;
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
        // (at least one a look, the nearest, whatever the blocks took)
        if ((fineBuilt > 0 || !force[1]) && !fits('fine', until, budget) && fineStep.get(key) !== step) { more = true; deferred++; continue; }
        const t0 = performance.now(); fineStep.set(key, step); if (terrain.showFine(key, step)) { fineBuilt++; costed('fine', t0); }
      }
      else if (!fineData.has(key) && inFlight < FETCHES) { inFlight++; void loadFine(key).then(ok => { inFlight--; if (ok) last = -Infinity; }); }
    }
    starved[1] = fineBuilt || !deferred ? 0 : starved[1]! + 1;
    // squares
    const sqWant: [string, number][] = [];
    for (const key of squareKeys) {
      const [i, j] = key.split('_').map(Number) as [number, number], d = boxDist(fx, fz, i * SQUARE, j * SQUARE, SQUARE);
      // (riding, a square stays till it's past squareDrop, so it doesn't flicker at the edge; after a jump, those past
      // squareLoad go, in or on their way: which squares are drawn then depends on where the camera is, not on which came
      // in before it jumped (19 December: the Hope Valley's far farms in hope-valley-seat one run and not the next))
      if (d < R.squareLoad) sqWant.push([key, d]); else if ((d > R.squareDrop || jumped) && squares.has(key)) dropSquare(key);
    }
    sqWant.sort((a, b) => a[1] - b[1]);
    // (the nearest few still to come asked ahead: their map's and Overture's tiles on their way while the slots are busy)
    if (askEarly) { let n = 0; for (const [key] of sqWant) if (!squares.has(key) && n++ < EARLY) askEarly(key); }
    for (const [key] of sqWant) if (!squares.has(key) && inFlight < FETCHES) { inFlight++; void loadSquare(key).then(() => { inFlight--; last = -Infinity; }); }
    // the squares come in, those a section waits on first and whole, then nearest first, a step of one's adding at a
    // time while there's time (one past it when the squares have waited FORCED looks; standing still, one whole a look)
    if (addQueue.size) {
      const queued = [...addQueue.keys()].sort((a, b) => +urgent.has(b) - +urgent.has(a) || sqDist(a) - sqDist(b));
      let steps = 0, done = 0;
      for (const key of queued) {
        let g = adding.get(key); if (!g) { g = buildings.adding(key, addQueue.get(key)!); adding.set(key, g); }
        let r: IteratorResult<void, WorldSquare | null> | null = null;
        while ((steps === 0 && force[2]) || urgent.has(key) || (still && done === 0) || fits('step', until, budget)) { const t0 = performance.now(); r = g.next(); costed('step', t0); steps++; if (r.done) break; }
        if (!r?.done) { more = true; break; }
        adding.delete(key); addQueue.delete(key); urgent.delete(key); done++;
        if (r.value) for (const d of dressers) d.add(key, r.value);
      }
      starved[2] = steps || !addQueue.size ? 0 : starved[2]! + 1;
    }
    // what's still wanted round here and not yet in (for the checks and tools: the world has settled at 0)
    const wanted = new Set(sqWant.map(([k]) => k));
    waiting.fetching = inFlight; waiting.deferred = deferred; waiting.fine = fineWant.filter(([k]) => !heights.fine.has(k)).length;
    waiting.squares = sqWant.filter(([k]) => !buildings.has(k)).length; waiting.adding = [...addQueue.keys()].filter(k => !wanted.has(k)).length; waiting.painting = buildings.painting;
    waiting.carving = recarve.size + reblock.size + recarving; waiting.near = buildings.nearDue;
    pending = 0; for (const k in waiting) pending += waiting[k as keyof typeof waiting];
    // (and behind while the ground or a square near the camera is still to come: the pace eases down till they're in)
    const camNear = (k: string, size: number) => { const [i, j] = k.split('_').map(Number) as [number, number]; return boxDist(cam.x, cam.z, i * size, j * size, size) < NEAR_HOLD; };
    nearShort = fineWant.some(([k]) => !heights.fine.has(k) && camNear(k, F)) || sqWant.some(([k]) => !buildings.has(k) && !noSquare.has(k) && camNear(k, SQUARE));
    if (more) last = -Infinity;
    starved[3] = buildings.near(cam.x, cam.z, R.near, 2, until, force[3]) ? 0 : starved[3]! + 1;
    if (inFlight === 0) skyNext();
  };

  // ---- the start ----
  const leg = route.legs.find(l => l.kind === 'rail' && l.id === opts.start) ?? route.legs.find(l => l.kind === 'rail');
  const first = leg && leg.kind === 'rail' ? leg.track : [];
  const s0 = first[0] ? toXZ(first[0][0], first[0][1], o) : { x: 0, z: 0 }, s1 = first[1] ? toXZ(first[1][0], first[1][1], o) : { x: s0.x, z: s0.z - 1 };
  const L0 = Math.hypot(s1.x - s0.x, s1.z - s0.z) || 1;
  cam.x = s0.x; cam.z = s0.z; cam.dx = (s1.x - s0.x) / L0; cam.dz = (s1.z - s0.z) / L0;
  // the rule-made ground round the start, now (the rest a stretch at a time as the train nears it)
  stream?.makeNear(s0.x, s0.z, 11000);
  terrain.update(cam.x, cam.z);
  const startFine = [...fineUrls.keys()].filter(k => { const [i, j] = k.split('_').map(Number) as [number, number]; return boxDist(s0.x, s0.z, i * F, j * F, F) < START; });
  const startSquares = squareKeys.filter(k => { const [i, j] = k.split('_').map(Number) as [number, number]; return boxDist(s0.x, s0.z, i * SQUARE, j * SQUARE, SQUARE) < START; });
  let startDone = 0;
  const counted = (p: Promise<unknown>) => p.then(v => { startDone++; return v; });
  const ready = Promise.all([...startFine.map(k => counted(loadFine(k))), ...startSquares.map(k => counted(loadSquare(k)))]).then(() => {
    for (const k of startFine) { const [i, j] = k.split('_').map(Number) as [number, number], dc = boxDist(cam.x, cam.z, i * F, j * F, F), s = dc < R.fine2m ? 1 : dc < R.fine4m ? 2 : 4; fineStep.set(k, s); terrain.showFine(k, s); }
    buildings.near(cam.x, cam.z, R.near, 64);
    opened = true; buildings.offThread = true;
    skyQueue = squareKeys.filter(k => !ruleMade.has(k) && !gaps.has(k)).sort((a, b) => {
      const d = (k: string) => { const [i, j] = k.split('_').map(Number) as [number, number]; return Math.hypot((i + 0.5) * SQUARE - s0.x, (j + 0.5) * SQUARE - s0.z); };
      return d(a) - d(b);
    });
    last = -Infinity;
  });

  return {
    group,
    heightAt: (x, z) => heights.heightAt(x, z),
    railLevel: (x, z, reach) => heights.rail.level(x, z, reach),
    update(camX, camZ, dirX, dirZ) {
      if (dead) return;
      cam.x = camX; cam.z = camZ;
      const L = Math.hypot(dirX, dirZ); if (L > 1e-6) { cam.dx = dirX / L; cam.dz = dirZ / L; }
      const now = performance.now();
      if (frameAt) frameMs += (Math.min(500, now - frameAt) - frameMs) * 0.1; frameAt = now;   // (the frame's length lately)
      if (now - last < LOOK) return; last = now;   // cosmetic: when to look again
      look();
    },
    ready,
    setAhead(m) { aheadM = Math.max(4000, m); },
    behind: () => held || nearShort,
    bareAt(x, z) { const b = bare.get(`${Math.floor(x / SQUARE)}_${Math.floor(z / SQUARE)}`); return b ? bareIn(b, x, z) : heights.seaAt(x, z); },
    railIn(x0, z0, x1, z1) {
      let all = baseIn(x0, z0, x1, z1, false);
      // and a skeleton line's: not till the rule-made ground's stretches under it are made (their rail level), so a
      // section never takes a stand-in level and sits under the ground made after it
      // and the built world squares under it in, within the squares' reach (asked for if not; a rule-made square, tier 0's,
      // is slow to make and its sea is the base's anyway, so not waited for): the lineside's rules read their cover (bareAt: no bushes on
      // a beach), and a section is built once, so on a jump it would otherwise read the base's coarser answer
      for (let i = Math.floor(x0 / SQUARE); i <= Math.floor(x1 / SQUARE); i++) for (let j = Math.floor(z0 / SQUARE); j <= Math.floor(z1 / SQUARE); j++) {
        const k = `${i}_${j}`; if (!worldUrls.has(k) || ruleMade.has(k) || bare.has(k) || noSquare.has(k) || boxDist(cam.x, cam.z, i * SQUARE, j * SQUARE, SQUARE) > R.squareLoad) continue;   // (beyond the squares' reach they'd be dropped as soon as made)
        void loadSquare(k); urgent.add(k); all = false;
      }
      // and the fine tiles under it that will be drawn (within their reach of the camera): a section is built once on
      // the ground it reads, so built on the blocks before its fine tile came, a platform's or a retaining wall's foot
      // stood on the coarser ground and stayed there (19 December, the Hope Valley with its fine tiles late)
      const FS = heights.fineSize;
      for (let i = Math.floor((x0 - RAIL_PAD) / FS); i <= Math.floor((x1 + RAIL_PAD) / FS); i++) for (let j = Math.floor((z0 - RAIL_PAD) / FS); j <= Math.floor((z1 + RAIL_PAD) / FS); j++) {
        const k = `${i}_${j}`; if (heights.fine.has(k) || !fineUrls.has(k) || fineGone.has(k) || boxDist(cam.x, cam.z, i * FS, j * FS, FS) >= R.fineShow) continue;
        void loadFine(k); all = false;
      }
      return all;
    },
    drawn: () => squareKeys.filter(k => buildings.has(k)).sort(),
    treeBases: (x, z, r) => buildings.treeBases(x, z, r),
    drawnAt: (x, z) => terrain.drawnAt(x, z),
    addTracks(pieces) {
      const f = heights.formation; if (!f || dead) return;
      f.addPieces(pieces);
      // the fine tiles already in, carved before these tracks came (a yard's sidings streamed after its ground, the far
      // end of a long line): their samples again (the browser's cache has them) and carved with them, drawn again
      const S = heights.fineSize, B = heights.nearSize, again = new Set<string>(), blocks = new Set<string>(), R = 12;
      for (const p of pieces) {
        if (p.tunnel || p.bridge) continue;
        for (let k = 0; k < p.points.length; k++) {
          const a = toXZ(p.points[k]![0], p.points[k]![1], o), b = k + 1 < p.points.length ? toXZ(p.points[k + 1]![0], p.points[k + 1]![1], o) : a;
          const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / (S / 4)));
          for (let q = 0; q <= n; q++) { const x = a.x + (b.x - a.x) * q / n, z = a.z + (b.z - a.z) * q / n; for (const dx of [-R, R]) for (const dz of [-R, R]) { again.add(`${Math.floor((x + dx) / S)}_${Math.floor((z + dz) / S)}`); blocks.add(`${Math.floor((x + dx) / B)},${Math.floor((z + dz) / B)}`); } }
        }
      }
      carveAgain(again, blocks);
    },
    progress: () => { const n = startFine.length + startSquares.length; return n ? startDone / n : 1; },
    dress(d) { dressers.push(d); },
    dispose() {
      if (dead) return; dead = true; if (recarveTimer) clearTimeout(recarveTimer);
      for (const k of [...squares.keys()]) dropSquare(k);
      buildings.disposeAll();
      group.removeFromParent();
      disposeAll(group); terrain.dispose();
      dressers.length = 0; squares.clear(); fineData.clear(); skyQueue = null;
    },
    stats() {
      // the meshes switched on in the world (before the camera's frustum culls those out of view: about half are drawn)
      let drawCalls = 0;
      const walk = (o: THREE.Object3D) => { if (!o.visible) return; if (o instanceof THREE.Mesh && o.geometry.index?.count !== 0) drawCalls++; for (const c of o.children) walk(c); };
      walk(group);
      return { tiles: terrain.fineShown + buildings.loaded, drawCalls, walls: buildings.wallsDrawn, pending, waiting: { ...waiting }, ...(legs0.length ? { tier0: info, ...(stream ? { stretches: { made: stream.made, total: stream.total, heights: demLoaded()?.waiting ?? 0 } } : {}), ...(osm ? { osm: { ...osm.counts, portals: buildings.portalsDrawn } } : {}) } : {}), ...(streamed.length ? { chunks: { in: inBase.size, asked: want.size } } : {}) };
    },
  };
}
