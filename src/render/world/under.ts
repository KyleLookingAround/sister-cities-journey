// What passes under the line, drawn as itself where the player sees it close (by rule, every line): the ground's cover
// is painted at about a metre a pixel, enough from the window but a blur from Outside under a viaduct or beside a
// bridge, where a road's lanes and a river's surface are right in view. So, in each world square, wherever a street
// passes under the line (within CROSS m of it, the rail at least DROP m over it: under a viaduct or a bridge), the street,
// as far as REACH m either side, is a surface of its own laid on the ground: its carriageway at its mapped width, the
// edge lines and the lane or centre lines dashed as Britain's are, kerbed pavements each side of an ordinary road (a
// motorway's or a dual carriageway's width has none). And wherever water (OSM's river areas) lies there, a level
// water surface at the river's lowest bank level, so a river reads as flat water between its banks, not the ground's
// bumps painted blue. Laid once the square's fine ground is in (the buildings layer places a square then), a few
// hundred triangles a square that has any, up to two meshes (the roads with their pavements and paint, the water),
// none where there's nothing.
// And every street near the line, wherever it goes (within NEAR m: what the window and the Outside views look at), the
// same way, so a road reads as a road close to and not as the cover's blur: its line smoothed (the map's corners cut,
// Chaikin's way), the centre dashes by the country's rule (BuildStyle.roads; Britain's where no pack says), none on a
// one-way street, kerbed pavements only in a town (where its square's streets are dense), a bare edge in the country.
import * as THREE from 'three';
import { mapColor } from '../palette.ts';
import { waterSurface, weathered } from '../materials.ts';
import type { Cover } from './tiles.ts';

/** m from the line a street or water is drawn as itself, and how far the rail must stand over it. */
const REACH = 70, DROP = 4.5;
/** m from the line a street must come to count as passing under it (not one running beside an embankment). */
const CROSS = 10;
/** m between the samples along a street. */
const STEP = 3;
/** m from the line every street is drawn as itself; m between its samples there (coarser: there are many more). */
const NEAR = 110, NEAR_STEP = 5;
/** m at most between a near street's samples where it runs straight and level. */
const THIN_MAX = 20;
/** km of street in a square's km² above which it's a town (pavements and kerbs). */
const TOWN_KM = 6;

interface Ground { heightAt(x: number, z: number): number; rail: { distance(x: number, z: number): number; level(x: number, z: number): number } }

let mats: { road: THREE.MeshLambertMaterial; water: THREE.MeshLambertMaterial; tint: { road: THREE.Color; pave: THREE.Color; paint: THREE.Color } } | null = null;
function materials(): NonNullable<typeof mats> {
  if (mats) return mats;
  // (both sides: flat surfaces seen from above, and a kerb's face from either way)
  const off = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, side: THREE.DoubleSide };
  return mats = {
    // the carriageways, the pavements and the paint in one draw: each its colour per vertex over the asphalt's speckle
    road: weathered(new THREE.MeshLambertMaterial({ vertexColors: true, map: asphaltTex(), ...off })),
    // (the cover's water look, docs/ART.md: no sun's highlight, which washed the Mersey white at a low sun)
    water: waterSurface(off),
    tint: { road: mapColor('cover-street', '#555552'), pave: mapColor('street-pavement', '#9b968c'), paint: mapColor('cover-marking', '#d8d6cc') },
  };
}

