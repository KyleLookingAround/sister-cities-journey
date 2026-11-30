// The network on the page: its index (src/data/network/network.json, small, bundled) and the files a journey needs
// (its places, corridors, tracks and links, src/data/network/*/), each its own chunk fetched only when a journey
// wants it. The journey is picked before the page starts (src/boot.ts): from the address (?from=stockport&to=piccadilly,
// or window.__from and __to for the checks), else the last one chosen, else Stockport to Manchester Piccadilly; its
// files are loaded, and the page builds its route at the time of day chosen from them (routeAt).
import netJson from '../data/network/network.json';
import { destinations, morning, needs, plan, routeFor, starts, zoneFrom, type Parts, type Way } from '../sim/network.ts';
import { stationIndex, type Station } from '../sim/stations.ts';
import { dailyPick } from '../sim/daily.ts';
import { addSkeleton, addSkeletonLines, corridorOf, countriesBetween, idsOf, placeOf } from '../sim/skeleton.ts';
import iconicJson from '../data/iconic.json';
import { WHENS } from '../sim/timeofday.ts';
import { retrying } from './retry.ts';
import type { CorridorDef, LegDef, NetworkDef, PlaceFileDef, RouteDef, SkeletonIndexDef, SkeletonLinesDef, SkeletonRegionDef, TrackNetDef } from '../sim/types.ts';

