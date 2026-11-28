// The structures of the line and the landmarks seen from it, from the leg's features (src/data/routes/*.json, each
// from OpenStreetMap with a note): Stockport Viaduct, its 27 brick arches on tall piers over the Mersey valley with a
// string course and parapets, and the other viaducts (the brick arches into Piccadilly) wherever the rail stands well
// above the ground; the girder underbridges; every road bridge over the line (brick arches where OSM says arch, else a
// beam deck on brick abutments), at its real skew; the Stockport Pyramid from its OSM footprint; and Manchester's
// towers on the skyline (group "skyline", for the page to drop if the world draws them). Merged per material.
import * as THREE from 'three';
import type { FeatureDef } from '../sim/types.ts';
import { mapColor } from './palette.ts';
import { BRICK_H, BRICK_W, Builder, ballastTex, brickTex, copingTex, matte, shiny, type LineCtx } from './linekit.ts';

type XZ = { x: number; z: number };
type V2 = [number, number];

interface Kit { brick: Builder; dark: Builder; stone: Builder; girder: Builder; deck: Builder; road: Builder; glass: Builder; tower: Builder }

export function buildLandmarks(ctx: LineCtx): THREE.Group {
  const g = new THREE.Group(); g.name = 'landmarks';
  const k: Kit = { brick: new Builder(), dark: new Builder(), stone: new Builder(), girder: new Builder(), deck: new Builder(), road: new Builder(), glass: new Builder(), tower: new Builder() };
  const sky = new Builder();
  for (const f of ctx.leg.features) {
    if (f.kind === 'viaduct' || f.kind === 'bridge') underLine(ctx, f, k);
    else if (f.kind === 'overbridge') overLine(ctx, f, k);
    else if (f.kind === 'cutting') cutting(ctx, f, k);
    else if (f.detail?.shape === 'pyramid') pyramid(ctx, f, k.glass, g);
    else if (f.detail?.skyline === 'yes') tower(ctx, f, sky);
  }
  const add = (b: Builder, m: THREE.Material, name: string, to: THREE.Object3D = g) => { const mesh = b.mesh(m, name); if (mesh) to.add(mesh); };
  add(k.brick, matte('brick', '#8c4a36', brickTex('brick', '#8c4a36')), 'brick');
  add(k.dark, matte('brick-dark', '#5e3a2e', brickTex('brick-dark', '#5e3a2e')), 'brick-dark');
  add(k.stone, matte('stone-coping', '#a9a090', copingTex()), 'stone');
  add(k.girder, matte('girder', '#3e4a52'), 'girders');
  add(k.deck, matte('ballast-shoulder', '#857d72', ballastTex()), 'deck');
  add(k.road, matte('road', '#4a4a4c'), 'road');
  const skyline = new THREE.Group(); skyline.name = 'skyline';
  add(sky, shiny('tower-glass', '#8fa3b3', { shininess: 70, map: towerTex() }), 'towers', skyline);
  g.add(skyline);
  return g;
}

// ---- a wall pierced by arches: a contour in (u, v) with holes, thickness along w ----
/** Faces of a slab: the contour (u, v) and its holes, placed at O + u U + v up + w W for w in [w0, w1]: both faces,
 *  the holes' insides (the arches' soffits and piers' faces), and the contour's own edges when `ends`. */
