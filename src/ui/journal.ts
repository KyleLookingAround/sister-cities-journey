// The journal: a page for each journey, newest first, like a travel notebook: the date written at the top, the train,
// a hand-drawn strip map of the line drawn from the run's own track (turned so it runs up the page from where you got
// on, its curves kept, inked with a wobble), the stations along it, the photographs stuck beside the line where they
// were taken, a star for each secret where it was found, the ticket tucked in the corner (clipped if it was checked),
// and the secrets' stories written underneath. No totals, no score: just what happened.
import { h } from './dom.ts';
import { overlay, closeButton, type Overlay } from './overlay.ts';
import { pages, hasNews, type JournalPage } from '../app/journal.ts';
import { listPhotos, type Photo } from '../app/album.ts';
import { Track, runOf } from '../sim/route.ts';
import { railLeg, hhmm } from '../sim/journey.ts';
import type { RouteDef } from '../sim/types.ts';
import { ticketDate } from './ticket.ts';

export interface Journal extends Overlay { show(current: string): Promise<void> }

const NS = 'http://www.w3.org/2000/svg';
const svgEl = (tag: string, attrs: Record<string, string | number>) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v)); return e; };
/** A fixed wobble (no randomness: the same page draws the same). */
const wob = (i: number, k: number) => { const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x) - 0.5; };

/** The run's track as a strip: points in a box W wide and H tall, the line's start at the bottom and its end at the
 *  top, its sideways wander about the chord kept to scale (but at least a little, so it looks drawn); and a function
 *  from chainage to the strip. */
function strip(route: RouteDef, run: string, W: number, H: number, pad: number) {
  const leg = runOf(railLeg(route), run), tr = new Track(leg.track, route.origin);
  const first = leg.calls[0]!.at, last = leg.calls[leg.calls.length - 1]!.at;
  const a = tr.at(first), b = tr.at(last), cx = b.x - a.x, cz = b.z - a.z, L = Math.hypot(cx, cz) || 1, ux = cx / L, uz = cz / L;
  const pts: { s: number; along: number; across: number }[] = [];
  for (let s = first; s <= last; s += 40) { const p = tr.at(s), dx = p.x - a.x, dz = p.z - a.z; pts.push({ s, along: dx * ux + dz * uz, across: dx * -uz + dz * ux }); }
  const k = (H - pad * 2) / L, maxA = Math.max(1, ...pts.map(p => Math.abs(p.across)));
  const kx = Math.max(k, Math.min(k * 4, (W * 0.14) / maxA));
  const at = (s: number) => {
    const i = Math.max(0, Math.min(pts.length - 1, Math.round((s - first) / 40))), p = pts[i]!;
    return { x: W * 0.34 + p.across * kx, y: H - pad - p.along * k };
  };
  return { leg, pts: pts.map(p => ({ x: W * 0.34 + p.across * kx, y: H - pad - p.along * k })), at, first, last };
}

