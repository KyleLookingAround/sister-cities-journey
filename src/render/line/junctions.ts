// Level crossings, by rule, wherever the data has one: a corridor's `crossing` features (OSM's railway=level_crossing
// nodes on the line's tracks, tools/line/junctions.mjs and tools/line/core.mjs), and on skeleton lines the map's streets
// where they cross the track at its level (src/render/tier0/). Each gets:
// - the road across the rails: a deck of panels flush with the railheads over every track of the formation, the road's
//   width (OSM's, else its class's), at the road's own skew, and its approaches ramped from the deck to the ground each
//   side (the formation's cut is filled under them too, src/render/terrain.ts);
// - barriers and lights by country (the style pack's `build.crossing`, src/sim/packs.ts), unless OSM says otherwise
//   (crossing:barrier): Britain's full barriers across the road with twin red lamps flashing in turn, the continent's
//   half barriers on the approach side with a red light, and where the country uses one a St Andrew's cross by the road.
// - the barriers come down and the lights flash while the passenger's train is near (CrossingKit.update, a few matrices
//   written only while one is moving: nothing allocated a frame).
// Merged per 500 m chunk of the line (or per square on a skeleton line), drawn only within SHOW m of the train: the
// static parts in one mesh by vertex colour, the lamps in two, the booms one instanced mesh.
import * as THREE from 'three';
import type { FeatureDef } from '../../sim/types.ts';
import type { BuildStyle } from '../../sim/packs.ts';
import { Builder, matte, type LineCtx } from './linekit.ts';
import { mapColor } from '../palette.ts';

type XZ = { x: number; z: number };
/** A level crossing as the renderers place it: where it is, the road's direction (unit, x and z), its width, and its kit. */
export interface CrossingAt { x: number; z: number; rx: number; rz: number; width: number; barrier: 'full' | 'half' | 'none'; lights: 'twin' | 'single' | 'none'; cross: boolean }

const DECK_OUT = 1.6;     // m beyond the outermost rails the deck runs
const APPROACH = 14;      // m of ramped road each side of the deck
const LIFT = 0.03;        // m the approach lies over the ground (no flicker with the painted road)
const DOWN_NEAR = 320;    // m: the barriers are down while the passenger's train is this near
const SWING = 1.4;        // radians a second the booms swing
const SHOW = 900;         // m from the train a kit is drawn

/** The kit at a crossing: OSM's tags where it has them (crossing:barrier, crossing:light), else the country's. */
export function crossingKit(detail: Record<string, unknown> | undefined, style: BuildStyle['crossing'] | undefined): Pick<CrossingAt, 'barrier' | 'lights' | 'cross'> {
  const b = String(detail?.barrier ?? ''), l = String(detail?.light ?? '');
  // a farm track's or a private road's crossing OSM says nothing more of is user-worked: gates, no lights
  const minor = /^(track|service|path|footway|bridleway|cycleway)$/.test(String(detail?.highway ?? '')) && !b && !l;
  const barrier = b === 'no' || minor ? 'none' : b === 'full' || b === 'double_half' || b === 'gate' || b === 'gates' ? 'full' : b === 'half' ? 'half' : style?.barrier ?? 'full';
  const lights = l === 'no' || minor ? 'none' : barrier === 'none' && l !== 'yes' && detail?.crossing === 'crossing' ? 'none' : style?.lights ?? 'twin';
  // a footpath's crossing (railway=crossing): the path's boards over the rails, no kit of its own (where it's beside a
  // road's, the road's barriers and lights serve both)
  const foot = detail?.crossing === 'crossing';
  // a tram's crossing of a road (tram_level_crossing): the road's traffic lights stop the traffic, so no barriers or cross
  // unless OSM tags them
  if (detail?.crossing === 'tram_level_crossing') return { barrier: b === 'full' || b === 'half' ? barrier : 'none', lights: l === 'yes' ? style?.lights ?? 'twin' : 'none', cross: false };
  return { barrier: foot ? 'none' : barrier, lights: foot ? 'none' : lights, cross: foot ? false : style?.cross ?? false };
}

/** Where a crossing is on a leg: its feature's point (else the track at its chainage), the road's line through it (else
 *  square to the track), its width. */
