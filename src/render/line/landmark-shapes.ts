// The named landmarks seen from the line, drawn by their shape (docs/decisions/ADR-2026-11-28-world-by-rules.md: hand
// work only for named landmarks, and even then a kit per kind of building, its sizes from the data): a feature of kind
// landmark whose detail names one of these shapes is drawn from its OSM footprint, and the world's plain block for
// it is left out (src/render/world.ts gives the buildings layer a point inside each). Every size comes from the
// feature's detail (height, and where given the tower's or chimney's), with a note in the data where it's from memory.
//   clock tower  a civic building in pale stone, two storeys of windows, a parapet, and a tall tower in tiers on its
//                front (Stockport Town Hall's "wedding cake"): a square shaft, the clock stage with a face each way, a
//                colonnaded lantern stage and a small dome; the faces lit at night
//   church       a nave from the footprint under a steep pitched roof along its long axis, a square tower at its west
//                end (churches face east) with a battlemented top and four pinnacles, in the detail's stone; `tower` its
//                height (0 where OSM maps none: the nave alone)
//   mill         a brick mill to its height under a low slate roof, its storeys of tall windows, and a round chimney
//                where the detail gives one (`chimney`, m)
//   tower        a glass tower: a slab from the footprint, a step out where the detail gives `cantilever` (the storey's
//                height, m), and a glass blade standing above the roof (`blade`, m) (Beetham Tower)
//   station      an old station's building: brick with terracotta bands, tall arched windows, a parapet with the
//                station's name panel (Mayfield)
// Floodlit at night (the stone, the brick and the tower picked out from below, as they are): a warm light added on the
// walls that fades with height, by the shared NIGHT uniform. One mesh per material for all of them on a leg; a few
// thousand triangles each.
import * as THREE from 'three';
import type { FeatureDef } from '../../sim/types.ts';
import { BRICK_H, BRICK_W, Builder, brickTex, matte, shiny, type LineCtx } from './linekit.ts';
import { mapColor } from '../palette.ts';
import { NIGHT } from '../scene.ts';

type XZ = { x: number; z: number };

/** The shapes this file draws (the world leaves out its own block for each). */
export const SHAPES = new Set(['clock tower', 'church', 'mill', 'tower', 'station']);

export interface ShapeKit { stone: Builder; sand: Builder; brick: Builder; mill: Builder; slate: Builder; copper: Builder; face: Builder; glass: Builder; terra: Builder }
export const shapeKit = (): ShapeKit => ({ stone: new Builder(), sand: new Builder(), brick: new Builder(), mill: new Builder(), slate: new Builder(), copper: new Builder(), face: new Builder(), glass: new Builder(), terra: new Builder() });

/** Draw a shaped landmark into the kit; false if its footprint or shape doesn't do. */
export function drawShape(ctx: LineCtx, f: FeatureDef, k: ShapeKit): boolean {
  const shape = String(f.detail?.shape ?? ''); if (!SHAPES.has(shape)) return false;
  const pts = (f.path ?? []).map(([lat, lon]) => ctx.xz(lat, lon)); if (pts.length < 3) return false;
  if (Math.hypot(pts[0]!.x - pts[pts.length - 1]!.x, pts[0]!.z - pts[pts.length - 1]!.z) < 0.3) pts.pop();
  ccw(pts);
  const base = Math.min(...pts.map(p => ctx.ground.heightAt(p.x, p.z))) - 0.3, H = num(f.detail?.height, 20);
  const ax = axis(pts);
  if (shape === 'clock tower') clockTower(k, pts, ax, base, H, f);
  else if (shape === 'church') church(k, pts, ax, base, H, f);
  else if (shape === 'mill') mill(k, pts, ax, base, H, f);
  else if (shape === 'tower') glassTower(k, pts, ax, base, H, f);
  else if (shape === 'station') oldStation(k, pts, ax, base, H, f);
  return true;
}

/** A point inside each shaped landmark's footprint on the legs, for the world to leave its own block out. */
export function shapedPoints(features: FeatureDef[], xz: (lat: number, lon: number) => XZ): XZ[] {
  const out: XZ[] = [];
  for (const f of features) {
    if (f.kind !== 'landmark' || !SHAPES.has(String(f.detail?.shape ?? '')) || !f.path || f.path.length < 3) continue;
    const pts = f.path.map(([lat, lon]) => xz(lat, lon)), c = { x: pts.reduce((a, p) => a + p.x, 0) / pts.length, z: pts.reduce((a, p) => a + p.z, 0) / pts.length };
    const tries = [c, ...(f.at ? [xz(f.at.lat, f.at.lon)] : []), ...pts.map((p, i) => { const q = pts[(i + 2) % pts.length]!; return { x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 }; })];
    const inside = tries.find(p => inPoly(p, pts)); if (inside) out.push(inside);
  }
  return out;
}

