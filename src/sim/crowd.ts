// Everyone else on the journey: the other passengers, each with a trip (where they get on and off, from the demand
// for the hour and the day in src/data/crowd.json), their luggage, a look, and a timeline of what they do. On a
// platform they turn up over the minutes before the train and wait where people wait (under the canopy, by the way
// in, spread along it, or where the doors will stop); when it stands they go to the doors, let the people off first,
// board one by one, walk the aisle and choose a seat (by the window, away from strangers until it fills, facing the
// way it goes), put a bag on the rack and sit, or stand in the vestibule. Before their stop they get up, take their
// bag down, wait by the doors and step off when they open. Seeded (rand), because who sits where matters: the
// passenger's seat is chosen from the seats left free and never taken; nobody sits on anyone; boarders wait for the
// last one off at their door.
// The state at a moment is a flat list (CrowdEntry) the renderer draws and a later shared world can send: role 'npc'
// for these, 'player' for real players added with addExternal (their seats leave the NPCs' choice; replan() redoes
// everyone's timeline round them). The passenger themselves is the Journey's pax, not an entry.
// Frames: on a platform, u along the track from the stop and v across (positive to the right of the way the train
// runs), as Journey's platform frames; in the train, u from the train's middle and v across, at floor level. yaw is
// the way they face from the way the train runs, positive turning left.
import { rand } from './random.ts';
import type { AvatarLook } from './avatar.ts';
import { toXZ } from './geo.ts';
import { EDGE, carMiddle, seatsOf, type Seat, type UnitSpec } from './units.ts';
import type { Track } from './route.ts';
import { platformNamed } from './platform.ts';
import type { PlaceDef, RouteDef } from './types.ts';
import type { Walk } from './walk.ts';
import crowdJson from '../data/crowd.json';

export type Luggage = 'none' | 'bag' | 'rucksack' | 'suitcase' | 'bike' | 'pushchair';
export type Role = 'npc' | 'player';
/** m along the platform anyone waiting keeps from where the passenger waits (no one stands right in front of the camera). */
const ME_CLEAR = 1.6;

export const PHASES = ['arriving', 'waiting', 'to-door', 'queueing', 'boarding', 'aisle', 'stowing', 'sitting', 'seated', 'standing', 'rising', 'to-exit', 'alighting', 'leaving'] as const;
export type CrowdPhase = typeof PHASES[number];

/** How someone looks, drawn once: the renderer turns it into a figure. Colours are indices into the token lists. */
export interface Look {
  /** 0 to 1, for the renderer's own small choices (what they do with their hands, when they glance up). */
  k: number;
  age: 'child' | 'adult' | 'older';
  /** Their height (m) and build (1 average). */
  height: number; build: number;
  coat: number; legs: number; hair: number; skin: number;
  /** 0 none, 1 a beanie, 2 a flat cap; a scarf's colour or -1. */
  hat: 0 | 1 | 2; scarf: number;
  /** In their team's colours, going to the match. */
  colours: boolean;
  umbrella: boolean;
  /** A real player's chosen look (src/sim/avatar.ts): their own coat, hat, scarf, glasses and bag, in place of the season's odds. */
  own?: AvatarLook;
}

/** The share of people with each: hat, scarf and umbrella drawn into the look here; the rest the renderer's cosmetic
 *  choices from the look (src/render/people/crowd.ts). */
export interface Dress { hat: number; scarf: number; umbrella: number; cap: number; glasses: number; headphones: number; coffee: number; phone: number }

export interface CrowdDemand {
  profiles: Record<string, number[]>; stations: Record<string, number>; boarders: number; aboard: number; towards: number;
  long: { operators: string[]; boarders: number; aboard: number };
  pairs: Record<string, number>; children: Record<string, number>; older: number; standers: number;
  luggage: Record<string, Record<Luggage, number>>;
  /** What people wear and carry by season (the month of the route's date picks the season): see Dress. */
  dress: { months: Record<string, string>; seasons: Record<string, Dress> };
  loiterers: number;
  matches: { date: string; kickoff: string; ground?: string; fans?: number }[];
}
export const DEMAND = crowdJson as unknown as CrowdDemand;

/** One key of a timeline: where (0 platform, 1 train), the frame, position, facing, how far sat down (0 standing to 1
 *  seated), reaching up (0 to 1), walking towards the next key, the phase, the bag in hand, the distance walked so far. */
export interface CrowdKey { t: number; w: 0 | 1; f: number; u: number; v: number; yaw: number; sit: number; reach: number; walk: boolean; ph: number; carry: boolean; d: number;
  /** On foot in the world (f -1): the height above platform level there (down in a subway, up on a footbridge). */
  dy?: number }

/** Someone's journey: on at stop `from` (-1 already aboard), off at `to` (-1 never boards: waiting for another
 *  train); car and seat (-1 standing, in vestibule slot `slot`); the doors used; when they're in sight, sit and leave
 *  their seat or spot; and their timeline. */
export interface Trip {
  id: number; role: Role; from: number; to: number; car: number; seat: number; slot: number;
  doorOn: number; doorOff: number; group: number; luggage: Luggage; look: Look;
  show: number; hide: number;
  /** When they step aboard and off (t), NaN where they don't. */
  enter: number; exit: number;
  /** Their seat or standing spot is theirs from..to (t). */
  holdFrom: number; holdTo: number;
  keys: CrowdKey[];
}

/** Someone at a moment: the shared list. */
export interface CrowdEntry {
  id: number; role: Role; phase: CrowdPhase;
  where: 'platform' | 'train'; frame: number; car: number; seat: number;
  u: number; v: number; yaw: number; sit: number; reach: number; walking: boolean; carry: boolean;
  /** On foot (frame -1): the height of their feet in the scene, where it isn't the platform's (a street, a concourse). */
  y?: number;
  /** On foot (frame -1): their feet's height above platform level there (the station's subway, its footbridge). */
  dy?: number;
  /** Distance walked so far (m): the renderer's stride. */
  stride: number;
  /** Under a roof: in the train, or on a platform under its canopy. */
  covered: boolean;
  look: Look; luggage: Luggage;
}

/** A real player sharing the train: their seat leaves the NPCs' choice. */
export interface ExternalPassenger { id: number; from: number; to: number; car: number; seat: number; look?: Partial<Look> }

