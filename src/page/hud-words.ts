// The HUD's words, a few times a second (not every frame): on a train, the departure, the next stops, on time or
// expected, the platform alteration, the hold at a signal, the walk in; on a walk or a bus, the legs' words
// (src/ui/legs.ts); and, on arrival, the onward card (src/page/onward.ts). Read from the page's live parts.
import { hhmm } from '../sim/journey.ts';
import { boardStatus } from '../sim/day.ts';
import { shiftHm } from '../sim/zones.ts';
import { unitsOf } from '../sim/units.ts';
import type { Rate } from '../app/clock.ts';
import { calling, type buildBoard } from '../ui/board.ts';
import { connectionWords, walkWords, busWords, type connectionBoard } from '../ui/legs.ts';
import type { onwardOf } from './onward.ts';
import type { Page } from './page.ts';

/** What the HUD's words need from the page besides its live parts. */
export interface HudWordsDeps {
  /** A place's clock (its zone), and a clock's shift from the base's there. */
  clockOfPlace(id: string): string;
  shiftAt(clock: string): number;
  /** A clock time as shown at a place. */
  localAt(clock: number, place: string): string;
  /** Where Skip lands from t. */
  stepSkip(t: number): { t: number; name: string } | null;
  readonly onward: ReturnType<typeof onwardOf>;
  /** Whether the player has the board open, and the HUD's own small board. */
  readonly showBoard: boolean;
  readonly mini: ReturnType<typeof buildBoard>;
  readonly connBoard: ReturnType<typeof connectionBoard>;
  /** Whether the arrival's card has been shown (set here on arrival). */
  arrivedShown: boolean;
  readonly fromName: string;
  /** The rate the fast-forward is held from while the world catches up, or null. */
  readonly heldRate: Rate | null;
}

