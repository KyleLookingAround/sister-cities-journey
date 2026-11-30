// The Coverage page (coverage.html): the map of every region the network has, built or in outline (src/ui/coverage-map.ts),
// the legend and layer toggles, and the card of whatever is tapped: a region with its scores, what's built against
// the skeleton, its lines, icons and packs; a country; a planned region; and the hosted-storage meter. The numbers
// are src/data/coverage.json, written by tools/coverage.mjs at each build. Its own page and script: nothing here is
// in the game's bundle.
import './ui/styles/tokens.css';
import './ui/styles/coverage.css';
import coverageJson from './data/coverage.json';
import backdropJson from './data/coverage-map.json';
import { CoverageMap, type Toggles } from './ui/coverage-map.ts';
import type { Cat, Country, Coverage, Icon, Planned } from './ui/coverage-types.ts';

const D = coverageJson as unknown as Coverage;
document.documentElement.classList.add('cov-page');

/** An element with attributes and children (the game's own helper is left out so this page shares no script with the game). */
function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string | ((e: Event) => void) | undefined> = {}, ...kids: (Node | string | null)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (v === undefined) continue; if (typeof v === 'function') el.addEventListener(k.slice(2), v); else el.setAttribute(k, v); }
  for (const c of kids) if (c !== null) el.append(c);
  return el;
}
const n = (v: number): string => v.toLocaleString('en-GB');
const pct = (v: number): string => `${v}%`;
const share = (a: number, b: number): number => (b ? Math.round(a / b * 100) : 0);
const bar = (v: number): HTMLElement => h('div', { class: 'bar', role: 'presentation' }, h('i', { style: `width:${Math.max(0, Math.min(100, v))}%` }));
const info = new Map(D.categories.map(c => [c.id, c]));
const countryOf = new Map(D.countries.map(c => [c.id, c]));
const plannedOf = new Map(D.planned.map(p => [p.id, p]));
const areaIndex = new Map(D.areas.map((a, i) => [a.id, i]));
const regionOf = new Map(D.regions.map(r => [r.id, r]));
const cname = (iso: string): string => countryOf.get(iso)?.name ?? iso;

// ---- the cards
function cats(list: Cat[]): HTMLElement[] {
  return list.map(c => h('details', { class: 'cat' },
    h('summary', {}, h('b', {}, info.get(c.id)?.label ?? c.id), h('span', {}, pct(c.score)), bar(c.score)),
    h('ul', { class: 'parts' }, ...c.parts.map(p => { const pi = info.get(c.id)?.parts.find(x => x.id === p.id); return h('li', {}, h('div', { class: 'row' }, h('span', {}, pi?.label ?? p.id), h('span', {}, pct(p.score))), bar(p.score), h('small', {}, p.detail), h('small', {}, pi?.how ?? '')); }))));
}
/** A row of a built-against-skeleton comparison: what's built of the whole, as a bar. */
const against = (label: string, built: number, all: number, unit: string): HTMLElement =>
  h('div', { class: 'against' }, h('div', { class: 'row' }, h('span', {}, label), h('span', {}, `${n(built)} of ${n(all)} ${unit}`)), bar(share(built, all)));
function icons(list: Icon[], heading = 'Icons'): HTMLElement | null {
  if (!list.length) return null;
  const have = list.filter(i => i[3]).length;
  return h('div', { class: 'icons' }, h('div', { class: 'label' }, `${heading}: ${have} of ${list.length} to ride`),
    h('ul', {}, ...list.map(i => h('li', { class: i[3] ? 'yes' : 'no' }, h('span', { class: 'mark', 'aria-hidden': 'true' }, i[3] ? '✓' : '○'), h('span', {}, `${i[1]} (${i[2]})`), h('small', {}, i[3] ? 'a line to ride' : 'still to build')))));
}
const packs = (list: string[]): HTMLElement | null => (list.length ? h('p', { class: 'facts' }, `Packs here: ${list.join(', ')}.`) : null);
const trains = (c: Country | undefined): HTMLElement | null => (c?.units.length ? h('p', { class: 'facts' }, `Trains for ${c.name}: ${c.units.length} ${c.units.length === 1 ? 'unit' : 'units'} (${c.units.slice(0, 6).join(', ')}${c.units.length > 6 ? ', ...' : ''}).`) : null);
const zoomBtn = (label: string, fn: () => void): HTMLElement => h('button', { class: 'btn', type: 'button', onclick: fn }, label);

