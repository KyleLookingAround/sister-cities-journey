// The line as seen from the train: for every rail leg, the tracks of every run the passenger can take and the
// neighbouring lines of the four-track railway, sidings and junctions (leg.lines), each as ballast, concrete sleepers
// at their real 650 mm spacing and flat-bottom rails with a polished head; the overhead line equipment over the
// electrified ones (portals, drop tubes and registration arms, the contact and catenary wires and their droppers);
// and the stations (src/render/line/stations.ts), landmarks (src/render/line/landmarks.ts) and lineside things (signals,
// troughs, cabinets, scrub: src/render/line/lineside.ts) along it.
// Everything is cut into 100 m cells, each its own group, so frustum culling stays local; within a cell a LOD keeps the
// sleepers and the rails' full profile near the camera only (M.sleeperLod); the rails' heads, merged per 1 km block, to M.railLod; beyond
// that the track bed's painted sleepers and rails stand in, blurred smoothly by the mipmaps. Instanced and merged
// throughout; nothing here allocates per frame or changes the journey.
import * as THREE from 'three';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import type { RailLegDef, RouteDef, TrackNetDef } from '../../sim/types.ts';
import { toXZ, toLatLon } from '../../sim/geo.ts';
import { Track, runIds, runOf } from '../../sim/route.ts';
import { strands } from '../../sim/tracks.ts';
import { mapColor } from '../palette.ts';
import { BED, BED_ALONG, Builder, M, Path2, ballastTex, bedTex, concreteTex, matte, shiny, TrackIndex, type DrawnTrack, type LineCtx } from './linekit.ts';
import { buildStations, stationsDrawn } from './stations.ts';
import { ROAD } from '../../sim/stops.ts';
import { LOW_FLOOR, SUSPENDED_BEAM, lowFloor } from '../../sim/units.ts';
import { buildLandmarks, claimLandmarks, landmarkOwners } from './landmarks.ts';
import { newSharedKits, type SharedKits } from './shared-kits.ts';
import { buildCrossings } from './junctions.ts';
import { buildStyleAt } from '../../sim/packs.ts';
import { buildLineside, claimSignals, signalOwnersOf } from './lineside.ts';
import { buildTunnels } from './tunnels.ts';
import { farByName, farLimit } from '../view/cull.ts';
import { buildDecals, type DecalAtlas, type Decor } from '../art/decals.ts';

export interface Ground { heightAt(x: number, z: number): number; railLevel(x: number, z: number): number; railIn?(x0: number, z0: number, x1: number, z1: number): boolean;
  /** Whether nothing grows at (x, z): water, the sea, a beach (the world's bareAt). */
  bare?(x: number, z: number): boolean }

const CELL = 100, CHUNK = 1250, BLOCK = 2500;
/** m from the camera beyond which a chunk's masts and booms, its insulators, and its faint far wires aren't drawn. */
const OLE_FAR = 900, INSULATOR_FAR = 300, WIRES_FAR = 1100;
/** m from the camera over which the near wires fade out (the faint far ones go on under them). */
const WIRES_NEAR = 170;
/** m beyond which a chunk's track bed isn't drawn: a strip a few pixels across at most, deep in the haze. */
const BED_FAR = 2500;
const BED_BLOCK = 1500;     // m: the bed and shoulders of every track in a block of this size are one pair of meshes
/** A drawn piece of track's place on one lattice along the line, whatever piece it's drawn in: `at(s)`, the chainage of
 *  the route's rail leg whose track is nearest (counted the way the piece runs), read every ANCHOR m along the piece and
 *  taken as running evenly between; or, for a piece across every leg (a junction's other line), the distance along its
 *  own direction in the frame. Its sleepers lie half a gap past each multiple of the gap in it (sleepersOf), and its bed's
 *  texture runs by it (ribbon), less `base`, a whole number of the texture's lengths, to keep the numbers small. The
 *  route's legs, not the drawing leg's or its section's own track: laid from each piece's own start, or by the chainage
 *  of whichever leg or section drew it, the sleepers and the ballast moved with which was built first (onceOnly), and
 *  two shots of Box Tunnel's west mouth from one build differed by 2% of the picture; and one reading at the piece's
 *  start left them 4 cm apart on a curve from two starts (18 December). Pieces of one track meeting end to end share
 *  the lattice: no sleeper twice at the join (a piece lays from 0 up to but not at its length), none missing. Made once
 *  a piece. */
type Lattice = { at(s: number): number; base: number; ss: Float64Array; lo: Float64Array; hi: Float64Array };
const latticeRefs = new WeakMap<object, Track[]>(), lattices = new WeakMap<object, Lattice>();
const ANCHOR = 25;
/** m of line a repeat of the shoulders' ballast texture. */
const SHOULDER_ALONG = 1.2;
function latticeOf(P: { length: number; at(s: number): { x: number; z: number; dx: number; dz: number } }, route: RouteDef): Lattice {
  const had = lattices.get(P); if (had) return had;
  let refs = latticeRefs.get(route.legs);
  if (!refs) { refs = route.legs.flatMap(l => (l.kind === 'rail' && l.track.length > 1 ? [new Track(l.track, route.origin)] : [])); latticeRefs.set(route.legs, refs); }
  const L = P.length, n = Math.max(1, Math.ceil(L / ANCHOR)), ss = new Float64Array(n + 1);
  // the chainage at the piece's s: on the nearest leg's track, signed the way the piece runs (null across every leg)
  const read = (s: number, t?: Track, sign?: number): { t: Track; sign: number; c: number } | null => {
    const p = P.at(s);
    if (t) return { t, sign: sign!, c: sign! * t.nearest(p.x, p.z).s };
    let best: { t: Track; s: number; d: number } | null = null;
    for (const r of refs!) { const q = r.nearest(p.x, p.z), d = Math.abs(q.offset); if (!best || d < best.d - 1e-6) best = { t: r, s: q.s, d }; }
    if (!best) return null;
    const m = best.t.at(best.s), dot = p.dx * m.dx + p.dz * m.dz;
    return Math.abs(dot) > 0.7 ? { t: best.t, sign: Math.sign(dot), c: Math.sign(dot) * best.s } : null;
  };
  // each stretch between anchors on its own leg's reading at both ends; the next stretch starts from its own reading
  // (the same point, the same number, but for where the nearest leg changes)
  const lo = new Float64Array(n), hi = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    const s0 = k * ANCHOR, s1 = Math.min(L, s0 + ANCHOR), a = read(s0), b = a && read(s1, a.t, a.sign);
    if (a && b && b.c > a.c) { lo[k] = a.c; hi[k] = b.c; }
    else { const p = P.at(s0); lo[k] = p.x * p.dx + p.z * p.dz; hi[k] = lo[k]! + (s1 - s0); }
    ss[k] = s0; ss[k + 1] = s1;
  }
  const at = (s: number) => {
    const k = Math.max(0, Math.min(n - 1, Math.floor(s / ANCHOR))), s0 = ss[k]!, s1 = ss[k + 1]!;
    return lo[k]! + (hi[k]! - lo[k]!) * (s1 > s0 ? (s - s0) / (s1 - s0) : 0);
  };
  const out: Lattice = { at, base: Math.floor(lo[0]! / BED_ALONG) * BED_ALONG, ss, lo, hi };
  lattices.set(P, out); return out;
}
/** A piece's sleepers (m along it), half a gap past each multiple of the gap in its lattice (latticeOf). */
function sleepersOf(P: { length: number; at(s: number): { x: number; z: number; dx: number; dz: number } }, route: RouteDef): number[] {
  const g = M.sleeperGap, lat = latticeOf(P, route), out: number[] = [];
  for (let k = 0; k < lat.lo.length; k++) {
    const s0 = lat.ss[k]!, s1 = lat.ss[k + 1]!, c0 = lat.lo[k]!, c1 = lat.hi[k]!;
    if (!(c1 > c0)) continue;
    for (let v = Math.ceil((c0 - g / 2) / g) * g + g / 2; v < c1; v += g) { const s = s0 + (v - c0) / (c1 - c0) * (s1 - s0); if (s >= s0 && s < s1) out.push(s); }
  }
  return out;
}
const RAIL_BLOCK = 1000;    // m: the rails' heads beyond the sleepers (to M.railLod) of every track in a block of this size are one mesh

/** Each track drawn once, whichever legs map it: a leg's pieces of track (and any stretch of one) within ONCE m of a track
 *  a leg or section before it drew are left out (the other direction's corridor, a line sharing the same rails into a
 *  station), and what's left is remembered for the next. Kept per route (its legs, which a section's copy shares). */
const ONCE = 1.2, ONCE_CELL = 10;
const drawnTracks = new WeakMap<object, Map<number, number[]>>();
const gridKey = (i: number, j: number) => (i + 100000) * 200003 + (j + 100000);
/** Whether a track a leg before this one drew passes within `r` m of a point. */
function drawnNear(route: RouteDef, x: number, z: number, r = ONCE): boolean {
  const grid = drawnTracks.get(route.legs); if (!grid) return false;
  const i0 = Math.floor(x / ONCE_CELL), j0 = Math.floor(z / ONCE_CELL), n = Math.ceil(r / ONCE_CELL);
  for (let i = i0 - n; i <= i0 + n; i++) for (let j = j0 - n; j <= j0 + n; j++) {
    const l = grid.get(gridKey(i, j)); if (!l) continue;
    for (let k = 0; k < l.length; k += 4) { const ax = l[k]!, az = l[k + 1]!, ex = l[k + 2]! - ax, ez = l[k + 3]! - az, L2 = ex * ex + ez * ez || 1e-9, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / L2)); if (Math.hypot(ax + ex * t - x, az + ez * t - z) < r) return true; }
  }
  return false;
}
function onceOnly(route: RouteDef, net: TrackNetDef): TrackNetDef {
  let grid = drawnTracks.get(route.legs); if (!grid) { grid = new Map(); drawnTracks.set(route.legs, grid); }
  const o = route.origin, key = gridKey;
  const near = (x: number, z: number) => {
    const i0 = Math.floor(x / ONCE_CELL), j0 = Math.floor(z / ONCE_CELL);
    for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - 1; j <= j0 + 1; j++) {
      const l = grid.get(key(i, j)); if (!l) continue;
      for (let k = 0; k < l.length; k += 4) { const ax = l[k]!, az = l[k + 1]!, ex = l[k + 2]! - ax, ez = l[k + 3]! - az, L2 = ex * ex + ez * ez || 1e-9, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / L2)); if (Math.hypot(ax + ex * t - x, az + ez * t - z) < ONCE) return true; }
    }
    return false;
  };
  const pieces: TrackNetDef['pieces'] = [];
  for (const pc of net.pieces) {
    // the runs of the piece not already drawn (a point and the middle of its step both clear)
    const xz = pc.points.map(([la, lo]) => toXZ(la, lo, o)), free = xz.map((p, k) => !near(p.x, p.z) || (k > 0 && !near((p.x + xz[k - 1]!.x) / 2, (p.z + xz[k - 1]!.z) / 2)));
    let run: [number, number][] = [];
    pc.points.forEach((pt, k) => { if (free[k]) run.push(pt); else { if (run.length > 1) pieces.push({ ...pc, points: run }); run = []; } });
    if (run.length > 1) pieces.push({ ...pc, points: run });
  }
  for (const pc of pieces) { const xz = pc.points.map(([la, lo]) => toXZ(la, lo, o)); for (let k = 1; k < xz.length; k++) {
    const a = xz[k - 1]!, b = xz[k]!;
    for (let i = Math.floor((Math.min(a.x, b.x) - ONCE) / ONCE_CELL); i <= Math.floor((Math.max(a.x, b.x) + ONCE) / ONCE_CELL); i++) for (let j = Math.floor((Math.min(a.z, b.z) - ONCE) / ONCE_CELL); j <= Math.floor((Math.max(a.z, b.z) + ONCE) / ONCE_CELL); j++) {
      const kk = key(i, j); let l = grid.get(kk); if (!l) { l = []; grid.set(kk, l); } l.push(a.x, a.z, b.x, b.z);
    }
  } }
  // the switches and buffers where a piece kept still ends or meets another
  const ends = new Set(pieces.flatMap(pc => [pc.points[0]!.join(','), pc.points[pc.points.length - 1]!.join(',')]));
  return { pieces, nodes: net.nodes.filter(nd => ends.has(nd.at.join(',')) || pieces.some(pc => pc.points.some(p => p[0] === nd.at[0] && p[1] === nd.at[1]))) };
}