function pierced(b: Builder, O: { x: number; y: number; z: number }, U: XZ, W: XZ, contour: V2[], holes: V2[][], w0: number, w1: number, ends = false): void {
  const P = (u: number, v: number, w: number) => ({ x: O.x + U.x * u + W.x * w, y: O.y + v, z: O.z + U.z * u + W.z * w });
  // the faces' normals: across (W) out of each face
  const nW = { x: -U.z, z: U.x };  // a horizontal normal square to U
  const sgn = nW.x * W.x + nW.z * W.z > 0 ? 1 : -1;
  const n0: [number, number, number] = [-nW.x * sgn, 0, -nW.z * sgn], n1: [number, number, number] = [nW.x * sgn, 0, nW.z * sgn];
  const tris = THREE.ShapeUtils.triangulateShape(contour.map(([u, v]) => new THREE.Vector2(u, v)), holes.map(h => h.map(([u, v]) => new THREE.Vector2(u, v))));
  const all = [...contour, ...holes.flat()];
  for (const [w, n] of [[w0, n0], [w1, n1]] as const) {
    const i0 = b.count; for (const [u, v] of all) { const p = P(u, v, w); b.v(p.x, p.y, p.z, n[0], n[1], n[2], u / BRICK_W, v / BRICK_H); }
    for (const t of tris) {
      const a = i0 + t[0]!, c = i0 + t[1]!, d = i0 + t[2]!;
      // wind to face n
      const pa = P(all[t[0]!]![0], all[t[0]!]![1], w), pc = P(all[t[1]!]![0], all[t[1]!]![1], w), pd = P(all[t[2]!]![0], all[t[2]!]![1], w);
      const gx = (pc.y - pa.y) * (pd.z - pa.z) - (pc.z - pa.z) * (pd.y - pa.y), gz = (pc.x - pa.x) * (pd.y - pa.y) - (pc.y - pa.y) * (pd.x - pa.x);
      gx * n[0] + gz * n[2] >= 0 ? b.tri(a, c, d) : b.tri(a, d, c);
    }
  }
  // the holes' insides, facing into the hole
  for (const h of holes) ring(b, h, P, w0, w1, true);
  if (ends) ring(b, contour, P, w0, w1, false);
}
/** The band round a loop between w0 and w1, facing in (a hole) or out (the contour). */
function ring(b: Builder, loop: V2[], P: (u: number, v: number, w: number) => { x: number; y: number; z: number }, w0: number, w1: number, inward: boolean): void {
  // the loop's middle, to tell in from out
  const cu = loop.reduce((a, p) => a + p[0], 0) / loop.length, cv = loop.reduce((a, p) => a + p[1], 0) / loop.length;
  let run = 0;
  for (let i = 0; i < loop.length; i++) {
    const [u0, v0] = loop[i]!, [u1, v1] = loop[(i + 1) % loop.length]!, L = Math.hypot(u1 - u0, v1 - v0); if (L < 1e-3) continue;
    // a normal in (u, v): square to the edge, towards the middle for a hole
    let nu = (v1 - v0) / L, nv = -(u1 - u0) / L; const mu = (u0 + u1) / 2 - cu, mv = (v0 + v1) / 2 - cv;
    if ((nu * mu + nv * mv > 0) === inward) { nu = -nu; nv = -nv; }
    const a = P(u0, v0, w0), bb = P(u1, v1, w0), c = P(u1, v1, w1), d = P(u0, v0, w1);
    // world normal: nu along U, nv up (U is horizontal; P gives it through the corners)
    const ux = P(1, 0, 0).x - P(0, 0, 0).x, uz = P(1, 0, 0).z - P(0, 0, 0).z;
    b.faceN([a, bb, c, d], [ux * nu, nv, uz * nu], [[run / BRICK_W, 0], [(run + L) / BRICK_W, 0], [(run + L) / BRICK_W, (w1 - w0) / BRICK_H], [run / BRICK_W, (w1 - w0) / BRICK_H]]);
    run += L;
  }
}
// ---- viaducts and underbridges ----
function underLine(ctx: LineCtx, f: FeatureDef, k: Kit): void {
  const { mainPath, ground } = ctx, len = f.to - f.from; if (len < 4) return;
  const via = f.kind === 'viaduct';
  const n = typeof f.detail?.arches === 'number' ? f.detail.arches : via ? Math.max(1, Math.round(len / 10.5)) : 1;
  const span = len / n;
  const named = f.id === 'stockport-viaduct';
  // its width: OSM's outline of the bridge where it has one, else the formation and 2.2 m each side
  const outline = f.path && f.path.length > 2 ? f.path.map(([lat, lon]) => ctx.xz(lat, lon)) : null;
  for (let i = 0; i < n; i++) {
    const s0 = f.from + i * span, s1 = s0 + span, sm = (s0 + s1) / 2, p = mainPath.at(sm), U = { x: p.dx, z: p.dz }, W = { x: -p.dz, z: p.dx };
    let [l, r] = ctx.formation(sm); l -= 2.4; r += 2.4;
    if (outline) { const e = extentAcross(outline, p, W); if (e) { l = Math.min(l, e[0]); r = Math.max(r, e[1]); } }
    const rail = ctx.railY(p.x, p.z), deck = rail - 0.65;
    // the ground under the bay, across and along it
    let gmin = Infinity, gmax = -Infinity;
    for (const fu of via ? [-0.5, 0, 0.5] : [-0.15, 0, 0.15]) for (const fw of [l, (l + r) / 2, r]) { const x = p.x + U.x * fu * span + W.x * fw, z = p.z + U.z * fu * span + W.z * fw, h = ground.heightAt(x, z); gmin = Math.min(gmin, h); gmax = Math.max(gmax, h); }
    const clear = via ? deck - gmax : deck - gmin; if (clear < (via ? 2.2 : 1.5)) continue;   // on an embankment here: the terrain carries it
    const O = { x: p.x, y: 0, z: p.z }, foot = gmin - 3, u0 = -span / 2, u1 = span / 2;
    const contour: V2[] = [[u0, foot], [u1, foot], [u1, deck], [u0, deck]];
    const holes: V2[][] = [];
    if (via) {
      // piers about a sixth of the span (Stockport's are stout), the arch semicircular where there's height for it
      const pier = Math.max(1.6, span * (named ? 0.2 : 0.16)), r0 = (span - pier) / 2, crownGap = named ? 2.6 : 1.4;
      const crown = deck - crownGap, room = crown - (gmax + 0.3);
      if (room > 1.5) { const rise = Math.min(r0, room * 0.8), spring = crown - rise; holes.push(arch(u0 + pier / 2, u1 - pier / 2, foot + 0.5, spring, rise)); }
      pierced(k.brick, O, U, W, contour, holes, l, r);
      // a stone string course under the parapets, both faces
      for (const w of [l, r]) k.stone.box(p.x + W.x * w, deck - 0.5, p.z + W.z * w, U.x, U.z, span + 0.02, 0.35, 0.5, 1 / 1.8);
    } else {
      // a girder bridge: plate girders along both sides, a deck between, brick abutments at the ends
      for (const w of [l + 0.5, r - 0.5]) k.girder.box(p.x + W.x * w, rail - 0.35, p.z + W.z * w, U.x, U.z, span + 1, 1.5, 0.5);
      k.girder.box(p.x + W.x * (l + r) / 2, deck - 0.5, p.z + W.z * (l + r) / 2, U.x, U.z, span, 0.6, r - l - 1);
      for (const e of [u0 - 1.5, u1 + 1.5]) {
        const x = p.x + U.x * e, z = p.z + U.z * e, base = Math.min(ground.heightAt(x, z), deck - 2) - 2;
        k.dark.box(x + W.x * (l + r) / 2, (base + deck) / 2, z + W.z * (l + r) / 2, U.x, U.z, 3, deck - base, r - l + 1);
      }
    }
    // the deck between the parapets, and the parapets: brick with a stone coping, 1.1 m over the rail
    k.deck.box(p.x + W.x * (l + r) / 2, deck + 0.04, p.z + W.z * (l + r) / 2, U.x, U.z, span + 0.02, 0.08, r - l - 0.9);
    for (const w of [l + 0.22, r - 0.22]) {
      const top = rail + 0.95;
      k.brick.box(p.x + W.x * w, (deck + top) / 2, p.z + W.z * w, U.x, U.z, span + 0.02, top - deck, 0.44, 1 / BRICK_W);
      k.stone.box(p.x + W.x * w, top + 0.07, p.z + W.z * w, U.x, U.z, span + 0.02, 0.14, 0.5, 1 / 1.8);
    }
  }
}
/** A segmental or semicircular arch opening. */
function arch(u0: number, u1: number, foot: number, spring: number, rise: number): V2[] {
  const r = (u1 - u0) / 2, cu = (u0 + u1) / 2, R = (r * r + rise * rise) / (2 * rise), cv = spring + rise - R, a0 = Math.asin(Math.min(1, r / R)), n = 16;
  const top: V2[] = []; for (let i = 0; i <= n; i++) { const a = a0 - 2 * a0 * (i / n); top.push([cu + R * Math.sin(a), cv + R * Math.cos(a)]); }
  // round the loop: foot at u0, foot at u1, up the u1 side, over the top to u0
  return [[u0, foot], [u1, foot], ...top];
}

