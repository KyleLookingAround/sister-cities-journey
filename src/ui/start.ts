// The start screen, over the live view of the platform: the title, the day, the journey (from and to, any of the
// network's places, src/ui/picker.ts), the departure board to pick a train from, the seat to ask for, and Start (or Continue, with a
// journey in progress on this device).
import type { Plan } from '../sim/day.ts';
import type { SeatPref } from '../sim/units.ts';
import { buildBoard } from './board.ts';
import { buildPicker, type PickerData } from './picker.ts';
import { h } from './dom.ts';
import { sheet } from './sheet.ts';
import { row, seg } from './rows.ts';

export interface StartScreen { el: HTMLElement; board: ReturnType<typeof buildBoard>; show(): void; hide(): void; setResume(on: boolean): void; setSeat(s: SeatPref): void; setSky(words: string): void; setWhen(words: string): void; setDailyCount(n: number): void;
  /** Whether the train chosen has two decks: the seat's choices offer upstairs or down only then. */
  setDecks(two: boolean): void;
  /** Whether the unit has a best seat by rule (UnitSpec.best), and the words for it ("The front, upstairs"). */
  setBest(words: string | null): void;
  /** The journey's picker again, from fuller data (the whole network, once it's in): open where it was. */
  setTrip(d: PickerData | (() => PickerData)): void }

/** When to travel and the weather (src/sim/timeofday.ts, src/sim/weather.ts): the choices, and what's chosen. */
export interface SkyChoice { whens: [string, string][]; when: string; weathers: [string, string][]; weather: string; seasons: [string, string][]; season: string; words: string; change(when: string, weather: string, season: string): void }

/** The seat asked for, in a few words (upstairs or down when the train has two decks). */
export function seatWords(s: SeatPref, decks: 1 | 2 = 1, best: string | null = null): string {
  if (best && s.best !== false) return best;
  return [...(decks === 2 ? [s.deck === 'lower' ? 'Downstairs' : 'Upstairs'] : []), s.aisle ? 'Aisle' : 'Window', s.facing === 'forward' ? 'forwards' : 'backwards', s.table ? 'table' : 'no table', s.side === 'auto' ? 'best side' : `${s.side} side`].join(' · ');
}

