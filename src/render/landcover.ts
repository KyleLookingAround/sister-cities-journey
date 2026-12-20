// The ground's class where the map is silent: CORINE Land Cover read into slippy-map tiles by tools/landcover.mjs
// (public/landcover/<z>/<x>/<y>.png, one byte a pixel, the class in the low 3 bits, the rock in the high 4), the class
// table in src/data/landcover.json, shared with whatever places things by class (bog pools, boulders), so both read the
// same numbers. A tile loads the first time a point in it is asked for (fetched round the camera, never all at once);
// until it's in, or where no tile was made, the class is 0 (none: the map and the cover rules decide). OpenStreetMap
// wins wherever it says something; this only fills its silence.
import * as THREE from 'three';
import TABLE from '../data/landcover.json';

/** The classes by name, as numbered in src/data/landcover.json. */
export const LAND = Object.fromEntries(TABLE.classes.map(c => [c.name, c.id])) as Record<string, number>;
const Z = TABLE.zoom, N = 2 ** Z, listed = new Set(TABLE.tiles);
const tiles = new Map<string, Uint8Array | null>();   // null: asked, not in yet (or failed)
let loaded = 0;

function load(key: string): void {
  if (tiles.has(key) || typeof document === 'undefined') return;
  tiles.set(key, null);
  const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  const img = new Image();
  img.onload = () => {
    const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
    const ctx = cv.getContext('2d', { willReadFrequently: true }); if (!ctx) return;
    ctx.drawImage(img, 0, 0);
    const rgba = ctx.getImageData(0, 0, img.width, img.height).data, px = new Uint8Array(img.width * img.height);
    for (let i = 0; i < px.length; i++) px[i] = rgba[i * 4]!;
    tiles.set(key, px); loaded++;
  };
  // a tile that won't load counts as known and empty (class 0), so nothing waits on it
  img.onerror = () => { tiles.set(key, new Uint8Array(256 * 256)); loaded++; };
  img.src = `${base}landcover/${key}.png`;
}

/** The tile and the pixel in it under a point. */
function where(lat: number, lon: number): { key: string; i: number } | null {
  const fx = (lon + 180) / 360 * N, r = lat * Math.PI / 180, fy = (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * N;
  const x = Math.floor(fx), y = Math.floor(fy); if (x < 0 || y < 0 || x >= N || y >= N) return null;
  const key = `${Z}/${x}/${y}`; if (!listed.has(key)) return null;
  const px = Math.min(255, Math.floor((fx - x) * 256)), py = Math.min(255, Math.floor((fy - y) * 256));
  return { key, i: py * 256 + px };
}

/** The ground's class at a point (LAND: 0 none, 1 moor, 2 bog, 3 rock, 4 sparse, 5 sand, 6 grassland, 7 vineyard); 0
 *  until its tile is in. Asking starts its tile loading. */
export function landClassAt(lat: number, lon: number): number {
  const w = where(lat, lon); if (!w) return 0;
  const t = tiles.get(w.key); if (t === undefined) { load(w.key); return 0; }
  return t ? t[w.i]! & 7 : 0;
}

/** Whether the class at a point is known yet: its tile is in, or there is none to wait for. Asking starts it loading. */
export function landClassReady(lat: number, lon: number): boolean {
  const w = where(lat, lon); if (!w) return true;
  const t = tiles.get(w.key); if (t === undefined) load(w.key);
  return !!t;
}

/** The classes round the camera as a texture for the ground's shader (src/render/terrain.ts moorland): LAND_CELLS
 *  texels a side, LAND_CELL m each, one byte (the class) a texel, its corner and size in the world's metres in LAND_AT
 *  (x, z, size). Made again when the camera has moved LAND_MOVE m from where it was made, or a tile has come in since. */
const LAND_CELLS = 192, LAND_CELL = 100, LAND_MOVE = 2500;
const landPx = new Uint8Array(LAND_CELLS * LAND_CELLS);
export const LAND_TEX = { value: (() => { const t = new THREE.DataTexture(landPx, LAND_CELLS, LAND_CELLS, THREE.RedFormat, THREE.UnsignedByteType); t.magFilter = t.minFilter = THREE.NearestFilter; t.needsUpdate = true; return t; })() };
export const LAND_AT = { value: new THREE.Vector3(0, 0, LAND_CELLS * LAND_CELL) };
let madeAt = { x: 1e12, z: 1e12, loaded: -1 };
/** Keep the classes' texture round the camera (x, z in the world's metres; toLatLon turns them into a place). Cheap
 *  when nothing's changed; LAND_CELLS squared lookups when it has. */
export function followLand(x: number, z: number, toLatLon: (x: number, z: number) => { lat: number; lon: number }): void {
  if (Math.hypot(x - madeAt.x, z - madeAt.z) < LAND_MOVE && loaded === madeAt.loaded) return;
  madeAt = { x, z, loaded };
  const half = LAND_CELLS * LAND_CELL / 2, x0 = Math.round((x - half) / LAND_CELL) * LAND_CELL, z0 = Math.round((z - half) / LAND_CELL) * LAND_CELL;
  for (let j = 0; j < LAND_CELLS; j++) for (let i = 0; i < LAND_CELLS; i++) {
    const p = toLatLon(x0 + (i + 0.5) * LAND_CELL, z0 + (j + 0.5) * LAND_CELL);
    landPx[j * LAND_CELLS + i] = landClassAt(p.lat, p.lon);
  }
  LAND_AT.value.set(x0, z0, LAND_CELLS * LAND_CELL); LAND_TEX.value.needsUpdate = true;
}