/** Where a line square to the track through p crosses a polygon: the offsets (along W) of its first and last crossing. */
function extentAcross(poly: XZ[], p: XZ, W: XZ): [number, number] | null {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!, b = poly[(i + 1) % poly.length]!;
    // solve p + W t = a + (b - a) s
    const ex = b.x - a.x, ez = b.z - a.z, den = W.x * ez - W.z * ex; if (Math.abs(den) < 1e-9) continue;
    const t = ((a.x - p.x) * ez - (a.z - p.z) * ex) / den, s = ((a.x - p.x) * W.z - (a.z - p.z) * W.x) / den;
    if (s >= 0 && s <= 1 && Math.abs(t) < 40) { lo = Math.min(lo, t); hi = Math.max(hi, t); }
  }
  return lo < hi ? [lo, hi] : null;
}

// ---- bridges over the line ----
function overLine(ctx: LineCtx, f: FeatureDef, k: Kit): void {
  const { mainPath, main, ground } = ctx;
  const sm = (f.from + f.to) / 2, p = mainPath.at(sm), T = { x: p.dx, z: p.dz };
  // the road's direction: its OSM line across, else square to the track
  let R = { x: -p.dz, z: p.dx };
  if (f.path && f.path.length >= 2) { const a = ctx.xz(...f.path[0]!), b = ctx.xz(...f.path[f.path.length - 1]!); const L = Math.hypot(b.x - a.x, b.z - a.z); if (L > 3) R = { x: (b.x - a.x) / L, z: (b.z - a.z) / L }; }
  // skew: keep it within 60° of square, and point R to the right of travel
  if (R.x * -p.dz + R.z * p.dx < 0) R = { x: -R.x, z: -R.z };
  const sinA = Math.abs(T.x * R.z - T.z * R.x); if (sinA < 0.5) R = { x: -p.dz, z: p.dx };
  const sin = Math.abs(T.x * R.z - T.z * R.x);
  const [l, r] = ctx.formation(sm), across = (r - l + 7) / sin, mid = (l + r) / 2;
  const C = { x: p.x - p.dz * mid, z: p.z + p.dx * mid };
  const rail = ctx.railY(p.x, p.z);
  const ends = [-1, 1].map(e => ground.heightAt(C.x + R.x * (across / 2 + 8) * e, C.z + R.z * (across / 2 + 8) * e));
  const top = Math.max(rail + 6.2, Math.min(rail + 9.5, Math.max(...ends))), soffit = top - 1.1;
  const deckW = Math.max(6, typeof f.detail?.deck === 'number' ? f.detail.deck : 8);
  void main;
  // a face across the line (along R) with its openings, extruded along the track by the deck's width
  const O = { x: C.x, y: 0, z: C.z }, base = rail - 1.2, half = across / 2;
  const contour: V2[] = [[-half, base], [half, base], [half, top], [-half, top]];
  const holes: V2[][] = [];
  const isArch = f.detail?.structure === 'arch' || (f.detail?.structure === undefined && /brick/.test(String(f.detail?.material ?? '')));
  const inner = (r - l + 3.4) / sin;   // the clear span over the tracks
  if (isArch) {
    // one arch over each pair of tracks, piers between (The Commute's Heaton Chapel kit, from photos)
    const n = Math.max(1, Math.round((r - l) / 7.5)), pier = 1.4 / sin, w = (inner - pier * (n - 1)) / n;
    for (let i = 0; i < n; i++) { const u0 = -inner / 2 + i * (w + pier); holes.push(arch(u0, u0 + w, base + 0.4, rail + 4.4, Math.min(w / 2, 1.8))); }
  } else {
    holes.push([[-inner / 2, base + 0.4], [inner / 2, base + 0.4], [inner / 2, soffit], [-inner / 2, soffit]]);
  }
  // extruded along T: W = T in pierced()'s terms, with U = R (not necessarily square: the bridge's skew)
  const dw = deckW / 2;
  pierced(isArch ? k.dark : k.brick, O, R, T, contour, holes, -dw, dw, true);
  if (!isArch) {
    // a beam deck: its fascia girders painted dark on both faces
    for (const w of [-dw, dw]) k.girder.box(C.x + T.x * w, soffit + 0.45, C.z + T.z * w, R.x, R.z, inner + 0.4, 0.9, 0.2);
  }
  // the road on top and its parapets
  k.road.box(C.x, top + 0.05, C.z, R.x, R.z, across + 16, 0.1, deckW * 0.8);
  for (const w of [-dw + 0.2, dw - 0.2]) {
    k.brick.box(C.x + T.x * w, top + 0.6, C.z + T.z * w, R.x, R.z, across + 2, 1.2, 0.4, 1 / BRICK_W);
    k.stone.box(C.x + T.x * w, top + 1.27, C.z + T.z * w, R.x, R.z, across + 2, 0.14, 0.5);
  }
}

