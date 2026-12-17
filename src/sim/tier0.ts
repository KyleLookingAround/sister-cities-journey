// Skeleton lines, tier 0 (docs/DESIGN.md, Tier 0): what the route needs that a skeleton line's data doesn't carry,
// inferred by rule from the track and the stations, each inference marked in a note. Pure: a route goes in, a route
// comes out, the same every time.
//   dressStations(route)   every station on a rail leg whose platforms have no outline gets them by rule beside the
//                          track (a platform each side for two, one on the left for one), and a station with none of
//                          its own structures gets a canopy and a glass shelter on each platform, a small building
//                          behind the first and a footbridge across for two or more
//   townsOf(route)         the towns round the stations, for the scenery by rule (src/render/tier0/scenery.ts): where
//                          each is, how far it reaches and which way the line runs through it; sized from how built up
//                          the land round the station is (GHSL, PlaceDef.builtup) where there's an entry, else from its
//                          settlement or platforms
//   asSkeleton(route)      a built line as the skeleton import would give it (?tier=0, to compare the look): its
//                          stations' outlines, structures and walkable areas left out
import { Track } from './route.ts';
import { toLatLon, toXZ } from './geo.ts';
import { EDGE } from './units.ts';
import type { PlaceDef, PlatformDef, RailLegDef, RouteDef, StructureDef } from './types.ts';

const WIDTH = 3.6;        // m: a platform's width by rule
const STEP = 10;          // m between an outline's points along the track
const BEHIND = 4;         // m from a platform's back to the station building
const NEAR_TRACK = 30;    // m: another track this near the station is one the platforms stand beside

/** A platform's length by rule from how many the station has: a halt's 80 m, a station's 120 m, a big one's 200 m. */
export const platformLength = (n: number): number => (n <= 1 ? 80 : n >= 4 ? 200 : 120);

/** The rail leg whose track the place is on (by its chainage along it), and that chainage. */
function legAt(route: RouteDef, id: string): { leg: RailLegDef; at: number } | null {
  for (const l of route.legs) {
    if (l.kind !== 'rail') continue;
    const st = l.stations?.find(s => s.place === id) ?? l.calls.find(c => c.place === id);
    if (st && 'at' in st && typeof st.at === 'number') return { leg: l, at: st.at };
  }
  return null;
}

/** The signed offsets (m, + to the right of travel) of the other tracks beside the leg's own at chainage s. */
function besideAt(route: RouteDef, leg: RailLegDef, track: Track, s: number): number[] {
  const o = route.origin, p = track.at(s), out = [0];
  const others = [...Object.values(leg.paths ?? {}), ...(leg.lines ?? []).map(l => l.points)];
  for (const pts of others) {
    let best = Infinity, off = 0;
    for (const [la, lo] of pts) { const q = toXZ(la, lo, o), d = Math.hypot(q.x - p.x, q.z - p.z); if (d < best) { best = d; off = (q.x - p.x) * -p.dz + (q.z - p.z) * p.dx; } }
    if (best < NEAR_TRACK && Math.abs(off) > 2.5 && Math.abs(off) < 15) out.push(off);
  }
  return out;
}

/** A band beside the track from chainage s0 to s1, from offset a to b (m, + right of travel), as [lat, lon]. */
function band(track: Track, origin: { lat: number; lon: number }, s0: number, s1: number, a: number, b: number): { ring: [number, number][]; near: [number, number][] } {
  const n = Math.max(2, Math.ceil((s1 - s0) / STEP) + 1), near: [number, number][] = [], far: [number, number][] = [];
  for (let k = 0; k < n; k++) {
    const p = track.at(s0 + (s1 - s0) * k / (n - 1)), rx = -p.dz, rz = p.dx;
    const A = toLatLon(p.x + rx * a, p.z + rz * a, origin), B = toLatLon(p.x + rx * b, p.z + rz * b, origin);
    near.push([+A.lat.toFixed(7), +A.lon.toFixed(7)]); far.push([+B.lat.toFixed(7), +B.lon.toFixed(7)]);
  }
  return { ring: [...near, ...far.reverse()], near };
}

