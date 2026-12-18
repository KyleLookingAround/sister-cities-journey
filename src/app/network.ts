// The network on the page: its index (src/data/network/network.json, small, bundled) and the files a journey needs
// (its places, corridors, tracks and links, src/data/network/*/), each its own chunk fetched only when a journey
// wants it. The journey is picked before the page starts (src/boot.ts): from the address (?from=stockport&to=piccadilly,
// or window.__from and __to for the checks), else the last one chosen, else Stockport to Manchester Piccadilly; its
// files are loaded, and the page builds its route at the time of day chosen from them (routeAt).
import { builtupKey } from '../sim/tier0.ts';
import netJson from '../data/network/network.json';
import { JOIN, departuresFrom, destinations, morning, needs, plan, routeFor, sleepersFrom, starts, zoneFrom, type Onward, type Parts, type Way } from '../sim/network.ts';
import { stationIndex, type Station } from '../sim/stations.ts';
import { dailyPick } from '../sim/daily.ts';
import { addSkeleton, addSkeletonLines, addSkeletonPlaces, briefIndex, corridorOf, countriesBetween, fillStations, idsOf, indexOf, placeOf, stationParts, whereKey } from '../sim/skeleton.ts';
import iconicJson from '../data/iconic.json';
import ratingsJson from '../data/ratings.json';
import { WHENS } from '../sim/timeofday.ts';
import { retrying } from './retry.ts';
import { dataFiles, fetchData, type Loaders } from './data.ts';
import { traveller } from './traveller.ts';
import type { CorridorDef, LegDef, NetworkDef, PlaceFileDef, RouteDef, SkeletonIndexDef, SkeletonStationsDef, SkeletonWhereDef, SkeletonLinesDef, SkeletonPlacesDef, SkeletonPlatformsDef, SkeletonRegionDef, TrackNetDef } from '../sim/types.ts';
import { callRules } from '../sim/calls.ts';
import { timeSleepers } from '../sim/sleepers.ts';

export const NET = callRules(timeSleepers(netJson as unknown as NetworkDef));
const PLACES = dataFiles<PlaceFileDef>('network/places');
const CORRIDORS = dataFiles<CorridorDef>('network/corridors');
// each corridor's tracks (drawn only, never read by the sim) streamed: a small index and a chunk per square of the map
// (vite.config.ts, chunkedBases), those round the start before the start screen, the rest along the line ahead (streamTracks)
interface ChunkedTracks { meta: TrackNetDef; size: [number, number]; chunks: Record<string, string | (() => Promise<TrackNetDef>)> }
const TRACKS = import.meta.glob('../data/network/tracks/*.json', { query: '?chunked', import: 'default' }) as unknown as Loaders<ChunkedTracks>;
const LINKS = dataFiles<LegDef>('network/links');
// the skeleton (docs/decisions/ADR-2026-11-29-tiers.md): its compact index, a chunk of its own loaded before the journey
// is picked (every station, folded into NET), each country's lines and trains, loaded for a journey through it, and
// each region's line bodies, fetched when a journey rides them
const SKELETON = dataFiles<SkeletonIndexDef>('network/skeleton');
const SKELETON_LINES = dataFiles<SkeletonLinesDef>('network/skeleton/lines');
// (each country's stations in full, folded in before its lines: the index holds them in brief till then)
const SKELETON_PLACES = dataFiles<SkeletonPlacesDef>('network/skeleton/places');
// the index split for the page (tools/line/skeleton-split.mjs): each country's stations, and each station's country by id
const SKELETON_STATIONS = dataFiles<SkeletonStationsDef>('network/skeleton/stations');
const SKELETON_WHERE = dataFiles<SkeletonWhereDef>('network/skeleton/where');
const SKELETON_REGIONS = dataFiles<SkeletonRegionDef>('network/skeleton/regions');
// (each region's stations' mapped platforms and buildings, fetched for the stations a journey calls at)
const SKELETON_PLATFORMS = dataFiles<SkeletonPlatformsDef>('network/skeleton/platforms');
const platformFiles = new Map<string, Promise<SkeletonPlatformsDef | null>>();
const platformFile = (r: string): Promise<SkeletonPlatformsDef | null> => {
  let p = platformFiles.get(r);
  if (!p) { const f = SKELETON_PLATFORMS[`../data/network/skeleton/platforms/${r}.json`]; p = f ? retrying(f).catch(() => null) : Promise.resolve(null); platformFiles.set(r, p); }
  return p;
};
// (each country's stations' built-up land round them from GHSL, tools/line/ghsl.mjs, fetched for a journey through it)
const BUILTUP = dataFiles<{ stations: Record<string, number[]> }>('builtup');
const builtupFiles = new Map<string, Promise<{ stations: Record<string, number[]> } | null>>();
const builtupFile = (cc: string): Promise<{ stations: Record<string, number[]> } | null> => {
  let p = builtupFiles.get(cc);
  if (!p) { const f = BUILTUP[`../data/builtup/${cc}.json`]; p = f ? retrying(f).catch(() => null) : Promise.resolve(null); builtupFiles.set(cc, p); }
  return p;
};
/** A skeleton station's place with its mapped platforms and buildings (src/sim/skeleton.ts, stationParts), and how
 *  built up the land round it is (src/sim/tier0.ts, townsOf). */
