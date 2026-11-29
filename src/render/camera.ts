// The passenger's eyes. The sim says where they are (on a platform, walking through the station, or in the train) and
// which way their body faces; this adds where they're looking. Drag (touch or mouse) to look round within natural
// limits (seated about 125 degrees either way and 60 up or down; standing, all the way round), pinch or the wheel for
// a little zoom, arrow keys too. Where they look stays where the player left it; only when they move on (sat down,
// stood up) does it ease to a natural look for the new place: along the platform for the train coming in, out of the
// window once seated. Riding, the view sways on curves and bumps a little with speed, unless the player asks for
// reduced motion. Nothing here changes the journey.
import * as THREE from 'three';
import type { Pax, PlatformFrame } from '../sim/journey.ts';
import { frameXZ } from '../sim/journey.ts';
import type { Ground } from './train.ts';
import { PLATFORM } from '../sim/units.ts';

const DEG = Math.PI / 180;
const SEATED_YAW = 125 * DEG, PITCH = 60 * DEG;
const FOV_MIN = 35, FOV_MAX = 80;
const EASE = 1.4;          // s to ease to a new natural look
const DRAG = 0.0042;       // radians a pixel

export interface Look { yaw: number; pitch: number }

export class EyeRig {
  readonly camera: THREE.PerspectiveCamera;
  /** Where the player is looking, from their body's facing. */
  look: Look = { yaw: 0, pitch: -0.04 };
  /** Counts the player's drags (for the checks). */
  moves = 0;
  reduced = false;
  private rest: Look = { yaw: 0, pitch: -0.04 };
  private from: Look = { yaw: 0, pitch: 0 };
  private easeT = 1;
  private place = '';
  private zoom = 1;
  private keys = new Set<string>();
  private ptrs = new Map<number, { x: number; y: number }>();
  private pinch = 0;
  private bump = 0; private sway = 0; private lastYaw = 0;
  private stride = 0; private phase = 0;
  private q = new THREE.Quaternion(); private qy = new THREE.Quaternion(); private e = new THREE.Euler(0, 0, 0, 'YXZ');
  private v = new THREE.Vector3();
  /** While set and returning true for `on`, drags and zoom go to the outside view (src/render/outside.ts), not the eyes. */
  outside: { on: boolean; drag(dx: number, dy: number): void; zoom(f: number): void } | null = null;
  /** World yaw the eyes face (for sound and streaming), and where they are. */
  readonly forward = new THREE.Vector3();

  constructor(camera: THREE.PerspectiveCamera, el: HTMLElement) {
    this.camera = camera;
    this.reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.style.touchAction = 'none';
    el.addEventListener('pointerdown', e => { this.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); el.setPointerCapture?.(e.pointerId); this.pinch = 0; });
    el.addEventListener('pointermove', e => {
      const p = this.ptrs.get(e.pointerId); if (!p) return;
      if (this.ptrs.size === 1) {
        if (this.outside?.on) { this.outside.drag(e.clientX - p.x, e.clientY - p.y); p.x = e.clientX; p.y = e.clientY; return; }
        this.turn((e.clientX - p.x) * DRAG * (this.camera.fov / 60), (e.clientY - p.y) * DRAG * (this.camera.fov / 60));
      } else if (this.ptrs.size === 2) {
        p.x = e.clientX; p.y = e.clientY;
        const [a, b] = [...this.ptrs.values()], d = Math.hypot(a!.x - b!.x, a!.y - b!.y);
        if (this.pinch) this.setZoom(this.zoom * (d / this.pinch));
        this.pinch = d; return;
      }
      p.x = e.clientX; p.y = e.clientY;
    });
    const up = (e: PointerEvent) => { this.ptrs.delete(e.pointerId); this.pinch = 0; };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', e => { e.preventDefault(); this.setZoom(this.zoom * Math.exp(-e.deltaY * 0.0012)); }, { passive: false });
    const owns = (t: EventTarget | null) => t instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(t.tagName);
    addEventListener('keydown', e => { if (!owns(e.target) && /^Arrow|^Key[WASD]$|^(Equal|Minus)$/.test(e.code)) { this.keys.add(e.code); if (e.code.startsWith('Arrow')) e.preventDefault(); } });
    addEventListener('keyup', e => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
  }

  private turn(dx: number, dy: number): void {
    this.look.yaw += dx; this.look.pitch -= dy; this.easeT = 1; this.moves++; this.clamp();
  }
  private setZoom(z: number): void { if (this.outside?.on) { this.outside.zoom(z / this.zoom); return; } this.zoom = Math.max(0.6, Math.min(1.6, z)); }
  private clamp(): void {
    if (this.place === 'seated') this.look.yaw = Math.max(-SEATED_YAW, Math.min(SEATED_YAW, this.look.yaw));
    else this.look.yaw = Math.atan2(Math.sin(this.look.yaw), Math.cos(this.look.yaw));
    this.look.pitch = Math.max(-PITCH, Math.min(PITCH, this.look.pitch));
  }

  /** Look this way (from the body's facing): for the checks and shots. */
  setLook(yaw: number, pitch: number): void { this.look.yaw = yaw; this.look.pitch = pitch; this.easeT = 1; this.clamp(); }

  /** A new place (platform, seated...): ease to its natural look, the way given. */
  settle(place: string, rest: Look): void {
    if (place === this.place) return;
    this.place = place; this.rest = rest;
    this.from = { ...this.look }; this.easeT = 0;
  }

