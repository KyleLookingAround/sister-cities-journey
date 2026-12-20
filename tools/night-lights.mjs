// How lit the land is at night, for the town glow on the horizon (src/render/townglow.ts): NASA's Black Marble (VIIRS
// day/night band, the 2016 composite) over Europe, from NASA's GIBS map service, kept to its lights.
//   node tools/night-lights.mjs [--refetch]
// Fetches the map once into data/raw/black-marble/ (not committed), takes its brightness less the faint tint of the dark
// land, and writes public/night/lights.png: one grey byte a pixel, 0.05 degrees a pixel (about 5 km), from 11°W to
// 32°E and 34°N to 62°N (docs/DATA.md, The night's lights).
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const BOX = { west: -11, east: 32, south: 34, north: 62 }, STEP = 0.05;
const W = Math.round((BOX.east - BOX.west) / STEP), H = Math.round((BOX.north - BOX.south) / STEP);
const raw = join(root, 'data/raw/black-marble/europe-2016.png');
/** The dark land's own faint tint in the composite, taken off so only the lights are left. */
const FLOOR = 22;

if (!existsSync(raw) || process.argv.includes('--refetch')) {
  mkdirSync(dirname(raw), { recursive: true });
  const url = 'https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0'
    + `&LAYERS=VIIRS_Black_Marble&STYLES=&CRS=EPSG:4326&BBOX=${BOX.south},${BOX.west},${BOX.north},${BOX.east}`
    + `&WIDTH=${W}&HEIGHT=${H}&FORMAT=image/png&TIME=2016-01-01`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`night-lights: GIBS answered ${res.status}`);
  writeFileSync(raw, Buffer.from(await res.arrayBuffer()));
}
const { data, info } = await sharp(raw).removeAlpha().greyscale().raw().toBuffer({ resolveWithObject: true });
if (info.width !== W || info.height !== H) throw new Error(`night-lights: expected ${W}x${H}, got ${info.width}x${info.height}`);
const out = Buffer.alloc(W * H);
for (let i = 0; i < out.length; i++) out[i] = Math.max(0, Math.round((data[i] - FLOOR) * 255 / (255 - FLOOR)));
mkdirSync(join(root, 'public/night'), { recursive: true });
await sharp(out, { raw: { width: W, height: H, channels: 1 } }).png({ compressionLevel: 9 }).toFile(join(root, 'public/night/lights.png'));
let lit = 0; for (const v of out) if (v > 0) lit++;
console.log(`night-lights: ${W}x${H}, ${Math.round(lit / out.length * 100)}% of it lit`);
