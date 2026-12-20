// The skeleton (docs/decisions/ADR-2026-11-29-tiers.md): every station and passenger line of a country by rule from
// open data (tools/build-network.mjs), kept compact (src/data/network/skeleton/) and folded into the network here, so
// the planner, the picker and routeFor read it as they read the built lines. Pure: plain data in, plain data out.
//   addSkeleton(net, index)        the index's regions and places into the network, built ones winning
//   addSkeletonPlaces(net, idx, p) a country's stations in full (a version 3 index has them in brief till then)
//   addSkeletonLines(net, idx, l)  a country's lines and trains into it, built ones winning
//   directoryOf(idx)               every station in brief: id, name, region, country, other names
//   countriesBetween(idx, a, b)    the countries whose lines a journey between two countries loads
//   corridorOf(net, id, file)      a skeleton line's body as the corridor routeFor rides: its track every ~20 m
//   placeOf(net, id)               a skeleton station's file: its name, position, language and settlement
//   stationParts(idx, file, id, p) a skeleton station's mapped platforms and buildings, from its region's platforms file
//   decodeLine / encodeLine        Google's encoded polyline, 1e-5 degrees
import { applyCallRules, callRules } from './calls.ts';
import { toXZ } from './geo.ts';
import { timeSleeper, timeSleepers } from './sleepers.ts';
import { NIGHTS, nightPattern } from './nights.ts';
import type { PlaceDef, PlatformDef,
  AnnouncementDef, LatLon, CorridorDef, CorridorPathDef, FeatureDef, NetworkDef, PatternDef, PlaceFileDef, SkeletonCorridorDef, SkeletonIndexDef, SkeletonLinesDef, SkeletonPatternDef, SkeletonPlacesDef, SkeletonPlatformsDef, SkeletonRegionDef, SkeletonStation, SkeletonStationsDef, SkeletonWhereDef,
} from './types.ts';

/** A Google encoded polyline to [lat, lon] points (1e-5 degrees). */
export function decodeLine(s: string): [number, number][] {
  const out: [number, number][] = []; let i = 0, lat = 0, lon = 0;
  const next = (): number => { let r = 0, sh = 0, b: number; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32); return r & 1 ? ~(r >> 1) : r >> 1; };
  while (i < s.length) { lat += next(); lon += next(); out.push([lat / 1e5, lon / 1e5]); }
  return out;
}
/** A Google encoded polyline at 1e-6 degrees whose first point is from [lat0, lon0] (a skeleton station's parts). */
export function decodeLine6(s: string, lat0: number, lon0: number): [number, number][] {
  const out: [number, number][] = []; let i = 0, lat = Math.round(lat0 * 1e6), lon = Math.round(lon0 * 1e6);
  const next = (): number => { let r = 0, sh = 0, b: number; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32); return r & 1 ? ~(r >>> 1) : r >>> 1; };
  while (i < s.length) { lat += next(); lon += next(); out.push([lat / 1e6, lon / 1e6]); }
  return out;
}
/** [lat, lon] points to a Google encoded polyline (1e-5 degrees). */
export function encodeLine(pts: [number, number][]): string {
  let out = '', plat = 0, plon = 0;
  const put = (v: number) => { let x = v < 0 ? ~(v << 1) : v << 1; while (x >= 32) { out += String.fromCharCode((32 | (x & 31)) + 63); x >>= 5; } out += String.fromCharCode(x + 63); };
  for (const [a, b] of pts) { const la = Math.round(a * 1e5), lo = Math.round(b * 1e5); put(la - plat); put(lo - plon); plat = la; plon = lo; }
  return out;
}

const M = 111320;
/** Metres between two [lat, lon]. */
export const metres = (a: [number, number], b: [number, number]): number => Math.hypot((b[0] - a[0]) * M, (b[1] - a[1]) * M * Math.cos((a[0] + b[0]) / 2 * Math.PI / 180));
/** A polyline with a point at least every `step` m (the track routeFor and the view expect). */
export function densify(pts: [number, number][], step = 20): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!; if (i) { const q = pts[i - 1]!, n = Math.ceil(metres(q, p) / step); for (let k = 1; k < n; k++) out.push([q[0] + (p[0] - q[0]) * k / n, q[1] + (p[1] - q[1]) * k / n]); }
    out.push(p);
  }
  return out;
}

const fill = (t: string, v: Record<string, string>) => t.replace(/\{(\w+)\}/g, (_, k: string) => v[k] ?? '');
const listOf = (xs: string[], and: string) => xs.length > 1 ? xs.slice(0, -1).join(', ') + and + xs[xs.length - 1] : xs[0] ?? '';

