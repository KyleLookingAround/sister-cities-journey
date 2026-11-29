// Where a passenger can walk in a station (each place's `walkable` in src/data/network/places/, from tools/osm-to-walkable.mjs):
// merged into each place as its walkable, and the areas joined into a graph a walker can route through (walkGraph says
// how), crossing a ticket barrier's line only by its gates. Pure data in, data out.
import type { RouteDef, WalkableDef, WalkAreaDef } from './types.ts';
import { toXZ, type XZ } from './geo.ts';

/** What a walkable file holds. */
export interface WalkableFileDef { route: string; places: Record<string, WalkableDef>; note?: string }

/** The route with each place's walkable set from the file (the route itself if it's for another route, or none). */
export function withWalkable(route: RouteDef, more: WalkableFileDef | null | undefined): RouteDef {
  if (!more || more.route !== route.id) return route;
  const places = { ...route.places };
  for (const [id, w] of Object.entries(more.places)) if (places[id]) places[id] = { ...places[id]!, walkable: w };
  return { ...route, places };
}

/** An area's height at a point: its level, or along a corridor from the level at one end to the other. */
export function levelAt(a: WalkAreaDef, p: XZ, origin: { lat: number; lon: number }): number {
  if (!Array.isArray(a.level)) return a.level;
  if (!a.along) return (a.level[0] + a.level[1]) / 2;
  const A = toXZ(a.along[0][0], a.along[0][1], origin), B = toXZ(a.along[1][0], a.along[1][1], origin);
  const ex = B.x - A.x, ez = B.z - A.z, t = Math.max(0, Math.min(1, ((p.x - A.x) * ex + (p.z - A.z) * ez) / (ex * ex + ez * ez || 1)));
  return a.level[0] + (a.level[1] - a.level[0]) * t;
}

const inPoly = (p: XZ, poly: XZ[]) => { let k = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i]!, b = poly[j]!; if ((a.z > p.z) !== (b.z > p.z) && p.x < (b.x - a.x) * (p.z - a.z) / (b.z - a.z) + a.x) k = !k; } return k; };
const segD = (p: XZ, a: XZ, b: XZ) => { const ex = b.x - a.x, ez = b.z - a.z, t = Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.z - a.z) * ez) / (ex * ex + ez * ez || 1))); return Math.hypot(a.x + ex * t - p.x, a.z + ez * t - p.z); };
const polyD = (p: XZ, poly: XZ[]) => { if (inPoly(p, poly)) return 0; let d = Infinity; for (let i = 0; i < poly.length; i++) d = Math.min(d, segD(p, poly[i]!, poly[(i + 1) % poly.length]!)); return d; };

/** The areas' graph: for each area id, the ids it joins (through a barrier only by a gate). Floors (platforms, the
 *  concourse) join where their outlines overlap or meet; a corridor (one with along) joins at its ends, to a floor
 *  its end is on or another corridor's end beside it, at the same height; and a join is cut where the way from the
 *  corridor's end to its middle crosses a barrier other than through a gate. */
export function walkGraph(w: WalkableDef, origin: { lat: number; lon: number }): Map<string, Set<string>> { return walkNet(w, origin).graph; }

/** The areas' graph and, for each join, where it is (the way through between two areas, with its height): keyed
 *  "a|b" both ways round. A floor-to-floor join is the point of the shared edge (or the gate) nearest the middle of
 *  all the points where they join; a corridor's is its end. */
