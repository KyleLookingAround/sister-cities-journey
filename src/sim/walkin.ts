// The walk in through the station at the start of a journey (docs/DESIGN.md, The walk in): from the station's entrance
// (the street side, or the concourse at a big station) to the platform the train is shown on, by rule from the
// station's walkable data (each place's `walkable`, from tools/osm-to-walkable.mjs; src/sim/walkable.ts joins its
// areas): the entrance is a mapped exit, one by the ticket office or on a concourse first, and the nearest of those by
// the way through; the way is the areas' route to the platform, through the barriers' gates, along each corridor (the
// subway, the footbridge, the stairs and the travelators) and across each floor from join to join. Where the data has
// no way from an entrance to the platform (only the platforms mapped, or nothing), the walk starts at the platform's
// end nearest where people come in (the nearest mapped exit, else the station building, else the station's point) and
// goes along the platform. A long walk is quickened on its long level stretches (the dull bits), never on stairs.
// Pure: data in, a path out; the same station and platform give the same walk.
import { toXZ, type XZ } from './geo.ts';
import { walkNet, polyDist, type WalkNet } from './walkable.ts';
import { Walk, WALK_PACE, type WalkPoint } from './walk.ts';
import { EDGE } from './units.ts';
import type { Track } from './route.ts';
import type { RouteDef, WalkableDef } from './types.ts';

/** m over or under the platforms a way must be to cross the train's track (a footbridge's deck, a subway's floor). */
const CLEAR_OVER = 2.5;
/** The longest the walk in takes before its long level stretches are quickened, s; and the most they're quickened. */
export const WALK_IN_MAX = 100;
const BRISK_MAX = 1.8;
/** m in from the exit the walk starts (inside the way, clear of its end). */
const START_IN = 2.5;
/** The farthest along the platform the walk starts from where the passenger waits, m (where it starts at its end). */
const ALONG_MAX = 60;

/** The platform the walk ends on, as the journey's frame: a track, the stop's chainage, the side, how deep. */
export interface WalkInFrame { track: Track; at: number; side: 'left' | 'right'; depth?: number; place: string; platform: string | null }

export interface WalkIn {
  /** Through the station to the platform (null where it starts on the platform), ending on it. */
  walk: Walk | null;
  /** Where on the platform (frame u, v) the walk reaches it, to go on along it to where the passenger waits. */
  u: number; v: number;
  /** Where it starts: the entrance's name ("Way in"), and whether it's from the data's way through or the platform's end. */
  from: string; by: 'walkable' | 'platform-end';
  /** On which floor kinds the walk goes (concourse, subway, bridge...), for the sound and the checks. */
  kinds: string[];
}

const nets = new WeakMap<WalkableDef, WalkNet>();
/** The walkable's graph, worked out once per station. */
function netOf(w: WalkableDef, origin: { lat: number; lon: number }): WalkNet {
  let n = nets.get(w); if (!n) { n = walkNet(w, origin); nets.set(w, n); } return n;
}
const sgn = (s: 'left' | 'right') => (s === 'right' ? 1 : -1);
const fxz = (f: WalkInFrame, u: number, v: number): XZ => { const p = f.track.at(f.at + u); return { x: p.x - p.dz * v, z: p.z + p.dx * v }; };

