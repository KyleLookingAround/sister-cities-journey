// The journey and station pages' HTML (docs/DESIGN.md, Journey and station pages): plain static pages, readable with no
// script, their key facts in complete sentences near the top (what gets quoted), every sentence made from the facts
// (tools/pages/facts.mjs) and a language's fixed phrases (tools/pages/strings/<lang>.json), never written by hand. One
// address per language: English at the root (the x-default), the others under their language code; hreflang links
// between the versions. The styles are tools/pages/pages.css on the page tokens, inlined.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { root, countryShort } from './facts.mjs';
import { shownName } from './names.mjs';
// the structured data, typed against schema.org (tools/pages/ld.ts, schema-dts; tsx is registered by facts.mjs)
const { breadcrumbs, trainTrip, trainStation } = await import('./ld.ts');

export const site = JSON.parse(readFileSync(join(root, 'src/data/site.json'), 'utf8'));
// the page tokens (the block before the world's) and the pages' own, inlined: one request a page
const tokens = readFileSync(join(root, 'src/ui/styles/tokens.css'), 'utf8');
const pageTokens = tokens.slice(tokens.indexOf(':root{'), tokens.indexOf('/* the world')) + '}\n' + tokens.slice(tokens.lastIndexOf('/* the journey and station pages'));
const CSS = (pageTokens + readFileSync(join(root, 'tools/pages/pages.css'), 'utf8')).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s*\n\s*/g, '');

/** Whether a page has a version in a language (set by the build): a link goes to the page's own language where the
 *  target is written in it, else to the English one. */
let avail = (code, path) => true; // eslint-disable-line no-unused-vars
export const setAvailability = fn => { avail = fn; };

/** A line's name on a page: the network's own ("Béziers to Agde" is the line builder's English), as "Béziers – Agde" in another language. */
export const lineName = (L, name) => (L.code !== 'en' && / to /.test(name) ? name.replace(/ to /, ' – ') : name);

export const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The languages there are strings for: code → strings (English's keys are the full set; a language missing any isn't published). */
const STRINGS = Object.fromEntries(readdirSync(join(root, 'tools/pages/strings')).filter(f => f.endsWith('.json')).map(f => [f.slice(0, -5), JSON.parse(readFileSync(join(root, 'tools/pages/strings', f), 'utf8'))]));
export const LANGS = Object.keys(STRINGS);
const OPTIONAL = new Set(['leftOther', 'rightOther', 'leftCell', 'rightCell', 'countryIn', 'gameLang']);
/** The keys a language lacks (English's are the full set). */
export const missing = code => Object.keys(STRINGS.en).filter(k => !(k in STRINGS[code]) && !OPTIONAL.has(k));
export const statusOf = code => STRINGS[code]?.status ?? '';

/** A language's kit: its strings, number formats, plurals, country names and its path prefix. `tag` is the place's own
 *  language tag where there is one (de-CH formats numbers the Swiss way). */
