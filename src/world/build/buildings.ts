// One rule for what a building is, how many storeys it stands and its roof's shape, for every maker of world squares:
// the tools that build the hosted squares from OpenStreetMap (tools/osm-to-world.mjs, through tsx), the page's squares
// round skeleton lines from the open map's tiles (src/render/tier0/osm.ts) and from Overture (src/render/device/
// overture.ts). Where a building's tags say what it is, they decide; where they don't (the open map's tiles carry no
// building type), its size and shape do. Pure: no DOM, no Three.js, no fetch (docs/streams/world-on-device.md, One world
// builder, step 3).
import type { BuildStyle } from '../../sim/packs.ts';

type Tags = Record<string, string | undefined>;
/** A building's kind (src/render/world/tiles.ts, Kind): t a terrace, s a pair of semis, h a detached house, a flats, m a
 *  mill or warehouse of several storeys, i a shed (industry, a warehouse of one storey), r a shop, c offices, o a tower,
 *  w a church, x a station, p a public building, g a garage or shed, y anything else. */
export type BuildingKind = 't' | 's' | 'h' | 'a' | 'm' | 'i' | 'r' | 'c' | 'o' | 'w' | 'x' | 'p' | 'g' | 'y';
/** A roof's shape (src/render/world/tiles.ts, Roof): f flat, p pitched, h hipped, y a point. */
export type RoofShape = 'f' | 'p' | 'h' | 'y';

/** m a storey. */
export const STOREY = 3;
/** Roof shapes as OpenStreetMap's roof:shape and Overture's roof_shape name them. */
export const ROOF_SHAPE: Record<string, RoofShape> = {
  flat: 'f', skillion: 'f', round: 'f',
  gabled: 'p', gambrel: 'p', saltbox: 'p',
  hipped: 'h', 'half-hipped': 'h', half_hipped: 'h', side_hipped: 'h', 'gabled;hipped': 'h', 'hipped;gabled': 'h', mansard: 'h',
  pyramidal: 'y', dome: 'y', onion: 'y', cone: 'y', spire: 'y',
};

/** OpenStreetMap's building types that are homes, each drawn as a house. */
const HOMES = new Set(['house', 'terrace', 'semidetached_house', 'detached', 'bungalow', 'residential', 'cottage', 'farm']);
const WORSHIP = ['church', 'chapel', 'cathedral', 'mosque', 'synagogue', 'temple', 'religious'];
const SMALL = ['garage', 'garages', 'shed', 'container', 'carport', 'hut', 'kiosk', 'greenhouse', 'conservatory'];
const WORKS = ['industrial', 'warehouse', 'manufacture', 'mill', 'factory', 'storage'];
const MILLISH = /\b(mill|works|warehouse|foundry|brewery)\b/i;
const PUBLIC = ['school', 'hospital', 'university', 'college', 'civic', 'public', 'kindergarten', 'fire_station', 'police', 'library', 'government', 'townhall', 'museum'];
/** Whether the tags say what a building is (not building=yes, nor none). */
const typed = (t: Tags): boolean => !!t.building && t.building !== 'yes';

/** Whether a building is drawn as a house: a home by its tags, else small and shallow. */
export function isHouse(t: Tags, area: number, depth: number): boolean {
  if (typed(t)) return HOMES.has(t.building!);
  return area >= 40 && (area < 160 || (area < 260 && depth < 16));
}

/** A building's kind from its tags, its height (m, walls and roof; NaN where not known), its area (m²) and its outline's
 *  rectangle (w the long side, d the short); a house's kind by its tags, else its shape (the tools join houses into rows
 *  after: rowKinds). */
