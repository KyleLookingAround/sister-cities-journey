// The network as journeys (docs/DESIGN.md, The network): the timetable generated from the service patterns, the
// planner that finds the ways from one place to another through it, and the route a chosen way becomes (what the
// journey, the crowd, the traffic and the view read). Pure: the network's index and the files a journey needs go in,
// plain data comes out, the same for the same day.
//   timetable(net, ...)   every departure in a span of the day, from each pattern's minutes past the hour
//   plan(net, from, to)   the ways (fastest, fewest changes): Dijkstra on arrival time over the departures, a change
//                         costing the station's connection time and a penalty
//   needs(net, ways)      which places, corridors, tracks and links a journey loads
//   routeFor(net, parts)  the route: a rail leg per corridor ridden (offering every train over it in the window), the
//                         walk at each change, the rail replacement and the parked ways
import { Track } from './route.ts';
import type {
  AnnouncementDef, CallDef, CorridorDef, CorridorPathDef, FeatureDef, FrameDef, LatLon, LegDef, NetworkDef, PatternDef, PlaceDef, PlaceFileDef, PlatformDef, RailLegDef, RouteDef,
  SecretDef, ServiceDef, ServiceRunDef, TrackNetDef, WalkLegDef, WayDef,
  TransitMode,
} from './types.ts';
import { clipSkeleton, reframe } from './skeleton.ts';
import { bordersByRule, countryOfLang } from './borders.ts';
import { clockKey, shiftTo } from './zones.ts';
import { boardsAt, onlyOf } from './calls.ts';
import { platformRef, seatOnPlatforms, shapeOf } from './seat.ts';

/** "HH:MM" (or "HH:MM:SS") to seconds after midnight. */
const secs = (hm: string): number => { const [h = 0, m = 0, s = 0] = hm.split(':').map(Number); return h * 3600 + m * 60 + s; };
/** Seconds after midnight to "HH:MM", or "HH:MM:SS" when it isn't on the minute. */
const clockOf = (t: number): string => {
  // (past midnight on a journey overnight the hours run on, 25:10 the next day's 01:10: the HUD shows them as the day's)
  const r = Math.round(t), h = Math.floor(r / 3600), m = Math.floor(r / 60) % 60, s = r % 60;
  return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + (s ? ':' + String(s).padStart(2, '0') : '');
};
// (a train that left the day before, as y and its clock then: y2245)
const stamp = (t: number): string => { const r = Math.round(t); if (r < 0) return `y${stamp(r + DAY)}`; return String(Math.floor(r / 3600)).padStart(2, '0') + String(Math.floor(r / 60) % 60).padStart(2, '0'); };
/** FNV-1a: a stable 32-bit hash of a string. */
const hash = (s: string): number => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

/** The timetable's seed for a day: everyone travelling that day sees the same timetable. */
export const daySeed = (date: string): number => hash('timetable:' + date) || 1;

/** One departure: a pattern's train leaving its first call at `dep`, its calls with their clock times (s). */
export interface Departure {
  id: string;
  pattern: PatternDef;
  dep: number;
  calls: { place: string; platform: string | null; arr: number; dep: number }[];
}

/** When a pattern leaves its first call through the day (s after midnight, in order): at its minutes past each hour in
 *  its hours, or with only `every` that often from a minute drawn from the seed. */
function timesOf(p: PatternDef, seed: number, shift = 0, days = 2, before = 0): number[] {
  const times: number[] = [], [h0, h1] = p.hours;
  if (p.minutes?.length) { for (let h = h0; h <= h1; h++) for (const m of p.minutes) times.push(h * 3600 + m * 60 - shift); }
  else if (p.every) { const every = p.every * 60, off = (hash(`${seed}:${p.id}`) % p.every) * 60; for (let t = h0 * 3600 + off; t < (h1 + 1) * 3600; t += every) times.push(t - shift); }
  // and the next day's the same, for a journey that runs on overnight (Penzance to Thurso: the night at a change), and
  // the days after for one longer still (Los Angeles to Toronto)
  // (and the day before's, where asked: a journey from 00:19 boards the sleeper that left München at 22:45)
  const n = times.length; for (let d = 1; d < days; d++) for (let i = 0; i < n; i++) times.push(times[i]! + d * DAY);
  for (let d = 1; d <= before; d++) for (let i = 0; i < n; i++) times.push(times[i]! - d * DAY);
  return times.sort((x, y) => x - y);
}
const DAY = 86400;

/** The clocks a journey's times are in (src/sim/zones.ts): its base clock (the start's) and its date. A pattern's
 *  hours and minutes are local where it starts, so on another clock they're moved into the base: the
 *  10:42 from Paris is 09:42 on a journey from London, whose clock stays in London's time throughout. */
export interface Zone { base: string; date: string }
/** The country a place is in, from its language. */
export const countryOfPlace = (net: NetworkDef, id: string): string => countryOfLang(net.places[id]?.lang ?? 'en-GB');
/** The clock a place keeps (src/sim/zones.ts): its region's zone in a country on several, else its country's. */
export const clockOfPlace = (net: NetworkDef, id: string): string => clockKey(countryOfPlace(net, id), net.places[id]?.region);
/** The base a journey from a place keeps: its clock, on its region's date unless given. */
export const zoneFrom = (net: NetworkDef, from: string, date?: string): Zone => ({ base: clockOfPlace(net, from), date: date ?? net.regions[net.places[from]?.region ?? '']?.date ?? '2026-11-28' });
/** What a pattern's local times lose to be in the base's clock (s). */
const shiftOf = (net: NetworkDef, p: PatternDef, z?: Zone): number => (z ? shiftTo(z.base, clockOfPlace(net, p.calls[0]?.place ?? ''), z.date) : 0);
const departureOf = (p: PatternDef, t0: number): Departure => ({ id: `${p.run ?? p.id}-${stamp(t0)}`, pattern: p, dep: t0, calls: p.calls.map(c => ({
  place: c.place, platform: c.platform ?? null, arr: t0 + (c.arr ?? c.dep ?? 0) * 60, dep: c.dep !== undefined ? t0 + c.dep * 60 : NaN,
})) });

/** Every departure whose first call leaves in [from, to) (s after midnight), in order of leaving; only those over the
 *  corridors given, if any. A pattern with minutes leaves at them past each hour in its hours; one with only `every`
 *  leaves that often from a minute drawn from the seed (the day's, unless given), so the same seed gives the same
 *  timetable. */
export function timetable(net: NetworkDef, from: number, to: number, seed: number, only?: Set<string>, zone?: Zone): Departure[] {
  const out: Departure[] = [];
  for (const p of net.patterns) {
    if (only && !only.has(p.corridor)) continue;
    for (const t0 of timesOf(p, seed, shiftOf(net, p, zone), Math.max(2, Math.ceil(to / DAY) + 1))) if (t0 >= from && t0 < to) out.push(departureOf(p, t0));
  }
  return out.sort((a, b) => a.dep - b.dep || (a.id < b.id ? -1 : 1));
}

/** When the sleepers from one place to another leave it (patterns with a least ride: a night train's), s after midnight
 *  in the base's clock, earliest first: those that take a passenger the whole way (boarding where they may, off where
 *  they may, no shorter than their least ride). The start screen's Night train, for any journey one serves. */
export function sleepersFrom(net: NetworkDef, from: string, to: string, seed: number, zone?: Zone): number[] {
  const out = new Set<number>();
  for (const p of net.patterns) {
    if (!p.minRide) continue;
    const only = onlyOf(p), i = p.calls.findIndex((c, k) => c.place === from && c.dep !== undefined && !(only && only[k] === 2));
    const j = i < 0 ? -1 : p.calls.findIndex((c, k) => k > i && c.place === to && !(only && only[k] === 1));
    if (j < 0) continue;
    const a = p.calls[i]!.dep!, b = p.calls[j]!;
    if ((b.arr ?? b.dep ?? 0) - a < p.minRide) continue;
    for (const t0 of timesOf(p, seed, shiftOf(net, p, zone), 1)) out.add(((t0 + a * 60) % DAY + DAY) % DAY);
  }
  return [...out].sort((x, y) => x - y);
}

/** What the planner precomputes once for a network (and again if its patterns change, as when the skeleton is added):
 *  each place's patterns and where in them it's called at, each pattern's longest run, and the built corridors'
 *  stations in order (a skeleton train isn't offered between two places a built corridor serves in that order). */
interface Index { reach: Map<string, Set<string>>; reachCity: Map<string, Set<string>>; n: number; near?: Map<string, [string, number][]>; at: Map<string, { p: PatternDef; k: number; i: number }[]>; built: Map<string, { path: string[]; i: number }[]>; builtCity: Map<string, { path: string[]; i: number }[]>; longest: number; times: Map<string, number[][]>;
  /** Each pattern's corridor read once (bit 1 a city line's, bit 2 a skeleton line's), and its pick-up and set-down calls. */
  flags: Uint8Array; only: (Uint8Array | null)[] }
const INDEX = new WeakMap<NetworkDef, Index>();
function indexOf(net: NetworkDef): Index {
  const have = INDEX.get(net); if (have && have.n === net.patterns.length) return have;
  const at = new Map<string, { p: PatternDef; k: number; i: number }[]>(), built = new Map<string, { path: string[]; i: number }[]>(), builtCity = new Map<string, { path: string[]; i: number }[]>();
  let longest = 0;
  net.patterns.forEach((p, k) => {
    p.calls.forEach((c, i) => { if (i < p.calls.length - 1) { const l = at.get(c.place) ?? []; l.push({ p, k, i }); at.set(c.place, l); } });
    const last = p.calls[p.calls.length - 1]; longest = Math.max(longest, (last?.arr ?? 0) * 60);
  });
  for (const c of Object.values(net.corridors)) if (c.tier === undefined) { const m = c.mode ? builtCity : built; for (const P of Object.values(c.paths)) P.stations.forEach((s, i) => { const l = m.get(s) ?? []; l.push({ path: P.stations, i }); m.set(s, l); }); }
  const flags = Uint8Array.from(net.patterns, p => { const c = net.corridors[p.corridor]; return (c?.mode ? 1 : 0) | (c?.tier === 0 ? 2 : 0); });
  const ix: Index = { reach: new Map(), reachCity: new Map(), n: net.patterns.length, at, built, builtCity, longest, times: new Map(), flags, only: net.patterns.map(onlyOf) };
  INDEX.set(net, ix); return ix;
}
/** The stations within a walk of a place that no train joins to it (Euston and St Pancras, Gare du Nord and Gare de
 *  l'Est): [place, minutes on foot] (at 70 m a minute, the station's connection time on top when boarding). */
