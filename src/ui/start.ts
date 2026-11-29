// The start screen, over the live view of the platform: the title, the day, the journey (from and to, any of the
// network's places), the departure board to pick a train from, the seat to ask for, and Start (or Continue, with a
// journey in progress on this device).
import type { Plan } from '../sim/day.ts';
import type { SeatPref } from '../sim/units.ts';
import { buildBoard } from './board.ts';
import { h } from './dom.ts';

export interface StartScreen { el: HTMLElement; board: ReturnType<typeof buildBoard>; show(): void; hide(): void; setResume(on: boolean): void; setSeat(s: SeatPref): void; setSky(words: string): void;
  /** Whether the train chosen has two decks: the seat's choices offer upstairs or down only then. */
  setDecks(two: boolean): void }

/** When to travel and the weather (src/sim/timeofday.ts, src/sim/weather.ts): the choices, and what's chosen. */
export interface SkyChoice { whens: [string, string][]; when: string; weathers: [string, string][]; weather: string; words: string; change(when: string, weather: string): void }

function seg<T extends string>(label: string, opts: [T, string][], value: T, set: (v: T) => void): { el: HTMLElement; set(v: T): void } {
  const btns = opts.map(([v, name]) => h('button', { type: 'button', 'aria-pressed': String(v === value), onclick: () => { set(v); mark(v); } }, name));
  const mark = (v: T) => btns.forEach((b, i) => b.setAttribute('aria-pressed', String(opts[i]![0] === v)));
  return { el: h('div', { class: 'seg', role: 'group', 'aria-label': label }, ...btns), set: mark };
}

/** The seat asked for, in a few words (upstairs or down when the train has two decks). */
export function seatWords(s: SeatPref, decks: 1 | 2 = 1): string {
  return [...(decks === 2 ? [s.deck === 'lower' ? 'Downstairs' : 'Upstairs'] : []), s.aisle ? 'Aisle' : 'Window', s.facing === 'forward' ? 'forwards' : 'backwards', s.table ? 'table' : 'no table', s.side === 'auto' ? 'best side' : `${s.side} side`].join(' · ');
}

/** The journey: where from and to, the places to start from, those reachable from each, and what to do on a change. */
export interface TripChoice { from: string; to: string; starts: [string, string][]; destinations(from: string): [string, string][]; change(from: string, to: string): void }

/** From and To, as two choices; changing From offers the places reachable from it. */
function tripPanel(t: TripChoice): HTMLElement {
  const sel = (label: string, opts: [string, string][], value: string) => h('select', { 'aria-label': label }, ...opts.map(([id, name]) => h('option', { value: id, ...(id === value ? { selected: true } : {}) }, name))) as HTMLSelectElement;
  const from = sel('From', t.starts, t.from);
  let to = sel('To', t.destinations(t.from), t.to);
  const go = h('button', { class: 'btn', type: 'button', hidden: true, onclick: () => t.change(from.value, to.value) }, 'Go');
  const changed = () => { go.hidden = from.value === t.from && to.value === t.to; };
  from.addEventListener('change', () => {
    const can = t.destinations(from.value), keep = can.some(([id]) => id === to.value) ? to.value : can[0]?.[0] ?? '';
    const fresh = sel('To', can, keep); fresh.addEventListener('change', changed); to.replaceWith(fresh); to = fresh; changed();
  });
  to.addEventListener('change', changed);
  return h('div', { class: 'panel trip' }, h('label', {}, h('span', { class: 'label' }, 'From'), from), h('label', {}, h('span', { class: 'label' }, 'To'), to), go);
}