/** The walk in to frame f, the passenger meaning to wait about `uWait` along it (from the stop). */
export function walkInFor(route: RouteDef, f: WalkInFrame, uWait: number): WalkIn {
  const place = route.places[f.place], o = route.origin, side = sgn(f.side);
  const vOn = (v: number) => side * Math.max(EDGE + 0.6, Math.min(Math.abs(v), Math.max(EDGE + 0.6, (f.depth ?? 3) - 0.5)));
  const w = place?.walkable;
  const probe = fxz(f, uWait, side * (EDGE + 1.2));
  if (w && w.areas.length) {
    const xz = (ll: [number, number]) => toXZ(ll[0], ll[1], o);
    // the platform's area: the platform the passenger waits on, in the map
    let target: string | null = null, td = 3.5;
    for (const a of w.areas) { if (a.kind !== 'platform') continue; const d = polyDist(probe, a.outline.map(xz)); if (d < td) { td = d; target = a.id; } }
    // none that close (the train's track and the mapped platform's edge apart, a small station's outline short of the
    // track): the platform the train is shown at, by its number, if it's within reach
    if (!target && f.platform) {
      const nums = f.platform.split(';');
      for (const pl of w.places) if (pl.kind === 'platform' && pl.area && nums.some(n => pl.name === `Platform ${n}`)) { const a = w.areas.find(x => x.id === pl.area); const d = a ? polyDist(probe, a.outline.map(xz)) : Infinity; if (d < 15 && d < td + 15) { td = d; target = pl.area; } }
    }
    if (target) {
      const net = netOf(w, o), kindOf = new Map(w.areas.map(a => [a.id, a.kind]));
      const tickets = new Set(w.places.filter(p => p.kind === 'tickets' && p.area).map(p => p.area!));
      type Way = { route: string[]; pts: WalkPoint[]; len: number; good: boolean; seen: number; name: string };
      // what there is to pass in the station: its shops, cafes, food and ticket office
      const sights = w.places.filter(p => p.kind === 'shop' || p.kind === 'cafe' || p.kind === 'food' || p.kind === 'tickets').map(p => xz(p.at));
      const passed = (pts: WalkPoint[]) => sights.filter(q => pts.some((a, k) => { const b = pts[k + 1]; if (!b) return false; const ex = b.x - a.x, ez = b.z - a.z, t = Math.max(0, Math.min(1, ((q.x - a.x) * ex + (q.z - a.z) * ez) / (ex * ex + ez * ez || 1))); return Math.hypot(a.x + ex * t - q.x, a.z + ez * t - q.z) < 15; })).length;
      let best: Way | null = null;
      for (const ex of w.places) {
        if (ex.kind !== 'exit' || !ex.area || kindOf.get(ex.area) === 'platform') continue;
        const s = xz(ex.at), r = shortest(net, ex.area, target, s); if (!r) continue;
        const pts: WalkPoint[] = [{ x: s.x, z: s.z, dy: ex.level }];
        for (let k = 0; k + 1 < r.length; k++) { const p = net.portals.get(r[k] + '|' + r[k + 1]); if (p) pts.push({ x: p.x, z: p.z, dy: p.dy }); }
        // start a little way in from the exit, along the first stretch (the exit is the way's end, where its end wall
        // stands: src/render/underpass.ts), so the walk begins inside, facing along it
        if (pts.length > 1) { const a = pts[0]!, b = pts[1]!, L = Math.hypot(b.x - a.x, b.z - a.z), d = Math.min(START_IN, L * 0.4); if (L > 0.5) { a.x += (b.x - a.x) * d / L; a.z += (b.z - a.z) * d / L; } }
        // below the platforms, each point on the centre line of the way it's in (the subway or flight the station draws
        // round its line, src/render/underpass.ts), so the walk keeps clear of both walls at every corner
        const lines = w.areas.filter(a => a.along && Array.isArray(a.level) && Math.min(a.level[0], a.level[1]) <= -1 && /^(subway|stairs|ramp|walkway)$/.test(a.kind))
          .map(a => { const A = xz(a.along![0]), B = xz(a.along![1]); return { A, B, half: (a.kind === 'stairs' ? 2.8 : 3.6) / 2 + 0.6 }; });
        for (let k = 0; k < pts.length; k++) {
          const p = pts[k]!; let best: XZ | null = null, bd = Infinity;
          for (const { A, B, half } of lines) {
            const ex = B.x - A.x, ez = B.z - A.z, L2 = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((p.x - A.x) * ex + (p.z - A.z) * ez) / L2));
            const q = { x: A.x + ex * t, z: A.z + ez * t }, d = Math.hypot(q.x - p.x, q.z - p.z);
            if (d < half && d < bd) { bd = d; best = q; }
          }
          if (best) { p.x = best.x; p.z = best.z; }
        }
        let len = 0; for (let k = 1; k < pts.length; k++) len += Math.hypot(pts[k]!.x - pts[k - 1]!.x, pts[k]!.z - pts[k - 1]!.z);
        // never across the train's own track on the level (a way under it or over it is below or above it there): a
        // way that would be is the map's, a footway beside a road bridge or a crossing this walk can't take
        let across = false;
        for (let k = 1; k < pts.length && !across; k++) {
          const a = pts[k - 1]!, b = pts[k]!, na = f.track.nearest(a.x, a.z), nb = f.track.nearest(b.x, b.z);
          if (Math.sign(na.offset) !== Math.sign(nb.offset) && Math.abs(na.offset) + Math.abs(nb.offset) > 0.5 && Math.abs(na.s - nb.s) < 60 && Math.max(Math.abs(a.dy), Math.abs(b.dy)) < CLEAR_OVER) across = true;
        }
        if (across) continue;
        const good = tickets.has(ex.area) || kindOf.get(ex.area) === 'concourse', seen = passed(pts);
        // by the ticket office or on a concourse first, then past the most (in fours, so a step's difference doesn't
        // count), then the shortest
        const better = !best || (good !== best.good ? good : Math.floor(seen / 4) !== Math.floor(best.seen / 4) ? seen > best.seen : len < best.len);
        if (better) best = { route: r, pts, len, good, seen, name: ex.name };
      }
      if (best) {
        // on to the platform where the way reaches it, kept on the passenger's side of the track
        const end = best.pts[best.pts.length - 1]!, n = f.track.nearest(end.x, end.z);
        const u = n.s - f.at, v = n.offset * side > 0 ? vOn(n.offset) : side * (EDGE + 1.2), q = fxz(f, u, v);
        const pts = [...best.pts, { x: q.x, z: q.z, dy: 0 }];
        // each segment k (points k to k+1) crosses area route[k]: stairs, and travelators and escalators
        // (a long climb that isn't stairs is a ramp or an inclined travelator, walked up at the level pace)
        const steps: number[] = [], moving: number[] = [], ramps: number[] = [];
        best.route.forEach((id, k) => {
          const kind = kindOf.get(id), a = pts[k]!, b = pts[k + 1]!;
          if (kind === 'stairs') steps.push(k);
          if (kind === 'travelator') moving.push(k);
          if (kind !== 'stairs' && b && Math.hypot(b.x - a.x, b.z - a.z) > 15) ramps.push(k);
        });
        const walk = condensed(pts, steps, moving, ramps, f.platform);
        return { walk, u, v, from: best.name, by: 'walkable', kinds: [...new Set(best.route.map(id => kindOf.get(id) ?? ''))] };
      }
    }
  }
  // no way through in the data: from the platform's end nearest where people come in
  const access = accessPoint(route, f, probe);
  const [lo, hi] = platformRun(route, f, uWait);
  const pa = fxz(f, lo, 0), pb = fxz(f, hi, 0);
  const end = Math.hypot(pa.x - access.x, pa.z - access.z) <= Math.hypot(pb.x - access.x, pb.z - access.z) ? lo : hi;
  const u = Math.max(uWait - ALONG_MAX, Math.min(uWait + ALONG_MAX, end));
  return { walk: null, u, v: side * (EDGE + 1.2), from: 'Platform end', by: 'platform-end', kinds: ['platform'] };
}

