// The units the passenger rides, as plain numbers both the sim (where the doors are, where people sit, the passenger's
// walk to a seat) and the view (what's drawn, src/render/train.ts) read, so the two always agree. Each is a stand-in
// from memory of the real trains rather than drawings: car length, the doors (pairs of sliding doors a third of the
// way along, or single plug doors at the car ends), the seats (2+3 or 2+2, in facing bays with or without tables, or
// airline rows), the windows (one a bay, or the Pendolino's small ones on their own spacing), the nose and the livery.
// Frame: u along a car from its middle (positive towards the front, the way the train runs), v across it (positive to
// the right looking forwards), heights above the floor.
import type { ServiceDef } from './types.ts';

export type Nose = 'round' | 'civity' | 'pointed' | 'voyager';
export interface Row { u: number; /** +1 facing forwards, -1 backwards */ facing: 1 | -1; table: boolean }
export interface Seat { car: number; u: number; v: number; facing: 1 | -1; table: boolean; byWindow: boolean; aisle: boolean }

export interface UnitSpec {
  id: string; name: string; cars: number;
  /** A car's pitch along the train (its length over the couplers, middle to middle of the next car); the body's
   *  half-width outside and the lining's inside, m. */
  car: number; halfW: number; inW: number;
  /** The gap between two cars' bodies over the coupler, bridged by the gangway's bellows, m (bodyLength: car - gap). */
  gap: number;
  /** The floor above rail, the ceiling above the floor, the windows' sill and head above the floor, m. */
  floor: number; ceiling: number; sill: number; head: number;
  /** Door centres along each car from its middle, a doorway's width and height, and leaves a doorway. */
  doors: number[]; doorW: number; doorH: number; leaves: 1 | 2;
  /** The cab's length at a driving car's outer end, m (no seats there). */
  cab: number;
  /** Seat rows along a car, the seats across (left to right), the aisle's centre, a seat's width. */
  rows: Row[]; seatV: number[]; aisleV: number; seatW: number;
  /** Windows along a car: centre and width. */
  windows: { c: number; w: number }[];
  nose: Nose;
  /** No wire needed: no pantograph on the roof, exhaust vents instead (a Voyager, a regional diesel unit). */
  diesel?: boolean;
  /** The livery's tokens (--map-<name> colours, src/ui/styles/tokens.css): body, lower, band, doors, roof, seats. */
  livery: { body: string; lower: string; band: string; door: string; roof: string; seat: string; seatHead: string };
  note: string;
}

/** A platform's surface above rail (the standard 915 mm), and its edge from the track's centre, m. */
export const PLATFORM = 0.915;
export const EDGE = 1.45;
export const EYE_STAND = 1.6;
export const EYE_SEAT = 1.2;
export const CUSHION = 0.45;
/** The windows are drawn deliberately larger than real, for the view out: this much taller (the sill dropping and the head
 *  rising, mostly up), and wider with the pillars between them kept at this fraction of their real width. A tunable, not
 *  a measurement; set WINDOW_TALLER to 0 and WINDOW_PILLAR to 1 for the real proportions. */
export const WINDOW_TALLER = 0.3;
export const WINDOW_PILLAR = 0.5;
const BAY = 1.95, ROW = 0.7, AIR = 0.85;
/** The gap between gangwayed cars' bodies over the coupler, m: about 0.8 m on a modern multiple unit (from memory). */
export const CAR_GAP = 0.8;

/** Fill a saloon from u0 to u1 with facing bays (tables at every other one when asked), centred. */
function bays(u0: number, u1: number, tables: 'alternate' | 'all' | 'none', rows: Row[], windows?: { c: number; w: number }[], ww = 1.6): void {
  const n = Math.floor((u1 - u0) / BAY); if (n < 1) return;
  const first = (u0 + u1) / 2 - ((n - 1) * BAY) / 2;
  for (let i = 0; i < n; i++) {
    const c = first + i * BAY, table = tables === 'all' || (tables === 'alternate' && i % 2 === 1);
    rows.push({ u: c - ROW, facing: 1, table }, { u: c + ROW, facing: -1, table });
    windows?.push({ c, w: ww });
  }
}
/** Fill a saloon with airline rows facing the car's middle, and table bays in its middle stretch. */
function airline(u0: number, u1: number, rows: Row[]): void {
  const mid = (u0 + u1) / 2, tb0 = mid - BAY, tb1 = mid + BAY;
  bays(tb0, tb1, 'all', rows);
  for (let u = tb0 - 0.55; u > u0 + 0.35; u -= AIR) rows.push({ u, facing: 1, table: false });
  for (let u = tb1 + 0.55; u < u1 - 0.35; u += AIR) rows.push({ u, facing: -1, table: false });
}
function evenWindows(u0: number, u1: number, pitch: number, w: number): { c: number; w: number }[] {
  const out: { c: number; w: number }[] = [], n = Math.floor((u1 - u0) / pitch), first = (u0 + u1) / 2 - ((n - 1) * pitch) / 2;
  for (let i = 0; i < n; i++) out.push({ c: first + i * pitch, w });
  return out;
}

