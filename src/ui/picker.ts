// The journey on the start screen (docs/DESIGN.md, Choosing a journey): From and To as two big fields with a swap
// between them and the journey in a few words under them; a tap opens a full-height sheet to find a station: a
// search box (any accents or case, local and other names), then the recent journeys and stations, the suggested
// journeys, and every station grouped by country and region, its trains' destinations as a quiet second line. To
// offers only the places reachable from From, and says so of the others when searched for. Choosing commits at once
// (the page loads that journey); closing the sheet changes nothing. The fields show only the journey loaded, so
// they can't drift from the title. A listbox under a combobox: arrows move, Enter picks, Escape closes, and focus
// goes back to the field.
import type { Station } from '../sim/stations.ts';
import { grouped, search } from '../sim/stations.ts';
import { h, ICON } from './dom.ts';
import './styles/picker.css';

export interface Journey { from: string; to: string }
export interface Suggested extends Journey { name: string; blurb: string }

/** What the picker needs: the journey loaded, the stations, which can start and where each can reach, the journey's
 *  words, the suggested and recent journeys, and what to do with a choice. */
export interface PickerData extends Journey {
  stations: Station[];
  starts: string[];
  destinations(from: string): string[];
  line(from: string, to: string): string;
  suggestions: Suggested[];
  recent: Journey[];
  change(from: string, to: string): void;
}

export interface Picker { el: HTMLElement; sheet: HTMLElement; close(): void; open(which: 'from' | 'to'): void }

const MAX = 150;   // options drawn at once; more come with "Show more" (or a narrower search)
const SWAP = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 4v15M4.5 15.5 8 19l3.5-3.5M16 20V5M12.5 8.5 16 5l3.5 3.5"/></svg>';

/** A country's name in UK English, from its code (the browser's own list), else the code. */
const names = (() => { try { return new Intl.DisplayNames(['en-GB'], { type: 'region' }); } catch { return null; } })();
export const countryName = (cc: string): string => { if (!cc) return 'Elsewhere'; try { return names?.of(cc) ?? cc; } catch { return cc; } };
/** A country's flag, from its code's letters (regional indicators). */
const flag = (cc: string): string => (/^[A-Z]{2}$/.test(cc) ? String.fromCodePoint(...[...cc].map(c => 0x1f1e6 + c.charCodeAt(0) - 65)) : '');

let uid = 0;