async function skeletonPlace(id: string): Promise<PlaceFileDef | undefined> {
  const p = placeOf(NET, id), r = NET.places[id]?.region;
  if (!p || !IDX || !r || indexOf(IDX, id) === undefined) return p;
  const [f, b] = await Promise.all([platformFile(r), builtupFile(IDX.regions[r]?.country ?? '')]);
  const out = f ? stationParts(IDX, f, id, p) : p, built = b?.stations[builtupKey(p.lat, p.lon)];
  return built ? { ...out, builtup: built } : out;
}
// the tier-0 transit runs (every tram and metro of a country or a city by rule, tools/build-transit.mjs): an index each,
// folded in after the national skeleton, their bodies in a folder each
// (each run's lines and trains by region, `lines/<key>/<region>.json`, a line in every region it stops in: loaded for the
// regions a journey starts and ends in, loadLinesFor; tools/line/transit-files.mjs)
const TRANSIT = dataFiles<SkeletonIndexDef>('network/skeleton/transit');
const TRANSIT_LINES = dataFiles<SkeletonLinesDef>('network/skeleton/transit/lines/*');
const transitLinesLoaded = new Map<string, Promise<void>>();
/** The transit runs folded in, by key (gb, de, gb-london-bus): their lines are matched to their stops by these. */
const TIDX = new Map<string, SkeletonIndexDef>();
const transitKey = (path: string): string => path.replace(/^.*\/transit\//, '').replace(/\.json$/, '');
const TRANSIT_REGIONS = dataFiles<SkeletonRegionDef>('network/skeleton/transit/*');
let skeletonLoaded: Promise<void> | null = null, skeletonIn = false;
let IDX: SkeletonIndexDef | null = null;
/** The iconic journeys the built network alone can plan: the Daily journey's choice, taken before the skeleton folds in. */
let dailyList: Iconic[] | undefined;
/** Whether the skeleton is folded in (it loads only when a journey needs it, else after the start screen is up). */
export const hasSkeleton = (): boolean => skeletonIn;
/** Fold the skeleton into the network, once: await before picking the journey. Given the journey asked for (`last`,
 *  as wantedChoice takes it), only the transit runs of the countries it goes through are folded in with it, when its
 *  places are the national skeleton's: the rest (Germany's trams for a journey in Scotland) by a call without, once the
 *  start screen is up (src/main.ts). */
export function loadSkeleton(last?: Partial<Choice>): Promise<void> {
  dailyList ??= plannable();
  skeletonLoaded ??= (async () => {
    // the brief (the index without its stations, each country's its own file, tools/line/skeleton-split.mjs), else the
    // whole index
    const fb = SKELETON['../data/network/skeleton/brief.json'], f = SKELETON['../data/network/skeleton/index.json'];
    const brief = fb ? await retrying(fb).catch(() => null) : null, idx = brief ? briefIndex(brief) : f ? await retrying(f) : null;
    let folded = false;
    if (idx) try { IDX = idx; addSkeleton(NET, idx); folded = true; } catch (e) { console.warn('the skeleton could not be loaded', e); }
    fresh(); skeletonIn = folded;
  })();
  const keys = Object.keys(TRANSIT).sort();
  // with no journey asked for (after the start screen, the picker's whole list): every country's stations
  if (!last) return skeletonLoaded.then(() => stationsOf(allStationCountries())).then(() => foldTransit(keys));
  const { from, to } = asked(last);
  // where each end is, by its id, while the brief comes
  const endsIn = Promise.all([from, ...(to ? [to] : [])].map(whereIs));
  return skeletonLoaded.then(async () => {
    // the journey's countries' stations first (its ends', then the countries between them); their places, lines and
    // transit runs fetched with them, all together, and folded after them in the same order as ever
    const ends = await endsIn;
    const [a, b] = [ends[0] ?? '', ends[1] ?? ends[0] ?? ''];
    const ccs = [...new Set([...ends.filter((c): c is string => !!c), ...(IDX && a ? countriesBetween(IDX, a, b) : [])])];
    for (const c of ccs) { void linesFile(c); void placesFile(c); }
    const want = new Set(ccs.map(c => c.toUpperCase()));
    fetchTransit(keys.filter(k => want.has(transitKey(k).split('-')[0]!.toUpperCase())));
    await stationsOf(ccs);
    if (!NET.places[from] || (to !== undefined && !NET.places[to])) return foldTransit(keys);
    const cc = new Set([countryOf(from), ...(to ? [countryOf(to)] : []), ...countriesFor(from, to ?? from)].map(c => c.toUpperCase()));
    return foldTransit(keys.filter(k => cc.has(transitKey(k).split('-')[0]!.toUpperCase())));
  });
}
/** A place's country before its stations have come: the network's if it has the place, else the where file's. */
async function whereIs(id: string): Promise<string | undefined> {
  if (NET.places[id]) return countryOf(id) || undefined;
  const f = SKELETON_WHERE[`../data/network/skeleton/where/${whereKey(id)}.json`]; if (!f) return undefined;
  const w = await retrying(f, 3).catch(() => null); return w?.[id];
}
const stationsIn = new Map<string, Promise<SkeletonStationsDef | null>>(), stationsFolded = new Set<string>();
/** Every country with a stations file. */
const allStationCountries = (): string[] => Object.keys(SKELETON_STATIONS).map(k => k.slice(k.lastIndexOf('/') + 1, -5));
/** These countries' stations folded into the network (each fetched once; those come folded in one go, so a hundred
 *  countries after the start screen fold once, not a hundred times), the stations and destinations made again. A whole
 *  index (no brief) has them all already. */
async function stationsOf(ccs: string[]): Promise<void> {
  if (!IDX || IDX.stationCount === undefined) return;
  const idx = IDX;
  const got = await Promise.all(ccs.map(cc => {
    let p = stationsIn.get(cc);
    if (!p) {
      const f = SKELETON_STATIONS[`../data/network/skeleton/stations/${cc}.json`];
      p = f ? retrying(f, 4, 800, `skeleton stations ${cc}`).catch(e => { console.warn(`the skeleton stations of ${cc} could not be loaded`, e); return null; }) : Promise.resolve(null);
      stationsIn.set(cc, p);
    }
    return p.then(file => [cc, file] as const);
  }));
  const fresh1 = got.filter(([cc, file]) => file && !stationsFolded.has(cc));
  if (!fresh1.length) return;
  for (const [cc, file] of fresh1) { stationsFolded.add(cc); fillStations(idx, file!); }
  try { addSkeleton(NET, idx); } catch (e) { console.warn('the skeleton stations could not be folded in', e); }
  fresh();
}
const transitIn = new Map<string, Promise<SkeletonIndexDef | null>>(), transitQueued = new Set<string>();
/** Start fetching these transit runs (each once); foldTransit folds them, in order. */
function fetchTransit(keys: string[]): void {
  for (const k of keys) if (!transitIn.has(k)) transitIn.set(k, retrying(TRANSIT[k]!, 4, 800, `transit ${k}`).catch(e => { console.warn(`the transit run ${k} could not be loaded`, e); return null; }));
}
const linesFiles = new Map<string, Promise<SkeletonLinesDef | null>>(), placesFiles = new Map<string, Promise<SkeletonPlacesDef | null>>();
/** A country's skeleton lines and places files, each fetched once (and early: loadSkeleton starts them with its stations). */
const linesFile = (cc: string): Promise<SkeletonLinesDef | null> => {
  let p = linesFiles.get(cc); if (!p) { const f = SKELETON_LINES[`../data/network/skeleton/lines/${cc}.json`]; p = f ? retrying(f) : Promise.resolve(null); linesFiles.set(cc, p); } return p;
};
const placesFile = (cc: string): Promise<SkeletonPlacesDef | null> => {
  let p = placesFiles.get(cc); if (!p) { const f = SKELETON_PLACES[`../data/network/skeleton/places/${cc}.json`]; p = f ? retrying(f) : Promise.resolve(null); placesFiles.set(cc, p); } return p;
};
let folding: Promise<void> = Promise.resolve();
/** The transit runs given fetched together and folded in after the national skeleton, in order, the stations and
 *  destinations made again once at the end. */
function foldTransit(keys: string[]): Promise<void> {
  // (each run folded once: queued here, in the order asked; fetched already if loadSkeleton started it)
  const fresh1 = keys.filter(k => !transitQueued.has(k)); for (const k of fresh1) transitQueued.add(k); fetchTransit(fresh1);
  folding = folding.then(async () => {
    for (const k of fresh1) try { const ti = await transitIn.get(k); if (ti) { addSkeleton(NET, ti); TIDX.set(transitKey(k), ti); } } catch (e) { console.warn(`the transit run ${k} could not be folded in`, e); }
    if (fresh1.length) fresh();
  });
  return Promise.all(keys.map(k => transitIn.get(k))).then(() => folding);
}
/** Whether the skeleton and every transit run are folded in (the picker's whole list). */
export const skeletonComplete = (): boolean => skeletonIn && Object.keys(TRANSIT).every(k => transitQueued.has(k)) && (IDX?.stationCount === undefined || allStationCountries().every(c => stationsIn.has(c)));
// (and each place's part of the network, which comes with its country's stations)
const fresh = () => { STATIONS = undefined; STARTS = undefined; PARTS = undefined; DESTS.clear(); };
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
  const rail = Promise.all(countriesFor(from, to).map(cc => {
    let p = linesLoaded.get(cc);
    if (!p) {
      const f = SKELETON_LINES[`../data/network/skeleton/lines/${cc}.json`];
      // (its stations first: its lines and places name them by their place in the index; all three fetched together)
      const both = Promise.all([placesFile(cc), linesFile(cc)]);
      p = f && IDX ? stationsOf([cc]).then(() => both)
        .then(([pl, l]) => { if (pl) addSkeletonPlaces(NET, IDX!, pl); if (l) addSkeletonLines(NET, IDX!, l); fresh(); })
        .catch(e => console.warn(`the skeleton lines of ${cc} could not be loaded`, e)) : Promise.resolve();
      linesLoaded.set(cc, p);
    }
    return p;
  }));
  // and, after the railways, the transit runs' lines (trams, metros, an icon's bus or ferry) of the regions it starts and
  // ends in (and the areas their places are listed in)
  const regions = [...new Set([from, to].flatMap(id => { const p = NET.places[id]; return p ? [p.region, ...(p.area ? [p.area] : [])] : []; }))];
  return rail.then(() => Promise.all([...TIDX.keys()].flatMap(key => regions.map(r => {
    const k = `${key}/${r}`, f = TRANSIT_LINES[`../data/network/skeleton/transit/lines/${k}.json`]; if (!f) return Promise.resolve();
    let p = transitLinesLoaded.get(k);
    if (!p) { p = retrying(f).then(l => { const ti = TIDX.get(key); if (l && ti) { addSkeletonLines(NET, ti, l); fresh(); } }).catch(e => console.warn(`the transit lines ${k} could not be loaded`, e)); transitLinesLoaded.set(k, p); }
    return p;
  })))).then(() => undefined);
}
const regionFiles = new Map<string, Promise<SkeletonRegionDef | undefined>>();
/** A skeleton region's line bodies: the national skeleton's (regions/<r>.json), or a transit run's (<body>/<r>.json). */
const regionFile = (r: string, body?: string): Promise<SkeletonRegionDef | undefined> => {
  const key = `${body ?? 'regions'}/${r}`;
  let p = regionFiles.get(key);
  if (!p) { const f = body ? TRANSIT_REGIONS[`../data/network/skeleton/${key}.json`] : SKELETON_REGIONS[`../data/network/skeleton/regions/${r}.json`]; p = f ? retrying(f, 4, 800, `skeleton ${key}`).then(v => v ?? undefined) : Promise.resolve(undefined); regionFiles.set(key, p); }
  return p;
};

