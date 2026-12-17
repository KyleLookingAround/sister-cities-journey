// Culture packs and tags (docs/decisions/ADR-2026-11-29-packs-and-tags.md): what makes a place feel local (posters,
// graffiti, phrases, newspapers, scarves, shop signs, chimes) as data in packs at three levels, country, region and
// local (src/data/packs/<country>/<region>/<local>.json, a path's parents its broader packs), joined by tags. Pure:
// the packs, the map's spots (src/data/packs/spots/<region>.json, from tools/osm-to-spots.mjs), a point, the date and
// the weather go in; plain choices come out, the same every time.
//   chainAt(packs, at, place)   the packs that cover a point, broadest first (the deepest match at each level)
//   contextAt(...)              a place's tags: from its packs (inherited down the chain), from the map (a stadium
//                               near gives `football`, a canal `canal`...), from the date (`christmas`, `bonfire`,
//                               the season, `matchday`) and the weather (`rain`, `cold`)
//   poolOf(ctx, kind)           the items of a kind whose tags the place has, each weighted, most specific level first
//                               (an item with the same id deeper down replaces the broader one)
//   pickFrom(pool, key)         one, by a stable hash of the key: walls by where they stand (the same graffiti every
//                               journey), posters by the week, newspapers and snippets by the journey's seed
//   decalFor / newspaperFor / snippetsFor / shopFor / kitFor / soundFor   what each consumer asks for
// No Math.random(): every choice is a hash of its key, so the same journey shows the same things.

import type { MetroStyle } from './types.ts';


export interface LatLon { lat: number; lon: number }
/** Where a pack applies: network place ids (an exact match), circles [lat, lon, km], a box [south, west, north, east],
 *  or a coarse outline [lat, lon][] (a country's). */
export interface PackWhere { places?: string[]; around?: [number, number, number][]; box?: [number, number, number, number]; ring?: [number, number][] }
/** One tagged thing in a pack. Its tags must all be among the place's (and none of `not`); `months` [from, to]
 *  inclusive (wrapping over the new year) limits it to part of the year. The rest of its fields are the kind's. */
export interface PackItem {
  kind: string; id?: string; tags?: string[]; not?: string[]; weight?: number; months?: [number, number];
  /** Text fields: a poster's title and lines, a phrase, a masthead and headlines, a snippet, a name. `{band}`,
   *  `{venue}`, `{place}`, `{day}`, `{date}`, `{phrase}`, `{name}` and `{club}` are filled from the packs. */
  text?: string; title?: string; lines?: string[]; headlines?: string[]; name?: string; gloss?: string;
  style?: string; motif?: string; palette?: string[]; colours?: string[]; font?: string; lang?: string;
  /** A decal's size on the wall, m. */
  size?: [number, number];
  /** A club's ground (the spot's name or a note), its season's months and kick-off, for match days. */
  ground?: string; kickoff?: string;
  /** A poster's genre (gig, club, theatre, exhibition, circus, market, travel, comedy, fair, advert, notice, lostcat);
   *  without one it's read from the title by rule (genreOf). */
  genre?: string;
  /** A poster that keeps its own colours whatever style draws it (a notice, a club's). */
  fixed?: boolean;
  /** A poster style (kind `poster-style`): its era, typefaces (title, body), palettes to choose from, the shapes and
   *  motifs its layouts draw with, how its type sits (`case`, `align`) and its surface (`texture`), and the genres it
   *  dresses (none: all). */
  era?: string; fonts?: string[]; palettes?: string[][]; shapes?: string[]; motifs?: string[]; genres?: string[];
  case?: 'upper' | 'lower' | 'title'; align?: 'left' | 'centre'; texture?: string;
  /** A graffiti crew (kind `crew`): its writers' names and its hand (round, sharp, wild); its palette in `palette`. */
  writers?: string[]; hand?: string;
  /** A motif (kind `motif`): vector paths in a box (SVG path data, coloured by palette index or a colour). */
  box?: [number, number]; paths?: MotifPath[];
  note?: string;
}
/** One path of a motif: SVG path data, filled and/or stroked with a palette index (0 main, 1 second, 2 background) or a
 *  colour, its stroke `w` wide in the motif's box. */
export interface MotifPath { d: string; fill?: number | string; stroke?: number | string; w?: number; alpha?: number; rule?: 'evenodd' }
export interface PackDef {
  name: string;
  /** Its language (BCP 47): what the walls and the overheard say; the UI stays the player's. */
  lang?: string;
  where: PackWhere;
  /** Tags every place in it has (`football`, `rain`, `hats`...), inherited by the packs below. */
  tags?: string[];
  /** How much there is on each kind of surface, by use (a share of the slots a surface offers: cutting, bridge,
   *  terrace, wall, hoarding, subway), and what kinds of decal each use draws, weighted; deeper packs override. */
  density?: Record<string, number>;
  uses?: Record<string, Record<string, number>>;
  /** How the paint's density changes with the map's tags round a slot (graffiti thicker by terraces, students and
   *  canals, thinner by heritage), a factor per tag, the most specific pack's for each; `quiet` for a place with none of
   *  them (a village). Posters and hoardings aren't changed. */
  densityBy?: Record<string, number>;
  /** How the country or region builds, for the world drawn by rule round skeleton lines (src/render/tier0/scenery.ts):
   *  deeper packs override it field by field. */
  build?: BuildStyle;
  /** How its metro's underground stations look (src/render/line/tunnels.ts): deeper packs override it field by field. */
  metro?: MetroStyle;
  /** A nudge to the light (src/render/regionlook.ts): `warmth` -1 (the cool north) to 1 (the Languedoc's warm light),
   *  `colour` 0.5 (muted) to 1.5 (vivid) on the crowd's clothes, `haze` how far the air carries (1 a British day, 0.7
   *  the Alps' clear air, 1.2 a hazy south: the fog's distances divided by it), `sun` the sun's strength and `shadow` how
   *  deep its shadows are (1 each a British day; the Languedoc's harder sun, the Alps' deeper shadows); the deepest pack's. */
  grade?: { warmth?: number; colour?: number; haze?: number; sun?: number; shadow?: number };
  /** The best time to travel there, where it isn't what the climate says (src/sim/season.ts): a month and why. */
  best?: { month: number; why: string };
  items: PackItem[];
  note?: string;
}
/** A region's style pack for building by rule: the mix of homes (terraced rows, semis, detached), what walls and roofs
 *  each kind of building takes (the --map-bld-* colour letters of src/render/world/tiles.ts, weighted), how many
 *  storeys, how many roofs are hipped, and the countryside's hedges, woods and hedgerow trees. */
