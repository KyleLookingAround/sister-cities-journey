// The passenger's eyes. The sim says where they are (on a platform, walking through the station, or in the train) and
// which way their body faces; this adds where they're looking. Drag (touch or mouse) to look round, and the view
// glides on a moment after you let go; how far a swipe turns follows the screen's width (src/render/look.ts). Pinch
// or the wheel to zoom (the field of view; outside, the distance, about the pinch or the pointer), double-tap to
// swing between looking out of the window and looking ahead, the arrow keys or WASD to look, + and - to zoom, V for
// the outside view, F for free look there, C for window and ahead, a gamepad's right stick to look and its left
// stick or triggers to zoom, and, if the player asks, the phone's tilt (the drag still adds on top). Seated, how far
// you can turn depends on the seat (window or aisle, facing or backing), and a limit you're past, because the place
// changed, eases you back rather than snapping. Where they look stays where the player left it; only when they move
// on (sat down, stood up) does it ease to a natural look for the new place. A jump in where the body is (a seat
// reached, a turn to sit) is eased out rather than shown. Riding, the view sways on curves and bumps a little with
// speed, unless the player asks for reduced motion. Nothing here changes the journey.
import * as THREE from 'three';
import type { Pax, PlatformFrame } from '../sim/journey.ts';
import { frameXZ } from '../sim/journey.ts';
import type { Ground } from './train.ts';
import { PLATFORM } from '../sim/units.ts';
import { SURFACE } from './scene.ts';
import { DEG, Flick, clamp, clampZoom, zoomRange, ease, glide, keyVelocity, limitMove, limitsFor, pinchZoom, radPerPx, snapPart, springBack, stick, wheelFactor, wrap, deviceLook, smooth, type Limits, type Look } from './look.ts';

const FOV_MIN = 30, FOV_MAX = 85;
const EASE = 1.4;          // s to ease to a new natural look
const PRESET_EASE = 0.7;   // s to swing to the window or ahead
const TAP_MS = 260, TAP_PX = 10, DOUBLE_MS = 340, DOUBLE_PX = 42, DRAG_PX = 4;

/** What the eyes drive while the outside view is on (src/render/outside.ts). Angles are radians of drag. */
export interface OutsideLike {
  on: boolean;
  grab(): void; drag(dx: number, dy: number, dt: number, at: number): void; release(at: number): void;
  zoom(f: number, nx: number, ny: number): void; push(vx: number, vy: number, dt: number): void;
  toggleFree(): boolean; recentre(): void; fov: number;
}
export interface LookPrefs { sens: number; invert: boolean }

interface Ptr { x: number; y: number; x0: number; y0: number; t0: number; tl: number; drag: boolean }