export function buildStart(opts: { title: string; route: string; when: string; place?: string; trip?: TripChoice; plans: Plan[]; seat: SeatPref; pick(id: string): void; seatChange(s: SeatPref): void; start(): void; fresh(): void; credits(): void; sky?: SkyChoice; ways?: { el: HTMLElement; slot: HTMLElement }; extra?: HTMLElement }): StartScreen {
  const board = buildBoard(opts.plans, opts.pick, false, [], opts.place ?? '');
  // the choice of way (src/ui/legs.ts), with the board in its slot
  opts.ways?.slot.append(board.el);
  let seat = { ...opts.seat }, decks: 1 | 2 = 1;
  const words = h('b', {}, seatWords(seat));
  const change = (p: Partial<SeatPref>) => { seat = { ...seat, ...p }; words.textContent = seatWords(seat, decks); opts.seatChange(seat); };
  const deck = seg('Deck', [['upper', 'Upstairs'], ['lower', 'Downstairs']], seat.deck, v => change({ deck: v }));
  const deckRow = h('div', { class: 'row', hidden: true }, h('span', {}, 'Deck'), deck.el);
  const place = seg('Window or aisle', [['window', 'Window'], ['aisle', 'Aisle']], seat.aisle ? 'aisle' : 'window', v => change({ aisle: v === 'aisle' }));
  const facing = seg('Facing', [['forward', 'Forwards'], ['backward', 'Backwards']], seat.facing, v => change({ facing: v }));
  const side = seg('Side', [['auto', 'Best'], ['left', 'Left'], ['right', 'Right']], seat.side, v => change({ side: v }));
  const table = seg('Table', [['yes', 'Yes'], ['no', 'No']], seat.table ? 'yes' : 'no', v => change({ table: v === 'yes' }));
  // the seat's choices, in a sheet of their own
  const done = h('button', { class: 'btn primary done', type: 'button' }, 'Done');
  const sheetEl = h('div', { class: 'sheet gone seats', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Your seat', inert: true },
    h('div', { class: 'panel' }, h('h3', {}, 'Your seat'), deckRow,
      h('div', { class: 'row' }, h('span', {}, 'Seat'), place.el), h('div', { class: 'row' }, h('span', {}, 'Facing'), facing.el),
      h('div', { class: 'row' }, h('span', {}, 'Side'), side.el), h('div', { class: 'row' }, h('span', {}, 'Table'), table.el), done));
  const closeSeats = () => { sheetEl.classList.add('gone'); sheetEl.setAttribute('inert', ''); };
  done.addEventListener('click', closeSeats); sheetEl.addEventListener('click', e => { if (e.target === sheetEl) closeSeats(); });
  const openSeats = () => { sheetEl.classList.remove('gone'); sheetEl.removeAttribute('inert'); };
  // when to travel and the weather, in a sheet of their own
  const sky = opts.sky;
  let when = sky?.when ?? '', weather = sky?.weather ?? '';
  const skyWords = h('b', {}, sky?.words ?? '');
  const whenSeg = sky ? seg('When', sky.whens, when, v => { when = v; sky.change(when, weather); }) : null;
  const weatherSeg = sky ? seg('Weather', sky.weathers, weather, v => { weather = v; sky.change(when, weather); }) : null;
  const skyDone = h('button', { class: 'btn primary done', type: 'button' }, 'Done');
  const skySheet = h('div', { class: 'sheet gone seats', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'When and weather', inert: true },
    h('div', { class: 'panel' }, h('h3', {}, 'When and weather'),
      ...(whenSeg && weatherSeg ? [h('div', { class: 'row' }, h('span', {}, 'When'), whenSeg.el), h('div', { class: 'row' }, h('span', {}, 'Weather'), weatherSeg.el)] : []), skyDone));
  const closeSky = () => { skySheet.classList.add('gone'); skySheet.setAttribute('inert', ''); };
  skyDone.addEventListener('click', closeSky); skySheet.addEventListener('click', e => { if (e.target === skySheet) closeSky(); });
  const openSky = () => { skySheet.classList.remove('gone'); skySheet.removeAttribute('inert'); };
  const skyPanel = sky ? h('div', { class: 'panel seat sky' }, h('div', { class: 'what' }, h('span', { class: 'label' }, 'When and weather'), skyWords), h('button', { class: 'btn', type: 'button', onclick: openSky }, 'Change')) : null;
  const go = h('button', { class: 'btn primary', type: 'button', onclick: () => opts.start() }, 'Start journey');
  const again = h('button', { class: 'btn', type: 'button', hidden: true, onclick: () => opts.fresh() }, 'New journey');
  const el = h('section', { class: 'start', 'aria-label': 'Start' },
    h('div', { class: 'head' }, h('h1', {}, opts.title), h('h2', {}, opts.route), h('p', { class: 'when' }, opts.when)),
    h('div', { class: 'body' },
      ...(opts.trip ? [tripPanel(opts.trip)] : []),
      opts.ways ? opts.ways.el : board.el,
      h('div', { class: 'panel seat' }, h('div', { class: 'what' }, h('span', { class: 'label' }, 'Your seat'), words), h('button', { class: 'btn', type: 'button', onclick: openSeats }, 'Change')),
      ...(skyPanel ? [skyPanel] : []),
      ...(opts.extra ? [opts.extra] : []),
      h('div', { class: 'go' }, go, again),
      h('div', { class: 'foot' }, h('span', {}, 'Drag to look round'), h('button', { class: 'btn', type: 'button', onclick: () => opts.credits() }, '© OpenStreetMap contributors'))),
    sheetEl, skySheet);
  return {
    el, board,
    show() { el.classList.remove('gone'); el.removeAttribute('inert'); },
    hide() { el.classList.add('gone'); el.setAttribute('inert', ''); closeSeats(); closeSky(); },
    setSky(w: string) { skyWords.textContent = w; },
    setResume(on: boolean) { go.textContent = on ? 'Continue journey' : 'Start journey'; again.hidden = !on; },
    setSeat(s: SeatPref) { seat = { ...s }; words.textContent = seatWords(seat, decks); place.set(s.aisle ? 'aisle' : 'window'); facing.set(s.facing); side.set(s.side); table.set(s.table ? 'yes' : 'no'); deck.set(s.deck); },
    setDecks(two: boolean) { decks = two ? 2 : 1; deckRow.hidden = !two; words.textContent = seatWords(seat, decks); },
  };
}
