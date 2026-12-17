// The panels for a journey of several legs: the start screen's choice of way (the train to Piccadilly, or on to Oxford Road;
// the 192 is parked) with a word on each and a notice when the line's blocked; the HUD's words while walking (where to,
// how long, the train it's for), waiting for and riding a bus or the replacement coach, and on the connection's
// platform; the notice when the connection's gone ("Your connection has gone; the next is 10:02"); and the small
// departure board of the connecting trains. Refreshed on the HUD's timer, never every frame.
import './styles/legs.css';
import type { Trip, Connection } from '../sim/legs.ts';
import type { BusSnap } from '../sim/bus.ts';
import { shortName } from '../sim/bus.ts';
import { hhmm, secs } from '../sim/journey.ts';
import { callName } from '../sim/calls.ts';
/** A timetable's time on the 24-hour clock (31:09, the next morning's, is 07:09). */
const at = (t: string): string => hhmm(secs(t));
import type { Snapshot } from '../sim/journey.ts';
import type { WayDef } from '../sim/types.ts';
import { h, text } from './dom.ts';

export interface WayPicker { el: HTMLElement; slot: HTMLElement; set(id: string): void; info(textOrNull: string | null): void; blocked(textOrNull: string | null): void }

/** The start screen's ways: a choice of each, its blurb, and a slot the departure board goes in. */
export function buildWays(ways: WayDef[], current: string, pick: (id: string) => void): WayPicker {
  const btns = ways.map(w => h('button', { type: 'button', 'aria-pressed': String(w.id === current), onclick: () => { mark(w.id); pick(w.id); } }, w.name));
  const blurb = h('p', { class: 'blurb' });
  const mark = (id: string) => { btns.forEach((b, i) => b.setAttribute('aria-pressed', String(ways[i]!.id === id))); text(blurb, ways.find(w => w.id === id)?.blurb ?? ''); };
  const info = h('div', { class: 'panel way-info', hidden: true }), notice = h('div', { class: 'panel way-notice', hidden: true, role: 'status' });
  const slot = h('div', { class: 'way-slot' });
  const el = h('div', { class: 'routes' }, h('div', { class: 'way-pick' }, h('div', { class: 'seg', role: 'group', 'aria-label': 'How to go' }, ...btns), blurb), notice, info, slot);
  mark(current);
  if (ways.length < 2) (el.firstChild as HTMLElement).hidden = true;
  return {
    el, slot, set: mark,
    info(t) { info.hidden = !t; if (t) info.innerHTML = t; },
    blocked(t) { notice.hidden = !t; if (t) notice.innerHTML = t; },
  };
}

/** The start screen's word on a way that isn't by train: the bus, from where, how often, how long. */
export function wayInfo(trip: Trip): string | null {
  const bus = trip.steps.find(s => s.kind === 'bus'), walk = trip.steps[0];
  if (!bus || bus.kind !== 'bus' || trip.firstJourney) return null;
  const svc = bus.leg.service, first = bus.ride.stops[bus.ride.from]!, mins = Math.round((trip.arrives - trip.startClock) / 60);
  const walkMins = walk?.kind === 'walk' ? Math.max(1, Math.round(walk.end / 60)) : 0;
  return `<b>${svc.route}</b> to ${esc(svc.headsign)} · every ${bus.leg.timetable.every} min<br><span>From ${esc(first.name)}${walkMins ? `, ${walkMins} min walk from the station` : ''} · next ${hhmm(bus.ride.timetabled)} · about ${mins} min</span>`;
}
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** The words for the HUD on a step that isn't the first train. */
export interface LegWords { line1: string; line2: string; status: { text: string; late: boolean } | null; notice: string; board: boolean }

/** A connection's train as a board says it: "09:44 Liverpool Lime Street". */
const depWords = (c: Connection, which: 'planned' | 'taken') => `${at(c[which].dep)} ${c[which].headsign}`;

/** The notice for a missed connection, from when the passenger knows (on arriving at the station). */
export function missedNotice(c: Connection | null): string {
  if (!c || !c.missed) return '';
  return `<b>Your connection has gone</b> · the next is ${at(c.taken.dep)} from platform ${c.taken.platform}`;
}

/** The HUD on a walk. */
export function walkWords(trip: Trip, i: number, t: number): LegWords {
  const st = trip.steps[i]!; if (st.kind !== 'walk') return { line1: '', line2: '', status: null, notice: '', board: false };
  const w = st.walk, next = trip.steps[i + 1], mins = w.minutesLeft(t), c = trip.connection;
  let line2 = `${mins} min walk`;
  if (next?.kind === 'rail' && c) line2 = `${depWords(c, 'taken')} · ${mins} min walk`;
  else if (next?.kind === 'bus') line2 = `${next.leg.service.route === 'Rail replacement' ? 'Rail replacement coach' : next.leg.service.route + ' to ' + next.leg.service.headsign.replace(/^Manchester /, '')} · ${mins} min walk`;
  const status = next?.kind === 'rail' && c ? (c.missed ? { text: 'Next train', late: true } : { text: 'On time', late: false }) : null;
  return { line1: w.target || 'Walking', line2, status, notice: next?.kind === 'rail' ? missedNotice(c) : '', board: next?.kind === 'rail' };
}