export const WALK_M = 1000;
function nearOf(net: NetworkDef, ix: Index): Map<string, [string, number][]> {
  if (ix.near) return ix.near;
  const calledBy = new Map<string, Set<number>>();
  // (stations on the railway only: a tram or metro's stops are its own way across a city)
  net.patterns.forEach((p, k) => { if (!net.corridors[p.corridor]?.mode) p.calls.forEach(c => { if (net.places[c.place]?.kind !== 'station') return; const s = calledBy.get(c.place) ?? new Set<number>(); s.add(k); calledBy.set(c.place, s); }); });
  const G = 0.01, grid = new Map<string, string[]>(), near = new Map<string, [string, number][]>();
  for (const id of calledBy.keys()) { const p = net.places[id]; if (!p) continue; const key = `${Math.floor(p.lat / G)},${Math.floor(p.lon / G)}`; const l = grid.get(key) ?? []; l.push(id); grid.set(key, l); }
  for (const id of calledBy.keys()) {
    const p = net.places[id]; if (!p) continue;
    const i0 = Math.floor(p.lat / G), j0 = Math.floor(p.lon / G), mine = calledBy.get(id)!, out: [string, number][] = [];
    for (let i = i0 - 2; i <= i0 + 2; i++) for (let j = j0 - 2; j <= j0 + 2; j++) for (const o of grid.get(`${i},${j}`) ?? []) {
      if (o === id) continue;
      const q = net.places[o]!, d = Math.hypot((q.lat - p.lat) * 111320, (q.lon - p.lon) * 111320 * Math.cos(p.lat * Math.PI / 180));
      if (d > WALK_M || [...calledBy.get(o)!].some(k => mine.has(k))) continue;
      out.push([o, Math.max(3, Math.ceil(d / 70))]);
    }
    if (out.length) near.set(id, out);
  }
  return (ix.near = near);
}
/** Whether the built lines go from a to b (one serving both in that order, or built trains with changes): then a
 *  skeleton train isn't offered between them. Railways count against a skeleton railway, city lines (trams, metros)
 *  against a skeleton city line. */
function builtServes(net: NetworkDef, ix: Index, a: string, b: string, city = false): boolean {
  const built = city ? ix.builtCity : ix.built, reach = city ? ix.reachCity : ix.reach;
  if (!built.has(a) || !built.has(b)) return false;
  let r = reach.get(a);
  if (!r) {
    r = new Set([a]); const todo = [a];
    while (todo.length) { const p = todo.pop()!; for (const { p: pat, i } of ix.at.get(p) ?? []) { const pc = net.corridors[pat.corridor]; if (pc?.tier === 0 || !!pc?.mode !== city) continue; for (const c of pat.calls.slice(i + 1)) if (!r.has(c.place)) { r.add(c.place); todo.push(c.place); } } }
    reach.set(a, r);
  }
  return r.has(b);
}
/** The departures the planner and the route read: those that leave their first call in the span, and those that left
 *  earlier still running in it (a long train boarded part-way). */
const spanOf = (net: NetworkDef, clock: number, span: number): [number, number] => [clock - Math.max(3600, indexOf(net).longest), clock + span];

/** One ride in a way: a corridor from one place to another, on the train the planner found. */
export interface Ride { corridor: string; from: string; to: string; trip: string; dep: number; arr: number }
/** A way from one place to another: its rides, when it leaves and arrives, its changes and what it's best at. */
export interface Way { id: string; from: string; to: string; rides: Ride[]; dep: number; arr: number; changes: number; best: ('fastest' | 'fewest changes' | 'by tram')[] }

// ---- corridors that join part-way: one train over several (The Commute's model, chainage carried through the join) ----

/** A pattern's corridors in order: each with the path it runs, the junction it joins at (none for the first) and the
 *  call position it starts from (a call's index where the train stops at the junction, half before the first call
 *  beyond it where it runs through). */
interface Seg { corridor: string; path: string; at: string | null; from: number }
export const JOIN = '+';
function segsOf(p: PatternDef): Seg[] {
  const out: Seg[] = [{ corridor: p.corridor, path: p.path, at: null, from: 0 }];
  for (const t of p.then ?? []) {
    // (corridors it only runs through between two calls, one after another: each a little after the one before)
    let from = p.calls[t.call]?.place === t.from ? t.call : t.call - 0.5; const prev = out[out.length - 1]!;
    if (from <= prev.from) from = prev.from + 0.05;
    out.push({ corridor: t.corridor, path: t.path, at: t.from, from });
  }
  return out;
}
/** The corridors a train on a pattern runs over from its i-th call to its j-th. */
function segsBetween(p: PatternDef, i: number, j: number): Seg[] {
  if (!p.then?.length) return [{ corridor: p.corridor, path: p.path, at: null, from: 0 }];
  const s = segsOf(p);
  return s.filter((g, k) => Math.max(i, g.from) < Math.min(j, s[k + 1]?.from ?? Infinity));
}
/** What a ride from a pattern's i-th call to its j-th is over: a corridor's id, or several joined by JOIN. */
export const rideKey = (p: PatternDef, i: number, j: number): string => segsBetween(p, i, j).map(g => g.corridor).join(JOIN);
/** The corridors a ride's key names. */
export const corridorsOf = (key: string): string[] => key.split(JOIN);

/** Chainage-shifted copies, kept where `keep` says. */
const shiftAll = <T>(xs: T[] | undefined, get: (x: T) => number, set: (x: T, s: number) => T, keep: (s: number) => boolean, off: number): T[] =>
  (xs ?? []).filter(x => keep(get(x))).map(x => set(x, get(x) + off));
/** A step function ([from, value] in order) cut at `cut`, then another's from `from` on, shifted by `off`. */
function joinSteps<V>(a: [number, V][] | undefined, b: [number, V][] | undefined, cut: number, from: number, off: number): [number, V][] | undefined {
  if (!a && !b) return undefined;
  const out: [number, V][] = (a ?? []).filter(([s]) => s <= cut).map(([s, v]) => [s, v]);
  const bv = b ?? [], at = bv.filter(([s]) => s <= from).pop() ?? bv[0];
  if (at) out.push([Math.round(from + off), at[1]]);
  for (const [s, v] of bv) if (s > from) out.push([Math.round(s + off), v]);
  return out.filter((x, k) => k === 0 || x[1] !== out[k - 1]![1]);
}

/** Where a train on path A runs on to path B at the place both serve: the last point of A kept and the first of B, and
 *  the shift B's chainage takes. They're stitched where the two tracks run together (within 2 m) nearest the junction's
 *  stop; where they never do (one platform in, another out), 100 m either side of where they come nearest, joined
 *  straight. */
function stitch(A: CorridorPathDef, B: CorridorPathDef, place: string, origin: LatLon): { iA: number; iB: number; cut: number; from: number; off: number } {
  const tA = new Track(A.track, origin), tB = new Track(B.track, origin);
  const sJ = A.stations.find(s => s.place === place)?.at ?? tA.length;
  let best: { s: number; q: number; d: number } | null = null, near: { s: number; q: number; d: number } | null = null;
  for (let s = Math.max(0, sJ - 700); s <= Math.min(tA.length, sJ + 700); s += 10) {
    const p = tA.at(s), q = tB.nearest(p.x, p.z); if (q.s <= 0 || q.s >= tB.length) continue;
    const b = tB.at(q.s); if (p.dx * b.dx + p.dz * b.dz < 0.9) continue;
    const d = Math.abs(q.offset);
    if (d < 2 && (!near || Math.abs(s - sJ) < Math.abs(near.s - sJ))) near = { s, q: q.s, d };
    if (!best || d < best.d) best = { s, q: q.s, d };
  }
  const pick = near ?? best ?? { s: tA.length, q: 0, d: Infinity }, gap = near ? 0 : 100;
  let iA = 0; while (iA < tA.ss.length - 1 && tA.ss[iA + 1]! <= pick.s - gap) iA++;
  let iB = tB.ss.length - 1; while (iB > 0 && tB.ss[iB - 1]! >= pick.q + gap) iB--;
  const cut = tA.ss[iA]!, from = tB.ss[iB]!, d = Math.hypot(tA.xs[iA]! - tB.xs[iB]!, tA.zs[iA]! - tB.zs[iB]!);
  return { iA, iB, cut, from, off: cut + d - from };
}

/** Several corridors joined end to end, as one corridor the planner's rail leg runs over: for each combination of paths
 *  asked (one per corridor, joined by |; the first the corridors' reference paths), the tracks stitched at the junctions,
 *  and the features, signals and secrets of each part within its stretch, the later parts' shifted along. */
