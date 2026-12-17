// The view of a journey's legs that aren't a train (src/sim/legs.ts): the walks and the buses. It keeps a bus or coach
// (src/render/traffic/bus.ts) and its stops for each bus leg, the street's level under each walk (src/render/view/walk.ts), and
// Piccadilly's concourse (src/render/line/concourse.ts) with its departure boards; and each frame of a walk or bus step it
// asks the sim where the passenger and the bus are, places the bus, puts the eyes there (src/render/view/camera.ts: drag to
// look round, walking bobs), tells the sound, and says the step's announcements as their moments pass. The trains
// stay with the page's own loop. Reads the sim, never changes it.
import * as THREE from 'three';
import { farLimit } from '../view/cull.ts';
import type { Trip, Step } from '../../sim/legs.ts';
import { blankBusSnap, type BusSnap } from '../../sim/bus.ts';
import type { Pax } from '../../sim/journey.ts';
import type { RouteDef } from '../../sim/types.ts';
import { BusView, RoadLevel, buildStops } from './bus.ts';
import { buildConcourse, type Concourse } from '../line/concourse.ts';
import { streetGround, kerbGround } from '../view/walk.ts';
import type { EyeRig } from '../view/camera.ts';
import type { Ground } from './train.ts';
import type { Sound } from '../sound/sound.ts';
import { boardRows } from '../../ui/legs.ts';

const DEG = Math.PI / 180;
/** m from its bounds beyond which the concourse (an interior) isn't drawn (src/render/view/cull.ts). */
const CONCOURSE_FAR = 150;
const CUT_FADE = 4;   // s of the journey's time a transfer coach takes to fade out and back in

interface BusParts { view: BusView; stops: THREE.Group; level: RoadLevel; kerb: Ground }

export class LegsView {
  readonly group = new THREE.Group();
  /** The step's state at the last frame: the bus's (for a bus step), the passenger's, the fade and its words. */
  readonly bus: BusSnap = blankBusSnap();
  readonly pax: Pax = { where: 'world', frame: 0, u: 0, v: 0, h: 1.6, yaw: 0, walking: false, seated: false, fade: 0 };
  fade = 0; caption = '';
  /** Whether the step is a walk, and the ground under it at the last frame (the streets', where it has them). */
  walking = false; ground_: Ground;
  private trip: Trip | null = null;
  private buses = new Map<number, BusParts>();
  private streets = new Map<number, Ground & { refresh(now: number): void }>();
  private concourse: Concourse | null = null;
  private dir = new THREE.Vector3();
  private step = -1; private nextSay = 0; private lastDoors = 0; private rang = false; private boardAcc = 99;

  constructor(private scene: THREE.Scene, private route: RouteDef, private env: THREE.Texture | null, private shadows: boolean, private ground: Ground) {
    this.group.name = 'legs'; scene.add(this.group); this.ground_ = ground;
  }

  /** The concourse, once the ground under it is in. */
  buildConcourse(): void {
    if (this.concourse) return;
    const place = Object.keys(this.route.places).find(id => this.route.places[id]?.concourse);
    if (!place) return;
    try { this.concourse = buildConcourse(this.route, place, this.ground); if (this.concourse) this.group.add(farLimit(this.concourse.group, CONCOURSE_FAR)); } catch (e) { console.warn('the concourse could not be built', e); }
  }

  /** Something that dresses a bus leg's stops as they're built (the decals' adshel posters). */
  dressStops?: (stops: THREE.Group) => void;
  /** A new trip: its buses and their stops, the streets under its walks. */
  setTrip(trip: Trip): void {
    for (const b of this.buses.values()) { b.view.dispose(); b.stops.removeFromParent(); }
    this.buses.clear(); this.streets.clear();
    this.trip = trip; this.step = -1;
    trip.steps.forEach((st, i) => {
      if (st.kind === 'bus') {
        const r = st.ride, level = new RoadLevel(r.road, r.offset, st.leg.bridges ?? [], (x, z) => this.ground.heightAt(x, z));
        const view = new BusView(r.spec, st.leg, this.env, this.shadows), stops = buildStops(st.leg, this.route.origin, r.road, r.offset, level);
        this.dressStops?.(stops);
        view.group.visible = false; stops.visible = false;
        this.group.add(view.group, stops);
        this.buses.set(i, { view, stops, level, kerb: kerbGround(r.road, level, this.ground) });
      } else if (st.kind === 'walk' && st.walk.street) this.streets.set(i, streetGround(st.walk, this.ground));
    });
  }

  /** The trip moves on to step i (t from 0): only its bus and stops are shown. */
  enter(i: number, t = 0): void {
    this.step = i; this.rang = false; this.lastDoors = 0; this.boardAcc = 99;
    for (const [k, b] of this.buses) { const on = k === i; b.view.group.visible = on; b.stops.visible = on; }
    const st = this.trip?.steps[i];
    this.nextSay = st?.kind === 'bus' ? Math.max(0, st.ride.announcements.findIndex(a => a.t > t)) : 0;
    if (st?.kind === 'bus' && this.nextSay < 0) this.nextSay = st.ride.announcements.length;
  }

  /** After a jump within the step: nothing already said is said again. */
  skipped(t: number): void {
    const st = this.trip?.steps[this.step];
    if (st?.kind === 'bus') { const k = st.ride.announcements.findIndex(a => a.t > t); this.nextSay = k < 0 ? st.ride.announcements.length : k; this.rang = t > st.ride.bell; }
  }