// ---- a cutting's walls ----
/** Low brick retaining walls at the foot of a cutting, either side of the formation and behind any platform there,
 *  2.6 m over the rail with a stone coping (The Commute's Heaton Chapel kit, from photos); the terrain rises behind. */
function cutting(ctx: LineCtx, f: FeatureDef, k: Kit): void {
  const plats = Object.values(ctx.route.places).flatMap(p => (p.platforms ?? []).map(q => (q.outline ?? []).map(([lat, lon]) => ctx.xz(lat, lon)))).filter(o => o.length > 2);
  const clear = (x: number, z: number) => !plats.some(o => inPoly({ x, z }, o));
  const step = 8;
  for (let s = f.from; s < f.to; s += step) {
    const p = ctx.mainPath.at(s + step / 2), [l, r] = ctx.formation(s + step / 2), rail = ctx.railY(p.x, p.z), W = { x: -p.dz, z: p.dx };
    for (const [o0, dir] of [[l - 3.4, -1], [r + 3.4, 1]] as const) {
      let o = o0; while (!clear(p.x + W.x * o, p.z + W.z * o) && Math.abs(o) < 40) o += dir * 0.5;
      if (o !== o0) o += dir * 0.8;
      const x = p.x + W.x * o, z = p.z + W.z * o;
      k.dark.box(x, rail + 1.0, z, p.dx, p.dz, step + 0.05, 3.2, 0.45, 1 / BRICK_W);
      k.stone.box(x, rail + 2.66, z, p.dx, p.dz, step + 0.05, 0.12, 0.55);
    }
  }
}
function inPoly(p: XZ, poly: XZ[]): boolean { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i]!, b = poly[j]!; if ((a.z > p.z) !== (b.z > p.z) && p.x < (b.x - a.x) * (p.z - a.z) / (b.z - a.z) + a.x) c = !c; } return c; }