export function joinCorridors(key: string, joins: { corridor: string; at: string | null }[], combos: string[][], parts: Record<string, CorridorDef>, origin: LatLon): CorridorDef | null {
  const cs = joins.map(j => parts[j.corridor]); if (cs.some(c => !c)) return null;
  const C = cs as CorridorDef[], refCombo = C.map(c => c.ref), all = [refCombo, ...combos.filter(x => x.join('|') !== refCombo.join('|'))];
  // later parts' feature ids that an earlier part already has are prefixed with their corridor's
  const taken = new Set<string>(), idOf: Record<string, string>[] = C.map((c, k) => {
    const m: Record<string, string> = {}; for (const f of c.features) { m[f.id] = k && taken.has(f.id) ? `${c.id}:${f.id}` : f.id; } for (const f of c.features) taken.add(m[f.id]!); return m;
  });
  const out: CorridorDef = { id: key, name: `${C[0]!.name.split(' to ')[0]} to ${C[C.length - 1]!.name.split(' to ').pop()}`, region: C[0]!.region, ref: refCombo.join('|'), paths: {}, features: [],
    note: `The corridors ${C.map(c => c.id).join(', ')} joined where a train runs on from one to the next (src/sim/network.ts, joinCorridors).` };
  for (const combo of all) {
    const P = combo.map((p, k) => C[k]!.paths[p] ?? C[k]!.paths[C[k]!.ref]!);
    const featsOf = (k: number): FeatureDef[] => C[k]!.features.map(f => { const a = P[k]!.featureAt?.[f.id]; return { ...f, id: idOf[k]![f.id]!, ...(a ? { from: a[0], to: a[1] } : {}) }; });
    let path: CorridorPathDef = { ...P[0]!, featureAt: undefined }, feats = featsOf(0), signals = C[0]!.signals ?? [], secrets = C[0]!.secrets ?? [];
    for (let k = 1; k < C.length; k++) {
      const B = P[k]!, st = stitch(path, B, joins[k]!.at ?? '', origin), keepA = (s: number) => s <= st.cut + 0.5, keepB = (s: number) => s >= st.from - 0.5;
      const stations = [...path.stations.filter(s => keepA(s.at))];
      for (const s of B.stations) if (keepB(s.at) && !stations.some(x => x.place === s.place)) stations.push({ ...s, at: Math.round(s.at + st.off) });
      const J = joins[k]!.at; if (J && !stations.some(x => x.place === J)) stations.push({ place: J, at: Math.round(st.cut) });
      stations.sort((a, b) => a.at - b.at);
      // where the two never run together, the straight between them every 20 m
      const pa = path.track[st.iA]!, pb = B.track[st.iB]!, gapN = Math.floor((st.off + st.from - st.cut) / 20), fill: [number, number][] = [];
      for (let q = 1; q < gapN; q++) fill.push([pa[0] + (pb[0] - pa[0]) * q / gapN, pa[1] + (pb[1] - pa[1]) * q / gapN]);
      path = {
        track: [...path.track.slice(0, st.iA + 1), ...fill, ...B.track.slice(st.iB)],
        speeds: joinSteps(path.speeds, B.speeds, st.cut, st.from, st.off)!,
        ...(path.electrified || B.electrified ? { electrified: joinSteps(path.electrified, B.electrified, st.cut, st.from, st.off) } : {}),
        // (the street's lights of each part within its stretch, the later's shifted along)
        ...(path.streetSignals || B.streetSignals ? { streetSignals: [...(path.streetSignals ?? []).filter(keepA), ...shiftAll(B.streetSignals, x => x, (_, s) => Math.round(s), keepB, st.off)] } : {}),
        ...(path.profile && B.profile ? { profile: [...path.profile.filter(([s]) => keepA(s)), ...shiftAll(B.profile, x => x[0], (x, s) => [Math.round(s), x[1]] as [number, number], keepB, st.off)] } : {}),
        stations,
      };
      feats = [...feats.filter(f => keepA(f.from)), ...shiftAll(featsOf(k), f => f.from, (f, s) => ({ ...f, from: Math.round(s), to: Math.round(f.to + st.off) }), keepB, st.off)];
      signals = [...signals.filter(x => keepA(x.s)), ...shiftAll(C[k]!.signals, x => x.s, (x, s) => ({ ...x, s: Math.round(s) }), keepB, st.off)];
      secrets = [...secrets.filter(x => keepA(x.at ?? 0)), ...shiftAll(C[k]!.secrets, x => x.at ?? 0, (x, s) => ({ ...x, at: Math.round(s) }), keepB, st.off)];
    }
    const name = combo.join('|');
    if (name === out.ref) { out.features = feats; out.signals = signals; out.secrets = secrets; }
    else path.featureAt = Object.fromEntries(feats.map(f => [f.id, [f.from, f.to] as [number, number]]));
    out.paths[name] = path;
  }
  out.lines = C.flatMap(c => c.lines ?? []);
  return out;
}
/** Several corridors' tracks as one. */
const joinTracks = (ts: (TrackNetDef | undefined)[]): TrackNetDef | undefined => {
  const have = ts.filter((t): t is TrackNetDef => !!t); if (!have.length) return undefined;
  const seen = new Set<string>(), pieces = have.flatMap(t => t.pieces).filter(p => { const k = `${p.points[0]}|${p.points[p.points.length - 1]}|${p.points.length}`; if (seen.has(k)) return false; seen.add(k); return true; });
  const ns = new Set<string>(), nodes = have.flatMap(t => t.nodes).filter(n => { const k = n.at.join(','); if (ns.has(k)) return false; ns.add(k); return true; });
  return { pieces, nodes };
};

const MCT = 5;            // minutes to change trains where a station gives no time of its own
const MODE_CHANGE = 5;    // minutes to change between a train and a tram or metro, or between two city lines (at most)
const SPAN = 36 * 3600;   // s of departures the planner looks through, after the passenger gets there: on into the next day, so a journey too long for one (Penzance to Thurso) waits overnight at a change
/** The spans it widens to when none of a day and a half finds a way (s): Los Angeles to Chicago is two nights on the
 *  train, and on to New York or Toronto another and a wait; a way found in the first is never looked for further. */
const SPANS = [SPAN, 72 * 3600, 144 * 3600];
/** The penalties a change costs (s): none, the fastest way; a great deal, the fewest changes. */
const PENALTIES: [number, Way['best'][number]][] = [[0, 'fastest'], [1e6, 'fewest changes'], [0, 'by tram']];
/** On the way by tram (the third way, offered where it rides a tram or metro): a minute on a train costs this many. */
const TRAIN_WEIGHT = 3;

interface Label { place: string; arr: number; cost: number; rides: number; prev: Label | null; trip: PatternDef | null; t0: number; i: number; walk?: boolean; night?: number }
/** How much of a wait at a change from a to b (s) falls in the night (23:00 to 06:00), which the planner counts twice: a
 *  night on a platform loses to a night in a berth (Prague to Vienna on the sleeper, not a change at Holešovice at two). */
function nightIn(a: number, b: number): number {
  let n = 0;
  for (let k = Math.floor(a / DAY) - 1; k <= Math.floor(b / DAY); k++) { const lo = k * DAY + 23 * 3600, hi = (k + 1) * DAY + 6 * 3600; n += Math.max(0, Math.min(b, hi) - Math.max(a, lo)); }
  return n;
}

/** A binary heap of labels, cheapest first. */
class Heap {
  private a: Label[] = [];
  get size(): number { return this.a.length; }
  push(x: Label): void {
    const a = this.a; a.push(x); let i = a.length - 1;
    while (i) { const p = (i - 1) >> 1; if (a[p]!.cost <= x.cost) break; a[i] = a[p]!; i = p; }
    a[i] = x;
  }
  pop(): Label {
    const a = this.a, top = a[0]!, last = a.pop()!;
    if (a.length) {
      let i = 0; const n = a.length;
      for (;;) { const l = 2 * i + 1, r = l + 1; let m = i, mc = last.cost; if (l < n && a[l]!.cost < mc) { m = l; mc = a[l]!.cost; } if (r < n && a[r]!.cost < mc) m = r; if (m === i) break; a[i] = a[m]!; i = m; }
      a[i] = last;
    }
    return top;
  }
}

/** What a plan may be asked beyond its ends and clock: `first`, a departure's id (departuresFrom), the train its first
 *  ride must be (a journey on the next train out). */
export interface PlanOptions { first?: string }

/** A train leaving a place, for the next trains out of it: its departure's id (plan's `first`), when it leaves the place
 *  (s after midnight, in the zone's clock), where it says it's going, its last call and the platform where known. */
export interface Onward { run: string; dep: number; headsign: string; to: string; platform: string | null; corridor: string }
/** The next `n` trains leaving a place at or after `clock` (s), soonest first: every pattern calling there and going on,
 *  each of its trains within `span` s (two hours), by rule for every place. A train's later calls are where it can take
 *  the traveller; one calling at the place twice (a loop) counts from its first. */
export function departuresFrom(net: NetworkDef, place: string, clock: number, n: number, seed: number, zone: Zone = zoneFrom(net, place), span = 2 * 3600): Onward[] {
  const ix = indexOf(net), out: Onward[] = [], seen = new Set<string>();
  for (const { p, i } of ix.at.get(place) ?? []) {
    const c = p.calls[i]!; if (c.dep === undefined || !boardsAt(p, i)) continue;
    const off = c.dep * 60, last = p.calls[p.calls.length - 1]!;
    for (const t0 of timesOf(p, seed, shiftOf(net, p, zone))) {
      const dep = t0 + off; if (dep < clock || dep >= clock + span) continue;
      const run = `${p.run ?? p.id}-${stamp(t0)}`; if (seen.has(run)) continue; seen.add(run);
      out.push({ run, dep, headsign: p.service.headsign, to: last.place, platform: c.platform ?? null, corridor: p.corridor });
    }
  }
  return out.sort((a, b) => a.dep - b.dep || (a.run < b.run ? -1 : 1)).slice(0, n);
}

/** The ways from one place to another leaving from `clock` (s after midnight): the fastest and the one with fewest
 *  changes (the same way when one is both), each the train found for it. Dijkstra on time over the patterns: from a
 *  place, each pattern calling there offers its next train (its trains never overtake each other), boarding needs the
 *  station's minimum connection time after the last train in, a change costs a penalty, and each train is ridden from
 *  the earliest place it was boarded only once. Quick for thousands of places and patterns. */
export function plan(net: NetworkDef, from: string, to: string, clock: number, seed: number, zone: Zone = zoneFrom(net, from), opts: PlanOptions = {}): Way[] {
  if (from === to || !net.places[from] || !net.places[to]) return [];
  for (const span of SPANS) { const found = planWithin(net, from, to, clock, seed, zone, opts, span); if (found.length) return found; }
  return [];
}
// (the end of a way to a sight: reached on foot from whichever station it's best to walk from)
const GOAL = '\u0000goal';
/** The ways within a span; to a place, or with `to` a map, to whichever of its places is best counting the walk on from
 *  it (s): each way then ends at the place walked from. */
