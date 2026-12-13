// Fetching with patience (docs/DESIGN.md, Loading): a file is tried again after a while, a few times, waiting longer
// each time, before it's given up; a long journey never fails for one file. What was given up is kept in a list
// (givenUp(), window.__gaveUp for the checks), so a place drawn from the skeleton because its file never came can be told
// from one that has no file.

/** A file given up: what it was (the caller's name for it, or the last error), how many tries, and when (ms since load). */
export interface GaveUp { what: string; tries: number; at: number }
const GAVE_UP: GaveUp[] = [];
/** At most this many are kept, the earliest. */
export const GAVE_UP_KEPT = 100;

/** The files given up so far this session, oldest first. */
export const givenUp = (): readonly GaveUp[] => GAVE_UP;

/** get() until it resolves, at most `tries` times, waiting wait, 2 wait, 4 wait ... ms between; null if it never does,
 *  recorded in givenUp() under `what` (else the last error's message). */
export async function retrying<T>(get: () => Promise<T>, tries = 4, wait = 800, what?: string): Promise<T | null> {
  let last: unknown;
  for (let k = 0; k < tries; k++) {
    try { return await get(); } catch (e) { last = e; if (k < tries - 1) await new Promise(r => setTimeout(r, wait * 2 ** k)); }   // cosmetic: when to try again
  }
  if (GAVE_UP.length < GAVE_UP_KEPT) GAVE_UP.push({ what: what ?? (last instanceof Error ? last.message : String(last)).slice(0, 200), tries, at: Math.round(performance.now()) });
  return null;
}
