// The line as seen from the train: for every rail leg, the tracks of every run the passenger can take and the
// neighbouring lines of the four-track railway, sidings and junctions (leg.lines), each as ballast, concrete sleepers
// at their real 650 mm spacing and flat-bottom rails with a polished head; the overhead line equipment over the
// electrified ones (portals, drop tubes and registration arms, the contact and catenary wires and their droppers);
// and the stations (src/render/stations.ts), landmarks (src/render/landmarks.ts) and lineside things (signals,
// troughs, cabinets, scrub: src/render/lineside.ts) along it.
// Everything is cut into 100 m cells, each its own group, so frustum culling stays local; within a cell a LOD keeps the
// sleepers and the rails' full profile near the camera only (M.sleeperLod), the rails' heads to M.railLod, and beyond
// that the track bed's painted sleepers and rails stand in, blurred smoothly by the mipmaps. Instanced and merged
// throughout; nothing here allocates per frame or changes the journey.
import * as THREE from 'three';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import type { RailLegDef, RouteDef } from '../sim/types.ts';
import { toXZ } from '../sim/geo.ts';
import { Track, runIds, runOf } from '../sim/route.ts';
import { mapColor } from './palette.ts';
import { BED, BED_ALONG, Builder, M, Path2, ballastTex, bedTex, concreteTex, matte, shiny, type DrawnTrack, type LineCtx } from './linekit.ts';
import { buildStations } from './stations.ts';
import { buildLandmarks } from './landmarks.ts';
import { buildLineside } from './lineside.ts';

export interface Ground { heightAt(x: number, z: number): number; railLevel(x: number, z: number): number }

const CELL = 100;

/** The track(s), OLE, stations and landmarks for every rail leg. */
export function buildLine(route: RouteDef, ground: Ground): THREE.Group {
  const root = new THREE.Group(); root.name = 'line';
  for (const leg of route.legs) if (leg.kind === 'rail') root.add(buildLeg(route, leg, ground));
  return root;
}

function buildLeg(route: RouteDef, leg: RailLegDef, ground: Ground): THREE.Group {
  const g = new THREE.Group(); g.name = `line:${leg.id}`;
  const xz = (lat: number, lon: number) => toXZ(lat, lon, route.origin);
  const main = new Track(leg.track, route.origin);
  const toPath = (pts: [number, number][]) => new Path2(pts.map(([lat, lon]) => xz(lat, lon)));
  const mainPath = toPath(leg.track);

  // the tracks: the default run whole, then each other run's stretches more than 1.5 m from what's drawn already,
  // then the neighbouring lines
  const tracks: DrawnTrack[] = [{ path: mainPath, kind: 'run', electrified: (leg.electrified ?? [[0, true]]).some(e => e[1]), sink: 0 }];
  const drawn: Track[] = [main];
  for (const id of runIds(leg).slice(1)) {
    const r = runOf(leg, id); if (r.track === leg.track) continue;
    const t = new Track(r.track, route.origin); let run: [number, number][] = [];
    const flush = () => { if (run.length > 1) tracks.push({ path: toPath(run), kind: 'run', electrified: (r.electrified ?? leg.electrified ?? [[0, true]]).some(e => e[1]), sink: 0.005 }); run = []; };
    for (const p of r.track) {
      const q = xz(p[0], p[1]), far = drawn.every(d => Math.abs(d.nearest(q.x, q.z).offset) > 1.5);
      if (far) run.push(p); else { if (run.length) { run.push(p); flush(); } run = [p]; }
    }
    if (run.length > 2) flush();
    drawn.push(t);
  }
  for (const l of leg.lines ?? []) tracks.push({ path: toPath(l.points), kind: 'line', electrified: !!l.electrified, ref: l.ref, service: l.service, covered: l.covered, tunnel: l.tunnel, sink: l.service ? 0.03 : 0.015 });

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
  const ctx: LineCtx = { route, leg, ground, main, mainPath, tracks, xz, railY: (x, z) => ground.railLevel(x, z), formation, cell };

  buildTracks(ctx);
  buildOle(ctx);
  g.add(buildStations(ctx));
  g.add(buildLandmarks(ctx));
  g.add(buildLineside(ctx));
  return g;
}

