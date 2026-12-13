// The culture packs' index (docs/decisions/ADR-2026-11-29-packs-and-tags.md, docs/DESIGN.md Loading): each pack's key
// with the box its `where` covers ([south, west, north, east], from its box, ring and circles; null where it names
// only places) and the places it names, and the regions that have map spots. The page fetches only the packs a
// journey's bounds meet and its region's spots (src/app/packs.ts), with the journey, not in the game's code.
// Generated, never committed (src/data/packs-index.json, git-ignored; tools/generate.mjs).
//   node tools/packs-index.mjs
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), dir = join(root, 'src/data/packs');

/** The box a pack's `where` covers, or null if it has none (places alone). */
export function boxOf(w = {}) {
  const lat = [], lon = [];
  for (const [a, o] of w.ring ?? []) { lat.push(a); lon.push(o); }
  if (w.box) { const [s, wst, n, e] = w.box; lat.push(s, n); lon.push(wst, e); }
  for (const [a, o, km] of w.around ?? []) { const dl = km / 111, dn = km / (111 * Math.cos(a * Math.PI / 180)); lat.push(a - dl, a + dl); lon.push(o - dn, o + dn); }
  return lat.length ? [Math.min(...lat), Math.min(...lon), Math.max(...lat), Math.max(...lon)].map(v => Math.round(v * 1000) / 1000) : null;
}

export function index() {
  const packs = {}, spots = [];
  const walk = sub => {
    for (const e of readdirSync(join(dir, sub), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const rel = sub ? `${sub}/${e.name}` : e.name;
      if (e.isDirectory()) walk(rel);
      else if (e.name.endsWith('.json')) {
        const key = rel.slice(0, -5);
        if (key.startsWith('spots/')) { spots.push(key.slice(6)); continue; }
        const w = JSON.parse(readFileSync(join(dir, rel), 'utf8')).where ?? {};
        packs[key] = { box: boxOf(w), ...(w.places?.length ? { places: w.places } : {}) };
      }
    }
  };
  walk('');
  return { packs, spots };
}

export function write() { const i = index(); writeFileSync(join(root, 'src/data/packs-index.json'), JSON.stringify(i) + '\n'); return i; }

if (process.argv[1] && relative(process.argv[1], fileURLToPath(import.meta.url)) === '') { const i = write(); console.log(`packs index: ${Object.keys(i.packs).length} packs, ${i.spots.length} regions of spots`); }
