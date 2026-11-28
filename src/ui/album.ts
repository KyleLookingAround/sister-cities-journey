// The album: this journey's photographs as postcards (the picture in a white border, the caption written beneath:
// where, which way, the time and the weather, and what's in the frame), then the earlier journeys'. Each can be
// shared (the device's share sheet, where it has one) or saved as a file, or thrown away. Everything stays on the
// device until the player shares it.
import { h, text } from './dom.ts';
import { overlay, closeButton, SEAT_ICON, type Overlay } from './overlay.ts';
import { listPhotos, dropPhoto, fileName, type Photo } from '../app/album.ts';
import { hhmm } from '../sim/journey.ts';

export interface Album extends Overlay { show(journey: string): Promise<void> }

/** "09:16 · Saturday 28 November 2026" */
export function photoWhen(p: Photo): string {
  const d = new Date(p.date + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  return `${hhmm(p.clock)} · ${d}`;
}

/** Share a photograph (as a file, where the device can), else save it. */
export async function sharePhoto(p: Photo): Promise<void> {
  const name = fileName(p), file = typeof File === 'function' ? new File([p.jpeg], name, { type: 'image/jpeg' }) : null;
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (file && nav.share && nav.canShare?.({ files: [file] })) {
    try { await nav.share({ files: [file], title: p.where, text: `${p.where}, ${photoWhen(p)}` }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; }
  }
  savePhoto(p);
}
export function savePhoto(p: Photo): void {
  const url = URL.createObjectURL(p.jpeg), a = h('a', { href: url, download: fileName(p) });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function buildAlbum(): Album {
  const list = h('div', { class: 'postcards' }), empty = h('p', { class: 'muted empty' }, 'No photographs yet. Tap the camera to take one.');
  let o!: Album;
  const body = h('div', { class: 'panel album' }, closeButton(() => o), h('h3', {}, 'Album'), empty, list);
  o = overlay('Album', body, 'for-album') as Album;
  let urls: string[] = [];
  const free = () => { for (const u of urls) URL.revokeObjectURL(u); urls = []; };
  o.onClose = free;
  const card = (p: Photo, current: boolean) => {
    const url = URL.createObjectURL(p.jpeg); urls.push(url);
    const lines = [p.inFrame.length ? `In view: ${p.inFrame.join(', ')}` : '', p.weather].filter(Boolean);
    const el = h('figure', { class: 'postcard' + (current ? '' : ' old') },
      h('img', { src: url, alt: `${p.where}, looking ${p.facing}`, width: p.w, height: p.h, loading: 'lazy' }),
      h('figcaption', {},
        h('b', {}, `${p.where}, looking ${p.facing}`),
        h('span', { class: 'when' }, photoWhen(p)),
        ...lines.map(l => h('span', {}, l))),
      h('div', { class: 'acts' },
        h('button', { class: 'btn', type: 'button', html: SEAT_ICON.share, onclick: () => void sharePhoto(p) }, 'Share'),
        h('button', { class: 'btn', type: 'button', html: SEAT_ICON.save, onclick: () => savePhoto(p) }, 'Save'),
        h('button', { class: 'btn icon', type: 'button', 'aria-label': 'Throw away', html: SEAT_ICON.bin, onclick: async () => { await dropPhoto(p.id); el.remove(); } })));
    return el;
  };
  o.show = async (journey: string) => {
    free();
    const all = await listPhotos();
    const mine = all.filter(p => p.journey === journey).reverse(), older = all.filter(p => p.journey !== journey).reverse();
    list.replaceChildren(...mine.map(p => card(p, true)), ...(older.length ? [h('div', { class: 'label earlier' }, 'Earlier journeys'), ...older.slice(0, 24).map(p => card(p, false))] : []));
    empty.hidden = all.length > 0;
    text(empty, 'No photographs yet. Tap the camera to take one.');
    o.open();
  };
  return o;
}
