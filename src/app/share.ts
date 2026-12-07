// A journey's own address, for "Share this journey" and the journey pages (docs/DESIGN.md, Journey and station pages):
// ?from=<place id>&to=<place id>, then what makes it that exact ride: the time of day (`when`, the start screen's) or an
// exact start clock (`at`, which beats `when`), the train (`run`), the day (`date`) and the journey's seed (`seed`).
// Agreed with the planner (src/app/network.ts reads from, to, at and run; src/main.ts reads when and seed).
import { WHENS, type When } from '../sim/timeofday.ts';

export interface ShareParts { from: string; to: string; when?: When; at?: string; run?: string; date?: string; seed?: number }

/** The address of a journey under a base (the page's own address without its query). */
export function shareUrl(base: string, p: ShareParts): string {
  const q = new URLSearchParams({ from: p.from, to: p.to });
  if (p.at) q.set('at', p.at); else if (p.when) q.set('when', p.when);
  if (p.run) q.set('run', p.run);
  if (p.date) q.set('date', p.date);
  if (p.seed !== undefined) q.set('seed', String(p.seed >>> 0));
  return `${base}?${q.toString()}`;
}

/** The time of day an address asks for (?when=), or null when it asks for none or one the start screen doesn't offer. */
export function whenAsked(search: string): When | null {
  const w = new URLSearchParams(search).get('when');
  return WHENS.some(x => x.id === w) ? (w as When) : null;
}

/** The seed an address asks for (?seed=), a whole number taken as 32 bits, or null. */
export function seedAsked(search: string): number | null {
  const s = new URLSearchParams(search).get('seed');
  return s !== null && /^\d{1,10}$/.test(s) ? Number(s) >>> 0 : null;
}
