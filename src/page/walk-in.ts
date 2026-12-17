// The walk in through a station (src/sim/walkin.ts) underfoot: the ground it stands on, at the level of the platform it
// ends on, and the floor laid under it where no mapped area of its station covers the ground.
import type * as THREE from 'three';
import type { Journey } from '../sim/journey.ts';
import { toXZ } from '../sim/geo.ts';
import { PLATFORM } from '../sim/units.ts';
import type { Ground } from '../render/traffic/train.ts';
import { platformGround } from '../render/view/walk.ts';
import { walkDeck } from '../render/line/underpass.ts';
import type { Page } from './page.ts';

/** The walk in's ground and its floor, for the page's journeys. */
export function walkInFloor(pg: Page): { walkInGround(jj: Journey): Ground; walkDeckFor(jj: Journey): void } {
  /** The walk in through a station stands on the level of the platform it ends on (src/render/view/walk.ts platformGround). */
  const walkInGrounds = new WeakMap<Journey, Ground>();
  function walkInGround(jj: Journey): Ground {
    const end = jj.walkIn?.walk?.points.at(-1); if (!end) return pg.ground;
    let g = walkInGrounds.get(jj); if (!g) { g = platformGround(end, pg.ground); walkInGrounds.set(jj, g); } return g;
  }
  /** The floor under the walk in where it crosses ground no mapped area of its station covers (src/render/line/underpass.ts
   *  walkDeck), made again when the platform's level comes in or moves. */
  let deckOf: Journey | null = null, deckBase = NaN, deck: THREE.Mesh | null = null;
  function walkDeckFor(jj: Journey): void {
    const w = jj.walkIn?.walk, pl = pg.route.places[jj.stops[0]?.id ?? '']; if (!w || !pl) return;
    const base = walkInGround(jj).railLevel(0, 0) + PLATFORM; if (deckOf === jj && Math.abs(base - deckBase) < 0.05) return;
    if (deck) { deck.removeFromParent(); deck.geometry.dispose(); deck = null; }
    deckOf = jj; deckBase = base;
    const o = pg.route.origin, xz = (ll: [number, number]) => toXZ(ll[0], ll[1], o), polys = [
      ...(pl.walkable?.areas ?? []).map(a => a.outline.map(xz)),
      ...(pl.platforms ?? []).filter(q => (q.outline?.length ?? 0) > 2).map(q => q.outline!.map(xz)),
      ...(pl.concourse?.outline ? [pl.concourse.outline.map(xz)] : []),
    ];
    const inPoly = (x: number, z: number, P: { x: number; z: number }[]) => { let c = false; for (let i = 0, k = P.length - 1; i < P.length; k = i++) { const a = P[i]!, b = P[k]!; if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) c = !c; } return c; };
    // (and none where the walk is on the ground anyway: a small station's street)
    deck = walkDeck(w.points, (x, z, y) => y - pg.ground.heightAt(x, z) < 0.5 || polys.some(P => inPoly(x, z, P)), dy => base + dy);
    if (deck) pg.scene.add(deck);
  }
  return { walkInGround, walkDeckFor };
}