export const NET = netJson as unknown as NetworkDef;
type Loaders<T> = Record<string, () => Promise<T>>;
const PLACES = import.meta.glob('../data/network/places/*.json', { import: 'default' }) as unknown as Loaders<PlaceFileDef>;
const CORRIDORS = import.meta.glob('../data/network/corridors/*.json', { import: 'default' }) as unknown as Loaders<CorridorDef>;
const TRACKS = import.meta.glob('../data/network/tracks/*.json', { import: 'default' }) as unknown as Loaders<TrackNetDef>;
const LINKS = import.meta.glob('../data/network/links/*.json', { import: 'default' }) as unknown as Loaders<LegDef>;
// the skeleton (docs/decisions/ADR-2026-11-29-tiers.md): its compact index, a chunk of its own loaded before the journey
// is picked (every station, folded into NET), each country's lines and trains, loaded for a journey through it, and
// each region's line bodies, fetched when a journey rides them
const SKELETON = import.meta.glob('../data/network/skeleton/index.json', { import: 'default' }) as unknown as Loaders<SkeletonIndexDef>;
const SKELETON_LINES = import.meta.glob('../data/network/skeleton/lines/*.json', { import: 'default' }) as unknown as Loaders<SkeletonLinesDef>;
const SKELETON_REGIONS = import.meta.glob('../data/network/skeleton/regions/*.json', { import: 'default' }) as unknown as Loaders<SkeletonRegionDef>;
// the tier-0 transit runs (every tram and metro of a country or a city by rule, tools/build-transit.mjs): an index each,
// folded in after the national skeleton, their bodies in a folder each
const TRANSIT = import.meta.glob('../data/network/skeleton/transit/*.json', { import: 'default' }) as unknown as Loaders<SkeletonIndexDef>;
const TRANSIT_REGIONS = import.meta.glob('../data/network/skeleton/transit/*/*.json', { import: 'default' }) as unknown as Loaders<SkeletonRegionDef>;
let skeletonLoaded: Promise<void> | null = null, skeletonIn = false;
let IDX: SkeletonIndexDef | null = null;
/** Whether the skeleton is folded in (it loads only when a journey needs it, else after the start screen is up). */
export const hasSkeleton = (): boolean => skeletonIn;
/** Fold the skeleton into the network, once: await before picking the journey. */
export function loadSkeleton(): Promise<void> {
  return skeletonLoaded ??= (async () => {
    const f = SKELETON['../data/network/skeleton/index.json'];
    const idx = f ? await retrying(f) : null;
    if (idx) try { IDX = idx; addSkeleton(NET, idx); skeletonIn = true; fresh(); } catch (e) { console.warn('the skeleton could not be loaded', e); }
    for (const [k, t] of Object.entries(TRANSIT).sort((a, b) => (a[0] < b[0] ? -1 : 1))) try { const ti = await retrying(t); if (ti) { addSkeleton(NET, ti); fresh(); } } catch (e) { console.warn(`the transit run ${k} could not be loaded`, e); }
  })();
}
const fresh = () => { STATIONS = undefined; STARTS = undefined; DESTS.clear(); };
/** A place's country: its region's, else its language's (a built place: de-DE). */
export const countryOf = (id: string): string => { const p = NET.places[id]; return (p && (NET.regions[p.region]?.country ?? p.lang.split('-')[1])) ?? ''; };
/** The countries whose lines a journey between two places loads (src/sim/skeleton.ts, countriesBetween). */
export const countriesFor = (from: string, to: string): string[] => (IDX ? countriesBetween(IDX, countryOf(from), countryOf(to)) : []);
const linesLoaded = new Map<string, Promise<void>>();
declare global { interface Window { __skeleton?: { countries(): string[] } } }
// (for the checks: the countries whose lines are loaded)
if (typeof window !== 'undefined') window.__skeleton = { countries: () => [...linesLoaded.keys()].sort() };
/** Fold the skeleton lines of the countries a journey between two places goes through into the network. */
export function loadLinesFor(from: string, to: string): Promise<void> {
  return Promise.all(countriesFor(from, to).map(cc => {
    let p = linesLoaded.get(cc);
    if (!p) {
      const f = SKELETON_LINES[`../data/network/skeleton/lines/${cc}.json`];
      p = f && IDX ? retrying(f).then(l => { if (l) { addSkeletonLines(NET, IDX!, l); fresh(); } }).catch(e => console.warn(`the skeleton lines of ${cc} could not be loaded`, e)) : Promise.resolve();
      linesLoaded.set(cc, p);
    }
    return p;
  })).then(() => undefined);
}
const regionFiles = new Map<string, Promise<SkeletonRegionDef | undefined>>();
/** A skeleton region's line bodies: the national skeleton's (regions/<r>.json), or a transit run's (<body>/<r>.json). */
const regionFile = (r: string, body?: string): Promise<SkeletonRegionDef | undefined> => {
  const key = `${body ?? 'regions'}/${r}`;
  let p = regionFiles.get(key);
  if (!p) { const f = body ? TRANSIT_REGIONS[`../data/network/skeleton/${key}.json`] : SKELETON_REGIONS[`../data/network/skeleton/regions/${r}.json`]; p = f ? retrying(f).then(v => v ?? undefined) : Promise.resolve(undefined); regionFiles.set(key, p); }
  return p;
};

export interface Choice { from: string; to: string }
export const DEFAULT_CHOICE: Choice = { from: 'stockport', to: 'piccadilly' };

declare global { interface Window { __from?: string; __to?: string; __tier?: number; __today?: string; __tier0?: string } }

/** The journey asked for, before it's made good: the address's, the checks', else the last chosen. */
export const wantedChoice = (last: Partial<Choice> = {}): { from: string; to: string | undefined } => asked(last);
function asked(last: Partial<Choice>): { from: string; to: string | undefined } {
  const q = new URLSearchParams(location.search);
  // ?route=heilbronn-approach: the old address of the journey abroad
  const legacy = q.get('route') === 'heilbronn-approach' ? { from: 'neckarsulm', to: 'heilbronn-hbf' } : null;
  const from = window.__from ?? q.get('from') ?? legacy?.from ?? last.from ?? DEFAULT_CHOICE.from;
  return { from, to: window.__to ?? q.get('to') ?? legacy?.to ?? (from === last.from ? last.to : undefined) };
}
/** Whether the journey asked for needs the skeleton to be planned (docs/DESIGN.md, Loading): a place only the skeleton
 *  has, or a destination the built lines don't reach from the start. Built wins (docs/decisions/ADR-2026-11-29-tiers.md:
 *  the planner never offers a skeleton train between places the built lines go between), so a journey on the built
 *  lines plans the same without it, and the page starts without loading it. */
