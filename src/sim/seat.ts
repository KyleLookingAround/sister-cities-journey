// A train beside its platform (round 43: München Hbf with no platform, Gare de Lyon's "voie A;C", Venezia Santa Lucia
// onto grass). A skeleton line's track through a station is the route relation's, simplified, and can run tens of
// metres from the platforms the map has: so at each call the platform nearest the track is the train's, and the track
// is eased sideways onto the line beside that platform's edge, the call's stopping point at its middle. And a platform
// mapped as one island with two numbers ("A;C") is told by the side the train's track is on: the number it shares with
// a platform beyond it is that far track's. By rule, from the stations' data, never by place. Pure.
import { Track } from './route.ts';
import { toXZ } from './geo.ts';
import { EDGE } from './units.ts';
import type { LatLon, PlaceFileDef, PlatformDef, RailLegDef } from './types.ts';

/** How far a skeleton track may run from a platform and still be the platform's (m); how near it may already run and be
 *  left where the map has it (m: the built lines' limit, 4 m from the platform's edge, src/sim/network.ts fillPlatforms;
 *  Venezia Mestre's at 4.3 m was left there at 6; a curved platform's straight shape is too rough to move a track already
 *  beside it by, and moving Cork Kent's took it out from under its shed);
 *  how far either side of a platform the track eases over (m); and how far short of a terminus platform's end its track
 *  stops (m). The gap from a platform's edge to the middle of the track beside it is the units' (EDGE,
 *  src/sim/units.ts), as src/sim/tier0.ts builds a platform mapped as a line. And how far a platform's length may turn
 *  from the track's way past it and still be the train's (degrees): one across it is another line's, under or over it
 *  where two lines cross (Mizonokuchi's JR platforms under the Den-en-toshi line, Shin-Koshigaya's under the Skytree
 *  line), and the track was taken 50 m sideways to it. */
export const SEAT = { reach: 60, beside: 4, ramp: 200, buffer: 10, askew: 30 } as const;

const R = 6371000, RAD = Math.PI / 180;

/** Metres round a place, and back. */
function frame(at: { lat: number; lon: number }) {
  const k = Math.cos(at.lat * RAD) * R * RAD, m = R * RAD;
  return { xy: (q: [number, number]): [number, number] => [(q[1] - at.lon) * k, (q[0] - at.lat) * m], ll: (x: number, y: number): [number, number] => [at.lat + y / m, at.lon + x / k] };
}

/** A platform's shape round a place: its middle, its length's direction and the one across it, how far it runs either
 *  way along it and how wide it is either side of its middle (0 for one mapped only as its edge). */
export interface Shape { cx: number; cy: number; ux: number; uy: number; vx: number; vy: number; u0: number; u1: number; half: number }
export function shapeOf(p: PlatformDef, xy: (q: [number, number]) => [number, number]): Shape | null {
  const pts = (p.outline ?? p.edge ?? []).map(xy); if (pts.length < 2) return null;
  const cx = pts.reduce((a, q) => a + q[0], 0) / pts.length, cy = pts.reduce((a, q) => a + q[1], 0) / pts.length;
  // (its length's direction: the principal axis of its points)
  let sxx = 0, sxy = 0, syy = 0; for (const [x, y] of pts) { const dx = x - cx, dy = y - cy; sxx += dx * dx; sxy += dx * dy; syy += dy * dy; }
  const a = 0.5 * Math.atan2(2 * sxy, sxx - syy), ux = Math.cos(a), uy = Math.sin(a), vx = -uy, vy = ux;
  let u0 = Infinity, u1 = -Infinity, half = 0;
  for (const [x, y] of pts) { const u = (x - cx) * ux + (y - cy) * uy, v = (x - cx) * vx + (y - cy) * vy; u0 = Math.min(u0, u); u1 = Math.max(u1, u); half = Math.max(half, Math.abs(v)); }
  return { cx, cy, ux, uy, vx, vy, u0, u1, half: p.outline ? half : 0 };
}
/** How far the track (points `pts`) runs from a platform's outline or edge (`ring`, closed or not) where it passes the
 *  platform's middle: from its point nearest the middle to the nearest of the outline's edges, or the edge line (m). */