// ---- the tracks ----
/** The rail's cross-section from its head's centre: [across, down from the top] pairs, outer face then inner. */
const HEAD = [[-0.036, 0], [0.036, 0]] as const;
const BODY: [number, number][] = [[0.036, 0], [0.037, -0.04], [0.009, -0.05], [0.008, -0.14], [0.075, -0.152], [0.075, -0.159]];

interface CellParts { bed: Builder; shoulder: Builder; head: Builder; body: Builder; headMid: Builder; sleepers: THREE.Matrix4[]; centre: THREE.Vector3; n: number }

function buildTracks(ctx: LineCtx): void {
  const parts = new Map<THREE.Group, CellParts>();
  const partsAt = (x: number, z: number) => {
    const c = ctx.cell(x, z); let p = parts.get(c);
    if (!p) { p = { bed: new Builder(), shoulder: new Builder(), head: new Builder(), body: new Builder(), headMid: new Builder(), sleepers: [], centre: new THREE.Vector3(), n: 0 }; parts.set(c, p); }
    return p;
  };
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), at = new THREE.Vector3();

  for (const t of ctx.tracks) {
    const P = t.path; if (P.length < 1) continue;
    // pieces of up to 25 m, each in the cell of its middle
    const ss = P.stations(0, P.length, 4);
    let k = 0;
    while (k < ss.length - 1) {
      const a = k; let b = k; while (b < ss.length - 1 && ss[b + 1]! - ss[a]! <= 25) b++; if (b === a) b = a + 1;
      const mid = P.at((ss[a]! + ss[b]!) / 2), cp = partsAt(mid.x, mid.z);
      const fr = ss.slice(a, b + 1).map(s => { const p = P.at(s), y = ctx.railY(p.x, p.z); return { s, ...p, y, rx: -p.dz, rz: p.dx }; });
      ribbon(cp, fr, t, ctx);
      for (const f of fr) { cp.centre.x += f.x; cp.centre.y += f.y; cp.centre.z += f.z; cp.n++; }
      k = b;
    }
    // sleepers at 650 mm along the track, each in its cell
    for (let s = M.sleeperGap / 2; s < P.length; s += M.sleeperGap) {
      const p = P.at(s), y = ctx.railY(p.x, p.z) - M.railH - M.sleeperH / 2;
      q.setFromAxisAngle(up, Math.atan2(-p.dz, p.dx) + Math.PI / 2);
      m4.compose(at.set(p.x, y, p.z), q, one); partsAt(p.x, p.z).sleepers.push(m4.clone());
    }
  }

  const bedMat = matte('ballast', '#8a847a', bedTex(), { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  const shoulderMat = matte('ballast-shoulder', '#857d72', ballastTex());
  const headMat = shiny('rail-head', '#d7dade', { shininess: 90, specular: new THREE.Color(0x9a9a9a) });
  const bodyMat = matte('rail-web', '#4a3a30');
  const sleeperMat = matte('sleeper', '#a9a49a', concreteTex());
  const sleeperGeo = new THREE.BoxGeometry(M.sleeperLen, M.sleeperH, M.sleeperW);
  for (const [c, p] of parts) {
    const bed = p.bed.mesh(bedMat, 'bed'), sh = p.shoulder.mesh(shoulderMat, 'ballast'); if (bed) c.add(bed); if (sh) c.add(sh);
    p.centre.divideScalar(Math.max(1, p.n));
    const lod = new THREE.LOD(); lod.name = 'track-lod'; lod.position.copy(p.centre); lod.updateMatrix();
    const near = new THREE.Group(), mid = new THREE.Group(), far = new THREE.Object3D();
    const shift = (b: Builder) => { for (let i = 0; i < b.pos.length; i += 3) { b.pos[i]! -= p.centre.x; b.pos[i + 1]! -= p.centre.y; b.pos[i + 2]! -= p.centre.z; } return b; };
    const h = shift(p.head).mesh(headMat, 'rail-head'), bo = shift(p.body).mesh(bodyMat, 'rail'), hm = shift(p.headMid).mesh(headMat, 'rail-far');
    if (h) near.add(h); if (bo) near.add(bo); if (hm) mid.add(hm);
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

interface Frame { s: number; x: number; z: number; dx: number; dz: number; y: number; rx: number; rz: number }
/** One piece of a track: the bed (painted), its shoulders down to the ground, and both rails near and far. */
function ribbon(cp: CellParts, fr: Frame[], t: DrawnTrack, ctx: LineCtx): void {
  const half = BED / 2, top = M.ballastDrop + t.sink, sh = 1.4;
  // the bed: across [-half, half] at top
  const bi: number[] = [];
  for (const f of fr) {
    const y = f.y - top, v = f.s / BED_ALONG;
    bi.push(cp.bed.v(f.x - f.rx * half, y, f.z - f.rz * half, 0, 1, 0, 0, v), cp.bed.v(f.x + f.rx * half, y, f.z + f.rz * half, 0, 1, 0, 1, v));
  }
  for (let i = 0; i + 1 < fr.length; i++) cp.bed.quad(bi[2 * i]!, bi[2 * i + 1]!, bi[2 * i + 3]!, bi[2 * i + 2]!);
  // shoulders: from the bed's edge down and out to the ground (or 0.5 m below the bed, whichever is lower, so no gap)
  for (const side of [-1, 1]) {
    const si: number[] = [];
    for (const f of fr) {
      const ex = f.x + f.rx * half * side, ez = f.z + f.rz * half * side, ox = f.x + f.rx * (half + sh) * side, oz = f.z + f.rz * (half + sh) * side;
      // a gentle cess, so between neighbouring tracks the ballast reads as one bed
      const gy = Math.max(f.y - top - 0.6, Math.min(f.y - top - 0.3, ctx.ground.heightAt(ox, oz) - 0.05));
      const nx = f.rx * side * 0.5, nz = f.rz * side * 0.5;
      si.push(cp.shoulder.v(ex, f.y - top, ez, nx, 0.85, nz, f.s / 1.2, 0), cp.shoulder.v(ox, gy, oz, nx, 0.85, nz, f.s / 1.2, 0.9));
    }
    for (let i = 0; i + 1 < fr.length; i++) side > 0 ? cp.shoulder.quad(si[2 * i]!, si[2 * i + 1]!, si[2 * i + 3]!, si[2 * i + 2]!) : cp.shoulder.quad(si[2 * i]!, si[2 * i + 2]!, si[2 * i + 3]!, si[2 * i + 1]!);
  }
  // the rails: each centred gauge/2 + half a head out from the track's centre
  for (const side of [-1, 1]) {
    const c = side * (M.gauge / 2 + M.railHead / 2);
    // the head's top (shiny) near and far
    for (const b of [cp.head, cp.headMid]) {
      const hi: number[] = [];
      for (const f of fr) for (const [a] of HEAD) { const o = c + a; hi.push(b.v(f.x + f.rx * o, f.y, f.z + f.rz * o, 0, 1, 0, 0, f.s)); }
      for (let i = 0; i + 1 < fr.length; i++) b.quad(hi[2 * i]!, hi[2 * i + 1]!, hi[2 * i + 3]!, hi[2 * i + 2]!);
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

// ---- the overhead line equipment ----
function buildOle(ctx: LineCtx): void {
  const wired = ctx.tracks.filter(t => t.electrified);
  if (!wired.length) return;
  const { main, mainPath } = ctx;
  const L = main.length;
  // portals every M.mastEvery m along the default run, spanning every wired track within 25 m that runs alongside
  const regs = new Map<DrawnTrack, number[]>(); for (const t of wired) regs.set(t, []);
  const steel = new Map<THREE.Group, Builder>(), insul = new Map<THREE.Group, Builder>();
  const bOf = (m: Map<THREE.Group, Builder>, x: number, z: number) => { const c = ctx.cell(x, z); let b = m.get(c); if (!b) { b = new Builder(); m.set(c, b); } return b; };
  // inside a train shed the wires hang from the roof: no portals there
  const sheds = shedBoxes(ctx);
  const plats = Object.values(ctx.route.places).flatMap(pl => (pl.platforms ?? []).map(q => (q.outline ?? []).map(([lat, lon]) => ctx.xz(lat, lon)))).filter(o => o.length > 2);
  for (let s = 30; s < L - 5; s += M.mastEvery) {
    const p = mainPath.at(s), rx = -p.dz, rz = p.dx, y0 = ctx.railY(p.x, p.z);
    if (sheds.some(b => b(p.x, p.z))) continue;
    const offs: { t: DrawnTrack; o: number; s: number }[] = [];
    for (const t of wired) {
      // where the cross-section through p meets this track: the nearest of its points within 25 m, square to the main track
      const near = nearestOn(t.path, p.x, p.z); if (!near) continue;
      const vx = near.x - p.x, vz = near.z - p.z, along = vx * p.dx + vz * p.dz, o = vx * rx + vz * rz;
      if (Math.abs(o) > 25 || Math.abs(along) > 3) continue;
      const d = t.path.at(near.s); if (Math.abs(d.dx * p.dx + d.dz * p.dz) < 0.9) continue;
      if (offs.some(e => Math.abs(e.o - o) < 1.5)) continue;
      offs.push({ t, o, s: near.s });
    }
    if (!offs.length) continue;
    offs.sort((a, b) => a.o - b.o);
    const lo = offs[0]!.o - 2.6, hi = offs[offs.length - 1]!.o + 2.6, top = y0 + 7.4;
    const b = bOf(steel, p.x, p.z);
    // a post that would stand on a platform stands in the middle of its width instead, as on the real islands
    const onPlatform = (o: number) => { const x = p.x + rx * o, z = p.z + rz * o; for (const poly of plats) if (inside(poly, x, z)) { const e = spanAlong(poly, x, z, rx, rz); if (e) return o + (e[0] + e[1]) / 2; } return o; };
    const lo2 = onPlatform(lo), hi2 = onPlatform(hi);
    for (const o of [lo2, hi2]) {
      const x = p.x + rx * o, z = p.z + rz * o, base = Math.min(y0 - 0.4, ctx.ground.heightAt(x, z));
      b.box(x, (base + top + 0.25) / 2, z, p.dx, p.dz, 0.24, top + 0.25 - base, 0.24);
    }
    // the boom: two light girders across, with a lattice suggested by a gap between them
    const a0 = Math.min(lo2, lo), a1 = Math.max(hi2, hi), cx = p.x + rx * (a0 + a1) / 2, cz = p.z + rz * (a0 + a1) / 2;
    b.box(cx, top, cz, rx, rz, a1 - a0 + 0.3, 0.18, 0.12);
    b.box(cx, top - 0.45, cz, rx, rz, a1 - a0 + 0.3, 0.1, 0.1);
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
  }
  const steelMat = matte('ole', '#9aa1a6'), insMat = matte('insulator', '#7a5a46');
  for (const [c, b] of steel) { const m = b.mesh(steelMat, 'ole'); if (m) c.add(m); }
  for (const [c, b] of insul) { const m = b.mesh(insMat, 'insulators'); if (m) c.add(m); }

  // the wires: per wired track, registered at its portals (else every M.mastEvery m), the contact wire staggered
  // ±0.2 m, the catenary sagging between, droppers every ~9 m. Drawn as screen-space lines (antialiased, a fixed
  // width in pixels), near and far in their cells.
  const near = new Map<THREE.Group, number[]>(), far = new Map<THREE.Group, number[]>();
  const push = (m: Map<THREE.Group, number[]>, x: number, z: number, seg: number[]) => { const c = ctx.cell(x, z); let a = m.get(c); if (!a) { a = []; m.set(c, a); } a.push(...seg); };
  for (const t of wired) {
    const P = t.path; let rs = regs.get(t)!.filter(s => s > 0 && s < P.length).sort((a, b) => a - b);
    // fill gaps longer than a span with registrations of its own
    const full: number[] = []; let last = 0;
    for (const s of [...rs, P.length]) { while (s - last > M.mastEvery * 1.3) { last += M.mastEvery; full.push(last); } full.push(s); last = s; }
    rs = [0, ...full];
    for (let i = 0; i + 1 < rs.length; i++) {
      const a = rs[i]!, b = rs[i + 1]!; if (b - a < 1) continue;
      const pa = P.at(a), pb = P.at(b), sa = (i % 2 ? 0.2 : -0.2), sb = -sa;
      const ya = ctx.railY(pa.x, pa.z), yb = ctx.railY(pb.x, pb.z);
      const ca = { x: pa.x - pa.dz * sa, y: ya + M.contact, z: pa.z + pa.dx * sa }, cb = { x: pb.x - pb.dz * sb, y: yb + M.contact, z: pb.z + pb.dx * sb };
      const cxm = (pa.x + pb.x) / 2, czm = (pa.z + pb.z) / 2;
      push(near, cxm, czm, [ca.x, ca.y, ca.z, cb.x, cb.y, cb.z]);
      push(far, cxm, czm, [ca.x, ca.y, ca.z, cb.x, cb.y, cb.z]);
      // the catenary over the span's chord, sagging 0.9 m at the middle, in four pieces, and the droppers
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
  const nearMat = new LineMaterial({ color: wireColour.getHex(), linewidth: 1.25, worldUnits: false, transparent: true, opacity: 0.95 });
  const farMat = new LineMaterial({ color: wireColour.getHex(), linewidth: 0.7, worldUnits: false, transparent: true, opacity: 0.22 });
  const size = new THREE.Vector2();
  const resize = (r: THREE.WebGLRenderer, m: LineMaterial) => { r.getSize(size); m.resolution.copy(size); };
  for (const [c, segs] of near) {
    const lod = new THREE.LOD(); lod.name = 'wires';
    const f = far.get(c) ?? [];
    const mk = (arr: number[], mat: LineMaterial) => { const g = new LineSegmentsGeometry(); g.setPositions(arr); const l = new LineSegments2(g, mat); l.onBeforeRender = (r) => resize(r, mat); l.computeLineDistances(); return l; };
    lod.addLevel(mk(segs, nearMat), 0);
    lod.addLevel(f.length ? mk(f, farMat) : new THREE.Object3D(), 170);
    lod.addLevel(new THREE.Object3D(), 750);
    // the LOD's distance from the cell's middle
    const k = segs.length / 3; let x = 0, z = 0, y = 0; for (let i = 0; i < segs.length; i += 3) { x += segs[i]!; y += segs[i + 1]!; z += segs[i + 2]!; }
    lod.position.set(x / k, y / k, z / k); lod.updateMatrix();
    // the lines' positions are absolute: undo the LOD's offset on its children
    for (const lv of lod.levels) { lv.object.position.set(-x / k, -y / k, -z / k); lv.object.updateMatrix(); }
    c.add(lod);
  }
}

/** The nearest point of a path to (x, z), searched coarsely then finely; null if it's far off. */
function nearestOn(P: Path2, x: number, z: number): { s: number; x: number; z: number } | null {
  let best = Infinity, bi = -1;
  for (let i = 0; i + 1 < P.xs.length; i++) {
    const ax = P.xs[i]!, az = P.zs[i]!, ex = P.xs[i + 1]! - ax, ez = P.zs[i + 1]! - az, L2 = ex * ex + ez * ez || 1;
    const u = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / L2)), d = Math.hypot(x - ax - ex * u, z - az - ez * u);
    if (d < best) { best = d; bi = i + u; }
  }
  if (bi < 0 || best > 40) return null;
  const i = Math.floor(bi), u = bi - i, j = Math.min(i + 1, P.xs.length - 1);
  return { s: P.ss[i]! + (P.ss[j]! - P.ss[i]!) * u, x: P.xs[i]! + (P.xs[j]! - P.xs[i]!) * u, z: P.zs[i]! + (P.zs[j]! - P.zs[i]!) * u };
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