const NORTHERN = { body: 'northern-body', lower: 'northern-lower', band: 'northern-band', door: 'northern-door', roof: 'train-roof', seat: 'northern-seat', seatHead: 'seat-head' };
const AVANTI = { body: 'avanti-body', lower: 'avanti-lower', band: 'avanti-band', door: 'avanti-door', roof: 'train-roof', seat: 'avanti-seat', seatHead: 'seat-head' };
const DB = { body: 'db-body', lower: 'db-lower', band: 'db-band', door: 'db-door', roof: 'train-roof', seat: 'db-seat', seatHead: 'seat-head' };
const XC = { body: 'xc-body', lower: 'xc-lower', band: 'xc-band', door: 'xc-door', roof: 'train-roof', seat: 'xc-seat', seatHead: 'seat-head' };

function thirds(id: string, name: string, cars: number, car: number, seatV: number[], aisleV: number, nose: Nose, note: string, tables: 'alternate' | 'all'): UnitSpec {
  const d = car / 4 + 0.05, rows: Row[] = [], windows: { c: number; w: number }[] = [];
  const h = car / 2 - CAR_GAP / 2 - 0.3, gap = 0.95;
  bays(-h, -d - gap, tables, rows, windows); bays(-d + gap, d - gap, tables, rows, windows); bays(d + gap, h, tables, rows, windows);
  return { id, name, cars, car, gap: CAR_GAP, halfW: 1.4, inW: 1.32, floor: 1.1, ceiling: 2.25, sill: 0.78, head: 1.78, doors: [-d, d], doorW: 1.3, doorH: 1.95, leaves: 2,
    cab: 2.6, rows, seatV, aisleV, seatW: 0.45, windows, nose, livery: NORTHERN, note };
}
function ends(id: string, name: string, cars: number, car: number, halfW: number, inW: number, seatV: number[], nose: Nose, livery: UnitSpec['livery'], windows: (u0: number, u1: number) => { c: number; w: number }[], note: string): UnitSpec {
  const dz = car / 2 - 1.25, rows: Row[] = [], s0 = -car / 2 + 2.6, s1 = car / 2 - 2.6;
  airline(s0, s1, rows);
  return { id, name, cars, car, gap: CAR_GAP, halfW, inW, floor: 1.2, ceiling: 2.15, sill: 0.82, head: 1.62, doors: [-dz, dz], doorW: 0.95, doorH: 1.9, leaves: 1,
    cab: 3.2, rows, seatV, aisleV: 0, seatW: 0.47, windows: windows(s0, s1), nose, livery, note };
}

/** Enlarge a unit's windows by the factors above, in place: taller (sill no lower than just above the livery band, the
 *  head no higher than the cantrail allows) and wider with slimmer pillars. */
function enlarge(spec: UnitSpec): UnitSpec {
  const h = spec.head - spec.sill, add = h * WINDOW_TALLER;
  spec.sill = Math.max(0.6, spec.sill - add * 0.6);
  spec.head = Math.min(spec.ceiling - 0.3, spec.head + add * 0.4);
  const cs = spec.windows.map(w => w.c);
  spec.windows = spec.windows.map((w, i) => {
    let pitch = Infinity;
    if (i > 0) pitch = Math.min(pitch, w.c - cs[i - 1]!);
    if (i < cs.length - 1) pitch = Math.min(pitch, cs[i + 1]! - w.c);
    if (!Number.isFinite(pitch)) return w;
    return { c: w.c, w: w.w + Math.max(0, pitch - w.w) * (1 - WINDOW_PILLAR) };
  });
  return spec;
}

