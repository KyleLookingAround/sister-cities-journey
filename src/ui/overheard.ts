// Overheard in the carriage: now and then, a small quiet line of what someone nearby is saying, in the local phrasing
// (the culture packs' snippets, src/sim/packs.ts snippetsFor), never more than one at a time and only while the
// passenger is aboard and the clock runs at an easy pace. When the line is said is drawn from the journey's seed, so
// the same journey overhears the same things at the same moments. A gloss (the English of a German line) rides along
// as the line's title, a hook for the language setting to come. Nothing here changes the journey.
import { h, text } from './dom.ts';
import { unit } from '../sim/packs.ts';
import './styles/overheard.css';

export interface Snippet { text: string; gloss?: string }

const SHOW = 6.5;        // s of journey time a line stays
const GAP = [70, 150];   // s between lines, drawn from the seed

export function buildOverheard(ui: HTMLElement) {
  const el = h('div', { class: 'overheard', 'aria-live': 'polite' });
  ui.append(el);
  let times: { t: number; s: Snippet }[] = [], shown = -1;
  return {
    el,
    /** A new journey: its snippets, spread from `from` s to `to` s of the journey by the seed. */
    journey(snippets: Snippet[], seed: number, from: number, to: number): void {
      times = []; shown = -1; el.classList.remove('on');
      let t = from + 25 + unit(`oh:${seed}`) * 40;
      for (let i = 0; i < snippets.length && t < to - SHOW; i++) { times.push({ t, s: snippets[i]! }); t += GAP[0]! + unit(`oh:${seed}:${i}`) * (GAP[1]! - GAP[0]!); }
    },
    /** Each frame (cheap: the page changes only when a line starts or ends). */
    frame(T: number, aboard: boolean, rate: number): void {
      const k = aboard && rate <= 4 ? times.findIndex(x => T >= x.t && T < x.t + SHOW) : -1;
      if (k === shown) return;
      shown = k;
      if (k < 0) { el.classList.remove('on'); return; }
      const s = times[k]!.s; text(el, `“${s.text}”`); el.title = s.gloss ?? ''; el.classList.add('on');
    },
    stop(): void { shown = -1; el.classList.remove('on'); },
  };
}
