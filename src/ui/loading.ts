// The loading screen: the game's name, the journey, a real progress bar and the named stage it's at, and a rotating
// line of local lore (or a tip) while the files and the world come in. index.html paints its first frame (the name on
// the page colour); show() fills it out, progress() moves the bar, hide() fades it into the start screen over the live
// view. Reused whenever a journey loads: at boot, and when the start screen's From and To change the journey.
import './styles/loading.css';
import { h, text } from './dom.ts';

/** The stages, in order, with the share of the bar each takes. */
export const STAGES = [
  { id: 'files', label: 'Reading the timetable and the track', weight: 0.12 },
  { id: 'code', label: 'Loading the game', weight: 0.18 },
  { id: 'terrain', label: 'Shaping the ground', weight: 0.08 },
  { id: 'tiles', label: 'Building the streets round the start', weight: 0.4 },
  { id: 'line', label: 'Laying the line and the stations', weight: 0.15 },
  { id: 'frame', label: 'Drawing the first frame', weight: 0.07 },
] as const;
export type StageId = (typeof STAGES)[number]['id'];

const TIPS = [
  'Tap the window to look about; drag to turn your head.',
  'Skip jumps to the next thing worth seeing.',
  'Your journey is saved on this device, and nowhere else.',
  'Pick the seat you like: window or aisle, facing forwards or back.',
  'Choose From and To on the start screen to ride any journey on the network.',
];
const ROTATE = 6000;   // ms between lines

declare global { interface Window { __loading?: { log: { stage: StageId; at: number; overall: number }[]; shown: boolean; hold(stage: StageId, fraction: number): void } } }

export interface Loading {
  show(title: string, subtitle?: string): void;
  progress(stage: StageId, fraction: number): void;
  /** Lines of local lore to rotate through, as they become known. */
  lore(lines: { name: string; text: string }[]): void;
  /** A way out when a journey is slow or fails to load: a line saying so and a button (e.g. back to the usual journey). */
  offerOut(message: string, label: string, onPick: () => void): void;
  hide(): void;
}

let single: Loading | null = null;

/** The loading screen (one per page; the markup index.html starts is taken over, else made). */
export function loading(): Loading {
  if (single) return single;
  const el = document.getElementById('loading') ?? h('div', { id: 'loading' }, h('div', { class: 'ld-name' }, 'Window Seat'));
  el.classList.add('loading'); el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite'); el.setAttribute('aria-label', 'Loading');
  if (!el.isConnected) document.body.append(el);
  const name = el.querySelector('.ld-name') as HTMLElement;
  const journey = h('div', { class: 'ld-journey' }), sub = h('div', { class: 'ld-sub' });
  const fill = h('div', { class: 'ld-fill' }), bar = h('div', { class: 'ld-bar', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': 0 }, fill);
  const stageEl = h('div', { class: 'ld-stage' });
  const loreName = h('div', { class: 'ld-lore-name' }), loreText = h('div', { class: 'ld-lore-text' }), lore = h('div', { class: 'ld-lore', 'aria-live': 'off' }, loreName, loreText);
  const outMsg = h('div', { class: 'ld-out-msg' }), outBtn = h('button', { class: 'ld-out-btn', type: 'button' }), out = h('div', { class: 'ld-out', hidden: true }, outMsg, outBtn);
  name.after(journey, sub, bar, stageEl, lore, out);
  const log: NonNullable<Window['__loading']>['log'] = [];
  let lines: { name: string; text: string }[] = TIPS.map(t => ({ name: 'Tip', text: t })), at = 0, timer = 0, overall = 0, held = false;
  const t0 = performance.now();

  const say = (): void => {
    const l = lines[at % lines.length]!; at++;
    lore.classList.add('swap');
    setTimeout(() => { text(loreName, l.name); text(loreText, l.text); lore.classList.remove('swap'); }, 220);   // cosmetic
  };
  const start = (): void => { if (timer) return; text(loreName, 'Tip'); text(loreText, TIPS[0]!); at = 1; timer = window.setInterval(say, ROTATE); };
  const stop = (): void => { clearInterval(timer); timer = 0; };

  const api: Loading = {
    show(title, subtitle = '') {
      text(journey, title); text(sub, subtitle); journey.hidden = !title; sub.hidden = !subtitle;
      el.classList.remove('gone'); el.classList.add('on'); el.hidden = false; el.removeAttribute('inert');
      if (window.__loading) window.__loading.shown = true;
      start();
    },
    progress(stage, fraction) {
      if (held) return;
      const f = Math.max(0, Math.min(1, fraction)); let done = 0;
      for (const s of STAGES) { if (s.id === stage) { done += s.weight * f; break; } done += s.weight; }
      overall = Math.max(overall, done);   // never backwards
      fill.style.transform = `scaleX(${overall.toFixed(3)})`;
      bar.setAttribute('aria-valuenow', String(Math.round(overall * 100)));
      text(stageEl, STAGES.find(s => s.id === stage)?.label ?? '');
      log.push({ stage, at: Math.round(performance.now() - t0), overall });
    },
    lore(l) { if (!l.length) return; lines = [...l.slice(0, 6), ...TIPS.map(t => ({ name: 'Tip', text: t }))]; at = 0; say(); },
    offerOut(message, label, onPick) {
      text(outMsg, message); text(outBtn, label); outBtn.onclick = onPick; out.hidden = false;
    },
    hide() {
      if (held) return;
      out.hidden = true;
      stop(); el.classList.add('gone'); el.setAttribute('inert', '');
      if (window.__loading) window.__loading.shown = false;
      setTimeout(() => { if (el.classList.contains('gone')) el.hidden = true; }, 900);   // cosmetic: after the fade
    },
  };
  // for the checks and shots: what was shown, and a way to freeze it at a stage
  window.__loading = {
    log, shown: true,
    hold(stage, fraction) { held = false; overall = 0; api.show(journey.textContent ?? '', sub.textContent ?? ''); api.progress(stage, fraction); held = true; },
  };
  single = api;
  return api;
}
