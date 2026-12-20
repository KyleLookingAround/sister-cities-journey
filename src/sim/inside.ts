// The passenger's walk inside their train (Walk the train, docs/decisions/ADR-2026-12-18-walk-the-train.md, slices 1 and
// 2): from a seat or a place they stand, out to the aisle, along it, through the vestibules and the gangways between the
// cars of their unit, into any free seat or to a place to stand. Pure: the same unit, car and places give the same walk, in a test and on the page. Keys are
// in the train's frame as the journey's boarding and alighting walks are (src/sim/journey.ts): u along the train from
// its middle, v across (left negative), h the eye above the floor, yaw from the way the train runs (positive turning
// left), at the same paces; t in seconds from the walk's start. The places come from the unit's own data (its doors,
// aisle, seats and cab), never from a particular train.
import { EYE_SEAT, EYE_STAND, cabIn, cabOf, carMiddle, roomDoor, seatsOf, unitOfCar, type Seat, type UnitSpec } from './units.ts';
import { placesIn } from './aboard.ts';

const WALK = 1.3;                    // m/s along the aisle: the journey's pace
const SIDLE = 0.6;                   // of it, between the seats and the aisle
const STAND = 1.2, SIT = 1.2;        // s to get up and to sit down
const TURN = 0.5;                    // s to face the way along the aisle
const CLEAR = 0.6;                   // m: how near a car's end (its gangway) or its cab wall the aisle runs

/** A spot to stand in a car: its id (its index in the car's list, `standSpots`, the same for a unit every time, so a
 *  save keeps it), u along the car from its middle, v across. */
export interface Spot { car: number; id: number; u: number; v: number;
  /** At an end of the train, facing the glass of its cab door: the rear one at the back of the last car (-1), the front
   *  one in the leading car (1). */
  end?: -1 | 1;
  /** At a café's counter (UnitSpec.aboard), in the aisle in front of it. */
  cafe?: true }
/** A place in a car: one of its seats, or a spot to stand. */
export type Place = { seat: Seat } | Spot;
/** A key of a walk in the car, as the journey's (src/sim/walk.ts Pax, in the train). */
export interface InKey { t: number; u: number; v: number; h: number; yaw: number; walking: boolean; seated: boolean }

const yawTo = (du: number, dv: number): number => Math.atan2(-dv, du);
const carOf = (p: Place): number => 'seat' in p ? p.seat.car : p.car;

/** Where the walk between a seat and the aisle crosses: at the seat's own row, or, for a sleeper's berth (UnitSpec.rooms),
 *  through its room's door, `inside` the room's floor between the corridor wall and the berth (u along the car from its
 *  middle, v across), from where they step to the berth. */
export function seatWay(unit: UnitSpec, seat: Seat): { u: number; inside: number | null } {
  if (!unit.rooms) return { u: seat.u, inside: null };
  const [d0, d1] = roomDoor(unit, seat.u);
  return { u: (d0 + d1) / 2, inside: (unit.rooms.corridor + seat.v) / 2 };
}

/** Where along a car its aisle runs, from its middle: its body less the gangways' ends, and less the cab at a driving
 *  car's outer end (the first car's at -u, the last car's at +u), to its back wall (src/sim/units.ts, cabIn). */
export function aisleSpan(unit: UnitSpec, car: number): [number, number] {
  const half = (unit.car - unit.gap) / 2 - CLEAR, wall = unit.car / 2 - cabIn(unit) - CLEAR;
  const lo = cabOf(unit, car) === -1 ? -wall : -half, hi = cabOf(unit, car) === 1 ? wall : half;
  return [lo, hi];
}

/** The places to stand in a car: by each of its doors in the vestibule, either side of the aisle, and along the aisle
 *  at each seat row's middle (where a tap on the aisle lands, the nearest of them); and at the train's ends, at the cab
 *  door's window (the rear one at the back of car 0, the front one in the leading car), the last of the list. */
export function standSpots(unit: UnitSpec, car: number): Spot[] {
  const [lo, hi] = aisleSpan(unit, car), out: Spot[] = [];
  // (by the doors either side of the aisle, but never in the bodyside: a sleeper's corridor runs near it)
  const inV = (v: number) => Math.max(0.3 - unit.inW, Math.min(unit.inW - 0.3, v));
  for (const d of unit.doors) if (d >= lo && d <= hi) for (const v of [-0.45, 0.45]) out.push({ car, id: out.length, u: d, v: inV(unit.aisleV + v) });
  const us = [...new Set(seatsOf(unit, car).map(s => Math.round(s.u * 100) / 100))].sort((a, b) => a - b);
  for (const u of us) if (u >= lo && u <= hi) out.push({ car, id: out.length, u, v: unit.aisleV });
  // at each café's counter, in the aisle in front of its middle (UnitSpec.aboard)
  for (const p of placesIn(unit.aboard, car, 'cafe')) { const u = (p.from + p.to) / 2; if (u >= lo && u <= hi) out.push({ car, id: out.length, u, v: unit.aisleV, cafe: true }); }
  if (unit.cars > 1 && unit.cab > 0) {
    if (car === 0 && cabOf(unit, car) === -1) out.push({ car, id: out.length, u: lo - CLEAR + 0.35, v: 0, end: -1 });
    if (car === unit.cars - 1 && cabOf(unit, car) === 1) out.push({ car, id: out.length, u: hi + CLEAR - 0.35, v: 0, end: 1 });
  }
  return out;
}

