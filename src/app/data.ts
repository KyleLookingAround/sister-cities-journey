// The data the page fetches as files, not code (docs/DESIGN.md, Loading): the network's, the skeleton's, the built-up
// land's and the culture packs' JSON, each a hashed file of its own the service worker keeps (vite.config.ts,
// dataFiles), found through one manifest. dataFiles(folder) gives loaders keyed as import.meta.glob would key them
// ('../data/<folder>/<name>.json'), so a missing file reads as a missing key.
import { manifest, urlOf } from 'virtual:data';
import { expandLines } from '../sim/compact.ts';

export type Loaders<T> = Record<string, () => Promise<T>>;

/** A data file's JSON, its compact lines expanded (src/sim/compact.ts; a failed or refused fetch rejects, for
 *  src/app/retry.ts to try again). */
export const fetchData = <T>(url: string): Promise<T> =>
  fetch(url).then(r => (r.ok ? r.text() : Promise.reject(new Error(`${r.status} ${url}`)))).then(t => expandLines(JSON.parse(t) as T));

/** The data files in a folder of src/data ('network/places'; `*` for any one folder: 'network/skeleton/transit/lines/*';
 *  `/**` for the folder and every folder under it: 'packs/**'). */
export function dataFiles<T>(folder: string): Loaders<T> {
  const re = new RegExp('^' + folder.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\/\*\*$/, '\0').replace(/\*/g, '[^/]+').replace('\0', '(/.+)?') + '$'), out: Loaders<T> = {};
  for (const [dir, files] of Object.entries(manifest)) if (re.test(dir)) for (const name of Object.keys(files)) out[`../data/${dir}/${name}.json`] = () => fetchData<T>(urlOf(dir, name));
  return out;
}
