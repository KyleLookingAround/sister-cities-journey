// The real surroundings: every building from OpenStreetMap where it stands, at its real height, with its real roof, the
// trees the LIDAR shows, hedges, and the ground's cover (parks, fields, water, yards, streets), from the kilometre squares
// tools/osm-to-world.mjs writes into src/data/world/. Adapted from The Commute's: everything stands where it's surveyed,
// on the real ground (src/render/terrain.ts), nothing moved round the line.
// - A square is fetched as the train comes near (src/render/world.ts says which), placed once the fine ground under it
//   is in, and dropped once far behind. Each building stands on the lowest ground along its walls.
// - Left out: anything within RAIL_CLEAR of the line (the station's own sheds and canopies are the line's to draw, and
//   nothing may stand on the track).
// - Drawn in CHUNK m chunks: near the train each chunk in full (walls and pitched, hipped or flat roofs, every tree with
//   its trunk, the hedges); further off as blocks with a flat top and only the big trees, one draw call each.
// - The skyline: every square, fetched in the background, gives its tall buildings as plain blocks, kept for the horizon
//   (Manchester's towers seen from the line) while the square itself isn't in.
// - The ground's cover is painted into texture layers the terrain's material mixes in (coverPatch).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mapColor } from './palette.ts';
import type { Heights } from './terrain.ts';
import skipJson from '../data/world/skip.json';
import { toXZ } from '../sim/geo.ts';
import type { LatLon } from '../sim/types.ts';

/** The squares' size (the tool's), and the chunks each is drawn in. */
export const SQUARE = 1000;
const CHUNK = 500;
const RAIL_CLEAR = 8;     // m: nothing stands within this of the line (one track's middle; the others lie within it)
const TREE_CLEAR = 5;     // m, and a crown's half spread besides
const SMALL = 150;        // m²: a building smaller than this (a house, a garage) is left out of the far blocks beyond FAR_SMALL
const TALL = 18;          // m: a building this tall (walls) or more stands in the skyline
const BIG_TREE = 4;       // m spread: on Low only clumps this wide or wider are drawn far off
const BARE = 0.42;        // the share of broadleaves already bare (late November)
const CONIFER = 0.14;     // the share of trees that are conifers (a guess: the LIDAR doesn't tell them apart)
const EAVE = 0.3;         // a pitched roof's overhang
const WALL_STEP = 8;      // metres between the ground's heights read along a wall

// ---- the tiles' text encoding (encode in tools/osm-to-world.mjs) ----
const ALPHA: number[] = []; for (let k = 35; k <= 125; k++) if (k !== 92) ALPHA.push(k);
const INDEX = new Int16Array(128).fill(-1); ALPHA.forEach((c, i) => { INDEX[c] = i; });
const num = (s: string, p: number, digits: number) => { let v = 0; for (let k = 0; k < digits; k++) v = v * 90 + INDEX[s.charCodeAt(p + k)]!; return v; };

/** A building as surveyed (metres, real): a rectangle (w along yaw, d across) or an outline; walls h high. */
export interface Piece { x: number; z: number; w: number; d: number; yaw: number; h: number; roof: 'f' | 'p' | 'h'; wall: string; top: string; flags: number; ring: Float32Array | null }
/** Ground cover: an area's class and outline, or a street's width and line (x, z pairs, real). */
export interface Cover { cls: string; w: number; pts: Float32Array }
/** A hedge along a field's edge: its height and line (x, z pairs, real). */
export interface Hedge { h: number; pts: Float32Array }
export interface WorldSquare { head: Record<string, unknown>; pieces: Piece[]; trees: Float32Array; cover: Cover[]; hedges: Hedge[] }

/** A square's header, buildings, trees (x, z, height, spread each), cover and hedges from its text. */
export function decodeWorld(key: string, text: string): WorldSquare {
  const [i, j] = key.split('_').map(Number) as [number, number], X = i * SQUARE - 500, Z = j * SQUARE - 500;
  const lines = text.split('\n'), head = JSON.parse(lines[0]!) as Record<string, unknown>, pieces: Piece[] = [];
  let trees = new Float32Array(0); const cover: Cover[] = [], hedges: Hedge[] = [];
  // an area's or street's points from p: the first in full, then steps of whole metres ('~' and in full for a long one)
  const points = (l: string, p: number, n: number): Float32Array => {
    const out = new Float32Array(n * 2); let qx = 0, qz = 0;
    for (let q = 0; q < n; q++) {
      if (q === 0 || l[p] === '~') { if (q) p++; const x = num(l, p, 2) / 4, z = num(l, p + 2, 2) / 4; qx = Math.round(x); qz = Math.round(z); out[q * 2] = X + x; out[q * 2 + 1] = Z + z; p += 4; }
      else { qx += INDEX[l.charCodeAt(p)]! - 44; qz += INDEX[l.charCodeAt(p + 1)]! - 44; out[q * 2] = X + qx; out[q * 2 + 1] = Z + qz; p += 2; }
    }
    return out;
  };
  for (let k = 1; k < lines.length; k++) {
    const l = lines[k]!; if (!l) continue;
    if (l[0] === 'R') for (let o = 1; o + 16 <= l.length; o += 16) {
      pieces.push({ x: X + num(l, o, 2) / 4, z: Z + num(l, o + 2, 2) / 4, w: num(l, o + 4, 2) / 10, d: num(l, o + 6, 2) / 10, yaw: num(l, o + 8, 2) / 8100 * Math.PI, h: num(l, o + 10, 2) / 10,
        roof: l[o + 12] as Piece['roof'], wall: l[o + 13]!, top: l[o + 14]!, flags: INDEX[l.charCodeAt(o + 15)]!, ring: null });
    } else if (l[0] === 'P') {
      const n = INDEX[l.charCodeAt(7)]!, ring = new Float32Array(n * 2);
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (let q = 0; q < n; q++) {
        const x = X + num(l, 8 + q * 4, 2) / 4, z = Z + num(l, 10 + q * 4, 2) / 4; ring[q * 2] = x; ring[q * 2 + 1] = z;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
      }
      pieces.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0, yaw: 0, h: num(l, 1, 2) / 10, roof: 'f', wall: l[4]!, top: l[5]!, flags: INDEX[l.charCodeAt(6)]!, ring });
    } else if (l[0] === 'A') cover.push({ cls: l[1]!, w: 0, pts: points(l, 4, num(l, 2, 2)) });
    else if (l[0] === 'L') cover.push({ cls: 'r', w: num(l, 1, 1) / 2, pts: points(l, 4, num(l, 2, 2)) });
    else if (l[0] === 'H') hedges.push({ h: num(l, 1, 1) / 10, pts: points(l, 4, num(l, 2, 2)) });
    else if (l[0] === 'T') {
      const n = (l.length - 1) / 5; trees = new Float32Array(n * 4);
      for (let q = 0; q < n; q++) { const p = 1 + q * 5, xz = num(l, p, 3); trees[q * 4] = X + 480 + Math.floor(xz / 832) * 1.25; trees[q * 4 + 1] = Z + 480 + (xz % 832) * 1.25; trees[q * 4 + 2] = num(l, p + 3, 1) / 2; trees[q * 4 + 3] = num(l, p + 4, 1) / 5; }
    }
  }
  return { head, pieces, trees, cover, hedges };
}

/** A pitched or hipped roof's rise over its walls. */
export const riseOf = (p: Piece): number => p.roof === 'f' ? 0 : Math.min(5, p.d * 0.35);