/** The kit's meshes into a group, each material floodlit at night. */
export function addShapes(k: ShapeKit, g: THREE.Object3D, far = 0): void {
  for (const [b, mat, name] of shapeParts(k)) { const mesh = b.mesh(mat, name); if (mesh) { mesh.castShadow = false; mesh.receiveShadow = true; if (far) mesh.userData.far = far; g.add(mesh); } }
}
/** A kit's builders with their materials and names (to merge them elsewhere: src/render/line/shared-kits.ts). */
export function shapeParts(k: ShapeKit): [Builder, THREE.Material, string][] {
  const m = shapeMaterials();
  return [[k.stone, m.stone, 'landmark:stone'], [k.sand, m.sand, 'landmark:sandstone'], [k.brick, m.brick, 'landmark:brick'], [k.mill, m.mill, 'landmark:mill'],
    [k.slate, m.slate, 'landmark:slate'], [k.copper, m.copper, 'landmark:copper'], [k.terra, m.terra, 'landmark:terracotta'], [k.glass, m.glass, 'landmark:glass'], [k.face, m.face, 'landmark:clock']];
}
/** The shapes' materials, made once for the page (the shared matte ones copied, so the floodlight is theirs alone). */
let mats: Record<'stone' | 'sand' | 'brick' | 'mill' | 'slate' | 'copper' | 'terra' | 'glass' | 'face', THREE.Material> | null = null;
function shapeMaterials(): NonNullable<typeof mats> {
  if (mats) return mats;
  const own = (x: THREE.MeshLambertMaterial) => x.clone();
  return mats = {
    stone: flood(own(matte('lm-stone', '#ddd6c6', ashlarTex('lm-stone', '#ddd6c6', true))), 0.55),
    sand: flood(own(matte('lm-sandstone', '#9b5a46', ashlarTex('lm-sandstone', '#9b5a46', false))), 0.45),
    brick: flood(own(matte('lm-brick', '#7c4332', brickTex('lm-brick', '#7c4332'))), 0.3),
    mill: flood(own(matte('lm-mill', '#8a4a35', millTex())), 0.3),
    slate: matte('lm-slate', '#50565c'),
    copper: flood(own(matte('lm-copper', '#7fa595')), 0.4),
    terra: flood(own(matte('lm-terracotta', '#c07a55')), 0.4),
    glass: shiny('lm-glass', '#7f97a8', { shininess: 90, specular: new THREE.Color(0x99aabb), map: curtainTex() }),
    face: glow(new THREE.MeshLambertMaterial({ color: mapColor('lm-clock-face', '#efeadb') }), mapColor('lm-clock-glow', '#ffe9b0'), 1.1),
  };
}

// ---- the shapes ----
function clockTower(k: ShapeKit, pts: XZ[], ax: Axis, base: number, H: number, f: FeatureDef): void {
  // the building: two tall storeys and a parapet, to about 40% of the tower's height
  const body = num(f.detail?.body, Math.max(12, Math.min(18, H * 0.4)));
  walls(k.stone, pts, base, base + body, 4.0, 3.6);
  roofFlat(k.slate, pts, base + body - 0.4);
  parapet(k.stone, pts, base + body, 1.0, 0.5);
  // the tower: on the front named (N, E, S or W), else the middle; a square shaft, about a seventh of the long side
  const front = frontPoint(pts, ax, String(f.detail?.front ?? '')), side = Math.max(6, Math.min(10, ax.len / 7));
  const U = { x: ax.dx, z: ax.dz };
  const c = front;
  const shaftTop = base + H * 0.55, clockTop = shaftTop + H * 0.14, lanternTop = clockTop + H * 0.14;
  // the shaft, with a cornice
  k.stone.box(c.x, (base + shaftTop) / 2, c.z, U.x, U.z, side, shaftTop - base, side, 1 / 3);
  k.stone.box(c.x, shaftTop + 0.3, c.z, U.x, U.z, side + 0.8, 0.6, side + 0.8, 1 / 3);
  // the clock stage, a little narrower, a face each way (lit at night)
  const s2 = side * 0.86;
  k.stone.box(c.x, (shaftTop + 0.6 + clockTop) / 2, c.z, U.x, U.z, s2, clockTop - shaftTop - 0.6, s2, 1 / 3);
  const fy = (shaftTop + clockTop) / 2 + 0.3, fr = Math.min(s2 * 0.36, (clockTop - shaftTop) * 0.36);
  for (const [nx, nz] of [[U.x, U.z], [-U.x, -U.z], [-U.z, U.x], [U.z, -U.x]] as const) disc(k.face, { x: c.x + nx * (s2 / 2 + 0.06), y: fy, z: c.z + nz * (s2 / 2 + 0.06) }, [nx, 0, nz], fr, 20);
  k.stone.box(c.x, clockTop + 0.3, c.z, U.x, U.z, s2 + 0.7, 0.6, s2 + 0.7, 1 / 3);
  // the lantern stage: columns round an open drum (eight columns, a core), then a smaller drum
  const r3 = s2 * 0.42, ly0 = clockTop + 0.6, ly1 = lanternTop;
  k.stone.box(c.x, (ly0 + ly1) / 2, c.z, U.x, U.z, r3 * 1.1, ly1 - ly0, r3 * 1.1, 1 / 3);
  for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2, x = c.x + Math.cos(a) * r3 * 1.15, z = c.z + Math.sin(a) * r3 * 1.15; k.stone.box(x, (ly0 + ly1) / 2, z, 1, 0, 0.55, ly1 - ly0, 0.55, 1 / 3); }
  cylinder(k.stone, c, ly1, ly1 + 0.6, r3 * 1.35, r3 * 1.35, 12);
  cylinder(k.stone, c, ly1 + 0.6, ly1 + 3.2, r3 * 0.85, r3 * 0.75, 12);
  // the dome and its finial, to the full height
  dome(k.copper, c, ly1 + 3.2, r3 * 0.85, Math.max(1.5, base + H - (ly1 + 3.2) - 1.2), 12);
  cylinder(k.copper, c, base + H - 1.4, base + H, 0.18, 0.05, 6);
}

