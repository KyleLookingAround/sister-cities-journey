// The Coverage page (coverage.html): a map of every country and station built, drawn as SVG from simplified Natural Earth
// outlines (src/data/coverage-map.json) and the corridors' own coordinates, with a tap-to-zoom on a region, then a card per
// region and per country with its percentages (src/data/coverage.json, written by tools/coverage.mjs at each build). Its
// own page and script: nothing here is in the game's bundle.
import './ui/styles/tokens.css';
import './ui/styles/coverage.css';
import coverageJson from './data/coverage.json';
import outlinesJson from './data/coverage-map.json';

interface Part { id: string; score: number; detail: string }
interface Cat { id: string; score: number; parts: Part[] }
interface Region { id: string; name: string; country: string; status: string; overall: number; categories: Cat[]; facts: { stations: number; stops: number; corridors: number; km: number; terrainTiles: number; worldSquares: number } }
interface Planned { id: string; name: string; country: string; status: string; why: string; points: [number, number][] }
interface Country { id: string; name: string; status: string; regions: string[]; planned: string[]; overall?: number; categories?: Cat[] }
interface Info { id: string; label: string; weight: number; parts: { id: string; label: string; weight: number; how: string }[] }
interface SkRegion { id: string; name: string; country: string; stations: number; corridors: number; km: number; patterns: number; builtStations: number; builtCorridors: number }
interface Skeleton { countries?: { id: string; name: string; stations: number; corridors: number; km: number; patterns: number; regions: number }[]; totals: { stations: number; corridors: number; patterns: number; km: number; regions: number }; regions: SkRegion[]; lines: { region: string; points: [number, number][] }[]; places: [number, number][]; how: string }
interface Coverage { skeleton: Skeleton | null; categories: Info[]; regions: Region[]; planned: Planned[]; countries: Country[]; places: { id: string; name: string; lat: number; lon: number; region: string; kind: string }[]; lines: { id: string; region: string; points: [number, number][] }[]; sources: string[] }
const D = coverageJson as unknown as Coverage;
const OUT = outlinesJson as unknown as { unit: number; countries: { iso: string; name: string; rings: number[][] }[] };

/** An element with attributes and children (the game's own helper is left out so this page shares no script with the game). */
function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string | ((e: Event) => void) | undefined> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (v === undefined) continue; if (typeof v === 'function') el.addEventListener(k.slice(2), v); else el.setAttribute(k, v); }
  el.append(...kids);
  return el;
}
const NS = 'http://www.w3.org/2000/svg';
const COS = 0.64;   // longitude's squeeze at about 50 degrees north: x = lon * COS, y = -lat, both in degrees
const X = (lon: number) => lon * COS, Y = (lat: number) => -lat;
function s<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}, cls = ''): SVGElementTagNameMap[K] {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  if (cls) el.setAttribute('class', cls);
  return el;
}
const info = new Map(D.categories.map(c => [c.id, c]));
const partInfo = (cat: string, id: string) => info.get(cat)?.parts.find(p => p.id === id);
const colour = new Map(D.regions.map((r, i) => [r.id, `var(--cov-${i % 6 + 1})`]));
const countryName = new Map(D.countries.map(c => [c.id, c.name]));

interface Box { x0: number; y0: number; x1: number; y1: number }
const boxOf = (pts: [number, number][]): Box => ({ x0: Math.min(...pts.map(p => X(p[1]))), x1: Math.max(...pts.map(p => X(p[1]))), y0: Math.min(...pts.map(p => Y(p[0]))), y1: Math.max(...pts.map(p => Y(p[0]))) });
const regionPts = (id: string): [number, number][] => [...D.places.filter(p => p.region === id).map(p => [p.lat, p.lon] as [number, number]), ...D.lines.filter(l => l.region === id).flatMap(l => l.points)];