/** The shortest way through the areas from one to another, starting at a point in the first: by the distance from join
 *  to join (each area entered at its join with the one before), the areas' ids in order; or null. */
function shortest(net: WalkNet, from: string, to: string, at: XZ): string[] | null {
  const dist = new Map<string, number>([[from, 0]]), pos = new Map<string, XZ>([[from, at]]), prev = new Map<string, string>(), done = new Set<string>();
  for (;;) {
    let a: string | null = null, ad = Infinity;
    for (const [k, d] of dist) if (!done.has(k) && d < ad) { ad = d; a = k; }
    if (a === null) return null;
    if (a === to) break;
    done.add(a);
    const pa = pos.get(a)!;
    for (const b of net.graph.get(a) ?? []) {
      if (done.has(b)) continue;
      const q = net.portals.get(a + '|' + b); if (!q) continue;
      const d = ad + Math.hypot(q.x - pa.x, q.z - pa.z) + 0.5;
      if (d < (dist.get(b) ?? Infinity)) { dist.set(b, d); pos.set(b, q); prev.set(b, a); }
    }
  }
  const out = [to]; while (out[0] !== from) out.unshift(prev.get(out[0]!)!);
  return out;
}

/** The walk along a path, its long level stretches quickened as far as needed to keep it near WALK_IN_MAX. */
function condensed(pts: WalkPoint[], steps: number[], moving: number[], ramps: number[], platform: string | null): Walk {
  const target = platform ? `Platform ${platform.split(';')[0]}` : 'Platform';
  const plain = new Walk(pts, { steps, moving, ramps, target });
  if (plain.duration <= WALK_IN_MAX) return plain;
  // the time on long level stretches, which quickening shortens
  const st = new Set(steps), mv = new Set(moving), rp = new Set(ramps);
  let level = 0;
  for (let i = 1; i < plain.points.length; i++) {
    const a = plain.points[i - 1]!, b = plain.points[i]!, d = Math.hypot(b.x - a.x, b.z - a.z);
    if (d > 12 && (Math.abs(b.dy - a.dy) < 0.3 || rp.has(i - 1)) && !st.has(i - 1) && !mv.has(i - 1)) level += d / WALK_PACE;
  }
  const over = plain.duration - WALK_IN_MAX;
  if (level < 1) return plain;
  const brisk = Math.min(BRISK_MAX, level / Math.max(level / BRISK_MAX, level - over));
  return new Walk(pts, { steps, moving, ramps, target, brisk });
}

