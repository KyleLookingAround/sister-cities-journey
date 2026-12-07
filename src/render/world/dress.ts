// How each kind of building is drawn (the kinds are the tool's, src/render/world/tiles.ts), at three levels of detail:
// - 2 near: walls with their façades, real roofs, and the small things that make a street read from a train window:
//   chimney stacks with pots at a terrace's party walls and bay windows where the region's style pack says so (Britain's;
//   elsewhere a plain chimney and a flat front), front doors, a semi's rendered upper floor, the
//   plant on a block's flat roof, a tower's taller parapet;
// - 1 by the line: walls and real roofs, no small things;
// - 0 far: a block with a flat top halfway up its roof.
// Everything is a few boxes and roofs merged into one mesh a chunk, the windows and doors drawn by the façade shader.
import * as THREE from 'three';
import { mapColor } from '../palette.ts';
import { Builder, type WallFace } from './builder.ts';
import { FACADE } from './facade.ts';
import { riseOf, type Piece } from './tiles.ts';

/** A piece as drawn: on its ground (y0 the foot of its walls, below the lowest ground round it; base the ground it stands
 * on; y1 the top of its walls; near, whether it stands by the line). */
export interface Placed { p: Piece; cs: number[]; y0: number; base: number; y1: number; near: boolean }

export interface Palette { wall: Record<string, THREE.Color>; top: Record<string, THREE.Color>; pot: THREE.Color; lead: THREE.Color; plant: THREE.Color; render: THREE.Color; under: THREE.Color }
export function palette(): Palette {
  return {
    wall: { b: mapColor('bld-brick', '#a4553d'), d: mapColor('bld-brick-dark', '#7c4334'), u: mapColor('bld-buff', '#cdb488'), r: mapColor('bld-render', '#e6dfcf'), s: mapColor('bld-stone', '#bfa983'), c: mapColor('bld-concrete', '#b9b4aa'), g: mapColor('bld-glass', '#7f9fb8'), m: mapColor('bld-shed', '#9aa7b3') },
    top: { l: mapColor('bld-slate', '#545b69'), t: mapColor('bld-tile', '#93503f'), f: mapColor('bld-felt', '#7c7a80'), m: mapColor('bld-metal', '#8693a0'), g: mapColor('bld-green-roof', '#7f9a5c') },
    pot: mapColor('bld-pot', '#a5573b'), lead: mapColor('bld-lead', '#5d636b'), plant: mapColor('bld-plant', '#9a9a96'), render: mapColor('bld-render', '#e6dfcf'), under: mapColor('bld-spandrel', '#47525d'),
  };
}
export const hash = (a: number, b: number): number => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };

const HOUSE_W = 4.9;    // m: a Victorian terraced house's frontage
const EAVE = 0.3;

/** The façade a building's walls take, by its kind, walls and size. */
export function facadeOf(p: Piece): number {
  const big = p.w * p.d;
  switch (p.kind) {
    case 'g': return FACADE.NONE;
    case 'i': return FACADE.SHED;
    case 'm': return FACADE.MILL;
    case 'w': return FACADE.CHURCH;
    case 'x': return p.wall === 'g' ? FACADE.CURTAIN : p.wall === 'b' || p.wall === 'd' || p.wall === 's' ? FACADE.MILL : FACADE.BANDS;
    case 'v': return FACADE.NONE;
    case 'r': return p.h < 7.5 && big > 1500 ? FACADE.SHED : FACADE.SHOP;
    case 't': case 's': case 'h': return FACADE.HOUSE;
    case 'o': return p.wall === 'g' ? FACADE.CURTAIN : p.wall === 'c' || p.wall === 'u' ? FACADE.BANDS : FACADE.CLAD;
    case 'a': return p.wall === 'g' ? FACADE.CURTAIN : p.wall === 'b' || p.wall === 'd' ? (p.h > 14 ? FACADE.BANDS : FACADE.HOUSE) : FACADE.CLAD;
    default:
      if (p.wall === 'm' || (p.h < 10 && big > 1200 && p.wall !== 'b' && p.wall !== 'd')) return FACADE.SHED;
      if (p.wall === 'g') return FACADE.CURTAIN;
      if (p.h > 11 || p.wall === 'c' || big > 900) return FACADE.BANDS;
      return FACADE.HOUSE;
  }
}

