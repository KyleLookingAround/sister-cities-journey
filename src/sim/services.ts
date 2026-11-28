// The runs a rail leg offers: the leg itself is the default run, and `leg.services` lists the others (another
// operator, another platform), each a full leg once resolved, with its own track, calls, speeds, features and
// announcements. route.ts's runIds and runOf resolve them where it has them; until then, and for a leg with no list,
// they're merged here: a run's own fields over the leg's. A run with `alt: { of, place, platform }` is another run
// leaving from a different platform: what a platform alteration switches to. Read defensively: the format is growing.
import * as routeMod from './route.ts';
import type { RailLegDef } from './types.ts';

export interface RunAlt { of: string; place: string; platform: string }
export interface Run { id: string; leg: RailLegDef; alt: RunAlt | null }

type Loose = Partial<RailLegDef> & { id?: string; alt?: RunAlt };
interface RouteHelpers { runIds?: (leg: RailLegDef) => string[]; runOf?: (leg: RailLegDef, id: string) => RailLegDef }

export function runsOf(leg: RailLegDef): Run[] {
  const h = routeMod as unknown as RouteHelpers;
  const list = (leg as unknown as { services?: Loose[] }).services;
  const altOf = (id: string, l: RailLegDef): RunAlt | null => {
    const a = (l as unknown as { alt?: RunAlt }).alt ?? (Array.isArray(list) ? list.find(s => s.id === id)?.alt : undefined);
    return a && typeof a.of === 'string' ? a : null;
  };
  if (typeof h.runIds === 'function' && typeof h.runOf === 'function') {
    const ids = h.runIds(leg);
    if (ids.length) return ids.map(id => { const l = h.runOf!(leg, id); return { id, leg: l, alt: altOf(id, l) }; });
  }
  if (!Array.isArray(list) || !list.length) return [{ id: leg.id, leg, alt: null }];
  return list.map((s, i) => {
    const l = { ...leg, ...s, service: { ...leg.service, ...(s.service ?? {}) } } as RailLegDef;
    for (const k of ['track', 'calls', 'speeds'] as const) if (!Array.isArray(s[k]) || (s[k] as unknown[]).length < 2 && k !== 'speeds') (l as unknown as Record<string, unknown>)[k] = leg[k];
    const id = s.id ?? `${leg.id}-${i}`;
    return { id, leg: l, alt: altOf(id, l) };
  });
}

/** The runs a player can choose: every run that isn't another's platform alteration. */
export const choosable = (runs: Run[]): Run[] => runs.filter(r => !r.alt);