function church(k: ShapeKit, pts: XZ[], ax: Axis, base: number, H: number, f: FeatureDef): void {
  const mat = /sandstone|red/.test(String(f.detail?.colour ?? '')) ? k.sand : k.stone;
  // a footprint small and square is the tower alone (a church whose nave is gone, or mapped apart): drawn as its tower
  if (ax.len < 14 && ax.wid < 14 && ax.len < ax.wid * 1.6) {
    const top = base + Math.max(H, num(f.detail?.tower, 0), 18), U = { x: ax.dx, z: ax.dz }, s = Math.min(ax.len, ax.wid);
    mat.box(ax.c.x, (base + top) / 2, ax.c.z, U.x, U.z, s, top - base, s, 1 / 3);
    for (const [nx, nz] of [[U.x, U.z], [-U.x, -U.z], [-U.z, U.x], [U.z, -U.x]] as const) for (let i = 0; i < 4; i++) {
      const t = (i + 0.5) / 4 - 0.5, wx = -nz, wz = nx;
      mat.box(ax.c.x + nx * (s / 2 - 0.2) + wx * t * s, top + 0.55, ax.c.z + nz * (s / 2 - 0.2) + wz * t * s, wx, wz, s / 4 * 0.55, 1.1, 0.4, 1 / 3);
    }
    return;
  }
  // the tower at the west end (the long axis's end with the smaller x): the footprint's end, set in by half its side
  const tw = Math.max(5.5, Math.min(9, ax.wid * 0.55));
  const west = ax.dx > 0 ? -1 : 1, end = { x: ax.c.x + ax.dx * west * (ax.len / 2 - tw / 2), z: ax.c.z + ax.dz * west * (ax.len / 2 - tw / 2) };
  // a tower where the data says how tall (0: none mapped: the nave alone, its roof the footprint's whole length)
  const tower = num(f.detail?.tower, Math.max(H, 24)), eaves = tower > 0 ? Math.min(10, tower * 0.38) : Math.max(6, Math.min(10, H * 0.55));
  // the nave: the footprint's walls to the eaves, a steep roof along the axis
  walls(mat, pts, base, base + eaves, 6, 5);
  // the footprint closed at the eaves (a wide church's aisles under lean-to roofs), the nave's steep roof over its middle
  roofFlat(k.slate, pts, base + eaves - 0.05);
  gable(k.slate, mat, ax, base + eaves, Math.min(ax.wid, 18) * 0.55, tower > 0 ? tw * 0.5 + 0.2 : 0, west);
  if (tower <= 0) return;
  // the tower, with a string course, battlements and pinnacles
  const U = { x: ax.dx, z: ax.dz }, top = base + tower;
  mat.box(end.x, (base + top) / 2, end.z, U.x, U.z, tw, top - base, tw, 1 / 3);
  for (const y of [base + eaves + 0.5, top - 3]) mat.box(end.x, y, end.z, U.x, U.z, tw + 0.5, 0.4, tw + 0.5, 1 / 3);
  // belfry openings: dark louvres on each face
  for (const [nx, nz] of [[U.x, U.z], [-U.x, -U.z], [-U.z, U.x], [U.z, -U.x]] as const) {
    const o = { x: end.x + nx * (tw / 2 + 0.03), z: end.z + nz * (tw / 2 + 0.03) }, wx = -nz, wz = nx;
    for (const s of [-0.22, 0.22]) k.slate.faceN([{ x: o.x + wx * (s * tw - 0.55), y: top - 7, z: o.z + wz * (s * tw - 0.55) }, { x: o.x + wx * (s * tw + 0.55), y: top - 7, z: o.z + wz * (s * tw + 0.55) }, { x: o.x + wx * (s * tw + 0.55), y: top - 4, z: o.z + wz * (s * tw + 0.55) }, { x: o.x + wx * (s * tw - 0.55), y: top - 4, z: o.z + wz * (s * tw - 0.55) }], [nx, 0, nz]);
  }
  // battlements: merlons round the top
  const n = 4;
  for (const [nx, nz] of [[U.x, U.z], [-U.x, -U.z], [-U.z, U.x], [U.z, -U.x]] as const) for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n - 0.5, wx = -nz, wz = nx;
    mat.box(end.x + nx * (tw / 2 - 0.2) + wx * t * tw, top + 0.55, end.z + nz * (tw / 2 - 0.2) + wz * t * tw, wx, wz, tw / n * 0.55, 1.1, 0.4, 1 / 3);
  }
  // pinnacles at the corners
  for (const [i, j] of [[1, 1], [1, -1], [-1, -1], [-1, 1]] as const) {
    const x = end.x + (U.x * i - U.z * j) * (tw / 2 - 0.3), z = end.z + (U.z * i + U.x * j) * (tw / 2 - 0.3);
    mat.box(x, top + 1.1, z, U.x, U.z, 0.7, 2.2, 0.7, 1 / 3);
    cylinder(mat, { x, z }, top + 2.2, top + 3.6, 0.32, 0.02, 4);
  }
}