/** Draw a piece at a level of detail (above), its colours already picked. */
/** A house's local details, from the region's style pack (BuildStyle's chimneys and bays): Britain's stacks of pots and
 *  bay windows, or a plain chimney and flat fronts. */
export interface HouseStyle { stacks: boolean; bays: boolean }
export const BRITISH: HouseStyle = { stacks: true, bays: true };
export function drawPiece(b: Builder, q: Placed, wall: THREE.Color, top: THREE.Color, detail: 0 | 1 | 2, P: Palette, local: HouseStyle = BRITISH): void {
  const p = q.p, kind = facadeOf(p), rise = riseOf(p);
  // the seed carries the house's era by its form in its two low bits (a terrace old, a semi or a hipped roof between,
  // the same rule as the gardens' eraOf), so the façade's windows lean to sashes or casements to match
  b.seed = Math.floor(hash(p.x, p.z) * 997) * 4 + (p.kind === 't' ? 1 : p.kind === 's' || p.roof === 'h' ? 2 : 0);
  const y0 = p.lift > 0 ? q.base + p.lift : q.y0, under = p.lift > 2 ? P.under : null, fBase = p.lift > 0 ? y0 : q.base;
  if (p.kind === 'v') { canopy(b, q, y0, wall, top, detail, P); return; }
  if (detail === 0) { b.prism(q.cs, y0, q.y1 + rise * 0.5, wall, top, kind, fBase, 0, undefined, q.y1, under); return; }
  if (p.roof === 'f' || p.ring) {
    // a flat roof: a parapet (a tower's taller), and near, the plant on a block's roof
    const tall = p.kind === 'o' || p.h + p.lift > 30;
    const parapet = kind === FACADE.SHED ? 0.3 : tall ? 1.4 : p.h > 8 ? 0.8 : 0.45;
    b.prism(q.cs, y0, q.y1, wall, top, kind, fBase, parapet, undefined, q.y1, under);
    if (detail === 2 && !p.ring && p.w * p.d > 220 && p.h > 8 && kind !== FACADE.SHED && p.kind !== 'm' && p.kind !== 'w') {
      const k = hash(p.z, p.x), pw = p.w * (0.3 + k * 0.25), pd = p.d * (0.35 + hash(p.x, p.z * 3) * 0.2);
      const off = (k - 0.5) * (p.w - pw) * 0.6, ux = Math.cos(p.yaw), uz = Math.sin(p.yaw);
      b.box(p.x + ux * off, p.z + uz * off, q.y1, q.y1 + Math.min(4, 2.2 + p.h * 0.02), pw, pd, p.yaw, P.plant);
    }
    return;
  }
  const house = p.kind === 't' || p.kind === 's' || p.kind === 'h';
  if (!house || p.d < 4.2) {
    b.prism(q.cs, y0, q.y1, wall, null, kind, fBase, 0, undefined, q.y1, under);
    b.roof(p.x, p.z, p.w, p.d, p.yaw, p.roof, q.y1, rise, wall, top, p.roof === 'y' ? 0 : EAVE);
    return;
  }
  // a house, a pair of semis, or a terrace: how many houses along it, and its front
  const n = p.kind === 't' ? Math.max(1, Math.round(p.w / HOUSE_W)) : p.kind === 's' && p.w > 9 ? 2 : 1;
  const faces: (WallFace | undefined)[] = [];
  // corners run (-w/2, -d/2), (w/2, -d/2), (w/2, d/2), (-w/2, d/2): wall 0 is the -across side, wall 2 the +across
  const frontWall = p.front === 1 ? 2 : p.front === -1 ? 0 : -1;
  if (frontWall >= 0) faces[frontWall] = { kind: FACADE.FRONT, across: n * 2 };
  // a terrace's gable ends are blank
  if (p.kind === 't') faces[1] = faces[3] = { kind: FACADE.NONE };
  const rendered = p.kind === 's' && (p.wall === 'b' || p.wall === 'd') && hash(p.x * 0.3, p.z) < 0.6;
  if (rendered) {
    // the 1930s semi: brick below, render above
    const mid = Math.min(q.y1 - 1, q.base + 2.9);
    b.prism(q.cs, y0, mid, wall, null, FACADE.HOUSE, q.base, 0, faces, q.y1);
    b.prism(q.cs, mid, q.y1, REND.copy(P.render).multiplyScalar(0.94 + hash(p.z, p.x * 2) * 0.08), null, FACADE.HOUSE, q.base, 0, faces, q.y1);
  } else b.prism(q.cs, y0, q.y1, wall, null, FACADE.HOUSE, q.base, 0, faces, q.y1);
  b.roof(p.x, p.z, p.w, p.d, p.yaw, p.roof, q.y1, rise, wall, top, EAVE);
  if (detail < 2) return;

  const ux = Math.cos(p.yaw), uz = Math.sin(p.yaw), nx = -uz, nz = ux, at = (s: number, t: number): [number, number] => [p.x + ux * s + nx * t, p.z + uz * s + nz * t];
  const hw = p.w / n, ridgeY = q.y1 + rise, ridgeHalf = p.roof === 'h' ? Math.max(0, p.w / 2 - p.d / 2) : p.w / 2;
  const stackC = STACK.copy(wall).multiplyScalar(0.92);
  // chimney stacks: on the ridge at each party wall (a terrace's ends at their gables), each with its pots; where the
  // region builds otherwise, one slim plain chimney a house off the ridge's middle, no pots
  if (!local.stacks) {
    for (let h = 0; h < n; h++) {
      if (hash(p.x + h, p.z * 3) < 0.25) continue;
      const s = -p.w / 2 + (h + 0.5) * hw + (hash(p.z, p.x + h) - 0.5) * hw * 0.4, [cx, cz] = at(Math.max(-ridgeHalf, Math.min(ridgeHalf, s)), (hash(p.x, h) < 0.5 ? -1 : 1) * p.d * 0.12);
      b.box(cx, cz, ridgeY - 1.4, ridgeY + 0.6, 0.45, 0.45, p.yaw, stackC, P.lead);
    }
  }
  const stacks: number[] = [];
  if (local.stacks) {
    if (p.kind === 't') for (let k = 0; k <= n; k++) stacks.push(Math.max(-ridgeHalf + 0.5, Math.min(ridgeHalf - 0.5, -p.w / 2 + k * hw)));
    else if (n === 2) stacks.push(0);
    else stacks.push((hash(p.x, p.z * 7) < 0.5 ? -1 : 1) * Math.max(0, ridgeHalf - 0.6));
    if (p.kind === 's' && ridgeHalf > 1.5) stacks.push(-ridgeHalf + 0.4, ridgeHalf - 0.4);
  }
  const potsEach = p.kind === 't' ? 2 : 3;
  for (const s of stacks) {
    const [cx, cz] = at(s, 0), sw = p.kind === 't' ? 0.62 : 0.55, sd = p.kind === 't' ? 1.25 : 0.9, top = ridgeY + 0.9 + hash(cx, cz) * 0.3;
    b.box(cx, cz, ridgeY - 0.9, top, sw, sd, p.yaw, stackC, P.lead);
    for (let k = 0; k < potsEach; k++) {
      const t = (k - (potsEach - 1) / 2) * (sd / potsEach), [px, pz] = [cx + nx * t, cz + nz * t];
      b.box(px, pz, top - 0.05, top + 0.38 + hash(px, k) * 0.15, 0.2, 0.2, p.yaw + 0.785, P.pot, null);
    }
  }
  // bay windows on the front, in front of each house's window: one storey on a terrace, two on a semi or a villa
  if (!local.bays || frontWall < 0 || hw < 4 || p.h > 9) return;
  const sgn = p.front, cw = p.w / (n * 2), twoStorey = p.kind !== 't' && p.h > 4.5;
  for (let h = 0; h < n; h++) {
    if (p.kind === 'h' && hash(p.x, p.z * 5) < 0.4) break;
    // the window's cell: the one beside the door (doors pair at the party walls); along +s on wall 0, -s on wall 2
    const cell = h * 2 + (h % 2 === 0 ? 1 : 0), s = sgn === -1 ? -p.w / 2 + (cell + 0.5) * cw : p.w / 2 - (cell + 0.5) * cw;
    bay(b, at(s, sgn * p.d / 2), [nx * sgn, nz * sgn], [ux, uz], q.base, twoStorey ? Math.min(q.y1 - 0.2, q.base + 5.4) : q.base + 2.75, wall, P.lead, twoStorey ? 2 : 1);
  }
}
/** A roof on posts: its slab at y0 (p.h thick), and, unless it's far off, a column at each corner and every POST_GAP m along
 * its edge down to the ground (a station's canopy, a bus shelter, a pavilion's roof). */
