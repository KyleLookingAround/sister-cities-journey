// The town glow on the night's horizon (src/render/sky.ts), by rule from how lit the land is: NASA's Black Marble over
// Europe (tools/night-lights.mjs, public/night/lights.png, about 5 km a pixel), loaded the first time it gets dark.
// For where the passenger is, the light of the land round about is summed in each of GLOW_BINS directions out to
// GLOW_REACH km, each place's light falling off with its distance (sky glow reaches tens of kilometres: a city's dome is
// plain from 30 km and a town's from 10), so the horizon glows over the city ahead and stays dark over the empty moor.
// Outside the map's box, no glow.

/** The directions the horizon's glow is worked out in (bearings from north, clockwise, evenly). */
export const GLOW_BINS = 32;
/** How far out the land's light is summed (km), and the step out along each direction. */
const GLOW_REACH = 60, STEP = 2;
const BOX = { west: -11, east: 32, south: 34, north: 62 }, DEG = 0.05;

let lights: { w: number; h: number; px: Uint8ClampedArray } | null = null;
let asked = false, gone = false;

/** Whether the map of the night's lights has come, or couldn't be had (nothing more to wait for). */
export function lightsSettled(): boolean { return !!lights || gone; }

/** Load the map of the night's lights (once; null until it's in). */
export function nightLights(): boolean {
  if (lights) return true;
  if (asked || typeof document === 'undefined') return false;
  asked = true;
  const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  const img = new Image();
  img.onload = () => {
    const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
    const ctx = cv.getContext('2d', { willReadFrequently: true }); if (!ctx) return;
    ctx.drawImage(img, 0, 0);
    const rgba = ctx.getImageData(0, 0, img.width, img.height).data, px = new Uint8ClampedArray(img.width * img.height);
    for (let i = 0; i < px.length; i++) px[i] = rgba[i * 4]!;
    lights = { w: img.width, h: img.height, px };
  };
  img.onerror = () => { gone = true; };
  img.src = `${base}night/lights.png`;
  return false;
}

/** The light of the land at a point (0 to 1), bilinear between the map's pixels; 0 off the map. */
function lightAt(lat: number, lon: number): number {
  if (!lights) return 0;
  const x = (lon - BOX.west) / DEG - 0.5, y = (BOX.north - lat) / DEG - 0.5;
  if (x < 0 || y < 0 || x >= lights.w - 1 || y >= lights.h - 1) return 0;
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, w = lights.w, p = lights.px;
  const a = p[j * w + i]!, b = p[j * w + i + 1]!, c = p[(j + 1) * w + i]!, d = p[(j + 1) * w + i + 1]!;
  return ((a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy) / 255;
}

/** The town glow round a place into out (GLOW_BINS values, from north clockwise, about 1 for a big city's dome 20 km
 *  off), and the light overhead (the sky's brightening, for the stars). False while the map isn't in yet. */
export function glowAround(lat: number, lon: number, out: Float32Array): { ok: boolean; overhead: number } {
  if (!lights) return { ok: false, overhead: 0 };
  const kLat = 1 / 111.2, kLon = 1 / (111.2 * Math.cos(lat * Math.PI / 180));
  let overhead = 0;
  for (let b = 0; b < GLOW_BINS; b++) {
    const th = (b / GLOW_BINS) * Math.PI * 2, n = Math.cos(th), e = Math.sin(th);
    let sum = 0;
    for (let r = STEP; r <= GLOW_REACH; r += STEP) {
      const l = lightAt(lat + n * r * kLat, lon + e * r * kLon);
      // (a place's glow falls off a little faster than with its distance: the ring's width over the distance, eased)
      sum += l * STEP / Math.pow(Math.max(r, 3), 1.25);
      if (r <= 12) overhead += l / Math.max(r, 3);
    }
    out[b] = sum * 2.2;
  }
  return { ok: true, overhead: Math.min(1, overhead / GLOW_BINS * 1.5) };
}
