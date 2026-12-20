// The guard, drawn: a figure in the operator's uniform (a dark jacket and trousers, a white shirt, the operator's
// colour at the collar and a lanyard) with a ticket machine on a strap at the hip, walking the aisle of the
// passenger's car where the sim's plan says (src/sim/guard.ts), legs swinging as they walk and still when they stop.
// The jacket and head are the crowd's own shapes (src/render/people/crowd.ts: smooth, no face). Three draw calls (the body, and a leg each), shown only while they're in the car. Colours from the --map-guard-*
// tokens; a stand-in from memory of the uniforms, not a survey. Nothing here changes the journey.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mapColor } from '../palette.ts';
import { soften } from '../materials.ts';
import type { GuardPose } from '../../sim/guard.ts';
import { coatGeometry, headGeometry, MAKE_WAY, MAKE_WAY_AHEAD } from './crowd.ts';

type C = THREE.Color;
function paint(g: THREE.BufferGeometry, c: C, m?: THREE.Matrix4): THREE.BufferGeometry {
  const geo = g; if (m) geo.applyMatrix4(m);
  const n = geo.attributes.position!.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.deleteAttribute('uv');
  return geo;
}
const at = (x: number, y: number, z: number, rz = 0, sx = 1, sy = 1, sz = 1) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), rz), new THREE.Vector3(sx, sy, sz));

export class GuardView {
  readonly group = new THREE.Group();
  private legs: THREE.Mesh[] = [];
  private geos: THREE.BufferGeometry[] = [];
  private mat = soften(new THREE.MeshLambertMaterial({ vertexColors: true }), 0.45, 0.45);
  private phase = 0;
  private Ci = new THREE.Matrix4(); private c = new THREE.Vector3();