/** A journey chosen: where from and to, and, for one carried on from the last (a journey that goes on, docs/DESIGN.md),
 *  the clock it starts at (s after midnight, in place of the morning and the time of day) and the train it rides first
 *  (a departure's id, src/sim/network.ts departuresFrom). */
export interface Choice { from: string; to: string; clock?: number; first?: string }
export const DEFAULT_CHOICE: Choice = { from: 'stockport', to: 'piccadilly' };

declare global { interface Window { __from?: string; __to?: string; __tier?: number; __today?: string; __tier0?: string; __seams?: number } }

/** The journey asked for, before it's made good: the address's, the checks', else the last chosen. */
export const wantedChoice = (last: Partial<Choice> = {}): { from: string; to: string | undefined } => asked(last);
function asked(last: Partial<Choice>): { from: string; to: string | undefined } {
  const q = new URLSearchParams(location.search);
  // (?at=HH:MM&run=<departure>: a journey carried on, at its clock, on the train chosen: onward, below)
  // (where the traveller last arrived, kept on the device, before the journey last picked: a journey that goes on; the
  // picker forgets the traveller when another journey is picked, src/main.ts)
  const here = !window.__from && !q.get('from') ? traveller()?.at : undefined;
  const from = window.__from ?? q.get('from') ?? here ?? last.from ?? DEFAULT_CHOICE.from;
  if (here) return { from, to: undefined };
  return { from, to: window.__to ?? q.get('to') ?? (from === last.from ? last.to : undefined) };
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
  const on = onward(c);
  if (on.clock !== undefined && waysAt(on, 0).length) return on;
  return WHENS.some(w => waysAt(c, w.hours).length) ? c : { ...DEFAULT_CHOICE };
}
/** A choice carried on from the last journey where the address asks (?at=HH:MM, and ?run= the train): its clock and its
 *  first train. */