// ---- the Pyramid ----
function pyramid(ctx: LineCtx, f: FeatureDef, b: Builder, g: THREE.Group): void {
  const pts = (f.path ?? []).map(([lat, lon]) => ctx.xz(lat, lon)); if (pts.length < 3) return;
  const ax = axis(pts), H = typeof f.detail?.height === 'number' ? f.detail.height : 30;
  const base = ctx.ground.heightAt(ax.c.x, ax.c.z);
  // a square-based glass pyramid on the footprint's middle, its side the footprint's lesser extent, in four tiers
  const side = Math.min(ax.len, ax.wid) * 0.98, pb = new Builder();
  const tiers = 4, P = (s: number, y: number, i: number, j: number) => ({ x: ax.c.x + ax.dx * s * i + ax.rx * s * j, y, z: ax.c.z + ax.dz * s * i + ax.rz * s * j });
  for (let t = 0; t < tiers; t++) {
    const y0 = base + H * t / tiers, y1 = base + H * (t + 1) / tiers - 0.6, s0 = side / 2 * (1 - t / tiers), s1 = side / 2 * (1 - (t + 1) / tiers) + 0.6;
    const cs: [number, number][] = [[1, 1], [1, -1], [-1, -1], [-1, 1]];
    for (let q = 0; q < 4; q++) {
      const [i0, j0] = cs[q]!, [i1, j1] = cs[(q + 1) % 4]!;
      const a = P(s0, y0, i0, j0), c = P(s0, y0, i1, j1), d = P(s1, y1, i1, j1), e = P(s1, y1, i0, j0);
      const mx = (i0 + i1) / 2, mz = (j0 + j1) / 2, nx = ax.dx * mx + ax.rx * mz, nz = ax.dz * mx + ax.rz * mz, l = Math.hypot(nx, nz) || 1;
      pb.faceN([a, c, d, e], [nx / l * 0.75, 0.66, nz / l * 0.75], [[0, 0], [s0 / 3, 0], [s0 / 3, (y1 - y0) / 3], [0, (y1 - y0) / 3]]);
      // the step's ledge
      const f0 = P(s1, y1, i0, j0), f1 = P(s1, y1, i1, j1), f2 = P(s1 - 0.6, y1 + 0.6, i1, j1), f3 = P(s1 - 0.6, y1 + 0.6, i0, j0);
      b.faceN([f0, f1, f2, f3], [0, 1, 0]);
    }
  }
  const m = pb.mesh(shiny('pyramid', '#2f5fb3', { shininess: 110, specular: new THREE.Color(0x8899aa), map: glazingTex() }), 'pyramid'); if (m) { m.name = 'landmark:pyramid'; g.add(m); }
}

