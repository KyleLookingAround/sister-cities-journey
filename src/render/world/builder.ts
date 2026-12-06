// Vertices and triangles for one merged mesh of buildings, as they're added: walls round a footprint (with a façade's
// grid laid on each, src/render/world/facade.ts), flat tops, pitched, hipped and pointed roofs, boxes and tapered
// shafts. Every face its own vertices, so it's lit flat; one draw call for the lot.
import * as THREE from 'three';
import { LAYOUT } from './facade.ts';

/** A wall's façade where it differs from the rest: its kind, and how many bays across (else from its length). */
export interface WallFace { kind: number; across?: number }

export class Builder {
  pos: number[] = []; col: number[] = []; idx: number[] = []; fac: number[] = [];
  /** The building's number (the façade's seed) for the vertices added next. */
  seed = 0;
  /** A vertex; on a wall, where it is in the façade's grid (across, up: whole numbers between cells) and its kind. */
  v(x: number, y: number, z: number, c: THREE.Color, fu = 0, fv = 0, kind = 0): number {
    this.pos.push(x, y, z); this.col.push(c.r, c.g, c.b); this.fac.push(fu, fv, kind, this.seed); return this.pos.length / 3 - 1;
  }
  /** A triangle facing (hx, hy, hz). */
  tri(a: number, b: number, c: number, hx: number, hy: number, hz: number): void {
    const P = this.pos, ax = P[a * 3]!, ay = P[a * 3 + 1]!, az = P[a * 3 + 2]!;
    const ux = P[b * 3]! - ax, uy = P[b * 3 + 1]! - ay, uz = P[b * 3 + 2]! - az, vx = P[c * 3]! - ax, vy = P[c * 3 + 1]! - ay, vz = P[c * 3 + 2]! - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * hx + ny * hy + nz * hz >= 0) this.idx.push(a, b, c); else this.idx.push(a, c, b);
  }
  quad(a: number, b: number, c: number, d: number, hx: number, hy: number, hz: number): void { this.tri(a, b, c, hx, hy, hz); this.tri(a, c, d, hx, hy, hz); }

  /** Walls round a footprint (x, z pairs) from y0 to y1, and a flat top in `top`'s colour (unless null); each wall a
   * façade of `kind` (or `faces[k]` for wall k, from corner k to k+1), its storeys counted from `base` to `fTop`. A
   * parapet carries the walls up past a flat top, their inner faces in a lighter coping. `under` closes the bottom (a
   * part that starts above the ground). */
  prism(cs: number[], y0: number, y1: number, wall: THREE.Color, top: THREE.Color | null, kind = 0, base = y0, parapet = 0, faces?: (WallFace | undefined)[], fTop = y1, under: THREE.Color | null = null): void {
    if (parapet > 0 && top) {
      this.prism(cs, y0, y1 + parapet, wall, null, kind, base, 0, faces, y1);
      this.prism(cs, y1, y1 + parapet, COPING.copy(wall).multiplyScalar(1.12), null, 0, y1, -1);
      this.flat(cs, y1, top, 1);
      if (under) this.flat(cs, y0, under, -1);
      return;
    }
    const inward = parapet < 0, n = cs.length / 2;
    let mx = 0, mz = 0; for (let k = 0; k < n; k++) { mx += cs[k * 2]! / n; mz += cs[k * 2 + 1]! / n; }
    // (a big building's blank sides are long walls even where its outline splits them into short edges)
    let perimeter = 0; for (let k = 0; k < n; k++) { const q = (k + 1) % n; perimeter += Math.hypot(cs[q * 2]! - cs[k * 2]!, cs[q * 2 + 1]! - cs[k * 2 + 1]!); }
    for (let k = 0; k < n; k++) {
      const q = (k + 1) % n, ex = cs[q * 2]! - cs[k * 2]!, ez = cs[q * 2 + 1]! - cs[k * 2 + 1]!, L = Math.hypot(ex, ez);
      // (a blank wall 12 m long or more, or any of a building 60 m round, is a long blank wall: piers, src/render/world/facade.ts)
      const face = faces?.[k], kdRaw = face ? face.kind : kind, kd0 = kdRaw === 0 && (L >= 12 || perimeter >= 60) ? 11 : kdRaw, F = LAYOUT[kd0];
      const storeys = F ? Math.max(1, Math.round((fTop - base) / F.storey)) : 0, fv = (y: number) => F ? (y - base) / Math.max(0.1, fTop - base) * storeys : 0;
      const across = F && L > 2 ? face?.across ?? Math.max(1, Math.round(L / F.across)) : 0, kd = across ? kd0 : 0;
      const a = this.v(cs[k * 2]!, y0, cs[k * 2 + 1]!, wall, 0, fv(y0), kd), b = this.v(cs[q * 2]!, y0, cs[q * 2 + 1]!, wall, across, fv(y0), kd);
      const c = this.v(cs[q * 2]!, y1, cs[q * 2 + 1]!, wall, across, fv(y1), kd), d = this.v(cs[k * 2]!, y1, cs[k * 2 + 1]!, wall, 0, fv(y1), kd);
      let hx = ez, hz = -ex; if (hx * ((cs[k * 2]! + cs[q * 2]!) / 2 - mx) + hz * ((cs[k * 2 + 1]! + cs[q * 2 + 1]!) / 2 - mz) < 0) { hx = -hx; hz = -hz; }
      if (inward) { hx = -hx; hz = -hz; }
      this.quad(a, b, c, d, hx, 0, hz);
    }
    if (top) this.flat(cs, y1, top, 1);
    if (under) this.flat(cs, y0, under, -1);
  }
  /** A flat face over a footprint at y, facing up (1) or down (-1). */
  flat(cs: number[], y: number, colour: THREE.Color, dir: number): void {
    const n = cs.length / 2;
    const t: number[] = []; for (let k = 0; k < n; k++) t.push(this.v(cs[k * 2]!, y, cs[k * 2 + 1]!, colour));
    if (n === 4) { this.quad(t[0]!, t[1]!, t[2]!, t[3]!, 0, dir, 0); return; }
    const shape: THREE.Vector2[] = []; for (let k = 0; k < n; k++) shape.push(new THREE.Vector2(cs[k * 2]!, cs[k * 2 + 1]!));
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(shape, [])) this.tri(t[a!]!, t[b!]!, t[c!]!, 0, dir, 0);
  }
  /** A pitched (p), hipped (h) or pointed (y) roof on a rectangle's walls, top at y, centre (x, z), w along yaw, d
   * across, rising `rise`; its ridge along w; eaves `eave` out over the walls. A pitched roof's gables carry the walls up. */
  roof(x: number, z: number, w: number, d: number, yaw: number, roof: string, y: number, rise: number, wall: THREE.Color, top: THREE.Color, eave = 0.3): void {
    const ux = Math.cos(yaw), uz = Math.sin(yaw), pointed = roof === 'y', e = pointed ? 0.05 : eave, a = w / 2 + e, b = d / 2 + e, yr = y + rise;
    const ridge = pointed ? 0 : roof === 'h' ? Math.max(0, w / 2 - d / 2) : w / 2 + e;
    const at = (s: number, t: number, yy: number, c: THREE.Color) => this.v(x + ux * s - uz * t, yy, z + uz * s + ux * t, c);
    const ye = y - e * rise / Math.max(0.5, d / 2);
    const nx = -uz, nz = ux;   // across, towards +t
    for (const sgn of [-1, 1]) {
      const e0 = at(-a, sgn * b, ye, top), e1 = at(a, sgn * b, ye, top), r1 = at(ridge, 0, yr, top), r0 = at(-ridge, 0, yr, top);
      if (ridge > 0.01) this.quad(e0, e1, r1, r0, sgn * nx, 1, sgn * nz); else this.tri(e0, e1, r1, sgn * nx, 1, sgn * nz);
    }
    if (roof !== 'p') {
      for (const s of [-1, 1]) { const e0 = at(s * a, -b, ye, top), e1 = at(s * a, b, ye, top), r = at(s * ridge, 0, yr, top); this.tri(e0, e1, r, s * ux, 1, s * uz); }
      return;
    }
    for (const s of [-1, 1]) {
      const g0 = at(s * w / 2, -d / 2, y, wall), g1 = at(s * w / 2, d / 2, y, wall), g2 = at(s * w / 2, 0, yr - e * 0.5, wall);
      this.tri(g0, g1, g2, s * ux, 0, s * uz);
    }
  }
  /** A box: centre (x, z), from y0 to y1, w along yaw and d across; its top unless `open`. */
  box(x: number, z: number, y0: number, y1: number, w: number, d: number, yaw: number, c: THREE.Color, top: THREE.Color | null = c): void {
    const ux = Math.cos(yaw), uz = Math.sin(yaw), a = w / 2, b = d / 2;
    this.prism([x - ux * a + uz * b, z - uz * a - ux * b, x + ux * a + uz * b, z + uz * a - ux * b, x + ux * a - uz * b, z + uz * a + ux * b, x - ux * a - uz * b, z - uz * a + ux * b], y0, y1, c, top);
  }
  /** A tapered shaft of `sides` faces (a mill chimney): foot half width r0 at y0, r1 at y1, open at the top. */
  shaft(x: number, z: number, y0: number, y1: number, r0: number, r1: number, sides: number, c: THREE.Color): void {
    for (let k = 0; k < sides; k++) {
      const a0 = k / sides * Math.PI * 2, a1 = (k + 1) / sides * Math.PI * 2, am = (a0 + a1) / 2;
      const p = [this.v(x + Math.cos(a0) * r0, y0, z + Math.sin(a0) * r0, c), this.v(x + Math.cos(a1) * r0, y0, z + Math.sin(a1) * r0, c), this.v(x + Math.cos(a1) * r1, y1, z + Math.sin(a1) * r1, c), this.v(x + Math.cos(a0) * r1, y1, z + Math.sin(a0) * r1, c)];
      this.quad(p[0]!, p[1]!, p[2]!, p[3]!, Math.cos(am), 0, Math.sin(am));
    }
  }
  get empty(): boolean { return !this.idx.length; }
  get triangles(): number { return this.idx.length / 3; }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(Uint8Array.from(this.col, v => Math.round(Math.min(1, v) * 255)), 3, true));
    g.setAttribute('facade', new THREE.Float32BufferAttribute(this.fac, 4));
    g.setIndex(this.pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeVertexNormals(); g.computeBoundingSphere();
    return g;
  }
}
const COPING = new THREE.Color();
