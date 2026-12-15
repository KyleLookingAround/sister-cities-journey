// Other real players, drawn by the crowd's view (src/render/people/crowd.ts) with the same jointed figures as everyone else,
// in their own coat: seated in their seat in the right car of the same train, standing or walking in it, or on foot
// on a platform; each with a small name over their head (and "waves", or the set phrase they chose, for a moment).
// Players on another train in the same departure aren't drawn (only the passenger's own train is), but count towards
// the departure. At most MAX are drawn. This is the small adapter between the shared world's list (OtherView) and the
// crowd's entries (CrowdEntry, role 'player'); the seats they hold are kept out of the crowd's choice by the sim
// (Journey's `avoid`, through Crowd.addExternal). The entries are reused: nothing is allocated in the loop.
import * as THREE from 'three';
import { CUSHION, PLATFORM, carMiddle } from '../../sim/units.ts';
import type { Journey } from '../../sim/journey.ts';
import type { CrowdEntry, Look } from '../../sim/crowd.ts';
import type { Spot } from '../../sim/shared.ts';
import { unpackAvatar, type AvatarLook } from '../../sim/avatar.ts';
import type { CrowdView } from './crowd.ts';
import type { TrainView, Ground } from '../traffic/train.ts';

const MAX = 32, LABEL_NEAR = 30, ID0 = 4064;   // ids for the crowd view's per-figure easing, clear of the crowd's own

/** One other player for the frame: their name, which train, where (eased), and what they're saying (a wave or a set
 *  phrase, for a few seconds), or null. */
export interface OtherView { name: string; run: string; spot: Spot; saying: string | null; /** Their chosen look, packed (src/sim/avatar.ts), or -1. */ look: number }

