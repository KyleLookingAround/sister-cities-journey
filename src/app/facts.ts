// The journey's facts for the loading screen (src/sim/facts.ts, the same module the journey pages read): the planned
// route at the time of day chosen, its places' notes and secrets, in the seed's order, most interesting first. Nothing
// is fetched for it: it reads what the journey has already loaded.
import { summarise, factsOf, factOrder, type FactPlace } from '../sim/facts.ts';
import { NET, placesLoaded } from './network.ts';
import type { RouteDef } from '../sim/types.ts';

/** The loading screen's lines for a route: { name, text }, in order; empty where the route has no rail leg. */
export function journeyLines(route: RouteDef, seed: number, weather?: string): { name: string; text: string }[] {
  const files = placesLoaded(), places: Record<string, FactPlace> = {};
  for (const [id, p] of Object.entries(NET.places)) places[id] = { name: p.name, lat: p.lat, lon: p.lon, lang: p.lang, ...(files[id]?.secrets ? { secrets: files[id]!.secrets! } : {}) };
  const sum = summarise(route, places); if (!sum) return [];
  return factOrder(factsOf(sum, places, weather), seed).map(f => ({ name: f.name, text: f.text }));
}