export function crossingOf(ctx: LineCtx, f: FeatureDef, style: BuildStyle['crossing'] | undefined): CrossingAt {
  const p = f.at ? ctx.xz(f.at.lat, f.at.lon) : ctx.mainPath.at(f.from), q = ctx.mainPath.at(ctx.main.nearest(p.x, p.z).s);
  let rx = -q.dz, rz = q.dx;
  if (f.path && f.path.length >= 2) { const a = ctx.xz(...f.path[0]!), b = ctx.xz(...f.path[f.path.length - 1]!), L = Math.hypot(b.x - a.x, b.z - a.z); if (L > 4) { rx = (b.x - a.x) / L; rz = (b.z - a.z) / L; } }
  if (Math.abs(q.dx * rz - q.dz * rx) < 0.45) { rx = -q.dz; rz = q.dx; }   // a road nearly along the line: square to it
  const w = typeof f.detail?.width === 'number' ? f.detail.width : f.detail?.crossing === 'crossing' ? 2.5 : 6.5;
  return { x: q.x, z: q.z, rx, rz, width: Math.max(2.5, Math.min(16, w)), ...crossingKit(f.detail, style) };
}

/** A Builder that gives each vertex the colour set last (the kit's parts in one mesh, one draw call). */
class Painted extends Builder {
  col: number[] = []; c = new THREE.Color(1, 1, 1);
  override v(x: number, y: number, z: number, nx: number, ny: number, nz: number, u = 0, w = 0): number { this.col.push(this.c.r, this.c.g, this.c.b); return super.v(x, y, z, nx, ny, nz, u, w); }
  paint(c: THREE.Color): this { this.c = c; return this; }
  override mesh(mat: THREE.Material, name?: string): THREE.Mesh | null { const m = super.mesh(mat, name); m?.geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3)); return m; }
}

interface Boom { x: number; y: number; z: number; yaw: number; len: number; angle: number; index: number; crossing: number }

/** The crossings of a leg, drawn, and their barriers worked as the train comes. */
export class CrossingKit {
  readonly group = new THREE.Group();
  private booms: Boom[] = [];
  private boomMesh: THREE.InstancedMesh | null = null;
  private lampA: THREE.MeshLambertMaterial; private lampB: THREE.MeshLambertMaterial;
  private at: CrossingAt[] = [];
  private down: Uint8Array = new Uint8Array(0);
  private m = new THREE.Matrix4(); private qt = new THREE.Quaternion(); private e = new THREE.Euler(0, 0, 0, 'YXZ'); private v = new THREE.Vector3(); private one = new THREE.Vector3(1, 1, 1);
  private flash = 0;
  /** Whether it has been in the scene (once out again it's forgotten). */
  shown = false;

  constructor() {
    this.group.name = 'crossings';
    this.lampA = matte('crossing-lamp', '#3a1010', undefined, { emissive: mapColor('crossing-lamp-lit', '#ff3a22'), emissiveIntensity: 0 }).clone();
    this.lampB = this.lampA.clone();
  }

