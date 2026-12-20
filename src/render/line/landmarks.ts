// The structures of the line and the landmarks seen from it, from the leg's features (its corridor in src/data/network/corridors/, each
// from OpenStreetMap with a note): Stockport Viaduct, its 27 brick arches on tall piers over the Mersey valley with a
// string course and parapets, and the other viaducts (the brick arches into Piccadilly) wherever the rail stands well
// above the ground; the girder underbridges; every road bridge over the line (brick arches where OSM says arch, else a
// beam deck on brick abutments), at its real skew; and the Stockport Pyramid from its OSM footprint (the world skips
// it); the other named landmarks by shape (src/render/line/landmark-shapes.ts); a viaduct whose detail says lit floodlit at
// night. Merged per material.
import * as THREE from 'three';
import type { FeatureDef, RailLegDef } from '../../sim/types.ts';
import { BRICK_H, BRICK_W, Builder, ballastTex, brickTex, concreteTex, copingTex, masonryTex, matte, shiny, type LineCtx } from './linekit.ts';
import type { BridgeMat } from '../../sim/packs.ts';
import { mapColor } from '../palette.ts';
import { farLimit } from '../view/cull.ts';
import { NIGHT } from '../scene.ts';
import { addShapes, drawShape, flood, shapeKit, shapeParts, type ShapeKit } from './landmark-shapes.ts';
import { SHARED_BLOCK, sharedKitsOf } from './shared-kits.ts';

type XZ = { x: number; z: number };
type V2 = [number, number];

interface Kit { masonry: Builder; lit: Builder; brick: Builder; dark: Builder; inner: Builder; innerStone: Builder; concrete: Builder; innerConcrete: Builder; stone: Builder; girder: Builder; deck: Builder; road: Builder; glass: Builder; tower: Builder }

/** How far off the line's structures are drawn, by part (src/render/view/cull.ts): the brick of a viaduct or a bridge (its
 *  bulk, what reads from far), its stone copings and string courses, and its deck, road and girders. Each structure is
 *  built in 1 km cells, so a viaduct kilometres off (Stockport Viaduct and the arches into Piccadilly from
 *  Levenshulme) costs nothing; the named landmarks seen from afar (the Pyramid, the shapes' kits) are always drawn. */
const BRICK_FAR = 3000, STONE_FAR = 1500, DECK_FAR = 2000, CHURCH_FAR = 1200;
const newKit = (): Kit => ({ masonry: new Builder(), lit: new Builder(), brick: new Builder(), dark: new Builder(), inner: new Builder(), innerStone: new Builder(), concrete: new Builder(), innerConcrete: new Builder(), stone: new Builder(), girder: new Builder(), deck: new Builder(), road: new Builder(), glass: new Builder(), tower: new Builder() });
type KitAt = (x: number, z: number) => Kit;
/** The named landmarks already drawn on a journey (by its legs), by OSM way or id. */
const LANDMARKS_DRAWN = new WeakMap<object, Map<string, string>>();
const ownersOf = (legs: object) => { let o = LANDMARKS_DRAWN.get(legs); if (!o) { o = new Map(); LANDMARKS_DRAWN.set(legs, o); } return o; };
/** A leg's claim to the named landmarks it names, made at its turn in the journey's order before any of it is built
 *  (src/render/line/line.ts, a leg drawn in sections): the same as its building would make, but not hostage to when its
 *  sections are built. */
/** Each named landmark's leg on a journey (for the checks). */
export const landmarkOwners = (legs: object): Record<string, string> => Object.fromEntries(ownersOf(legs));
export function claimLandmarks(legs: object, leg: RailLegDef, shared?: (s: number) => boolean): void {
  const owner = ownersOf(legs);
  for (const f of leg.features) {
    if (!f.detail?.shape || (shared && [f.from, (f.from + f.to) / 2, f.to].every(s => shared(s)))) continue;
    // (as buildLandmarks takes them: a structure the line stands on or passes under, or a cutting, is never claimed)
    if (((f.kind === 'viaduct' || f.kind === 'bridge') && leg.mode !== 'suspended') || f.kind === 'overbridge' || f.kind === 'cutting') continue;
    if (f.kind !== 'landmark' && f.detail.shape !== 'pyramid') continue;
    const key = f.osm ?? f.id; if (!owner.has(key)) owner.set(key, leg.id);
  }
}

