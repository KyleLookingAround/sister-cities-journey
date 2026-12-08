// Riding with others: the shared clock and what each player tells the others. Pure, so a test can check it.
// The shared clock: a shared departure leaves every SLOT_MIN minutes of real UTC time. Every departure on one UTC day
// shares the day's seed (from the route and the date, so the same morning, delays and all), and each runs on its own
// clock: at its start the journey's clock reads the route's start less GATHER, then runs at true pace (no faster
// rates). So the departures are copies a few minutes apart, and being N minutes further on is exactly where the
// departure that left N minutes earlier is now: Skip hops to that departure's train at the matching point (hopSlots),
// never past the last stop. Players who pick the same train in the same departure are on the same train, in the same
// car (the sim always seats the passenger in the middle car). A player joins the departure under way if one of its
// trains can still be caught, else the next one.
// Presence: each player sends a small array a few times a second: who (the username), which train, the seat they
// hold or are heading for, a wave, and where they are, as a seat (car and seat), a spot in the train (along and across
// the train, from its middle), or a spot on foot (the route's local metres, for platforms and walks). Positions in a
// train go as train, car and seat, not coordinates, so the receiver puts them in its own copy of the same train.
// A travelling party: a player who joins another's journey ("join a player") follows them, onto their departure and
// train, and names them as their lead, so the lead can see who's travelling with them.
import { secs } from './journey.ts';
import type { Plan } from './day.ts';
import type { RouteDef } from './types.ts';
import { PACKED_MAX, unpackAvatar } from './avatar.ts';

export const SLOT_MIN = 2;               // minutes of real time between shared departures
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
  return { index, startsMs, seed: hash(`${routeId}:${d.slice(0, 10)}`) || 1, name: `${d.slice(0, 10)}:${d.slice(11, 16)}` };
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

/** The Daily journey's departures (src/sim/daily.ts): every DAILY_EVERY slots (ten minutes), so the players who
 *  choose it gather on fewer departures and meet; each is an ordinary slot, with its seed and channel. */
export const DAILY_EVERY = 5;
/** The Daily journey's lobby for a UTC date: everyone on it (signed in, With others) is present there, so the start
 *  screen can count them without joining every departure. */
export const dailyChannel = (date: string): string => `tt:daily:${date}`;

/** The slot to join at a real time: the one under way if a train in it can still be caught, else the next; and its
 *  plans (planned by the caller, who knows the seat asked for). With `every` (the Daily journey's DAILY_EVERY), only
 *  every so many slots are departures. */
export function joinSlot(route: RouteDef, nowMs: number, plan: (seed: number) => Plan[], every = 1): { slot: Slot; plans: Plan[] } {
  const at = slotAt(route.id, nowMs).index, now = slot(route.id, at - (((at % every) + every) % every)), plans = plan(now.seed), clock = sharedClock(route, now, nowMs);
  if (plans.some(p => catchable(p, clock))) return { slot: now, plans };
  const next = slot(route.id, now.index + every);
  return { slot: next, plans: plan(next.seed) };
}

/** Skip in the shared world: how many departures back to hop so the journey's time moves from t to at least
 *  target, in whole departures, never beyond `last` (a few seconds before the stop the passenger gets off at); 0 when
 *  no hop fits. The hop lands at t + n * SLOT_MIN minutes. */
export function hopSlots(t: number, target: number, last: number): number {
  const p = SLOT_MIN * 60;
  if (target <= t) return 0;
  let n = Math.ceil((target - t) / p);
  while (n > 0 && t + n * p > last) n--;
  return n;
}

/** The departure a skip hops to from slot s: hopSlots back (in whole departures of `every` slots), but not into
 *  another UTC day (whose morning differs). */
export function hopBack(routeId: string, s: Slot, t: number, target: number, last: number, every = 1): Slot {
  let n = hopSlots(t, target, last);
  // the Daily journey's departures are every `every` slots: hop a whole number of them, never past the last stop
  if (every > 1 && n > 0) { n = Math.ceil(n / every) * every; while (n > 0 && t + n * SLOT_MIN * 60 > last) n -= every; }
  while (n > 0 && slot(routeId, s.index - n).seed !== s.seed) n -= every;
  return n > 0 ? slot(routeId, s.index - n) : s;
}