/** What the crowd reads of the journey (Journey satisfies it). */
export interface CrowdHost {
  route: RouteDef; seed: number; start: number; crowd: number; unit: UnitSpec; length: number;
  /** The car whose front row is left to the passenger (src/sim/journey.ts), else -1. */
  frontKept?: number;
  leg: { service: { operator: string } };
  stops: { id: string; at: number; side: 'left' | 'right'; arr: number; dep: number; doorsOpen: number; doorsWarn: number; place: PlaceDef; platform: string | null; on: number; off: number;
    /** A call made only to pick up or only to set down (src/sim/calls.ts): nobody gets off, or on, there. */
    call?: { only?: 'pick-up' | 'set-down' } }[];
  frames: { track: Track; at: number; side: 'left' | 'right'; place: string; platform: string | null }[];
}

/** The passenger's own place, kept clear: their car and seat, the seat facing it, their door's u, and whether the
 *  platform was altered (the crowd then comes over from the other one after `alterGo`). */
export interface PlayerPlace { car: number; seat: number; opposite: number; door: number; alterGo: number | null }

const WALK = 1.25, STEP = 0.8, SIT = 1.1, REACH = 1.3, ENTER_GAP = 1.15, EXIT_GAP = 1.0, BULKY = 0.8;
const sgn = (s: 'left' | 'right') => (s === 'right' ? 1 : -1);
const wrap = (a: number) => a - Math.round(a / (Math.PI * 2)) * Math.PI * 2;
const yawTo = (du: number, dv: number) => Math.atan2(-dv, du);
const BULK: Record<Luggage, boolean> = { none: false, bag: false, rucksack: false, suitcase: true, bike: true, pushchair: true };

type G = { rngState: number };
function weighted<T extends string>(g: G, w: Record<T, number>): T {
  const ks = Object.keys(w) as T[], total = ks.reduce((a, k) => a + w[k], 0); let r = rand(g) * total;
  for (const k of ks) { r -= w[k]; if (r <= 0) return k; }
  return ks[ks.length - 1]!;
}

/** A timeline being written: each call adds keys from where the last one left them. */
class Path {
  keys: CrowdKey[] = []; t: number; w: 0 | 1; f: number; u: number; v: number; yaw: number; sit = 0; reach = 0; ph = 0; carry = true; d = 0;
  constructor(t: number, w: 0 | 1, f: number, u: number, v: number, yaw: number, readonly pace: number) { this.t = t; this.w = w; this.f = f; this.u = u; this.v = v; this.yaw = yaw; }
  private key(walk = false): void { this.keys.push({ t: this.t, w: this.w, f: this.f, u: this.u, v: this.v, yaw: this.yaw, sit: this.sit, reach: this.reach, walk, ph: this.ph, carry: this.carry, d: this.d }); }
  phase(p: CrowdPhase): this { this.ph = PHASES.indexOf(p); return this; }
  mark(): this { this.key(); return this; }
  /** Stand (or sit) as they are until t. */
  until(t: number): this { if (t > this.t) { this.key(); this.t = t; } this.key(); return this; }
  turn(yaw: number, dur = 0.4): this { this.key(); this.t += dur * Math.min(1, Math.abs(wrap(yaw - this.yaw)) / 1.5 + 0.3); this.yaw = this.yaw + wrap(yaw - this.yaw); this.key(); return this; }
  /** Walk to (u, v), turning to face the way first; `side` steps sideways instead (into a seat). */
  walk(u: number, v: number, pace = this.pace, side = false): this {
    const du = u - this.u, dv = v - this.v, len = Math.hypot(du, dv);
    if (len < 0.02) return this;
    if (!side) this.turn(yawTo(du, dv), 0.35);
    this.key(true);
    this.t += len / pace; this.u = u; this.v = v; this.d += len;
    this.key(); return this;
  }
  /** Change frame on the spot (stepping aboard or off: the stop's platform frame and the train's share u). */
  hop(w: 0 | 1, f: number, u: number, v: number): this { this.key(); this.t += 0.001; this.w = w; this.f = f; this.u = u; this.v = v; this.key(); return this; }
  sitDown(yaw: number): this { this.key(); this.t += SIT; this.sit = 1; this.yaw = this.yaw + wrap(yaw - this.yaw); this.key(); return this; }
  standUp(yaw: number): this { this.key(); this.t += SIT * 0.9; this.sit = 0; this.yaw = this.yaw + wrap(yaw - this.yaw); this.key(); return this; }
  /** Up to the rack and back: putting a bag up (carry off) or taking it down (carry on). */
  rack(carry: boolean): this { this.key(); this.t += REACH * 0.5; this.reach = 1; this.key(); this.carry = carry; this.key(); this.t += REACH * 0.5; this.reach = 0; this.key(); return this; }
}

/** A platform as people use it: where it runs (u from the stop), where it's covered, and the way in. */
interface PlatformUse { u0: number; u1: number; cover: [number, number][]; way: number; side: number; width: number }

export class Crowd {
  readonly trips: Trip[] = [];
  readonly host: CrowdHost;
  readonly demand: CrowdDemand;
  /** The seats of each car, as seatsOf gives them. */
  readonly seats: Seat[][] = [];
  /** Per car, which seats are taken as the train comes in to the first call (by people staying aboard). */
  private onArrival: Uint8Array[] = [];
  private externals: ExternalPassenger[] = [];
  private player: PlayerPlace | null = null;
  private seed: number;
  private uses: PlatformUse[] = [];
  /** People about the station on the passenger's walk in (frame -1, in the world): going the same way, or coming out. */
  readonly passers: Trip[] = [];
  /** Per stop, per door (car * doors + k): when the last one off has stepped down (t), or -Infinity. */
  private clear: number[][] = [];

  constructor(host: CrowdHost, opts: { demand?: CrowdDemand; seed?: number } = {}) {
    this.host = host; this.demand = opts.demand ?? DEMAND;
    this.seed = ((opts.seed ?? host.seed) ^ 0x5ca1ab1e) >>> 0 || 1;
    for (let k = 0; k < host.unit.cars; k++) this.seats.push(seatsOf(host.unit, k));
    this.uses = host.frames.map((f, i) => this.platformUse(f, host.stops[i]?.side ?? f.side));
    this.plan();
  }

  /** Is seat i of car k taken by someone staying aboard as the train comes in to the first call (for the passenger's choice)? */
  takenOnArrival(car: number, i: number): boolean { return !!this.onArrival[car]?.[i]; }