/** The corners of a piece's footprint (or its outline). */
export function corners(p: Piece): number[] {
  if (p.ring) return Array.from(p.ring);
  const ux = Math.cos(p.yaw), uz = Math.sin(p.yaw), a = p.w / 2, b = p.d / 2;
  return [p.x - ux * a + uz * b, p.z - uz * a - ux * b, p.x + ux * a + uz * b, p.z + uz * a - ux * b, p.x + ux * a - uz * b, p.z + uz * a + ux * b, p.x - ux * a - uz * b, p.z - uz * a + ux * b];
}

// ---- drawing ----
/** The colours a piece's walls and roof take (tokens), by the tool's letters. */
function colours() {
  return {
    wall: { b: mapColor('bld-brick', '#a4553d'), d: mapColor('bld-brick-dark', '#7c4334'), u: mapColor('bld-buff', '#cdb488'), r: mapColor('bld-render', '#e6dfcf'), s: mapColor('bld-stone', '#bfa983'), c: mapColor('bld-concrete', '#b9b4aa'), g: mapColor('bld-glass', '#7f9fb8'), m: mapColor('bld-shed', '#9aa7b3') } as Record<string, THREE.Color>,
    top: { l: mapColor('bld-slate', '#545b69'), t: mapColor('bld-tile', '#93503f'), f: mapColor('bld-felt', '#7c7a80'), m: mapColor('bld-metal', '#8693a0') } as Record<string, THREE.Color>,
  };
}
const hash = (a: number, b: number) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };

/** The façades' kinds: 1 houses and terraces (a window a bay, a bay every 3.4 m, storeys of 2.8 m), 2 offices, flats and
 * mills (bands of wide windows), 3 glass (a curtain wall's grid), 4 sheds (cladding, no windows); 0 none. */
const FACADE: ({ across: number; storey: number } | null)[] = [null, { across: 3.4, storey: 2.8 }, { across: 2.4, storey: 3.4 }, { across: 1.6, storey: 3.6 }, { across: 0.9, storey: 99 }];
function facadeOf(p: Piece): number {
  if (p.wall === 'm' || (p.h < 10 && p.w * p.d > 1200 && p.wall !== 'b' && p.wall !== 'd')) return 4;
  if (p.wall === 'g') return 3;
  if (p.h > 11 || p.wall === 'c' || p.w * p.d > 900) return 2;
  return 1;
}
/** The buildings' material: vertex colours, and on the walls a façade drawn in the shader from the `facade` attribute
 * (windows, sills, cladding), fading to the wall's average where a bay is only a few pixels across, so nothing
 * shimmers far off. */
function facadeMaterial(): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const uniforms = { uGlass: { value: mapColor('bld-window', '#2c3540') }, uSky: { value: mapColor('bld-window-sky', '#8ea3b5') }, uFrame: { value: mapColor('bld-frame', '#e8e4da') } };
  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = 'attribute vec3 facade;\nvarying vec3 vFacade;\nvarying vec3 vFacadeW;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvFacade = facade;\nvFacadeW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = `varying vec3 vFacade; varying vec3 vFacadeW;
uniform vec3 uGlass; uniform vec3 uSky; uniform vec3 uFrame;
float fHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float fNoise(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(fHash(i), fHash(i + vec3(1,0,0)), f.x), mix(fHash(i + vec3(0,1,0)), fHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(fHash(i + vec3(0,0,1)), fHash(i + vec3(1,0,1)), f.x), mix(fHash(i + vec3(0,1,1)), fHash(i + vec3(1,1,1)), f.x), f.y), f.z); }
` + shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
{
  float kind = floor(vFacade.z + 0.5);
  // weathering: a soft mottle over every wall and roof, fading out where it would be under a pixel
  float fwW = length(fwidth(vFacadeW));
  float mottle = mix((fNoise(vFacadeW * 0.35) - 0.5) * 0.7 + (fNoise(vFacadeW * 1.7) - 0.5) * 0.3, 0.0, smoothstep(0.5, 3.0, fwW));
  diffuseColor.rgb *= 1.0 + mottle * 0.14;
  if (kind > 0.5) {
    // darker towards the foot of the wall (the ground's shade, the grime)
    diffuseColor.rgb *= mix(0.74, 1.0, smoothstep(0.0, 0.9, vFacade.y));
    vec2 c = vFacade.xy, f = fract(c), id = floor(c), fw = fwidth(c);
    float near = 1.0 - smoothstep(0.18, 0.45, max(fw.x, fw.y));
    float h = fract(sin(dot(id, vec2(12.9898, 78.233)) + kind * 4.13) * 43758.5453);
    vec3 glass = mix(uGlass, uSky, 0.15 + 0.45 * h * h);
    vec2 lo, hi;
    if (kind < 1.5) { lo = vec2(0.3, 0.32); hi = vec2(0.7, 0.8); }
    else if (kind < 2.5) { lo = vec2(0.1, 0.3); hi = vec2(0.9, 0.78); }
    else if (kind < 3.5) { lo = vec2(0.06, 0.08); hi = vec2(0.94, 0.94); }
    else { lo = vec2(0.45, 0.0); hi = vec2(0.55, 1.0); }
    vec2 e = max(fw, vec2(0.002));
    vec2 inside = smoothstep(lo - e, lo + e, f) - smoothstep(hi - e, hi + e, f);
    float win = inside.x * inside.y;
    vec3 wall = diffuseColor.rgb;
    if (kind > 3.5) {
      // cladding: a rib each bay, lit one side and shaded the other
      float rib = smoothstep(0.0, 0.18, f.x) * (1.0 - smoothstep(0.82, 1.0, f.x));
      diffuseColor.rgb = mix(wall * 0.93, wall * mix(0.8, 1.08, rib), near);
    } else {
      // a frame round each window, then the glass; a sill under houses' windows
      vec2 lo2 = lo + vec2(0.035, 0.03), hi2 = hi - vec2(0.035, 0.03);
      vec2 in2 = smoothstep(lo2 - e, lo2 + e, f) - smoothstep(hi2 - e, hi2 + e, f);
      vec3 framed = mix(mix(wall, uFrame, 0.75), glass, in2.x * in2.y);
      if (kind < 1.5) { float sill = (smoothstep(lo.y - 0.06 - e.y, lo.y - 0.06 + e.y, f.y) - smoothstep(lo.y - e.y, lo.y + e.y, f.y)) * inside.x; framed = mix(framed, uFrame * 0.9, sill * (1.0 - win)); win = max(win, sill); }
      float area = (hi.x - lo.x) * (hi.y - lo.y);
      vec3 far = mix(wall, glass, area * 0.55);
      diffuseColor.rgb = mix(far, mix(wall, framed, win), near);
    }
  }
}`);
  };
  mat.customProgramCacheKey = () => 'facade';
  return mat;
}

