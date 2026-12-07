// The traveller between journeys (a journey that goes on, docs/DESIGN.md): where they last arrived and at what clock,
// kept on the device beside the prefs, so the next journey can carry on from there. Its own version, never in the
// journey's save: a journey's save is dropped when it ends, the traveller stays.
import { load, save } from './storage.ts';

export const TRAVELLER_KEY = 'window-seat-traveller';
export const TRAVELLER_VERSION = 1;
/** Where the traveller is: a place's id, the clock there (s after midnight on `date`, the place's local day) and the
 *  region it's in. */
export interface Traveller { v: number; at: string; clock: number; date: string; region: string }

/** The traveller kept on the device, if any and of this version. */
export function traveller(): Traveller | null {
  const t = load<Traveller>(TRAVELLER_KEY);
  return t && t.v === TRAVELLER_VERSION && typeof t.at === 'string' && Number.isFinite(t.clock) ? t : null;
}
/** Keep where the traveller has arrived. A clock past midnight is the next day's. */
export function arrivedAt(at: string, clock: number, date: string, region: string): Traveller {
  const day = Math.floor(clock / 86400), d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + day);
  const t: Traveller = { v: TRAVELLER_VERSION, at, clock: clock - day * 86400, date: d.toISOString().slice(0, 10), region };
  save(TRAVELLER_KEY, t);
  return t;
}
