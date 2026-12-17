// Where a platform is beside a train standing at it: which side of the train (running the way its track runs) and how
// deep the platform is from the edge, worked out from the platform's outline in the map against the train's own track
// where it stands, so every run, station and platform (a terminal's included) gets the side the platform really is on,
// whatever track the route's tools measured it from. Pure: the journey, the tests and the view read the same answer.
import { toXZ } from './geo.ts';
import type { Track } from './route.ts';
import { EDGE } from './units.ts';
import type { PlatformDef, RouteDef } from './types.ts';

export type Side = 'left' | 'right';
export interface PlatformFit {
  side: Side;
  /** How far the platform runs back from the edge (EDGE from the track's centre) at its narrowest along the train, m. */
  depth: number;
  /** Whether the side came from the outline (else the data's side, its edge, or the left). */
  measured: boolean;
}

const SPAN = 120;        // m of the train's stand looked at, from its middle back and forth
const STEP = 6;          // m between the looks along it
const PROBES = [0.9, 1.4, 2, 2.8, 3.8];   // m off the track's centre where a platform beside it would be

/** Whether a point is inside a polygon (x, z pairs). */
export function inside(x: number, z: number, P: { x: number; z: number }[]): boolean {
  let c = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const a = P[i]!, b = P[j]!;
    if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) c = !c;
  }
  return c;
}

/** A platform's outline in game metres. */
export function outlineXZ(route: RouteDef, pf: PlatformDef): { x: number; z: number }[] {
  return (pf.outline ?? []).map(([lat, lon]) => toXZ(lat, lon, route.origin));
}

/** The point v m to the right of chainage s on a track (negative v to the left). */
function across(track: Track, s: number, v: number): { x: number; z: number } {
  const p = track.at(Math.max(0, Math.min(track.length, s)));
  return { x: p.x - p.dz * v, z: p.z + p.dx * v };
}

/** The platform a call's number names: the one with that id, else one with it among its numbers ("18" of an island mapped
 *  "18;19": a call's number is its side's, src/sim/seat.ts); of several, the nearest by `far` (to where the train
 *  stops). */
export function platformNamed<P extends { id: string }>(pfs: readonly P[], ref: string | null | undefined, far?: (p: P) => number): P | undefined {
  if (!ref) return undefined;
  const whole = pfs.find(p => p.id === ref); if (whole) return whole;
  const some = pfs.filter(p => p.id.split(';').some(x => x.trim() === ref));
  return some.length > 1 && far ? some.reduce((a, b) => (far(b) < far(a) ? b : a)) : some[0];
}

/** The platform a call names (or a station's first), and where it is beside a train whose middle stands at chainage
 *  `at` on `track`, `length` m long: the side with more of the outline beside the train, and its depth there. */
export function platformFit(route: RouteDef, place: string, platform: string | null | undefined, track: Track, at?: number, length = SPAN): PlatformFit {
  // a call naming no platform: the one nearest where the train stops (a station's tram stop, not its first rail platform)
  const pfs = route.places[place]?.platforms ?? [], nearest = (): PlatformDef | undefined => {
    if (at === undefined || pfs.length < 2) return pfs[0];
    const q = track.at(Math.max(0, Math.min(track.length, at)));
    let best = Infinity, out = pfs[0];
    for (const p of pfs) for (const [la, lo] of p.edge ?? p.outline ?? []) { const e = toXZ(la, lo, route.origin), d = Math.hypot(e.x - q.x, e.z - q.z); if (d < best) { best = d; out = p; } }
    return out;
  };
  const dist = (p: PlatformDef): number => {
    if (at === undefined) return 0;
    const q = track.at(Math.max(0, Math.min(track.length, at)));
    let best = Infinity; for (const [la, lo] of p.edge ?? p.outline ?? []) { const e = toXZ(la, lo, route.origin); best = Math.min(best, Math.hypot(e.x - q.x, e.z - q.z)); }
    return best;
  };
  const pf = platformNamed(pfs, platform, dist) ?? (platform ? undefined : nearest());
  const P = pf ? outlineXZ(route, pf) : [];
  let s0 = at;
  if (s0 === undefined && P.length) {
    let sx = 0, sz = 0; for (const p of P) { sx += p.x; sz += p.z; }
    s0 = track.nearest(sx / P.length, sz / P.length).s;
  }
  if (P.length > 2 && s0 !== undefined) {
    const half = Math.min(SPAN, length) / 2;
    let left = 0, right = 0;
    for (let s = s0 - half; s <= s0 + half + 1e-6; s += STEP) for (const v of PROBES) {
      const r = across(track, s, v), l = across(track, s, -v);
      if (inside(r.x, r.z, P)) right++;
      if (inside(l.x, l.z, P)) left++;
    }
    if (left !== right) {
      const side: Side = right > left ? 'right' : 'left', sg = side === 'right' ? 1 : -1;
      // the depth: from the edge back to the outline's far side, at its narrowest where the platform is beside the train
      let depth = Infinity;
      for (let s = s0 - half; s <= s0 + half + 1e-6; s += STEP) {
        let v = 0.5, seen = false;
        for (; v < 25; v += 0.25) { const p = across(track, s, sg * v), inn = inside(p.x, p.z, P); if (inn) seen = true; else if (seen) break; }
        if (seen) depth = Math.min(depth, v - EDGE);
      }
      return { side, depth: Number.isFinite(depth) ? Math.max(1, depth) : 3, measured: true };
    }
  }
  if (pf?.side) return { side: pf.side, depth: 3, measured: false };
  const edge = pf?.edge;
  if (edge && edge.length) {
    const mid = edge[Math.floor(edge.length / 2)]!, p = toXZ(mid[0], mid[1], route.origin);
    return { side: track.nearest(p.x, p.z).offset >= 0 ? 'right' : 'left', depth: 3, measured: false };
  }
  return { side: 'left', depth: 3, measured: false };
}