/** Vertices and triangles for one mesh's pieces, as they're added. */
class Builder {
  pos: number[] = []; col: number[] = []; idx: number[] = []; fac: number[] = [];
  /** A vertex; on a wall, where it is in the façade's grid of windows (across, up: whole numbers between cells) and the
   * façade's kind (FACADE), else 0. */
  private v(x: number, y: number, z: number, c: THREE.Color, fu = 0, fv = 0, kind = 0): number { this.pos.push(x, y, z); this.col.push(c.r, c.g, c.b); this.fac.push(fu, fv, kind); return this.pos.length / 3 - 1; }
  /** A triangle facing (hx, hy, hz). */
  private tri(a: number, b: number, c: number, hx: number, hy: number, hz: number): void {
    const P = this.pos, ax = P[a * 3]!, ay = P[a * 3 + 1]!, az = P[a * 3 + 2]!;
    const ux = P[b * 3]! - ax, uy = P[b * 3 + 1]! - ay, uz = P[b * 3 + 2]! - az, vx = P[c * 3]! - ax, vy = P[c * 3 + 1]! - ay, vz = P[c * 3 + 2]! - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * hx + ny * hy + nz * hz >= 0) this.idx.push(a, b, c); else this.idx.push(a, c, b);
  }
  /** Walls round a footprint (x, z pairs) from y0 to y1, and a flat top in `top`'s colour (unless it's roofed); the walls'
   * windows of a façade kind from `base` up (none for kind 0). */
  prism(cs: number[], y0: number, y1: number, wall: THREE.Color, top: THREE.Color | null, kind = 0, base = y0, parapet = 0): void {
    // a flat roof's parapet: the walls carried up past the roof, and their inner faces in a lighter coping
    if (parapet > 0 && top) { this.prism(cs, y0, y1 + parapet, wall, null, kind, base); this.prism(cs, y1, y1 + parapet, COPING.copy(wall).multiplyScalar(1.12), null, 0, y1, -1); this.top(cs, y1, top); return; }
    const inward = parapet < 0;
    const F = FACADE[kind], storeys = F ? Math.max(1, Math.round((y1 - base) / F.storey)) : 0, fv = (y: number) => F ? (y - base) / (y1 - base) * storeys : 0;
    const n = cs.length / 2; let mx = 0, mz = 0; for (let k = 0; k < n; k++) { mx += cs[k * 2]! / n; mz += cs[k * 2 + 1]! / n; }
    for (let k = 0; k < n; k++) {
      const q = (k + 1) % n, ex = cs[q * 2]! - cs[k * 2]!, ez = cs[q * 2 + 1]! - cs[k * 2 + 1]!;
      // each wall its own four vertices, so it's lit flat
      const L = Math.hypot(ex, ez), across = F && L > 2 ? Math.max(1, Math.round(L / F.across)) : 0, kd = across ? kind : 0;
      const a = this.v(cs[k * 2]!, y0, cs[k * 2 + 1]!, wall, 0, fv(y0), kd), b = this.v(cs[q * 2]!, y0, cs[q * 2 + 1]!, wall, across, fv(y0), kd);
      const c = this.v(cs[q * 2]!, y1, cs[q * 2 + 1]!, wall, across, fv(y1), kd), d = this.v(cs[k * 2]!, y1, cs[k * 2 + 1]!, wall, 0, fv(y1), kd);
      let hx = ez, hz = -ex; if (hx * ((cs[k * 2]! + cs[q * 2]!) / 2 - mx) + hz * ((cs[k * 2 + 1]! + cs[q * 2 + 1]!) / 2 - mz) < 0) { hx = -hx; hz = -hz; }
      if (inward) { hx = -hx; hz = -hz; }
      this.tri(a, b, c, hx, 0, hz); this.tri(a, c, d, hx, 0, hz);
    }
    if (top) this.top(cs, y1, top);
  }
  /** A flat top over a footprint at y. */
  private top(cs: number[], y1: number, top: THREE.Color): void {
    const n = cs.length / 2;
    const t: number[] = []; for (let k = 0; k < n; k++) t.push(this.v(cs[k * 2]!, y1, cs[k * 2 + 1]!, top));
    if (n === 4) { this.tri(t[0]!, t[1]!, t[2]!, 0, 1, 0); this.tri(t[0]!, t[2]!, t[3]!, 0, 1, 0); return; }
    const shape: THREE.Vector2[] = []; for (let k = 0; k < n; k++) shape.push(new THREE.Vector2(cs[k * 2]!, cs[k * 2 + 1]!));
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(shape, [])) this.tri(t[a!]!, t[b!]!, t[c!]!, 0, 1, 0);
  }
  /** A pitched or hipped roof on a rectangle's walls (top at y), its ridge along the long side. */
  roof(p: Piece, y: number, wall: THREE.Color, top: THREE.Color): void {
    const ux = Math.cos(p.yaw), uz = Math.sin(p.yaw), rise = riseOf(p), a = p.w / 2 + EAVE, b = p.d / 2 + EAVE, yr = y + rise;
    const ridge = p.roof === 'h' ? Math.max(0, p.w / 2 - p.d / 2) : p.w / 2;
    const at = (s: number, t: number, yy: number, c: THREE.Color) => this.v(p.x + ux * s - uz * t, yy, p.z + uz * s + ux * t, c);
    const ye = y - EAVE * rise / (p.d / 2);
    const nx = -uz, nz = ux;   // across, towards +t
    // each slope its own vertices, so it's lit flat
    const side = (sgn: number) => {
      const e0 = at(-a, sgn * b, ye, top), e1 = at(a, sgn * b, ye, top), r1 = at(p.roof === 'h' ? ridge : a, 0, yr, top), r0 = at(-(p.roof === 'h' ? ridge : a), 0, yr, top);
      this.tri(e0, e1, r1, sgn * nx, 1, sgn * nz); this.tri(e0, r1, r0, sgn * nx, 1, sgn * nz);
    };
    side(-1); side(1);
    if (p.roof === 'h') {
      for (const s of [-1, 1]) { const e0 = at(s * a, -b, ye, top), e1 = at(s * a, b, ye, top), r = at(s * ridge, 0, yr, top); this.tri(e0, e1, r, s * ux, 1, s * uz); }
      return;
    }
    // the gables: the walls carried up to the ridge
    for (const s of [-1, 1]) {
      const g0 = at(s * p.w / 2, -p.d / 2, y, wall), g1 = at(s * p.w / 2, p.d / 2, y, wall), g2 = at(s * p.w / 2, 0, yr - EAVE * 0.5, wall);
      this.tri(g0, g1, g2, s * ux, 0, s * uz);
    }
  }
  get empty(): boolean { return !this.idx.length; }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(Uint8Array.from(this.col, v => Math.round(v * 255)), 3, true));
    g.setAttribute('facade', new THREE.Float32BufferAttribute(this.fac, 3));
    g.setIndex(this.pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeVertexNormals(); g.computeBoundingSphere();
    return g;
  }
}

/** A piece as drawn: on its ground. */
interface Placed { p: Piece; cs: number[]; y0: number; y1: number }
/** A chunk of a square: its pieces, trees (TREE numbers each) and hedges (HEDGE numbers each), its far meshes, and its
 * meshes in full while the train's near. */
interface Chunk { x: number; z: number; list: Placed[]; trees: number[]; hedges: number[]; far: THREE.Object3D[]; full: THREE.Object3D[] | null }
interface Square { key: string; chunks: Chunk[] }
/** The trees as placed: x, ground y, z, height, spread, lightness. */
const TREE = 6;
/** The hedges as placed: x, z at each end, ground y at each end, height. */
const HEDGE = 7, HEDGE_STEP = 10, HEDGE_WIDTH = 1.3;