export function buildingKind(t: Tags, h: number, area: number, w: number, d: number): BuildingKind {
  const type = t.building ?? 'yes', known = Number.isFinite(h) && h > 0;
  if (isHouse(t, area, d)) return type === 'terrace' ? 't' : type === 'semidetached_house' ? 's' : typed(t) ? 'h' : w > d * 2.4 && w > 18 ? 't' : w > 11 ? 's' : 'h';
  if (WORSHIP.includes(type) || t.amenity === 'place_of_worship') return 'w';
  if (['train_station', 'transportation'].includes(type) || t.railway === 'station') return 'x';
  if (SMALL.includes(type) || (!typed(t) && area < 40)) return 'g';
  if (WORKS.includes(type) || MILLISH.test(t.name ?? '') || t.historic === 'mill' || t.man_made === 'works') return known && h >= 9 && t['building:material'] !== 'metal' ? 'm' : 'i';
  if (known && h >= 32) return 'o';
  if (['retail', 'supermarket', 'shop'].includes(type)) return 'r';
  if (['apartments', 'dormitory', 'hotel', 'flats'].includes(type)) return 'a';
  if (['office', 'commercial', 'bank'].includes(type)) return 'c';
  if (PUBLIC.includes(type) || t.amenity === 'school') return 'p';
  if (area > 900 && (!known || h < 12)) return 'i';
  if (!typed(t) && known && h >= 10) return 'a';
  return 'y';
}

/** Storeys for a building whose height nothing gives, by what it is and how big, in the style pack's storeys where it
 *  has them (a home's, a shop's). */
export function storeysByRule(t: Tags, area: number, kind: BuildingKind, style: BuildStyle = {}): number {
  const type = t.building ?? 'yes', home = style.storeys?.home ?? 2, shop = style.storeys?.shop ?? 3;
  if (kind === 't' || kind === 's' || kind === 'h') return type === 'bungalow' ? 1 : home;
  if (kind === 'g' || ['service', 'farm_auxiliary'].includes(type) && area < 200) return 1;
  if (kind === 'i' || ['retail', 'supermarket', 'barn', 'farm_auxiliary'].includes(type)) return area > 2000 ? 3 : 2.5;
  if (kind === 'a') return style.storeys?.flats ?? (area > 800 ? 6 : area > 300 ? 5 : 4);
  if (kind === 'c' || kind === 'p') return area > 1500 ? 4 : 3;
  if (kind === 'w') return 4;
  if (kind === 'x') return 2;
  if (kind === 'm') return 4;
  // anything else: a town's dense blocks taller than a suburb's
  return area > 600 ? shop + 1 : area > 200 ? shop : shop - 1;
}

/** A roof's shape where its tags give none: flat on anything big, tall, deep, unrectangular or flat-topped by survey
 *  (`flatTop`), on sheds and garages; a house pitched, hipped in the style pack's share; anything else hipped when deep,
 *  else pitched. `levels` its storeys; `seed` picks the hips. */
export function roofByRule(kind: BuildingKind, levels: number, d: number, rect: boolean, style: BuildStyle = {}, seed = 0, flatTop = false): RoofShape {
  const home = kind === 't' || kind === 's' || kind === 'h';
  if (!rect || flatTop || levels > 4 || d > 30) return 'f';
  if (home) return kind !== 't' && hash(seed, 1) < (style.hip ?? 0.2) ? 'h' : 'p';
  if (kind === 'g' || kind === 'i' || d > 22) return 'f';
  return d > 14 ? 'h' : 'p';
}

/** Wall colours (src/render/world/tiles.ts): b brick, d dark brick, u buff, r render, s stone, c concrete, g glass, m metal.
 *  Roof colours: l slate, t tile, f felt (a flat roof), m metal. */
const WALL_MAT: Record<string, string> = { stone: 's', sandstone: 's', limestone: 's', granite: 's', concrete: 'c', glass: 'g', metal: 'm', steel: 'm', plaster: 'r', render: 'r', stucco: 'r', wood: 'u', timber_framing: 'r' };
/** A wall's colour from its tags (OpenStreetMap's building:material and building:colour, Overture's facade_material and
 *  facade_color), or null where they say nothing. */