/** The share of its box a mill's footprint fills for a hipped roof (else flat over the footprint). */
const HIP_FILL = 0.85;
function mill(k: ShapeKit, pts: XZ[], ax: Axis, base: number, H: number, f: FeatureDef): void {
  // storeys of tall windows (the mill's texture, 3.6 m a storey, a window every 2.6 m), a plain brick band at the top
  walls(k.mill, pts, base, base + H - 1, 2.6, 3.6);
  walls(k.brick, pts, base + H - 1, base + H, BRICK_W, BRICK_H);
  // a low slate roof along the long axis, hipped, on a footprint that all but fills its box; on one that doesn't (a
  // mill's L, U or courtyard), flat over the footprint itself, not a tent over the box (Weir Mill's)
  let area = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i]!, q = pts[(i + 1) % pts.length]!; area += p.x * q.z - q.x * p.z; }
  if (Math.abs(area) / 2 >= HIP_FILL * ax.len * ax.wid) hip(k.slate, ax, base + H, Math.min(ax.wid, 20) * 0.22);
  else roofFlat(k.slate, pts, base + H);
  const ch = num(f.detail?.chimney, 0);
  if (ch > H + 4) {
    // a round brick chimney beside the mill's end, tapering, with a cap
    const e = { x: ax.c.x + ax.dx * (ax.len / 2 + 3) + ax.rx * (ax.wid / 2 - 2), z: ax.c.z + ax.dz * (ax.len / 2 + 3) + ax.rz * (ax.wid / 2 - 2) };
    k.brick.box(e.x, base + 2, e.z, ax.dx, ax.dz, 4.2, 4, 4.2, 1 / BRICK_W);
    cylinder(k.brick, e, base + 4, base + ch - 1, 1.8, 1.05, 12, true);
    cylinder(k.brick, e, base + ch - 1, base + ch, 1.35, 1.35, 12, true);
  }
}

function glassTower(k: ShapeKit, pts: XZ[], ax: Axis, base: number, H: number, f: FeatureDef): void {
  const blade = num(f.detail?.blade, 0), roof = base + H - blade, cant = num(f.detail?.cantilever, 0);
  if (cant > 0) {
    // below the step the slab is narrower on one side (the hotel's floors), above it overhangs by 4 m
    const inner = pts;
    walls(k.glass, shrink(inner, ax, 0, -4), base, base + cant, 3.4, 3.2);
    roofFlat(k.slate, shrink(inner, ax, 0, -4), base + cant);
    walls(k.glass, pts, base + cant, roof, 3.4, 3.2);
  } else walls(k.glass, pts, base, roof, 3.4, 3.2);
  roofFlat(k.slate, pts, roof);
  if (blade > 0) {
    // the blade: a thin glass fin along the long side, its top sloping
    const e = { x: ax.c.x + ax.rx * (ax.wid / 2 - 0.4), z: ax.c.z + ax.rz * (ax.wid / 2 - 0.4) }, L = ax.len * 0.96;
    const a = { x: e.x - ax.dx * L / 2, z: e.z - ax.dz * L / 2 }, b = { x: e.x + ax.dx * L / 2, z: e.z + ax.dz * L / 2 };
    for (const s of [1, -1]) {
      const o = 0.3 * s;
      k.glass.faceN([{ x: a.x + ax.rx * o, y: roof, z: a.z + ax.rz * o }, { x: b.x + ax.rx * o, y: roof, z: b.z + ax.rz * o }, { x: b.x + ax.rx * o, y: roof + blade, z: b.z + ax.rz * o }, { x: a.x + ax.rx * o, y: roof + blade * 0.55, z: a.z + ax.rz * o }], [ax.rx * s, 0, ax.rz * s], [[0, 0], [L / 3.4, 0], [L / 3.4, blade / 3.2], [0, blade * 0.55 / 3.2]]);
    }
  }
}