function planWithin(net: NetworkDef, from: string, to: string | Map<string, number>, clock: number, seed: number, zone: Zone, opts: PlanOptions, span: number): Way[] {
  const ends = typeof to === 'string' ? null : to;
  const ix = indexOf(net), [, end0] = spanOf(net, clock, span), tkey = `${seed}:${zone.base}:${zone.date}`, near = nearOf(net, ix);
  let times = ix.times.get(tkey); if (!times) { times = net.patterns.map(p => timesOf(p, seed, shiftOf(net, p, zone), 2, 1)); ix.times.set(tkey, times); if (ix.times.size > 4) ix.times.delete(ix.times.keys().next().value!); }
  const found: Way[] = [];
  for (const [penalty, best] of PENALTIES) {
    // the third way leans towards the city's trams and metros: a minute on a train costs more than one on a tram
    const city = best === 'by tram';
    const done = new Map<string, number>(), boarded = new Map<number, number>(), open = new Heap();
    open.push({ place: from, arr: clock, cost: clock, rides: 0, prev: null, trip: null, t0: 0, i: 0 }); done.set(from, clock);
    let end: Label | null = null;
    while (open.size) {
      const L = open.pop();
      if ((done.get(L.place) ?? Infinity) < L.cost) continue;
      if (ends ? L.place === GOAL : L.place === to && !L.walk) { end = L; break; }
      // (to a sight: from a station got to by train, or from the start, the walk on to it)
      if (ends && !L.walk) { const w = ends.get(L.place); if (w !== undefined) { const cost = L.cost + w; if (cost < (done.get(GOAL) ?? Infinity)) { done.set(GOAL, cost); open.push({ place: GOAL, arr: L.arr + w, cost, rides: L.rides, prev: L, trip: null, t0: 0, i: 0, walk: true, night: L.night ?? 0 }); } } }
      // off a train, a walk to a station near by that no train joins to this one; and from the start, the walk there when
      // it's quicker than the trains (Euston to St Pancras: a kilometre on foot, not two Tube rides)
      if ((L.trip && !L.walk) || (!L.prev && !opts.first)) for (const [n, mins] of near.get(L.place) ?? []) {
        if (n === to || n === from) continue;
        const arr = L.arr + mins * 60, cost = city ? L.cost + mins * 60 : arr + penalty * L.rides + (L.night ?? 0);
        if (cost < (done.get(n) ?? Infinity)) { done.set(n, cost); open.push({ place: n, arr, cost, rides: L.rides, prev: L, trip: null, t0: 0, i: 0, walk: true, night: L.night ?? 0 }); }
      }
      const mct = (net.places[L.place]?.mct ?? MCT) * 60, cityIn = !!L.trip && !L.walk && !!net.corridors[L.trip.corridor]?.mode;
      for (const { p, k, i } of ix.at.get(L.place) ?? []) {
        // (nobody boards at a call made only to set down: a sleeper's coming into London)
        const c = p.calls[i]!, only = ix.only[k]!, fl = ix.flags[k]!; if (c.dep === undefined || (only && only[i] === 2)) continue;
        // a change to or from a tram or metro is a short walk (to the stop in the street, down to the platform), not the
        // station's time to change trains
        const ready = L.arr + (L.rides ? (cityIn || fl & 1 ? Math.min(mct, MODE_CHANGE * 60) : mct) : 0);
        // the pattern's next train from here: the first leaving its first call at or after ready less its time to here
        // (its times are two days', the same each day: a later day's found in them a whole number of days on)
        const ts = times[k]!, off = c.dep * 60, day = ts.length ? Math.max(0, Math.floor((ready - off - ts[0]!) / DAY)) * DAY : 0; let lo = 0, hi = ts.length;
        while (lo < hi) { const mid = (lo + hi) >> 1; if (ts[mid]! + off + day < ready) lo = mid + 1; else hi = mid; }
        const t0 = ts[lo] === undefined ? undefined : ts[lo]! + day; if (t0 === undefined || t0 > end0 || (p === L.trip && t0 === L.t0)) continue;
        // (from the start, only the train chosen, where one is: the next train out)
        if (opts.first && !L.prev && `${p.run ?? p.id}-${stamp(t0)}` !== opts.first) continue;
        // (a train by its pattern and its time, as one number)
        const key = t0 * (ix.n + 1) + k, was = boarded.get(key) ?? Infinity; if (i >= was) continue;
        boarded.set(key, i);
        const night = (L.night ?? 0) + (L.rides ? nightIn(L.arr, t0 + off) : 0);
        const tier0 = (fl & 2) !== 0, cityLine = (fl & 1) !== 0;
        for (let j = i + 1; j < Math.min(p.calls.length, was + 1); j++) {
          // (nor gets off at one made only to pick up: a sleeper's on its way out)
          const q = p.calls[j]!; if ((only && only[j] === 1) || (tier0 && builtServes(net, ix, L.place, q.place, cityLine))) continue;
          // (a sleeper sells no short hops: off no sooner than its least ride)
          if (p.minRide && (q.arr ?? q.dep ?? 0) - c.dep < p.minRide) continue;
          const arr = t0 + (q.arr ?? q.dep ?? 0) * 60, cost = city ? L.cost + (arr - L.arr) * (cityLine ? 1 : TRAIN_WEIGHT) : arr + penalty * L.rides + night;
          if (cost < (done.get(q.place) ?? Infinity)) { done.set(q.place, cost); open.push({ place: q.place, arr, cost, rides: L.rides + 1, prev: L, trip: p, t0, i, night }); }
        }
      }
    }
    if (!end) continue;
    const last = ends ? end.prev! : end;
    const rides: Ride[] = [];
    for (let L: Label | null = end; L?.prev; L = L.prev) {
      if (L.walk || !L.trip) continue;
      const d = departureOf(L.trip, L.t0), j = L.trip.calls.findIndex((c, k) => k > L!.i && c.place === L!.place);
      rides.unshift({ corridor: rideKey(L.trip, L.i, j), from: d.calls[L.i]!.place, to: L.place, trip: d.id, dep: d.calls[L.i]!.dep, arr: L.arr });
    }
    if (city && !rides.some(r => vehicleOf(net, r.corridor) !== 'train')) continue;
    if (!rides.length) { if (!found.some(w => w.id === 'walk')) found.push({ id: 'walk', from, to: from, rides, dep: clock, arr: clock, changes: 0, best: [best] }); else found.find(w => w.id === 'walk')!.best.push(best); continue; }
    const id = (rides.length === 1 ? 'direct' : 'via-' + rides.slice(1).map(r => r.from).join('-')) + (city && !found.some(w => w.rides.map(r => r.trip).join() === rides.map(r => r.trip).join()) && found.some(w => w.id === (rides.length === 1 ? 'direct' : 'via-' + rides.slice(1).map(r => r.from).join('-'))) ? '-by-tram' : '');
    const same = found.find(w => w.id === id && w.to === last.place);
    if (same) { same.best.push(best); continue; }
    found.push({ id: found.some(w => w.id === id) ? `${id}-to-${last.place}` : id, from, to: last.place, rides, dep: rides[0]!.dep, arr: last.arr, changes: rides.length - 1, best: [best] });
  }
  return found;
}

// ---- to a sight rather than a station (docs/decisions/ADR-2026-12-18-go-to-what-you-saw.md) ----

/** A sight to go to: where it stands, and its entrance where the map has one (the walk ends there). */
export interface Sight { lat: number; lon: number; entrance?: LatLon }
/** The walk from a station to a sight: until the footways are routed on the device, the straight line half as far
 *  again (×1.3), at 4.8 km/h; walks of up to an hour are offered. */
export const SIGHT_WALK = { detour: 1.3, speed: 4.8 / 3.6, most: 3600 };
/** A way to a sight: the way to the station it's best to walk from (its `to`), the walk on from there and when the
 *  passenger is at the door (s after midnight, in the zone's clock). A way of no rides is a walk from the start. */
export interface WayTo extends Way { walk: { metres: number; secs: number }; door: number }
/** What planTo finds: the ways (fastest, fewest changes, by tram, as plan's), or none and why ('too far': no station
 *  within an hour's walk; 'no train': none of those the trains reach in the days the planner looks through), and
 *  always the nearest station to the sight, on foot. */
export interface Reach { ways: WayTo[]; why?: 'too far' | 'no train'; nearest: { place: string; metres: number; secs: number } | null }

const metresTo = (a: LatLon, b: LatLon): number => Math.hypot((b.lat - a.lat) * 111320, (b.lon - a.lon) * 111320 * Math.cos(a.lat * Math.PI / 180));
const walkOf = (straight: number): { metres: number; secs: number } => { const metres = Math.round(straight * SIGHT_WALK.detour); return { metres, secs: Math.round(metres / SIGHT_WALK.speed) }; };
/** Every place a train calls at (to get off at it), on a grid of about a kilometre, cached with the planner's index. */
const CALLED = new WeakMap<object, { grid: Map<string, string[]>; all: string[] }>();
const CG = 0.01;
function calledOf(net: NetworkDef): { grid: Map<string, string[]>; all: string[] } {
  const ix = indexOf(net), have = CALLED.get(ix); if (have) return have;
  const all = new Set<string>(); for (const p of net.patterns) for (const c of p.calls) if (net.places[c.place]) all.add(c.place);
  const grid = new Map<string, string[]>();
  for (const id of all) { const p = net.places[id]!, k = `${Math.floor(p.lat / CG)},${Math.floor(p.lon / CG)}`; const l = grid.get(k) ?? []; l.push(id); grid.set(k, l); }
  const out = { grid, all: [...all] }; CALLED.set(ix, out); return out;
}
/** The stations within an hour's walk of a sight, each with its walk; and the nearest, however far. */
export function stationsNear(net: NetworkDef, sight: Sight): { near: Map<string, { metres: number; secs: number }>; nearest: Reach['nearest'] } {
  const door = sight.entrance ?? sight, { grid, all } = calledOf(net), near = new Map<string, { metres: number; secs: number }>();
  const reach = SIGHT_WALK.most * SIGHT_WALK.speed / SIGHT_WALK.detour, di = Math.ceil(reach / 111320 / CG) + 1, dj = Math.ceil(reach / (111320 * Math.cos(door.lat * Math.PI / 180)) / CG) + 1;
  const i0 = Math.floor(door.lat / CG), j0 = Math.floor(door.lon / CG);
  let nearest: Reach['nearest'] = null;
  for (let i = i0 - di; i <= i0 + di; i++) for (let j = j0 - dj; j <= j0 + dj; j++) for (const id of grid.get(`${i},${j}`) ?? []) {
    const w = walkOf(metresTo(door, net.places[id]!));
    if (w.secs <= SIGHT_WALK.most) near.set(id, w);
    if (!nearest || w.metres < nearest.metres || (w.metres === nearest.metres && id < nearest.place)) nearest = { place: id, ...w };
  }
  if (!nearest || nearest.secs > SIGHT_WALK.most) for (const id of all) { const w = walkOf(metresTo(door, net.places[id]!)); if (!nearest || w.metres < nearest.metres || (w.metres === nearest.metres && id < nearest.place)) nearest = { place: id, ...w }; }
  return { near, nearest };
}
/** The ways from a place to a sight leaving from `clock` (s): every station within an hour's walk scored by its
 *  arrival there plus the walk on (one search, the walk its last step), the best of each kind kept; a walk from the
 *  start where that's within the hour. Pure and seeded like plan. */
export function planTo(net: NetworkDef, from: string, sight: Sight, clock: number, seed: number, zone: Zone = zoneFrom(net, from), opts: PlanOptions = {}): Reach {
  const { near, nearest } = stationsNear(net, sight);
  const fromWalk = net.places[from] ? walkOf(metresTo(sight.entrance ?? sight, net.places[from]!)) : null;
  if (fromWalk && fromWalk.secs <= SIGHT_WALK.most) near.set(from, fromWalk);
  if (!net.places[from] || !near.size) return { ways: [], why: 'too far', nearest };
  const ends = new Map([...near].map(([id, w]) => [id, w.secs]));
  for (const span of SPANS) {
    const found = planWithin(net, from, ends, clock, seed, zone, opts, span);
    if (found.length) return { ways: found.map(w => { const walk = near.get(w.to)!; return { ...w, walk, door: w.arr + walk.secs }; }), nearest };
  }
  return { ways: [], why: 'no train', nearest };
}
/** Where to get off for a sight mid-journey: of the calls still to come (place and arrival, the journey's end last),
 *  the one nearest the sight on foot when it's nearer than the end; else the end, to go on from there. */