  /** People about the station along the passenger's walk in (src/sim/walkin.ts), until they're on the platform (t):
   *  some going the same way a little ahead, some coming the other way, at their own pace and a step to one side;
   *  how many from the hour's demand and the train's crowding. Seeded on their own, so the train's crowd is as it was. */
  setWalkIn(walk: Walk, until: number): void {
    this.passers.length = 0;
    const g: G = { rngState: (this.seed ^ 0x3c6ef372) >>> 0 || 1 }, pts = walk.points, ss = walk.ss, L = walk.length;
    if (L < 10 || pts.length < 2) return;
    const blank = { where: 'world' as const, frame: 0, u: 0, v: 0, h: 0, yaw: 0, walking: false, seated: false, fade: 0 };
    const sAt = (t: number) => { const p = walk.at(t, blank); let best = 0, bd = Infinity; for (let i = 0; i + 1 < pts.length; i++) { const a = pts[i]!, b = pts[i + 1]!, ex = b.x - a.x, ez = b.z - a.z, L2 = ex * ex + ez * ez || 1, f = Math.max(0, Math.min(1, ((p.u - a.x) * ex + (p.v - a.z) * ez) / L2)), d = Math.hypot(a.x + ex * f - p.u, a.z + ez * f - p.v); if (d < bd) { bd = d; best = ss[i]! + f * (ss[i + 1]! - ss[i]!); } } return best; };
    /** The point at chainage s, a step `off` to the right of the way the path runs, and the heading. */
    const point = (s: number, off: number) => {
      let i = 0; while (i < pts.length - 2 && ss[i + 1]! < s) i++;
      const a = pts[i]!, b = pts[i + 1]!, len = Math.max(1e-6, ss[i + 1]! - ss[i]!), f = Math.max(0, Math.min(1, (s - ss[i]!) / len));
      const dx = (b.x - a.x) / len, dz = (b.z - a.z) / len;
      return { x: a.x + (b.x - a.x) * f - dz * off, z: a.z + (b.z - a.z) * f + dx * off, dy: a.dy + (b.dy - a.dy) * f, dx, dz };
    };
    const n = Math.max(3, Math.min(12, Math.round((3 + 8 * this.profile(0)) * (0.7 + this.host.crowd))));
    const luggageOdds = this.demand.luggage[this.dayKind()] ?? this.demand.luggage.weekday!;
    let id = 900_000;
    for (let k = 0; k < n; k++) {
      const back = rand(g) < 0.45, pace = 1.05 + rand(g) * 0.4, off = (rand(g) < 0.5 ? -1 : 1) * (0.7 + rand(g) * 0.9), dist = 25 + rand(g) * 70;
      const tMeet = rand(g) * until, sMeet = sAt(tMeet);
      // coming the other way: met at tMeet; going the same way: a little ahead then
      const s0 = back ? Math.min(L, sMeet + 8 + rand(g) * 30) : Math.min(L, sMeet + 3 + rand(g) * 18);
      const s1 = back ? Math.max(0, s0 - dist) : Math.min(L, s0 + dist);
      if (Math.abs(s1 - s0) < 3) continue;
      const t0 = back ? tMeet - (s0 - sMeet) / pace : tMeet;
      const tr: Trip = { id: id++, role: 'npc', from: -1, to: -1, car: -1, seat: -1, slot: -1, doorOn: -1, doorOff: -1, group: 0, luggage: weighted(g, luggageOdds),
        look: this.drawLook(g, false, false), show: t0, hide: Infinity, enter: NaN, exit: NaN, holdFrom: -Infinity, holdTo: Infinity, keys: [] };
      // keys at the start, each corner passed, and the end
      const marks = [s0]; for (const c of ss) if ((c - s0) * (s1 - c) > 0) marks.push(c); marks.push(s1);
      if (back) marks.sort((a, b) => b - a); else marks.sort((a, b) => a - b);
      let t = t0, d = 0, prev = marks[0]!;
      const ph = PHASES.indexOf(back ? 'leaving' : 'arriving');
      const dir = back ? -1 : 1, side = back ? -off : off;
      const key = (m: number, ahead: boolean, walk: boolean) => {
        // the heading of the stretch ahead of m (leaving it) or behind it (arriving)
        const p = point(Math.max(0, Math.min(L, m + (ahead ? dir : -dir) * 1e-3)), side);
        tr.keys.push({ t, w: 0, f: -1, u: p.x, v: p.z, yaw: Math.atan2(-p.dz * dir, p.dx * dir), sit: 0, reach: 0, walk, ph, carry: true, d, dy: p.dy });
      };
      marks.forEach((m, i) => {
        t += Math.abs(m - prev) / pace; d += Math.abs(m - prev); prev = m;
        if (i > 0) key(m, false, i < marks.length - 1);
        if (i < marks.length - 1) { if (i > 0) t += 0.3; key(m, true, true); }
      });
      tr.hide = t + 0.5;
      this.passers.push(tr);
    }
  }

  /** Keep the passenger's seat (and the one facing it, while there are others) clear, and plan round them. */
  setPlayer(p: PlayerPlace): void { this.player = p; this.plan(); }

  /** A real player joins (or leaves): their seat leaves the NPCs' choice, and everyone's timeline is planned again. */
  addExternal(p: ExternalPassenger | ExternalPassenger[]): void {
    const add = Array.isArray(p) ? p : [p];
    this.externals = this.externals.filter(e => !add.some(a => a.id === e.id)); this.externals.push(...add); this.plan();
  }
  removeExternal(id: number): void { this.externals = this.externals.filter(e => e.id !== id); this.plan(); }

  /** When the last one off at a stop's door has stepped down (t), so boarding there can start; -Infinity if nobody. */
  doorClear(stop: number, door: number): number { return this.clear[stop]?.[door] ?? -Infinity; }

  /** The door index (car * doors + k) nearest u (from the train's middle) in a car. */
  doorIn(car: number, u: number): number {
    const un = this.host.unit, m = carMiddle(un, car); let best = 0, bd = Infinity;
    un.doors.forEach((d, k) => { const x = Math.abs(m + d - u); if (x < bd) { bd = x; best = k; } });
    return car * un.doors.length + best;
  }
  private doorU(d: number): number { const un = this.host.unit, n = un.doors.length; return carMiddle(un, Math.floor(d / n)) + un.doors[d % n]!; }

  // ---- the platforms ----