/** The real buildings, trees, hedges and cover, as the page draws them. */
export class BuildingsLayer {
  readonly group = new THREE.Group();
  readonly material = facadeMaterial();
  /** Leafy crowns, smooth and lit from above: a little darker underneath (crownMaterial). */
  private leaves = crownMaterial();
  private hedgeMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  /** A bare tree's crown: its branches near (branchGeometry), and round them a soft haze of twigs, see-through at its
   * edge and denser and darker to its middle (twigMaterial); far off only the haze, a soft blob. */
  private twigs = twigMaterial();
  private branch = new THREE.MeshLambertMaterial({ color: mapColor('branch', '#4e443d') });
  private branches = branchGeometry();
  private haze = smooth(new THREE.IcosahedronGeometry(1, 1), 0.06); private hazeFar = smooth(new THREE.IcosahedronGeometry(1, 0), 0.04);
  private bark = new THREE.MeshLambertMaterial({ color: mapColor('trunk', '#5e4636') });
  private crown = smooth(new THREE.IcosahedronGeometry(1, 1), 0.14); private plain = smooth(new THREE.IcosahedronGeometry(1, 0), 0.08);
  private cone = smooth(new THREE.ConeGeometry(1, 2, 8, 2), 0.08); private coneFar = smooth(new THREE.ConeGeometry(1, 2, 5, 1), 0);
  private trunk = (() => { const g = new THREE.CylinderGeometry(0.22, 0.32, 1, 5, 1, true); g.translate(0, 0.5, 0); return g; })();
  private leafA = mapColor('leaf', '#646f45'); private leafHedge = mapColor('leaf-hedge', '#3f5a36'); private leafEver = mapColor('leaf-ever', '#2e4632');
  private leafBare = mapColor('leaf-bare', '#7d7168'); private leafBronze = mapColor('leaf-bronze', '#88714f'); private leafRust = mapColor('leaf-rust', '#7d5a40');
  private col = colours();
  private squares = new Map<string, Square>();
  private skyline = new Map<string, THREE.Mesh | null>();
  private cover: Cover2 | null;
  private covers = new Map<string, Cover[]>();
  /** What was read and what was left out, for the checks. */
  readonly counts = { pieces: 0, left: 0, trees: 0, treesLeft: 0 };

  /** Points inside buildings the line draws itself (src/data/world/skip.json): a piece holding one isn't drawn. */
  private skip: [number, number][];
  constructor(private h: Heights, readonly keys: string[], terrainMaterial: THREE.MeshLambertMaterial | null, private low: boolean, origin: LatLon = { lat: 53.40545, lon: -2.163044 }) {
    this.group.name = 'buildings';
    this.skip = skipJson.skip.map(k => { const p = toXZ(k.lat, k.lon, origin); return [p.x, p.z] as [number, number]; });

    this.cover = terrainMaterial && typeof document !== 'undefined' && keys.length ? coverPatch(terrainMaterial, [...keys].sort()) : null;
  }
  has(key: string): boolean { return this.squares.has(key); }
  get loaded(): number { return this.squares.size; }

  /** A square's text, placed and drawn (its far meshes; the near chunks come with near()). */
  add(key: string, text: string): void {
    if (this.squares.has(key)) return;
    const sq = decodeWorld(key, text);
    if (!this.skyline.has(key)) this.addSkyline(key, sq);
    const by = new Map<string, Chunk>(), chunk = (x: number, z: number) => {
      const a = Math.floor(x / CHUNK), b = Math.floor(z / CHUNK), k = `${a},${b}`;
      let c = by.get(k); if (!c) { c = { x: (a + 0.5) * CHUNK, z: (b + 0.5) * CHUNK, list: [], trees: [], hedges: [], far: [], full: null }; by.set(k, c); } return c;
    };
    for (const q of this.placeBuildings(sq.pieces)) chunk(q.p.x, q.p.z).list.push(q);
    const trees = this.placeTrees(sq.trees);
    for (let k = 0; k < trees.length; k += TREE) chunk(trees[k]!, trees[k + 2]!).trees.push(...trees.slice(k, k + TREE));
    if (!this.low) { const hedges = this.placeHedges(sq.hedges); for (let k = 0; k < hedges.length; k += HEDGE) chunk((hedges[k]! + hedges[k + 2]!) / 2, (hedges[k + 1]! + hedges[k + 3]!) / 2).hedges.push(...hedges.slice(k, k + HEDGE)); }
    const chunks = [...by.values()];
    for (const c of chunks) {
      const big = c.list.filter(q => q.p.w * q.p.d >= SMALL || q.p.h >= 9 || !this.low);
      if (big.length) c.far.push(this.mesh(big, true, 'buildings-far'));
      const t = this.treeMeshes(c.trees, true); c.far.push(...t);
      for (const m of c.far) { m.visible = true; this.group.add(m); }
    }
    this.squares.set(key, { key, chunks });
    const sky = this.skyline.get(key); if (sky) sky.visible = false;
    this.paint(key, sq.cover);
  }
  /** Take a square away (its skyline stays). */
  drop(key: string): void {
    const sq = this.squares.get(key); if (!sq) return;
    for (const c of sq.chunks) for (const m of [...c.far, ...(c.full ?? [])]) this.dispose(m);
    this.squares.delete(key);
    const sky = this.skyline.get(key); if (sky) sky.visible = true;
  }
  /** Only the skyline of a square (its tall buildings as plain blocks), from its text, without placing the rest. */
  addSkyline(key: string, sq: WorldSquare): void {
    if (this.skyline.has(key)) return;
    const b = new Builder(), h = this.h;
    for (const p of sq.pieces) {
      if (p.h < TALL) continue;
      const cs = corners(p);
      if (this.skip.some(([x, z]) => inRing(cs, x, z))) continue; let lo = Infinity; for (let k = 0; k < cs.length; k += 2) lo = Math.min(lo, h.baseAt(cs[k]!, cs[k + 1]!));
      const c = WALL.copy(this.col.wall[p.wall] ?? this.col.wall.b!);
      b.prism(cs, lo - 1, lo + p.h + riseOf(p) * 0.5, c.offsetHSL(0, 0, hash(p.x, p.z) * 0.12 - 0.06), TOP.copy(this.col.top[p.top] ?? this.col.top.f!), facadeOf(p), lo);
    }
    if (b.empty) { this.skyline.set(key, null); return; }
    const m = new THREE.Mesh(b.geometry(), this.material); m.name = 'skyline'; m.matrixAutoUpdate = false; m.visible = !this.squares.has(key);
    this.group.add(m); this.skyline.set(key, m);
  }
  hasSkyline(key: string): boolean { return this.skyline.has(key); }

  /** Each loaded chunk in full within `reach` m of (x, z), as blocks further off; at most `budget` chunks built a call. */
  near(x: number, z: number, reach: number, budget = 2): void {
    let built = 0;
    for (const sq of this.squares.values()) for (const c of sq.chunks) {
      const d = Math.hypot(c.x - x, c.z - z) - CHUNK * 0.7;
      if (d < reach && !c.full) {
        if (built >= budget) continue;
        built++;
        c.full = [];
        if (c.list.length) c.full.push(this.mesh(c.list, false, 'buildings'));
        c.full.push(...this.treeMeshes(c.trees, false));
        const hg = this.hedgeMesh(c.hedges); if (hg) c.full.push(hg);
        for (const m of c.full) this.group.add(m);
      } else if (d > reach + 250 && c.full) { for (const m of c.full) this.dispose(m); c.full = null; }
      for (const m of c.far) m.visible = !c.full;
    }
    this.nearCover(x, z);
  }

  private dispose(m: THREE.Object3D): void {
    this.group.remove(m);
    if (m instanceof THREE.InstancedMesh) m.dispose(); else if (m instanceof THREE.Mesh) m.geometry.dispose();
  }