export function getOffFor(net: NetworkDef, rest: { place: string; arr: number }[], sight: Sight): { place: string; arr: number } | null {
  const end = rest[rest.length - 1]; if (!end) return null;
  const door = sight.entrance ?? sight, far = (c: { place: string }): number => { const p = net.places[c.place]; return p ? metresTo(door, p) : Infinity; };
  let best = end, d = far(end);
  for (const c of rest.slice(0, -1)) { const e = far(c); if (e < d) { best = c; d = e; } }
  return best;
}

/** The places a journey can start from (those with a train leaving them), in the network's order. */
export function starts(net: NetworkDef): string[] {
  const s = new Set(net.patterns.flatMap(p => p.calls.slice(0, -1).map(c => c.place)));
  return Object.keys(net.places).filter(id => s.has(id));
}
/** The places reachable by train from a place (through any number of changes), in the network's order. */
export function destinations(net: NetworkDef, from: string): string[] {
  const ix = indexOf(net), seen = new Set([from]), todo = [from], rode = new Set<number>();
  while (todo.length) {
    const p = todo.pop()!;
    for (const { p: pat, k, i } of ix.at.get(p) ?? []) {
      if (rode.has(k * 1000 + i)) continue; rode.add(k * 1000 + i);
      for (const c of pat.calls.slice(i + 1)) if (!seen.has(c.place)) { seen.add(c.place); todo.push(c.place); }
    }
  }
  seen.delete(from);
  return Object.keys(net.places).filter(id => seen.has(id));
}

/** The files a journey needs: what's loaded for it (src/app/network.ts) before routeFor builds it. */
export interface Needs { places: string[]; corridors: string[]; links: string[] }
export interface Parts { places: Record<string, PlaceFileDef>; corridors: Record<string, CorridorDef>; tracks: Record<string, TrackNetDef>; links: Record<string, LegDef> }

/** The corridors drawn round a journey: those it rides, and every other built one that serves a place they do (so a
 *  station's other platforms and the lines beyond it are there too), one of a line's two directions where it rides
 *  neither. */
function corridorsFor(net: NetworkDef, ways: Way[]): string[] {
  const ridden = [...new Set(ways.flatMap(w => w.rides.flatMap(r => corridorsOf(r.corridor))))];
  const served = new Set(ridden.flatMap(c => Object.values(net.corridors[c]?.paths ?? {}).flatMap(p => p.stations)));
  // (a city line is drawn round a journey only when it rides one, a railway only when it rides one: a train to
  // Piccadilly doesn't draw the trams in the undercroft, nor a tram from there the station's platforms overhead)
  const kinds = new Set(ridden.map(id => !!net.corridors[id]?.mode));
  const more: string[] = [];
  for (const [id, c] of Object.entries(net.corridors)) {
    if (!kinds.has(!!c.mode)) continue;
    // (a skeleton line is drawn only when it's ridden: there are thousands, and nothing round them to see yet)
    if (ridden.includes(id) || c.tier === 0 || !Object.values(c.paths).some(p => p.stations.some(s => served.has(s)))) continue;
    // a line's other direction, when one of the two is already drawn: its neighbouring tracks have this one's
    if (c.twin && (ridden.includes(c.twin) || more.includes(c.twin))) continue;
    more.push(id);
  }
  return [...ridden, ...more];
}
const linksFor = (net: NetworkDef, ways: Way[]): string[] => {
  const out = new Set<string>();
  for (const w of ways) {
    const rep = net.corridors[w.rides[0]!.corridor]?.replacement, r0 = w.rides[0]!;
    if (rep && rep.from === r0.from && rep.to === r0.to) { rep.legs.forEach(l => out.add(l)); if (w.rides.length > 1) rep.onward?.forEach(l => out.add(l)); }
    for (const p of net.parked) if (p.from === w.from) p.legs.forEach(l => out.add(l));
  }
  return [...out];
};
/** The region whose frame a journey's route is drawn in: the start's; but where the way starts on foot to another
 *  station, the first train's, so a walk from Euston to St Pancras rides the Eurostar in its own frame, not Manchester's
 *  300 km away. */
function frameRegion(net: NetworkDef, ways: Way[], from: string): string | undefined {
  const r0 = ways[0]?.rides[0], walkFirst = !!r0 && r0.from !== from, frameOf = walkFirst ? net.corridors[r0.corridor]?.region : undefined;
  return frameOf && net.regions[frameOf] ? frameOf : net.places[from]?.region;
}
export function needs(net: NetworkDef, ways: Way[]): Needs {
  // (a built line round the journey, not ridden, in another region's frame is left out of the route (routeFor), so its
  // files aren't fetched: a skeleton line the length of the country touches dozens of them)
  const ridden = new Set(ways.flatMap(w => w.rides.flatMap(r => corridorsOf(r.corridor)))), from = ways[0]?.from;
  const fr = from ? frameRegion(net, ways, from) : undefined, o = fr ? net.regions[fr]?.origin : undefined;
  const inFrame = (id: string): boolean => {
    const c = net.corridors[id], co = c ? net.regions[c.region]?.origin : undefined;
    return !o || !c || ridden.has(id) || c.tier === 0 || !co || (co.lat === o.lat && co.lon === o.lon);
  };
  const corridors = corridorsFor(net, ways).filter(inFrame), links = linksFor(net, ways);
  const places = new Set(corridors.flatMap(c => Object.values(net.corridors[c]!.paths).flatMap(p => p.stations)));
  for (const l of links) { const k = net.links[l]; if (k) { places.add(k.from); places.add(k.to); } }
  return { places: Object.keys(net.places).filter(p => places.has(p)), corridors, links };
}

const FIRST_WINDOW = 20 * 60;   // s: the trains offered from the start, leaving within this of the passenger getting there
const ON_WINDOW = 2 * 60 * 60;  // s: the trains offered for a connection, from the first that could be made (two hours: a
//                                  late train before still finds its connection among them, src/sim/legs.ts)

/** A rail leg over a corridor between two places, offering these departures (in order of leaving): the reference
 *  path's track and what's along it; each train its own path's track, calls and announcements, and its platform
 *  alterations at the first place. */
function railLeg(net: NetworkDef, c: CorridorDef, id: string, from: string, to: string, trips: Departure[], tracks?: TrackNetDef): RailLegDef | null {
  const ref = c.paths[c.ref]; if (!ref || !trips.length) return null;
  const runs: ServiceRunDef[] = [];
  const callsOf = (d: Departure, pathId: string, overAt: Record<string, number> = {}, platformAt?: [string, string]): { calls: CallDef[]; passes: { place: string; at: number }[] } => {
    const P = c.paths[pathId]!, i = d.calls.findIndex(x => x.place === from), j = d.calls.findIndex((x, k) => k > i && x.place === to);
    const calls = d.calls.slice(i, j + 1).map((x, k, all) => {
      const pc = d.pattern.calls[i + k]!, platform = platformAt && platformAt[0] === x.place ? platformAt[1] : x.platform;
      const o: CallDef = { place: x.place, at: overAt[x.place] ?? (pathId === d.pattern.path ? pc.at : undefined) ?? P.stations.find(s => s.place === x.place)?.at ?? 0 };
      if (platform) o.platform = platform;
      if (pc.only) o.only = pc.only;
      if (pc.arr !== undefined && (k > 0 || pc.dep !== undefined)) o.arr = clockOf(x.arr);
      if (k < all.length - 1 && Number.isFinite(x.dep)) o.dep = clockOf(x.dep);
      return o;
    });
    const a = calls[0]!.at, b = calls[calls.length - 1]!.at, mine = new Set(calls.map(x => x.place));
    return { calls, passes: P.stations.filter(s => !mine.has(s.place) && s.at > a && s.at < b).map(s => ({ place: s.place, at: s.at })) };
  };
  const ownTrack = (pathId: string): Partial<ServiceRunDef> => {
    if (pathId === c.ref) return {};
    const P = c.paths[pathId]!;
    return { track: P.track, speeds: P.speeds, ...(P.electrified ? { electrified: P.electrified } : {}), ...(P.profile ? { profile: P.profile } : {}), ...(P.featureAt ? { featureAt: P.featureAt } : {}), ...(P.notes ? { notes: P.notes } : {}), ...(P.borders ? { borders: P.borders } : {}) };
  };
  // a service's decks, from the units registry where its pattern doesn't say
  const withDecks = (sv: ServiceDef): ServiceDef => { const dk = sv.decks ?? net.units[sv.unit]?.decks; return dk && dk !== sv.decks ? { ...sv, decks: dk } : sv; };
  for (const d of trips) {
    const p = d.pattern, { calls, passes } = callsOf(d, p.path), service = withDecks(p.service);
    runs.push({ id: d.id, pattern: p.id, path: p.path, service, ...ownTrack(p.path), calls, passes, ...(p.announcements ? { announcements: p.announcements } : {}), ...(p.condense ? { condense: true } : {}) });
    for (const a of p.alts ?? []) if (a.place === from) {
      const alt = callsOf(d, a.path, a.at, [a.place, a.platform]);
      const ann: AnnouncementDef[] | undefined = a.announcements ?? p.announcements;
      runs.push({ id: `${a.run}-${stamp(d.dep)}`, pattern: p.id, path: a.path, service: a.note ? { ...service, note: a.note } : service, alt: { of: d.id, place: a.place, platform: a.platform },
        ...ownTrack(a.path), calls: alt.calls, passes: alt.passes, ...(ann ? { announcements: ann } : {}), ...(p.condense ? { condense: true } : {}) });
    }
  }
  // the leg's own fields: the reference path, and the first train's calls measured along it
  const first = runs[0]!, onRef = first.path === c.ref ? first : { ...first, ...callsOf(trips[0]!, c.ref) };
  if (first.path === c.ref) { const keep: ServiceRunDef = { id: first.id, pattern: first.pattern!, path: first.path!, service: first.service!, ...(first.condense ? { condense: true } : {}) }; runs[0] = keep; }
  const leg: RailLegDef = {
    kind: 'rail', id, from, to, corridor: c.id, ...(c.tier !== undefined ? { tier: c.tier } : {}), ...(c.mode ? { mode: c.mode } : {}), ...(ref.street ? { street: ref.street } : {}), ...(ref.streetSignals ? { streetSignals: ref.streetSignals } : {}), service: first.service!,
    track: ref.track, ...(ref.profile ? { profile: ref.profile } : {}), speeds: ref.speeds, ...(ref.electrified ? { electrified: ref.electrified } : {}), ...(c.gauge ? { gauge: c.gauge } : {}),
    calls: onRef.calls!, passes: onRef.passes!, features: c.features, ...(ref.borders ? { borders: ref.borders } : {}), ...(first.condense ? { condense: true } : {}), ...(trips[0]!.pattern.minRide ? { sleeper: true as const } : {}),
    ...(first.path === c.ref && first.announcements ? { announcements: first.announcements } : trips[0]!.pattern.announcements ? { announcements: trips[0]!.pattern.announcements } : {}),
    services: runs,
    ...(c.lines ? { lines: c.lines } : {}), ...(tracks ? { network: tracks } : {}), ...(c.signals ? { signals: c.signals } : {}),
    paths: Object.fromEntries(Object.entries(c.paths).map(([k, P]) => [k, P.track])),
    stations: ref.stations.map(s => ({ place: s.place, at: s.at, ...(s.side ? { side: s.side } : {}) })),
    ...(c.notes ? { notes: c.notes } : {}), ...(c.note ? { note: c.note } : {}),
  };
  // (where the line's data names no border, the stations either side of one place it by rule)
  if (!leg.borders) { const b = bordersByRule(leg.calls, leg.passes ?? [], net.places); if (b.length) leg.borders = b; }
  return leg;
}