export function buildLandmarks(ctx: LineCtx): THREE.Group {
  const g = new THREE.Group(); g.name = 'landmarks';
  // a kit for each block the structures stand in, and one for the landmarks drawn whole
  // (merged with every other line's in the scene, per block: src/render/line/shared-kits.ts)
  const block = (x: number, z: number) => `${Math.floor(x / SHARED_BLOCK)},${Math.floor(z / SHARED_BLOCK)}`;
  const kits = new Map<string, { k: Kit; x: number; z: number }>(), whole = newKit();
  const kitAt: KitAt = (x, z) => { const key = block(x, z); let b = kits.get(key); if (!b) { b = { k: newKit(), x, z }; kits.set(key, b); } return b.k; };
  // the shapes seen from afar (a clock tower, a glass tower, a mill's chimney, an old station) drawn whole; the churches,
  // many and small, in the scene's shared blocks, each hidden beyond CHURCH_FAR
  const sk = shapeKit(), drawn: string[] = [], churches = new Map<string, { k: ShapeKit; x: number; z: number }>();
  const churchAt = (f: FeatureDef) => { const a = f.at ? ctx.xz(f.at.lat, f.at.lon) : f.path?.[0] ? ctx.xz(...f.path[0]) : { x: 0, z: 0 }, key = block(a.x, a.z); let b = churches.get(key); if (!b) { b = { k: shapeKit(), x: a.x, z: a.z }; churches.set(key, b); } return b.k; };
  // each named landmark owned by the first leg that names it (kept, so a long leg's section rebuilt draws it again)
  const owner = ownersOf(ctx.route.legs);
  const once = (f: FeatureDef): boolean => { if (!f.detail?.shape) return false; const key = f.osm ?? f.id, o = owner.get(key); if (o === undefined) { owner.set(key, ctx.leg.id); return false; } return o !== ctx.leg.id; };
  // the named landmarks drawn, by feature id (for the checks: window.__view.landmarks())
  g.userData.drawn = drawn;
  for (const f of ctx.leg.features) {
    // drawn once: a structure on railway a leg before this one drew is that leg's (a long line's sections over
    // Stockport Viaduct, built after the line into Piccadilly)
    if (ctx.shared && [f.from, (f.from + f.to) / 2, f.to].every(s => ctx.shared!(s))) continue;
    // (a suspension railway's "bridge" is its beam, src/render/line/line.ts: no deck or arches under it)
    if ((f.kind === 'viaduct' || f.kind === 'bridge') && ctx.leg.mode !== 'suspended') { underLine(ctx, f, kitAt); if (f.name && f.kind === 'viaduct') drawn.push(f.id); }
    else if (f.kind === 'overbridge') overLine(ctx, f, kitAt);
    else if (f.kind === 'cutting') cutting(ctx, f, kitAt);
    // a named landmark once a journey, whichever of its legs names it (the skyline from every line into Piccadilly)
    else if ((f.kind === 'landmark' || f.detail?.shape === 'pyramid') && once(f)) { drawn.push(f.id); }
    else if (f.detail?.shape === 'pyramid') { pyramid(ctx, f, whole.glass, g); drawn.push(f.id); }
    else if (f.detail?.shape === 'lattice') { lattice(ctx, f, g); drawn.push(f.id); }
    // the other named landmarks by their shape's kit (src/render/line/landmark-shapes.ts: the clock tower, the church, the
    // mill, the glass tower, the old station), the world's own block for each left out
    else if (f.kind === 'landmark' && drawShape(ctx, f, f.detail?.shape === 'church' ? churchAt(f) : sk)) drawn.push(f.id);
  }
  const add = (b: Builder, m: THREE.Material, name: string, to: THREE.Object3D, far = 0) => { const mesh = b.mesh(m, name); if (mesh) to.add(far ? farLimit(mesh, far) : mesh); };
  const mats = structureMaterials();
  const put = (k: Kit, to: THREE.Object3D, chunked: boolean) => {
    add(k.brick, mats.brick, 'brick', to, chunked ? BRICK_FAR : 0);
    add(k.masonry, mats.masonry, 'masonry', to, chunked ? BRICK_FAR : 0);
    // a viaduct floodlit at night (its detail says lit): the same brick, warm light on its faces after dark
    add(k.lit, mats.lit, 'brick-lit', to, chunked ? BRICK_FAR : 0);
    add(k.dark, mats.dark, 'brick-dark', to, chunked ? BRICK_FAR : 0);
    // the arches' insides, in the deep shade of the barrel
    add(k.inner, mats.inner, 'brick-inner', to, chunked ? BRICK_FAR : 0);
    add(k.innerStone, mats.innerStone, 'masonry-inner', to, chunked ? BRICK_FAR : 0);
    add(k.concrete, mats.concrete, 'concrete', to, chunked ? BRICK_FAR : 0);
    add(k.innerConcrete, mats.innerConcrete, 'concrete-inner', to, chunked ? BRICK_FAR : 0);
    add(k.stone, mats.stone, 'stone', to, chunked ? STONE_FAR : 0);
    add(k.girder, mats.girder, 'girders', to, chunked ? DECK_FAR : 0);
    add(k.deck, mats.deck, 'deck', to, chunked ? DECK_FAR : 0);
    add(k.road, mats.road, 'road', to, chunked ? DECK_FAR : 0);
  };
  put(whole, g, false);
  addShapes(sk, g);
  // the structures' and churches' pieces into the scene's shared blocks, this group their owner
  const store = sharedKitsOf(ctx.route.legs), give = (x: number, z: number, b: Builder, m: THREE.Material, name: string, far: number, shadow = false) => { const geo = b.geometry(); if (geo) store.add(g, x, z, geo, m, name, far, shadow); };
  for (const { k, x, z } of kits.values()) {
    give(x, z, k.brick, mats.brick, 'brick', BRICK_FAR); give(x, z, k.masonry, mats.masonry, 'masonry', BRICK_FAR); give(x, z, k.lit, mats.lit, 'brick-lit', BRICK_FAR); give(x, z, k.dark, mats.dark, 'brick-dark', BRICK_FAR);
    give(x, z, k.inner, mats.inner, 'brick-inner', BRICK_FAR); give(x, z, k.innerStone, mats.innerStone, 'masonry-inner', BRICK_FAR);
    give(x, z, k.concrete, mats.concrete, 'concrete', BRICK_FAR); give(x, z, k.innerConcrete, mats.innerConcrete, 'concrete-inner', BRICK_FAR);
    give(x, z, k.stone, mats.stone, 'stone', STONE_FAR); give(x, z, k.girder, mats.girder, 'girders', DECK_FAR); give(x, z, k.deck, mats.deck, 'deck', DECK_FAR); give(x, z, k.road, mats.road, 'road', DECK_FAR);
  }
  for (const { k, x, z } of churches.values()) for (const [b, m, name] of shapeParts(k)) give(x, z, b, m, name, CHURCH_FAR, true);
  return g;
}
let structMats: Record<'brick' | 'masonry' | 'lit' | 'dark' | 'inner' | 'innerStone' | 'concrete' | 'innerConcrete' | 'stone' | 'girder' | 'deck' | 'road', THREE.Material> | null = null;
/** The structures' materials, made once for the page (shared by every chunk). */
function structureMaterials(): NonNullable<typeof structMats> {
  return structMats ??= {
    brick: bounced(matte('brick', '#7a3f2e', brickTex('brick', '#7a3f2e'))),
    masonry: bounced(matte('masonry', '#9a9384', masonryTex())),
    lit: flood(bounced(matte('brick', '#7a3f2e', brickTex('brick', '#7a3f2e')), 'brick-bounce-lit'), 0.5),
    dark: bounced(matte('brick-dark', '#5e3a2e', brickTex('brick-dark', '#5e3a2e'))),
    inner: bounced(matte('brick', '#7a3f2e', brickTex('brick', '#7a3f2e')), 'brick-inner', true),
    innerStone: bounced(matte('masonry', '#9a9384', masonryTex()), 'masonry-inner', true),
    concrete: bounced(matte('bridge-concrete', '#a6a49c', concreteTex()), 'concrete-bounce'),
    innerConcrete: bounced(matte('bridge-concrete', '#a6a49c', concreteTex()), 'concrete-inner', true),
    stone: matte('stone-coping', '#a9a090', copingTex()),
    girder: matte('girder', '#3e4a52'),
    deck: matte('ballast-shoulder', '#857d72', ballastTex()),
    road: matte('cover-street', '#555552'),
  };
}