/** The square's streets and water under the line, as meshes (none if it has none there). */
export function underLine(cover: Cover[], h: Ground, roads?: { centre: [number, number]; edge: boolean }): THREE.Mesh[] {
  const under = (x: number, z: number) => h.rail.distance(x, z) < REACH && h.rail.level(x, z) - h.heightAt(x, z) > DROP;
  const near = (x: number, z: number) => h.rail.distance(x, z) < NEAR;
  const m = materials(), S = new Geo(m.tint.road), V = S.as(m.tint.pave), P = S.as(m.tint.paint, 0.02), W = new Geo(m.tint.road);
  let km = 0; for (const c of cover) if (c.cls === 'r') for (let q = 2; q < c.pts.length; q += 2) km += Math.hypot(c.pts[q]! - c.pts[q - 2]!, c.pts[q + 1]! - c.pts[q - 1]!) / 1000;
  const style = { town: km > TOWN_KM, centre: roads?.centre ?? [3, 6] as [number, number] };
  for (const c of cover) {
    if (c.cls === 'r') street(c, (x, z) => under(x, z) || near(x, z), h, S, V, P, style, under);
    else if (c.cls === 'a') water(c, under, h, W);
  }
  const out: THREE.Mesh[] = [];
  const add = (g: Geo, mat: THREE.Material, name: string) => { const mesh = g.mesh(mat, name); if (mesh) out.push(mesh); };
  add(S, m.road, 'under-streets'); add(W, m.water, 'under-water');
  return out;
}