// ---- the map
const svg = s('svg', { class: 'map', role: 'img', 'aria-label': 'A map of the countries and stations built so far' });
const sized: { el: Element; attr: string; px: number }[] = [];
const size = (el: Element, attr: string, px: number) => { sized.push({ el, attr, px }); return el; };
const land = s('g'), names = s('g'), planG = s('g'), lineG = s('g'), dotG = s('g'), skG = s('g');
// the skeleton under everything built: its lines thin and its stations small, all one quiet colour
if (D.skeleton) {
  for (const l of D.skeleton.lines) skG.append(s('polyline', { points: l.points.map(([la, lo]) => `${X(lo).toFixed(3)},${Y(la).toFixed(3)}`).join(' ') }, 'skline'));
  for (const [la, lo] of D.skeleton.places) skG.append(size(s('circle', { cx: X(lo).toFixed(3), cy: Y(la).toFixed(3) }, 'skdot'), 'r', 1.4));
}
const built = new Set(D.countries.filter(c => c.status === 'built').map(c => c.id));
const planned = new Set(D.countries.filter(c => c.status !== 'built').map(c => c.id));
for (const c of OUT.countries) {
  const d = c.rings.map(r => { let o = ''; for (let i = 0; i < r.length; i += 2) o += `${i ? 'L' : 'M'}${(X((r[i] ?? 0) * OUT.unit)).toFixed(3)} ${(Y((r[i + 1] ?? 0) * OUT.unit)).toFixed(3)}`; return o + 'Z'; }).join('');
  land.append(s('path', { d }, `land${built.has(c.iso) ? ' built' : planned.has(c.iso) ? ' planned' : ''}`));
}
for (const c of D.countries.filter(x => x.status === 'built')) {
  const pts = D.places.filter(p => D.regions.find(r => r.id === p.region)?.country === c.id);
  if (!pts.length) continue;
  const b = boxOf(pts.map(p => [p.lat, p.lon])); const t = s('text', { x: (b.x0 + b.x1) / 2, y: b.y1 + 0.55 }, 'cname'); t.textContent = c.name; names.append(size(t, 'font-size', 11));
}
const regionEls = new Map<string, Element[]>();
const note = (id: string, el: Element) => { regionEls.set(id, [...(regionEls.get(id) ?? []), el]); };
for (const l of D.lines) {
  const pts = l.points.map(([la, lo]) => `${X(lo).toFixed(4)},${Y(la).toFixed(4)}`).join(' ');
  const line = s('polyline', { points: pts, stroke: colour.get(l.region) ?? 'var(--accent)' }, 'line'), hit = s('polyline', { points: pts }, 'hit');
  hit.addEventListener('click', () => focus(l.region)); lineG.append(line, hit);
}
for (const p of D.planned) {
  if (p.points.length > 1) planG.append(s('polyline', { points: p.points.map(([la, lo]) => `${X(lo).toFixed(4)},${Y(la).toFixed(4)}`).join(' ') }, 'plan'));
  for (const [la, lo] of p.points) {
    const c = size(s('circle', { cx: X(lo), cy: Y(la) }, 'pdot'), 'r', 4), hot = size(s('circle', { cx: X(lo), cy: Y(la) }, 'hot'), 'r', 14);
    hot.addEventListener('click', () => focus(p.id)); planG.append(c, hot);
  }
  const first = p.points[0]; if (first) { const t = s('text', { x: X(first[1]) + 0.1, y: Y(first[0]) - 0.1 }, 'pname'); t.textContent = p.name; planG.append(size(t, 'font-size', 11)); note(p.id, t); }
}
for (const p of D.places) {
  const c = size(s('circle', { cx: X(p.lon), cy: Y(p.lat), fill: colour.get(p.region) ?? 'var(--accent)' }, `dot ${p.kind === 'station' ? 'station' : 'stop'}`), 'r', p.kind === 'station' ? 4.5 : 3.2);
  c.setAttribute('data-place', p.id);
  const hot = size(s('circle', { cx: X(p.lon), cy: Y(p.lat) }, 'hot'), 'r', 14); hot.addEventListener('click', () => focus(p.region));
  const t = s('text', { x: X(p.lon) , y: Y(p.lat) }, 'sname'); t.textContent = p.name; t.setAttribute('data-region', p.region);
  size(t, 'font-size', 11); note(p.region, t);
  dotG.append(c, hot, t);
}
svg.append(land, names, skG, planG, lineG, dotG);