// ---- towers on the skyline ----
function tower(ctx: LineCtx, f: FeatureDef, b: Builder): void {
  const pts = (f.path ?? []).map(([lat, lon]) => ctx.xz(lat, lon)); if (pts.length < 3) return;
  const H = typeof f.detail?.height === 'number' ? f.detail.height : 60;
  const c = pts.reduce((a, q) => ({ x: a.x + q.x / pts.length, z: a.z + q.z / pts.length }), { x: 0, z: 0 });
  const base = ctx.ground.heightAt(c.x, c.z), top = base + H;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!, d = pts[(i + 1) % pts.length]!, L = Math.hypot(d.x - a.x, d.z - a.z); if (L < 0.2) continue;
    let nx = (d.z - a.z) / L, nz = -(d.x - a.x) / L; if (nx * ((a.x + d.x) / 2 - c.x) + nz * ((a.z + d.z) / 2 - c.z) < 0) { nx = -nx; nz = -nz; }
    b.faceN([{ x: a.x, y: base, z: a.z }, { x: d.x, y: base, z: d.z }, { x: d.x, y: top, z: d.z }, { x: a.x, y: top, z: a.z }], [nx, 0, nz], [[0, 0], [L / 4, 0], [L / 4, H / 3.2], [0, H / 3.2]]);
  }
  const tris = THREE.ShapeUtils.triangulateShape(pts.map(q => new THREE.Vector2(q.x, q.z)), []);
  const i0 = b.count; pts.forEach(q => b.v(q.x, top, q.z, 0, 1, 0, 0, 0));
  for (const t of tris) { const A = pts[t[0]!]!, B = pts[t[1]!]!, Cc = pts[t[2]!]!; ((B.x - A.x) * (Cc.z - A.z) - (B.z - A.z) * (Cc.x - A.x)) < 0 ? b.tri(i0 + t[0]!, i0 + t[1]!, i0 + t[2]!) : b.tri(i0 + t[0]!, i0 + t[2]!, i0 + t[1]!); }
}