  /** Place the camera for the frame: pax from the sim; frames the journey's platforms; the train's car the passenger's in;
   *  speed (m/s) and curvature (1/m) for the ride's motion; dt real seconds. */
  update(pax: Pax, frames: PlatformFrame[], car: THREE.Object3D | null, carMid: number, floor: number, ground: Ground, speed: number, dt: number): void {
    // keys and the ease to a natural look
    const k = dt * 1.6;
    if (this.keys.has('ArrowLeft') || this.keys.has('KeyA')) this.turn(-k, 0);
    if (this.keys.has('ArrowRight') || this.keys.has('KeyD')) this.turn(k, 0);
    if (this.keys.has('ArrowUp') || this.keys.has('KeyW')) this.turn(0, -k * 0.7);
    if (this.keys.has('ArrowDown') || this.keys.has('KeyS')) this.turn(0, k * 0.7);
    if (this.keys.has('Equal')) this.setZoom(this.zoom * (1 + dt)); if (this.keys.has('Minus')) this.setZoom(this.zoom * (1 - dt));
    if (this.easeT < 1) {
      this.easeT = this.reduced ? 1 : Math.min(1, this.easeT + dt / EASE);
      const f = this.easeT * this.easeT * (3 - 2 * this.easeT);
      const dy = Math.atan2(Math.sin(this.rest.yaw - this.from.yaw), Math.cos(this.rest.yaw - this.from.yaw));
      this.look.yaw = this.from.yaw + dy * f; this.look.pitch = this.from.pitch + (this.rest.pitch - this.from.pitch) * f;
    }
    // field of view: wider when the screen's narrow, so a phone held upright still sees out
    const aspect = this.camera.aspect || 1, base = aspect < 1 ? 82 - 16 * aspect : 60;
    const fov = Math.max(FOV_MIN, Math.min(FOV_MAX, base / this.zoom));
    if (Math.abs(fov - this.camera.fov) > 0.01) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }

    // the ride's motion: a sway that follows the turns and a bump that grows with speed
    const t = performance.now() / 1000;
    let roll = 0, lift = 0;
    if (!this.reduced && pax.where === 'train' && speed > 0.3) {
      const amp = Math.min(1, speed / 35);
      lift = (Math.sin(t * 7.3) * 0.5 + Math.sin(t * 11.9 + 1) * 0.3 + Math.sin(t * 2.1) * 0.6) * 0.004 * amp;
      this.bump = Math.max(0, this.bump - dt * 3); if (Math.sin(t * 0.9 + speed) > 0.995) this.bump = 1;   // cosmetic: an occasional joint
      lift += this.bump * Math.sin(this.bump * 20) * 0.006 * amp;
      roll = (Math.sin(t * 1.3) * 0.004 + Math.sin(t * 0.47) * 0.003) * amp + this.sway;
    }

    if (pax.where === 'train' && car) {
      car.updateMatrixWorld();
      this.v.set(pax.u - carMid, floor + pax.h + lift, pax.v).applyMatrix4(car.matrixWorld);
      this.camera.position.copy(this.v);
      car.getWorldQuaternion(this.q);
      // the lean on curves: from how fast the car's heading turns
      const yawNow = Math.atan2(2 * (this.q.w * this.q.y + this.q.x * this.q.z), 1 - 2 * (this.q.y * this.q.y + this.q.z * this.q.z));
      const turnRate = dt > 0 ? Math.atan2(Math.sin(yawNow - this.lastYaw), Math.cos(yawNow - this.lastYaw)) / dt : 0;
      this.lastYaw = yawNow;
      const target = this.reduced ? 0 : Math.max(-0.03, Math.min(0.03, -turnRate * speed * 0.004));
      this.sway += (target - this.sway) * Math.min(1, dt * 2);
      this.e.set(this.look.pitch, -Math.PI / 2 + pax.yaw + this.look.yaw, roll, 'YXZ');
      this.qy.setFromEuler(this.e);
      this.camera.quaternion.copy(this.q).multiply(this.qy);
    } else {
      let x: number, z: number, heading: number;
      if (pax.where === 'world') { x = pax.u; z = pax.v; heading = 0; }
      else {
        const f = frames[pax.frame] ?? frames[0]!, p = frameXZ(f, pax.u, pax.v);
        x = p.x; z = p.z; heading = Math.atan2(-p.dx, -p.dz);
      }
      // walking: a gentle bob and sway in step (about two steps a second)
      this.stride = pax.walking && !this.reduced ? Math.min(1, this.stride + dt * 3) : Math.max(0, this.stride - dt * 3);
      if (this.stride > 0) this.phase += dt * 2 * Math.PI * 0.95;
      const bob = this.stride * Math.abs(Math.sin(this.phase)) * 0.035, sway = this.stride * Math.sin(this.phase) * 0.006;
      const y = ground.railLevel(x, z) + PLATFORM + pax.h + bob - this.stride * 0.015;
      this.camera.position.set(x, y, z);
      this.e.set(this.look.pitch, heading + pax.yaw + this.look.yaw, sway, 'YXZ');
      this.camera.quaternion.setFromEuler(this.e);
    }
    this.forward.set(0, 0, -1).applyQuaternion(this.camera.quaternion);
  }
}
