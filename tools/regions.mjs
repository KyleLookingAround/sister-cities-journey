// One loader for a region's files (src/data/regions/<id>/: tiles.json, terrain/base.json, terrain/fine/<i>_<j>.txt,
// world/<key>.txt), so a tool that reads regions doesn't care where they come from (docs/DATA.md, The data bundle;
// docs/streams/pipeline.md, step 4c). Today they're committed. Once regions/ leaves git (step 4c), `npm run data` unpacks
// the bundle pinned by data/version.json into the same folder, and this fetches it first if the folder is missing.
// Writers still write to src/data/regions/<id>/ as now (regionDir); the Data workflow publishes what they wrote.
//
//    const r = await regionFiles('exeter-plymouth');   // null when there's no such region
//    r.files                  every file, relative to the region's folder, sorted ('terrain/base.json', 'tiles.json', ...)
//    r.has('tiles.json')      r.read('world/12_34.txt') (a Buffer)      r.json('tiles.json')      r.dir (absolute)
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DATA, materialise, readPin } from './data.mjs';

export const REGIONS = join(DATA, 'regions');

/** A region's folder, for a writer (it may not exist yet). */
export const regionDir = (id, base = REGIONS) => join(base, id);

/** The regions there are files for, sorted. */
export async function regionIds(base = REGIONS) {
  await present(base);
  return existsSync(base) ? readdirSync(base, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name).sort() : [];
}

/** A region's files, read lazily (a terrain base can be several MB), or null when it has none. */
export async function regionFiles(id, base = REGIONS) {
  await present(base);
  const dir = regionDir(id, base);
  if (!existsSync(dir)) return null;
  const files = [];
  const walk = rel => { for (const e of readdirSync(join(dir, rel), { withFileTypes: true })) { const r = rel ? `${rel}/${e.name}` : e.name; if (e.isDirectory()) walk(r); else if (e.isFile()) files.push(r); } };
  walk('');
  files.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const set = new Set(files);
  const read = rel => { if (!set.has(rel)) throw new Error(`regions: ${id} has no ${rel}`); return readFileSync(join(dir, rel)); };
  return { id, dir, files, has: rel => set.has(rel), read, json: rel => JSON.parse(read(rel).toString('utf8')) };
}

// After step 4c a fresh tree has no regions/ until the bundle is unpacked: bring the tree to pin + data/incoming once.
let fetched;
function present(base) {
  if (base !== REGIONS || existsSync(base)) return Promise.resolve();
  const pin = readPin();
  if (!pin?.folders?.includes('regions')) return Promise.resolve();
  return (fetched ??= materialise(pin).then(() => undefined));
}
