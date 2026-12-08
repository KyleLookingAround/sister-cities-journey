// "Report a problem", the sending side (the panel is src/ui/report.ts): what a report holds and the one request that
// sends it. Loaded only when the panel is first opened, and nothing is sent until the player taps Send. It works in
// Solo with no account: the request carries no name, no account and no cookie, only the kind, the note, the moment
// of the journey and, if the player ticked it, the small picture they were shown. The backend, the caps and what's
// kept: docs/decisions/ADR-2026-12-07-reports.md.
import { SUPABASE_KEY, SUPABASE_URL } from './online.ts';

declare const __BUILD__: string;
declare global { interface Window { __reportTo?: string } }

export const KINDS = [
  ['looks', 'Looks wrong'], ['sounds', 'Sounds wrong'], ['stuck', 'Stuck or broken'], ['fact', 'Wrong fact about the place'], ['idea', 'An idea'],
] as const;
export type Kind = (typeof KINDS)[number][0];
export const NOTE_MAX = 500, PICTURE_MAX = 40000;

/** The build this page is: the commit it was built from ('dev' when run live). */
export const build = (): string => (typeof __BUILD__ === 'string' ? __BUILD__ : 'dev');

/** Phone, tablet or desktop, from the screen and how it's pointed at; never the browser's own description of itself. */
export function deviceClass(w = innerWidth, h = innerHeight, coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches): 'phone' | 'tablet' | 'desktop' {
  const short = Math.min(w, h);
  if (!coarse) return 'desktop';
  return short < 600 ? 'phone' : 'tablet';
}

export interface Report { kind: Kind; note: string; ctx: Record<string, unknown>; picture?: string }

/** Send it. The answer is only whether it was kept (and whether the picture was), or a plain reason. */
export async function sendReport(r: Report): Promise<{ ok: true; picture: boolean } | { ok: false; error: string }> {
  const to = window.__reportTo ?? `${SUPABASE_URL}/functions/v1/twin-towns-report`;
  try {
    const res = await fetch(to, { method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer', headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY }, body: JSON.stringify({ kind: r.kind, note: r.note.slice(0, NOTE_MAX), ctx: r.ctx, ...(r.picture ? { picture: r.picture } : {}) }) });
    const body = (await res.json().catch(() => ({}))) as { ok?: boolean; picture?: boolean; error?: string };
    if (res.ok && body.ok) return { ok: true, picture: body.picture === true };
    return { ok: false, error: typeof body.error === 'string' ? body.error.slice(0, 160) : 'Something went wrong. Please try again.' };
  } catch { return { ok: false, error: "Couldn't reach the server. Check your connection." }; }
}