export interface WalkNet { graph: Map<string, Set<string>>; portals: Map<string, { x: number; z: number; dy: number }> }
export function walkNet(w: WalkableDef, origin: { lat: number; lon: number }): WalkNet {
  const xz = (ll: [number, number]) => toXZ(ll[0], ll[1], origin);
  const polys = w.areas.map(a => a.outline.map(xz));
  const lines = w.barriers.map(b => {
    const pts = b.line.map(xz), A = pts[0]!, B = pts[pts.length - 1]!, L = Math.hypot(B.x - A.x, B.z - A.z) || 1;
    return { A, B, L, gates: b.gates };
  });
  /** Whether a point on the boundary between two floors is on a barrier, and if so whether it's in a gate. */
  const onBarrier = (p: XZ): 'open' | 'gate' | 'shut' => {
    for (const l of lines) {
      if (segD(p, l.A, l.B) > 0.7) continue;
      const s = ((p.x - l.A.x) * (l.B.x - l.A.x) + (p.z - l.A.z) * (l.B.z - l.A.z)) / l.L;
      return l.gates.some(([a, b]) => s >= a - 0.3 && s <= b + 0.3) ? 'gate' : 'shut';
    }
    return 'open';
  };
  /** Whether the way from p to q crosses a barrier where there's no gate. */
  const blocked = (p: XZ, q: XZ): boolean => {
    for (const l of lines) {
      const rx = q.x - p.x, rz = q.z - p.z, sx = l.B.x - l.A.x, sz = l.B.z - l.A.z, den = rx * sz - rz * sx; if (Math.abs(den) < 1e-9) continue;
      const t = ((l.A.x - p.x) * sz - (l.A.z - p.z) * sx) / den, u = ((l.A.x - p.x) * rz - (l.A.z - p.z) * rx) / den;
      if (t < 0 || t > 1 || u < 0 || u > 1) continue;
      const s = u * l.L; if (!l.gates.some(([a, b]) => s >= a - 0.3 && s <= b + 0.3)) return true;
    }
    return false;
  };
  const ends = w.areas.map(a => a.along ? [xz(a.along[0]), xz(a.along[1])] as const : null);
  // floors' outlines sampled every 0.5 m
  const ring = polys.map(poly => { const out: XZ[] = []; for (let i = 0; i < poly.length; i++) { const a = poly[i]!, b = poly[(i + 1) % poly.length]!, L = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(1, Math.ceil(L / 0.5)); for (let k = 0; k < n; k++) out.push({ x: a.x + (b.x - a.x) * k / n, z: a.z + (b.z - a.z) * k / n }); } return out; });
  const g = new Map<string, Set<string>>(); for (const a of w.areas) g.set(a.id, new Set());
  /** Where areas i and j join, or null. */
  const joins = (i: number, j: number): XZ | null => {
    const A = w.areas[i]!, B = w.areas[j]!, eA = ends[i], eB = ends[j];
    if (!eA && !eB) {
      const hits: XZ[] = [];
      for (const [P, k, ra, rb] of [[ring[i]!, j, A, B], [ring[j]!, i, B, A]] as const) for (const p of P) {
        if (polyD(p, polys[k]!) > 0.6 || Math.abs(levelAt(ra, p, origin) - levelAt(rb, p, origin)) > 0.6) continue;
        if (onBarrier(p) !== 'shut') hits.push(p);
      }
      if (!hits.length) return null;
      let mx = 0, mz = 0; for (const p of hits) { mx += p.x; mz += p.z; } mx /= hits.length; mz /= hits.length;
      let best = hits[0]!, bd = Infinity; for (const p of hits) { const d = Math.hypot(p.x - mx, p.z - mz); if (d < bd) { bd = d; best = p; } }
      return best;
    }
    if (eA && eB) {
      const mA = { x: (eA[0].x + eA[1].x) / 2, z: (eA[0].z + eA[1].z) / 2 }, mB = { x: (eB[0].x + eB[1].x) / 2, z: (eB[0].z + eB[1].z) / 2 };
      for (const p of eA) for (const q of eB) {
        if (Math.hypot(p.x - q.x, p.z - q.z) > 1.3 || Math.abs(levelAt(A, p, origin) - levelAt(B, q, origin)) > 0.6) continue;
        if (!blocked(p, mA) && !blocked(q, mB)) return { x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 };
      }
      return null;
    }
    const [ci, fi] = eA ? [i, j] : [j, i], e = ends[ci]!, m = { x: (e[0].x + e[1].x) / 2, z: (e[0].z + e[1].z) / 2 };
    for (const p of e) {
      if (polyD(p, polys[fi]!) > 1.3 || Math.abs(levelAt(w.areas[ci]!, p, origin) - levelAt(w.areas[fi]!, p, origin)) > 0.6) continue;
      if (!blocked(p, m)) return p;
    }
    return null;
  };
  const portals = new Map<string, { x: number; z: number; dy: number }>();
  for (let i = 0; i < w.areas.length; i++) for (let j = i + 1; j < w.areas.length; j++) {
    const p = joins(i, j); if (!p) continue;
    const a = w.areas[i]!, b = w.areas[j]!, q = { x: p.x, z: p.z, dy: a.along ? levelAt(a, p, origin) : levelAt(b, p, origin) };
    g.get(a.id)!.add(b.id); g.get(b.id)!.add(a.id);
    portals.set(a.id + '|' + b.id, q); portals.set(b.id + '|' + a.id, q);
  }
  return { graph: g, portals };
}

/** The areas from one to another through the graph (ids, first to last), or null if there's no way. */
export function routeBetween(g: Map<string, Set<string>>, from: string, to: string): string[] | null {
  const prev = new Map<string, string>([[from, '']]), q = [from];
  while (q.length) {
    const a = q.shift()!; if (a === to) break;
    for (const b of g.get(a) ?? []) if (!prev.has(b)) { prev.set(b, a); q.push(b); }
  }
  if (!prev.has(to)) return null;
  const out = [to]; while (out[0] !== from) out.unshift(prev.get(out[0]!)!);
  return out;
}
export { polyD as polyDist };