/** A call the timetable gives no platform (the route builder's patterns often lack one at the first station and the
 *  stops beyond) takes the platform its train's track runs beside: of the station's mapped platforms, the one whose
 *  outline comes nearest the track within 500 m of the station, if within 6 m of it. By rule, so the board, the walk in
 *  and the HUD always name a platform where the map has them. */
function fillPlatforms(leg: RailLegDef, places: Record<string, PlaceFileDef>): void {
  const R = 6371000, rad = Math.PI / 180;
  // (each place's platform worked out once a track: a leg's trains mostly share its track, and a skeleton leg's runs the
  // length of the country with hundreds of calls)
  const memo = new Map<[number, number][], Map<string, string | null>>();
  const fill = (calls: CallDef[] | undefined, track: [number, number][]) => {
    let known = memo.get(track); if (!known) memo.set(track, known = new Map());
    for (const c of calls ?? []) {
      if (c.platform) continue;
      const had = known.get(c.place); if (had !== undefined) { if (had) c.platform = had; continue; }
      const got = platformOn(c.place, track); known.set(c.place, got);
      if (got) c.platform = got;
    }
  };
  const platformOn = (place: string, track: [number, number][]): string | null => {
    const pl = places[place]; if (!pl?.platforms?.length) return null;
    const k = Math.cos(pl.lat * rad) * R * rad, xy = (q: [number, number]): [number, number] => [(q[1] - pl.lon) * k, (q[0] - pl.lat) * R * rad];
    // (the points within a box round the place first, then those within 500 m of it)
    const dLat = 600 / (R * rad), dLon = 600 / (k || 1);
    const near = track.filter(q => Math.abs(q[0] - pl.lat) < dLat && Math.abs(q[1] - pl.lon) < dLon).map(xy).filter(([x, y]) => Math.hypot(x, y) < 500);
    if (near.length < 2) return null;
    let best: PlatformDef | null = null, bd = 6, bx0 = 0, by0 = 0;
    for (const p of pl.platforms) for (const q of p.outline ?? p.edge ?? []) {
      const [x, y] = xy(q);
      for (let i = 1; i < near.length; i++) {
        const [ax, ay] = near[i - 1]!, [bx, by] = near[i]!, dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2));
        const d = Math.hypot(ax + dx * t - x, ay + dy * t - y); if (d < bd) { bd = d; best = p; bx0 = ax + dx * t; by0 = ay + dy * t; }
      }
    }
    if (!best) return null;
    // (an island mapped with two numbers, "A;C": the one on the track's side: src/sim/seat.ts)
    const sh = shapeOf(best, xy);
    return sh ? platformRef(best, Math.sign((bx0 - sh.cx) * sh.vx + (by0 - sh.cy) * sh.vy) || 1, pl.platforms, xy) : best.id;
  };
  fill(leg.calls, leg.track);
  for (const sv of leg.services ?? []) fill(sv.calls, (sv.track ?? leg.track) as [number, number][]);
}

/** m beyond a station's roof, along the track, that a tunnel under it is still the station's. */
const COVER_EASE = 10;
/** Where a point (lat, lon) is along a track (m from its start), if within 60 m of it, else null: of the segments as
 *  near, the first in the track's order (coverStations; test/along.test.ts holds it to measuring every segment). */
export function alongOf(track: [number, number][]): (q: [number, number]) => number | null {
  const R = 6371000, rad = Math.PI / 180, lat0 = track[0]![0], k = Math.cos(lat0 * rad) * R * rad;
  const xy = (q: [number, number]): [number, number] => [(q[1] - track[0]![1]) * k, (q[0] - lat0) * R * rad];
  const T = track.map(xy), S: number[] = [0];
  for (let i = 1; i < T.length; i++) S.push(S[i - 1]! + Math.hypot(T[i]![0] - T[i - 1]![0], T[i]![1] - T[i - 1]![1]));
  // (the segments by the 60 m cells their bounds cross: a point looks only at those in its cell and the eight round it,
  // in order, which hold every segment within 60 m of it; a skeleton leg runs the length of the country)
  const C = 60, cells = new Map<number, number[]>(), key = (i: number, j: number) => i * 1_000_003 + j;
  for (let i = 1; i < T.length; i++) {
    const [ax, ay] = T[i - 1]!, [bx, by] = T[i]!;
    for (let ci = Math.floor(Math.min(ax, bx) / C); ci <= Math.floor(Math.max(ax, bx) / C); ci++) for (let cj = Math.floor(Math.min(ay, by) / C); cj <= Math.floor(Math.max(ay, by) / C); cj++) {
      const l = cells.get(key(ci, cj)); if (l) l.push(i); else cells.set(key(ci, cj), [i]);
    }
}
  // where a point is along the track, if within 60 m of it
  return (q: [number, number]): number | null => {
    const [x, y] = xy(q); let best: number | null = null, bd = 60;
    const ci = Math.floor(x / C), cj = Math.floor(y / C), near = new Set<number>();
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const i of cells.get(key(ci + a, cj + b)) ?? []) near.add(i);
    for (const i of [...near].sort((m, n) => m - n)) {
      const [ax, ay] = T[i - 1]!, [bx, by] = T[i]!, dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2));
      const d = Math.hypot(ax + dx * t - x, ay + dy * t - y); if (d < bd) { bd = d; best = S[i - 1]! + Math.sqrt(L2) * t; }
    }
    return best;
  };
}

/** A station under its own roof isn't a tunnel: OpenStreetMap tags the tracks under a terminus's train shed or
 *  canopies tunnel=yes (London Paddington's, Victoria's), which would darken the platform like a bore and hide the sky.
 *  On a train's line, each tunnel loses the stretch alongside a station's shed and canopies (their outlines' corners
 *  put on the track, within 60 m of it), and a tunnel with a mouth among a station's platforms the stretch alongside
 *  them (a terminus's roof that isn't mapped: Victoria's); what's left of it stays a tunnel, and a bore going on
 *  through a station's platforms at both ends (an underground station's) keeps them. By rule, from the stations' data; a
 *  metro's stations underground keep their halls (src/render/line/tunnels.ts, hallsOf). */
function coverStations(leg: RailLegDef, places: Record<string, PlaceFileDef>): void {
  if (leg.mode || !leg.features.some(f => f.kind === 'tunnel')) return;
  const along = alongOf(leg.track);
  // (a roof covers what it's over; a station's platforms cover a tunnel that ends among them, a terminus's tracks
  // under a roof that isn't mapped, but not a bore going on through both ends, an underground station's)
  const covers: { c0: number; c1: number; roof: boolean; used?: boolean }[] = [];
  const extent = (qs: [number, number][], roof: boolean) => { const at = qs.map(along).filter((a): a is number => a !== null); if (at.length) covers.push({ c0: Math.min(...at) - COVER_EASE, c1: Math.max(...at) + COVER_EASE, roof }); };
  for (const st of leg.stations ?? []) {
    const pl = places[st.place];
    extent((pl?.structures ?? []).filter(x => x.kind === 'shed' || x.kind === 'canopy').flatMap(r => r.outline), true);
    extent((pl?.platforms ?? []).flatMap(q => q.outline ?? q.edge ?? []), false);
  }
  if (!covers.length) return;
  const out: FeatureDef[] = [];
  for (const f of leg.features) {
    if (f.kind !== 'tunnel') { out.push(f); continue; }
    let pieces: [number, number][] = [[f.from, f.to]];
    for (const c of covers) if (c.roof || (f.from >= c.c0 && f.from <= c.c1) || (f.to >= c.c0 && f.to <= c.c1)) { const { c0, c1 } = c; if (f.from < c1 && f.to > c0) c.used = true; pieces = pieces.flatMap(([a, b]): [number, number][] => b <= c0 || a >= c1 ? [[a, b]] : [...(c0 > a ? [[a, c0] as [number, number]] : []), ...(c1 < b ? [[c1, b] as [number, number]] : [])]); }
    pieces.forEach(([a, b], n) => out.push(n === 0 && a === f.from && b === f.to ? f : { ...f, id: n ? `${f.id}-part${n}` : f.id, from: a, to: b }));
  }
  if (out.length !== leg.features.length || out.some((f, n) => f !== leg.features[n])) leg.features = out;
  // and the station's other tracks under the same roof, which OSM tags tunnel=yes too: no longer a tunnel where most of
  // their points are alongside a cover that took a bore away (the ground is cut for them as for the line's own)
  const took = covers.filter(c => c.used); if (!took.length) return;
  const under = (pts: [number, number][]) => { const at = pts.map(along); return at.filter(a => a !== null && took.some(c => a >= c.c0 && a <= c.c1)).length * 2 > pts.length; };
  // (in place: the same roof over the same tracks for every leg, and the network's pieces are shared and streamed into
  // by identity, src/app/network.ts)
  for (const x of [...(leg.lines ?? []), ...(leg.network?.pieces ?? [])]) if (x.tunnel && under(x.points)) delete x.tunnel;
}

