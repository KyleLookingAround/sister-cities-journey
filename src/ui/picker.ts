// The journey on the start screen (docs/DESIGN.md, Choosing a journey): From and To as two big fields with a swap
// between them, the journey in a few words under them and a Save; a tap opens a full-height sheet. From has three
// tabs at its top: Saved (the journeys saved, to go, rename or remove, and the recent ones, to save), Iconic (the
// curated journeys the network can plan, as cards) and All stations (search by any name whatever the accents or case,
// recent stations, then every station by country and region); country chips (and built in detail or outline, where
// both are offered) filter every tab, combine with the search, and are remembered on the device. To offers only
// the places reachable from From, and says so of the others when searched for. Choosing commits at once (the page
// loads that journey); closing changes nothing. The fields show only the journey loaded, so they can't drift from the
// title. The stations are a listbox under a combobox (arrows, Enter); the tabs a tablist (arrows); Escape closes and
// focus goes back to the field.
import type { Station } from '../sim/stations.ts';
import type { Streak } from '../sim/daily.ts';
import { fold, grouped, search } from '../sim/stations.ts';
import { h, ICON } from './dom.ts';
import './styles/picker.css';

/** A station's city lines in a word or two before where its trains go: a tram or metro stop, or a station they call at. */
const modeWords = (s: Station): string => !s.modes.length ? '' : s.stop ? (s.modes.includes('metro') ? 'Metro · ' : s.modes.includes('tram') ? 'Tram · ' : s.modes.includes('ferry') ? 'Ferry · ' : s.modes.includes('suspended') ? 'Schwebebahn · ' : 'Bus · ') : s.modes.includes('metro') ? 'Trains and metro · ' : s.modes.includes('tram') ? 'Trains and trams · ' : s.modes.includes('ferry') ? 'Trains and ferries · ' : s.modes.includes('suspended') ? 'Trains and the Schwebebahn · ' : 'Trains and buses · ';

export interface Journey { from: string; to: string }
export interface SavedJourney extends Journey { name: string }
export interface IconicJourney extends Journey { name: string; why: string; country: string; tags: string[] }
export type Tier = 'all' | 'detail' | 'outline';

/** What the picker needs: the journey loaded, the stations, which can start and where each can reach, the journey's
 *  words, the iconic, saved and recent journeys, the filters, and what to do with a choice or a change to them. */
export interface PickerData extends Journey {
  stations: Station[];
  starts: string[];
  destinations(from: string): string[];
  line(from: string, to: string): string;
  iconic: IconicJourney[];
  saved: SavedJourney[];
  recent: Journey[];
  countries: string[]; tier: Tier;
  /** Today's journey, the same for everyone (src/sim/daily.ts), and this device's streak on it. */
  daily: (IconicJourney & { streak: Streak }) | null;
  change(from: string, to: string): void;
  keep(saved: SavedJourney[]): void;
  filter(countries: string[], tier: Tier): void;
}

export interface Picker {
  el: HTMLElement; sheet: HTMLElement; close(): void;
  /** Open From or To; `at` puts it back where another picker was (its tab, and the From a To sheet is from). */
  open(which: 'from' | 'to', at?: PickerAt): void;
  /** Where the sheet is: null when closed. */
  at(): PickerAt | null;
  /** The Daily card for the start screen (null when there's no Daily journey), and how many others are on it (With
   *  others, signed in; -1 for no count). */
  daily: HTMLElement | null; setDailyCount(n: number): void;
}
type Tab = 'saved' | 'iconic' | 'stations';
export interface PickerAt { which: 'from' | 'to'; tab: Tab; from: string }

