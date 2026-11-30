// A transit run's files (tools/build-transit.mjs; docs/DATA.md, The transit run): its index, `transit/<key>.json` (its
// stops, folded in with the skeleton's index so the picker lists them), and its lines and trains by region,
// `transit/lines/<key>/<region>.json`, each line in the file of every region it stops in, so a journey folds in only the
// city lines of the regions it starts and ends in (src/app/network.ts, loadLinesFor), wherever the line began.
import { writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';

/** Write a run: `index` with its corridors and patterns; `regionOf(id)` a built place's region (a station given by id). */
export function writeTransit(dir, key, cc, index, regionOf) {
  const { corridors, patterns, ...head } = index;
  const regions = new Map();
  for (const [id, c] of Object.entries(corridors)) {
    const rs = new Set([c.region, ...(c.stations ?? []).map(s => (typeof s === 'number' ? index.places[s]?.[4] : regionOf(s))).filter(Boolean)]);
    for (const r of rs) (regions.get(r) ?? regions.set(r, new Set()).get(r)).add(id);
  }
  writeFileSync(join(dir, `${key}.json`), JSON.stringify({ ...head, version: 2, country: cc, lineRegions: [...regions.keys()].sort() }) + '\n');
  const ld = join(dir, 'lines', key); rmSync(ld, { recursive: true, force: true }); mkdirSync(ld, { recursive: true });
  if (existsSync(join(dir, `${key}.lines.json`))) rmSync(join(dir, `${key}.lines.json`));
  let bytes = 0;
  for (const [r, ids] of [...regions.entries()].sort()) {
    const t = JSON.stringify({ country: cc, corridors: Object.fromEntries([...ids].sort().map(id => [id, corridors[id]])), patterns: patterns.filter(p => ids.has(p.corridor)) }) + '\n';
    bytes += t.length; writeFileSync(join(ld, `${r}.json`), t);
  }
  return { regions: regions.size, bytes };
}
