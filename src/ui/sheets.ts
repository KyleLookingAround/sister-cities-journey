// The sheets over the journey: the ticket (a card), the settings (sound, volume, quality, and the credits for the map
// data), and the arrival ("Arrived at Manchester Piccadilly · 09:31", Ride again). Each closes with its button, a tap
// outside it, or Escape.
import { h, ICON } from './dom.ts';
import type { Prefs } from '../app/prefs.ts';
import type { AvatarLook } from '../sim/avatar.ts';
import { lookPicker } from './look.ts';

export interface Sheet { el: HTMLElement; open(): void; close(): void; isOpen(): boolean }

function sheet(label: string, body: HTMLElement, closable = true): Sheet {
  const el = h('div', { class: 'sheet gone', role: 'dialog', 'aria-modal': 'true', 'aria-label': label, inert: true }, body);
  const s: Sheet = {
    el,
    open() { el.classList.remove('gone'); el.removeAttribute('inert'); (el.querySelector('button') as HTMLButtonElement | null)?.focus({ preventScroll: true }); },
    close() { el.classList.add('gone'); el.setAttribute('inert', ''); },
    isOpen: () => !el.classList.contains('gone'),
  };
  if (closable) {
    el.addEventListener('click', e => { if (e.target === el) s.close(); });
    addEventListener('keydown', e => { if (e.key === 'Escape' && s.isOpen()) s.close(); });
  }
  return s;
}
const closeBtn = (s: () => Sheet) => h('button', { class: 'btn icon close', type: 'button', 'aria-label': 'Close', html: ICON.close, onclick: () => s().close() });

export const CREDITS = [
  'Map data © OpenStreetMap contributors, available under the Open Database Licence (ODbL).',
  'Contains Environment Agency information © Environment Agency and/or database right (Open Government Licence).',
  'Bus stops from NaPTAN, Department for Transport (Open Government Licence).',
  'The trains are stand-in models, and the timetable is made up.',
];

/** A link to the Coverage page (coverage.html, its own page: how much is built). */
const coverageLink = (): HTMLAnchorElement => h('a', { class: 'btn', href: './coverage.html', 'data-row': 'coverage' }, 'Coverage');

/** The ticket: an Off-Peak Day Single from the first station to the city's stations. */
export function ticketSheet(t: { from: string; to: string; date: string; number: string }): Sheet {
  const d = new Date(t.date + 'T12:00:00Z'), day = d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: '2-digit', timeZone: 'UTC' }).toUpperCase();
  let s!: Sheet;
  const card = h('div', { class: 'ticket', role: 'img', 'aria-label': `Ticket: Off-Peak Day Single, ${t.from} to ${t.to}, ${day}` },
    h('div', {}, h('div', { class: 'k' }, 'Standard class · Adult'), h('div', { class: 'type' }, 'OFF-PEAK DAY SINGLE')),
    h('div', { class: 'grid' },
      h('div', {}, h('div', { class: 'k' }, 'From'), h('div', { class: 'v' }, t.from.toUpperCase())),
      h('div', {}, h('div', { class: 'k' }, 'To'), h('div', { class: 'v' }, t.to.toUpperCase())),
      h('div', {}, h('div', { class: 'k' }, 'Valid'), h('div', { class: 'v' }, day)),
      h('div', {}, h('div', { class: 'k' }, 'Route'), h('div', { class: 'v' }, 'ANY PERMITTED'))),
    h('div', {}),
    h('div', { class: 'num' }, h('span', {}, t.number), h('span', {}, 'Tap to close')));
  s = sheet('Ticket', card);
  card.addEventListener('click', () => s.close());
  return s;
}