function oldStation(k: ShapeKit, pts: XZ[], ax: Axis, base: number, H: number, f: FeatureDef): void {
  // brick walls with terracotta bands at each floor and the cornice, a parapet over a flat roof
  walls(k.brick, pts, base, base + H, BRICK_W, BRICK_H);
  for (let y = base + 4.5; y < base + H - 1; y += 4.5) band(k.terra, pts, y, 0.45, 0.12);
  band(k.terra, pts, base + H - 0.6, 0.8, 0.25);
  roofFlat(k.slate, pts, base + H - 0.8);
  // tall arched windows on the long sides: dark recesses with a terracotta head
  for (const s of [1, -1]) {
    const nx = ax.rx * s, nz = ax.rz * s, n = Math.max(2, Math.floor(ax.len / 6));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n - 0.5, cx = ax.c.x + ax.dx * t * ax.len + nx * (ax.wid / 2 + 0.05), cz = ax.c.z + ax.dz * t * ax.len + nz * (ax.wid / 2 + 0.05);
      const w = 1.0, y0 = base + 1.2, y1 = base + Math.min(H - 2, 6.5);
      k.slate.faceN([{ x: cx - ax.dx * w, y: y0, z: cz - ax.dz * w }, { x: cx + ax.dx * w, y: y0, z: cz + ax.dz * w }, { x: cx + ax.dx * w, y: y1, z: cz + ax.dz * w }, { x: cx - ax.dx * w, y: y1, z: cz - ax.dz * w }], [nx, 0, nz]);
      disc(k.terra, { x: cx + nx * 0.02, y: y1, z: cz + nz * 0.02 }, [nx, 0, nz], w + 0.2, 10, true);
    }
  }
  void f;
}

// ---- pieces ----
function num(v: unknown, d: number): number { return typeof v === 'number' && Number.isFinite(v) ? v : d; }
/** Make a ring counter-clockwise seen from above (x east, z south: clockwise in x, z), so its walls face out. */
function ccw(pts: XZ[]): void { let a = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i]!, q = pts[(i + 1) % pts.length]!; a += p.x * q.z - q.x * p.z; } if (a < 0) pts.reverse(); }
/** The walls round a footprint from y0 to y1, facing out, uv per (uw, uh) m. */
function walls(b: Builder, pts: XZ[], y0: number, y1: number, uw: number, uh: number): void {
  let run = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!, q = pts[(i + 1) % pts.length]!, L = Math.hypot(q.x - p.x, q.z - p.z); if (L < 0.05) continue;
    const n: [number, number, number] = [(q.z - p.z) / L, 0, -(q.x - p.x) / L];
    b.faceN([{ x: p.x, y: y0, z: p.z }, { x: q.x, y: y0, z: q.z }, { x: q.x, y: y1, z: q.z }, { x: p.x, y: y1, z: p.z }], n, [[run / uw, y0 / uh], [(run + L) / uw, y0 / uh], [(run + L) / uw, y1 / uh], [run / uw, y1 / uh]]);
    run += L;
  }
}
function roofFlat(b: Builder, pts: XZ[], y: number): void {
  const tris = THREE.ShapeUtils.triangulateShape(pts.map(p => new THREE.Vector2(p.x, p.z)), []), i0 = b.count;
  for (const p of pts) b.v(p.x, y, p.z, 0, 1, 0, p.x / 4, p.z / 4);
  for (const t of tris) { const [a, c, d] = [i0 + t[0]!, i0 + t[1]!, i0 + t[2]!]; const pa = pts[t[0]!]!, pc = pts[t[1]!]!, pd = pts[t[2]!]!; ((pc.x - pa.x) * (pd.z - pa.z) - (pc.z - pa.z) * (pd.x - pa.x)) < 0 ? b.tri(a, c, d) : b.tri(a, d, c); }
}
/** A parapet round the roof: a low wall at the edge, `h` high, `t` thick (its outer face the wall's). */
function parapet(b: Builder, pts: XZ[], y: number, h: number, t: number): void {
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!, q = pts[(i + 1) % pts.length]!, L = Math.hypot(q.x - p.x, q.z - p.z); if (L < 0.5) continue;
    const dx = (q.x - p.x) / L, dz = (q.z - p.z) / L;
    b.box((p.x + q.x) / 2 - dz * t / 2, y + h / 2, (p.z + q.z) / 2 + dx * t / 2, dx, dz, L + t, h, t, 1 / 3);
  }
}
/** A band standing a little proud of the walls at y (`h` high, `o` out). */
function band(b: Builder, pts: XZ[], y: number, h: number, o: number): void {
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!, q = pts[(i + 1) % pts.length]!, L = Math.hypot(q.x - p.x, q.z - p.z); if (L < 0.5) continue;
    const dx = (q.x - p.x) / L, dz = (q.z - p.z) / L;
    b.box((p.x + q.x) / 2 + dz * o / 2, y, (p.z + q.z) / 2 - dx * o / 2, dx, dz, L + o, h, o + 0.02, 1);
  }
}
/** A pitched roof along the axis over the nave: ridge `rise` over the eaves, its gable end at the east, the west end
 *  stopping `stop` short of the footprint's (where the tower stands). */
