// The one sheet every menu uses (the settings, your look, the seat, when and weather, the credits, what's new, the
// journal, the album, the ticket, the account, the arrival): a panel over a shade, with a header (Back when it was
// opened from another sheet, the title, Close), a body that scrolls, and an optional footer for its main buttons that
// stays in view. Manners, the same everywhere: Escape, a tap on the shade or Back go back one step (to the sheet it was
// opened from, else shut); Close shuts it and any it was opened from; focus moves into it when it opens, Tab stays
// inside it, and focus returns to what opened it when it shuts. On a phone held upright it rises from the bottom edge.
//
// The rows inside (src/ui/rows.ts) share one layout too: a label (and a short note) on the left, the control on the
// right, in short labelled sections.
import { h, ICON } from './dom.ts';
import './styles/sheets.css';

export interface Sheet {
  el: HTMLElement;
  /** The scrolling body (for a sheet with a header), or the content itself (bare). */
  body: HTMLElement;
  /** Open it; `from` is the sheet it's opened from, which Back returns to. */
  open(from?: Sheet): void;
  /** Shut it, and the sheet it was opened from. */
  close(): void;
  /** One step back: to the sheet it was opened from, else shut. */
  back(): void;
  isOpen(): boolean;
  setTitle(t: string): void;
  /** Called each time it's shown (opened, or come back to). */
  onEnter?: () => void;
  /** Called when it's shut or left for the sheet it came from. */
  onClose?: () => void;
}

export interface SheetOpts {
  /** The name screen readers hear, and the title unless `title` says otherwise. */
  label: string;
  /** The title in the header; false for none (a bare card, or a sheet with its own heading). */
  title?: string | false;
  /** Classes on the sheet (the shade) and on its panel. */
  cls?: string; panel?: string;
  /** Buttons in a footer that stays in view (Done, Close). */
  foot?: (HTMLElement | null)[];
  /** False: it can't be shut by Escape or a tap outside, and has no Close (the arrival card). */
  closable?: boolean;
  /** No panel: the content is shown on the shade as it is (the ticket). */
  bare?: boolean;
  /** What to focus when it opens (else Close, else the first button). */
  focus?: () => HTMLElement | null;
}

interface Open { s: Sheet; closable: boolean; el: HTMLElement }
/** The sheets on screen, the top one last (one shows at a time; those under it wait hidden). */
const stack: Open[] = [];
let wired = false, uid = 0;
/** Whether any sheet is on screen (the page's loop draws fewer frames under one, src/page/loop.ts). */
export const sheetsOpen = (): boolean => stack.length > 0;
const FOCUSABLE = 'button:not([disabled]):not([hidden]), [href], input:not([disabled]), select:not([disabled]), textarea, [tabindex]:not([tabindex="-1"])';

function wire(): void {
  if (wired) return;
  wired = true;
  addEventListener('keydown', e => {
    const top = stack[stack.length - 1];
    if (!top) return;
    if (e.key === 'Escape' && top.closable) { e.preventDefault(); e.stopPropagation(); top.s.back(); return; }
    if (e.key !== 'Tab') return;
    // keep Tab inside the sheet
    const all = [...top.el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(x => x.offsetParent !== null || x === document.activeElement);
    if (!all.length) return;
    const first = all[0]!, last = all[all.length - 1]!, at = document.activeElement;
    if (!top.el.contains(at)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && at === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus(); }
  }, true);
}

export function sheet(o: SheetOpts, ...content: (Node | null)[]): Sheet {
  wire();
  const closable = o.closable !== false, id = `sheet-title-${++uid}`;
  const title = o.title === false || o.bare ? null : h('h3', { id, class: 'sheet-title' }, o.title ?? o.label);
  const backBtn = h('button', { class: 'btn icon sheet-back', type: 'button', 'aria-label': 'Back', title: 'Back', html: ICON.back, hidden: true, onclick: () => s.back() });
  const closeBtn = closable ? h('button', { class: 'btn icon close', type: 'button', 'aria-label': 'Close', title: 'Close', html: ICON.close, onclick: () => s.close() }) : null;
  const head = title ? h('header', { class: 'sheet-head' }, backBtn, title, closeBtn) : null;
  const foot = o.foot?.length ? h('footer', { class: 'sheet-foot' }, ...o.foot) : null;
  let body: HTMLElement, inner: Node[];
  if (o.bare) { body = h('div', { class: `sheet-bare ${o.panel ?? ''}`.trim() }, ...content); inner = [body]; }
  else {
    body = h('div', { class: 'sheet-body' }, ...content);
    inner = [h('div', { class: `panel sheet-panel ${o.panel ?? ''}`.trim() }, ...[head, body, foot].filter((x): x is HTMLElement => !!x))];
  }
  const el = h('div', { class: `sheet gone ${head ? 'docked' : ''} ${o.bare ? 'bare' : ''} ${o.cls ?? ''}`.replace(/\s+/g, ' ').trim(), role: 'dialog', 'aria-modal': 'true', inert: true, ...(title ? { 'aria-labelledby': id } : { 'aria-label': o.label }) }, ...inner);
  let from: Sheet | null = null, opener: Element | null = null;
  const show = () => { el.classList.remove('gone'); el.removeAttribute('inert'); s.onEnter?.(); };
  const hide = () => { el.classList.add('gone'); el.setAttribute('inert', ''); const i = stack.findIndex(x => x.s === s); if (i >= 0) stack.splice(i, 1); s.onClose?.(); };
  const focusIn = () => {
    const f = o.focus?.() ?? closeBtn ?? el.querySelector<HTMLElement>('button:not([hidden])');
    f?.focus({ preventScroll: true });
  };
  const restore = (to: Element | null) => { if (to instanceof HTMLElement && to.isConnected) to.focus({ preventScroll: true }); };
  const s: Sheet = {
    el, body,
    open(f?: Sheet) {
      if (s.isOpen()) return;
      opener = document.activeElement;
      from = f && f.isOpen() ? f : null;
      if (from) { const fe = from.el; fe.classList.add('gone'); fe.setAttribute('inert', ''); }
      backBtn.hidden = !from;
      stack.push({ s, closable, el });
      show(); focusIn();
    },
    close() {
      if (!s.isOpen()) return;
      const f = from, to = opener; from = null; hide();
      if (f) { f.el.classList.remove('gone'); f.close(); }   // the one it came from shuts too (and gives focus back)
      else restore(to);
    },
    back() {
      if (!s.isOpen()) return;
      const f = from, to = opener;
      if (!f) { s.close(); return; }
      from = null; hide();
      f.el.classList.remove('gone'); f.el.removeAttribute('inert'); f.onEnter?.();
      restore(to);
    },
    isOpen: () => !el.classList.contains('gone'),
    setTitle(t: string) { if (title) title.textContent = t; },
  };
  if (closable) el.addEventListener('click', e => { if (e.target === el) s.back(); });
  return s;
}
