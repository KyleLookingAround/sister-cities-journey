// The player's own figure, in the outside view: the crowd's jointed body (src/render/people/crowd.ts) in the look they chose
// (src/sim/avatar.ts), placed from the same state the eyes use (the journey's pax and seat, or the eyes' own spot on
// foot), so it's exactly where the player is: standing on the platform, walking, boarding and alighting, in the vestibule,
// seated in their seat facing the right way. It's one more entry in the crowd's list, so it costs one more instance
// of each part and no more draws; it isn't drawn in first person, so the eyes never see inside their own head. The
// entry is reused: nothing is allocated in the loop. Nothing here changes the journey.
import type { Journey, Pax, Snapshot } from '../../sim/journey.ts';
import type { CrowdEntry, Look } from '../../sim/crowd.ts';
import { carMiddle } from '../../sim/units.ts';
import { avatarOf, type AvatarLook } from '../../sim/avatar.ts';

export class Avatar {
  readonly entry: CrowdEntry;
  private own: AvatarLook = avatarOf(null);
  private live = false; private seen = false; private lastX = 0; private lastZ = 0;

  constructor() {
    // a grown-up of average height; k is chosen so they look out of the window rather than doze or take out a phone
    const look: Look = { k: 0.11, age: 'adult', height: 1.74, build: 1, coat: 0, legs: 1, hair: 1, skin: 1, hat: 0, scarf: -1, colours: false, umbrella: false, own: this.own };
    this.entry = { id: 4060, role: 'player', phase: 'standing', where: 'platform', frame: -1, car: 0, seat: -1, u: 0, v: 0, yaw: 0, sit: 0, reach: 0, walking: false, carry: false, stride: 0, covered: false, look, luggage: 'none' };
  }

  /** Dress the figure in a look (from the settings). */
  dress(a: AvatarLook): void {
    const o = this.own, l = this.entry.look;
    o.coat = a.coat; o.hat = a.hat; o.scarf = a.scarf; o.accent = a.accent; o.glasses = a.glasses; o.bag = a.bag;
    l.hat = a.hat === 1 ? 1 : a.hat === 2 ? 2 : 0; l.scarf = a.scarf ? a.accent : -1;
    this.entry.luggage = a.bag === 1 ? 'bag' : a.bag === 2 ? 'rucksack' : 'none';
  }

  /** On the train: seated in their seat (sitting down and getting up over a moment), or standing where the eyes are.
   *  `pax` is the journey's passenger; the car's middle is the train's own (the crowd takes `car.mid` off e.u). */
  onTrain(j: Journey, snap: Snapshot, real: number): void {
    const e = this.entry, p: Pax = snap.pax, here = j.seatHere(snap.t), seat = j.seatAt(snap.t), st = j.passengers.seats[here.car]?.[seat];
    const seated = p.seated && snap.phase === 'seated' && !!st;
    // (the car they're in: their seat's, or where they've walked to along the train)
    const walked = Math.max(0, Math.min(j.unit.cars - 1, Math.round(p.u / j.unit.car + (j.unit.cars - 1) / 2)));
    e.where = 'train'; e.frame = 0; e.car = seated ? here.car : walked; e.covered = true; e.y = undefined;
    if (!this.live) { this.live = true; e.sit = seated ? 1 : 0; }
    e.sit += ((seated ? 1 : 0) - e.sit) * Math.min(1, real * 5);
    if (e.sit > 0.995) e.sit = 1; else if (e.sit < 0.005) e.sit = 0;
    if (st && (seated || e.sit > 0)) {
      // from the seat, as the crowd's own passengers sit and rise
      e.seat = seat; e.u = carMiddle(j.unit, here.car) + st.u; e.v = st.v; e.yaw = st.facing > 0 ? 0 : Math.PI;
      e.phase = e.sit >= 1 ? 'seated' : seated ? 'sitting' : 'rising';
      e.walking = false; e.carry = false;
    } else {
      e.seat = -1; e.u = p.u; e.v = p.v; e.yaw = p.yaw; e.phase = 'standing'; e.carry = true;
      this.stride(p.u, p.v, p.walking);
    }
  }

  /** On foot: where the feet are in the scene, the way the body faces (the world's +x is 0, anticlockwise from above),
   *  and whether they're walking. */
  onFoot(x: number, y: number, z: number, yaw: number, walking: boolean): void {
    const e = this.entry;
    this.live = true;
    e.where = 'platform'; e.frame = -1; e.car = 0; e.seat = -1; e.u = x; e.v = z; e.y = y; e.yaw = yaw; e.sit = 0; e.phase = 'standing'; e.covered = false; e.carry = true;
    this.stride(x, z, walking);
  }

  /** Out of sight (first person): the next time it's drawn, it starts as it is, not eased from where it was. */
  hide(): void { this.live = false; this.seen = false; }

  private stride(x: number, z: number, walking: boolean): void {
    const e = this.entry, d = this.seen ? Math.hypot(x - this.lastX, z - this.lastZ) : 0;
    e.stride += d < 2 ? d : 0; e.walking = walking && d > 0.002;
    this.lastX = x; this.lastZ = z; this.seen = true;
  }
}
