// The units the passenger rides, as plain numbers both the sim (where the doors are, where people sit, the passenger's
// walk to a seat) and the view (what's drawn, src/render/traffic/train.ts) read, so the two always agree. Each is a stand-in
// from memory of the real trains rather than drawings: car length, the doors (pairs of sliding doors a third of the
// way along, or single plug doors at the car ends), the seats (2+3 or 2+2, in facing bays with or without tables, or
// airline rows), the windows (one a bay, or the Pendolino's small ones on their own spacing), the nose and the livery.
// Frame: u along a car from its middle (positive towards the front, the way the train runs), v across it (positive to
// the right looking forwards), heights above the floor.
import type { ServiceDef, ServiceKind } from './types.ts';
import LIVERIES from '../data/countries/liveries.json';
import TRAINS from '../data/countries/trains.json';
import MODELS from '../data/models.json';
import { aboardFor, placeAt, type OnBoard } from './aboard.ts';

export type Nose = 'round' | 'civity' | 'pointed' | 'voyager' | 'bullet' | 'tram';
export interface Row { u: number; /** +1 facing forwards, -1 backwards */ facing: 1 | -1; table: boolean }
export interface Seat { car: number; u: number; v: number; facing: 1 | -1; table: boolean; byWindow: boolean; aisle: boolean; /** 0 the lower deck (or the only one), 1 the upper */ deck: 0 | 1;
  /** In first class, or the quiet coach (UnitSpec.aboard). */ first?: true; quiet?: true }
/** A row of windows along the body, outside: the floor it's on above rail, its sill and head above that floor. */
export interface WindowRow { floor: number; sill: number; head: number }

export interface UnitSpec {
  id: string; name: string; cars: number;
  /** A car's pitch along the train (its length over the couplers, middle to middle of the next car); the body's
   *  half-width outside and the lining's inside, m. */
  car: number; halfW: number; inW: number;
  /** The gap between two cars' bodies over the coupler, bridged by the gangway's bellows, m (a car's body: car - gap). */
  gap: number;
  /** The floor above rail, the ceiling above the floor, the windows' sill and head above the floor, m. */
  floor: number; ceiling: number; sill: number; head: number;
  /** Door centres along each car from its middle, a doorway's width and height, and leaves a doorway. */
  doors: number[]; doorW: number; doorH: number; leaves: 1 | 2;
  /** The cab's length at a driving car's outer end, m (no seats there). */
  cab: number;
  /** Where the unit's model has its cab's back wall, m in from a driving car's end, where it isn't at `cab`
   *  (src/data/models.json, written as the model is built: tools/models/build.mjs). */
  cabWall?: number;
  /** The seat people race for, by rule (src/data/countries/trains.json, best): 'front', the front row of the leading
   *  car (a bus's top deck, a ferry's saloon, a tram's behind the driver, a driverless metro's at the front window);
   *  and whether the cab is seen through (a tram's glass partition and windscreen, a driverless metro's empty front). */
  best?: 'front'; cabView?: boolean;
  /** Seat rows along a car, the seats across (left to right), the aisle's centre, a seat's width. */
  rows: Row[]; seatV: number[]; aisleV: number; seatW: number;
  /** Windows along a car: centre and width. */
  windows: { c: number; w: number }[];
  nose: Nose;
  /** Its traction's limit (m²/s³: power over mass), so it pulls harder slow than fast; the sim's usual if not given. */
  power?: number;
  /** No wire needed: no pantograph on the roof, exhaust vents instead (a Voyager, a regional diesel unit). */
  diesel?: boolean;
  /** How many decks the unit has, and which this spec's inside (floor, ceiling, windows, seats) is: a double-deck unit is
   *  built for the deck the passenger rides, so the seats, the crowd and the eye all stand on that deck's floor. */
  decks: 1 | 2; deck: 0 | 1;
  /** The vestibule's floor above rail, where the doors are (the floor itself on a single-deck unit), m. */
  entry: number;
  /** The stairs from each vestibule to the deck: along the car, where they meet the vestibule and the deck (none on a
   *  single-deck unit). */
  stairs: { from: number; to: number }[];
  /** The rows of windows outside (one a deck), and the body's bottom and cantrail above rail. */
  windowRows: WindowRow[]; bottom: number; cant: number;
  /** The inside's cantrail above the floor, and how far its ceiling rises above that (a lower deck's is flat), m. */
  cantIn: number; ceilRise: number;
  /** The livery's tokens (--map-<name> colours, src/ui/styles/tokens.css): body, lower, band, doors, roof, seats. */
  livery: { body: string; lower: string; band: string; door: string; roof: string; seat: string; seatHead: string };
  note: string;
  /** A model built in Blender for this unit (tools/models/<model>.py, public/models/<model>.glb), drawn in place of
   *  the procedural body when the page asks for it (src/render/traffic/unit-model.ts). */
  model?: string;
  /** The cars that carry a pantograph (0 the rear), where the unit's model draws them apart from its other middle
   *  cars (a Pendolino's two pantograph trailers, the third car from each end). */
  pans?: number[];
  /** A sleeper's rooms off a side corridor (the Mark 5's): each room's length along the car, from a row's place on its
   *  lower berth, and the corridor wall across the car, m. The train draws the rooms and a berth at each place. */
  rooms?: { length: number; corridor: number };
  /** The coupled units of the train, from the rear: cars in each (adding up to `cars`), a cab at each end of each, and
   *  no way through between them (Walk the train: gangways join a unit's cars, never two units). One unit when not given. */
  units?: number[];
  /** The places on board, car by car: first class, the café, the galley, the quiet coach (src/sim/aboard.ts, from the
   *  family's data in src/data/aboard.json). Seats aren't laid where a café or galley stands, and first class is 2+1. */
  aboard?: OnBoard[];
}

/** A platform's surface above rail (the standard 915 mm), and its edge from the track's centre, m. */
export const PLATFORM = 0.915;
export const EDGE = 1.45;
/** A low-floor tram's line (lowFloor) is drawn this far above its rail level: its rails, paving and street, so its
 *  stops, at the network's platform height (PLATFORM) over the rail level, are kerbs about 0.3 m over the street, and its
 *  floor (the city unit's) about 0.35 m over its rails. The passenger's frame is the same as ever. */
export const LOW_FLOOR = 0.6;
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

/** The fields a single-deck unit takes from its floor: one deck, the doors at the floor, one row of windows. */
function single(floor: number, sill: number, head: number): Pick<UnitSpec, 'decks' | 'deck' | 'entry' | 'stairs' | 'windowRows' | 'bottom' | 'cant' | 'cantIn' | 'ceilRise'> {
  return { decks: 1, deck: 0, entry: floor, stairs: [], windowRows: [{ floor, sill, head }], bottom: floor - 0.22, cant: floor + 2.3, cantIn: 2.3, ceilRise: 0.48 };
}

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
const HST = { body: 'hst-body', lower: 'hst-lower', band: 'hst-band', door: 'hst-door', roof: 'train-roof', seat: 'hst-seat', seatHead: 'seat-head' };
const DB = { body: 'db-body', lower: 'db-lower', band: 'db-band', door: 'db-door', roof: 'train-roof', seat: 'db-seat', seatHead: 'seat-head' };
const XC = { body: 'xc-body', lower: 'xc-lower', band: 'xc-band', door: 'xc-door', roof: 'train-roof', seat: 'xc-seat', seatHead: 'seat-head' };

