// A short note over the page for a few seconds (e.g. a journey the planner can't do in a day), then gone.
import './styles/notice.css';
import { h, text } from './dom.ts';

let el: HTMLElement | null = null, timer = 0;
export function notice(message: string, ms = 5000): void {
  if (!el) { el = h('div', { class: 'notice', role: 'status', 'aria-live': 'polite' }); document.body.append(el); }
  text(el, message); el.classList.add('on');
  clearTimeout(timer); timer = window.setTimeout(() => el?.classList.remove('on'), ms);
}
