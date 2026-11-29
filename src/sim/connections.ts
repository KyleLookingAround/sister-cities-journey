// The ways a route can be made (waysOf) and the odds of its line being blocked (blockedOdds); and, for the tools'
// route files, a route's connections: the legs beyond its first train and the other ways to go, kept in a file of their own beside
// the route (data/routes/<route>.connections.json, written by tools/osm-to-connections.mjs; the tools' working files, folded into the network by tools/routes-to-network.mjs) and merged into it
// here, so the route file and its connections can be rebuilt apart. Places merge field by field: a platform with the
// same id is replaced (sided for the connection's leg), paths are added, anything else new is set; legs and ways are
// added. Pure data in, data out.
import type { LegDef, PlaceDef, RouteDef, WayDef } from './types.ts';

/** What a connections file holds. */
export interface ConnectionsDef {
  route: string;
  places?: Record<string, Partial<PlaceDef> & Record<string, unknown>>;
  legs?: LegDef[];
  ways?: WayDef[];
  /** The odds of the line being blocked for the morning, so passengers take the replacement coach, and why. */
  blocked?: { chance: number; causes: string[] };
  note?: string;
}

/** The route with its connections merged in (the route itself if they're for another route, or none). */
export function withConnections(route: RouteDef, more: ConnectionsDef | null | undefined): RouteDef {
  if (!more || more.route !== route.id) return route;
  const places: Record<string, PlaceDef> = { ...route.places };
  for (const [id, add] of Object.entries(more.places ?? {})) {
    const was = places[id];
    if (!was) { places[id] = add as PlaceDef; continue; }
    const merged: PlaceDef = { ...was, ...add } as PlaceDef;
    if (add.platforms) {
      const byId = new Map((was.platforms ?? []).map(p => [p.id, p]));
      for (const p of add.platforms) byId.set(p.id, p);
      merged.platforms = [...byId.values()];
    }
    if (add.paths) merged.paths = [...(was.paths ?? []), ...add.paths];
    places[id] = merged;
  }
  const have = new Set(route.legs.map(l => l.id));
  const legs = [...route.legs, ...(more.legs ?? []).filter(l => !have.has(l.id))];
  const out: RouteDef = { ...route, places, legs, ways: [...(route.ways ?? []), ...(more.ways ?? [])] };
  if (more.blocked) (out as RouteDef & { blocked?: ConnectionsDef['blocked'] }).blocked = more.blocked;
  return out;
}

/** The ways a route can be made: its own (those offered, or with parked, every one), else its first rail leg alone. */
export function waysOf(route: RouteDef, parked = false): WayDef[] {
  const own = (route.ways ?? []).filter(w => parked || !w.parked);
  if (own.length) return own;
  const rail = route.legs.find(l => l.kind === 'rail');
  return rail ? [{ id: 'train', name: 'Train', legs: [rail.id] }] : [];
}

/** The odds of a blocked line for the route (none without a connections file saying so). */
export function blockedOdds(route: RouteDef): { chance: number; causes: string[] } | null {
  return (route as RouteDef & { blocked?: ConnectionsDef['blocked'] }).blocked ?? null;
}