function areaCard(i: number): HTMLElement {
  const a = D.areas[i]!, r = regionOf.get(a.id), c = countryOf.get(a.country);
  const head = h('header', {}, h('div', {}, h('div', { class: 'label' }, cname(a.country)), h('h3', {}, a.name)), r ? h('div', { class: 'pct', 'aria-label': `${r.overall} per cent overall` }, pct(r.overall)) : h('span', { class: 'badge sk' }, 'Skeleton only'));
  return h('article', { class: `card panel${r ? ' built' : ''}` }, head,
    r ? bar(r.overall) : h('p', { class: 'muted' }, 'Outline: its stations and lines are drawn from OpenStreetMap, with made-up timetables and flat ground. Nothing here is built in detail yet, so it has no score.'),
    h('div', { class: 'label' }, 'Built against the skeleton'),
    against('Stations', a.builtStations, a.stations, 'built'),
    against('Lines', a.builtLines, a.builtLines + a.lines, `built (${n(a.builtKm)} km built, ${n(a.km)} km skeleton)`),
    a.tramLines || a.tramStops ? h('p', { class: 'facts' }, `Trams and metros: ${a.tramLines} ${a.tramLines === 1 ? 'line' : 'lines'}, ${n(a.tramStops)} stops (${n(a.tramKm)} km).`) : null,
    ...(r ? cats(r.categories) : []),
    r?.lines.length ? h('details', { class: 'cat' }, h('summary', {}, h('b', {}, 'Built lines'), h('span', {}, String(r.lines.length)), h('span', { class: 'sub' }, 'each scored on its own: track, stations, landmarks')),
      h('ul', { class: 'parts' }, ...r.lines.map(l => h('li', {}, h('div', { class: 'row' }, h('span', {}, `${l.name} (${l.km} km${l.mode === 'rail' ? '' : ', ' + l.mode})`), h('span', {}, pct(l.score))), bar(l.score))))) : null,
    icons(a.icons), packs(a.packs), trains(c),
    zoomBtn('Zoom to this region', () => map.fitArea(i)));
}
function countryCard(c: Country): HTMLElement {
  const built = c.overall !== undefined && c.categories;
  const builtList = D.areas.map((a, i) => ({ a, i })).filter(x => x.a.country === c.id && x.a.built);
  return h('article', { class: `card panel${built ? ' built' : ''}` },
    h('header', {}, h('div', {}, h('div', { class: 'label' }, 'Country'), h('h3', {}, c.name)), built ? h('div', { class: 'pct', 'aria-label': `${c.overall} per cent overall` }, pct(c.overall!)) : h('span', { class: 'badge sk' }, c.areas ? 'Skeleton only' : c.status === 'in progress' ? 'In progress' : 'Planned')),
    built ? bar(c.overall!) : h('p', { class: 'muted' }, c.areas ? 'Its stations and lines are drawn from OpenStreetMap; nothing is built in detail yet, so it has no score.' : 'Nothing here yet.'),
    c.areas ? h('p', { class: 'facts' }, `${c.areas} ${c.areas === 1 ? 'region' : 'regions'}: ${c.builtAreas} built, ${c.areas - c.builtAreas} skeleton only.`) : null,
    c.areas ? h('div', { class: 'label' }, 'Built against the skeleton') : null,
    c.areas ? against('Stations', c.builtStations, c.stations, 'built') : null,
    c.areas ? against('Lines', c.builtLines, c.builtLines + c.lines, 'built') : null,
    c.tramLines || c.tramStops ? h('p', { class: 'facts' }, `Trams and metros: ${c.tramLines} lines, ${n(c.tramStops)} stops.`) : null,
    ...(built ? cats(c.categories!) : []),
    icons(c.icons, 'Icons in its pack'), trains(c),
    builtList.length ? h('div', { class: 'chips' }, ...builtList.map(x => h('button', { type: 'button', onclick: () => pickArea(x.i, true) }, x.a.name))) : null,
    c.bbox ? zoomBtn('Zoom to the country', () => map.fitLatLon([[c.bbox![1], c.bbox![0]], [c.bbox![3], c.bbox![2]]])) : null);
}
function plannedCard(p: Planned): HTMLElement {
  return h('article', { class: 'card panel' },
    h('header', {}, h('div', {}, h('div', { class: 'label' }, cname(p.country)), h('h3', {}, p.name)), h('span', { class: 'badge' }, p.status === 'in progress' ? 'In progress' : 'Planned')),
    h('p', { class: 'muted' }, p.why), zoomBtn('Show on the map', () => map.fitLatLon(p.points)));
}
function storageCard(): HTMLElement {
  const s = D.storage, used = s.bytes / s.plan * 100, after = (s.bytes + s.nextMb * 1048576) / s.plan * 100, mb = (b: number): string => `${Math.round(b / 104857.6) / 10} MB`;
  return h('article', { class: 'card panel' },
    h('header', {}, h('div', {}, h('div', { class: 'label' }, 'Storage'), h('h3', {}, 'Hosted tiles')), h('div', { class: 'pct', 'aria-label': `${Math.round(used)} per cent of the plan` }, pct(Math.round(used)))),
    h('div', { class: 'bar meter', role: 'presentation' }, h('i', { style: `width:${Math.min(100, used)}%` }), s.nextMb ? h('i', { class: 'next', style: `width:${Math.max(0, Math.min(100, after) - Math.min(100, used))}%` }) : null),
    h('p', { class: 'facts' }, `${mb(s.bytes)} of the 1 GB plan, ${mb(s.gzip)} gzipped, over ${s.lines.length} hosted lines.${s.nextMb ? ` The next batch in the ranking (${s.next.map(x => x.name.replace(/ \(.*$/, '')).join('; ')}) adds about ${s.nextMb} MB, to ${Math.round(after)}%.` : ''}`),
    h('details', { class: 'cat' }, h('summary', {}, h('b', {}, 'Largest lines')), h('ul', { class: 'parts' }, ...s.lines.slice(0, 8).map(l => h('li', {}, h('div', { class: 'row' }, h('span', {}, l.id), h('span', {}, mb(l.bytes))), bar(share(l.bytes, s.lines[0]?.bytes ?? 1)))))));
}
function overview(): HTMLElement {
  const st = D.countries.reduce((t, c) => t + c.stations, 0), bt = D.countries.reduce((t, c) => t + c.builtStations, 0);
  const regs = D.areas.length, bl = D.areas.filter(a => a.built).length;
  return h('article', { class: 'card panel' },
    h('header', {}, h('div', {}, h('div', { class: 'label' }, 'Overview'), h('h3', {}, 'What the map shows'))),
    h('p', { class: 'muted' }, 'Tap a region for its card. A region is coloured by how much of it is built; one with only the skeleton (tier 0: every station and line from OpenStreetMap) has no score and is left in its own colour. Where there are no stations the ground is plain.'),
    against('Regions', bl, regs, 'built'), against('Stations', bt, st, 'built'),
    h('p', { class: 'facts' }, `${D.countries.filter(c => c.areas).length} countries with stations; ${D.planned.length} regions planned.`));
}

// ---- the page
const toggles: Toggles = { built: true, skeleton: true, trams: true, stations: true };
const peek = h('div', { class: 'peek', hidden: '' }), sel = h('div', { class: 'sel', id: 'selected', tabindex: '-1' });
const showCard = (card: HTMLElement, text: string): void => { sel.replaceChildren(card); peek.hidden = false; peek.replaceChildren(h('span', {}, text), h('button', { class: 'btn', type: 'button', onclick: () => { sel.scrollIntoView({ behavior: 'smooth', block: 'start' }); sel.focus({ preventScroll: true }); } }, 'Details')); };
function pickArea(i: number, zoom: boolean): void {
  const a = D.areas[i]!, r = regionOf.get(a.id); map.select(i); if (zoom) map.fitArea(i);
  showCard(areaCard(i), `${a.name}: ${r ? pct(r.overall) : 'skeleton only'}`);
}
function pickCountry(iso: string): void { const c = countryOf.get(iso); if (!c) return; map.select(null, null, iso); showCard(countryCard(c), `${c.name}: ${c.overall !== undefined ? pct(c.overall) : 'skeleton only'}`); }
function pickPlanned(id: string): void { const p = plannedOf.get(id); if (!p) return; map.select(null, id); showCard(plannedCard(p), `${p.name}: ${p.status}`); }
const map = new CoverageMap(D, backdropJson as unknown as { countries: { rings: number[][] }[]; unit: number }, {
  select: (area, planned, country) => { if (area !== null) pickArea(area, false); else if (planned) pickPlanned(planned); else if (country) pickCountry(country); else { map.select(null); peek.hidden = true; sel.replaceChildren(overview()); } },
}, D.planned);
sel.append(overview());
(window as unknown as { __coverage: unknown }).__coverage = { map, data: D };   // for the checks

const ctl = h('div', { class: 'ctl' },
  h('button', { class: 'btn icon', type: 'button', 'aria-label': 'Zoom in', onclick: () => map.zoomBy(2) }, '+'),
  h('button', { class: 'btn icon', type: 'button', 'aria-label': 'Zoom out', onclick: () => map.zoomBy(0.5) }, '−'),
  h('button', { class: 'btn', type: 'button', onclick: () => map.fitHome() }, 'UK'),
  h('button', { class: 'btn', type: 'button', onclick: () => map.fitEurope() }, 'Europe'));
const check = (id: keyof Toggles, label: string, swatch: string): HTMLElement => {
  const box = h('input', { type: 'checkbox', checked: '', 'data-layer': id, onchange: (e: Event) => { toggles[id] = (e.target as HTMLInputElement).checked; map.setToggles({ ...toggles }); } });
  return h('label', { class: 'tog' }, box, h('i', { class: `sw ${swatch}` }), h('span', {}, label));
};
const layers = h('details', { class: 'layers' }, h('summary', { class: 'btn' }, 'Layers'),
  h('div', { class: 'layerbox panel' }, check('built', 'Built lines', 'built'), check('skeleton', 'Skeleton lines', 'skel'), check('trams', 'Trams and metros', 'tram'), check('stations', 'Stations', 'dot')));
const legend = h('div', { class: 'legend' },
  h('div', { class: 'ramp' }, h('span', {}, '0%'), h('div', { class: 'rampbar', role: 'presentation' }), h('span', {}, '100% built')),
  h('div', { class: 'keys' },
    h('span', {}, h('i', { class: 'sw skeleton' }), 'Skeleton only'), h('span', {}, h('i', { class: 'sw nodata' }), 'No stations'),
    h('span', {}, h('i', { class: 'sw built' }), 'Built line'), h('span', {}, h('i', { class: 'sw skel' }), 'Skeleton line'), h('span', {}, h('i', { class: 'sw tram' }), 'Tram, metro')));

// every region by name, for a keyboard or a screen reader (the map is a picture)
const index = h('details', { class: 'cat index' }, h('summary', {}, h('b', {}, 'All regions'), h('span', {}, String(D.areas.length))),
  ...D.countries.filter(c => c.areas).map(c => h('div', { class: 'ix' }, h('div', { class: 'label' }, c.name),
    h('div', { class: 'chips' }, h('button', { type: 'button', onclick: () => { pickCountry(c.id); if (c.bbox) map.fitLatLon([[c.bbox[1], c.bbox[0]], [c.bbox[3], c.bbox[2]]]); } }, `All of ${c.name}`),
      ...D.areas.map((a, i) => ({ a, i })).filter(x => x.a.country === c.id).map(x => h('button', { type: 'button', class: x.a.built ? 'bt' : '', onclick: () => pickArea(x.i, true) }, x.a.name))))));

document.getElementById('app')!.append(h('main', { class: 'cov' },
  h('div', { class: 'top' }, h('div', {}, h('div', { class: 'label' }, 'Window Seat'), h('h1', {}, 'Coverage'), h('p', { class: 'muted' }, 'How much is built, region by region. Worked out from the data at each build.')),
    h('a', { class: 'btn', href: './' }, 'Back to game')),
  h('div', { class: 'layout' },
    h('div', { class: 'mapbox panel' }, h('div', { class: 'mapwrap' }, map.canvas, layers, ctl), peek, legend),
    h('div', { class: 'cards' }, sel, storageCard(), index,
      D.planned.length ? h('section', {}, h('h2', {}, 'Planned'), ...D.planned.map(plannedCard)) : null)),
  h('div', { class: 'foot' }, h('p', {}, 'Each score is what the data holds over a target, capped at 100: a rough guide, not a promise. What each one counts is under its bar.'), ...D.sources.map(t => h('p', {}, t)))));
document.title = 'Coverage · Window Seat';
