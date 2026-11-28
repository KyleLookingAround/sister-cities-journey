// A sheet over the journey for the things done from the seat (the ticket, the album, the journal): the same look and
// manners as the ride's other sheets (src/ui/sheets.ts): it closes with its button, a tap outside it, or Escape, and
// tells its owner when it closes.
import { h, ICON } from './dom.ts';

export interface Overlay { el: HTMLElement; open(): void; close(): void; isOpen(): boolean; onClose?: () => void }

export function overlay(label: string, body: HTMLElement, cls = ''): Overlay {
  const el = h('div', { class: `sheet gone ${cls}`.trim(), role: 'dialog', 'aria-modal': 'true', 'aria-label': label, inert: true }, body);
  const o: Overlay = {
    el,
    open() { el.classList.remove('gone'); el.removeAttribute('inert'); (el.querySelector('button') as HTMLButtonElement | null)?.focus({ preventScroll: true }); },
    close() { if (el.classList.contains('gone')) return; el.classList.add('gone'); el.setAttribute('inert', ''); o.onClose?.(); },
    isOpen: () => !el.classList.contains('gone'),
  };
  el.addEventListener('click', e => { if (e.target === el) o.close(); });
  addEventListener('keydown', e => { if (e.key === 'Escape' && o.isOpen()) o.close(); });
  return o;
}

export const closeButton = (o: () => Overlay) => h('button', { class: 'btn icon close', type: 'button', 'aria-label': 'Close', html: ICON.close, onclick: () => o().close() });

const svg = (body: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
export const SEAT_ICON = {
  camera: svg('<path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2.2l1.4-2h5.8l1.4 2h2.2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5Z"/><circle cx="12" cy="12.6" r="3.4"/>'),
  journal: svg('<path d="M6 4h11a1 1 0 0 1 1 1v15H7a2 2 0 0 1-2-2V5a1 1 0 0 1 1-1Z"/><path d="M5 18a2 2 0 0 1 2-2h11"/><path d="M9 8.5c1.5-1.2 3-1.2 4.5 0s3 1.2 3 0" stroke-width="1.5"/>'),
  album: svg('<rect x="3.5" y="6" width="13" height="13" rx="1.5"/><path d="M7.5 6V4.5A1.5 1.5 0 0 1 9 3h10a1.5 1.5 0 0 1 1.5 1.5v10A1.5 1.5 0 0 1 19 16h-2.5"/><path d="m4 16 3.5-3.5 3 3 2-2 3.5 3.5"/>'),
  share: svg('<path d="M12 15V4M8 8l4-4 4 4"/><path d="M5 12v6.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V12"/>'),
  save: svg('<path d="M12 4v11M8 11l4 4 4-4"/><path d="M5 19.5h14"/>'),
  bin: svg('<path d="M5 7h14M10 7V5h4v2M7 7l1 12.5h8L17 7"/>'),
};