export class EyeRig {
  readonly camera: THREE.PerspectiveCamera;
  /** Where the player is looking, from their body's facing. */
  look: Look = { yaw: 0, pitch: -0.04 };
  /** Counts the player's drags and key looks (for the checks). */
  moves = 0;
  reduced = false;
  prefs: LookPrefs = { sens: 1, invert: false };
  /** Called for V (toggle the outside view) and the gamepad's Y button. */
  onView: (() => void) | null = null;
  /** Called when a gesture turns the view to a preset, or the player toggles free look, so the HUD can follow. */
  onPreset: ((p: 'window' | 'forward') => void) | null = null;
  /** For the checks: how the last gestures were read. */
  readonly seen = { drags: 0, pinches: 0, doubleTaps: 0, wheels: 0, keys: 0, pad: 0 };
  private rest: Look = { yaw: 0, pitch: -0.04 };
  private from: Look = { yaw: 0, pitch: 0 };
  private easeT = 1; private easeDur = EASE;
  private place = '';
  private zoom = 1; private zoomTo = 1;
  private keys = new Set<string>();
  private kv = { yaw: 0, pitch: 0 };
  private flick = new Flick(); private gliding = false;
  private ptrs = new Map<number, Ptr>();
  private pinch = 0; private pinching = false;
  private lastTap = { t: -1e9, x: 0, y: 0 };
  private rect = { left: 0, top: 0, w: 1, h: 1 };
  private coarse = false;
  // the seat's limits and the presets for double-tap and the HUD
  private wSign = 1; private byWindow = true;
  private win: Look = { yaw: 1.3, pitch: -0.05 }; private fwd: Look = { yaw: 0, pitch: -0.07 };
  private lim: Limits = { yawMin: -4, yawMax: 4, pitchMin: -1, pitchMax: 1 };
  // the tilt of the phone
  gyro = false; private gyroOn = false; private gyroRef: Look | null = null;
  private gyroRaw: Look = { yaw: 0, pitch: 0 }; private gyroOff: Look = { yaw: 0, pitch: 0 }; private gyroSeen = false;
  private pad = false;
  // the body's moves absorbed
  private last = { ok: false, where: '', frame: -1, u: 0, v: 0, h: 0, yaw: 0 };
  private carry = { u: 0, v: 0, h: 0, yaw: 0 };
  private bump = 0; private sway = 0; private lastYaw = 0;
  private stride = 0; private phase = 0;
  private q = new THREE.Quaternion(); private qy = new THREE.Quaternion(); private e = new THREE.Euler(0, 0, 0, 'YXZ');
  private v = new THREE.Vector3();
  outside: OutsideLike | null = null;
  /** On foot, which way the body faces (the eyes' heading before the head's turn): a yaw about y, forward -z. For the player's figure. */
  bodyYaw = 0;
  /** World yaw the eyes face (for sound and streaming), and where they are. */
  readonly forward = new THREE.Vector3();