function gable(slate: Builder, wall: Builder, ax: Axis, y: number, rise: number, stop: number, west: number): void {
  const half = Math.min(ax.wid, 18) / 2, a0 = west < 0 ? -ax.len / 2 + stop * 2 : -ax.len / 2, a1 = west < 0 ? ax.len / 2 : ax.len / 2 - stop * 2;
  const P = (a: number, r: number, h: number) => ({ x: ax.c.x + ax.dx * a + ax.rx * r, y: y + h, z: ax.c.z + ax.dz * a + ax.rz * r });
  for (const s of [1, -1]) {
    const n = new THREE.Vector3(ax.rx * s * rise, half, ax.rz * s * rise).normalize();
    slate.faceN([P(a0, s * (half + 0.3), -0.2), P(a1, s * (half + 0.3), -0.2), P(a1, 0, rise), P(a0, 0, rise)], [n.x, n.y, n.z], [[0, 0], [(a1 - a0) / 3, 0], [(a1 - a0) / 3, 2], [0, 2]]);
  }
  for (const a of [a0, a1]) wall.face(a === a1 ? [P(a, -half, 0), P(a, half, 0), P(a, 0, rise)] : [P(a, half, 0), P(a, -half, 0), P(a, 0, rise)], [[0, 0], [half / 2, 0], [half / 4, rise / 2]]);
}
/** A hipped roof over the axis's rectangle. */
function hip(slate: Builder, ax: Axis, y: number, rise: number): void {
  const hl = ax.len / 2, hw = ax.wid / 2, inset = Math.min(hw, hl * 0.4);
  const P = (a: number, r: number, h: number) => ({ x: ax.c.x + ax.dx * a + ax.rx * r, y: y + h, z: ax.c.z + ax.dz * a + ax.rz * r });
  const A = P(-hl, -hw, 0), B = P(hl, -hw, 0), C = P(hl, hw, 0), D = P(-hl, hw, 0), R0 = P(-hl + inset, 0, rise), R1 = P(hl - inset, 0, rise);
  // (wound to face up and out: the axis's right is a quarter turn clockwise from its way, so A to B to the ridge faced
  // down, and the slate, drawn one side only, was culled from above: every mill a roofless shell, Weir Mill below
  // Stockport Viaduct in the slice's hero view, 20 December)
  slate.face([A, R0, R1, B]); slate.face([C, R1, R0, D]); slate.face([B, R1, C]); slate.face([D, R0, A]);
}
function cylinder(b: Builder, c: XZ, y0: number, y1: number, r0: number, r1: number, n: number, bricky = false): void {
  const i0 = b.count;
  for (let i = 0; i <= n; i++) {
    const a = i / n * Math.PI * 2, cx = Math.cos(a), sz = Math.sin(a), u = bricky ? (i / n) * Math.PI * 2 * r0 / BRICK_W : i / n * 4;
    b.v(c.x + cx * r0, y0, c.z + sz * r0, cx, 0, sz, u, bricky ? y0 / BRICK_H : 0);
    b.v(c.x + cx * r1, y1, c.z + sz * r1, cx, 0, sz, u, bricky ? y1 / BRICK_H : (y1 - y0) / 3);
  }
  for (let i = 0; i < n; i++) { const a = i0 + 2 * i; b.orient(a, a + 2, a + 3, a + 1, Math.cos((i + 0.5) / n * Math.PI * 2), 0, Math.sin((i + 0.5) / n * Math.PI * 2)); }
  // a lid
  const t0 = b.count; b.v(c.x, y1, c.z, 0, 1, 0);
  for (let i = 0; i <= n; i++) { const a = i / n * Math.PI * 2; b.v(c.x + Math.cos(a) * r1, y1, c.z + Math.sin(a) * r1, 0, 1, 0); }
  for (let i = 0; i < n; i++) b.tri(t0, t0 + 2 + i, t0 + 1 + i);
}
function dome(b: Builder, c: XZ, y: number, r: number, h: number, n: number): void {
  const rings = 5, i0 = b.count;
  for (let j = 0; j <= rings; j++) {
    const t = j / rings * Math.PI / 2, rr = Math.cos(t) * r, yy = y + Math.sin(t) * h;
    for (let i = 0; i <= n; i++) { const a = i / n * Math.PI * 2; b.v(c.x + Math.cos(a) * rr, yy, c.z + Math.sin(a) * rr, Math.cos(a) * Math.cos(t), Math.sin(t), Math.sin(a) * Math.cos(t), i / n * 4, j / rings); }
  }
  for (let j = 0; j < rings; j++) for (let i = 0; i < n; i++) { const a = i0 + j * (n + 1) + i, d = a + n + 1; b.tri(a, d, a + 1); b.tri(a + 1, d, d + 1); }
}
/** A flat disc (a clock face, a window's arched head when `half`) at c facing n. */
function disc(b: Builder, c: { x: number; y: number; z: number }, n: [number, number, number], r: number, seg: number, half = false): void {
  const wx = -n[2], wz = n[0], i0 = b.count; b.v(c.x, c.y, c.z, n[0], n[1], n[2], 0.5, 0.5);
  const span = half ? Math.PI : Math.PI * 2;
  for (let i = 0; i <= seg; i++) { const a = i / seg * span, u = Math.cos(a), v = Math.sin(a); b.v(c.x + wx * u * r, c.y + v * r, c.z + wz * u * r, n[0], n[1], n[2], 0.5 + u / 2, 0.5 + v / 2); }
  for (let i = 0; i < seg; i++) {
    const a = i0 + 1 + i, P = b.pos, ax = P[3 * a]! - c.x, ay = P[3 * a + 1]! - c.y, az = P[3 * a + 2]! - c.z, bx = P[3 * (a + 1)]! - c.x, by = P[3 * (a + 1) + 1]! - c.y, bz = P[3 * (a + 1) + 2]! - c.z;
    const gx = ay * bz - az * by, gy = az * bx - ax * bz, gz = ax * by - ay * bx;
    gx * n[0] + gy * n[1] + gz * n[2] >= 0 ? b.tri(i0, a, a + 1) : b.tri(i0, a + 1, a);
  }
}

