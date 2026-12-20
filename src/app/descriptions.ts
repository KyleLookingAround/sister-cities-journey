// The sights' descriptions files (src/data/descriptions/<cc>.json, src/sim/descriptions.ts), fetched only when a sight in
// that country is first tapped or named, never with the start-up load, and kept for the visit. A country with no file
// (or one that won't load) has no descriptions: the card names the sight without one.
import type { DescriptionsDef } from '../sim/types.ts';
import { describe } from '../sim/descriptions.ts';
import { dataFiles } from './data.ts';
import { retrying } from './retry.ts';

const FILES = dataFiles<DescriptionsDef>('descriptions'), got = new Map<string, Promise<DescriptionsDef | null>>();

/** A country's descriptions file (ISO code, GB), fetched the first time it's asked for. */
export function descriptionsOf(cc: string): Promise<DescriptionsDef | null> {
  let p = got.get(cc);
  if (!p) { const f = FILES[`../data/descriptions/${cc}.json`]; p = f ? retrying(f, 3, 800, `descriptions ${cc}`) : Promise.resolve(null); got.set(cc, p); }
  return p;
}

/** A sight's one line in a language (its country's file fetched if it isn't yet), or null. */
export async function descriptionOf(cc: string, qid: string, lang = 'en'): Promise<ReturnType<typeof describe>> {
  return describe(await descriptionsOf(cc), qid, lang);
}
