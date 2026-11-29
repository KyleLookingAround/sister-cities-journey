// The train: a unit drawn from its spec (src/sim/units.ts), the same numbers the sim seats people by. Each is a
// stand-in model, from memory of the real trains rather than drawings: a Class 323 or 331 in Northern's white, blue and
// purple, a Pendolino in Avanti's dark grey and teal, a Voyager in CrossCountry's silver and maroon.
// Outside: the body in its livery with real window openings, a curved roof, the underframe and bogies, a lofted cab
// nose with its windscreen, yellow warning panel and lamps, and sliding or plug doors that open on the platform side.
// Inside, for every car: the floor, lined walls with deep window reveals and rubber frames, a curved ceiling with warm
// light strips, luggage racks, seats with backs, headrests and moquette (a small canvas texture), tables at some bays,
// grab handles, yellow poles at the vestibules and end walls; lit by baked vertex shading (soft corners, darker low
// down, warm from above) rather than the sun, so it reads as a lit interior by day. Glass has a slight tint and the
// sky's reflection. The people aboard are drawn by src/render/crowd.ts.
// Each car is a few merged meshes sharing geometry by type (rear cab, middle, front cab); far cars drop their insides.
import * as THREE from 'three';
import { mapColor } from './palette.ts';
import { selfLit, soften } from './materials.ts';
import type { Track, TrackPoint } from '../sim/route.ts';
import { CUSHION, carMiddle, seatsOf, type UnitSpec } from '../sim/units.ts';
import type { Journey } from '../sim/journey.ts';

export interface Ground { heightAt(x: number, z: number): number; railLevel(x: number, z: number): number }

type C = THREE.Color;
export const BOGIE_IN = 3.2;            // m from a car's end to its bogie centre
const INSIDE_NEAR = 70;          // m: cars nearer the camera than this draw their insides
const SEATS_NEAR = 16;           // m: cars nearer than this (the camera's own, or beside it) draw their seats in full
const ROOF_RISE = 0.48;          // m from the cantrail to the roof's crown
const NOSE_LEN: Record<UnitSpec['nose'], number> = { round: 2.2, civity: 2.4, pointed: 5.2, voyager: 4.2 };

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
const M4 = new THREE.Matrix4(), Q4 = new THREE.Quaternion(), V4 = new THREE.Vector3(), S4 = new THREE.Vector3(1, 1, 1), ZAX = new THREE.Vector3(0, 0, 1);
/** A matrix placing something at (x, y, z), turned by rot about the z axis round (px, py). */
function placed(x: number, y: number, z: number, rot = 0, px = x, py = y): THREE.Matrix4 {
  const c = Math.cos(rot), sn = Math.sin(rot), dx = x - px, dy = y - py;
  Q4.setFromAxisAngle(ZAX, rot); V4.set(px + dx * c - dy * sn, py + dx * sn + dy * c, z);
  return M4.compose(V4, Q4, S4);
}