interface Axis { c: XZ; dx: number; dz: number; rx: number; rz: number; len: number; wid: number }
function axis(pts: XZ[]): Axis {
  const c = { x: pts.reduce((a, p) => a + p.x, 0) / pts.length, z: pts.reduce((a, p) => a + p.z, 0) / pts.length }; let sxx = 0, sxz = 0, szz = 0;
  for (const p of pts) { const x = p.x - c.x, z = p.z - c.z; sxx += x * x; sxz += x * z; szz += z * z; }
  const th = 0.5 * Math.atan2(2 * sxz, sxx - szz), dx = Math.cos(th), dz = Math.sin(th), rx = -dz, rz = dx;
  let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
  for (const p of pts) { const a = (p.x - c.x) * dx + (p.z - c.z) * dz, b = (p.x - c.x) * rx + (p.z - c.z) * rz; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); }
  return { c: { x: c.x + dx * (a0 + a1) / 2 + rx * (b0 + b1) / 2, z: c.z + dz * (a0 + a1) / 2 + rz * (b0 + b1) / 2 }, dx, dz, rx, rz, len: a1 - a0, wid: b1 - b0 };
}
/** The footprint's point on the named front (N, E, S, W), set in from it by 5 m; else its middle. */
function frontPoint(pts: XZ[], ax: Axis, front: string): XZ {
  const dir = ({ N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] } as Record<string, [number, number]>)[front.toUpperCase()];
  if (!dir) return ax.c;
  let best = -Infinity; for (const p of pts) best = Math.max(best, (p.x - ax.c.x) * dir[0] + (p.z - ax.c.z) * dir[1]);
  const d = Math.max(0, best - 5);
  return { x: ax.c.x + dir[0] * d, z: ax.c.z + dir[1] * d };
}
/** The footprint narrowed across (by `dr` m on the +r side) and along (by `da`). */
function shrink(pts: XZ[], ax: Axis, da: number, dr: number): XZ[] {
  return pts.map(p => { const a = (p.x - ax.c.x) * ax.dx + (p.z - ax.c.z) * ax.dz, r = (p.x - ax.c.x) * ax.rx + (p.z - ax.c.z) * ax.rz; const r2 = r > 0 ? Math.max(0, r + dr) : r, a2 = a; void da; return { x: ax.c.x + ax.dx * a2 + ax.rx * r2, z: ax.c.z + ax.dz * a2 + ax.rz * r2 }; });
}
function inPoly(p: XZ, poly: XZ[]): boolean { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i]!, b = poly[j]!; if ((a.z > p.z) !== (b.z > p.z) && p.x < (b.x - a.x) * (p.z - a.z) / (b.z - a.z) + a.x) c = !c; } return c; }

