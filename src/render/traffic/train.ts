// The train: a unit drawn from its spec (src/sim/units.ts), the same numbers the sim seats people by. Each is a
// stand-in model, from memory of the real trains rather than drawings: a Class 323 or 331 in Northern's white, blue and
// purple, a Pendolino in Avanti's dark grey and teal, a Voyager in CrossCountry's silver and maroon.
// Outside: the body in its livery with real window openings, rounded in section by one rule for every unit (sectionOf:
// tucked in at the skirt, leaning in above the waist, a roof with rounded shoulders), the underframe and bogies, a cab
// nose drawn in to its tip as round as the unit's kind (SHAPE) with its raked windscreen, cab side windows, yellow
// warning panel and lamps, and sliding or plug doors, bent to the body's lean, that open on the platform side.
// Inside, for every car: the floor, lined walls with deep window reveals and rubber frames, a curved ceiling with warm
// light strips, luggage racks, seats with backs, headrests and moquette (a small canvas texture), tables at some bays,
// grab handles, yellow poles at the vestibules and end walls; lit by baked vertex shading (soft corners, darker low
// down, warm from above) rather than the sun, so it reads as a lit interior by day. Glass has a slight tint and the
// sky's reflection. The people aboard are drawn by src/render/people/crowd.ts.
// Each car is a few merged meshes sharing geometry by type (rear cab, middle, front cab); far cars drop their insides.
import * as THREE from 'three';
import { mapColor } from '../palette.ts';
import { glassy, selfLit, soften } from '../materials.ts';
import type { Track, TrackPoint } from '../../sim/route.ts';
import { CUSHION, SUSPENDED_BEAM, cabOf, carMiddle, roomDoor, seatsOf, type UnitSpec } from '../../sim/units.ts';
import { placesIn } from '../../sim/aboard.ts';
import type { Journey } from '../../sim/journey.ts';
import { unit } from '../../sim/packs.ts';

export interface Ground { heightAt(x: number, z: number): number; railLevel(x: number, z: number): number }

type C = THREE.Color;
export const BOGIE_IN = 3.2;            // m from a car's end to its bogie centre
const INSIDE_NEAR = 70;          // m: cars nearer the camera than this draw their insides
const SEATS_NEAR = 16;           // m: cars nearer than this (the camera's own, or beside it) draw their seats in full
const ROOF_RISE = 0.48;          // m from the cantrail to the roof's crown

/** How each kind of unit is shaped (from memory of the real trains, not drawings): in section, how far the sides lean
 *  in from the waist to the cantrail (tumblehome, m; the tilting Pendolino's the most) and how square the roof's
 *  shoulders are (a superellipse's exponent: 2 a half-ellipse, higher squarer); the cab nose's length, how blunt it is in
 *  plan (the same exponent: a 323's broad front rounded at its corners, a Pendolino's point), how far the windscreen is
 *  raked back (the share of the nose's length its top loses), how far the roof drops towards the front, and where along
 *  the nose the windscreen and the yellow warning panel start. */
interface BodyShape { tumble: number; shoulder: number; len: number; blunt: number; rake: number; drop: number; screen: number; yellow: number }
const SHAPE: Record<UnitSpec['nose'], BodyShape> = {
  round: { tumble: 0.09, shoulder: 2.7, len: 2.2, blunt: 3.2, rake: 0.32, drop: 0.12, screen: 0.6, yellow: 0.3 },
  // a tram's: the round nose, short enough to end at its short cab, so the front row behind it sits under a window
  tram: { tumble: 0.09, shoulder: 2.7, len: 1.5, blunt: 3.2, rake: 0.32, drop: 0.12, screen: 0.6, yellow: 0.3 },
  civity: { tumble: 0.09, shoulder: 2.9, len: 2.4, blunt: 3.6, rake: 0.38, drop: 0.1, screen: 0.58, yellow: 0.4 },
  pointed: { tumble: 0.15, shoulder: 2.3, len: 5.2, blunt: 1.8, rake: 0.55, drop: 0.3, screen: 0.4, yellow: 0.62 },
  voyager: { tumble: 0.12, shoulder: 2.5, len: 4.2, blunt: 2.1, rake: 0.5, drop: 0.24, screen: 0.44, yellow: 0.55 },
  // the generic high-speed train's long sloping nose (src/sim/units.ts)
  bullet: { tumble: 0.1, shoulder: 2.4, len: 8.0, blunt: 1.6, rake: 0.62, drop: 0.45, screen: 0.36, yellow: 0.72 },
};

/** The car's windows as drawn, [from, to] along it: each trimmed to the straight body (xa to xb: a cab end loses its
 *  nose's length), a sliver too narrow to read as a window dropped. */
export function windowsDrawn(spec: UnitSpec, xa: number, xb: number): [number, number][] {
  return spec.windows.map(w => [Math.max(xa + 0.3, w.c - w.w / 2), Math.min(xb - 0.3, w.c + w.w / 2)] as [number, number]).filter(([a, b]) => b - a > 0.8);
}
/** A cab car's straight body, [xa, xb] along it, the cab at its +end (its nose's length lost there). */
export function straightBody(spec: UnitSpec): [number, number] { return [-spec.car / 2 + spec.gap / 2, spec.car / 2 - SHAPE[spec.nose].len]; }

/** A unit's body in section: the side's half-width at a height (tucked in at the skirt, widest at the waist, leaning in
 *  to the cantrail), its slope, the heights to break a side's strips at so they follow it, the roof above the cantrail,
 *  and the whole outline for the nose. The shell, the glass, the doors and the lining all read it, so every unit (and
 *  the other trains, built from the same models) gets the same rounded body. */
export interface Section { side(y: number): number; slope(y: number): number; knots: number[]; bottom: number; waist: number; cant: number; crown: number }
const sections = new Map<UnitSpec, Section>();
export function sectionOf(spec: UnitSpec): Section {
  let sec = sections.get(spec); if (sec) return sec;
  const sh = SHAPE[spec.nose], hw = spec.halfW, bottom = spec.bottom, waist = spec.bottom + 0.92, cant = spec.cant, skirt = 0.34;
  const side = (y: number): number => {
    if (y < bottom + skirt) { const t = Math.max(0, (y - bottom) / skirt); return hw - 0.1 * (1 - t) * (1 - t); }
    if (y <= waist) return hw;
    return hw - sh.tumble * Math.pow(Math.min(1, (y - waist) / (cant - waist)), 1.6);
  };
  const knots = [bottom, bottom + 0.06, bottom + 0.13, bottom + 0.22, bottom + skirt, waist];
  for (let k = 1; k <= 5; k++) knots.push(waist + (cant - waist) * k / 5);
  sec = { side, slope: y => (side(y + 0.004) - side(y - 0.004)) / 0.008, knots, bottom, waist, cant, crown: cant + ROOF_RISE };
  sections.set(spec, sec); return sec;
}

// ---- geometry, built as boxes and lofts into one buffer ----

/** Shade baked into the interior's vertex colours: darker low down and underneath, warm from the ceiling lights. */
function bake(nx: number, ny: number, nz: number, y: number, top: number): number {
  const up = Math.max(0, Math.min(1, y / top));
  const ao = 0.6 + 0.4 * Math.pow(up, 0.7);
  const face = ny > 0.5 ? 1.0 : ny < -0.5 ? 0.62 : 0.84 + 0.05 * nx + 0.03 * nz;
  return ao * face;
}

