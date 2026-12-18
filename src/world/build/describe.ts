// A building described from the map: its rectangle, walls, roof and colours (docs/streams/world-on-device.md, One world
// builder, step 4). Pure (no fs, no DOM): what the surface model says of a footprint comes in as `Survey`, so the tool
// that builds the hosted squares (tools/osm-to-world.mjs) passes the LIDAR's heights and a maker with no survey passes
// none, and both describe by the same rule.
import type { BuildStyle } from '../../sim/packs.ts';
import { ROOF_SHAPE, STOREY, buildingKind, colourByRule, isHouse, roofByRule, storeysByRule } from './buildings.ts';
import { minRect, ringArea, type P2 } from './geometry.ts';
import type { Described } from './pieces.ts';

type Tags = Record<string, string | undefined>;
/** A building or a part of one from the map: its outline (game metres), the map's node ids round it, its tags. */
export interface MapBuilding { id: number; ring: P2[]; nodes: (number | string)[]; tags: Tags; part?: boolean }
/** What the surface model says: the heights standing over the ground at points across a footprint, sorted (none where
 *  it has no reading), and whether it covers the square at all (where it does, a footprint it shows nothing on is low). */
export interface Survey { standing(ring: P2[]): number[]; covered: boolean }
/** No surface model: storeys by rule. */
export const NO_SURVEY: Survey = { standing: () => [], covered: false };

/** The value at share p of sorted values (NaN for none). */
export const pct = (v: number[], p: number): number => v.length ? v[Math.min(v.length - 1, Math.floor(p * v.length))]! : NaN;
/** A roof on posts (building=roof, canopy). */
export const isCanopy = (t: Tags): boolean => t.building === 'roof' || t.building === 'canopy';
/** Buildings low or open by nature, whose surface sitting at the ground says nothing about the survey's date. */
const NEWER_LOW = new Set(['garage', 'garages', 'shed', 'container', 'carport', 'hut', 'kiosk', 'greenhouse', 'conservatory', 'service', 'roof', 'canopy', 'ruins']);
/** Storeys for a building newer than the survey where the map gives none, by what it is (a transport building is a
 *  concourse under a deck). */
const NEWER_LEVELS: Record<string, number> = { transportation: 3, train_station: 3, retail: 2, supermarket: 2, industrial: 2, warehouse: 2, church: 2, civic: 3, public: 3, hospital: 4, university: 4, school: 2, office: 3, commercial: 3, apartments: 4, hotel: 4, dormitory: 4 };

/** A roof on posts: a slab (kind v) at its tagged height, else 3.4 m up, 0.5 m thick. */
function canopy(b: MapBuilding, rect: ReturnType<typeof minRect>): Described {
  const t = b.tags, top = parseFloat(t.height ?? ''), glass = t['building:material'] === 'glass' || /glass/.test(t['roof:material'] ?? '');
  const lift = Number.isFinite(top) ? Math.max(2.4, top - 0.5) : 3.4;
  return { id: b.id, ring: b.ring, nodes: [], rect, fill: ringArea(b.ring) / (rect.w * rect.d), h: 0.5, roof: 'f', wall: glass ? 'g' : 'c', top: 'm', flags: 0, house: false, kind: 'v', lift, rise: 0, tags: t, part: false, canopy: true };
}

/** A building's shape, walls, roof and colours. A part may start above the ground (min_height, or its first level) and
 *  give its roof's height: `lift` and `rise`, in metres, 0 where the drawing's own rule holds. `flags`: 1 its height
 *  guessed, 2 from the survey, 3 both (newer than the survey), 4 its roof by rule. */
/** (Without a survey, storeys and the roof by the place's style pack, as the page always drew them; with one, the
 *  survey's, the pack only for colours.) */