/** The unit a service runs, from its "Class nnn" and car count; an unknown class gets the 323's shape. */
export function unitFor(service: Pick<ServiceDef, 'unit' | 'cars' | 'operator'>): UnitSpec {
  const cls = Number((/(\d{3})/.exec(service.unit ?? '') ?? [])[1] ?? 0), cars = Math.max(1, service.cars || 0);
  // Germany's regional units by rule (the route builder names them by the line's wire, tools/line/core.mjs COUNTRIES):
  // the diesel railcar (a Desiro Classic or a Coradia LINT) where there's no wire, the electric multiple unit (a FLIRT
  // or an S-Bahn set) where there is, and an ICE for the fast service
  const de = /desiro|lint|coradia|vt ?6|diesel/i.test(service.unit ?? '') ? 'diesel' : /flirt|s-bahn|et ?4|talent|electric/i.test(service.unit ?? '') ? 'electric' : /\bice\b/i.test(service.unit ?? '') ? 'ice' : '';
  if (de) {
    const spec = de === 'diesel'
      ? thirds('de-diesel', 'Regional diesel unit', cars || 2, 20.9, [-1.0, -0.55, 0.55, 1.0], 0, 'round', 'A stand-in for a German regional diesel railcar (a Siemens Desiro Classic or an Alstom Coradia LINT): two cars, 2+2, doors a third of the way along, in DB Regio colours, from memory.', 'alternate')
      : de === 'electric'
        ? thirds('de-electric', 'Regional electric unit', cars || 5, 16.8, [-1.0, -0.55, 0.55, 1.0], 0, 'civity', 'A stand-in for a German regional electric multiple unit (a Stadler FLIRT or an S-Bahn set): 2+2, doors a third of the way along, in DB Regio colours, from memory.', 'alternate')
        : ends('de-ice', 'ICE', cars || 12, 24.8, 1.44, 1.34, [-1.0, -0.54, 0.54, 1.0], 'pointed', DB, (a, b) => evenWindows(a, b, 1.6, 1.0), 'A stand-in for an ICE 4: 2+2, plug doors at the car ends, in DB colours, from memory.');
    spec.livery = DB; if (de === 'diesel') spec.diesel = true;
    return enlarge(spec);
  }
  const spec = cls === 331
    ? thirds('331', 'Class 331', cars || 3, 23.6, [-1.07, -0.6, 0.6, 1.07], 0, 'civity', 'A stand-in for a CAF Class 331 Civity: 2+2, doors a third of the way along, from memory.', 'alternate')
    : cls === 390
      ? ends('390', 'Class 390', cars || 9, 23.9, 1.36, 1.26, [-1.0, -0.54, 0.54, 1.0], 'pointed', AVANTI, (a, b) => evenWindows(a, b, 1.62, 0.95), 'A stand-in for an Alstom Class 390 Pendolino: 2+2, plug doors at the car ends, its small windows, from memory.')
      : cls === 220 || cls === 221
        ? ends(String(cls), `Class ${cls}`, cars || 4, 23.85, 1.37, 1.28, [-1.02, -0.56, 0.56, 1.02], 'voyager', XC, (a, b) => evenWindows(a, b, 1.95, 1.35), 'A stand-in for a Bombardier Voyager: 2+2, plug doors at the car ends, from memory.')
        : thirds('323', 'Class 323', cars || 3, 23.4, [-1.075, -0.625, 0.175, 0.625, 1.075], -0.225, 'round', 'A stand-in for a Hunslet Class 323: 2+3 in bays, doors a third of the way along, from memory.', 'alternate');
  if (cls === 220 || cls === 221) spec.diesel = true;
  if (/avanti/i.test(service.operator) && cls !== 390) spec.livery = AVANTI;
  if (/crosscountry|cross country/i.test(service.operator) && cls !== 220 && cls !== 221) spec.livery = XC;
  return enlarge(spec);
}

/** The middle of car k (0 the rear, cars - 1 the front) from the train's middle. */
export const carMiddle = (spec: UnitSpec, k: number): number => (k - (spec.cars - 1) / 2) * spec.car;
export const trainLength = (spec: UnitSpec): number => spec.cars * spec.car;
/** A car's body, end to end: its pitch less the gap over the coupler. */
export const bodyLength = (spec: UnitSpec): number => spec.car - spec.gap;

/** The seats of car k, in a fixed order: rows as the spec lists them, then across. A driving car loses those in its cab. */
export function seatsOf(spec: UnitSpec, k: number): Seat[] {
  const out: Seat[] = [], front = k === spec.cars - 1, rear = k === 0, lim = spec.car / 2 - spec.cab;
  const left = spec.seatV.filter(v => v < spec.aisleV), right = spec.seatV.filter(v => v > spec.aisleV);
  for (const r of spec.rows) {
    if ((front && r.u > lim) || (rear && r.u < -lim)) continue;
    for (const v of spec.seatV) {
      const side = v < spec.aisleV ? left : right;
      const byWindow = v === (v < spec.aisleV ? side[0] : side[side.length - 1]), aisle = v === (v < spec.aisleV ? side[side.length - 1] : side[0]);
      out.push({ car: k, u: r.u, v, facing: r.facing, table: r.table, byWindow, aisle });
    }
  }
  return out;
}

/** The car the passenger rides: the middle one. */
export const rideCar = (spec: UnitSpec): number => Math.floor(spec.cars / 2);

/** What the player asks of their seat. */
export interface SeatPref { side: 'auto' | 'left' | 'right'; /** the aisle seat rather than the one by the glass */ aisle: boolean; facing: 'forward' | 'backward'; table: boolean }
export const DEFAULT_SEAT: SeatPref = { side: 'auto', aisle: false, facing: 'forward', table: true };

/** The seat in the ride car that best fits what's asked (side as resolved), framed by a window where it can be. */
export function pickSeat(spec: UnitSpec, seats: Seat[], want: SeatPref, side: 'left' | 'right', taken: (i: number) => boolean = () => false): number {
  let best = -1, bs = -Infinity;
  seats.forEach((s, i) => {
    if (taken(i)) return;
    let score = 0;
    if ((s.v > spec.aisleV) === (side === 'right')) score += 100;
    if (want.aisle ? s.aisle : s.byWindow) score += 50;
    if ((s.facing > 0) === (want.facing === 'forward')) score += 30;
    if (s.table === want.table) score += 15;
    // a window in front of the face, and not far from the middle of the car
    const eye = s.u + 0.1 * s.facing, gap = Math.min(...spec.windows.map(w => Math.abs(w.c - eye)));
    score -= gap * 6 + Math.abs(s.u) * 0.3;
    if (score > bs) { bs = score; best = i; }
  });
  return best;
}