/** The body's cross-section above the cantrail (the roof), from the right side over to the left. */
function roofProfile(spec: UnitSpec, k = 1, drop = 0): [number, number][] {
  const out: [number, number][] = [], cant = spec.floor + 2.3 - drop, n = 12;
  for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI; out.push([spec.halfW * k * Math.cos(a), cant + ROOF_RISE * k * Math.pow(Math.sin(a), 0.7)]); }
  return out;
}
/** The whole outer cross-section, round from the bottom right, for the nose. */
function bodyProfile(spec: UnitSpec): [number, number][] {
  const b = spec.floor - 0.22, hw = spec.halfW;
  return [[hw * 0.9, b], [hw, b + 0.25], [hw, spec.floor + 1.2], ...roofProfile(spec).slice(0, -1), [-hw, spec.floor + 2.3], [-hw, spec.floor + 1.2], [-hw, b + 0.25], [-hw * 0.9, b], [hw * 0.9, b]];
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

export interface CarGeo { shell: THREE.BufferGeometry; inside: THREE.BufferGeometry; seats: THREE.BufferGeometry; glass: THREE.BufferGeometry; lamps: THREE.BufferGeometry }

/** A car's geometry; `lo`: the seats and tables plainer, for a car seen from another (only its seats are used then). */
export function carGeometry(spec: UnitSpec, cab: -1 | 0 | 1, front: boolean, pan = false, lo = false): CarGeo {
  const rd = (w: number, h: number, d: number, r: number) => rounded(w, h, d, r, lo);
  const L = spec.car, hw = spec.halfW, iw = spec.inW, fl = spec.floor, liv = spec.livery;
  const col = (name: string, fb: string) => mapColor(name, fb);
  const body = col(liv.body, '#f4f5f7'), lower = col(liv.lower, '#262e6b'), band = col(liv.band, '#7d3f98'), roofC = col(liv.roof, '#5d636c');
  const under = col('underframe', '#2b2d31'), bogieC = col('bogie', '#1f2023'), yellow = col('warning', '#f2c230'), screen = col('windscreen', '#11151b');
  const wall = col('cabin-wall', '#e9e6de'), ceil = col('cabin-ceiling', '#f4f2ec'), floorC = col('cabin-floor', '#4a4f5c'), aisleC = col('cabin-aisle', '#5a5f6b');
  const trim = col('cabin-trim', '#8b9099'), rubber = col('cabin-rubber', '#2a2c30'), table = col('cabin-table', '#b9bcc2'), pole = col('cabin-pole', '#e8c33a');
  const rack = col('cabin-rack', '#a9b0b8'), seatC = col(liv.seat, '#3a3f8f'), head = col(liv.seatHead, '#d8d9de'), gang = col('gangway', '#1c1d20');
  const warm = col('cabin-warm', '#fff1dc');
  const shell = new Geo(null), inside = new Geo({ floor: fl, top: spec.ceiling }, warm), seats = new Geo({ floor: fl, top: spec.ceiling }, warm), glass = new Geo(null), lamps = new Geo(null);
  const nose = cab ? NOSE_LEN[spec.nose] : 0;
  // the straight body runs from xa to xb; a cab end loses its nose's length to the loft
  // (a gangway end stops half the gap over the coupler short of the car's pitch, so cars stand apart: src/sim/units.ts)
  const g = spec.gap / 2, xa = cab === -1 ? -L / 2 + nose : -L / 2 + g, xb = cab === 1 ? L / 2 - nose : L / 2 - g;
  const lowerTop = fl + 0.42, bandTop = fl + 0.56, sill = fl + spec.sill, head_ = fl + spec.head, cant = fl + 2.3;
  const livAt = (y: number) => (y < lowerTop ? lower : y < bandTop ? band : body);
  const doors = spec.doors.map(d => [d - spec.doorW / 2, d + spec.doorW / 2] as [number, number]);
  const wins = spec.windows.filter(w => w.c - w.w / 2 > xa + 0.3 && w.c + w.w / 2 < xb - 0.3).map(w => [w.c - w.w / 2, w.c + w.w / 2] as [number, number]);
  const inDoor = (x: number) => doors.some(([a, b]) => x > a && x < b);
  // the stretches of side wall between openings, at a band of height
  const spans = (cuts: [number, number][], from: number, to: number): [number, number][] => {
    const out: [number, number][] = []; let x = from;
    for (const [a, b] of [...cuts].sort((p, q) => p[0] - q[0])) { if (b <= from || a >= to) continue; if (a > x) out.push([x, a]); x = Math.max(x, b); }
    if (x < to) out.push([x, to]); return out;
  };
  const cabWall = cab === 1 ? L / 2 - spec.cab : cab === -1 ? -L / 2 + spec.cab : NaN;
  const ia = cab === -1 ? cabWall : -L / 2 + g + 0.12, ib = cab === 1 ? cabWall : L / 2 - g - 0.12;

  for (const s of [-1, 1]) {
    const zo0 = s > 0 ? hw - 0.04 : -hw, zo1 = s > 0 ? hw : -hw + 0.04;     // the shell's skin
    const zi0 = s > 0 ? iw : -iw - 0.03, zi1 = s > 0 ? iw + 0.03 : -iw;     // the lining
    // outside: below the windows (lower, band, body), the pillars, above the windows; doorways left open
    for (const [a, b] of spans(doors, xa, xb)) {
      shell.box(a, b, fl - 0.22, lowerTop, zo0, zo1, lower); shell.box(a, b, lowerTop, bandTop, zo0, zo1, band); shell.box(a, b, bandTop, sill, zo0, zo1, body);
    }
    for (const [a, b] of spans([...doors, ...wins], xa, xb)) shell.box(a, b, sill, head_, zo0, zo1, body);
    for (const [a, b] of spans(doors, xa, xb)) shell.box(a, b, head_, cant, zo0, zo1, body);
    // over each doorway, the body above the door
    for (const [a, b] of doors) if (a > xa && b < xb) shell.box(a, b, fl + spec.doorH, cant, zo0, zo1, body);
    // inside: the lining, the same openings, a heater duct along the floor, the reveals and frames round each window
    for (const [a, b] of spans(doors, ia, ib)) { inside.box(a, b, fl, sill, zi0, zi1, wall); inside.box(a, b, fl, fl + 0.22, s > 0 ? iw - 0.1 : -iw, s > 0 ? iw : -iw + 0.1, trim); }
    for (const [a, b] of spans([...doors, ...wins], ia, ib)) inside.box(a, b, sill, head_, zi0, zi1, wall);
    for (const [a, b] of spans(doors, ia, ib)) inside.box(a, b, head_, cant - 0.25, zi0, zi1, wall);
    for (const [a, b] of doors) if (a > ia && b < ib) { inside.box(a, b, fl + spec.doorH, cant - 0.25, zi0, zi1, wall); inside.box(a - 0.06, a, fl, fl + spec.doorH, zi0, zi1, rubber); inside.box(b, b + 0.06, fl, fl + spec.doorH, zi0, zi1, rubber); }
    const rz0 = s > 0 ? iw : -hw + 0.04, rz1 = s > 0 ? hw - 0.04 : -iw;    // the reveal between lining and skin
    for (const [a, b] of wins) {
      inside.box(a, b, sill - 0.03, sill, rz0 - (s > 0 ? 0.05 : 0), rz1 + (s > 0 ? 0 : 0.05), trim);   // the sill ledge
      inside.box(a, b, head_, head_ + 0.03, rz0, rz1, trim);
      inside.box(a, a + 0.03, sill, head_, rz0, rz1, trim); inside.box(b - 0.03, b, sill, head_, rz0, rz1, trim);
      // the rubber round the pane, and the pane, with a slight tint
      const pz = s > 0 ? hw - 0.06 : -hw + 0.06;
      inside.box(a + 0.03, b - 0.03, sill, sill + 0.035, pz - 0.012, pz + 0.012, rubber); inside.box(a + 0.03, b - 0.03, head_ - 0.035, head_, pz - 0.012, pz + 0.012, rubber);
      inside.box(a + 0.03, a + 0.065, sill, head_, pz - 0.012, pz + 0.012, rubber); inside.box(b - 0.065, b - 0.03, sill, head_, pz - 0.012, pz + 0.012, rubber);
      glass.box(a + 0.03, b - 0.03, sill, head_, pz - 0.004, pz + 0.004, body);
    }
    // the cantrail's inside, curving into the ceiling
    inside.box(ia, ib, cant - 0.25, cant - 0.05, s > 0 ? iw - 0.18 : -iw, s > 0 ? iw : -iw + 0.18, ceil);
    // luggage racks over the windows, on brackets
    const rkY = Math.max(fl + 1.9, head_ + 0.06), rk0 = s > 0 ? iw - 0.34 : -iw, rk1 = s > 0 ? iw : -iw + 0.34;
    inside.box(ia + 0.4, ib - 0.4, rkY, rkY + 0.03, rk0, rk1, rack);
    inside.box(ia + 0.4, ib - 0.4, rkY - 0.04, rkY + 0.03, s > 0 ? rk0 : rk1 - 0.02, s > 0 ? rk0 + 0.02 : rk1, trim);
    for (let x = ia + 1; x < ib - 0.5; x += 2.2) if (!inDoor(x)) inside.box(x - 0.02, x + 0.02, rkY - 0.1, rkY + 0.03, rk0, rk1, trim);
  }
  // the roof, outside; the ends; the underframe and bogies
  const roofRings = (k: number, drop: number) => roofProfile(spec, k, drop);
  shell.add(loft([{ x: xa, pts: roofRings(1, 0) }, { x: xb, pts: roofRings(1, 0) }], () => roofC, false));
  // roof equipment, seen from above and from the hills: air-conditioning and vent boxes in a row, and a pantograph on
  // the cars that carry one (the diesel Voyager has exhaust vents instead)
  {
    const gear = col('roof-gear', '#8e949c'), panC = col('pantograph', '#2c3036'), top = fl + 2.3 + ROOF_RISE * 0.96, electric = !/^22[01]$/.test(spec.id);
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
  shell.box(xa + 0.3, xb - 0.3, fl - 0.62, fl - 0.22, -hw + 0.25, hw - 0.25, under);
  for (const e of [-1, 1]) {
    const bx = e * (L / 2 - BOGIE_IN);
    shell.box(bx - 1.3, bx + 1.3, 0.25, 0.85, -1.05, 1.05, bogieC);
    for (const w of [-0.9, 0.9]) for (const z of [-0.78, 0.72]) shell.box(bx + w - 0.42, bx + w + 0.42, 0.02, 0.86, z, z + 0.06, under);
    if (e === -1 ? cab !== -1 : cab !== 1) {
      // a gangway end: the end wall, and half the gap to the next car: the dark bellows of the gangway (its folds a
      // little proud), and the coupler under it, meeting the next car's half at the pitch's end
      const ex = e * (L / 2 - g), w0 = e < 0 ? ex : ex - 0.05, w1 = e < 0 ? ex + 0.05 : ex, ox = e * (L / 2 + 0.02);
      const g0 = Math.min(ex, ox), g1 = Math.max(ex, ox);
      shell.box(w0, w1, fl - 0.22, cant + 0.25, -hw, hw, body);
      shell.box(g0, g1, fl - 0.08, fl + 2.12, -0.6, 0.6, gang);
      for (let k = 1; k <= 2; k++) { const x = ex + e * g * k / 3; shell.box(x - 0.03, x + 0.03, fl - 0.1, fl + 2.15, -0.64, 0.64, col('gangway-fold', '#2e3036')); }
      shell.box(g0, g1, fl - 0.62, fl - 0.42, -0.14, 0.14, under);
    }
  }
  // inside: the floor (an aisle down it, yellow edges at the doorways), the ceiling with its light strips, the ends
  inside.box(ia, ib, fl - 0.05, fl, -iw, iw, floorC);
  inside.box(ia, ib, fl, fl + 0.004, spec.aisleV - 0.22, spec.aisleV + 0.22, aisleC);
  for (const [a, b] of doors) { inside.box(a, b, fl, fl + 0.006, -iw, iw, aisleC); for (const s of [-1, 1]) inside.box(a, b, fl, fl + 0.008, s > 0 ? iw - 0.08 : -iw, s > 0 ? iw : -iw + 0.08, yellow); }
  inside.add(loft([{ x: ia, pts: roofRings((iw - 0.15) / hw, 0.32) }, { x: ib, pts: roofRings((iw - 0.15) / hw, 0.32) }], () => ceil, false));
  for (const z of [-0.5, 0.5]) lamps.box(ia + 0.5, ib - 0.5, cant + 0.02, cant + 0.05, z - 0.09, z + 0.09, col('cabin-light', '#fff3d9'));
  for (const e of [-1, 1]) {
    const ex = e < 0 ? ia : ib, w0 = e < 0 ? ex - 0.06 : ex, w1 = e < 0 ? ex : ex + 0.06;
    inside.box(w0, w1, fl, cant + 0.2, -iw, -0.5, wall); inside.box(w0, w1, fl, cant + 0.2, 0.5, iw, wall); inside.box(w0, w1, fl + 2.0, cant + 0.2, -0.5, 0.5, wall);
    if (Number.isNaN(cabWall) || (e < 0 ? cab !== -1 : cab !== 1)) {
      // the end door: a frame with a window
      inside.box(w0, w1, fl, fl + 2.0, -0.5, -0.44, rubber); inside.box(w0, w1, fl, fl + 2.0, 0.44, 0.5, rubber);
      inside.box(w0, w1, fl, fl + 1.1, -0.44, 0.44, trim); inside.box(w0, w1, fl + 1.75, fl + 2.0, -0.44, 0.44, trim);
      glass.box(w0, w1, fl + 1.1, fl + 1.75, -0.44, 0.44, body);
    } else inside.box(w0, w1, fl, fl + 2.0, -0.5, 0.5, trim);
  }
  // poles at the vestibules
  for (const [a, b] of doors) for (const x of [a - 0.18, b + 0.18]) for (const z of [-iw + 0.32, iw - 0.32]) inside.box(x - 0.02, x + 0.02, fl, cant - 0.05, z - 0.02, z + 0.02, pole);
  // the seats, the tables, the grab handles
  const seatList = seatsOf(spec, cab === -1 ? 0 : cab === 1 ? spec.cars - 1 : Math.min(1, spec.cars - 1)).filter(s => s.u > ia + 0.3 && s.u < ib - 0.3);
  const halfSeat = spec.seatW / 2 - 0.015;
  for (const st of seatList) {
    const f = st.facing, u = st.u, z0 = st.v - halfSeat, z1 = st.v + halfSeat, cy = fl + CUSHION;
    const sw = z1 - z0, zc = st.v;
    // the cushion, the back and the headrest: rounded, the back leaning back a little
    seats.addGeom(rd(0.48, 0.1, sw, 0.04), seatC, placed(u + f * 0.01, cy - 0.045, zc));
    const bx = u - f * 0.27, tilt = 0.2 * f;
    seats.addGeom(rd(0.11, 0.64, sw, 0.05), seatC, placed(bx, cy + 0.3, zc, tilt, bx, cy));
    seats.addGeom(rd(0.13, 0.22, sw - 0.03, 0.06), seatC, placed(bx - f * 0.005, cy + 0.71, zc, tilt, bx, cy));
    // the headrest's cover, a paler cloth across its front
    seats.addGeom(rd(0.02, 0.17, sw - 0.09, 0.008), head, placed(bx + f * 0.066, cy + 0.71, zc, tilt, bx, cy));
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
  // the cab nose: the body's section lofted narrower and lower towards the front, the windscreen, the yellow panel, lamps
  if (cab) {
    const prof = bodyProfile(spec), N = 12, len = NOSE_LEN[spec.nose], bottom = fl - 0.22;
    const shape = (t: number): [number, number] => {
      switch (spec.nose) {
        case 'pointed': return [1 - 0.62 * Math.pow(t, 1.5), 1 - 0.72 * Math.pow(t, 1.25)];
        case 'voyager': return [1 - 0.5 * Math.pow(t, 1.5), 1 - 0.62 * Math.pow(t, 1.35)];
        case 'civity': return [1 - 0.22 * t * t, 1 - 0.32 * Math.pow(t, 1.8)];
        default: return [1 - 0.24 * t * t, 1 - 0.26 * Math.pow(t, 1.6)];
      }
    };
    const rings: { x: number; pts: [number, number][] }[] = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N, [sz, sy] = shape(t), x = cab === 1 ? xb + len * t : xa - len * t;
      rings.push({ x, pts: prof.map(([z, y]) => [z * sz, bottom + (y - bottom) * sy] as [number, number]) });
    }
    if (cab === -1) for (const r of rings) r.pts.reverse();
    const colour = (_x: number, y: number, z: number, t: number): C => {
      const yr = (y - bottom) / (cant + ROOF_RISE - bottom);
      if (t > 0.18 && t < 0.92 && yr > 0.52 && yr < 0.86 && Math.abs(z) < spec.halfW * 0.86) return screen;
      if (t > 0.55 && yr <= 0.52) return yellow;
      if (yr > 0.86) return t > 0.6 ? yellow : roofC;
      return livAt(y);
    };
    shell.add(loft(rings, colour, true));
    // lamps: headlights at the front, tail lights at the back
    const tip = cab === 1 ? xb + len * 0.93 : xa - len * 0.93, [sz] = shape(0.93), lc = front ? col('headlight', '#fff6dd') : col('tail', '#ff3b2f');
    for (const s of [-1, 1]) lamps.box(tip - 0.06, tip + 0.06, fl + 0.25, fl + 0.4, s * spec.halfW * sz * 0.62 - 0.12, s * spec.halfW * sz * 0.62 + 0.12, lc);
    // the cab's back wall, inside
    inside.box(cabWall - 0.03, cabWall + 0.03, fl, cant + 0.2, -iw, iw, wall);
  }
  return { shell: shell.build(), inside: inside.build(), seats: seats.build(), glass: glass.build(), lamps: lamps.build() };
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
  return { leaf: g.build(), pane: p.build() };
}

// ---- the train ----

/** A car as drawn: its group, what's drawn only near (inside), its seats in full and plainer, its doors' leaves and panes. */
export interface CarView { group: THREE.Group; inside: THREE.Object3D[]; seats: THREE.Mesh; seatsLo: THREE.Mesh; leaves: THREE.InstancedMesh; panes: THREE.InstancedMesh; mid: number }

export class TrainView {
  readonly group = new THREE.Group();
  readonly cars: CarView[] = [];
  readonly spec: UnitSpec;
  private mats: THREE.Material[] = [];
  private geos: THREE.BufferGeometry[] = [];
  private doorState = -1; private doorSide: string | null = null;
  private tp: TrackPoint = { x: 0, z: 0, dx: 0, dz: 0 }; private tq: TrackPoint = { x: 0, z: 0, dx: 0, dz: 0 };
  private m = new THREE.Matrix4(); 
  /** The windows' glass and the painted body, for the weather and the light (src/render/weather.ts). */
  readonly glass: THREE.MeshStandardMaterial; readonly paint: THREE.MeshStandardMaterial[];

  constructor(spec: UnitSpec, env: THREE.Texture | null, shadows: boolean) {
    this.spec = spec; this.group.name = 'train';
    const shellMat = soften(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.15, envMap: env, envMapIntensity: 0.7, side: THREE.DoubleSide }), 0.2, 0.35);
    const insideMat = selfLit(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    const seatMat = selfLit(new THREE.MeshBasicMaterial({ vertexColors: true, map: moquette() }));
    const glassMat = new THREE.MeshStandardMaterial({ color: mapColor('glass', '#8fa7b6'), transparent: true, opacity: 0.1, roughness: 0.05, metalness: 0.3, envMap: env, envMapIntensity: 0.5, depthWrite: false, side: THREE.DoubleSide });
    const lampMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    const leafMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.1, envMap: env, envMapIntensity: 0.6 });
    this.mats.push(shellMat, insideMat, seatMat, glassMat, lampMat, leafMat);
    this.glass = glassMat; this.paint = [shellMat, leafMat];
    const kinds = new Map<string, CarGeo>();
    const kindsLo = new Map<string, THREE.BufferGeometry>();
    const geoFor = (cab: -1 | 0 | 1, front: boolean, pan = false) => { const k = `${cab}${front}${pan}`; let g = kinds.get(k); if (!g) { g = carGeometry(spec, cab, front, pan); kinds.set(k, g); this.geos.push(g.shell, g.inside, g.seats, g.glass, g.lamps); } return g; };
    /** The plainer seats, for a car seen from another (the rest of that geometry isn't needed). */
    const seatsLoFor = (cab: -1 | 0 | 1) => { const k = `${cab}`; let g = kindsLo.get(k); if (!g) { const c = carGeometry(spec, cab, cab === 1, false, true); for (const x of [c.shell, c.inside, c.glass, c.lamps]) x.dispose(); g = c.seats; kindsLo.set(k, g); this.geos.push(g); } return g; };
    const leaf = leafGeometry(spec);
    this.geos.push(leaf.leaf, leaf.pane);
    const nLeaves = spec.doors.length * 2 * spec.leaves;
    for (let k = 0; k < spec.cars; k++) {
      const cab: -1 | 0 | 1 = spec.cars === 1 ? 1 : k === 0 ? -1 : k === spec.cars - 1 ? 1 : 0;
      // a pantograph on the second car of a short unit, and on two cars of a long one (not the diesel Voyager)
      const pan = cab === 0 && !/^22[01]$/.test(spec.id) && (spec.cars <= 4 ? k === 1 : k === 2 || k === spec.cars - 3);
      const g = geoFor(cab, cab === 1, pan);
      const group = new THREE.Group(); group.name = `car${k}`; group.rotation.order = 'YZX';
      const shell = new THREE.Mesh(g.shell, shellMat); shell.castShadow = shadows; shell.receiveShadow = shadows;
      const inside = new THREE.Mesh(g.inside, insideMat), seats = new THREE.Mesh(g.seats, seatMat), glass = new THREE.Mesh(g.glass, glassMat), lamps = new THREE.Mesh(g.lamps, lampMat);
      glass.renderOrder = 2;
      const leaves = new THREE.InstancedMesh(leaf.leaf, leafMat, nLeaves), panes = new THREE.InstancedMesh(leaf.pane, glassMat, nLeaves);
      panes.renderOrder = 2; leaves.castShadow = shadows;
      const seatsLo = new THREE.Mesh(seatsLoFor(cab), seatMat); seatsLo.name = 'seats-far'; seatsLo.visible = false;
      shell.name = 'shell'; inside.name = 'inside'; seats.name = 'seats'; glass.name = 'glass'; lamps.name = 'head-lamps'; leaves.name = 'doors'; panes.name = 'door-panes';
      group.add(shell, inside, seats, seatsLo, glass, lamps, leaves, panes);
      this.group.add(group);
      this.cars.push({ group, inside: [inside, seats, panes], seats, seatsLo, leaves, panes, mid: carMiddle(spec, k) });
    }
    this.setDoors(0, null);
  }

  /** Open the doors on one side (0 shut to 1 open); the other side stays shut. */
  setDoors(open: number, side: 'left' | 'right' | null): void {
    if (Math.abs(open - this.doorState) < 0.004 && side === this.doorSide) return;
    this.doorState = open; this.doorSide = side;
    const sp = this.spec, w = sp.doorW / sp.leaves, ease = open * open * (3 - 2 * open);
    for (const car of this.cars) {
      let i = 0;
      for (const d of sp.doors) for (const s of [-1, 1]) for (let l = 0; l < sp.leaves; l++) {
        const mine = side !== null && (side === 'right') === (s > 0), k = mine ? ease : 0;
        const dir = sp.leaves === 2 ? (l === 0 ? -1 : 1) : 1;
        // sliding doors part along the body; plug doors step out, then slide
        const plugOut = sp.leaves === 1 ? Math.min(1, k * 4) * 0.08 : 0;
        const x = d + (sp.leaves === 2 ? dir * w / 2 : 0) + dir * k * w * 0.96;
        const z = s * (sp.halfW - 0.035 + plugOut + (sp.leaves === 2 ? 0.02 * Math.min(1, k * 6) : 0));
        this.m.makeTranslation(x, sp.floor, z); car.leaves.setMatrixAt(i, this.m); car.panes.setMatrixAt(i, this.m); i++;
      }
      car.leaves.instanceMatrix.needsUpdate = car.panes.instanceMatrix.needsUpdate = true;
    }
  }

  /** Put the train's middle at chainage s on the track, each car on its own two bogies, its wheels on the ground's rails. */
  place(track: Track, s: number, ground: Ground, cam: THREE.Vector3): void {
    const half = this.spec.car / 2 - BOGIE_IN;
    for (const car of this.cars) {
      const mid = s + car.mid, a = poseAt(track, mid + half, this.tp), b = poseAt(track, mid - half, this.tq);
      const ya = ground.railLevel(a.x, a.z), yb = ground.railLevel(b.x, b.z);
      const dx = a.x - b.x, dz = a.z - b.z, len = Math.hypot(dx, dz) || 1;
      car.group.position.set((a.x + b.x) / 2, (ya + yb) / 2, (a.z + b.z) / 2);
      car.group.rotation.set(0, Math.atan2(-dz, dx), Math.atan2(ya - yb, len), 'YZX');
      const d = car.group.position.distanceTo(cam), near = d < INSIDE_NEAR;
      for (const o of car.inside) o.visible = near;
      // the seats in full only in the car the camera's in or right by; plainer from further off
      const full = d < SEATS_NEAR; car.seats.visible = near && full; car.seatsLo.visible = near && !full;
    }
  }

  dispose(): void {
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