/** A leg is drawn in sections of about SECTION m of its chainage, each built when the camera comes within SHOW m of it
 *  and dropped beyond DROP (a long line's sleepers, masts and wires would be millions of things built at once), those
 *  within FIRST_REACH (SHOW) of the camera before the start screen and the rest behind it. A leg up to SHORT m is one
 *  section, the leg whole, built by the same rule (so a short leg out of sight, Oxford Road's two at Piccadilly from
 *  Stockport, is no longer built before the start screen: 2.7 s of the line's 7.7 s at 4x CPU, 15 December).
 *  Each cut is moved to the nearest place at least CUT_CLEAR m from every station the leg calls at or passes and
 *  outside every feature's span (CUT_EDGE m spare), so no station, platform or structure is ever split: halving a station
 *  was what cost a sectioned short line its draw calls (two halves of Stockport to Piccadilly cost 22 more at Stockport),
 *  and why legs up to 15 km were built whole before the start screen until 14 December (Stockport to Piccadilly's 10 km
 *  was a 5 s task on a phone before it could show). A leg longer than LONG with no safe place for a cut is cut where the
 *  even spacing falls, as before; a shorter one goes without that cut, and with none is one section. What a sectioned
 *  leg draws of what it shares with other legs is claimed in the journey's order whatever order it's built in (Claim,
 *  claimSection): Piccadilly is the journey's own leg's, as when it was built whole. */
const LONG = 15000, SHORT = 3000, SECTION = 2500, SHOW = 3200, DROP = 5500, CUT_CLEAR = 400, CUT_EDGE = 20;
/** m round the camera built at once before the start screen (all it can see: nothing comes into view once the player
 *  has pressed start); the rest a section at a time behind it, nearest first. */
export const FIRST_REACH = SHOW;
interface Section { route: RouteDef; leg: RailLegDef; claim: Claim; order: number; whole?: boolean; net?: TrackNetDef; places: string[] | null; ground: Ground; dress?: { decor: Decor; atlas: DecalAtlas }; parent: THREE.Group; a: number; b: number; box: [number, number, number, number]; group: THREE.Group | null }

/** A leg drawn in sections: its own track, and where along it a leg before it drew the railway (every SH m, filled in
 *  for each section as it's claimed, claimSection). */
interface Claim {
  main: Track;
  sharedAt: Uint8Array;
}
const SH = 20;
function sharedAlong(route: RouteDef, main: Track): Uint8Array { return Uint8Array.from({ length: Math.ceil(main.length / SH) + 1 }, (_, k) => { const p = main.at(k * SH); return drawnNear(route, p.x, p.z, 2) ? 1 : 0; }); }
/** A sectioned leg at its turn: its signals claimed (the leg's own data, each mapped signal the first leg's). */
function claimLeg(route: RouteDef, leg: RailLegDef, main: Track): Claim {
  claimSignals(route.legs, leg);
  return { main, sharedAt: new Uint8Array(Math.ceil(main.length / SH) + 1) };
}

/** The track(s), OLE, stations and landmarks for every rail leg: a short one built now, a long one in sections as the
 *  camera nears them (updateLine); with `dress`, the culture packs' decals along it (src/render/art/decals.ts; the page
 *  seals the atlas after). */
export function buildLine(route: RouteDef, ground: Ground, dress?: { decor: Decor; atlas: DecalAtlas }, opts: { whole?: boolean } = {}): THREE.Group {
  const root = new THREE.Group(); root.name = 'line';
  // the structures and churches of every leg and section, merged per block (src/render/line/shared-kits.ts)
  const kits = newSharedKits(route.legs); root.add(kits.group); root.userData.kits = kits;
  const sections: Section[] = [];
  // (each leg's claims at its turn: those up to LONG in the journey's order, then the longer, the order they were decided
  // in when only the longer were sectioned; with `whole`, for the checks, the legs up to LONG built whole as then)
  // (a leg built whole claims first what the sections of the legs before it near it would: src/render/line/line.ts, claimSection)
  const later: { leg: RailLegDef; main: Track; cuts: number[]; g: THREE.Group; order: number }[] = [];
  route.legs.forEach((leg, i) => {
    if (leg.kind !== 'rail') return;
    const main = new Track(leg.track, route.origin), cuts = main.length > (opts.whole ? LONG : SHORT) ? cutsOf(leg, main.length) : [];
    if (!cuts.length && opts.whole) { claimBefore(sections, i, boxOf(main, 0, main.length)); root.add(buildLeg(route, leg, ground, dress)); return; }
    const g = new THREE.Group(); g.name = `line:${leg.id}`; root.add(g);
    // (a leg with no cuts: one section, the leg whole, built as the others are when the camera nears it; its claims as
    // building it whole makes them, at its turn: claimSection)
    if (!cuts.length) { claimSignals(route.legs, leg); sections.push({ route, leg, claim: { main, sharedAt: new Uint8Array(Math.ceil(main.length / SH) + 1) }, order: i, whole: true, ground, ...(dress ? { dress } : {}), parent: g, a: 0, b: main.length, box: boxOf(main, 0, main.length), group: null, places: null }); return; }
    if (main.length > LONG) { later.push({ leg, main, cuts, g, order: route.legs.length + i }); return; }
    sectionsOf(leg, main, cuts, g, claimLeg(route, leg, main), i);
  });
  for (const { leg, main, cuts, g, order } of later) sectionsOf(leg, main, cuts, g, claimLeg(route, leg, main), order);
  function sectionsOf(leg: RailLegDef, main: Track, cuts: number[], g: THREE.Group, claim: Claim, order: number): void {
    const ends = [0, ...cuts, main.length];
    for (let k = 0; k + 1 < ends.length; k++) {
      const a = ends[k]!, b = ends[k + 1]!;
      sections.push({ route, leg, claim, order, ground, ...(dress ? { dress } : {}), parent: g, a, b, box: boxOf(main, a, b), group: null, places: null });
    }
  }
  root.userData.sections = sections; root.userData.route = route;
  kits.flush();
  return root;
}

/** The box (x0, z0, x1, z1) round a leg's track from a to b along it. */
function boxOf(main: Track, a: number, b: number): [number, number, number, number] {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let s = a; s <= b + 1; s += 50) { const p = main.at(Math.min(s, b)); x0 = Math.min(x0, p.x); z0 = Math.min(z0, p.z); x1 = Math.max(x1, p.x); z1 = Math.max(z1, p.z); }
  return [x0, z0, x1, z1];
}
/** m round a section's box within which another leg's section or a leg built whole may share its tracks or stations. */
const NEAR_BOX = 300;
const meet = (p: readonly number[], q: readonly number[]) => p[0]! - NEAR_BOX < q[2]! && q[0]! - NEAR_BOX < p[2]! && p[1]! - NEAR_BOX < q[3]! && q[1]! - NEAR_BOX < p[3]!;
/** Claim for the sections of the legs before `order` near `box` what they'd draw, before what's there is drawn (and
 *  each such leg's first section, which takes the stations with no platforms mapped, as a leg built whole does). */
function claimBefore(sections: Section[], order: number, box: readonly number[]): void {
  for (const o of sections) if (o.order < order && o.places === null && (meet(o.box, box) || o.a === 0)) claimSection(sections, o);
}
/** A section's tracks and stations, claimed once and kept (the first time it's built, or before a section or leg after
 *  it in the journey's order near it claims its own): the sections of the legs before it near it first, so what several
 *  legs map is the first's in the journey's order whatever order they're built in; then its tracks (the leg's network
 *  within it, less what's claimed already) and the stations along it no other has, whose platforms its tracks reach
 *  (within 40 m, as src/render/line/stations.ts asks; a station with no platforms mapped, any). */
function claimSection(sections: Section[], sc: Section): void {
  if (sc.places !== null) return;
  sc.places = [];
  claimBefore(sections, sc.order, sc.box);
  if (sc.whole) { claimWhole(sc); return; }
  // where a leg before it drew the railway along it, then its named landmarks there (as a leg built whole decides them)
  const c = sc.claim, k0 = Math.floor(sc.a / SH), k1 = Math.min(c.sharedAt.length - 1, Math.ceil(sc.b / SH));
  for (let k = k0; k <= k1; k++) { const p = c.main.at(k * SH); c.sharedAt[k] = drawnNear(sc.route, p.x, p.z, 2) ? 1 : 0; }
  const shared = (s: number) => c.sharedAt[Math.max(0, Math.min(c.sharedAt.length - 1, Math.round(s / SH)))] === 1;
  claimLandmarks(sc.route.legs, { ...sc.leg, features: sc.leg.features.filter(f => inWindow(f, sc.a, sc.b, c.main.length)) }, shared);
  const { leg, places } = clipLeg(sc.route, sc.leg, sc.a, sc.b);
  if (leg.network) sc.net = onceOnly(sc.route, leg.network);
  const o = sc.route.origin, lines = sc.net ? sc.net.pieces.map(pc => pc.points) : [leg.track, ...(leg.lines ?? []).map(l => l.points)];
  const segs = lines.map(pts => pts.map(([la, lo]) => toXZ(la, lo, o)));
  const reaches = (x: number, z: number) => segs.some(l => l.some((a, k) => { const b = l[k + 1]; if (!b) return false; const ex = b.x - a.x, ez = b.z - a.z, L2 = ex * ex + ez * ez || 1e-9, t = Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.z) * ez) / L2)); return Math.hypot(a.x + ex * t - x, a.z + ez * t - z) <= 40; }));
  const drawn = stationsDrawn(sc.route);
  // (a leg's first section takes every station with no platforms mapped not yet drawn, wherever it is, as a leg built
  // whole does)
  if (sc.a === 0) for (const [id, pl] of Object.entries(sc.route.places)) if (!pl.platforms?.length && pl.structures?.length && !drawn.has(id) && !places.includes(id)) places.push(id);
  for (const id of places) {
    const pl = sc.route.places[id]; if (!pl || drawn.has(id) || (!pl.platforms?.length && !pl.structures?.length)) continue;
    const pts = (pl.platforms ?? []).flatMap(p => p.outline ?? []).map(([la, lo]) => toXZ(la, lo, o));
    if (pts.length && !pts.some(q => reaches(q.x, q.z))) continue;
    drawn.add(id); sc.places.push(id);
  }
}