/** A mapped platform's outline in the route's frame against a track: [chainage, offset (m, + right of travel)] of each point. */
function across(track: Track, origin: { lat: number; lon: number }, pts: [number, number][]): { s: number; v: number }[] {
  return pts.map(([la, lo]) => {
    const q = toXZ(la, lo, origin), n = track.nearest(q.x, q.z);
    // (a point beyond the track's end, a terminus platform running on past where the track stops: measured along the
    // end's own line, not as its distance from the end, which put Venezia Santa Lucia's platform 8 m off at its far end)
    if (n.s > 0 && n.s < track.length) return { s: n.s, v: n.offset };
    const e = track.at(n.s <= 0 ? 0 : track.length), dx = q.x - e.x, dz = q.z - e.z, along = dx * e.dx + dz * e.dz;
    return { s: (n.s <= 0 ? 0 : track.length) + along, v: dx * -e.dz + dz * e.dx };
  });
}
/** The point v m right of chainage s, as [lat, lon] (beyond the track's ends, on along its end's line). */
function at(track: Track, origin: { lat: number; lon: number }, s: number, v: number): [number, number] {
  const c = Math.max(0, Math.min(track.length, s)), p = track.at(c), x = p.x + p.dx * (s - c), z = p.z + p.dz * (s - c);
  const q = toLatLon(x - p.dz * v, z + p.dx * v, origin);
  return [+q.lat.toFixed(7), +q.lon.toFixed(7)];
}

/** The route with every station's missing platforms and structures made by rule (dressStations above). A station's
 *  mapped platforms (a skeleton station's from OpenStreetMap: src/sim/skeleton.ts, stationParts) are kept; one mapped
 *  as a line beside the track gets its outline made away from the track; and where none of them is beside the track
 *  the train rides, the rule kit's are added beside it, numbered after the mapped ones. */
export function dressStations(route: RouteDef): RouteDef {
  const places: Record<string, PlaceDef> = {};
  for (const [id, pl] of Object.entries(route.places)) {
    const on = legAt(route, id);
    // (a tram's or metro's stop gets its platform by its own rule: src/sim/stops.ts)
    if (!on || on.leg.track.length < 2 || on.leg.mode) { places[id] = pl; continue; }
    const { leg, at: stop } = on, track = new Track(leg.track, route.origin), o = route.origin;
    // the mapped ones: a line's outline made beside this track (the line its edge, OSM's width or the rule's back from it)
    const mapped = (pl.platforms ?? []).filter(p => (p.outline && p.outline.length > 2) || (p.edge && p.edge.length > 1)).map(p => {
      if (p.outline && p.outline.length > 2) return p;
      const a = across(track, o, p.edge!), mean = a.reduce((x, q) => x + q.v, 0) / a.length;
      if (Math.abs(mean) > NEAR_TRACK || a.every(q => Math.abs(q.s - stop) > 400)) return p;
      const sg = mean >= 0 ? 1 : -1, w = p.width ?? WIDTH, near = a.map(q => at(track, o, q.s, sg * Math.max(EDGE, Math.abs(q.v))));
      const far = a.map(q => at(track, o, q.s, sg * (Math.max(EDGE, Math.abs(q.v)) + w)));
      return { ...p, outline: [...near, ...far.reverse()], edge: near };
    });
    // (beside: within 30 m, a fast line past the slow lines' platforms counting; with them, nothing more is invented, a
    // halt OSM maps with no building having none)
    const beside = mapped.some(p => p.outline && p.outline.length > 2 && across(track, o, p.outline).some(q => Math.abs(q.s - stop) < 200 && Math.abs(q.v) < NEAR_TRACK));
    if (beside) {
      const changed = mapped.some((m, k) => m !== pl.platforms?.[k]) || mapped.length !== (pl.platforms ?? []).length;
      places[id] = changed ? { ...pl, platforms: [...mapped, ...(pl.platforms ?? []).filter(p => !mapped.some(m => m.id === p.id))] } : pl;
      continue;
    }
    const given = mapped.length ? [] : pl.platforms ?? [];
    const n = Math.max(1, given.length || 2), L = platformLength(n);
    const s0 = Math.max(0, stop - 0.7 * L), s1 = Math.min(track.length, stop + 0.3 * L);
    const offs = besideAt(route, leg, track, stop), left = Math.min(...offs), right = Math.max(...offs);
    const sides: ('left' | 'right')[] = n === 1 ? [given[0]?.side ?? 'left'] : ['left', 'right'];
    // (numbered after the mapped ones, where the station has some elsewhere)
    const used = new Set([...mapped, ...given].flatMap(p => p.id.split(';'))); let next = 1;
    const free = (): string => { while (used.has(String(next))) next++; used.add(String(next)); return String(next); };
    // (each side drawn takes the given platform that says it's on that side, else one that says nothing, in the file's
    // order: by order alone, a file listing 2 before 1 put each on the other's side, Woodsmoor, 17 December)
    const taken = new Set<PlatformDef>();
    const pick = (side: 'left' | 'right'): PlatformDef | undefined => {
      const g = given.find(q => q.side === side && !taken.has(q)) ?? given.find(q => !q.side && !taken.has(q)) ?? (n === 1 ? given[0] : undefined);
      if (g) taken.add(g); return g;
    };
    const platforms: PlatformDef[] = sides.map((side, k) => {
      const g = pick(side), sg = side === 'left' ? -1 : 1, base = side === 'left' ? left : right;
      const a = base + sg * EDGE, b = base + sg * (EDGE + WIDTH), { ring, near } = band(track, o, s0, s1, Math.min(a, b), Math.max(a, b));
      return { ...g, id: g?.id ?? free(), side, outline: ring, edge: near, shelter: true, bench: true, lit: true,
        note: `By rule (tier 0)${mapped.length ? ', none of its mapped platforms beside this line' : ''}: ${L} m by ${WIDTH} m beside the track, ${side} of travel, its far end 30 per cent of its length past where the train stops (src/sim/tier0.ts).` };
    });
    // the platforms the station really has beyond the two drawn keep their numbers, without an outline; mapped ones stay,
    // and a rule one that would overlap one of them isn't drawn
    for (const p of given) if (!taken.has(p)) platforms.push(p);
    const clear = platforms.filter(p => !mapped.some(m => m.outline && overlap(p.outline ?? [], m.outline)));
    platforms.length = 0; platforms.push(...clear, ...mapped);
    const structures = pl.structures?.length ? pl.structures : ruleStructures(track, o, pl, n, { s0, s1, left, right, sides });
    places[id] = { ...pl, platforms, structures };
  }
  return { ...route, places };
}