// ---- materials ----
/** Floodlit at night: warm light added on the walls (not the roofs). */
export { flood };
function flood(m: THREE.MeshLambertMaterial, strength: number): THREE.MeshLambertMaterial {
  const warm = { value: mapColor('lm-floodlight', '#ffd9a0') }, s = { value: strength }, prev = m.onBeforeCompile.bind(m), key = m.customProgramCacheKey.bind(m);
  m.onBeforeCompile = (sh, r) => {
    prev(sh, r);
    sh.uniforms.uNight = NIGHT; sh.uniforms.uFlood = warm; sh.uniforms.uFloodS = s;
    sh.fragmentShader = (sh.fragmentShader.includes('uniform float uNight;') ? '' : 'uniform float uNight;\n') + 'uniform vec3 uFlood;\nuniform float uFloodS;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{
  vec3 nW = inverseTransformDirection(normal, viewMatrix);
  float up = 1.0 - abs(nW.y);
  totalEmissiveRadiance += diffuseColor.rgb * uFlood * uFloodS * uNight * up;
}`);
  };
  m.customProgramCacheKey = () => `${key()}|lm-flood-${strength}`;
  return m;
}
/** A face lit from within at night (a clock face). */
function glow(m: THREE.MeshLambertMaterial, c: THREE.Color, strength: number): THREE.MeshLambertMaterial {
  const u = { value: c.clone().multiplyScalar(strength) };
  m.onBeforeCompile = sh => {
    sh.uniforms.uNight = NIGHT; sh.uniforms.uGlow = u;
    sh.fragmentShader = 'uniform float uNight;\nuniform vec3 uGlow;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += uGlow * uNight;');
  };
  m.customProgramCacheKey = () => 'lm-glow';
  return m;
}

const texs = new Map<string, THREE.CanvasTexture>();
/** A canvas texture made once; `painted` when it's drawn in its own colours (the material doesn't tint it again). */
function canvasTex(key: string, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, painted = false): THREE.CanvasTexture {
  const hit = texs.get(key); if (hit) return hit;
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d')!; draw(g);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.userData.painted = painted; texs.set(key, t); return t;
}
/** Ashlar with a window in each bay: a tall sash (pale stone) or a pointed lancet (the church's sandstone); white, the
 *  material's colour tints it. One bay per repeat. */
function ashlarTex(key: string, _fallback: string, sash: boolean): THREE.CanvasTexture {
  return canvasTex('ashlar:' + key, 128, 128, g => {
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, 128, 128);
    g.strokeStyle = 'rgba(0,0,0,0.12)'; g.lineWidth = 1;
    for (let y = 0; y < 128; y += 16) { g.beginPath(); g.moveTo(0, y + 0.5); g.lineTo(128, y + 0.5); g.stroke(); for (let x = (y / 16) % 2 ? 0 : 21; x < 128; x += 42) { g.beginPath(); g.moveTo(x + 0.5, y); g.lineTo(x + 0.5, y + 16); g.stroke(); } }
    for (let i = 0; i < 30; i++) { g.fillStyle = `rgba(60,50,40,${Math.random() * 0.05})`; g.fillRect(Math.random() * 128, Math.random() * 128, 4 + Math.random() * 12, 3 + Math.random() * 8); }   // cosmetic
    g.fillStyle = 'rgba(40,45,55,0.85)';
    if (sash) { g.fillRect(44, 30, 40, 70); g.fillStyle = 'rgba(255,255,255,0.5)'; g.fillRect(44, 64, 40, 3); g.fillRect(62, 30, 3, 70); g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(40, 100, 48, 5); }
    else { g.beginPath(); g.moveTo(52, 104); g.lineTo(52, 50); g.quadraticCurveTo(64, 24, 76, 50); g.lineTo(76, 104); g.closePath(); g.fill(); }
  });
}
/** A mill's wall: brick with a tall window every 2.6 m in each 3.6 m storey, stone sills, lintels. */
function millTex(): THREE.CanvasTexture {
  return canvasTex('mill', 128, 176, g => {
    const base = mapColor('lm-mill', '#8a4a35');
    g.fillStyle = '#d8cbb8'; g.fillRect(0, 0, 128, 176);
    for (let r = 0; r < 22; r++) for (let i = -1; i < 9; i++) { const k = 0.82 + Math.random() * 0.3; g.fillStyle = `rgb(${base.r * 255 * k | 0},${base.g * 255 * k | 0},${base.b * 255 * k | 0})`; g.fillRect(i * 16 + (r % 2 ? 8 : 0) + 1, r * 8 + 1, 14, 6); }   // cosmetic
    g.fillStyle = 'rgba(28,32,38,0.9)'; g.fillRect(34, 40, 60, 104);
    g.fillStyle = 'rgba(230,226,215,0.85)'; for (let x = 34; x <= 94; x += 20) g.fillRect(x - 1, 40, 3, 104); for (let y = 40; y <= 144; y += 26) g.fillRect(34, y - 1, 60, 3);
    g.fillStyle = '#c9c1b2'; g.fillRect(30, 144, 68, 8); g.fillRect(30, 32, 68, 8);
  }, true);
}
/** A curtain wall: glass panes in a grid of mullions, 3.4 m by 3.2 m per repeat. */
function curtainTex(): THREE.CanvasTexture {
  return canvasTex('curtain', 64, 64, g => {
    const grad = g.createLinearGradient(0, 0, 0, 64); grad.addColorStop(0, '#ffffff'); grad.addColorStop(1, '#c8d0d8'); g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
    g.fillStyle = 'rgba(60,70,80,0.9)'; g.fillRect(0, 0, 64, 3); g.fillRect(0, 0, 2, 64); g.fillRect(32, 0, 1, 64);
  });
}
