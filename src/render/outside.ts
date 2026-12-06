// The view from outside: an orbit and follow camera round the passenger's train (or, on the platform and walking,
// round the passenger from behind and above). Drag to orbit (it glides on after you let go), pinch or the wheel to
// zoom (15 to 400 m round a train) about the pinch or the pointer, presets for alongside, high over the line and
// behind. The orbit is held relative to the train's heading; that heading and the point looked at are smoothed, so the
// view follows the train round a curve and keeps it framed. Free look stops the following: the camera stays where it
// is in the scene and you can look round it (the train drives off). The camera never goes below the ground (the
// height round its spot plus a clearance, over any tree crown or roof there, and higher where the ground, crowns or
// buildings between it and the train would hide the train), and while the train is in a tunnel the view eases up over the hill, clear of its
// trees, and back down when it comes out. Switching eases the camera between the eyes and here. It only moves the
// camera: nothing here changes the journey.
import * as THREE from 'three';
import type { Ground } from './train.ts';
import { DEG, Flick, clamp, ease, glide, smooth, wrap, zoomShift } from './look.ts';
import type { OutsideLike } from './camera.ts';

/** What stands over the ground near a point (src/render/clearance.ts): m above the ground, within `pad` m. */
export interface Above { above(x: number, z: number, pad?: number): number }

export type Preset = 'alongside' | 'high' | 'chase';
export const PRESETS: [Preset, string][] = [['alongside', 'Alongside'], ['high', 'High'], ['chase', 'Behind']];
const TRAIN_DIST: [number, number] = [15, 400], WALK_DIST: [number, number] = [4, 60];
const CLEARANCE = 2.5, EASE = 1.2;
// in a bore the train is under the hill: the view eases up to at least this pitch and distance, its target this far over
// the ground, and the camera this much clear of the ground besides (over the crowns of the hillside's trees)
// the line of sight to the train: samples along it, the clearance each keeps over the ground, the most the camera rises for it
const SIGHT_STEPS = 8, SIGHT_CLEAR = 1.5, SIGHT_MAX = 120;
// crowns and roofs (src/render/clearance.ts): how near one counts at the camera, how far over it the camera keeps, and
// the share of the sight line nearest the train left out (the lineside trees the train passes under its own crowns)
const CROWN_PAD = 2, CROWN_CLEAR = 1.5, SIGHT_NEAR = 0.2;
const BORE_PITCH = 40 * DEG, BORE_DIST = 110, BORE_LIFT = 4, BORE_CLEAR = 24, BORE_DEPTH = 3;
const POSES: Record<Preset, { rel: number; pitch: number; dist: number; walk: number }> = {
  alongside: { rel: 90 * DEG, pitch: 7 * DEG, dist: 48, walk: 8 },
  high: { rel: 55 * DEG, pitch: 48 * DEG, dist: 150, walk: 16 },
  chase: { rel: 0, pitch: 11 * DEG, dist: 42, walk: 7 },
};
const PITCH_MIN = 2 * DEG, PITCH_MAX = 86 * DEG;

export class OutsideRig implements OutsideLike {
  /** 0 in the eyes, 1 outside; eases. */
  blend = 0;
  on = false;
  /** Where the view is asked to be: the orbit's angle from behind the train, its height angle, and the distances. */
  rel = 0; pitch = 11 * DEG; train = 42; walk = 7;
  /** Free look: not following the train. */
  free = false;
  fov = 52;
  /** What the camera looks at (the subject), where the world should stream. */
  readonly focus = new THREE.Vector3();
  private relS = 0; private pitchS = 11 * DEG; private trainS = 42; private walkS = 7;
  private heading = 0; private seeded = false; private inTrain = true;
  /** 0 above ground, 1 with the train in a bore (eased). */
  private under = 0;
  /** m the camera is lifted to see the train over the ground between (eased). */
  private sight = 0;
  private flick = new Flick(); private gliding = false; private dragging = false;
  private sub = new THREE.Vector3(); private base = new THREE.Vector3(); private off = new THREE.Vector3();
  private v = new THREE.Vector3(); private tgt = new THREE.Vector3(); private m = new THREE.Matrix4(); private q = new THREE.Quaternion();
  private fp = new THREE.Vector3(); private fpQ = new THREE.Quaternion();
  private up = new THREE.Vector3(0, 1, 0); private right = new THREE.Vector3(); private upc = new THREE.Vector3();
  private sh = { x: 0, y: 0 };
  private aspect = 1;

  constructor() { this.preset('alongside'); this.snap(); }

