// The network as the tests read it: the index and the files a journey needs, straight from src/data/network/, and
// the route for a journey from one place to another at a time of day (src/sim/network.ts), as the page builds it.
import { readFileSync, existsSync } from 'node:fs';
import { needs, plan, routeFor, morning, type Parts, type Way } from '../src/sim/network.ts';
import type { CorridorDef, LegDef, NetworkDef, PlaceFileDef, RouteDef, TrackNetDef } from '../src/sim/types.ts';

const dir = new URL('../src/data/network/', import.meta.url);
const json = <T>(p: string): T => JSON.parse(readFileSync(new URL(p, dir), 'utf8')) as T;
export const net = json<NetworkDef>('network.json');

export function partsFor(ways: Way[]): Parts {
  const n = needs(net, ways), parts: Parts = { places: {}, corridors: {}, tracks: {}, links: {} };
  for (const p of n.places) parts.places[p] = json<PlaceFileDef>(`places/${p}.json`);
  for (const c of n.corridors) {
    parts.corridors[c] = json<CorridorDef>(`corridors/${c}.json`);
    if (existsSync(new URL(`tracks/${c}.json`, dir))) parts.tracks[c] = json<TrackNetDef>(`tracks/${c}.json`);
  }
  for (const l of n.links) parts.links[l] = json<LegDef>(`links/${l}.json`);
  return parts;
}

/** The route from one place to another, `hours` from the region's morning (the start screen's time of day). */
export function routeOf(from: string, to: string, hours = 0): RouteDef {
  const clock = morning(net, from, hours), ways = plan(net, from, to, clock, 1);
  return routeFor(net, partsFor(ways), ways, { from, to, clock });
}
export const stockport = (hours = 0) => routeOf('stockport', 'piccadilly', hours);
export const oxfordRoad = (hours = 0) => routeOf('stockport', 'oxford-road', hours);
/** A journey that changes at Piccadilly: the Styal line to the airport leaves from the terminal. */
export const toAirport = (hours = 0) => routeOf('stockport', 'manchester-airport', hours);
export const heilbronn = (hours = 0) => routeOf('neckarsulm', 'heilbronn-hbf', hours);
