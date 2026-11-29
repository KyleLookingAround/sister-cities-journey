// The network on the page: its index (src/data/network/network.json, small, bundled) and the files a journey needs
// (its places, corridors, tracks and links, src/data/network/*/), each its own chunk fetched only when a journey
// wants it. The journey is picked before the page starts (src/boot.ts): from the address (?from=stockport&to=piccadilly,
// or window.__from and __to for the checks), else the last one chosen, else Stockport to Manchester Piccadilly; its
// files are loaded, and the page builds its route at the time of day chosen from them (routeAt).
import netJson from '../data/network/network.json';
import { destinations, morning, needs, plan, routeFor, starts, type Parts, type Way } from '../sim/network.ts';
import { stationIndex, type Station } from '../sim/stations.ts';
import { addSkeleton, corridorOf, placeOf } from '../sim/skeleton.ts';
import iconicJson from '../data/iconic.json';
import { WHENS } from '../sim/timeofday.ts';
import type { CorridorDef, LegDef, NetworkDef, PlaceFileDef, RouteDef, SkeletonIndexDef, SkeletonRegionDef, TrackNetDef } from '../sim/types.ts';

export const NET = netJson as unknown as NetworkDef;
type Loaders<T> = Record<string, () => Promise<T>>;
const PLACES = import.meta.glob('../data/network/places/*.json', { import: 'default' }) as unknown as Loaders<PlaceFileDef>;
const CORRIDORS = import.meta.glob('../data/network/corridors/*.json', { import: 'default' }) as unknown as Loaders<CorridorDef>;
const TRACKS = import.meta.glob('../data/network/tracks/*.json', { import: 'default' }) as unknown as Loaders<TrackNetDef>;
const LINKS = import.meta.glob('../data/network/links/*.json', { import: 'default' }) as unknown as Loaders<LegDef>;
// the skeleton (docs/decisions/ADR-2026-11-29-tiers.md): its compact index, a chunk of its own loaded before the journey
// is picked (every station and line, folded into NET), and each region's line bodies, fetched when a journey rides them
const SKELETON = import.meta.glob('../data/network/skeleton/index.json', { import: 'default' }) as unknown as Loaders<SkeletonIndexDef>;
const SKELETON_REGIONS = import.meta.glob('../data/network/skeleton/regions/*.json', { import: 'default' }) as unknown as Loaders<SkeletonRegionDef>;
let skeletonLoaded: Promise<void> | null = null;
/** Fold the skeleton into the network, once: await before picking the journey. */
export function loadSkeleton(): Promise<void> {
  return skeletonLoaded ??= (async () => {
    const f = SKELETON['../data/network/skeleton/index.json'];
    if (f) try { addSkeleton(NET, await f()); STATIONS = undefined; DESTS.clear(); } catch (e) { console.warn('the skeleton could not be loaded', e); }
  })();
}
const regionFiles = new Map<string, Promise<SkeletonRegionDef | undefined>>();
const regionFile = (r: string): Promise<SkeletonRegionDef | undefined> => {
  let p = regionFiles.get(r);
  if (!p) { const f = SKELETON_REGIONS[`../data/network/skeleton/regions/${r}.json`]; p = f ? f() : Promise.resolve(undefined); regionFiles.set(r, p); }
  return p;
};

export interface Choice { from: string; to: string }
export const DEFAULT_CHOICE: Choice = { from: 'stockport', to: 'piccadilly' };

declare global { interface Window { __from?: string; __to?: string; __tier?: number } }

/** The journey asked for: the address's, the checks', else the last chosen; made good against the network (a start
 *  with trains, a destination reachable from it), falling back to the default. */
export function pickChoice(last: Partial<Choice> = {}): Choice {
  const q = new URLSearchParams(location.search);
  // ?route=heilbronn-approach: the old address of the journey abroad
  const legacy = q.get('route') === 'heilbronn-approach' ? { from: 'neckarsulm', to: 'heilbronn-hbf' } : null;
  const from = window.__from ?? q.get('from') ?? legacy?.from ?? last.from ?? DEFAULT_CHOICE.from;
  const to = window.__to ?? q.get('to') ?? legacy?.to ?? (from === last.from ? last.to : undefined);
  if (!starts(NET).includes(from)) return { ...DEFAULT_CHOICE };
  const can = destinationsFrom(from);
  return { from, to: to && can.includes(to) ? to : from === DEFAULT_CHOICE.from ? DEFAULT_CHOICE.to : can[0]! };
}

let chosen: Choice = { ...DEFAULT_CHOICE };
const parts: Parts = { places: {}, corridors: {}, tracks: {}, links: {} };
const waysAt = (c: Choice, hours: number): Way[] => plan(NET, c.from, c.to, morning(NET, c.from, hours), 1);