function onward(c: Choice): Choice {
  const q = new URLSearchParams(location.search), at = q.get('at')?.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/), run = q.get('run');
  if (!at) return c;
  return { ...c, clock: +at[1]! * 3600 + +at[2]! * 60 + +(at[3] ?? 0), ...(run ? { first: run } : {}) };
}
/** The Night train for a journey a sleeper serves (src/sim/network.ts, sleepersFrom): when the first leaves, HH:MM in the
 *  journey's clock (the page's ?at=), else null. Only once the lines it runs on are in. */
export function nightTrain(from: string, to: string): string | null {
  const t = sleepersFrom(NET, from, to, 1, zoneFrom(NET, from, askedDate()))[0];
  return t === undefined ? null : `${String(Math.floor(t / 3600)).padStart(2, '0')}:${String(Math.floor(t / 60) % 60).padStart(2, '0')}`;
}
/** The clock the address asks for (?at=HH:MM), as written, or null. */
export const askedAt = (): string | null => { const a = new URLSearchParams(location.search).get('at'); return a && /^\d{1,2}:\d{2}(:\d{2})?$/.test(a) ? a : null; };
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
// (a journey carried on starts at its own clock, whatever the time of day: its first train the one chosen)
const clockFor = (c: Choice, hours: number): number => c.clock ?? morning(NET, c.from, hours);
const waysAt = (c: Choice, hours: number, date?: string): Way[] => plan(NET, c.from, c.to, clockFor(c, hours), 1, zoneFrom(NET, c.from, date), c.first ? { first: c.first } : {});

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
    const f = g[`../data/network/${dir}/${id}.json`], r = f ? await retrying(f, 4, 800, `${dir}/${id}`) ?? undefined : undefined;
    onProgress?.(++done, total); return r;
  };
  await Promise.all([
    // a skeleton station has no file: its name and position
    // (and its mapped platforms and buildings, from its region's platforms file)
    ...n.places.map(async id => { const p = await get(PLACES, 'places', id) ?? await skeletonPlace(id); if (p) parts.places[id] = p; }),
    ...n.corridors.map(async id => {
      const ix = NET.corridors[id];
      if (ix?.tier === 0) {
        const file = await regionFile(ix.file ?? ix.region, ix.body), c = file && corridorOf(NET, id, file); onProgress?.(done += 2, total);
        if (c) parts.corridors[id] = c;
        return;
      }
      const [c2, t] = await Promise.all([get(CORRIDORS, 'corridors', id), get(TRACKS, 'tracks', id)]);
      if (c2) parts.corridors[id] = c2;
      if (t) {
        trackIndex.set(id, t); const net: TrackNetDef = { pieces: [], nodes: [] }; parts.tracks[id] = net; target(id, net);
        // the chunks round the start; a short line's all (it's drawn whole at once, src/render/line/line.ts)
        const p0 = NET.places[c.from], ref = c2?.paths[c2.ref], len = ref?.stations[ref.stations.length - 1]?.at ?? Infinity;
        await Promise.all(Object.keys(t.chunks).filter(k => len < SHORT_LINE || (p0 && chunkAway(t, k, p0.lat, p0.lon) < START_TRACKS)).map(k => trackChunk(id, k)));
      }
    }),
    ...n.links.map(async id => { const l = await get(LINKS, 'links', id); if (l) parts.links[id] = l; }),
  ]);
  // ?tier0=<corridor>,...: those built lines treated as skeleton ones (a journey from tiled lines onto skeleton ones,
  // to see and check without the skeleton import)
  const as0 = new URLSearchParams(location.search).get('tier0') ?? window.__tier0 ?? '';
  for (const id of as0.split(',').filter(Boolean)) { const c2 = parts.corridors[id]; if (c2) parts.corridors[id] = { ...c2, tier: 0 }; }
}