/** Where a leg is cut into sections (m along it, in order): about every SECTION m, each cut moved to the nearest place
 *  (10 m steps, at most half a section either way) CUT_CLEAR m from its stations and ends and outside its features'
 *  spans; a leg longer than LONG keeps the even cut where there's no such place, a shorter one goes without it. */
function cutsOf(leg: RailLegDef, length: number): number[] {
  const n = Math.ceil(length / SECTION); if (n < 2) return [];
  const stations = [...leg.calls.map(c => c.at), ...leg.passes.map(p => p.at)];
  const spans = leg.features.map(f => [Math.min(f.from, f.to) - CUT_EDGE, Math.max(f.from, f.to) + CUT_EDGE] as const);
  const ok = (s: number) => s >= CUT_CLEAR && s <= length - CUT_CLEAR && stations.every(t => Math.abs(t - s) >= CUT_CLEAR) && spans.every(([a, b]) => s < a || s > b);
  const out: number[] = [], reach = length / n / 2;
  for (let k = 1; k < n; k++) {
    const want = k * length / n; let cut: number | null = null;
    for (let d = 0; d <= reach && cut === null; d += 10) cut = ok(want - d) ? want - d : ok(want + d) ? want + d : null;
    if (cut === null && length > LONG) cut = want;
    if (cut !== null && cut > (out.at(-1) ?? 0) + CUT_CLEAR) out.push(cut);
  }
  return out;
}

/** Build the long legs' sections near (x, z) and drop those far off: at most one built a call once started (a few tens
 *  of milliseconds each), all within `reach` on the first. Calls back with each group added or dropped (for the culler). */
export function updateLine(root: THREE.Object3D, x: number, z: number, added: (g: THREE.Object3D) => void, dropped: (g: THREE.Object3D) => void, all = false, reach = SHOW, now = false): number {
  const sections = root.userData.sections as Section[] | undefined; if (!sections?.length) return 0;
  const d = (sc: Section) => Math.hypot(Math.max(sc.box[0] - x, 0, x - sc.box[2]), Math.max(sc.box[1] - z, 0, z - sc.box[3]));
  let built = 0, waiting = 0;
  for (const sc of sections) {
    const dist = d(sc);
    if (sc.group && dist > DROP) {
      (root.userData.kits as SharedKits | undefined)?.drop(sc.group);
      dropped(sc.group); sc.group.removeFromParent(); sc.group.traverse(o => { (o as THREE.Mesh).geometry?.dispose(); }); sc.group = null;
    }
  }
  for (const sc of [...sections].sort((p, q) => d(p) - d(q))) {
    if (sc.group || d(sc) > SHOW) continue;
    if ((built && !all) || d(sc) > reach) { waiting++; continue; }
    // not till the rail's level under it has streamed in (its viaducts would stand at a stand-in level); but `now`, the
    // start's own, with the level as it is, as a leg built whole before the start screen always was
    if (!now && sc.ground.railIn && !sc.ground.railIn(...sc.box)) { waiting++; continue; }
    claimSection(sections, sc);
    const leg = sc.whole ? (sc.net ? { ...sc.leg, network: sc.net } : sc.leg) : clipLeg(sc.route, sc.leg, sc.a, sc.b, sc.net).leg;
    const r: RouteDef = { ...sc.route, places: Object.fromEntries(sc.places!.map(p => [p, sc.route.places[p]!])) };
    const g = buildLeg(r, leg, sc.ground, sc.dress, { sharedAt: sc.claim.sharedAt, from: sc.a }); g.name = `section:${Math.round(sc.a)}`;
    sc.parent.add(g); sc.group = g; added(g); built++;
  }
  // the shared blocks merged again where a section came or went, and the culler told
  const kits = root.userData.kits as SharedKits | undefined;
  if (kits?.flush()) { dropped(kits.group); added(kits.group); }
  return waiting;
}

/** What each built section drew (for the checks: dropped and built again, it draws the same): its meshes' vertices and
 *  instances by name, its pieces of the shared blocks, its stations, named landmarks and signals. */
export function lineInventory(root: THREE.Object3D): Record<string, { meshes: Record<string, number>; kits: Record<string, number>; stations: string[]; landmarks: string[]; signals: string[] }> {
  const out: ReturnType<typeof lineInventory> = {}, kits = root.userData.kits as SharedKits | undefined;
  for (const sc of (root.userData.sections ?? []) as Section[]) {
    if (!sc.group) continue;
    const meshes: Record<string, number> = {}, stations: string[] = [], landmarks: string[] = [], signals: string[] = [];
    sc.group.traverse(o => {
      const m = o as THREE.Mesh; if (m.isMesh) meshes[m.name] = (meshes[m.name] ?? 0) + (m.geometry.getAttribute('position')?.count ?? 0) * ((o as THREE.InstancedMesh).isInstancedMesh ? (o as THREE.InstancedMesh).count : 1);
      if (o.name.startsWith('station:')) stations.push(o.name.slice(8));
      if (o.name === 'landmarks') landmarks.push(...(o.userData.drawn ?? []) as string[]);
      if (o.name === 'lineside') signals.push(...(o.userData.signals ?? []) as string[]);
    });
    out[`${sc.leg.id}@${Math.round(sc.a)}`] = { meshes, kits: kits?.piecesOf(sc.group) ?? {}, stations: stations.sort(), landmarks: landmarks.sort(), signals: signals.sort() };
  }
  return out;
}

/** Whose each station, named landmark and mapped signal is on the line (for the checks): a station by the leg that drew
 *  it or a section's leg that claimed it (once built); the landmarks and signals by their owners. */
export function lineOwners(root: THREE.Object3D, claim = false): { stations: Record<string, string[]>; landmarks: Record<string, string>; signals: Record<string, string> } {
  const route = root.userData.route as RouteDef, stations: Record<string, string[]> = {};
  // (with `claim`, every section of the legs up to LONG claimed first, built or not, in the journey's order: what the
  // line built whole would draw of them)
  if (claim) { const all = (root.userData.sections ?? []) as Section[]; for (const sc of [...all].sort((p, q) => p.order - q.order)) if (sc.order < route.legs.length) claimSection(all, sc); }
  const own = (p: string, leg: string) => { const l = stations[p] ??= []; if (!l.includes(leg)) l.push(leg); };
  const sections = (root.userData.sections ?? []) as Section[], parents = new Set(sections.map(s => s.parent));
  for (const c of root.children) if (c.name.startsWith('line:') && !parents.has(c as THREE.Group)) c.traverse(o => { if (o.name.startsWith('station:')) own(o.name.slice(8), c.name.slice(5)); });
  for (const sc of sections) for (const p of sc.places ?? []) own(p, sc.leg.id);
  return { stations, landmarks: landmarkOwners(route.legs), signals: signalOwnersOf(route.legs) };
}

/** A leg built as one section claims what building it whole claims, in that order: where a leg before it drew the
 *  railway along it, its named landmarks off that, its network less what's drawn, then every station not yet drawn
 *  whose platforms its tracks come within 40 m of (or with none mapped), as src/render/line/stations.ts takes them. */
function claimWhole(sc: Section): void {
  const route = sc.route, leg = sc.leg, main = sc.claim.main;
  sc.claim.sharedAt.set(sharedAlong(route, main));
  const shared = (s: number) => sc.claim.sharedAt[Math.max(0, Math.min(sc.claim.sharedAt.length - 1, Math.round(s / SH)))] === 1;
  claimLandmarks(route.legs, leg, shared);
  if (leg.network) sc.net = onceOnly(route, leg.network);
  const index = new TrackIndex(tracksOf(route, leg, sc.net, main, new Path2(leg.track.map(([la, lo]) => toXZ(la, lo, route.origin)))));
  const drawn = stationsDrawn(route);
  for (const [id, pl] of Object.entries(route.places)) {
    if (!pl.platforms?.length && !pl.structures?.length) continue;
    if (drawn.has(id)) continue;
    const pts = (pl.platforms ?? []).flatMap(p => p.outline ?? []).map(([la, lo]) => toXZ(la, lo, route.origin));
    if (pts.length && !pts.some(q => index.nearest(q.x, q.z, 40))) continue;
    drawn.add(id); sc.places!.push(id);
  }
}

/** Whether a feature is a section's from a to b along a leg `length` long: a point within it, a span reaching into it
 *  (the first section's from before the leg's start, the last's to past its end: a landmark beyond a terminus). */
const inWindow = (f: { from: number; to: number }, a: number, b: number, length: number): boolean => {
  const lo = a <= 0 ? -Infinity : a, hi = b >= length - 0.5 ? Infinity : b;
  return f.from === f.to ? f.from >= lo && f.from < hi : f.to >= lo && f.from < hi;
};
/** A leg cut to the chainage from a to b: its tracks (`claimed`, the section's own as first claimed, where given),
 *  neighbouring lines, features, signals and stops within it (cut where they cross its ends), measured from a; and the
 *  places whose stations stand along it. */