export function buildPicker(d: PickerData): Picker {
  const byId = new Map(d.stations.map(s => [s.id, s]));
  const nameOf = (id: string) => byId.get(id)?.name ?? id;
  const startSet = new Set(d.starts);
  const field = (which: 'from' | 'to') => {
    const s = byId.get(d[which]);
    return h('button', { class: 'pick-field', type: 'button', 'data-pick': which, 'aria-haspopup': 'dialog', 'aria-label': `${which === 'from' ? 'From' : 'To'}: ${nameOf(d[which])}. Change`, onclick: () => open(which) },
      h('span', { class: 'label' }, which === 'from' ? 'From' : 'To'),
      h('span', { class: 'pick-name' }, h('b', {}, nameOf(d[which])), h('small', {}, s ? s.regionName : '')));
  };
  const fromBtn = field('from'), toBtn = field('to');
  const canSwap = startSet.has(d.to) && d.destinations(d.to).includes(d.from);
  const swap = h('button', { class: 'btn icon swap', type: 'button', 'aria-label': canSwap ? 'Swap From and To' : `No train from ${nameOf(d.to)} to ${nameOf(d.from)} yet`, title: canSwap ? 'Swap' : `No train from ${nameOf(d.to)} to ${nameOf(d.from)} yet`, html: SWAP, ...(canSwap ? {} : { disabled: true }), onclick: () => d.change(d.to, d.from) });
  const words = d.line(d.from, d.to);
  const el = h('div', { class: 'panel trip', role: 'group', 'aria-label': 'Your journey' }, fromBtn, swap, toBtn, h('p', { class: 'trip-line' }, words));

  // ---- the sheet ----
  const id = `pk${++uid}`;
  const title = h('h3', { id: `${id}-t` }, 'From'), sub = h('p', { class: 'pk-sub' });
  const closeBtn = h('button', { class: 'btn icon', type: 'button', 'aria-label': 'Close', html: ICON.close, onclick: () => close() });
  const input = h('input', { type: 'search', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': `${id}-l`, 'aria-autocomplete': 'list', 'aria-label': 'Search stations', placeholder: 'Search stations', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'go' }) as HTMLInputElement;
  const cards = h('div', { class: 'pk-ideas', role: 'group', 'aria-label': 'Suggested journeys' });
  const list = h('div', { class: 'pk-list', id: `${id}-l`, role: 'listbox', 'aria-labelledby': `${id}-t` });
  const status = h('p', { class: 'pk-status', 'aria-live': 'polite' });
  const more = h('button', { class: 'btn pk-more', type: 'button', hidden: true, onclick: () => { limit += 300; render(); } }, 'Show more');
  const sheet = h('div', { class: 'sheet picker gone', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': `${id}-t`, inert: true, 'data-picker': '' },
    h('div', { class: 'panel' },
      h('div', { class: 'pk-top' }, h('div', { class: 'pk-title' }, title, sub), closeBtn),
      h('div', { class: 'pk-search' }, input),
      h('div', { class: 'pk-scroll' }, cards, list, more, status)));

  let which: 'from' | 'to' = 'from', from = d.from, limit = MAX, opener: HTMLElement = fromBtn;
  let opts: HTMLElement[] = [], active = -1;

  const choose = (o: HTMLElement) => {
    if (o.getAttribute('aria-disabled') === 'true') return;
    const j = o.dataset.journey;
    if (j) { const [a, b] = j.split('>'); d.change(a!, b!); return; }
    const pick = o.dataset.id!;
    if (which === 'to') { if (from === d.from && pick === d.to) { close(); return; } d.change(from, pick); return; }
    if (pick === d.from) { close(); return; }
    // a new start: on to the same destination where it can get there, else choose where to
    if (pick !== d.to && d.destinations(pick).includes(d.to)) { d.change(pick, d.to); return; }
    show('to', pick);
  };
  const setActive = (i: number) => {
    opts[active]?.classList.remove('active');
    active = i; const o = opts[i];
    if (o) { o.classList.add('active'); input.setAttribute('aria-activedescendant', o.id); o.scrollIntoView({ block: 'nearest' }); } else input.removeAttribute('aria-activedescendant');
  };
  const option = (s: Station, extra: { disabled?: string; journey?: Journey } = {}) => {
    const j = extra.journey, chosen = !j && s.id === (which === 'from' ? d.from : from === d.from ? d.to : '');
    const name = j ? `${nameOf(j.from)} → ${nameOf(j.to)}` : s.name;
    const second = extra.disabled ?? (j ? d.line(j.from, j.to) : s.to.length ? `To ${s.to.slice(0, 3).join(' · ')}` : s.regionName);
    const o = h('div', { class: 'pk-opt', role: 'option', id: `${id}-o${opts.length}`, 'aria-selected': String(chosen), ...(j ? { 'data-journey': `${j.from}>${j.to}` } : { 'data-id': s.id }), ...(extra.disabled ? { 'aria-disabled': 'true' } : {}) },
      h('span', { class: 'pk-name' }, name), h('span', { class: 'pk-line' }, second));
    o.addEventListener('click', () => choose(o));
    opts.push(o); return o;
  };
  const group = (label: string, kids: HTMLElement[], cls = '') => {
    const gid = `${id}-g${opts.length}-${list.childElementCount}`;
    return h('div', { role: 'group', 'aria-labelledby': gid, class: 'pk-group' }, h('div', { class: `pk-head ${cls}`, id: gid, role: 'presentation' }, label), ...kids);
  };

  function render(): void {
    opts = []; active = -1; input.removeAttribute('aria-activedescendant');
    const q = input.value.trim(), can = new Set(which === 'from' ? d.starts : d.destinations(from));
    const pool = d.stations.filter(s => can.has(s.id) && s.id !== (which === 'to' ? from : ''));
    const kids: HTMLElement[] = [];
    let shown = 0, total = 0;
    const take = (ss: Station[]) => { total += ss.length; const room = Math.max(0, limit - shown), out = ss.slice(0, room); shown += out.length; return out; };
    if (q) {
      const hits = take(search(pool, q, countryName)).map(s => option(s));
      if (hits.length) kids.push(group('Stations', hits));
      // what was searched for but can't be chosen here, and why
      const not = search(d.stations.filter(s => !can.has(s.id) && s.id !== from), q, countryName).slice(0, 8)
        .map(s => option(s, { disabled: which === 'from' ? 'No trains start here yet' : `No train from ${nameOf(from)} yet` }));
      if (not.length) kids.push(group(which === 'from' ? 'Not a start yet' : `Not reachable from ${nameOf(from)}`, not, 'quiet'));
      status.textContent = hits.length ? `${total} station${total === 1 ? '' : 's'}` : not.length ? '' : `No station called “${q}” yet`;
    } else {
      // recent journeys (From) and recent stations, then every station by country and region
      const seen = new Set<string>();
      if (which === 'from') {
        const rj = d.recent.filter(r => !(r.from === d.from && r.to === d.to) && startSet.has(r.from) && d.destinations(r.from).includes(r.to) && byId.has(r.from)).slice(0, 3);
        if (rj.length) kids.push(group('Recent journeys', rj.map(r => option(byId.get(r.from)!, { journey: r }))));
      }
      const rs = [...new Set(d.recent.flatMap(r => [r.from, r.to]))].filter(x => can.has(x) && x !== (which === 'to' ? from : '')).slice(0, 4);
      if (rs.length) { kids.push(group('Recent stations', rs.map(x => option(byId.get(x)!)))); rs.forEach(x => seen.add(x)); }
      const here = byId.get(which === 'to' ? from : d.from);
      for (const c of grouped(pool, countryName, here ? { country: here.country, region: here.region } : undefined)) {
        for (const r of c.regions) {
          const ss = take(r.stations); if (!ss.length) continue;
          kids.push(group(`${flag(c.country)} ${countryName(c.country)} · ${r.name}`.trim(), ss.map(s => option(s))));
        }
      }
      status.textContent = '';
    }
    more.hidden = shown >= total;
    list.replaceChildren(...kids);
    cards.hidden = !!q || which !== 'from' || !cards.childElementCount;
  }

  const ideaCards = () => d.suggestions.filter(s => !(s.from === d.from && s.to === d.to)).slice(0, 6).map(s =>
    h('button', { class: 'pk-card', type: 'button', 'data-suggest': `${s.from}>${s.to}`, onclick: () => d.change(s.from, s.to) },
      h('b', {}, s.name), h('span', {}, `${nameOf(s.from)} → ${nameOf(s.to)}`)));
  cards.replaceChildren(...ideaCards());

  function show(w: 'from' | 'to', start = d.from): void {
    which = w; from = start; limit = MAX; input.value = '';
    title.textContent = w === 'from' ? 'From' : 'To';
    sub.textContent = w === 'from' ? 'Where does your journey start?' : `From ${nameOf(from)}`;
    input.placeholder = w === 'from' ? 'Search stations' : `Search stations from ${nameOf(from)}`;
    render();
    sheet.classList.remove('gone'); sheet.removeAttribute('inert');
    list.scrollTop = 0; sheet.querySelector('.pk-scroll')!.scrollTop = 0;
    input.focus();
  }
  function open(w: 'from' | 'to'): void { opener = w === 'from' ? fromBtn : toBtn; show(w); }
  function close(): void {
    if (sheet.classList.contains('gone')) return;
    sheet.classList.add('gone'); sheet.setAttribute('inert', '');
    opener.focus({ preventScroll: true });
  }

  input.addEventListener('input', () => { limit = MAX; render(); });
  input.addEventListener('keydown', e => {
    const step = (k: number) => { if (!opts.length) return; let i = active; for (let n = 0; n < opts.length; n++) { i = (i + k + opts.length) % opts.length; if (opts[i]!.getAttribute('aria-disabled') !== 'true') break; } setActive(i); };
    if (e.key === 'ArrowDown') { e.preventDefault(); step(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); step(-1); }
    else if (e.key === 'Enter') { e.preventDefault(); const o = opts[active] ?? (input.value.trim() ? opts.find(x => x.getAttribute('aria-disabled') !== 'true') : undefined); if (o) choose(o); }
  });
  sheet.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (e.key !== 'Tab') return;
    // keep focus in the sheet
    const f = [...sheet.querySelectorAll<HTMLElement>('button:not([disabled]):not([hidden]),input')].filter(x => x.offsetParent !== null);
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
  });
  sheet.addEventListener('click', e => { if (e.target === sheet) close(); });
  return { el, sheet, close, open };
}
