// A coarse ground for skeleton lines (tier 0, docs/DESIGN.md), fetched at runtime: the Terrain Tiles on the AWS open
// data registry (Mapzen's terrarium PNGs, s3 elevation-tiles-prod, CORS open to any page, free to use with the
// credits in TERRAIN_CREDIT; docs/DATA.md). Each tile is 256 px square in Web Mercator, its height (m) packed in a pixel
// as R * 256 + G + B / 256 - 32768. Tiles at zoom 12 (about 24 m a pixel in Britain) within NEAR of the line, zoom 10
// beyond to FAR, fetched once before the page builds the world (src/boot.ts) and read synchronously after.
// No tiles (offline, ?dem=0, or a timeout) leaves the world flat by rule (src/render/tier0/ground.ts).

const URL0 = 'https://elevation-tiles-prod.s3.amazonaws.com/terrarium';
export const TERRAIN_CREDIT = 'Terrain round skeleton lines: Terrain Tiles on the Registry of Open Data on AWS (Mapzen, tilezen/joerd): United Kingdom terrain data © Environment Agency copyright and/or database right 2015, all rights reserved; Europe terrain data produced using Copernicus data and information funded by the European Union, EU-DEM layers; Austria © offene Daten Österreichs, Digitales Geländemodell Österreich; Norway © Kartverket; SRTM, GMTED2010 and 3DEP courtesy of the U.S. Geological Survey; ETOPO1 U.S. National Oceanic and Atmospheric Administration.';
const NEAR = 2500, FAR = 6000;   // m from the track: zoom 12 within NEAR, zoom 10 within FAR
const ZN = 12, ZF = 10, MAX_NEAR = 64, TIMEOUT = 9000, AT_ONCE = 6;

/** The heights read: at(lat, lon) in metres above the datum (NaN where no tile is in). */
export interface Dem { at(lat: number, lon: number): number; tiles: number; failed: number }

const tileX = (lon: number, z: number) => (lon + 180) / 360 * 2 ** z;
const tileY = (lat: number, z: number) => { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z; };

/** The tiles at zoom z within `reach` m of any of the points (sampled every half kilometre along each track). */
function tilesNear(tracks: [number, number][][], z: number, reach: number): Set<string> {
  const out = new Set<string>();
  for (const t of tracks) for (let k = 0; k < t.length; k += 20) {
    const [lat, lon] = t[k]!, dLat = reach / 111320, dLon = reach / (111320 * Math.cos(lat * Math.PI / 180));
    for (let x = Math.floor(tileX(lon - dLon, z)); x <= Math.floor(tileX(lon + dLon, z)); x++)
      for (let y = Math.floor(tileY(lat + dLat, z)); y <= Math.floor(tileY(lat - dLat, z)); y++) out.add(`${z}/${x}/${y}`);
  }
  return out;
}

async function fetchTile(key: string, signal: AbortSignal): Promise<Float32Array | null> {
  try {
    const res = await fetch(`${URL0}/${key}.png`, { signal, mode: 'cors' }); if (!res.ok) return null;
    const bmp = await createImageBitmap(await res.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(256, 256) : Object.assign(document.createElement('canvas'), { width: 256, height: 256 });
    const g = c.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null; if (!g) return null;
    g.drawImage(bmp, 0, 0); bmp.close();
    const px = g.getImageData(0, 0, 256, 256).data, v = new Float32Array(256 * 256);
    for (let k = 0; k < v.length; k++) v[k] = px[k * 4]! * 256 + px[k * 4 + 1]! + px[k * 4 + 2]! / 256 - 32768;
    return v;
  } catch { return null; }
}

let loaded: Dem | null = null;
/** The heights fetched for the journey (loadDem), or null: flat by rule. */
export const demLoaded = (): Dem | null => loaded;

/** Fetch the tiles round the tracks (at most TIMEOUT ms in all) and keep them for demLoaded. */
export async function loadDem(tracks: [number, number][][], onProgress?: (f: number) => void): Promise<Dem | null> {
  let zn = ZN, near = tilesNear(tracks, zn, NEAR);
  while (near.size > MAX_NEAR && zn > ZF + 1) near = tilesNear(tracks, --zn, NEAR);
  const far = tilesNear(tracks, ZF, FAR), keys = [...near, ...far], got = new Map<string, Float32Array>();
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), TIMEOUT);   // cosmetic: the fetches' time limit
  let next = 0, done = 0, failed = 0;
  const worker = async () => { while (next < keys.length) { const k = keys[next++]!, v = await fetchTile(k, ctl.signal); if (v) got.set(k, v); else failed++; onProgress?.(++done / keys.length); } };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  clearTimeout(timer);
  if (!got.size) { loaded = null; return null; }
  const zs = [zn, ZF];
  const sample = (lat: number, lon: number, z: number): number => {
    const fx = tileX(lon, z), fy = tileY(lat, z), tx = Math.floor(fx), ty = Math.floor(fy), v = got.get(`${z}/${tx}/${ty}`); if (!v) return NaN;
    // pixel centres at half pixels; clamp at the tile's edge (a seam of half a pixel, under the metre)
    const px = Math.min(254.999, Math.max(0, (fx - tx) * 256 - 0.5)), py = Math.min(254.999, Math.max(0, (fy - ty) * 256 - 0.5));
    const a = Math.floor(px), b = Math.floor(py), u = px - a, w = py - b, k = b * 256 + a;
    return (v[k]! * (1 - u) + v[k + 1]! * u) * (1 - w) + (v[k + 256]! * (1 - u) + v[k + 257]! * u) * w;
  };
  loaded = { at: (lat, lon) => { for (const z of zs) { const h = sample(lat, lon, z); if (h === h) return h; } return NaN; }, tiles: got.size, failed };
  return loaded;
}
