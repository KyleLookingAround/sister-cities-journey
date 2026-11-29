// The page's chrome and how to get rid of it: a full screen button (the Fullscreen API; on iPhone Safari, which has none
// for pages, a one-off hint to Add to Home Screen, which opens the page standalone), and a Hide buttons button that
// clears every panel and button off the view but a small, translucent Show in the corner. Tapping the view (not
// dragging it) or that corner brings them back; the settings can hide them again after a few idle seconds. The journey,
// sound and announcements carry on throughout and dragging still looks round. Both choices are kept on the device.
import { h } from './dom.ts';
import type { Prefs } from '../app/prefs.ts';
import { enterFullscreen, exitFullscreen, fullscreenAvailable, isFullscreen, isStandalone, needsHomeScreen, onFullscreenChange } from '../app/screen.ts';
import './styles/chrome.css';
import './styles/landscape.css';

const svg = (body: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const ICONS = {
  expand: svg('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'),
  shrink: svg('<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>'),
  hide: svg('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M8 12h8"/>'),
  show: svg('<circle cx="6" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="18" cy="12" r="1.4" fill="currentColor"/>'),
};
/** Idle seconds before the buttons hide themselves, when the setting is on. */
export const AUTO_HIDE_SECS = 6;

export interface Chrome {
  /** The settings: full screen, and hiding after a few idle seconds. */
  setFullscreen(on: boolean): void; setAutoHide(on: boolean): void;
  hide(): void; show(): void; hidden(): boolean;
  /** The ride begins (Start was tapped): go full screen again if that was the choice, and offer the home-screen hint once. */
  began(): void;
  /** Back at the start screen: the buttons are shown again. */
  reset(): void;
  /** For the settings sheet: whether this browser can go full screen at all. */
  canFullscreen: boolean;
}

export function buildChrome(o: { ui: HTMLElement; canvas: HTMLElement; tools: HTMLElement; prefs: Prefs; keep(): void; synced?(): void }): Chrome {
  const { prefs } = o, body = document.body, canFs = fullscreenAvailable(), home = needsHomeScreen();
  let started = false, lastTouch = performance.now(), hintTimer = 0;

  const fsBtn = h('button', { class: 'btn icon', type: 'button', 'data-chrome': 'fullscreen', 'aria-pressed': 'false', 'aria-label': 'Full screen', title: 'Full screen', html: ICONS.expand, onclick: () => { if (canFs) setFullscreen(!isFullscreen()); else if (home) showHint(true); } });
  fsBtn.hidden = !canFs && !home || (!canFs && isStandalone());
  const hideBtn = h('button', { class: 'btn icon', type: 'button', 'data-chrome': 'hide', 'aria-label': 'Hide buttons', title: 'Hide buttons', html: ICONS.hide, onclick: () => hide() });
  o.tools.append(fsBtn, hideBtn);

  // the one thing left when the rest is hidden: small, translucent, in the corner
  const showBtn = h('button', { class: 'chrome-show', type: 'button', 'aria-label': 'Show buttons', html: ICONS.show, onclick: () => show() });
  o.ui.append(showBtn);

  // the home-screen hint: once, brief, dismissible
  const hint = h('div', { class: 'panel chrome-hint', role: 'status', hidden: true },
    h('span', {}, 'For full screen, Add to Home Screen: tap Share, then Add to Home Screen, and open it from there.'),
    h('button', { class: 'btn', type: 'button', onclick: () => dismissHint() }, 'Got it'));
  o.ui.append(hint);
  function showHint(again = false): void {
    if (!again && (prefs.hintSeen || !home)) return;
    hint.hidden = false; clearTimeout(hintTimer); hintTimer = window.setTimeout(() => { hint.hidden = true; }, 14000);
    if (!again) { prefs.hintSeen = true; o.keep(); }
  }
  function dismissHint(): void { hint.hidden = true; clearTimeout(hintTimer); if (!prefs.hintSeen) { prefs.hintSeen = true; o.keep(); } }

  function markFs(on: boolean): void {
    fsBtn.setAttribute('aria-pressed', String(on)); fsBtn.innerHTML = on ? ICONS.shrink : ICONS.expand;
    fsBtn.setAttribute('aria-label', on ? 'Leave full screen' : 'Full screen'); fsBtn.title = on ? 'Leave full screen' : 'Full screen';
  }
  function sync(): void { const f = isFullscreen(); markFs(f); if (prefs.fullscreen !== f) { prefs.fullscreen = f; o.keep(); } o.synced?.(); }
  async function setFullscreen(on: boolean): Promise<void> {
    if (!canFs) return;
    if (on) { if (!isFullscreen()) await enterFullscreen(); } else await exitFullscreen();
    sync();
  }
  // leaving (or entering) full screen by the browser's own way (Escape, a swipe) is the player's choice too
  onFullscreenChange(() => sync());

  const hide = (): void => { if (!started || hidden()) return; body.classList.add('chrome-off'); };
  const show = (): void => { body.classList.remove('chrome-off'); lastTouch = performance.now(); };
  const hidden = (): boolean => body.classList.contains('chrome-off');

  // a tap on the view (a short press that hardly moves) brings the buttons back; a drag still looks round
  let down: { x: number; y: number; t: number; id: number } | null = null;
  o.canvas.addEventListener('pointerdown', e => { down = e.isPrimary ? { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId } : null; }, { passive: true });
  o.canvas.addEventListener('pointerup', e => {
    if (down && e.pointerId === down.id && hidden() && performance.now() - down.t < 500 && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 10) show();
    down = null;
  }, { passive: true });
  o.canvas.addEventListener('pointercancel', () => { down = null; }, { passive: true });
  // any touch on the buttons or the view counts as being busy
  addEventListener('pointerdown', () => { lastTouch = performance.now(); }, { capture: true, passive: true });
  addEventListener('keydown', () => { lastTouch = performance.now(); }, { passive: true });

  // hiding after a few idle seconds, when asked: not while a sheet or the viewfinder is open
  setInterval(() => {
    if (!prefs.autoHide || !started || hidden() || performance.now() - lastTouch < AUTO_HIDE_SECS * 1000) return;
    if (document.querySelector('.sheet:not(.gone), .viewfinder:not(.gone), .hud.gone') || body.classList.contains('viewfinding')) return;
    hide();
  }, 1000);

  markFs(isFullscreen());
  return {
    canFullscreen: canFs,
    setFullscreen: v => { void setFullscreen(v); },
    setAutoHide: v => { prefs.autoHide = v; o.keep(); lastTouch = performance.now(); },
    hide, show, hidden,
    began() {
      started = true; lastTouch = performance.now(); show();
      // Start is a tap, which is what a page needs before it may go full screen
      if (canFs && prefs.fullscreen && !isFullscreen()) void enterFullscreen().then(() => markFs(isFullscreen()));
      showHint();
    },
    reset() { started = false; show(); },
  };
}