  /** A square's pieces, kept off the line, on their ground. */
  private placeBuildings(pieces: Piece[]): Placed[] {
    const h = this.h, out: Placed[] = [];
    for (const q of pieces) {
      const cs = corners(q), R = Math.hypot(q.w, q.d) / 2;
      if (this.skip.some(([x, z]) => Math.hypot(x - q.x, z - q.z) < R && inRing(cs, x, z))) { this.counts.left++; continue; }
      if (h.rail.distance(q.x, q.z) < R + RAIL_CLEAR && this.onLine(q, cs)) { this.counts.left++; continue; }
      let lo = Infinity, sum = 0;
      for (let k = 0; k < cs.length; k += 2) {
        const y = h.heightAt(cs[k]!, cs[k + 1]!); lo = Math.min(lo, y); sum += y;
        // and along each wall every WALL_STEP, so a big one over a dip reaches the ground
        const k2 = (k + 2) % cs.length, ex = cs[k2]! - cs[k]!, ez = cs[k2 + 1]! - cs[k + 1]!, n = Math.floor(Math.hypot(ex, ez) / WALL_STEP);
        for (let j = 1; j <= n; j++) lo = Math.min(lo, h.heightAt(cs[k]! + ex * j / (n + 1), cs[k + 1]! + ez * j / (n + 1)));
      }
      const base = (sum / (cs.length / 2) + h.heightAt(q.x, q.z)) / 2;
      out.push({ p: q, cs, y0: lo - 0.6, y1: base + q.h });
    }
    this.counts.pieces += out.length;
    return out;
  }
  /** Whether a piece's footprint comes within RAIL_CLEAR of the line: its middle, corners, and points along its walls. */
  private onLine(q: Piece, cs: number[]): boolean {
    const r = this.h.rail;
    if (r.distance(q.x, q.z) < RAIL_CLEAR) return true;
    for (let k = 0; k < cs.length; k += 2) {
      const k2 = (k + 2) % cs.length, ex = cs[k2]! - cs[k]!, ez = cs[k2 + 1]! - cs[k + 1]!, n = Math.max(1, Math.ceil(Math.hypot(ex, ez) / 4));
      for (let j = 0; j < n; j++) if (r.distance(cs[k]! + ex * j / n, cs[k + 1]! + ez * j / n) < RAIL_CLEAR) return true;
    }
    // the line through the middle of a big one
    return inRing(cs, ...this.nearestOnLine(q.x, q.z));
  }
  private nearestOnLine(x: number, z: number): [number, number] {
    // a step towards the line from (x, z), by the distance's gradient: close enough to tell if the line crosses the piece
    const r = this.h.rail, d = r.distance(x, z), e = 1, gx = (r.distance(x + e, z) - r.distance(x - e, z)) / 2, gz = (r.distance(x, z + e) - r.distance(x, z - e)) / 2, g = Math.hypot(gx, gz) || 1;
    return [x - gx / g * d, z - gz / g * d];
  }
  /** A square's trees, off the line, on their ground (TREE numbers each). */
  private placeTrees(trees: Float32Array): number[] {
    const h = this.h, all: number[] = [];
    for (let k = 0; k < trees.length; k += 4) {
      const x = trees[k]!, z = trees[k + 1]!, ht = trees[k + 2]!, r = trees[k + 3]!;
      if (h.rail.distance(x, z) < TREE_CLEAR + r * 0.5) { this.counts.treesLeft++; continue; }
      all.push(x, h.heightAt(x, z), z, ht, r, 0.82 + hash(z, x) * 0.3);
    }
    this.counts.trees += all.length / TREE;
    return all;
  }
  /** A square's hedges, in boxes of HEDGE_STEP m at most on their ground, off the line (HEDGE numbers each). */
  private placeHedges(hedges: Hedge[]): number[] {
    const h = this.h, all: number[] = [];
    for (const { h: ht, pts } of hedges) for (let q = 2; q < pts.length; q += 2) {
      const ax = pts[q - 2]!, az = pts[q - 1]!, bx = pts[q]!, bz = pts[q + 1]!, n = Math.ceil(Math.hypot(bx - ax, bz - az) / HEDGE_STEP);
      for (let k = 0; k < n; k++) {
        const x0 = ax + (bx - ax) * k / n, z0 = az + (bz - az) * k / n, x1 = ax + (bx - ax) * (k + 1) / n, z1 = az + (bz - az) * (k + 1) / n;
        if (h.rail.distance((x0 + x1) / 2, (z0 + z1) / 2) < TREE_CLEAR) continue;
        all.push(x0, z0, x1, z1, h.heightAt(x0, z0), h.heightAt(x1, z1), ht);
      }
    }
    return all;
  }

  /** Instanced crowns (broadleaves and conifers) and, near, trunks for a list of trees: in full, or plainer far off
   * (and on Low only the big ones). Late November: most broadleaves bare or bronze, a few still green, the conifers dark. */
  private treeMeshes(list: number[], far: boolean): THREE.InstancedMesh[] {
    const n = list.length / TREE, out: THREE.InstancedMesh[] = [];
    const broad: number[] = [], bare: number[] = [], conif: number[] = [];
    for (let k = 0; k < n; k++) {
      if (far && this.low && list[k * TREE + 4]! < BIG_TREE) continue;
      const x = list[k * TREE]!, z = list[k * TREE + 2]!;
      (hash(x * 1.3, z) < CONIFER ? conif : hash(x * 0.37, z * 0.53) < BARE ? bare : broad).push(k);
    }
    const crowns = (pick: number[], geo: THREE.BufferGeometry, conifer: boolean, mat: THREE.Material = this.leaves, colour = true) => {
      if (!pick.length) return;
      const im = new THREE.InstancedMesh(geo, mat, pick.length); im.name = far ? 'trees-far' : 'trees';
      pick.forEach((k, j) => {
        const b = k * TREE, x = list[b]!, z = list[b + 2]!, ht = list[b + 3]!, r = list[b + 4]!, w = hash(z * 0.7, x * 1.1);
        const ch = conifer ? Math.min(ht * 0.85, r * 3.2) : Math.min(ht * 0.8, r * 2.3), rr = conifer ? r * 0.75 : r * (0.9 + w * 0.25);
        V.set(x, list[b + 1]! + ht - (conifer ? ch * 0.5 : ch / 2), z); E.set(0, w * 6.28, 0); Q2.setFromEuler(E); S.set(rr, ch / 2, rr * (0.85 + hash(x, z * 0.3) * 0.3));
        M4.compose(V, Q2, S); im.setMatrixAt(j, M4);
        if (colour) im.setColorAt(j, WALL.copy(conifer ? this.leafEver : this.autumn(x, z)).multiplyScalar(list[b + 5]!));
      });
      im.receiveShadow = true; im.matrixAutoUpdate = false; im.computeBoundingSphere(); out.push(im);
      if (mat === this.twigs) im.renderOrder = 1;
    };
    crowns(broad, far ? this.plain : this.crown, false);
    if (!far) crowns(bare, this.branches, false, this.branch, false);
    crowns(bare, far ? this.hazeFar : this.haze, false, this.twigs);
    crowns(conif, far ? this.coneFar : this.cone, true);
    if (!far && n) {
      const tr = new THREE.InstancedMesh(this.trunk, this.bark, n); tr.name = 'trunks';
      for (let k = 0; k < n; k++) {
        const b = k * TREE, ht = list[b + 3]!, r = list[b + 4]!, conifer = hash(list[b]! * 1.3, list[b + 2]!) < CONIFER, ch = conifer ? Math.min(ht * 0.85, r * 3.2) : Math.min(ht * 0.8, r * 2.3);
        // a bare tree shows its trunk up into the crown
        V.set(list[b]!, list[b + 1]! - 0.3, list[b + 2]!); S.set(0.7 + r * 0.08, Math.max(1.5, ht - ch * (conifer ? 0.9 : 0.55)), 0.7 + r * 0.08); M4.compose(V, Q, S); tr.setMatrixAt(k, M4);
      }
      tr.matrixAutoUpdate = false; tr.computeBoundingSphere(); out.push(tr);
    }
    return out;
  }
  /** A broadleaf's colour in late November, by where it stands: bare twigs, bronze, rust, or still green. */
  private autumn(x: number, z: number): THREE.Color {
    const w = hash(x * 0.37, z * 0.53);
    return w < BARE ? this.leafBare : w < 0.7 ? this.leafBronze : w < 0.84 ? this.leafRust : this.leafA;
  }
  private hedgeMesh(list: number[]): THREE.Mesh | null {
    if (!list.length) return null;
    const b = new Builder(), w = HEDGE_WIDTH / 2;
    for (let k = 0; k < list.length; k += HEDGE) {
      const ax = list[k]!, az = list[k + 1]!, bx = list[k + 2]!, bz = list[k + 3]!, L = Math.hypot(bx - ax, bz - az) || 1, nx = -(bz - az) / L * w, nz = (bx - ax) / L * w;
      const ya = list[k + 4]!, yb = list[k + 5]!;
      // privet, holly and laurel stay green; hawthorn and beech hedges have turned
      const c = WALL.copy(hash(ax * 0.11, az * 0.13) < 0.55 ? this.leafHedge : this.leafBronze).multiplyScalar(0.85 + hash(az, ax) * 0.2);
      b.prism([ax + nx, az + nz, bx + nx, bz + nz, bx - nx, bz - nz, ax - nx, az - nz], Math.min(ya, yb) - 0.3, (ya + yb) / 2 + list[k + 6]!, c, c);
    }
    const m = new THREE.Mesh(b.geometry(), this.hedgeMat); m.name = 'hedges'; m.matrixAutoUpdate = false; return m;
  }
  /** A mesh of pieces, in full or as blocks. */
  private mesh(list: Placed[], blocks: boolean, name: string): THREE.Mesh {
    const b = new Builder();
    for (const q of list) {
      const p = q.p, k = hash(p.x, p.z) * 0.16 - 0.08;
      // each building its own brick, render or stone: a little warmer or cooler, richer or duller, lighter or darker
      const kh = hash(p.z, p.x) * 0.03 - 0.015, ks = hash(p.x + 7, p.z) * 0.14 - 0.07;
      const wall = WALL.copy(this.col.wall[p.wall] ?? this.col.wall.b!).offsetHSL(kh, ks, k), top = TOP.copy(this.col.top[p.top] ?? this.col.top.f!).offsetHSL(0, ks * 0.3, k * 0.6);
      const kind = facadeOf(p), base = q.y0 + 0.6;
      if (blocks) b.prism(q.cs, q.y0, q.y1 + riseOf(p) * 0.5, wall, top, kind, base);
      else if (p.roof === 'f' || p.ring) b.prism(q.cs, q.y0, q.y1, wall, top, kind, base, kind === 4 ? 0.3 : p.h > 8 ? 0.8 : 0.45);
      else { b.prism(q.cs, q.y0, q.y1, wall, null, kind, base); b.roof(p, q.y1, wall, top); }
    }
    const m = new THREE.Mesh(b.geometry(), this.material); m.name = name; m.receiveShadow = true; m.castShadow = !blocks && !this.low; m.matrixAutoUpdate = false;
    return m;
  }

