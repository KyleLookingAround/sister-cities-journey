// Your ticket: an orange-and-cream National Rail card ticket, the Off-Peak Day Single from Stockport to Manchester
// Stations, route Any Permitted, laid out as the real ones are (the printed labels in the card's colour, the details in
// black capitals). Tap the ticket button to look at it. When the guard asks, the sheet offers it to them: tap the card
// (or Show ticket) and it's clipped, a notch in the edge and the guard's stamp in ink. The price is texture, as on a
// real ticket: the illustrative off-peak fare, not a score.
import { h, text } from './dom.ts';
import { sheet, type Sheet } from './sheet.ts';

export interface TicketInfo { from: string; to: string; date: string; number: string; price: string }
export interface Ticket extends Sheet {
  /** The guard is at the row asking (true) or has gone (false). */
  asking(on: boolean, words: string): void;
  /** Clipped: by whom (their operator's short code), at what clock; animate the stamp landing. */
  stamp(code: string, hm: string, animate: boolean): void;
  /** Back to an unclipped ticket for a new journey. */
  reset(info: TicketInfo): void;
  /** Called when the player shows the ticket to the guard. */
  onShow?: () => void;
  readonly checked: boolean;
}

/** "28-NOV-26" from an ISO date. */
export function ticketDate(iso: string): string {
  const d = new Date(iso + 'T12:00:00Z');
  return `${String(d.getUTCDate()).padStart(2, '0')}-${d.toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' }).toUpperCase().slice(0, 3)}-${String(d.getUTCFullYear()).slice(2)}`;
}

export function buildTicket(info: TicketInfo, share?: () => string): Ticket {
  const f = (k: string, v: HTMLElement | string, cls = '') => h('div', { class: `f ${cls}`.trim() }, h('span', { class: 'k' }, k), typeof v === 'string' ? h('span', { class: 'v' }, v) : v);
  const from = h('span', { class: 'v' }), to = h('span', { class: 'v' }), date = h('span', { class: 'v' }), until = h('span', { class: 'v' }), num = h('span', { class: 'v' }), price = h('span', { class: 'v' });
  const stampEl = h('div', { class: 'stamp', hidden: true, 'aria-hidden': 'true' }, h('b', {}, ''), h('span', {}, ''));
  const notch = h('div', { class: 'notch', hidden: true, 'aria-hidden': 'true' });
  const card = h('button', { class: 'rail-ticket', type: 'button', 'aria-label': 'Your ticket' },
    h('div', { class: 'band top' }),
    h('div', { class: 'cells' },
      f('Class', 'STD', 'cls'), f('Ticket type', 'OFF-PEAK DAY SINGLE', 'type'), f('Adult', 'ONE', 'adult'), f('Child', 'NIL', 'child'),
      f('Start date', date, 'sdate'), f('Number', num, 'num'),
      f('From', from, 'from'), f('Valid until', until, 'until'),
      f('To', to, 'to'), f('Price', price, 'price'),
      f('Route', 'ANY PERMITTED', 'route'), h('div', { class: 'f small' }, h('span', { class: 'v' }, 'OFF-PEAK · NOT TRANSFERABLE'))),
    h('div', { class: 'band bottom' }), notch, stampEl);
  const words = h('p', { class: 'words', hidden: true }), hint = h('p', { class: 'hint' });
  const show = h('button', { class: 'btn primary', type: 'button', hidden: true }, 'Show ticket');
  // "Share this journey": the system's share sheet where there is one, else the address copied, said in a line
  const shared = h('p', { class: 'hint shared', role: 'status' });
  const shareBtn = h('button', { class: 'btn share', type: 'button', hidden: !share }, 'Share this journey');
  shareBtn.addEventListener('click', () => { void (async () => {
    const url = share!(), nav = navigator as Navigator & { share?: (d: { title?: string; url: string }) => Promise<void> };
    try {
      if (nav.share) { await nav.share({ title: `${info.from} to ${info.to}`, url }); return; }
      await navigator.clipboard.writeText(url); text(shared, 'Link copied');
    } catch (e) { if ((e as Error)?.name !== 'AbortError') text(shared, url); }
  })(); });
  const o = sheet({ label: 'Ticket', cls: 'for-ticket', panel: 'ticket-sheet', bare: true }, words, card, hint, show, shareBtn, shared) as Ticket;
  let asking = false, checked = false;
  const setHint = () => text(hint, asking ? 'Tap your ticket to show it' : checked ? '' : 'Tap to put it away');
  const fill = (t: TicketInfo) => { text(from, t.from.toUpperCase()); text(to, t.to.toUpperCase()); text(date, ticketDate(t.date)); text(until, ticketDate(t.date)); text(num, t.number); text(price, t.price); };
  const offer = () => { if (asking && !checked) o.onShow?.(); else o.close(); };
  card.addEventListener('click', offer); show.addEventListener('click', offer);
  Object.defineProperty(o, 'checked', { get: () => checked });
  o.asking = (on, said) => { asking = on && !checked; words.hidden = !asking; text(words, said); show.hidden = !asking; card.classList.toggle('offered', asking); setHint(); };
  o.stamp = (code, hm, animate) => {
    checked = true; asking = false; words.hidden = true; show.hidden = true; card.classList.remove('offered');
    notch.hidden = false; stampEl.hidden = false;
    text(stampEl.firstElementChild!, code); text(stampEl.lastElementChild!, `${hm} ${ticketDate(info.date).slice(0, 6).replace('-', '')}`);
    stampEl.classList.toggle('land', animate);
    text(hint, `Checked at ${hm}`);
  };
  o.reset = t => { text(shared, ''); info = t; checked = false; asking = false; notch.hidden = true; stampEl.hidden = true; words.hidden = true; show.hidden = true; card.classList.remove('offered'); fill(t); setHint(); };
  o.reset(info);
  return o;
}