/** The public departure whose shared clock is nearest a clock time now, on the same day as slot s (a party back from
 *  its private clock rejoins it): within half a departure of where the party had got to. */
export function matchSlot(route: RouteDef, s: Slot, clock: number, nowMs: number): Slot {
  const p = SLOT_MIN * 60000, k = (nowMs - (clock - secs(route.start) + GATHER) * 1000) / p;
  const m = slot(route.id, Math.round(k));
  return m.seed === s.seed ? m : s;
}

/** A party on its own clock: the lead says the journey's time t, at what rate it runs, and when (ms) they said it;
 *  the members run on from that. */
export interface PartyClock { t: number; rate: number; atMs: number }
export function partyTime(c: PartyClock, nowMs: number, max: number): number {
  return Math.max(0, Math.min(max, c.t + (c.rate * Math.max(0, nowMs - c.atMs)) / 1000));
}

/** A copy of a departure's train is full when the real players holding seats in its ride car leave fewer than ROOM
 *  seats free; the next player to come (not following a lead) rides in the next copy. Parties ride in their lead's. */
export const ROOM = 2;
export const copyFull = (held: number, seats: number): boolean => held >= Math.max(1, seats - ROOM);

/** When to send this player's presence: on a change, at most four times a second on the move and once a second when
 *  seated (or standing still aboard), and every few seconds anyway so the others know they're still here. */
export const KEEPALIVE = 3;
export function presenceDue(changed: boolean, still: boolean, since: number): boolean {
  return since >= KEEPALIVE || (changed && since >= (still ? 1 : 0.25));
}

/** The live channel of a shared departure: "tt:<route>:<YYYY-MM-DD:HH:MM>", and ":c<n>" after it for the nth extra
 *  copy of its train (a full train opens another). Everyone on the departure hears it, a few times a second at most. */
export const channelName = (routeId: string, s: Slot, copy = 0): string => `tt:${routeId}:${s.name}${copy ? `:c${copy}` : ''}`;
/** The live channel of one car of one train on a departure: those aboard send their every move there. */
export const carChannel = (routeId: string, s: Slot, copy: number, run: string, car: number): string => `${channelName(routeId, s, copy)}:${run}:${car}`;
/** A travelling party on its own clock: its own channel, named by a token the lead makes; strangers don't hear it. */
export const partyChannel = (token: string): string => `tt:party:${token}`;
export const TOKEN = /^[a-z0-9]{8,24}$/;
/** The token of a party made to ride with friends by a link: the longest a token can be, since it alone is the key
 *  to the party's channel for a friend with no account (docs/decisions/ADR-2026-12-07-guests-by-invite.md). */
export const INVITE = /^[a-z0-9]{24}$/;

// ---- presence ----

export const NAME = /^[A-Za-z0-9_-]{3,20}$/;
// words no name may hold (lower case, digits read as the letters they stand in for): the sign-up function's own list,
// kept here too so a name typed on a friend's device is checked where it's typed and again wherever it would be shown
const BLOCK = ['fuck', 'shit', 'cunt', 'nigg', 'fag', 'slut', 'whore', 'rape', 'nazi', 'hitler', 'wank', 'twat', 'bitch', 'dick', 'cock', 'pussy', 'retard', 'spastic', 'paki', 'kike', 'chink', 'tranny', 'admin', 'moderator', 'official', 'support'];
/** Whether a name may be shown: the right shape, and none of the blocked words in it. */
export function nameOk(name: string): boolean {
  if (!NAME.test(name)) return false;
  const plain = name.toLowerCase().replace(/[_-]/g, '').replace(/0/g, 'o').replace(/1/g, 'i').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's').replace(/7/g, 't');
  return !BLOCK.some(w => plain.includes(w));
}
/** Version 3 adds the player's packed look (src/sim/avatar.ts) as the last field; version 2 (no look) is still read. */
export const PRESENCE_V = 3;

/** Where a player is. */
export type Spot =
  | { kind: 'away' }
  | { kind: 'seat'; car: number; seat: number }
  | { kind: 'aboard'; u: number; v: number; yaw: number }      // in the train, from its middle (m), facing (rad)
  | { kind: 'foot'; x: number; z: number; yaw: number };       // on foot, the route's local metres, facing (rad)