  constructor(camera: THREE.PerspectiveCamera, el: HTMLElement) {
    this.camera = camera;
    this.reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    // the page never scrolls or bounces while looking, and a drag never selects text or opens a menu
    el.style.touchAction = 'none'; el.style.userSelect = 'none'; el.style.setProperty('-webkit-user-select', 'none'); el.style.setProperty('-webkit-touch-callout', 'none');
    document.documentElement.style.overscrollBehavior = 'none'; document.body.style.overscrollBehavior = 'none';
    el.addEventListener('contextmenu', e => e.preventDefault());
    const measure = () => { const r = el.getBoundingClientRect(); this.rect.left = r.left; this.rect.top = r.top; this.rect.w = Math.max(1, r.width); this.rect.h = Math.max(1, r.height); };
    el.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      measure();
      this.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: e.timeStamp, tl: e.timeStamp, drag: false });
      try { el.setPointerCapture?.(e.pointerId); } catch { /* a pointer the browser has already let go */ } this.pinch = 0;
      this.flick.reset(); this.gliding = false; this.outside?.grab();
      if (this.ptrs.size > 1) this.pinching = true;
    });
    el.addEventListener('pointermove', e => {
      const p = this.ptrs.get(e.pointerId); if (!p) return;
      if (this.ptrs.size >= 2) {
        p.x = e.clientX; p.y = e.clientY;
        const it = this.ptrs.values(), a = it.next().value as Ptr, b = it.next().value as Ptr, d = Math.hypot(a.x - b.x, a.y - b.y);
        if (this.pinch) {
          const f = d / this.pinch;
          if (this.outside?.on) this.outside.zoom(f, ((a.x + b.x) / 2 - this.rect.left) / this.rect.w * 2 - 1, 1 - ((a.y + b.y) / 2 - this.rect.top) / this.rect.h * 2);
          else this.zoomTo = this.cz(pinchZoom(this.zoomTo, this.pinch, d));
          this.seen.pinches++;
        }
        this.pinch = d; return;
      }
      const dx = e.clientX - p.x, dy = e.clientY - p.y, dt = Math.max(1, e.timeStamp - p.tl) / 1000;
      if (!p.drag) { if (Math.hypot(e.clientX - p.x0, e.clientY - p.y0) < DRAG_PX) return; p.drag = true; this.seen.drags++; }
      p.x = e.clientX; p.y = e.clientY; p.tl = e.timeStamp;
      const k = this.perPx(), inv = this.prefs.invert ? -1 : 1;
      if (this.outside?.on) { this.outside.drag(dx * k, dy * k * inv, dt, e.timeStamp); return; }
      this.flick.add(dx * k, -dy * k * inv, dt, e.timeStamp);
      this.turn(dx * k, -dy * k * inv); this.moves++;
    });
    const up = (e: PointerEvent) => {
      const p = this.ptrs.get(e.pointerId); this.ptrs.delete(e.pointerId); this.pinch = 0;
      if (this.ptrs.size === 0) this.pinching = false;
      if (!p) return;
      if (e.type === 'pointerup' && !p.drag && !this.pinching && e.timeStamp - p.t0 < TAP_MS && Math.hypot(e.clientX - p.x0, e.clientY - p.y0) < TAP_PX) {
        const t = this.lastTap;
        if (e.timeStamp - t.t < DOUBLE_MS && Math.hypot(e.clientX - t.x, e.clientY - t.y) < DOUBLE_PX) { this.doubleTap(); t.t = -1e9; }
        else { t.t = e.timeStamp; t.x = e.clientX; t.y = e.clientY; }
        if (!this.gyroOn && this.gyro) this.startGyro(false);   // a tap is the gesture iOS wants for its permission prompt
      }
      if (this.ptrs.size === 0 && p.drag) {
        if (this.outside?.on) this.outside.release(e.timeStamp);
        else { this.flick.release(e.timeStamp); this.gliding = this.flick.yaw !== 0 || this.flick.pitch !== 0; }
      }
    };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', e => {
      e.preventDefault(); measure(); this.seen.wheels++;
      const f = wheelFactor(e.deltaY, e.deltaMode, e.ctrlKey);
      if (this.outside?.on) this.outside.zoom(f, (e.clientX - this.rect.left) / this.rect.w * 2 - 1, 1 - (e.clientY - this.rect.top) / this.rect.h * 2);
      else this.zoomTo = this.cz(this.zoomTo * f);
    }, { passive: false });
    const owns = (t: EventTarget | null) => t instanceof HTMLElement && (/^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(t.tagName) || t.isContentEditable);
    addEventListener('keydown', e => {
      if (owns(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector('.sheet:not(.gone), section.start:not(.gone)')) return;
      if (/^Arrow|^Key[WASD]$|^(Equal|Minus|NumpadAdd|NumpadSubtract)$/.test(e.code)) { this.keys.add(e.code); this.seen.keys++; if (e.code.startsWith('Arrow')) e.preventDefault(); }
      else if (e.code === 'KeyV' && !e.repeat) this.onView?.();
      else if (e.code === 'KeyF' && !e.repeat) { if (this.outside?.on) { this.outside.toggleFree(); this.onPreset?.('window'); } }
      else if (e.code === 'KeyC' && !e.repeat) this.cycle();
    });
    addEventListener('keyup', e => this.keys.delete(e.code));
    addEventListener('blur', () => { this.keys.clear(); this.kv.yaw = 0; this.kv.pitch = 0; });
    addEventListener('gamepadconnected', () => { this.pad = true; });
    addEventListener('gamepaddisconnected', () => { this.pad = false; });
    addEventListener('orientationchange', () => { this.gyroRef = null; });
  }

  /** Radians of look for a CSS pixel of drag now. */
  private perPx(): number {
    const c = this.camera, fov = this.outside?.on ? this.outside.fov : c.fov;
    return radPerPx({ width: this.rect.w, vfov: fov, aspect: c.aspect || 1, coarse: this.coarse, sens: this.prefs.sens });
  }

  /** A zoom kept to what the field of view can show: a zoom beyond the narrowest or widest view would sit there
   *  doing nothing, and zooming back would seem not to work until it came in again. */
  private cz(z: number): number {
    return clampZoom(z, zoomRange(this.camera.aspect || 1, FOV_MIN, FOV_MAX));
  }
  private turn(dyaw: number, dpitch: number): void {
    this.easeT = 1;
    this.refreshLimits();
    this.look.yaw = limitMove(this.look.yaw, dyaw, this.lim.yawMin, this.lim.yawMax);
    this.look.pitch = limitMove(this.look.pitch, dpitch, this.lim.pitchMin, this.lim.pitchMax);
    if (this.place !== 'seated') this.look.yaw = wrap(this.look.yaw);
  }
  private refreshLimits(): void { limitsFor(this.place === 'seated', this.wSign, this.byWindow, this.look.yaw, this.lim); }

  // ---- the place, the presets and the HUD's buttons ----

  /** Where the player is looking from, as numbers (no allocation): the place's name, its natural look, the window and
   *  ahead presets, which way the window is (+1 left, -1 right of the body) and whether the seat is by it. */
  context(place: string, restYaw: number, restPitch: number, winYaw: number, winPitch: number, wSign: number, byWindow: boolean): void {
    this.wSign = wSign; this.byWindow = byWindow; this.win.yaw = winYaw; this.win.pitch = winPitch; this.fwd.pitch = restPitch < -0.05 ? restPitch : -0.07;
    if (place === this.place) return;
    this.place = place; this.rest.yaw = restYaw; this.rest.pitch = restPitch;
    this.from.yaw = this.look.yaw; this.from.pitch = this.look.pitch; this.easeT = 0; this.easeDur = EASE; this.gliding = false; this.flick.reset();
  }
  /** A new place for a walk or a bus step (src/render/legs.ts): eases to its natural look, the way given, and keeps the
   *  last seat's side for the window preset. Standing places have no seat limits; a bus seat is 'seated'. */
  settle(place: string, rest: Look): void {
    const seated = place === 'seated';
    this.context(place, rest.yaw, rest.pitch, this.wSign * 78 * DEG, seated ? -3 * DEG : -2 * DEG, this.wSign, this.byWindow);
  }
  /** Look this way (from the body's facing): for the checks and shots. */
  setLook(yaw: number, pitch: number): void { this.look.yaw = yaw; this.look.pitch = pitch; this.easeT = 1; this.gliding = false; this.refreshLimits(); this.look.pitch = clamp(this.look.pitch, this.lim.pitchMin, this.lim.pitchMax); if (this.place === 'seated') this.look.yaw = clamp(this.look.yaw, this.lim.yawMin, this.lim.yawMax); }
  /** Swing to the window or to looking ahead. */
  to(p: 'window' | 'forward'): void {
    if (this.outside?.on) { this.outside.recentre(); return; }
    const g = p === 'window' ? this.win : this.fwd;
    this.from.yaw = this.look.yaw; this.from.pitch = this.look.pitch; this.rest.yaw = g.yaw; this.rest.pitch = g.pitch;
    this.easeT = 0; this.easeDur = PRESET_EASE; this.gliding = false; this.flick.reset(); this.kv.yaw = 0; this.kv.pitch = 0;
    this.gyroRef = null;   // the phone's tilt starts again from here
    this.onPreset?.(p);
  }
  /** Which preset the eyes are nearer: for the double-tap and the C key to take the other. */
  nearer(): 'window' | 'forward' {
    const dw = Math.abs(wrap(this.look.yaw - this.win.yaw)), df = Math.abs(wrap(this.look.yaw - this.fwd.yaw));
    return dw < df ? 'window' : 'forward';
  }
  private cycle(): void { this.to(this.nearer() === 'window' ? 'forward' : 'window'); }
  private doubleTap(): void { this.seen.doubleTaps++; this.cycle(); }

  // ---- the phone's tilt ----

  /** Switch tilt-look on or off. On iOS the permission prompt needs a tap, so call it from one; resolves to whether it's on. */
  async setGyro(on: boolean): Promise<boolean> {
    this.gyro = on;
    if (!on) { this.stopGyro(); return false; }
    return this.startGyro(true);
  }
  private async startGyro(_ask: boolean): Promise<boolean> {
    if (this.gyroOn) return true;
    if (typeof DeviceOrientationEvent === 'undefined') return false;
    const D = DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> };
    if (typeof D.requestPermission === 'function') {
      try { if (await D.requestPermission() !== 'granted') { this.gyro = false; return false; } } catch { this.gyro = false; return false; }
    }
    addEventListener('deviceorientation', this.onTilt); this.gyroOn = true; this.gyroRef = null; this.gyroSeen = false;
    return true;
  }
  private stopGyro(): void { removeEventListener('deviceorientation', this.onTilt); this.gyroOn = false; this.gyroRef = null; this.gyroOff.yaw = 0; this.gyroOff.pitch = 0; }
  private onTilt = (e: DeviceOrientationEvent): void => {
    if (e.alpha === null || e.beta === null || e.gamma === null) return;
    deviceLook(e.alpha, e.beta, e.gamma, this.gyroRaw); this.gyroSeen = true;
  };
  /** For the checks: feed a tilt as if the device sent it. */
  tilt(alpha: number, beta: number, gamma: number): void { deviceLook(alpha, beta, gamma, this.gyroRaw); this.gyroSeen = true; this.gyroOn = true; }

  private stepPad(dt: number): void {
    const pads = navigator.getGamepads?.(); const g = pads?.[0] ?? pads?.[1]; if (!g || !g.connected) return;
    const rx = stick(g.axes[2] ?? 0), ry = stick(g.axes[3] ?? 0), ly = stick(g.axes[1] ?? 0);
    const trig = (g.buttons[7]?.value ?? 0) - (g.buttons[6]?.value ?? 0);
    const zoom = -ly + trig;
    if (rx || ry) { this.seen.pad++; const s = 1.9 * this.prefs.sens; if (this.outside?.on) this.outside.push(-rx * s, ry * s * (this.prefs.invert ? -1 : 1), dt); else { this.gliding = false; this.turn(-rx * s * dt, -ry * s * dt * (this.prefs.invert ? -1 : 1)); this.moves++; } }
    if (zoom) { const f = Math.exp(zoom * dt * 1.4); if (this.outside?.on) this.outside.zoom(f, 0, 0); else this.zoomTo = this.cz(this.zoomTo * f); }
    const y = !!g.buttons[3]?.pressed; if (y && !this.padY) this.onView?.(); this.padY = y;
    const x = !!g.buttons[2]?.pressed; if (x && !this.padX) this.cycle(); this.padX = x;
  }
  private padY = false; private padX = false;

  /** Place the camera for the frame: pax from the sim; frames the journey's platforms; the train's car the passenger's in;
   *  speed (m/s) and curvature (1/m) for the ride's motion; dt real seconds. */
  update(pax: Pax, frames: PlatformFrame[], car: THREE.Object3D | null, carMid: number, floor: number, ground: Ground, speed: number, dt: number): void {
    // the keys, the gamepad and the glide after a flick
    const kd = this.keys, outside = this.outside?.on === true;
    const ky = (kd.has('ArrowLeft') || kd.has('KeyA') ? 1 : 0) - (kd.has('ArrowRight') || kd.has('KeyD') ? 1 : 0);
    const kp = (kd.has('ArrowUp') || kd.has('KeyW') ? 1 : 0) - (kd.has('ArrowDown') || kd.has('KeyS') ? 1 : 0);
    const s = this.prefs.sens, inv = this.prefs.invert ? -1 : 1;
    if (outside) { if (ky || kp) this.outside!.push(ky * 1.3 * s, -kp * 1.0 * s * inv, dt); }
    else {
      this.kv.yaw = keyVelocity(this.kv.yaw, ky * 1.4 * s * (this.camera.fov / 60), dt); this.kv.pitch = keyVelocity(this.kv.pitch, kp * 1.0 * s * inv * (this.camera.fov / 60), dt);
      if (Math.abs(this.kv.yaw) < 0.002) this.kv.yaw = 0; if (Math.abs(this.kv.pitch) < 0.002) this.kv.pitch = 0;
      if (this.kv.yaw || this.kv.pitch) { this.turn(this.kv.yaw * dt, this.kv.pitch * dt); this.moves++; }
    }
    if (kd.has('Equal') || kd.has('NumpadAdd')) { if (outside) this.outside!.zoom(Math.exp(dt * 1.2), 0, 0); else this.zoomTo = this.cz(this.zoomTo * Math.exp(dt * 1.2)); }
    if (kd.has('Minus') || kd.has('NumpadSubtract')) { if (outside) this.outside!.zoom(Math.exp(-dt * 1.2), 0, 0); else this.zoomTo = this.cz(this.zoomTo * Math.exp(-dt * 1.2)); }
    if (this.pad) this.stepPad(dt);
    if (this.gliding && !outside && this.ptrs.size === 0) {
      this.flick.yaw = glide(this.flick.yaw, dt); this.flick.pitch = glide(this.flick.pitch, dt);
      if (!this.flick.yaw && !this.flick.pitch) this.gliding = false;
      else {
        const y0 = this.look.yaw, p0 = this.look.pitch;
        this.turn(this.flick.yaw * dt, this.flick.pitch * dt);
        if (this.look.yaw === y0) this.flick.yaw = 0; if (this.look.pitch === p0) this.flick.pitch = 0;   // stopped at a limit
      }
    }
    // the ease to a natural look, or to a preset
    if (this.easeT < 1) {
      this.easeT = this.reduced ? 1 : Math.min(1, this.easeT + dt / this.easeDur);
      const f = smooth(this.easeT);
      const dy = wrap(this.rest.yaw - this.from.yaw);
      this.look.yaw = this.from.yaw + dy * f; this.look.pitch = this.from.pitch + (this.rest.pitch - this.from.pitch) * f;
    } else if (this.place === 'seated') {
      // a limit left behind by a change of place: eased back, never snapped
      this.refreshLimits();
      this.look.yaw += springBack(this.look.yaw, this.lim.yawMin, this.lim.yawMax, dt);
      this.look.pitch += springBack(this.look.pitch, this.lim.pitchMin, this.lim.pitchMax, dt);
    }
    // the tilt of the phone, relative to where it was held when it started (or at the last preset)
    let gy = 0, gp = 0;
    if (this.gyroOn && this.gyroSeen) {
      if (!this.gyroRef) this.gyroRef = { yaw: this.gyroRaw.yaw, pitch: this.gyroRaw.pitch };
      const ty = wrap(this.gyroRaw.yaw - this.gyroRef.yaw), tp = this.gyroRaw.pitch - this.gyroRef.pitch, f = ease(14, dt);
      this.gyroOff.yaw += wrap(ty - this.gyroOff.yaw) * f; this.gyroOff.pitch += (tp - this.gyroOff.pitch) * f;
      gy = this.gyroOff.yaw; gp = this.gyroOff.pitch;
    }
    // a look past what the body can do isn't shown
    this.refreshLimits();
    let yaw = this.look.yaw + gy, pitch = this.look.pitch + gp;
    if (this.place === 'seated') yaw = clamp(yaw, this.lim.yawMin - 0.15, this.lim.yawMax + 0.15);
    pitch = clamp(pitch, this.lim.pitchMin - 0.1, this.lim.pitchMax + 0.1);

    // zoom eases to where it was asked, and the field of view: wider when the screen's narrow, so a phone held upright still sees out
    this.zoom += (this.zoomTo - this.zoom) * ease(14, dt);
    const aspect = this.camera.aspect || 1, base = aspect < 1 ? 82 - 16 * aspect : 60;
    const fov = clamp(base / this.zoom, FOV_MIN, FOV_MAX);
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
    // a gale rocks the carriage on its springs, moving or standing: gusts leaning it a degree or so and letting it go
    // (src/render/scene.ts SURFACE.gale, from the weather)
    const gale = SURFACE.gale.value;
    if (!this.reduced && pax.where === 'train' && gale > 0.01) {
      const gust = Math.max(0, Math.sin(t * 0.37) * 0.6 + Math.sin(t * 0.91 + 2) * 0.4);
      roll += gale * (gust * 0.016 + Math.sin(t * 2.4) * 0.003 * gust);
    }

    // the body's moves: a snap in where it is or which way it faces is eased out (a person doesn't jump)
    const L = this.last, C = this.carry;
    if (L.ok && L.where === pax.where && L.frame === pax.frame && dt > 0 && dt < 0.5) {
      const mv = Math.hypot(pax.u - L.u, pax.v - L.v, pax.h - L.h), sn = snapPart(mv, dt, 30, 2.5);
      if (sn) { const k = -sn / mv; C.u += (pax.u - L.u) * k; C.v += (pax.v - L.v) * k; C.h += (pax.h - L.h) * k; }
      const dy = wrap(pax.yaw - L.yaw), sy = snapPart(dy, dt, 12, 1.6);
      if (sy) C.yaw -= sy;
    } else { C.u = C.v = C.h = C.yaw = 0; }
    L.ok = true; L.where = pax.where; L.frame = pax.frame; L.u = pax.u; L.v = pax.v; L.h = pax.h; L.yaw = pax.yaw;
    const cf = Math.exp(-dt * 4.5); C.u *= cf; C.v *= cf; C.h *= cf; C.yaw *= cf;
    const pu = pax.u + C.u, pv = pax.v + C.v, ph = pax.h + C.h, pyaw = pax.yaw + C.yaw;

    if (pax.where === 'train' && car) {
      car.updateMatrixWorld();
      this.v.set(pu - carMid, floor + ph + lift, pv).applyMatrix4(car.matrixWorld);
      this.camera.position.copy(this.v);
      car.getWorldQuaternion(this.q);
      // the lean on curves: from how fast the car's heading turns
      const yawNow = Math.atan2(2 * (this.q.w * this.q.y + this.q.x * this.q.z), 1 - 2 * (this.q.y * this.q.y + this.q.z * this.q.z));
      const turnRate = dt > 0 ? Math.atan2(Math.sin(yawNow - this.lastYaw), Math.cos(yawNow - this.lastYaw)) / dt : 0;
      this.lastYaw = yawNow;
      const target = this.reduced ? 0 : Math.max(-0.03, Math.min(0.03, -turnRate * speed * 0.004));
      this.sway += (target - this.sway) * Math.min(1, dt * 2);
      this.e.set(pitch, -Math.PI / 2 + pyaw + yaw, roll, 'YXZ');
      this.qy.setFromEuler(this.e);
      this.camera.quaternion.copy(this.q).multiply(this.qy);
    } else {
      let x: number, z: number, heading: number;
      if (pax.where === 'world') { x = pu; z = pv; heading = 0; }
      else {
        const f = frames[pax.frame] ?? frames[0]!, p = frameXZ(f, pu, pv);
        x = p.x; z = p.z; heading = Math.atan2(-p.dx, -p.dz);
      }
      // walking: a gentle bob and sway in step (about two steps a second)
      this.stride = pax.walking && !this.reduced ? Math.min(1, this.stride + dt * 3) : Math.max(0, this.stride - dt * 3);
      if (this.stride > 0) this.phase += dt * 2 * Math.PI * 0.95;
      const bob = this.stride * Math.abs(Math.sin(this.phase)) * 0.035, wsway = this.stride * Math.sin(this.phase) * 0.006;
      const y = ground.railLevel(x, z) + PLATFORM + ph + bob - this.stride * 0.015;
      this.camera.position.set(x, y, z);
      this.bodyYaw = heading + pyaw;
      this.e.set(pitch, heading + pyaw + yaw, wsway, 'YXZ');
      this.camera.quaternion.setFromEuler(this.e);
    }
    this.forward.set(0, 0, -1).applyQuaternion(this.camera.quaternion);
  }

  /** The body has been moved on purpose (a jump in time): show it as it is, with nothing eased out. */
  cut(): void { this.last.ok = false; this.carry.u = this.carry.v = this.carry.h = this.carry.yaw = 0; }
  /** For the checks. */
  get zoomNow(): number { return this.zoom; }
  get zoomWanted(): number { return this.zoomTo; }
  get glidingNow(): boolean { return this.gliding; }
  limitsNow(): Limits { this.refreshLimits(); return this.lim; }
}