export function buildStart(opts: { title: string; route: string; when: string; place?: string; trip?: PickerData; plans: Plan[]; seat: SeatPref; pick(id: string): void; seatChange(s: SeatPref): void; start(): void; fresh(): void; credits(): void; report?(): void; sky?: SkyChoice; ways?: { el: HTMLElement; slot: HTMLElement }; extra?: HTMLElement }): StartScreen {
  let picker = opts.trip ? buildPicker(opts.trip) : null;
  const board = buildBoard(opts.plans, opts.pick, false, [], opts.place ?? '', { cap: 3 });
  // the choice of way (src/ui/legs.ts), with the board in its slot
  opts.ways?.slot.append(board.el);
  let seat = { ...opts.seat }, decks: 1 | 2 = 1, bestWords: string | null = null;
  const words = h('b', {}, seatWords(seat));
  const change = (p: Partial<SeatPref>) => { seat = { ...seat, ...p }; words.textContent = seatWords(seat, decks, bestWords); opts.seatChange(seat); };
  // the seat people race for, where the unit has one (UnitSpec.best): on by default, the other choices for when it's off
  const best = seg('Best seat', [['yes', 'Yes'], ['no', 'No']], seat.best === false ? 'no' : 'yes', v => change({ best: v === 'yes' }));
  const bestRow = row('Best seat', best.el, { note: 'The front, where everyone wants to sit' }); bestRow.hidden = true;
  const deck = seg('Deck', [['upper', 'Upstairs'], ['lower', 'Downstairs']], seat.deck, v => change({ deck: v }));
  const deckRow = row('Deck', deck.el); deckRow.hidden = true;
  const place = seg('Window or aisle', [['window', 'Window'], ['aisle', 'Aisle']], seat.aisle ? 'aisle' : 'window', v => change({ aisle: v === 'aisle' }));
  const facing = seg('Facing', [['forward', 'Forwards'], ['backward', 'Backwards']], seat.facing, v => change({ facing: v }));
  const side = seg('Side', [['auto', 'Best'], ['left', 'Left'], ['right', 'Right']], seat.side, v => change({ side: v }));
  const table = seg('Table', [['yes', 'Yes'], ['no', 'No']], seat.table ? 'yes' : 'no', v => change({ table: v === 'yes' }));
  // the seat's choices, in a sheet of their own (the one sheet, src/ui/sheet.ts)
  const done = h('button', { class: 'btn primary done', type: 'button', onclick: () => seats.close() }, 'Done');
  const seats = sheet({ label: 'Your seat', cls: 'seats', foot: [done] },
    h('div', { class: 'set-rows' }, bestRow, deckRow, row('Seat', place.el), row('Facing', facing.el), row('Side', side.el, { note: 'Best: the side with the view' }), row('Table', table.el)));
  const sheetEl = seats.el, closeSeats = () => seats.close(), openSeats = () => seats.open();
  // when to travel and the weather, in a sheet of their own
  const sky = opts.sky;
  let when = sky?.when ?? '', weather = sky?.weather ?? '', season = sky?.season ?? '';
  const skyWords = h('b', {}, sky?.words ?? '');
  const seasonSeg = sky ? seg('Season', sky.seasons, season, v => { season = v; sky.change(when, weather, season); }) : null;
  const whenSeg = sky ? seg('When', sky.whens, when, v => { when = v; sky.change(when, weather, season); }) : null;
  const weatherSeg = sky ? seg('Weather', sky.weathers, weather, v => { weather = v; sky.change(when, weather, season); }) : null;
  const skyDone = h('button', { class: 'btn primary done', type: 'button', onclick: () => skyS.close() }, 'Done');
  const skyS = sheet({ label: 'Season, time and weather', cls: 'seats sky-sheet', foot: [skyDone] },
    ...(whenSeg && weatherSeg && seasonSeg ? [h('div', { class: 'set-rows stacked' }, row('Season', seasonSeg.el, { note: 'Best time: when the destination is at its best' }), row('When', whenSeg.el), row('Weather', weatherSeg.el))] : []));
  const skySheet = skyS.el, closeSky = () => skyS.close(), openSky = () => skyS.open();
  const skyPanel = sky ? h('div', { class: 'panel seat sky' }, h('div', { class: 'what' }, h('span', { class: 'label' }, 'Season, time and weather'), skyWords), h('button', { class: 'btn', type: 'button', onclick: openSky }, 'Change')) : null;
  const whenLine = h('p', { class: 'when' }, opts.when);
  const go = h('button', { class: 'btn primary', type: 'button', onclick: () => opts.start() }, 'Start journey');
  const again = h('button', { class: 'btn', type: 'button', hidden: true, onclick: () => opts.fresh() }, 'New journey');
  const journey = h('div', { class: 'journey' }, ...(picker?.daily ? [picker.daily] : []), ...(picker ? [picker.el] : []));
  const el = h('section', { class: 'start', 'aria-label': 'Start' },
    h('div', { class: 'head' }, h('h1', {}, opts.title), h('h2', {}, opts.route), whenLine),
    h('div', { class: 'body' },
      ...(picker ? [journey] : []),
      opts.ways ? opts.ways.el : board.el,
      h('div', { class: 'panel seat' }, h('div', { class: 'what' }, h('span', { class: 'label' }, 'Your seat'), words), h('button', { class: 'btn', type: 'button', onclick: openSeats }, 'Change')),
      ...(skyPanel ? [skyPanel] : []),
      ...(opts.extra ? [opts.extra] : []),
      h('div', { class: 'go' }, go, again),
      h('div', { class: 'foot' }, h('span', {}, 'Drag to look round'), opts.report ? h('button', { class: 'btn', type: 'button', 'data-report': '', onclick: () => opts.report?.() }, 'Report a problem') : null, h('button', { class: 'btn', type: 'button', onclick: () => opts.credits() }, '© OpenStreetMap contributors'))),
    sheetEl, skySheet, ...(picker ? [picker.sheet] : []));
  return {
    el, board,
    show() { el.classList.remove('gone'); el.removeAttribute('inert'); },
    hide() { el.classList.add('gone'); el.setAttribute('inert', ''); closeSeats(); closeSky(); picker?.close(); },
    setSky(w: string) { skyWords.textContent = w; },
    setWhen(w: string) { whenLine.textContent = w; },
    setDailyCount(n: number) { picker?.setDailyCount(n); },
    setResume(on: boolean) { go.textContent = on ? 'Continue journey' : 'Start journey'; again.hidden = !on; },
    setSeat(s: SeatPref) { seat = { ...s }; words.textContent = seatWords(seat, decks, bestWords); best.set(s.best === false ? 'no' : 'yes'); place.set(s.aisle ? 'aisle' : 'window'); facing.set(s.facing); side.set(s.side); table.set(s.table ? 'yes' : 'no'); deck.set(s.deck); },
    setTrip(get: PickerData | (() => PickerData)) {
      if (!picker) return;
      // (mid-way through something on the sheet, an undo offered or a name being typed: once it's closed, from the data then)
      if (picker.sheet.querySelector('.pk-undo, .pk-rename') && !picker.sheet.classList.contains('gone')) {
        const sheetNow = picker.sheet, self = this;
        const mo = new MutationObserver(() => { if (sheetNow.classList.contains('gone')) { mo.disconnect(); self.setTrip(get); } });
        mo.observe(sheetNow, { attributes: true, attributeFilter: ['class'] });
        return;
      }
      const d = typeof get === 'function' ? get() : get;
      // (where the sheet was, its tab, the From a To sheet is from, and the search typed so far, carry over)
      const was = picker, at = was.at();
      const q = (was.sheet.querySelector('input[type="search"]') as HTMLInputElement | null)?.value ?? '';
      picker = buildPicker(d);
      journey.replaceChildren(...(picker.daily ? [picker.daily] : []), picker.el);
      was.sheet.replaceWith(picker.sheet);
      if (!at) return;
      picker.open(at.which, at);
      const input = picker.sheet.querySelector('input[type="search"]') as HTMLInputElement | null;
      if (input && q) { input.value = q; input.dispatchEvent(new Event('input')); }
    },
    setDecks(two: boolean) { decks = two ? 2 : 1; deckRow.hidden = !two; words.textContent = seatWords(seat, decks, bestWords); },
    setBest(w: string | null) { bestWords = w; bestRow.hidden = !w; words.textContent = seatWords(seat, decks, bestWords); },
  };
}