function clipLeg(route: RouteDef, leg: RailLegDef, a: number, b: number, claimed?: TrackNetDef): { leg: RailLegDef; places: string[] } {
  const o = route.origin, main = new Track(leg.track, o), n = leg.track.length, M = 120, REACH = 250;
  let i0 = 0; while (i0 < n - 2 && main.ss[i0 + 1]! <= a - M) i0++;
  let i1 = n - 1; while (i1 > 1 && main.ss[i1 - 1]! >= b + M) i1--;
  const win = new Track(leg.track.slice(i0, i1 + 1), o), s0 = main.ss[i0]!, lo = a - s0, hi = b - s0;
  let bx0 = Infinity, bz0 = Infinity, bx1 = -Infinity, bz1 = -Infinity;
  for (let k = 0; k < win.xs.length; k++) { bx0 = Math.min(bx0, win.xs[k]!); bz0 = Math.min(bz0, win.zs[k]!); bx1 = Math.max(bx1, win.xs[k]!); bz1 = Math.max(bz1, win.zs[k]!); }
  const near = (lat: number, lon: number) => { const p = toXZ(lat, lon, o); if (p.x < bx0 - REACH || p.x > bx1 + REACH || p.z < bz0 - REACH || p.z > bz1 + REACH) return null; return win.nearest(p.x, p.z); };
  const inside = (q: { s: number; offset: number } | null, reach = REACH) => !!q && q.s >= lo && q.s < hi && Math.abs(q.offset) < reach;
  /** The runs of a polyline inside the window, cut exactly where it crosses the window's ends. */
  const clip = (pts: [number, number][], reach = REACH): [number, number][][] => {
    const out: [number, number][][] = []; let run: [number, number][] = [], prev: { p: [number, number]; q: { s: number; offset: number } | null; in: boolean } | null = null;
    for (const p of pts) {
      const q = near(p[0], p[1]), ins = inside(q, reach);
      if (prev && prev.in !== ins && prev.q && q && Math.abs(prev.q.offset) < reach && Math.abs(q.offset) < reach) {
        const bound = (prev.q.s < lo) !== (q.s < lo) ? lo : hi, t = (bound - prev.q.s) / ((q.s - prev.q.s) || 1);
        if (t > 0 && t < 1) run.push([prev.p[0] + (p[0] - prev.p[0]) * t, prev.p[1] + (p[1] - prev.p[1]) * t]);
      }
      if (ins) run.push(p); else if (run.length) { if (run.length > 1) out.push(run); run = []; }
      prev = { p, q, in: ins };
    }
    if (run.length > 1) out.push(run);
    return out;
  };
  const track = clip(leg.track, 1e9).sort((x, y) => y.length - x.length)[0] ?? leg.track.slice(i0, i1 + 1);
  const shift = <T>(xs: T[] | undefined, get: (x: T) => number, set: (x: T, s: number) => T) => xs?.filter(x => get(x) >= a && get(x) < b).map(x => set(x, get(x) - a));
  const steps = <V>(xs: [number, V][] | undefined): [number, V][] | undefined => { if (!xs) return undefined; const at = xs.filter(([s]) => s <= a).pop() ?? xs[0]; return [...(at ? [[0, at[1]] as [number, V]] : []), ...xs.filter(([s]) => s > a && s < b).map(([s, v]) => [s - a, v] as [number, V])]; };
  const net = claimed ?? (leg.network ? {
    pieces: leg.network.pieces.flatMap(pc => clip(pc.points).map(points => ({ ...pc, points }))),
    nodes: leg.network.nodes.filter(nd => inside(near(nd.at[0], nd.at[1]))),
  } : undefined);
  const out: RailLegDef = {
    ...leg, track, services: undefined,
    speeds: steps(leg.speeds) ?? leg.speeds, ...(leg.electrified ? { electrified: steps(leg.electrified) } : {}), profile: undefined,
    features: leg.features.filter(f => inWindow(f, a, b, main.length)).map(f => ({ ...f, from: Math.max(f.from, a) - a, to: Math.min(f.to, b) - a })),
    calls: shift(leg.calls, c => c.at, (c, s) => ({ ...c, at: s })) ?? [], passes: shift(leg.passes, c => c.at, (c, s) => ({ ...c, at: s })) ?? [],
    ...(leg.signals ? { signals: shift(leg.signals, x => x.s, (x, s) => ({ ...x, s })) } : {}),
    ...(leg.lines ? { lines: leg.lines.flatMap(l => clip(l.points).map(points => ({ ...l, points }))) } : {}),
    ...(net ? { network: net } : {}),
  };
  // (a place whose nearest point is the leg's very end, a terminus whose node lies past where its track stops, is the
  // last section's: by the window's half-open end it fell in none, and its station was never drawn)
  const last = b >= main.length - 0.5, atEnd = (q: { s: number; offset: number } | null) => last && !!q && q.s >= hi - 0.01 && Math.abs(q.offset) < 400;
  const places = Object.entries(route.places).filter(([, p]) => { const q = near(p.lat, p.lon); return inside(q, 400) || atEnd(q); }).map(([id]) => id);
  return { leg: out, places };
}

/** A leg's tracks as drawn: every track OSM maps along it, joined into strands through the switches (src/sim/tracks.ts),
 *  where it has its network (`net`, what of it is the leg's to draw); else the default run whole, then each other
 *  run's stretches more than 1.5 m from what's drawn already, then the neighbouring lines. */
function tracksOf(route: RouteDef, leg: RailLegDef, net: TrackNetDef | undefined, main: Track, mainPath: Path2): DrawnTrack[] {
  const xz = (lat: number, lon: number) => toXZ(lat, lon, route.origin);
  const toPath = (pts: [number, number][]) => new Path2(pts.map(([lat, lon]) => xz(lat, lon)));
  const tracks: DrawnTrack[] = [];
  if (net) {
    // beds sink a little more for each track lower in precedence, so where tracks meet they never fight for depth
    strands(net, route.origin).forEach((st, i) => tracks.push({ path: new Path2(st.pts), kind: i === 0 ? 'run' : 'line', electrified: st.electrified, ref: st.ref, service: st.service, covered: st.covered, tunnel: st.tunnel, sink: st.rank * 0.012 + (i % 6) * 0.002, ends: st.ends }));
  } else {
    // (a line that says nothing of its wires is wired, but never a bus's road or a ferry's course)
    const wiredDefault: [number, boolean][] = [[0, leg.mode !== 'bus' && leg.mode !== 'ferry']];
    tracks.push({ path: mainPath, kind: 'run', electrified: (leg.electrified ?? wiredDefault).some(e => e[1]), sink: 0 });
    const drawn: Track[] = [main];
    for (const id of runIds(leg).slice(1)) {
      const r = runOf(leg, id); if (r.track === leg.track) continue;
      const t = new Track(r.track, route.origin); let run: [number, number][] = [];
      const flush = () => { if (run.length > 1) tracks.push({ path: toPath(run), kind: 'run', electrified: (r.electrified ?? leg.electrified ?? wiredDefault).some(e => e[1]), sink: 0.005 }); run = []; };
      for (const p of r.track) {
        const q = xz(p[0], p[1]), far = drawn.every(d => Math.abs(d.nearest(q.x, q.z).offset) > 1.5);
        if (far) run.push(p); else { if (run.length) { run.push(p); flush(); } run = [p]; }
      }
      if (run.length > 2) flush();
      drawn.push(t);
    }
    for (const l of leg.lines ?? []) tracks.push({ path: toPath(l.points), kind: 'line', electrified: !!l.electrified, ref: l.ref, service: l.service, covered: l.covered, tunnel: l.tunnel, sink: l.service ? 0.03 : 0.015 });
  }
  return tracks;
}

/** A leg's group: built whole, or (with `claimed`) a section of one, its network the tracks its leg claimed and where
 *  its leg shares the railway decided then (from: the section's start along the leg). */