/** The settings: sound, volume, sound detail, quality, what's new, your look; and the credits. */
export function settingsSheet(p: Prefs, on: { sound(v: boolean): void; volume(v: number): void; detail?(d: 'full' | 'light'): void; quality(q: 'high' | 'low'): void; restart(): void; voice?(): string | null; sens?(v: number): void; invert?(v: boolean): void; gyro?(v: boolean): Promise<boolean> | boolean; walkIn?(v: boolean): void; fullscreen?(v: boolean): void; autoHide?(v: boolean): void; whatsNew?(): void; avatar?(a: AvatarLook): void }): Sheet & { sync(p: Prefs): void } {
  let s!: Sheet;
  const sound = h('input', { type: 'checkbox', 'aria-label': 'Sound', onchange: (e: Event) => on.sound((e.target as HTMLInputElement).checked) }) as HTMLInputElement;
  const vol = h('input', { type: 'range', min: 0, max: 1, step: 0.05, 'aria-label': 'Volume', oninput: (e: Event) => on.volume(Number((e.target as HTMLInputElement).value)) }) as HTMLInputElement;
  const sd = (v: 'full' | 'light', name: string) => h('button', { type: 'button', 'data-d': v, onclick: () => { on.detail?.(v); det.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.d === v))); } }, name);
  const det = h('div', { class: 'seg', role: 'group', 'aria-label': 'Sound detail' }, sd('full', 'Full'), sd('light', 'Light'));
  const q = (v: 'high' | 'low', name: string) => h('button', { type: 'button', 'data-q': v, onclick: () => on.quality(v) }, name);
  const qual = h('div', { class: 'seg', role: 'group', 'aria-label': 'Quality' }, q('high', 'High'), q('low', 'Low'));
  const sens = h('input', { type: 'range', min: 0.4, max: 2.5, step: 0.1, 'aria-label': 'Look sensitivity', oninput: (e: Event) => on.sens?.(Number((e.target as HTMLInputElement).value)) }) as HTMLInputElement;
  const invert = h('input', { type: 'checkbox', 'aria-label': 'Invert vertical look', onchange: (e: Event) => on.invert?.((e.target as HTMLInputElement).checked) }) as HTMLInputElement;
  const gyroNote = h('span', { class: 'muted' }, '');
  const gyro = h('input', { type: 'checkbox', 'aria-label': 'Look by moving the phone', onchange: async (e: Event) => {
    const box = e.target as HTMLInputElement; gyroNote.textContent = '';
    const got = await on.gyro?.(box.checked); if (box.checked && !got) { box.checked = false; gyroNote.textContent = 'Not available'; }
  } }) as HTMLInputElement;
  const gyroRow = h('label', { class: 'row', 'data-row': 'gyro' }, h('span', {}, 'Look by moving the phone ', gyroNote), gyro);
  gyroRow.hidden = typeof DeviceOrientationEvent === 'undefined' || !on.gyro;
  const full = h('input', { type: 'checkbox', 'aria-label': 'Full screen', onchange: (e: Event) => on.fullscreen?.((e.target as HTMLInputElement).checked) }) as HTMLInputElement;
  const fullRow = h('label', { class: 'row', 'data-row': 'fullscreen' }, h('span', {}, 'Full screen'), full);
  fullRow.hidden = !on.fullscreen;
  const walkIn = h('input', { type: 'checkbox', 'aria-label': 'Walk in through the station', onchange: (e: Event) => on.walkIn?.((e.target as HTMLInputElement).checked) }) as HTMLInputElement;
  const walkRow = h('label', { class: 'row', 'data-row': 'walk-in' }, h('span', {}, 'Walk in through the station'), walkIn);
  walkRow.hidden = !on.walkIn;
  const auto = h('input', { type: 'checkbox', 'aria-label': 'Hide buttons when idle', onchange: (e: Event) => on.autoHide?.((e.target as HTMLInputElement).checked) }) as HTMLInputElement;
  const autoRow = h('label', { class: 'row', 'data-row': 'autohide' }, h('span', {}, 'Hide buttons when idle'), auto);
  const voiceNote = h('span', { class: 'muted' }, '');
  const voiceRow = h('div', { class: 'row' }, h('span', {}, 'Voice'), voiceNote);
  const picker = lookPicker({ ...p.avatar }, a => on.avatar?.({ ...a }));
  picker.el.hidden = !on.avatar;
  const body = h('div', { class: 'panel' }, closeBtn(() => s), h('h3', {}, 'Settings'),
    h('label', { class: 'row' }, h('span', {}, 'Sound'), sound),
    h('label', { class: 'row' }, h('span', {}, 'Volume'), vol),
    h('div', { class: 'row', 'data-row': 'sound-detail' }, h('span', {}, 'Sound detail'), det),
    h('div', { class: 'row' }, h('span', {}, 'Quality'), qual),
    h('label', { class: 'row' }, h('span', {}, 'Look sensitivity'), sens),
    h('label', { class: 'row' }, h('span', {}, 'Invert vertical look'), invert),
    gyroRow, walkRow,
    fullRow, autoRow,
    voiceRow, picker.el,
    ...(on.whatsNew ? [h('div', { class: 'row' }, h('span', {}, "What's new"), h('button', { class: 'btn', type: 'button', 'data-row': 'whatsnew', onclick: () => { s.close(); on.whatsNew!(); } }, 'Open'))] : []),
    h('div', { class: 'row' }, h('span', {}, 'How much is built'), coverageLink()),
    h('div', { class: 'row' }, h('span', { class: 'muted' }, 'Choose another train'), h('button', { class: 'btn', type: 'button', onclick: () => { s.close(); on.restart(); } }, 'Start again')),
    h('div', { class: 'credits' }, h('div', { class: 'label' }, 'Credits'), ...CREDITS.map(c => h('p', {}, c))));
  s = sheet('Settings', body);
  const sync = (pp: Prefs) => { picker.sync(pp.avatar); const v = on.voice?.(); voiceNote.textContent = v ?? 'No British voice on this device: add one in its speech settings'; sound.checked = pp.sound; sens.value = String(pp.lookSens); invert.checked = pp.lookInvert; gyro.checked = pp.gyro; walkIn.checked = pp.walkIn; full.checked = pp.fullscreen; auto.checked = pp.autoHide; vol.value = String(pp.volume); qual.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.q === pp.quality))); det.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.d === pp.soundDetail))); };
  sync(p);
  const open = s.open.bind(s);
  return { ...s, open: () => { sync(p); open(); }, sync };
}

/** The credits alone (from the start screen). */
export function creditsSheet(): Sheet {
  let s!: Sheet;
  s = sheet('Credits', h('div', { class: 'panel' }, closeBtn(() => s), h('h3', {}, 'Credits'), h('div', { class: 'credits' }, ...CREDITS.map(c => h('p', {}, c)), h('p', {}, coverageLink()))));
  return s;
}

/** The arrival card. */
export function arrivedSheet(again: () => void): Sheet & { set(place: string, time: string, line: string): void } {
  const where = h('div', { class: 'big' }), sub = h('div', { class: 'muted' });
  const body = h('div', { class: 'panel arrived' }, h('div', { class: 'label' }, 'Arrived'), where, sub, h('button', { class: 'btn primary', type: 'button', onclick: () => again() }, 'Ride again'));
  const s = sheet('Arrived', body, false);
  return { ...s, set(place, time, line) { where.textContent = `${place} · ${time}`; sub.textContent = line; } };
}