  set(on: boolean): void { this.on = on; }
  get active(): boolean { return this.blend > 0.001; }
  private snap(): void { this.relS = this.rel; this.pitchS = this.pitch; this.trainS = this.train; this.walkS = this.walk; }
  /** Swing to a preset: the shortest way round, and back to following. */
  preset(p: Preset): void {
    const o = POSES[p];
    this.rel = this.relS + wrap(o.rel - this.relS); this.pitch = o.pitch; this.train = o.dist; this.walk = o.walk;
    this.flick.reset(); this.gliding = false; this.off.set(0, 0, 0);
    if (this.free) this.setFree(false);
  }
  recentre(): void { this.preset('alongside'); }
  grab(): void { this.flick.reset(); this.gliding = false; this.dragging = true; }
  /** A drag of (dx, dy) radians over dt seconds at `at` ms. */
  drag(dx: number, dy: number, dt: number, at: number): void {
    this.dragging = true; this.flick.add(-dx, dy, dt, at); this.orbit(-dx, dy);
  }
  release(at: number): void { this.dragging = false; this.flick.release(at); this.gliding = this.flick.yaw !== 0 || this.flick.pitch !== 0; }
  /** A key or stick's push: radians a second round and up. */
  push(vx: number, vy: number, dt: number): void { this.orbit(vx * dt, vy * dt); }
  private orbit(drel: number, dpitch: number): void {
    this.rel += drel; this.pitch = clamp(this.pitch + dpitch, PITCH_MIN, PITCH_MAX);
    if (Math.abs(this.rel) > Math.PI * 4) { const s = Math.sign(this.rel) * Math.PI * 2; this.rel -= s; this.relS -= s; }
  }
  /** Zoom by a factor (above 1 closer), about a point on screen (-1..1 each way; 0, 0 the middle). */
  zoom(f: number, nx = 0, ny = 0): void {
    const before = this.dist;
    if (this.inTrain) this.train = clamp(this.train / f, TRAIN_DIST[0], TRAIN_DIST[1]);
    else this.walk = clamp(this.walk / f, WALK_DIST[0], WALK_DIST[1]);
    const after = this.dist;
    if ((nx || ny) && before !== after) {
      // keep what's under the pointer under it: move the point looked at across the view by the difference
      zoomShift(nx, ny, before, after, this.fov, this.aspect, this.sh);
      this.off.addScaledVector(this.right, this.sh.x).addScaledVector(this.upc, this.sh.y);
    }
  }
  toggleFree(): boolean { this.setFree(!this.free); return this.free; }
  private setFree(on: boolean): void {
    if (on === this.free) return;
    this.free = on;
    if (on) this.base.copy(this.sub); else this.sub.copy(this.base);
  }
  get dist(): number { return this.inTrain ? this.train : this.walk; }
  private get distS(): number { return this.inTrain ? this.trainS : this.walkS; }