function buildLeg(route: RouteDef, leg: RailLegDef, ground: Ground, dress?: { decor: Decor; atlas: DecalAtlas }, claimed?: { sharedAt: Uint8Array; from: number }): THREE.Group {
  const g = new THREE.Group(); g.name = `line:${leg.id}`;
  const xz = (lat: number, lon: number) => toXZ(lat, lon, route.origin);
  const main = new Track(leg.track, route.origin);
  const toPath = (pts: [number, number][]) => new Path2(pts.map(([lat, lon]) => xz(lat, lon)));
  const mainPath = toPath(leg.track);

  // the tracks: every track OSM maps along the leg, joined into strands through the switches (src/sim/tracks.ts),
  // where the leg has its network; else the default run whole, then each other run's stretches more than 1.5 m from
  // what's drawn already, then the neighbouring lines
  // where along it a leg before this one already drew the railway (its lineside things are that leg's): every 20 m
  const sharedAt = claimed ? claimed.sharedAt : sharedAlong(route, main), sh0 = claimed ? claimed.from : 0;
  const tracks = tracksOf(route, leg, claimed ? leg.network : leg.network && onceOnly(route, leg.network), main, mainPath);

  // across the formation: the outermost tracks within 25 m, every 20 m of the main track's chainage
  const STEP = 20, nF = Math.ceil(main.length / STEP) + 1, fmin = new Float32Array(nF).fill(-0), fmax = new Float32Array(nF).fill(0);
  for (const t of tracks) for (const s of t.path.stations(0, t.path.length, 10)) {
    const p = t.path.at(s), q = main.nearest(p.x, p.z); if (Math.abs(q.offset) > 25) continue;
    const k = Math.max(0, Math.min(nF - 1, Math.round(q.s / STEP))); fmin[k] = Math.min(fmin[k]!, q.offset); fmax[k] = Math.max(fmax[k]!, q.offset);
  }
  const formation = (s: number): [number, number] => {
    const k = Math.max(0, Math.min(nF - 1, Math.round(s / STEP))); let a = fmin[k]!, b = fmax[k]!;
    for (const j of [k - 1, k + 1]) if (j >= 0 && j < nF) { a = Math.min(a, fmin[j]!); b = Math.max(b, fmax[j]!); }
    return [a, b];
  };
  const cells = new Map<string, THREE.Group>();
  const cell = (x: number, z: number) => {
    const key = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`; let c = cells.get(key);
    if (!c) { c = new THREE.Group(); c.name = `cell:${key}`; cells.set(key, c); g.add(c); }
    return c;
  };
  const chunks = new Map<string, THREE.Group>();
  const chunk = (x: number, z: number) => {
    const key = `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`; let c = chunks.get(key);
    if (!c) { c = new THREE.Group(); c.name = `chunk:${key}`; chunks.set(key, c); g.add(c); }
    return c;
  };
  // the near-empty kinds (the wires, insulators, cable troughs: a few thousand triangles at most) in BLOCK squares,
  // centred on the region's origin (a big station, by how regions are made, where the journey waits longest: a grid
  // from it would put four squares' corners there), so they cost a call or two wherever the camera is
  const blocks = new Map<string, THREE.Group>();
  const block = (x: number, z: number, size = BLOCK) => {
    const key = `${size}:${Math.floor(x / size + 0.5)},${Math.floor(z / size + 0.5)}`; let c = blocks.get(key);
    if (!c) { c = new THREE.Group(); c.name = `block:${key}`; blocks.set(key, c); g.add(c); }
    return c;
  };
  // a tram's street-running (leg.street, along the default run): any track within 8 m of the run there is in the street
  const runs = leg.street, street = runs?.some(r => r[1]) ? (x: number, z: number): boolean => {
    const q = main.nearest(x, z); if (Math.abs(q.offset) > 8) return false;
    let v = false; for (const [s0, on] of runs) { if (s0 <= q.s) v = on; else break; } return v;
  } : undefined;
  const packs = dress?.decor.packs, styleAt = packs ? (x: number, z: number) => buildStyleAt(packs, toLatLon(x, z, route.origin)) : undefined;
  const ctx: LineCtx = { route, leg, ground, styleAt, main, mainPath, tracks, index: new TrackIndex(tracks), xz, railY: (x, z) => ground.railLevel(x, z), formation, cell, chunk, block,
    from: sh0, shared: s => sharedAt[Math.max(0, Math.min(sharedAt.length - 1, Math.round((s + sh0) / SH)))] === 1, ...(street ? { street } : {}) };
  // a low-floor tram's rails, street, buffers and wires drawn LOW_FLOOR above its rail level (src/sim/units.ts), so its
  // stops, drawn as ever over the rail level, are low kerbs
  const lift = leg.mode === 'tram' && lowFloor(leg.service) ? LOW_FLOOR : 0;
  const raised: LineCtx = lift ? { ...ctx, railY: (x, z) => ground.railLevel(x, z) + lift } : ctx;

  // (a bus runs on the road: no rails, sleepers or bed)
  // (a suspension railway's car hangs under its beam: no rails, sleepers, bed or wires, the beam and its frames instead)
  if (leg.mode !== 'bus' && leg.mode !== 'ferry' && leg.mode !== 'suspended') buildTracks(raised);
  if (leg.mode === 'suspended') buildBeam(ctx);
  buildStreet(raised);
  buildBuffers(raised);
  if (leg.mode !== 'suspended') buildOle(raised);
  g.add(buildStations(ctx));
  g.add(buildLandmarks(ctx));
  g.add(buildLineside(ctx));
  g.add(buildTunnels(ctx));
  buildCrossings(ctx, styleAt);
  if (dress) { try { g.add(buildDecals(ctx, dress.decor, dress.atlas)); } catch (e) { console.warn('the decals could not be built', e); } }
  return g;
}

// ---- the tracks ----
/** The rail's cross-section from its head's centre: [across, down from the top] pairs, outer face then inner. */
const HEAD = [[-0.036, 0], [0.036, 0]] as const;
const BODY: [number, number][] = [[0.036, 0], [0.037, -0.04], [0.009, -0.05], [0.008, -0.14], [0.075, -0.152], [0.075, -0.159]];

interface CellParts { bed: Builder; shoulder: Builder; paving: Builder; head: Builder; body: Builder; headMid: Builder; sleepers: THREE.Matrix4[]; centre: THREE.Vector3; n: number }

function buildTracks(ctx: LineCtx): void {
  // the bed and its shoulders merged per BED_BLOCK square (drawn out to BED_FAR, few draw calls: two a block, not two a chunk); the rails and sleepers per 100 m
  // cell, under a level of detail
  // (the rails' heads beyond the sleepers merged per RAIL_BLOCK square, a call a block rather than one a cell: under the
  // near rails' own heads where those are drawn, the same faces in the same colour)
  const parts = new Map<THREE.Group, CellParts>(), beds = new Map<string, { bed: Builder; shoulder: Builder; paving: Builder; home: THREE.Group }>(), rails = new Map<string, { head: Builder; home: THREE.Group }>();
  const partsAt = (x: number, z: number) => {
    const c = ctx.cell(x, z); let p = parts.get(c);
    if (!p) {
      const bk = `${Math.floor(x / BED_BLOCK)},${Math.floor(z / BED_BLOCK)}`; let b = beds.get(bk); if (!b) { b = { bed: new Builder(), shoulder: new Builder(), paving: new Builder(), home: ctx.chunk(x, z) }; beds.set(bk, b); }
      const rk = `${Math.floor(x / RAIL_BLOCK)},${Math.floor(z / RAIL_BLOCK)}`; let r = rails.get(rk); if (!r) { r = { head: new Builder(), home: ctx.chunk(x, z) }; rails.set(rk, r); }
      p = { bed: b.bed, shoulder: b.shoulder, paving: b.paving, head: new Builder(), body: new Builder(), headMid: r.head, sleepers: [], centre: new THREE.Vector3(), n: 0 }; parts.set(c, p);
    }
    return p;
  };
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), scale = new THREE.Vector3(1, 1, 1), at = new THREE.Vector3();
  const index = ctx.index, near = new Map<number, { o: number; s: number; dot: number }>();

  for (const t of ctx.tracks) {
    const P = t.path; if (P.length < 1) continue;
    // pieces of up to 25 m, each in the cell of its middle
    const ss = P.stations(0, P.length, 4);
    let k = 0;
    while (k < ss.length - 1) {
      const a = k; let b = k; while (b < ss.length - 1 && ss[b + 1]! - ss[a]! <= 25) b++; if (b === a) b = a + 1;
      const mid = P.at((ss[a]! + ss[b]!) / 2), cp = partsAt(mid.x, mid.z);
      const fr = ss.slice(a, b + 1).map(s => { const p = P.at(s), y = ctx.railY(p.x, p.z); return { s, ...p, y, rx: -p.dz, rz: p.dx }; });
      ribbon(cp, fr, t, ctx, !!ctx.street?.(mid.x, mid.z));
      for (const f of fr) { cp.centre.x += f.x; cp.centre.y += f.y; cp.centre.z += f.z; cp.n++; }
      k = b;
    }
    // sleepers at 650 mm along the track, each in its cell. Where another track comes so close their sleepers
    // would overlap (a turnout, a crossover's ends), the track first in precedence carries long timbers under both
    // and the other lays none, as on the real thing.
    const ti = ctx.tracks.indexOf(t);
    for (const s of sleepersOf(P, ctx.route)) {
      const p = P.at(s), y = ctx.railY(p.x, p.z) - M.railH - M.sleeperH / 2, rx = -p.dz, rz = p.dx;
      // (in the street the rails are set in the paving: no sleepers to see)
      if (ctx.street?.(p.x, p.z)) continue;
      let lo = -M.sleeperLen / 2, hi = M.sleeperLen / 2, skip = false;
      for (const [j, e] of index.across(p.x, p.z, rx, rz, M.sleeperLen + 0.3, 0.8, near)) {
        if (j === ti || Math.abs(e.o) >= M.sleeperLen + 0.2) continue;
        if (j < ti) { skip = true; break; }
        lo = Math.min(lo, e.o - M.sleeperLen / 2); hi = Math.max(hi, e.o + M.sleeperLen / 2);
      }
      if (skip) continue;
      const c = (lo + hi) / 2;
      q.setFromAxisAngle(up, Math.atan2(-p.dz, p.dx) + Math.PI / 2);
      m4.compose(at.set(p.x + rx * c, y, p.z + rz * c), q, scale.set((hi - lo) / M.sleeperLen, 1, 1)); partsAt(p.x, p.z).sleepers.push(m4.clone());
    }
  }

  // (pushed back a step of depth, not by its slope: by its slope as well, far down a straight line at a grazing angle the
  // push outgrew the bed's 0.3 m over tier 0's ground, and the ground drew over the far bed, Dublin to Cork, 15 December)
  const bedMat = matte('ballast', '#8a847a', bedTex(), { polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: 1 });
  bedSun(bedMat);
  const shoulderMat = matte('ballast-shoulder', '#857d72', ballastTex()); bedSun(shoulderMat);
  const headMat = shiny('rail-head', '#d7dade', { shininess: 90, specular: new THREE.Color(0x9a9a9a) });
  const bodyMat = matte('rail-web', '#4a3a30');
  const sleeperMat = matte('sleeper', '#a9a49a', concreteTex());
  const sleeperGeo = new THREE.BoxGeometry(M.sleeperLen, M.sleeperH, M.sleeperW);
  // a corridor drawn round the journey but not ridden (the lines beyond its stations) keeps its bed nearer in
  const ridden = !ctx.route.ways?.length || ctx.route.ways.some(w => w.legs.includes(ctx.leg.id)), bedFar = ridden ? BED_FAR : BED_FAR / 2;
  const pavingMat = matte('tram-paving', '#77746f', undefined, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  for (const b of beds.values()) {
    const bed = b.bed.mesh(bedMat, 'bed'), sh = b.shoulder.mesh(shoulderMat, 'ballast'), pv = b.paving.mesh(pavingMat, 'tram-paving');
    if (bed) b.home.add(farLimit(bed, bedFar)); if (sh) b.home.add(farLimit(sh, bedFar)); if (pv) b.home.add(farLimit(pv, bedFar));
  }
  for (const r of rails.values()) { const hm = r.head.mesh(headMat, 'rail-far'); if (hm) r.home.add(farLimit(hm, M.railLod)); }
  for (const [c, p] of parts) {
    p.centre.divideScalar(Math.max(1, p.n));
    const lod = new THREE.LOD(); lod.name = 'track-lod'; lod.position.copy(p.centre); lod.updateMatrix();
    const near = new THREE.Group(), mid = new THREE.Group(), far = new THREE.Object3D();
    const shift = (b: Builder) => { for (let i = 0; i < b.pos.length; i += 3) { b.pos[i]! -= p.centre.x; b.pos[i + 1]! -= p.centre.y; b.pos[i + 2]! -= p.centre.z; } return b; };
    const h = shift(p.head).mesh(headMat, 'rail-head'), bo = shift(p.body).mesh(bodyMat, 'rail');
    if (h) near.add(h); if (bo) near.add(bo);
    if (p.sleepers.length) {
      const im = new THREE.InstancedMesh(sleeperGeo, sleeperMat, p.sleepers.length); im.name = 'sleepers';
      const off = new THREE.Matrix4().makeTranslation(-p.centre.x, -p.centre.y, -p.centre.z);
      p.sleepers.forEach((mm, i) => im.setMatrixAt(i, mm.premultiply(off)));
      im.computeBoundingSphere(); near.add(im);
    }
    lod.addLevel(near, 0); lod.addLevel(mid, M.sleeperLod + CELL * 0.5); lod.addLevel(far, M.railLod);
    c.add(lod);
  }
}

/** The share of the sun's direct light the painted bed and its shoulders take. Near, the track is seen at a grazing angle as sleepers'
 *  tops and their faces, and the faces and the gaps between take little of the sun; the far bed is flat and faced the
 *  sun whole, so in clear sun it stood a third lighter than the near track it hands over to (Dublin to Cork on a clear
 *  morning, 15 December; under cloud the sky's light is most of both, and they matched). */
const BED_SUN = 0.4;
function bedSun(mat: THREE.MeshLambertMaterial): void {
  if (mat.userData.bedSun) return; mat.userData.bedSun = true;
  const prev = mat.onBeforeCompile.bind(mat), prevKey = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (s, r) => { prev(s, r); s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\nreflectedLight.directDiffuse *= ${BED_SUN.toFixed(2)};`); };
  mat.customProgramCacheKey = () => prevKey() + '|bed-sun';
}

interface Frame { s: number; x: number; z: number; dx: number; dz: number; y: number; rx: number; rz: number }
/** One piece of a track: the bed (painted), its shoulders down to the ground, and both rails near and far. */
/** Every COARSE-th frame of a piece and its last: the bed, its shoulders and the rails' far heads follow these, the
 *  near rails and sleepers every frame (a gentle curve's chord over 12 m is a few cm off its arc, unseen in the
 *  ballast; it costs a third of the triangles). */
