// The journey as a chain of legs (docs/DESIGN.md, Connections): one of the route's ways (by train with a connection, by
// bus), each leg starting where and when the last one left the passenger. A rail leg is a Journey (src/sim/journey.ts),
// a walk a Walk (src/sim/walk.ts), a bus or coach a BusRide (src/sim/bus.ts). Each step has its own time, t from 0 when
// the passenger reaches its start; `start` is the clock then, so the next step starts at start + end.
// The connection: the first train's timetabled arrival plus the station's minimum connection time gives the train the
// ticket plans on; the passenger crosses to its platform, and if the first train was late enough that they'd reach it
// after its doors shut, that one's gone and they take the next they can make ("Your connection has gone; the next is
// 10:02"). A blocked line (seeded, rare, from the connections file's odds; or forced) swaps the first train for the
// rail replacement coach, with the walks to and from it. Pure and seeded: the same route, way, seed and options give
// the same trip.
import { rand } from './random.ts';
import { Journey, frameXZ, secs, hhmm, railLeg, type Pax, type PlatformFrame } from './journey.ts';

/** Seconds after midnight to the timetable's "HH:MM[:SS]" (past midnight the hours run on). */
const clockOf = (t: number): string => { const r = Math.round(t), h = Math.floor(r / 3600), m = Math.floor(r / 60) % 60, x = r % 60; return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + (x ? ':' + String(x).padStart(2, '0') : ''); };
import { choosable, runsOf } from './services.ts';
import { Walk, type WalkPoint } from './walk.ts';
import { BusRide } from './bus.ts';
import { toLatLon, toXZ } from './geo.ts';
import { blockedOdds, waysOf } from './connections.ts';
import type { BusLegDef, FrameDef, LatLon, LegDef, RailLegDef, RouteDef, WalkLegDef, WayDef } from './types.ts';
import type { SeatPref } from './units.ts';

export type Step =
  | { kind: 'rail'; leg: RailLegDef; journey: Journey; start: number; end: number }
  | { kind: 'walk'; leg: WalkLegDef; walk: Walk; start: number; end: number }
  | { kind: 'bus'; leg: BusLegDef; ride: BusRide; start: number; end: number };

/** Where a leg leaves the passenger: in the world, at a place, on a platform (its frame, and how far across it). */
interface Spot { x: number; z: number; place: string; platform: string | null; frame?: PlatformFrame; v?: number }

/** A departure the connection could take: its run id, time, platform and where it's going. */
export interface Departure { id: string; dep: string; platform: string; operator: string; headsign: string; depAt: number }

export interface Connection {
  place: string; mct: number;
  /** Every departure from the connecting leg, the one the ticket plans on, and the one taken. */
  departures: Departure[]; planned: Departure; taken: Departure;
  missed: boolean;
  /** The clock the passenger reaches the connecting platform. */
  reach: number;
}

export interface TripOptions {
  seat?: Partial<SeatPref>;
  /** Force the line blocked (the replacement coach), or never; seeded otherwise. */
  blocked?: boolean;
  /** Force the connection missed (for the checks and shots): the planned train leaves just before they get there. */
  miss?: boolean;
}

const MCT_DEFAULT = 5;
const CATCH = 20;          // s: the least a passenger needs between reaching the platform and the doors shutting
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

/** Whether the morning's line is blocked (the replacement coach), and why. */
export function lineBlocked(route: RouteDef, seed: number, force?: boolean): { blocked: boolean; cause: string } {
  const odds = blockedOdds(route);
  const g = { rngState: ((seed >>> 0) ^ 0x5bd1e995) || 1 };
  const r = rand(g), causes = odds?.causes ?? ['a blockage of the line'], cause = causes[Math.floor(rand(g) * causes.length)] ?? causes[0]!;
  return { blocked: force ?? (!!odds && r < odds.chance), cause };
}

/** Where the journey moves into another frame (docs/decisions/ADR-2026-12-06-frame-seams.md): at the start of this walk or
 *  coach step between two rail steps, whose frames differ; the page swaps its world there, out of sight. */