/** A street's runs under the line: the carriageway (uv: across in m, along in m), its pavements, and its paint. */
function street(c: Cover, under: (x: number, z: number) => boolean, h: Ground, S: Geo, V: Geo, P: Geo, style: { town: boolean; centre: [number, number] }, below: (x: number, z: number) => boolean): void {
  // (a street whose whole box is out of reach is passed over unsmoothed: one distance read, not one each 5 m)
  { let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let q = 0; q < c.pts.length; q += 2) { const x = c.pts[q]!, z = c.pts[q + 1]!; if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
    if (h.rail.distance((x0 + x1) / 2, (z0 + z1) / 2) > Math.max(NEAR, REACH) + Math.hypot(x1 - x0, z1 - z0) / 2) return; }
  // (passing under the line: the fine steps; else NEAR_STEP)
  const sm = smooth(c.pts), coarse = resample(sm, NEAR_STEP); let crosses = false;
  for (let i = 0; i < coarse.length / 2 && !crosses; i++) { const x = coarse[i * 2]!, z = coarse[i * 2 + 1]!; crosses = h.rail.distance(x, z) < CROSS && below(x, z); }
  const pts = crosses ? resample(sm, STEP) : thin(coarse, h), n = pts.length / 2; if (n < 2) return;
  const keep = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (under(pts[i * 2]!, pts[i * 2 + 1]!)) for (let k = Math.max(0, i - 2); k <= Math.min(n - 1, i + 2); k++) keep[k] = 1;
  const w = Math.max(4, c.w), half = w / 2, wide = w >= 13, kerb = 0.12, pave = wide || !style.town ? 0 : 2, [dm, dg] = style.centre;
  let i = 0;
  while (i < n) {
    if (!keep[i]) { i++; continue; }
    let j = i; while (j + 1 < n && keep[j + 1]) j++;
    if (j > i) {
      const ys: number[] = [], nx: number[] = [], nz: number[] = [];
      for (let k = i; k <= j; k++) {
        const a = Math.max(i, k - 1), b = Math.min(j, k + 1), dx = pts[b * 2]! - pts[a * 2]!, dz = pts[b * 2 + 1]! - pts[a * 2 + 1]!, L = Math.hypot(dx, dz) || 1;
        nx.push(-dz / L); nz.push(dx / L);
        const x = pts[k * 2]!, z = pts[k * 2 + 1]!;
        ys.push(h.heightAt(x, z));
      }
      // each point on the ground under it, a little over it (the terrain is drawn from the same heights)
      const at = (k: number, o: number, up = 0): [number, number, number] => { const x = pts[(i + k) * 2]! + nx[k]! * o, z = pts[(i + k) * 2 + 1]! + nz[k]! * o; return [x, (o ? h.heightAt(x, z) : ys[k]!) + 0.14 + up, z]; };
      let run = 0;
      for (let k = 0; k + 1 <= j - i; k++) {
        const seg = Math.hypot(pts[(i + k + 1) * 2]! - pts[(i + k) * 2]!, pts[(i + k + 1) * 2 + 1]! - pts[(i + k) * 2 + 1]!);
        S.quad(at(k, -half), at(k, half), at(k + 1, half), at(k + 1, -half), [-half, run], [half, run], [half, run + seg], [-half, run + seg]);
        if (pave) for (const s of [-1, 1]) {
          // the kerb's face and the pavement on top, a little above the road
          V.quad(at(k, s * half), at(k, s * half, kerb), at(k + 1, s * half, kerb), at(k + 1, s * half), [s * half, run], [s * half, run], [s * half, run + seg], [s * half, run + seg], s > 0);
          V.quad(at(k, s * half, kerb), at(k, s * (half + pave), kerb), at(k + 1, s * (half + pave), kerb), at(k + 1, s * half, kerb), [9, run], [9, run], [9, run + seg], [9, run + seg], s > 0);
        }
        // the paint: edge lines solid (not in a town, where the kerb is the edge), lane lines dashed (3 m in 9 m), a centre line on a two-way road
        const lines: [number, boolean][] = pave ? [] : [[-half + 0.35, false], [half - 0.35, false]];
        if (wide) { const lanes = Math.max(2, Math.round((w - 1) / 3.6)); for (let q = 1; q < lanes; q++) lines.push([-half + (w * q) / lanes, true]); }
        else if (!c.ow && w >= 6) lines.push([0, true]);
        for (const [o, dash] of lines) {
          const t0 = run, t1 = run + seg, P2 = dm + dg;
          if (dash) { for (let d = Math.ceil(t0 / P2) * P2; d < t1; d += P2) { const a = (d - t0) / seg, b = Math.min(1, (d + dm - t0) / seg); paint(P, at(k, o), at(k + 1, o), a, b, 0.12); } }
          else paint(P, at(k, o), at(k + 1, o), 0, 1, 0.12);
        }
        run += seg;
      }
    }
    i = j + 1;
  }
}
/** A line cut at its corners twice (Chaikin), its ends kept: a bend from the map's few points as a curve. */
function smooth(pts: Float32Array): Float32Array {
  let p = pts;
  for (let t = 0; t < 2 && p.length >= 6; t++) {
    const n = p.length / 2, out = new Float32Array((n - 2) * 4 + 4); out[0] = p[0]!; out[1] = p[1]!; let o = 2;
    for (let q = 0; q < n - 1; q++) { const ax = p[q * 2]!, az = p[q * 2 + 1]!, bx = p[q * 2 + 2]!, bz = p[q * 2 + 3]!; if (q > 0) { out[o++] = ax * 0.75 + bx * 0.25; out[o++] = az * 0.75 + bz * 0.25; } if (q < n - 2) { out[o++] = ax * 0.25 + bx * 0.75; out[o++] = az * 0.25 + bz * 0.75; } }
    out[o++] = p[(n - 1) * 2]!; out[o++] = p[(n - 1) * 2 + 1]!; p = out.subarray(0, o);
  }
  return p;
}
/** A stripe of paint along a segment from fraction a to b, `w` m wide. */
function paint(P: Geo, p: [number, number, number], q: [number, number, number], a: number, b: number, w: number): void {
  const dx = q[0] - p[0], dz = q[2] - p[2], L = Math.hypot(dx, dz) || 1, ox = -dz / L * w / 2, oz = dx / L * w / 2;
  const A = (t: number): [number, number, number] => [p[0] + dx * t, p[1] + (q[1] - p[1]) * t + 0.03, p[2] + dz * t];
  const s = A(a), e = A(b);
  P.quad([s[0] - ox, s[1], s[2] - oz], [s[0] + ox, s[1], s[2] + oz], [e[0] + ox, e[1], e[2] + oz], [e[0] - ox, e[1], e[2] - oz], [0, 0], [1, 0], [1, 1], [0, 1]);
}

/** Water near the line and under it: a level surface over a grid of 3 m cells inside the river's outline, each at the
 *  lowest bank level within 25 m (so a weir's step stays, but the ground's bumps don't). */