const COARSE = 3;
function coarse(fr: Frame[]): Frame[] { if (fr.length <= 2) return fr; const out: Frame[] = []; for (let i = 0; i < fr.length - 1; i += COARSE) out.push(fr[i]!); out.push(fr[fr.length - 1]!); return out; }
/** m the rails' far heads sit under the near ones' faces, so where both are drawn (the far heads follow coarser frames)
 *  the near ones always show. */
const FAR_SINK = 0.004;
function ribbon(cp: CellParts, fr: Frame[], t: DrawnTrack, ctx: LineCtx, street = false): void {
  const half = BED / 2, top = M.ballastDrop + t.sink, sh = 1.4, co = coarse(fr);
  if (street) {
    // in the street: the rails set flush in the paving, 1.7 m either side of the track's centre, a few mm under the heads
    const pi: number[] = [], w = 1.7;
    for (const f of fr) pi.push(cp.paving.v(f.x - f.rx * w, f.y - 0.006 - t.sink * 0.2, f.z - f.rz * w, 0, 1, 0, 0, 0), cp.paving.v(f.x + f.rx * w, f.y - 0.006 - t.sink * 0.2, f.z + f.rz * w, 0, 1, 0, 1, 0));
    for (let i = 0; i + 1 < fr.length; i++) cp.paving.quad(pi[2 * i]!, pi[2 * i + 1]!, pi[2 * i + 3]!, pi[2 * i + 2]!);
    for (const side of [-1, 1]) {
      const c = side * (M.gauge / 2 + M.railHead / 2);
      for (const [b, fs, dy] of [[cp.head, fr, 0], [cp.headMid, co, FAR_SINK]] as const) {
        const hi: number[] = [];
        for (const f of fs) for (const [a] of HEAD) { const o = c + a; hi.push(b.v(f.x + f.rx * o, f.y - dy, f.z + f.rz * o, 0, 1, 0, 0, f.s)); }
        for (let i = 0; i + 1 < fs.length; i++) b.quad(hi[2 * i]!, hi[2 * i + 1]!, hi[2 * i + 3]!, hi[2 * i + 2]!);
      }
    }
    return;
  }
  // the bed: across [-half, half] at top, its texture (the sleepers painted on) by the line's lattice, as the sleepers
  const bi: number[] = [], lat = latticeOf(t.path, ctx.route), shoulderBase = Math.floor(lat.lo[0]! / SHOULDER_ALONG) * SHOULDER_ALONG;
  for (const f of co) {
    const y = f.y - top, v = (lat.at(f.s) - lat.base) / BED_ALONG;
    bi.push(cp.bed.v(f.x - f.rx * half, y, f.z - f.rz * half, 0, 1, 0, 0, v), cp.bed.v(f.x + f.rx * half, y, f.z + f.rz * half, 0, 1, 0, 1, v));
  }
  for (let i = 0; i + 1 < co.length; i++) cp.bed.quad(bi[2 * i]!, bi[2 * i + 1]!, bi[2 * i + 3]!, bi[2 * i + 2]!);
  // shoulders: from the bed's edge down and out to the ground (or 0.5 m below the bed, whichever is lower, so no gap)
  for (const side of [-1, 1]) {
    const si: number[] = [];
    for (const f of co) {
      const ex = f.x + f.rx * half * side, ez = f.z + f.rz * half * side, ox = f.x + f.rx * (half + sh) * side, oz = f.z + f.rz * (half + sh) * side;
      // a gentle cess, so between neighbouring tracks the ballast reads as one bed
      const gy = Math.max(f.y - top - 0.6, Math.min(f.y - top - 0.3, ctx.ground.heightAt(ox, oz) - 0.05));
      const nx = f.rx * side * 0.5, nz = f.rz * side * 0.5;
      const u = (lat.at(f.s) - shoulderBase) / SHOULDER_ALONG;
      si.push(cp.shoulder.v(ex, f.y - top, ez, nx, 0.85, nz, u, 0), cp.shoulder.v(ox, gy, oz, nx, 0.85, nz, u, 0.9));
    }
    for (let i = 0; i + 1 < co.length; i++) side > 0 ? cp.shoulder.quad(si[2 * i]!, si[2 * i + 1]!, si[2 * i + 3]!, si[2 * i + 2]!) : cp.shoulder.quad(si[2 * i]!, si[2 * i + 2]!, si[2 * i + 3]!, si[2 * i + 1]!);
  }
  // the rails: each centred gauge/2 + half a head out from the track's centre
  for (const side of [-1, 1]) {
    const c = side * (M.gauge / 2 + M.railHead / 2);
    // the head's top (shiny) near and far
    for (const [b, fs, dy] of [[cp.head, fr, 0], [cp.headMid, co, FAR_SINK]] as const) {
      const hi: number[] = [];
      for (const f of fs) for (const [a] of HEAD) { const o = c + a; hi.push(b.v(f.x + f.rx * o, f.y - dy, f.z + f.rz * o, 0, 1, 0, 0, f.s)); }
      for (let i = 0; i + 1 < fs.length; i++) b.quad(hi[2 * i]!, hi[2 * i + 1]!, hi[2 * i + 3]!, hi[2 * i + 2]!);
    }
    // the body near: each side of the profile (the right one as given, the left mirrored), normals out of the rail
    for (const face of [1, -1]) {
      const nrm = BODY.map((_, j) => { const nx = BODY[Math.min(BODY.length - 1, j + 1)]!, pv = BODY[Math.max(0, j - 1)]!; const ta = nx[0] - pv[0], td = nx[1] - pv[1], l = Math.hypot(ta, td) || 1; return [-td / l * face, ta / l] as const; });
      const idx: number[][] = fr.map(f => BODY.map(([a, d], j) => { const o = c + a * face, [na, nd] = nrm[j]!; return cp.body.v(f.x + f.rx * o, f.y + d, f.z + f.rz * o, f.rx * na, nd, f.rz * na, 0, 0); }));
      for (let i = 0; i + 1 < fr.length; i++) for (let j = 0; j + 1 < BODY.length; j++) {
        const a = idx[i]![j]!, b = idx[i]![j + 1]!, c2 = idx[i + 1]![j + 1]!, d = idx[i + 1]![j]!;
        face > 0 ? cp.body.quad(a, b, c2, d) : cp.body.quad(a, d, c2, b);
      }
    }
  }
}

// ---- the street a tram runs in ----
/** Where a tram runs in the street (leg.street), the street round it by rule: asphalt a lane wide (3.3 m) beyond the
 *  outermost tracks' paving, then a kerb and a 2.5 m pavement each side, at the rail level, along the default run.
 *  OpenStreetMap's own road widths aren't read yet; a stand-in, merged per chunk (two meshes a chunk). */
function buildStreet(ctx: LineCtx): void {
  const runs = ctx.leg.street; if (!runs?.some(r => r[1]) || (ctx.leg.mode !== 'tram' && ctx.leg.mode !== 'bus')) return;
  // a bus's road: two lanes either side of its own (its line is 1.75 m off the road's middle), at the road's level
  const bus = ctx.leg.mode === 'bus', LANE = bus ? 5.3 : 3.3, KERB = bus ? 0.15 : 0.12, WALK = 2.5, STEP = 4, P = ctx.mainPath, L = P.length, LIFT = bus ? ROAD : 0;
  const road = new Map<THREE.Group, Builder>(), walk = new Map<THREE.Group, Builder>();
  const bOf = (m: Map<THREE.Group, Builder>, x: number, z: number) => { const c = ctx.chunk(x, z); let b = m.get(c); if (!b) { b = new Builder(); m.set(c, b); } return b; };
  for (let k = 0; k < runs.length; k++) {
    if (!runs[k]![1]) continue;
    const a = Math.max(0, runs[k]![0]), b = Math.min(L, runs[k + 1]?.[0] ?? L); if (b - a < 4) continue;
    for (let s = a; s < b; s += STEP) {
      const s1 = Math.min(b, s + STEP), p0 = P.at(s), p1 = P.at(s1), [lo0, hi0] = ctx.formation(s), [lo1, hi1] = ctx.formation(s1);
      const y0 = ctx.railY(p0.x, p0.z) - 0.012 + LIFT, y1 = ctx.railY(p1.x, p1.z) - 0.012 + LIFT, mx = (p0.x + p1.x) / 2, mz = (p0.z + p1.z) / 2;
      const at = (p: typeof p0, o: number, y: number) => [p.x - p.dz * o, y, p.z + p.dx * o] as const;
      const quad = (B: Builder, o0a: number, o0b: number, o1a: number, o1b: number, ya: number, yb: number) => {
        const A = at(p0, o0a, ya), Bq = at(p0, o0b, ya), C = at(p1, o1b, yb), D = at(p1, o1a, yb);
        B.quad(B.v(A[0], A[1], A[2], 0, 1, 0), B.v(Bq[0], Bq[1], Bq[2], 0, 1, 0), B.v(C[0], C[1], C[2], 0, 1, 0), B.v(D[0], D[1], D[2], 0, 1, 0));
      };
      for (const side of [-1, 1]) {
        const pad = bus ? 0 : 1.7, e0 = side < 0 ? lo0 - pad : hi0 + pad, e1 = side < 0 ? lo1 - pad : hi1 + pad, r = bOf(road, mx, mz), w = bOf(walk, mx, mz);
        const o = (e: number, d: number) => e + side * d;
        side < 0 ? quad(r, o(e0, LANE), e0, o(e1, LANE), e1, y0, y1) : quad(r, e0, o(e0, LANE), e1, o(e1, LANE), y0, y1);
        side < 0 ? quad(w, o(e0, LANE + WALK), o(e0, LANE), o(e1, LANE + WALK), o(e1, LANE), y0 + KERB, y1 + KERB) : quad(w, o(e0, LANE), o(e0, LANE + WALK), o(e1, LANE), o(e1, LANE + WALK), y0 + KERB, y1 + KERB);
      }
    }
  }
  const roadMat = matte('street-asphalt', '#55575a', undefined, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }), walkMat = matte('street-pavement', '#9b968c', undefined, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  for (const [c, b] of road) { const m = b.mesh(roadMat, 'street'); if (m) c.add(farLimit(m, BED_FAR)); }
  for (const [c, b] of walk) { const m = b.mesh(walkMat, 'pavement'); if (m) c.add(farLimit(m, BED_FAR)); }
}

// ---- buffer stops ----
/** At every track's end OSM marks railway=buffer_stop: a hydraulic buffer stop as Network Rail's terminals have them, a
 *  red steel frame across the track at buffer height with its two round buffers facing the train, raked struts behind
 *  and a red lamp on top (the design from memory). One mesh per material per cell. */