/** A stable look for a name (cosmetic): an adult of average height, hair and skin from the name. */
function lookOf(name: string, out: Look): Look {
  let h = 0x811c9dc5;
  for (let i = 0; i < name.length; i++) { h ^= name.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  h >>>= 0;
  out.k = (h % 1000) / 1000; out.height = 1.66 + ((h >>> 10) % 20) / 100; out.hair = (h >>> 4) % 6; out.skin = (h >>> 8) % 4;
  return out;
}

export class OtherPlayers {
  private entries: CrowdEntry[] = [];
  /** Each drawn slot's chosen look, unpacked (reused). */
  private owns: AvatarLook[] = [];
  private names: HTMLElement;
  private labels: HTMLSpanElement[] = [];
  private m = new THREE.Matrix4(); private l = new THREE.Matrix4(); private q = new THREE.Quaternion(); private v = new THREE.Vector3(); private p = new THREE.Vector3();
  private one = new THREE.Vector3(1, 1, 1); private up = new THREE.Vector3(0, 1, 0);
  /** Per drawn slot: whose it was, and where they were last frame (for the stride). */
  private was: { name: string; x: number; z: number }[] = [];

  constructor(overlay: HTMLElement) {
    this.names = overlay;
    for (let k = 0; k < MAX; k++) {
      const look: Look = { k: 0, age: 'adult', height: 1.74, build: 1, coat: 0, legs: k % 4, hair: 0, skin: 0, hat: 0, scarf: -1, colours: false, umbrella: false };
      this.entries.push({ id: ID0 + k, role: 'player', phase: 'standing', where: 'platform', frame: -1, car: 0, seat: -1, u: 0, v: 0, yaw: 0, sit: 0, reach: 0, walking: false, carry: false, stride: 0, covered: false, look, luggage: 'none' });
      this.was.push({ name: '', x: 0, z: 0 });
      this.owns.push({ coat: 0, hat: 0, scarf: false, accent: 0, glasses: false, bag: 0 });
    }
  }

  /** Hand everyone to the crowd's view for this frame, and place their names; how many are on the passenger's train. */
  update(list: readonly OtherView[], j: Journey, run: string, train: TrainView, ground: Ground, camera: THREE.PerspectiveCamera, view: CrowdView | null): number {
    let n = 0, nl = 0, onTrain = 0;
    const out = view ? view.live : null;
    if (out) out.length = 0;
    for (const o of list) {
      const s = o.spot;
      if (n >= MAX) break;
      if (s.kind === 'away') continue;
      const e = this.entries[n]!;
      if (s.kind === 'seat' || s.kind === 'aboard') {
        if (o.run !== run || !train.group.visible) continue;
        const carK = s.kind === 'seat' ? s.car : j.car, car = train.cars[carK];
        if (!car) continue;
        const st = s.kind === 'seat' ? j.passengers.seats[carK]?.[s.seat] : undefined;
        if (s.kind === 'seat' && !st) continue;
        onTrain++;
        e.where = 'train'; e.frame = 0; e.car = carK;
        if (st) {
          e.seat = s.kind === 'seat' ? s.seat : -1; e.u = carMiddle(j.unit, carK) + st.u; e.v = st.v; e.yaw = st.facing > 0 ? 0 : Math.PI; e.sit = 1; e.phase = 'seated'; e.covered = true;
          this.l.compose(this.v.set(st.u - st.facing * 0.1, j.unit.floor + CUSHION + 1.0, st.v), this.q.identity(), this.one);
        } else if (s.kind === 'aboard') {
          e.seat = -1; e.u = s.u; e.v = s.v; e.yaw = s.yaw; e.sit = 0; e.phase = 'standing'; e.covered = true;
          this.l.compose(this.v.set(s.u - car.mid, j.unit.floor + 1.84, s.v), this.q.identity(), this.one);
        }
        car.group.updateMatrixWorld();
        this.m.multiplyMatrices(car.group.matrixWorld, this.l);
      } else {
        e.where = 'platform'; e.frame = -1; e.seat = -1; e.u = s.x; e.v = s.z; e.yaw = s.yaw; e.sit = 0; e.phase = 'standing'; e.covered = false;
        this.m.compose(this.v.set(s.x, ground.railLevel(s.x, s.z) + PLATFORM + 1.84, s.z), this.q.identity(), this.one);
      }
      // the stride, from how far they've moved since the last frame
      const w = this.was[n]!, dx = e.u - w.x, dz = e.v - w.z, d = w.name === o.name ? Math.hypot(dx, dz) : 0;
      if (w.name !== o.name) { lookOf(o.name, e.look); e.stride = 0; }
      // the look they chose: coat, hat, scarf, glasses, bag (the red coat of the unknown until it's heard)
      const own = this.owns[n]!, l = e.look;
      if (o.look >= 0 && unpackAvatar(o.look, own)) {
        l.own = own; l.hat = own.hat === 1 ? 1 : own.hat === 2 ? 2 : 0; l.scarf = own.scarf ? own.accent : -1;
        e.luggage = own.bag === 1 ? 'bag' : own.bag === 2 ? 'rucksack' : 'none'; e.carry = !(e.where === 'train' && e.sit === 1);
      } else { l.own = undefined; l.hat = 0; l.scarf = -1; e.luggage = 'none'; e.carry = false; }
      e.stride += d < 2 ? d : 0; e.walking = e.sit === 0 && d > 0.004;
      w.name = o.name; w.x = e.u; w.z = e.v;
      out?.push(e);
      n++;
      // the name, over the head, when near enough and in front
      this.p.setFromMatrixPosition(this.m);
      const dist = this.p.distanceTo(camera.position);
      this.p.project(camera);
      if (dist < LABEL_NEAR && this.p.z < 1 && Math.abs(this.p.x) < 1.1 && Math.abs(this.p.y) < 1.1) {
        const el = this.label(nl++), txt = !o.saying ? o.name : o.saying === 'waves' ? `${o.name} waves` : `${o.name}: “${o.saying}”`;
        if (el.textContent !== txt) el.textContent = txt;
        el.classList.toggle('waving', !!o.saying);
        el.style.transform = `translate(${((this.p.x + 1) / 2) * innerWidth}px, ${((1 - this.p.y) / 2) * innerHeight}px) translate(-50%, -100%)`;
        el.hidden = false;
      }
    }
    for (let k = n; k < MAX; k++) this.was[k]!.name = '';
    for (let k = nl; k < this.labels.length; k++) this.labels[k]!.hidden = true;
    return onTrain;
  }

  private label(i: number): HTMLSpanElement {
    let el = this.labels[i];
    if (!el) { el = document.createElement('span'); this.labels.push(el); this.names.append(el); }
    return el;
  }
}