const POST_GAP = 8;
function canopy(b: Builder, q: Placed, y0: number, wall: THREE.Color, top: THREE.Color, detail: 0 | 1 | 2, P: Palette): void {
  const p = q.p, cs = q.cs;
  b.prism(cs, y0, y0 + p.h, wall, top, FACADE.NONE, y0, 0, undefined, y0 + p.h, P.under);
  // far off, a post at each corner only (at most eight), so the roof never floats with nothing under it
  if (detail === 0) { const n = cs.length / 2, every = Math.max(1, Math.ceil(n / 8)); for (let k = 0; k < n; k += every) b.box(cs[k * 2]!, cs[k * 2 + 1]!, q.base - 0.2, y0, 0.4, 0.4, 0, P.lead); return; }
  for (let k = 0; k < cs.length; k += 2) {
    const k2 = (k + 2) % cs.length, ax = cs[k]!, az = cs[k + 1]!, ex = cs[k2]! - ax, ez = cs[k2 + 1]! - az, n = Math.max(1, Math.round(Math.hypot(ex, ez) / POST_GAP));
    for (let j = 0; j < n; j++) b.box(ax + ex * j / n, az + ez * j / n, q.base - 0.2, y0, 0.3, 0.3, 0, P.lead);
  }
}
const REND = new THREE.Color(), STACK = new THREE.Color();

