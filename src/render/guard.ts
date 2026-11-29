// The guard, drawn: a figure in the operator's uniform (a dark jacket and trousers, a white shirt, the operator's
// colour at the collar and a lanyard) with a ticket machine on a strap at the hip, walking the aisle of the
// passenger's car where the sim's plan says (src/sim/guard.ts), legs swinging as they walk and still when they stop.
// Three draw calls (the body, and a leg each), shown only while they're in the car. Colours from the --map-guard-*
// tokens; a stand-in from memory of the uniforms, not a survey. Nothing here changes the journey.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mapColor } from './palette.ts';
import { soften } from './materials.ts';
import type { GuardPose } from '../sim/guard.ts';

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

  constructor(operator: string, floor: number) {
    const key = /avanti/i.test(operator) ? 'avanti' : /crosscountry/i.test(operator) ? 'xc' : 'northern';
    const jacket = mapColor(`guard-${key}`, '#1d2440'), trim = mapColor(`guard-${key}-trim`, '#7d3f98');
    const shirt = mapColor('guard-shirt', '#f1f1ee'), skin = mapColor('skin-2', '#c68e63'), hair = mapColor('hair', '#3a2b22');
    const shoe = mapColor('guard-shoe', '#111214'), machine = mapColor('guard-machine', '#2a2d33'), screen = mapColor('guard-screen', '#9fd0e8');
    const parts: THREE.BufferGeometry[] = [];
    // the torso: jacket over the shoulders, the shirt and the operator's colour at the open collar
    parts.push(paint(new THREE.CylinderGeometry(0.19, 0.17, 0.62, 12), jacket, at(0, 1.18, 0, 0, 0.62, 1, 1)));
    parts.push(paint(new THREE.SphereGeometry(1, 12, 8), jacket, at(-0.01, 1.47, 0, 0, 0.13, 0.08, 0.23)));
    parts.push(paint(new THREE.BoxGeometry(0.02, 0.2, 0.1), shirt, at(0.115, 1.38, 0)));
    parts.push(paint(new THREE.BoxGeometry(0.022, 0.16, 0.035), trim, at(0.12, 1.36, 0)));
    // the lanyard and the ticket machine on its strap
    parts.push(paint(new THREE.BoxGeometry(0.012, 0.32, 0.018), trim, at(0.118, 1.3, 0.07, 0.05)));
    parts.push(paint(new THREE.BoxGeometry(0.012, 0.62, 0.03), machine, at(0.05, 1.12, -0.02, -0.75)));
    parts.push(paint(new THREE.BoxGeometry(0.08, 0.2, 0.11), machine, at(0.09, 0.9, 0.2)));
    parts.push(paint(new THREE.BoxGeometry(0.004, 0.08, 0.07), screen, at(0.131, 0.94, 0.2)));
    // the hips
    parts.push(paint(new THREE.CylinderGeometry(0.16, 0.15, 0.16, 10), jacket, at(0, 0.86, 0, 0, 0.66, 1, 1)));
    // arms: one at the side, one bent with a hand out for the ticket
    parts.push(paint(new THREE.CapsuleGeometry(0.048, 0.5, 2, 7), jacket, at(0.0, 1.17, -0.215, 0.05)));
    parts.push(paint(new THREE.CapsuleGeometry(0.046, 0.28, 2, 7), jacket, at(0.02, 1.3, 0.215, 0.1)));
    parts.push(paint(new THREE.CapsuleGeometry(0.042, 0.26, 2, 7), jacket, at(0.13, 1.1, 0.2, Math.PI / 2 - 0.25)));
    parts.push(paint(new THREE.SphereGeometry(1, 8, 6), skin, at(0.29, 1.13, 0.19, 0, 0.045, 0.04, 0.05)));
    parts.push(paint(new THREE.SphereGeometry(1, 8, 6), skin, at(0.01, 0.88, -0.22, 0, 0.045, 0.05, 0.04)));
    // the head
    parts.push(paint(new THREE.CylinderGeometry(0.05, 0.056, 0.1, 8), skin, at(0, 1.55, 0)));
    parts.push(paint(new THREE.SphereGeometry(1, 14, 10), skin, at(0.01, 1.68, 0, 0, 0.098, 0.12, 0.088)));
    parts.push(paint(new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), hair, at(-0.008, 1.695, 0, 0.45, 0.106, 0.12, 0.096)));
    const body = mergeGeometries(parts.map(p => p.index ? p.toNonIndexed() : p));
    parts.forEach(p => p.dispose());
    if (body) { this.geos.push(body); this.group.add(new THREE.Mesh(body, this.mat)); }
    // the legs: hung from the hip so they can swing
    for (const z of [-0.09, 0.09]) {
      const leg = mergeGeometries([
        paint(new THREE.CapsuleGeometry(0.07, 0.68, 2, 8), jacket, at(0, -0.43, 0)).toNonIndexed(),
        paint(new THREE.BoxGeometry(0.26, 0.08, 0.1), shoe, at(0.05, -0.83, 0)).toNonIndexed(),
      ]);
      if (!leg) continue;
      this.geos.push(leg);
      const m = new THREE.Mesh(leg, this.mat); m.position.set(0, 0.87, z); this.legs.push(m); this.group.add(m);
    }
    this.group.position.y = floor; this.group.visible = false; this.group.name = 'guard';
  }

  /** Put them where the sim says, in the car's frame; dt real seconds for the stride. */
  update(p: GuardPose, floor: number, dt: number): void {
    this.group.visible = p.visible; if (!p.visible) return;
    this.group.position.set(p.u, floor, p.v);
    this.group.rotation.y = p.yaw;
    this.phase = p.walking ? this.phase + dt * 5.2 : this.phase * Math.max(0, 1 - dt * 6);
    const swing = p.walking ? Math.sin(this.phase) * 0.36 : 0;
    this.legs[0]?.rotation.set(0, 0, swing); this.legs[1]?.rotation.set(0, 0, -swing);
    this.group.position.y = floor + (p.walking ? Math.abs(Math.cos(this.phase)) * 0.025 : 0);
  }

  dispose(): void { for (const g of this.geos) g.dispose(); this.mat.dispose(); this.group.removeFromParent(); }
}
