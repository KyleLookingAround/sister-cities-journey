// A route's tracks as OpenStreetMap maps them, kept in a file of their own beside the route
// (data/routes/<route>.tracks.json, written by tools/osm-to-tracks.mjs; in the network, tracks/<corridor>.json, set on each rail leg by src/sim/network.ts) and merged into each rail leg as its
// network here, so the route and its tracks can be rebuilt apart; and the network's pieces joined into continuous
// strands through the switches, smoothed, for the renderer (src/render/line.ts) and the tests. Pure data in, data out.
import type { LatLon, RouteDef, TrackNetDef } from './types.ts';
import { toXZ, type XZ } from './geo.ts';

/** What a tracks file holds. */
export interface TracksDef { route: string; legs: Record<string, TrackNetDef>; note?: string }

/** The route with each rail leg's network set from the file (the route itself if it's for another route, or none). */
export function withTracks(route: RouteDef, more: TracksDef | null | undefined): RouteDef {
  if (!more || more.route !== route.id) return route;
  return { ...route, legs: route.legs.map(l => l.kind === 'rail' && more.legs[l.id] ? { ...l, network: more.legs[l.id] } : l) };
}

// ---- strands: the pieces joined into continuous tracks through the switches ----

/** A continuous track: pieces joined end to end where they run straight on through a junction, smoothed through
 *  OSM's points (a centripetal Catmull-Rom spline, so it passes through every one, the switches included). A strand
 *  that leaves another at a switch starts tangent to it, so the lines divide smoothly. */
export interface Strand {
  pts: XZ[];
  /** Its class where it meets another (lower first): running lines 0, crossovers 1, sidings and yards 2. The order
   *  strands() returns them in (by class, then the longer first) is the order of precedence. */
  rank: number;
  service?: string; ref?: string;
  electrified: boolean; tunnel: boolean; covered: boolean;
  /** The pieces it's made of, in order (indices into the network's pieces). */
  pieces: number[];
  /** What each end is: a buffer stop, a junction where it leaves another track that runs on, or open (the data's
   *  edge, or track OSM ends without a buffer). */
  ends: [EndKind, EndKind];
  length: number;
}
export type EndKind = 'buffer' | 'diverge' | 'open';

const CLASS = (service?: string) => !service ? 0 : service === 'crossover' ? 1 : 2;

interface End { piece: number; end: 0 | 1; dx: number; dz: number; key: string }

/** The network's pieces joined into strands, in order of precedence, in the frame of `origin`. `step` is the
 *  spacing of the smoothed points, m. */
