// Other real players, drawn as passengers with the same figures as the sim's (src/render/train.ts): seated in their
// seat in the right car of the same train, standing or walking in it, or on foot on a platform; each with a small name
// over their head (and "waves", or the set phrase they chose, for a moment). Players on another train in the same departure aren't
// drawn (only the passenger's own train is), but count towards the departure. At most MAX are drawn. The list comes
// through OtherView, a small adapter, so a crowd that later owns every passenger can take it over. One instanced mesh each for seated
// bodies, standing bodies and heads; nothing allocated in the loop.
import * as THREE from 'three';
import { peopleGeometry, type TrainView, type Ground } from './train.ts';
import { mapColor } from './palette.ts';
import { CUSHION, PLATFORM } from '../sim/units.ts';
import type { Journey } from '../sim/journey.ts';
import type { Spot } from '../sim/shared.ts';

const MAX = 32, LABEL_NEAR = 30;

/** One other player for the frame: their name, which train, where (eased), and what they're saying (a wave or a set
 *  phrase, for a few seconds), or null. */
export interface OtherView { name: string; run: string; spot: Spot; saying: string | null }

export class OtherPlayers {
  private seated: THREE.InstancedMesh; private standing: THREE.InstancedMesh; private heads: THREE.InstancedMesh;
  private labels: HTMLSpanElement[] = [];
  private names: HTMLElement;
  private m = new THREE.Matrix4(); private l = new THREE.Matrix4(); private q = new THREE.Quaternion(); private v = new THREE.Vector3(); private p = new THREE.Vector3();
  private one = new THREE.Vector3(1, 1, 1); private up = new THREE.Vector3(0, 1, 0);
  private coat: THREE.Color; private skin: THREE.Color;

  constructor(scene: THREE.Scene, overlay: HTMLElement) {
    const g = peopleGeometry(), mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.seated = new THREE.InstancedMesh(g.seated, mat, MAX); this.standing = new THREE.InstancedMesh(g.standing, mat, MAX); this.heads = new THREE.InstancedMesh(g.head, mat, MAX);
    for (const b of [this.seated, this.standing, this.heads]) { b.count = 0; b.frustumCulled = false; b.name = 'others'; scene.add(b); }
    this.coat = mapColor('player-coat', '#c8553d'); this.skin = mapColor('skin-2', '#c68e63');
    this.names = overlay;
  }

  /** Draw everyone this frame. */
  update(list: readonly OtherView[], j: Journey, run: string, train: TrainView, ground: Ground, camera: THREE.PerspectiveCamera): number {
    let ns = 0, nt = 0, nh = 0, nl = 0, onTrain = 0;
    const car = train.cars[j.car];
    if (car) car.group.updateMatrixWorld();
    for (const o of list) {
      const s = o.spot;
      if (nh >= MAX) break;
      if (s.kind === 'away') continue;
      if (s.kind === 'seat' || s.kind === 'aboard') {
        if (o.run !== run || !car || !train.group.visible) continue;
        onTrain++;
        if (s.kind === 'seat') {
          const st = j.seats[s.seat]; if (!st || s.car !== j.car) continue;
          this.q.setFromAxisAngle(this.up, st.facing > 0 ? 0 : Math.PI);
          this.l.compose(this.v.set(st.u, j.unit.floor, st.v), this.q, this.one); this.m.multiplyMatrices(car.group.matrixWorld, this.l);
          this.seated.setMatrixAt(ns, this.m); this.seated.setColorAt(ns++, this.coat);
          this.l.compose(this.v.set(st.u - st.facing * 0.1, j.unit.floor + CUSHION + 0.6, st.v), this.q, this.one);
        } else {
          this.q.setFromAxisAngle(this.up, s.yaw);
          this.l.compose(this.v.set(s.u - car.mid, j.unit.floor, s.v), this.q, this.one); this.m.multiplyMatrices(car.group.matrixWorld, this.l);
          this.standing.setMatrixAt(nt, this.m); this.standing.setColorAt(nt++, this.coat);
          this.l.compose(this.v.set(s.u - car.mid, j.unit.floor + 1.42, s.v), this.q, this.one);
        }
        this.m.multiplyMatrices(car.group.matrixWorld, this.l);
      } else {
        const y = ground.railLevel(s.x, s.z) + PLATFORM;
        this.q.setFromAxisAngle(this.up, s.yaw);
        this.m.compose(this.v.set(s.x, y, s.z), this.q, this.one);
        this.standing.setMatrixAt(nt, this.m); this.standing.setColorAt(nt++, this.coat);
        this.m.compose(this.v.set(s.x, y + 1.42, s.z), this.q, this.one);
      }
      this.heads.setMatrixAt(nh, this.m); this.heads.setColorAt(nh++, this.skin);
      // the name, over the head, when near enough and in front
      this.p.setFromMatrixPosition(this.m); this.p.y += 0.42;
      const d = this.p.distanceTo(camera.position);
      this.p.project(camera);
      if (d < LABEL_NEAR && this.p.z < 1 && Math.abs(this.p.x) < 1.1 && Math.abs(this.p.y) < 1.1) {
        const el = this.label(nl++), txt = !o.saying ? o.name : o.saying === 'waves' ? `${o.name} waves` : `${o.name}: “${o.saying}”`;
        if (el.textContent !== txt) el.textContent = txt;
        el.classList.toggle('waving', !!o.saying);
        el.style.transform = `translate(${((this.p.x + 1) / 2) * innerWidth}px, ${((1 - this.p.y) / 2) * innerHeight}px) translate(-50%, -100%)`;
        el.hidden = false;
      }
    }
    for (let k = nl; k < this.labels.length; k++) this.labels[k]!.hidden = true;
    this.seated.count = ns; this.standing.count = nt; this.heads.count = nh;
    for (const b of [this.seated, this.standing, this.heads]) { b.instanceMatrix.needsUpdate = true; if (b.instanceColor) b.instanceColor.needsUpdate = true; }
    return onTrain;
  }

  private label(i: number): HTMLSpanElement {
    let el = this.labels[i];
    if (!el) { el = document.createElement('span'); this.labels.push(el); this.names.append(el); }
    return el;
  }
}
