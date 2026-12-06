// Street art and legal walls into the map's spots from bulk extracts (docs/DATA.md, Culture packs and the map's spots):
// the murals and graffiti OSM maps (tourism=artwork with artwork_type mural, graffiti or street_art) as `streetart`, and
// the walls painting is allowed on (graffiti=yes, permitted or legal; a name like "legal wall" on such a wall) as
// `legalwall`, the same rule as tools/osm-to-spots.mjs's classify. Each region's spots file (src/data/packs/spots/) gets
// those inside its own spots' extent (and 1 km round), replacing its earlier streetart and legalwall spots; nothing else
// in it changes. One osmium filter an extract, so a region is a minute, not thousands of the API's boxes.
//
//    node tools/osm-art-spots.mjs data/raw/pbf/north_west-latest.osm.pbf [more.osm.pbf ...]
//
// Needs the osmium-tool CLI (apt-get install osmium-tool). The extracts (OpenStreetMap France's download server, as
// docs/DATA.md says) stay in the git-ignored data/raw/. © OpenStreetMap contributors, ODbL.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { root } from './osm-fetch.mjs';

const pbfs = process.argv.slice(2).filter(a => a.endsWith('.pbf'));
if (!pbfs.length) { console.log('usage: node tools/osm-art-spots.mjs <extract.osm.pbf> ...'); process.exit(1); }

/** A feature's tags to its spot tag, or null (tools/osm-to-spots.mjs's rule). */
function classify(t) {
  if (t.tourism === 'artwork' && /mural|graffiti|street_art/.test(t.artwork_type ?? '')) return 'streetart';
  if (['yes', 'permitted', 'legal'].includes(t.graffiti ?? '') || /\b(legal wall|hall of fame|graffiti wall)\b/i.test(t.name ?? '')) return 'legalwall';
  return null;
}
/** The middle of a GeoJSON geometry's coordinates. */
function middle(g) {
  const pts = []; const walk = c => { if (typeof c[0] === 'number') pts.push(c); else for (const x of c) walk(x); }; walk(g.coordinates);
  const lon = pts.reduce((a, p) => a + p[0], 0) / pts.length, lat = pts.reduce((a, p) => a + p[1], 0) / pts.length;
  return { lat: Math.round(lat * 1e6) / 1e6, lon: Math.round(lon * 1e6) / 1e6 };
}

const found = [];
const tmp = mkdtempSync(join(tmpdir(), 'art-spots-'));
try {
  for (const pbf of pbfs) {
    const cut = join(tmp, 'art.osm.pbf'), out = join(tmp, 'art.geojsonseq');
    execFileSync('osmium', ['tags-filter', pbf, 'nwr/tourism=artwork', 'nwr/graffiti', '-o', cut, '--overwrite'], { stdio: 'ignore' });
    execFileSync('osmium', ['export', cut, '-f', 'geojsonseq', '-o', out, '--overwrite', '-a', 'type,id'], { stdio: 'ignore' });
    let n = 0;
    for (const line of readFileSync(out, 'utf8').split('\n')) {
      const s = line.replace(/^\x1e/, '').trim(); if (!s) continue;
      const f = JSON.parse(s), t = f.properties ?? {}, tag = classify(t); if (!tag || !f.geometry) continue;
      found.push({ tag, ...middle(f.geometry), ...(t.name ? { name: t.name } : {}), osm: `${t['@type'] ?? 'node'}/${t['@id'] ?? ''}` }); n++;
    }
    console.log(`${pbf}: ${n} street art and legal walls`);
  }
} finally { rmSync(tmp, { recursive: true, force: true }); }

const dir = join(root, 'src/data/packs/spots');
for (const f of readdirSync(dir).filter(x => x.endsWith('.json'))) {
  const path = join(dir, f), j = JSON.parse(readFileSync(path, 'utf8')), spots = j.spots ?? [];
  const base = spots.filter(s => s.tag !== 'streetart' && s.tag !== 'legalwall'); if (!base.length) continue;
  const lat = base.map(s => s.lat), lon = base.map(s => s.lon), pad = 0.01;
  const box = [Math.min(...lat) - pad, Math.min(...lon) - pad * 1.6, Math.max(...lat) + pad, Math.max(...lon) + pad * 1.6];
  const mine = found.filter(s => s.lat >= box[0] && s.lat <= box[2] && s.lon >= box[1] && s.lon <= box[3]);
  // only where an extract covers the region (its spots are kept as they were otherwise)
  if (!mine.length && !spots.some(s => s.tag === 'streetart' || s.tag === 'legalwall')) continue;
  const seen = new Set(), add = mine.filter(s => !seen.has(s.osm) && seen.add(s.osm));
  j.spots = [...base, ...add].sort((a, b) => a.tag.localeCompare(b.tag) || a.lat - b.lat || a.lon - b.lon);
  const counts = { streetart: add.filter(s => s.tag === 'streetart').length, legalwall: add.filter(s => s.tag === 'legalwall').length };
  j.note = (j.note ?? '').replace(/ Street art and legal walls: .*$/, '') + ` Street art and legal walls: ${counts.streetart} streetart, ${counts.legalwall} legalwall, from bulk extracts by tools/osm-art-spots.mjs.`;
  writeFileSync(path, JSON.stringify(j, null, 0).replace(/\},\{/g, '},\n{') + '\n');
  console.log(`${f}: ${counts.streetart} streetart, ${counts.legalwall} legalwall`);
}
