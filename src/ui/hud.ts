// The HUD while travelling: the clock and where the train's going next (or, on the platform, the train being waited
// for and how it's running), the time controls (1x, 4x, 16x and Skip to the next thing worth seeing, and on a sleeper the
// night's pace while it runs), the ticket and
// settings buttons, a small departure board while on the platform, a notice for a platform alteration or a hold, and
// a hint to drag. Outside, beside the presets, a button for Your look. Refreshed on a timer, not every frame.
import type { Snapshot } from '../sim/journey.ts';
import { hhmm } from '../sim/journey.ts';
import { RATES, type Rate } from '../app/clock.ts';
import { h, text, ICON } from './dom.ts';

export interface HudInfo { snap: Snapshot;
  /** What to add to the base clock to show local time where the passenger is (s; src/sim/zones.ts). */
  shift?: number; line1: string; line2: string; status: { text: string; late: boolean } | null; skip: string | null; notice: string; toast: string; rate: Rate; board: boolean; boardOpen: boolean;
  /** The night's pace while it runs faster than real (src/sim/pace.ts): how fast, and where real time comes back. */
  night?: { rate: number; until: string } | null;
  /** Walk the train: on board on the way, whether they're standing (the button sits them down) and whether they can go now; null off the train. */
  stand?: { up: boolean; can: boolean } | null;
  /** Walk the train, while standing: the train's cars by unit (from the rear), the car they're in, whether they can go
   *  now, and whether each end has a cab door's window to walk to; null otherwise. */
  strip?: { units: number[]; here: number; can: boolean; ends: boolean } | null }