export function strands(net: TrackNetDef, origin: LatLon, step = 2): Strand[] {
  const P = net.pieces.map(p => p.points.map(([la, lo]) => toXZ(la, lo, origin)));
  const key = (ll: [number, number]) => `${ll[0].toFixed(6)},${ll[1].toFixed(6)}`;
  const buffers = new Set(net.nodes.filter(n => n.kind === 'buffer').map(n => key(n.at)));
  // the ends at each node, each with its direction into its piece (to a point 4 m along, steadier than the next)
  const at = new Map<string, End[]>();
  const dirInto = (pts: XZ[], end: 0 | 1): [number, number] => {
    const seq = end === 0 ? pts : [...pts].reverse(), a = seq[0]!; let b = seq[1]!, run = 0;
    for (let i = 1; i < seq.length; i++) { run += Math.hypot(seq[i]!.x - seq[i - 1]!.x, seq[i]!.z - seq[i - 1]!.z); b = seq[i]!; if (run >= 4) break; }
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1; return [(b.x - a.x) / l, (b.z - a.z) / l];
  };
  net.pieces.forEach((p, i) => {
    if (p.points.length < 2) return;
    for (const end of [0, 1] as const) {
      const k = key(p.points[end === 0 ? 0 : p.points.length - 1]!), [dx, dz] = dirInto(P[i]!, end);
      const l = at.get(k) ?? []; l.push({ piece: i, end, dx, dz, key: k }); at.set(k, l);
    }
  });
  // pair the ends at each node that run straight on (within 30 degrees), the straightest first; ends of the same
  // class prefer each other
  const mate = new Map<End, End>();
  for (const ends of at.values()) {
    const pairs: [number, End, End][] = [];
    for (let i = 0; i < ends.length; i++) for (let j = i + 1; j < ends.length; j++) {
      const a = ends[i]!, b = ends[j]!; if (a.piece === b.piece) continue;
      const dot = a.dx * b.dx + a.dz * b.dz; if (dot > -0.866) continue;
      const same = CLASS(net.pieces[a.piece]!.service) === CLASS(net.pieces[b.piece]!.service) ? 0.02 : 0;
      pairs.push([-dot + same, a, b]);
    }
    pairs.sort((x, y) => y[0] - x[0]);
    for (const [, a, b] of pairs) if (!mate.has(a) && !mate.has(b)) { mate.set(a, b); mate.set(b, a); }
  }
  const endOf = (piece: number, end: 0 | 1): End => {
    const pts = net.pieces[piece]!.points;
    return at.get(key(pts[end === 0 ? 0 : pts.length - 1]!))!.find(e => e.piece === piece && e.end === end)!;
  };
  // walk the chains, from unpaired ends first, then whatever's left (loops)
  const used = new Set<number>();
  const walk = (start: End) => {
    const order: { piece: number; rev: boolean }[] = []; let e: End | undefined = start;
    while (e && !used.has(e.piece)) {
      used.add(e.piece); order.push({ piece: e.piece, rev: e.end === 1 });
      e = mate.get(endOf(e.piece, e.end === 0 ? 1 : 0));
    }
    return order;
  };
  const chains: { piece: number; rev: boolean }[][] = [];
  for (const ends of at.values()) for (const e of ends) if (!mate.has(e) && !used.has(e.piece)) chains.push(walk(e));
  net.pieces.forEach((p, i) => { if (!used.has(i) && p.points.length > 1) chains.push(walk(endOf(i, 0))); });

  const out: Strand[] = [];
  for (const ch of chains) {
    const raw: XZ[] = []; let wired = 0, tun = 0, cov = 0, total = 0, cls = 3, service: string | undefined, ref: string | undefined;
    for (const { piece, rev } of ch) {
      const pts = rev ? [...P[piece]!].reverse() : P[piece]!, pd = net.pieces[piece]!;
      let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.z - pts[i - 1]!.z);
      total += L; if (pd.electrified) wired += L; if (pd.tunnel) tun += L; if (pd.covered) cov += L;
      const c = CLASS(pd.service); if (c < cls) { cls = c; service = pd.service; }
      if (!ref && pd.ref) ref = pd.ref;
      for (const q of (raw.length ? pts.slice(1) : pts)) raw.push(q);
    }
    if (total < 0.5) continue;
    const first = endOf(ch[0]!.piece, ch[0]!.rev ? 1 : 0), lc = ch[ch.length - 1]!, last = endOf(lc.piece, lc.rev ? 0 : 1);
    const kindOf = (e: End): EndKind => buffers.has(e.key) ? 'buffer' : (at.get(e.key)!.length > 1 ? 'diverge' : 'open');
    // a strand that diverges leaves tangent to the track it leaves: a phantom point back along the stem
    const phantom = (e: End, n: XZ): XZ | null => {
      if (kindOf(e) !== 'diverge') return null;
      let best: End | null = null, bd = 0;
      for (const o of at.get(e.key)!) { if (o === e) continue; const d = -(o.dx * e.dx + o.dz * e.dz); if (d > bd) { bd = d; best = o; } }
      if (!best || bd < 0.8) return null;
      return { x: n.x + best.dx * 6, z: n.z + best.dz * 6 };
    };
    const pts = smooth(raw, phantom(first, raw[0]!), phantom(last, raw[raw.length - 1]!), step);
    out.push({ pts, rank: cls, service, ref, electrified: wired > total / 2, tunnel: tun > total / 2, covered: cov > total / 2, pieces: ch.map(c => c.piece), ends: [kindOf(first), kindOf(last)], length: total });
  }
  out.sort((a, b) => a.rank - b.rank || b.length - a.length);
  return out;
}

/** A centripetal Catmull-Rom through the points, every `step` m or so; `pre` and `post`, if given, stand before the
 *  first point and after the last (else they're mirrored), setting the tangents at the ends. */
export function smooth(pts: XZ[], pre: XZ | null, post: XZ | null, step: number, maxDev = 0.25): XZ[] {
  const q: XZ[] = []; for (const p of pts) { const l = q[q.length - 1]; if (!l || Math.hypot(p.x - l.x, p.z - l.z) > 0.05) q.push(p); }
  if (q.length < 2) return q;
  const n = q.length, first = q[0]!, last = q[n - 1]!;
  const P0 = pre ?? { x: 2 * first.x - q[1]!.x, z: 2 * first.z - q[1]!.z }, Pn = post ?? { x: 2 * last.x - q[n - 2]!.x, z: 2 * last.z - q[n - 2]!.z };
  const ext = [P0, ...q, Pn], out: XZ[] = [first];
  const tj = (a: XZ, b: XZ) => Math.max(1e-4, Math.sqrt(Math.hypot(b.x - a.x, b.z - a.z)));
  for (let i = 1; i < ext.length - 2; i++) {
    const p0 = ext[i - 1]!, p1 = ext[i]!, p2 = ext[i + 1]!, p3 = ext[i + 2]!;
    const L = Math.hypot(p2.x - p1.x, p2.z - p1.z), m = Math.max(1, Math.ceil(L / step));
    const t1 = tj(p0, p1), t2 = t1 + tj(p1, p2), t3 = t2 + tj(p2, p3);
    for (let k = 1; k <= m; k++) {
      if (k === m) { out.push(p2); break; }
      const t = t1 + (t2 - t1) * k / m;
      const A1 = lerp(p0, p1, t / t1), A2 = lerp(p1, p2, (t - t1) / (t2 - t1)), A3 = lerp(p2, p3, (t - t2) / (t3 - t2));
      const B1 = lerp(A1, A2, t / t2), B2 = lerp(A2, A3, (t - t1) / (t3 - t1));
      // kept within maxDev of the chord, so the curve never strays from OSM's line (the trains' tracks follow it)
      const c = lerp(B1, B2, (t - t1) / (t2 - t1)), ch = lerp(p1, p2, k / m), d = Math.hypot(c.x - ch.x, c.z - ch.z);
      out.push(d > maxDev ? lerp(ch, c, maxDev / d) : c);
    }
  }
  return out;
}
const lerp = (a: XZ, b: XZ, t: number): XZ => ({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
