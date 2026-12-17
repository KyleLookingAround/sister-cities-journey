// The world's shared rule tables: what a map's tag means in a world square, the one place both the tools that build the
// hosted squares (tools/osm-to-world.mjs and its passes, through tsx) and the page that builds the rest
// (src/render/tier0/osm.ts, src/render/device/overture.ts) read it from (docs/streams/world-on-device.md, One world
// builder, step 2). Pure: no DOM, no Three.js, no fetch, so a worker and the tools run it as the page does. Where the
// tools' tables and the page's disagreed, the page's won (the newer rules; the coordinator, 13 December 2026).

/** A barrier's kind from OpenStreetMap's tags (the B lines' letters, BoundKind in src/render/world/bounds.ts), or
 *  null for none drawn: h a hedge, e a hedge bank, d a dry-stone wall, s stone, b brick, n rendered, r retaining, w a
 *  wall of the region's kind; p close-board, f post-and-wire, c chain-link, i railings, l post-and-rail, j picket, g a
 *  fence of the region's kind. Guard rails, kerbs, gates and the like are left out. */
export function barrierKind(t: Record<string, string | undefined>): string | null {
  const b = t.barrier, mat = t.material ?? '', ft = t.fence_type ?? '', wall = t.wall ?? '';
  if (b === 'hedge') return 'h';
  if (b === 'hedge_bank') return 'e';
  if (b === 'retaining_wall') return 'r';
  if (b === 'city_wall') return 's';
  if (b === 'wall') {
    if (wall === 'dry_stone' || /dry_?stone/.test(mat)) return 'd';
    if (wall === 'brick' || mat === 'brick') return 'b';
    if (['stone', 'flint', 'pebblestone', 'gabion', 'castle_wall'].includes(wall) || ['stone', 'sandstone', 'limestone', 'granite', 'flint'].includes(mat)) return 's';
    if (['concrete', 'plaster', 'render'].includes(mat) || wall === 'concrete' || wall === 'jersey_barrier') return 'n';
    return 'w';
  }
  if (b === 'fence') {
    if (/wire|barbed|electric|pole|string/.test(ft)) return 'f';
    if (/chain|mesh|metal$|security|netting|grid|welded/.test(ft) || (mat === 'metal' && !/bar|rail/.test(ft))) return 'c';
    if (/railing|bars|metal_bars/.test(ft)) return 'i';
    if (/split_rail|rail|paling|post_and_rail/.test(ft)) return 'l';
    if (/board|panel|wood|privacy|close|palisade|hurdle|slat/.test(ft) || mat === 'wood') return 'p';
    if (/picket|lattice/.test(ft)) return 'j';
    return 'g';
  }
  return null;
}
/** Each boundary kind's usual height, m. */
export const BOUND_H: Record<string, number> = { h: 1.8, e: 2.6, d: 1.2, s: 1.3, b: 1.6, n: 1.7, r: 1.2, w: 1.5, p: 1.8, j: 1.0, l: 1.2, f: 1.2, c: 1.8, i: 1.2, k: 1.8, g: 1.4 };
/** A barrier's height: its tag's where that's believable (0.3 to 6 m), else its kind's. */
export const barrierHeight = (t: Record<string, string | undefined>, kind: string): number => { const v = parseFloat(t.height ?? ''); return v >= 0.3 && v <= 6 ? v : BOUND_H[kind] ?? 1.5; };

/** Ground cover classes (the --map-cover-* tokens): p park and grass, h pitches, f fields, w woods, s scrub and wetland,
 *  a water, y paved yards, c car parks, b bare ground and quarries, e greenfield, g cemeteries and allotments, n sand and
 *  shingle, rock, and where the map says what a field holds V vineyards, O orchards, M hay meadows, H heath and moor. */
/** The order a square's areas are painted in: the big first, so a park's pond or a yard's car park draws over it, then
 *  the map's water over every land cover (a field, a wood or a wetland whose outline the map runs into a lake or a
 *  lagoon is clipped by the water: the Venetian lagoon is a lake under a wetland as big as it, with fields reaching into
 *  it, and drawn the other way round it read as fields), and roads (r) last. */