export interface Seam { step: number; at: 'walk' | 'bus'; frame: FrameDef }

export class Trip {
  readonly route: RouteDef; readonly way: WayDef; readonly seed: number;
  readonly steps: Step[] = [];
  /** The frame changes along the way (only with routeFor's `frames`; else none). */
  readonly seams: Seam[] = [];
  /** The frame the walk being made is measured in (the next rail step's). */
  private walkOrigin: LatLon | undefined;
  readonly connection: Connection | null = null;
  readonly blocked: { blocked: boolean; cause: string };

  /** first: the first rail leg's Journey as the morning planned it (src/sim/day.ts), for a way that starts by train. */
  constructor(route: RouteDef, wayId: string | undefined, seed: number, first: Journey | null, opts: TripOptions = {}) {
    this.route = route; this.seed = seed >>> 0;
    // a parked way is still found by its id (the checks and tests), but never the default
    this.way = waysOf(route, true).find(w => w.id === wayId) ?? waysOf(route)[0]!;
    this.blocked = lineBlocked(route, seed, opts.blocked);
    let ids = this.way.legs;
    const rep = this.way.replace;
    if (this.blocked.blocked && rep) { const i = ids.indexOf(rep.legs[0]!); if (i >= 0) ids = [...ids.slice(0, i), ...rep.with, ...ids.slice(i + rep.legs.length)]; }
    const legs = ids.map(id => route.legs.find(l => l.id === id)).filter((l): l is LegDef => !!l);
    // (a way that starts on foot, out of sight, to the station of the first train: the walk's minutes before that train)
    const firstRail = legs.findIndex(l => l.kind === 'rail'), lead = legs.slice(0, Math.max(0, firstRail)).reduce((m, l) => m + (l.kind === 'walk' && l.hidden ? (l.minutes ?? 3) * 60 : 0), 0);
    let clock = first ? first.start - lead : secs(route.start);
    let where: Spot | null = null;
    // each leg's frame: a rail leg's own, a walk or coach the next rail leg's (else the last one's); `where` moved with it
    const frameOf = (k: number): FrameDef | undefined => {
      const l = legs[k]; if (l?.kind === 'rail') return l.frame;
      for (let i = k + 1; i < legs.length; i++) { const n = legs[i]!; if (n.kind === 'rail') return n.frame; }
      for (let i = k - 1; i >= 0; i--) { const n = legs[i]!; if (n.kind === 'rail') return n.frame; }
      return undefined;
    };
    let here: LatLon = frameOf(0)?.origin ?? route.origin, lastRail: string | null = null;
    for (let k = 0; k < legs.length; k++) {
      const leg = legs[k]!, next = legs[k + 1], fk = frameOf(k), o = fk?.origin ?? route.origin;
      if (where && (o.lat !== here.lat || o.lon !== here.lon)) { const g = toLatLon(where.x, where.z, here), q = toXZ(g.lat, g.lon, o); where = { ...where, x: q.x, z: q.z }; }
      here = o; this.walkOrigin = o;
      if (leg.kind !== 'rail' && fk && lastRail !== null && lastRail !== fk.id && legs.slice(k + 1).some(l => l.kind === 'rail')) this.seams.push({ step: this.steps.length, at: leg.kind === 'bus' ? 'bus' : 'walk', frame: fk });
      if (leg.kind === 'rail') lastRail = leg.frame?.id ?? null;
      if (leg.kind === 'rail') {
        const at = clock, j = k === firstRail && first && leg.id === first.leg.id ? first : this.connect(leg, () => at, opts);
        this.steps.push({ kind: 'rail', leg, journey: j, start: j.start, end: j.tArrived });
        const p = j.at(j.tArrived).pax, f = j.frames[p.frame] ?? j.frames[0]!, q = frameXZ(f, p.u, p.v), last = j.stops[j.stops.length - 1]!;
        where = { x: q.x, z: q.z, place: last.id, platform: last.platform, frame: f, v: p.v };
        clock = j.start + j.tArrived;
      } else if (leg.kind === 'walk') {
        // a walk to a train: the train is chosen first (it says which platform), then the way there
        let to: Spot | null = null;
        if (next?.kind === 'rail' && !leg.hidden) {
          // how long to each platform (to the path's end there, and a few steps along it)
          const start = clock, here = where;
          const reach = (pf: string) => start + this.walkFor(leg, here, { platform: pf }, opts).duration + 15;
          const j = this.connect(next, reach, opts);
          const p = j.at(0).pax, f = j.frames[p.frame] ?? j.frames[0]!, q = frameXZ(f, p.u, p.v);
          to = { x: q.x, z: q.z, place: next.from, platform: j.stops[0]!.platform, frame: f, v: p.v };
          const walk = this.walkFor(leg, where, to, opts);
          this.steps.push({ kind: 'walk', leg, walk, start: clock, end: walk.duration });
          clock += walk.duration;
          // the train, from when they get there
          const j2 = new Journey(route, this.seedFor(j.run.id), { leg: next.id, run: j.run.id, seat: opts.seat ?? {}, alter: false, arriveAt: clock });
          this.steps.push({ kind: 'rail', leg: next, journey: j2, start: j2.start, end: j2.tArrived }); lastRail = next.frame?.id ?? null;
          const pe = j2.at(j2.tArrived).pax, fe = j2.frames[pe.frame] ?? j2.frames[0]!, qe = frameXZ(fe, pe.u, pe.v), last = j2.stops[j2.stops.length - 1]!;
          where = { x: qe.x, z: qe.z, place: last.id, platform: last.platform, frame: fe, v: pe.v };
          clock = j2.start + j2.tArrived; k++;
          if (this.connection) (this as { connection: Connection | null }).connection = { ...this.connection, reach: j2.start };
          continue;
        }
        const walk = this.walkFor(leg, where, null, opts);
        this.steps.push({ kind: 'walk', leg, walk, start: clock, end: walk.duration });
        const end = walk.points[walk.points.length - 1]!;
        where = { x: end.x, z: end.z, place: leg.to, platform: null };
        clock += walk.duration;
      } else {
        const ride = new BusRide(o === route.origin ? route : { ...route, origin: o }, leg, seed, { arriveAt: clock });
        this.steps.push({ kind: 'bus', leg, ride, start: clock, end: ride.tArrived });
        const p = ride.at(ride.tArrived, { t: 0, clock: 0, phase: 'waiting', s: 0, v: 0, a: 0, visible: false, at: -1, next: 0, doors: 0, stopping: false, red: false, caption: '', pax: blankPax() }).pax;
        where = { x: p.u, z: p.v, place: leg.to, platform: null };
        clock += ride.tArrived;
      }
    }
  }