function pageEl(route: RouteDef, page: JournalPage, photos: Photo[], urls: string[], current: boolean): HTMLElement {
  const W = 190, H = 440, PAD = 18;
  const st = strip(route, page.run, W, H, PAD);
  const map = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'strip', 'aria-hidden': 'true' });
  // the line, inked twice with a wobble, like a pen going over it
  for (const [k, w] of [[1, 2.4], [2, 1.2]] as const) {
    const d = st.pts.map((p, i) => `${i ? 'L' : 'M'}${(p.x + wob(i, k) * 1.4).toFixed(1)},${(p.y + wob(i, k + 3) * 1.4).toFixed(1)}`).join(' ');
    map.append(svgEl('path', { d, class: k === 1 ? 'ink' : 'ink thin', 'stroke-width': w }));
  }
  const names = (id: string) => route.places[id]?.name ?? id;
  const stations = [...st.leg.calls.map(c => ({ place: c.place, at: c.at, call: true })), ...(st.leg.passes ?? []).map(p => ({ place: p.place, at: p.at, call: false }))];
  for (const s of stations) {
    const p = st.at(s.at);
    map.append(svgEl('circle', { cx: p.x, cy: p.y, r: s.call ? 5 : 3.4, class: s.call ? 'stop' : 'pass' }));
    const t = svgEl('text', { x: p.x + 10, y: p.y + 4, class: 'place' + (s.call ? '' : ' passed') }); t.textContent = names(s.place); map.append(t);
  }
  for (const f of page.found) {
    const p = st.at(f.s);
    const star = svgEl('text', { x: p.x - 7, y: p.y + 5, class: 'star' }); star.textContent = '★'; map.append(star);
  }
  const mapBox = h('div', { class: 'map' }, map);
  // the photographs stuck beside the line, alternately left and right, kept apart
  // from the top of the page down (the far end of the line first), so each keeps clear of the one above
  let lastY = [-1e9, -1e9];
  photos.sort((a, b) => b.s - a.s).forEach((p, i) => {
    const url = URL.createObjectURL(p.jpeg); urls.push(url);
    const at = st.at(Math.max(st.first, Math.min(st.last, p.s))), side = 0;
    let y = at.y / H * 100; y = Math.max(y, lastY[side]! + 22); lastY[side] = y;
    mapBox.append(h('figure', { class: `snap ${side ? 'r' : 'l'}`, style: `top:${Math.min(92, y).toFixed(1)}%;--tilt:${(wob(i, 9) * 9).toFixed(1)}deg` },
      h('img', { src: url, alt: `${p.where}, ${hhmm(p.clock)}` }), h('figcaption', {}, p.where)));
  });
  const date = new Date(page.date + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const stub = h('div', { class: 'stub' + (page.ticket.checked ? ' clipped' : '') }, h('b', {}, 'OFF-PEAK DAY S'), h('span', {}, `${page.from.toUpperCase()} → ${page.to.toUpperCase()}`), h('span', {}, ticketDate(page.date)),
    page.ticket.checked ? h('i', { class: 'mark' }, `${page.ticket.by} ${hhmm(page.ticket.clock)}`) : null);
  const lore = page.found.length ? h('ul', { class: 'lore' }, ...page.found.map(f => h('li', {}, h('b', {}, `★ ${f.name}`), h('span', {}, ` · ${hhmm(f.clock)}. ${f.text}`)))) : null;
  const end = page.arrived !== null ? `Arrived ${hhmm(page.arrived)}.` : current ? 'On the way.' : '';
  const checked = page.ticket.checked ? ` Ticket checked by the ${page.ticket.by === 'NT' ? 'conductor' : 'train manager'} at ${hhmm(page.ticket.clock)}.` : '';
  // the Daily journey's stamp, inked on the page, with the day of the streak it made
  const stamp = page.daily ? h('div', { class: 'daily-stamp', role: 'img', 'aria-label': `Daily journey${page.daily > 1 ? `, day ${page.daily} in a row` : ''}` }, h('b', {}, 'Daily'), h('span', {}, page.daily > 1 ? `day ${page.daily}` : 'journey')) : null;
  return h('article', { class: 'page' + (current ? ' now' : '') },
    stub, stamp,
    h('header', {}, h('h4', {}, date), h('p', {}, page.train), h('p', { class: 'aside' }, `${end}${checked}`)),
    mapBox, lore);
}

export function buildJournal(route: RouteDef): Journal {
  const book = h('div', { class: 'book' });
  let o!: Journal;
  const body = h('div', { class: 'panel journal' }, closeButton(() => o), h('h3', {}, 'Journal'), book);
  o = overlay('Journal', body, 'for-journal') as Journal;
  let urls: string[] = [];
  o.onClose = () => { for (const u of urls) URL.revokeObjectURL(u); urls = []; };
  o.show = async (current: string) => {
    for (const u of urls) URL.revokeObjectURL(u); urls = [];
    const photos = await listPhotos();
    const ps = pages().filter(p => p.route === route.id && (p.id === current || hasNews(p) || photos.some(x => x.journey === p.id)));
    book.replaceChildren(...(ps.length ? ps.map(p => { try { return pageEl(route, p, photos.filter(x => x.journey === p.id), urls, p.id === current); } catch (e) { console.warn("journal page", e); return h("div", {}); } })
      : [h('p', { class: 'muted' }, 'Nothing yet: your journeys will be written up here, with your photographs, your ticket and anything you notice on the way.')]));
    o.open();
  };
  return o;
}