function gapAtMiddle(ring: [number, number][], pts: [number, number][], s: Shape, closed: boolean): number {
  let mid = pts[0]!, md = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1]!, [bx, by] = pts[i]!, dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((s.cx - ax) * dx + (s.cy - ay) * dy) / L2));
    const q: [number, number] = [ax + dx * t, ay + dy * t], d = Math.hypot(q[0] - s.cx, q[1] - s.cy); if (d < md) { md = d; mid = q; }
  }
  let g = Infinity;
  for (let i = 0; i < ring.length - (closed ? 0 : 1); i++) {
    const [ax, ay] = ring[i]!, [bx, by] = ring[(i + 1) % ring.length]!, dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((mid[0] - ax) * dx + (mid[1] - ay) * dy) / L2));
    g = Math.min(g, Math.hypot(ax + dx * t - mid[0], ay + dy * t - mid[1]));
  }
  return g;
}
/** How far across a platform's shape the track (points `pts`) runs where it passes the platform's middle (m, + on its
 *  v side). */
function acrossAtMiddle(pts: [number, number][], s: Shape): number {
  let v = 0, md = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1]!, [bx, by] = pts[i]!, dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((s.cx - ax) * dx + (s.cy - ay) * dy) / L2));
    const x = ax + dx * t, y = ay + dy * t, d = Math.hypot(x - s.cx, y - s.cy); if (d < md) { md = d; v = (x - s.cx) * s.vx + (y - s.cy) * s.vy; }
  }
  return v;
}
/** Where a point is across a platform: + on its v side, − on the other. */
const across = (s: Shape, x: number, y: number): number => (x - s.cx) * s.vx + (y - s.cy) * s.vy;

/** The number of a platform the train's track is on the `side` of (+1 or −1 across its shape): a platform with one
 *  number, that; an island with several ("A;C", OSM's ref), the one it doesn't share with a platform on its far side
 *  (whose track runs between them), else the one it shares with a platform on the train's side, else the first. */
export function platformRef(p: PlatformDef, side: number, all: PlatformDef[], xy: (q: [number, number]) => [number, number]): string {
  const refs = p.id.split(';').map(r => r.trim()).filter(Boolean);
  if (refs.length < 2) return refs[0] ?? p.id;
  const s = shapeOf(p, xy); if (!s) return refs[0]!;
  const far = new Set<string>(), near = new Set<string>();
  for (const q of all) {
    if (q === p) continue;
    const t = shapeOf(q, xy); if (!t || Math.hypot(t.cx - s.cx, t.cy - s.cy) > 120) continue;
    const on = Math.sign(across(s, t.cx, t.cy)) === Math.sign(side) ? near : far;
    for (const r of q.id.split(';')) if (refs.includes(r.trim())) on.add(r.trim());
  }
  return refs.find(r => !far.has(r) && near.has(r)) ?? refs.find(r => !far.has(r)) ?? refs[0]!;
}

/** Whether a platform runs along the track (points round the place) where it passes the platform's middle, within
 *  SEAT.askew; one too short for its length to tell a way (no longer than twice its width) does. */
export function along(s: Shape, pts: [number, number][]): boolean {
  if (s.u1 - s.u0 <= 4 * s.half) return true;
  let dx = 0, dy = 0, md = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1]!, [bx, by] = pts[i]!, ex = bx - ax, ey = by - ay, L2 = ex * ex + ey * ey; if (!L2) continue;
    const t = Math.max(0, Math.min(1, ((s.cx - ax) * ex + (s.cy - ay) * ey) / L2)), d = Math.hypot(ax + ex * t - s.cx, ay + ey * t - s.cy);
    if (d < md) { md = d; const L = Math.sqrt(L2); dx = ex / L; dy = ey / L; }
  }
  return md === Infinity || Math.abs(dx * s.ux + dy * s.uy) >= Math.cos(SEAT.askew * Math.PI / 180);
}

/** The nearest platform of a place to a stretch of track (points round the place) that runs along it (`along`), with
 *  how far it is and which side of it the track runs. */
function nearest(pl: PlaceFileDef, pts: [number, number][], xy: (q: [number, number]) => [number, number]): { p: PlatformDef; s: Shape; d: number; side: number } | null {
  let best: { p: PlatformDef; s: Shape; d: number; side: number } | null = null;
  for (const p of pl.platforms ?? []) {
    const s = shapeOf(p, xy); if (!s || !along(s, pts)) continue;
    for (const q of (p.outline ?? p.edge ?? []).map(xy)) for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1]!, [bx, by] = pts[i]!, dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((q[0] - ax) * dx + (q[1] - ay) * dy) / L2));
      const x = ax + dx * t, y = ay + dy * t, d = Math.hypot(x - q[0], y - q[1]);
      if (!best || d < best.d) best = { p, s, d, side: Math.sign(across(s, x, y)) || 1 };
    }
  }
  return best;
}

/** A skeleton leg's calls each beside a platform: the nearest within SEAT.reach of the track the train's, the track eased
 *  across onto the line beside its edge, and the call's stopping point at its middle; its number told by the side
 *  (platformRef). A call with no platform within reach is left as it is. */
