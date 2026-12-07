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
  'Pick your seat on the start screen: window or aisle, facing forwards or back, the side with the view.',
  'The eye button shows the train from outside: alongside, high, behind, or free to roam.',
  'For a calmer sound on a phone, set Sound detail to Light in Settings.',
  'Your journey is saved on this device, and nowhere else.',
  'Choose From and To on the start screen to ride any journey on the network.',
];
/** One tip after every TIP_EVERY of the journey's own facts: the journey first, the game a small share. */
const TIP_EVERY = 3;
const ROTATE = 6000;   // ms between lines

declare global { interface Window { __loading?: { log: { stage: StageId; at: number; overall: number }[]; shown: boolean; hold(stage: StageId, fraction: number): void; lines(): string[] } } }

export interface Loading {
  show(title: string, subtitle?: string): void;
  progress(stage: StageId, fraction: number): void;
  /** The journey's facts to rotate through (src/app/facts.ts), most interesting first, as they become known. */
  lore(lines: { name: string; text: string }[]): void;
  /** More of the journey's facts, known later (the culture packs, once the game's code is in): mixed in after the line showing. */
  more(lines: { name: string; text: string }[]): void;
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
  // (the first line at once, no fade: the journey's first fact once they're known, else a tip)
  const start = (): void => { if (timer) return; const l = lines[at % lines.length]!; at++; text(loreName, l.name); text(loreText, l.text); timer = window.setInterval(say, ROTATE); };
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
    lore(l) {
      if (!l.length) return;
      // the facts in the order given (the most interesting first), a tip after every few, each shown once before any repeats
      const tips = TIPS.map(t => ({ name: 'Tip', text: t })); lines = [];
      l.slice(0, 15).forEach((x, i) => { lines.push(x); if ((i + 1) % TIP_EVERY === 0 && tips.length) lines.push(tips.shift()!); });
      lines.push(...tips); at = 0; say();
    },
    more(l) { if (!l.length) return; const fresh = l.filter(x => !lines.some(y => y.text === x.text)); lines.splice(at % Math.max(1, lines.length), 0, ...fresh); },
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
    // (frozen on the first line, the most interesting: the checks count what's shown, the shots show it)
    hold(stage, fraction) { held = false; overall = 0; stop(); at = 0; lore.classList.remove('swap'); api.show(journey.textContent ?? '', sub.textContent ?? ''); stop(); api.progress(stage, fraction); held = true; },
    lines: () => lines.map(l => `${l.name}: ${l.text}`),
  };
  single = api;
  return api;
}