/** The HUD on a bus or coach. */
export function busWords(trip: Trip, i: number, s: BusSnap): LegWords {
  const st = trip.steps[i]!; if (st.kind !== 'bus') return { line1: '', line2: '', status: null, notice: '', board: false };
  const r = st.ride, svc = st.leg.service, rep = !!st.leg.replacement, first = r.stops[r.from]!, last = r.stops[r.to]!;
  const name = (k: number) => { const x = r.stops[k]!; return x.def.place ? trip.route.places[x.def.place]?.name ?? x.name : x.name; };
  if (s.phase === 'waiting' || s.phase === 'arriving' || s.phase === 'boarding') {
    const due = r.timetabled + r.late, mins = Math.round((due - s.clock) / 60);
    return { line1: rep ? 'Rail replacement · ' + shortName(name(r.to)) : `${svc.route} ${svc.headsign.replace(/^Manchester /, '')}`,
      line2: `${first.name} · every ${st.leg.timetable.every} min`,
      status: s.phase !== 'waiting' ? { text: 'Here', late: false } : mins <= 0 ? { text: 'Due', late: false } : { text: `${mins} min`, late: r.late > 120 },
      notice: rep && trip.blocked.blocked ? `<b>No trains to ${esc(trip.route.places[st.leg.to]?.name ?? 'Manchester')}</b> · due to ${esc(trip.blocked.cause)}` : '', board: false };
  }
  if (s.phase === 'seated') {
    const nx = s.next >= 0 ? s.next : r.to, here = s.at >= 0;
    const later = r.stops.filter(x => x.call && x.index > nx && x.index <= r.to);
    const toEnd = Math.max(1, Math.round((last.arr - s.t) / 60));
    return { line1: here ? name(nx) : `Next: ${name(nx)}`, line2: later.length ? `${name(r.to)} in ${toEnd} min` : `${rep ? 'This coach' : 'This bus'} terminates here`,
      status: s.stopping ? { text: rep ? 'Stopping' : 'Bus stopping', late: true } : null, notice: '', board: false };
  }
  return { line1: name(r.to), line2: s.phase === 'arrived' ? `${rep ? 'This coach' : 'This bus'} terminates here` : 'Please take all your belongings', status: null, notice: '', board: false };
}

/** The HUD on the connection's platform and train: the connection's own time and platform in place of the first
 *  train's, and the missed connection's notice until the train comes. */
export function connectionWords(trip: Trip, snap: Snapshot, onPlatform: boolean): Partial<LegWords> {
  const c = trip.connection; if (!c || !onPlatform) return {};
  const j = trip.steps.find(s => s.kind === 'rail' && s.journey.leg.id !== trip.firstJourney?.leg.id && s.journey.leg.from === c.place);
  if (!j || j.kind !== 'rail') return {};
  const first = j.journey.stops[0]!, late = Math.max(0, first.dep - first.ttDep);
  return { line1: `${at(c.taken.dep)} ${c.taken.headsign}`, line2: `Plat ${c.taken.platform} · ${j.journey.unit.cars} coaches · calling at ${j.journey.stops.slice(1).map(s => callName(s.name, s.call.only)).join(', ')}`,
    status: late >= 60 ? { text: `Exp ${hhmm(j.journey.start + first.dep)}`, late: true } : { text: 'On time', late: false },
    notice: snap.phase === 'waiting' ? missedNotice(c) : '' };
}

/** The small board of the connecting trains (the HUD's departures while crossing to them and waiting). */
export function connectionBoard(): { el: HTMLElement; update(trip: Trip, clock: number): void } {
  const list = h('div', { role: 'list', 'aria-label': 'Departures' }), cap = h('span', {}, '');
  const el = h('div', { class: 'board mini' }, h('div', { class: 'cap' }, h('span', {}, 'Departures'), cap), list);
  let key = '';
  return {
    el,
    update(trip, clock) {
      const c = trip.connection; if (!c) return;
      const rows = boardRows(trip, clock).slice(0, 5), k = JSON.stringify(rows);
      text(cap, trip.route.places[c.place]?.name.replace(/^Manchester /, '') ?? '');
      if (k === key) return; key = k;
      list.replaceChildren(...rows.map(r => h('div', { class: 'dep', role: 'listitem', 'aria-current': String(r.mine) },
        h('span', { class: 't' }, r.time), h('span', { class: 'dest' }, `${r.dest}`), h('span', { class: 'st' + (r.late ? ' late' : '') }, r.plat ? `P${r.plat} · ${r.exp}` : r.exp))));
    },
  };
}

/** The connecting departures at a clock time, for the boards: gone once left, "Departed" for a missed one. */
export function boardRows(trip: Trip, clock: number): { time: string; dest: string; plat: string; exp: string; late: boolean; mine: boolean }[] {
  const c = trip.connection; if (!c) return [];
  return c.departures.filter(d => d.depAt > clock - 60 || d.id === c.planned.id).map(d => {
    const gone = d.depAt < clock - 30 && !(d.id === c.taken.id && clock < c.reach + 60);
    const missed = c.missed && d.id === c.planned.id;
    return { time: d.dep, dest: d.headsign, plat: d.platform, exp: missed && clock >= c.reach - 600 ? 'Departed' : gone ? 'Departed' : 'On time', late: missed, mine: d.id === c.taken.id };
  }).filter(r => r.exp !== 'Departed' || r.late).slice(0, 8);
}