export function seatOnPlatforms(leg: RailLegDef, places: Record<string, PlaceFileDef>, origin: LatLon): void {
  const moved = new Map<string, Shape & { ll: (x: number, y: number) => [number, number] }>();
  for (const c of leg.calls) {
    const pl = places[c.place]; if (!pl?.platforms?.length || moved.has(c.place)) continue;
    const { xy, ll } = frame(pl);
    // (the track's points within 600 m of the place, by index)
    const idx: number[] = []; leg.track.forEach((q, i) => { const [x, y] = xy(q); if (Math.hypot(x, y) < 600) idx.push(i); });
    if (idx.length < 2) continue;
    const pts = idx.map(i => xy(leg.track[i]!)), n = nearest(pl, pts, xy);
    if (!n || n.d > SEAT.reach) continue;
    c.platform = platformRef(n.p, n.side, pl.platforms, xy);
    // the line beside its edge on the track's side, and the track eased onto it along the platform and off it either side
    // (only where it runs off the platform: one already beside an outline stays; a platform mapped only as its edge is
    // built from that edge outward, so its track belongs at EDGE from it)
    // (the gap where the train stands: from the track at the platform's middle to its outline or its mapped edge, not its
    // nearest point, which at a long platform's end can be beside a track that runs off it along its length: Venezia
    // Mestre's 5.5 m off its line-mapped island in the middle, 2 m at one end)
    // (and the line it's eased onto: EDGE from the outline's own edge where it stands, across the platform's middle, not
    // half its shape's width from its middle: an outline mapped as one irregular area round two platforms, Zug's "5;6",
    // is 90 m across, and its track was taken 46 m out)
    const s = n.s, gap = gapAtMiddle((n.p.outline ?? n.p.edge!).map(xy), pts, s, !!n.p.outline);
    const vMid = Math.abs(acrossAtMiddle(pts, s)), want = n.side * (n.p.outline ? Math.max(EDGE, vMid - gap + EDGE) : s.half + EDGE);
    const off = n.p.outline ? gap > SEAT.beside : Math.abs(gap - EDGE) > 1;
    if (off) for (const i of idx) {
      const [x, y] = xy(leg.track[i]!), u = (x - s.cx) * s.ux + (y - s.cy) * s.uy, v = across(s, x, y);
      if (Math.abs(v - want) > SEAT.reach + s.half) continue;
      const out = u < s.u0 ? s.u0 - u : u > s.u1 ? u - s.u1 : 0, w = out >= SEAT.ramp ? 0 : out ? 0.5 + 0.5 * Math.cos(Math.PI * out / SEAT.ramp) : 1;
      if (!w) continue;
      const dv = (want - v) * w; leg.track[i] = ll(x + s.vx * dv, y + s.vy * dv);
    }
    // (at the leg's end, a track stopping short of its platform's far end runs on beside it to there, less a buffer's
    // length: the train to a terminus comes in alongside its platform, not off its start, Roma Termini)
    if (c === leg.calls[leg.calls.length - 1] && idx.includes(leg.track.length - 1)) {
      // (on along the track's own end, as far as the platform reaches that way: a curved platform's straight shape would
      // bend it off the track)
      const [ex, ey] = xy(leg.track[leg.track.length - 1]!), [px, py] = xy(leg.track[leg.track.length - 2]!), L = Math.hypot(ex - px, ey - py) || 1, dx = (ex - px) / L, dy = (ey - py) / L;
      const reach = Math.max(...(n.p.outline ?? n.p.edge ?? []).map(q => { const [x, y] = xy(q); return (x - ex) * dx + (y - ey) * dy; })) - SEAT.buffer;
      for (let d = 20; d < reach; d += 20) leg.track.push(ll(ex + dx * d, ey + dy * d));
    }
    moved.set(c.place, { ...s, ll });
  }
  if (!moved.size) return;
  // the stopping points at the platforms' middles, along the track as it now runs
  const track = new Track(leg.track, origin);
  const stop = (place: string, at: number): number => {
    const m = moved.get(place); if (!m) return at;
    const [lat, lon] = m.ll(m.cx, m.cy), q = toXZ(lat, lon, origin);
    return Math.max(0, Math.min(track.length, track.nearest(q.x, q.z).s));
  };
  for (const c of leg.calls) c.at = stop(c.place, c.at);
  for (const st of leg.stations ?? []) st.at = stop(st.place, st.at);
  for (const sv of leg.services ?? []) if (!sv.track) for (const c of sv.calls ?? []) c.at = stop(c.place, c.at);
}