function thirds(id: string, name: string, cars: number, car: number, seatV: number[], aisleV: number, nose: Nose, note: string, tables: 'alternate' | 'all'): UnitSpec {
  const d = car / 4 + 0.05, rows: Row[] = [], windows: { c: number; w: number }[] = [];
  const h = car / 2 - CAR_GAP / 2 - 0.3, gap = 0.95;
  bays(-h, -d - gap, tables, rows, windows); bays(-d + gap, d - gap, tables, rows, windows); bays(d + gap, h, tables, rows, windows);
  return { id, name, cars, car, gap: CAR_GAP, halfW: 1.4, inW: 1.32, floor: 1.1, ceiling: 2.25, sill: 0.78, head: 1.78, doors: [-d, d], doorW: 1.3, doorH: 1.95, leaves: 2,
    cab: 2.6, rows, seatV, aisleV, seatW: 0.45, windows, nose, livery: NORTHERN, note, ...single(1.1, 0.78, 1.78) };
}
function ends(id: string, name: string, cars: number, car: number, halfW: number, inW: number, seatV: number[], nose: Nose, livery: UnitSpec['livery'], windows: (u0: number, u1: number) => { c: number; w: number }[], note: string): UnitSpec {
  const dz = car / 2 - 1.25, rows: Row[] = [], s0 = -car / 2 + 2.6, s1 = car / 2 - 2.6;
  airline(s0, s1, rows);
  return { id, name, cars, car, gap: CAR_GAP, halfW, inW, floor: 1.2, ceiling: 2.15, sill: 0.82, head: 1.62, doors: [-dz, dz], doorW: 0.95, doorH: 1.9, leaves: 1,
    cab: 3.2, rows, seatV, aisleV: 0, seatW: 0.47, windows: windows(s0, s1), nose, livery, note, ...single(1.2, 0.82, 1.62) };
}

const INOUI = { body: 'inoui-body', lower: 'inoui-lower', band: 'inoui-band', door: 'inoui-door', roof: 'train-roof', seat: 'inoui-seat', seatHead: 'seat-head' };
const SBB = { body: 'sbb-body', lower: 'sbb-lower', band: 'sbb-band', door: 'sbb-door', roof: 'train-roof', seat: 'sbb-seat', seatHead: 'seat-head' };
const DD = { body: 'dd-body', lower: 'dd-lower', band: 'dd-band', door: 'dd-door', roof: 'train-roof', seat: 'dd-seat', seatHead: 'seat-head' };
const TER = { body: 'ter-body', lower: 'ter-lower', band: 'ter-band', door: 'ter-door', roof: 'train-roof', seat: 'ter-seat', seatHead: 'seat-head' };
const TRAM = { body: 'tram-body', lower: 'tram-lower', band: 'tram-band', door: 'tram-door', roof: 'train-roof', seat: 'tram-seat', seatHead: 'seat-head' };
const METRO = { body: 'metro-body', lower: 'metro-lower', band: 'metro-band', door: 'metro-door', roof: 'train-roof', seat: 'metro-seat', seatHead: 'seat-head' };
const RHB = { body: 'rhb-body', lower: 'rhb-lower', band: 'rhb-band', door: 'rhb-door', roof: 'train-roof', seat: 'rhb-seat', seatHead: 'seat-head' };

/** A window's sill and head made taller by WINDOW_TALLER, as enlarge does, kept under the ceiling. */
function taller(sill: number, head: number, ceiling: number): { sill: number; head: number } {
  const add = (head - sill) * WINDOW_TALLER;
  return { sill: Math.max(0.45, sill - add * 0.6), head: Math.min(ceiling - 0.25, head + add * 0.4) };
}

/** The decks of a double-deck car, above rail (a stand-in from memory of the TGV Duplex, the Swiss KISS and the like, not
 *  drawings): the lower deck slung low between the bogies, the upper over it under a roof about 4.3 m up, and the
 *  vestibules over the bogies at about platform height, with a short steep stair down and a longer one up. */
export const DECK = {
  entry: 1.0,
  floors: [0.42, 2.38] as const,
  /** Each deck's ceiling, its windows' sill and head above its floor, its inside cantrail and how far its ceiling rises. */
  dims: [{ ceiling: 1.8, sill: 0.72, head: 1.5, cantIn: 1.9, ceilRise: 0.04 }, { ceiling: 1.9, sill: 0.5, head: 1.25, cantIn: 1.75, ceilRise: 0.3 }] as const,
  /** The body's bottom and cantrail outside, above rail. */
  bottom: 0.3, cant: 3.95,
};

/** A double-deck unit, built for the deck the passenger rides (0 lower, 1 upper): doors near each end over the bogies,
 *  a stair from each vestibule to the deck, the saloon between them in airline rows round table bays in the middle. */
function doubleDeck(id: string, name: string, cars: number, car: number, deck: 0 | 1, nose: Nose, livery: UnitSpec['livery'], leaves: 1 | 2, note: string): UnitSpec {
  const dz = car / 2 - 2.1, s1 = car / 2 - 4.3, st = car / 2 - 3.0, rows: Row[] = [];
  airline(-s1, s1, rows);
  const floor = DECK.floors[deck], d = DECK.dims[deck], mine = taller(d.sill, d.head, d.ceiling);
  const windowRows: WindowRow[] = DECK.floors.map((f, k) => ({ floor: f, ...taller(DECK.dims[k]!.sill, DECK.dims[k]!.head, DECK.dims[k]!.ceiling) }));
  return { id, name, cars, car, gap: CAR_GAP, halfW: 1.45, inW: 1.37, floor, ceiling: d.ceiling, sill: mine.sill, head: mine.head,
    doors: [-dz, dz], doorW: leaves === 2 ? 1.3 : 0.95, doorH: 1.95, leaves, cab: 4.4, rows, seatV: [-1.03, -0.57, 0.57, 1.03], aisleV: 0, seatW: 0.46,
    windows: evenWindows(-s1, s1, 1.95, 1.25), nose, livery, note,
    decks: 2, deck, entry: DECK.entry, stairs: [{ from: -st, to: -s1 }, { from: st, to: s1 }], windowRows, bottom: DECK.bottom, cant: DECK.cant, cantIn: d.cantIn, ceilRise: d.ceilRise };
}

/** Units known to have two decks, by name (the network's units registry can also say so: `decks` on a unit or service). */
export const DOUBLE_DECK = /duplex|ouigo|regio ?2n|kiss|ic ?2000|dosto|twindexx|virm|ddz|double.?deck/i;

/** Enlarge a unit's windows by the factors above, in place: taller (sill no lower than just above the livery band, the
 *  head no higher than the cantrail allows) and wider with slimmer pillars. */