// ---- the tracks, streamed ----
const START_TRACKS = 12000, SHORT_LINE = 20000;   // m: the chunks round the start loaded first; a line this short loaded whole
const trackIndex = new Map<string, ChunkedTracks>();
const trackChunks = new Map<string, Promise<boolean>>();   // "corridor|chunk": in (true) or given up (false)
const trackTargets = new Map<string, Set<TrackNetDef>>();  // each corridor's tracks as each leg holds them (joined legs too)
const trackSeen = new WeakMap<TrackNetDef, Set<string>>();
const trackFed: ((pieces: TrackNetDef['pieces']) => void)[] = [];
/** How far a point is from a chunk of a corridor's tracks, m. */
function chunkAway(t: ChunkedTracks, k: string, lat: number, lon: number): number {
  const [i, j] = k.split('_').map(Number) as [number, number], [a, b] = t.size, la0 = i * a, lo0 = j * b;
  const dLat = Math.max(la0 - lat, 0, lat - la0 - a), dLon = Math.max(lo0 - lon, 0, lon - lo0 - b);
  return Math.hypot(dLat * 111320, dLon * 111320 * Math.cos(lat * Math.PI / 180));
}
/** Add pieces and switches to a leg's tracks, each once. */
function feed(net: TrackNetDef, part: TrackNetDef): TrackNetDef['pieces'] {
  let seen = trackSeen.get(net); if (!seen) { seen = new Set(); trackSeen.set(net, seen); }
  const added: TrackNetDef['pieces'] = [];
  for (const p of part.pieces) { const k = `${p.points[0]}|${p.points[p.points.length - 1]}|${p.points.length}`; if (!seen.has(k)) { seen.add(k); net.pieces.push(p); added.push(p); } }
  for (const n of part.nodes) { const k = 'n' + n.at.join(','); if (!seen.has(k)) { seen.add(k); net.nodes.push(n); } }
  return added;
}
const got = new Map<string, TrackNetDef>();
/** Fill a leg's tracks from a corridor's (with what's in so far). */
function target(id: string, net: TrackNetDef): void {
  let ts = trackTargets.get(id); if (!ts) { ts = new Set(); trackTargets.set(id, ts); }
  if (ts.has(net)) return; ts.add(net);
  for (const [key, part] of got) if (key.startsWith(id + '|')) feed(net, part);
}
/** One chunk of a corridor's tracks, fetched once (tried again on failure) and fed to every leg holding them. */
function trackChunk(id: string, k: string): Promise<boolean> {
  const key = `${id}|${k}`; let p = trackChunks.get(key);
  if (!p) {
    const c = trackIndex.get(id)?.chunks[k];
    p = (c ? retrying(() => (typeof c === 'string' ? fetchData<TrackNetDef>(c) : c())) : Promise.resolve(null)).then(part => {
      if (!part) { trackChunks.delete(key); return false; }
      got.set(key, part); const added: TrackNetDef['pieces'] = [];
      for (const net of trackTargets.get(id) ?? []) added.push(...feed(net, part));
      if (added.length) for (const f of trackFed) f(added);
      return true;
    });
    trackChunks.set(key, p);
  }
  return p;
}
/** The tracks along the way ahead (points, lat and lon, the train's first): every chunk within `reach` m of any of
 *  them asked for; whether all within `hold` m of the first are in. */
