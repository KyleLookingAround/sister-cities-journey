// "Report a problem": a small sheet over the ride, opened from the settings or the start screen and loaded only then.
// One tap says what kind (looks wrong, sounds wrong, stuck or broken, a wrong fact about the place, an idea), a short
// note is optional, and Send sends it with the moment of the journey, taken when the sheet opened so the report is of
// what the player saw then. The ride is held while the sheet is open if the player leaves that on (never with others
// on the shared clock, which doesn't stop). A small picture of the view is offered as a tick, shown before it's sent.
// The note is the player's own words: shown nowhere on the page but in their own box.
import { h } from './dom.ts';
import { sheet, type Sheet } from './sheet.ts';
import { toggle } from './rows.ts';
import { KINDS, NOTE_MAX, PICTURE_MAX, build as build_, deviceClass, sendReport, type Kind } from '../app/report.ts';
import { fps, lastErrors } from '../app/vitals.ts';
import './styles/report.css';

export interface ReportHost {
  /** Where the sheet goes. */
  ui: HTMLElement;
  /** The moment now: what a report carries (src/main.ts). */
  moment(): Record<string, unknown>;
  /** The view as it is now, drawn afresh, or null when it can't be read. */
  view(): HTMLCanvasElement | null;
  /** Hold the ride or let it go; absent when it can't be held (not started, or riding with others on the shared clock). */
  hold?: (v: boolean) => void;
}

/** The view, small: a JPEG at most `maxW` wide and `maxBytes` big, as base64 (and its address to show), or null. */
export function smallPicture(canvas: HTMLCanvasElement, maxW = 320, maxBytes = PICTURE_MAX): { b64: string; url: string } | null {
  try {
    if (canvas.width < 8 || canvas.height < 8) return null;
    const k = Math.min(1, maxW / canvas.width), out = document.createElement('canvas');
    out.width = Math.max(1, Math.round(canvas.width * k)); out.height = Math.max(1, Math.round(canvas.height * k));
    const ctx = out.getContext('2d'); if (!ctx) return null;
    ctx.imageSmoothingQuality = 'high'; ctx.drawImage(canvas, 0, 0, out.width, out.height);
    for (const q of [0.7, 0.55, 0.4, 0.28]) {
      const url = out.toDataURL('image/jpeg', q), b64 = url.slice(url.indexOf(',') + 1);
      if (url.startsWith('data:image/jpeg') && b64.length * 0.75 <= maxBytes) return { b64, url };
    }
  } catch { /* a view that can't be read: no picture */ }
  return null;
}

let made: { s: Sheet; fresh(host: ReportHost): void } | null = null;

function build(first: ReportHost): { s: Sheet; fresh(host: ReportHost): void } {
  let host = first, kind: Kind | null = null, ctx: Record<string, unknown> = {}, shot: { b64: string; url: string } | null = null, sending = false, held = false;
  const kinds = KINDS.map(([id, name]) => h('button', { type: 'button', class: 'btn report-kind', 'data-kind': id, 'aria-pressed': 'false', onclick: () => pick(id) }, name));
  const note = h('textarea', { class: 'report-note', maxlength: NOTE_MAX, rows: 3, 'aria-label': 'A short note (optional)', placeholder: 'A short note (optional)' });
  const count = h('small', { class: 'muted report-count' }, `0 / ${NOTE_MAX}`);
  note.addEventListener('input', () => { count.textContent = `${note.value.length} / ${NOTE_MAX}`; });
  const img = h('img', { class: 'report-shot', alt: 'The picture that would be sent', hidden: true });
  const pic = toggle('Add a small picture of the view', v => { img.hidden = !v || !shot; }, { row: 'report-picture', note: 'Shown here before it\'s sent' });
  const hold = toggle('Hold the ride while this is open', v => { if (held !== v) { held = v; host.hold?.(v); } }, { row: 'report-hold' });
  const said = h('p', { class: 'report-said', role: 'status', 'aria-live': 'polite' });
  const send = h('button', { class: 'btn primary', type: 'button', disabled: true, 'data-send': '', onclick: () => void go() }, 'Send');
  const done = h('button', { class: 'btn', type: 'button', hidden: true, onclick: () => s.close() }, 'Done');
  const form = h('div', { class: 'report-form' },
    h('div', { class: 'report-kinds', role: 'group', 'aria-label': 'What kind of problem' }, ...kinds),
    h('div', { class: 'report-notebox' }, note, count),
    h('div', { class: 'set-rows' }, pic.el, img, hold.el),
    h('p', { class: 'muted report-privacy' }, 'Sends this moment of the journey and your kind of device. No name, account, location or address is kept. Your saves stay on this device.'));
  const s = sheet({ label: 'Report a problem', cls: 'for-report', panel: 'report', foot: [send, done], focus: () => kinds[0]! }, form, said);
  function pick(k: Kind): void { kind = k; kinds.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.kind === k))); send.disabled = sending; }
  async function go(): Promise<void> {
    if (!kind || sending) return;
    sending = true; send.disabled = true; said.textContent = 'Sending…'; said.classList.remove('bad');
    const r = await sendReport({ kind, note: note.value.trim(), ctx, ...(pic.input.checked && shot ? { picture: shot.b64 } : {}) });
    sending = false;
    if (r.ok) { form.hidden = true; send.hidden = true; done.hidden = false; said.textContent = 'Sent. Thank you: it helps.'; done.focus({ preventScroll: true }); }
    else { send.disabled = false; said.textContent = r.error; said.classList.add('bad'); }
  }
  s.onClose = () => { if (held) { held = false; host.hold?.(false); } };
  host.ui.append(s.el);
  return {
    s,
    /** A new report: the moment and the picture taken now, the form cleared. */
    fresh(now: ReportHost) {
      host = now;
      ctx = { v: 1, build: build_(), ...host.moment(), viewport: [innerWidth, innerHeight], dpr: Math.round((devicePixelRatio || 1) * 100) / 100, device: deviceClass(), fps: fps(), errors: lastErrors() };
      const view = host.view(); shot = view ? smallPicture(view) : null;
      kind = null; kinds.forEach(b => b.setAttribute('aria-pressed', 'false'));
      note.value = ''; count.textContent = `0 / ${NOTE_MAX}`; said.textContent = ''; said.classList.remove('bad');
      pic.input.checked = false; pic.el.hidden = !shot; img.hidden = true; if (shot) img.src = shot.url; else img.removeAttribute('src');
      form.hidden = false; send.hidden = false; send.disabled = true; done.hidden = true;
      hold.el.hidden = !host.hold; hold.input.checked = !!host.hold; held = !!host.hold; host.hold?.(true);
    },
  };
}

/** Open the panel (from another sheet, which Back returns to). */
export function openReport(host: ReportHost, from?: Sheet): void {
  made ??= build(host);
  if (made.s.isOpen()) return;
  made.fresh(host);
  made.s.open(from);
}