/** The brick of the arches with the light that bounces up into them: an arch's soffit and the piers' inner faces see
 *  little of the sky and none of the sun, but the valley floor and the far pier throw light back, so they read as warm
 *  shaded brick, not black. A copy of the shared material, its brick texture kept; the bounce fades at night. */
function bounced(m: THREE.MeshLambertMaterial, key = 'brick-bounce', inside = false): THREE.MeshLambertMaterial {
  const b = m.clone(), uBounce = { value: mapColor('viaduct-bounce', '#c9a98a') };
  b.onBeforeCompile = s => {
    s.uniforms.uBounce = uBounce; s.uniforms.uNight = NIGHT;
    s.vertexShader = 'varying vec3 vBrW;\n' + s.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvBrW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = `uniform vec3 uBounce;\nuniform float uNight;\nvarying vec3 vBrW;
float brH(float n) { return fract(sin(n * 91.345) * 47453.21); }
float brN(float x) { float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(brH(i), brH(i + 1.0), f); }
` + s.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
{
  // the brick's age, in the world's own place so it never repeats with the texture: soot and rain streaks run down
  // from the top in narrow bands, and broad patches a little lighter or darker, a pier from the next
  float along = vBrW.x * 0.7 + vBrW.z * 0.7;
  float streak = brN(along * 2.3) * brN(along * 0.37 + 11.0);
  float runs = smoothstep(0.35, 0.8, streak) * (0.55 + 0.45 * brN(vBrW.y * 0.08 + along * 0.05));
  float blotch = brN(along * 0.11 + vBrW.y * 0.05 + 3.0);
  diffuseColor.rgb *= (1.0 - 0.28 * runs) * (0.88 + 0.2 * blotch);
}`).replace('#include <aomap_fragment>', `#include <aomap_fragment>
{
  // the soffits and recesses in deep shade: facing down most, a little on the upright faces (a pier's side in the arch's
  // shade); the valley floor throws a little light back, so they read as dark warm brick, not black
  vec3 nW = inverseTransformDirection(normal, viewMatrix);
  float down = max(0.0, -nW.y), under = down * 0.85 + (1.0 - abs(nW.y)) * 0.18;
  reflectedLight.indirectDiffuse *= 1.0 - 0.45 * down;
  reflectedLight.indirectDiffuse += uBounce * BRDF_Lambert(diffuseColor.rgb) * under * 0.7 * (1.0 - 0.85 * uNight);
  ${inside ? `// inside an arch's barrel: the wall either side and the deck above take most of the sky and the sun
  reflectedLight.directDiffuse *= 0.12; reflectedLight.indirectDiffuse *= 0.3;` : ''}
}`);
  };
  b.customProgramCacheKey = () => key + '2';
  return b;
}

/** A bridge's material: the map's (`material`, `bridge:material`, as the line's builder keeps it) where it says, else
 *  the region's style pack's for that kind of bridge, else brick. */
function bridgeMat(f: FeatureDef, pack?: BridgeMat): BridgeMat {
  const m = String(f.detail?.material ?? '').toLowerCase();
  if (/concrete/.test(m)) return 'concrete';
  if (/steel|iron|metal/.test(m)) return 'steel';
  if (/stone|masonry|granite|sandstone|limestone|slate/.test(m)) return 'stone';
  if (/brick/.test(m)) return 'brick';
  return pack ?? 'brick';
}
/** The kit's walls and arches' insides for a material (steel's abutments brick-built, as before). */
const wallsOf = (k: Kit, m: BridgeMat): [Builder, Builder] => m === 'stone' ? [k.masonry, k.innerStone] : m === 'concrete' ? [k.concrete, k.innerConcrete] : [k.brick, k.inner];

// ---- a wall pierced by arches: a contour in (u, v) with holes, thickness along w ----
/** Faces of a slab: the contour (u, v) and its holes, placed at O + u U + v up + w W for w in [w0, w1]: both faces,
 *  the holes' insides (the arches' soffits and piers' faces), and the contour's own edges when `ends`. */
function pierced(b: Builder, O: { x: number; y: number; z: number }, U: XZ, W: XZ, contour: V2[], holes: V2[][], w0: number, w1: number, ends = false, inner = b): void {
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
  for (const h of holes) ring(inner, h, P, w0, w1, true);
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
function underLine(ctx: LineCtx, f: FeatureDef, kitAt: KitAt): void {
  const { mainPath, ground } = ctx, len = f.to - f.from; if (len < 4) return;
  const via = f.kind === 'viaduct';
  // a steel viaduct: OSM's material where it gives one, else a metro's elevated line by rule (Paris's, Berlin's, New York's)
  const mat = String(f.detail?.material ?? ''), steel = via && (/steel|iron|metal/.test(mat) || (!mat && ctx.leg.mode === 'metro'));
  const n0 = typeof f.detail?.arches === 'number' ? f.detail.arches : via ? Math.max(1, Math.round(len / (steel ? 20 : 10.5))) : 1;
  const bounds = via ? bays(ctx, f, n0) : [f.from, f.to], n = bounds.length - 1, pierW = Math.max(1.6, (len / n0) * (f.id === 'stockport-viaduct' ? 0.2 : 0.16));
  const named = f.id === 'stockport-viaduct';
  // its walls in the region's material for a railway's bridges (the style pack's build.bridges.rail): dressed stone in
  // the Alps and France, brick in Britain; steel girders where the pack says steel stay brick-abutted girders below
  const style = bridgeMat(f, ctx.styleAt?.(mainPath.at((f.from + f.to) / 2).x, mainPath.at((f.from + f.to) / 2).z).bridges?.rail);
  // its width: OSM's outline of the bridge where it has one, else the formation and 2.2 m each side
  const outline = f.path && f.path.length > 2 ? f.path.map(([lat, lon]) => ctx.xz(lat, lon)) : null;
  for (let i = 0; i < n; i++) {
    const s0 = bounds[i]!, s1 = bounds[i + 1]!, span = s1 - s0, sm = (s0 + s1) / 2, p = mainPath.at(sm), U = { x: p.dx, z: p.dz }, W = { x: -p.dz, z: p.dx };
    const k = kitAt(p.x, p.z), [wall, wallIn] = wallsOf(k, style), kw: Kit = { ...k, brick: wall };
    let [l, r] = ctx.formation(sm); l -= 2.4; r += 2.4;
    if (outline) { const e = extentAcross(outline, p, W); if (e) { l = Math.min(l, e[0]); r = Math.max(r, e[1]); } }
    const rail = ctx.railY(p.x, p.z), deck = rail - 0.65;
    // the ground under the bay, across and along it
    let gmin = Infinity, gmax = -Infinity;
    for (const fu of via ? [-0.5, 0, 0.5] : [-0.15, 0, 0.15]) for (const fw of [l, (l + r) / 2, r]) { const x = p.x + U.x * fu * span + W.x * fw, z = p.z + U.z * fu * span + W.z * fw, h = ground.heightAt(x, z); gmin = Math.min(gmin, h); gmax = Math.max(gmax, h); }
    // the ground under the bay's middle (its ends may be on the abutments or the gorge's lip)
    let gmid = -Infinity; for (const fw of [l, (l + r) / 2, r]) gmid = Math.max(gmid, ground.heightAt(p.x + W.x * fw, p.z + W.z * fw));
    // a bridge whose height the data gives stands that high whatever the ground model says (the terrain carves its
    // valley to it, src/render/terrain.ts, once the fine ground is in; this is built before)
    const hgt = typeof f.detail?.height === 'number' ? f.detail.height : NaN;
    if (hgt > 4) { const floor = rail - hgt, u = Math.abs(sm - (f.from + f.to) / 2) / (len / 2), bowl = floor + hgt * u ** 3; gmin = Math.min(gmin, bowl); gmid = Math.min(gmid, bowl); }
    const clear = via ? deck - gmid : deck - gmin; if (clear < (via ? 2.2 : 1.5)) continue;   // on an embankment here: the terrain carries it
    const O = { x: p.x, y: 0, z: p.z }, foot = gmin - 3, u0 = -span / 2, u1 = span / 2;
    const contour: V2[] = [[u0, foot], [u1, foot], [u1, deck], [u0, deck]];
    const holes: V2[][] = [];
    if (steel) {
      // plate girders along both sides on a pair of columns at each bay's end, a cross-girder over them, a light railing
      for (const w of [l + 0.4, r - 0.4]) k.girder.box(p.x + W.x * w, deck - 0.55, p.z + W.z * w, U.x, U.z, span + 0.05, 1.3, 0.35);
      k.girder.box(p.x + W.x * (l + r) / 2, deck - 0.3, p.z + W.z * (l + r) / 2, U.x, U.z, span, 0.5, r - l - 0.8);
      const x = p.x + U.x * u0, z = p.z + U.z * u0;
      k.girder.box(x + W.x * (l + r) / 2, deck - 1.45, z + W.z * (l + r) / 2, U.x, U.z, 0.7, 0.6, r - l + 0.4);
      for (const w of [l + 0.5, r - 0.5]) { const cx = x + W.x * w, cz = z + W.z * w, g0 = ground.heightAt(cx, cz) - 0.5; if (deck - 1.75 > g0) k.girder.box(cx, (g0 + deck - 1.75) / 2, cz, U.x, U.z, 0.6, deck - 1.75 - g0, 0.6); }
      for (const w of [l + 0.1, r - 0.1]) { k.girder.box(p.x + W.x * w, rail + 1.0, p.z + W.z * w, U.x, U.z, span, 0.06, 0.06); for (let u = u0; u < u1; u += 2) k.girder.box(p.x + U.x * u + W.x * w, rail + 0.55, p.z + U.z * u + W.z * w, U.x, U.z, 0.05, 0.9, 0.05); }
      k.deck.box(p.x + W.x * (l + r) / 2, deck + 0.04, p.z + W.z * (l + r) / 2, U.x, U.z, span + 0.02, 0.08, r - l - 0.4);
      continue;
    }
    if (via) {
      // piers about a sixth of the span (Stockport's are stout), the arch semicircular where there's height for it
      const pier = pierW, r0 = (span - pier) / 2, crownGap = named ? 2.6 : 1.4;
      const crown = deck - crownGap, room = crown - (gmax + 0.3);
      if (room > 1.5) { const rise = Math.min(r0, room * 0.8), spring = crown - rise; holes.push(arch(u0 + pier / 2, u1 - pier / 2, foot + 0.5, spring, rise)); }
      pierced(f.detail?.lit ? k.lit : wall, O, U, W, contour, holes, l, r, false, wallIn);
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
    parapets(kw, p, U, W, span, deck, rail, l, r, via ? (i === n - 1 ? [-span / 2, span / 2] : [-span / 2]) : []);
  }
}
/** A bay's parapets, 0.95 m over the rail (the window looks over them into the valley): brick inside and out in
 *  stretcher bond, a rounded stone coping that catches the light, and over each pier (at `piers`, along U from the bay's
 *  middle) a pilaster standing proud of the outer face and a little above the coping, as Stockport Viaduct's do. */
function parapets(k: Kit, p: XZ, U: XZ, W: XZ, span: number, deck: number, rail: number, l: number, r: number, piers: number[]): void {
  const top = rail + 0.95, t = 0.44;
  const at = (u: number, w: number, y: number) => ({ x: p.x + U.x * u + W.x * w, y, z: p.z + U.z * u + W.z * w });
  for (const [w, o] of [[l + t / 2, -1], [r - t / 2, 1]] as const) {
    const a = -span / 2, b = span / 2, uA = (p.x * U.x + p.z * U.z + a) / BRICK_W, uB = uA + span / BRICK_W, v0 = deck / BRICK_H, v1 = top / BRICK_H;
    for (const side of [-1, 1]) {
      const ww = w + side * t / 2;
      k.brick.faceN([at(a, ww, deck), at(b, ww, deck), at(b, ww, top), at(a, ww, top)], [W.x * side, 0, W.z * side], [[uA, v0], [uB, v0], [uB, v1], [uA, v1]]);
    }
    // the coping: a rounded stone, 0.5 m across, 0.16 m high
    const prof: [number, number][] = [[-0.25, -0.02], [-0.25, 0.05], [-0.2, 0.11], [-0.1, 0.15], [0, 0.16], [0.1, 0.15], [0.2, 0.11], [0.25, 0.05], [0.25, -0.02]];
    k.stone.sweep(at(a, w, top), U, span, prof, 1.8, 1);
    for (const u of piers) {
      const pw = o < 0 ? l - 0.15 : r + 0.15, mid = (deck - 2.4 + top + 0.3) / 2;
      const c = at(u, pw, mid);
      k.brick.box(c.x, c.y, c.z, U.x, U.z, 2.1, top + 0.3 - (deck - 2.4), 0.3, 1 / BRICK_W);
      const c2 = at(u, (pw + w) / 2, top + 0.36);
      k.stone.box(c2.x, c2.y, c2.z, U.x, U.z, 2.3, 0.12, Math.abs(pw - w) + 0.6, 1 / 1.8);
      // inside, the pier's section of parapet stands a little taller too
      const c3 = at(u, w, (top + top + 0.3) / 2);
      k.brick.box(c3.x, c3.y + 0.0, c3.z, U.x, U.z, 2.1, 0.3, t + 0.02, 1 / BRICK_W);
    }
  }
}
/** m either side of a road's centre line kept clear of piers, by its class (carriageway and pavements). */
const ROAD_CLEAR: Record<string, number> = { motorway: 17, trunk: 10, primary: 8, secondary: 7, tertiary: 6 };
/** A viaduct's bay ends along the line: n equal bays, except that no pier stands in a road the line's data says passes
 *  under it (a `road` feature with detail.under): a pier in one moves to the road's nearer kerb, or, where that leaves a
 *  bay too short, goes, so one wider arch spans the road. By rule, every viaduct. */
function bays(ctx: LineCtx, f: FeatureDef, n: number): number[] {
  const span = (f.to - f.from) / n, pier = Math.max(1.6, span * 0.2);
  let b = Array.from({ length: n + 1 }, (_, i) => f.from + i * span);
  for (const r of ctx.leg.features) {
    if (r.kind !== 'road' || !r.detail?.under || r.from <= f.from || r.from >= f.to) continue;
    const half = (ROAD_CLEAR[String(r.detail.highway ?? '')] ?? 5) + pier / 2, lo = r.from - half, hi = r.from + half;
    const inner = b.slice(1, -1), keep = inner.filter(x => x <= lo || x >= hi);
    if (keep.length === inner.length) continue;
    const edges = [lo, hi].filter(e => e > f.from + span * 0.4 && e < f.to - span * 0.4 && keep.every(x => Math.abs(x - e) > span * 0.4));
    b = [f.from, ...[...keep, ...edges].sort((x, y) => x - y), f.to];
  }
  return b;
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
/** Where an overbridge stands across the line: its middle C, the road's direction R (skewed, to the right of travel)
 *  and the track's T, its width across (along R) and the clear span over the tracks, the rail, its top and soffit,
 *  its deck's width along T, and whether it's an arch. The decals (src/render/art/decals.ts) paint its faces from this. */
export function bridgeFrame(ctx: LineCtx, f: FeatureDef): { C: XZ; R: XZ; T: XZ; across: number; inner: number; rail: number; top: number; soffit: number; deckW: number; isArch: boolean; l: number; r: number; sin: number } {
  const { mainPath, ground } = ctx;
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
  // the road's level: the ground just beyond the abutments (up to 12 m over the rail, for a deep cutting)
  const ends = [-1, 1].map(e => ground.heightAt(C.x + R.x * (across / 2 + 8) * e, C.z + R.z * (across / 2 + 8) * e));
  const top = Math.max(rail + 6.2, Math.min(rail + 12, Math.max(...ends))), soffit = top - 1.1;
  const deckW = Math.max(6, typeof f.detail?.deck === 'number' ? f.detail.deck : 8);
  // an arch where the map says so, or says brick or stone; with nothing said, a minor road's bridge is the region's
  // arch (Britain's overbridges mostly are) and a main road's a beam
  const st = f.detail?.structure, m = String(f.detail?.material ?? ''), minor = !/motorway|trunk|primary/.test(String(f.detail?.highway ?? ''));
  const isArch = st === 'arch' || st === 'humpback' || (st === undefined && (/brick|stone|masonry/.test(m) || (!m && minor && deckW <= 12)));
  return { C, R, T, across, inner: (r - l + 3.4) / sin, rail, top, soffit, deckW, isArch, l, r, sin };
}
function overLine(ctx: LineCtx, f: FeatureDef, kitAt: KitAt): void {
  const { C, R, T, across, rail, top, soffit, deckW, isArch, l, r, sin } = bridgeFrame(ctx, f), k = kitAt(C.x, C.z);
  // its material: the map's, else the region's for a road's bridge (a main road's its own), an arch in the region's
  // masonry and a beam bridge with nothing said concrete (a modern span's), not brick
  const major = /motorway|trunk|primary/.test(String(f.detail?.highway ?? '')), pack = ctx.styleAt?.(C.x, C.z).bridges;
  const said = bridgeMat(f, undefined) !== 'brick' || /brick/.test(String(f.detail?.material ?? ''));
  const mat: BridgeMat = said ? bridgeMat(f) : isArch ? pack?.road ?? 'brick' : major ? pack?.main ?? 'concrete' : 'concrete';
  const [wall, wallIn] = mat === 'brick' ? [isArch ? k.dark : k.brick, k.inner] as [Builder, Builder] : wallsOf(k, mat === 'steel' ? 'concrete' : mat);
  // a face across the line (along R) with its openings, extruded along the track by the deck's width
  const O = { x: C.x, y: 0, z: C.z }, base = rail - 1.2, half = across / 2;
  const contour: V2[] = [[-half, base], [half, base], [half, top], [-half, top]];
  const holes: V2[][] = [];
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
  pierced(wall, O, R, T, contour, holes, -dw, dw, true, wallIn);
  if (!isArch) {
    // a beam deck: its fascia girders painted dark on both faces
    for (const w of [-dw, dw]) k.girder.box(C.x + T.x * w, soffit + 0.45, C.z + T.z * w, R.x, R.z, inner + 0.4, 0.9, 0.2);
  }
  // the road on top and its parapets
  k.road.box(C.x, top + 0.05, C.z, R.x, R.z, across + 2, 0.1, deckW * 0.8);
  for (const w of [-dw + 0.2, dw - 0.2]) {
    (wall === k.dark ? k.brick : wall).box(C.x + T.x * w, top + 0.6, C.z + T.z * w, R.x, R.z, across + 2, 1.2, 0.4, 1 / BRICK_W);
    k.stone.box(C.x + T.x * w, top + 1.27, C.z + T.z * w, R.x, R.z, across + 2, 0.14, 0.5);
  }
  // a single road's deck only: a wide one carries several ways at angles of their own, not one road to ramp
  if (deckW <= 12) approaches(ctx, { ...k, brick: wall === k.dark ? k.brick : wall }, C, R, T, half + 1, top, deckW);
}
/** An overbridge's road each side of its deck, ramped down to the ground where the terrain model has no ramp (it has no
 *  bridges, so it often runs the line's cutting on under the road): the road eased from the deck's level to the ground
 *  over up to RAMP m, on a fill held by brick wing walls with a coping, the parapets carried on as far as the fill is
 *  more than a metre high; it stops where it meets the ground. */
const RAMP = 24;
function approaches(ctx: LineCtx, k: Kit, C: XZ, R: XZ, T: XZ, from: number, top: number, deckW: number): void {
  // the road's own width (a wide deck carries several ways and paths; the ramp is the main road's), its walls just outside
  const rw = Math.min(deckW * 0.4, 4.5), hw = rw + 0.5, step = 4;
  for (const dir of [-1, 1]) {
    const at = (u: number, w: number) => ({ x: C.x + R.x * u * dir + T.x * w, z: C.z + R.z * u * dir + T.z * w });
    // nothing to ramp where the ground at the deck's end is at or over the road already
    { const p0 = at(from + 1, 0); if (ctx.ground.heightAt(p0.x, p0.z) > top - 0.3) continue; }
    let prev: { u: number; y: number; gl: number; gr: number } | null = null;
    for (let d = 0; d <= RAMP; d += step) {
      const u = from + d, t = d / RAMP, e = t * t * (3 - 2 * t);
      const pl = at(u, -hw), pr = at(u, hw), gl = ctx.ground.heightAt(pl.x, pl.z), gr = ctx.ground.heightAt(pr.x, pr.z), g = Math.max(gl, gr);
      const y = Math.max(g + 0.04, top + 0.1 + (g + 0.04 - top - 0.1) * e);
      if (prev) {
        const a0 = at(prev.u, -rw), a1 = at(prev.u, rw), b0 = at(u, -rw), b1 = at(u, rw);
        k.road.faceN([{ x: a0.x, y: prev.y, z: a0.z }, { x: a1.x, y: prev.y, z: a1.z }, { x: b1.x, y, z: b1.z }, { x: b0.x, y, z: b0.z }], [0, 1, 0]);
        // the fill's sides: wing walls from the ground to the road, the parapet over them while it's high
        for (const [w, gp, gc] of [[-hw, prev.gl, gl], [hw, prev.gr, gr]] as const) {
          const pa = at(prev.u, w), pb = at(u, w), wall = (prev.y - gp > 1 || y - gc > 1) ? 1.1 : 0.15, n: [number, number, number] = [T.x * Math.sign(w), 0, T.z * Math.sign(w)];
          if (prev.y + wall - gp < 0.2 && y + wall - gc < 0.2) continue;
          k.brick.faceN([{ x: pa.x, y: gp - 0.3, z: pa.z }, { x: pb.x, y: gc - 0.3, z: pb.z }, { x: pb.x, y: y + wall, z: pb.z }, { x: pa.x, y: prev.y + wall, z: pa.z }], n, [[0, (gp - 0.3) / BRICK_H], [step / BRICK_W, (gc - 0.3) / BRICK_H], [step / BRICK_W, (y + wall) / BRICK_H], [0, (prev.y + wall) / BRICK_H]]);
          k.stone.faceN([{ x: pa.x - T.x * Math.sign(w) * 0.25, y: prev.y + wall, z: pa.z - T.z * Math.sign(w) * 0.25 }, { x: pb.x - T.x * Math.sign(w) * 0.25, y: y + wall, z: pb.z - T.z * Math.sign(w) * 0.25 }, { x: pb.x + T.x * Math.sign(w) * 0.05, y: y + wall, z: pb.z + T.z * Math.sign(w) * 0.05 }, { x: pa.x + T.x * Math.sign(w) * 0.05, y: prev.y + wall, z: pa.z + T.z * Math.sign(w) * 0.05 }], [0, 1, 0]);
        }
      }
      prev = { u, y, gl, gr };
      if (y <= g + 0.05 && d > 0) break;
    }
  }
}

// ---- a cutting's walls ----
/** Low brick retaining walls at the foot of a cutting, either side of the formation and behind any platform there,
 *  2.6 m over the rail with a stone coping (The Commute's Heaton Chapel kit, from photos); the terrain rises behind. */
function cutting(ctx: LineCtx, f: FeatureDef, kitAt: KitAt): void {
  const plats = Object.values(ctx.route.places).flatMap(p => (p.platforms ?? []).map(q => (q.outline ?? []).map(([lat, lon]) => ctx.xz(lat, lon)))).filter(o => o.length > 2);
  const clear = (x: number, z: number) => !plats.some(o => inPoly({ x, z }, o));
  // the stations' ways in (their walkable corridors: a small station's ramp or stairs down from the road) pass through
  // the wall, so it leaves them a gap
  const ways = Object.values(ctx.route.places).flatMap(p => (p.walkable?.areas ?? []).filter(a => a.along).map(a => [ctx.xz(a.along![0][0], a.along![0][1]), ctx.xz(a.along![1][0], a.along![1][1])] as const));
  const crossed = (a: XZ, b: XZ) => ways.some(([c, d]) => {
    const rx = b.x - a.x, rz = b.z - a.z, sx = d.x - c.x, sz = d.z - c.z, den = rx * sz - rz * sx; if (Math.abs(den) < 1e-9) return false;
    const t = ((c.x - a.x) * sz - (c.z - a.z) * sx) / den, u = ((c.x - a.x) * rz - (c.z - a.z) * rx) / den;
    return t > -0.2 && t < 1.2 && u > -0.15 && u < 1.15;
  });
  const step = 8;
  for (let s = f.from; s < f.to; s += step) {
    const p = ctx.mainPath.at(s + step / 2), [l, r] = ctx.formation(s + step / 2), rail = ctx.railY(p.x, p.z), W = { x: -p.dz, z: p.dx };
    for (const [o0, dir] of [[l - 3.4, -1], [r + 3.4, 1]] as const) {
      let o = o0; while (!clear(p.x + W.x * o, p.z + W.z * o) && Math.abs(o) < 40) o += dir * 0.5;
      if (o !== o0) o += dir * 0.8;
      const x = p.x + W.x * o, z = p.z + W.z * o, k = kitAt(x, z);
      if (crossed({ x: x - p.dx * step / 2, z: z - p.dz * step / 2 }, { x: x + p.dx * step / 2, z: z + p.dz * step / 2 })) continue;
      k.brick.box(x, rail + 1.0, z, p.dx, p.dz, step + 0.05, 3.2, 0.45, 1 / BRICK_W);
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

/** A lattice tower (OSM's man_made=tower with tower:construction=lattice: the Eiffel Tower, a radio mast's frame) by
 *  reference, from its footprint and height: four legs from the footprint's corners curving in as they rise (an
 *  exponential, as Eiffel drew it), apart below a first platform at about a sixth of the height and one shaft above,
 *  each a lattice of corner members, rings and crossed braces; arches between the legs at the foot, platforms at a sixth,
 *  a third and five sixths of the height, and a mast to the top. Iron in the token's colour, lit gold at night. One
 *  mesh, made once, a few thousand triangles. */
function lattice(ctx: LineCtx, f: FeatureDef, g: THREE.Group): void {
  const pts = (f.path ?? []).map(([lat, lon]) => ctx.xz(lat, lon)); if (pts.length < 3 && !f.at) return;
  const ax = pts.length >= 3 ? axis(pts) : { c: ctx.xz(f.at!.lat, f.at!.lon), dx: 1, dz: 0, rx: 0, rz: 1, len: 60, wid: 60 };
  const H = typeof f.detail?.height === 'number' ? f.detail.height : 100, B = Math.min(ax.len, ax.wid) * 0.95, base = ctx.ground.heightAt(ax.c.x, ax.c.z);
  const half = (y: number) => Math.max(1.2, (B / 2) * Math.exp(-y / (H * 0.31))), deck3 = H * 0.84, b = new Builder();
  const P = (i: number, j: number, y: number) => ({ x: ax.c.x + ax.dx * i + ax.rx * j, y: base + y, z: ax.c.z + ax.dz * i + ax.rz * j });
  const beam = (a: { x: number; y: number; z: number }, c: { x: number; y: number; z: number }, t: number) => b.beam(a, c, t, ax.dx, ax.dz);
  const corners: [number, number][] = [[1, 1], [1, -1], [-1, -1], [-1, 1]];
  const y1 = H * 0.17, y2 = H * 0.35, STEP = (y: number) => (y < y1 ? 7 : y < y2 ? 6 : 9);
  // the legs, apart below the first platform: each a square of corner members round its line, a fifth of the half-width
  for (const [ci, cj] of corners) {
    for (let y = 0; y < y1; y += STEP(y)) {
      const yb = Math.min(y1, y + STEP(y)), wa = half(y), wb = half(yb), la = wa * 0.32, lb = wb * 0.36;
      const ca = wa - la / 2, cb = wb - lb / 2;
      const at = (c: number, l: number, si: number, sj: number, yy: number) => P(ci * c + si * l / 2, cj * c + sj * l / 2, yy);
      for (const [si, sj] of corners) beam(at(ca, la, si, sj, y), at(cb, lb, si, sj, yb), 0.9);
      for (let q = 0; q < 4; q++) { const [s0, t0] = corners[q]!, [s1, t1] = corners[(q + 1) % 4]!; beam(at(cb, lb, s0, t0, yb), at(cb, lb, s1, t1, yb), 0.5); beam(at(ca, la, s0, t0, y), at(cb, lb, s1, t1, yb), 0.35); }
    }
  }
  // the shaft above: the four corner members, a ring every few metres, crossed braces on each face
  for (let y = y1; y < deck3; y += STEP(y)) {
    const yb = Math.min(deck3, y + STEP(y)), wa = half(y), wb = half(yb);
    for (let q = 0; q < 4; q++) {
      const [i0, j0] = corners[q]!, [i1, j1] = corners[(q + 1) % 4]!;
      beam(P(i0 * wa, j0 * wa, y), P(i0 * wb, j0 * wb, yb), Math.max(0.5, wa * 0.12));
      beam(P(i0 * wb, j0 * wb, yb), P(i1 * wb, j1 * wb, yb), 0.4);
      beam(P(i0 * wa, j0 * wa, y), P(i1 * wb, j1 * wb, yb), 0.25); beam(P(i1 * wa, j1 * wa, y), P(i0 * wb, j0 * wb, yb), 0.25);
    }
  }
  // the arches between the legs at the foot (an arc a segment at a time), the platforms, the top deck and the mast
  for (let q = 0; q < 4; q++) {
    const [i0, j0] = corners[q]!, [i1, j1] = corners[(q + 1) % 4]!, w0 = half(y1 * 0.35), top = y1 * 0.92, spring = y1 * 0.35, N = 10;
    let prev = P(i0 * w0, j0 * w0, spring);
    for (let k = 1; k <= N; k++) { const t = k / N, a = Math.PI * t, m = (1 - t) * 1 + t * -1, hw = half(spring + (top - spring) * Math.sin(a)) * 0.85;
      const i = (i0 + i1) / 2 + ((i0 - i1) / 2) * m, j = (j0 + j1) / 2 + ((j0 - j1) / 2) * m, nx = i * (Math.abs(i0 - i1) > 0 ? hw : w0), nz = j * (Math.abs(j0 - j1) > 0 ? hw : w0);
      const cur = P(nx, nz, spring + (top - spring) * Math.sin(a)); beam(prev, cur, 0.6); prev = cur; }
  }
  for (const [y, grow] of [[y1, 5], [y2, 3], [deck3, 1.5]] as const) { const w = half(y) + grow; b.box(ax.c.x, base + y, ax.c.z, ax.dx, ax.dz, w * 2, 1.6, w * 2); }
  b.box(ax.c.x, base + deck3 + 5, ax.c.z, ax.dx, ax.dz, 4, 10, 4);
  beam(P(0, 0, deck3 + 10), P(0, 0, H), 1.0);
  const m = matte('lattice-iron', '#706550', undefined, { emissive: mapColor('lattice-light', '#ffb347'), emissiveIntensity: 0.9 }).clone();
  m.onBeforeCompile = sh => { sh.uniforms.uNight = NIGHT; sh.fragmentShader = 'uniform float uNight;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance *= uNight;'); };
  m.customProgramCacheKey = () => 'lattice-night';
  const mesh = b.mesh(m, 'landmark:lattice'); if (mesh) { mesh.name = `landmark:${f.id}`; g.add(mesh); }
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
let glazing: THREE.CanvasTexture | null = null;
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