export function streamTracks(pts: [number, number][], reach: number, hold: number): boolean {
  let all = true;
  for (const [id, t] of trackIndex) for (const k of Object.keys(t.chunks)) {
    const key = `${id}|${k}`;
    if (pts.some(([la, lo]) => chunkAway(t, k, la, lo) < reach)) void trackChunk(id, k);
    if (pts[0] && !got.has(key) && chunkAway(t, k, pts[0][0], pts[0][1]) < hold) all = false;
  }
  return all;
}
/** Called with each batch of pieces streamed in (for the ground's formation). */
export const onTracks = (f: (pieces: TrackNetDef['pieces']) => void): void => { trackFed.push(f); };
/** The route's legs' tracks registered to be filled as their chunks stream in (a joined leg holds several corridors'). */
function holdTracks(route: RouteDef): RouteDef {
  for (const l of route.legs) if (l.kind === 'rail' && l.network && l.corridor) for (const id of l.corridor.split(JOIN)) if (trackIndex.has(id)) target(id, l.network);
  return route;
}

// ---- another journey's start, fetched ahead ----
/** In an idle moment (cosmetic: when, not what). */
const idle = (): Promise<void> => new Promise(r => { const ric = (globalThis as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => void }).requestIdleCallback; if (ric) ric(() => r(), { timeout: 400 }); else setTimeout(r, 100); });
/** Fetch what another journey's start needs (its network files at its morning, and its tracks' chunks round the start),
 *  a few at a time once the page is idle, so the device's cache (public/sw.js) has them and choosing it later starts at once
 *  (docs/DESIGN.md, Loading). Nothing is kept here; the files are only fetched. Returns the start's (lat, lon) and the
 *  corridors, for the terrain's own prefetch. */