  private seedFor(id: string): number { return ((this.seed ^ hash(id)) >>> 0) || 1; }

  /** The connecting train: the ticket's (the first leaving the station's minimum connection time after the first
   *  train's timetabled arrival), or the next the passenger can make, reaching each platform at reach(platform). */
  private connect(leg: RailLegDef, reach: (platform: string) => number, opts: TripOptions): Journey {
    const runs = choosable(runsOf(leg)).map(r => ({ r, dep: secs(r.leg.calls[0]?.dep ?? '0') })).sort((a, b) => a.dep - b.dep);
    const place = leg.from, mct = this.route.places[place]?.mct ?? MCT_DEFAULT;
    // (straight off a train, the one just before: its timetabled arrival; after a walk or a coach, when they get there)
    const before = this.steps[this.steps.length - 1], fj = before?.kind === 'rail' ? before.journey : null;
    const ttArr = fj ? (() => { const l = fj.stops[fj.stops.length - 1]!; return Number.isNaN(l.ttArr) ? fj.start + l.arr : fj.start + l.ttArr; })() : reach('');
    const deps: Departure[] = runs.map(({ r, dep }) => ({ id: r.id, dep: hhmm(dep), platform: r.leg.calls[0]?.platform ?? '', operator: r.leg.service.operator, headsign: r.leg.service.headsign, depAt: dep }));
    const journeyFor = (i: number) => { const d = deps[i]!; return new Journey(this.route, this.seedFor(d.id), { leg: leg.id, run: d.id, seat: opts.seat ?? {}, alter: false, arriveAt: reach(d.platform) }); };
    // a train is made if the passenger is on its platform with time to spare before its doors shut
    const made = (i: number): Journey | null => { const j = journeyFor(i); return j.stops[0]!.doorsShut - CATCH > 0 ? j : null; };
    // straight off another train, the station's minimum connection time; off a coach or a walk, whatever they can make
    let plannedI = fj ? deps.findIndex(d => d.depAt >= ttArr + mct * 60) : deps.findIndex(d => d.depAt >= reach(d.platform) + CATCH);
    if (plannedI < 0) plannedI = deps.length - 1;
    if (opts.miss) {
      // the planned train is the last to leave before they reach its platform
      let m = -1; deps.forEach((d, i) => { if (d.depAt < reach(d.platform) + 90) m = i; });
      if (m >= 0) plannedI = m;
    }
    let takenI = opts.miss ? plannedI + 1 : plannedI, j: Journey | null = null;
    for (; takenI < deps.length; takenI++) { j = made(takenI); if (j) break; }
    // none of those offered can be made (the trains before ran late, or the walks took longer than planned): never a
    // train that has gone, but the next of the same service, at its interval, till one can be
    if (!j) {
      const more = this.later(leg, reach);
      if (more) { deps.push(...more.deps); for (takenI = deps.length - more.deps.length; takenI < deps.length; takenI++) { j = made(takenI); if (j) break; } }
      if (!j) { takenI = deps.length - 1; j = journeyFor(takenI); }
    }
    if (!this.connection) (this as { connection: Connection | null }).connection = { place, mct, departures: deps, planned: deps[plannedI]!, taken: deps[takenI]!, missed: takenI !== plannedI, reach: j.start };
    return j;
  }

