#!/usr/bin/env node
// The ground's classes from CORINE Land Cover 2018 (docs/DATA.md), as slippy-map tiles the page reads where the map is
// silent (src/data/landcover.json: the classes, the zoom, the tiles made). For each tile at that zoom over the areas
// asked, it asks the EEA's map service (the CLC2018_WM MapServer's export, Web Mercator, 256 px) for the land cover drawn
// in the standard CLC colours, palette-indexed, so each pixel's colour names its CLC class exactly; maps the class to
// ours; and writes a grey PNG, one byte a pixel (class in the low 3 bits), to public/landcover/<z>/<x>/<y>.png. A tile
// with nothing of ours in it is left out. Nothing raw is kept.
//   node tools/landcover.mjs --bbox 55.85,-5.15,56.9,-4.2 [--bbox ...] [--showcase]
// --showcase does the four showcase journeys' areas and the moor control (the Hope Valley).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const TABLE = join(root, 'src/data/landcover.json'), OUT = join(root, 'public/landcover');
const SERVICE = 'https://image.discomap.eea.europa.eu/arcgis/rest/services/Corine/CLC2018_WM/MapServer';
const table = JSON.parse(readFileSync(TABLE, 'utf8')), Z = table.zoom;
const SHOWCASE = [
  [55.84, -5.2, 56.9, -4.15],    // the West Highland, Glasgow to Fort William over Rannoch
  [53.37, -2.27, 53.5, -2.12],   // Stockport to Manchester Piccadilly
  [50.33, -4.2, 50.75, -3.45],   // Exeter to Plymouth by Dawlish
  [46.45, 9.35, 46.8, 9.95],     // the Albula
  [53.3, -2.1, 53.45, -1.45],    // the moor control: the Hope Valley over the Peak
];

const args = process.argv.slice(2), boxes = [];
for (let i = 0; i < args.length; i++) if (args[i] === '--bbox') boxes.push(args[++i].split(',').map(Number));
if (args.includes('--showcase')) boxes.push(...SHOWCASE);
if (!boxes.length) { console.log('give --bbox s,w,n,e or --showcase'); process.exit(1); }

// the legend's colours to CLC codes (each swatch's middle pixel)
const legend = await (await fetch(`${SERVICE}/legend?f=json`)).json();
const colourToClc = new Map();
for (const e of legend.layers[0].legend) {
  const { data } = await sharp(Buffer.from(e.imageData, 'base64')).raw().ensureAlpha().toBuffer({ resolveWithObject: true });
  const i = (10 * 20 + 10) * 4; colourToClc.set((data[i] << 16) | (data[i + 1] << 8) | data[i + 2], Number(e.values[0]));
}
const clcToOurs = new Map(); for (const c of table.classes) for (const code of c.clc) clcToOurs.set(code, c.id);
const palette = [...colourToClc.entries()].map(([rgb, clc]) => ({ r: rgb >> 16, g: (rgb >> 8) & 255, b: rgb & 255, ours: clcToOurs.get(clc) ?? 0 }));
/** A pixel's class: its colour's CLC class, or the nearest legend colour's where the service softened an edge. */
const classOf = (r, g, b) => {
  const exact = colourToClc.get((r << 16) | (g << 8) | b); if (exact !== undefined) return clcToOurs.get(exact) ?? 0;
  let best = 0, d0 = 1e9; for (const p of palette) { const d = (p.r - r) ** 2 + (p.g - g) ** 2 + (p.b - b) ** 2; if (d < d0) { d0 = d; best = p.ours; } }
  return d0 < 600 ? best : 0;
};

const tileX = lon => Math.floor((lon + 180) / 360 * 2 ** Z);
const tileY = lat => { const r = lat * Math.PI / 180; return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** Z); };
const R = 6378137, merc = n => (n / 2 ** Z) * 2 * Math.PI * R - Math.PI * R;
const made = new Set(table.tiles);
for (const [s, w, n, e] of boxes) for (let x = tileX(w); x <= tileX(e); x++) for (let y = tileY(n); y <= tileY(s); y++) {
  const key = `${Z}/${x}/${y}`;
  const xmin = merc(x), xmax = merc(x + 1), ymax = -merc(y), ymin = -merc(y + 1);
  const url = `${SERVICE}/export?bbox=${xmin},${ymin},${xmax},${ymax}&bboxSR=3857&imageSR=3857&size=256,256&format=png&transparent=false&f=image`;
  const res = await fetch(url); if (!res.ok) { console.log(`${key}: ${res.status}`); continue; }
  const { data } = await sharp(Buffer.from(await res.arrayBuffer())).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const out = Buffer.alloc(256 * 256), seen = new Array(8).fill(0);
  for (let i = 0; i < out.length; i++) { const c = classOf(data[i * 3], data[i * 3 + 1], data[i * 3 + 2]); out[i] = c; seen[c]++; }
  const ours = out.length - seen[0];
  if (!ours) { made.delete(key); console.log(`${key}: nothing of ours`); continue; }
  mkdirSync(join(OUT, String(Z), String(x)), { recursive: true });
  await sharp(out, { raw: { width: 256, height: 256, channels: 1 } }).png({ compressionLevel: 9, palette: false }).toFile(join(OUT, `${key}.png`));
  made.add(key);
  console.log(`${key}: ${table.classes.slice(1).map(c => `${c.name} ${(seen[c.id] / out.length * 100).toFixed(0)}%`).filter(t => !t.endsWith(' 0%')).join(', ')}`);
}
table.tiles = [...made].sort();
writeFileSync(TABLE, JSON.stringify(table, null, 2) + '\n');
console.log(`${table.tiles.length} tiles listed in src/data/landcover.json`);
