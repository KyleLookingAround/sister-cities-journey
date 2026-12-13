// The culture packs on the page (docs/decisions/ADR-2026-11-29-packs-and-tags.md): the packs under src/data/packs/ a
// journey's bounds meet and the map's spots for its region, fetched with the journey (loadPacksFor, before the start
// screen, as the network's files are; docs/DESIGN.md Loading), not compiled into the game; gathered for
// src/sim/packs.ts, and the context of a point of the route chosen: its packs, the map round it, the route's date and
// the day's weather. A pack whose area the journey never meets can't be chosen at any point of it (chainAt picks the
// best fit of those that cover the point), so leaving it out changes nothing.
import { contextAt, matchFor, packsMeeting, type Context, type PackIndexEntry, type LatLon, type Packs, type Spot, type WeatherLike } from '../sim/packs.ts';
import type { RouteDef } from '../sim/types.ts';
import { NET } from './network.ts';
import { retrying } from './retry.ts';
import INDEX from '../data/packs-index.json';

const FILES = import.meta.glob('../data/packs/**/*.json', { import: 'default' }) as Record<string, () => Promise<unknown>>;
const IDX = INDEX as unknown as { packs: Record<string, PackIndexEntry>; spots: string[] };
export const PACKS: Packs = {};
const SPOTS: Record<string, Spot[]> = {};

/** The packs a route's stops and the stretches between them meet (src/sim/packs.ts packsMeeting). */
export const packsFor = (route: Pick<RouteDef, 'places'>): string[] => packsMeeting(IDX.packs, route.places);

/** The region whose spots a route uses (the network region of its first place). */
const regionOf = (route: Pick<RouteDef, 'places'>): string | undefined => { const first = Object.keys(route.places)[0]; return first ? NET.places[first]?.region : undefined; };

/** Fetch the packs a route meets and its region's spots, those not in yet; a file that never comes is left out
 *  (src/app/retry.ts lists it), and the journey goes on with what came. */
export async function loadPacksFor(route: Pick<RouteDef, 'places'>): Promise<void> {
  const region = regionOf(route);
  await Promise.all([
    ...packsFor(route).filter(k => !PACKS[k]).map(async k => { const f = FILES[`../data/packs/${k}.json`]; const j = f ? await retrying(f, 4, 800, `pack ${k}`) : null; if (j) PACKS[k] = j as Packs[string]; }),
    ...(region && !SPOTS[region] && IDX.spots.includes(region) ? [(async () => { const j = await retrying(FILES[`../data/packs/spots/${region}.json`]!, 4, 800, `spots ${region}`); if (j) SPOTS[region] = (j as { spots: Spot[] }).spots; })()] : []),
  ]);
}

/** The map's spots for a route's region (the network region of its first place), once loadPacksFor has them. */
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