class Geo {
  P: number[] = []; N: number[] = []; Cl: number[] = []; U: number[] = [];
  constructor(private baked: { floor: number; top: number } | null, private warm: C | null = null) {}
  private push(x: number, y: number, z: number, nx: number, ny: number, nz: number, c: C, u: number, v: number): void {
    this.P.push(x, y, z); this.N.push(nx, ny, nz); this.U.push(u, v);
    if (this.baked) {
      const k = bake(nx, ny, nz, y - this.baked.floor, this.baked.top), w = this.warm;
      this.Cl.push(c.r * k * (w ? w.r : 1), c.g * k * (w ? w.g : 1), c.b * k * (w ? w.b : 1));
    } else this.Cl.push(c.r, c.g, c.b);
  }
  /** A box from (x0, y0, z0) to (x1, y1, z1), optionally turned by `rot` about the z axis round (px, py). */
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, c: C, rot = 0, px = 0, py = 0): void {
    if (x1 <= x0 || y1 <= y0 || z1 <= z0) return;
    const cs = Math.cos(rot), sn = Math.sin(rot);
    const T = (x: number, y: number): [number, number] => rot ? [px + (x - px) * cs - (y - py) * sn, py + (x - px) * sn + (y - py) * cs] : [x, y];
    const R = (x: number, y: number): [number, number] => rot ? [x * cs - y * sn, x * sn + y * cs] : [x, y];
    const faces: [number[][], number[]][] = [
      [[[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1]],
      [[[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1]],
      [[[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0]],
      [[[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0]],
      [[[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0]],
      [[[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0]],
    ];
    for (const [q, n] of faces) {
      const [nx, ny] = R(n[0]!, n[1]!), nz = n[2]!;
      const vs = q.map(p => { const [x, y] = T(p[0]!, p[1]!); return [x, y, p[2]!]; });
      const uv = (p: number[]) => (Math.abs(n[0]!) > 0.5 ? [p[2]! / 0.22, p[1]! / 0.22] : Math.abs(n[1]!) > 0.5 ? [p[0]! / 0.22, p[2]! / 0.22] : [p[0]! / 0.22, p[1]! / 0.22]);
      for (const k of [0, 1, 2, 0, 2, 3]) { const p = vs[k]!, o = q[k]!, [u, v] = uv(o); this.push(p[0]!, p[1]!, p[2]!, nx, ny, nz, c, u!, v!); }
    }
  }
  /** A triangle with a normal at each corner, wound to face along the first normal. */
  tri(a: number[], b: number[], c: number[], na: number[], nb: number[], nc: number[], col: C): void {
    const ux = b[0]! - a[0]!, uy = b[1]! - a[1]!, uz = b[2]! - a[2]!, vx = c[0]! - a[0]!, vy = c[1]! - a[1]!, vz = c[2]! - a[2]!;
    const flip = (uy * vz - uz * vy) * na[0]! + (uz * vx - ux * vz) * na[1]! + (ux * vy - uy * vx) * na[2]! < 0;
    const vs = flip ? [[a, na], [c, nc], [b, nb]] : [[a, na], [b, nb], [c, nc]];
    for (const [p, n] of vs) this.push(p![0]!, p![1]!, p![2]!, n![0]!, n![1]!, n![2]!, col, (Math.abs(n![0]!) > 0.6 ? p![2]! : p![0]!) / 0.22, p![1]! / 0.22);
  }
  /** A strip of a car's side from x0 to x1 and y0 to y1 on side s (+1 right), following the section's lean at z(y),
   *  broken at the section's knots so it bends smoothly; facing out (or in, for the lining). */
  skin(sec: Section, x0: number, x1: number, y0: number, y1: number, s: number, c: C, z: (y: number) => number = sec.side, inward = false): void {
    if (x1 <= x0 || y1 <= y0) return;
    const ys = [y0, ...sec.knots.filter(k => k > y0 + 0.005 && k < y1 - 0.005), y1], f = inward ? -1 : 1;
    const nAt = (y: number) => { const d = -sec.slope(y), L = Math.hypot(d, 1); return [0, f * d / L, f * s / L]; };
    for (let i = 0; i + 1 < ys.length; i++) {
      const ya = ys[i]!, yb = ys[i + 1]!, za = s * z(ya), zb = s * z(yb), na = nAt(ya), nb = nAt(yb);
      this.tri([x0, ya, za], [x1, ya, za], [x1, yb, zb], na, na, nb, c);
      this.tri([x0, ya, za], [x1, yb, zb], [x0, yb, zb], na, nb, nb, c);
    }
  }
  /** A flat end across the body's whole section at x, facing along dir (±1 in x). */
  cap(outline: [number, number][], x: number, dir: number, c: C): void {
    const n = [dir, 0, 0], cy = outline.reduce((a, p) => a + p[1], 0) / outline.length;
    for (let k = 0; k + 1 < outline.length; k++) { const p = outline[k]!, q = outline[k + 1]!; this.tri([x, cy, 0], [x, p[1], p[0]], [x, q[1], q[0]], n, n, n, c); }
  }
  /** Another geometry's triangles, moved by m, in one colour (baked like the boxes when this one is). */
  addGeom(src: THREE.BufferGeometry, c: C, m: THREE.Matrix4): void {
    const g = src.index ? src.toNonIndexed() : src.clone();
    g.applyMatrix4(m); if (!g.getAttribute('normal')) g.computeVertexNormals();
    const p = g.getAttribute('position'), n = g.getAttribute('normal');
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i);
      this.push(x, y, z, nx, ny, nz, c, (Math.abs(nx) > 0.6 ? z : x) / 0.1, y / 0.1);
    }
    g.dispose();
  }
  /** Triangles from another geometry (positions, normals, colours), as they are. */
  add(g: THREE.BufferGeometry): void {
    const p = g.getAttribute('position'), n = g.getAttribute('normal'), c = g.getAttribute('color');
    for (let i = 0; i < p.count; i++) { this.P.push(p.getX(i), p.getY(i), p.getZ(i)); this.N.push(n.getX(i), n.getY(i), n.getZ(i)); this.Cl.push(c.getX(i), c.getY(i), c.getZ(i)); this.U.push(0, 0); }
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.Cl, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.U, 2));
    g.computeBoundingSphere(); return g;
  }
}

/** A loft: rings of (z, y) profile points at x positions, joined into smooth triangles coloured per vertex. */
function loft(rings: { x: number; pts: [number, number][] }[], colour: (x: number, y: number, z: number, t: number) => C, cap: boolean): THREE.BufferGeometry {
  const P: number[] = [], Cl: number[] = [], idx: number[] = [], m = rings[0]!.pts.length;
  rings.forEach((r, i) => { for (const [z, y] of r.pts) { P.push(r.x, y, z); const c = colour(r.x, y, z, i / (rings.length - 1)); Cl.push(c.r, c.g, c.b); } });
  for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < m - 1; k++) {
    const a = i * m + k, b = a + 1, c = a + m, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  if (cap) {
    // close the far end with a fan from its middle
    const last = rings[rings.length - 1]!, base = (rings.length - 1) * m, cz = 0;
    const cy = last.pts.reduce((s, p) => s + p[1], 0) / m, ci = P.length / 3;
    P.push(last.x + 0.02, cy, cz); const c = colour(last.x, cy, cz, 1); Cl.push(c.r, c.g, c.b);
    for (let k = 0; k < m - 1; k++) idx.push(base + k, ci, base + k + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(Cl, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g.toNonIndexed();
}

/** A loft of rings of (x, y, z) points, each ring the same count, joined into smooth triangles coloured per vertex by
 *  ring and point. */
function loft3(rings: [number, number, number][][], colour: (ring: number, point: number) => C, keep?: (ring: number, point: number) => boolean): THREE.BufferGeometry {
  const P: number[] = [], Cl: number[] = [], idx: number[] = [], m = rings[0]!.length;
  rings.forEach((r, i) => r.forEach((p, k) => { P.push(p[0], p[1], p[2]); const c = colour(i, k); Cl.push(c.r, c.g, c.b); }));
  // (keep: which quads, by their first corner, a part of the loft is drawn with: a seen-through cab's windscreen apart)
  for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < m - 1; k++) { if (keep && !keep(i, k)) continue; const a = i * m + k, b = a + 1, c = a + m, d = c + 1; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(Cl, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g.toNonIndexed();
}

/** A rounded block: a rounded rectangle w along x by h along y (corners r) made d deep along z, with softened edges;
 *  centred on the origin. Made once for each size and shared. */
const roundCache = new Map<string, THREE.BufferGeometry>();
function rounded(w: number, h: number, d: number, r: number, lo = false): THREE.BufferGeometry {
  const key = [w, h, d, r].map(v => v.toFixed(3)).join() + (lo ? 'lo' : ''); let g = roundCache.get(key); if (g) return g;
  if (lo) {
    // seen from another car: a box with its corners cut, no bevel (a tenth of the triangles)
    const x = w / 2, y = h / 2, c = Math.min(r, x - 0.001, y - 0.001), lsh = new THREE.Shape();
    lsh.moveTo(-x + c, -y); lsh.lineTo(x - c, -y); lsh.lineTo(x, -y + c); lsh.lineTo(x, y - c); lsh.lineTo(x - c, y); lsh.lineTo(-x + c, y); lsh.lineTo(-x, y - c); lsh.lineTo(-x, -y + c); lsh.closePath();
    g = new THREE.ExtrudeGeometry(lsh, { depth: d, bevelEnabled: false, curveSegments: 1 });
    g.translate(0, 0, -d / 2); roundCache.set(key, g); return g;
  }
  const e = Math.min(0.012, d / 4), rr = Math.min(r, w / 2 - e - 0.001, h / 2 - e - 0.001), x = w / 2 - e, y = h / 2 - e;
  const sh = new THREE.Shape();
  sh.moveTo(-x + rr, -y); sh.lineTo(x - rr, -y); sh.quadraticCurveTo(x, -y, x, -y + rr); sh.lineTo(x, y - rr); sh.quadraticCurveTo(x, y, x - rr, y);
  sh.lineTo(-x + rr, y); sh.quadraticCurveTo(-x, y, -x, y - rr); sh.lineTo(-x, -y + rr); sh.quadraticCurveTo(-x, -y, -x + rr, -y);
  g = new THREE.ExtrudeGeometry(sh, { depth: Math.max(0.001, d - 2 * e), bevelEnabled: true, bevelThickness: e, bevelSize: e, bevelSegments: 1, curveSegments: 3 });
  g.translate(0, 0, -(d - 2 * e) / 2); roundCache.set(key, g); return g;
}
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const M4 = new THREE.Matrix4(), Q4 = new THREE.Quaternion(), V4 = new THREE.Vector3(), S4 = new THREE.Vector3(1, 1, 1), ZAX = new THREE.Vector3(0, 0, 1);
/** A matrix placing something at (x, y, z), turned by rot about the z axis round (px, py). */
function placed(x: number, y: number, z: number, rot = 0, px = x, py = y): THREE.Matrix4 {
  const c = Math.cos(rot), sn = Math.sin(rot), dx = x - px, dy = y - py;
  Q4.setFromAxisAngle(ZAX, rot); V4.set(px + dx * c - dy * sn, py + dx * sn + dy * c, z);
  return M4.compose(V4, Q4, S4);
}

/** The roof above a cantrail at height y0 and half-width w, rising `rise`: a superellipse from the right side over to the
 *  left, its shoulders rounded and its top flatter, as squared as the unit's shape says. */
function roofProfile(spec: UnitSpec, w: number, y0: number, rise: number): [number, number][] {
  const out: [number, number][] = [], n = 16, e = 2 / SHAPE[spec.nose].shoulder;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI, c = Math.cos(a), sn = Math.sin(a);
    out.push([w * Math.sign(c) * Math.pow(Math.abs(c), e), y0 + rise * Math.pow(sn, e)]);
  }
  return out;
}
/** The whole outer section, round from the bottom right up the side, over the roof and down the other side, closed. */
function bodyProfile(spec: UnitSpec): [number, number][] {
  const sec = sectionOf(spec), right: [number, number][] = sec.knots.map(y => [sec.side(y), y]);
  const roof = roofProfile(spec, sec.side(sec.cant), sec.cant, ROOF_RISE).slice(1, -1);
  return [...right, ...roof, ...right.slice().reverse().map(([z, y]) => [-z, y] as [number, number]), right[0]!];
}

/** A small tileable moquette: flecks and a diamond weave in greys, coloured by each seat's vertex colour. */
function moquette(): THREE.Texture {
  const s = 64, cv = document.createElement('canvas'); cv.width = cv.height = s;
  const g = cv.getContext('2d');
  if (g) {
    g.fillStyle = '#d0d0d0'; g.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += 8) for (let x = 0; x < s; x += 8) {
      g.fillStyle = (x + y) % 16 ? '#c2c2c2' : '#dcdcdc';
      g.beginPath(); g.moveTo(x + 4, y); g.lineTo(x + 8, y + 4); g.lineTo(x + 4, y + 8); g.lineTo(x, y + 4); g.closePath(); g.fill();
    }
    for (let i = 0; i < 220; i++) { const v = 185 + ((i * 37) % 60); g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect((i * 29) % s, (i * 53) % s, 1, 1); }
  }
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(0.75, 0.75); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

// ---- the parts of a car ----

export interface CarGeo { shell: THREE.BufferGeometry; inside: THREE.BufferGeometry; seats: THREE.BufferGeometry; glass: THREE.BufferGeometry; lamps: THREE.BufferGeometry;
  /** A cab's windscreen and side windows, dark as seen from outside: hidden from inside the car (Train.openCab), where
   *  the glass behind them shows the way out (empty where the car has no cab, or a seen-through one). */
  screen: THREE.BufferGeometry }

/** The saloon's ends along the car: between its end walls (or cab), or on a double-deck unit the deck between its
 *  stairs (a bus's top deck from its stair at the back to the windscreen: src/sim/units.ts, busUnit). */
function saloonEnds(spec: UnitSpec, cab: -1 | 0 | 1): [number, number] {
  const L = spec.car, g = spec.gap / 2, dd = spec.decks === 2, bus = spec.id === 'bus' || spec.id === 'ferry';
  const cabWall = cab === 1 ? L / 2 - spec.cab : cab === -1 ? -L / 2 + spec.cab : NaN;
  const stairEnd = dd ? Math.min(...spec.stairs.map(x => Math.abs(x.to))) : 0;
  return [dd ? -stairEnd : cab === -1 ? cabWall : -L / 2 + g + 0.12, bus ? L / 2 - 0.08 : dd ? stairEnd : cab === 1 ? cabWall : L / 2 - g - 0.12];
}

/** The seats drawn in a car of this kind: the sim's list (src/sim/units.ts, seatsOf) inside the saloon's ends. */
function seatsDrawn(spec: UnitSpec, cab: -1 | 0 | 1, ia: number, ib: number, car?: number) {
  const k = car ?? Array.from({ length: spec.cars }, (_, i) => i).find(i => cabOf(spec, i) === cab) ?? 0;
  return seatsOf(spec, k).filter(s => s.u > ia + 0.3 && s.u < ib - 0.3);
}

/** What makes car k's inside its own (UnitSpec.aboard: a café, a galley, first class), for cars of a kind to share one
 *  geometry only where their places are the same: '' for a car with none. */
export const aboardKey = (spec: UnitSpec, k: number): string => { const ps = placesIn(spec.aboard, k).filter(p => p.kind !== 'quiet'); return ps.length ? JSON.stringify(ps.map(p => [p.kind, p.from, p.to])) : ''; };

/** Car k's places on board by rule (UnitSpec.aboard; src/data/aboard.json): a café's counter along the right of the
 *  aisle with its top and the till, the back unit against the side behind it with the fridge lit behind its glass, the
 *  coffee machine and shelves, the board over it, a ledge to lean at across the aisle; a galley closed off by a wall
 *  across the car with its door. Drawn the same over a model's inside (aboardGeometry) and in the procedural train's. */
function aboardInto(g: Geo, spec: UnitSpec, k: number): void {
  const fl = spec.floor, iw = spec.inW, av = spec.aisleV, top = fl + spec.cantIn - 0.05;
  const c = (n: string, fb: string) => mapColor(n, fb);
  for (const p of placesIn(spec.aboard, k)) {
    if (p.kind === 'cafe') {
      const a = p.from + 0.35, b = p.to - 0.35; if (b - a < 1) continue;
      const back = c('cafe-back', '#3a3f46'), topC = c('cafe-top', '#d9d4cb'), trimC = c('cabin-trim', '#8f8c86'), zw = iw - 0.04, zb = zw - 0.46;
      // the counter in the stretch's middle, and the side behind it a metre past each end (its windows closed by the back
      // wall), the rest of the stretch room to stand, with a ledge to lean at under the windows either side
      const half = Math.min(1.3, (b - a) / 2 - 0.2), m = (a + b) / 2, ka = Math.max(a, m - half - 1), kb = Math.min(b, m + half + 1);
      // (as tall as the deck allows: a double-deck car's upper deck is low under its roof)
      const H = Math.min(top - 0.1, fl + 2.08) - fl, ys = [Math.max(1.1, Math.min(1.34, H - 0.55)), Math.min(1.66, H - 0.25)];
      g.box(ka, kb, fl, fl + H, zw - 0.06, zw + 0.02, back);
      g.box(ka, kb, fl, fl + 0.9, zb, zw - 0.06, back);
      g.box(ka, kb, fl + 0.9, fl + 0.94, zb - 0.03, zw - 0.06, topC);
      // the coffee machine on the worktop, the shelves over it stocked (bottles, cans and packets in rows, their colours
      // by turns along the shelf), the fridge lit behind its glass at the far end, the board at the top where there's room
      const fa = kb - 0.85;
      g.box(ka + 0.2, ka + 0.65, fl + 0.94, fl + 1.5, zb + 0.04, zw - 0.08, c('cafe-machine', '#26282c'));
      const stock = ['cafe-stock-a', 'cafe-stock-b', 'cafe-stock-c', 'cafe-stock-d'].map(n => c(n, '#c8463c'));
      for (const y of ys) {
        g.box(ka + 0.8, fa - 0.05, fl + y, fl + y + 0.03, zw - 0.32, zw - 0.06, topC);
        for (let x = ka + 0.86, i = 0; x < fa - 0.12; x += 0.08, i++) g.box(x, x + 0.06, fl + y + 0.03, fl + y + 0.03 + (i % 5 < 2 ? 0.17 : 0.11), zw - 0.22, zw - 0.13, stock[Math.floor(i / 6) % 4]!);
      }
      g.box(fa, kb, fl, fl + Math.min(1.9, H), zb - 0.04, zw - 0.06, back);
      g.box(fa + 0.06, kb - 0.06, fl + 0.1, fl + Math.min(1.82, H - 0.08), zb - 0.05, zb - 0.04, c('cafe-fridge', '#e6f0f2'));
      if (H > 1.9) g.box(ka + 0.3, kb - 0.3, fl + H - 0.22, fl + H - 0.02, zw - 0.1, zw - 0.065, c('cafe-board', '#1f2226'));
      // the counter, in front of the staff's way along the worktop: its top and kick, the card reader
      const z0 = av + 0.4, z1 = Math.max(z0 + 0.25, zb - 0.32);
      g.box(m - half, m + half, fl + 0.06, fl + 0.98, z0 + 0.03, z1, c('cafe-counter', '#5b4a3c'));
      g.box(m - half, m + half, fl, fl + 0.06, z0 + 0.06, z1, c('cabin-rubber', '#2a2c30'));
      g.box(m - half - 0.03, m + half + 0.03, fl + 0.98, fl + 1.02, z0, z1 + 0.02, topC);
      g.box(m + half - 0.42, m + half - 0.2, fl + 1.02, fl + 1.12, z1 - 0.2, z1 - 0.04, c('cafe-machine', '#26282c'));
      // the ledges, on their brackets: along the left, and along the right past the counter's side
      const ledge = (x0: number, x1: number, s: number) => {
        if (x1 - x0 < 0.8) return;
        const za = s * (iw - 0.04), zc = s * (iw - 0.34);
        g.box(x0, x1, fl + 1.04, fl + 1.08, Math.min(za, zc), Math.max(za, zc), topC);
        for (let x = x0 + 0.3; x < x1 - 0.2; x += 1.2) g.box(x - 0.02, x + 0.02, fl + 0.86, fl + 1.04, Math.min(za, s * (iw - 0.3)), Math.max(za, s * (iw - 0.3)), trimC);
      };
      ledge(a + 0.3, b - 0.3, -1); ledge(a + 0.3, ka - 0.2, 1); ledge(kb + 0.2, b - 0.3, 1);
    } else if (p.kind === 'galley') {
      // closed off by a wall across the car at its inner end, the door in it by the aisle
      const x = Math.abs(p.from) > Math.abs(p.to) ? p.to : p.from, s = x === p.to ? 1 : -1;
      const wall = c('galley-wall', '#c9c2b4'), d0 = av - 0.42, d1 = av + 0.42;
      g.box(x - 0.04, x + 0.04, fl, top, -iw, d0, wall); g.box(x - 0.04, x + 0.04, fl, top, d1, iw, wall);
      g.box(x - 0.04, x + 0.04, fl + 2.02, top, d0, d1, wall);
      g.box(x - 0.03, x + 0.03, fl, fl + 2.02, d0, d1, c('cafe-back', '#3a3f46'));
      g.box(x - s * 0.06, x - s * 0.03, fl + 1.0, fl + 1.12, d1 - 0.12, d1 - 0.06, c('cabin-trim', '#8f8c86'));   // the handle
    }
  }
}

/** Car k's places on board as a geometry of their own (unbaked: the model's inside shades it as its own), for a model's
 *  car (src/render/traffic/unit-model.ts); null where it has none. */
export function aboardGeometry(spec: UnitSpec, k: number): THREE.BufferGeometry | null {
  if (!placesIn(spec.aboard, k).some(p => p.kind === 'cafe' || p.kind === 'galley')) return null;
  const g = new Geo(null); aboardInto(g, spec, k);
  const out = g.build(); out.setIndex(Array.from({ length: out.getAttribute('position').count }, (_, i) => i));
  return out;
}

/** Each seat's cushion, back and headrest, rounded, the back leaning back a little; `lo` plainer. */
function addSeats(seats: Geo, spec: UnitSpec, list: ReturnType<typeof seatsOf>, lo: boolean): void {
  for (const _ of seatsInto(seats, spec, list, lo)) { /* all at once */ }
}
/** A sleeper's lower berth at a row's place, the room's length along the glass (tools/models/mark-5-sleeper.py's): its
 *  base, mattress and pillow, the throw over its foot. The upper berth over it is TrainView's (`uppers`), stowed or
 *  lowered room by room. */
function berthInto(g: Geo, spec: UnitSpec, st: { u: number; v: number }, lo: boolean): void {
  const rl = spec.rooms!.length, fl = spec.floor, zw = spec.inW - 0.06, z0 = zw - 0.78, zm = (z0 + zw) / 2, d = zw - z0;
  const x0 = st.u - 0.47, x1 = st.u + rl - 0.53, xm = (x0 + x1) / 2, len = x1 - x0;
  const veneer = mapColor('berth-veneer', '#c8ab82'), linen = mapColor('berth-linen', '#eeeae2'), thrw = mapColor('berth-throw', '#2f4a5a');
  g.addGeom(rounded(len, 0.36, d, 0.02, lo), veneer, placed(xm, fl + 0.18, zm));
  g.addGeom(rounded(len - 0.04, 0.14, d - 0.03, 0.04, lo), linen, placed(xm, fl + 0.43, zm));
  g.addGeom(rounded(0.44, 0.1, d - 0.16, 0.04, lo), linen, placed(x0 + 0.28, fl + 0.55, zm));
  g.addGeom(rounded(len * 0.5, 0.03, d + 0.01, 0.01, lo), thrw, placed(x1 - len * 0.25 - 0.02, fl + 0.515, zm));
}
/** Where a room's upper berth goes, from its place on the lower: stowed under the ceiling, or let down for a second
 *  traveller; and the slab itself, the room's length along the glass. */
const UPPER = { stowed: 1.94, lowered: 1.45 };
function upperAt(spec: UnitSpec, st: { u: number }, lowered: boolean, out: THREE.Matrix4): THREE.Matrix4 {
  const rl = spec.rooms!.length, zw = spec.inW - 0.06;
  return out.makeTranslation(st.u + rl / 2 - 0.5, spec.floor + (lowered ? UPPER.lowered : UPPER.stowed), zw - 0.37);
}
function upperGeometry(spec: UnitSpec): THREE.BufferGeometry {
  const g = new Geo({ floor: -UPPER.stowed, top: spec.ceiling });
  g.addGeom(rounded(spec.rooms!.length - 0.1, 0.08, 0.73, 0.01), mapColor('berth-veneer', '#c8ab82'), placed(0, 0, 0));
  g.addGeom(rounded(spec.rooms!.length - 0.14, 0.05, 0.68, 0.02), mapColor('berth-linen', '#eeeae2'), placed(0, 0.06, 0));
  return g.build();
}
/** The same a seat at a time, pausing after each (for the far seats, built a few at a time between frames). */
function* seatsInto(seats: Geo, spec: UnitSpec, list: ReturnType<typeof seatsOf>, lo: boolean): Generator<void, void> {
  const std = mapColor(spec.livery.seat, '#3a3f8f'), stdHead = mapColor(spec.livery.seatHead, '#d8d9de');
  const firstC = mapColor('seat-first', '#3d3f45'), firstHead = mapColor('seat-first-head', '#e4e0d6');
  const halfSeat = spec.seatW / 2 - 0.015, fl = spec.floor;
  for (const st of list) {
    if (spec.rooms) { berthInto(seats, spec, st, lo); yield; continue; }
    // (first class: wider, in dark leather with a pale cover over the headrest)
    const seatC = st.first ? firstC : std, head = st.first ? firstHead : stdHead;
    const f = st.facing, u = st.u, cy = fl + CUSHION, sw = 2 * halfSeat * (!st.first ? 1 : st.aisle && st.byWindow ? 1.3 : 1.04), zc = st.v;
    seats.addGeom(rounded(0.48, 0.1, sw, 0.04, lo), seatC, placed(u + f * 0.01, cy - 0.045, zc));
    const bx = u - f * 0.27, tilt = 0.2 * f;
    seats.addGeom(rounded(0.11, 0.64, sw, 0.05, lo), seatC, placed(bx, cy + 0.3, zc, tilt, bx, cy));
    seats.addGeom(rounded(0.13, 0.22, sw - 0.03, 0.06, lo), seatC, placed(bx - f * 0.005, cy + 0.71, zc, tilt, bx, cy));
    // the headrest's cover, a paler cloth across its front
    seats.addGeom(rounded(0.02, 0.17, sw - 0.09, 0.008, lo), head, placed(bx + f * 0.066, cy + 0.71, zc, tilt, bx, cy));
    yield;
  }
}

/** The plainer seats alone, for a car seen from another, a seat a step: the same as carGeometry's `lo` seats, without
 *  building the car; the geometry when it's done. */
function* seatSteps(spec: UnitSpec, cab: -1 | 0 | 1, car?: number): Generator<void, THREE.BufferGeometry> {
  const seats = new Geo({ floor: spec.floor, top: spec.ceiling }, mapColor('cabin-warm', '#fff1dc'));
  yield* seatsInto(seats, spec, seatsDrawn(spec, cab, ...saloonEnds(spec, cab), car), true);
  return seats.build();
}

/** A car's geometry; `lo`: the seats and tables plainer. */
export function carGeometry(spec: UnitSpec, cab: -1 | 0 | 1, front: boolean, pan = false, lo = false, car?: number): CarGeo {
  const rd = (w: number, h: number, d: number, r: number) => rounded(w, h, d, r, lo);
  const L = spec.car, hw = spec.halfW, iw = spec.inW, fl = spec.floor, liv = spec.livery;
  const col = (name: string, fb: string) => mapColor(name, fb);
  const body = col(liv.body, '#f4f5f7'), lower = col(liv.lower, '#262e6b'), band = col(liv.band, '#7d3f98'), roofC = col(liv.roof, '#5d636c');
  const under = col('underframe', '#2b2d31'), bogieC = col('bogie', '#1f2023'), yellow = col('warning', '#f2c230'), screen = col('windscreen', '#11151b');
  const wall = col('cabin-wall', '#e9e6de'), ceil = col('cabin-ceiling', '#f4f2ec'), floorC = col('cabin-floor', '#4a4f5c'), aisleC = col('cabin-aisle', '#5a5f6b');
  const trim = col('cabin-trim', '#8b9099'), rubber = col('cabin-rubber', '#2a2c30'), table = col('cabin-table', '#b9bcc2'), pole = col('cabin-pole', '#e8c33a');
  const rack = col('cabin-rack', '#a9b0b8'), seatC = col(liv.seat, '#3a3f8f'), head = col(liv.seatHead, '#d8d9de'), gang = col('gangway', '#1c1d20');
  const warm = col('cabin-warm', '#fff1dc'), cabIn = col('cab-inside', '#16181c');
  const shell = new Geo(null), inside = new Geo({ floor: fl, top: spec.ceiling }, warm), seats = new Geo({ floor: fl, top: spec.ceiling }, warm), glass = new Geo(null), lamps = new Geo(null), screens = new Geo(null);
  const nose = cab ? SHAPE[spec.nose].len : 0, sec = sectionOf(spec), side = sec.side;
  // the lining's half-width at a height: the spec's, or in from the leaning skin where that's nearer
  const lin = (y: number) => Math.min(iw, side(y) - 0.07);
  // the straight body runs from xa to xb; a cab end loses its nose's length to the loft
  // (a gangway end stops half the gap over the coupler short of the car's pitch, so cars stand apart: src/sim/units.ts)
  const g = spec.gap / 2, xa = cab === -1 ? -L / 2 + nose : -L / 2 + g, xb = cab === 1 ? L / 2 - nose : L / 2 - g;
  // outside: the livery's bands, each row of windows (a deck each on a double-deck unit), the cantrail; inside: this deck's
  // windows and its own cantrail; the doors at the vestibule's floor (the deck's own on a single-deck unit)
  const dd = spec.decks === 2, ent = spec.entry, r0 = spec.windowRows[0]!;
  const lowerTop = dd ? r0.floor + r0.sill - 0.4 : fl + 0.42, bandTop = lowerTop + 0.14, sill = fl + spec.sill, head_ = fl + spec.head, cant = sec.cant, cIn = fl + spec.cantIn;
  const rowsOut = spec.windowRows.map(r => [r.floor + r.sill, r.floor + r.head] as [number, number]);
  const livAt = (y: number) => (y < lowerTop ? lower : y < bandTop ? band : body);
  const doors = spec.doors.map(d => [d - spec.doorW / 2, d + spec.doorW / 2] as [number, number]);
  // a window running past the straight body's end (an end bay's wide pane on a short car) is trimmed to it, not left
  // out, or the seats in that bay face a blank wall; a sliver too narrow to read as a window is dropped
  const wins = windowsDrawn(spec, xa, xb);
  const inDoor = (x: number) => doors.some(([a, b]) => x > a && x < b);
  // the stretches of side wall between openings, at a band of height
  const spans = (cuts: [number, number][], from: number, to: number): [number, number][] => {
    const out: [number, number][] = []; let x = from;
    for (const [a, b] of [...cuts].sort((p, q) => p[0] - q[0])) { if (b <= from || a >= to) continue; if (a > x) out.push([x, a]); x = Math.max(x, b); }
    if (x < to) out.push([x, to]); return out;
  };
  const cabWall = cab === 1 ? L / 2 - spec.cab : cab === -1 ? -L / 2 + spec.cab : NaN;
  // the saloon: the car between its end walls (or cab), or on a double-deck unit the deck between its stairs
  const stairEnd = dd ? Math.min(...spec.stairs.map(x => Math.abs(x.to))) : 0;
  // (a bus's top deck runs from its stair at the back to the windscreen: src/sim/units.ts, busUnit)
  const bus = spec.id === 'bus' || spec.id === 'ferry', boat = spec.id === 'ferry', hung = spec.id === 'suspended';
  const [ia, ib] = saloonEnds(spec, cab);

  for (const s of [-1, 1]) {
    // the shell's skin follows the section (src: sectionOf): tucked in at the skirt, leaning in above the waist
    const skin = (a: number, b: number, y0: number, y1: number, c: C) => shell.skin(sec, a, b, y0, y1, s, c);
    const line = (a: number, b: number, y0: number, y1: number, c: C) => inside.skin(sec, a, b, y0, y1, s, c, lin, true);
    // outside: below the windows (lower, band, body), the pillars, above the windows; doorways left open
    {
      // in bands of height: the livery's, then solid or cut by the windows by turns, a row of windows a deck
      const cuts = [sec.bottom, lowerTop, bandTop, ...rowsOut.flat(), cant];
      for (let k = 0; k + 1 < cuts.length; k++) {
        const y0 = cuts[k]!, y1 = cuts[k + 1]!, glazed = k >= 2 && k % 2 === 1 && k < cuts.length - 2, c = k === 0 ? lower : k === 1 ? band : body;
        for (const [a, b] of spans(glazed ? [...doors, ...wins] : doors, xa, xb)) skin(a, b, y0, y1, c);
      }
    }
    // over each doorway, the body above the door; under it, down to the skirt, where the vestibule is above the bottom
    for (const [a, b] of doors) if (a > xa && b < xb) { skin(a, b, ent + spec.doorH, cant, body); if (dd) skin(a, b, sec.bottom, ent, livAt(ent - 0.01)); }
    // inside: the lining, the same openings, a heater duct along the floor, the reveals and frames round each window
    const zd = lin(fl + spec.doorH), zi0 = s > 0 ? zd : -zd - 0.03, zi1 = s > 0 ? zd + 0.03 : -zd;
    for (const [a, b] of spans(doors, ia, ib)) { line(a, b, fl, sill, wall); inside.box(a, b, fl, fl + 0.22, s > 0 ? iw - 0.1 : -iw, s > 0 ? iw : -iw + 0.1, trim); }
    for (const [a, b] of spans([...doors, ...wins], ia, ib)) line(a, b, sill, head_, wall);
    for (const [a, b] of spans(doors, ia, ib)) line(a, b, head_, cIn - 0.25, wall);
    for (const [a, b] of doors) if (a > ia && b < ib) { line(a, b, fl + spec.doorH, cIn - 0.25, wall); inside.box(a - 0.06, a, fl, fl + spec.doorH, zi0, zi1, rubber); inside.box(b, b + 0.06, fl, fl + spec.doorH, zi0, zi1, rubber); }
    // the reveal between lining and skin, at its narrowest (the head), and the pane set in the skin's lean
    const zl = lin(head_), zo = side(head_) - 0.04, rz0 = s > 0 ? zl : -zo, rz1 = s > 0 ? zo : -zl;
    const zp = side((sill + head_) / 2) - 0.06, pz = s * zp;
    // the other deck's panes, outside only
    for (const [y0, y1] of rowsOut) if (Math.abs(y0 - sill) > 0.05) for (const [a, b] of wins) {
      glass.skin(sec, a + 0.03, b - 0.03, y0, y1, s, body, y => side(y) - 0.05);
      glass.skin(sec, a + 0.03, b - 0.03, y0, y1, s, body, y => side(y) - 0.058, true);
    }
    for (const [a, b] of wins) {
      inside.box(a, b, sill - 0.03, sill, rz0 - (s > 0 ? 0.05 : 0), rz1 + (s > 0 ? 0 : 0.05), trim);   // the sill ledge
      inside.box(a, b, head_, head_ + 0.03, rz0, rz1, trim);
      inside.box(a, a + 0.03, sill, head_, rz0, rz1, trim); inside.box(b - 0.03, b, sill, head_, rz0, rz1, trim);
      // the rubber round the pane, and the pane, with a slight tint
      inside.box(a + 0.03, b - 0.03, sill, sill + 0.035, pz - 0.012, pz + 0.012, rubber); inside.box(a + 0.03, b - 0.03, head_ - 0.035, head_, pz - 0.012, pz + 0.012, rubber);
      inside.box(a + 0.03, a + 0.065, sill, head_, pz - 0.012, pz + 0.012, rubber); inside.box(b - 0.065, b - 0.03, sill, head_, pz - 0.012, pz + 0.012, rubber);
      // the pane: its outer face, and its inner one (the rain on the glass is drawn on the face towards the eye)
      glass.skin(sec, a + 0.03, b - 0.03, sill, head_, s, body, y => side(y) - 0.05);
      glass.skin(sec, a + 0.03, b - 0.03, sill, head_, s, body, y => side(y) - 0.058, true);
    }
    // the cantrail's inside, curving into the ceiling
    const zc = lin(cIn - 0.15);
    inside.box(ia, ib, cIn - 0.25, cIn - 0.05, s > 0 ? zc - 0.18 : -zc, s > 0 ? zc : -zc + 0.18, ceil);
    // luggage racks over the windows, on brackets
    // (none on a double-deck unit's decks, too low for them)
    const rkY = Math.max(fl + 1.9, head_ + 0.06), zr = lin(rkY), rk0 = s > 0 ? zr - 0.34 : -zr, rk1 = s > 0 ? zr : -zr + 0.34;
    if (!dd && !spec.rooms) inside.box(ia + 0.4, ib - 0.4, rkY, rkY + 0.03, rk0, rk1, rack);
    if (!dd && !spec.rooms) inside.box(ia + 0.4, ib - 0.4, rkY - 0.04, rkY + 0.03, s > 0 ? rk0 : rk1 - 0.02, s > 0 ? rk0 + 0.02 : rk1, trim);
    if (!dd && !spec.rooms) for (let x = ia + 1; x < ib - 0.5; x += 2.2) if (!inDoor(x)) inside.box(x - 0.02, x + 0.02, rkY - 0.1, rkY + 0.03, rk0, rk1, trim);
  }
  // a sleeper's rooms (UnitSpec.rooms): a partition at each room's start (and the last's end), the corridor wall with
  // each room's door, shut, and the room's lowered ceiling; tools/models/mark-5-sleeper.py draws the same in Blender
  if (spec.rooms) {
    const { length: rl, corridor: cw } = spec.rooms, veneer = col('berth-veneer', '#c8ab82'), blind = col('berth-blind', '#3d4a52'), light = col('cabin-light', '#fff3d9'), zo = lin(sill), top = fl + spec.ceiling - 0.05;
    const us = [...new Set(seatsDrawn(spec, cab, ia, ib, car).map(st => st.u))].sort((a, b) => a - b);
    for (const [k, u] of us.entries()) {
      const x0 = u - 0.5, x1 = u + rl - 0.5, [d0, d1] = roomDoor(spec, u);
      inside.box(x0, d0, fl, top, cw - 0.03, cw + 0.03, veneer); inside.box(d1, x1, fl, top, cw - 0.03, cw + 0.03, veneer);
      inside.box(d0, d1, fl + 2.0, top, cw - 0.03, cw + 0.03, veneer); inside.box(d0, d1, fl, fl + 2.0, cw - 0.02, cw + 0.02, wall);
      for (const x of k === us.length - 1 ? [x0, x1] : [x0]) inside.box(x - 0.03, x + 0.03, fl, top, cw, zo, veneer);
      inside.box(x0, x1, fl + 2.08, fl + 2.11, cw, zo, ceil);
      // the room's lamp, and its window's roller blind: the cassette over the glass, the blind's edge showing below it
      lamps.box(u + 0.35, u + 0.95, fl + 2.06, fl + 2.08, 0.15, 0.55, light);
      for (const [a, b] of wins) if (a < x1 && b > x0) {
        const za = lin(head_) - 0.12, zb = lin(head_);
        inside.box(a - 0.04, b + 0.04, head_ + 0.01, head_ + 0.11, za, zb, veneer);
        inside.box(a, b, head_ - 0.07, head_ + 0.01, zb - 0.035, zb - 0.02, blind);
      }
    }
    // the corridor's own ceiling, lower than the rooms', and its strip of light along it
    if (us.length) inside.box(us[0]! - 0.5, us[us.length - 1]! + rl - 0.5, fl + 2.0, fl + 2.03, -spec.inW, cw, ceil);
    if (us.length) lamps.box(us[0]! - 0.3, us[us.length - 1]! + rl - 0.7, fl + 1.98, fl + 2.0, (-spec.inW + cw) / 2 - 0.06, (-spec.inW + cw) / 2 + 0.06, light);
  }
  // the roof, outside; the ends; the underframe and bogies
  const roofRing = roofProfile(spec, side(cant), cant, ROOF_RISE);
  shell.add(loft([{ x: xa, pts: roofRing }, { x: xb, pts: roofRing }], () => roofC, false));
  // roof equipment, seen from above and from the hills: air-conditioning and vent boxes in a row, and a pantograph on
  // the cars that carry one (the diesel Voyager has exhaust vents instead)
  {
    const gear = col('roof-gear', '#8e949c'), panC = col('pantograph', '#2c3036'), top = cant + ROOF_RISE * 0.96, electric = !spec.diesel;
    const x0 = Math.max(xa, -L / 2) + 1.6, x1 = Math.min(xb, L / 2) - 1.6;
    for (let x = x0; x < x1 - 1.2; x += 3.4) {
      if (pan && Math.abs(x - 0) < 2.4) continue;
      shell.box(x, x + 1.5, top - 0.04, top + 0.17, -0.42, 0.42, gear);
      shell.box(x + 0.15, x + 1.35, top + 0.17, top + 0.2, -0.36, 0.36, panC);
      if (!electric) shell.box(x + 1.7, x + 1.9, top - 0.04, top + 0.12, -0.18, 0.18, panC);
    }
    if (pan) {
      shell.box(-1.1, 1.1, top - 0.04, top + 0.12, -0.5, -0.36, panC); shell.box(-1.1, 1.1, top - 0.04, top + 0.12, 0.36, 0.5, panC);   // the base frame
      for (const z of [-0.43, 0.43]) shell.box(-0.04, 0.04, top + 0.1, top + 0.16, z - 0.03, z + 0.03, gear);                             // insulators
      shell.box(-0.78, 0.62, top + 0.16, top + 0.2, -0.4, -0.36, panC, 0.9, -0.78, top + 0.16);                                          // the lower arms
      shell.box(-0.78, 0.62, top + 0.16, top + 0.2, 0.36, 0.4, panC, 0.9, -0.78, top + 0.16);
      shell.box(0.24, 0.9, top + 0.9, top + 0.93, -0.08, 0.08, panC, -0.5, 0.24, top + 0.9);                                             // the upper arm
      shell.box(0.4, 0.62, top + 1.4, top + 1.45, -0.7, 0.7, panC);                                                                      // the collector head
    }
  }
  // a ferry's hull: dark, from below the water up to the saloon, pointed at the bow and rounded off at the stern
  if (boat) {
    shell.box(-L / 2, L / 2, -0.7, sec.bottom, -hw - 0.3, hw + 0.3, lower);
    for (let k = 1; k <= 6; k++) { const w = (hw + 0.3) * (1 - k / 7); shell.box(L / 2 + (k - 1) * 0.9, L / 2 + k * 0.9, -0.7 + k * 0.08, sec.bottom, -w, w, lower); }
    for (let k = 1; k <= 2; k++) { const w = (hw + 0.3) * (1 - k / 4); shell.box(-L / 2 - k * 0.8, -L / 2 - (k - 1) * 0.8, -0.5, sec.bottom, -w, w, lower); }
    // the band down each side, and the bow's foredeck grey
    for (const z of [-1, 1]) shell.box(-L / 2, L / 2, sec.bottom - 0.25, sec.bottom - 0.1, z > 0 ? hw + 0.3 : -hw - 0.32, z > 0 ? hw + 0.32 : -hw - 0.3, band);
    shell.box(L / 2, L / 2 + 5.4, sec.bottom, sec.bottom + 0.02, -hw * 0.9, hw * 0.9, roofC);
  } else if (hung) {
    // a suspension railway's car: no underframe or bogies, but a hanger at each end of the section up from the roof to
    // its running gear on the beam (src/render/line/line.ts, buildBeam; SUSPENDED_BEAM over the rail level)
    for (const e of [-1, 1]) {
      const x = e * (L / 2 - 2.4);
      shell.box(x - 0.18, x + 0.18, sec.crown - 0.05, SUSPENDED_BEAM + 0.2, -0.16, 0.16, under);
      shell.box(x - 1.0, x + 1.0, SUSPENDED_BEAM + 0.2, SUSPENDED_BEAM + 1.15, -0.62, 0.62, bogieC);
    }
  } else shell.box(xa + 0.3, xb - 0.3, Math.max(0.12, sec.bottom - 0.4), sec.bottom, -hw + 0.25, hw - 0.25, under);
  const outline = bodyProfile(spec);
  for (const e of boat ? [] : [-1, 1]) {
    const bx = e * (L / 2 - BOGIE_IN);
    if (!hung) {
      shell.box(bx - 1.3, bx + 1.3, 0.25, 0.85, -1.05, 1.05, bogieC);
      for (const w of [-0.9, 0.9]) for (const z of [-0.78, 0.72]) shell.box(bx + w - 0.42, bx + w + 0.42, 0.02, 0.86, z, z + 0.06, under);
    }
    if (bus) {
      // a bus's ends: the front a frame round a pane a deck (the windscreen below, the top deck's above), the back a
      // plain wall with its upper pane
      const ex = e * L / 2, w0 = e < 0 ? ex : ex - 0.05, w1 = e < 0 ? ex + 0.05 : ex, ys = [sec.bottom, ...rowsOut.flat(), cant];
      for (let k = 0; k + 1 < ys.length; k++) {
        const y0 = ys[k]!, y1 = ys[k + 1]!, glazed = k % 2 === 1 && (e > 0 || k === ys.length - 3);
        if (!glazed) { shell.box(w0, w1, y0, y1, -hw, hw, livAt((y0 + y1) / 2)); continue; }
        shell.box(w0, w1, y0, y1, -hw, -hw + 0.12, body); shell.box(w0, w1, y0, y1, hw - 0.12, hw, body);
        glass.box(w0 + 0.01, w1 - 0.01, y0, y1, -hw + 0.12, hw - 0.12, body);
      }
      continue;
    }
    if (e === -1 ? cab !== -1 : cab !== 1) {
      // a gangway end: the end wall, and half the gap to the next car: the dark bellows of the gangway (its folds a
      // little proud), and the coupler under it, meeting the next car's half at the pitch's end
      const ex = e * (L / 2 - g), w0 = e < 0 ? ex : ex - 0.05, w1 = e < 0 ? ex + 0.05 : ex, ox = e * (L / 2 + 0.02);
      const g0 = Math.min(ex, ox), g1 = Math.max(ex, ox);
      shell.cap(outline, e < 0 ? w0 : w1, e, body);
      shell.box(g0, g1, ent - 0.08, ent + 2.12, -0.6, 0.6, gang);
      for (let k = 1; k <= 2; k++) { const x = ex + e * g * k / 3; shell.box(x - 0.03, x + 0.03, ent - 0.1, ent + 2.15, -0.64, 0.64, col('gangway-fold', '#2e3036')); }
      shell.box(g0, g1, ent - 0.62, ent - 0.42, -0.14, 0.14, under);
    }
  }
  // inside: the floor (an aisle down it, yellow edges at the doorways), the ceiling with its light strips, the ends
  inside.box(ia, ib, fl - (dd ? 0.18 : 0.05), fl, -iw, iw, floorC);
  inside.box(ia, ib, fl, fl + 0.004, spec.aisleV - 0.22, spec.aisleV + 0.22, aisleC);
  for (const [a, b] of doors) { inside.box(a, b, fl, fl + 0.006, -iw, iw, aisleC); for (const s of [-1, 1]) inside.box(a, b, fl, fl + 0.008, s > 0 ? iw - 0.08 : -iw, s > 0 ? iw : -iw + 0.08, yellow); }
  const ceilRing = roofProfile(spec, lin(cIn - 0.32) - 0.15, cIn - 0.32, spec.ceilRise * (iw - 0.15) / hw);
  inside.add(loft([{ x: ia, pts: ceilRing }, { x: ib, pts: ceilRing }], () => ceil, false));
  const lampY = dd ? cIn - 0.32 + spec.ceilRise * 0.9 : cant + 0.035;
  if (!spec.rooms) for (const z of [-0.5, 0.5]) lamps.box(ia + 0.5, ib - 0.5, lampY - 0.015, lampY + 0.015, z - 0.09, z + 0.09, col('cabin-light', '#fff3d9'));
  for (const e of [-1, 1]) {
    const ex = e < 0 ? ia : ib, w0 = e < 0 ? ex - 0.06 : ex, w1 = e < 0 ? ex : ex + 0.06;
    const ze = lin(cIn), wTop = dd ? cIn + spec.ceilRise * 0.6 : cIn + 0.2;
    // a bus's front, inside: only a ledge under the windscreen
    if (bus && e > 0) { inside.box(w0, w1, fl, fl + spec.sill, -ze, ze, wall); inside.box(w0 - 0.25, w1, fl + spec.sill - 0.03, fl + spec.sill, -ze, ze, trim); continue; }
    // a cab seen through (UnitSpec.cabView): its back wall glass above the waist, the driver's windscreen beyond
    if (spec.cabView && front && e > 0 && !dd) { inside.box(w0, w1, fl, fl + 0.9, -ze, ze, wall); inside.box(w0 - 0.2, w1, fl + 0.87, fl + 0.9, -ze, ze, trim); glass.box(w0, w1, fl + 0.9, wTop, -ze, ze, body); continue; }
    inside.box(w0, w1, fl, wTop, -ze, -0.5, wall); inside.box(w0, w1, fl, wTop, 0.5, ze, wall); inside.box(w0, w1, fl + Math.min(2.0, spec.ceiling - 0.05), wTop, -0.5, 0.5, wall);
    if (dd) {
      // the opening to the stair: a frame, no door
      inside.box(w0, w1, fl, fl + spec.ceiling - 0.05, -0.5, -0.44, rubber); inside.box(w0, w1, fl, fl + spec.ceiling - 0.05, 0.44, 0.5, rubber);
    } else {
      // the end door: a frame with a window (the cab's door at a cab end, the cab dark beyond it)
      inside.box(w0, w1, fl, fl + 2.0, -0.5, -0.44, rubber); inside.box(w0, w1, fl, fl + 2.0, 0.44, 0.5, rubber);
      inside.box(w0, w1, fl, fl + 1.1, -0.44, 0.44, trim); inside.box(w0, w1, fl + 1.75, fl + 2.0, -0.44, 0.44, trim);
      glass.box(w0, w1, fl + 1.1, fl + 1.75, -0.44, 0.44, body);
    }
  }
  // poles at the vestibules
  for (const [a, b] of doors) for (const x of [a - 0.18, b + 0.18]) for (const z of [-iw + 0.32, iw - 0.32]) inside.box(x - 0.02, x + 0.02, ent, dd ? ent + 2.2 : cant - 0.05, z - 0.02, z + 0.02, pole);
  if (dd) {
    // a double-deck car's vestibules: the floor at the doors' level, plain walls with the doorways, a ceiling, and the
    // stair from each up or down to this deck between low walls
    const iEnd = L / 2 - g - 0.12, step = col('cabin-step', '#6b707c'), lo = Math.min(ent, fl);
    for (const st of spec.stairs) {
      const e = Math.sign(st.from), a = st.from, b = st.to;
      if ((e < 0 && cab === -1) || (e > 0 && cab === 1)) continue;
      // the vestibule, from the stair's foot to the car's end
      const v0 = e > 0 ? a : -iEnd, v1 = e > 0 ? iEnd : a;
      inside.box(v0, v1, ent - 0.05, ent, -iw, iw, floorC);
      const zv = lin(ent + 2.3);
      for (const sd of [-1, 1]) for (const [p, q] of spans(doors, v0, v1)) inside.box(p, q, ent, ent + 2.25, sd > 0 ? zv - 0.04 : -zv, sd > 0 ? zv : -zv + 0.04, wall);
      inside.box(v0, v1, ent + 2.25, ent + 2.3, -zv, zv, ceil);
      // the stair: steps of about 0.2 m from the vestibule (from) to the deck (to), and its walls
      const n = Math.max(2, Math.ceil(Math.abs(fl - ent) / 0.2));
      for (let k = 0; k < n; k++) {
        const x0 = a + (b - a) * k / n, x1 = a + (b - a) * (k + 1) / n, y = ent + (fl - ent) * (k + 1) / n;
        inside.box(Math.min(x0, x1), Math.max(x0, x1), lo - 0.05, y, -0.48, 0.48, k % 2 ? floorC : step);
      }
      for (const sd of [-1, 1]) inside.box(Math.min(a, b), Math.max(a, b), lo, Math.max(ent, fl) + 1.2, sd * 0.5 - 0.02, sd * 0.5 + 0.02, wall);
    }
    // the other deck, seen through its windows from outside: its floor and ceiling, and a plain block for each row of
    // seats (it has no seats of its own: only the passenger's deck is seated)
    const other = spec.windowRows.find(r => Math.abs(r.floor - fl) > 0.05);
    if (other) {
      const of = other.floor, top = of + (of < fl ? fl - of - 0.18 : spec.cantIn), zo = lin(of + 1.0);
      inside.box(ia, ib, of - 0.05, of, -zo, zo, floorC);
      if (of < fl) { /* the lower deck's ceiling is this deck's floor */ } else inside.box(ia, ib, top, top + 0.05, -lin(top), lin(top), ceil);
      for (const r of spec.rows) for (const sd of [-1, 1]) {
        const bx = r.u - r.facing * 0.27, z0 = sd > 0 ? spec.aisleV + 0.24 : -zo + 0.04, z1 = sd > 0 ? zo - 0.04 : spec.aisleV - 0.24;
        inside.box(bx - 0.06, bx + 0.06, of + 0.2, of + CUSHION + 0.75, z0, z1, seatC);
        inside.box(r.u - 0.22, r.u + 0.22, of + 0.2, of + CUSHION, z0, z1, seatC);
      }
    }
  }
  // the seats, the tables, the grab handles
  const seatList = seatsDrawn(spec, cab, ia, ib, car);
  // the car's places on board (UnitSpec.aboard): a café's counter, a galley's wall
  if (car !== undefined) aboardInto(inside, spec, car);
  const halfSeat = spec.seatW / 2 - 0.015;
  addSeats(seats, spec, seatList, lo);
  for (const st of seatList) {
    const f = st.facing, u = st.u, cy = fl + CUSHION, bx = u - f * 0.27;
    // the frame and leg under it
    inside.box(u - 0.2, u + 0.2, fl + 0.06, cy - 0.09, st.v - 0.04, st.v + 0.04, rubber);
    if (st.aisle) {
      const top = cy + 0.8, gx = bx - f * 0.02, az = st.v + (st.v < spec.aisleV ? halfSeat : -halfSeat);
      inside.box(gx - 0.03, gx + 0.03, top - 0.02, top + 0.05, az - 0.06, az + 0.06, trim);   // the grab handle
      inside.box(u - 0.2, u + 0.16, cy + 0.12, cy + 0.17, az - 0.03, az + 0.03, rubber);          // the armrest
    }
  }
  // tables between facing rows marked with one
  const tabled = new Set<number>();
  for (const st of seatList) if (st.table && st.facing === 1) {
    const c = st.u + 0.7, key = Math.round(c * 10) * (st.v < spec.aisleV ? -1 : 1);
    if (tabled.has(key)) continue; tabled.add(key);
    const left = st.v < spec.aisleV, za = left ? -iw + 0.02 : spec.aisleV + 0.24, zb = left ? spec.aisleV - 0.24 : iw - 0.02;
    inside.box(c - 0.27, c + 0.27, fl + 0.72, fl + 0.75, za, zb, table);
    inside.box(c - 0.27, c + 0.27, fl + 0.705, fl + 0.72, za, zb, trim);
    inside.box(c - 0.04, c + 0.04, fl, fl + 0.705, (za + zb) / 2 - 0.04, (za + zb) / 2 + 0.04, rubber);
  }
  // the cab nose: the body's section carried forward and drawn in to the front, as round in plan as the unit's shape
  // says (a superellipse from the full width to nothing at the tip), its top stopping short so the windscreen rakes
  // back, the roof dropping to it; then the windscreen, the cab's side windows, the yellow front, the lamps
  if (cab) {
    const sh = SHAPE[spec.nose], prof = bodyProfile(spec), N = 16, bottom = sec.bottom, tall = sec.crown - bottom;
    const at = (z: number, y: number, p: number): [number, number, number] => {
      const hf = Math.min(1, Math.max(0, (y - bottom) / tall)), plan = Math.pow(Math.max(0, 1 - Math.pow(p, sh.blunt)), 1 / sh.blunt);
      return [sh.len * (1 - sh.rake * Math.pow(hf, 1.5)) * p, bottom + (y - bottom) * (1 - sh.drop * Math.pow(p, 1.5)), z * plan];
    };
    const rings: [number, number, number][][] = [], ps: number[] = [];
    for (let i = 0; i <= N; i++) {
      const p = 1 - Math.pow(1 - i / N, 1.7); ps.push(p);
      const ring = prof.map(([z, y]) => { const q = at(z, y, p); q[0] = cab === 1 ? xb + q[0] : xa - q[0]; return q; });
      rings.push(cab === -1 ? ring.reverse() : ring);
    }
    const colour = (i: number, k: number): C => {
      const p = ps[i]!, [, y] = prof[cab === -1 ? prof.length - 1 - k : k]!, hf = (y - bottom) / tall;
      // the windscreen (a seen-through cab's deep, down nearly to the floor, as a tram's: the view ahead from the seat)
      if (hf > (spec.cabView ? 0.3 : 0.47) && hf < 0.87 && p > sh.screen) return screen;
      if (hf > 0.56 && hf < 0.82 && p > 0.12 && p < sh.screen - 0.1) return screen; // the cab's side window
      if (p > sh.yellow && hf < 0.87) return yellow;                              // the warning panel round the front
      if (hf >= 0.87) return roofC;
      return livAt(y);
    };
    // the windscreen and the cab's side windows glass: a seen-through cab's (UnitSpec.cabView: a tram's, behind the
    // driver), and every single-deck cab's, its inside dark behind them (Walk the train: the view out through the cab
    // from its door's window, ahead from the front, back along the line from the rear)
    if ((spec.cabView && front) || !dd) {
      const pane = (i: number, k: number) => colour(i, k) === screen && colour(i + 1, k) === screen && colour(i, k + 1) === screen && colour(i + 1, k + 1) === screen;
      shell.add(loft3(rings, colour, (i, k) => !pane(i, k)));
      glass.add(loft3(rings, () => body, pane));
      if (!(spec.cabView && front)) {
        // dark from outside as ever; from inside the car, its lining dark over the nose's inside round the glass
        screens.add(loft3(rings, colour, pane));
        const mid = (bottom + sec.crown) / 2, x0 = cab === 1 ? xb : xa, inset = rings.map(r => r.map(([x, y, z]): [number, number, number] => [x0 + (x - x0) * 0.94, mid + (y - mid) * 0.96, z * 0.95]));
        inside.add(loft3(inset, () => cabIn, (i, k) => !pane(i, k)));
      }
    } else shell.add(loft3(rings, colour));
    // lamps: headlights at the front, tail lights at the back
    const lc = front ? col('headlight', '#fff6dd') : col('tail', '#ff3b2f');
    for (const s of [-1, 1]) {
      const [lx, ly, lz] = at(s * spec.halfW * 0.6, ent + 0.32, 0.9), x = cab === 1 ? xb + lx + 0.02 : xa - lx - 0.02;
      // (proud of the nose, none of it inside: the cab's lining is just in from its skin)
      lamps.box(cab === 1 ? x - 0.02 : x - 0.06, cab === 1 ? x + 0.06 : x + 0.02, ly - 0.07, ly + 0.07, lz - 0.12, lz + 0.12, lc);
    }
    // the cab's back wall, inside: glass above the waist where the cab is seen through
    if (!dd && spec.cabView && front) { inside.box(cabWall - 0.03, cabWall + 0.03, fl, fl + 0.9, -iw, iw, wall); glass.box(cabWall - 0.01, cabWall + 0.01, fl + 0.9, cIn, -iw, iw, body); }
    else if (!dd) {
      // else a wall with the cab door in its middle (the end door's, drawn with the car's ends), dark on the cab's side
      // as the cab is
      const top = cIn + 0.2, dw = 0.5, g0 = fl + 1.1, g1 = fl + 1.75, c = cab, face = cabWall + c * 0.07;
      const f0 = Math.min(face, face + c * 0.01), f1 = Math.max(face, face + c * 0.01);
      inside.box(f0, f1, fl, top, -iw, -dw, cabIn); inside.box(f0, f1, fl, top, dw, iw, cabIn);
      inside.box(f0, f1, fl + 2.0, top, -dw, dw, cabIn); inside.box(f0, f1, fl, g0, -dw, dw, cabIn); inside.box(f0, f1, g1, fl + 2.0, -dw, dw, cabIn);
      // (its floor to where the nose begins: the nose's own dark lining is drawn with it, above)
      const end = cab === 1 ? xb : xa, d0 = Math.min(cabWall + c * 0.05, end), d1 = Math.max(cabWall + c * 0.05, end);
      if (d1 > d0) inside.box(d0, d1, fl - 0.02, fl + 0.01, -iw * 0.9, iw * 0.9, cabIn);
    }
  }
  return { shell: shell.build(), inside: inside.build(), seats: seats.build(), glass: glass.build(), lamps: lamps.build(), screen: screens.build() };
}

/** A door leaf on side s (+1 right) at x along the car and z out from its middle: the right side's as built, the left's
 *  turned half round (so it still faces out). */
export function leafMatrix(spec: UnitSpec, s: number, x: number, z: number, out = new THREE.Matrix4()): THREE.Matrix4 {
  return out.makeRotationY(s < 0 ? Math.PI : 0).setPosition(x, spec.entry, z);
}
/** A door leaf, centred: a panel with a window, in the doors' colour; and its pane. */
export function leafGeometry(spec: UnitSpec): { leaf: THREE.BufferGeometry; pane: THREE.BufferGeometry } {
  const w = spec.doorW / spec.leaves, h = spec.doorH, c = mapColor(spec.livery.door, '#2f3a8c'), r = mapColor('cabin-rubber', '#2a2c30');
  const g = new Geo(null), p = new Geo(null), x0 = -w / 2, x1 = w / 2, wy0 = 0.95, wy1 = 1.8, d = 0.035;
  g.box(x0, x1, 0, wy0, -d, d, c); g.box(x0, x1, wy1, h, -d, d, c);
  g.box(x0, x0 + 0.1, wy0, wy1, -d, d, c); g.box(x1 - 0.1, x1, wy0, wy1, -d, d, c);
  g.box(x0, x1, 0.02, 0.06, d, d + 0.01, mapColor('warning', '#f2c230'));
  g.box(x0 + 0.1, x1 - 0.1, wy0, wy0 + 0.03, -d - 0.005, d + 0.005, r);
  p.box(x0 + 0.1, x1 - 0.1, wy0, wy1, -0.004, 0.004, c);
  // bent in to follow the body's lean (it's drawn for the right side; the left's is turned round, not mirrored)
  const sec = sectionOf(spec), bend = (geo: THREE.BufferGeometry) => {
    const pos = geo.getAttribute('position') as THREE.BufferAttribute, nrm = geo.getAttribute('normal') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const y = spec.entry + pos.getY(i), d = sec.slope(y);
      pos.setZ(i, pos.getZ(i) + sec.side(y) - spec.halfW);
      if (Math.abs(nrm.getZ(i)) > 0.5) { const L = Math.hypot(d, 1); nrm.setXYZ(i, nrm.getX(i), -d * Math.sign(nrm.getZ(i)) / L, nrm.getZ(i) / L); }
    }
    return geo;
  };
  return { leaf: bend(g.build()), pane: bend(p.build()) };
}

// ---- the train ----

/** A car as drawn: its group, what's drawn only near (inside), its seats in full and plainer, its doors' leaves and panes. */
export interface CarView { group: THREE.Group; inside: THREE.Object3D[]; seats: THREE.Mesh; seatsLo: THREE.Mesh; leaves: THREE.InstancedMesh; panes: THREE.InstancedMesh; mid: number; screen: THREE.Mesh | null }

export class TrainView {
  readonly group = new THREE.Group();
  readonly cars: CarView[] = [];
  readonly spec: UnitSpec;
  private mats: THREE.Material[] = [];
  private geos: THREE.BufferGeometry[] = [];
  /** The far seats still to build, a kind of car each (the cars of a kind share them), and the empty stand-in. */
  private farTodo: { key: string; cab: -1 | 0 | 1; car: number; meshes: THREE.Mesh[]; steps: Generator<void, THREE.BufferGeometry> | null }[] = [];
  private farEmpty = new THREE.BufferGeometry(); private gone = false;
  private doorState = -1; private doorSide: string | null = null;
  private tp: TrackPoint = { x: 0, z: 0, dx: 0, dz: 0 }; private tq: TrackPoint = { x: 0, z: 0, dx: 0, dz: 0 };
  private m = new THREE.Matrix4(); 
  /** A sleeper's upper berths, a car's to an instanced mesh, one a room (UnitSpec.rooms): stowed, or let down. */
  private uppers: THREE.InstancedMesh[] = [];

  /** The windows' glass and the painted body, for the weather and the light (src/render/weather.ts). */
  readonly glass: THREE.MeshStandardMaterial; readonly paint: THREE.MeshStandardMaterial[];

  constructor(spec: UnitSpec, env: THREE.Texture | null, shadows: boolean) {
    this.spec = spec; this.group.name = 'train';
    const shellMat = soften(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.15, envMap: env, envMapIntensity: 0.7, side: THREE.DoubleSide }), 0.2, 0.35);
    const insideMat = selfLit(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    const seatMat = selfLit(new THREE.MeshBasicMaterial({ vertexColors: true, map: moquette() }));
    const glassMat = glassy(new THREE.MeshStandardMaterial({ color: mapColor('glass', '#8fa7b6'), transparent: true, opacity: 0.1, roughness: 0.05, metalness: 0.3, envMap: env, envMapIntensity: 0.5, depthWrite: false, side: THREE.DoubleSide }));
    const lampMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    const leafMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.1, envMap: env, envMapIntensity: 0.6 });
    this.mats.push(shellMat, insideMat, seatMat, glassMat, lampMat, leafMat);
    this.glass = glassMat; this.paint = [shellMat, leafMat];
    const kinds = new Map<string, CarGeo>();
    // (one geometry for each kind of car: its cab, pantograph and places on board)
    const geoFor = (cab: -1 | 0 | 1, front: boolean, pan: boolean, car: number) => { const k = `${cab}${front}${pan}${aboardKey(spec, car)}`; let g = kinds.get(k); if (!g) { g = carGeometry(spec, cab, front, pan, false, car); kinds.set(k, g); this.geos.push(g.shell, g.inside, g.seats, g.glass, g.lamps, g.screen); } return g; };
    /** The plainer seats, for a car seen from another (the rest of that geometry isn't needed). */
    // the far seats are built after the first frame (farSeats): until then they're empty, and only a car seen from
    // another shows them
    const empty = this.farEmpty; this.geos.push(empty);
    const leaf = leafGeometry(spec);
    this.geos.push(leaf.leaf, leaf.pane);
    const nLeaves = spec.doors.length * 2 * spec.leaves;
    let upperGeo: THREE.BufferGeometry | null = null;
    for (let k = 0; k < spec.cars; k++) {
      const cab: -1 | 0 | 1 = spec.id === 'bus' || spec.id === 'ferry' ? 0 : cabOf(spec, k);
      // a pantograph on the second car of a short unit, and on two cars of a long one (not the diesel Voyager)
      const pan = cab === 0 && !spec.diesel && (spec.cars <= 4 ? k === 1 : k === 2 || k === spec.cars - 3);
      const g = geoFor(cab, cab === 1, pan, k);
      const group = new THREE.Group(); group.name = `car${k}`; group.rotation.order = 'YZX';
      const shell = new THREE.Mesh(g.shell, shellMat); shell.castShadow = shadows; shell.receiveShadow = shadows;
      const inside = new THREE.Mesh(g.inside, insideMat), seats = new THREE.Mesh(g.seats, seatMat), glass = new THREE.Mesh(g.glass, glassMat), lamps = new THREE.Mesh(g.lamps, lampMat);
      glass.renderOrder = 2;
      const leaves = new THREE.InstancedMesh(leaf.leaf, leafMat, nLeaves), panes = new THREE.InstancedMesh(leaf.pane, glassMat, nLeaves);
      panes.renderOrder = 2; leaves.castShadow = shadows;
      const seatsLo = new THREE.Mesh(empty, seatMat); seatsLo.name = 'seats-far'; seatsLo.visible = false;
      const fk = `${cab}${aboardKey(spec, k)}`, todo = this.farTodo.find(f => f.key === fk) ?? this.farTodo[this.farTodo.push({ key: fk, cab, car: k, meshes: [], steps: null }) - 1]!; todo.meshes.push(seatsLo);
      shell.name = 'shell'; inside.name = 'inside'; seats.name = 'seats'; glass.name = 'glass'; lamps.name = 'head-lamps'; leaves.name = 'doors'; panes.name = 'door-panes';
      group.add(shell, inside, seats, seatsLo, glass, lamps, leaves, panes);
      // a cab's windscreen, dark from outside (none in a car without a cab)
      const screen = g.screen.getAttribute('position')?.count ? new THREE.Mesh(g.screen, shellMat) : null;
      if (screen) { screen.name = 'windscreen'; group.add(screen); }
      this.group.add(group);
      const near: THREE.Object3D[] = [inside, seats, panes];
      if (spec.rooms) {
        const list = seatsOf(spec, k);
        if (!upperGeo) { upperGeo = upperGeometry(spec); this.geos.push(upperGeo); }
        const up = new THREE.InstancedMesh(upperGeo, insideMat, Math.max(1, list.length)); up.name = 'uppers'; up.count = list.length;
        list.forEach((st, i) => up.setMatrixAt(i, upperAt(spec, st, false, this.m)));
        group.add(up); near.push(up); this.uppers.push(up);
      }
      this.cars.push({ group, inside: near, seats, seatsLo, leaves, panes, mid: carMiddle(spec, k), screen });
    }
    this.setDoors(0, null);
  }

  /** A sleeper's rooms with two aboard: about a third of the other rooms have their upper berth let down, by rule from
   *  the journey's seed (cosmetic: it changes nothing of the journey); the passenger's own room keeps its stowed. */
  twoInRooms(seed: number, rideCar: number, own: number): void {
    const sp = this.spec; if (!sp.rooms) return;
    for (const [k, up] of this.uppers.entries()) {
      seatsOf(sp, k).forEach((st, i) => up.setMatrixAt(i, upperAt(sp, st, !(k === rideCar && i === own) && unit(`berth:${seed}:${k}:${i}`) < 1 / 3, this.m)));
      up.instanceMatrix.needsUpdate = true;
    }
  }

  /** Open the doors on one side (0 shut to 1 open); the other side stays shut. */
  setDoors(open: number, side: 'left' | 'right' | null): void {
    if (Math.abs(open - this.doorState) < 0.004 && side === this.doorSide) return;
    this.doorState = open; this.doorSide = side;
    const sp = this.spec, w = sp.doorW / sp.leaves, ease = open * open * (3 - 2 * open);
    const nose = SHAPE[sp.nose].len;
    for (const [k, car] of this.cars.entries()) {
      let i = 0;
      // a door that falls in a cab's nose (a long-nosed double-deck end car) isn't drawn
      const cab = cabOf(sp, k);
      const hidden = (d: number) => sp.decks === 2 && ((cab === 1 && d + sp.doorW / 2 > sp.car / 2 - nose) || (cab === -1 && d - sp.doorW / 2 < -sp.car / 2 + nose));
      for (const d of sp.doors) for (const s of [-1, 1]) for (let l = 0; l < sp.leaves; l++) {
        if (hidden(d)) { car.leaves.setMatrixAt(i, ZERO); car.panes.setMatrixAt(i, ZERO); i++; continue; }
        const mine = side !== null && (side === 'right') === (s > 0), k = mine ? ease : 0;
        const dir = sp.leaves === 2 ? (l === 0 ? -1 : 1) : 1;
        // sliding doors part along the body; plug doors step out, then slide
        const plugOut = sp.leaves === 1 ? Math.min(1, k * 4) * 0.08 : 0;
        const x = d + (sp.leaves === 2 ? dir * w / 2 : 0) + dir * k * w * 0.96;
        const z = s * (sp.halfW - 0.035 + plugOut + (sp.leaves === 2 ? 0.02 * Math.min(1, k * 6) : 0));
        leafMatrix(sp, s, x, z, this.m); car.leaves.setMatrixAt(i, this.m); car.panes.setMatrixAt(i, this.m); i++;
      }
      car.leaves.instanceMatrix.needsUpdate = car.panes.instanceMatrix.needsUpdate = true;
    }
  }

  /** Put the train's middle at chainage s on the track, each car on its own two bogies, its wheels on the ground's rails. */
  place(track: Track, s: number, ground: Ground, cam: THREE.Vector3): void {
    const half = this.spec.car / 2 - BOGIE_IN;
    for (let k = 0; k < this.cars.length; k++) {
      const car = this.cars[k]!, mid = s + car.mid, a = poseAt(track, mid + half, this.tp), b = poseAt(track, mid - half, this.tq);
      const ya = ground.railLevel(a.x, a.z), yb = ground.railLevel(b.x, b.z);
      const dx = a.x - b.x, dz = a.z - b.z, len = Math.hypot(dx, dz) || 1;
      car.group.position.set((a.x + b.x) / 2, (ya + yb) / 2, (a.z + b.z) / 2);
      car.group.rotation.set(0, Math.atan2(-dz, dx), Math.atan2(ya - yb, len), 'YZX');
      // (with the passenger inside, the insides of their car and the one either side, the near-cars budget of Walk the
      // train: the rest of the train as its glass; else those of the cars near the camera)
      const d = car.group.position.distanceTo(cam), near = this.inCar >= 0 ? Math.abs(k - this.inCar) <= 1 : d < INSIDE_NEAR;
      for (const o of car.inside) o.visible = near;
      // the seats in full only in the car the camera's in or right by; plainer from further off
      const full = d < SEATS_NEAR; car.seats.visible = near && full; car.seatsLo.visible = near && !full;
    }
  }

  /** The car the passenger's inside (-1 for none): its cab seen through from inside (its windscreen's dark outer face
   *  hidden, its glass and the cab's dark lining left), and it and the cars either side drawn inside (place). */
  openCab(k: number): void { this.inCar = k; for (let i = 0; i < this.cars.length; i++) { const c = this.cars[i]!; if (c.screen) c.screen.visible = i !== k; } }
  /** The car the passenger's in (openCab), -1 when they're not inside it: whose insides are drawn (place). */
  private inCar = -1;

  /** Each car's papers: their mesh, its first positions, and the seat each lies on (-1 on a table). */
  private readonly papers = new Map<number, { geo: THREE.BufferGeometry; base: Float32Array; on: number[] }>();
  /** Show or take up the paper lying on a seat of a car (the passenger sitting down there picks it up). */
  paperOnSeat(car: number, seat: number, shown: boolean): void {
    const pp = this.papers.get(car), i = pp?.on.indexOf(seat) ?? -1; if (!pp || i < 0) return;
    const a = pp.geo.getAttribute('position') as THREE.BufferAttribute, arr = a.array as Float32Array;
    for (let k = i * 12; k < i * 12 + 12; k++) arr[k] = shown ? pp.base[k]! : pp.base[i * 12 + (k % 3)]!;
    a.needsUpdate = true;
  }

  /** Newspapers left in one car, on seats (seat index of seatsOf) or on the table in front of one: folded papers lying
   *  at a slant, their front pages the sheet's cells left to right (src/render/art/decals.ts, paperSheet); merged into one
   *  mesh drawn with the car's inside, so one draw, and only near. */
  addPapers(car: number, sheet: THREE.Texture, papers: { seat: number; yaw: number; table?: boolean }[]): void {
    const cv = this.cars[car], seats = seatsOf(this.spec, car), n = papers.length; if (!cv || !n) return;
    const pos: number[] = [], uv: number[] = [], idx: number[] = [], hw = 0.145, hd = 0.2;
    papers.forEach((p, i) => {
      const st = seats[p.seat]; if (!st) return;
      // on the cushion; or on the table in front of the seat (0.7 m ahead of it, its top 0.75 m up)
      const onTable = p.table && st.table, cx = st.u + st.facing * (onTable ? 0.7 : 0.04), cy = this.spec.floor + (onTable ? 0.755 : CUSHION + 0.012), cz = st.v;
      const c = Math.cos(p.yaw), s = Math.sin(p.yaw), k = pos.length / 3;
      for (const [a, b, u, v] of [[-hw, hd, i / n, 0], [hw, hd, (i + 1) / n, 0], [hw, -hd, (i + 1) / n, 1], [-hw, -hd, i / n, 1]] as const) {
        pos.push(cx + a * c + b * s, cy, cz - a * s + b * c); uv.push(u, v);
      }
      idx.push(k, k + 2, k + 1, k, k + 3, k + 2);
    });
    if (!idx.length) return;
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx);
    this.papers.set(car, { geo, base: Float32Array.from(pos), on: papers.filter(p => seats[p.seat]).map(p => (p.table ? -1 : p.seat)) });
    const mat = new THREE.MeshBasicMaterial({ map: sheet, side: THREE.DoubleSide }); this.geos.push(geo); this.mats.push(mat);
    const m = new THREE.Mesh(geo, selfLit(mat)); m.name = 'newspaper';
    cv.group.add(m); cv.inside.push(m);
  }

  /** Build the plainer seats a car shows when seen from another: far detail, left until the first frame is drawn, as
   *  they're a good part of the train's time to build. A seat at a time until performance.now() reaches `until` (at least
   *  one each call), so no frame waits long for them; the page calls it again in the next idle moment or frame
   *  (src/page/trip.ts). True while seats are left to build. */
  farSeats(until: number): boolean {
    if (this.gone) return false;
    this.farSlices++;
    for (;;) {
      const job = this.farTodo[0]; if (!job) return false;
      job.steps ??= seatSteps(this.spec, job.cab, job.car);
      let r = job.steps.next();
      while (!r.done && performance.now() < until) r = job.steps.next();
      if (!r.done) return true;
      this.geos.push(r.value);
      for (const m of job.meshes) if (m.geometry === this.farEmpty) m.geometry = r.value;
      this.farTodo.shift();
      if (performance.now() >= until) return this.farTodo.length > 0;
    }
  }
  /** Stop building the procedural far seats (a Blender model's own are in: src/render/traffic/unit-model.ts). */
  dropFarSeats(): void { this.farTodo.length = 0; }
  /** How many slices farSeats has taken (for the checks: spread over many, not a car at a time). */
  farSlices = 0;

  dispose(): void {
    this.gone = true; this.farTodo.length = 0;
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) { const mm = m as THREE.MeshBasicMaterial; mm.map?.dispose(); m.dispose(); }
    this.group.removeFromParent();
  }
}

/** Where chainage s is on a track, carried on straight past either end (the line runs on beyond the data). */
export function poseAt(track: Track, s: number, out: TrackPoint): TrackPoint {
  if (s >= 0 && s <= track.length) return track.at(s, out);
  const end = s < 0 ? 0 : track.length;
  track.at(end, out);
  out.x += out.dx * (s - end); out.z += out.dz * (s - end);
  return out;
}