/** What a bridge is built of. */
export type BridgeMat = 'brick' | 'stone' | 'concrete' | 'steel';
/** The grass's palette (the --map-grass-<palette>-* tokens): Atlantic (Britain, Ireland, the Low Countries, Brittany),
 *  continental (northern France to Bavaria), Mediterranean (the Languedoc, Italy's coasts), Alpine (the mountains). */
export type GrassPalette = 'atlantic' | 'continental' | 'mediterranean' | 'alpine';
export interface LandStyle {
  /** Shares of the open farmland: arable (the calendar's crops), vines, orchards and hay meadow; pasture takes the rest. */
  arable?: number; vines?: number; orchards?: number; meadow?: number;
  grass?: GrassPalette;
  /** The soil's token (--map-<name>) where it isn't the brown everywhere else has: South Devon's red (pack
   *  `build.stone.soil`). */
  soil?: string;
}
export interface BuildStyle {
  homes?: { terrace: number; semi: number; detached: number };
  /** Walls by kind (home, shop, flats, church, shed, farm, and tall: a block over 24 m): letter to weight. */
  walls?: Record<string, Record<string, number>>;
  /** Pitched roofs by kind: letter to weight. */
  roofs?: Record<string, Record<string, number>>;
  storeys?: { home?: number; shop?: number; flats?: number };
  /** The share of detached houses and semis with hipped roofs, of a town's middle in flats, of shops with flat roofs. */
  hip?: number; flats?: number; flatShops?: number;
  /** The share of field edges hedged, of fields wooded, and hedgerow trees every so many metres along a hedge. */
  fields?: { hedges?: number; wood?: number; treeEvery?: number; size?: number };
  /** House details (src/render/world/dress.ts): Britain's chimney stacks with rows of pots at the party walls and bay
   *  windows ('stacks', bays true), else a plain chimney and flat fronts, as most of the world builds. */
  chimneys?: 'stacks' | 'plain'; bays?: boolean;
  /** The trees (src/render/buildings.ts): the share that are conifers in the lowlands (more by rule higher up), and the
   *  share of broadleaves that keep their leaves through the winter (holm oak and olive in the south), and the mix of
   *  species in each. The canopy map and
   *  the LIDAR give where trees stand and how tall, not their kind. */
  trees?: { conifer?: number; evergreen?: number;
    /** The broadleaves' mix (oak, beech, ash, birch, poplar, willow: weights; willow also comes by water) and the
     *  conifers' (pine, spruce, larch), src/render/trees.ts, and where the mix comes from. */
    broad?: Record<string, number>; conifers?: Record<string, number>; note?: string };
  /** Moorland (src/render/terrain.ts): the open grass, heather and bracken that take over the ground above a height (m),
   *  where it isn't paved, built on or water: the Pennines and the Peak, Wales, the Scottish uplands. */
  moor?: { above: number };
  /** The local stone (docs/ART.md, Ground): the tokens (--map-<name>) for its crags' and cliffs' rock and its beaches'
   *  sand and its fields' soil, where they aren't the grey-brown, pale gold and brown everywhere else has (Devon's red
   *  sandstone, red sand and red ploughland). */
  stone?: { rock?: string; sand?: string; soil?: string };
  /** The open land (src/sim/land.ts, docs/ART.md): the shares of its farmland that are arable, vines, orchards and hay
   *  meadow (pasture the rest), and its grass's palette. */
  land?: LandStyle;
  /** The boundaries by rule (src/render/world/bounds.ts BoundStyle): field edges by kind (and above a height), gardens'
   *  back fences, dividers and fronts, sheds (and those again by the houses' era: old, between), what a path crossing a boundary with nothing mapped gets (a stile, a kissing gate, a gate or a gap), and what a mapped
   *  fence or wall of no stated kind is. Letters are BoundKind's. */
  bounds?: { field?: Record<string, number>; upland?: { from: number; field: Record<string, number>; wall?: string }; garden?: GardenStyle & { eras?: { old?: GardenStyle; between?: GardenStyle } }; crossing?: Record<string, number>; fence?: string; wall?: string };
  /** The roads' markings (src/render/buildings.ts, the cover painter): a two-way road's centre line as dashes (m of paint,
   *  m of gap), and whether its edges are lined on a main road out of town. Britain's when no pack says. */
  roads?: { centre: [number, number]; edge: boolean };
  /** Bridges (src/render/world/bridges.ts): what a road bridge, a main road's, a footbridge, another railway's and an
   *  aqueduct are built of. */
  bridges?: { road?: BridgeMat; main?: BridgeMat; foot?: BridgeMat; rail?: BridgeMat; water?: BridgeMat };
  /** Level crossings (src/render/line/junctions.ts): the barriers where OSM doesn't say (full across the road, half on the
   *  approach side, or none), the road lights (two red lamps flashing in turn, or one), and whether a St Andrew's cross
   *  stands by the road. */
  crossing?: { barrier?: 'full' | 'half' | 'none'; lights?: 'twin' | 'single'; cross?: boolean };
  /** Colour in the streets (src/render/regionlook.ts, src/render/world/facade.ts, src/render/buildings.ts): the front
   *  doors' four paints, the window frames, the share of buildings with shutters and their two colours, the share of
   *  windows with boxes of flowers in summer and the flowers' two colours, and the share of rendered walls painted and
   *  their colours (the coloured houses of a place known for them, as a local pack's). */
  colour?: { doors?: string[]; frame?: string; shutters?: number; shutterColours?: string[]; boxes?: number; flowers?: string[]; paint?: number; paints?: string[] };
  note?: string;
}

