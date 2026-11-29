// The What's new card: the newest entry's lines, More for the older ones, Close. Opened by the page on a newer entry
// (src/app/whatsnew.ts) and from the settings at any time. Same manners as the other sheets (src/ui/overlay.ts).
import { ENTRIES, markSeen } from '../app/whatsnew.ts';
import { h } from './dom.ts';
import { overlay, closeButton, type Overlay } from './overlay.ts';

const dayOf = (iso: string) => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

export function buildWhatsNew(): Overlay {
  let o!: Overlay;
  const group = (e: (typeof ENTRIES)[number], older: boolean) => h('section', { class: older ? 'wn-entry older' : 'wn-entry' },
    h('div', { class: 'wn-date' }, dayOf(e.date)), h('ul', {}, ...e.items.map(t => h('li', {}, t))));
  const [first, ...rest] = ENTRIES;
  const older = h('div', { class: 'wn-older', hidden: true }, ...rest.map(e => group(e, true)));
  const more = h('button', { class: 'btn', type: 'button', onclick: () => { older.hidden = !older.hidden; more.textContent = older.hidden ? 'More' : 'Less'; } }, 'More');
  if (!rest.length) more.hidden = true;
  const done = h('button', { class: 'btn primary', type: 'button', onclick: () => o.close() }, 'Close');
  const body = h('div', { class: 'panel wn' }, closeButton(() => o), h('h3', {}, "What's new"),
    first ? group(first, false) : null, older, h('div', { class: 'wn-actions' }, more, done));
  o = overlay("What's new", body, 'whatsnew');
  o.onClose = () => markSeen();
  return o;
}
