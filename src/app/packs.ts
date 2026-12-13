// The culture packs on the page (docs/decisions/ADR-2026-11-29-packs-and-tags.md): every pack under src/data/packs/
// (small, bundled) and the map's spots for the journey's region (its own chunk, loaded by src/boot.ts before the page
// starts: loadSpotsFor), gathered for src/sim/packs.ts, and the context of a point of the route chosen: its packs, the
// map round it, the route's date and the day's weather.
import { contextAt, matchFor, type Context, type LatLon, type Packs, type Spot, type WeatherLike } from '../sim/packs.ts';
import type { RouteDef } from '../sim/types.ts';
import { NET } from './network.ts';

const FILES = import.meta.glob(['../data/packs/**/*.json', '!../data/packs/spots/*.json'], { import: 'default', eager: true }) as Record<string, unknown>;
export const PACKS: Packs = {};
for (const [path, json] of Object.entries(FILES)) PACKS[path.replace('../data/packs/', '').replace(/\.json$/, '')] = json as Packs[string];
// each region's spots a chunk of its own (most of the packs' weight), fetched only for the journey's region
const SPOT_FILES = import.meta.glob('../data/packs/spots/*.json', { import: 'default' }) as Record<string, () => Promise<{ spots: Spot[] }>>;
const SPOTS: Record<string, Spot[]> = {};

/** A route's region (the network region of its first place). */
const regionOf = (route: RouteDef): string | undefined => { const first = Object.keys(route.places)[0]; return first ? NET.places[first]?.region : undefined; };
/** Fetch the map's spots for a route's region, once (none if it has no file, or the fetch fails). */
export async function loadSpotsFor(route: RouteDef): Promise<void> {
  const region = regionOf(route), load = region ? SPOT_FILES[`../data/packs/spots/${region}.json`] : undefined;
  if (!region || !load || SPOTS[region]) return;
  SPOTS[region] = await load().then(j => j.spots, () => []);
}
/** The map's spots for a route's region, as loaded by loadSpotsFor (none before). */
export function spotsFor(route: RouteDef): Spot[] {
  const region = regionOf(route);
  return (region && SPOTS[region]) || [];
}

/** A point's context for a route: `place` an id of the network's, `extra` the surface's own tags. */
export function contextFor(route: RouteDef, at: LatLon, o: { place?: string; weather?: WeatherLike | null; extra?: string[] } = {}): Context {
  return contextAt(PACKS, spotsFor(route), at, { date: route.date, ...o });
}

/** The route with the day's football from the packs round its end (matchFor): fans in the club's colours ride to it
 *  before kick-off; the club's colours, for the crowd's look. */
export function withMatch(route: RouteDef, to: string): { route: RouteDef; kit: string[] | null } {
  const p = route.places[to] ?? NET.places[to]; if (!p) return { route, kit: null };
  const m = matchFor(PACKS, contextFor(route, { lat: p.lat, lon: p.lon }, { place: to }));
  if (!m) return { route, kit: null };
  return { route: { ...route, matches: [...(route.matches ?? []), { date: m.date, kickoff: m.kickoff, ground: m.ground, fans: 30, colours: m.colours }] }, kit: m.colours };
}