/** Where no pack says otherwise, how a town is built: rendered walls and tiled roofs, mostly detached houses, as most of
 *  Europe builds (Britain's pack gives its brick and slate terraces, the Netherlands' its brick). Without it a country
 *  with no pack yet (Ireland, Greece, Hungary, Spain...) took the drawing's fallbacks, which were Britain's. */
const BASE_BUILD: BuildStyle = {
  homes: { terrace: 0.2, semi: 0.15, detached: 0.65 },
  walls: { home: { r: 70, u: 15, s: 10, b: 5 }, shop: { r: 65, u: 20, c: 15 }, flats: { r: 50, c: 45, u: 5 }, church: { s: 55, r: 45 }, shed: { m: 80, r: 20 }, farm: { r: 50, s: 40, b: 10 } },
  roofs: { home: { t: 85, l: 15 }, shop: { t: 75, l: 25 }, church: { t: 60, l: 40 }, farm: { t: 90, l: 10 } },
  hip: 0.4,
};
/** The style pack at a point: every pack in its chain with one, merged broadest first (the deepest wins field by field),
 *  over BASE_BUILD's homes, walls and roofs. */
export function buildStyleAt(packs: Packs, at: LatLon): BuildStyle {
  const out: BuildStyle = { homes: { ...BASE_BUILD.homes! }, walls: { ...BASE_BUILD.walls }, roofs: { ...BASE_BUILD.roofs }, hip: BASE_BUILD.hip };
  for (const p of chainAt(packs, at)) {
    const b = packs[p]?.build; if (!b) continue;
    for (const [k, v] of Object.entries(b) as [keyof BuildStyle, unknown][]) {
      if (k === 'note') continue;
      (out as Record<string, unknown>)[k] = v && typeof v === 'object' && !Array.isArray(v) ? { ...(out[k] as object | undefined), ...v } : v;
    }
  }
  return out;
}
/** The metro style at a point: every pack in its chain with one, merged broadest first (the deepest wins field by field). */
export function metroStyleAt(packs: Packs, at: LatLon): MetroStyle {
  const out: MetroStyle = {};
  for (const p of chainAt(packs, at)) { const m = packs[p]?.metro; if (m) Object.assign(out, m); }
  return out;
}
/** The grade at a point: the deepest pack's of its chain, field by field. */
export function gradeAt(packs: Packs, at: LatLon): { warmth: number; colour: number; haze: number; sun: number; shadow: number } {
  const out = { warmth: 0, colour: 1, haze: 1, sun: 1, shadow: 1 };
  for (const p of chainAt(packs, at)) { const g = packs[p]?.grade; if (g) Object.assign(out, g); }
  return out;
}
/** A garden's boundaries: kind weights for the back fence, the dividers and the front, and the share with a shed. */
export interface GardenStyle { back?: Record<string, number>; divide?: Record<string, number>; front?: Record<string, number>; shed?: number }
/** Every pack, by its path under src/data/packs/ without `.json` ('gb', 'gb/north-west', ...). */
export type Packs = Record<string, PackDef>;
/** A thing on the map that tags the place round it (tools/osm-to-spots.mjs). */
export interface Spot { tag: string; name?: string; lat: number; lon: number; osm?: string }

/** How far each map tag reaches from its spot, m (the rest: DEFAULT_REACH). */
export const REACH: Record<string, number> = {
  football: 1300, rugby: 1000, cricket: 800, student: 900, canal: 180, river: 250, brewery: 600, wine: 900, market: 450,
  pub: 160, venue: 700, terrace: 140, streetart: 150, legalwall: 120, heritage: 350, museum: 400, church: 200, allotment: 160, park: 250, shopping: 500, chippy: 250,
};
const DEFAULT_REACH = 300;

/** FNV-1a: a stable 32-bit hash of a string. */
export function hash(s: string): number { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
/** A stable value in [0, 1) for a key (mulberry32's mix over its hash). */
export function unit(key: string): number {
  let t = (hash(key) + 0x6D2B79F5) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

const R = 6371000, rad = Math.PI / 180;
/** Metres between two points (equirectangular: fine at these distances). */
export function metres(a: LatLon, b: LatLon): number {
  const x = (b.lon - a.lon) * rad * Math.cos((a.lat + b.lat) / 2 * rad), y = (b.lat - a.lat) * rad;
  return Math.hypot(x, y) * R;
}

/** How well a pack's `where` matches: Infinity for none, else smaller for a tighter match (a place named 0, a circle
 *  its radius in km, a box its size). */
function fit(w: PackWhere, at: LatLon, place?: string): number {
  if (place && w.places?.includes(place)) return 0;
  let best = Infinity;
  for (const [lat, lon, km] of w.around ?? []) if (metres(at, { lat, lon }) <= km * 1000) best = Math.min(best, km);
  if (w.box) { const [s, wst, n, e] = w.box; if (at.lat >= s && at.lat <= n && at.lon >= wst && at.lon <= e) best = Math.min(best, Math.max(n - s, e - wst) * 111); }
  if (w.ring && w.ring.length > 2 && inRing(w.ring, at)) {
    const la = w.ring.map(p => p[0]), lo = w.ring.map(p => p[1]);
    best = Math.min(best, Math.max(Math.max(...la) - Math.min(...la), Math.max(...lo) - Math.min(...lo)) * 111);
  }
  return best;
}
function inRing(ring: [number, number][], p: LatLon): boolean {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ai, oi] = ring[i]!, [aj, oj] = ring[j]!;
    if ((ai > p.lat) !== (aj > p.lat) && p.lon < (oj - oi) * (p.lat - ai) / (aj - ai) + oi) c = !c;
  }
  return c;
}
const parentOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');

