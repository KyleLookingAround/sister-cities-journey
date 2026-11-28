// Riding with others: the shared clock and what each player tells the others. Pure, so a test can check it.
// The shared clock: a shared departure leaves every SLOT_MIN minutes of real UTC time. Everyone in one shares its seed
// (from the route and the slot, so the same morning, delays and all) and its clock: at the slot's start the journey's
// clock reads the route's start less GATHER, and runs on at true pace (no faster rates, no skips). Players who pick the
// same train in the same slot are on the same train, in the same car (the sim always seats the passenger in the
// middle car). A player joins the slot under way if one of its trains can still be caught, else the next one.
// Presence: each player sends a small array a few times a second: who (the username), which train, the seat they
// hold or are heading for, a wave, and where they are, as a seat (car and seat), a spot in the train (along and across
// the train, from its middle), or a spot on foot (the route's local metres, for platforms and walks). Positions in a
// train go as train, car and seat, not coordinates, so the receiver puts them in its own copy of the same train.
import { secs } from './journey.ts';
import type { Plan } from './day.ts';
import type { RouteDef } from './types.ts';

export const SLOT_MIN = 10;              // minutes of real time between shared departures
export const GATHER = 180;               // clock seconds before the route's start at which a slot begins
const CATCH = 15;                        // s before the train comes in: the last moment a train can still be caught

export interface Slot {
  /** Slots since 1970 (UTC), its start (ms), the seed everyone in it shares, and its name, "YYYY-MM-DD:HH:MM" (UTC). */
  index: number; startsMs: number; seed: number; name: string;
}

/** FNV-1a: a stable 32-bit hash of a string. */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

/** The slot with this index, for a route. */
export function slot(routeId: string, index: number): Slot {
  const startsMs = index * SLOT_MIN * 60000, d = new Date(startsMs).toISOString();
  return { index, startsMs, seed: hash(`${routeId}:${index}`) || 1, name: `${d.slice(0, 10)}:${d.slice(11, 16)}` };
}
/** The slot under way at a real time (ms since 1970). */
export function slotAt(routeId: string, nowMs: number): Slot { return slot(routeId, Math.floor(nowMs / (SLOT_MIN * 60000))); }

/** The journey's clock (s after midnight) in a slot at a real time. */
export function sharedClock(route: RouteDef, s: Slot, nowMs: number): number {
  return secs(route.start) - GATHER + (nowMs - s.startsMs) / 1000;
}

/** Whether a train can still be caught at a clock time: the passenger needs to be there before it comes in. */
export function catchable(p: Plan, clock: number): boolean {
  return !!p.journey && clock < p.journey.start + p.journey.stops[0]!.arr - CATCH;
}

/** The slot to join at a real time: the one under way if a train in it can still be caught, else the next; and its
 *  plans (planned by the caller, who knows the seat asked for). */
export function joinSlot(route: RouteDef, nowMs: number, plan: (seed: number) => Plan[]): { slot: Slot; plans: Plan[] } {
  const now = slotAt(route.id, nowMs), plans = plan(now.seed), clock = sharedClock(route, now, nowMs);
  if (plans.some(p => catchable(p, clock))) return { slot: now, plans };
  const next = slot(route.id, now.index + 1);
  return { slot: next, plans: plan(next.seed) };
}

/** The live channel of a shared departure: "tt:<route>:<YYYY-MM-DD:HH:MM>". */
export const channelName = (routeId: string, s: Slot): string => `tt:${routeId}:${s.name}`;

// ---- presence ----

export const NAME = /^[A-Za-z0-9_-]{3,20}$/;
export const PRESENCE_V = 1;

/** Where a player is. */
export type Spot =
  | { kind: 'away' }
  | { kind: 'seat'; car: number; seat: number }
  | { kind: 'aboard'; u: number; v: number; yaw: number }      // in the train, from its middle (m), facing (rad)
  | { kind: 'foot'; x: number; z: number; yaw: number };       // on foot, the route's local metres, facing (rad)

export interface Presence { name: string; run: string; seat: number; wave: number; spot: Spot }

const K = { away: 0, seat: 1, aboard: 2, foot: 3 } as const;
const dm = (m: number) => Math.round(m * 10);                  // metres to tenths
const deg = (r: number) => Math.round((((r * 180) / Math.PI) % 360 + 360) % 360);

/** A presence as a small array for the wire: [v, name, run, seat, wave, kind, ...spot]. */
export function encodePresence(p: Presence): (string | number)[] {
  const head = [PRESENCE_V, p.name, p.run, p.seat, p.wave & 0xffff, K[p.spot.kind]];
  const s = p.spot;
  if (s.kind === 'seat') return [...head, s.car, s.seat];
  if (s.kind === 'aboard') return [...head, dm(s.u), dm(s.v), deg(s.yaw)];
  if (s.kind === 'foot') return [...head, dm(s.x), dm(s.z), deg(s.yaw)];
  return head;
}

const int = (x: unknown, lo: number, hi: number): x is number => typeof x === 'number' && Number.isInteger(x) && x >= lo && x <= hi;

/** The array back to a presence, or null when anything about it is wrong (a different version, a bad name, out of
 *  range): what comes over the wire is never trusted. */
export function decodePresence(a: unknown): Presence | null {
  if (!Array.isArray(a) || a[0] !== PRESENCE_V) return null;
  const [, name, run, seat, wave, kind] = a;
  if (typeof name !== 'string' || !NAME.test(name) || typeof run !== 'string' || run.length > 64 || !int(seat, -1, 999) || !int(wave, 0, 0xffff)) return null;
  let spot: Spot;
  if (kind === K.away && a.length === 6) spot = { kind: 'away' };
  else if (kind === K.seat && a.length === 8 && int(a[6], 0, 30) && int(a[7], 0, 999)) spot = { kind: 'seat', car: a[6], seat: a[7] };
  else if (kind === K.aboard && a.length === 9 && int(a[6], -5000, 5000) && int(a[7], -50, 50) && int(a[8], 0, 359)) spot = { kind: 'aboard', u: a[6] / 10, v: a[7] / 10, yaw: (a[8] * Math.PI) / 180 };
  else if (kind === K.foot && a.length === 9 && int(a[6], -1e6, 1e6) && int(a[7], -1e6, 1e6) && int(a[8], 0, 359)) spot = { kind: 'foot', x: a[6] / 10, z: a[7] / 10, yaw: (a[8] * Math.PI) / 180 };
  else return null;
  return { name, run, seat, wave, spot };
}

/** Between two spots, k of the way (0 to 1): positions eased linearly, facing the short way round; a change of kind
 *  (sitting down, stepping off) jumps at the end. */
export function lerpSpot(a: Spot, b: Spot, k: number): Spot {
  if (a.kind !== b.kind || a.kind === 'away' || a.kind === 'seat' || b.kind === 'away' || b.kind === 'seat') return k < 1 ? a : b;
  const turn = Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw)), yaw = a.yaw + turn * k;
  if (a.kind === 'aboard' && b.kind === 'aboard') return { kind: 'aboard', u: a.u + (b.u - a.u) * k, v: a.v + (b.v - a.v) * k, yaw };
  if (a.kind === 'foot' && b.kind === 'foot') return { kind: 'foot', x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k, yaw };
  return b;
}

/** The seats other players on this train hold or are heading for, for the sim to leave free (JourneyOptions.avoid). */
export function seatsTaken(others: Iterable<Presence>, run: string): number[] {
  const out = new Set<number>();
  for (const p of others) if (p.run === run && p.seat >= 0) out.add(p.seat);
  return [...out].sort((a, b) => a - b);
}