// ---- the view: a box in map units, fitted to the picture's shape, eased to when it changes
let view: Box = { x0: 0, y0: 0, x1: 1, y1: 1 }, focused: string | null = null, anim = 0;
const fit = (b: Box, pad: number, min: number): Box => {
  const r = svg.getBoundingClientRect(), a = (r.width || 4) / (r.height || 3);
  let w = Math.max(b.x1 - b.x0, min) * (1 + pad), hh = Math.max(b.y1 - b.y0, min) * (1 + pad);
  if (w / hh < a) w = hh * a; else hh = w / a;
  const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
  return { x0: cx - w / 2, x1: cx + w / 2, y0: cy - hh / 2, y1: cy + hh / 2 };
};
function apply(b: Box): void {
  view = b; svg.setAttribute('viewBox', `${b.x0} ${b.y0} ${b.x1 - b.x0} ${b.y1 - b.y0}`);
  const k = (b.x1 - b.x0) / (svg.getBoundingClientRect().width || 1);
  for (const o of sized) o.el.setAttribute(o.attr, (o.px * k).toFixed(5));
}
function goTo(b: Box, instant = false): void {
  cancelAnimationFrame(anim);
  const from = view, t0 = performance.now(), ms = instant || matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 450;
  const step = (now: number): void => {
    const t = ms ? Math.min(1, (now - t0) / ms) : 1, e = t * t * (3 - 2 * t), mix = (a: number, c: number) => a + (c - a) * e;
    apply({ x0: mix(from.x0, b.x0), y0: mix(from.y0, b.y0), x1: mix(from.x1, b.x1), y1: mix(from.y1, b.y1) });
    if (t < 1) anim = requestAnimationFrame(step);
  };
  step(t0);
}
const all = (): Box => boxOf([...D.regions.flatMap(r => regionPts(r.id)), ...D.planned.flatMap(p => p.points)]);
const target = (): Box => focused ? fit(boxOf(D.planned.find(p => p.id === focused)?.points ?? regionPts(focused)), 0.5, 0.12) : fit(all(), 0.18, 0.5);
const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Zoom to a region' });
function focus(id: string | null): void {
  focused = id === focused ? null : id;
  svg.classList.toggle('zoomed', !!focused);
  svg.querySelectorAll('.sname,.pname').forEach(e => e.classList.remove('on'));
  if (focused) (regionEls.get(focused) ?? []).forEach(e => e.classList.add('on'));
  chips.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.id === (focused ?? 'all'))));
  document.querySelectorAll('.card').forEach(c => c.classList.toggle('on', !!focused && (c as HTMLElement).dataset.id === focused));
  goTo(target());
}
const chip = (id: string, label: string, c?: string, pl = false) => h('button', { type: 'button', 'data-id': id, 'aria-pressed': 'false', class: pl ? 'pl' : '', style: c ? `--c:${c}` : undefined, onclick: () => (id === 'all' ? focus(null) : focus(id)) }, h('i'), label);
chips.append(chip('all', 'All built'), ...D.regions.map(r => chip(r.id, r.name, colour.get(r.id))), ...D.planned.map(p => chip(p.id, p.name, undefined, true)));
chips.querySelector('button')?.setAttribute('aria-pressed', 'true');

// ---- the cards
const pct = (n: number) => `${n}%`;
const bar = (n: number) => h('div', { class: 'bar', role: 'presentation' }, h('i', { style: `width:${n}%` }));
function cats(list: Cat[]): HTMLElement[] {
  return list.map(c => {
    const ci = info.get(c.id);
    return h('details', { class: 'cat' },
      h('summary', {}, h('b', {}, ci?.label ?? c.id), h('span', {}, pct(c.score)), bar(c.score)),
      h('ul', { class: 'parts' }, ...c.parts.map(p => { const pi = partInfo(c.id, p.id); return h('li', {}, h('div', { class: 'row' }, h('span', {}, pi?.label ?? p.id), h('span', {}, pct(p.score))), bar(p.score), h('small', {}, p.detail), h('small', {}, pi?.how ?? '')); })));
  });
}
function regionCard(r: Region): HTMLElement {
  const f = r.facts;
  return h('article', { class: 'card panel', id: `r-${r.id}`, 'data-id': r.id, style: `--c:${colour.get(r.id)}` },
    h('header', {}, h('div', {}, h('div', { class: 'label' }, countryName.get(r.country) ?? r.country), h('h3', {}, r.name)), h('div', { class: 'pct', 'aria-label': `${r.overall} per cent overall` }, pct(r.overall))),
    bar(r.overall),
    h('p', { class: 'facts' }, `${f.stations} ${f.stations === 1 ? 'station' : 'stations'}${f.stops ? `, ${f.stops} ${f.stops === 1 ? 'stop' : 'stops'}` : ''} · ${f.corridors} ${f.corridors === 1 ? 'corridor' : 'corridors'}, ${f.km} km · ${f.worldSquares} world squares`),
    ...cats(r.categories),
    h('button', { class: 'btn', type: 'button', onclick: () => { svg.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); if (focused !== r.id) focus(r.id); } }, 'Show on the map'));
}
const plannedCard = (p: Planned) => h('article', { class: 'card panel', id: `r-${p.id}`, 'data-id': p.id },
  h('header', {}, h('div', {}, h('div', { class: 'label' }, countryName.get(p.country) ?? p.country), h('h3', {}, p.name)), h('span', { class: 'badge' }, p.status === 'in progress' ? 'In progress' : 'Planned')),
  h('p', { class: 'muted' }, p.why),
  h('button', { class: 'btn', type: 'button', onclick: () => { svg.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); if (focused !== p.id) focus(p.id); } }, 'Show on the map'));