  /** Add the crossings (each with `railY` the rail top and `ground` the ground's height) and build their meshes. */
  build(list: CrossingAt[], across: (c: CrossingAt) => [number, number], railY: (x: number, z: number) => number, ground: (x: number, z: number) => number): void {
    // the deck, the posts, the lines and the crosses in one mesh by vertex colour; the lamps in two (they flash in turn)
    const kit = new Painted(), lampA = new Builder(), lampB = new Builder();
    const C = { road: mapColor('cover-street', '#555552'), steel: mapColor('crossing-steel', '#5d6366'), white: mapColor('crossing-white', '#e9e7e0'), red: mapColor('crossing-red', '#b3261e') };
    const road = { faceN: (p: THREE.Vector3Like[], n: [number, number, number]) => kit.paint(C.road).faceN(p, n) };
    const steel = { box: (...a: Parameters<Builder['box']>) => kit.paint(C.steel).box(...a) };
    const white = { box: (...a: Parameters<Builder['box']>) => kit.paint(C.white).box(...a), face: (p: THREE.Vector3Like[]) => kit.paint(C.white).face(p) };
    const red = { face: (p: THREE.Vector3Like[]) => kit.paint(C.red).face(p) };
    const booms: Boom[] = [];
    for (const c of list) {
      const ci = this.at.length; this.at.push(c);
      // the road's frame: R along it, N across it (to its right)
      const R: XZ = { x: c.rx, z: c.rz }, N: XZ = { x: -c.rz, z: c.rx }, hw = c.width / 2;
      const [u0, u1] = across(c);   // along R: where the deck starts and ends (past the outermost rails)
      const P = (u: number, n: number): XZ => ({ x: c.x + R.x * u + N.x * n, z: c.z + R.z * u + N.z * n });
      // the deck over the tracks, flush with the railheads, in strips so it follows the rails' level
      const nu = Math.max(1, Math.ceil((u1 - u0) / 3));
      for (let k = 0; k < nu; k++) {
        const ua = u0 + (u1 - u0) * k / nu, ub = u0 + (u1 - u0) * (k + 1) / nu;
        const cs = [P(ua, -hw), P(ub, -hw), P(ub, hw), P(ua, hw)].map(p => ({ x: p.x, y: railY(p.x, p.z) - 0.012, z: p.z }));
        road.faceN([cs[0]!, cs[3]!, cs[2]!, cs[1]!], [0, 1, 0]);
      }
      // the approaches: from the deck's level to the ground over APPROACH m, never under the ground
      const approach = (ue: number, dir: number, d: number, n: number): THREE.Vector3Like => {
        const c0 = P(ue, 0), y0 = railY(c0.x, c0.z) - 0.012, t = Math.min(1, d / APPROACH), e = t * t * (3 - 2 * t), p = P(ue + dir * d, n), g = ground(p.x, p.z) + LIFT;
        return { x: p.x, y: Math.max(g, y0 + (g - y0) * e), z: p.z };
      };
      for (const [ue, dir] of [[u0, -1], [u1, 1]] as const) {
        for (let d = 0; d < APPROACH; d += 1) {
          const a0 = approach(ue, dir, d, -hw), a1 = approach(ue, dir, d, hw), b0 = approach(ue, dir, d + 1, -hw), b1 = approach(ue, dir, d + 1, hw);
          road.faceN(dir > 0 ? [a0, b0, b1, a1] : [a0, a1, b1, b0], [0, 1, 0]);
        }
        // a white line across the road where traffic stops, before the barriers
        const m = approach(ue, dir, 5.2, 0);
        white.box(m.x, m.y + 0.012, m.z, N.x, N.z, c.width - 0.6, 0.02, 0.3);
      }
      if (c.barrier === 'none' && c.lights === 'none' && !c.cross) continue;
      // each side: a post on the near side of the road (and the far side too for full barriers), a lamp head, a boom
      for (const [ue, dir] of [[u0, -1], [u1, 1]] as const) {
        const u = ue + dir * 3;
        for (const side of c.barrier === 'full' ? [-1, 1] : [-1]) {
          // the post on the kerb of the lane heading for the line (traffic on the right; full barriers have both)
          const n = side * dir * (hw + 0.7), p = P(u, n), g = ground(p.x, p.z);
          steel.box(p.x, g + 1.6, p.z, R.x, R.z, 0.16, 3.2, 0.16);
          if (c.lights !== 'none') {
            // a lamp head facing the oncoming road: a backboard, then one or two lamps
            const face = { x: -R.x * dir, z: -R.z * dir }, hx = p.x + face.x * 0.12, hz = p.z + face.z * 0.12;
            steel.box(hx, g + 2.45, hz, N.x, N.z, c.lights === 'twin' ? 0.9 : 0.42, 0.42, 0.06);
            for (const [k, L] of (c.lights === 'twin' ? [[-0.22, lampA], [0.22, lampB]] : [[0, lampA]]) as [number, Builder][]) {
              const lx = hx + face.x * 0.05 + N.x * k, lz = hz + face.z * 0.05 + N.z * k;
              L.box(lx, g + 2.45, lz, N.x, N.z, 0.2, 0.2, 0.06);
            }
          }
          if (c.cross) {
            // a St Andrew's cross over the lamps: two boards, red-edged white, crossed at 50 degrees each way
            const cy = g + 3.0, fx = p.x - R.x * dir * 0.14, fz = p.z - R.z * dir * 0.14;
            for (const a of [0.85, -0.85]) {
              const ca = Math.cos(a), sa = Math.sin(a), half = 0.6;
              const ends = [-half, half].map(t => ({ x: fx + N.x * t * ca, y: cy + t * sa, z: fz + N.z * t * ca }));
              const w = 0.09, up = { x: -N.x * sa * w, y: ca * w, z: -N.z * sa * w };
              const quad = (o: number, b: { face: (p: THREE.Vector3Like[]) => void }, wid: number) => b.face([
                { x: ends[0]!.x - up.x * wid - R.x * dir * o, y: ends[0]!.y - up.y * wid, z: ends[0]!.z - up.z * wid - R.z * dir * o },
                { x: ends[1]!.x - up.x * wid - R.x * dir * o, y: ends[1]!.y - up.y * wid, z: ends[1]!.z - up.z * wid - R.z * dir * o },
                { x: ends[1]!.x + up.x * wid - R.x * dir * o, y: ends[1]!.y + up.y * wid, z: ends[1]!.z + up.z * wid - R.z * dir * o },
                { x: ends[0]!.x + up.x * wid - R.x * dir * o, y: ends[0]!.y + up.y * wid, z: ends[0]!.z + up.z * wid - R.z * dir * o },
              ].map(q => q).reverse());
              quad(0.01, red, 1.25); quad(0.02, white, 0.75);
            }
          }
          if (c.barrier !== 'none') {
            // the boom: from the post across the road (all of it for a half barrier, half each for full barriers)
            const len = hw + 0.4;
            booms.push({ x: p.x, y: g + 1.0, z: p.z, yaw: Math.atan2(-(N.z * -side * dir), N.x * -side * dir), len, angle: 1.45, index: booms.length, crossing: ci });
          }
        }
      }
    }
    const add = (b: Builder, mat: THREE.Material, name: string): void => { const mesh = b.mesh(mat, name); if (mesh) { mesh.matrixAutoUpdate = false; this.group.add(mesh); } };
    add(kit, matte('crossing-kit', '#ffffff', undefined, { vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), 'crossing-kit');
    add(lampA, this.lampA, 'crossing-lamps-a'); add(lampB, this.lampB, 'crossing-lamps-b');
    if (booms.length) {
      // a boom: a long box from its pivot, striped red and white by vertex colour every 0.9 m, a unit long (scaled)
      const g = boomGeometry();
      const mesh = new THREE.InstancedMesh(g, matte('crossing-boom', '#ffffff', undefined, { vertexColors: true }), booms.length);
      mesh.name = 'crossing-booms'; this.boomMesh = mesh; this.booms = booms; this.group.add(mesh);
      for (const b of booms) this.place(b);
      mesh.instanceMatrix.needsUpdate = true; mesh.computeBoundingSphere();
    }
    this.down = new Uint8Array(this.at.length);
  }

  private place(b: Boom): void {
    this.e.set(0, b.yaw, b.angle); this.qt.setFromEuler(this.e);
    this.v.set(b.x, b.y, b.z); this.m.compose(this.v, this.qt, this.one.set(b.len, 1, 1)); this.boomMesh!.setMatrixAt(b.index, this.m);
  }

  /** The train is at (x, z): barriers down within DOWN_NEAR of it, up again behind; the lamps flash while any is down. */
  update(x: number, z: number, dt: number, now: number): void {
    if (!this.at.length) return;
    let any = false, near = Infinity;
    for (let i = 0; i < this.at.length; i++) { const c = this.at[i]!, dd = Math.hypot(c.x - x, c.z - z), d = dd < DOWN_NEAR ? 1 : 0; this.down[i] = d; if (d) any = true; if (dd < near) near = dd; }
    // drawn only near the train (a few metres of kit: past SHOW m it's under a pixel), so far crossings cost no draws
    this.group.visible = near < SHOW;
    let moved = false;
    for (const b of this.booms) {
      const want = this.down[b.crossing] ? 0 : 1.45;
      if (b.angle === want) continue;
      const step = SWING * Math.min(dt, 0.25);
      b.angle = Math.abs(want - b.angle) <= step ? want : b.angle + Math.sign(want - b.angle) * step;
      this.place(b); moved = true;
    }
    if (moved && this.boomMesh) this.boomMesh.instanceMatrix.needsUpdate = true;
    // the lamps: in turn, about once a second each (one lamp alone just flashes)
    const ph = Math.floor(now * 1.6) % 2, f = any ? (ph ? 1 : 2) : 0;
    if (f !== this.flash) { this.flash = f; this.lampA.emissiveIntensity = f === 1 ? 2.2 : 0; this.lampB.emissiveIntensity = f === 2 ? 2.2 : 0; }
  }
  /** Whether any barrier is down (the checks). */
  isDown(i: number): boolean { return this.down[i] === 1; }
  each(fn: (c: CrossingAt, kit: CrossingKit, i: number) => void): void { for (let i = 0; i < this.at.length; i++) fn(this.at[i]!, this, i); }
  get downCount(): number { let n = 0; for (let i = 0; i < this.down.length; i++) n += this.down[i]!; return n; }
  get count(): number { return this.at.length; }
  /** Where its crossings are (the checks and the shots). */
  get points(): readonly CrossingAt[] { return this.at; }
}

let boomGeo: THREE.BufferGeometry | null = null;
/** A boom a metre long (scaled to its length), 0.11 m square, pivoting at x = 0, striped red and white. */
function boomGeometry(): THREE.BufferGeometry {
  if (boomGeo) return boomGeo;
  const n = 8, pos: number[] = [], colr: number[] = [], idx: number[] = [], r = mapColor('crossing-red', '#b3261e'), w = mapColor('crossing-white', '#e9e7e0');
  const h = 0.055;
  for (let k = 0; k < n; k++) {
    const x0 = k / n, x1 = (k + 1) / n, c = k % 2 ? r : w;
    for (const [ay, az, by, bz] of [[h, -h, h, h], [h, h, -h, h], [-h, h, -h, -h], [-h, -h, h, -h]] as const) {
      const base = pos.length / 3;
      pos.push(x0, ay, az, x1, ay, az, x1, by, bz, x0, by, bz);
      for (let q = 0; q < 4; q++) colr.push(c.r, c.g, c.b);
      idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
  g.setIndex(idx); g.computeVertexNormals();
  boomGeo = g; return g;
}

/** The crossings along one rail leg, from its features (the ones a leg before this one drew are that leg's), a kit for
 *  each 500 m chunk with any, added to the chunk. */
export function buildCrossings(ctx: LineCtx, styleAt?: (x: number, z: number) => BuildStyle): number {
  const fs = ctx.leg.features.filter(f => f.kind === 'crossing' && !ctx.shared?.(f.from));
  const by = new Map<THREE.Group, CrossingAt[]>();
  for (const f of fs) {
    const p = f.at ? ctx.xz(f.at.lat, f.at.lon) : ctx.mainPath.at(f.from), c = crossingOf(ctx, f, styleAt?.(p.x, p.z).crossing), g = ctx.chunk(c.x, c.z);
    const l = by.get(g); if (l) l.push(c); else by.set(g, [c]);
  }
  for (const [g, list] of by) {
    const kit = new CrossingKit(); registerKit(kit);
    kit.build(list, c => {
      // along the road, past every track of the formation at the crossing (OSM's tracks within 25 m), more for a skew
      const s = ctx.main.nearest(c.x, c.z).s, [l, r] = ctx.formation(s), q = ctx.mainPath.at(s), sin = Math.max(0.45, Math.abs(q.dx * c.rz - q.dz * c.rx));
      // R points across the line: the right of travel is (-dz, dx); which way R runs decides which end is l
      const toRight = c.rx * -q.dz + c.rz * q.dx >= 0;
      const a = (l - DECK_OUT) / sin, b = (r + DECK_OUT) / sin;
      return toRight ? [a, b] : [-b, -a];
    }, ctx.railY, (x, z) => ctx.ground.heightAt(x, z));
    g.add(kit.group);
  }
  return fs.length;
}

/** Every kit built (a long leg's sections and the world's squares are built and dropped as the train goes: one no longer
 *  in the scene is forgotten). */
const KITS = new Set<CrossingKit>();
export const registerKit = (k: CrossingKit): void => { KITS.add(k); kitsVersion++; };
/** Every level crossing in the scene, and whether its barriers are down (the road traffic stops for them,
 *  src/render/traffic/roads.ts); a version that changes when the crossings in the scene do. */
export function eachCrossing(fn: (c: CrossingAt, kit: CrossingKit, i: number) => void): void { for (const k of KITS) k.each(fn); }
let kitsVersion = 0;
export const crossingsVersion = (): number => kitsVersion;
/** Work every level crossing in the scene by where the passenger's train is. */
export function updateCrossings(x: number, z: number, dt: number, now: number): void {
  for (const k of KITS) { let o: THREE.Object3D = k.group; while (o.parent) o = o.parent; if (o.type !== 'Scene') { if (k.shown) { KITS.delete(k); kitsVersion++; } continue; } k.shown = true; k.update(x, z, dt, now); }
}

/** Every level crossing in the scene now, and whether its barriers are down (the checks and the shots). */
export function crossingsInScene(): { x: number; z: number; down: boolean; barrier: string }[] {
  const out: { x: number; z: number; down: boolean; barrier: string }[] = [];
  for (const k of KITS) if (k.shown) k.points.forEach((c, i) => out.push({ x: c.x, z: c.z, down: k.isDown(i), barrier: c.barrier }));
  return out;
}