function buildBuffers(ctx: LineCtx): void {
  const frame = new Map<THREE.Group, Builder>(), dark = new Map<THREE.Group, Builder>(), lamp = new Map<THREE.Group, Builder>();
  const bOf = (m: Map<THREE.Group, Builder>, x: number, z: number) => { const c = ctx.chunk(x, z); let b = m.get(c); if (!b) { b = new Builder(); m.set(c, b); } return b; };
  for (const t of ctx.tracks) for (const [k, e] of (t.ends ?? []).entries()) {
    if (e !== 'buffer' || t.path.length < 4) continue;
    // the end, and the way a train runs into it
    const s = k === 0 ? 0.6 : t.path.length - 0.6, p = t.path.at(s), dir = k === 0 ? -1 : 1, dx = p.dx * dir, dz = p.dz * dir, rx = -dz, rz = dx;
    const y = ctx.railY(p.x, p.z), f = bOf(frame, p.x, p.z), d = bOf(dark, p.x, p.z);
    for (const o of [-0.95, 0.95]) {
      f.box(p.x + rx * o, y + 0.55, p.z + rz * o, dx, dz, 0.3, 1.3, 0.3);
      f.beam({ x: p.x + rx * o + dx * 0.1, y: y + 1.1, z: p.z + rz * o + dz * 0.1 }, { x: p.x + rx * o + dx * 2.2, y: y - 0.1, z: p.z + rz * o + dz * 2.2 }, 0.22, rx, rz);
      d.box(p.x + rx * o * 0.92 - dx * 0.35, y + 1.06, p.z + rz * o * 0.92 - dz * 0.35, dx, dz, 0.4, 0.2, 0.2);
      d.box(p.x + rx * o * 0.92 - dx * 0.58, y + 1.06, p.z + rz * o * 0.92 - dz * 0.58, dx, dz, 0.06, 0.42, 0.42);
    }
    f.box(p.x, y + 1.06, p.z, dx, dz, 0.35, 0.5, 2.6);
    bOf(lamp, p.x, p.z).box(p.x - dx * 0.05, y + 1.5, p.z - dz * 0.05, dx, dz, 0.16, 0.22, 0.22);
  }
  const put = (m: Map<THREE.Group, Builder>, mat: THREE.Material, name: string) => { for (const [c, b] of m) { const mesh = b.mesh(mat, name); if (mesh) c.add(farByName(mesh)); } };
  put(frame, matte('buffer-stop', '#b3261e'), 'buffer-stops');
  put(dark, matte('station-steel', '#3d4650'), 'buffer-heads');
  put(lamp, matte('buffer-lamp', '#ff3b2f', undefined, { emissive: mapColor('buffer-lamp', '#ff3b2f'), emissiveIntensity: 0.8 }), 'buffer-lamps');
}

// ---- a suspension railway's beam ----
/** The beam a suspension railway's car hangs from (Wuppertal's Schwebebahn by reference, from memory, not surveyed):
 *  a box girder SUSPENDED_BEAM over the line's rail level (the car's), and every FRAME_EVERY m a frame of raked legs
 *  from it out to the ground either side (over the river, to its banks); pale green steel, merged per chunk. */
const FRAME_EVERY = 30, FRAME_SPREAD = 8.5;
function buildBeam(ctx: LineCtx): void {
  const P = ctx.mainPath, L = P.length, STEP = 6, steel = new Map<THREE.Group, Builder>();
  const bOf = (x: number, z: number) => { const c = ctx.chunk(x, z); let b = steel.get(c); if (!b) { b = new Builder(); steel.set(c, b); } return b; };
  for (let s = 0; s < L; s += STEP) {
    const len = Math.min(STEP, L - s), p = P.at(s + len / 2), y = ctx.railY(p.x, p.z) + SUSPENDED_BEAM;
    bOf(p.x, p.z).box(p.x, y + 0.45, p.z, p.dx, p.dz, len + 0.02, 0.9, 0.8);
  }
  for (let s = FRAME_EVERY / 2; s < L; s += FRAME_EVERY) {
    const p = P.at(s), rx = -p.dz, rz = p.dx, y = ctx.railY(p.x, p.z) + SUSPENDED_BEAM + 0.9, b = bOf(p.x, p.z);
    // the crosshead over the beam, and a leg from each end raked out to the ground (never below the car's floor less 30 m)
    b.box(p.x, y + 0.25, p.z, rx, rz, 4.2, 0.5, 0.5);
    for (const sg of [-1, 1]) {
      const fx = p.x + rx * sg * FRAME_SPREAD, fz = p.z + rz * sg * FRAME_SPREAD, gy = Math.max(ctx.ground.heightAt(fx, fz), y - 30);
      b.beam({ x: p.x + rx * sg * 2.0, y: y + 0.4, z: p.z + rz * sg * 2.0 }, { x: fx, y: gy - 0.5, z: fz }, 0.45, p.dx, p.dz);
    }
  }
  const mat = matte('schwebebahn-steel', '#8fa597');
  for (const [c, b] of steel) { const m = b.mesh(mat, 'suspension-beam'); if (m) c.add(farLimit(m, BED_FAR)); }
}

