// A square's ground cover from the map: its areas (each by the shared table, clipped to the square and 20 m round it,
// simplified, the big first and water over the land, coverOrder) and its streets drawn into the cover (their class's
// width, one-way ones turned to run with the traffic). Pure (no fs, no DOM), over plain areas and streets, so every
// maker of squares reads the map by the same rules: tools/osm-to-world.mjs adapts OpenStreetMap's elements to it, and
// tools/line/junctions.mjs its Overpass ways (docs/streams/world-on-device.md, One world builder, step 4).
import { clipRing, ringArea, simplify, simplifyRing, type P2 } from './geometry.ts';
import { isRoofGarden } from './pieces.ts';
import { OSM_AREA, STREET_OSM, coverOrder } from './rules.ts';

type Tags = Record<string, string | undefined>;
/** A square's box with its margin (x0, z0, x1, z1, game m). */
export interface Box { x0: number; z0: number; x1: number; z1: number }
/** An area from the map: the way's id (a way is taken once, by the first that has it: a relation's outer reads its
 *  way with the relation's tags), its tags, its points (closed: the first again at the end) and whether it closes. */
export interface MapArea { id: number | string; tags: Tags; pts: P2[]; closed: boolean }
/** A street from the map: its tags and points. */
export interface MapStreet { tags: Tags; pts: P2[] }
export interface CoverArea { cls: string; ring: P2[]; a: number }
export interface CoverStreet { w: number; pts: P2[]; ow?: 1 }

/** Which way a street's traffic runs: 1 along its points, -1 against them, 0 both ways. One-way by oneway=yes, 1, true or
 *  -1, or a roundabout (junction=roundabout or circular) unless oneway=no; oneway:bus and the like say nothing of cars. */
export const oneWay = (t: Tags): number => (t.oneway === '-1' ? -1 : ['yes', '1', 'true'].includes(t.oneway ?? '') ? 1 : t.oneway !== 'no' && ['roundabout', 'circular'].includes(t.junction ?? '') ? 1 : 0);
/** A traffic light on a street: highway=traffic_signals, or crossing=traffic_signals (a signalled crossing on it). */
export const signalNode = (t: Tags): boolean => t.highway === 'traffic_signals' || t.crossing === 'traffic_signals';
/** A street drawn into the cover: its class has a width, and it's not on a bridge or in a tunnel, above the ground or
 *  an area. */
export const coverStreet = (t: Tags): boolean => !!STREET_OSM[t.highway ?? ''] && !t.bridge && !t.tunnel && !(+(t.layer ?? 0) > 0) && t.area !== 'yes';

/** The cover's areas: each the shared table's class (a roof garden is its building's roof, not cover), closed, clipped
 *  to the box, simplified to 1 m and over 40 m², the big first and water over the land (coverOrder). */
export function coverAreas(list: readonly MapArea[], box: Box): CoverArea[] {
  const out: CoverArea[] = [], seen = new Set<number | string>();
  for (const m of list) {
    const cls = OSM_AREA.find(([f]) => f(m.tags))?.[1]; if (!cls || seen.has(m.id) || isRoofGarden(m.tags)) continue; seen.add(m.id);
    if (!m.closed) continue;
    const r = clipRing(simplifyRing(m.pts.slice(0, -1), 1.0), box.x0, box.z0, box.x1, box.z1), a = Math.abs(ringArea(r));
    if (r.length >= 3 && a > 40) out.push({ cls, ring: r, a });
  }
  return out.sort(coverOrder);
}

/** The cover's streets: each whole where any point is within the box, turned to run with its traffic where one-way
 *  against its points (and marked), simplified to 1.2 m. Which of `list` were taken, for the traffic lights on them. */
export function coverStreets(list: readonly MapStreet[], box: Box): { streets: CoverStreet[]; taken: boolean[] } {
  const streets: CoverStreet[] = [], taken: boolean[] = [];
  for (const s of list) {
    const ok = coverStreet(s.tags) && s.pts.length >= 2 && s.pts.some(([x, z]) => x > box.x0 && x < box.x1 && z > box.z0 && z < box.z1);
    taken.push(ok); if (!ok) continue;
    const ow = oneWay(s.tags);
    streets.push({ w: STREET_OSM[s.tags.highway!]!, pts: simplify(ow < 0 ? [...s.pts].reverse() : s.pts, 1.2), ...(ow ? { ow: 1 as const } : {}) });
  }
  return { streets, taken };
}