export function wallFromTags(t: Tags, seed = 0): string | null {
  const m = t['building:material'] ?? t.facade_material ?? '', c = (t['building:colour'] ?? t.facade_color ?? '').toLowerCase();
  if (m === 'brick') return hash(seed, 1) < 0.75 ? 'b' : 'd';
  if (WALL_MAT[m]) return WALL_MAT[m]!;
  const x = hex(c);
  return /white|cream|beige|ivory/.test(c) || (x && Math.min(...x) > 190) ? 'r' : null;
}
/** A colour as #rgb or #rrggbb, as [r, g, b] 0 to 255, or null. */
function hex(c: string): [number, number, number] | null {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(c.trim()); if (!m) return null;
  const h = m[1]!.length === 3 ? [...m[1]!].map(d => d + d).join('') : m[1]!;
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
/** A pitched roof's colour from its tags (roof:material and roof:colour, Overture's roof_material and roof_color), or null. */
export function roofFromTags(t: Tags): string | null {
  const m = t['roof:material'] ?? t.roof_material ?? '', c = (t['roof:colour'] ?? t.roof_color ?? '').toLowerCase();
  const x = hex(c), warm = !!x && x[0] > x[2] + 40 && x[0] > 90, grey = !!x && !warm && Math.max(...x) - Math.min(...x) < 40;
  if (m === 'slate' || /grey|gray|black/.test(c) || grey) return 'l';
  if (m === 'roof_tiles' || m === 'tile' || m === 'tiles' || /red|brown|orange/.test(c) || warm) return 't';
  if (m === 'metal' || m === 'copper' || m === 'zinc' || m === 'tin') return 'm';
  return null;
}
const HOME_KINDS = new Set<BuildingKind>(['t', 's', 'h']);
const FARM = ['barn', 'farm_auxiliary', 'cowshed', 'stable', 'sty'];
/** The style pack's key for a building's walls and roof (BuildStyle walls, roofs): home, farm, church, shed, flats, shop. */
export function styleKey(t: Tags, kind: BuildingKind, h: number): string {
  if (HOME_KINDS.has(kind) || kind === 'g') return 'home';
  if (FARM.includes(t.building ?? '')) return 'farm';
  if (kind === 'w') return 'church';
  if (kind === 'i') return 'shed';
  return kind === 'a' || kind === 'o' || kind === 'c' || kind === 'p' || h >= 10 ? 'flats' : 'shop';
}
/** A weighted pick: r in [0, 1) over a letter to weight table, f where there's none. */
export function pickWeighted(set: Record<string, number> | undefined, r: number, f: string): string {
  if (!set) return f;
  const total = Object.values(set).reduce((s, v) => s + v, 0); if (!(total > 0)) return f;
  let acc = 0;
  for (const [k, v] of Object.entries(set)) { acc += v / total; if (r < acc) return k; }
  return f;
}
/** A tall block's walls where the pack gives none (walls.tall): mostly glass and concrete. */
const TALL: Record<string, number> = { g: 55, c: 30, u: 15 };
/** A building of the last few years' walls (newer than the LIDAR): render, cladding, concrete or glass. */
const NEWER: Record<string, number> = { c: 40, r: 30, m: 20, g: 10 };
/** A building's colours: its tags where they say; else a new building's mix (`newer`), a tall block's (over 24 m, not a
 *  home), or the style pack's walls and roofs for its kind; a flat roof felt, or metal on metal walls. `h` its height
 *  (m, NaN where not known), `seed` its own number. */
export function colourByRule(t: Tags, kind: BuildingKind, roof: RoofShape, h: number, style: BuildStyle = {}, seed = 0, newer = false): { wall: string; top: string } {
  const key = styleKey(t, kind, h), home = HOME_KINDS.has(kind);
  const wall = wallFromTags(t, seed) ?? pickWeighted(newer ? NEWER : !home && h > 24 ? style.walls?.tall ?? TALL : style.walls?.[key], hash(seed, 2), kind === 'i' ? 'm' : 'b');
  const m = t['roof:material'] ?? t.roof_material;
  const top = roof === 'f' ? (wall === 'm' || m === 'metal' ? 'm' : 'f')
    : roofFromTags(t) ?? pickWeighted(style.roofs?.[key] ?? style.roofs?.[home ? 'home' : 'shop'] ?? style.roofs?.home, hash(seed, 3), 'l');
  return { wall, top };
}

const hash = (n: number, k: number) => { const s = Math.sin(n * 12.9898 + k * 78.233) * 43758.5453; return s - Math.floor(s); };