/** Whether two outlines ([lat, lon], not closed) overlap: a point of either inside the other. */
function overlap(A: [number, number][], B: [number, number][]): boolean {
  const inside = (q: [number, number], P: [number, number][]) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i]!, b = P[j]!; if ((a[0] > q[0]) !== (b[0] > q[0]) && q[1] < (b[1] - a[1]) * (q[0] - a[0]) / (b[0] - a[0]) + a[1]) c = !c; } return c; };
  return A.length > 2 && B.length > 2 && (A.some(q => inside(q, B)) || B.some(q => inside(q, A)));
}

/** The rule kit's structures for a station with no mapped platforms beside the line and no structures: a canopy over
 *  the middle third of the first platform, the booking office behind it, and a footbridge across near the platforms'
 *  far end where there are two or more. */
function ruleStructures(track: Track, o: { lat: number; lon: number }, pl: PlaceDef, n: number,
  r: { s0: number; s1: number; left: number; right: number; sides: ('left' | 'right')[] }): StructureDef[] {
  const out: StructureDef[] = [], { s0, s1, left, right, sides } = r;
  const sg0 = sides[0] === 'left' ? -1 : 1, base0 = sides[0] === 'left' ? left : right;
  if (n >= 2) {
    const c = band(track, o, s0 + (s1 - s0) * 0.35, s0 + (s1 - s0) * 0.65, Math.min(base0 + sg0 * (EDGE + 0.4), base0 + sg0 * (EDGE + WIDTH - 0.4)), Math.max(base0 + sg0 * (EDGE + 0.4), base0 + sg0 * (EDGE + WIDTH - 0.4)));
    out.push({ kind: 'canopy', outline: c.ring, note: 'By rule (tier 0): over the middle third of the first platform.' });
  }
  const b0 = base0 + sg0 * (EDGE + WIDTH + BEHIND), b1 = base0 + sg0 * (EDGE + WIDTH + BEHIND + 7);
  const bk = band(track, o, (s0 + s1) / 2 - 7, (s0 + s1) / 2 + 7, Math.min(b0, b1), Math.max(b0, b1));
  out.push({ kind: 'building', outline: bk.ring.filter((_, k, rr) => k === 0 || k === bk.near.length - 1 || k === bk.near.length || k === rr.length - 1), name: pl.name, levels: n >= 3 ? 2 : 1, roof: 'hipped', note: 'By rule (tier 0): the booking office behind the first platform.' });
  if (n >= 2) {
    const sb = s0 + (s1 - s0) * 0.12, reach = EDGE + WIDTH / 2;
    out.push({ kind: 'footbridge', outline: [at(track, o, sb, left - reach), at(track, o, sb, right + reach)], width: 2.4, note: 'By rule (tier 0): across the line near the platforms\' far end.' });
  }
  return out;
}

/** The key a station's built-up entry is filed under (src/data/builtup/<country>.json, tools/line/ghsl.mjs): its
 *  latitude and longitude to four places, rounded the same way on both sides. */