export function kit(code, tag = code === 'en' ? 'en-GB' : code) {
  const S = STRINGS[code], nf = new Intl.NumberFormat(tag, { maximumFractionDigits: 1 }), pr = new Intl.PluralRules(tag), dn = new Intl.DisplayNames([tag], { type: 'region' });
  const L = {
    code, tag, S, pre: code === 'en' ? '' : `${code}/`,
    t: (k, v = {}) => String(S[k] ?? STRINGS.en[k] ?? k).replace(/\{(\w+)\}/g, (_, n) => (v[n] ?? `{${n}}`)),
    pl: (k, n) => { const f = S[k] ?? STRINGS.en[k]; return typeof f === 'string' ? f : f[pr.select(n)] ?? f.other; },
    km: n => `${nf.format(n)} km`, m: n => `${new Intl.NumberFormat(tag).format(Math.round(n))} m`,
    time: mn => (mn >= 90 ? L.t('hoursMinutes', { h: Math.floor(mn / 60), m: mn % 60 }) : L.t('minutes', { m: mn })),
    country: cc => (code === 'en' ? countryShort(cc) : dn.of(cc) ?? cc),
    countryIn: cc => (code === 'en' ? countryShort(cc).replace(/^United/, 'the United') : S.countryIn?.[cc] ?? dn.of(cc) ?? cc),
    list: xs => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ${L.t('and')} ${xs[xs.length - 1]}`),
    cell: side => L.t(side === 'left' ? (S.leftCell ? 'leftCell' : 'left') : side === 'right' ? (S.rightCell ? 'rightCell' : 'right') : 'under'),
  };
  return L;
}

/** A page's frame: head (title, description, canonical, hreflang, robots, Open Graph, JSON-LD), crumbs, body and footer.
 *  `path` is the page's address within a language (journeys/x/); `langs` the languages it's written in. */
export function page(L, { path, title, description, crumbs, body, ld, index, json, langs = ['en'] }) {
  const full = L.pre + path, up = '../'.repeat(full.split('/').filter(Boolean).length), go = to => up + (avail(L.code, to) ? L.pre : '') + to, abs = p => (site.base ? `${site.base}/${p}` : `${up}${p}`);
  const crumbLd = breadcrumbs(crumbs.map(c => [c[0], c[1] !== null ? (site.base || '') + '/' + (c[1] === '' ? '' : L.pre + c[1]) : null]));
  const ldAll = [crumbLd, ...(ld ?? [])];
  const alt = langs.length > 1 ? langs.map(c => `<link rel="alternate" hreflang="${c === 'en' ? 'en-GB' : c}" href="${esc(abs((c === 'en' ? '' : c + '/') + path))}">`).join('') + `<link rel="alternate" hreflang="x-default" href="${esc(abs(path))}">` : '';
  return `<!DOCTYPE html><html lang="${esc(L.code === 'en' ? 'en-GB' : L.code)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(site.base ? abs(full) : './')}">${alt}${index ? '' : '<meta name="robots" content="noindex,follow">'}${json ? `<link rel="alternate" type="application/json" href="${esc(json)}">` : ''}
<meta property="og:type" content="website"><meta property="og:site_name" content="${esc(site.name)}"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:locale" content="${esc(L.tag.replace('-', '_'))}">
<style>${CSS}</style>
<script type="application/ld+json">${JSON.stringify(ldAll.length === 1 ? ldAll[0] : ldAll).replace(/</g, '\\u003c')}</script></head>
<body><header><nav class="crumbs" aria-label="${esc(L.t('explore'))}">${crumbs.map(c => (c[1] !== null ? `<a href="${c[1] === '' ? up : go(c[1])}">${esc(c[0])}</a>` : esc(c[0]))).join(' › ')}</nav>${langs.length > 1 ? `<nav class="crumbs" aria-label="Language">${langs.map(c => (c === L.code ? esc(c.toUpperCase()) : `<a href="${up}${c === 'en' ? '' : c + '/'}${path}" hreflang="${c}">${esc(c.toUpperCase())}</a>`)).join(' · ')}</nav>` : ''}</header>
<main>${body}</main>
<footer><p><a href="${up}">${esc(site.name)}</a>: ${esc(L.t('what'))}. <a href="${go('explore/')}">${esc(L.t('all'))}</a>.${site.support ? ` <a href="${esc(site.support)}" target="_blank" rel="noopener">${esc(L.t('support'))}</a>.` : ''}</p>
<p>${esc(L.t('credits'))}</p></footer>
</body></html>
`;
}

/** A sight's name on a page: Wikidata's in the page's language where it has one (src/data/wikidata.json), else the map's. */
// (not a heritage register's entry for a name: "Baudenkmal D-5-73-134-19 in Zirndorf", a listing's number)
const REGISTER = /^(baudenkmal|bodendenkmal|monument historique|grade i|listed building)|\d{3}|\d-\d/i;
const sightName = (L, s) => { if (L.code === 'en' && s.label) return s.label; const n = L.code !== 'en' ? s.names?.[L.code] : null; return n && !REGISTER.test(n) ? n : s.name; };
/** What's known of a sight, briefly: when it was built, how high, how long (the map's details, else Wikidata's). */
function sightDetail(L, s) {
  const d = s.detail ?? {}, bits = [];
  if (d.built && /^\d{3,4}/.test(String(d.built))) bits.push(L.t('built', { year: String(d.built).slice(0, 4) }));
  if (typeof d.height === 'number' && d.height >= 8) bits.push(L.t('high', { m: L.m(d.height) }));
  if (typeof d.length === 'number' && d.length >= 30) bits.push(L.t('long', { m: L.m(d.length) }));
  return bits.length ? ` <span class="km">(${esc(bits.join(', '))})</span>` : '';
}
/** The journey's sentences: what gets quoted, from the facts and the language's phrases alone. */
export function journeySentences(f, L = kit('en')) {
  const out = [], between = f.stops.length - 2;
  const train = f.kind === 'fast' ? L.t('trainFast') : f.operator ? L.t('trainOp', { operator: f.operator }) : L.t('trainPlain');
  out.push(L.t('lede', { from: f.fromName, to: f.toName, km: L.km(f.distanceKm), time: L.time(f.minutes), train, calling: between > 0 ? L.t('calling', { n: between, stations: L.pl('stations', between) }) : L.t('noCalls') }));
  // a sleeper's night: when it leaves and arrives, where you wake, and the borders it crosses in the dark
  const N = f.night;
  if (N) out.push(L.t(N.wake ? 'night' : N.wakeIn ? 'nightWakeIn' : 'nightNoWake', { from: f.fromName, to: f.toName, leaves: N.leaves, arrives: N.arrives, wake: N.wake ?? '' }));
  if (N && N.countries.length > 1) out.push(L.t('borders', { from: L.countryIn(N.countries[0]), list: L.list(N.countries.slice(1).map(cc => L.countryIn(cc))) }));
  const marks = f.sights.filter(s => s.kind === 'landmark' && s.km > 0.4 && s.km < f.distanceKm - 0.4);
  const L1 = marks.filter(s => s.side === 'left'), R1 = marks.filter(s => s.side === 'right'), best = L1.length >= R1.length ? 'left' : 'right', bestL = best === 'left' ? L1 : R1, other = best === 'left' ? R1 : L1, otherSide = best === 'left' ? 'right' : 'left';
  if (bestL.length) out.push(L.t('sit', { side: L.t(best), from: f.fromName, list: L.list(bestL.slice(0, 2).map(s => L.t('sitItem', { name: sightName(L, s), km: L.km(s.km) }))), more: bestL.length > 2 ? L.t('sitMore', { n: bestL.length - 2, sights: L.pl('sights', bestL.length - 2) }) : '' }));
  if (other.length) out.push(L.t('other', { side: L.t(L.S[otherSide + 'Other'] ? otherSide + 'Other' : otherSide), list: L.list(other.slice(0, 2).map(s => L.t('otherItem', { name: sightName(L, s), km: L.km(s.km) }))) }));
  const single = st => { const n = shownName(st, L.code); return n ? L.t('namedThing', { name: n, m: L.m(st.length) }) : L.t(st.kind === 'tunnel' ? 'genericTunnel' : 'genericViaduct', { m: L.m(st.length) }); };
  const longest = st => { const n = shownName(st, L.code); return n ? L.t('namedThing', { name: n, m: L.m(st.length) }) : L.t('oneOf', { m: L.m(st.length) }); };
  for (const kind of ['viaduct', 'tunnel']) {
    const xs = f.structures.filter(s => s.kind === kind); if (!xs.length) continue;
    const top = [...xs].sort((a, b) => b.length - a.length)[0];
    out.push(xs.length === 1 ? L.t(kind + 'One', { thing: single(top) }) : L.t(kind + 'Many', { n: xs.length, thing: longest(top) }));
  }
  if (f.highest && f.lowest && f.highest[1] - f.lowest[1] >= 8) out.push(L.t(f.highest[0] < 0.5 ? 'highestAtStart' : 'highest', { h: L.m(f.highest[1]), km: L.km(f.highest[0]), from: f.fromName, l: L.m(f.lowest[1]) }));
  const pm = f.sun.find(s => s.date === '2026-06-21' && s.hour === 17), am = f.sun.find(s => s.date === '2026-06-21' && s.hour === 8);
  const sunWords = s => L.t(s.side === 'left' ? 'sunLeft' : s.side === 'right' ? 'sunRight' : s.side === 'both' ? 'sunBoth' : 'sunAhead');
  // (a night train is in the dark by five in the afternoon's place: its morning only)
  if (N) { if (am && am.side !== 'down') out.push(L.t('sunMorning', { am: sunWords(am) })); }
  else if (am && pm && am.side !== 'down' && pm.side !== 'down') out.push(L.t('sun', { am: sunWords(am), pm: sunWords(pm) }));
  return out;
}

/** A structure's name in a list: its own, or the kind in the page's language. */
const structName = (st, L) => (shownName(st, L.code) ?? L.t(st.kind)).replace(/^\p{Ll}/u, c => c.toUpperCase());

/** A sleeper's night by the clock (facts' night.timeline): each call, the borders, first light, the morning call. */
function nightList(f, L, go) {
  const step = x => x.what === 'border' ? L.t('tlBorder', { country: L.countryIn(x.country) }) : x.what === 'dawn' ? L.t('tlDawn') : x.what === 'morning' ? L.t('tlMorning') : null;
  const stop = x => f.stops.find(s => s.name === x.name);
  return `<h2>${esc(L.t('hNight'))}</h2><ol class="sights">${f.night.timeline.map(x => {
    const s = x.name ? stop(x) : null, name = x.name ? (s ? `<a href="${go(`stations/${esc(s.id)}/`)}">${esc(x.name)}</a>` : esc(x.name)) : esc(step(x));
    return `<li><span class="side">${esc(x.clock)}</span> ${x.what === 'leave' ? esc(L.t('tlLeave')) + ' ' : x.what === 'arrive' ? esc(L.t('tlArrive')) + ' ' : ''}${name}</li>`;
  }).join('')}</ol><p class="note">${esc(L.t('nightNote'))}</p>`;
}

/** An elevation profile as inline SVG: the rail's height over the journey, the stations ticked. */
function profileSvg(f, L) {
  const P = f.profile.points, W = 600, H = 140, pad = 18, x1 = Math.max(...P.map(p => p[0])) || 1;
  const ys = P.map(p => p[1]), y0 = Math.min(...ys), y1 = Math.max(...ys), span = Math.max(10, y1 - y0);
  const X = k => pad + (k / x1) * (W - 2 * pad), Y = h => H - pad - ((h - y0) / span) * (H - 2.5 * pad);
  const line = P.map(p => `${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join(' ');
  const ticks = f.stops.filter(s => s.km !== null).map(s => `<line x1="${X(Math.abs(s.km)).toFixed(1)}" x2="${X(Math.abs(s.km)).toFixed(1)}" y1="${H - pad}" y2="${H - pad + 5}" stroke="currentColor"/>`).join('');
  return `<svg class="profile" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(`${f.fromName} ${L.m(P[0][1])} – ${f.toName} ${L.m(P[P.length - 1][1])}; ${L.t('statHighest')} ${L.m(y1)}`)}"><polygon class="ground" points="${X(0)},${H - pad} ${line} ${X(x1)},${H - pad}"/><polyline class="rail" points="${line}"/>${ticks}<text x="${pad}" y="12">${L.m(y1)}</text><text x="${pad}" y="${H - 4}">${esc(f.fromName)}</text><text x="${W - pad}" y="${H - 4}" text-anchor="end">${esc(f.toName)}</text></svg>`;
}

/** The sunny side as a small table: midsummer's and midwinter's day, by local hour. */
function sunTable(f, L) {
  const hours = [...new Set(f.sun.map(s => s.hour))], day = new Intl.DateTimeFormat(L.tag, { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const cell = s => (s.side === 'down' ? L.t('sunDark') : s.side === 'both' ? L.t('sunBothCell') : s.side === 'ahead' ? L.t('sunAheadCell') : L.cell(s.side));
  return `<table class="sun"><thead><tr><td></td>${hours.map(h => `<th scope="col">${h}:00</th>`).join('')}</tr></thead><tbody>${['2026-06-21', '2026-12-21'].map(d => `<tr><th scope="row">${esc(day.format(new Date(d + 'T12:00:00Z')))}</th>${hours.map(h => `<td>${esc(cell(f.sun.find(s => s.date === d && s.hour === h)))}</td>`).join('')}</tr>`).join('')}</tbody></table><p class="note">${esc(L.t('sunNote'))}</p>`;
}

/** A journey's page in a language. */
export function journeyPage(f, rel, L, langs) {
  const path = `journeys/${f.slug}/`, up = '../'.repeat((L.pre + path).split('/').filter(Boolean).length), go = to => up + (avail(L.code, to) ? L.pre : '') + to;
  // (a journey with a clock of its own, a sleeper's evening departure, is ridden from it, as its card rides it)
  const ride = `${up}?from=${encodeURIComponent(f.from)}&to=${encodeURIComponent(f.to)}${f.at ? `&at=${encodeURIComponent(f.at)}` : ''}`;
  const title = L.t('title', { from: f.fromName, to: f.toName, site: site.name });
  const says = journeySentences(f, L);
  const body = `<h1>${esc(L.t('h1', { from: f.fromName, to: f.toName }))}</h1>
<p class="lede">${esc(says[0])}</p>${says.slice(1).map(s => `<p class="facts">${esc(s)}</p>`).join('')}
<a class="ride" href="${esc(ride)}">${esc(L.t('ride', { site: site.name }))}</a>${L.S.gameLang ? `<p class="note">${esc(L.S.gameLang)}</p>` : ''}
<dl class="stats"><div><dt>${esc(L.t('statDistance'))}</dt><dd>${L.km(f.distanceKm)}</dd></div><div><dt>${esc(L.t('statTime'))}</dt><dd>${esc(L.time(f.minutes))}</dd></div><div><dt>${esc(L.t('statStops'))}</dt><dd>${f.stops.length}</dd></div>${f.highest ? `<div><dt>${esc(L.t('statHighest'))}</dt><dd>${L.m(f.highest[1])}</dd></div>` : ''}${f.operator ? `<div><dt>${esc(L.t('statTrain'))}</dt><dd>${esc(f.operator)}</dd></div>` : ''}</dl>
${f.night?.timeline?.length ? nightList(f, L, go) : ''}
${f.sights.length ? `<h2>${esc(L.t('hSights'))}</h2><ol class="sights">${f.sights.map(s => `<li><span class="side">${esc(L.cell(s.side))}</span> ${esc(sightName(L, s))}${sightDetail(L, s)} <span class="km">${L.km(s.km)}</span></li>`).join('')}</ol><p class="note">${esc(L.t('sidesNote'))}</p>` : ''}
${f.structures.length ? `<h2>${esc(L.t('hStructures'))}</h2><ul class="plain">${f.structures.map(s => `<li>${esc(structName(s, L))}${shownName(s, L.code) ? `: ${esc(L.t(s.kind))}` : ''}, ${L.m(s.length)}, <span class="km">${L.km(s.km)}</span></li>`).join('')}</ul>` : ''}
${f.profile ? `<h2>${esc(L.t('hProfile'))}</h2>${profileSvg(f, L)}<p class="note">${esc(L.t('profileNote', { source: f.profile.source || 'Copernicus DEM' }))}</p>` : ''}
<h2>${esc(L.t('hSun'))}</h2>${sunTable(f, L)}
<h2>${esc(L.t('hStops'))}</h2><ol class="sights">${f.stops.map(s => `<li><a href="${go(`stations/${esc(s.id)}/`)}">${esc(s.name)}</a> <span class="km">${s.km !== null ? L.km(s.km) : ''} · ${s.minutes} ${esc(L.t('min'))}</span></li>`).join('')}</ol>
<p class="note">${esc(L.t(f.minutesEstimated ? 'timesEstimated' : 'timesNote'))}${f.notes.unit ? ' ' + esc(L.t('unitNote')) : ''}</p>
${rel.length ? `<h2>${esc(L.t('hMore'))}</h2><ul class="plain">${rel.map(r => `<li><a href="${go(`journeys/${esc(r.slug)}/`)}">${esc(L.t('journeyLink', { from: r.fromName, to: r.toName }))}</a></li>`).join('')}</ul>` : ''}
<p><a href="${go(`lines/${esc(f.corridor)}/`)}">${esc(L.t('lineLink', { line: lineName(L, f.line) }))}</a> · <a href="${go(`countries/${esc(f.country.toLowerCase())}/`)}">${esc(L.t('countryLink', { country: L.countryIn(f.country) }))}</a></p>`;
  const ld = [trainTrip({ from: f.fromName, to: f.toName, operator: f.operator })];
  return page(L, { path, title, description: says.slice(0, 2).join(' ').slice(0, 300), body, ld, index: f.indexed, json: 'facts.json', langs,
    crumbs: [[site.name, ''], [L.t('explore'), 'explore/'], [L.country(f.country), `countries/${f.country.toLowerCase()}/`], [lineName(L, f.line), `lines/${f.corridor}/`], [L.t('journeyLink', { from: f.fromName, to: f.toName }), null]] });
}

/** A station's page in a language. */
export function stationPage(st, L, langs) {
  const path = `stations/${st.id}/`, up = '../'.repeat((L.pre + path).split('/').filter(Boolean).length), go = to => up + (avail(L.code, to) ? L.pre : '') + to;
  const says = [L.t('stationLede', { name: st.name, country: L.countryIn(st.country), n: st.lines.length, lines: L.pl('lines', st.lines.length), site: site.name, journeys: st.journeys.length ? L.t('journeysFrom', { n: st.journeys.length, journeys: L.pl('journeys', st.journeys.length) }) : '' })];
  if (st.journeys.length) { const far = [...st.journeys].sort((a, b) => b.km - a.km)[0]; says.push(L.t('longest', { to: far.toName, km: L.km(far.km), time: L.time(far.minutes) })); }
  const body = `<h1>${esc(st.name)}</h1><p class="lede">${esc(says[0])}</p>${says.slice(1).map(s => `<p class="facts">${esc(s)}</p>`).join('')}
<a class="ride" href="${up}?from=${encodeURIComponent(st.id)}">${esc(L.t('start', { site: site.name }))}</a>${L.S.gameLang ? `<p class="note">${esc(L.S.gameLang)}</p>` : ''}
${st.journeys.length ? `<h2>${esc(L.t('hFrom'))}</h2><ul class="plain">${st.journeys.map(j => `<li><a href="${go(`journeys/${esc(j.slug)}/`)}">${esc(L.t('journeyLink', { from: st.name, to: j.toName }))}</a> <span class="km">${L.km(j.km)} · ${esc(L.time(j.minutes))}</span></li>`).join('')}</ul>` : ''}
${st.arrivals.length ? `<h2>${esc(L.t('hTo'))}</h2><ul class="plain">${st.arrivals.map(j => `<li><a href="${go(`journeys/${esc(j.slug)}/`)}">${esc(L.t('journeyLink', { from: j.fromName, to: st.name }))}</a></li>`).join('')}</ul>` : ''}
<h2>${esc(L.t('hLines'))}</h2><ul class="plain">${st.lines.map(l => `<li><a href="${go(`lines/${esc(l.id)}/`)}">${esc(lineName(L, l.name))}</a></li>`).join('')}</ul>
<p class="note">${esc(L.t('at', { lat: st.lat.toFixed(5), lon: st.lon.toFixed(5) }))}</p>`;
  const ld = [trainStation({ name: st.name, lat: st.lat, lon: st.lon })];
  return page(L, { path, title: L.t('stationTitle', { name: st.name, site: site.name }), description: says.join(' ').slice(0, 300), body, ld, index: st.indexed, json: 'facts.json', langs,
    crumbs: [[site.name, ''], [L.t('explore'), 'explore/'], [L.country(st.country), `countries/${st.country.toLowerCase()}/`], [st.name, null]] });
}

/** A hub in a language: a line's or a country's page, or the explore page, listing what's under it (links within the language). */
export function hubPage(L, { path, h1, title, lede, sections, crumbs, index = true, langs }) {
  const up = '../'.repeat((L.pre + path).split('/').filter(Boolean).length), go = to => up + (avail(L.code, to) ? L.pre : '') + to;
  const body = `<h1>${esc(h1)}</h1><p class="lede">${esc(lede)}</p>${L.S.gameLang ? `<p class="note">${esc(L.S.gameLang)}</p>` : ''}${sections.filter(s => s.items.length).map(s => `<h2>${esc(s.h)}</h2><ul class="plain">${s.items.map(i => `<li><a href="${go(`${esc(i.href)}`)}">${esc(i.text)}</a>${i.after ? ` <span class="km">${esc(i.after)}</span>` : ''}</li>`).join('')}</ul>`).join('')}`;
  return page(L, { path, title, description: lede.slice(0, 300), body, crumbs, index, langs });
}