export function needsSkeleton(last: Partial<Choice> = {}): boolean {
  if (skeletonIn) return false;
  const { from, to } = asked(last);
  if (!starts(NET).includes(from)) return true;
  if (to === undefined) return from !== DEFAULT_CHOICE.from;
  return !destinationsFrom(from).includes(to);
}

/** The journey asked for: the address's, the checks', else the last chosen; made good against the network (a start
 *  with trains, a destination reachable from it), falling back to the default. */
export function pickChoice(last: Partial<Choice> = {}): Choice {
  const { from, to } = asked(last);
  if (!startPlaces().includes(from)) return { ...DEFAULT_CHOICE };
  const can = destinationsFrom(from);
  const c = { from, to: to && can.includes(to) ? to : from === DEFAULT_CHOICE.from ? DEFAULT_CHOICE.to : can[0]! };
  // a journey with no train at any time of day the start screen offers (one that can't be done within a day) would
  // leave nothing to ride: the usual journey instead, so the start screen always comes up
  return WHENS.some(w => waysAt(c, w.hours).length) ? c : { ...DEFAULT_CHOICE };
}
/** Whether a journey has a train at some time of day the start screen offers. */
// (a journey through countries whose skeleton lines aren't loaded yet is taken on trust: they load with it, and every
// station in one part of the network plans to every other, overnight if need be)
export const rideable = (from: string, to: string): boolean => countriesFor(from, to).some(cc => !linesLoaded.has(cc)) || WHENS.some(w => waysAt({ from, to }, w.hours).length);

let chosen: Choice = { ...DEFAULT_CHOICE };
const parts: Parts = { places: {}, corridors: {}, tracks: {}, links: {} };
/** The day asked for (?date=YYYY-MM-DD, or window.__date for the checks and the shots), else the region's own. */
export function askedDate(): string | undefined {
  const w = (globalThis as { __date?: string }).__date, q = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('date') : null;
  const d = w ?? q ?? undefined;
  return d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : undefined;
}
const waysAt = (c: Choice, hours: number, date?: string): Way[] => plan(NET, c.from, c.to, morning(NET, c.from, hours), 1, zoneFrom(NET, c.from, date));

const prepared = new Map<number, Promise<void>>();
/** Load the files for a journey at the times of day given (hours from its morning; the morning's too, for a time with
 *  no train), all at once; a time already loaded costs nothing. The page loads the time chosen before the start screen
 *  and the others after it (prepareAll), so the loading screen waits only for what the first view needs. */