export function coverOrder(a: { cls: string; a: number }, b: { cls: string; a: number }): number {
  const rank = (c: { cls: string }) => c.cls === 'r' ? 2 : c.cls === 'a' ? 1 : 0;
  return rank(a) - rank(b) || b.a - a.a;
}
/** OpenStreetMap's areas, by their tags, the first that matches winning. */
export const OSM_AREA: [(t: Record<string, string | undefined>) => boolean, string][] = [
  [t => t.amenity === 'parking' || t.parking === 'surface', 'c'],
  // (a tidal flat as water: the tide isn't kept, and from the line a lagoon's or a bay's flats read as the water over
  // them, the Venetian lagoon's velme as the lagoon; a salt marsh, grown over, stays scrub)
  [t => t.natural === 'water' || t.waterway === 'riverbank' || ['reservoir', 'basin'].includes(t.landuse ?? '') || t.leisure === 'swimming_pool' || (t.natural === 'wetland' && t.wetland === 'tidalflat'), 'a'],
  [t => ['pitch', 'track', 'sports_centre', 'stadium'].includes(t.leisure ?? ''), 'h'],
  [t => ['brownfield', 'construction', 'landfill', 'quarry'].includes(t.landuse ?? ''), 'b'],
  [t => t.landuse === 'greenfield', 'e'],
  [t => t.landuse === 'forest' || t.natural === 'wood', 'w'],
  [t => t.landuse === 'vineyard', 'V'],
  [t => t.landuse === 'orchard', 'O'],
  [t => t.landuse === 'meadow', 'M'],
  [t => ['heath', 'moor', 'fell'].includes(t.natural ?? ''), 'H'],
  [t => t.natural === 'scrub' || t.natural === 'wetland', 's'],
  [t => ['sand', 'beach', 'shingle'].includes(t.natural ?? ''), 'n'],
  [t => ['bare_rock', 'scree', 'rock'].includes(t.natural ?? ''), 'rock'],
  [t => ['cemetery', 'allotments'].includes(t.landuse ?? '') || t.amenity === 'grave_yard', 'g'],
  [t => t.landuse === 'farmland', 'f'],
  [t => ['park', 'garden', 'recreation_ground', 'golf_course', 'common', 'nature_reserve', 'playground'].includes(t.leisure ?? '') || ['grass', 'village_green', 'recreation_ground'].includes(t.landuse ?? '') || t.natural === 'grassland', 'p'],
  [t => ['industrial', 'commercial', 'retail', 'garages', 'farmyard', 'depot'].includes(t.landuse ?? ''), 'y'],
];
/** OpenMapTiles' landcover subclasses and classes (the subclass first, where it says what a field holds). */
export const OMT_LANDCOVER: Record<string, string> = { tidalflat: 'a', wood: 'w', forest: 'w', grass: 'p', farmland: 'f', wetland: 's', scrub: 's', sand: 'n', beach: 'n', shingle: 'n', rock: 'rock', bare_rock: 'rock', scree: 'rock', vineyard: 'V', orchard: 'O', meadow: 'M', heath: 'H', fell: 'H' };
/** OpenMapTiles' landuse classes (landuse=railway left out: its strip along a line is the lineside's ground). */
export const OMT_LANDUSE: Record<string, string> = { industrial: 'y', commercial: 'y', retail: 'y', garages: 'y', quarry: 'b', cemetery: 'g', allotments: 'g', pitch: 'h', playground: 'p', stadium: 'h', farmyard: 'y' };

/** Streets' widths, m: by OpenStreetMap's highway tag, and by OpenMapTiles' class (its minor is OSM's residential and
 *  unclassified; its service and track are drawn too). */
export const STREET_OSM: Record<string, number> = { motorway: 22, trunk: 16, primary: 14, secondary: 12, tertiary: 10, unclassified: 8, residential: 8, living_street: 6, pedestrian: 6, motorway_link: 8, trunk_link: 8, primary_link: 8, secondary_link: 7, tertiary_link: 7 };
export const STREET_OMT: Record<string, number> = { motorway: 22, trunk: 16, primary: 14, secondary: 12, tertiary: 10, minor: 8, service: 5, track: 3.5, raceway: 8 };

/** A masonry viaduct's bay, m (src/render/line/landmarks.ts draws its arches about this far apart). */
export const VIADUCT_BAY = 10.5;
/** What a viaduct crosses, named as water (OSM's waterways under it, as the route builder lists them). */
const VIADUCT_WATER = /\b(river|burn|water|stream|loch|lake|canal|beck|brook|creek|bach|fluss|rhein|rhine|tobel|eau|rivi[eè]re)\b/i;

/** How far a viaduct stands over what it crosses where the data gives no height, m, or NaN where the rule doesn't
 *  apply: on a coarse terrain model only (which fills the valley: a 30 m model can't see a river's gorge; never a
 *  survey's ground, LIDAR, where the valley under it is the real one), for a train's viaduct (never a tram's, a metro's
 *  elevated line or a suspended railway's beam, `mode`, which stand over streets) over water (a river mapped under its
 *  span, `river`, or what it crosses named as water) or with a name of its own ("Spean Viaduct": a skeleton line maps
 *  no river under it). The estimate is from its bays as the page draws them, VIADUCT_BAY each: an arch's rise about 0.8
 *  of its span over piers of 2 m, held between 6 and 30 m. One rule for the built lines' ground (src/render/terrain.ts)
 *  and tier 0's (src/render/tier0/ground.ts). */
export function viaductDrop(len: number, o: { coarse: boolean; mode?: string | null; river?: boolean; crosses?: unknown; name?: string | null }): number {
  if (!o.coarse || o.mode || !(len > 0)) return NaN;
  const water = !!o.river || VIADUCT_WATER.test(String(o.crosses ?? ''));
  const named = /viadu[ck]t|viadotto|viaduc\b/i.test(o.name ?? '') && !/^(viaduct|bridge)\b/i.test(o.name ?? '');
  if (!water && !named) return NaN;
  const n = Math.max(1, Math.round(len / VIADUCT_BAY));
  return Math.max(6, Math.min(30, (len / n) * 0.8 + 2));
}
