// The ground the views stand things on (the world's heights, flat before there is one) and what dresses the world's
// squares as they come: local culture on the walls (src/render/art/decals.ts), the crowns and roofs the Outside camera
// keeps clear of (src/render/view/clearance.ts) and the road traffic on the streets round the line (src/render/traffic/roads.ts).
// Made once, added to the scene and given the start's world; each new world is given them too (src/page/seams.ts).
import { Clearance } from '../render/view/clearance.ts';
import { DecalAtlas, WorldDecals, type Decor } from '../render/art/decals.ts';
import { RoadTraffic } from '../render/traffic/roads.ts';
import type { Ground } from '../render/traffic/train.ts';
import { PACKS, contextFor, spotsFor } from '../app/packs.ts';
import { toXZ } from '../sim/geo.ts';
import { Track } from '../sim/route.ts';
import type { Page } from './page.ts';

/** The ground's height where there's no world yet (or none could be made). */
const FLAT = 40;
export type PageGround = Ground & { railIn(x0: number, z0: number, x1: number, z1: number): boolean; bare(x: number, z: number): boolean };

/** The ground and the world's dressers; `left`, whether the road traffic keeps left (the start's country). */
export function dressingOf(pg: Page, left: boolean): { ground: PageGround; decor: Decor; atlas: DecalAtlas; worldDecals: WorldDecals; clearance: Clearance; roads: RoadTraffic } {
  const ground: PageGround = {
    heightAt: (x, z) => (pg.world ? pg.world.heightAt(x, z) : FLAT),
    railLevel: (x, z) => { const y = pg.world ? pg.world.railLevel(x, z) : FLAT; return Number.isFinite(y) ? y : FLAT; },
    railIn: (x0, z0, x1, z1) => pg.world?.railIn(x0, z0, x1, z1) ?? true,
    bare: (x, z) => pg.world?.bareAt(x, z) ?? false,
  };
  const route = pg.route, prefs = pg.prefs;
  // local culture on the walls: the packs' posters, graffiti and murals along the line and on the buildings by it, each
  // from its place's context (its packs, the map round it, the date and the day's weather)
  const decor: Decor = { packs: PACKS, quality: prefs.quality, at: (p, o) => contextFor(pg.route, p, { ...o, weather: pg.weather }), spots: spotsFor(route) };
  const atlas = new DecalAtlas(prefs.quality);
  const worldDecals = new WorldDecals(route, decor, atlas, ground);
  pg.scene.add(worldDecals.group); pg.world?.dress(worldDecals);
  // the crowns and roofs the Outside camera keeps clear of, from the same squares
  const clearance = new Clearance(); pg.world?.dress(clearance);
  // the road traffic, on the side of the road the country drives on
  const roads = new RoadTraffic(ground, { left, low: prefs.quality === 'low',
    // (the tracks the parked cars keep clear of: each rail leg's, its services' and the running lines beside it)
    rails: route.legs.flatMap(l => l.kind === 'rail' ? [l.track, ...(l.services ?? []).map(sv => sv.track).filter((t): t is [number, number][] => !!t), ...(l.lines ?? []).map(n => n.points)] : []).map(t => (t as [number, number][]).map(p => toXZ(p[0], p[1], route.origin))),
    // (and a tram line's: the junctions it runs through have lights)
    trams: route.legs.flatMap(l => l.kind === 'rail' && l.mode === 'tram' ? [l.track.map(p => toXZ(p[0], p[1], route.origin))] : []),
    // (and the street's lights its trams wait at, where its legs carry them: the road's lights put there, so they agree)
    tramLights: route.legs.flatMap(l => { if (l.kind !== 'rail' || l.mode !== 'tram' || !l.streetSignals?.length) return []; const tr = new Track(l.track, route.origin), p = { x: 0, z: 0, dx: 0, dz: 0 }; return l.streetSignals.map(s => { tr.at(s, p); return { x: p.x, z: p.z }; }); }) });
  pg.scene.add(roads.group); pg.world?.dress(roads);
  return { ground, decor, atlas, worldDecals, clearance, roads };
}