const MAX = 150;   // station rows drawn at once; more come with "Show more" (or a narrower search or filter)
const svg = (body: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const SWAP = svg('<path d="M8 4v15M4.5 15.5 8 19l3.5-3.5M16 20V5M12.5 8.5 16 5l3.5 3.5"/>');
const STAR = svg('<path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9Z"/>');
const PEN = svg('<path d="M4 20h4L19 9l-4-4L4 16Z"/><path d="m13.5 6.5 4 4"/>');

/** A country's name in UK English, from its code (the browser's own list), else the code. */
const names = (() => { try { return new Intl.DisplayNames(['en-GB'], { type: 'region' }); } catch { return null; } })();
export const countryName = (cc: string): string => { if (!cc) return 'Elsewhere'; try { return names?.of(cc) ?? cc; } catch { return cc; } };
/** A country's flag, from its code's letters (regional indicators). */
const flag = (cc: string): string => (/^[A-Z]{2}$/.test(cc) ? String.fromCodePoint(...[...cc].map(c => 0x1f1e6 + c.charCodeAt(0) - 65)) : '');
const same = (a: Journey, b: Journey) => a.from === b.from && a.to === b.to;

let uid = 0;

export function buildPicker(d: PickerData): Picker {
  const byId = new Map(d.stations.map(s => [s.id, s]));
  const nameOf = (id: string) => byId.get(id)?.name ?? id;
  const startSet = new Set(d.starts);
  const reach = new Map<string, Set<string>>();
  const reachable = (from: string) => { let r = reach.get(from); if (!r) { r = new Set(d.destinations(from)); reach.set(from, r); } return r; };
  const plannable = (j: Journey) => startSet.has(j.from) && reachable(j.from).has(j.to) && byId.has(j.from) && byId.has(j.to);
  let saved = d.saved.filter(plannable), countries = new Set(d.countries), tier: Tier = d.tier;
  const isSaved = (j: Journey) => saved.some(s => same(s, j));
  const keep = () => d.keep(saved);

  // ---- the trip panel ----
  const field = (which: 'from' | 'to') => {
    const s = byId.get(d[which]);
    // (the button's name starts with what it shows, as a screen reader and a voice command both need: "From Stockport …. Change")
    const shown = [which === 'from' ? 'From' : 'To', nameOf(d[which]), s ? s.regionName : ''].filter(Boolean).join(' ');
    return h('button', { class: 'pick-field', type: 'button', 'data-pick': which, 'aria-haspopup': 'dialog', 'aria-label': `${shown}. Change`, onclick: () => open(which) },
      h('span', { class: 'label' }, which === 'from' ? 'From' : 'To'),
      h('span', { class: 'pick-name' }, h('b', {}, nameOf(d[which])), h('small', {}, s ? s.regionName : '')));
  };
  const fromBtn = field('from'), toBtn = field('to');
  const canSwap = startSet.has(d.to) && reachable(d.to).has(d.from);
  const back = `No train from ${nameOf(d.to)} to ${nameOf(d.from)} yet`;
  const swap = h('button', { class: 'btn icon swap', type: 'button', 'aria-label': canSwap ? 'Swap From and To' : back, title: canSwap ? 'Swap' : back, html: SWAP, ...(canSwap ? {} : { disabled: true }), onclick: () => d.change(d.to, d.from) });
  const here: Journey = { from: d.from, to: d.to };
  const star = h('button', { class: 'btn save', type: 'button', 'data-save': '' });
  const markStar = () => { const on = isSaved(here); star.setAttribute('aria-pressed', String(on)); star.innerHTML = `${STAR}<span>${on ? 'Saved' : 'Save'}</span>`; star.setAttribute('aria-label', on ? 'Saved: remove from saved journeys' : 'Save this journey'); };
  star.addEventListener('click', () => { toggleSave(here); markStar(); });
  markStar();
  const el = h('div', { class: 'panel trip', role: 'group', 'aria-label': 'Your journey' }, fromBtn, swap, toBtn, h('p', { class: 'trip-line' }, d.line(d.from, d.to)), star);
  function toggleSave(j: Journey): void {
    saved = isSaved(j) ? saved.filter(s => !same(s, j)) : [{ ...j, name: `${nameOf(j.from)} to ${nameOf(j.to)}` }, ...saved];
    keep(); if (same(j, here)) markStar();
  }

  // ---- the Daily journey: a card on the start screen and at the top of From ----
  const dj = d.daily, onIt = !!dj && same(dj, here);
  const counts: HTMLElement[] = [];
  const dailyCard = (where: string) => {
    if (!dj) return null;
    const st = dj.streak, words = st.current > 0 ? `${st.current}-day streak${st.longest > st.current ? ` · longest ${st.longest}` : ''}` : st.longest > 1 ? `Longest streak ${st.longest} days` : '';
    const count = h('span', { class: 'daily-count', hidden: true }); counts.push(count);
    const meta = h('span', { class: 'daily-meta' }, ...(st.today ? [h('span', {}, '✓ Ridden today')] : []), ...(words ? [h('span', { 'data-streak': '' }, words)] : []), count);
    const kids = [h('span', { class: 'label' }, onIt ? 'Today\'s journey · you\'re on it' : 'Today\'s journey'), h('b', {}, `${flag(dj.country)} ${dj.name}`.trim()), h('span', { class: 'daily-why' }, dj.why), meta];
    return onIt ? h('div', { class: `daily ${where} here`, 'data-daily': '' }, ...kids)
      // (no label of its own: what the card shows is its name)
      : h('button', { class: `daily ${where}`, type: 'button', 'data-daily': '', onclick: () => d.change(dj.from, dj.to) }, ...kids);
  };
  const dailyStart = dailyCard('on-start'), dailySheet = dailyCard('in-sheet');
  const setDailyCount = (n: number) => { for (const c of counts) { c.hidden = n < 0; c.textContent = n < 0 ? '' : n === 0 ? 'No one else on it just now' : `${n} other${n === 1 ? '' : 's'} on it now`; } };

  // ---- the sheet ----
  const id = `pk${++uid}`;
  const title = h('h3', { id: `${id}-t` }, 'From'), sub = h('p', { class: 'pk-sub' });
  const closeBtn = h('button', { class: 'btn icon', type: 'button', 'aria-label': 'Close', html: ICON.close, onclick: () => close() });
  const TABS: [Tab, string][] = [['saved', 'Saved'], ['iconic', 'Iconic'], ['stations', 'All stations']];
  const tabBtns = TABS.map(([t, label]) => h('button', { class: 'pk-tab', type: 'button', role: 'tab', id: `${id}-tab-${t}`, 'aria-controls': `${id}-p`, 'data-tab': t, onclick: () => { setTab(t); tabBtn(t).focus(); } }, label));
  const tabBtn = (t: Tab) => tabBtns[TABS.findIndex(([x]) => x === t)]!;
  const tabs = h('div', { class: 'pk-tabs', role: 'tablist', 'aria-label': 'Choose from' }, ...tabBtns);
  const input = h('input', { type: 'search', 'aria-label': 'Search stations', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'go' }) as HTMLInputElement;
  const chips = h('div', { class: 'pk-chips', role: 'group', 'aria-label': 'Filters' });
  const list = h('div', { class: 'pk-list', id: `${id}-l` });
  const status = h('p', { class: 'pk-status', 'aria-live': 'polite' });
  const more = h('button', { class: 'btn pk-more', type: 'button', hidden: true, onclick: () => { limit += 300; render(); } }, 'Show more');
  const panel = h('div', { class: 'pk-scroll', id: `${id}-p` }, list, more, status);
  const sheet = h('div', { class: 'sheet picker gone', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': `${id}-t`, inert: true, 'data-picker': '' },
    h('div', { class: 'panel' },
      h('div', { class: 'pk-top' }, h('div', { class: 'pk-title' }, title, sub), closeBtn),
      ...(dailySheet ? [dailySheet] : []), tabs, h('div', { class: 'pk-search' }, input), chips, panel));

  let which: 'from' | 'to' = 'from', from = d.from, limit = MAX, opener: HTMLElement = fromBtn, tab: Tab = 'stations';
  let opts: HTMLElement[] = [], active = -1, renaming: SavedJourney | null = null, undo: { list: SavedJourney[]; timer: number } | null = null;

  // the filters: by country (none chosen: every one) and built in detail or outline (where a tab has both)
  const inCountry = (cc: string) => !countries.size || countries.has(cc);
  const inTier = (s?: Station) => tier === 'all' || !s || s.detail === (tier === 'detail');
  const shownJourney = (j: Journey) => { const a = byId.get(j.from), b = byId.get(j.to); return (inCountry(a?.country ?? '') || inCountry(b?.country ?? '')) && inTier(a) && inTier(b); };
  function drawChips(pool: Station[]): void {
    // the countries chosen show even where this tab has none of their stations, so a filter can always be cleared
    const ccs = [...new Set([...pool.map(s => s.country), ...countries])].sort((a, b) => countryName(a).localeCompare(countryName(b)));
    // the tier chips only where the tab has both kinds of station (or one is chosen)
    const tiers = tier !== 'all' || (pool.some(s => s.detail) && pool.some(s => !s.detail));
    const chip = (label: string, on: boolean, attrs: Record<string, string>, act: () => void) =>
      h('button', { class: 'pk-chip', type: 'button', 'aria-pressed': String(on), ...attrs, onclick: () => { act(); d.filter([...countries], tier); render(); } }, label);
    const kids: HTMLElement[] = [];
    if (ccs.length > 1 || countries.size) {
      kids.push(chip('All countries', !countries.size, { 'data-country': '' }, () => countries.clear()));
      for (const cc of ccs) kids.push(chip(`${flag(cc)} ${countryName(cc)}`.trim(), countries.has(cc), { 'data-country': cc, title: countryName(cc) }, () => { if (countries.has(cc)) countries.delete(cc); else countries.add(cc); }));
    }
    if (tiers) for (const [t, label] of [['detail', 'In detail'], ['outline', 'Outline']] as [Tier, string][]) kids.push(chip(label, tier === t, { 'data-tier': t }, () => { tier = tier === t ? 'all' : t; }));
    chips.replaceChildren(...kids); chips.hidden = !kids.length;
  }

  // ---- choosing ----
  const go = (j: Journey) => { if (same(j, here)) close(); else d.change(j.from, j.to); };
  const choose = (o: HTMLElement) => {
    if (o.getAttribute('aria-disabled') === 'true') return;
    const pick = o.dataset.id!;
    if (which === 'to') { go({ from, to: pick }); return; }
    if (pick === d.from) { close(); return; }
    // a new start: on to the same destination where it can get there, else choose where to
    if (pick !== d.to && reachable(pick).has(d.to)) { d.change(pick, d.to); return; }
    show('to', pick);
  };
  const setActive = (i: number) => {
    opts[active]?.classList.remove('active');
    active = i; const o = opts[i];
    if (o) { o.classList.add('active'); input.setAttribute('aria-activedescendant', o.id); o.scrollIntoView({ block: 'nearest' }); } else input.removeAttribute('aria-activedescendant');
  };
  const option = (s: Station, disabled?: string) => {
    const chosen = s.id === (which === 'from' ? d.from : from === d.from ? d.to : '');
    const o = h('div', { class: 'pk-opt', role: 'option', id: `${id}-o${opts.length}`, 'aria-selected': String(chosen), 'data-id': s.id, ...(disabled ? { 'aria-disabled': 'true' } : {}) },
      h('span', { class: 'pk-name' }, s.name), h('span', { class: 'pk-line' }, disabled ?? (modeWords(s) + (s.to.length ? `To ${s.to.slice(0, 3).join(' · ')}` : s.regionName))));
    o.addEventListener('click', () => choose(o));
    opts.push(o); return o;
  };
  const group = (label: string, kids: HTMLElement[], cls = '') => {
    const gid = `${id}-g${list.childElementCount}-${opts.length}-${label.length}`;
    return h('div', { role: 'group', 'aria-labelledby': gid, class: 'pk-group' }, h('div', { class: `pk-head ${cls}`, id: gid, role: 'presentation' }, label), ...kids);
  };
  const heading = (label: string, cls = '') => h('h4', { class: `pk-head ${cls}` }, label);

  // ---- the tabs ----
  function stationsView(q: string): HTMLElement[] {
    list.setAttribute('role', 'listbox'); list.setAttribute('aria-labelledby', which === 'from' ? `${id}-tab-stations` : `${id}-t`);
    const can = which === 'from' ? startSet : reachable(from);
    const pool = d.stations.filter(s => can.has(s.id) && s.id !== (which === 'to' ? from : ''));
    drawChips(pool);
    const shown = pool.filter(s => inCountry(s.country) && inTier(s));
    const kids: HTMLElement[] = [];
    let drawn = 0, total = 0;
    const take = (ss: Station[]) => { total += ss.length; const out = ss.slice(0, Math.max(0, limit - drawn)); drawn += out.length; return out; };
    if (q) {
      const hits = take(search(shown, q, countryName)).map(s => option(s));
      if (hits.length) kids.push(group('Stations', hits));
      // what was searched for but can't be chosen here (or is filtered out), and why
      const shownSet = new Set(shown), hidden = search(pool.filter(s => !shownSet.has(s)), q, countryName).slice(0, 5).map(s => option(s, 'Hidden by a filter'));
      const not = search(d.stations.filter(s => !can.has(s.id) && s.id !== from), q, countryName).slice(0, 8)
        .map(s => option(s, which === 'from' ? 'No trains start here yet' : `No train from ${nameOf(from)} yet`));
      if (hidden.length) kids.push(group('Hidden by a filter', hidden, 'quiet'));
      if (not.length) kids.push(group(which === 'from' ? 'Not a start yet' : `Not reachable from ${nameOf(from)}`, not, 'quiet'));
      status.textContent = hits.length ? `${total} station${total === 1 ? '' : 's'}` : hidden.length || not.length ? '' : `No station called “${q}” yet`;
    } else {
      const rs = [...new Set(d.recent.flatMap(r => [r.from, r.to]))].filter(x => shown.some(s => s.id === x)).slice(0, 4);
      if (rs.length) kids.push(group('Recent stations', rs.map(x => option(byId.get(x)!))));
      const near = byId.get(which === 'to' ? from : d.from);
      // each country's stations by region, then its tram and metro stops by region (a city's stops would otherwise
      // fill the first screens: Greater Manchester's Metrolink alone has a hundred)
      for (const c of grouped(shown, countryName, near ? { country: near.country, region: near.region } : undefined)) {
        for (const stops of [false, true]) for (const r of c.regions) {
          const ss = take(r.stations.filter(s => s.stop === stops)); if (!ss.length) continue;
          kids.push(group(`${flag(c.country)} ${countryName(c.country)} · ${r.name}${stops ? ' · trams and metros' : ''}`.trim(), ss.map(s => option(s))));
        }
      }
      status.textContent = shown.length ? '' : 'No stations with these filters';
    }
    more.hidden = drawn >= total;
    return kids;
  }
  const matchesJourney = (j: Journey & { name?: string; why?: string; tags?: string[] }, q: string) => {
    if (!q) return true;
    const hay = fold([j.name ?? '', j.why ?? '', ...(j.tags ?? []), nameOf(j.from), nameOf(j.to), ...[...(byId.get(j.from)?.alt ?? []), ...(byId.get(j.to)?.alt ?? [])]].join(' '));
    return fold(q).split(' ').every(t => hay.includes(t));
  };
  function savedRow(s: SavedJourney): HTMLElement {
    if (renaming && same(renaming, s)) {
      const box = h('input', { type: 'text', class: 'pk-rename', value: s.name, 'aria-label': `New name for ${s.name}`, maxlength: '60', enterkeyhint: 'done' }) as HTMLInputElement;
      const done = () => { const v = box.value.trim(); if (v) { s.name = v; keep(); } renaming = null; render(); focusRow(s, '[data-act="rename"]'); };
      box.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); done(); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); renaming = null; render(); focusRow(s, '[data-act="rename"]'); } });
      queueMicrotask(() => { box.focus(); box.select(); });
      return h('li', { class: 'pk-row editing', 'data-journey': `${s.from}>${s.to}` }, box, h('button', { class: 'btn', type: 'button', onclick: done }, 'Done'));
    }
    return h('li', { class: 'pk-row', 'data-journey': `${s.from}>${s.to}` },
      h('button', { class: 'pk-go', type: 'button', 'data-act': 'go', onclick: () => go(s), ...(same(s, here) ? { 'aria-current': 'true' } : {}) },
        h('b', {}, s.name), h('span', {}, `${nameOf(s.from)} → ${nameOf(s.to)}`)),
      h('button', { class: 'btn icon', type: 'button', 'data-act': 'rename', 'aria-label': `Rename ${s.name}`, html: PEN, onclick: () => { renaming = s; render(); } }),
      h('button', { class: 'btn icon', type: 'button', 'data-act': 'remove', 'aria-label': `Remove ${s.name}`, html: ICON.close, onclick: () => remove(s) }));
  }
  function remove(s: SavedJourney): void {
    if (undo) clearTimeout(undo.timer);
    const before = saved.slice(); saved = saved.filter(x => !same(x, s)); keep(); markStar();
    undo = { list: before, timer: window.setTimeout(() => { undo = null; render(); }, 8000) };   // cosmetic: how long Undo stays
    render(); status.textContent = `Removed ${s.name}`; tabBtn('saved').focus();
  }
  const focusRow = (j: Journey, sel: string) => queueMicrotask(() => list.querySelector<HTMLElement>(`[data-journey="${j.from}>${j.to}"] ${sel}`)?.focus());
  function savedView(q: string): HTMLElement[] {
    list.setAttribute('role', 'presentation'); list.removeAttribute('aria-labelledby');
    drawChips(d.stations.filter(s => saved.some(j => j.from === s.id || j.to === s.id)));
    const kids: HTMLElement[] = [];
    const mine = saved.filter(s => shownJourney(s) && matchesJourney(s, q));
    kids.push(heading('Saved journeys'));
    if (mine.length) kids.push(h('ul', { class: 'pk-rows', 'aria-label': 'Saved journeys' }, ...mine.map(savedRow)));
    else kids.push(h('p', { class: 'pk-empty' }, saved.length ? 'No saved journey matches.' : 'Nothing saved yet. Tap Save under a journey, or the star by a recent one.'));
    if (undo) kids.push(h('button', { class: 'btn pk-undo', type: 'button', onclick: () => { saved = undo!.list; clearTimeout(undo!.timer); undo = null; keep(); markStar(); render(); tabBtn('saved').focus(); } }, 'Undo remove'));
    const rec = d.recent.filter(r => !same(r, here) && plannable(r) && !isSaved(r) && shownJourney(r) && matchesJourney(r, q)).slice(0, 5);
    if (rec.length) {
      kids.push(heading('Recent journeys'));
      kids.push(h('ul', { class: 'pk-rows', 'aria-label': 'Recent journeys' }, ...rec.map(r => h('li', { class: 'pk-row', 'data-journey': `${r.from}>${r.to}` },
        h('button', { class: 'pk-go', type: 'button', 'data-act': 'go', onclick: () => go(r), ...(same(r, here) ? { 'aria-current': 'true' } : {}) }, h('b', {}, `${nameOf(r.from)} → ${nameOf(r.to)}`), h('span', {}, d.line(r.from, r.to))),
        h('button', { class: 'btn icon star', type: 'button', 'data-act': 'save', 'aria-pressed': 'false', 'aria-label': `Save ${nameOf(r.from)} to ${nameOf(r.to)}`, html: STAR, onclick: () => { toggleSave(r); render(); focusRow(r, '[data-act="go"]'); status.textContent = `Saved ${nameOf(r.from)} to ${nameOf(r.to)}`; } })))));
    }
    more.hidden = true; if (!undo) status.textContent = '';
    return kids;
  }
  function iconicView(q: string): HTMLElement[] {
    list.setAttribute('role', 'presentation'); list.removeAttribute('aria-labelledby');
    drawChips(d.stations.filter(s => d.iconic.some(j => j.from === s.id)));
    const cards = d.iconic.filter(j => shownJourney(j) && matchesJourney(j, q)).map(j =>
      h('li', {}, h('button', { class: 'pk-card', type: 'button', 'data-journey': `${j.from}>${j.to}`, onclick: () => go(j), ...(same(j, here) ? { 'aria-current': 'true' } : {}) },
        h('b', {}, `${flag(j.country)} ${j.name}`.trim()), h('span', { class: 'pk-why' }, j.why), h('span', {}, `${nameOf(j.from)} → ${nameOf(j.to)}`))));
    more.hidden = true;
    status.textContent = cards.length ? '' : 'No iconic journey matches.';
    return cards.length ? [h('ul', { class: 'pk-cards', 'aria-label': 'Iconic journeys' }, ...cards)] : [];
  }

  function render(): void {
    opts = []; active = -1; input.removeAttribute('aria-activedescendant');
    const q = input.value.trim();
    const view = which === 'to' || tab === 'stations' ? stationsView(q) : tab === 'saved' ? savedView(q) : iconicView(q);
    list.replaceChildren(...view);
  }
  function setTab(t: Tab): void {
    tab = t; limit = MAX; renaming = null;
    for (const [x] of TABS) { const b = tabBtn(x), on = x === t; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; }
    panel.setAttribute('role', 'tabpanel'); panel.setAttribute('aria-labelledby', `${id}-tab-${t}`);
    const words = t === 'stations' ? 'Search stations' : t === 'saved' ? 'Search saved journeys' : 'Search iconic journeys';
    input.placeholder = words; input.setAttribute('aria-label', words);
    // the search is a combobox over the stations, a plain search box over the journeys
    if (t === 'stations') { input.setAttribute('role', 'combobox'); input.setAttribute('aria-controls', `${id}-l`); input.setAttribute('aria-expanded', 'true'); input.setAttribute('aria-autocomplete', 'list'); }
    else for (const a of ['role', 'aria-controls', 'aria-expanded', 'aria-autocomplete', 'aria-activedescendant']) input.removeAttribute(a);
    render(); panel.scrollTop = 0;
  }

  function show(w: 'from' | 'to', start = d.from, keep?: Tab): void {
    which = w; from = start; limit = MAX; input.value = ''; renaming = null;
    title.textContent = w === 'from' ? 'From' : 'To';
    sub.textContent = w === 'from' ? 'Where does your journey start?' : `From ${nameOf(from)}`;
    tabs.hidden = w === 'to'; if (dailySheet) dailySheet.hidden = w === 'to';
    if (w === 'to') {
      panel.removeAttribute('role'); panel.removeAttribute('aria-labelledby');
      input.placeholder = `Search stations from ${nameOf(from)}`; input.setAttribute('aria-label', input.placeholder);
      input.setAttribute('role', 'combobox'); input.setAttribute('aria-controls', `${id}-l`); input.setAttribute('aria-expanded', 'true'); input.setAttribute('aria-autocomplete', 'list');
      render();
    } else setTab(keep ?? (saved.length ? 'saved' : 'stations'));
    sheet.classList.remove('gone'); sheet.removeAttribute('inert');
    panel.scrollTop = 0;
    // the keyboard up to search the stations; on the saved journeys, the tab, so the list isn't hidden behind it
    if (w === 'to' || tab === 'stations') input.focus(); else tabBtn(tab).focus();
  }
  function open(w: 'from' | 'to', at?: PickerAt): void { opener = w === 'from' ? fromBtn : toBtn; show(w, at && w === 'to' ? at.from : d.from, at?.tab); }
  function close(): void {
    if (sheet.classList.contains('gone')) return;
    sheet.classList.add('gone'); sheet.setAttribute('inert', '');
    opener.focus({ preventScroll: true });
  }

  input.addEventListener('input', () => { limit = MAX; render(); });
  input.addEventListener('keydown', e => {
    if (!opts.length) return;
    const step = (k: number) => { let i = active; for (let n = 0; n < opts.length; n++) { i = (i + k + opts.length) % opts.length; if (opts[i]!.getAttribute('aria-disabled') !== 'true') break; } setActive(i); };
    if (e.key === 'ArrowDown') { e.preventDefault(); step(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); step(-1); }
    else if (e.key === 'Enter') { e.preventDefault(); const o = opts[active] ?? (input.value.trim() ? opts.find(x => x.getAttribute('aria-disabled') !== 'true') : undefined); if (o) choose(o); }
  });
  tabs.addEventListener('keydown', e => {
    const i = TABS.findIndex(([t]) => t === tab), k = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!k && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    const n = e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : (i + k + TABS.length) % TABS.length;
    setTab(TABS[n]![0]); tabBtn(tab).focus();
  });
  sheet.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (e.key !== 'Tab') return;
    // keep focus in the sheet
    const f = [...sheet.querySelectorAll<HTMLElement>('button:not([disabled]):not([tabindex="-1"]),input')].filter(x => x.offsetParent !== null);
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
  });
  sheet.addEventListener('click', e => { if (e.target === sheet) close(); });
  const at = (): PickerAt | null => (sheet.classList.contains('gone') ? null : { which, tab, from });
  return { el, sheet, close, open, at, daily: dailyStart, setDailyCount };
}