function water(c: Cover, under: (x: number, z: number) => boolean, h: Ground, W: Geo): void {
  const pts = c.pts, n = pts.length / 2; if (n < 3) return;
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let q = 0; q < n; q++) { x0 = Math.min(x0, pts[q * 2]!); x1 = Math.max(x1, pts[q * 2]!); z0 = Math.min(z0, pts[q * 2 + 1]!); z1 = Math.max(z1, pts[q * 2 + 1]!); }
  const C = 3, B = 30, cells: [number, number][] = [];
  // (a lake's or the sea's box is mostly out of reach: its 30 m blocks out of it are passed over in one distance read)
  if (h.rail.distance((x0 + x1) / 2, (z0 + z1) / 2) > REACH + 30 + Math.hypot(x1 - x0, z1 - z0) / 2) return;
  for (let bz = Math.floor(z0 / B) * B; bz < z1; bz += B) for (let bx = Math.floor(x0 / B) * B; bx < x1; bx += B) {
    if (h.rail.distance(bx + B / 2, bz + B / 2) > REACH + 30 + B * 0.75) continue;
    for (let z = Math.max(bz, Math.floor(z0 / C) * C); z < Math.min(bz + B, z1); z += C) for (let x = Math.max(bx, Math.floor(x0 / C) * C); x < Math.min(bx + B, x1); x += C) {
      const cx = x + C / 2, cz = z + C / 2;
      if (h.rail.distance(cx, cz) > REACH + 30 || !inside(pts, cx, cz)) continue;
      cells.push([x, z]);
    }
  }
  if (!cells.length || !cells.some(([x, z]) => h.rail.distance(x + C / 2, z + C / 2) < CROSS && under(x + C / 2, z + C / 2))) return;
  // the bank level: the ground on the outline's points near each cell
  const edge: [number, number, number][] = [];
  for (let q = 0; q < n; q++) { const x = pts[q * 2]!, z = pts[q * 2 + 1]!; if (h.rail.distance(x, z) < REACH + 60) edge.push([x, z, h.heightAt(x, z)]); }
  for (const [x, z] of cells) {
    const cx = x + C / 2, cz = z + C / 2; let y = Infinity;
    for (const [ex, ez, ey] of edge) if (Math.abs(ex - cx) < 25 && Math.abs(ez - cz) < 25) y = Math.min(y, ey);
    if (!Number.isFinite(y)) y = h.heightAt(cx, cz);
    // never above the ground in the middle of the river (its bed), nor below it by more than the river is deep
    y = Math.max(Math.min(y, h.heightAt(cx, cz) + 1.5), h.heightAt(cx, cz) - 3) + 0.05;
    W.quad([x, y, z], [x, y, z + C], [x + C, y, z + C], [x + C, y, z], [0, 0], [0, 1], [1, 1], [1, 0], true);
  }
}

function inside(pts: Float32Array, x: number, z: number): boolean {
  let c = false; const n = pts.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) { const ax = pts[i * 2]!, az = pts[i * 2 + 1]!, bx = pts[j * 2]!, bz = pts[j * 2 + 1]!; if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) c = !c; }
  return c;
}
/** A line's points every `step` m. */
/** A near street's samples where it runs straight and level: a point kept only where the line between the kept ones
 *  would stray from those between (0.3 m across, 0.25 m in the ground's height), or THIN_MAX m on; a third of the
 *  triangles on a straight road, the same on a bend. */
function thin(p: Float32Array, h: Ground): Float32Array {
  const n = p.length / 2; if (n < 3) return p;
  const y = new Float32Array(n); for (let i = 0; i < n; i++) y[i] = h.heightAt(p[i * 2]!, p[i * 2 + 1]!);
  const out: number[] = [p[0]!, p[1]!]; let a = 0;
  for (let j = 2; j < n; j++) {
    const ax = p[a * 2]!, az = p[a * 2 + 1]!, bx = p[j * 2]!, bz = p[j * 2 + 1]!, L = Math.hypot(bx - ax, bz - az) || 1;
    let ok = L <= THIN_MAX;
    for (let k = a + 1; k < j && ok; k++) {
      const t = ((p[k * 2]! - ax) * (bx - ax) + (p[k * 2 + 1]! - az) * (bz - az)) / (L * L);
      ok = Math.abs(((p[k * 2]! - ax) * (bz - az) - (p[k * 2 + 1]! - az) * (bx - ax)) / L) < 0.3 && Math.abs(y[a]! + (y[j]! - y[a]!) * t - y[k]!) < 0.25;
    }
    if (!ok) { a = j - 1; out.push(p[a * 2]!, p[a * 2 + 1]!); }
  }
  out.push(p[(n - 1) * 2]!, p[(n - 1) * 2 + 1]!);
  return new Float32Array(out);
}
function resample(p: Float32Array, step: number): Float32Array {
  const out: number[] = [p[0]!, p[1]!];
  for (let q = 2; q < p.length; q += 2) {
    const ax = p[q - 2]!, az = p[q - 1]!, bx = p[q]!, bz = p[q + 1]!, L = Math.hypot(bx - ax, bz - az), k = Math.max(1, Math.round(L / step));
    for (let t = 1; t <= k; t++) out.push(ax + (bx - ax) * t / k, az + (bz - az) * t / k);
  }
  return new Float32Array(out);
}