  // ---- the ground's cover ----
  /** Paint a square's cover as it comes in: its far layer, and its near layer if it has one. */
  private paint(key: string, list: Cover[]): void {
    const C = this.cover, far = C?.far.get(key); if (!C || far === undefined) return;
    this.covers.set(key, list);
    const big = this.drawCover(key, list); if (!big) return;
    const g = C.small.getContext('2d', { willReadFrequently: true }); if (!g) return;
    g.clearRect(0, 0, FAR_PX, FAR_PX); g.drawImage(C.canvas, 0, 0, FAR_PX, FAR_PX);
    (C.farTex.image.data as Uint8Array).set(g.getImageData(0, 0, FAR_PX, FAR_PX).data, far * FAR_PX * FAR_PX * 4);
    C.farTex.needsUpdate = true; C.mark(key, 'far', far);
    const near = C.nearOf.get(key); if (near !== undefined) this.toNear(key, near, big);
  }
  /** The squares nearest the train get a near layer, the farthest of those that have one giving it up; up to `budget`
   * painted a call. */
  private nearCover(x: number, z: number, budget = 3): void {
    const C = this.cover; if (!C) return;
    const dist = (k: string) => { const [i, j] = k.split('_').map(Number) as [number, number]; return Math.hypot((i + 0.5) * SQUARE - x, (j + 0.5) * SQUARE - z); };
    const want = [...this.covers.keys()].filter(k => this.squares.has(k)).map(k => [k, dist(k)] as const).filter(([, d]) => d < COVER_REACH).sort((a, b) => a[1] - b[1]).slice(0, COVER_NEAR).map(([k]) => k);
    const wanted = new Set(want);
    for (const key of want) {
      if (C.nearOf.has(key)) continue;
      let layer = C.owner.indexOf(null);
      if (layer < 0) {
        let worst = -1, d = -1;
        C.owner.forEach((k, l) => { if (k && !wanted.has(k)) { const dk = dist(k); if (dk > d) { d = dk; worst = l; } } });
        if (worst < 0) break;
        const old = C.owner[worst]!; C.nearOf.delete(old); C.mark(old, 'near', -1); layer = worst;
      }
      const big = this.drawCover(key, this.covers.get(key)!); if (!big) break;
      C.owner[layer] = key; C.nearOf.set(key, layer); this.toNear(key, layer, big); console.log("DBGNEAR", key, layer);
      if (--budget <= 0) break;
    }
  }
  private toNear(key: string, layer: number, img: ImageData): void {
    const C = this.cover!;
    (C.nearTex.image.data as Uint8Array).set(img.data, layer * COVER_PX * COVER_PX * 4);
    C.nearTex.needsUpdate = true; C.mark(key, 'near', layer);
  }
  /** A square's cover drawn at COVER_PX across: each area, then each street. */
  private drawCover(key: string, list: Cover[]): ImageData | null {
    const C = this.cover!, g = C.canvas.getContext('2d', { willReadFrequently: true }); if (!g) return null;
    const [i, j] = key.split('_').map(Number) as [number, number], X = i * SQUARE, Z = j * SQUARE, k = COVER_PX / SQUARE;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, COVER_PX, COVER_PX); g.setTransform(k, 0, 0, k, -X * k, -Z * k);
    g.lineCap = 'round'; g.lineJoin = 'round';
    const trace = (pts: Float32Array) => { g.beginPath(); for (let q = 0; q < pts.length; q += 2) { const x = pts[q]!, z = pts[q + 1]!; if (q) g.lineTo(x, z); else g.moveTo(x, z); } };
    const k2 = k;
    // the areas, the big first; water with a bank of reeds and scrub round it, every area with a darker edge
    for (const c of list) {
      if (c.cls === 'r') continue;
      const colour = C.colours[c.cls]; if (!colour) continue;
      trace(c.pts); g.closePath();
      if (c.cls === 'a') { g.strokeStyle = C.colours.k!; g.lineWidth = 7; g.stroke(); }
      g.fillStyle = colour; g.fill();
      g.strokeStyle = c.cls === 'a' ? 'rgba(20,30,20,0.45)' : 'rgba(0,0,0,0.2)'; g.lineWidth = c.cls === 'a' ? 1.2 : 2; g.stroke();
    }
    // the streets, in layers so junctions join: a dark edge, the pavements, the carriageways, then the markings
    const streets = list.filter(c => c.cls === 'r');
    for (const [style, extra] of [['rgba(0,0,0,0.16)', 4.3], [C.colours.v!, 3.5], [C.colours.r!, 0]] as const) {
      g.strokeStyle = style;
      for (const c of streets) { trace(c.pts); g.lineWidth = c.w + extra; g.stroke(); }
    }
    g.strokeStyle = C.colours.m!; g.lineWidth = Math.max(0.35, 0.7 / k2 / 2);
    for (const c of streets) {
      if (c.w >= 16) {
        // a dual carriageway or motorway: edge lines, the lanes' dashes each side, the central reservation
        g.setLineDash([]); g.globalAlpha = 0.85;
        for (const o of [-(c.w / 2 - 0.9), c.w / 2 - 0.9]) { trace(offset(c.pts, o)); g.stroke(); }
        g.setLineDash([3, 6]); g.globalAlpha = 0.7;
        for (const o of [-c.w / 4 - 0.4, c.w / 4 + 0.4]) { trace(offset(c.pts, o)); g.stroke(); }
        g.setLineDash([]); g.globalAlpha = 1; g.strokeStyle = C.colours.k!; const lw = g.lineWidth; g.lineWidth = 1.6; trace(c.pts); g.stroke(); g.lineWidth = lw; g.strokeStyle = C.colours.m!;
      } else if (c.w >= 10) {
        g.setLineDash([3, 6]); g.globalAlpha = 0.7; trace(c.pts); g.stroke();
      }
    }
    g.setLineDash([]); g.globalAlpha = 1;
    g.setTransform(1, 0, 0, 1, 0, 0);
    return g.getImageData(0, 0, COVER_PX, COVER_PX);
  }

  /** Every placed piece in the loaded squares (the checks and tests). */
  placed(): Placed[] { return [...this.squares.values()].flatMap(s => s.chunks.flatMap(c => c.list)); }
}