export function buildHud(on: { rate(r: Rate): void; night?(): void; skip(): void; ticket(): void; settings(): void; board(): void; view?(): void; preset?(p: string): void; look?(k: 'window' | 'forward'): void; free?(): void; you?(): void; stand?(): void; car?(k: number): void; end?(e: -1 | 1): void }): { el: HTMLElement; setView(outside: boolean): void; setLook(k: string): void; setFree(on: boolean): void; update(i: HudInfo): void; fade(k: number, caption: string): void; show(v: boolean): void; mini: HTMLElement } {
  const time = h('span', { class: 'time' }), chip = h('span', { class: 'chip ok', hidden: true });
  const line1 = h('div', { class: 'line1' }), line2 = h('div', { class: 'line2' });
  // the night's pace (a sleeper's dark hours between the stops), under the clock it runs, while it runs: tapping it eases
  // back to real time
  const night = h('button', { class: 'chip night', type: 'button', hidden: true, 'aria-label': 'Back to real time', onclick: () => on.night?.() });
  const where = h('div', { class: 'panel where', 'aria-live': 'polite' }, h('div', { class: 'clock' }, time, chip), line1, line2, night);
  const rates = RATES.map(r => h('button', { type: 'button', 'aria-pressed': String(r === 1), 'aria-label': `${r} times speed`, onclick: () => on.rate(r) }, `${r}×`));
  const skipName = h('span', {}, '');
  const skip = h('button', { class: 'btn skip', type: 'button', onclick: () => on.skip(), html: ICON.skip }, h('small', {}, 'Skip to'), skipName);
  const controls = h('div', { class: 'panel controls' }, h('div', { class: 'seg', role: 'group', 'aria-label': 'Speed' }, ...rates), skip);
  const boardBtn = h('button', { class: 'btn icon', type: 'button', 'aria-label': 'Departures', title: 'Departures', html: ICON.board, onclick: () => on.board() });
  // the view toggle (First person / Outside) and, outside, the presets
  const EYE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
  const viewBtn = h('button', { class: 'btn icon', type: 'button', 'aria-label': 'View: first person', 'aria-pressed': 'false', title: 'First person / Outside', html: EYE, onclick: () => on.view?.() });
  const views = h('div', { class: 'panel views', hidden: true }, h('div', { class: 'seg', role: 'group', 'aria-label': 'Outside views' },
    ...[['alongside', 'Alongside'], ['high', 'High'], ['chase', 'Behind']].map(([id, name]) => h('button', { type: 'button', onclick: () => on.preset?.(id!) }, name!))));
  const lookBtn = (k: 'window' | 'forward', name: string, label: string) => h('button', { type: 'button', 'data-look': k, 'aria-label': label, onclick: () => on.look?.(k) }, name);
  const looks = h('div', { class: 'panel views looks' }, h('div', { class: 'seg', role: 'group', 'aria-label': 'Where to look' }, lookBtn('window', 'Window', 'Look out of the window'), lookBtn('forward', 'Ahead', 'Look ahead')));
  // Walk the train: get up and stand in the aisle, or sit down again in the nearest free seat (a tap on a seat or the aisle
  // walks there too: src/page/walk-train.ts)
  const standBtn = h('button', { type: 'button', 'data-stand': '', hidden: true, 'aria-label': 'Stand up', onclick: () => on.stand?.() }, 'Stand');
  looks.querySelector('.seg')!.append(standBtn);
  let standUp: boolean | null = null;
  // the formation strip, under where they are, while standing: a cell a car, a gap where two units couple (no way
  // through), their car lit; a tap on a car of their unit walks them there, on an end to its cab door's window
  const strip = h('div', { class: 'strip', role: 'group', 'aria-label': 'The train', hidden: true });
  let stripKey = '';
  const stripCars: HTMLButtonElement[] = [], stripEnds: HTMLButtonElement[] = [];
  where.append(strip);
  function drawStrip(st: NonNullable<HudInfo['strip']>): void {
    const key = st.units.join(',') + (st.ends ? 'e' : '');
    if (key !== stripKey) {
      stripKey = key; strip.replaceChildren(); stripCars.length = 0; stripEnds.length = 0;
      const total = st.units.reduce((a, b) => a + b, 0);
      const end = (e: -1 | 1) => { const b = h('button', { type: 'button', class: 'end', 'data-end': String(e), 'aria-label': e < 0 ? 'Walk to the rear window' : 'Walk to the front window', onclick: () => on.end?.(e) }, e < 0 ? 'Rear' : 'Front') as HTMLButtonElement; stripEnds.push(b); return b; };
      if (st.ends) strip.append(end(-1));
      let k = 0;
      st.units.forEach((n, ui) => {
        const unit = h('span', { class: 'unit' });
        for (let i = 0; i < n; i++, k++) {
          const car = k, b = h('button', { type: 'button', 'data-car': String(car), 'aria-label': `Walk to car ${car + 1} of ${total}`, onclick: () => on.car?.(car) }) as HTMLButtonElement;
          stripCars.push(b); unit.append(b);
        }
        strip.append(unit); if (ui < st.units.length - 1) strip.append(h('span', { class: 'join', 'aria-hidden': 'true' }));
      });
      if (st.ends) strip.append(end(1));
    }
    // (the cars of another unit can't be walked to: no way through)
    let at = 0, mine = 0; for (const n of st.units) { if (st.here >= at && st.here < at + n) break; at += n; mine++; }
    let a0 = 0; const lo: number[] = []; for (const n of st.units) { lo.push(a0); a0 += n; }
    stripCars.forEach((b, k) => {
      const same = k >= lo[mine]! && k < lo[mine]! + st.units[mine]!;
      b.setAttribute('aria-current', String(k === st.here)); b.disabled = !st.can || !same || k === st.here;
    });
    stripEnds.forEach(b => { const e = Number(b.dataset.end); b.disabled = !st.can || (e < 0 ? mine !== 0 : mine !== st.units.length - 1); });
  }
  const freeBtn = h('button', { type: 'button', 'data-free': '', 'aria-pressed': 'false', 'aria-label': 'Free look: stop following the train', onclick: () => on.free?.() }, 'Free');
  views.querySelector('.seg')!.append(freeBtn);
  // outside, where your figure is in view: Your look, beside the presets
  if (on.you) views.append(h('button', { class: 'btn icon', type: 'button', 'data-you': '', 'aria-label': 'Your look', title: 'Your look', html: ICON.person, onclick: () => on.you?.() }));
  const tools = h('div', { class: 'tools' }, viewBtn,
    h('button', { class: 'btn icon', type: 'button', 'aria-label': 'Ticket', title: 'Ticket', html: ICON.ticket, onclick: () => on.ticket() }),
    h('button', { class: 'btn icon', type: 'button', 'aria-label': 'Settings', title: 'Settings', html: ICON.settings, onclick: () => on.settings() }), boardBtn);
  const notice = h('div', { class: 'panel notice', hidden: true, role: 'status' });
  const toast = h('div', { class: 'panel toast', hidden: true });
  const mini = h('div', { class: 'mini-slot' });
  const fadeCap = h('p', {}), fade = h('div', { class: 'fade' }, fadeCap);
  let fadeK = NaN;   // the fade's opacity as last written (written only when it changes: it's told every frame)
  const el = h('div', { class: 'hud gone' }, where, tools, mini, views, looks, notice, toast, controls);
  return {
    el, mini,
    setLook(k: string) { looks.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.look === k))); },
    setFree(on: boolean) { freeBtn.setAttribute('aria-pressed', String(on)); },
    setView(outside: boolean) { views.hidden = !outside; looks.hidden = outside; viewBtn.setAttribute('aria-pressed', String(outside)); viewBtn.setAttribute('aria-label', outside ? 'View: outside' : 'View: first person'); },
    update(i: HudInfo) {
      text(time, hhmm(i.snap.clock + (i.shift ?? 0)));
      chip.hidden = !i.status; if (i.status) { text(chip, i.status.text); chip.className = 'chip ' + (i.status.late ? 'late' : 'ok'); }
      text(line1, i.line1); text(line2, i.line2); line2.hidden = !i.line2;
      rates.forEach((b, k) => b.setAttribute('aria-pressed', String(RATES[k] === i.rate)));
      night.hidden = !i.night; if (i.night) text(night, `Night ×${i.night.rate} · real time ${i.night.until}`);
      skip.disabled = !i.skip; text(skipName, i.skip ?? 'Arrived');
      strip.hidden = !i.strip; if (i.strip) drawStrip(i.strip);
      standBtn.hidden = !i.stand; if (i.stand) { standBtn.disabled = !i.stand.can; if (standUp !== i.stand.up) { standUp = i.stand.up; text(standBtn, standUp ? 'Sit' : 'Stand'); standBtn.setAttribute('aria-label', standUp ? 'Sit down in the nearest free seat' : 'Stand up'); } }
      notice.hidden = !i.notice; if (i.notice) notice.innerHTML = i.notice;
      toast.hidden = !i.toast; text(toast, i.toast);
      boardBtn.hidden = !i.board; mini.hidden = !(i.board && i.boardOpen); boardBtn.setAttribute('aria-pressed', String(i.boardOpen));
    },
    fade(k: number, caption: string) { if (k !== fadeK) { fadeK = k; fade.style.opacity = String(k); } text(fadeCap, caption); if (!fade.isConnected) document.body.append(fade); },
    show(v: boolean) { el.classList.toggle('gone', !v); },
  };
}