/** Who: their name; their train; the seat they hold or head for (-1 none); a wave counter (a change is a gesture) and
 *  which gesture (PHRASES: 0 a wave, else a set phrase); the
 *  player whose journey they've joined ('' when travelling on their own); and where they are. */
export interface Presence { name: string; run: string; seat: number; wave: number; say: number; lead: string; spot: Spot;
  /** Their chosen look, packed (packAvatar), or -1 when they didn't say (an older version). */
  look: number }

/** What a player can say: a wave (0) or one of a few set phrases. No chat. */
export const PHRASES = ['waves', 'Morning', 'Thank you', 'Is this seat free?', 'Sorry', 'This is us'] as const;

const K = { away: 0, seat: 1, aboard: 2, foot: 3 } as const;
const dm = (m: number) => Math.round(m * 10);                  // metres to tenths
const deg = (r: number) => Math.round((((r * 180) / Math.PI) % 360 + 360) % 360);

/** A presence as a small array for the wire: [v, name, run, seat, wave, say, lead, kind, ...spot, look]. */
export function encodePresence(p: Presence): (string | number)[] {
  const head = [PRESENCE_V, p.name, p.run, p.seat, p.wave & 0xffff, p.say, p.lead, K[p.spot.kind]];
  const s = p.spot, look = p.look >= 0 && p.look <= PACKED_MAX ? p.look : 0;
  if (s.kind === 'seat') return [...head, s.car, s.seat, look];
  if (s.kind === 'aboard') return [...head, dm(s.u), dm(s.v), deg(s.yaw), look];
  if (s.kind === 'foot') return [...head, dm(s.x), dm(s.z), deg(s.yaw), look];
  return [...head, look];
}

const int = (x: unknown, lo: number, hi: number): x is number => typeof x === 'number' && Number.isInteger(x) && x >= lo && x <= hi;

/** The array back to a presence, or null when anything about it is wrong (a different version, a bad name, out of
 *  range): what comes over the wire is never trusted. */
export function decodePresence(raw: unknown): Presence | null {
  if (!Array.isArray(raw) || (raw[0] !== PRESENCE_V && raw[0] !== 2)) return null;
  let a: unknown[] = raw;
  // version 3 ends with the look; version 2 hasn't one: read it as the older shape
  let look = -1;
  if (a[0] === PRESENCE_V) {
    const l = a[a.length - 1];
    if (a.length < 9 || !int(l, 0, PACKED_MAX) || !unpackAvatar(l, { coat: 0, hat: 0, scarf: false, accent: 0, glasses: false, bag: 0 })) return null;
    look = l; a = raw.slice(0, -1);
  }
  const [, name, run, seat, wave, say, lead, kind] = a;
  if (typeof name !== 'string' || !nameOk(name) || typeof run !== 'string' || run.length > 64 || !int(seat, -1, 999) || !int(wave, 0, 0xffff) || !int(say, 0, PHRASES.length - 1)) return null;
  if (typeof lead !== 'string' || (lead !== '' && !NAME.test(lead))) return null;
  let spot: Spot;
  if (kind === K.away && a.length === 8) spot = { kind: 'away' };
  else if (kind === K.seat && a.length === 10 && int(a[8], 0, 30) && int(a[9], 0, 999)) spot = { kind: 'seat', car: a[8], seat: a[9] };
  else if (kind === K.aboard && a.length === 11 && int(a[8], -5000, 5000) && int(a[9], -50, 50) && int(a[10], 0, 359)) spot = { kind: 'aboard', u: a[8] / 10, v: a[9] / 10, yaw: (a[10] * Math.PI) / 180 };
  else if (kind === K.foot && a.length === 11 && int(a[8], -1e6, 1e6) && int(a[9], -1e6, 1e6) && int(a[10], 0, 359)) spot = { kind: 'foot', x: a[8] / 10, z: a[9] / 10, yaw: (a[10] * Math.PI) / 180 };
  else return null;
  return { name, run, seat, wave, say, lead, spot, look };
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

/** Who has joined this player's journey (their names, sorted). */
export function party(others: Iterable<Presence>, me: string): string[] {
  const m = me.toLowerCase(), out: string[] = [];
  for (const p of others) if (p.lead.toLowerCase() === m) out.push(p.name);
  return out.sort();
}