/** The packs that cover a point (or a network place), broadest first: a country, then at each level down the child
 *  that matches best, as deep as the packs go. */
export function chainAt(packs: Packs, at: LatLon, place?: string): string[] {
  const kids = (parent: string) => Object.keys(packs).filter(p => parentOf(p) === parent).sort();
  const chain: string[] = [];
  let level = kids('');
  for (;;) {
    let best: string | null = null, bestFit = Infinity;
    for (const p of level) { const f = fit(packs[p]!.where, at, place); if (f < bestFit) { bestFit = f; best = p; } }
    if (!best) break;
    chain.push(best); level = kids(best);
  }
  return chain;
}

/** A pack's entry in the packs' index (tools/packs-index.mjs): the box its `where` covers, null for places alone. */
export interface PackIndexEntry { box: [number, number, number, number] | null; places?: string[] }
/** Degrees round each stretch between stops that a pack's box may lie in and still count (the line between stops
 *  bends; about 30 km). */
export const PACK_MARGIN = 0.3;

/** The packs of an index that a journey's places (in order) meet: by a place it names, or its box against each
 *  stretch between stops widened by PACK_MARGIN. A pack it doesn't meet can't win at any point of the journey (chainAt
 *  picks the best fit of those that cover a point), so the page fetches only these (src/app/packs.ts). */
export function packsMeeting(index: Record<string, PackIndexEntry>, places: Record<string, LatLon>): string[] {
  const ids = Object.keys(places), pts = ids.map(id => places[id]!), m = PACK_MARGIN;
  const boxes = pts.map((p, i) => { const q = pts[i + 1] ?? p; return [Math.min(p.lat, q.lat) - m, Math.min(p.lon, q.lon) - m, Math.max(p.lat, q.lat) + m, Math.max(p.lon, q.lon) + m] as const; });
  return Object.entries(index).filter(([, e]) => e.places?.some(id => ids.includes(id))
    || (e.box !== null && boxes.some(([s, w, n, x]) => e.box![0] <= n && e.box![2] >= s && e.box![1] <= x && e.box![3] >= w))).map(([k]) => k);
}

/** A place's context: its packs, tags, the names behind its map tags, and its language. */
export interface Context {
  chain: string[];
  tags: Set<string>;
  /** The map's names for each tag near the point, nearest first (venues, pubs, grounds, rivers: real places as text). */
  names: Record<string, string[]>;
  lang: string;
  /** The date (ISO) and the day of the week (0 Sunday), for filling in posters. */
  date: string; weekday: number;
  /** Where it is, for what's chosen by area (a crew's ground). */
  at?: LatLon;
}
/** The weather as the tags read it (src/sim/weather.ts's Weather satisfies it). */
export interface WeatherLike { kind: string; temp: number; frost?: boolean }

/** The tags the map gives a point: each spot's tag within its reach, with the names, nearest first. */
export function mapTags(spots: readonly Spot[], at: LatLon, extra: readonly string[] = []): { tags: Set<string>; names: Record<string, string[]> } {
  const found = new Map<string, [number, string | undefined][]>();
  for (const s of spots) {
    const reach = REACH[s.tag] ?? DEFAULT_REACH;
    if (Math.abs(s.lat - at.lat) * 111320 > reach) continue;
    const d = metres(at, s); if (d > reach) continue;
    const l = found.get(s.tag) ?? []; l.push([d, s.name]); found.set(s.tag, l);
  }
  const names: Record<string, string[]> = {};
  for (const [tag, l] of found) names[tag] = [...new Set(l.sort((a, b) => a[0] - b[0]).map(x => x[1]).filter((x): x is string => !!x))];
  return { tags: new Set([...found.keys(), ...extra]), names };
}

/** The tags of the date: the season, the weekday, Christmas (mid-November to Twelfth Night), bonfire night (the
 *  fortnight round 5 November), the football season (August to May), the weekend. */
