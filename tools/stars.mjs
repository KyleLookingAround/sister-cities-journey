// The night sky's stars (src/render/sky.ts): the Yale Bright Star Catalogue, 5th revised edition (Hoffleit and Warren,
// 1991), every star to magnitude 5.5, the faintest a dark country sky shows plainly, about 2,900 of them.
//   node tools/stars.mjs [data/raw/bsc5.dat.gz]
// Reads the catalogue's fixed-width file (from http://tdc-www.harvard.edu/catalogs/bsc5.dat.gz, kept in data/raw/, not
// committed) and writes src/data/stars.json: each star's right ascension and declination (J2000, degrees), its visual
// magnitude and its B-V colour index, flat, four numbers a star (docs/DATA.md, The stars).
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = process.argv[2] ?? join(root, 'data/raw/bsc5.dat.gz');
const LIMIT = 5.5;

const text = gunzipSync(readFileSync(src)).toString('latin1');
const col = (line, a, b) => line.slice(a - 1, b).trim();
const stars = [];
for (const line of text.split('\n')) {
  if (line.length < 107) continue;
  const rh = col(line, 76, 77), vmag = col(line, 103, 107);
  if (!rh || !vmag) continue;   // a few entries (novae, objects since removed) have no position or magnitude
  const mag = Number(vmag);
  if (!(mag <= LIMIT)) continue;
  const ra = (Number(rh) + Number(col(line, 78, 79)) / 60 + Number(col(line, 80, 83)) / 3600) * 15;
  const sign = col(line, 84, 84) === '-' ? -1 : 1;
  const dec = sign * (Number(col(line, 85, 86)) + Number(col(line, 87, 88)) / 60 + Number(col(line, 89, 90)) / 3600);
  const bv = Number(col(line, 110, 114) || '0.6');
  stars.push(Math.round(ra * 100) / 100, Math.round(dec * 100) / 100, mag, Number.isFinite(bv) ? bv : 0.6);
}
const out = {
  note: 'The Yale Bright Star Catalogue, 5th revised edition (Hoffleit and Warren, 1991), from the Harvard-Smithsonian Center for Astrophysics, every star to magnitude 5.5: right ascension and declination (J2000, degrees), visual magnitude and B-V colour index, four numbers a star. Made by tools/stars.mjs.',
  limit: LIMIT,
  stars,
};
writeFileSync(join(root, 'src/data/stars.json'), JSON.stringify(out) + '\n');
console.log(`stars: ${stars.length / 4} to magnitude ${LIMIT}, ${Math.round(JSON.stringify(out).length / 1024)} KB`);