/** The HUD's words: `tick` refreshes them. */
export function hudWords(pg: Page, d: HudWordsDeps): { tick(): void } {
  function tick(): void {
    if (!pg.onRail()) { tickLegs(); return; }
    const st = pg.plan.state, clockNow = pg.j.start + pg.T, first = pg.j.stops[0]!, svc = pg.j.leg.service;
    const onPlatform = pg.snap.phase === 'waiting' || pg.snap.phase === 'arriving' || pg.snap.phase === 'boarding';
    const here = onPlatform ? d.clockOfPlace(first.id) : pg.snap.phase === 'seated' ? pg.j.clockAt(pg.snap.s) : d.clockOfPlace(pg.j.stops[pg.j.stops.length - 1]!.id);
    pg.info.shift = d.shiftAt(here);
    // a tram's or metro's words (cars, not coaches), and where the passenger's stop isn't the end of the line, theirs
    const vehicle = pg.j.leg.mode === 'tram' ? 'tram' : 'train', cars = pg.j.leg.mode ? 'cars' : 'coaches';
    const ends = pg.j.stops[pg.j.stops.length - 1]!.name === svc.headsign, endWords = ends ? `This ${vehicle} terminates here` : 'Your stop';
    if (onPlatform) {
      pg.info.line1 = `${shiftHm(st.dep, pg.info.shift)} ${svc.headsign}`;
      pg.info.line2 = `${pg.j.leg.mode ? '' : `Plat ${first.platform ?? '–'} · `}${pg.j.unit.cars} ${cars} · ${calling(pg.plan)}`;
      pg.info.status = boardStatus(st, clockNow);
    } else if (pg.snap.phase === 'seated') {
      const nx = pg.j.stops[pg.snap.next] ?? pg.j.stops[pg.j.stops.length - 1]!, rest = pg.j.stops.slice(pg.snap.next + 1).map(s => s.name);
      pg.info.line1 = pg.snap.at >= 0 ? nx.name : `Next: ${nx.name}`;
      pg.info.line2 = rest.length ? `Then ${rest.length > 1 ? rest.slice(0, -1).join(', ') + ' and ' + rest[rest.length - 1] : rest[0]}` : endWords;
      const exp = pg.j.start + nx.arr;
      pg.info.status = pg.snap.delay >= 60 ? { text: `Exp ${d.localAt(exp, nx.id)}`, late: true } : { text: 'On time', late: false };
    } else {
      const end = pg.j.stops[pg.j.stops.length - 1]!;
      pg.info.line1 = end.name; pg.info.line2 = pg.snap.phase === 'arrived' ? endWords : 'Please take all your belongings'; pg.info.status = null;
    }
    const alt = pg.j.alteration;
    pg.info.notice = alt && pg.T >= alt.t && pg.T < first.arr ? `<b>Platform alteration</b> · now platform ${alt.to}` : pg.j.hold && pg.T >= pg.j.hold.from && pg.T < pg.j.hold.to + 5 ? `Held at a red signal outside ${pg.j.stops[pg.j.stops.length - 1]!.name}` : '';
    if (pg.stepI === 0 && pg.j.walkIn && pg.T < pg.j.tReady && !pg.info.notice) pg.info.notice = `${pg.j.walkTarget} · ${Math.max(1, Math.ceil((pg.j.tReady - pg.T) / 60))} min walk`;
    if (pg.stepI > 0) { const w = connectionWords(pg.trip, pg.snap, onPlatform); if (w.line1) { pg.info.line1 = w.line1; pg.info.line2 = w.line2 ?? ''; pg.info.status = w.status ?? null; } if (w.notice) pg.info.notice = w.notice; }
    pg.info.skip = pg.aboard.skipStop(pg.T, d.stepSkip(pg.T))?.name ?? null;
    pg.info.toast = pg.started && pg.rig.moves === 0 && pg.T < 25 && !pg.snap.caption ? 'Drag to look round' : '';
    // (a walk in the train asked for that can't be made, Walk the train: why)
    if (pg.walkSaid && performance.now() < pg.walkSaid.until) pg.info.toast = pg.walkSaid.text; else pg.walkSaid = null;
    if (d.heldRate && !pg.info.notice) pg.info.notice = 'Loading the scenery ahead · back to ' + d.heldRate + '× soon';
    // (the night's pace held back by the world: said, rather than the chip showing a speed it isn't running at)
    else if (pg.clock.pacing(pg.T) && pg.clock.worldBehind && pg.clock.pace!.rate(pg.T) > pg.clock.ran + 0.5 && !pg.info.notice) pg.info.notice = 'Loading the scenery ahead · the night speeds up again soon';
    pg.info.rate = pg.clock.rate; pg.info.board = onPlatform || !!d.onward.at; pg.info.boardOpen = d.showBoard || !!d.onward.at;
    // Walk the train: on board on the way, standing or sitting, and whether they can go now (src/page/walk-train.ts)
    pg.info.stand = pg.snap.pax.where === 'train' && pg.snap.phase === 'seated' ? { up: !pg.snap.pax.seated, can: pg.j.canMove(pg.T) } : null;
    // and while standing, the formation strip (src/ui/hud.ts)
    pg.info.strip = pg.info.stand?.up ? { units: unitsOf(pg.j.unit), here: pg.j.carAt(pg.T), can: pg.info.stand.can, ends: pg.j.unit.cars > 1 && pg.j.unit.cab > 0 } : null;
    // the night's pace while it runs faster than real: how fast, and where real time comes back (src/sim/pace.ts)
    const pace = pg.clock.pace, w = pace && pg.clock.ran > 1.05 && !pg.clock.dropping ? pace.next(pg.T) : null;
    pg.info.night = pace && w && pg.clock.ran > 1.05 ? { rate: Math.max(2, Math.round(pg.clock.ran)), until: w.why === 'day' ? 'at dawn' : w.why === 'morning' ? `for the morning, ${hhmm(pg.j.start + w.from + (pg.info.shift ?? 0))}` : w.why === 'border' ? `at the border, ${hhmm(pg.j.start + w.from + (pg.info.shift ?? 0))}` : `at ${w.name}, ${hhmm(pg.j.start + w.from + (pg.info.shift ?? 0))}` } : null;
    if (d.onward.at) d.onward.refresh(clockNow);
    pg.hud.update(pg.info);
    if (onPlatform && pg.stepI === 0) d.mini.update(clockNow, pg.plan.state.id);
    if (onPlatform && pg.stepI > 0) { if (pg.hud.mini.firstChild !== d.connBoard.el) pg.hud.mini.replaceChildren(d.connBoard.el); d.connBoard.update(pg.trip, clockNow); }
    if (pg.snap.phase === 'arrived' && !d.arrivedShown && pg.T > pg.j.tArrived + 1.5 && pg.lastStep()) {
      d.arrivedShown = true;
      const end = pg.j.stops[pg.j.stops.length - 1]!, mins = Math.round((pg.j.start + end.arr - pg.trip.startClock) / 60), late = Math.round((end.arr - end.ttArr) / 60);
      const from = d.fromName;
      d.onward.show(end.id, end.name, d.localAt(pg.j.start + end.arr, end.id), `${mins} minutes from ${from}${pg.trip.connection?.missed ? ' · a connection missed' : ''} · ${late >= 1 ? `${late} min late` : 'on time'}`, pg.j.start + pg.T);
    }
  }
  function tickLegs(): void {
    const st = pg.trip.steps[pg.stepI]!, clockNow = st.start + pg.T;
    const w = st.kind === 'walk' ? walkWords(pg.trip, pg.stepI, pg.T) : busWords(pg.trip, pg.stepI, pg.legs.bus);
    pg.snap.clock = clockNow;
    pg.info.shift = d.shiftAt(d.clockOfPlace(st.leg.from));
    pg.info.line1 = w.line1; pg.info.line2 = w.line2; pg.info.status = w.status; pg.info.notice = w.notice;
    pg.info.skip = d.stepSkip(pg.T)?.name ?? null;
    pg.info.toast = pg.started && pg.rig.moves === 0 && pg.stepI === 0 && pg.T < 25 && !pg.legs.caption ? 'Drag to look round' : '';
    if (d.heldRate && !pg.info.notice) pg.info.notice = 'Loading the scenery ahead · back to ' + d.heldRate + '× soon';
    pg.info.rate = pg.clock.rate; pg.info.board = w.board || !!d.onward.at; pg.info.boardOpen = d.showBoard || !!d.onward.at;
    pg.info.stand = null; pg.info.strip = null;
    if (d.onward.at) d.onward.refresh(clockNow);
    pg.hud.update(pg.info);
    if (w.board && !d.onward.at) { if (pg.hud.mini.firstChild !== d.connBoard.el) pg.hud.mini.replaceChildren(d.connBoard.el); d.connBoard.update(pg.trip, clockNow); }
    if (st.kind === 'bus' && pg.lastStep() && pg.legs.bus.phase === 'arrived' && !d.arrivedShown && pg.T > st.end + 1.5) {
      d.arrivedShown = true;
      const mins = Math.round((st.start + st.end - pg.trip.startClock) / 60), r = st.ride;
      d.onward.show(st.leg.to, r.stops[r.to]!.name, shiftHm(hhmm(st.start + r.stops[r.to]!.arr), pg.info.shift ?? 0), `${mins} minutes from ${d.fromName} · ${st.leg.replacement ? 'by the rail replacement coach' : `by the ${st.leg.service.route}`}`, clockNow);
    }
  }

  // ---- the loop ----
  return { tick };
}