export async function prepare(c: Choice, hours: number[] = [0], onProgress?: (done: number, total: number) => void): Promise<void> {
  chosen = c;
  const want = [...new Set(hours.flatMap(h => (waysAt(c, h).length ? [h] : [h, 0])))].filter(h => !prepared.has(h));
  const job = load(c, want, onProgress);
  for (const h of want) prepared.set(h, job);
  await Promise.all([...new Set(hours.flatMap(h => [prepared.get(h), prepared.get(0)]))]);
}
/** Load the files for every time of day the start screen offers, so changing it needs nothing more. */
export const prepareAll = (): Promise<void> => prepare(chosen, WHENS.map(w => w.hours));
/** Whether the files for a time of day are in. */
export const preparedAt = (hours: number): boolean => prepared.has(hours);
async function load(c: Choice, hours: number[], onProgress?: (done: number, total: number) => void): Promise<void> {
  const ways = hours.flatMap(h => waysAt(c, h)), n = needs(NET, ways);
  n.places = n.places.filter(id => !parts.places[id]); n.corridors = n.corridors.filter(id => !parts.corridors[id]); n.links = n.links.filter(id => !parts.links[id]);
  const total = Math.max(1, n.places.length + n.corridors.length * 2 + n.links.length); let done = 0;
  if (!n.places.length && !n.corridors.length && !n.links.length) { onProgress?.(1, 1); return; }
  const get = async <T>(g: Loaders<T>, dir: string, id: string): Promise<T | undefined> => {
    const f = g[`../data/network/${dir}/${id}.json`], r = f ? await retrying(f) ?? undefined : undefined;
    onProgress?.(++done, total); return r;
  };
  await Promise.all([
    // a skeleton station has no file: its name and position are enough
    ...n.places.map(async id => { const p = await get(PLACES, 'places', id) ?? placeOf(NET, id); if (p) parts.places[id] = p; }),
    ...n.corridors.map(async id => {
      const ix = NET.corridors[id];
      if (ix?.tier === 0) {
        const file = await regionFile(ix.file ?? ix.region, ix.body), c = file && corridorOf(NET, id, file); onProgress?.(done += 2, total);
        if (c) parts.corridors[id] = c;
        return;
      }
      const [c2, t] = await Promise.all([get(CORRIDORS, 'corridors', id), get(TRACKS, 'tracks', id)]);
      if (c2) parts.corridors[id] = c2; if (t) parts.tracks[id] = t;
    }),
    ...n.links.map(async id => { const l = await get(LINKS, 'links', id); if (l) parts.links[id] = l; }),
  ]);
  // ?tier0=<corridor>,...: those built lines treated as skeleton ones (a journey from tiled lines onto skeleton ones,
  // to see and check without the skeleton import)
  const as0 = new URLSearchParams(location.search).get('tier0') ?? window.__tier0 ?? '';
  for (const id of as0.split(',').filter(Boolean)) { const c2 = parts.corridors[id]; if (c2) parts.corridors[id] = { ...c2, tier: 0 }; }
}

const tierAsked = (): string | null => new URLSearchParams(location.search).get('tier') ?? (typeof window.__tier === 'number' ? String(window.__tier) : null);
/** Whether the address asks for a built line drawn by rule as a skeleton line (?tier=0; ?tier=1 keeps the tiles). */
export const tier0Forced = (): boolean => tierAsked() === '0';
/** Whether the journey's region is a skeleton one (no tiles): drawn by rule throughout. */
export function tier0Region(): boolean { const r = NET.regions[NET.places[chosen.from]?.region ?? '']; return r?.tier === 0 || !!r?.bare; }
/** Whether any of the journey is drawn by rule (tier 0, docs/DESIGN.md): the address asks, its region is a skeleton
 *  one, or a corridor it loaded is a skeleton line's (a journey from tiled lines onto skeleton ones: those legs only). */
export function tier0Wanted(): boolean {
  const q = tierAsked(); if (q !== null) return q === '0';
  return tier0Region() || Object.values(parts.corridors).some(c => c.tier === 0);
}
/** The tracks drawn by rule (for the coarse heights round them, src/render/tier0/dem.ts): every corridor loaded when
 *  the whole journey is, else the skeleton lines'. */
export const loadedTracks = (): [number, number][][] => Object.values(parts.corridors).filter(c => tier0Forced() || tier0Region() || c.tier === 0).flatMap(c => Object.values(c.paths).map(p => p.track));

/** What's known of the places on the journey, for the loading screen: each secret's name and text, from the files loaded. */
export const lore = (): { name: string; text: string }[] => Object.values(parts.places).flatMap(p => (p.secrets ?? []).map(x => ({ name: x.name, text: x.text })));

/** The journey chosen. */
export const choice = (): Choice => ({ ...chosen });

/** The route for the journey chosen, `hours` from its region's morning (the start screen's time of day); the
 *  morning's when there's no train at that time. */