/** Quads into one indexed geometry, normals up (all of these lie nearly flat, or face out at a kerb). */
class Geo {
  pos: number[] = []; uv: number[] = []; nor: number[] = []; col: number[] = []; idx: number[] = []; lift = 0;
  constructor(public colour: THREE.Color, private root?: Geo) { if (root) { this.pos = root.pos; this.uv = root.uv; this.nor = root.nor; this.col = root.col; this.idx = root.idx; } }
  /** The same buffers in another colour (and lifted a little: paint over the road). */
  as(colour: THREE.Color, lift = 0): Geo { const g = new Geo(colour, this); g.lift = lift; return g; }
  quad(a: number[], b: number[], c: number[], d: number[], ua: number[], ub: number[], uc: number[], ud: number[], flip = false): void {
    const i0 = this.pos.length / 3;
    // the normal from the corners, pointed up (a kerb's face, nearly upright: outward, `flip` saying which way)
    const ux = b[0]! - a[0]!, uy = b[1]! - a[1]!, uz = b[2]! - a[2]!, vx = c[0]! - a[0]!, vy = c[1]! - a[1]!, vz = c[2]! - a[2]!;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const L = Math.hypot(nx, ny, nz) || 1; nx /= L; ny /= L; nz /= L;
    const wound = nx, wy = ny, wz = nz;
    if (Math.abs(ny) >= 0.3 ? ny < 0 : flip) { nx = -nx; ny = -ny; nz = -nz; }
    for (const [p, u] of [[a, ua], [b, ub], [c, uc], [d, ud]] as const) { this.pos.push(p[0]!, p[1]! + this.lift, p[2]!); this.uv.push(u[0]! / 3.6, u[1]! / 9); this.nor.push(nx, ny, nz); this.col.push(this.colour.r, this.colour.g, this.colour.b); }
    // wound so the front face is the normal's side (a double-sided material lights a back face from behind)
    if (wound * nx + wy * ny + wz * nz >= 0) this.idx.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3); else this.idx.push(i0, i0 + 2, i0 + 1, i0, i0 + 3, i0 + 2);
  }
  mesh(mat: THREE.Material, name: string): THREE.Mesh | null {
    if (!this.idx.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1)); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat); m.name = name; m.receiveShadow = true; m.matrixAutoUpdate = false; return m;
  }
}

let asphalt: THREE.CanvasTexture | null = null;
/** Asphalt: a fine grey speckle and a few patches, white so the material's colour tints it; 3.6 by 9 m a repeat. */
function asphaltTex(): THREE.CanvasTexture {
  if (asphalt) return asphalt;
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 128, 128);
  let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 1400; i++) { const v = 215 + Math.floor(r() * 40); g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(r() * 128, r() * 128, 1.5, 1.5); }
  for (let i = 0; i < 3; i++) { g.fillStyle = `rgba(0,0,0,${0.015 + r() * 0.02})`; g.fillRect(r() * 128, r() * 128, 10 + r() * 30, 8 + r() * 24); }
  asphalt = new THREE.CanvasTexture(c); asphalt.wrapS = asphalt.wrapT = THREE.RepeatWrapping; asphalt.colorSpace = THREE.SRGBColorSpace; asphalt.anisotropy = 4;
  return asphalt;
}
