// The skeleton in Node as the page has it (src/app/network.ts), for the tests and the scratch tools: the built network,
// the skeleton's index, each country's places in full then its lines, the transit runs asked for, and a journey's
// route built from the same files the page fetches (a skeleton station's mapped platforms from its region's file
// included). One loader, so a test can't drift from the page.
//   skeletonNet({ countries, transit })     the network (countries: the skeleton's, all by default; transit: run keys)
//   routeOf(sk, from, to, hours, opts)      a journey's route at the morning plus hours, as the page builds it
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { addSkeleton, addSkeletonLines, addSkeletonPlaces, corridorOf, placeOf, stationParts } from '../src/sim/skeleton.ts';
import { morning, needs, plan, routeFor, type Parts, type Way } from '../src/sim/network.ts';
import type { NetworkDef, PlaceFileDef, RouteDef, SkeletonIndexDef, SkeletonPlatformsDef } from '../src/sim/types.ts';

const dir = new URL('../src/data/network/', import.meta.url);
export const json = <T = unknown>(p: string): T => JSON.parse(readFileSync(new URL(p, dir), 'utf8')) as T;
export const has = (p: string): boolean => existsSync(new URL(p, dir));

export interface SkeletonNet { net: NetworkDef; idx: SkeletonIndexDef }

/** The network with the skeleton folded in as the page folds it. */
export function skeletonNet(opts: { countries?: string[]; transit?: string[] } = {}): SkeletonNet {
  const net = json<NetworkDef>('network.json'), idx = json<SkeletonIndexDef>('skeleton/index.json');
  addSkeleton(net, idx);
  for (const cc of opts.countries ?? Object.keys(idx.countries)) {
    if (has(`skeleton/places/${cc}.json`)) addSkeletonPlaces(net, idx, json(`skeleton/places/${cc}.json`));
    if (has(`skeleton/lines/${cc}.json`)) addSkeletonLines(net, idx, json(`skeleton/lines/${cc}.json`));
  }
  for (const key of opts.transit ?? []) {
    const ti = json<SkeletonIndexDef>(`skeleton/transit/${key}.json`); addSkeleton(net, ti);
    for (const f of readdirSync(new URL(`skeleton/transit/lines/${key}/`, dir))) addSkeletonLines(net, ti, json(`skeleton/transit/lines/${key}/${f}`));
  }
  return { net, idx };
}

const platformFiles = new Map<string, SkeletonPlatformsDef | null>();
/** A place's file as the page loads it: a built place's own, else the skeleton's with its mapped platforms. */
export function placeFile({ net, idx }: SkeletonNet, id: string): PlaceFileDef | undefined {
  if (has(`places/${id}.json`)) return json<PlaceFileDef>(`places/${id}.json`);
  const p = placeOf(net, id), r = net.places[id]?.region; if (!p || !r) return p;
  let f = platformFiles.get(r);
  if (f === undefined) { f = has(`skeleton/platforms/${r}.json`) ? json<SkeletonPlatformsDef>(`skeleton/platforms/${r}.json`) : null; platformFiles.set(r, f); }
  return f ? stationParts(idx, f, id, p) : p;
}

/** The parts a journey's ways need, from the files the page fetches. */
export function partsOf(sk: SkeletonNet, ways: Way[]): Parts {
  const { net } = sk, n = needs(net, ways), parts: Parts = { places: {}, corridors: {}, tracks: {}, links: {} };
  for (const p of n.places) { const q = placeFile(sk, p); if (q) parts.places[p] = q; }
  for (const c of n.corridors) {
    if (has(`corridors/${c}.json`)) { parts.corridors[c] = json(`corridors/${c}.json`); continue; }
    const cd = net.corridors[c]!, body = cd.body ? `skeleton/${cd.body}/${cd.file ?? cd.region}.json` : `skeleton/regions/${cd.file ?? cd.region}.json`;
    const k = has(body) && corridorOf(net, c, json(body)); if (k) parts.corridors[c] = k;
  }
  for (const l of n.links) parts.links[l] = json(`links/${l}.json`);
  return parts;
}

/** A journey's route at the morning plus `hours`, as the page builds it. */
export function routeOf(sk: SkeletonNet, from: string, to: string, hours = 0, opts: { frames?: boolean; seed?: number } = {}): RouteDef {
  const clock = morning(sk.net, from, hours), ways = plan(sk.net, from, to, clock, opts.seed ?? 1);
  return routeFor(sk.net, partsOf(sk, ways), ways, { from, to, clock, ...(opts.frames ? { frames: true } : {}) });
}
