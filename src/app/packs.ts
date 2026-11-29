// The culture packs on the page (docs/decisions/ADR-2026-11-29-packs-and-tags.md): every pack under src/data/packs/
// (small, bundled) and the map's spots for each region, gathered for src/sim/packs.ts, and the context of a point of
// the route chosen: its packs, the map round it, the route's date and the day's weather.
import { contextAt, type Context, type LatLon, type Packs, type Spot, type WeatherLike } from '../sim/packs.ts';
import type { RouteDef } from '../sim/types.ts';
import { NET } from './network.ts';

const FILES = import.meta.glob('../data/packs/**/*.json', { import: 'default', eager: true }) as Record<string, unknown>;
export const PACKS: Packs = {};
const SPOTS: Record<string, Spot[]> = {};
for (const [path, json] of Object.entries(FILES)) {
  const rel = path.replace('../data/packs/', '').replace(/\.json$/, '');
  if (rel.startsWith('spots/')) SPOTS[rel.slice(6)] = (json as { spots: Spot[] }).spots;
  else PACKS[rel] = json as Packs[string];
}

/** The map's spots for a route's region (the network region of its first place). */
export function spotsFor(route: RouteDef): Spot[] {
  const first = Object.keys(route.places)[0], region = first ? NET.places[first]?.region : undefined;
  return (region && SPOTS[region]) || [];
}

/** A point's context for a route: `place` an id of the network's, `extra` the surface's own tags. */
export function contextFor(route: RouteDef, at: LatLon, o: { place?: string; weather?: WeatherLike | null; extra?: string[] } = {}): Context {
  return contextAt(PACKS, spotsFor(route), at, { date: route.date, ...o });
}
