// What the line and the stations do to the sound, worked out once from the network's data (pure, so the tests can
// check it): along a leg's track, how sharply it curves (for the flange squeal on tight curves) and where its switches
// and crossings are (the clatter through a station's throat, from the OSM nodes in the tracks data); and the roofs of
// the stations (canopies and train sheds) to tell an open platform from one under cover.
import { toXZ } from '../../sim/geo.ts';
import type { Track } from '../../sim/route.ts';
import type { LatLon, PlaceDef, TrackNetDef } from '../../sim/types.ts';

/** Metres between samples of the curvature. */
const STEP = 5;
/** Half the length over which the heading's change is measured, m: long enough to smooth OSM's kinks. */
const HALF = 20;
/** A switch or crossing counts when it's within this of the track, m. */
const NEAR = 3.5;

export interface LineAcoustics {
  /** Curvature (1/radius, 1/m) every STEP m from chainage 0. */
  curve: Float32Array;
  /** Chainages of the switches and diamond crossings on the track, ascending. */
  switches: number[];
}

/** A leg's track and its OSM nodes, measured. */
export function lineAcoustics(track: Track, net: TrackNetDef | undefined, origin: LatLon): LineAcoustics {
  const n = Math.max(1, Math.floor(track.length / STEP) + 1), curve = new Float32Array(n);
  const a = { x: 0, z: 0, dx: 0, dz: 0 }, b = { x: 0, z: 0, dx: 0, dz: 0 }, mid = { x: 0, z: 0, dx: 0, dz: 0 };
  for (let i = 0; i < n; i++) {
    const s = i * STEP, s0 = Math.max(0, s - HALF), s1 = Math.min(track.length, s + HALF);
    // near the ends there's no stretch either side to measure: left straight
    if (s - s0 < HALF / 2 || s1 - s < HALF / 2) continue;
    track.at(s0, a); track.at(s1, b);
    // the heading's change over the stretch, from the chord directions either side of s
    const m = track.at(s, mid);
    const h0 = Math.atan2(m.z - a.z, m.x - a.x), h1 = Math.atan2(b.z - m.z, b.x - m.x);
    let d = h1 - h0; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    curve[i] = Math.abs(d) / ((s1 - s0) / 2);
  }
  const switches: number[] = [];
  for (const node of net?.nodes ?? []) {
    if (node.kind !== 'switch' && node.kind !== 'crossing') continue;
    const p = toXZ(node.at[0], node.at[1], origin), near = track.nearest(p.x, p.z);
    if (Math.abs(near.offset) <= NEAR && near.s > 0 && near.s < track.length) switches.push(near.s);
  }
  switches.sort((x, y) => x - y);
  return { curve, switches };
}

/** The curvature at chainage s (1/m), interpolated. */
export function curveAt(l: LineAcoustics, s: number): number {
  const x = Math.max(0, s / STEP), i = Math.floor(x), f = x - i, c = l.curve;
  if (i >= c.length - 1) return c[c.length - 1] ?? 0;
  return c[i]! * (1 - f) + c[i + 1]! * f;
}

/** How many switches lie in (s0, s1] (either way round), for the wheels crossing them between frames. */
export function switchesCrossed(l: LineAcoustics, s0: number, s1: number): number {
  const lo = Math.min(s0, s1), hi = Math.max(s0, s1);
  let k = 0; for (const s of l.switches) { if (s > hi) break; if (s > lo) k++; }
  return k;
}

export type Roof = 'shed' | 'canopy';
export interface RoofShape { kind: Roof; xs: Float64Array; zs: Float64Array; minX: number; maxX: number; minZ: number; maxZ: number }

/** The canopies and train sheds of the places, as polygons in the frame. */
export function roofsOf(places: Iterable<PlaceDef>, origin: LatLon): RoofShape[] {
  const out: RoofShape[] = [];
  for (const p of places) for (const st of p.structures ?? []) {
    if ((st.kind !== 'canopy' && st.kind !== 'shed') || st.outline.length < 3) continue;
    const xs = new Float64Array(st.outline.length), zs = new Float64Array(st.outline.length);
    st.outline.forEach(([lat, lon], i) => { const q = toXZ(lat, lon, origin); xs[i] = q.x; zs[i] = q.z; });
    out.push({ kind: st.kind, xs, zs, minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) });
  }
  return out;
}

/** The roof over a point, a train shed first, or null in the open. */
export function roofAt(roofs: readonly RoofShape[], x: number, z: number): Roof | null {
  let found: Roof | null = null;
  for (const r of roofs) {
    if (x < r.minX || x > r.maxX || z < r.minZ || z > r.maxZ) continue;
    let inside = false;
    for (let i = 0, j = r.xs.length - 1; i < r.xs.length; j = i++) {
      const xi = r.xs[i]!, zi = r.zs[i]!, xj = r.xs[j]!, zj = r.zs[j]!;
      if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    }
    if (inside) { if (r.kind === 'shed') return 'shed'; found = 'canopy'; }
  }
  return found;
}