const countryCard = (c: Country) => c.categories && c.overall !== undefined
  ? h('article', { class: 'card panel', id: `c-${c.id}` },
    h('header', {}, h('div', {}, h('div', { class: 'label' }, 'Country'), h('h3', {}, c.name)), h('div', { class: 'pct', 'aria-label': `${c.overall} per cent overall` }, pct(c.overall))),
    bar(c.overall), h('p', { class: 'facts' }, `The mean of ${c.regions.map(id => D.regions.find(r => r.id === id)?.name).join(', ')}${c.planned.length ? `; still to come: ${c.planned.map(id => D.planned.find(p => p.id === id)?.name).join(', ')}` : ''}`), ...cats(c.categories))
  : h('article', { class: 'card panel', id: `c-${c.id}` }, h('header', {}, h('div', {}, h('div', { class: 'label' }, 'Country'), h('h3', {}, c.name)), h('span', { class: 'badge' }, c.status === 'in progress' ? 'In progress' : 'Planned')),
    h('p', { class: 'muted' }, `Still to come: ${c.planned.map(id => D.planned.find(p => p.id === id)?.name).join(', ')}`));

/** The skeleton beside what's built, region by region. */
function skeletonCard(k: Skeleton): HTMLElement {
  const t = k.totals;
  return h('article', { class: 'card panel sk' },
    h('header', {}, h('div', {}, h('div', { class: 'label' }, 'Tier 0'), h('h3', {}, 'The skeleton')), h('span', { class: 'badge' }, `${t.stations} stations`)),
    h('p', { class: 'facts' }, `${t.corridors} lines (${t.km} km) and ${t.patterns} service patterns in ${t.regions} regions, drawn grey on the map.`),
    h('p', { class: 'muted' }, k.how),
    h('div', { class: 'skwrap' }, h('table', { class: 'sktable' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Country'), h('th', {}, 'Stations'), h('th', {}, 'Lines'), h('th', {}, 'km'), h('th', {}, 'Regions'))),
      h('tbody', {}, ...(k.countries ?? []).map(c => h('tr', {}, h('td', {}, c.name), h('td', {}, String(c.stations)), h('td', {}, String(c.corridors)), h('td', {}, String(c.km)), h('td', {}, String(c.regions))))))),
    h('details', { class: 'cat' }, h('summary', {}, h('b', {}, 'Tier 0 and built, by region')),
      h('table', { class: 'sktable' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Region'), h('th', {}, 'Country'), h('th', {}, 'Tier 0 stations'), h('th', {}, 'Lines'), h('th', {}, 'Built stations'), h('th', {}, 'Built lines'))),
        h('tbody', {}, ...k.regions.map(r => h('tr', {}, h('td', {}, r.name), h('td', {}, r.country), h('td', {}, String(r.stations)), h('td', {}, String(r.corridors)), h('td', {}, String(r.builtStations)), h('td', {}, String(r.builtCorridors))))))));
}

const app = document.getElementById('app')!;
app.append(h('main', { class: 'cov' },
  h('div', { class: 'top' }, h('div', {}, h('div', { class: 'label' }, 'Window Seat'), h('h1', {}, 'Coverage'), h('p', { class: 'muted' }, 'How much is built, roughly. Worked out from the data at each build.')),
    h('a', { class: 'btn', href: './' }, 'Back to game')),
  h('div', { class: 'layout' },
    h('div', { class: 'mapbox panel' }, svg, chips),
    h('div', { class: 'cards' },
      h('section', {}, h('h2', {}, 'Regions'), ...D.regions.map(regionCard), ...D.planned.map(plannedCard)),
      ...(D.skeleton ? [h('section', {}, h('h2', {}, 'Tier 0'), skeletonCard(D.skeleton))] : []),
      h('section', {}, h('h2', {}, 'Countries'), ...D.countries.map(countryCard)))),
  h('div', { class: 'foot' }, h('p', {}, 'Each score is what the data holds over a target, capped at 100: a rough guide, not a promise. What each one counts is under its bar.'), ...D.sources.map(t => h('p', {}, t)))));
document.title = 'Coverage · Window Seat';
goTo(target(), true);
new ResizeObserver(() => goTo(target(), true)).observe(svg);
