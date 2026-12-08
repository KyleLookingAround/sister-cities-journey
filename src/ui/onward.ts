// A journey that goes on (docs/DESIGN.md, R14): when the passenger has arrived and stepped off, they stay on the
// platform in first person while the station carries on round them, and this small card sits where the departures
// board does (the HUD's corner, never over the view): where and when they arrived and how it went, the station's next
// trains out (time, where to, platform), and two ways on: Somewhere else (the picker from here) and Ride again. A
// departure tapped is a journey on that very train, leaving at its own time. The rows come from the network
// (src/app/network.ts nextTrainsOut) and are refreshed by the page on a timer as the clock moves, not every frame.
import { h } from './dom.ts';
import './styles/onward.css';

export interface OnwardRow { dep: string; headsign: string; platform: string | null; key: string }

export interface OnwardCard {
  el: HTMLElement;
  /** Where and when they arrived, and how the ride went. */
  set(place: string, time: string, line: string): void;
  /** The next trains out, soonest first (none: a line saying so). */
  rows(list: OnwardRow[]): void;
}

export function onwardCard(on: { go(key: string): void; elsewhere(): void; again(): void }): OnwardCard {
  const where = h('div', { class: 'ow-at' }), how = h('div', { class: 'ow-how' });
  const list = h('div', { class: 'list', role: 'list', 'aria-label': 'Next trains from here' });
  const el = h('section', { class: 'onward board mini', 'aria-label': 'Arrived' },
    h('div', { class: 'label' }, 'Arrived'), where, how,
    h('div', { class: 'label next' }, 'Next trains from here'), list,
    h('div', { class: 'ways' },
      h('button', { class: 'btn', type: 'button', onclick: () => on.elsewhere() }, 'Somewhere else'),
      h('button', { class: 'btn', type: 'button', onclick: () => on.again() }, 'Ride again')));
  let shown = '';
  return {
    el,
    set(place, time, line) { where.textContent = `${place} · ${time}`; how.textContent = line; },
    rows(rows) {
      // (made again only when the trains shown change, so a row being tapped isn't swapped under the finger)
      const key = rows.map(r => r.key + r.dep + (r.platform ?? '')).join('|'); if (key === shown) return; shown = key;
      if (!rows.length) { list.replaceChildren(h('div', { class: 'none' }, 'No more trains from here for now.')); return; }
      list.replaceChildren(...rows.map(r => h('button', { class: 'dep', type: 'button', role: 'listitem', onclick: () => on.go(r.key) },
        h('span', { class: 't' }, r.dep), h('span', { class: 'dest' }, r.headsign), h('span', { class: 'st' }, r.platform ? `Plat ${r.platform}` : ''))));
    },
  };
}
