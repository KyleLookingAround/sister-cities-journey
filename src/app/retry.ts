// Fetching with patience (docs/DESIGN.md, Loading): a file is tried again after a while, a few times, waiting longer
// each time, before it's given up; a long journey never fails for one file.

/** get() until it resolves, at most `tries` times, waiting wait, 2 wait, 4 wait ... ms between; null if it never does. */
export async function retrying<T>(get: () => Promise<T>, tries = 4, wait = 800): Promise<T | null> {
  for (let k = 0; k < tries; k++) {
    try { return await get(); } catch { if (k < tries - 1) await new Promise(r => setTimeout(r, wait * 2 ** k)); }   // cosmetic: when to try again
  }
  return null;
}