/** A line of x, z pairs moved o m to its right (each point along the average of its segments' normals). */
function offset(pts: Float32Array, o: number): Float32Array {
  const n = pts.length / 2, out = new Float32Array(pts.length);
  for (let q = 0; q < n; q++) {
    const a = Math.max(0, q - 1), b = Math.min(n - 1, q + 1), dx = pts[b * 2]! - pts[a * 2]!, dz = pts[b * 2 + 1]! - pts[a * 2 + 1]!, L = Math.hypot(dx, dz) || 1;
    out[q * 2] = pts[q * 2]! - dz / L * o; out[q * 2 + 1] = pts[q * 2 + 1]! + dx / L * o;
  }
  return out;
}

/** Whether (x, z) is inside a ring of x, z pairs. */
function inRing(cs: number[], x: number, z: number): boolean {
  let k = false;
  for (let a = 0, b = cs.length - 2; a < cs.length; b = a, a += 2) { const ax = cs[a]!, az = cs[a + 1]!, bx = cs[b]!, bz = cs[b + 1]!; if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) k = !k; }
  return k;
}

// ---- the ground's cover, in the terrain's material ----
/** A near square's cover is painted this many pixels across (2 m each), a far one's FAR_PX (8 m each). */
const COVER_PX = 512, FAR_PX = 128;
/** How many squares have their cover at COVER_PX at once (the nearest, within COVER_REACH of the train). */
const COVER_NEAR = 9, COVER_REACH = 1800;
interface Cover2 {
  nearTex: THREE.DataArrayTexture; farTex: THREE.DataArrayTexture; far: Map<string, number>; nearOf: Map<string, number>; owner: (string | null)[];
  mark: (key: string, tier: 'near' | 'far', layer: number) => void; canvas: HTMLCanvasElement; small: HTMLCanvasElement; colours: Record<string, string>;
}
/** Give the terrain's material the ground's cover: two texture arrays (every square's far layer, and COVER_NEAR near
 * layers), and a small index texture saying which layers each square has (red the near layer, green the far, blue once
 * its far layer is painted, alpha while it has a near one); the cover's colour mixed into the ground's where it's painted. */
function coverPatch(mat: THREE.MeshLambertMaterial, keys: string[]): Cover2 {
  const n = keys.length, layers = (px: number, k: number) => {
    const t = new THREE.DataArrayTexture(new Uint8Array(px * px * 4 * k), px, px, k);
    // painted in sRGB, read back linear like every other colour
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t;
  };
  const nearTex = layers(COVER_PX, COVER_NEAR), farTex = layers(FAR_PX, n);
  const ij = keys.map(k => k.split('_').map(Number) as [number, number]);
  const i0 = Math.min(...ij.map(p => p[0])), j0 = Math.min(...ij.map(p => p[1])), w = Math.max(...ij.map(p => p[0])) - i0 + 1, h = Math.max(...ij.map(p => p[1])) - j0 + 1;
  const idx = new Uint8Array(w * h * 4), far = new Map<string, number>(), cell = new Map<string, number>();
  ij.forEach(([i, j], k) => { cell.set(keys[k]!, ((j - j0) * w + (i - i0)) * 4); far.set(keys[k]!, k); });
  const index = new THREE.DataTexture(idx, w, h); index.needsUpdate = true;
  const mark = (key: string, tier: 'near' | 'far', layer: number) => {
    const a = cell.get(key); if (a === undefined) return;
    if (tier === 'far') { idx[a + 1] = layer; idx[a + 2] = 255; } else { idx[a] = Math.max(0, layer); idx[a + 3] = layer < 0 ? 0 : 255; }
    index.needsUpdate = true;
  };
  const key = (name: string, fallback: string) => ({ value: mapColor(name, fallback).clone().convertLinearToSRGB() });
  const uniforms = {
    uCover: { value: nearTex }, uCoverFar: { value: farTex }, uCoverIdx: { value: index }, uCoverGrid: { value: new THREE.Vector4(i0, j0, w, h) },
    uKeyWater: key('cover-water', '#3c5464'), uKeyYard: key('cover-yard', '#6d6b65'), uKeyCar: key('cover-car', '#5a5a57'), uKeyRoad: key('cover-street', '#4a4a48'), uKeyPave: key('cover-pave', '#7a7871'),
    uWater: { value: mapColor('cover-water', '#3c5464') }, uWaterSky: { value: mapColor('water-sky', '#7d93a8') },
  };
  const prev = mat.onBeforeCompile.bind(mat), prevKey = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (shader, r) => {
    prev(shader, r);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = 'varying vec2 vCoverXZ;\n' + shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvCoverXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
    shader.fragmentShader = `varying vec2 vCoverXZ;
uniform highp sampler2DArray uCover; uniform highp sampler2DArray uCoverFar; uniform sampler2D uCoverIdx; uniform vec4 uCoverGrid;
uniform vec3 uWater; uniform vec3 uKeyWater; uniform vec3 uKeyYard; uniform vec3 uKeyCar; uniform vec3 uKeyRoad; uniform vec3 uKeyPave; uniform vec3 uWaterSky;
float cKey(vec3 a, vec3 b) { return 1.0 - smoothstep(0.025, 0.07, distance(a, b)); }
float cHash(vec2 p) { return fract(sin(dot(p, vec2(269.5, 183.3))) * 43758.5453); }
float cNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(cHash(i), cHash(i + vec2(1.0, 0.0)), f.x), mix(cHash(i + vec2(0.0, 1.0)), cHash(i + vec2(1.0, 1.0)), f.x), f.y); }
` + shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
{
  vec2 sq = floor(vCoverXZ / ${SQUARE.toFixed(1)}) - uCoverGrid.xy;
  if (sq.x >= 0.0 && sq.y >= 0.0 && sq.x < uCoverGrid.z && sq.y < uCoverGrid.w) {
    vec4 at = texture2D(uCoverIdx, (sq + 0.5) / uCoverGrid.zw);
    if (at.b > 0.5) {
      vec2 uv = fract(vCoverXZ / ${SQUARE.toFixed(1)});
      vec4 cov = at.a > 0.5 ? texture(uCover, vec3(uv, floor(at.r * 255.0 + 0.5))) : texture(uCoverFar, vec3(uv, floor(at.g * 255.0 + 0.5)));
      diffuseColor.rgb = mix(diffuseColor.rgb, cov.rgb, cov.a * 0.92); if (at.a > 0.5) diffuseColor.r += 0.4; // DBGTINT
      // what the cover is, by its colour (soft at the edges, where the colours blend): each paved kind its own texture
      vec3 c = pow(cov.rgb, vec3(1.0 / 2.2));
      float wW = cKey(c, uKeyWater) * cov.a, wY = cKey(c, uKeyYard) * cov.a, wC = cKey(c, uKeyCar) * cov.a, wR = cKey(c, uKeyRoad) * cov.a, wP = cKey(c, uKeyPave) * cov.a;
      vec2 p = vCoverXZ; float fw = length(fwidth(p)), nearF = 1.0 - smoothstep(0.6, 3.0, fw);
      // yards: a patchwork of concrete and tarmac, and the joints between slabs
      vec2 sl = abs(fract(p / 4.0) - 0.5);
      float joint = smoothstep(0.44, 0.49, max(sl.x, sl.y)) * (1.0 - smoothstep(0.15, 0.5, fw));
      diffuseColor.rgb *= 1.0 + wY * (cNoise(p / 9.0) - 0.5) * 0.35 - wY * joint * 0.12;
      // car parks and roads: tarmac, patched and stained
      diffuseColor.rgb *= 1.0 + (wC + wR) * (cNoise(p / 3.0) - 0.5) * 0.22 * (0.5 + 0.5 * nearF) + wC * (cNoise(p / 11.0) - 0.5) * 0.2;
      // paving: slabs a touch lighter and darker
      diffuseColor.rgb *= 1.0 + wP * (cNoise(p / 1.2) - 0.5) * 0.18 * nearF;
      // water: dark, and the sky in it (towards the horizon more than looking down), rippled
      diffuseColor.rgb = mix(diffuseColor.rgb, uWater * 0.6, wW);
      gWater = wW; gPaved = clamp(wY + wC + wR + wP, 0.0, 1.0);
    }
  }
}`).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
if (gWater > 0.01) {
  vec3 up = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), toEye = normalize(vViewPosition);
  float ripple = cNoise(vCoverXZ * vec2(0.35, 1.4)) * 0.6 + cNoise(vCoverXZ * vec2(1.6, 0.5)) * 0.4;
  float fres = 0.12 + 0.75 * pow(1.0 - clamp(dot(up, toEye), 0.0, 1.0), 3.0);
  totalEmissiveRadiance += uWaterSky * gWater * fres * (0.75 + 0.5 * ripple);
}`);
  };
  mat.customProgramCacheKey = () => prevKey() + '|cover';
  mat.needsUpdate = true;
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = COVER_PX;
  const small = document.createElement('canvas'); small.width = small.height = FAR_PX;
  const hex = (c: THREE.Color) => '#' + c.getHexString();
  const colours: Record<string, string> = {
    p: hex(mapColor('cover-park', '#5b7e44')), h: hex(mapColor('cover-pitch', '#628b48')), f: hex(mapColor('cover-field', '#76884b')), w: hex(mapColor('cover-wood', '#36553a')),
    s: hex(mapColor('cover-scrub', '#5c7142')), a: hex(mapColor('cover-water', '#3c5464')), y: hex(mapColor('cover-yard', '#827f77')), c: hex(mapColor('cover-car', '#6c6b67')),
    b: hex(mapColor('cover-bare', '#6b6c56')), e: hex(mapColor('cover-field', '#76884b')), g: hex(mapColor('cover-allot', '#557940')), r: hex(mapColor('cover-street', '#555552')), v: hex(mapColor('cover-pave', '#8a877f')), k: hex(mapColor('cover-bank', '#3c4a33')), m: hex(mapColor('cover-marking', '#d8d6cc')),
  };
  return { nearTex, farTex, far, nearOf: new Map(), owner: new Array<string | null>(COVER_NEAR).fill(null), mark, canvas, small, colours };
}

