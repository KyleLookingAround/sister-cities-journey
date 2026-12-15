// The ground under a walk, for the eyes (src/render/view/camera.ts takes heights from a Ground): through a station the walk's
// heights are above platform level, so the line's own Ground serves; out in the street they're the terrain's, taken
// straight across each bridge the path crosses (the terrain model has none), and at a bus stop the road's level
// beside the kerb. Each answers as a Ground whose railLevel is the walking surface less a platform's height, since the
// eyes add that back. Nothing here changes the journey.
import type { Walk } from '../../sim/walk.ts';
import { PLATFORM } from '../../sim/units.ts';
import type { Ground } from '../traffic/train.ts';
import type { RoadLevel } from '../traffic/bus.ts';
import type { Track } from '../../sim/route.ts';

/** The street under a walk: the terrain at each point of its path (straight across its bridges), between them by the
 *  nearest segment. Read again every few seconds as finer terrain comes in. */
export function streetGround(walk: Walk, ground: Ground): Ground & { refresh(now: number): void } {
  const pts = walk.points, ys = new Float32Array(pts.length);
  let stamp = -1;
  const refresh = (now: number) => {
    if (stamp >= 0 && now - stamp < 3000) return; stamp = now;
    for (let i = 0; i < pts.length; i++) ys[i] = ground.heightAt(pts[i]!.x, pts[i]!.z);
    for (const [a, b] of walk.bridges) { const i0 = Math.max(0, a - 1), i1 = Math.min(pts.length - 1, b + 1), y0 = ys[i0]!, y1 = ys[i1]!; for (let i = i0; i <= i1; i++) ys[i] = Math.max(ys[i]!, y0 + (y1 - y0) * (walk.ss[i]! - walk.ss[i0]!) / Math.max(1, walk.ss[i1]! - walk.ss[i0]!)); }
  };
  refresh(0);
  const level = (x: number, z: number): number => {
    let best = 0, bd = Infinity, bf = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]!, b = pts[i + 1]!, ex = b.x - a.x, ez = b.z - a.z, L2 = ex * ex + ez * ez || 1;
      const u = Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.z) * ez) / L2)), d = Math.hypot(a.x + ex * u - x, a.z + ez * u - z);
      if (d < bd) { bd = d; best = i; bf = u; }
    }
    if (pts.length < 2) return ground.heightAt(x, z);
    return ys[best]! + (ys[best + 1]! - ys[best]!) * bf;
  };
  return { heightAt: (x, z) => ground.heightAt(x, z), railLevel: (x, z) => level(x, z) - PLATFORM, refresh };
}

/** The pavement by a bus's road: the road's level at the nearest point, a kerb's height up. */
export function kerbGround(road: Track, level: RoadLevel, ground: Ground): Ground {
  return { heightAt: (x, z) => ground.heightAt(x, z), railLevel: (x, z) => level.at(road.nearest(x, z).s) + 0.12 - PLATFORM };
}

/** The ground under a walk in through a station to its platform: the walk's heights are counted from the platform it
 *  ends on, so its level is the rail's there, wherever the walker is (by the nearest rail, a walk under a concourse
 *  took the level of a lower line beneath it: Piccadilly's Metrolink stop, 8 m down, put the walk on the grass). */
export function platformGround(end: { x: number; z: number }, ground: Ground): Ground {
  return { heightAt: (x, z) => ground.heightAt(x, z), railLevel: () => ground.railLevel(end.x, end.z) };
}