/** Where people come in to the platform: the nearest mapped exit, else the station's building, else its point. */
function accessPoint(route: RouteDef, f: WalkInFrame, probe: XZ): XZ {
  const place = route.places[f.place], o = route.origin;
  let best: XZ | null = null, bd = Infinity;
  for (const p of place?.walkable?.places ?? []) {
    if (p.kind !== 'exit') continue;
    const q = toXZ(p.at[0], p.at[1], o), d = Math.hypot(q.x - probe.x, q.z - probe.z);
    if (d < bd && d < 400) { bd = d; best = q; }
  }
  if (best) return best;
  // the station building: a named one first, the biggest otherwise
  let area = -1;
  for (const s of place?.structures ?? []) {
    if (s.kind !== 'building' || s.outline.length < 3) continue;
    const pts = s.outline.map(ll => toXZ(ll[0], ll[1], o));
    let a = 0, cx = 0, cz = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i]!, q = pts[(i + 1) % pts.length]!; a += p.x * q.z - q.x * p.z; cx += p.x; cz += p.z; }
    const score = Math.abs(a) / 2 * (s.name ? 4 : 1);
    if (score > area) { area = score; best = { x: cx / pts.length, z: cz / pts.length }; }
  }
  return best ?? (place ? toXZ(place.lat, place.lon, o) : probe);
}

/** How far the platform runs along the track (u from the stop), from its outline in the map; about the train otherwise. */
function platformRun(route: RouteDef, f: WalkInFrame, uWait: number): [number, number] {
  const place = route.places[f.place], o = route.origin;
  const ids = (f.platform ?? '').split(';');
  const pf = place?.platforms?.find(p => p.id === f.platform) ?? place?.platforms?.find(p => p.id.split(';').some(x => ids.includes(x)));
  let lo = Infinity, hi = -Infinity;
  for (const [lat, lon] of pf?.outline ?? []) {
    const p = toXZ(lat, lon, o), n = f.track.nearest(p.x, p.z);
    if (Math.abs(n.offset) > 30) continue;
    lo = Math.min(lo, n.s - f.at); hi = Math.max(hi, n.s - f.at);
  }
  if (!(lo < hi)) return [uWait - 40, uWait + 40];
  return [lo + 3, hi - 3];
}
