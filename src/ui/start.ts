// The start screen, over the live view of the platform: the title, the day, the departure board to pick a train from,
// the seat to ask for, and Start (or Continue, with a journey in progress on this device).
import type { Plan } from '../sim/day.ts';
import type { SeatPref } from '../sim/units.ts';
import { buildBoard } from './board.ts';
import { h } from './dom.ts';

export interface StartScreen { el: HTMLElement; board: ReturnType<typeof buildBoard>; show(): void; hide(): void; setResume(on: boolean): void; setSeat(s: SeatPref): void }

function seg<T extends string>(label: string, opts: [T, string][], value: T, set: (v: T) => void): { el: HTMLElement; set(v: T): void } {
  const btns = opts.map(([v, name]) => h('button', { type: 'button', 'aria-pressed': String(v === value), onclick: () => { set(v); mark(v); } }, name));
  const mark = (v: T) => btns.forEach((b, i) => b.setAttribute('aria-pressed', String(opts[i]![0] === v)));
  return { el: h('div', { class: 'seg', role: 'group', 'aria-label': label }, ...btns), set: mark };
}

export function buildStart(opts: { title: string; route: string; when: string; plans: Plan[]; seat: SeatPref; pick(id: string): void; seatChange(s: SeatPref): void; start(): void; fresh(): void; credits(): void }): StartScreen {
  const board = buildBoard(opts.plans, opts.pick);
  let seat = { ...opts.seat };
  const change = (p: Partial<SeatPref>) => { seat = { ...seat, ...p }; opts.seatChange(seat); };
  const place = seg('Window or aisle', [['window', 'Window'], ['aisle', 'Aisle']], seat.place, v => change({ place: v }));
  const facing = seg('Facing', [['forward', 'Forwards'], ['backward', 'Backwards']], seat.facing, v => change({ facing: v }));
  const side = seg('Side', [['auto', 'Best view'], ['left', 'Left'], ['right', 'Right']], seat.side, v => change({ side: v }));
  const table = seg('Table', [['yes', 'Table'], ['no', 'No table']], seat.table ? 'yes' : 'no', v => change({ table: v === 'yes' }));
  const go = h('button', { class: 'btn primary', type: 'button', onclick: () => opts.start() }, 'Start journey');
  const again = h('button', { class: 'btn', type: 'button', hidden: true, onclick: () => opts.fresh() }, 'New journey');
  const el = h('section', { class: 'start', 'aria-label': 'Start' },
    h('div', { class: 'head' }, h('h1', {}, opts.title), h('h2', {}, opts.route), h('p', { class: 'when' }, opts.when)),
    h('div', { class: 'body' },
      board.el,
      h('div', { class: 'panel seat' }, h('span', { class: 'label' }, 'Your seat'), place.el, facing.el, side.el, table.el),
      h('div', { class: 'go' }, go, again),
      h('div', { class: 'foot' }, h('span', {}, 'Drag to look round · sound on'), h('button', { class: 'btn', type: 'button', onclick: () => opts.credits() }, '© OpenStreetMap contributors'))));
  return {
    el, board,
    show() { el.classList.remove('gone'); el.removeAttribute('inert'); },
    hide() { el.classList.add('gone'); el.setAttribute('inert', ''); },
    setResume(on: boolean) { go.textContent = on ? 'Continue journey' : 'Start journey'; again.hidden = !on; },
    setSeat(s: SeatPref) { seat = { ...s }; place.set(s.place); facing.set(s.facing); side.set(s.side); table.set(s.table ? 'yes' : 'no'); },
  };
}