/** The car's seats not taken (`taken`: indices in the car's list, seatsOf, at the moment), as their indices. */
export function freeSeats(unit: UnitSpec, car: number, taken: ReadonlySet<number>): number[] {
  return seatsOf(unit, car).map((_, i) => i).filter(i => !taken.has(i));
}

/** The walk from one place to another in the same unit: along the aisle, through the gangways between its cars, or null
 *  where it can't be walked: into another unit (coupled units have cabs between them, no way through), or on a
 *  double-deck unit (its stairs between the vestibule and the decks: slice 5). */
export function carWalk(unit: UnitSpec, from: Place, to: Place): InKey[] | null {
  const ca = carOf(from), cb = carOf(to);
  if (unitOfCar(unit, ca) !== unitOfCar(unit, cb) || unit.stairs.length || unit.decks > 1) return null;
  const sa = carMiddle(unit, ca), sb = carMiddle(unit, cb), aisle = unit.aisleV, keys: InKey[] = [];
  const clampIn = (car: number, u: number) => { const [lo, hi] = aisleSpan(unit, car); return Math.max(lo, Math.min(hi, u)); };
  let t = 0;
  // (keys in the train's frame: u from the train's middle)
  const key = (u: number, v: number, h: number, yaw: number, walking: boolean, seated = false) => keys.push({ t, u, v, h, yaw, walking, seated });
  // out of the seat to the aisle, or from where they stand
  let u: number, v: number;
  if ('seat' in from) {
    const s = from.seat, toAisle = yawTo(0, aisle - s.v), way = seatWay(unit, s);
    key(s.u + sa + 0.12 * s.facing, s.v * (s.byWindow ? 0.86 : 1), EYE_SEAT, s.facing > 0 ? 0 : Math.PI, false, true);
    t += STAND; key(s.u + sa, s.v * 0.96, EYE_STAND, toAisle, true);
    let v0 = s.v * 0.96;
    if (way.inside !== null) {
      // (out of a sleeper's room by its door)
      t += Math.hypot(way.u - s.u, way.inside - v0) / (WALK * SIDLE); key(way.u + sa, way.inside, EYE_STAND, yawTo(way.u - s.u, way.inside - v0), true); v0 = way.inside;
    }
    t += Math.abs(v0 - aisle) / (WALK * SIDLE); key(way.u + sa, aisle, EYE_STAND, toAisle, true);
    u = way.u + sa; v = aisle;
  } else {
    u = clampIn(ca, from.u) + sa; v = from.v;
    key(u, v, EYE_STAND, yawTo(0, aisle - v), false);
    if (Math.abs(v - aisle) > 0.05) { t += Math.abs(v - aisle) / WALK; key(u, aisle, EYE_STAND, yawTo(0, aisle - v), true); v = aisle; }
  }
  // along the aisle to the row or the spot, through the gangways of the cars between
  const goal = ('seat' in to || !to.end ? clampIn(cb, 'seat' in to ? seatWay(unit, to.seat).u : to.u) : to.u) + sb, dir = goal >= u ? 0 : Math.PI;
  if (Math.abs(goal - u) > 0.05) {
    t += TURN; key(u, aisle, EYE_STAND, dir, true);
    t += Math.abs(goal - u) / WALK; key(goal, aisle, EYE_STAND, dir, true);
  }
  // into the seat and down, or across to the spot
  if ('seat' in to) {
    const s = to.seat, side = yawTo(0, s.v - aisle), way = seatWay(unit, s);
    t += TURN; key(goal, aisle, EYE_STAND, side, true);
    if (way.inside !== null) {
      // (into a sleeper's room by its door, then to the berth)
      t += Math.abs(way.inside - aisle) / (WALK * SIDLE); key(goal, way.inside, EYE_STAND, side, true);
      t += Math.hypot(s.u + sb - goal, s.v * 0.96 - way.inside) / (WALK * SIDLE); key(s.u + sb, s.v * 0.96, EYE_STAND, yawTo(s.u + sb - goal, s.v * 0.96 - way.inside), true);
    } else { t += Math.abs(s.v * 0.96 - aisle) / (WALK * SIDLE); key(goal, s.v * 0.96, EYE_STAND, side, true); }
    t += SIT; key(s.u + sb + 0.12 * s.facing, s.v * (s.byWindow ? 0.86 : 1), EYE_SEAT, s.facing > 0 ? 0 : Math.PI, false, true);
  } else if (to.end) {
    // at the cab door, its glass in front of them
    const face = to.end > 0 ? 0 : Math.PI;
    if (Math.abs(to.v - aisle) > 0.05) { t += Math.abs(to.v - aisle) / WALK; key(goal, to.v, EYE_STAND, face, true); }
    t += TURN; key(goal, to.v, EYE_STAND, face, false);
  } else if (Math.abs(to.v - aisle) > 0.05) {
    const side = yawTo(0, to.v - aisle);
    t += TURN; key(goal, aisle, EYE_STAND, side, true);
    t += Math.abs(to.v - aisle) / WALK; key(goal, to.v, EYE_STAND, side, false);
  } else keys[keys.length - 1]!.walking = false;
  return keys;
}