  /** After the eyes have placed the camera: blend it towards the outside view. `subject` is the train's middle car (or
   *  the passenger's feet) and (headX, headZ) the way it faces in the ground plane. */
  apply(camera: THREE.PerspectiveCamera, subject: THREE.Vector3, headX: number, headZ: number, inTrain: boolean, ground: Ground, dt: number, clear?: Above): void {
    const goal = this.on ? 1 : 0;
    if (this.blend !== goal) { const k = dt / EASE; this.blend = goal > this.blend ? Math.min(goal, this.blend + k) : Math.max(goal, this.blend - k); }
    if (this.blend <= 0) { this.seeded = false; this.dragging = false; this.sight = 0; return; }
    this.inTrain = inTrain; this.aspect = camera.aspect || 1;
    const h = Math.atan2(-headX, -headZ);   // the yaw (about y, forward -z) of something facing (headX, headZ)
    if (!this.seeded) { this.heading = h; this.sub.copy(subject); this.seeded = true; this.snap(); }
    // the glide after a flick
    if (this.gliding && !this.dragging) {
      this.flick.yaw = glide(this.flick.yaw, dt); this.flick.pitch = glide(this.flick.pitch, dt);
      if (!this.flick.yaw && !this.flick.pitch) this.gliding = false; else this.orbit(this.flick.yaw * dt, this.flick.pitch * dt);
    }
    // the view eases to where it was asked, so a drag, a preset and a zoom all arrive smoothly
    const k = ease(11, dt);
    this.relS += (this.rel - this.relS) * k; this.pitchS += (this.pitch - this.pitchS) * k;
    this.trainS += (this.train - this.trainS) * ease(9, dt); this.walkS += (this.walk - this.walkS) * ease(9, dt);
    // following: the heading comes round faster the further off it is, and the point looked at trails a little
    if (!this.free) {
      const d = wrap(h - this.heading), r = 1.8 + 5 * smooth(Math.abs(d) / 0.5);
      this.heading += d * Math.min(1, dt * r);
      if (this.sub.distanceToSquared(subject) > 150 * 150) this.sub.copy(subject); else this.sub.lerp(subject, ease(14, dt));
      const decay = Math.exp(-dt * 0.5); this.off.multiplyScalar(decay);
    }
    const centre = this.free ? this.base : this.sub;
    this.tgt.copy(centre).add(this.off); this.tgt.y += this.free ? 0 : (inTrain ? 1.6 : 1.1);
    // under a hill (a tunnel): lift the view clear of the hillside rather than sit in its trees and ground
    const buried = inTrain && !this.free && subject.y < ground.heightAt(subject.x, subject.z) - BORE_DEPTH;
    this.under += ((buried ? 1 : 0) - this.under) * ease(1.6, dt);
    const u = smooth(this.under);
    const gy = ground.heightAt(this.tgt.x, this.tgt.z) + 0.4 + BORE_LIFT * u; if (this.tgt.y < gy) this.tgt.y = gy;
    this.focus.copy(this.tgt);
    // the camera sits round the subject: rel 0 behind it, a quarter turn to its right
    const pitch = this.pitchS + (Math.max(this.pitchS, BORE_PITCH) - this.pitchS) * u, dist = this.distS + (Math.max(this.distS, BORE_DIST) - this.distS) * u;
    const az = this.heading + this.relS, cp = Math.cos(pitch);
    this.v.set(this.tgt.x + Math.sin(az) * cp * dist, this.tgt.y + Math.sin(pitch) * dist, this.tgt.z + Math.cos(az) * cp * dist);
    // clear of the ground everywhere: over the highest of the ground at the camera and a few metres round it (a steep
    // slope's mesh can stand above the height sampled at one point), and with the ground between it and the train
    // kept below the line of sight: sampled along the line, the camera rises by what the worst sample needs (a
    // shortfall at a fraction t of the way needs 1/t of it at the camera), easing up quickly and back down slowly
    const gx = this.v.x, gz = this.v.z, R = 4;
    // and over any crown or roof within a couple of metres of the camera (src/render/clearance.ts), not inside it
    const gy0 = Math.max(ground.heightAt(gx, gz), ground.heightAt(gx + R, gz), ground.heightAt(gx - R, gz), ground.heightAt(gx, gz + R), ground.heightAt(gx, gz - R));
    const over = clear ? clear.above(gx, gz, CROWN_PAD) : 0;
    const floor = gy0 + Math.max(CLEARANCE + BORE_CLEAR * u, over > 0 ? over + CROWN_CLEAR : 0);
    if (this.v.y < floor) this.v.y = floor;
    let need = 0;
    if (!this.free) for (let k = 1; k < SIGHT_STEPS; k++) {
      const t = k / SIGHT_STEPS, px = this.tgt.x + (this.v.x - this.tgt.x) * t, pz = this.tgt.z + (this.v.z - this.tgt.z) * t, py = this.tgt.y + (this.v.y - this.tgt.y) * t;
      const gp = ground.heightAt(px, pz), short = gp + (clear && t > SIGHT_NEAR ? clear.above(px, pz) : 0) + SIGHT_CLEAR - py; if (short > 0) need = Math.max(need, short / t);
    }
    need = Math.min(need, SIGHT_MAX);
    this.sight += (need - this.sight) * ease(need > this.sight ? 8 : 1.5, dt);
    this.v.y += this.sight;
    this.m.lookAt(this.v, this.tgt, this.up); this.q.setFromRotationMatrix(this.m);
    // the screen's right and up, for zooming about a point
    this.right.set(1, 0, 0).applyQuaternion(this.q); this.upc.set(0, 1, 0).applyQuaternion(this.q);
    const kb = smooth(this.blend), fov = inTrain ? 52 : 58;
    this.fp.copy(camera.position); this.fpQ.copy(camera.quaternion); const fpFov = camera.fov;
    if (this.blend >= 1) { camera.position.copy(this.v); camera.quaternion.copy(this.q); camera.fov = fov; }
    else {
      camera.position.lerpVectors(this.fp, this.v, kb); camera.quaternion.slerpQuaternions(this.fpQ, this.q, kb);
      camera.fov = fpFov + (fov - fpFov) * kb;
      const fl = ground.heightAt(camera.position.x, camera.position.z) + 1.0; if (camera.position.y < fl) camera.position.y = fl;
    }
    this.fov = camera.fov;
    camera.updateProjectionMatrix();
  }
}
