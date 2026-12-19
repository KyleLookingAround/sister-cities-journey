// The guard (Northern's conductor, or the train manager on an Avanti or CrossCountry train) coming down the aisle of
// the passenger's car to check tickets: whether they come at all and when (after leaving a call, drawn from the seed),
// their walk from the car's far end, a pause or two at other rows, the stop at the passenger's row to ask ("Tickets
// from Stockport, please"), and on through the car once the ticket has been shown (or, if it isn't, after a while).
// Pure and seeded from the journey's seed on its own stream, so it never changes the journey's other draws; where the
// guard is at t is worked out from the plan and when the ticket was shown, so the view and a test agree.
import { rand } from './random.ts';
import type { Journey } from './journey.ts';
import type { Place } from './inside.ts';

const WALK = 0.9;           // m/s down the aisle
const CHECK = 3.2;          // s checking the ticket once shown
const ASK_FOR = 45;         // s they wait at the row for it before moving on
const SPARE = 25;           // s that must be left before the passenger stands to get off

export interface GuardPlan {
  /** What the operator calls them, the operator, and the language they speak. */
  title: 'conductor' | 'train manager'; operator: string; lang: string;
  /** What they say at the row, and once they've seen the ticket. */
  ask: string; thanks: string;
  /** Their walk to the passenger's row, car-local u (from the car's middle, along it) at t; pause marks a stop at a row. */
  keys: { t: number; u: number; pause: boolean }[];
  /** When they come in, reach the row, and the longest they wait there. */
  tEnter: number; tReach: number; askFor: number;
  /** Where they stand at the row (u, and v across, in the aisle), which way they walk (+1 towards the front), and the
   *  car end they leave by. */
  uRow: number; v: number; dir: 1 | -1; uExit: number;
  /** The way they face at the row, to the passenger's seat (GuardPose's yaw). */
  rowYaw: number;
  /** The call they come through after, and the car they come through (the passenger's as they come in). */
  after: string; car: number;
}

export interface GuardPose {
  visible: boolean; u: number; v: number;
  /** The way they face, as an angle about the vertical from the car's +u (positive turning left, towards -v). */
  yaw: number; walking: boolean;
  phase: 'away' | 'coming' | 'asking' | 'checking' | 'going' | 'gone';
}

/** Whether and when a guard comes through the passenger's car on this journey, or null. They come to wherever the
 *  passenger is (Walk the train, src/sim/journey.ts moves): to their seat, or beside where they stand; if the passenger
 *  sets off while the guard is on the way, the guard turns for where they're going, and if they get up while asked,
 *  the guard moves on. Plan it again when the journey's moves change (its `revision`). */