const nameOf = (net: NetworkDef, id: string): string => net.places[id]?.name ?? id;
/** What a passenger calls the vehicle on a ride: train, tram or metro (the corridor's mode). */
export const vehicleOf = (net: NetworkDef, key: string): TransitMode | 'train' => net.corridors[corridorsOf(key)[0]!]?.mode ?? 'train';
/** A vehicle as a passenger says it. */
const VEHICLE: Record<TransitMode | 'train', string> = { train: 'train', tram: 'tram', metro: 'metro', bus: 'bus', ferry: 'ferry', suspended: 'suspension railway' };
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
/** What the start screen calls a way, and says of it. */
function wayWords(net: NetworkDef, w: Way): { name: string; blurb: string } {
  const fast = w.best.includes('fastest'), few = w.best.includes('fewest changes');
  const best = fast && few ? 'Fastest, no fewer changes' : fast ? 'Fastest' : few ? 'Fewest changes' : `By ${VEHICLE[w.rides.map(r => vehicleOf(net, r.corridor)).find(v => v !== 'train') ?? 'tram']}`;
  const kinds = w.rides.map(r => VEHICLE[vehicleOf(net, r.corridor)]), mixed = new Set(kinds).size > 1;
  if (!w.changes) return { name: `${cap(kinds[0]!)} to ${nameOf(net, w.to)}`, blurb: `${best}: the ${kinds[0]} straight to ${nameOf(net, w.to)}` };
  const at = w.rides.slice(1).map(r => nameOf(net, r.from)), list = at.length > 1 ? at.slice(0, -1).join(', ') + ' and ' + at[at.length - 1] : at[0]!;
  return { name: mixed ? `${cap(kinds[0]!)}, then ${kinds.slice(1).join(', then ')} at ${list}` : `Change at ${list}`, blurb: `${w.changes === 1 ? 'One change' : `${w.changes} changes`}, at ${list}${mixed ? ` (${kinds.join(' then ')})` : ''} · ${best.toLowerCase()}` };
}

/** `frames`: measure each ridden line in its own region's frame where that region has tiles, rather than in the route's
 *  (docs/decisions/ADR-2026-12-06-frame-seams.md): the page then swaps worlds at the trip's seams (src/sim/legs.ts). */
export interface RouteOptions { from: string; to: string; clock: number; seed?: number; date?: string; frames?: boolean }

/** The route for the ways from one place to another (from plan), from the files they need (needs): every rail leg
 *  ridden, offering the trains over it in the window (from the start: those leaving within 20 minutes of the
 *  passenger getting there, or the next; for a connection: an hour of them from the first that could be made); the
 *  walk at each change (the station's own between its platforms, or out of sight for its connection time); the
 *  corridors round them drawn too; the rail replacement for the first train where the line can be blocked; and the
 *  parked ways from the start. The route's frame is the start's region's. */