function axis(pts: XZ[]): { c: XZ; dx: number; dz: number; rx: number; rz: number; len: number; wid: number } {
  const c = { x: pts.reduce((a, p) => a + p.x, 0) / pts.length, z: pts.reduce((a, p) => a + p.z, 0) / pts.length }; let sxx = 0, sxz = 0, szz = 0;
  for (const p of pts) { const x = p.x - c.x, z = p.z - c.z; sxx += x * x; sxz += x * z; szz += z * z; }
  const th = 0.5 * Math.atan2(2 * sxz, sxx - szz), dx = Math.cos(th), dz = Math.sin(th), rx = -dz, rz = dx;
  let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
  for (const p of pts) { const a = (p.x - c.x) * dx + (p.z - c.z) * dz, b = (p.x - c.x) * rx + (p.z - c.z) * rz; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); }
  return { c: { x: c.x + dx * (a0 + a1) / 2 + rx * (b0 + b1) / 2, z: c.z + dz * (a0 + a1) / 2 + rz * (b0 + b1) / 2 }, dx, dz, rx, rz, len: a1 - a0, wid: b1 - b0 };
}

// ---- small textures: glazing grids ----
let glazing: THREE.CanvasTexture | null = null, windows: THREE.CanvasTexture | null = null;
/** The Pyramid's glazing: panes in a grid of light mullions, 3 m per repeat. */
function glazingTex(): THREE.CanvasTexture {
  if (glazing) return glazing;
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 64, 64);
  const grad = g.createLinearGradient(0, 0, 64, 64); grad.addColorStop(0, 'rgba(255,255,255,0)'); grad.addColorStop(1, 'rgba(0,0,40,0.18)'); g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  g.fillStyle = 'rgba(230,236,245,1)'; g.fillRect(0, 0, 64, 3); g.fillRect(0, 0, 3, 64); g.fillRect(31, 0, 2, 64);
  glazing = new THREE.CanvasTexture(c); glazing.wrapS = glazing.wrapT = THREE.RepeatWrapping; glazing.colorSpace = THREE.SRGBColorSpace; glazing.anisotropy = 8;
  return glazing;
}
/** A tower's curtain wall: bands of glass between floor slabs, 4 m by 3.2 m per repeat. */
function towerTex(): THREE.CanvasTexture {
  if (windows) return windows;
  const c = document.createElement('canvas'); c.width = 32; c.height = 32; const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 32, 32); g.fillStyle = `#${mapColor('tower-slab', '#c9ced2').getHexString()}`; g.fillRect(0, 0, 32, 5); g.fillStyle = 'rgba(0,0,0,0.1)'; g.fillRect(15, 5, 2, 27);
  windows = new THREE.CanvasTexture(c); windows.wrapS = windows.wrapT = THREE.RepeatWrapping; windows.colorSpace = THREE.SRGBColorSpace; windows.anisotropy = 8;
  return windows;
}
