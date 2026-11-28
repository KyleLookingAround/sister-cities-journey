// The camera: a viewfinder over the view (the frame, its corners and thirds, a mark in the middle, the place and the
// way you're looking written along the top, a little zoom), a shutter to take the photograph, a flash of white as it's
// taken, and the last photograph's thumbnail to open the album. Dragging still looks round through it. The picture
// itself is the renderer's frame cropped to the viewfinder and saved as a JPEG (grab), taken straight after a frame is
// drawn so the canvas still holds it.
import { h, text, ICON } from './dom.ts';
import { SEAT_ICON } from './overlay.ts';

export const ZOOMS = [1, 2, 3] as const;
export type Zoom = (typeof ZOOMS)[number];

export interface Viewfinder {
  el: HTMLElement; open(): void; close(): void; isOpen(): boolean;
  readonly zoom: Zoom;
  /** The frame's rectangle on the screen (CSS px). */
  frame(): DOMRect;
  /** The words along the top: where, and which way. */
  label(where: string, facing: string): void;
  /** The latest photograph's thumbnail (an object URL), or null. */
  thumb(url: string | null): void;
  flash(): void;
}

export function buildViewfinder(on: { shoot(): void; close(): void; album(): void; zoom(z: Zoom): void }): Viewfinder {
  const where = h('b', {}), way = h('span', {});
  const frameEl = h('div', { class: 'vf-frame', 'aria-hidden': 'true' }, h('i', { class: 'c tl' }), h('i', { class: 'c tr' }), h('i', { class: 'c bl' }), h('i', { class: 'c br' }), h('i', { class: 'mid' }));
  const zooms = ZOOMS.map(z => h('button', { type: 'button', 'aria-pressed': String(z === 1), 'aria-label': `Zoom ${z} times`, onclick: () => setZoom(z) }, `${z}×`));
  const thumbImg = h('img', { alt: '' }) as HTMLImageElement;
  const thumbBtn = h('button', { class: 'vf-thumb', type: 'button', 'aria-label': 'Album', onclick: () => on.album(), html: SEAT_ICON.album }, thumbImg);
  const shutter = h('button', { class: 'vf-shutter', type: 'button', 'aria-label': 'Take a photograph', onclick: () => on.shoot() }, h('span', {}));
  const flashEl = h('div', { class: 'vf-flash', 'aria-hidden': 'true' });
  const el = h('div', { class: 'viewfinder gone', role: 'dialog', 'aria-label': 'Camera', inert: true },
    frameEl,
    h('div', { class: 'vf-top' }, h('div', { class: 'vf-label', 'aria-live': 'polite' }, where, way), h('button', { class: 'btn icon', type: 'button', 'aria-label': 'Put the camera away', html: ICON.close, onclick: () => on.close() })),
    h('div', { class: 'vf-bar' }, thumbBtn, shutter, h('div', { class: 'seg vf-zoom', role: 'group', 'aria-label': 'Zoom' }, ...zooms)),
    flashEl);
  let zoom: Zoom = 1;
  function setZoom(z: Zoom) { zoom = z; zooms.forEach((b, i) => b.setAttribute('aria-pressed', String(ZOOMS[i] === z))); on.zoom(z); }
  /** Lay the frame out: 4:5 upright on a phone held upright, 3:2 otherwise, as big as fits between the top and the bar. */
  function layout() {
    const W = innerWidth, H = innerHeight, portrait = H > W, aspect = portrait ? 4 / 5 : 3 / 2;
    const top = portrait ? 76 : 58, bottom = portrait ? 132 : 96, side = portrait ? 14 : 70;
    const aw = W - side * 2, ah = H - top - bottom;
    let w = aw, hh = w / aspect; if (hh > ah) { hh = ah; w = hh * aspect; }
    Object.assign(frameEl.style, { left: `${(W - w) / 2}px`, top: `${top + (ah - hh) / 2}px`, width: `${w}px`, height: `${hh}px` });
  }
  addEventListener('resize', () => { if (!el.classList.contains('gone')) layout(); });
  addEventListener('keydown', e => { if (!el.classList.contains('gone') && (e.code === 'Space' || e.code === 'Enter') && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); on.shoot(); } });
  return {
    el,
    get zoom() { return zoom; },
    open() { layout(); el.classList.remove('gone'); el.removeAttribute('inert'); document.body.classList.add('viewfinding'); shutter.focus({ preventScroll: true }); },
    close() { el.classList.add('gone'); el.setAttribute('inert', ''); document.body.classList.remove('viewfinding'); },
    isOpen: () => !el.classList.contains('gone'),
    frame: () => frameEl.getBoundingClientRect(),
    label(w, f) { text(where, w); text(way, f ? `looking ${f}` : ''); },
    thumb(url) { thumbBtn.classList.toggle('has', !!url); if (url) thumbImg.src = url; else thumbImg.removeAttribute('src'); },
    flash() { flashEl.classList.remove('go'); void flashEl.offsetWidth; flashEl.classList.add('go'); },
  };
}

/** The canvas's picture inside a screen rectangle, as a JPEG at most maxW wide. Call straight after drawing a frame. */
export function grab(canvas: HTMLCanvasElement, rect: DOMRect, maxW = 1600): Promise<{ jpeg: Blob; w: number; h: number } | null> {
  try {
    const box = canvas.getBoundingClientRect(), kx = canvas.width / (box.width || 1), ky = canvas.height / (box.height || 1);
    const sx = Math.max(0, (rect.left - box.left) * kx), sy = Math.max(0, (rect.top - box.top) * ky);
    const sw = Math.min(canvas.width - sx, rect.width * kx), sh = Math.min(canvas.height - sy, rect.height * ky);
    if (sw < 8 || sh < 8) return Promise.resolve(null);
    const k = Math.min(1, maxW / sw), w = Math.round(sw * k), hh = Math.round(sh * k);
    const out = document.createElement('canvas'); out.width = w; out.height = hh;
    const ctx = out.getContext('2d'); if (!ctx) return Promise.resolve(null);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(canvas, sx, sy, sw, sh, 0, 0, w, hh);
    return new Promise(resolve => out.toBlob(b => resolve(b ? { jpeg: b, w, h: hh } : null), 'image/jpeg', 0.86));
  } catch { return Promise.resolve(null); }
}
