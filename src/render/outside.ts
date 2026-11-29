// The view from outside: an orbit and follow camera round the passenger's train (or, on the platform and walking,
// round the passenger from behind and above). Drag to orbit, pinch or the wheel to zoom (15 to 400 m round a train),
// presets for alongside, high over the line and behind. The orbit is held relative to the train's heading, and that
// heading is smoothed, so the view gently follows the train round a curve. The camera never goes below the ground (the
// height at its spot plus a clearance). Switching eases the camera between the eyes and here. It only moves the
// camera: nothing here changes the journey.
import * as THREE from 'three';
import type { Ground } from './train.ts';

const DEG = Math.PI / 180;
export type Preset = 'alongside' | 'high' | 'chase';
export const PRESETS: [Preset, string][] = [['alongside', 'Alongside'], ['high', 'High'], ['chase', 'Behind']];
const TRAIN_DIST: [number, number] = [15, 400], WALK_DIST: [number, number] = [4, 60];
const CLEARANCE = 2.5, EASE = 1.2;
const POSES: Record<Preset, { rel: number; pitch: number; dist: number; walk: number }> = {
  alongside: { rel: 90 * DEG, pitch: 7 * DEG, dist: 48, walk: 8 },
  high: { rel: 55 * DEG, pitch: 48 * DEG, dist: 150, walk: 16 },
  chase: { rel: 0, pitch: 11 * DEG, dist: 42, walk: 7 },
};

export class OutsideRig {
  /** 0 in the eyes, 1 outside; eases. */
  blend = 0;
  on = false;
  rel = 0; pitch = 11 * DEG; train = 42; walk = 7;
  /** What the camera looks at (the subject), where the world should stream. */
  readonly focus = new THREE.Vector3();
  private heading = 0; private seeded = false; private inTrain = true;
  private v = new THREE.Vector3(); private tgt = new THREE.Vector3(); private m = new THREE.Matrix4(); private q = new THREE.Quaternion();
  private fp = new THREE.Vector3(); private fpQ = new THREE.Quaternion();
  private up = new THREE.Vector3(0, 1, 0);

  constructor() { this.preset('alongside'); }

  set(on: boolean): void { this.on = on; }
  get active(): boolean { return this.blend > 0.001; }
  preset(p: Preset): void { const o = POSES[p]; this.rel = o.rel; this.pitch = o.pitch; this.train = o.dist; this.walk = o.walk; }
  drag(dx: number, dy: number): void {
    this.rel -= dx * 0.006; this.rel = Math.atan2(Math.sin(this.rel), Math.cos(this.rel));
    this.pitch = Math.max(-2 * DEG, Math.min(86 * DEG, this.pitch + dy * 0.005));
  }
  zoom(f: number): void {
    if (this.inTrain) this.train = Math.max(TRAIN_DIST[0], Math.min(TRAIN_DIST[1], this.train / f));
    else this.walk = Math.max(WALK_DIST[0], Math.min(WALK_DIST[1], this.walk / f));
  }
  get dist(): number { return this.inTrain ? this.train : this.walk; }

  /** After the eyes have placed the camera: blend it towards the outside view. `subject` is the train's middle car (or
   *  the passenger's feet) and (headX, headZ) the way it faces in the ground plane. */
  apply(camera: THREE.PerspectiveCamera, subject: THREE.Vector3, headX: number, headZ: number, inTrain: boolean, ground: Ground, dt: number): void {
    const goal = this.on ? 1 : 0;
    if (this.blend !== goal) { const k = dt / EASE; this.blend = goal > this.blend ? Math.min(goal, this.blend + k) : Math.max(goal, this.blend - k); }
    if (this.blend <= 0) { this.seeded = false; return; }
    this.inTrain = inTrain;
    const h = Math.atan2(-headX, -headZ);   // the yaw (about y, forward -z) of something facing (headX, headZ)
    if (!this.seeded) { this.heading = h; this.seeded = true; }
    const d = Math.atan2(Math.sin(h - this.heading), Math.cos(h - this.heading));
    this.heading += d * Math.min(1, dt * 1.8);
    this.tgt.copy(subject); this.tgt.y += inTrain ? 1.6 : 1.1;
    this.focus.copy(this.tgt);
    // the camera sits round the subject: rel 0 behind it, a quarter turn to its right
    const az = this.heading + this.rel, dist = this.dist, cp = Math.cos(this.pitch);
    this.v.set(this.tgt.x + Math.sin(az) * cp * dist, this.tgt.y + Math.sin(this.pitch) * dist, this.tgt.z + Math.cos(az) * cp * dist);
    const floor = ground.heightAt(this.v.x, this.v.z) + CLEARANCE;
    if (this.v.y < floor) this.v.y = floor;
    this.m.lookAt(this.v, this.tgt, this.up); this.q.setFromRotationMatrix(this.m);
    const k = this.blend * this.blend * (3 - 2 * this.blend), fov = inTrain ? 52 : 58;
    this.fp.copy(camera.position); this.fpQ.copy(camera.quaternion); const fpFov = camera.fov;
    if (this.blend >= 1) { camera.position.copy(this.v); camera.quaternion.copy(this.q); camera.fov = fov; }
    else {
      camera.position.lerpVectors(this.fp, this.v, k); camera.quaternion.slerpQuaternions(this.fpQ, this.q, k);
      camera.fov = fpFov + (fov - fpFov) * k;
      const fl = ground.heightAt(camera.position.x, camera.position.z) + 1.0; if (camera.position.y < fl) camera.position.y = fl;
    }
    camera.updateProjectionMatrix();
  }
}