/** Load the files for a journey, at every time of day the start screen offers, so changing it needs nothing more. */
export async function prepare(c: Choice, onProgress?: (done: number, total: number) => void): Promise<void> {
  chosen = c;
  const ways = WHENS.flatMap(w => waysAt(c, w.hours)), n = needs(NET, ways);
  const total = n.places.length + n.corridors.length * 2 + n.links.length; let done = 0;
  const get = async <T>(g: Loaders<T>, dir: string, id: string): Promise<T | undefined> => {
    const f = g[`../data/network/${dir}/${id}.json`], r = f ? await f() : undefined;
    onProgress?.(++done, total); return r;
  };
  await Promise.all([
    // a skeleton station has no file: its name and position are enough
    ...n.places.map(async id => { const p = await get(PLACES, 'places', id) ?? placeOf(NET, id); if (p) parts.places[id] = p; }),
    ...n.corridors.map(async id => {
      const ix = NET.corridors[id];
      if (ix?.tier === 0) {
        const file = await regionFile(ix.region), c = file && corridorOf(NET, id, file); onProgress?.(done += 2, total);
        if (c) parts.corridors[id] = c;
        return;
      }
      const [c2, t] = await Promise.all([get(CORRIDORS, 'corridors', id), get(TRACKS, 'tracks', id)]);
      if (c2) parts.corridors[id] = c2; if (t) parts.tracks[id] = t;
    }),
    ...n.links.map(async id => { const l = await get(LINKS, 'links', id); if (l) parts.links[id] = l; }),
  ]);
}

/** Whether the journey is drawn by rule (tier 0, docs/DESIGN.md): its region or a corridor it loaded is a skeleton
 *  line's, or the address asks (?tier=0, to see a built line by the rules beside its tiles; ?tier=1 keeps the tiles). */
export function tier0Wanted(): boolean {
  const q = new URLSearchParams(location.search).get('tier') ?? (typeof window.__tier === 'number' ? String(window.__tier) : null);
  if (q !== null) return q === '0';
  const r = NET.regions[NET.places[chosen.from]?.region ?? ''];
  return r?.tier === 0 || !!r?.bare || Object.values(parts.corridors).some(c => c.tier === 0);
}
/** The tracks of the corridors loaded for the journey (for the coarse heights round them, src/render/tier0/dem.ts). */
export const loadedTracks = (): [number, number][][] => Object.values(parts.corridors).flatMap(c => Object.values(c.paths).map(p => p.track));

/** What's known of the places on the journey, for the loading screen: each secret's name and text, from the files loaded. */
export const lore = (): { name: string; text: string }[] => Object.values(parts.places).flatMap(p => (p.secrets ?? []).map(x => ({ name: x.name, text: x.text })));

/** The journey chosen. */
export const choice = (): Choice => ({ ...chosen });

/** The route for the journey chosen, `hours` from its region's morning (the start screen's time of day); the
 *  morning's when there's no train at that time. */
export function routeAt(hours: number): RouteDef {
  let ways = waysAt(chosen, hours);
  if (!ways.length) { hours = 0; ways = waysAt(chosen, 0); }
  return routeFor(NET, parts, ways, { from: chosen.from, to: chosen.to, clock: morning(NET, chosen.from, hours) });
}

/** The places a journey can start from, and the places reachable from one, for the start screen. */
export const startPlaces = (): string[] => starts(NET);
const DESTS = new Map<string, string[]>();
export const destinationsFrom = (from: string): string[] => { let d = DESTS.get(from); if (!d) { d = destinations(NET, from); DESTS.set(from, d); } return d; };

/** Every station the trains call at, for the start screen's picker (src/sim/stations.ts). */
let STATIONS: Station[] | undefined;
export const stations = (): Station[] => (STATIONS ??= stationIndex(NET));

/** The journey in a few words, from the planner at its region's morning: "About 12 min · direct", or with its changes. */
export function journeyLine(from: string, to: string): string {
  const ways = plan(NET, from, to, morning(NET, from), 1), w = ways[0];
  if (!w) return '';
  const mins = Math.max(1, Math.round((w.arr - w.dep) / 60)), at = w.rides.slice(1).map(r => NET.places[r.from]?.name ?? r.from);
  return `About ${mins} min · ${!at.length ? 'direct' : `${at.length === 1 ? '1 change' : `${at.length} changes`} at ${at.join(', ')}`}`;
}

/** An iconic journey (src/data/iconic.json): from and to, its name, why it's worth it, its country and tags. */
export interface Iconic { from: string; to: string; name: string; why: string; country: string; tags: string[] }
/** The iconic journeys the network can plan (the others wait for their lines), those starting in `region` first. */
export function iconic(region = ''): Iconic[] {
  const st = new Set(starts(NET)), all = (iconicJson as { journeys: Iconic[] }).journeys.filter(s => NET.places[s.from] && NET.places[s.to] && st.has(s.from) && destinationsFrom(s.from).includes(s.to));
  return all.sort((a, b) => Number(NET.places[b.from]?.region === region) - Number(NET.places[a.from]?.region === region));
}