export function planGuard(j: Journey): GuardPlan | null {
  const g = { rngState: ((j.seed ^ 0x5bd1e995) >>> 0) || 7 };
  const svc = j.leg.service, northern = /northern/i.test(svc.operator);
  const comes = rand(g) < (northern ? 0.72 : 0.86);
  // which call they come through after: Northern's conductor after the first or second, a train manager after the first
  const calls = j.stops.length - 1, pick = northern && calls > 1 && rand(g) < 0.45 ? 1 : 0;
  const after = j.stops[pick]!;
  // every draw up front, so where the passenger sits never changes the others
  const late = rand(g), stopsR = rand(g), stopR = [rand(g), rand(g)], pauseR = [rand(g), rand(g)];
  const t0 = Math.max(after.dep, j.tSeated) + 25 + late * 70, half = j.unit.car / 2;
  // from the end the passenger faces (in the seat they're in as the guard comes in), so they're seen coming
  // (standing at a cab door at an end of the train, Walk the train: from the car's other end, behind them)
  const facing = j.seatHere(t0).facing, here0 = j.placeAt(t0), end = 'seat' in here0 ? undefined : here0.end;
  const dir: 1 | -1 = end ?? (facing > 0 ? -1 : 1), car = j.carAt(t0);
  const uStart = -dir * (half - 1.2), uExit = dir * (half - 0.6);
  /** Where the guard stands to ask a passenger at a place: in the aisle by their seat, turned to it; or a step short
   *  of where they stand, turned to them. */
  const rowOf = (p: Place): { uRow: number; v: number; rowYaw: number } => {
    if ('seat' in p) {
      const v = j.unit.aisleV + (p.seat.v > j.unit.aisleV ? -0.12 : 0.12);
      return { uRow: p.seat.u - dir * 0.55, v, rowYaw: p.seat.v > v ? -Math.PI / 2 : Math.PI / 2 };
    }
    const uRow = Math.max(-half + 0.6, Math.min(half - 0.6, p.u - dir * 0.7));
    return { uRow, v: p.v, rowYaw: p.u >= uRow ? 0 : Math.PI };
  };
  let row = rowOf(j.placeAt(t0)), t = t0;
  const keys: GuardPlan['keys'] = [{ t, u: uStart, pause: false }];
  // a pause or two at the rows before the passenger's, checking someone else's ticket
  const between = Math.abs(row.uRow - uStart), stops = between > 6 ? 1 + Math.floor(stopsR * 2) : 0;
  let u = uStart;
  for (let k = 0; k < stops; k++) {
    const nu = uStart + dir * between * (0.25 + 0.5 * (k + stopR[k]! * 0.6) / Math.max(1, stops));
    t += Math.abs(nu - u) / WALK; keys.push({ t, u: nu, pause: true });
    t += 3 + pauseR[k]! * 4; keys.push({ t, u: nu, pause: false });
    u = nu;
  }
  t += Math.abs(row.uRow - u) / WALK; keys.push({ t, u: row.uRow, pause: true });
  let tReach = t, askFor = ASK_FOR;
  const out = Math.abs(uExit - row.uRow) / WALK;
  if (!comes || tReach + ASK_FOR + CHECK + out > j.tStand - SPARE) return null;
  // the passenger's moves once the guard is in the car: on the way, they turn for where the passenger's going in the
  // car (from where they are then), and carry on through if the passenger goes to another; at the row, the passenger
  // getting up sends them on
  for (const m of j.moved) {
    if (m.t <= t0) continue;
    if (m.t < tReach) {
      const at = poseU(keys, m.t);
      while (keys.length && keys[keys.length - 1]!.t > m.t) keys.pop();
      keys.push({ t: m.t, u: at, pause: false });
      if (m.car !== car) { row = { uRow: at, v: row.v, rowYaw: row.rowYaw }; tReach = m.t; askFor = 0; keys.push({ t: m.t, u: at, pause: true }); break; }
      row = rowOf('seat' in m ? { seat: j.seatsIn(m.car)[m.seat]! } : j.spotsIn(m.car)[m.spot]!);
      tReach = m.t + Math.abs(row.uRow - at) / WALK; keys.push({ t: tReach, u: row.uRow, pause: true });
    } else if (m.t < tReach + askFor) { askFor = m.t - tReach; break; } else break;
  }
  const from = j.stops[0]!.name;
  return {
    title: northern ? 'conductor' : 'train manager', operator: svc.operator, lang: svc.lang,
    ask: /avanti/i.test(svc.operator) ? `Any tickets from ${from}, please?` : `Tickets from ${from}, please.`,
    thanks: /avanti/i.test(svc.operator) ? 'Lovely, thank you.' : 'Thanks very much.',
    keys, tEnter: keys[0]!.t, tReach, askFor, uRow: row.uRow, v: row.v, dir, uExit, rowYaw: row.rowYaw, after: after.name, car,
  };
}

/** Where along the car the guard's walk has them at t (between its keys). */
function poseU(ks: GuardPlan['keys'], t: number): number {
  let i = 0;
  while (i < ks.length - 2 && ks[i + 1]!.t <= t) i++;
  const a = ks[i]!, b = ks[i + 1] ?? a, f = Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t || 1)));
  return a.u + (b.u - a.u) * f;
}

/** When the guard moves on from the row: CHECK after the ticket was shown (once they're there), else after askFor. */
export function guardLeaves(p: GuardPlan, shown: number | null): number {
  return shown !== null && shown < p.tReach + p.askFor ? Math.max(shown, p.tReach) + CHECK : p.tReach + p.askFor;
}

/** Where the guard is at t, given when the ticket was shown (sim t) or null, into out. */
export function guardAt(p: GuardPlan, t: number, shown: number | null, out: GuardPose): GuardPose {
  const along = p.dir > 0 ? 0 : Math.PI;
  out.v = p.v; out.walking = false; out.yaw = along;
  if (t < p.tEnter) { out.visible = false; out.u = p.keys[0]!.u; out.phase = 'away'; return out; }
  out.visible = true;
  if (t < p.tReach) {
    const ks = p.keys; let i = 0;
    while (i < ks.length - 2 && ks[i + 1]!.t <= t) i++;
    const a = ks[i]!, b = ks[i + 1]!, f = Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t || 1)));
    out.u = a.u + (b.u - a.u) * f; out.walking = Math.abs(b.u - a.u) > 0.01;
    if (out.walking) out.yaw = b.u > a.u ? 0 : Math.PI;   // the way they walk (back, if the passenger moved behind them)
    // at a pause they turn to the row
    if (!out.walking) out.yaw = (i % 4 < 2 ? 1 : -1) * Math.PI / 2;
    out.phase = 'coming'; return out;
  }
  const leave = guardLeaves(p, shown);
  // at the row: turned to face the passenger's seat
  if (t < leave) {
    out.u = p.uRow; out.yaw = p.rowYaw;
    out.phase = shown !== null && shown <= t ? 'checking' : 'asking'; return out;
  }
  const u = p.uRow + p.dir * (t - leave) * WALK;
  if ((u - p.uExit) * p.dir >= 0) { out.visible = false; out.u = p.uExit; out.phase = 'gone'; return out; }
  out.u = u; out.walking = true; out.phase = 'going'; return out;
}