export function routeAt(hours: number, day?: string): RouteDef {
  const date = askedDate() ?? day;
  let ways = waysAt(chosen, hours, date);
  if (!ways.length) { hours = 0; ways = waysAt(chosen, 0, date); }
  return routeFor(NET, parts, ways, { from: chosen.from, to: chosen.to, clock: morning(NET, chosen.from, hours), ...(date ? { date } : {}) });
}

/** The places a journey can start from, and the places reachable from one, for the start screen: those the trains
 *  loaded call at, and every skeleton station a train calls at (its country's lines loaded when it's chosen), within
 *  the part of the network it's in (SkeletonIndexDef.parts). */
let STARTS: string[] | undefined;
const skeletonCalled = (): Set<string> => {
  const passed = new Set(IDX?.passed ?? []);
  return new Set((IDX ? idsOf(IDX) : []).filter(id => !passed.has(id) && NET.places[id]));
};
export const startPlaces = (): string[] => {
  if (STARTS) return STARTS;
  const s = new Set([...starts(NET), ...skeletonCalled()]);
  return (STARTS = Object.keys(NET.places).filter(id => s.has(id)));
};
let PARTS: Map<string, number> | undefined;
const partOf = (id: string): number => { PARTS ??= new Map((IDX?.parts ?? []).flatMap((ids, k) => ids.map(x => [x, k] as [string, number]))); return PARTS.get(id) ?? -1; };
const DESTS = new Map<string, string[]>();
export const destinationsFrom = (from: string): string[] => {
  let d = DESTS.get(from);
  if (!d) {
    const s = new Set(destinations(NET, from));
    if (IDX) { const k = partOf(from), st = startPlaces(); for (const id of st) if (id !== from && partOf(id) === k) s.add(id); }
    d = Object.keys(NET.places).filter(id => s.has(id)); DESTS.set(from, d);
  }
  return d;
};

/** Every station the trains call at, for the start screen's picker (src/sim/stations.ts). */
let STATIONS: Station[] | undefined;
export const stations = (): Station[] => (STATIONS ??= stationIndex(NET, skeletonCalled()));

/** The journey in a few words, from the planner at its region's morning: "About 12 min · direct", or with its changes. */
export function journeyLine(from: string, to: string): string {
  const ways = plan(NET, from, to, morning(NET, from), 1), w = ways[0];
  if (!w) return '';
  const mins = Math.max(1, Math.round((w.arr - w.dep) / 60)), at = w.rides.slice(1).map(r => NET.places[r.from]?.name ?? r.from);
  return `About ${mins} min · ${!at.length ? 'direct' : `${at.length === 1 ? '1 change' : `${at.length} changes`} at ${at.join(', ')}`}`;
}

/** An iconic journey (src/data/iconic.json): from and to, its name, why it's worth it, its country and tags. */
export interface Iconic { from: string; to: string; name: string; why: string; country: string; tags: string[] }
const plannable = (): Iconic[] => { const st = new Set(startPlaces()); return (iconicJson as { journeys: Iconic[] }).journeys.filter(s => NET.places[s.from] && NET.places[s.to] && st.has(s.from) && destinationsFrom(s.from).includes(s.to)); };
/** The iconic journeys the network can plan (the others wait for their lines), those starting in `region` first. */
export function iconic(region = ''): Iconic[] {
  const all = plannable();
  return all.sort((a, b) => Number(NET.places[b.from]?.region === region) - Number(NET.places[a.from]?.region === region));
}

/** Today's UTC date (YYYY-MM-DD; window.__today for the checks): the Daily journey's day, the same everywhere. */
export const today = (): string => window.__today ?? new Date().toISOString().slice(0, 10);
/** The Daily journey (src/sim/daily.ts): one of the iconic journeys the network can plan, in their data's order, by
 *  a hash of today's UTC date; null when there are none. */
export const dailyJourney = (date = today()): Iconic | null => dailyPick(plannable(), date);