/** A canted bay window at (x, z) on a wall facing `out`, `along` the wall: from the ground to y1, its three faces each a
 * window to a storey, under a lead roof. */
function bay(b: Builder, [x, z]: [number, number], [ox, oz]: [number, number], [ax, az]: [number, number], y0: number, y1: number, wall: THREE.Color, lead: THREE.Color, storeys: number): void {
  const W = 1.1, w = 0.65, D = 0.62;   // half its width at the wall, half its face's, how far out
  const pt = (s: number, t: number): [number, number] => [x + ax * s + ox * t, z + az * s + oz * t];
  const ring = [pt(-W, 0), pt(-w, D), pt(w, D), pt(W, 0)];
  const fy = (y: number) => (y - y0) / (y1 - y0) * storeys;
  // the cants and the face, each a window a storey (a little plinth of brick below)
  for (let k = 0; k < 3; k++) {
    const [p0x, p0z] = ring[k]!, [p1x, p1z] = ring[k + 1]!, ex = p1x - p0x, ez = p1z - p0z;
    let hx = ez, hz = -ex; if (hx * ox + hz * oz < 0) { hx = -hx; hz = -hz; }
    const yb = y0 + 0.5;
    b.quad(b.v(p0x, y0 - 0.3, p0z, wall), b.v(p1x, y0 - 0.3, p1z, wall), b.v(p1x, yb, p1z, wall), b.v(p0x, yb, p0z, wall), hx, 0, hz);
    b.quad(b.v(p0x, yb, p0z, wall, 0, fy(yb), FACADE.BAY), b.v(p1x, yb, p1z, wall, 1, fy(yb), FACADE.BAY), b.v(p1x, y1, p1z, wall, 1, fy(y1), FACADE.BAY), b.v(p0x, y1, p0z, wall, 0, fy(y1), FACADE.BAY), hx, 0, hz);
  }
  // its roof: from the face's top up to the wall
  const top = y1 + 0.45, r = ring.map(([px, pz], k) => b.v(px, k === 0 || k === 3 ? top : y1, pz, lead));
  b.tri(r[0]!, r[1]!, r[2]!, ox, 1, oz); b.tri(r[0]!, r[2]!, r[3]!, ox, 1, oz);
}

/** A mill's or a works' chimney: a tapering brick shaft, a darker band at its head. */
export function drawChimney(b: Builder, x: number, z: number, ground: number, h: number, r: number, brick: THREE.Color): void {
  b.seed = 0;
  const y1 = ground + h, head = Math.max(1, h * 0.05);
  b.shaft(x, z, ground - 1, y1 - head, r, r * 0.62, 8, brick);
  b.shaft(x, z, y1 - head, y1, r * 0.72, r * 0.7, 8, HEAD.copy(brick).multiplyScalar(0.7));
}
const HEAD = new THREE.Color();
