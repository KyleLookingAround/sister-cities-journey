// The journey's facts for the loading screen (src/sim/facts.ts, the same module the journey pages read): the planned
// route at the time of day chosen, its places' notes and secrets, in the seed's order, most interesting first. Nothing
// is fetched for it: it reads what the journey has already loaded.
import { summarise, factsOf, factOrder, cultureFacts, type FactPlace } from '../sim/facts.ts';
import type { Context, Packs } from '../sim/packs.ts';
import { NET, placesLoaded } from './network.ts';
import type { RouteDef } from '../sim/types.ts';

/** The loading screen's lines for a route: { name, text }, in order; empty where the route has no rail leg. */
export function journeyLines(route: RouteDef, seed: number, weather?: string): { name: string; text: string }[] {
  const places = placesNow(), sum = summarise(route, places); if (!sum) return [];
  return factOrder(factsOf(sum, places, weather), seed).map(f => ({ name: f.name, text: f.text }));
}

/** The places as the facts read them: name, where, language, and the secrets of those loaded. */
function placesNow(): Record<string, FactPlace> {
  const files = placesLoaded(), places: Record<string, FactPlace> = {};
  for (const [id, p] of Object.entries(NET.places)) places[id] = { name: p.name, lat: p.lat, lon: p.lon, lang: p.lang, ...(p.region ? { region: p.region } : {}), ...(files[id]?.secrets ? { secrets: files[id]!.secrets! } : {}) };
  return places;
}

/** The culture packs' lines for a route (the day's match, a line overheard), in the seed's order; `ctxOf` a place's context. */
export function cultureLines(route: RouteDef, packs: Packs, ctxOf: (place: string) => Context | null, seed: number): { name: string; text: string }[] {
  const sum = summarise(route, placesNow()); if (!sum) return [];
  return factOrder(cultureFacts(packs, ctxOf, sum), seed).map(f => ({ name: f.name, text: f.text }));
}