  /** More departures of a leg beyond those the route offers: its last run again every interval (the gap between its
   *  last two, else 10 minutes), every time shifted, until one leaves after the passenger can reach it; the leg in the
   *  route given them (a new route: the old one is left as it was). */
  private later(leg: RailLegDef, reach: (platform: string) => number): { deps: Departure[] } | null {
    const list = leg.services ?? [], own = list.filter(r => !r.alt);
    const base = own[own.length - 1]; if (!base) return null;
    const depOf = (r: typeof base) => secs((r.calls ?? leg.calls)[0]?.dep ?? '0');
    const gap = own.length > 1 ? Math.max(120, depOf(base) - depOf(own[own.length - 2]!)) : 600;
    const shift = (hm: string | undefined, by: number) => (hm === undefined ? undefined : clockOf(secs(hm) + by));
    const out: RailLegDef['services'] = [], deps: Departure[] = [];
    for (let n = 1; n <= 40; n++) {
      const by = gap * n, calls = (base.calls ?? leg.calls).map(c => ({ ...c, ...(c.arr !== undefined ? { arr: shift(c.arr, by)! } : {}), ...(c.dep !== undefined ? { dep: shift(c.dep, by)! } : {}) }));
      const id = `${base.id}+${n}`, dep = secs(calls[0]?.dep ?? '0');
      out!.push({ ...base, id, calls });
      deps.push({ id, dep: hhmm(dep), platform: calls[0]?.platform ?? '', operator: (base.service ?? leg.service).operator, headsign: (base.service ?? leg.service).headsign, depAt: dep });
      if (dep >= reach(calls[0]?.platform ?? '') + 2 * CATCH + 120) break;
    }
    const legX: RailLegDef = { ...leg, services: [...list, ...out!] };
    (this as { route: RouteDef }).route = { ...this.route, legs: this.route.legs.map(l => (l.id === leg.id ? legX : l)) };
    return { deps };
  }