export const builtupKey = (lat: number, lon: number): string => `${lat.toFixed(4)},${lon.toFixed(4)}`;
const RINGS = [300, 700, 1200, 2000];   // m: the built-up entry's rings' outer edges
/** A town's size and reach from how built up the land round its station is (PlaceDef.builtup): its size by the inner
 *  ring's share (a city's middle a third built up or more, a town's a fifth, a village's a twentieth, a hamlet's any),
 *  its reach the size's own or out to the last ring of those from the middle still a fifth built up, whichever is further; null where
 *  nothing near is built up (a halt in the fields: no town). */
export function builtupTown(b: number[]): { size: Town['size']; reach: number } | null {
  const inner = b[0] ?? 0;
  if (inner < 1 && (b[1] ?? 0) < 1) return null;
  const size: Town['size'] = inner >= 33 ? 3 : inner >= 18 ? 2 : inner >= 5 ? 1 : 0;
  // (out from the middle, stopping at the first ring under a fifth: a ring further out that catches the next town isn't this one's)
  let reach = REACH[size]!; for (let k = 0; k < RINGS.length && (b[k] ?? 0) >= 20; k++) reach = Math.max(reach, RINGS[k]!);
  return { size, reach };
}

/** A town round a station, for the scenery by rule: its middle (x, z in the route's frame), how far it reaches (m),
 *  the line's heading through it (radians from +x towards +z), and how big it is (0 a halt to 3 a city). */
export interface Town { id: string; name: string; x: number; z: number; reach: number; heading: number; size: 0 | 1 | 2 | 3 }

/** A station's size by rule: the settlement round it (its population, else its kind), else how many platforms it has
 *  (a halt with one, a city station with six or more). */
export function sizeOf(pl: PlaceDef): Town['size'] {
  // the settlement round it where the data says (a skeleton import's hint from OSM's place nodes)
  const st = pl.settlement;
  if (st?.population) return st.population >= 150000 ? 3 : st.population >= 20000 ? 2 : st.population >= 3000 ? 1 : 0;
  if (st) return st.kind === 'city' ? 3 : st.kind === 'town' ? 2 : st.kind === 'suburb' || st.kind === 'village' ? 1 : 0;
  const n = pl.platforms?.length ?? 2;
  return n <= 1 ? 0 : n <= 2 ? 1 : n <= 5 ? 2 : 3;
}
const REACH = [380, 700, 1100, 1700];

/** The towns round the route's stations (townsOf above), those on its rail legs. */
export function townsOf(route: RouteDef): Town[] {
  const out: Town[] = [];
  for (const [id, pl] of Object.entries(route.places)) {
    const on = legAt(route, id); if (!on || on.leg.track.length < 2) continue;
    // (sized from how built up the land round it is where GHSL says, else from its settlement or its platforms; a station
    // with nothing built up near it has no town)
    const data = pl.builtup ? builtupTown(pl.builtup) : undefined; if (data === null) continue;
    const t = new Track(on.leg.track, route.origin), p = t.at(on.at), q = toXZ(pl.lat, pl.lon, route.origin), size = data?.size ?? sizeOf(pl);
    // the place's own point where it's near the line (the station building), else the stop on the track
    const near = Math.hypot(q.x - p.x, q.z - p.z) < 400;
    out.push({ id, name: pl.name, x: near ? q.x : p.x, z: near ? q.z : p.z, reach: data?.reach ?? REACH[size]!, heading: Math.atan2(p.dz, p.dx), size });
  }
  return out;
}

/** A built line as a skeleton import gives it (asSkeleton above), and marked tier 0. */
export function asSkeleton(route: RouteDef): RouteDef {
  const places: Record<string, PlaceDef> = {};
  for (const [id, pl] of Object.entries(route.places)) {
    const { structures: _s, walkable: _w, concourse: _c, ...rest } = pl;
    places[id] = { ...rest, ...(pl.platforms ? { platforms: pl.platforms.map(({ outline: _o, edge: _e, ...p }) => p) } : {}) };
  }
  // only the legs a way rides: a skeleton line is drawn when it's ridden (the corridors round a tiled journey, drawn
  // though not ridden, would be drawn by rule end to end: Stockport's lines to Crewe and Sheffield)
  const ridden = new Set((route.ways ?? []).flatMap(w => [...w.legs, ...(w.replace?.with ?? [])]));
  const legs = route.ways?.length ? route.legs.filter(l => ridden.has(l.id)) : route.legs;
  return { ...route, legs, places, tier: 0 };
}
