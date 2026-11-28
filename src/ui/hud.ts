// The HUD while travelling: the clock and where the train's going next (or, on the platform, the train being waited
// for and how it's running), the time controls (1x, 4x, 16x and Skip to the next thing worth seeing), the ticket and
// settings buttons, a small departure board while on the platform, a notice for a platform alteration or a hold, and
// a hint to drag. Refreshed on a timer, not every frame.
import type { Snapshot } from '../sim/journey.ts';
import { hhmm } from '../sim/journey.ts';
import { RATES, type Rate } from '../app/clock.ts';
import { h, text, ICON } from './dom.ts';

export interface HudInfo { snap: Snapshot; line1: string; line2: string; status: { text: string; late: boolean } | null; skip: string | null; notice: string; toast: string; rate: Rate; board: boolean; boardOpen: boolean }

export function buildHud(on: { rate(r: Rate): void; skip(): void; ticket(): void; settings(): void; board(): void }): { el: HTMLElement; update(i: HudInfo): void; fade(k: number, caption: string): void; show(v: boolean): void; mini: HTMLElement } {
  const time = h('span', { class: 'time' }), chip = h('span', { class: 'chip ok', hidden: true });
  const line1 = h('div', { class: 'line1' }), line2 = h('div', { class: 'line2' });
  const where = h('div', { class: 'panel where', 'aria-live': 'polite' }, h('div', { class: 'clock' }, time, chip), line1, line2);
  const rates = RATES.map(r => h('button', { type: 'button', 'aria-pressed': String(r === 1), 'aria-label': `${r} times speed`, onclick: () => on.rate(r) }, `${r}×`));
  const skipName = h('span', {}, '');
  const skip = h('button', { class: 'btn skip', type: 'button', onclick: () => on.skip(), html: ICON.skip }, h('small', {}, 'Skip to'), skipName);
  const controls = h('div', { class: 'panel controls' }, h('div', { class: 'seg', role: 'group', 'aria-label': 'Speed' }, ...rates), skip);
  const boardBtn = h('button', { class: 'btn icon', type: 'button', 'aria-label': 'Departures', html: ICON.board, onclick: () => on.board() });
  const tools = h('div', { class: 'tools' },
    h('button', { class: 'btn icon', type: 'button', 'aria-label': 'Ticket', html: ICON.ticket, onclick: () => on.ticket() }),
    h('button', { class: 'btn icon', type: 'button', 'aria-label': 'Settings', html: ICON.settings, onclick: () => on.settings() }), boardBtn);
  const notice = h('div', { class: 'panel notice', hidden: true, role: 'status' });
  const toast = h('div', { class: 'panel toast', hidden: true });
  const mini = h('div', { class: 'mini-slot' });
  const fadeCap = h('p', {}), fade = h('div', { class: 'fade' }, fadeCap);
  const el = h('div', { class: 'hud gone' }, where, tools, mini, notice, toast, controls);
  return {
    el, mini,
    update(i: HudInfo) {
      text(time, hhmm(i.snap.clock));
      chip.hidden = !i.status; if (i.status) { text(chip, i.status.text); chip.className = 'chip ' + (i.status.late ? 'late' : 'ok'); }
      text(line1, i.line1); text(line2, i.line2); line2.hidden = !i.line2;
      rates.forEach((b, k) => b.setAttribute('aria-pressed', String(RATES[k] === i.rate)));
      skip.disabled = !i.skip; text(skipName, i.skip ?? 'Arrived');
      notice.hidden = !i.notice; if (i.notice) notice.innerHTML = i.notice;
      toast.hidden = !i.toast; text(toast, i.toast);
      boardBtn.hidden = !i.board; mini.hidden = !(i.board && i.boardOpen); boardBtn.setAttribute('aria-pressed', String(i.boardOpen));
    },
    fade(k: number, caption: string) { fade.style.opacity = String(k); text(fadeCap, caption); if (!fade.isConnected) document.body.append(fade); },
    show(v: boolean) { el.classList.toggle('gone', !v); },
  };
}