export async function prefetchStart(c: Choice): Promise<{ at: [number, number]; corridors: string[] } | null> {
  if (!NET.places[c.from]) return null;
  // (a journey on skeleton lines: its countries' places and lines first, so it can be planned; kept for later too)
  await idle(); await loadLinesFor(c.from, c.to).catch(() => null);
  const p0 = NET.places[c.from]; if (!p0) return null;
  const ways = waysAt(c, 0); if (!ways.length) return null;
  const n = needs(NET, ways), jobs: (() => Promise<unknown>)[] = [];
  const one = (f: (() => Promise<unknown>) | undefined) => { if (f) jobs.push(() => retrying(f, 2)); };
  for (const id of n.places) one(PLACES[`../data/network/places/${id}.json`]);
  for (const id of n.links) one(LINKS[`../data/network/links/${id}.json`]);
  for (const id of n.corridors) {
    const ix = NET.corridors[id];
    if (ix?.tier === 0) { jobs.push(() => regionFile(ix.region)); continue; }
    one(CORRIDORS[`../data/network/corridors/${id}.json`]);
    const f = TRACKS[`../data/network/tracks/${id}.json`];
    if (f) jobs.push(async () => { const t = await retrying(f, 2); if (t) await Promise.all(Object.entries(t.chunks).filter(([k]) => chunkAway(t, k, p0.lat, p0.lon) < START_TRACKS).map(([, u]) => retrying<unknown>(typeof u === 'string' ? () => fetch(u) : u, 2))); });
  }
  // a few at a time (the network's work, not the page's)
  await Promise.all(Array.from({ length: 3 }, async () => { for (let j = jobs.shift(); j; j = jobs.shift()) await j(); }));
  return { at: [p0.lat, p0.lon], corridors: n.corridors };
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
/** The place files loaded for the journey (their notes and secrets: the journey's facts, src/app/facts.ts). */
export const placesLoaded = (): Record<string, PlaceFileDef> => parts.places;
export const lore = (): { name: string; text: string }[] => Object.values(parts.places).flatMap(p => (p.secrets ?? []).map(x => ({ name: x.name, text: x.text })));

/** Whether the address asks for each ridden line in its own region's frame, the world swapped at the seams between
 *  them (?frames=1, docs/decisions/ADR-2026-12-06-frame-seams.md; off until every view follows the swap). */
export const framesWanted = (): boolean => new URLSearchParams(location.search).get('frames') === '1' || window.__seams === 1;

/** The journey chosen. */
export const choice = (): Choice => ({ ...chosen });

/** The route for the journey chosen, `hours` from its region's morning (the start screen's time of day); the
 *  morning's when there's no train at that time. */
export function routeAt(hours: number, day?: string): RouteDef {
  const date = askedDate() ?? day;
  let ways = waysAt(chosen, hours, date);
  if (!ways.length) { hours = 0; ways = waysAt(chosen, 0, date); }
  return routeFor(NET, parts, ways, { from: chosen.from, to: chosen.to, clock: clockFor(chosen, hours), ...(date ? { date } : {}), ...(framesWanted() ? { frames: true } : {}) });
}

/** The next trains out of a place from a clock (s after midnight there), for carrying on from where a journey arrived:
 *  each with the address that starts a journey on it (?from, ?to its last stop, ?at its time, ?run the train), on the
 *  lines loaded (the arrival's country's are, having got there), on the journey's day (`date`, its timetable carrying
 *  on past midnight). */
export function nextTrainsOut(place: string, clock: number, n = 6, date?: string): (Onward & { search: string })[] {
  return departuresFrom(NET, place, clock, n, 1, zoneFrom(NET, place, date)).filter(d => NET.places[d.to]).map(d => {
    const q = new URLSearchParams({ from: place, to: d.to, at: hms(d.dep), run: d.run, ...(date ? { date } : {}) });
    return { ...d, search: q.toString() };
  });
}
// (past midnight as 24:20, on the same day's timetable, as the planner counts it)
declare global { interface Window { __onward?: typeof nextTrainsOut } }
// (for the checks: the next trains out of a place)
if (typeof window !== 'undefined') window.__onward = nextTrainsOut;
const hms = (t: number): string => { const s = Math.max(0, Math.round(t)); return `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor(s % 3600 / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };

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

/** An iconic journey (src/data/iconic.json): from and to, its name, why it's worth it, its country and tags, and
 *  where it's ridden at a time of its own (a sleeper's evening), its departure clock (HH:MM, the page's ?at=). */
export interface Iconic { from: string; to: string; name: string; why: string; country: string; tags: string[]; at?: string }
/** The ratings (src/data/ratings.json, docs/DESIGN.md, Rating lines and journeys): a journey's own, `iconic` when it
 *  clears the iconic bar (every line it rides 4 or more, its own 4.5 or more, every extra check passed). */
const RATINGS = ratingsJson as unknown as { journeys: Record<string, { iconic?: boolean }> };
/** An iconic journey shows (the Iconic tab, the search, the Daily journey) only once it plans and has cleared the iconic
 *  bar (the owner, 8 December 2026: "iconic journeys have to pass a rating before being made available"). */
const plannable = (): Iconic[] => { const st = new Set(startPlaces()); return (iconicJson as { journeys: Iconic[] }).journeys.filter(s => RATINGS.journeys[`${s.from}>${s.to}`]?.iconic && NET.places[s.from] && NET.places[s.to] && st.has(s.from) && destinationsFrom(s.from).includes(s.to)); };
/** The iconic journeys the network can plan and that have passed their rating (the others wait), those starting in
 *  `region` first. */
export function iconic(region = ''): Iconic[] {
  const all = plannable();
  return all.sort((a, b) => Number(NET.places[b.from]?.region === region) - Number(NET.places[a.from]?.region === region));
}

/** Today's UTC date (YYYY-MM-DD; window.__today for the checks): the Daily journey's day, the same everywhere. */
export const today = (): string => window.__today ?? new Date().toISOString().slice(0, 10);
/** The Daily journey (src/sim/daily.ts): one of the iconic journeys the built network can plan and that passed its rating (not the skeleton's,
 *  so it's known at once, before the skeleton is in, and doesn't change when it comes), in their data's order, by a
 *  hash of today's UTC date; null when there are none. */
export const dailyJourney = (date = today()): Iconic | null => dailyPick(dailyList ??= plannable(), date);