/** The skeleton stations folded into a built one, per network: skeleton id to built id. */
const ALIAS = new WeakMap<NetworkDef, Map<string, string>>();
/** The skeleton's regions folded into a network, so a later fold tells its stations from the built ones. */
const SKEL_REGIONS = new WeakMap<NetworkDef, Set<string>>();
const aliasOf = (net: NetworkDef, id: string): string => ALIAS.get(net)?.get(id) ?? id;
const slugOf = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '');
/** The letters a name's accents can't be taken off, spelt out (København, Kobenhavn; Gießen, Giessen). */
/** Greek spelt in Latin letters for an id (ELOT 743, simplified: Αθήνα, athina; Θεσσαλονίκη, thessaloniki). */
const GREEK: Record<string, string> = { α: 'a', β: 'v', γ: 'g', δ: 'd', ε: 'e', ζ: 'z', η: 'i', θ: 'th', ι: 'i', κ: 'k', λ: 'l', μ: 'm', ν: 'n', ξ: 'x', ο: 'o', π: 'p', ρ: 'r', σ: 's', ς: 's', τ: 't', υ: 'y', φ: 'f', χ: 'ch', ψ: 'ps', ω: 'o' };
const greek = (s: string): string => (/[\u0370-\u03ff]/.test(s) ? s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/ου/g, 'ou').replace(/[α-ως]/g, c => GREEK[c] ?? c) : s);
/** Cyrillic spelt in Latin letters for an id (Bulgarian and Serbian, streamlined: София, sofia; Београд, beograd). */
const CYRILLIC: Record<string, string> = { ѓ: 'gj', ќ: 'kj', ѕ: 'dz', а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', ђ: 'dj', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', ј: 'j', к: 'k', л: 'l', љ: 'lj', м: 'm', н: 'n', њ: 'nj', о: 'o', п: 'p', р: 'r', с: 's', т: 't', ћ: 'c', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', џ: 'dz', ш: 'sh', щ: 'sht', ъ: 'a', ы: 'y', ь: 'y', э: 'e', ю: 'yu', я: 'ya', і: 'i', ї: 'yi', є: 'ye', ґ: 'g' };
/** Ukrainian by Ukraine's national romanisation (Cabinet resolution 55, 2010), for a Ukrainian station's id (the
 *  builder stores it in the index, tools/build-network.mjs): Київ-Пасажирський kyiv-pasazhyrskyi, Львів-Головний
 *  lviv-holovnyi, Одеса-Головна odesa-holovna; є, ї, й, ю and я spelt as at a word's start there, else as within it. */
const UKRAINIAN: Record<string, string> = { г: 'h', ґ: 'g', и: 'y', і: 'i', х: 'kh', щ: 'shch', ь: '', ʼ: '', '\u2019': '', "'": '' };
const UK_START: Record<string, string> = { є: 'ye', ї: 'yi', й: 'y', ю: 'yu', я: 'ya' }, UK_IN: Record<string, string> = { є: 'ie', ї: 'i', й: 'i', ю: 'iu', я: 'ia' };
export const ukrainian = (s: string): string => s.toLowerCase().replace(/[\u0400-\u04ff\u02bc'\u2019]+/g, w => [...w].map((c, i) => (i === 0 ? UK_START[c] : UK_IN[c]) ?? UKRAINIAN[c] ?? CYRILLIC[c] ?? '').join(''));
const cyrillic = (s: string): string => (/[\u0400-\u04ff]/.test(s) ? s.toLowerCase().replace(/[\u0400-\u04ff]/g, c => CYRILLIC[c] ?? '') : s);
export const translit = (s: string): string => cyrillic(greek(s)).replace(/ß/g, 'ss').replace(/[æÆ]/g, 'ae').replace(/[øØ]/g, 'o').replace(/[œŒ]/g, 'oe').replace(/[đĐðÐ]/g, 'd').replace(/[łŁ]/g, 'l').replace(/ı/g, 'i').replace(/[þÞ]/g, 'th');
/** A name's id, as the skeleton builder makes it (tools/line/core.mjs, slug, after translit): Köln Hauptbahnhof,
 *  koln-hauptbahnhof. */
export const slugId = (s: string): string => translit(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['\u2019]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
/** The index's station ids in its order (an id left out is the name's own). */
const IDS = new WeakMap<SkeletonIndexDef, string[]>();
/** m: a place this far from another of the same id is a different place. */
const FAR = 2000;
/** A place whose id another place far off already has (a stop of another country's run named the same: Temple in London
 *  and in Paris) takes its own, its country's code after it, so the two are never one place and no train runs from one
 *  to the other; set in the index's ids, so its lines find it under that id too. */
function apart(net: NetworkDef, idx: SkeletonIndexDef, ids: string[], k: number, lat: number, lon: number, region: string): void {
  const far = (id: string) => { const b = net.places[id]; return !!b && metres([lat, lon], [b.lat, b.lon]) > FAR; };
  if (!far(ids[k]!)) return;
  const cc = (idx.regions[region]?.country ?? '').toLowerCase() || 'x', base = `${ids[k]}-${cc}`;
  let id = base; for (let n = 2; far(id); n++) id = `${base}-${n}`;
  const was = ids[k]!; ids[k] = id;
  let m = RENAMED.get(idx); if (!m) { m = new Map(); RENAMED.set(idx, m); } m.set(was, id);
}
/** Each index's places renamed apart (its lines name stops by id: theirs, not the far place's). */
const RENAMED = new WeakMap<SkeletonIndexDef, Map<string, string>>();
export const idsOf = (idx: SkeletonIndexDef): string[] => { let a = IDS.get(idx); if (!a) { a = idx.stations ? Array.from(idx.stations, p => (p ? p[0] || slugId(p[1]) : '')) : (idx.places ?? []).map(p => p[0] || slugId(p[1])); IDS.set(idx, a); } return a; };
/** The skeleton stations a network holds only in brief, their countries' places not yet come. */
const COARSE = new WeakMap<NetworkDef, Set<string>>();

/** Fold the skeleton's index into the network (in place, and returned): its regions where the network has none of that
 *  id, its places where none of that id, and, where the index carries them (a version 1 index, the tests'), its
 *  corridors and patterns (addSkeletonLines). A skeleton station near a built one is the built one. */
export function addSkeleton(net: NetworkDef, idx: SkeletonIndexDef): NetworkDef {
  const skel = SKEL_REGIONS.get(net) ?? new Set<string>(); SKEL_REGIONS.set(net, skel);
  timeSleepers(net); callRules(net);   // (the built network's own patterns, as the skeleton's get them folding in)
  for (const [id, r] of Object.entries(idx.regions)) {
    skel.add(id);
    if (net.regions[id]) continue;
    const c = idx.countries[r.country];
    net.regions[id] = { name: r.name, origin: r.origin, date: c?.date ?? '2026-11-28', start: c?.start ?? '09:10', bare: true, country: r.country,
      ...(c?.fare ? { fare: c.fare } : {}), ...(c?.credits ? { credits: c.credits } : {}) };
  }
  // one id per station, built winning: a skeleton station within 150 m of a built one (400 m with the name alike, "&"
  // and "and" the same) is that station, by the skeleton builder's own rule, for skeletons made before the built line
  // (a transit run's stops: any place already there, a station or another stop, the national skeleton's too)
  const stops = idx.placeKind === 'stop';
  // (by cell, about a kilometre square, so each station looks only at those near it; the places there as the call
  // begins, in the network's order. Only the cells this index's places look in are filled, and none for an index with
  // no places (the national skeleton's stations, its country files): every place in the network was filled for every
  // index, each transit run's and each country's, most of the after-start fold, 14 December)
  const cellOf = (a: number, b: number) => (a + 20000) * 100000 + (b + 20000);
  const wanted = new Set<number>();
  for (const pl of idx.places ?? []) { const a = Math.round(pl[2] * 100), b = Math.round(pl[3] * 60); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) wanted.add(cellOf(a + i, b + j)); }
  const order = new Map<string, number>(), byCell = new Map<number, [string, PlaceDef][]>();
  if (wanted.size) {
    let k = 0;
    for (const id in net.places) {
      const p = net.places[id]!; if (!(stops || (p.kind === 'station' && !skel.has(p.region)))) continue;
      const n = k++, c = cellOf(Math.round(p.lat * 100), Math.round(p.lon * 60)); if (!wanted.has(c)) continue;
      order.set(id, n); const l = byCell.get(c); if (l) l.push([id, p]); else byCell.set(c, [[id, p]]);
    }
  }
  const builtNear = (lat: number, lon: number): [string, PlaceDef][] => { const out: [string, PlaceDef][] = [], a = Math.round(lat * 100), b = Math.round(lon * 60);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) out.push(...(byCell.get(cellOf(a + i, b + j)) ?? []));
    return out.sort((p, q) => order.get(p[0])! - order.get(q[0])!); };
  const alias = ALIAS.get(net) ?? new Map<string, string>(); ALIAS.set(net, alias);
  // and one station, one place within the skeleton too (its builder's rule, tools/build-network.mjs, for skeletons made
  // before it): within 400 m, the same code, or name, or one's other names holding the other's; the one knowing both kept
  const mine = new Map<string, { id: string; name: string; lat: number; lon: number; crs: string; alt: string[] }[]>();
  const cell = (lat: number, lon: number) => `${Math.round(lat * 100)},${Math.round(lon * 60)}`;
  const nearMine = (lat: number, lon: number) => { const out = []; const [a, b] = [Math.round(lat * 100), Math.round(lon * 60)];
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) out.push(...(mine.get(`${a + i},${b + j}`) ?? [])); return out; };
  const ids = idsOf(idx);
  // (a version 3 index: every station in brief, its place in full when its country's places come, addSkeletonPlaces;
  // the builder has already given a station near a built one the built id, so here each is only put in place, at the
  // position it gives to 0.01 degrees, under its region)
  if (idx.stations) {
    const coarse = COARSE.get(net) ?? new Set<string>(); COARSE.set(net, coarse);
    for (let k0 = 0; k0 < idx.stations.length; k0++) {
      // (on the page, a station whose country hasn't come yet is a gap: folded when it does, fillStations)
      const row: SkeletonStation | undefined = idx.stations[k0]; if (!row) continue;
      const name: string = row[1], ri: number = row[2], lat: number = row[3], lon: number = row[4], alt: string[] | undefined = row[5];
      const region0: string = idx.regionIds?.[ri] ?? ''; apart(net, idx, ids, k0, lat, lon, region0);
      const id = ids[k0]!, region = region0;
      if (net.places[id]) { const b = net.places[id]!; if (!skel.has(b.region) && b.region !== region && net.regions[region]) b.area = region; continue; }
      const r = idx.regions[region], lang = r?.lang ?? idx.countries[r?.country ?? '']?.lang ?? 'en-GB';
      net.places[id] = { name, lat, lon, lang, region, kind: idx.placeKind ?? 'station', ...(alt?.length ? { alt } : {}) };
      coarse.add(id);
    }
  }
  for (const [k0, [, name, lat, lon, region, crs, alt, st, ele]] of (idx.places ?? []).entries()) {
    apart(net, idx, ids, k0, lat, lon, region);
    const id = ids[k0]!;
    // (a built station is listed under the region it stands in, its frame's aside: Euston in Greater London)
    const listed = (bid: string) => { const b = net.places[bid]!; if (b.region !== region && net.regions[region]) b.area = region; };
    if (net.places[id]) { if (!skel.has(net.places[id]!.region)) listed(id); continue; }
    const sn = slugOf(name), twin = builtNear(lat, lon).find(([bid, b]) => { const d = metres([lat, lon], [b.lat, b.lon]); if (d < 150) return true; if (d >= 400) return false; const bn = slugOf(b.name); return sn.includes(bn) || bn.includes(sn) || sn === slugOf(bid); });
    if (twin) { alias.set(id, twin[0]); listed(twin[0]); continue; }
    const as = alt ?? [], same = nearMine(lat, lon).find(m => ((!!crs && m.crs === crs) || m.name === name || m.alt.includes(name) || as.includes(m.name)) && metres([lat, lon], [m.lat, m.lon]) < 400);
    if (same && !(as.includes(same.name) && !same.alt.includes(name))) { alias.set(id, same.id); continue; }
    if (same) { delete net.places[same.id]; alias.set(same.id, id); for (const [k, v] of alias) if (v === same.id) alias.set(k, id); const c = mine.get(cell(same.lat, same.lon))!; c.splice(c.indexOf(same), 1); }
    const k = cell(lat, lon), cl = mine.get(k), me = { id, name, lat, lon, crs: crs ?? '', alt: as }; if (cl) cl.push(me); else mine.set(k, [me]);
    const r = idx.regions[region], lang = r?.lang ?? idx.countries[r?.country ?? '']?.lang ?? 'en-GB';
    net.places[id] = { name, lat, lon, lang, region, kind: idx.placeKind ?? 'station', ...(alt?.length ? { alt } : {}), ...(st?.length ? { settlement: st[1] ? { kind: st[0]!, population: st[1] } : { kind: st[0]! } } : {}), ...(ele !== undefined ? { ele } : {}) };
  }
  for (const [bid, region] of Object.entries(idx.areas ?? {})) { const b = net.places[bid]; if (b && b.region !== region && net.regions[region]) b.area = region; }
  if (idx.corridors && idx.patterns) addSkeletonLines(net, idx, { corridors: idx.corridors, patterns: idx.patterns });
  return net;
}

/** Fold a country's skeleton places in full into the network (in place, and returned), after its index and before its
 *  lines (addSkeletonLines): each station's position, code, settlement and altitude. A station that has turned out to
 *  be a built one since the skeleton was made (within 150 m, or 400 m with the name alike) takes the built id. */
export function addSkeletonPlaces(net: NetworkDef, idx: SkeletonIndexDef, file: SkeletonPlacesDef): NetworkDef {
  const ids = idsOf(idx), skel = SKEL_REGIONS.get(net) ?? new Set<string>(), coarse = COARSE.get(net) ?? new Set<string>();
  const alias = ALIAS.get(net) ?? new Map<string, string>(); ALIAS.set(net, alias);
  const builtSt = Object.entries(net.places).filter(([, p]) => p.kind === 'station' && !skel.has(p.region));
  for (const [i, lat, lon, , st, ele] of file.places) {
    const id = ids[i]; if (!id || !coarse.has(id)) continue;
    const p = net.places[id]; coarse.delete(id); if (!p) continue;
    // (the names spelt as slugs only for a station between 150 and 400 m, and none looked at more than 400 m north or
    // south: a degree of latitude is over 110 km everywhere; it was every built station's slugs for every skeleton
    // station, 1.7 s of a phone's start)
    const sn = slugOf(p.name);
    const twin = builtSt.find(([bid, b]) => { if (Math.abs(b.lat - lat) > 0.0037) return false; const d = metres([lat, lon], [b.lat, b.lon]); if (d < 150) return true; if (d >= 400) return false; const bn = slugOf(b.name); return sn.includes(bn) || bn.includes(sn) || sn === slugOf(bid); });
    if (twin) { alias.set(id, twin[0]); const b = net.places[twin[0]]!; if (b.region !== p.region && net.regions[p.region]) b.area = p.region; delete net.places[id]; continue; }
    p.lat = lat; p.lon = lon;
    if (st.length) p.settlement = st[1] ? { kind: st[0]!, population: st[1] } : { kind: st[0]! };
    if (ele !== undefined) p.ele = ele;
  }
  return net;
}

/** The index's stations in brief, for the picker and the loader before their countries' places come: id, name, region,
 *  country and other names. */
export function directoryOf(idx: SkeletonIndexDef): { id: string; name: string; region: string; country: string; alt: string[] }[] {
  const ids = idsOf(idx);
  if (idx.stations) return Array.from(idx.stations, (st, k) => st).flatMap((st, k) => { if (!st) return []; const [, name, ri, , , alt] = st, region = idx.regionIds?.[ri] ?? ''; return [{ id: ids[k]!, name, region, country: idx.regions[region]?.country ?? '', alt: alt ?? [] }]; });
  return (idx.places ?? []).map(([, name, , , region, , alt], k) => ({ id: ids[k]!, name, region, country: idx.regions[region]?.country ?? '', alt: alt ?? [] }));
}

/** Fold a country's skeleton lines into the network (in place, and returned), after its index: its corridors (tier 0)
 *  and their patterns where none of that id. A skeleton corridor all of whose stations a built corridor serves in the
 *  same order is left out: the built one wins. A line already folded from another country's file is left as it is. */
export function addSkeletonLines(net: NetworkDef, idx: SkeletonIndexDef, lines: SkeletonLinesDef): NetworkDef {
  // (its trains' operators, carried with its lines: shardStations)
  for (const [id, o] of Object.entries(lines.operators ?? {})) net.operators[id] ??= o;
  // the built corridors' stations in order, for the overlap rule
  // (railways against railways, city lines against city lines)
  const builtOf = (city: boolean) => Object.values(net.corridors).filter(c => c.tier === undefined && !!c.mode === city).flatMap(c => Object.values(c.paths).map(p => p.stations));
  const built = builtOf(false), builtCity = builtOf(true);
  const within = (st: string[], city = false) => (city ? builtCity : built).some(b => { let k = -1; return st.every(s => { const j = b.indexOf(s, k + 1); k = j; return j >= 0; }); });
  const added = new Set<string>(), ids = idsOf(idx), stationsOf = new Map<string, string[]>(), renamed = RENAMED.get(idx);
  // (a line with no stations of its own has its twin's the other way round)
  const st = (id: string): string[] => {
    let a = stationsOf.get(id);
    if (!a) { const c = lines.corridors[id]!; a = c.stations ? c.stations.map(s => aliasOf(net, typeof s === 'number' ? ids[s] ?? '' : renamed?.get(s) ?? s)) : c.twin && lines.corridors[c.twin]?.stations ? [...st(c.twin)].reverse() : []; stationsOf.set(id, a); }
    return a;
  };
  for (const [id, c] of Object.entries(lines.corridors)) {
    if (net.corridors[id]) continue;
    const stations = st(id);
    if (!stations.length || within(stations, !!c.mode) || !stations.every(s => net.places[s])) continue;
    const name = c.name ?? `${net.places[stations[0]!]!.name} to ${net.places[stations[stations.length - 1]!]!.name}`;
    net.corridors[id] = { name, region: c.region, ...(c.file ? { file: c.file } : {}), ref: 'main', paths: { main: { stations } }, tier: 0, ...(c.twin ? { twin: c.twin } : {}), ...(c.mode ? { mode: c.mode } : {}), ...(idx.key ? { body: idx.key } : {}) };
    added.add(id);
  }
  for (const [id, o] of Object.entries(idx.operators)) net.operators[id] ??= o;
  for (const [id, u] of Object.entries(idx.units)) net.units[id] ??= u;
  const have = new Set(net.patterns.map(p => p.id)), wait = WAITING.get(net) ?? [];
  for (const p of lines.patterns) {
    if (have.has(p.id) || !(added.has(p.corridor) || p.then)) continue;
    // (a through train waits for the lines it runs on, beyond its own or its own too, in a country folded in later)
    const own = added.has(p.corridor) ? st(p.corridor) : null;
    if (!foldPattern(net, idx, p, own)) wait.push({ idx, p, stations: own });
    have.add(p.id);
  }
  // and those waiting, once their lines are in, and the night services made by rule
  WAITING.set(net, wait.filter(w => !foldPattern(net, w.idx, w.p, w.stations)));
  foldNights(net, idx);
  return net;
}

/** Whether a train's calls double back: one comes back within 5 km of an earlier call after the train has been more than
 *  60 km from it in between (Lyria's "Culoz to Nice-Ville", whose map relation lists the stops of several routes as one:
 *  Lyon Part-Dieu to Genève, then back past Lyon to Marseille and Nice). Nobody rides such a train, so it isn't run; a
 *  loop line never goes that far from where it comes back to. */
export const BACK = { near: 5, far: 60 };
export function doublesBack(at: LatLon[]): boolean {
  const km = (a: LatLon, b: LatLon): number => Math.hypot((b.lat - a.lat) * 111.32, (b.lon - a.lon) * 111.32 * Math.cos(a.lat * Math.PI / 180));
  for (let i = 0; i < at.length - 2; i++) {
    let far = 0;
    for (let j = i + 1; j < at.length; j++) { const d = km(at[i]!, at[j]!); if (far > BACK.far && d < BACK.near) return true; far = Math.max(far, d); }
  }
  return false;
}

/** A line's track that runs out and back on itself where no train turns (SPIKE): the shortest way through a relation's
 *  ways from the node nearest one station to the node nearest the next goes out to where its ways join and back when the
 *  nearest node is on a track that only joins the line further on (Nantes on Savenay to Le Mans: 1.1 km past the
 *  station and back, a through station). How sharp a turn is one (the cosine between its two ways), and how near beside
 *  itself the track runs back (m). */
export const SPIKE = { turn: -0.87, beside: 25 };
/** The points of a track (`pts`, [lat, lon]) kept once each spike no call is in is cut out at its base, in order;
 *  `stops` the indices of its calls, all kept. A spike with a call in it stays: at its tip, a train's real reversal
 *  (Valencia's Font de Sant Lluís); elsewhere, as the map has it. Pure. */
export function despike(pts: [number, number][], stops: number[]): number[] {
  let keep = pts.map((_, i) => i);
  if (pts.length < 3) return keep;
  const stop = new Set(stops), held = new Set<number>(), k = Math.cos(pts[0]![0] * Math.PI / 180) * 111320;
  let P: [number, number][] = [], cum: number[] = [];
  const measure = (): void => { P = keep.map(i => [pts[i]![1] * k, pts[i]![0] * 111320]); cum = [0]; for (let i = 1; i < P.length; i++) cum.push(cum[i - 1]! + Math.hypot(P[i]![0] - P[i - 1]![0], P[i]![1] - P[i - 1]![1])); };
  // (the point d metres along, from a segment index that only ever moves one way)
  const along = (d: number, i: number, dir: 1 | -1): { q: [number, number]; i: number } => {
    if (dir > 0) while (i < cum.length - 1 && cum[i]! < d) i++; else while (i > 1 && cum[i - 1]! > d) i--;
    const f = (d - cum[i - 1]!) / ((cum[i]! - cum[i - 1]!) || 1);
    return { q: [P[i - 1]![0] + (P[i]![0] - P[i - 1]![0]) * f, P[i - 1]![1] + (P[i]![1] - P[i - 1]![1]) * f], i };
  };
  measure();
  for (let t = 1; t < keep.length - 1; t++) {
    const [a, b, c] = [P[t - 1]!, P[t]!, P[t + 1]!], ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - b[0], vy = c[1] - b[1], L = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    if (!L || (ux * vx + uy * vy) / L > SPIKE.turn || held.has(keep[t]!)) continue;
    // (how far back from its tip the track runs beside itself)
    const tip = cum[t]!, end = cum[cum.length - 1]!; let s = 0, ib0 = t, ia0 = t;
    for (let d = 5; tip - d >= 0 && tip + d <= end; d += 5) {
      const p = along(tip - d, ia0, -1), q = along(tip + d, ib0 + 1, 1); ia0 = p.i; ib0 = q.i - 1;
      if (Math.hypot(p.q[0] - q.q[0], p.q[1] - q.q[1]) > SPIKE.beside) break; s = d;
    }
    let ia = t - 1, ib = t + 1; while (ia > 0 && cum[ia]! > tip - s) ia--; while (ib < cum.length - 1 && cum[ib]! < tip + s) ib++;
    if (keep.slice(ia + 1, ib).some(i => stop.has(i))) { held.add(keep[t]!); continue; }
    keep = [...keep.slice(0, ia + 1), ...keep.slice(ib)]; measure(); t = Math.max(0, ia - 1);
  }
  return keep;
}

/** Through trains waiting for a line beyond their own (a skeleton pattern's `then` onto a country not yet folded in). */
const WAITING = new WeakMap<NetworkDef, { idx: SkeletonIndexDef; p: SkeletonPatternDef; stations: string[] | null }[]>();

/** A train's lines' stations joined, the first's (given, else the network's) up to each junction and the next one's
 *  beyond it, with where each junction is in them; null while a line isn't in or doesn't serve its junction. */
function joinedStations(net: NetworkDef, corridor: string, then: { corridor: string; from: string }[], first: string[] | null = null): { sts: string[]; joins: number[] } | null {
  const own = net.corridors[corridor];
  let sts = first ?? own?.paths[own.ref ?? 'main']?.stations;
  if (!sts) return null;
  const joins: number[] = [];
  for (const t of then) {
    const c = net.corridors[t.corridor], next = c?.paths[c.ref ?? 'main']?.stations;
    const k = sts.lastIndexOf(t.from), j = next ? next.indexOf(t.from) : -1;
    if (!next || k < 0 || j < 0) return null;
    sts = [...sts.slice(0, k + 1), ...next.slice(j + 1)]; joins.push(k);
  }
  return { sts, joins };
}

/** The night services made by rule (src/sim/nights.ts) not yet in, folded in once their lines and the trains that
 *  time them are; each one's operator registered under its name. */
function foldNights(net: NetworkDef, idx: SkeletonIndexDef): void {
  for (const s of NIGHTS.services) {
    net.operators[s.name] ??= s.operator;
    if (net.patterns.some(p => p.id === s.id)) continue;
    const then = s.lines.slice(1).map(l => ({ corridor: l.corridor, from: l.from ?? '' })), joined = joinedStations(net, s.lines[0]!.corridor, then);
    const p = joined && nightPattern(net, s, joined.sts);
    if (p) foldPattern(net, idx, p, null);
  }
}

/** A skeleton pattern folded into the network as a service pattern (its corridor's stations given, else the network's),
 *  or false while a line it runs on isn't in yet. One running on (`then`) joins each next line's stations beyond the
 *  junction to those before it, its calls indexed into them, and runs over the lines one after another
 *  (PatternDef.then: src/sim/network.ts, joinCorridors). */
function foldPattern(net: NetworkDef, idx: SkeletonIndexDef, p: SkeletonPatternDef, first: string[] | null): boolean {
  const joined = joinedStations(net, p.corridor, p.then ?? [], first);
  if (!joined) return false;
  const { sts, joins } = joined;
  const then: NonNullable<PatternDef['then']> = (p.then ?? []).map(t => ({ corridor: t.corridor, path: net.corridors[t.corridor]!.ref ?? 'main', from: t.from, call: 0 }));
  // each join's first call on the next line: the junction's own where it stops there, else the first beyond it
  joins.forEach((k, n) => { then[n]!.call = Math.max(0, p.calls.findIndex(([i]) => i >= k)); });
  // (a pattern with no language of its own speaks its first station's country's, as the generator writes it,
  // tools/build-network.mjs: not its operator's, whose country is where most of its trains start, so a Nightjet out
  // of München spoke Italian)
  const home = net.places[sts[p.calls[0]![0]]!], cc = home ? idx.regions[home.region]?.country : undefined;
  // (a night train's operator is its brand where the map gives one, tools/build-network.mjs: the Nightjet as ÖBB Nightjet)
  const operator = p.operator;
  const lang = p.lang ?? (cc ? idx.countries[cc]?.lang : undefined) ?? net.operators[operator]?.lang ?? 'en-GB', T = idx.announce[lang] ?? idx.announce['en-GB'];
  const calls: PatternDef['calls'] = p.calls.map(([i, arr, dep, only]) => ({ place: sts[i]!, ...(arr >= 0 ? { arr } : {}), ...(dep >= 0 ? { dep } : {}), ...(only ? { only: only === 1 ? 'pick-up' as const : 'set-down' as const } : {}) }));
  if (calls.some(c => !net.places[c.place])) return false;
  // (a train whose calls double back, from a relation listing two routes' stops as one, isn't run: tools/build-network.mjs)
  if (doublesBack(calls.map(c => net.places[c.place]!))) return true;
  const names = calls.slice(1).map(c => net.places[c.place]!.name), last = calls[calls.length - 1]!.place;
  const announcements: AnnouncementDef[] = T ? [
    { when: { board: true }, lang, text: fill(T.board, { op: operator, to: p.headsign, calls: listOf(names, T.and) }) },
    ...calls.slice(1).map(c => ({ when: { approach: c.place }, lang, text: fill(c.place === last ? T.last : T.next, { next: net.places[c.place]!.name, op: operator }) })),
  ] : [];
  net.patterns.push({ id: p.id, corridor: p.corridor, path: 'main', ...(then.length ? { then } : {}), service: { operator, headsign: p.headsign, unit: p.unit, cars: p.cars, ...(p.kind ? { kind: p.kind } : {}), lang, ...(p.note ? { note: p.note } : {}) },
    calls, ...(p.minutes ? { minutes: p.minutes } : {}), ...(p.every ? { every: p.every } : {}), hours: p.hours, announcements, ...(p.condense ? { condense: true } : {}), ...(p.minRide ? { minRide: p.minRide } : {}),
    timesNote: `Made up but realistic, by rule (tools/build-network.mjs): run times from the line speeds and the unit, the trains an hour from the route relation or the line\'s type${p.condense ? '; its long runs condensed as the sim plays them (src/sim/condense.ts), so the times are the game\'s, shorter than the real ones' : ''}. Not a published timetable.` });
  const made = net.patterns[net.patterns.length - 1]!;
  // a sleeper's times by rule: leaving in the evening, arriving after the day's come at its destination
  // (src/sim/sleepers.ts), the destination's dawn in its first call's clock
  timeSleeper(net, made, cc);
  applyCallRules(net, made);
  return true;
}

/** The countries whose skeleton lines a journey from one country to another loads: those on the shortest ways between
 *  them through the countries the skeleton's trains join (SkeletonIndexDef.countries' links: Britain to Germany by
 *  France or Belgium), just the one for a journey within it, none for countries the skeleton doesn't cover. */
export function countriesBetween(idx: SkeletonIndexDef, a: string, b: string): string[] {
  const C = idx.countries;
  if (!C[a] || !C[b] || a === b) return [...new Set([a, b])].filter(c => C[c]);
  // breadth first from each end; a country on a shortest way is as far from both as they are apart
  const bfs = (s: string) => { const d = new Map([[s, 0]]), q = [s]; while (q.length) { const x = q.shift()!; for (const y of C[x]?.links ?? []) if (!d.has(y) && C[y]) { d.set(y, d.get(x)! + 1); q.push(y); } } return d; };
  const da = bfs(a), db = bfs(b), L = da.get(b);
  if (L === undefined) return [a, b].sort();
  return Object.keys(C).filter(c => da.get(c) !== undefined && db.get(c) !== undefined && da.get(c)! + db.get(c)! === L).sort();
}


/** A line's body the other way round (a line OSM maps one way only): its track reversed, and everything measured along
 *  it from the other end. */
export function reverseBody(b: SkeletonCorridorDef): SkeletonCorridorDef {
  // (the simplified track can be a metre or two shorter than the chainage its stations were measured along)
  const pts = decodeLine(b.line); let L = 0; for (let i = 1; i < pts.length; i++) L += metres(pts[i - 1]!, pts[i]!);
  L = Math.max(L, b.stations[b.stations.length - 1]?.[1] ?? 0);
  const runs = <T>(rs: [number, T][]): [number, T][] => rs.map((r, i): [number, T] => [Math.round(L - (rs[i + 1]?.[0] ?? L)), r[1]]).reverse().map((r, i): [number, T] => (i ? r : [0, r[1]]));
  return {
    line: encodeLine(pts.reverse()), speeds: runs(b.speeds), ...(b.electrified ? { electrified: runs(b.electrified) } : {}),
    stations: b.stations.map(([p, at]): [string, number] => [p, Math.max(0, Math.round(L - at))]).reverse(),
    ...(b.gauge ? { gauge: b.gauge } : {}), ...(b.features ? { features: b.features.map(([k, n, f, t]): [typeof k, string, number, number] => [k, n, Math.round(L - t), Math.round(L - f)]).reverse() } : {}),
    ...(b.street ? { street: runs(b.street) } : {}),
    ...(b.borders ? { borders: b.borders.map(([at, from, to]): [number, string, string] => [Math.max(0, Math.round(L - at)), to, from]).reverse() } : {}),
  };
}

/** A skeleton line's body, from its region's file, as the corridor routeFor rides: its one path ('main'), the track
 *  every ~20 m. */
export function corridorOf(net: NetworkDef, id: string, file: SkeletonRegionDef): CorridorDef | undefined {
  const c = net.corridors[id], raw = file.corridors[id]; if (!c || !raw) return undefined;
  const orig = 'reverse' in raw ? file.corridors[raw.reverse] : raw; if (!orig || 'reverse' in orig) return undefined;
  const body = 'reverse' in raw ? reverseBody(orig) : orig;
  // (its stops as the network has them, in order: a stop renamed apart from a far place of its name keeps its own id)
  const sts = c.paths?.[c.ref ?? 'main']?.stations;
  const features: FeatureDef[] = (body.features ?? []).map(([kind, name, from, to], i) => ({ id: `${kind}-${i}`, kind, name, from, to }));
  return {
    id, name: c.name, region: c.region, ref: 'main', tier: 0, ...(body.gauge ? { gauge: body.gauge } : {}), ...(c.mode ? { mode: c.mode } : {}),
    paths: { main: { track: densify(decodeLine(body.line), c.mode ? 8 : 20), speeds: body.speeds, ...(body.electrified ? { electrified: body.electrified } : {}), ...(body.street ? { street: body.street } : {}), ...(body.borders ? { borders: body.borders.map(([at, , to]) => ({ at, to })) } : {}), stations: body.stations.map(([place0, at], k) => ({ place: sts && sts.length === body.stations.length ? sts[k]! : aliasOf(net, place0), at })) } },
    features, ...(body.note ? { note: body.note } : {}),
  };
}

/** A skeleton corridor cut to the stretch a journey rides, from `before` m short of one place to `after` m past
 *  another, everything on it measured again along the track as the route's frame draws it (flat about its origin, so
 *  a long line's chainage and the frame's agree where the train stops). Only its one path. */
export function clipSkeleton(c: CorridorDef, from: string, to: string, origin: LatLon, before = 1500, after = 800): CorridorDef {
  const P = c.paths[c.ref]; if (!P) return c;
  const a = P.stations.find(x => x.place === from)?.at, b = P.stations.find(x => x.place === to)?.at; if (a === undefined || b === undefined) return c;
  const s0 = Math.max(0, a - before), s1 = b + after, tr = P.track;
  // the corridor's chainage (along the ground) and the frame's (flat), point by point
  const g: number[] = [0]; for (let i = 1; i < tr.length; i++) g.push(g[i - 1]! + metres(tr[i - 1]!, tr[i]!));
  const i0 = Math.max(0, g.findIndex(v => v >= s0) - 1), i1e = g.findIndex(v => v >= s1), i1 = i1e < 0 ? tr.length - 1 : i1e;
  const track = tr.slice(i0, i1 + 1), gg = g.slice(i0, i1 + 1), f: number[] = [0];
  for (let i = 1; i < track.length; i++) { const p = toXZ(track[i - 1]![0], track[i - 1]![1], origin), q = toXZ(track[i]![0], track[i]![1], origin); f.push(f[i - 1]! + Math.hypot(q.x - p.x, q.z - p.z)); }
  const lo = gg[0]!, hi = gg[gg.length - 1]!;
  /** A corridor chainage as the frame's along the cut track. */
  const map = (s: number): number => {
    if (s <= lo) return 0; if (s >= hi) return f[f.length - 1]!;
    let l = 0, h = gg.length - 1; while (h - l > 1) { const m = (l + h) >> 1; if (gg[m]! <= s) l = m; else h = m; }
    const t = (s - gg[l]!) / ((gg[h]! - gg[l]!) || 1); return f[l]! + (f[h]! - f[l]!) * t;
  };
  const runs = <T>(rs: [number, T][]): [number, T][] => { const out: [number, T][] = []; for (const [s, v] of rs) { const m = map(s); if (out.length && m <= out[out.length - 1]![0]) out[out.length - 1] = [out[out.length - 1]![0], v]; else out.push([m, v]); } if (out[0]) out[0] = [0, out[0][1]]; return out; };
  return {
    ...c,
    paths: { [c.ref]: { ...P, track, speeds: runs(P.speeds), ...(P.electrified ? { electrified: runs(P.electrified) } : {}), ...(P.street ? { street: runs(P.street) } : {}),
      ...(P.borders ? { borders: P.borders.filter(x => x.at > lo && x.at < hi).map(x => ({ ...x, at: map(x.at) })) } : {}),
      // (the journey's own ends always, held to the track's ends where OSM's track stops short of the station: Mallaig)
      stations: P.stations.filter(x => (x.at >= lo && x.at <= hi) || x.place === from || x.place === to).map(x => ({ ...x, at: map(x.at) })) } },
    features: c.features.filter(x => x.to > lo && x.from < hi).map(x => ({ ...x, from: map(x.from), to: map(x.to) })),
  };
}

/** A built corridor from another region, measured in the route's frame (docs/DESIGN.md, The frame): every chainage
 *  along each path's track mapped from its own frame's (`own`, its region's origin) to the route's (`origin`), so a
 *  journey from Manchester rides the Eurostar, built in the Channel's frame, with its calls, speeds and features where its
 *  track is in Manchester's. Its tiles are in its own frame and can't be laid in the route's, so it is drawn by rule like a
 *  skeleton line (tier 0), its neighbouring lines and signals left out; what its world's region builds isn't seen until
 *  the view moves between frames at a seam. */
export function reframe(c: CorridorDef, own: LatLon, origin: LatLon): CorridorDef {
  const along = (tr: [number, number][], o: LatLon): number[] => { const g = [0]; for (let i = 1; i < tr.length; i++) { const p = toXZ(tr[i - 1]![0], tr[i - 1]![1], o), q = toXZ(tr[i]![0], tr[i]![1], o); g.push(g[i - 1]! + Math.hypot(q.x - p.x, q.z - p.z)); } return g; };
  const mapper = (tr: [number, number][]) => {
    const g = along(tr, own), f = along(tr, origin), hi = g[g.length - 1] ?? 0;
    return (s: number): number => {
      if (g.length < 2) return s; if (s <= 0) return s; if (s >= hi) return (f[f.length - 1] ?? 0) + (s - hi);
      let l = 0, h = g.length - 1; while (h - l > 1) { const m = (l + h) >> 1; if (g[m]! <= s) l = m; else h = m; }
      return f[l]! + (f[h]! - f[l]!) * ((s - g[l]!) / ((g[h]! - g[l]!) || 1));
    };
  };
  const runs = <T>(rs: [number, T][] | undefined, m: (s: number) => number): [number, T][] | undefined => rs?.map(([s, v]): [number, T] => [m(s), v]);
  const paths: Record<string, CorridorPathDef> = {};
  let ref = (s: number) => s;
  for (const [k, P] of Object.entries(c.paths)) {
    const m = mapper(P.track); if (k === c.ref) ref = m;
    paths[k] = { ...P, speeds: runs(P.speeds, m)!, ...(P.electrified ? { electrified: runs(P.electrified, m)! } : {}), ...(P.street ? { street: runs(P.street, m)! } : {}),
      ...(P.profile ? { profile: runs(P.profile, m)! } : {}), stations: P.stations.map(x => ({ ...x, at: m(x.at) })),
      ...(P.featureAt ? { featureAt: Object.fromEntries(Object.entries(P.featureAt).map(([id, [a, b]]) => [id, [m(a), m(b)] as [number, number]])) } : {}),
      ...(P.borders ? { borders: P.borders.map(b => ({ ...b, at: m(b.at) })) } : {}) };
  }
  const { lines: _l, signals: _s, ...rest } = c;
  return { ...rest, tier: 0, reframed: true, paths, features: c.features.map(x => ({ ...x, from: ref(x.from), to: ref(x.to) })), ...(c.secrets ? { secrets: c.secrets.map(x => (x.at === undefined ? x : { ...x, at: ref(x.at) })) } : {}) };
}

/** A skeleton station's file: its name, position, language and settlement, nothing more until it's built. */
export function placeOf(net: NetworkDef, id: string): PlaceFileDef | undefined {
  const p = net.places[id];
  return p ? { id, name: p.name, lat: p.lat, lon: p.lon, lang: p.lang, ...(p.settlement ? { settlement: p.settlement } : {}), ...(p.ele !== undefined ? { ele: p.ele } : {}) } : undefined;
}

const IX = new WeakMap<SkeletonIndexDef, Map<string, number>>();
/** A skeleton station's place in the index. */
export const indexOf = (idx: SkeletonIndexDef, id: string): number | undefined => {
  let m = IX.get(idx); if (!m) { m = new Map(idsOf(idx).map((x, k) => [x, k])); IX.set(idx, m); }
  return m.get(id);
};

/** The where file a station's id is listed in (skeleton/where/<c>.json): its first character. */
export const whereKey = (id: string): string => (/^[a-z0-9]/.test(id) ? id[0]! : '_');
/** The national skeleton's index split for the page (tools/line/skeleton-split.mjs): the index without its stations
 *  (`brief`, their number in stationCount), each country's stations with those over the border its lines and places
 *  name (`stations`), and each station's country by id (`where`). `ids` are the stations' ids with the whole index
 *  folded into the built network (addSkeleton, then idsOf), written where they aren't the name's own, so a station's id
 *  is the same whichever countries the page folds first; `country` finds a station's country where its region isn't
 *  the index's. */
export function shardStations(idx: SkeletonIndexDef, ids: string[], lines: Record<string, SkeletonLinesDef>, places: Record<string, SkeletonPlacesDef>, country?: (k: number) => string): { brief: SkeletonIndexDef; stations: Record<string, SkeletonStationsDef>; where: Record<string, SkeletonWhereDef> } {
  // (a station's country: its region's in the index, else as the caller finds it, a built region's: Manchester's)
  const all = idx.stations ?? [], ccOf = (k: number) => idx.regions[idx.regionIds?.[all[k]![2]] ?? '']?.country || country?.(k) || '';
  const sets = new Map<string, Set<number>>(), at = (cc: string) => { let x = sets.get(cc); if (!x) { x = new Set(); sets.set(cc, x); } return x; };
  const where: Record<string, SkeletonWhereDef> = {};
  all.forEach((st, k) => { const cc = ccOf(k); if (!cc) return; at(cc).add(k); const id = ids[k]!; (where[whereKey(id)] ??= {})[id] = cc; });
  for (const [cc, l] of Object.entries(lines)) for (const c of Object.values(l.corridors)) for (const x of c.stations ?? []) if (typeof x === 'number' && all[x]) at(cc).add(x);
  for (const [cc, p] of Object.entries(places)) for (const row of p.places) if (all[row[0]]) at(cc).add(row[0]);
  const stations: Record<string, SkeletonStationsDef> = {};
  // (each station's part and whether it's only passed go with its country's stations, not in the brief)
  const partOf = new Map<string, number>(); (idx.parts ?? []).forEach((xs, p) => { for (const x of xs) partOf.set(x, p); });
  const passed = new Set(idx.passed ?? []);
  for (const [cc, set] of [...sets].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const k = [...set].sort((a, b) => a - b), part = k.map(i => partOf.get(ids[i]!) ?? -1), by = k.flatMap((i, n) => (passed.has(ids[i]!) ? [n] : []));
    stations[cc] = { country: cc, k, stations: k.map(i => { const st = all[i]!, own = ids[i]!; return [own === slugId(st[1]) ? '' : own, ...st.slice(1)] as SkeletonStation; }),
      ...(part.some(x => x >= 0) ? { part } : {}), ...(by.length ? { passed: by } : {}) };
  }
  const { stations: _s, parts: _p, passed: _ps, ...rest } = idx;
  // (and its operators with each country's lines: tools/line/skeleton-split.mjs)
  return { brief: { ...rest, operators: {}, stationCount: all.length }, stations, where };
}
/** The page's index from its brief: every station a gap till its country comes (fillStations). */
export const briefIndex = (brief: SkeletonIndexDef): SkeletonIndexDef => ({ ...brief, stations: new Array<SkeletonStation>(brief.stationCount ?? 0) });
/** A country's stations put in their places in the index (in place), the ids and the lookup by id kept up; the caller
 *  folds them into the network again (addSkeleton) and then the country's places and lines. */
export function fillStations(idx: SkeletonIndexDef, file: SkeletonStationsDef): void {
  const all = idx.stations; if (!all) return;
  const ids = IDS.get(idx), ix = IX.get(idx);
  const passed = new Set(file.passed ?? []);
  file.k.forEach((k, n) => {
    if (all[k]) return;
    const st = file.stations[n]!; all[k] = st;
    const id = st[0] || slugId(st[1]); if (ids) ids[k] = id; if (ix) ix.set(id, k);
    // (its part of the network and whether it's only passed, from its country's file: shardStations)
    const p = file.part?.[n] ?? -1; if (p >= 0) ((idx.parts ??= [])[p] ??= []).push(id);
    if (passed.has(n)) (idx.passed ??= []).push(id);
  });
}

/** A skeleton station's place with its mapped platforms and buildings from its region's platforms file (the station's
 *  own position the first point's anchor), each marked from OpenStreetMap; the place unchanged where it has none. */
export function stationParts(idx: SkeletonIndexDef, file: SkeletonPlatformsDef, id: string, place: PlaceFileDef): PlaceFileDef {
  const k = indexOf(idx, id), e = k === undefined ? undefined : file.stations[String(k)];
  if (!e) return place;
  const { lat, lon } = place, out: PlaceFileDef = { ...place };
  if (e.p?.length) out.platforms = e.p.map(([pid, pts, f, osm, x]) => {
    const { track, width, height } = x ?? {};
    const line = decodeLine6(pts, lat, lon), pf: PlatformDef = { id: pid, ...(f & 32 ? { edge: line } : { outline: line }) };
    if (f & 1) pf.shelter = true; if (f & 2) pf.bench = true; if (f & 4) pf.lit = true; if (f & 8) pf.covered = true; if (f & 16) pf.tactile = true;
    if (track) pf.track = track;
    pf.osm = osm;
    const notes = [f & 32 ? `Mapped as a line (OpenStreetMap)${width ? `, ${width} m wide` : ''}: its outline by rule beside the track (src/sim/tier0.ts).` : '', f & 64 ? 'Numbered by rule: OpenStreetMap gives it none.' : ''].filter(Boolean);
    if (notes.length) pf.note = notes.join(' ');
    if (width) pf.width = width;
    if (height) pf.height = height;
    return pf;
  });
  if (e.s?.length) out.structures = e.s.map(([kind, pts, osm, o]) => ({ kind, outline: decodeLine6(pts, lat, lon), ...(o ?? {}), osm }));
  return out;
}