export function routeFor(net: NetworkDef, parts: Parts, ways: Way[], opts: RouteOptions): RouteDef {
  const p0 = net.places[opts.from]; if (!p0) throw new Error(`no place ${opts.from}`);
  // (the frame: frameRegion)
  const regionId = frameRegion(net, ways, opts.from) ?? p0.region, region = net.regions[regionId]!, date = opts.date ?? region.date, seed = opts.seed ?? daySeed(date), zone = zoneFrom(net, opts.from, date);
  // (a built line from a region in another frame, measured in this one's and drawn by rule: Stockport to Paris rides the
  // Eurostar, built in the Channel's frame, in Manchester's; src/sim/skeleton.ts, reframe)
  // (only those ridden: a line from another frame that would only be drawn round the journey is left out, as its tiles
  // can't be laid here and drawing it by rule would add squares along all of it)
  parts = { ...parts, corridors: { ...parts.corridors }, tracks: { ...parts.tracks } };
  // (with frames, a ridden line all of whose corridors are in one other region with tiles keeps that region's frame)
  const riddenLines = new Set(ways.flatMap(w => w.rides.flatMap(r => corridorsOf(r.corridor))));
  const sameFrame = (o: LatLon) => o.lat === region.origin.lat && o.lon === region.origin.lon;
  const ownFrame = new Set<string>();
  if (opts.frames) for (const w of ways) for (const r of w.rides) {
    const cs = corridorsOf(r.corridor).map(id => parts.corridors[id]), r0 = cs[0]?.region, reg = r0 ? net.regions[r0] : undefined;
    if (reg?.tiles && !sameFrame(reg.origin) && cs.every(c => c && c.tier !== 0 && c.region === r0)) for (const id of corridorsOf(r.corridor)) ownFrame.add(id);
  }
  for (const [id, c] of Object.entries(parts.corridors)) {
    const o = net.regions[c.region]?.origin;
    if (c.tier === 0 || !o || sameFrame(o) || ownFrame.has(id)) continue;
    if (riddenLines.has(id)) parts.corridors[id] = reframe(c, o, region.origin); else delete parts.corridors[id];
    delete parts.tracks[id];
  }
  // (the departures through the last arrival's day: a way the planner found days on has its trains)
  const [t0, t1] = spanOf(net, opts.clock, Math.max(SPAN, ...ways.map(w => w.arr - opts.clock)) + ON_WINDOW), deps = timetable(net, t0, t1, seed, new Set(corridorsFor(net, ways)), zone);
  // and the trains the ways ride that start on a corridor outside the route (a Sheffield train through Stockport on to
  // Oxford Road, for a journey from Stockport): the planner rode them, so the legs must offer them
  const ridden = new Set(ways.flatMap(w => w.rides.map(r => r.trip.replace(/-\d{4,}$/, ''))));
  // (only the patterns ridden: the whole network's day is hundreds of thousands of departures)
  for (const d of timetable({ ...net, patterns: net.patterns.filter(p => ridden.has(p.id)) }, t0, t1, seed, undefined, zone)) if (!deps.some(x => x.id === d.id)) deps.push(d);
  deps.sort((a, b) => a.dep - b.dep || (a.id < b.id ? -1 : 1));
  const legs: LegDef[] = [], seen = new Map<string, RailLegDef>();
  const span = (d: Departure, a: string, b: string): [number, number] => { const i = d.calls.findIndex(c => c.place === a); return [i, i >= 0 ? d.calls.findIndex((c, k) => k > i && c.place === b) : -1]; };
  const serves = (d: Departure, a: string, b: string) => { const [i, j] = span(d, a, b); return i >= 0 && j > i; };
  const leaving = (d: Departure, a: string) => d.calls.find(c => c.place === a)!.dep;
  // the corridors joined for the rides over several (a train running on from one to the next), by their key
  const joined = new Map<string, CorridorDef>(), joinedTracks = new Map<string, TrackNetDef | undefined>();
  const corridorOf = (id: string): CorridorDef | undefined => parts.corridors[id] ?? joined.get(id);
  /** A departure as the leg over `key` sees it: its pattern over that corridor (joined or not) and the paths it runs. */
  const asOver = (d: Departure, key: string, a: string, b: string): Departure => {
    if (key === d.pattern.corridor) return d;
    const [i, j] = span(d, a, b), segs = segsBetween(d.pattern, i, j);
    const { then: _, alts: __, ...p } = d.pattern;
    return { ...d, pattern: { ...p, corridor: key, path: segs.map(g => g.path).join('|'), calls: d.pattern.calls.map(({ at: ___, ...c }) => c) } };
  };
  const legFor = (corridor: string, a: string, b: string, t0: number, span0: number, fallback: boolean): RailLegDef | null => {
    const key = `${corridor}:${a}:${b}`, have = seen.get(key); if (have) return have;
    const over = deps.filter(d => serves(d, a, b) && Number.isFinite(leaving(d, a)) && rideKey(d.pattern, ...span(d, a, b)) === corridor).sort((x, y) => leaving(x, a) - leaving(y, a)).map(d => asOver(d, corridor, a, b));
    let offer = over.filter(d => leaving(d, a) >= t0 && leaving(d, a) < t0 + span0);
    if (!offer.length && fallback) { const next = over.find(d => leaving(d, a) >= t0); if (next) { const t1 = leaving(next, a); offer = over.filter(d => leaving(d, a) >= t1 && leaving(d, a) < t1 + span0); } }
    if (corridor.includes(JOIN) && !joined.has(corridor) && offer[0]) {
      const d0 = offer[0], [i, j] = span(deps.find(x => x.id === d0.id)!, a, b), segs = segsBetween(deps.find(x => x.id === d0.id)!.pattern, i, j);
      const combos = [...new Set(offer.map(d => d.pattern.path))].map(x => x.split('|'));
      const o = ownFrame.has(segs[0]!.corridor) ? net.regions[parts.corridors[segs[0]!.corridor]!.region]!.origin : region.origin;
      // (a skeleton line's chainage is along the ground: each measured in the frame first, the whole of it, so its stations
      // stay where its track is once joined, as a skeleton line ridden alone is: clipSkeleton)
      const inFrame: Record<string, CorridorDef> = { ...parts.corridors };
      for (const g of segs) {
        const c = parts.corridors[g.corridor], P = c?.paths[c.ref];
        if (c && P?.stations.length && c.tier === 0 && !c.reframed) inFrame[g.corridor] = clipSkeleton(c, P.stations[0]!.place, P.stations[P.stations.length - 1]!.place, o, Infinity, Infinity);
      }
      const c = joinCorridors(corridor, segs.map(g => ({ corridor: g.corridor, at: g.at })), combos, inFrame, o);
      if (c) { joined.set(corridor, c); joinedTracks.set(corridor, joinTracks(segs.map(g => parts.tracks[g.corridor]))); }
    }
    const c0 = corridorOf(corridor); if (!c0) return null;
    // a skeleton line can run the length of the country: the leg is the stretch ridden, measured in the route's frame
    const c = c0.tier === 0 && !c0.reframed ? clipSkeleton(c0, a, b, region.origin) : c0;
    const used = [...seen.values()].filter(l => l.corridor === corridor).length;
    const leg = railLeg(net, c, used ? `${corridor}-${a}-${b}` : corridor, a, b, offer, parts.tracks[corridor] ?? joinedTracks.get(corridor));
    // (a skeleton line, or skeleton lines joined: Paris to Venezia over four)
    const skel = c.tier === 0 || corridorsOf(corridor).every(id => net.corridors[id]?.tier === 0);
    if (leg) { fillPlatforms(leg, parts.places); if (skel) seatOnPlatforms(leg, parts.places, region.origin); coverStations(leg, parts.places); }
    if (leg) { if (skel) leg.tier = 0; seen.set(key, leg); legs.push(leg); }
    return leg;
  };
  const wayDefs: WayDef[] = [];
  const blockedFor: { chance: number; causes: string[] }[] = [];
  for (const w of ways) {
    const ids: string[] = [];
    let t = opts.clock, ok = true;
    let changeWalk: string | null = null;
    for (let k = 0; k < w.rides.length; k++) {
      const r = w.rides[k]!;
      // a way that starts on foot (to a station near by, quicker than the trains): out of sight there, its connection time
      // on top
      if (k === 0 && r.from !== w.from) {
        const a = net.places[w.from], b = net.places[r.from], mct = net.places[r.from]?.mct ?? MCT;
        if (a && b) {
          const walk: WalkLegDef = { kind: 'walk', id: `${w.from}-${r.from}-walk`, from: w.from, to: r.from, path: [], hidden: true, minutes: Math.max(3, Math.ceil(Math.hypot((b.lat - a.lat) * 111320, (b.lon - a.lon) * 111320 * Math.cos(a.lat * Math.PI / 180)) / 70)) + mct, target: 'platform' };
          if (!legs.some(l => l.id === walk.id)) legs.push(walk);
          ids.push(walk.id);
        }
      }
      if (k > 0) {
        // the walk at the change: the station's own between its platforms, or out of sight; to or from a tram or metro,
        // out of sight to its stop or platform; to a station near by, out of sight too
        const vIn = vehicleOf(net, w.rides[k - 1]!.corridor), vOut = vehicleOf(net, r.corridor), city = vIn !== 'train' || vOut !== 'train';
        const own = city ? undefined : net.interchanges[r.from], mct = net.places[r.from]?.mct ?? MCT;
        const was = w.rides[k - 1]!.to, a = net.places[was], b = net.places[r.from];
        const walk: WalkLegDef = was !== r.from && a && b
          ? { kind: 'walk', id: `${was}-${r.from}-walk`, from: was, to: r.from, path: [], hidden: true, minutes: Math.max(3, Math.ceil(Math.hypot((b.lat - a.lat) * 111320, (b.lon - a.lon) * 111320 * Math.cos(a.lat * Math.PI / 180)) / 70)) + mct, target: 'platform' }
          : own ?? (city
            ? { kind: 'walk', id: `${r.from}-to-${vOut}`, from: r.from, to: r.from, path: [], hidden: true, minutes: Math.min(mct, MODE_CHANGE), target: vOut === 'tram' ? 'Tram stop' : vOut === 'metro' ? 'Metro platform' : vOut === 'bus' ? 'Bus stop' : vOut === 'ferry' ? 'Pier' : vOut === 'suspended' ? 'Schwebebahn station' : 'platform' }
            : { kind: 'walk', id: `${r.from}-change`, from: r.from, to: r.from, path: [], hidden: true, minutes: mct, target: 'platform' });
        if (!legs.some(l => l.id === walk.id)) legs.push(walk);
        ids.push(walk.id); if (k === 1) changeWalk = walk.id;
        // (the next train is one the passenger can make after the walk, as the planner counted it: Taichung's high-speed
        // station to Wuri's, not the train leaving Wuri while they're still on the way)
        t += (walk.minutes ?? 0) * 60;
      }
      // (a connection after a long wait, beyond the window, takes the next train out as the planner did: Bucharest Nord's
      // night train to Deva eight hours on, not the way dropped and the journey cut to its first hop)
      const leg = legFor(r.corridor, r.from, r.to, t, k ? ON_WINDOW : FIRST_WINDOW, true);
      if (!leg) { ok = false; break; }
      ids.push(leg.id);
      // the next leg's trains from the first arrival this one's could make
      t = Math.min(...(leg.services ?? []).filter(s => !s.alt).map(s => { const c = s.calls ?? leg.calls; return secs(c[c.length - 1]!.arr ?? '0'); }));
    }
    if (!ok) continue;
    const def: WayDef = { id: w.id, ...wayWords(net, w), legs: ids };
    const r0 = w.rides[0]!, rep = net.corridors[r0.corridor]?.replacement;
    if (rep && rep.from === r0.from && rep.to === r0.to && rep.legs.every(l => parts.links[l])) {
      const onward = changeWalk && rep.onward?.every(l => parts.links[l]) ? rep.onward : null;
      def.replace = { legs: onward ? [ids[0]!, changeWalk!] : [ids[0]!], with: [...rep.legs, ...(onward ?? [])] };
      for (const l of def.replace.with) if (!legs.some(x => x.id === l)) legs.push(parts.links[l]!);
      if (rep.blocked) blockedFor.push(rep.blocked);
    }
    wayDefs.push(def);
  }
  // the corridors round the journey, drawn though not ridden: the trains over the whole of each in the hour
  for (const corridor of corridorsFor(net, ways)) {
    if ([...seen.values()].some(l => corridorsOf(l.corridor ?? '').includes(corridor))) continue;
    const stations = net.corridors[corridor]!.paths[net.corridors[corridor]!.ref]!.stations;
    const a = stations[0]!, b = stations[stations.length - 1]!;
    legFor(corridor, a, b, opts.clock, ON_WINDOW, true);
  }
  // the parked ways from the start (the 192)
  for (const pw of net.parked) if (pw.from === opts.from && pw.legs.every(l => parts.links[l])) {
    for (const l of pw.legs) if (!legs.some(x => x.id === l)) legs.push(parts.links[l]!);
    const { from: _, ...way } = pw; wayDefs.push(way);
  }
  // ridden legs first: the first rail leg is the one the morning's board offers
  // (a leg in several ways keeps its first place: the first way's first rail leg is the route's first)
  const order = new Map<string, number>(); wayDefs.flatMap(w => w.legs).forEach((id, i) => { if (!order.has(id)) order.set(id, i); });
  legs.sort((a, b) => (order.get(a.id) ?? 1e9) - (order.get(b.id) ?? 1e9));
  // the places along the legs, and the secrets found at them and along the corridors
  const wanted = new Set<string>();
  for (const l of legs) { wanted.add(l.from); wanted.add(l.to); if (l.kind === 'rail') for (const s of l.stations ?? []) wanted.add(s.place); }
  const places: Record<string, PlaceDef> = {}, secrets: SecretDef[] = [];
  for (const id of Object.keys(net.places)) {
    const f = parts.places[id]; if (!f || !wanted.has(id)) continue;
    // (its region from the network's place where its file has none: a skeleton station's, for its clock and signs)
    const { id: _, secrets: s, ...place } = f, region = place.region ?? net.places[id]?.region; places[id] = region ? { ...place, region } : place;
  }
  for (const l of legs) if (l.kind === 'rail') {
    for (const st of l.stations ?? []) for (const s of parts.places[st.place]?.secrets ?? []) if (!secrets.some(x => x.id === s.id)) secrets.push(s);
    for (const s of corridorOf(l.corridor!)?.secrets ?? []) if (!secrets.some(x => x.id === s.id)) secrets.push({ ...s, leg: l.id });
  }
  // the tile sets of the corridors drawn round the journey (each a line's), not every set the region has
  const inRegion = Object.values(net.corridors).filter(c => c.region === regionId), drawn = new Set(legs.flatMap(l => l.kind === 'rail' ? corridorsOf(l.corridor ?? '') : []));
  const sets = inRegion.some(c => c.tiles) ? [...new Set([...drawn].flatMap(id => [net.corridors[id]?.tiles, ...(net.corridors[id]?.shows ?? [])]).filter((x): x is string => !!x))].filter(x => region.more?.includes(x)) : region.more ?? [];
  const route: RouteDef = {
    id: `${opts.from}-${opts.to}`, name: `${nameOf(net, opts.from)} to ${nameOf(net, opts.to)}`,
    origin: region.origin, ...(region.tiles ? { region: region.tiles } : {}), ...(region.bare ? { bare: true } : {}), ...(sets.length ? { tileSets: sets } : {}), date, start: clockOf(opts.clock).slice(0, 5), base: zone.base,
    places, legs, ...(secrets.length ? { secrets } : {}), ways: wayDefs,
  };
  // skeleton lines (a tier-0 region, or every rail leg over a skeleton line): the page draws the world by rule; a
  // journey from tiled lines onto skeleton ones keeps its region's tiles, its skeleton legs marked (RailLegDef.tier)
  const rails = legs.filter(l => l.kind === 'rail');
  // each rail leg's frame, with frames: its own region's where its line kept it (and the tile sets drawn there), else the route's
  if (opts.frames) {
    const routeFrame: FrameDef = { id: regionId, origin: region.origin, ...(region.tiles ? { region: region.tiles } : {}), ...(sets.length ? { tileSets: sets } : {}) };
    for (const l of rails) {
      if (l.kind !== 'rail') continue;
      const c0 = corridorsOf(l.corridor ?? '')[0] ?? '', rid = ownFrame.has(c0) ? parts.corridors[c0]?.region : undefined, reg = rid ? net.regions[rid] : undefined;
      if (!rid || !reg) { l.frame = routeFrame; continue; }
      const inR = [...drawn].filter(id => net.corridors[id]?.region === rid);
      const ts = [...new Set(inR.flatMap(id => [net.corridors[id]?.tiles, ...(net.corridors[id]?.shows ?? [])]).filter((x): x is string => !!x))].filter(x => reg.more?.includes(x) && x !== reg.tiles);
      l.frame = { id: rid, origin: reg.origin, ...(reg.tiles ? { region: reg.tiles } : {}), ...(ts.length ? { tileSets: ts } : {}) };
    }
  }
  if (region.tier === 0 || region.bare || (rails.length && rails.every(l => l.kind === 'rail' && l.tier === 0))) route.tier = 0;
  if (blockedFor[0]) (route as RouteDef & { blocked?: { chance: number; causes: string[] } }).blocked = blockedFor[0];
  return route;
}

/** The clock the passenger reaches the start in the morning, moved by whole hours for the time of day chosen. */
export function morning(net: NetworkDef, from: string, hours = 0): number {
  const r = net.regions[net.places[from]?.region ?? '']; return secs(r?.start ?? '09:00') + hours * 3600;
}

/** The illustrative fare for a way through the route, printed on the ticket as texture: its region's so much plus so
 *  much a kilometre ridden (along each rail leg's first train, from its first call to its last). */
export function fareFor(net: NetworkDef, route: RouteDef, wayId?: string): string {
  const way = route.ways?.find(w => w.id === wayId) ?? route.ways?.find(w => !w.parked);
  const from = route.legs.find(l => l.id === way?.legs[0])?.from ?? route.legs[0]?.from ?? '';
  const f = net.regions[net.places[from]?.region ?? '']?.fare; if (!f) return '';
  let m = 0;
  for (const id of way?.legs ?? []) {
    const l = route.legs.find(x => x.id === id); if (l?.kind !== 'rail') continue;
    const c = l.calls; m += (c[c.length - 1]?.at ?? 0) - (c[0]?.at ?? 0);
  }
  return f.currency + (Math.round((f.base + f.perKm * m / 1000) * 10) / 10).toFixed(2);
}