  /** A walk leg's way: out of sight, the place's paths between two platforms, or the leg's own path. */
  private walkFor(leg: WalkLegDef, from: Spot | null, to: Partial<Spot> & { platform: string | null } | null, _opts: TripOptions): Walk {
    void _opts;
    const o = this.walkOrigin ?? this.route.origin, start: WalkPoint[] = from ? [{ x: from.x, z: from.z, dy: 0 }] : [];
    const end: WalkPoint[] = to && to.x !== undefined && to.z !== undefined ? [{ x: to.x, z: to.z, dy: 0 }] : [];
    const target = leg.target === 'platform' ? (to?.platform ? `Platform ${to.platform}` : 'Platform') : leg.target ?? '';
    if (leg.hidden) return new Walk([...start, ...end], { hidden: true, minutes: leg.minutes ?? 3, target });
    if (leg.paths) {
      const place = this.route.places[leg.paths], ps = place?.paths ?? [], a = from?.platform ?? null, b = to?.platform ?? null;
      const fwd = ps.find(p => p.from === a && p.to === b), back = ps.find(p => p.from === b && p.to === a);
      const raw = fwd ? fwd.points : back ? [...back.points].reverse() : null;
      const n = raw?.length ?? 0;
      const flip = (xs: number[] | undefined) => (fwd ? xs ?? [] : (xs ?? []).map(i => n - 2 - i));
      const mid: WalkPoint[] = (raw ?? []).map(([lat, lon, dy]) => { const p = toXZ(lat, lon, o); return { x: p.x, z: p.z, dy: dy ?? 0 }; });
      // along the platform first (and last), keeping to its side of the track, rather than cutting across
      const along = (sp: Partial<Spot> | null, q: WalkPoint | undefined): WalkPoint[] => {
        if (!sp?.frame || sp.v === undefined || !q) return [];
        const s = sp.frame.track.nearest(q.x, q.z).s, a = frameXZ(sp.frame, s - sp.frame.at, sp.v);
        return Math.hypot(a.x - q.x, a.z - q.z) > 0.5 ? [{ x: a.x, z: a.z, dy: 0 }] : [];
      };
      const pre = along(from, mid[0]), post = along(to, mid[mid.length - 1]);
      start.push(...pre); end.unshift(...post);
      // the path's segments shift by one for each point before it
      const shift = start.length;
      const steps = flip((fwd ?? back)?.steps).map(i => i + shift), moving = flip((fwd ?? back)?.moving).map(i => i + shift);
      return new Walk([...start, ...mid, ...end], { steps, moving, target, hidden: !raw, ...(!raw ? { minutes: 5 } : {}) });
    }
    const mid: WalkPoint[] = leg.path.map(([lat, lon]) => { const p = toXZ(lat, lon, o); return { x: p.x, z: p.z, dy: 0 }; });
    return new Walk(mid.length ? mid : [...start, ...end], { steps: leg.steps ?? [], target, street: !!leg.street, bridges: leg.bridges ?? [] });
  }

  /** The step at index i's end clock. */
  endOf(i: number): number { const s = this.steps[i]!; return s.start + s.end; }
  /** The clock the trip ends. */
  get arrives(): number { return this.endOf(this.steps.length - 1); }
  get startClock(): number { return this.steps[0]?.start ?? secs(this.route.start); }
  /** The first rail step's Journey (the train the start screen chooses), if the way has one. */
  get firstJourney(): Journey | null { const s = this.steps.find(x => x.kind === 'rail'); return s?.kind === 'rail' ? s.journey : null; }
}

export function blankPax(): Pax { return { where: 'world', frame: 0, u: 0, v: 0, h: 1.6, yaw: 0, walking: false, seated: false, fade: 0 }; }

/** The first rail leg's departures (for a way's description): the route's trains, as now. */
export function firstTrainLeg(route: RouteDef): RailLegDef { return railLeg(route); }

/** The frames a route's rail legs are measured in, each once in the order first ridden (routeFor's `frames`): what the
 *  page builds a world, lanes and places for, one at a time (docs/decisions/ADR-2026-12-06-frame-seams.md). */
export function framesOf(route: RouteDef): FrameDef[] {
  const out: FrameDef[] = [];
  for (const l of route.legs) if (l.kind === 'rail' && l.frame && !out.some(f => f.id === l.frame!.id)) out.push(l.frame);
  return out;
}
