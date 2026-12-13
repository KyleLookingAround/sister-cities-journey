// A hosted tile's text, fetched with patience and remembered when it isn't there. The free host is asked again after a
// while when it's busy (429), failing (5xx) or out of reach (src/app/retry.ts); a tile it hasn't got (404, or 400 with
// `not_found`, as Supabase Storage answers for a missing object) is remembered as absent for the session after its first
// answer, so the loader doesn't ask for it again each time the square comes back into range (one branch's manifest naming
// a deleted folder asked for each square up to 41 times in 30 s): the square stays bare ground.
import { retrying } from '../../app/retry.ts';

/** The tiles the host said it hasn't got, by url, for the session. */
const ABSENT = new Set<string>();

/** Whether an answer means the tile isn't there (not worth asking again): any 4xx but 408 and 429. */
export const absentStatus = (status: number): boolean => status >= 400 && status < 500 && status !== 408 && status !== 429;

/** A hosted tile's text, null if the host hasn't got it (remembered) or never answered after a few tries. */
export async function hostedText(url: string, get: (url: string) => Promise<Response> = u => fetch(u), tries = 5, wait = 1000): Promise<string | null> {
  if (ABSENT.has(url)) return null;
  return retrying(async () => {
    const res = await get(url);
    if (res.ok) return await res.text();
    if (absentStatus(res.status)) { ABSENT.add(url); return null; }
    throw new Error(`${res.status} ${url}`);
  }, tries, wait, url);
}

/** Forget what was found absent (the checks, and a manifest changed under a running page). */
export function forgetAbsent(): void { ABSENT.clear(); }
