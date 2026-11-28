// The unit the passenger rides, as plain numbers both the sim (where the doors are, where people sit, the passenger's
// walk to a seat) and the view (what's drawn, src/render/train.ts) read, so the two always agree. A stand-in for a
// Class 323: three 23 m cars, two pairs of sliding doors a side on each car, 2+3 seating in bays, from memory of the
// real units rather than drawings. Frame: u along the train from its middle (positive towards the front, the way it
// runs), v across it (positive to the right looking forwards), heights above the floor.

/** A car over its body, m. */
export const CAR = 23;
/** The body's half-width outside, and the lining's inside, m. */
export const HALF_W = 1.4;
export const IN_W = 1.32;
/** The floor above rail level, and a platform's surface above rail level (the standard 915 mm), m. */
export const FLOOR = 1.1;
export const PLATFORM = 0.915;
/** A platform's edge from the track's centre (half the gauge plus the usual stepping distance), m. */
export const EDGE = 1.45;
/** The ceiling above the floor, and the windows' sill and head, m. */
export const CEILING = 2.25;
export const SILL = 0.78;
export const HEAD = 1.78;
/** Door centres along each car from its middle, and a doorway's width and height, m. */
export const DOOR_U = [-5.8, 5.8] as const;
export const DOOR_W = 1.3;
export const DOOR_H = 1.95;
/** Bay centres along a car from its middle: two facing rows each, a window centred on each. */
export const BAYS = [-9.4, -7.45, -3.9, -1.95, 0, 1.95, 3.9, 7.45, 9.4] as const;
/** The bays with tables between their facing rows. */
export const TABLE_BAYS = [-7.45, -1.95, 1.95, 7.45] as const;
/** A row's seat from its bay's centre, and a window's width. */
export const ROW = 0.7;
export const WINDOW_W = 1.6;
/** Seats across the car: two on the left of the aisle, three on the right (2+3). */
export const SEAT_V = [-1.075, -0.625, 0.175, 0.625, 1.075] as const;
export const SEAT_W = 0.45;
/** The aisle's centre across the car. */
export const AISLE_V = -0.225;
/** The seat cushion's height above the floor; eyes standing and seated, m. */
export const CUSHION = 0.45;
export const EYE_STAND = 1.6;
export const EYE_SEAT = 1.2;

export interface Seat { u: number; v: number; /** +1 facing forwards, -1 facing backwards */ facing: 1 | -1; bay: number }

/** Every seat in one car, in a fixed order: by bay as listed, the forward-facing row first, then across. */
export function seats(): Seat[] {
  const out: Seat[] = [];
  for (const c of BAYS) for (const facing of [1, -1] as const) for (const v of SEAT_V) out.push({ u: c - facing * ROW, v, facing, bay: c });
  return out;
}

/** The middle of car k (0 the rear, cars - 1 the front) from the train's middle. */
export const carMiddle = (k: number, cars: number): number => (k - (cars - 1) / 2) * CAR;