  /** The concourse's departure boards from rows given (the walk in at the start of a journey, src/main.ts). */
  departures(rows: { time: string; dest: string; plat: string; exp: string; late: boolean }[]): void { this.concourse?.board.set('Departures', rows, ''); }
  /** Whether the route has a concourse to walk through. */
  get hasConcourse(): boolean { return !!this.concourse; }

  /** Where Skip lands in step i from t, and what it's to; null at the step's end. */
  skip(i: number, t: number): { t: number; name: string } | null {
    const st = this.trip?.steps[i]; if (!st) return null;
    if (st.kind === 'bus') return st.ride.skip(t);
    if (st.kind === 'walk') return t < st.end - 0.5 ? { t: st.end, name: st.walk.target || 'There' } : null;
    return null;
  }

  /** One frame of a walk or bus step at t: the bus, the eyes, the sound, what's said. Returns the clock. */
  frame(t: number, real: number, rig: EyeRig, camera: THREE.PerspectiveCamera, sound: Sound | null, rate: number, started: boolean): number {
    const trip = this.trip, st: Step | undefined = trip?.steps[this.step];
    if (!trip || !st || st.kind === 'rail') return 0;
    const now = performance.now();   // cosmetic: when to read the ground again
    let clock = st.start + t, speed = 0, accel = 0, inside = false;
    this.walking = st.kind === 'walk';
    if (st.kind === 'walk') {
      st.walk.at(t, this.pax);
      const g = this.streets.get(this.step); g?.refresh(now); this.ground_ = g ?? this.ground;
      this.fade = this.pax.fade; this.caption = this.pax.fade > 0.5 ? st.walk.target : '';
      rig.settle(`walk${this.step}`, { yaw: 0, pitch: -6 * DEG });
      rig.update(this.pax, [], null, 0, 0, g ?? this.ground, 0, real);
      // the departure boards: the connection's trains, redrawn now and then
      this.boardAcc += real;
      if (this.concourse && this.boardAcc > 2) { this.boardAcc = 0; this.concourse.board.set('Departures', boardRows(trip, clock).map(r => ({ time: r.time, dest: r.dest, plat: r.plat, exp: r.exp, late: r.late })), ''); }
    } else {
      const b = this.buses.get(this.step)!, r = st.ride, s = r.at(t, this.bus);
      b.level.refresh(now);
      b.view.place(r.road, s.s, x => b.level.at(x), camera.position, r.lane);
      b.view.group.visible = s.visible || s.pax.where === 'train';
      b.view.setDoors(s.doors); b.view.setStopping(s.stopping);
      Object.assign(this.pax, s.pax);
      // a transfer coach fades out as the clock moves on, and back in near the end: "18 minutes later"
      const c = r.cut, f = c ? Math.max(0, 1 - Math.abs(t - c.from) / CUT_FADE, t >= c.to ? 1 - (t - c.to) / CUT_FADE : 0) : 0;
      this.fade = Math.min(1, f); this.caption = c && f > 0.5 ? `${Math.round((c.to - c.from) / 60)} minutes later` : '';
      const seated = s.phase === 'seated';
      const place = s.pax.where === 'world' ? (s.phase === 'arrived' || s.phase === 'alighting' ? 'bus-off' : 'bus-stop') : seated ? 'seated' : 'bus-walk';
      // at the stop: looking back up the road for the bus; seated: out of the front window, a little down to the road
      rig.settle(place, place === 'bus-stop' ? { yaw: 0, pitch: -3 * DEG } : seated ? { yaw: 0, pitch: -9 * DEG } : { yaw: 0, pitch: -6 * DEG });
      rig.update(s.pax, [], b.view.body, 0, r.spec.floor, s.pax.where === 'world' ? b.kerb : this.ground, s.v, real);
      speed = s.v; accel = s.a; inside = s.pax.where === 'train';
      if (started && sound) {
        if (s.doors > 0 && this.lastDoors === 0) sound.doors(true, inside);
        if (s.doors < this.lastDoors && this.lastDoors >= 0.999) sound.doors(false, inside);
        if (!this.rang && t >= r.bell && t < r.bell + 3 * rate) { this.rang = true; sound.bell(); }
        if (t >= r.bell) this.rang = true;
      }
      this.lastDoors = s.doors;
      clock = s.clock;
      if (started && sound) while (this.nextSay < r.announcements.length && r.announcements[this.nextSay]!.t <= t) {
        const a = r.announcements[this.nextSay++]!;
        if (t - a.t < 4 * rate) sound.announce(a, rate);
      }
    }
    // the bus's diesel, or the concourse's or the street's bed on a walk
    if (started && sound) {
      camera.getWorldDirection(this.dir);
      sound.update({ speed, accel, inside, viaduct: false, dist: inside ? 0 : 30, station: st.kind === 'walk' || this.bus.phase !== 'seated', rate,
        place: st.kind === 'walk' ? (this.concourse ? 'concourse' : 'street') : inside ? 'carriage' : 'street', unit: 'bus', fx: this.dir.x, fz: this.dir.z }, real);
    }
    return clock;
  }

  /** The way the eyes should stream the world: where the passenger's heading (the bus's road ahead, or the walk). */
  ahead(rig: EyeRig): { x: number; z: number } {
    const st = this.trip?.steps[this.step];
    if (st?.kind === 'bus' && this.bus.pax.where === 'train') { const p = st.ride.roadAt(this.bus.s + 40), q = st.ride.roadAt(this.bus.s); return { x: p.x - q.x, z: p.z - q.z }; }
    return { x: rig.forward.x, z: rig.forward.z };
  }

  dispose(): void { for (const b of this.buses.values()) b.view.dispose(); this.concourse?.dispose(); this.group.removeFromParent(); void this.scene; }
}