export function dateTags(date: string): string[] {
  const d = new Date(date + 'T12:00:00Z'), m = d.getUTCMonth() + 1, day = d.getUTCDate(), wd = d.getUTCDay();
  const out = [m === 12 || m <= 2 ? 'winter' : m <= 5 ? 'spring' : m <= 8 ? 'summer' : 'autumn'];
  if ((m === 11 && day >= 14) || m === 12 || (m === 1 && day <= 6)) out.push('christmas');
  if ((m === 10 && day >= 25) || (m === 11 && day <= 7)) out.push('bonfire');
  if (m >= 8 || m <= 5) out.push('season');
  out.push(['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][wd]!);
  if (wd === 0 || wd === 6) out.push('weekend');
  return out;
}
/** The tags of the weather. */
export function weatherTags(w: WeatherLike | null | undefined): string[] {
  if (!w) return [];
  const out: string[] = [];
  if (w.kind === 'rain' || w.kind === 'drizzle') out.push('rain', 'wet');
  if (w.kind === 'fog') out.push('fog');
  if (w.kind === 'clear' || w.kind === 'fair') out.push('dry');
  if (w.temp <= 6 || w.frost) out.push('cold');
  return out;
}

/** A point's context from the packs, the map, the date and the weather; `extra` adds the surface's own tags (a
 *  cutting, a station, the back of a terrace) for this one choice. A football tag on a Saturday in the season makes
 *  a match day. */
export function contextAt(packs: Packs, spots: readonly Spot[], at: LatLon, o: { place?: string; date: string; weather?: WeatherLike | null; extra?: readonly string[] }): Context {
  const chain = chainAt(packs, at, o.place), map = mapTags(spots, at, o.extra);
  const tags = new Set<string>(map.tags);
  let lang = 'en-GB';
  for (const p of chain) { const pk = packs[p]!; for (const t of pk.tags ?? []) tags.add(t); if (pk.lang) lang = pk.lang; }
  for (const t of dateTags(o.date)) tags.add(t);
  for (const t of weatherTags(o.weather)) tags.add(t);
  if (tags.has('football') && tags.has('season') && tags.has('saturday')) tags.add('matchday');
  return { chain, tags, names: map.names, lang, date: o.date, weekday: new Date(o.date + 'T12:00:00Z').getUTCDay(), at };
}

/** An item with its weight in a pool, and the depth of the pack it came from. */
export interface Weighted { item: PackItem; w: number; depth: number }
/** How much more an item from one level deeper weighs, and an item for each tag of the place it names. */
const LEVEL = 2.5, MATCH = 1.8;

const inMonths = (m: number, r?: [number, number]) => !r || (r[0] <= r[1] ? m >= r[0] && m <= r[1] : m >= r[0] || m <= r[1]);
/** The items of a kind the place can show: all their tags among its tags, none of their `not`, in their months;
 *  an item replaced by one with the same id deeper down; weighted by its weight, its level and its tags. */
export function poolOf(packs: Packs, ctx: Context, kind: string): Weighted[] {
  const month = Number(ctx.date.slice(5, 7));
  const byId = new Map<string, Weighted>(), out: Weighted[] = [];
  ctx.chain.forEach((p, depth) => {
    for (const item of packs[p]?.items ?? []) {
      if (item.kind !== kind || !inMonths(month, item.months)) continue;
      if (item.tags?.some(t => !ctx.tags.has(t)) || item.not?.some(t => ctx.tags.has(t))) continue;
      const wi: Weighted = { item, depth, w: (item.weight ?? 1) * LEVEL ** depth * MATCH ** (item.tags?.length ?? 0) };
      if (item.id) byId.set(item.id, wi); else out.push(wi);
    }
  });
  return [...out, ...byId.values()];
}
/** One item from a pool, by the key's hash; null for an empty pool. */
export function pickFrom(pool: readonly Weighted[], key: string): PackItem | null {
  if (!pool.length) return null;
  let sum = 0; for (const p of pool) sum += p.w;
  let r = unit(key) * sum;
  for (const p of pool) { r -= p.w; if (r < 0) return p.item; }
  return pool[pool.length - 1]!.item;
}
/** The same for a weighted map of names ({ graffiti: 5, phrase: 1 }). */
export function pickKey(weights: Record<string, number> | undefined, key: string): string | null {
  const e = Object.entries(weights ?? {}).filter(([, w]) => w > 0); if (!e.length) return null;
  let sum = 0; for (const [, w] of e) sum += w;
  let r = unit(key) * sum; for (const [k, w] of e) { r -= w; if (r < 0) return k; }
  return e[e.length - 1]![0];
}
/** A pack setting, the most specific pack's that has it. */
function setting<K extends 'density' | 'uses'>(packs: Packs, ctx: Context, k: K, name: string): NonNullable<PackDef[K]>[string] | undefined {
  for (let i = ctx.chain.length - 1; i >= 0; i--) { const v = packs[ctx.chain[i]!]?.[k]?.[name]; if (v !== undefined) return v as NonNullable<PackDef[K]>[string]; }
  return undefined;
}

/** A pack setting's map merged down the chain, the most specific pack's value for each key. */
function merged(packs: Packs, ctx: Context, k: 'densityBy'): Record<string, number> {
  const out: Record<string, number> = {}; for (const p of ctx.chain) Object.assign(out, packs[p]?.[k] ?? {}); return out;
}
/** The factor on a paint surface's density from the map's tags round it (densityBy): the product of the tags it has,
 *  `quiet` where it has none of them, kept between 0.2 and 2. */
export function busyness(packs: Packs, ctx: Context): number {
  const by = merged(packs, ctx, 'densityBy'); let f = 1, any = false;
  for (const [t, v] of Object.entries(by)) if (t !== 'quiet' && ctx.tags.has(t)) { f *= v; any = true; }
  if (!any && by.quiet !== undefined) f = by.quiet;
  return Math.max(0.2, Math.min(2, f));
}

const DAYS = { 'en': ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], 'de': ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'], 'fr': ['dim', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam'] } as Record<string, string[]>;
const MONTHS = { 'en': ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], 'de': ['Jan', 'Feb', 'März', 'Apr', 'Mai', 'Juni', 'Juli', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'], 'fr': ['janv', 'févr', 'mars', 'avr', 'mai', 'juin', 'juil', 'août', 'sept', 'oct', 'nov', 'déc'] } as Record<string, string[]>;

/** A template's {slots} filled from the packs and the map, by the key: a band, a venue (the map's real ones near,
 *  else the packs'), the place, a date a few days to a few weeks after the journey's, a phrase, a name, a club. */
export function fill(packs: Packs, ctx: Context, text: string, key: string): string {
  const lg = ctx.lang.slice(0, 2), days = DAYS[lg] ?? DAYS.en!, months = MONTHS[lg] ?? MONTHS.en!;
  let n = 0;
  return text.replace(/\{(\w+)\}/g, (whole, slot: string) => {
    const k = `${key}:${slot}:${n++}`;
    if (slot === 'date' || slot === 'day') {
      const d = new Date(ctx.date + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 3 + Math.floor(unit(k) * 40));
      return slot === 'day' ? days[d.getUTCDay()]! : lg === 'en' ? `${days[d.getUTCDay()]} ${d.getUTCDate()} ${months[d.getUTCMonth()]}` : `${days[d.getUTCDay()]} ${d.getUTCDate()}. ${months[d.getUTCMonth()]}`;
    }
    if (slot === 'place') return packs[ctx.chain[ctx.chain.length - 1] ?? '']?.name ?? '';
    if (slot === 'writer' || slot === 'crew') { const c = crewFor(packs, ctx, key); return c ? slot === 'crew' ? c.name : c.writer : ''; }
    if (slot === 'dest') return travelFor(packs, ctx, key)?.name ?? '';
    if (slot === 'venue') {
      const mapped = [...(ctx.names.venue ?? []), ...(ctx.names.pub ?? []).slice(0, 2)];
      if (mapped.length && unit(k + ':m') < 0.6) return mapped[Math.floor(unit(k) * mapped.length)]!;
    }
    const kind = slot === 'venue' ? 'venue' : slot === 'band' ? 'band' : slot === 'phrase' ? 'phrase' : slot === 'club' ? 'club' : slot === 'name' ? 'name' : null;
    // any other map tag's names: {park}, {river}, {market}, {heritage}, {pub}...
    if (!kind) { const ns = ctx.names[slot]; return ns?.length ? ns[Math.floor(unit(k) * Math.min(3, ns.length))]! : whole; }
    const it = pickFrom(poolOf(packs, ctx, kind), k);
    return it ? it.name ?? it.text ?? '' : '';
  });
}

/** The crew whose ground a point is on, and one of its writers: crews are a city's (its packs'), each holding a patch
 *  of about 1.5 km by a hash of the patch, so the same few names repeat along a line as real writers' do; a third of
 *  slots draw any crew of the pool. */
export function crewFor(packs: Packs, ctx: Context, key: string): { name: string; writer: string; palette: string[]; hand: string } | null {
  const pool = poolOf(packs, ctx, 'crew'); if (!pool.length) return null;
  const patch = ctx.at ? `${Math.round(ctx.at.lat * 75)},${Math.round(ctx.at.lon * 45)}` : '';
  const it = pickFrom(pool, unit(key + ':roam') < 0.34 || !patch ? key + ':crew' : `crew:${patch}`); if (!it) return null;
  const ws = it.writers?.length ? it.writers : [it.name ?? ''];
  // the crew's first writers paint most (a regular can learn to spot them)
  const r = unit(key + ':writer'), i = Math.min(ws.length - 1, Math.floor(r * r * ws.length));
  return { name: it.name ?? '', writer: ws[i]!, palette: it.palette ?? [], hand: it.hand ?? 'round' };
}

/** A destination for a travel poster: one of the country's places with a `travel` item in its packs (Blackpool's
 *  tower, the viaduct over Stockport, the Albula's viaducts), never the place itself, by the key. */
export function travelFor(packs: Packs, ctx: Context, key: string): PackItem | null {
  const country = ctx.chain[0], here = ctx.chain[ctx.chain.length - 1];
  const all: Weighted[] = [];
  for (const [path, p] of Object.entries(packs)) {
    if (!country || (path !== country && !path.startsWith(country + '/')) || path === here) continue;
    for (const item of p.items) if (item.kind === 'travel') all.push({ item, w: item.weight ?? 1, depth: 0 });
  }
  return pickFrom(all, key + ':dest');
}

/** A poster's genre: its own, else by its style (gig, advert, notice), else read from its title by rule in the
 *  packs' languages; an event that's none of these is an `event`. */
export function genreOf(item: PackItem): string {
  if (item.genre) return item.genre;
  if (item.kind === 'notice') return 'notice';
  if (item.style === 'gig' || item.style === 'advert') return item.style;
  const t = `${item.title ?? ''} ${item.text ?? ''}`.toLowerCase();
  for (const [g, re] of GENRES) if (re.test(t)) return g;
  return 'event';
}
const GENRES: [string, RegExp][] = [
  ['lostcat', /\b(lost|missing|vermisst|perdu)\b/],
  ['circus', /circus|zirkus|cirque|circo/],
  ['theatre', /theat|théâtre|panto|opera|oper\b|ballet|musical|schauspiel|bühne|kabarett|cabaret/],
  ['exhibition', /exhibit|ausstellung|expo|museum|musée|gallery|galerie|kunst|art\b|vernissage/],
  ['market', /market|markt|marché|mercat|boot sale|flohmarkt|brocante|vide-grenier|farmers/],
  ['club', /\bclub|\bdj\b|night|nacht|soirée|disco|rave|techno|party|ball\b/],
  ['comedy', /comedy|stand-up|comédie|lach/],
  ['fair', /fair|kirchweih|kerwa|kärwa|fête|feria|festival|fest\b|volksfest|carnival|fasching|fireworks|feuerwerk|bonfire|parade/],
  ['quiz', /quiz/],
  ['film', /cinema|kino|film|ciné/],
  ['sport', /match|kick-off|anstoß|derby|race|marathon|run\b|lauf/],
];

/** The poster style a slot takes: the packs' `poster-style` items for its genre (by country, region and era), by the key. */
export function posterStyleFor(packs: Packs, ctx: Context, genre: string, key: string): PackItem | null {
  const pool = poolOf(packs, ctx, 'poster-style').filter(p => !p.item.genres?.length || p.item.genres.includes(genre));
  return pickFrom(pool, key + ':style');
}

/** How a poster is designed: its genre and the style it's drawn in (typefaces, shapes, motifs, the way its type sits,
 *  its era and surface), chosen by rule (src/render/art/posters.ts draws it). */
export interface Design { genre: string; style: string; era: string; fonts: string[]; shapes: string[]; motifs: string[]; case: string; align: string; texture: string }

/** What a consumer draws on a surface: a poster, a piece of graffiti, a mural, a painted phrase or a sticker; its text
 *  (filled), its style and motif for the drawing, its colours, its size on the wall (m), and the item it came from. */
export interface Decal {
  kind: string; style: string; lines: string[]; palette: string[]; motif: string | null; size: [number, number]; id: string; lang: string;
  /** A poster's design (its genre and style); a graffiti piece's crew hand. */
  design?: Design; hand?: string;
  /** What a compound decal is painted from (a Litfaßsäule's posters round it). */
  parts?: Decal[];
}
const SIZES: Record<string, [number, number]> = { poster: [1.0, 1.5], graffiti: [2.4, 1.0], mural: [4, 2.4], phrase: [2.2, 0.6], sticker: [0.3, 0.3], billboard: [6, 3] };

/** A decal for a surface: `use` is the kind of surface (cutting, bridge, terrace, wall, hoarding, subway), whose
 *  pack settings say how likely a slot is to have one (density) and which kinds it draws (uses); `key` is the slot's
 *  own (where it stands, and for posters the week). Null where the slot stays bare. */
export function decalFor(packs: Packs, ctx: Context, use: string, key: string, near = 1): Decal | null {
  const paint = PAINTED.includes(use);
  // `near`: how much likelier a slot close to the line is to carry something (the view's rule: what's seen up close
  // carries the art), kept under 0.85
  const base = (setting(packs, ctx, 'density', use) ?? 0) * (paint ? busyness(packs, ctx) : 1);
  const density = near > 1 ? Math.max(base, Math.min(0.85, base * near)) : base;
  if (unit(key + ':on') >= density) return null;
  const kind = pickKey(setting(packs, ctx, 'uses', use), key + ':kind'); if (!kind) return null;
  // paint changes with time: about a third of painted slots are repainted each quarter (their choice keyed by it), and
  // now and then one is buffed, a patch of grey roller over what was there
  if (paint && (kind === 'graffiti' || kind === 'mural')) {
    const q = quarterOf(ctx.date);
    if (unit(key + ':cadence') < 0.34) key = `${key}:q${q}`;
    if (kind === 'graffiti' && unit(`${key}:buff:${q}`) < 0.1) return buffDecal(key);
  }
  const item = pickFrom(poolOf(packs, ctx, kind), key + ':item'); if (!item) return null;
  if (item.style === 'club') {
    // the colours of the club whose ground is nearest (the map's name for it), else the packs' likeliest
    const clubs = poolOf(packs, ctx, 'club'), near = ctx.names.football ?? [];
    const club = clubs.find(c => near.some(n => c.item.ground && n.includes(c.item.ground)))?.item ?? pickFrom(clubs, key + ':club');
    if (!club?.colours?.length) return null;
    return { kind, style: 'club', lines: [(club.name ?? '').toUpperCase()], palette: club.colours, motif: null, size: item.size ?? [3, 1], id: `club:${club.name}`, lang: ctx.lang };
  }
  if (kind === 'poster' || kind === 'billboard' || kind === 'notice') return posterDecal(packs, ctx, kind, item, key);
  const lines = [item.title, ...(item.lines ?? []), item.text].filter((x): x is string => !!x).map((t, i) => fill(packs, ctx, t, `${key}:${i}`));
  let palette = item.palette ?? [], hand: string | undefined;
  if (kind === 'graffiti' && /\{(writer|crew)\}/.test(`${item.text ?? ''}${item.title ?? ''}`)) {
    // a crew's writer: the crew's colours where the item has none, its hand
    const c = crewFor(packs, ctx, `${key}:0`); if (c) { if (!palette.length) palette = c.palette; hand = c.hand; }
  }
  return { kind, style: item.style ?? kind, lines, palette, motif: item.motif ?? null, size: item.size ?? SIZES[kind] ?? [1, 1], id: item.id ?? `${kind}:${item.title ?? item.text ?? item.style ?? ''}`, lang: item.lang ?? ctx.lang, ...(hand ? { hand } : {}) };
}
/** The surfaces that are painted (graffiti, murals, phrases), whose density follows the map's tags. */
const PAINTED = ['cutting', 'bridge', 'terrace', 'wall', 'gable', 'subway'];
/** The quarter of the year a date is in, counted from 2000 (what changes paint). */
const quarterOf = (date: string) => (Number(date.slice(0, 4)) - 2000) * 4 + Math.floor((Number(date.slice(5, 7)) - 1) / 3);
/** A buffed patch: grey roller paint over a tag, its shade by the key. */
function buffDecal(key: string): Decal {
  const greys = ['#8d8a84', '#9a958c', '#7f817f'], g = greys[Math.floor(unit(key + ':grey') * greys.length)]!, sizes: [number, number][] = [[1.8, 0.9], [2.6, 1.2], [3.2, 1.5]];
  return { kind: 'graffiti', style: 'buff', lines: [], palette: [g], motif: null, size: sizes[Math.floor(unit(key + ':bs') * sizes.length)]!, id: 'buff:' + g, lang: '' };
}
/** A poster, billboard or notice: its genre, its style from the packs (whose palettes it takes, unless it's a notice or
 *  the item has `fixed` colours), its text filled; a travel poster's destination from the country's packs. */
function posterDecal(packs: Packs, ctx: Context, kind: string, item: PackItem, key: string): Decal | null {
  const genre = genreOf(item);
  let lines = [item.title, ...(item.lines ?? []), item.text].filter((x): x is string => !!x).map((t, i) => fill(packs, ctx, t, `${key}:${i}`));
  let motif = item.motif ?? null, palette = item.palette ?? [];
  if (genre === 'travel') {
    const dest = travelFor(packs, ctx, key); if (!dest) return null;
    // its name, the poster's own line ("by train"), the destination's tagline
    lines = [dest.name ?? '', ...(item.lines ?? []).map((t, i) => fill(packs, ctx, t, `${key}:t${i}`)), ...(dest.text ? [dest.text] : [])].filter(Boolean);
    motif = dest.motif ?? motif; if (dest.palette?.length) palette = dest.palette;
  }
  const st = genre === 'notice' ? null : posterStyleFor(packs, ctx, genre, key);
  if (st?.palettes?.length && genre !== 'travel' && !item.fixed) palette = st.palettes[Math.floor(unit(key + ':pal') * st.palettes.length)]!;
  const design: Design = {
    genre, style: st?.id ?? 'plain', era: st?.era ?? 'modern', fonts: st?.fonts ?? [], shapes: st?.shapes ?? [], motifs: st?.motifs ?? [],
    case: st?.case ?? 'title', align: st?.align ?? 'centre', texture: st?.texture ?? 'paper',
  };
  return { kind, style: item.style ?? genre, lines, palette, motif, size: item.size ?? SIZES[kind] ?? [1, 1], id: item.id ?? `${kind}:${item.title ?? item.text ?? ''}`, lang: item.lang ?? ctx.lang, design };
}

/** A newspaper left on a seat: its masthead, a headline and its colours, by the journey's key. */
export function newspaperFor(packs: Packs, ctx: Context, key: string): { masthead: string; headline: string; palette: string[] } | null {
  const it = pickFrom(poolOf(packs, ctx, 'newspaper'), key); if (!it) return null;
  const hs = it.headlines ?? [];
  const head = hs.length ? fill(packs, ctx, hs[Math.floor(unit(key + ':h') * hs.length)]!, key + ':hl') : '';
  return { masthead: fill(packs, ctx, it.name ?? it.title ?? '', key + ':m'), headline: head, palette: it.palette ?? [] };
}

/** Overheard in the carriage: `n` snippets in the local phrasing, by the key, each different where the pool allows. */
export function snippetsFor(packs: Packs, ctx: Context, key: string, n: number): { text: string; gloss?: string }[] {
  const pool = poolOf(packs, ctx, 'snippet'), out: { text: string; gloss?: string }[] = [], used = new Set<PackItem>();
  for (let i = 0; i < n * 4 && out.length < n && used.size < pool.length; i++) {
    const it = pickFrom(pool, `${key}:${i}`); if (!it || used.has(it)) continue; used.add(it);
    out.push({ text: fill(packs, ctx, it.text ?? '', `${key}:${i}`), ...(it.gloss ? { gloss: it.gloss } : {}) });
  }
  return out;
}

/** A shop's sign where the map gives no name: a name and a style (colours, typeface) from the packs, by its key. */
export function shopFor(packs: Packs, ctx: Context, key: string, type?: string): { name: string; style: string; palette: string[]; font: string } | null {
  const pool = poolOf(packs, ctx, 'shop'), typed = type ? pool.filter(p => p.item.style === type) : pool;
  const it = pickFrom(typed.length ? typed : pool, key); if (!it) return null;
  return { name: fill(packs, ctx, it.name ?? '', key), style: it.style ?? 'shop', palette: it.palette ?? [], font: it.font ?? 'sans-serif' };
}

/** The club a crowd near here supports on a match day: its name and colours (a scarf's two); null off match days. */
export function kitFor(packs: Packs, ctx: Context, key: string): { name: string; colours: string[] } | null {
  if (!ctx.tags.has('matchday')) return null;
  const it = pickFrom(poolOf(packs, ctx, 'club'), key); if (!it?.colours?.length) return null;
  return { name: it.name ?? '', colours: it.colours };
}

/** A sound's description for the sound layer (a chime, a siren, bells): the packs' item, for a hook to play. */
export function soundFor(packs: Packs, ctx: Context, kind: 'chime' | 'siren' | 'bells', key = kind): PackItem | null {
  return pickFrom(poolOf(packs, ctx, kind), key);
}

/** The ISO week of a date, for things that change weekly (the posters on a hoarding). */
export function weekOf(date: string): number { return Math.floor(Date.parse(date + 'T12:00:00Z') / (7 * 86400000)); }

/** A home match a journey's crowd may be going to: on a Saturday in the season, a club of the packs round the place
 *  (the journey's end) whose turn it is at home that week, by a hash of the week and the club (illustrative, not a
 *  fixture list); its kick-off, ground and colours. Null on other days, or when no club is at home. */
export function matchFor(packs: Packs, ctx: Context): { club: string; colours: string[]; kickoff: string; ground: string; date: string } | null {
  if (!ctx.tags.has('season') || !ctx.tags.has('saturday')) return null;
  const week = weekOf(ctx.date);
  const home = poolOf(packs, ctx, 'club').filter(c => c.item.colours?.length && unit(`home:${c.item.id ?? c.item.name}:${week}`) < 0.5);
  const it = pickFrom(home, `match:${week}`); if (!it) return null;
  return { club: it.name ?? '', colours: it.colours ?? [], kickoff: it.kickoff ?? '15:00', ground: it.ground ?? '', date: ctx.date };
}