  constructor(operator: string, floor: number) {
    const key = /avanti/i.test(operator) ? 'avanti' : /crosscountry/i.test(operator) ? 'xc' : /^db\b|bahn|go-ahead|bwegt/i.test(operator) ? 'db' : 'northern';
    const jacket = mapColor(`guard-${key}`, '#1d2440'), trim = mapColor(`guard-${key}-trim`, '#7d3f98');
    const shirt = mapColor('guard-shirt', '#f1f1ee'), skin = mapColor('skin-2', '#c68e63'), hair = mapColor('hair', '#3a2b22');
    const shoe = mapColor('guard-shoe', '#111214'), machine = mapColor('guard-machine', '#2a2d33'), screen = mapColor('guard-screen', '#9fd0e8');
    const parts: THREE.BufferGeometry[] = [];
    const tint = (g: THREE.BufferGeometry, c: C) => { const col = g.attributes.color!; for (let i = 0; i < col.count; i++) col.setXYZ(i, col.getX(i) * c.r, col.getY(i) * c.g, col.getZ(i) * c.b); return g; };
    // the jacket: the crowd's coat shape (hem, collar, placket and pockets, src/render/people/crowd.ts), shorter, in the uniform
    parts.push(tint(coatGeometry(14, 0.08), jacket).applyMatrix4(at(0, 0.92, 0, 0, 1.08, 1.03, 1.08)));
    // the shirt and the operator's colour at the open collar
    parts.push(paint(new THREE.BoxGeometry(0.02, 0.17, 0.08), shirt, at(0.108, 1.42, 0)));
    parts.push(paint(new THREE.BoxGeometry(0.022, 0.14, 0.03), trim, at(0.113, 1.4, 0)));
    // the lanyard and the ticket machine on its strap
    parts.push(paint(new THREE.BoxGeometry(0.012, 0.32, 0.018), trim, at(0.11, 1.3, 0.07, 0.05)));
    parts.push(paint(new THREE.BoxGeometry(0.012, 0.62, 0.03), machine, at(0.05, 1.12, -0.02, -0.75)));
    parts.push(paint(new THREE.BoxGeometry(0.08, 0.2, 0.11), machine, at(0.09, 0.9, 0.2)));
    parts.push(paint(new THREE.BoxGeometry(0.004, 0.08, 0.07), screen, at(0.131, 0.94, 0.2)));
    // arms: one at the side, one bent with a hand out for the ticket
    parts.push(paint(new THREE.CapsuleGeometry(0.05, 0.5, 2, 8), jacket, at(0.0, 1.17, -0.215, 0.05)));
    parts.push(paint(new THREE.CapsuleGeometry(0.048, 0.28, 2, 8), jacket, at(0.02, 1.3, 0.215, 0.1)));
    parts.push(paint(new THREE.CapsuleGeometry(0.044, 0.26, 2, 8), jacket, at(0.13, 1.1, 0.2, Math.PI / 2 - 0.25)));
    parts.push(paint(new THREE.SphereGeometry(1, 8, 6), skin, at(0.29, 1.13, 0.19, 0, 0.045, 0.04, 0.05)));
    parts.push(paint(new THREE.SphereGeometry(1, 8, 6), skin, at(0.01, 0.88, -0.22, 0, 0.045, 0.05, 0.04)));
    // the head (no face, like everyone's) and hair
    parts.push(tint(headGeometry(14), skin).applyMatrix4(at(0, 1.505, 0)));
    parts.push(paint(new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.6), hair, at(-0.012, 1.687, 0, 0.45, 0.103, 0.125, 0.093)));
    const body = mergeGeometries(parts.map(p => p.index ? p.toNonIndexed() : p));
    parts.forEach(p => p.dispose());
    if (body) { this.geos.push(body); this.group.add(new THREE.Mesh(body, this.mat)); }
    // the legs: hung from the hip so they can swing
    for (const z of [-0.09, 0.09]) {
      const leg = mergeGeometries([
        paint(new THREE.CapsuleGeometry(0.07, 0.68, 2, 10), jacket, at(0, -0.43, 0, 0, 1, 1, 0.94)).toNonIndexed(),
        paint(new THREE.SphereGeometry(1, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), shoe, at(0.045, -0.85, 0, 0, 0.135, 0.07, 0.056)).toNonIndexed(),
        paint(new THREE.CylinderGeometry(1, 1, 0.022, 10), shoe, at(0.045, -0.85, 0, 0, 0.138, 1, 0.058)).toNonIndexed(),
      ]);
      if (!leg) continue;
      this.geos.push(leg);
      const m = new THREE.Mesh(leg, this.mat); m.position.set(0, 0.87, z); this.legs.push(m); this.group.add(m);
    }
    this.group.position.y = floor; this.group.visible = false; this.group.name = 'guard';
  }

  /** Put them where the sim says, in the car's frame; dt real seconds for the stride. */
  update(p: GuardPose, floor: number, dt: number, cam?: THREE.Vector3): void {
    this.group.visible = p.visible; if (!p.visible) return;
    let u = p.u;
    // never where the passenger's eyes are, or just in front of them towards the car's end (a passenger at the end
    // window, where the guard comes in): a step back behind them instead, unless they're asking for the ticket
    const car = this.group.parent;
    if (cam && car && p.phase !== 'asking') {
      this.c.copy(cam).applyMatrix4(this.Ci.copy(car.matrixWorld).invert());
      const d = Math.hypot(this.c.x - u, this.c.z - p.v), ahead = (u - this.c.x) * Math.sign(this.c.x) > 0;
      if ((d < MAKE_WAY || (ahead && d < MAKE_WAY_AHEAD)) && Math.abs(this.c.y - floor - 1.5) < 1.2) u = this.c.x + (this.c.x > 0 ? -1 : 1) * (MAKE_WAY + 0.3);
    }
    this.group.position.set(u, floor, p.v);
    this.group.rotation.y = p.yaw;
    this.phase = p.walking ? this.phase + dt * 5.2 : this.phase * Math.max(0, 1 - dt * 6);
    const swing = p.walking ? Math.sin(this.phase) * 0.36 : 0;
    this.legs[0]?.rotation.set(0, 0, swing); this.legs[1]?.rotation.set(0, 0, -swing);
    this.group.position.y = floor + (p.walking ? Math.abs(Math.cos(this.phase)) * 0.025 : 0);
  }

  dispose(): void { for (const g of this.geos) g.dispose(); this.mat.dispose(); this.group.removeFromParent(); }
}
