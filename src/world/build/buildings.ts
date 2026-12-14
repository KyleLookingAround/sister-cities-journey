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

const hash = (n: number, k: number) => { const s = Math.sin(n * 12.9898 + k * 78.233) * 43758.5453; return s - Math.floor(s); };
