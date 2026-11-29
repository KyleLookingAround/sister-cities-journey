// The runs a rail leg offers: the leg itself is the default run, and `leg.services` lists the others (another
// operator, another platform), each a full leg once resolved, with its own track, calls, speeds, features and
// announcements. route.ts's runIds and runOf resolve them where it has them; until then, and for a leg with no list,
// they're merged here: a run's own fields over the leg's. A run with `alt: { of, place, platform }` is another run
// leaving from a different platform: what a platform alteration switches to. Read defensively: the format is growing.
import * as routeMod from './route.ts';
import type { RailLegDef } from './types.ts';

export interface RunAlt { of: string; place: string; platform: string }
/** A train the leg offers: its id, as a full leg, the run it's a platform alteration of, and its service pattern. */
export interface Run { id: string; leg: RailLegDef; alt: RunAlt | null; pattern: string | null }

type Loose = Partial<RailLegDef> & { id?: string; alt?: RunAlt };
interface RouteHelpers { runIds?: (leg: RailLegDef) => string[]; runOf?: (leg: RailLegDef, id: string) => RailLegDef }

export function runsOf(leg: RailLegDef): Run[] { return withPasses(resolve(leg)); }

/** A run passes the stations another run calls at between its own ends, where its data doesn't already say so. */
function withPasses(runs: Run[]): Run[] {
  for (const r of runs) {
    const c = r.leg.calls, a = c[0]?.at ?? 0, b = c[c.length - 1]?.at ?? 0, mine = new Set(c.map(x => x.place));
    const passes = [...(r.leg.passes ?? [])], have = new Set(passes.map(p => p.place));
    for (const o of runs) if (o.leg.track === r.leg.track || o.leg.track.length === r.leg.track.length)
      for (const x of o.leg.calls) if (!mine.has(x.place) && !have.has(x.place) && x.at > a && x.at < b) { passes.push({ place: x.place, at: x.at }); have.add(x.place); }
    passes.sort((p, q) => p.at - q.at);
    if (passes.length !== (r.leg.passes ?? []).length) r.leg = { ...r.leg, passes };
  }
  return runs;
}

function resolve(leg: RailLegDef): Run[] {
  const h = routeMod as unknown as RouteHelpers;
  const list = (leg as unknown as { services?: Loose[] }).services;
  const patternOf = (id: string): string | null => (Array.isArray(list) ? (list.find(s => s.id === id) as { pattern?: string } | undefined)?.pattern : undefined) ?? null;
  const altOf = (id: string, l: RailLegDef): RunAlt | null => {
    const a = (l as unknown as { alt?: RunAlt }).alt ?? (Array.isArray(list) ? list.find(s => s.id === id)?.alt : undefined);
    return a && typeof a.of === 'string' ? a : null;
  };
  if (typeof h.runIds === 'function' && typeof h.runOf === 'function') {
    const ids = h.runIds(leg);
    if (ids.length) return ids.map(id => { const l = h.runOf!(leg, id); return { id, leg: l, alt: altOf(id, l), pattern: patternOf(id) }; });
  }
  if (!Array.isArray(list) || !list.length) return [{ id: leg.id, leg, alt: null, pattern: null }];
  return list.map((s, i) => {
    const l = { ...leg, ...s, service: { ...leg.service, ...(s.service ?? {}) } } as RailLegDef;
    for (const k of ['track', 'calls', 'speeds'] as const) if (!Array.isArray(s[k]) || (s[k] as unknown[]).length < 2 && k !== 'speeds') (l as unknown as Record<string, unknown>)[k] = leg[k];
    // features re-measured along the run's own track: featureAt { id: [from, to] }
    const at = (s as { featureAt?: Record<string, [number, number]> }).featureAt;
    if (at && typeof at === 'object') l.features = leg.features.flatMap(f => (Array.isArray(at[f.id]) ? [{ ...f, from: at[f.id]![0], to: at[f.id]![1] }] : []));
    const id = s.id ?? `${leg.id}-${i}`;
    return { id, leg: l, alt: altOf(id, l), pattern: patternOf(id) };
  });
}

/** The runs a player can choose: every run that isn't another's platform alteration. */
export const choosable = (runs: Run[]): Run[] => runs.filter(r => !r.alt);