function enlarge(spec: UnitSpec): UnitSpec {
  if (spec.decks === 1) {
    // (a double-deck unit's rows are made taller where it's built)
    const h = spec.head - spec.sill, add = h * WINDOW_TALLER;
    spec.sill = Math.max(0.6, spec.sill - add * 0.6);
    spec.head = Math.min(spec.ceiling - 0.3, spec.head + add * 0.4);
    spec.windowRows = [{ floor: spec.floor, sill: spec.sill, head: spec.head }];
  }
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

/** A city unit (tools/line/transit.mjs names them by rule: "Tram", "Metro"): short cars with wide double doors spread
 *  along each, 2+2 seats in facing bays between the doors, big windows. A stand-in from memory of such units (a Metrolink
 *  M5000, a Nuremberg DT3), no one model. */
/** A tram's cab, m: a short one, as on a low-floor tram, its driver close behind the windscreen. */
const CAB_TRAM = 1.6;
function city(id: string, name: string, cars: number, car: number, doors: number[], halfW: number, note: string): UnitSpec {
  const rows: Row[] = [], windows: { c: number; w: number }[] = [], h = car / 2 - CAR_GAP / 2 - 0.25, gap = 0.9;
  const edges = [-h, ...doors.flatMap(d => [d - gap, d + gap]), h];
  for (let k = 0; k + 1 < edges.length; k += 2) bays(edges[k]!, edges[k + 1]!, 'none', rows, windows, 1.7);
  // a tram's front row: one facing forwards between the last door and the cab, under a window of its own (from just past
  // the door to the cab: wide enough to be drawn, or the seat by it faces a blank wall), the seat behind the driver
  // (UnitSpec.best), and the same at each car's front end
  if (id === 'tram' || id === 'suspended') { const u = car / 2 - CAB_TRAM - 0.6, d = Math.max(...doors) + 1.3 / 2; if (u - 0.3 > d) { const w0 = Math.max(d + 0.15, u - 1.0), w1 = car / 2 - CAB_TRAM - 0.05; rows.push({ u, facing: 1, table: false }); windows.push({ c: (w0 + w1) / 2, w: w1 - w0 }); } }
  return { id, name, cars, car, gap: CAR_GAP, halfW, inW: halfW - 0.08, floor: 0.95, ceiling: 2.2, sill: 0.72, head: 1.9, doors, doorW: 1.3, doorH: 1.95, leaves: 2,
    cab: id === 'tram' || id === 'suspended' ? CAB_TRAM : 2.0, rows, seatV: [-0.95, -0.5, 0.5, 0.95].map(v => v * halfW / 1.35), aisleV: 0, seatW: 0.44, windows, nose: id === 'tram' || id === 'suspended' ? 'tram' : 'round', livery: TRAM, note, ...single(0.95, 0.72, 1.9) };
}
/** The generic tram (two sections joined over a bogie, like an M5000) or metro (four cars, three doors a side each). */
function cityUnit(service: Pick<ServiceDef, 'unit' | 'cars'>): UnitSpec {
  const name = service.unit ?? '', cars = Math.max(1, service.cars || 0), metro = /metro|u-bahn|subway/i.test(name);
  const spec = metro
    ? city('metro', name, Math.max(2, cars) || 4, 19.0, [-6.2, 0, 6.2], 1.42, 'The generic metro: a stand-in for a metro unit (a Nuremberg DT3, a Tube train), four cars of three wide double doors a side, 2+2 in bays between them, from memory, no one model.')
    : city('tram', name, Math.max(2, cars), 14.2, [-3.6, 3.6], 1.32, 'The generic tram: a stand-in for an articulated light-rail vehicle (a Metrolink M5000), two sections of two wide double doors a side, 2+2 in bays between them, from memory, no one model.');
  if (metro) spec.livery = METRO;
  return enlarge(spec);
}

/** An icon's bus (docs/DESIGN.md, Trams and metros): a red double-decker by reference, after London's (a Routemaster's
 *  shape, a New Routemaster's three doors), no one model. One body 11.2 m long; the lower deck a step up from the kerb
 *  (its line's rail level is ROAD below the road, src/sim/stops.ts), the upper deck 1.95 m over it under a roof about
 *  4.4 m up; a door at the front, one in the middle and one at the back, the stair at the back; upstairs every seat faces
 *  forwards, 2+2 from the windscreen back, the passenger's the front one (pickSeat); drawn with a glazed front on both
 *  decks and no train's nose (src/render/traffic/train.ts). */
function busUnit(service: Pick<ServiceDef, 'unit'>): UnitSpec {
  const ROAD = 0.765, car = 11.2, lower = ROAD + 0.34, upper = lower + 1.95;
  // the seats from the windows (two rows to a window, one at each half), so a window seat looks out of glass, not at
  // the panel between two windows; none over the stairs at the back
  const windows = evenWindows(-car / 2 + 2.6, car / 2 - 0.3, 1.64, 1.45);
  const rows: Row[] = windows.flatMap(w => [w.c + w.w / 4, w.c - w.w / 4]).sort((a, b) => b - a).map(u => ({ u, facing: 1 as const, table: false }));
  const windowRows: WindowRow[] = [{ floor: lower, sill: 0.75, head: 1.75 }, { floor: upper, sill: 0.55, head: 1.55 }];
  return { id: 'bus', name: service.unit || 'Bus', cars: 1, car, gap: 0, halfW: 1.27, inW: 1.2, floor: upper, ceiling: 1.8, sill: 0.55, head: 1.55,
    doors: [car / 2 - 1.1, -0.2, -car / 2 + 1.0], doorW: 1.1, doorH: 1.95, leaves: 2, cab: 0, rows, seatV: [-0.88, -0.45, 0.45, 0.88], aisleV: 0, seatW: 0.42,
    windows, nose: 'round', livery: TRAM,
    note: 'A red double-decker by reference (a Routemaster\'s shape, a New Routemaster\'s three doors), from memory, no one model.',
    decks: 2, deck: 1, entry: lower, stairs: [{ from: -car / 2 + 1.0, to: -car / 2 + 2.4 }], windowRows, bottom: ROAD + 0.2, cant: ROAD + 4.2, cantIn: 1.7, ceilRise: 0.05, diesel: true };
}

/** A suspension railway's car (docs/DESIGN.md, Trams and metros): Wuppertal's Schwebebahn by reference (its newest cars,
 *  no one model): two sections of 12 m, 2.2 m across, hung from the beam over its roof (src/render/traffic/train.ts draws the
 *  hangers, no bogies under it), two double doors a section on each side (its stations' platforms are on one side),
 *  2+1 seats in bays, big windows and a cab at each end with a wide windscreen, its front seat the best (UnitSpec.best).
 *  Its line's rail level is the car's, as a tram's, the beam SUSPENDED_BEAM over it. */
export const SUSPENDED_BEAM = 4.1;
/** How far a suspension railway's rail level (its car's) stands over the ground under it, by rule (the river's water or
 *  the street; Wuppertal's runs about 12 m over the Wupper and 8 m over the street): the terrain's rule too
 *  (tools/line/terrain.mjs, src/render/tier0/ground.ts). */
export const SUSPENDED_RISE = 9;
function suspendedUnit(service: Pick<ServiceDef, 'unit' | 'cars'>): UnitSpec {
  const spec = city('suspended', service.unit || 'Suspended car', Math.max(2, service.cars || 0), 12.0, [-2.6, 2.6], 1.1, 'The generic suspension railway car: a stand-in for a Wuppertal Schwebebahn car of the 2010s, two sections hung under the beam, 2+1 in bays, from memory, no one model.');
  return enlarge({ ...spec, seatV: [-0.72, -0.3, 0.6], aisleV: 0.12, nose: 'tram' });
}

/** A ferry (docs/DESIGN.md, Trams and metros): a passenger boat by reference (a Mersey ferry's shape, no one boat): a
 *  saloon 36 m long and 9 m across on a dark hull, its deck 2 m over the water (its line's rail level is the water's),
 *  a glazed front and big windows down each side, side doors amidships, rows of seats facing forwards across it, the
 *  passenger's in the front row (pickSeat); the hull's pointed bow is drawn round it (src/render/traffic/train.ts). */
function ferryUnit(service: Pick<ServiceDef, 'unit'>): UnitSpec {
  const car = 36, floor = 2.0, rows: Row[] = [];
  for (let u = car / 2 - 1.2; u > -car / 2 + 2; u -= 1.0) if (Math.abs(u) > 2.4) rows.push({ u, facing: 1, table: false });
  return { id: 'ferry', name: service.unit || 'Ferry', cars: 1, car, gap: 0, halfW: 4.5, inW: 4.4, floor, ceiling: 2.5, sill: 0.8, head: 2.05, doors: [-1.2, 1.2], doorW: 1.4, doorH: 2.0, leaves: 2,
    cab: 0, rows, seatV: [-3.7, -3.2, -2.7, -0.75, -0.25, 0.25, 0.75, 2.7, 3.2, 3.7], aisleV: 0, seatW: 0.45,
    windows: evenWindows(-car / 2 + 1, car / 2 - 0.6, 1.8, 1.6), nose: 'round', livery: TRAM, note: 'A passenger ferry by reference (a Mersey ferry\'s shape), from memory, no one boat.',
    ...single(floor, 0.8, 2.05), bottom: floor - 0.6, cant: floor + 2.65, diesel: true };
}

// ---- the train by rule (src/data/countries/trains.json; docs/DESIGN.md, The train by rule) ----

export type { ServiceKind };
/** The generic bodies by kind (built in shapeOf below). */
export type Shape = 'suburban' | 'regional' | 'railcar' | 'intercity' | 'high-speed' | 'double-deck' | 'duplex' | 'kiss' | 'metre' | 'tram-train' | 'tram' | 'metro' | 'bus' | 'ferry' | 'suspended';
interface KindEntry { shape: Shape; livery: string; diesel?: Shape; double?: Shape; nose?: Nose; car?: number }
interface TrainsFile {
  names: { re: string; kind: ServiceKind; firm?: boolean; diesel?: boolean; livery?: string }[];
  countries: Record<string, Partial<Record<ServiceKind, KindEntry>>>;
  operators: { re: string; livery?: string; kind?: ServiceKind }[];
  private: Record<string, { liveries: string[] }>;
  highFloor: { operators: string[] };
  best: Partial<Record<ServiceKind, 'front' | 'driverless'>>;
  driverless: string[];
}
const RULES = TRAINS as unknown as TrainsFile;
const NAME_RES = RULES.names.map(n => ({ ...n, rx: new RegExp(n.re, 'i') }));
const OP_RES = RULES.operators.map(o => ({ ...o, rx: new RegExp(o.re, 'i') }));
const HIGH_RES = RULES.highFloor.operators.map(re => new RegExp(re, 'i'));
const DRIVERLESS = RULES.driverless.map(re => new RegExp(re, 'i'));
/** Whether a service is a low-floor tram: every tram by rule, but the high-floor operators' (trains.json, highFloor). */
export const lowFloor = (service: ServiceIn): boolean => trainRule(service).kind === 'tram' && !HIGH_RES.some(rx => rx.test(service.operator ?? ''));

/** What the line tells the rule: its fastest line speed (mph), whether it's wired (most of it), its gauge (mm). */
export interface LineFacts { vmax?: number; wired?: boolean; gauge?: number }
/** What the rule decided for a service: its country, kind, body, livery and traction, and why. */
export interface TrainRule { country: string; kind: ServiceKind; shape: Shape; livery: string; /** whose livery: the operator's, a private operator's by rule, or the country's for the kind */ liveryFrom: 'operator' | 'private' | 'country'; diesel: boolean; nose?: Nose; car?: number; why: string }
type ServiceIn = Pick<ServiceDef, 'unit' | 'cars' | 'operator'> & Partial<Pick<ServiceDef, 'line' | 'headsign' | 'origin'>> & { decks?: 1 | 2; lang?: string; kind?: ServiceKind };

/** The country pack for a language tag (de-CH is ch), Britain's where there's none. */
export const countryOfLang = (lang?: string): string => { const c = (lang?.split('-')[1] ?? 'gb').toLowerCase(); return RULES.countries[c] ? c : 'gb'; };
const hashOf = (s: string): number => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

/** The line's facts from a rail leg's data: its top line speed, whether nine-tenths of it is wired, its gauge. */
export function lineFacts(leg: { speeds?: [number, number][]; electrified?: [number, boolean][]; gauge?: number; track?: unknown[] }): LineFacts {
  const out: LineFacts = {};
  if (leg.speeds?.length) out.vmax = Math.max(...leg.speeds.map(s => s[1]));
  const el = leg.electrified;
  if (el?.length) {
    const end = Math.max(el[el.length - 1]![0] + 1, ...(leg.speeds ?? []).map(s => s[0] + 1));
    let wired = 0; el.forEach(([at, on], i) => { if (on) wired += (el[i + 1]?.[0] ?? end) - at; });
    out.wired = wired / Math.max(1, end - el[0]![0]) >= 0.9;
  }
  if (leg.gauge) out.gauge = leg.gauge;
  return out;
}

/** The train for a service by rule: its kind from the unit's name where it names a family, else its operator's, else
 *  the line's (metre gauge, a fast line); its body from its country's entry for that kind (the diesel one off the
 *  wires, the double-deck one with two decks); its livery the operator's, else a private operator's by rule, else the
 *  country's for the kind. */
export function trainRule(service: ServiceIn, line: LineFacts = {}): TrainRule {
  const name = service.unit ?? '', op = service.operator ?? '', country = countryOfLang(service.lang);
  const byName = NAME_RES.find(n => n.rx.test(name)), byOp = OP_RES.find(o => o.rx.test(op));
  let kind: ServiceKind, why: string;
  if (byName?.firm) { kind = byName.kind; why = `the unit's name (${name})`; }
  else if (line.gauge && line.gauge < 1435) { kind = 'metre'; why = `the line's gauge (${line.gauge} mm)`; }
  else if (byOp?.kind) { kind = byOp.kind; why = `the operator (${op})`; }
  else if (service.kind) { kind = service.kind; why = 'the service'; }
  else if (byName) { kind = byName.kind; why = `the unit's name (${name})`; }
  else { kind = 'regional'; why = 'the default'; }
  // a fast line's intercity is a high-speed train (the route builder's rule: 155 mph, 250 km/h, or more)
  if (kind === 'intercity' && (line.vmax ?? 0) >= 155) { kind = 'high-speed'; why += ', on a high-speed line'; }
  const table = RULES.countries[country] ?? RULES.countries['gb']!, entry = table[kind] ?? RULES.countries['gb']![kind]!;
  const diesel = byName?.diesel ?? (line.wired === false && kind !== 'high-speed' && kind !== 'tram-train');
  const decks = service.decks ?? (DOUBLE_DECK.test(name) ? 2 : 1);
  const shape: Shape = decks === 2 ? (entry.double ?? (kind === 'high-speed' ? 'duplex' : 'double-deck')) : diesel && entry.diesel ? entry.diesel : entry.shape;
  // the livery: the operator's own by exact name, else a brand the unit's name gives (a Railjet), else the operator's by pattern, else a private operator's by its name, else the kind's
  const exact = (LIVERIES.operators as Record<string, string>)[op], priv = RULES.private[country];
  const own = exact ?? byName?.livery ?? byOp?.livery, isPriv = !own && !!op && !!priv && kind !== 'high-speed' && kind !== 'metre' && kind !== 'tram' && kind !== 'metro' && kind !== 'bus' && kind !== 'ferry' && kind !== 'suspended';
  const livery = own ?? (isPriv ? priv.liveries[hashOf(op) % priv.liveries.length]! : entry.livery);
  return { country, kind, shape, livery, liveryFrom: own ? 'operator' : isPriv ? 'private' : 'country', diesel, ...(entry.nose ? { nose: entry.nose } : {}), ...(entry.car ? { car: entry.car } : {}), why };
}

const withPower = (spec: UnitSpec, power: number): UnitSpec => ({ ...spec, power });
/** The best seat by rule (trains.json, best): 'front' for the kind, or for a metro only where it runs without a driver
 *  (trains.json, driverless: its operator and unit, or the line, matched); a cab seen through where there is one. */
function withBest(spec: UnitSpec, rule: TrainRule, service: ServiceIn): UnitSpec {
  const b = RULES.best[rule.kind], who = `${service.operator ?? ''} ${service.unit ?? ''}${service.line ? ` line ${service.line}` : ''}`;
  if (!b || (b === 'driverless' && !DRIVERLESS.some(rx => rx.test(who)))) return spec;
  return { ...spec, best: 'front', ...(spec.cab > 0 ? { cabView: true } : {}) };
}
/** The liveries with seat moquette of their own (--map-<prefix>-seat); the rest keep the body's. */
const SEATS = new Set([NORTHERN, AVANTI, HST, DB, XC, INOUI, SBB, DD, TER, RHB].map(l => l.seat.replace(/-seat$/, '')));
/** A livery prefix as the spec's tokens, and its seats where it has its own. */
const liveryTokens = (spec: UnitSpec, p: string): UnitSpec['livery'] => ({ ...spec.livery, body: `${p}-body`, lower: `${p}-lower`, band: `${p}-band`, door: `${p}-door`, ...(SEATS.has(p) ? { seat: `${p}-seat` } : {}) });

/** The unit for a service: the models drawn as themselves where the name and the kind agree (a Pendolino, a Voyager, a
 *  Class 331 or 323), else the generic body the rule gives, in the rule's livery; a double-deck unit built for the deck
 *  asked for, upstairs by default. */
export function unitFor(service: ServiceIn, deck: 'upper' | 'lower' = 'upper', line: LineFacts = {}): UnitSpec {
  // a tram or metro: the city unit, in its operator's colours where liveries.json names them
  const rule = trainRule(service, line), model = modelOf(service, rule), spec = model ?? shapeOf(rule, service, deck);
  // a model drawn as itself keeps its own colours unless its operator has a livery
  if (!model || rule.liveryFrom === 'operator') spec.livery = liveryTokens(spec, rule.livery);
  if (rule.diesel) spec.diesel = true;
  const aboard = aboardFor({ unit: service.unit ?? '', kind: rule.kind, cars: spec.cars, car: spec.car, deck: spec.deck, ...(service.headsign ? { headsign: service.headsign } : {}), ...(service.origin ? { origin: service.origin } : {}) });
  // (a sleeper's rooms are its own: no café or first class by rule)
  if (aboard.length && !spec.rooms) spec.aboard = aboard;
  return spec;
}

/** The cars of one unit of each modelled family, its usual lengths (from memory): a longer train is coupled units of
 *  these (`formation`), a cab at each end of each and no way through between them. */
const UNIT_CARS: Record<string, number[]> = {
  '390': [9, 11], '374': [16], '220': [4, 5], '221': [5], '800': [5, 9], '801': [5, 9], '802': [5, 9], '803': [5],
  '730': [3, 5], '350': [4], '385': [3, 4], '331': [3, 4], '377': [3, 4, 5], '195': [2, 3], '197': [2, 3],
  '156': [2], '158': [2, 3], '150': [2, 3], '323': [3], regiolis: [3, 4, 6],
};
/** The models the game draws as themselves, as coupled units of their family's lengths. */
function modelOf(service: ServiceIn, rule: TrainRule): UnitSpec | null {
  const spec = modelBody(service, rule);
  if (spec) { const u = formation(spec.cars, UNIT_CARS[spec.id]); if (u.length > 1) spec.units = u; }
  const wall = spec?.model ? (MODELS as Record<string, { cabWall?: number }>)[spec.model]?.cabWall : undefined;
  if (spec && wall !== undefined) spec.cabWall = wall;
  return spec;
}
/** The models' bodies, by class number, when the rule's kind is theirs. */
function modelBody(service: ServiceIn, rule: TrainRule): UnitSpec | null {
  if (rule.shape === 'double-deck' || rule.shape === 'duplex' || rule.shape === 'kiss') return null;
  const cls = rule.country === 'gb' ? Number((/class (\d{3})/i.exec(service.unit ?? '') ?? [])[1] ?? 0) : 0, cars = Math.max(1, service.cars || 0);
  if (/mark 5 sleeper/i.test(service.unit ?? '')) return mk5Sleeper(cars);
  if (/r[ée]giolis/i.test(service.unit ?? '') && (rule.kind === 'regional' || rule.kind === 'stopping')) {
    // four cars or six, a pair of either: the pantograph on a middle car of each, from memory
    const n = cars || 4;
    return { ...enlarge(thirds('regiolis', service.unit ?? 'Régiolis', n, 18.6, [-1.05, -0.58, 0.58, 1.05], 0, 'civity', 'A stand-in for an Alstom Régiolis (Coradia Polyvalent): 2+2, doors a third of the way along, from memory.', 'alternate')), model: 'regiolis', pans: n >= 8 ? [1, n / 2 + 1] : n >= 6 ? [2] : n >= 3 ? [1] : [] };
  }
  if (cls === 390 && rule.kind === 'intercity')
  {
    const n = cars || 9;
    return { ...enlarge(ends('390', 'Class 390', n, 23.9, 1.36, 1.26, [-1.0, -0.54, 0.54, 1.0], 'pointed', AVANTI, (a, b) => evenWindows(a, b, 1.62, 0.95), 'A stand-in for an Alstom Class 390 Pendolino: 2+2, plug doors at the car ends, its small windows, from memory.')), model: 'class-390', ...(n >= 6 ? { pans: [2, n - 3] } : {}) };
  }
  if (cls === 374 && rule.kind === 'high-speed') {
    // two eight-car halves, each with its pantographs on the transformer cars, the second and seventh
    const n = cars || 16;
    return withPower({ ...enlarge(ends('374', 'Class 374 e320', n, 24.2, 1.46, 1.38, [-1.06, -0.58, 0.58, 1.06], 'bullet', HST, (a, b) => evenWindows(a, b, 2.0, 1.45), 'A stand-in for a Siemens Class 374 e320 (Velaro): 2+2 in airline rows, a plug door at each end of the car, its long windows, from memory.')),
      model: 'eurostar-e320', ...(n === 16 ? { pans: [1, 6, 9, 14] } : n >= 6 ? { pans: [1, n - 2] } : {}) }, 20);
  }
  if ((cls === 220 || cls === 221) && (rule.kind === 'intercity' || rule.kind === 'regional' || rule.kind === 'stopping'))
    return { ...enlarge(ends(String(cls), `Class ${cls}`, cars || 4, 23.85, 1.37, 1.28, [-1.02, -0.56, 0.56, 1.02], 'voyager', XC, (a, b) => evenWindows(a, b, 1.95, 1.35), 'A stand-in for a Bombardier Voyager: 2+2, plug doors at the car ends, from memory.')), diesel: true, model: 'class-220' };
  if (cls >= 800 && cls <= 803 && (rule.kind === 'intercity' || rule.kind === 'regional' || rule.kind === 'stopping')) {
    // Hitachi's IET family (the 800s and 802s bi-mode, the 801s and 803s electric): one body, each operator's colours; the
    // pantograph on each driving car, behind its cab; the generic intercity train's traction, so the run is as before
    const n = cars || 5;
    return withPower({ ...enlarge(ends(String(cls), service.unit ?? `Class ${cls}`, n, 26.0, 1.35, 1.27, [-1.0, -0.54, 0.54, 1.0], 'pointed', HST, (a, b) => evenWindows(a, b, 1.95, 1.4), 'A stand-in for a Hitachi Class 800, 801, 802 or 803 (the IET and its kin): 2+2 in airline rows, a plug door at each end of the car, from memory.')), model: 'class-802' }, 14);
  }
  if (cls === 730) {
    // three cars or five (ten, a pair): the pantograph on a middle car, from memory
    const n = cars || 3;
    return { ...enlarge(thirds('730', 'Class 730 Aventra', n, 24.0, [-1.0, -0.55, 0.55, 1.0], 0, 'civity', 'A stand-in for a Bombardier Class 730 Aventra: 2+2, sliding doors a third of the way along, from memory.', 'alternate')), model: 'class-730', pans: n >= 10 ? [2, 7] : n >= 5 ? [2] : n >= 3 ? [1] : [] };
  }
  if (cls === 350) {
    // four cars, often eight: the pantograph on each unit's third car
    const n = cars || 4;
    return { ...enlarge(thirds('350', 'Class 350 Desiro', n, 20.3, [-1.0, -0.55, 0.55, 1.0], 0, 'round', 'A stand-in for a Siemens Class 350 Desiro: 2+2, sliding doors a third of the way along, a gangway door in the cab front, from memory.', 'alternate')), model: 'class-350', pans: n >= 8 ? [2, 6] : n >= 4 ? [2] : [] };
  }
  if (cls === 385) {
    // three cars or four, often a pair (seven, or six or eight): the pantograph on each unit's second car
    const n = cars || 3;
    return { ...enlarge(thirds('385', 'Class 385', n, 23.0, [-1.0, -0.55, 0.55, 1.0], 0, 'civity', 'A stand-in for a Hitachi Class 385 (AT200): 2+2, sliding doors a third of the way along, from memory.', 'alternate')), model: 'class-385', pans: n >= 6 ? [1, formation(n, UNIT_CARS['385'])[0]! + 1] : n >= 3 ? [1] : [] };
  }
  if (cls === 331 && (rule.kind === 'stopping' || rule.kind === 'regional'))
    // three cars or four, the pantograph on the second either way
    return { ...enlarge(thirds('331', 'Class 331', cars || 3, 23.6, [-1.07, -0.6, 0.6, 1.07], 0, 'civity', 'A stand-in for a CAF Class 331 Civity: 2+2, doors a third of the way along, from memory.', 'alternate')), model: 'class-331', pans: [1] };
  if (cls === 377 && (rule.kind === 'stopping' || rule.kind === 'regional'))
    return { ...enlarge(thirds('377', 'Class 377', cars || 4, 20.2, [-1.0, -0.55, 0.55, 1.0], 0, 'round', 'A stand-in for a Bombardier Class 377 Electrostar: 2+2, sliding doors a third of the way along, a gangway door in the cab front, from memory.', 'alternate')), model: 'class-377' };
  // (Transport for Wales's Class 197 is the same Civity body: the 195's model, in its operator's colours)
  if ((cls === 195 || cls === 197) && (rule.kind === 'stopping' || rule.kind === 'regional'))
    return { ...enlarge(thirds(String(cls), `Class ${cls}`, cars || 2, 23.6, [-1.07, -0.6, 0.6, 1.07], 0, 'civity', `A stand-in for a CAF Class ${cls} Civity: 2+2, doors a third of the way along, from memory.`, 'alternate')), diesel: true, model: 'class-195' };
  if (cls === 156 && (rule.kind === 'stopping' || rule.kind === 'regional'))
    return { ...enlarge(ends('156', 'Class 156', cars || 2, 23.0, 1.36, 1.28, [-1.0, -0.54, 0.54, 1.0], 'round', NORTHERN, (a, b) => evenWindows(a, b, 1.9, 1.3), 'A stand-in for a Metro-Cammell Class 156 Super Sprinter: 2+2, a sliding door near each end of the car, a gangway door in the cab front, from memory.')), diesel: true, model: 'class-156' };
  if (cls === 158 && (rule.kind === 'stopping' || rule.kind === 'regional'))
    return { ...enlarge(ends('158', 'Class 158', cars || 2, 22.6, 1.35, 1.27, [-1.0, -0.54, 0.54, 1.0], 'round', NORTHERN, (a, b) => evenWindows(a, b, 1.9, 1.3), 'A stand-in for a BREL Class 158 Express Sprinter: 2+2, a single plug door at each end of the car, a gangway door in the cab front, from memory.')), diesel: true, model: 'class-158' };
  if (cls === 150 && (rule.kind === 'stopping' || rule.kind === 'regional'))
    return { ...enlarge(thirds('150', 'Class 150', cars || 2, 20.0, [-1.0, -0.55, 0.55, 1.0], 0, 'round', 'A stand-in for a BREL Class 150/2 Sprinter: 2+2, doors a quarter of the way in from each end, a gangway door in the cab front, from memory.', 'alternate')), diesel: true, model: 'class-150' };
  if (cls === 323 && rule.kind === 'stopping')
    return { ...enlarge(thirds('323', 'Class 323', cars || 3, 23.4, [-1.075, -0.625, 0.175, 0.625, 1.075], -0.225, 'round', 'A stand-in for a Hunslet Class 323: 2+3 in bays, doors a third of the way along, from memory.', 'alternate')), model: 'class-323' };
  return null;
}

/** A Caledonian Sleeper's Mark 5 sleeping car (CAF, from memory, not drawings): a corridor down one side and ten rooms
 *  off it, each with its window; the passenger sits on the lower berth, which runs along the room under the window, and
 *  rides facing forwards. Loco-hauled, so no cab. A stand-in body until the berth's model (tools/models/mark-5-sleeper.py,
 *  shown with ?model=1): the procedural train draws the rooms and a berth at each (src/render/traffic/train.ts). */
const MK5 = { car: 22.2, rooms: 10, room: 1.9, corridor: -0.5, berth: 0.85 };
function mk5Sleeper(cars: number): UnitSpec {
  const s = ends('mk5s', 'Mark 5 sleeper', cars || 8, MK5.car, 1.38, 1.3, [MK5.berth], 'round', DB, () => [],
    'A stand-in for a CAF Mark 5 sleeping car: a side corridor and ten rooms, the passenger on the lower berth along the glass, from memory.');
  const u0 = -MK5.rooms * MK5.room / 2;
  s.rows = Array.from({ length: MK5.rooms }, (_, i): Row => ({ u: u0 + MK5.room * (i + 0.5) - 0.45, facing: 1, table: false }));
  s.windows = Array.from({ length: MK5.rooms }, (_, i) => ({ c: u0 + MK5.room * (i + 0.5), w: 0.95 }));
  // (the walk runs down the corridor's middle, between the bodyside and the rooms' wall, not along the wall)
  s.aisleV = (MK5.corridor - s.inW) / 2; s.cab = 0; s.rooms = { length: MK5.room, corridor: MK5.corridor };
  return { ...enlarge(s), model: 'mark-5-sleeper' };
}

/** A room's door in its corridor wall (UnitSpec.rooms), for the room whose lower berth starts at a row's place u: from
 *  and to along the car, m, at the room's far end (src/render/traffic/train.ts and tools/models/mark-5-sleeper.py draw
 *  it there). */
export function roomDoor(spec: UnitSpec, u: number): [number, number] {
  const end = u + spec.rooms!.length - 0.5;
  return [end - 0.78, end - 0.08];
}

/** The generic body for a rule's shape (each a stand-in from memory of such trains, no one model). */
function shapeOf(rule: TrainRule, service: ServiceIn, deck: 'upper' | 'lower'): UnitSpec {
  const name = service.unit ?? '', n = Math.max(1, service.cars || 0), k: 0 | 1 = deck === 'lower' ? 0 : 1;
  const nose = (fb: Nose): Nose => rule.nose ?? fb;
  switch (rule.shape) {
    case 'duplex': return enlarge(doubleDeck('duplex', name || 'TGV Duplex', n || 8, 20.0, k, nose('pointed'), INOUI, 1, 'A stand-in for an Alstom TGV Duplex trailer: two decks, 2+2 in airline rows round table bays, a plug door at each end over the bogies, from memory.'));
    case 'kiss': return enlarge(doubleDeck('kiss', name || 'Double-deck unit', n || 4, 25.5, k, nose('civity'), SBB, 2, 'A stand-in for a Stadler KISS: two decks, 2+2, sliding doors at each end over the bogies, from memory.'));
    case 'double-deck': return enlarge(doubleDeck('dd', name || 'Double-deck', n || 4, 26.0, k, nose('round'), DD, 2, 'A stand-in for a double-deck regional unit (Regio 2N, Dosto, Twindexx, VIRM): two decks, 2+2, sliding doors at each end, from memory.'));
    case 'high-speed': {
      const hst = ends('hst', name || 'High-speed train', n || 8, 25.0, 1.45, 1.36, [-1.05, -0.58, 0.58, 1.05], nose('bullet'), HST, (a, b) => evenWindows(a, b, 1.95, 1.2),
        'The generic high-speed train: a stand-in for any high-speed unit with no model of its own yet (Eurostar\'s e320, a TGV, an ICE), from memory of such trains, no one model: 2+2 in facing bays round tables, each bay by its own pane.');
      // facing bays with tables the length of the saloon, a window to each, so every seat has the view
      hst.rows = []; hst.windows = []; bays(-hst.car / 2 + 2.6, hst.car / 2 - 2.6, 'all', hst.rows, hst.windows, 1.3);
      return withPower(enlarge(hst), 20);
    }
    case 'intercity': {
      const ic = ends('intercity', name || 'Intercity train', n || (rule.country === 'de' ? 12 : 7), rule.car ?? 24.8, 1.44, 1.34, [-1.0, -0.54, 0.54, 1.0], nose(rule.diesel ? 'voyager' : 'pointed'), DB, (a, b) => evenWindows(a, b, 1.75, 1.15),
        'The generic intercity train: a stand-in for any long-distance unit with no model of its own (an ICE, an Azuma, a Railjet, a Giruno): long cars, 2+2 in airline rows round table bays, plug doors at the car ends, from memory of such trains.');
      return withPower(enlarge(ic), (rule.kind === 'high-speed' ? 18 : 14));
    }
    case 'railcar': return enlarge(thirds('railcar', name || 'Regional diesel unit', n || 2, rule.car && rule.car > 19 ? rule.car : 20.9, [-1.0, -0.55, 0.55, 1.0], 0, nose('round'), 'The generic regional diesel railcar: a stand-in for any (a Class 195 or 158, a Desiro Classic, a Coradia LINT, an X 73500): 2+2, doors a third of the way along, exhaust on the roof, from memory.', 'alternate'));
    case 'suburban': return enlarge(thirds('suburban', name || 'Suburban unit', n || 4, rule.car ?? 20.0, [-1.075, -0.625, 0.175, 0.625, 1.075], -0.225, nose('round'), 'The generic suburban unit: 2+3 in bays, doors a third of the way along, from memory of such trains (a Class 450, 357 or 700).', 'alternate'));
    case 'metre': {
      const m = enlarge(thirds('metre', name || 'Metre-gauge unit', n || 4, 19.0, [-0.95, -0.52, 0.52, 0.95], 0, nose('civity'), 'A stand-in for a metre-gauge Alpine unit (the Rhaetian Railway\'s Stadler Capricorn or Allegra): 2+2, doors a third of the way along, from memory.', 'alternate'));
      // the Capricorn built in Blender (tools/models/rhb-capricorn.py), its pantograph on the second car from the front
      return /capricorn/i.test(name) && m.cars >= 3 ? { ...m, model: 'rhb-capricorn', pans: [m.cars - 2] } : m;
    }
    // a city line's (docs/DESIGN.md, Trams and metros): the generic tram or metro
    case 'bus': return withBest(busUnit(service), rule, service);
    case 'ferry': return withBest(ferryUnit(service), rule, service);
    case 'tram': return withBest(cityUnit({ ...service, unit: 'Tram' }), rule, service);
    case 'metro': return withBest(cityUnit({ ...service, unit: 'Metro' }), rule, service);
    case 'suspended': return withBest(suspendedUnit(service), rule, service);
    case 'tram-train': return enlarge(thirds('tram-train', name || 'Tram-train', n || 3, 14.0, [-0.95, -0.52, 0.52, 0.95], 0, nose('civity'), 'The generic tram-train: short cars, 2+2, doors a third of the way along, from memory of such trains (a Citylink, a Regio-Citadis).', 'alternate'));
    case 'regional': default: return enlarge(thirds('regional', name || 'Regional unit', n || 4, rule.car ?? 20.0, [-1.0, -0.55, 0.55, 1.0], 0, nose('civity'), 'The generic regional electric unit: a stand-in for any (a Stadler FLIRT, a Régiolis, a Desiro, a Sprinter): 2+2, doors a third of the way along, from memory.', 'alternate'));
  }
}


/** A train of `cars` made of units of the family's sizes (its `units`, from the rear): the fewest that add up, the
 *  longest first (a 195 of six cars is two of three, a 385 of seven one of four and one of three); one unit where the
 *  sizes don't make it, or where the family lists none. */
export function formation(cars: number, sizes: readonly number[] = []): number[] {
  if (!sizes.length || sizes.includes(cars)) return [cars];
  const best: (number[] | null)[] = [[]];
  for (let n = 1; n <= cars; n++) {
    let b: number[] | null = null;
    for (const z of [...sizes].sort((x, y) => y - x)) { const r = n >= z ? best[n - z] : null; if (r && (!b || r.length + 1 < b.length)) b = [z, ...r]; }
    best.push(b);
  }
  return best[cars] ?? [cars];
}
/** The units of a spec: its `units`, or one unit of every car. */
export const unitsOf = (spec: UnitSpec): number[] => spec.units ?? [spec.cars];
/** Which unit car k belongs to (0 the rearmost). */
export function unitOfCar(spec: UnitSpec, k: number): number {
  let at = 0, i = 0;
  for (const n of unitsOf(spec)) { if (k < at + n) return i; at += n; i++; }
  return i - 1;
}
/** How far in from a driving car's end its cab's back wall stands, m: the model's own where it's drawn as itself, else
 *  where the cab ends. */
export function cabIn(spec: UnitSpec): number { return spec.cabWall ?? spec.cab; }

/** Car k's cab: -1 at its rear end (the first car of a unit), 1 at its front (the last; a one-car train's too), 0 none. */
export function cabOf(spec: UnitSpec, k: number): -1 | 0 | 1 {
  if (spec.cars === 1) return 1;
  let at = 0;
  for (const n of unitsOf(spec)) {
    if (k === at && n > 1) return -1;
    if (k === at + n - 1) return 1;
    at += n;
  }
  return 0;
}

/** The middle of car k (0 the rear, cars - 1 the front) from the train's middle. */
export const carMiddle = (spec: UnitSpec, k: number): number => (k - (spec.cars - 1) / 2) * spec.car;
export const trainLength = (spec: UnitSpec): number => spec.cars * spec.car;
/** The car whose middle is nearest u along the train (from its middle): the car someone standing at u is in. */
export function carUnder(spec: UnitSpec, u: number): number {
  let best = 0;
  for (let k = 1; k < spec.cars; k++) if (Math.abs(carMiddle(spec, k) - u) < Math.abs(carMiddle(spec, best) - u)) best = k;
  return best;
}

/** The colour token a model's material paints in a livery: a token of the livery the model was built in (its operator's
 *  `<operator>-body`, `-lower`, `-band`, `-door` or `-seat`) taken as that part of this livery, so one file draws every
 *  operator's trains of the class in their own colours (the IETs of five operators, East Midlands' 158s); any other
 *  token (glass, the roof, the cabin's) as it is. */
export function liveryToken(name: string, livery: UnitSpec['livery']): string {
  const m = /-(body|lower|band|door|seat)$/.exec(name);
  return m ? livery[m[1] as 'body' | 'lower' | 'band' | 'door' | 'seat'] : name;
}

/** The seats of car k, in a fixed order: rows as the spec lists them, then across. A driving car loses those in its cab. */
export function seatsOf(spec: UnitSpec, k: number): Seat[] {
  const cab = cabOf(spec, k), out: Seat[] = [], front = cab === 1, rear = cab === -1, lim = spec.car / 2 - spec.cab;
  const left = spec.seatV.filter(v => v < spec.aisleV), right = spec.seatV.filter(v => v > spec.aisleV);
  // first class 2+1 (UnitSpec.aboard): the right side's pair one seat between where they'd stand
  const one = right.length > 1 ? [right.reduce((a, b) => a + b, 0) / right.length] : right, firstV = [...left, ...one];
  const roomy = (u: number) => (spec.aboard ?? []).some(p => p.car === k && (p.kind === 'cafe' || p.kind === 'galley') && u > p.from - 0.45 && u < p.to + 0.45);
  for (const r of spec.rows) {
    if ((front && r.u > lim) || (rear && r.u < -lim)) continue;
    if (roomy(r.u)) continue;
    const first = !!placeAt(spec.aboard, k, r.u, 'first'), quiet = !!placeAt(spec.aboard, k, r.u, 'quiet');
    for (const v of first ? firstV : spec.seatV) {
      const side = v < spec.aisleV ? left : first ? one : right;
      const byWindow = v === (v < spec.aisleV ? side[0] : side[side.length - 1]), aisle = v === (v < spec.aisleV ? side[side.length - 1] : side[0]);
      out.push({ car: k, u: r.u, v, facing: r.facing, table: r.table, byWindow, aisle, deck: spec.deck, ...(first ? { first: true as const } : {}), ...(quiet ? { quiet: true as const } : {}) });
    }
  }
  return out;
}

/** The best seat in a few words, for the seat choice (null where the unit has none). */
export const bestWords = (spec: UnitSpec): string | null => !spec.best ? null
  : spec.decks === 2 && spec.id === 'bus' ? 'The front, upstairs' : spec.id === 'ferry' ? 'The front of the saloon' : spec.id === 'tram' ? 'The front, behind the driver' : 'The very front, looking ahead';
/** The car the passenger rides: the middle one, or the leading one for the best seat at the front (UnitSpec.best); not a
 *  first class car or one with too few seats (UnitSpec.aboard). */
export function rideCar(spec: UnitSpec, best = false): number {
  if (best && spec.best === 'front') return spec.cars - 1;
  // (the middle car, or where that's first class or has no seats, a café's, the nearest standard class car with seats)
  const mid = Math.floor(spec.cars / 2);
  if (!spec.aboard?.length) return mid;
  const ok = (k: number) => seatsOf(spec, k).filter(s => !s.first).length >= 8;
  for (let d = 0; d < spec.cars; d++) for (const k of [mid - d, mid + d]) if (k >= 0 && k < spec.cars && ok(k)) return k;
  return mid;
}

/** What the player asks of their seat. */
export interface SeatPref { side: 'auto' | 'left' | 'right'; /** the aisle seat rather than the one by the glass */ aisle: boolean; facing: 'forward' | 'backward'; table: boolean;
  /** on a double-deck train, upstairs or down (a single-deck train ignores it) */ deck: 'upper' | 'lower';
  /** the seat people race for where the unit has one (UnitSpec.best): the front row of the leading car */ best?: boolean }
export const DEFAULT_SEAT: SeatPref = { side: 'auto', aisle: false, facing: 'forward', table: true, deck: 'upper', best: true };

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
    // the best seat by rule: the front row (a bus's upstairs, the view down the street; a tram's behind the driver)
    if (spec.best === 'front' && want.best !== false) score += s.u * 20;
    score -= gap * 6 + Math.abs(s.u) * 0.3;
    if (score > bs) { bs = score; best = i; }
  });
  return best;
}