export function describeBuilding(b: MapBuilding, style: BuildStyle, survey: Survey = NO_SURVEY): Described {
  const t = b.tags, rect = minRect(b.ring), ar = ringArea(b.ring), fill = ar / (rect.w * rect.d), type = t.building ?? '';
  const house = !b.part && isHouse(t, ar, rect.d);
  let flags = 0, h: number, roof, rise = 0, lift = 0;
  const lv = parseFloat(t['building:levels'] ?? ''), st = b.part ? [] : survey.standing(b.ring);
  const ht = parseFloat(t.height ?? ''), roofHt = parseFloat(t['roof:height'] ?? '');
  if (isCanopy(t)) return canopy(b, rect);
  // Newer than the survey: the map has a building the surface model doesn't show (the surface is the ground over most
  // of its footprint, so it was built, or finished, after the survey). Its height can't be read, so it comes from the
  // map's levels or, by rule, from what it is (a transport building's deck over a concourse; anything else two storeys).
  const newer = !b.part && !Number.isFinite(ht) && !Number.isFinite(lv) && st.length >= 6 && ar >= 60 && pct(st, 0.5) < 0.5 && pct(st, 0.85) < 3.0 && !NEWER_LOW.has(type);
  const guessLevels = newer ? (NEWER_LEVELS[type] ?? 2) : 2;
  if (b.part) lift = Number.isFinite(parseFloat(t.min_height ?? '')) ? parseFloat(t.min_height!) : Number.isFinite(parseFloat(t['building:min_level'] ?? '')) ? parseFloat(t['building:min_level']!) * STOREY : 0;
  const flatTop = st.length > 6 && pct(st, 0.85) - pct(st, 0.25) < 1.0 || (newer && rect.d > 14);
  // roof first: the walls stand under it
  const tagged = ROOF_SHAPE[t['roof:shape'] ?? ''];
  if (tagged) roof = tagged;
  else {
    flags |= 4;
    const levels = Number.isFinite(lv) ? lv : Number.isFinite(ht) ? ht / STOREY : newer ? guessLevels : st.length ? pct(st, 0.8) / STOREY : 2;
    roof = b.part ? 'f' as const : roofByRule(buildingKind(t, Number.isFinite(ht) ? ht : levels * STOREY, ar, rect.w, rect.d), levels, rect.d, true, survey.covered ? {} : style, b.id, !house && flatTop);   // (a house's narrow roof reads flat in the survey's 1 m cells: not a flat top)
  }
  // a point (a spire, a pyramid's cap): its rise as tagged, else a spire's two and a half times its width
  if (roof === 'y') rise = Number.isFinite(roofHt) ? roofHt : Math.min(rect.w, rect.d) * (/cone|spire/.test(t['roof:shape'] ?? '') ? 2.5 : 0.6);
  else if (Number.isFinite(roofHt) && roof !== 'f') rise = roofHt;
  const drawnRise = roof === 'f' ? 0 : rise || Math.min(5, rect.d * 0.35);
  if (Number.isFinite(ht)) h = Math.max(2.5, ht - drawnRise - lift);
  else if (Number.isFinite(lv)) h = Math.max(2.5, lv * STOREY - lift);
  else if (newer) { h = guessLevels * STOREY; flags |= 3; }
  else if (st.length >= 4) {
    // the roof's top from the survey: the walls are the top less the roof's rise (a pitched roof's average is half of it)
    const top = roof === 'f' ? pct(st, 0.6) : pct(st, 0.75) + drawnRise * 0.25;
    h = Math.max(2.5, Math.min(120, top - drawnRise)); flags |= 2;
  } else { h = (survey.covered ? 2 : storeysByRule(t, ar, buildingKind(t, NaN, ar, rect.w, rect.d), style)) * STOREY; flags |= 1; }
  if ((roof === 'p' || roof === 'h') && rect.d > 30) roof = 'f' as const;
  const kind = buildingKind(t, h + lift, ar, rect.w, rect.d);
  // its colours: its tags', else a newer building's mix, a tall block's or the style pack's for its kind (one rule with the page's)
  const { wall, top } = colourByRule(t, kind, roof, h + lift, style, b.id, newer);
  return { id: b.id, ring: b.ring, nodes: b.nodes, rect, fill, h, roof, wall, top, flags, house, kind, lift: Math.max(0, lift), rise: roof === 'f' ? 0 : rise, tags: t, part: !!b.part };
}