  private platformUse(f: CrowdHost['frames'][number], callSide: 'left' | 'right'): PlatformUse {
    const half = Math.min(this.host.length / 2 + 6, 110), place = this.host.route.places[f.place];
    // (the platform its number names, of an island's two numbers the one by where the train stops: src/sim/platform.ts)
    const stop = f.track.at(Math.max(0, Math.min(f.track.length, f.at))), o = this.host.route.origin;
    const fromStop = (p: { outline?: [number, number][]; edge?: [number, number][] }) => Math.min(...(p.edge ?? p.outline ?? []).map(([la, lo]) => { const q = toXZ(la, lo, o); return Math.hypot(q.x - stop.x, q.z - stop.z); }));
    const pf = platformNamed(place?.platforms ?? [], f.platform, fromStop) ?? place?.platforms?.[0];
    const along = (pts: [number, number][]): [number, number] | null => {
      let lo = Infinity, hi = -Infinity;
      for (const [lat, lon] of pts) {
        const p = toXZ(lat, lon, this.host.route.origin), n = f.track.nearest(p.x, p.z);
        if (Math.abs(n.offset) > 30) continue;
        lo = Math.min(lo, n.s - f.at); hi = Math.max(hi, n.s - f.at);
      }
      return lo < hi ? [lo, hi] : null;
    };
    // where it runs, from the map, within the stretch the train stands along; how far back from the track it goes on the
    // call's side (the sim's platform side, never assumed here)
    const run = pf?.outline ? along(pf.outline) : null, side = callSide === 'right' ? 1 : -1;
    let far = 0;
    for (const [lat, lon] of pf?.outline ?? []) {
      const p = toXZ(lat, lon, this.host.route.origin), n = f.track.nearest(p.x, p.z);
      if (Math.abs(n.offset) < 30 && n.offset * side > far) far = n.offset * side;
    }
    const width = far > EDGE + 1.6 ? far : EDGE + 3.6;
    const u0 = Math.max(-half, run ? run[0] + 3 : -half), u1 = Math.min(half, run ? run[1] - 3 : half);
    const cover: [number, number][] = [];
    for (const s of place?.structures ?? []) {
      if (s.kind !== 'canopy' && s.kind !== 'shed') continue;
      const r = along(s.outline); if (r && r[1] > u0 && r[0] < u1) cover.push([Math.max(u0, r[0]), Math.min(u1, r[1])]);
    }
    // a shelter the map tags but doesn't draw: a stand-in of about 8 m in the middle
    if (!cover.length && (pf?.shelter || pf?.covered)) { const m = (u0 + u1) / 2; cover.push([m - 4, m + 4]); }
    // the way in: under the biggest roof (where the stairs usually come up), else the middle; a stand-in, not mapped
    const big = cover.slice().sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]))[0];
    const way = big ? (big[0] + big[1]) / 2 : (u0 + u1) / 2;
    return { u0: Math.min(u0, u1 - 1), u1, cover, way, side, width };
  }
  private covered(frame: number, u: number): boolean { for (const [a, b] of this.uses[frame]?.cover ?? []) if (u >= a && u <= b) return true; return false; }

  // ---- demand ----

  /** What people wear and carry on the route's date, by its season. */
  get dress(): Dress {
    const d = this.demand.dress, month = String(new Date(this.host.route.date + 'T12:00:00Z').getUTCMonth() + 1);
    return d.seasons[d.months[month] ?? 'winter'] ?? Object.values(d.seasons)[0]!;
  }
  private dayKind(): string { const d = new Date(this.host.route.date + 'T12:00:00Z').getUTCDay(); return d === 6 ? 'saturday' : d === 0 ? 'sunday' : 'weekday'; }
  private profile(t: number): number {
    const p = this.demand.profiles[this.dayKind()] ?? this.demand.profiles.weekday ?? [], h = ((this.host.start + t) / 3600) % 24;
    const a = p[Math.floor(h) % 24] ?? 0.5, b = p[(Math.floor(h) + 1) % 24] ?? a;
    return a + (b - a) * (h - Math.floor(h));
  }
  private weight(id: string): number { const s = this.demand.stations; return s[id] ?? s.default ?? 0.25; }
  private long(): boolean { return this.demand.long.operators.includes(this.host.leg.service.operator); }
  private match(t: number): { fans: number } | null {
    for (const m of [...(this.demand.matches ?? []), ...(this.host.route.matches ?? [])]) {
      if (m.date !== this.host.route.date) continue;
      const [h = 0, mi = 0] = m.kickoff.split(':').map(Number), before = h * 3600 + mi * 60 - (this.host.start + t);
      if (before > 0 && before < 5 * 3600) return { fans: m.fans ?? 40 };
    }
    return null;
  }

  private drawLook(g: G, child: boolean, colours: boolean): Look {
    const kind = this.dayKind(), dress = this.dress, older = !child && rand(g) < this.demand.older;
    const age: Look['age'] = child ? 'child' : older ? 'older' : 'adult';
    const height = child ? 1.05 + rand(g) * 0.4 : (rand(g) < 0.5 ? 1.58 : 1.68) + rand(g) * 0.2 - (older ? 0.04 : 0);
    void kind;
    return {
      k: rand(g), age, height, build: 0.86 + rand(g) * 0.34,
      coat: Math.floor(rand(g) * 10), legs: Math.floor(rand(g) * 4), hair: older && rand(g) < 0.6 ? 5 : Math.floor(rand(g) * 5), skin: Math.floor(rand(g) * 4),
      hat: rand(g) < dress.hat ? (older && rand(g) < 0.4 ? 2 : 1) : 0, scarf: colours ? 9 : rand(g) < dress.scarf ? Math.floor(rand(g) * 4) : -1,
      colours, umbrella: rand(g) < dress.umbrella,
    };
  }

  // ---- the plan ----

  /** Work everyone's timeline out again from the seed, round the passenger and any real players. */
  plan(): void {
    const H = this.host, un = H.unit, g: G = { rngState: this.seed }, stops = H.stops, last = stops.length - 1;
    const nDoors = un.doors.length, kind = this.dayKind(), long = this.long();
    this.trips.length = 0; this.clear = stops.map(() => new Array<number>(un.cars * nDoors).fill(-Infinity));
    let id = 1;
    const luggageOdds = (long ? this.demand.luggage.long : this.demand.luggage[kind]) ?? this.demand.luggage.weekday!;
    const pairs = this.demand.pairs[kind] ?? 0.15, kids = this.demand.children[kind] ?? 0.05;
    // the seats: who holds each (trip index) until when; the standing spots likewise
    const slotsPerDoor = 8;
    const seatBy: Int32Array[] = this.seats.map(s => new Int32Array(s.length).fill(-1));
    const slotBy: Int32Array[] = Array.from({ length: un.cars }, () => new Int32Array(nDoors * slotsPerDoor + 24).fill(-1));
    // seats a real player or the passenger holds (never chosen by an NPC)
    const held = (car: number, i: number, t: number): boolean => {
      const p = this.player;
      if (p && car === p.car && (i === p.seat || (i === p.opposite && t >= 0))) return true;
      for (const e of this.externals) if (e.car === car && e.seat === i) return true;
      return false;
    };
    // (nobody gets off at a call made only to pick up, or on at one made only to set down: a sleeper's, src/sim/calls.ts)
    const offAt = (s: number) => s === last || stops[s]!.call?.only !== 'pick-up', onAt = (s: number) => stops[s]!.call?.only !== 'set-down';
    const destination = (from: number): number => {
      const w: Record<string, number> = {};
      for (let s = Math.max(0, from + 1); s <= last; s++) if (offAt(s)) w[String(s)] = s === last ? this.demand.towards : this.weight(stops[s]!.id) * (from < 0 ? 1.2 : 0.8) + 0.05;
      return Number(weighted(g, w));
    };
    const newTrip = (from: number, to: number, child: boolean, colours: boolean, group: number, luggage?: Luggage): Trip => ({
      id: id++, role: 'npc', from, to, car: -1, seat: -1, slot: -1, doorOn: -1, doorOff: -1, group,
      luggage: luggage ?? (child ? 'none' : weighted(g, luggageOdds)), look: this.drawLook(g, child, colours),
      show: -Infinity, hide: Infinity, enter: NaN, exit: NaN, holdFrom: -Infinity, holdTo: Infinity, keys: [],
    });

    // aboard as it comes in: seated about the train (some to get off at the first call), the rest standing
    const seatsAll = this.seats.reduce((a, s) => a + s.length, 0);
    const aboard = Math.round(seatsAll * Math.min(0.92, this.demand.aboard * (long ? this.demand.long.aboard : 1) * this.profile(stops[0]!.arr) * (0.55 + H.crowd * 1.2) * (0.85 + rand(g) * 0.3)));
    const boardList: Trip[][] = stops.map(() => []);
    const ridingAt0: Trip[] = [];
    for (let n = 0; n < aboard; n++) {
      const r = rand(g), to = r < 0.14 && offAt(0) ? 0 : destination(-1);
      const tr = newTrip(-1, to, false, false, 0);
      // a seat: window seats and empty bays fill first, as they would have
      let car = Math.floor(rand(g) * un.cars), best = -1, bs = -Infinity;
      for (let tries = 0; tries < un.cars && best < 0; tries++, car = (car + 1) % un.cars) {
        const ss = this.seats[car]!;
        ss.forEach((s, i) => {
          const jitter = rand(g) * 3;   // drawn for every seat, so a held seat changes nobody else's choice
          if (seatBy[car]![i]! >= 0 || (to > 0 && held(car, i, -1))) return;
          const sc = this.seatScore(car, i, seatBy[car]!, ss, 0) + jitter;
          if (sc > bs) { bs = sc; best = i; }
        });
        if (best >= 0) { tr.car = car; tr.seat = best; seatBy[car]![best] = this.trips.length; }
      }
      if (tr.seat < 0) continue;
      this.trips.push(tr); ridingAt0.push(tr);
    }
    this.onArrival = this.seats.map((s, k) => { const a = new Uint8Array(s.length); for (const t of ridingAt0) if (t.car === k && t.to > 0) a[t.seat] = 1; return a; });

    // boarders at each stop but the last, by the hour and the place; pairs travel and sit together
    for (let si = 0; si < last; si++) {
      if (!onAt(si)) continue;
      const st = stops[si]!, fan = this.match(st.arr);
      const base = this.demand.boarders * this.weight(st.id) * this.profile(st.arr) * (un.cars / 3) * (long ? this.demand.long.boarders : 1) * (0.7 + H.crowd * 0.9);
      let want = Math.round(base * (0.8 + rand(g) * 0.4)) + (fan && si === 0 ? Math.round(fan.fans * this.weight(st.id) * (0.7 + rand(g) * 0.6)) : 0);
      let fansLeft = fan ? Math.round(fan.fans * this.weight(st.id)) : 0;
      while (want > 0) {
        const pair = want > 1 && rand(g) < pairs, child = pair && rand(g) < kids / Math.max(pairs, 0.01) * 0.6;
        const colours = fansLeft > 0; if (colours) fansLeft -= pair ? 2 : 1;
        const to = colours ? last : destination(si), group = pair ? id : 0;
        const a = newTrip(si, to, false, colours, group);
        boardList[si]!.push(a); this.trips.push(a); want--;
        if (pair) { const b = newTrip(si, to, child, colours, group, child ? 'none' : undefined); boardList[si]!.push(b); this.trips.push(b); want--; }
      }
    }
    // real players, planned like the rest on the seats they hold
    for (const e of this.externals) {
      const tr = newTrip(e.from, e.to, false, false, 0, 'none');
      tr.role = 'player'; tr.car = e.car; tr.seat = e.seat; tr.look = { ...tr.look, ...(e.look ?? {}) };
      if (e.from < 0) { ridingAt0.push(tr); seatBy[e.car]![e.seat] = this.trips.length; } else boardList[e.from]?.push(tr);
      this.trips.push(tr);
    }

    // people waiting for another train at the first station: a few, all along
    const idle = Math.round(this.demand.loiterers * this.profile(stops[0]!.arr) * (0.6 + rand(g) * 0.8));
    for (let n = 0; n < idle; n++) {
      const tr = newTrip(0, -1, false, false, 0), use = this.uses[0]!, sd = sgn(stops[0]!.side);
      let u = use.u0 + rand(g) * (use.u1 - use.u0); const v = sd * (EDGE + 2 + rand(g) * 2.2);
      // (clear of the passenger, as those waiting for this train are)
      const me = this.player ? this.player.door + 3.2 : NaN; if (Math.abs(u - me) < ME_CLEAR) u = me + (u < me ? -ME_CLEAR : ME_CLEAR);
      const p = new Path(-1, 0, 0, u, v, yawTo(rand(g) - 0.5, -sd), WALK).phase('waiting');
      p.mark(); p.until(1e6); tr.keys = p.keys; tr.show = -Infinity; tr.hide = Infinity;
      this.trips.push(tr);
    }

    // the stops in order: first those getting off, then those getting on
    const riding = new Set<Trip>(ridingAt0);
    const index = new Map<Trip, number>(this.trips.map((t, i) => [t, i]));
    const paths = new Map<Trip, Path>();
    // everyone already aboard sits (or stands) from the start
    for (const tr of ridingAt0) {
      const s = this.seats[tr.car]![tr.seat]!, u = carMiddle(un, tr.car) + s.u;
      const p = new Path(-1e5, 1, 0, u, s.v, s.facing > 0 ? 0 : Math.PI, this.pace(tr)).phase('seated');
      p.sit = 1; p.carry = BULK[tr.luggage] || tr.luggage === 'none'; p.mark();
      paths.set(tr, p); tr.holdFrom = -Infinity;
    }
    for (let si = 0; si <= last; si++) {
      const st = stops[si]!, sd = sgn(st.side), use = this.uses[si]!;
      // ---- off ----
      const offHere = [...riding].filter(t => t.to === si);
      const atDoor = new Map<number, Trip[]>();
      for (const tr of offHere) {
        const p = paths.get(tr)!;
        const u = tr.seat >= 0 ? carMiddle(un, tr.car) + this.seats[tr.car]![tr.seat]!.u : p.u;
        tr.doorOff = this.doorIn(tr.car, u);
        const l = atDoor.get(tr.doorOff); if (l) l.push(tr); else atDoor.set(tr.doorOff, [tr]);
      }
      for (const [door, list] of atDoor) {
        const du = this.doorU(door);
        // up in good time, the nearer the door the later; ordered by when they reach it
        const ready: { tr: Trip; at: number }[] = [];
        for (const tr of list) {
          const p = paths.get(tr)!, lead = 18 + Math.abs(p.u - du) * 1.2 + rand(g) * 22;
          const rise = Math.max(p.t + 0.5, st.arr - lead);
          p.until(rise);
          if (tr.seat >= 0) {
            const s = this.seats[tr.car]![tr.seat]!;
            p.phase('rising').standUp(yawTo(0, un.aisleV - s.v));
            if (!p.carry) p.rack(true);
            tr.holdTo = p.t;
            p.phase('to-exit').walk(p.u, un.aisleV + (s.v - un.aisleV) * 0.1, p.pace * 0.6, true);
          } else { tr.holdTo = Math.max(p.t, st.arr - 8); p.until(tr.holdTo); }
          ready.push({ tr, at: p.t + Math.abs(p.u - du) / p.pace });
        }
        ready.sort((a, b) => a.at - b.at);
        let exitAt = st.doorsOpen + 0.5;
        ready.forEach(({ tr }, r) => {
          const p = paths.get(tr)!, inV = sd * (un.inW - 0.45);
          // waiting by the doors: the first at the door, the rest back along the aisle
          const qu = r === 0 ? du : du + (r % 2 ? 1 : -1) * (0.55 + 0.45 * Math.floor((r - 1) / 2)), qv = r === 0 ? inV : r < 3 ? sd * (un.inW - 0.85) : un.aisleV;
          p.phase('to-exit');
          if (Math.abs(p.v - un.aisleV) > 0.1 && Math.abs(p.u - qu) > 0.4) p.walk(p.u, un.aisleV);
          p.walk(qu, qv);
          p.turn(yawTo(0, sd)).phase('queueing');
          const go = Math.max(exitAt, p.t + 0.2);
          p.until(go - (r === 0 ? 0 : 0.9));
          p.phase('alighting');
          if (r) p.walk(du, inV, p.pace * 1.1);
          p.walk(du, sd * un.inW, p.pace);
          tr.exit = p.t;
          p.hop(0, si, du, sd * EDGE);
          p.walk(du + (rand(g) - 0.5) * 0.6, sd * (EDGE + 0.9), p.pace * 0.9);
          exitAt = tr.exit + EXIT_GAP + (BULK[tr.luggage] ? BULKY : 0);
          this.clear[si]![door] = Math.max(this.clear[si]![door]!, p.t);
          // away to the way out, then gone
          p.phase('leaving');
          const away = Math.abs(use.way - du) > 4 ? use.way + (rand(g) - 0.5) * 3 : du + (du > use.way ? 1 : -1) * (12 + rand(g) * 8);
          p.walk(Math.max(use.u0, Math.min(use.u1, away)), sd * (EDGE + 2 + rand(g) * 2));
          const extra = Math.min(14, Math.abs(away - du) * 0.4);
          p.walk(p.u + (away >= du ? extra : -extra), p.v + sd * 0.5);
          tr.hide = p.t;
          if (tr.seat >= 0) seatBy[tr.car]![tr.seat] = -1;
          if (tr.slot >= 0) slotBy[tr.car]![tr.slot] = -1;
          riding.delete(tr);
        });
      }
      st.off = offHere.length;
      if (si === last) break;

      // ---- on ----
      const list = boardList[si]!;
      st.on = list.length;
      // when they turn up, and where they wait
      for (const tr of list) {
        const fan = tr.look.colours, early = si === 0 ? 240 : 300;
        let show = st.arr - 15 - rand(g) * early;
        const alterGo = si === 0 && this.player?.alterGo != null ? this.player.alterGo : null;
        if (alterGo !== null) show = Math.max(show, alterGo + 8 + rand(g) * Math.max(5, Math.min(45, st.arr - alterGo - 40)));
        show = Math.min(show, st.arr - 20);
        // a pair arrives together
        const mate = tr.group ? list.find(o => o !== tr && o.group === tr.group && paths.has(o)) : undefined;
        const mp = mate ? paths.get(mate)! : null;
        if (mp && mate) show = mate.show + 0.3;
        const r = rand(g);
        let u: number, v: number;
        if (mp) { u = mp.keys[mp.keys.length - 1]!.u + 0.55; v = mp.keys[mp.keys.length - 1]!.v + sd * 0.3; }
        else if (r < 0.32 && use.cover.length) { const c = use.cover[Math.floor(rand(g) * use.cover.length)]!; u = c[0] + rand(g) * (c[1] - c[0]); v = sd * (EDGE + 1.8 + rand(g) * 2.2); }
        else if (r < 0.5) { u = use.way + (rand(g) - 0.5) * 8; v = sd * (EDGE + 2.2 + rand(g) * 1.8); }
        else if (r < 0.75 || fan) { const d = Math.floor(rand(g) * un.cars * nDoors); u = this.doorU(d) + (rand(g) - 0.5) * 3; v = sd * (EDGE + 1.1 + rand(g) * 1.2); }
        else { u = use.u0 + rand(g) * (use.u1 - use.u0); v = sd * (EDGE + 1.4 + rand(g) * 2.8); }
        u = Math.max(use.u0, Math.min(use.u1, u));
        // not on top of the passenger, who waits a few metres along from their door: at least ME_CLEAR along from them
        const me = si === 0 && this.player ? this.player.door + 3.2 : NaN;
        if (Math.abs(u - me) < ME_CLEAR) u = me + (u < me ? -ME_CLEAR : ME_CLEAR);
        const face = yawTo(rand(g) * 0.6 - 0.3, -sd);
        let p: Path;
        if (show < 0 && alterGo === null) { p = new Path(-1, 0, si, u, v, face, this.pace(tr)).phase('waiting'); p.mark(); tr.show = -Infinity; }
        else {
          // in from the way in, then to their spot
          p = new Path(show, 0, si, use.way + (rand(g) - 0.5) * 2, sd * (EDGE + 3.4), yawTo(u - use.way, 0), this.pace(tr)).phase('arriving');
          p.mark(); p.walk(u, v); p.phase('waiting').turn(face); tr.show = show;
        }
        paths.set(tr, p);
        // the door: the nearest to where they wait
        let best = 0, bd = Infinity;
        for (let d = 0; d < un.cars * nDoors; d++) { const x = Math.abs(this.doorU(d) - u); if (x < bd) { bd = x; best = d; } }
        if (tr.role === 'player') best = this.doorIn(tr.car, carMiddle(un, tr.car) + this.seats[tr.car]![tr.seat]!.u);
        tr.doorOn = best; tr.car = Math.floor(best / nDoors);
      }
      // to the doors as it stands, queueing either side; aboard once the last one off is down
      const byDoor = new Map<number, Trip[]>();
      for (const tr of list) { const l = byDoor.get(tr.doorOn); if (l) l.push(tr); else byDoor.set(tr.doorOn, [tr]); }
      const entering: { tr: Trip; at: number }[] = [];
      for (const [door, q] of byDoor) {
        const du = this.doorU(door);
        q.sort((a, b) => Math.abs(paths.get(a)!.u - du) - Math.abs(paths.get(b)!.u - du));
        let next = Math.max(st.doorsOpen + 0.8, this.clear[si]![door]! + 0.6);
        // at the passenger's door they queue on the far side, leaving the passenger's side clear
        const mine = !!this.player && si === 0 && door === this.doorIn(this.player.car, this.player.door);
        if (mine) next += 6;
        const gap = Math.max(0.65, Math.min(ENTER_GAP, (st.doorsWarn - 2 - next) / Math.max(1, q.length)));
        q.forEach((tr, r) => {
          const p = paths.get(tr)!, side = mine ? -1 : r % 2 ? 1 : -1, back = mine ? r : Math.floor(r / 2);
          const qu = du + side * (0.85 + 0.42 * back), qv = sd * (EDGE + 0.6 + 0.3 * (back % 2));
          p.until(Math.max(p.t, st.arr + 0.6 + rand(g) * 2.2));
          p.phase('to-door').walk(qu, qv);
          p.phase('queueing').turn(yawTo(du - qu, -sd * 0.6));
          const go = Math.max(next, p.t + 0.2);
          if (go > st.doorsWarn - 1 && tr.role === 'npc') {
            // too late for these doors: they step back and wait for the next train
            tr.to = -1; tr.hide = Infinity; st.on--;
            p.until(go).phase('waiting').walk(qu, qv + sd * 1.2).turn(yawTo(0, -sd));
            return;
          }
          p.until(go);
          p.phase('boarding').walk(du, sd * (EDGE + 0.35));
          p.walk(du, sd * EDGE, p.pace * 0.8);
          tr.enter = p.t;
          p.hop(1, 0, du, sd * un.inW);
          p.walk(du, sd * (un.inW - 0.55), p.pace * 0.7);
          next = tr.enter + gap + (BULK[tr.luggage] ? BULKY : 0);
          entering.push({ tr, at: tr.enter });
        });
      }
      // seats chosen in the order they come aboard, from what's free then
      entering.sort((a, b) => a.at - b.at);
      for (const { tr } of entering) {
        const p = paths.get(tr)!, car = tr.car, ss = this.seats[car]!, du = this.doorU(tr.doorOn);
        let seat = -1;
        if (tr.role === 'player') seat = tr.seat;
        else {
          const oneStop = tr.to - tr.from === 1 && rand(g) < this.demand.standers, bulky = tr.luggage === 'bike' || tr.luggage === 'pushchair';
          if (!oneStop && !bulky) {
            const mate = tr.group ? entering.find(o => o.tr !== tr && o.tr.group === tr.group && o.tr.seat >= 0 && o.tr.car === car)?.tr : undefined;
            const load = this.load(seatBy[car]!);
            let bs = -Infinity;
            ss.forEach((s, i) => {
              const jitter = rand(g) * 1.2;
              if (seatBy[car]![i]! >= 0 || held(car, i, p.t)) return;
              let sc = this.seatScore(car, i, seatBy[car]!, ss, load) - Math.abs(carMiddle(un, car) + s.u - du) * 0.18 + jitter;
              if (mate) { const m = ss[mate.seat]!; sc += Math.abs(m.u - s.u) < 0.05 && m.facing === s.facing && Math.abs(m.v - s.v) < un.seatW * 1.6 ? 40 : Math.abs(m.u - s.u) < 1.6 && Math.sign(m.v - un.aisleV) === Math.sign(s.v - un.aisleV) ? 20 : 0; }
              if (sc > bs) { bs = sc; seat = i; }
            });
          }
        }
        if (seat >= 0) {
          tr.seat = seat; seatBy[car]![seat] = index.get(tr)!;
          const s = ss[seat]!, rowU = carMiddle(un, car) + s.u;
          p.phase('aisle').walk(du, un.aisleV);
          p.walk(rowU, un.aisleV);
          tr.holdFrom = p.t;
          p.turn(yawTo(0, s.v - un.aisleV));
          p.walk(rowU, un.aisleV + (s.v - un.aisleV) * 0.85, p.pace * 0.6, true);
          if (tr.luggage === 'bag' || tr.luggage === 'rucksack') p.phase('stowing').rack(false);
          else if (tr.luggage === 'suitcase') p.carry = false;   // into the stack by the door
          p.phase('sitting').walk(rowU, s.v, p.pace * 0.5, true).sitDown(s.facing > 0 ? 0 : Math.PI);
          p.phase('seated').mark();
        } else {
          // standing: a spot in the vestibule by their door, or in the aisle once those are taken
          const k = tr.doorOn % nDoors, base = k * slotsPerDoor, sl = slotBy[car]!;
          let slot = -1;
          for (let x = 0; x < slotsPerDoor; x++) if (sl[base + x]! < 0) { slot = base + x; break; }
          if (slot < 0) for (let x = nDoors * slotsPerDoor; x < sl.length; x++) if (sl[x]! < 0) { slot = x; break; }
          if (slot < 0) slot = base;   // squeezed in
          sl[slot] = index.get(tr)!; tr.slot = slot;
          const spot = this.slotSpot(car, slot, du);
          tr.holdFrom = p.t;
          p.phase('standing');
          if (Math.abs(spot.u - p.u) > 0.8) p.walk(p.u, un.aisleV);
          p.walk(spot.u, spot.v).turn(spot.yaw); p.mark();
        }
        riding.add(tr);
      }
    }
    // the timelines, closed: anyone never off stays where they are; on a platform, kept between its edge and its back
    for (const [tr, p] of paths) { if (Number.isFinite(tr.hide)) p.until(tr.hide + 0.01); else p.until(1e6); tr.keys = p.keys; }
    for (const tr of this.trips) for (const k of tr.keys) {
      if (k.w) continue;
      const use = this.uses[k.f]!, a = Math.abs(k.v);
      k.v = Math.sign(k.v || use.side) * Math.max(EDGE, Math.min(use.width - 0.35, a));
    }
    this.trips.forEach(t => { if (!t.keys.length) { t.hide = -Infinity; } });
  }

  private pace(tr: Trip): number { return WALK * (tr.look.age === 'older' ? 0.78 : tr.look.age === 'child' ? 0.95 : 0.9 + tr.look.k * 0.25) * (BULK[tr.luggage] ? 0.85 : 1); }
  private load(by: Int32Array): number { let n = 0; for (const x of by) if (x >= 0) n++; return n / Math.max(1, by.length); }

  /** How much someone would like seat i of a car, given who is already sat (by): by the glass, nobody beside them or in
   *  the bay until it fills, facing the way it goes. */
  private seatScore(car: number, i: number, by: Int32Array, ss: Seat[], load: number): number {
    const s = ss[i]!, aisle = this.host.unit.aisleV, mine = Math.sign(s.v - aisle);
    // (the best seat's front row is left for the passenger: a bus's upstairs, the view down the street; a tram's behind the
    // driver; src/sim/units.ts, UnitSpec.best)
    const u = this.host.unit;
    if (car === this.host.frontKept && s.u > u.car / 2 - u.cab - (u.id === 'bus' ? 1.4 : u.id === 'ferry' ? 3.2 : 1.8)) return -1000;
    let beside = 0, bay = 0;
    for (let j = 0; j < ss.length; j++) {
      if (j === i || by[j]! < 0) continue;
      const o = ss[j]!;
      if (Math.sign(o.v - aisle) !== mine) continue;
      if (Math.abs(o.u - s.u) < 0.05) beside++;
      else if (Math.abs(o.u - s.u) < 1.6 && (o.u - s.u) * s.facing > 0 && o.facing === -s.facing) bay++;
    }
    const shy = Math.max(0.6, 7 * (1 - load * 1.3));
    void car;
    return (s.byWindow ? 3 : 0) + (s.facing > 0 ? 1.5 : 0) - beside * shy * 1.4 - bay * shy * 0.6;
  }

  /** A standing spot: round the vestibule by door k (8 a door), then along the aisle. */
  private slotSpot(car: number, slot: number, du: number): { u: number; v: number; yaw: number } {
    const un = this.host.unit, n = un.doors.length, per = 8;
    if (slot < n * per) {
      const k = Math.floor(slot / per), x = slot % per, d = carMiddle(un, car) + un.doors[k]!;
      const end = un.leaves === 1, side = end ? (un.doors[k]! > 0 ? -1 : 1) : (x % 2 ? 1 : -1);
      const across = [-0.78, 0.82, -0.3, 0.32][end ? x % 4 : Math.floor(x / 2)]! * un.inW;
      const u = d + side * (un.doorW / 2 + 0.18 + (end ? Math.floor(x / 4) * 0.35 : 0));
      return { u, v: across, yaw: yawTo(-side * 0.2, across > 0 ? -1 : 1) + (side > 0 ? 0.6 : -0.6) };
    }
    const x = slot - n * per, along = (x % 2 ? 1 : -1) * (1.6 + Math.floor(x / 2) * 0.7);
    return { u: du + along, v: un.aisleV, yaw: x % 4 < 2 ? Math.PI / 2 : -Math.PI / 2 };
  }

  // ---- the state at a moment ----

  private pool: CrowdEntry[] = [];

  /** Everyone in sight at t, into the reused list (its length is how many): no allocation once the pool is full. */
  at(t: number, out: CrowdEntry[] = this.pool): CrowdEntry[] {
    const n = this.fill(this.passers, t, out, this.fill(this.trips, t, out, 0));
    out.length = n;
    return out;
  }
  private fill(trips: Trip[], t: number, out: CrowdEntry[], n: number): number {
    for (const tr of trips) {
      if (t < tr.show || t >= tr.hide || !tr.keys.length) continue;
      let e = out[n];
      if (!e) { e = { id: 0, role: 'npc', phase: 'waiting', where: 'platform', frame: 0, car: 0, seat: -1, u: 0, v: 0, yaw: 0, sit: 0, reach: 0, walking: false, carry: true, stride: 0, covered: false, look: tr.look, luggage: 'none', dy: 0 }; out[n] = e; }
      this.sample(tr, t, e); n++;
    }
    return n;
  }

  private sample(tr: Trip, t: number, e: CrowdEntry): void {
    const ks = tr.keys;
    let lo = 0, hi = ks.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (ks[mid]!.t <= t) lo = mid; else hi = mid - 1; }
    const a = ks[lo]!, b = ks[lo + 1];
    e.id = tr.id; e.role = tr.role; e.look = tr.look; e.luggage = tr.luggage; e.car = tr.car; e.seat = tr.seat;
    e.phase = PHASES[a.ph] ?? 'waiting'; e.where = a.w ? 'train' : 'platform'; e.frame = a.f; e.walking = a.walk; e.carry = a.carry;
    if (!b || b.w !== a.w || b.f !== a.f || t <= a.t) { e.u = a.u; e.v = a.v; e.yaw = a.yaw; e.sit = a.sit; e.reach = a.reach; e.stride = a.d; e.dy = a.dy ?? 0; }
    else {
      const f = Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t || 1))), s = f * f * (3 - 2 * f);
      e.u = a.u + (b.u - a.u) * f; e.v = a.v + (b.v - a.v) * f; e.stride = a.d + (b.d - a.d) * f; e.dy = (a.dy ?? 0) + ((b.dy ?? 0) - (a.dy ?? 0)) * f;
      e.yaw = a.yaw + wrap(b.yaw - a.yaw) * s; e.sit = a.sit + (b.sit - a.sit) * s; e.reach = a.reach + (b.reach - a.reach) * s;
    }
    e.covered = a.w === 1 || a.f < 0 || this.covered(a.f, e.u);
  }

  /** How many are aboard the train at t (in it, standing or sat). */
  aboardAt(t: number): number { let n = 0; for (const tr of this.trips) { if (!tr.keys.length) continue; const inside = (Number.isNaN(tr.enter) ? tr.from < 0 && tr.to >= 0 : t >= tr.enter) && (Number.isNaN(tr.exit) || t < tr.exit); if (inside) n++; } return n; }
}