// ---- the overhead line equipment ----
function buildOle(ctx: LineCtx): void {
  const wired = ctx.tracks.filter(t => t.electrified);
  if (!wired.length) return;
  // a tram's overhead is lighter: slim poles about every 30 m carrying a span wire, a single contact wire, no catenary
  const tram = ctx.leg.mode === 'tram', every = tram ? 30 : M.mastEvery;
  // portals about every M.mastEvery m along each wired track, the first in precedence first: each square to its track,
  // spanning every track beside it that runs alongside (out through gaps under 7 m), posts outside the outermost and
  // clear of every track, a drop tube and registration arm over each wired one; a track a portal already registers
  // within half a span needs none of its own. So every wire hangs from steel, however the tracks spread.
  const regs = new Map<DrawnTrack, number[]>(); for (const t of wired) regs.set(t, []);
  const steel = new Map<THREE.Group, Builder>(), insul = new Map<THREE.Group, Builder>();
  const bOf = (m: Map<THREE.Group, Builder>, x: number, z: number) => { const c = m === insul ? ctx.block(x, z) : ctx.chunk(x, z); let b = m.get(c); if (!b) { b = new Builder(); m.set(c, b); } return b; };
  // inside a train shed the wires hang from the roof: no portals there
  const sheds = shedBoxes(ctx);
  const plats = Object.values(ctx.route.places).flatMap(pl => (pl.platforms ?? []).map(q => (q.outline ?? []).map(([lat, lon]) => ctx.xz(lat, lon)))).filter(o => o.length > 2);
  const beside = new Map<number, { o: number; s: number; dot: number }>();
  const spans: { x: number; z: number; rx: number; rz: number; lo: number; hi: number }[] = [];
  const portal = (t: DrawnTrack, s: number): boolean => {
    const p = t.path.at(s), rx = -p.dz, rz = p.dx, y0 = ctx.railY(p.x, p.z);
    if (sheds.some(b => b(p.x, p.z))) return false;
    // not within 14 m of another portal's line (a track the other doesn't reach is registered a little further on)
    if (spans.some(q => { const vx = p.x - q.x, vz = p.z - q.z, u = vx * q.rx + vz * q.rz; return u > q.lo - 2 && u < q.hi + 2 && Math.abs(vx * q.rz - vz * q.rx) < 14; })) return false;
    const all = [...ctx.index.across(p.x, p.z, rx, rz, 45, 0.9, beside).entries()].map(([j, e]) => ({ t: ctx.tracks[j]!, o: e.o, s: e.s })).sort((a, b) => a.o - b.o);
    let i0 = all.findIndex(e => e.t === t); if (i0 < 0) return false;
    let i1 = i0;
    while (i0 > 0 && all[i0]!.o - all[i0 - 1]!.o < 7) i0--;
    while (i1 < all.length - 1 && all[i1 + 1]!.o - all[i1]!.o < 7) i1++;
    const group = all.slice(i0, i1 + 1), offs: typeof group = [];
    for (const e of group) if (e.t.electrified && !offs.some(f => Math.abs(f.o - e.o) < 1.5)) offs.push(e);
    if (!offs.length) return false;
    const top = y0 + (tram ? 6.6 : 7.4), b = bOf(steel, p.x, p.z);
    // a post stands 2.6 m outside the outermost track, further out if that's on another (crossing) track; one that
    // would stand on a platform stands in the middle of its width instead, as on the real islands
    const post = (o: number, out: number) => {
      for (let k = 0; k < 8; k++) { const x = p.x + rx * o, z = p.z + rz * o; if (ctx.index.clearance(x, z, 2.2) >= 2.2) break; o += out * 0.5; }
      const x = p.x + rx * o, z = p.z + rz * o;
      for (const poly of plats) if (inside(poly, x, z)) { const e = spanAlong(poly, x, z, rx, rz); if (e) return o + (e[0] + e[1]) / 2; }
      return o;
    };
    const lo = post(group[0]!.o - 2.6, -1), hi = post(group[group.length - 1]!.o + 2.6, 1);
    spans.push({ x: p.x, z: p.z, rx, rz, lo, hi });
    for (const o of [lo, hi]) {
      const x = p.x + rx * o, z = p.z + rz * o, g = ctx.ground.heightAt(x, z), base = y0 - g > 2.5 ? y0 - 1.3 : Math.min(y0 - 0.4, g);   // on a viaduct or bridge: on its deck's edge, not down to the valley
      const pw = tram ? 0.16 : 0.24;
      b.box(x, (base + top + 0.25) / 2, z, p.dx, p.dz, pw, top + 0.25 - base, pw);
    }
    if (tram) {
      // the span wire across, and a short hanger down to each contact wire
      b.box(p.x + rx * (lo + hi) / 2, top - 0.1, p.z + rz * (lo + hi) / 2, rx, rz, hi - lo, 0.025, 0.025);
      for (const e of offs) { regs.get(e.t)!.push(e.s); const tp = e.t.path.at(e.s), ty = ctx.railY(tp.x, tp.z), x = p.x + rx * e.o, z = p.z + rz * e.o; b.box(x, (top - 0.1 + ty + M.contact + 0.1) / 2, z, p.dx, p.dz, 0.03, top - 0.2 - (ty + M.contact), 0.03); }
      return true;
    }
    // the boom: two light girders across, with a lattice suggested by a gap between them (deeper over a wide span)
    const cx = p.x + rx * (lo + hi) / 2, cz = p.z + rz * (lo + hi) / 2, deep = hi - lo > 22 ? 0.8 : 0.45;
    b.box(cx, top, cz, rx, rz, hi - lo + 0.3, 0.18, 0.12);
    b.box(cx, top - deep, cz, rx, rz, hi - lo + 0.3, 0.1, 0.1);
    if (deep > 0.5) for (let o = lo + 1.5; o < hi - 1; o += 3) b.box(p.x + rx * o, top - deep / 2, p.z + rz * o, rx, rz, 0.06, deep, 0.06);
    const ins = bOf(insul, p.x, p.z);
    for (const e of offs) {
      regs.get(e.t)!.push(e.s);
      const tp = e.t.path.at(e.s), ty = ctx.railY(tp.x, tp.z);
      const x = p.x + rx * e.o, z = p.z + rz * e.o;
      // the drop tube from the boom to just over the catenary, then the registration arm out to the contact wire
      b.box(x, (top - 0.5 + ty + M.catenary + 0.2) / 2, z, p.dx, p.dz, 0.07, top - 0.5 - (ty + M.catenary + 0.2), 0.07);
      b.box(x, ty + M.contact + 0.35, z, rx, rz, 1.2, 0.05, 0.05);
      ins.box(x, ty + M.catenary + 0.35, z, p.dx, p.dz, 0.12, 0.35, 0.12);
    }
    return true;
  };
  // (each span's portal aimed where the leg's chainage, from its own start, passes 12 m into the span, so a mast stands
  // in the same place whether the leg was built whole or in sections cut anywhere; refused there, 8 m on, within the span)
  // (the chainage read every CH m along the track and drawn straight between: each read is a search of the leg)
  const from = ctx.from ?? 0, CH = 50;
  let tab: number[] = [], tabL = 0;
  const chain = (s: number) => { const k = Math.min(tab.length - 2, Math.floor(s / CH)), a = tab[k]!, b = tab[k + 1]!, w = Math.min(tabL, (k + 1) * CH) - k * CH; return w > 0 ? a + (b - a) * (s - k * CH) / w : a; };
  for (const t of wired) {
    const L = t.path.length, r = regs.get(t)!; tabL = L;
    tab = Array.from({ length: Math.ceil(L / CH) + 1 }, (_, k) => { const p = t.path.at(Math.min(k * CH, L)); return ctx.main.nearest(p.x, p.z).s + from; });
    if (tab.length < 2) tab.push(tab[0]!);
    const aims: number[] = [];
    let s0 = 0, k0 = Math.floor((chain(0) - 12) / every);
    for (let s = 2; s <= L; s += 2) {
      const k = Math.floor((chain(Math.min(s, L)) - 12) / every);
      if (k !== k0) aims.push(s0 + (s - s0) / 2);
      s0 = s; k0 = k;
    }
    for (const a of aims) {
      if (a < 3 || a > L - 3 || r.some(v => Math.abs(v - a) < every * 0.5)) continue;
      for (let s = a; s < Math.min(L - 3, a + every * 0.5); s += 8) if (portal(t, s)) break;
    }
  }
  const steelMat = matte('ole', '#9aa1a6'), insMat = matte('insulator', '#7a5a46');
  // masts and booms are a few pixels wide at most beyond OLE_FAR, insulators beyond INSULATOR_FAR (src/render/view/cull.ts)
  for (const [c, b] of steel) { const m = b.mesh(steelMat, 'ole'); if (m) c.add(farLimit(m, OLE_FAR)); }
  for (const [c, b] of insul) { const m = b.mesh(insMat, 'insulators'); if (m) c.add(farLimit(m, INSULATOR_FAR)); }

  // the wires: per wired track, registered at its portals (else every M.mastEvery m), the contact wire staggered
  // ±0.2 m, the catenary sagging between, droppers every ~9 m. Drawn as screen-space lines a couple of pixels wide
  // with soft edges, inked by how wide the wire really is on screen (thinWire), near and far in their cells.
  const near = new Map<THREE.Group, number[]>(), far = new Map<THREE.Group, number[]>();
  const push = (m: Map<THREE.Group, number[]>, x: number, z: number, seg: number[]) => { const c = ctx.block(x, z, BLOCK / 4); let a = m.get(c); if (!a) { a = []; m.set(c, a); } a.push(...seg); };
  const pushFar = (x: number, z: number, seg: number[]) => { const c = ctx.block(x, z); let a = far.get(c); if (!a) { a = []; far.set(c, a); } a.push(...seg); };
  for (const t of wired) {
    const P = t.path; let rs = regs.get(t)!.filter(s => s > 0 && s < P.length).sort((a, b) => a - b);
    // fill gaps longer than a span with registrations of its own
    const full: number[] = []; let last = 0;
    for (const s of [...rs, P.length]) { while (s - last > every * 1.3) { last += every; full.push(last); } full.push(s); last = s; }
    rs = [0, ...full];
    for (let i = 0; i + 1 < rs.length; i++) {
      const a = rs[i]!, b = rs[i + 1]!; if (b - a < 1) continue;
      const pa = P.at(a), pb = P.at(b), sa = (i % 2 ? 0.2 : -0.2), sb = -sa;
      const ya = ctx.railY(pa.x, pa.z), yb = ctx.railY(pb.x, pb.z);
      const ca = { x: pa.x - pa.dz * sa, y: ya + M.contact, z: pa.z + pa.dx * sa }, cb = { x: pb.x - pb.dz * sb, y: yb + M.contact, z: pb.z + pb.dx * sb };
      const cxm = (pa.x + pb.x) / 2, czm = (pa.z + pb.z) / 2;
      push(near, cxm, czm, [ca.x, ca.y, ca.z, cb.x, cb.y, cb.z]);
      pushFar(cxm, czm, [ca.x, ca.y, ca.z, cb.x, cb.y, cb.z]);
      // the catenary over the span's chord, sagging 0.9 m at the middle, in four pieces, and the droppers (a tram has none)
      if (tram) continue;
      const n = Math.max(2, Math.round((b - a) / 9));
      let prev: number[] | null = null;
      for (let k = 0; k <= n; k++) {
        const f = k / n, x = ca.x + (cb.x - ca.x) * f, z = ca.z + (cb.z - ca.z) * f, yc = ca.y + (cb.y - ca.y) * f;
        const cat = yc + (M.catenary - M.contact) - 0.9 * 4 * f * (1 - f) * Math.min(1, (b - a) / M.mastEvery);
        const pt = [x, cat, z];
        if (prev) push(near, cxm, czm, [...prev, ...pt]);
        if (k > 0 && k < n) push(near, cxm, czm, [x, cat, z, x, yc + 0.02, z]);
        prev = pt;
      }
    }
  }
  const wireColour = mapColor('wire', '#3b3a37');
  const nearMat = thinWire(new LineMaterial({ color: wireColour.getHex(), linewidth: 2, worldUnits: false, transparent: true, opacity: 0.95, depthWrite: false }), WIRE_D, 0.14, WIRES_NEAR);
  const farMat = thinWire(new LineMaterial({ color: wireColour.getHex(), linewidth: 1.5, worldUnits: false, transparent: true, opacity: 0.5, depthWrite: false }), WIRE_D, 0.3);
  const size = new THREE.Vector2();
  const resize = (r: THREE.WebGLRenderer, m: LineMaterial) => { r.getSize(size); m.resolution.copy(size); };
  // the far (faint) per BLOCK square and the near per quarter of one (drawn only within WIRES_NEAR of it), one call a square: the near fade out by WIRES_NEAR m in the shader (as
  // the far ones are always under them), so a square's near wires cost one call however many cells they cross
  const mk = (arr: number[], mat: LineMaterial) => { const g = new LineSegmentsGeometry(); g.setPositions(arr); const l = new LineSegments2(g, mat); l.onBeforeRender = (r) => resize(r, mat); l.computeLineDistances(); return l; };
  for (const [c, segs] of near) { const l = mk(segs, nearMat); l.name = 'wires'; c.add(farLimit(l, WIRES_NEAR)); }
  for (const [c, segs] of far) { const l = mk(segs, farMat); l.name = 'wires-far'; c.add(farLimit(l, WIRES_FAR)); }
}

/** A wire's apparent thickness, m: a little over a contact wire's real 12 mm, as glare and contrast make it read. */
const WIRE_D = 0.02;
/** A screen-space line that doesn't crawl when it's thinner than a pixel: drawn at the material's width with a soft
 * edge across it (coverage from its own distance to the line's middle), and its ink scaled by how many pixels the wire
 * (d m thick) really covers at its depth, never under `floor` of full, so a far wire is a steady faint line rather than
 * a 1 px line flickering on and off as it moves across the pixel grid. */
function thinWire(mat: LineMaterial, d: number, floor: number, fade = 0): LineMaterial {
  mat.onBeforeCompile = shader => {
    shader.vertexShader = 'varying float vWirePx;\nvarying float vWireD;\n' + shader.vertexShader.replace('vec4 end = modelViewMatrix * vec4( instanceEnd, 1.0 );',
      'vec4 end = modelViewMatrix * vec4( instanceEnd, 1.0 );\n\t\t\tvWireD = length((position.y < 0.5 ? start : end).xyz);\n\t\t\tvWirePx = ' + d.toFixed(4) + ' * 0.5 * resolution.y * projectionMatrix[1][1] / max(0.1, position.y < 0.5 ? -start.z : -end.z);');
    shader.fragmentShader = 'varying float vWirePx;\nvarying float vWireD;\n' + shader.fragmentShader.replace('vec4 diffuseColor = vec4( diffuse, alpha );',
      `float wAcross = abs(vUv.x), wPx = 2.0 / linewidth;
\t\t\talpha *= 1.0 - smoothstep(1.0 - 1.6 * wPx, 1.0, wAcross);
\t\t\talpha *= clamp(vWirePx / (0.6 * linewidth), ${floor.toFixed(3)}, 1.0);${fade ? `
\t\t\talpha *= 1.0 - smoothstep(${(fade * 0.85).toFixed(1)}, ${fade.toFixed(1)}, vWireD);` : ''}
\t\t\tvec4 diffuseColor = vec4( diffuse, alpha );`);
  };
  mat.customProgramCacheKey = () => `thin-wire|${d}|${floor}|${fade}`;
  return mat;
}

/** Tests for being under a train shed (the places' structures of kind shed), in the ground plane. */
function shedBoxes(ctx: LineCtx): ((x: number, z: number) => boolean)[] {
  const out: ((x: number, z: number) => boolean)[] = [];
  for (const pl of Object.values(ctx.route.places)) for (const st of pl.structures ?? []) {
    if (st.kind !== 'shed') continue;
    const poly = st.outline.map(([lat, lon]) => ctx.xz(lat, lon));
    out.push((x, z) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i]!, b = poly[j]!; if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) c = !c; } return c; });
  }
  return out;
}

function inside(poly: { x: number; z: number }[], x: number, z: number): boolean {
  let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i]!, b = poly[j]!; if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) c = !c; } return c;
}
/** Where the line through (x, z) along (dx, dz) crosses a polygon: the first and last offsets from (x, z). */
function spanAlong(poly: { x: number; z: number }[], x: number, z: number, dx: number, dz: number): [number, number] | null {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!, b = poly[(i + 1) % poly.length]!, ex = b.x - a.x, ez = b.z - a.z, den = dx * ez - dz * ex; if (Math.abs(den) < 1e-9) continue;
    const t = ((a.x - x) * ez - (a.z - z) * ex) / den, u = ((a.x - x) * dz - (a.z - z) * dx) / den;
    if (u >= 0 && u <= 1) { lo = Math.min(lo, t); hi = Math.max(hi, t); }
  }
  return lo < hi ? [lo, hi] : null;
}