const E = new THREE.Euler(), Q2 = new THREE.Quaternion();
/** Leafy crowns: smooth, lit from above, darker underneath and in towards the trunk. */
function crownMaterial(): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  mat.onBeforeCompile = shader => {
    shader.vertexShader = 'varying float vCrownY;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvCrownY = position.y;');
    shader.fragmentShader = 'varying float vCrownY;\n' + shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= mix(0.62, 1.06, smoothstep(-0.9, 0.8, vCrownY));');
  };
  mat.customProgramCacheKey = () => 'crown';
  return mat;
}
/** A bare crown's haze of twigs: see-through at its rim, denser and darker to its middle, no pattern to shimmer. */
function twigMaterial(): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, depthWrite: false });
  mat.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  float facing = abs(dot(normal, normalize(vViewPosition)));
  diffuseColor.a = 0.6 * smoothstep(0.05, 0.85, facing);
  diffuseColor.rgb *= mix(1.05, 0.72, facing);
}`);
  };
  mat.customProgramCacheKey = () => 'twigs';
  return mat;
}
/** A bare tree's branches, in a crown's unit sphere: the trunk carried up, six limbs out and up, and a shorter one off
 * each; tapered, four-sided, open-ended. */
function branchGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [], up = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion(), dir = new THREE.Vector3();
  const limb = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, r0: number, r1: number) => {
    dir.set(x1 - x0, y1 - y0, z1 - z0); const L = dir.length(); dir.normalize();
    const g = new THREE.CylinderGeometry(r1, r0, L, 4, 1, true); g.translate(0, L / 2, 0); q.setFromUnitVectors(up, dir); g.applyQuaternion(q); g.translate(x0, y0, z0);
    parts.push(g.toNonIndexed());
  };
  limb(0, -1.1, 0, 0, 0.55, 0, 0.09, 0.03);
  for (let k = 0; k < 6; k++) {
    const a = k / 6 * Math.PI * 2 + hash(k, 3) * 0.6, y0 = -0.75 + k * 0.12, out = 0.78 + hash(k, 5) * 0.15, y1 = 0.1 + hash(k, 7) * 0.55;
    const x1 = Math.cos(a) * out, z1 = Math.sin(a) * out;
    limb(0, y0, 0, x1, y1, z1, 0.055, 0.012);
    const mx = x1 * 0.5, my = (y0 + y1) / 2, mz = z1 * 0.5, b = a + (hash(k, 9) - 0.5) * 1.6;
    limb(mx, my, mz, mx + Math.cos(b) * 0.4, my + 0.4, mz + Math.sin(b) * 0.4, 0.025, 0.008);
  }
  const g = mergeGeometries(parts)!; g.computeVertexNormals(); return g;
}
/** A crown's geometry made a little lumpy, each vertex pushed in or out the same for every copy, with its normals left
 * pointing out from the middle, so it's lit smooth and round. */
function smooth(g: THREE.BufferGeometry, amount: number): THREE.BufferGeometry {
  const p = g.attributes.position as THREE.BufferAttribute, n = new Float32Array(p.count * 3);
  for (let k = 0; k < p.count; k++) {
    const x = p.getX(k), y = p.getY(k), z = p.getZ(k), L = Math.hypot(x, y * 0.8, z) || 1, f = 1 + (hash(Math.round(x * 100), Math.round(z * 100) + Math.round(y * 37)) - 0.5) * 2 * amount;
    n[k * 3] = x / L; n[k * 3 + 1] = y * 0.8 / L; n[k * 3 + 2] = z / L; p.setXYZ(k, x * f, y * f, z * f);
  }
  g.setAttribute('normal', new THREE.BufferAttribute(n, 3)); return g;
}
const WALL = new THREE.Color(), TOP = new THREE.Color(), COPING = new THREE.Color(), M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), S = new THREE.Vector3();
