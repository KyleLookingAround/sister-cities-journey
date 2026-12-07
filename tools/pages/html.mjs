// The journey and station pages' HTML (docs/DESIGN.md, Journey and station pages): plain static pages, readable with no
// script, their key facts in complete sentences near the top (what gets quoted), every sentence made from the facts
// (tools/pages/facts.mjs), never written by hand. The styles are tools/pages/pages.css on the page tokens.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { root, countryWords, countryShort } from './facts.mjs';

export const site = JSON.parse(readFileSync(join(root, 'src/data/site.json'), 'utf8'));
// the page tokens (the block before the world's) and the pages' own, inlined: one request a page
const tokens = readFileSync(join(root, 'src/ui/styles/tokens.css'), 'utf8');
const pageTokens = tokens.slice(tokens.indexOf(':root{'), tokens.indexOf('/* the world')) + '}\n' + tokens.slice(tokens.lastIndexOf('/* the journey and station pages'));
const CSS = (pageTokens + readFileSync(join(root, 'tools/pages/pages.css'), 'utf8')).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s*\n\s*/g, '');

export const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const km = n => `${n.toLocaleString('en-GB', { maximumFractionDigits: 1 })} km`;
const list = xs => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const metres = n => `${n.toLocaleString('en-GB')} m`;
/** A structure in a sentence: its name and length, or, where the map gives it no name of its own, "one of" its length. */
const named = st => (generic(st) ? `one of ${metres(st.length)}` : `${st.name} (${metres(st.length)})`);
const generic = st => new RegExp(`^(the |a |an )?${st.kind}$`, 'i').test(st.name) || /^covered way$/i.test(st.name);
/** The only structure of its kind in a sentence: "a viaduct 13,235 m long", or its name and length. */
const single = st => (generic(st) ? `a ${st.kind} ${metres(st.length)} long` : `${st.name} (${metres(st.length)})`);
const mins = m => (m >= 90 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} minutes`);

/** A page's frame: head (title, description, canonical, robots, Open Graph, JSON-LD), crumbs, body and footer. */
export function page({ path, title, description, crumbs, body, ld, index, json }) {
  const up = '../'.repeat(path.split('/').filter(Boolean).length), canon = (site.base || '') + '/' + path;
  const ldAll = [{ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c[0], ...(c[1] !== null ? { item: (site.base || '') + '/' + c[1] } : {}) })) }, ...(ld ?? [])];
  return `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(site.base ? canon : './')}">${index ? '' : '<meta name="robots" content="noindex,follow">'}${json ? `<link rel="alternate" type="application/json" href="${esc(json)}">` : ''}
<meta property="og:type" content="website"><meta property="og:site_name" content="${esc(site.name)}"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}">
<style>${CSS}</style>
<script type="application/ld+json">${JSON.stringify(ldAll.length === 1 ? ldAll[0] : ldAll).replace(/</g, '\\u003c')}</script></head>
<body><header><nav class="crumbs">${crumbs.map(c => (c[1] !== null ? `<a href="${up}${c[1]}">${esc(c[0])}</a>` : esc(c[0]))).join(' › ')}</nav></header>
<main>${body}</main>
<footer><p><a href="${up}">${esc(site.name)}</a>: ${esc(site.what)}. <a href="${up}explore/">All journeys and stations</a>.${site.support ? ` <a href="${esc(site.support)}" target="_blank" rel="noopener">Support the game</a>.` : ''}</p>
<p>Track, stations and sights © OpenStreetMap contributors, ODbL (the facts on this page are shared under the same licence). Heights: Copernicus DEM GLO-30 © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided under COPERNICUS by the European Union and ESA, and Environment Agency LIDAR, Open Government Licence. Times are the usual pattern, made by rule, not a live timetable.</p></footer>
</body></html>
`;
}

/** The journey's sentences: what gets quoted, from the facts alone. */
export function journeySentences(f) {
  const out = [];
  const stopsBetween = f.stops.length - 2;
  out.push(`${f.fromName} to ${f.toName} by train is ${km(f.distanceKm)} and takes about ${mins(f.minutes)} on the usual ${f.operator ? f.operator + ' ' : ''}${f.kind === 'fast' ? 'fast train' : 'train'}${stopsBetween > 0 ? `, calling at ${plural(stopsBetween, 'station')} on the way` : ', with no stops on the way'}.`);
  const marks = f.sights.filter(s => s.kind === 'landmark' && s.km > 0.4 && s.km < f.distanceKm - 0.4);
  const by = side => marks.filter(s => s.side === side);
  const L = by('left'), R = by('right'), best = L.length >= R.length ? 'left' : 'right', bestL = best === 'left' ? L : R, other = best === 'left' ? R : L;
  if (bestL.length) out.push(`Sit on the ${best} leaving ${f.fromName} for ${list(bestL.slice(0, 2).map(s => `${s.name} (${km(s.km)} on)`))}${bestL.length > 2 ? `, and ${plural(bestL.length - 2, 'more sight')} on that side` : ''}.`);
  if (other.length) out.push(`On the ${best === 'left' ? 'right' : 'left'}: ${list(other.slice(0, 2).map(s => `${s.name} (${km(s.km)})`))}.`);
  const tun = f.structures.filter(s => s.kind === 'tunnel'), via = f.structures.filter(s => s.kind === 'viaduct');
  if (tun.length || via.length) {
    const longest = [...tun].sort((a, b) => b.length - a.length)[0], biggest = [...via].sort((a, b) => b.length - a.length)[0];
    out.push(`The line ${[via.length ? (via.length === 1 ? `crosses ${single(biggest)}` : `crosses ${plural(via.length, 'viaduct')}, the longest ${named(biggest)}`) : '', tun.length ? (tun.length === 1 ? `runs through ${single(longest)}` : `runs through ${plural(tun.length, 'tunnel')}, the longest ${named(longest)}`) : ''].filter(Boolean).join(', and ')}.`);
  }
  if (f.highest && f.lowest && f.highest[1] - f.lowest[1] >= 8) out.push(`Its highest point is ${Math.round(f.highest[1])} m above sea level, ${km(f.highest[0])} from ${f.fromName}; its lowest ${Math.round(f.lowest[1])} m.`);
  const pm = f.sun.find(s => s.date === '2026-06-21' && s.hour === 17), am = f.sun.find(s => s.date === '2026-06-21' && s.hour === 8);
  const sunWords = s => (s.side === 'left' || s.side === 'right' ? `on the ${s.side}` : s.side === 'both' ? 'on both sides as the line turns' : s.side === 'ahead' ? 'mostly ahead or behind' : 'down');
  if (am && pm && am.side !== 'down') out.push(`On a summer's day the sun is ${sunWords(am)} at 8 in the morning and ${sunWords(pm)} at 5 in the afternoon.`);
  return out;
}

/** An elevation profile as inline SVG: the rail's height over the journey, the stations ticked. */
function profileSvg(f) {
  const P = f.profile.points, W = 600, H = 140, pad = 18, x1 = Math.max(...P.map(p => p[0])) || 1;
  const ys = P.map(p => p[1]), y0 = Math.min(...ys), y1 = Math.max(...ys), span = Math.max(10, y1 - y0);
  const X = k => pad + (k / x1) * (W - 2 * pad), Y = h => H - pad - ((h - y0) / span) * (H - 2.5 * pad);
  const line = P.map(p => `${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join(' ');
  const ticks = f.stops.filter(s => s.km !== null).map(s => `<line x1="${X(Math.abs(s.km)).toFixed(1)}" x2="${X(Math.abs(s.km)).toFixed(1)}" y1="${H - pad}" y2="${H - pad + 5}" stroke="currentColor"/>`).join('');
  return `<svg class="profile" viewBox="0 0 ${W} ${H}" role="img" aria-label="The rail's height from ${esc(f.fromName)} (${Math.round(P[0][1])} m) to ${esc(f.toName)} (${Math.round(P[P.length - 1][1])} m), highest ${Math.round(y1)} m, lowest ${Math.round(y0)} m."><polygon class="ground" points="${X(0)},${H - pad} ${line} ${X(x1)},${H - pad}"/><polyline class="rail" points="${line}"/>${ticks}<text x="${pad}" y="12">${Math.round(y1)} m</text><text x="${pad}" y="${H - 4}">${esc(f.fromName)}</text><text x="${W - pad}" y="${H - 4}" text-anchor="end">${esc(f.toName)}</text></svg>`;
}

/** A journey's page. */
export function journeyPage(f, slug, rel) {
  const path = `journeys/${slug}/`, up = '../../';
  const ride = `${up}?from=${encodeURIComponent(f.from)}&to=${encodeURIComponent(f.to)}`;
  const title = `${f.fromName} to ${f.toName} by train: the view from the window | ${site.name}`;
  const says = journeySentences(f);
  const description = says.slice(0, 2).join(' ').slice(0, 300);
  const sights = f.sights.filter(s => !/^(an? |the )?(river|stream|burn|brook|canal)$/i.test(s.name));
  const body = `<h1>${esc(f.fromName)} to ${esc(f.toName)} by train</h1>
<p class="lede">${esc(says[0])}</p>${says.slice(1).map(s => `<p class="facts">${esc(s)}</p>`).join('')}
<a class="ride" href="${esc(ride)}">Ride it in ${esc(site.name)}</a>
<dl class="stats"><div><dt>Distance</dt><dd>${km(f.distanceKm)}</dd></div><div><dt>Usual time</dt><dd>${mins(f.minutes)}</dd></div><div><dt>Stops</dt><dd>${f.stops.length}</dd></div>${f.highest ? `<div><dt>Highest point</dt><dd>${Math.round(f.highest[1])} m</dd></div>` : ''}${f.operator ? `<div><dt>Train</dt><dd>${esc(f.operator)}</dd></div>` : ''}</dl>
${sights.length ? `<h2>Sights in order</h2><ol class="sights">${sights.map(s => `<li><span class="side">${s.side ?? 'under'}</span> ${esc(s.name)} <span class="km">${km(s.km)}</span></li>`).join('')}</ol><p class="note">Left and right as you face the way the train goes. Which side each sight is on is worked out from where it stands and the track.</p>` : ''}
${f.structures.length ? `<h2>Tunnels and viaducts</h2><ul class="plain">${f.structures.map(s => `<li>${esc(s.name)}: ${s.kind}, ${metres(s.length)}, <span class="km">${km(s.km)}</span></li>`).join('')}</ul>` : ''}
${f.profile ? `<h2>Height along the line</h2>${profileSvg(f)}<p class="note">The rail's level from ${esc(f.profile.source || 'the terrain model')}.</p>` : ''}
<h2>The sunny side</h2>${sunTable(f)}
<h2>Stops</h2><ol class="sights">${f.stops.map(s => `<li><a href="../../stations/${esc(s.id)}/">${esc(s.name)}</a> <span class="km">${s.km !== null ? km(s.km) : ''} · ${s.minutes} min</span></li>`).join('')}</ol>
<p class="note">${esc(f.notes.times ?? 'Times are the usual pattern, made by rule.')}${f.notes.unit ? ' ' + esc(f.notes.unit) : ''}</p>
${rel.length ? `<h2>More journeys</h2><ul class="plain">${rel.map(r => `<li><a href="../${esc(r.slug)}/">${esc(r.title)}</a></li>`).join('')}</ul>` : ''}
<p><a href="../../lines/${esc(f.corridor)}/">The ${esc(f.line)} line</a> · <a href="../../countries/${esc(f.country.toLowerCase())}/">Journeys in ${esc(countryWords(f.country))}</a></p>`;
  const station = id => ({ '@type': 'TrainStation', name: id === f.from ? f.fromName : f.toName });
  const ld = [{ '@context': 'https://schema.org', '@type': 'TrainTrip', name: `${f.fromName} to ${f.toName}`, departureStation: station(f.from), arrivalStation: station(f.to), ...(f.operator ? { provider: { '@type': 'Organization', name: f.operator } } : {}) }];
  return page({ path, title, description, body, ld, index: f.indexed, json: 'facts.json',
    crumbs: [[site.name, ''], ['Explore', 'explore/'], [countryShort(f.country), `countries/${f.country.toLowerCase()}/`], [f.line, `lines/${f.corridor}/`], [`${f.fromName} to ${f.toName}`, null]] });
}

/** The sunny side as a small table: midsummer's and midwinter's day, by local hour. */
function sunTable(f) {
  const hours = [...new Set(f.sun.map(s => s.hour))], cell = s => (s.side === 'down' ? 'dark' : s.side === 'both' ? 'both' : s.side === 'ahead' ? 'ahead' : s.side);
  return `<table class="sun"><thead><tr><th></th>${hours.map(h => `<th>${h}:00</th>`).join('')}</tr></thead><tbody>${[['2026-06-21', '21 Jun'], ['2026-12-21', '21 Dec']].map(([d, n]) => `<tr><th>${n}</th>${hours.map(h => `<td>${cell(f.sun.find(s => s.date === d && s.hour === h))}</td>`).join('')}</tr>`).join('')}</tbody></table><p class="note">Which side the sun shines in on, local time, from where the sun is and which way the track runs (dark: the sun is below the horizon).</p>`;
}

/** A station's page. */
export function stationPage(st) {
  const path = `stations/${st.id}/`;
  const title = `${st.name} station: journeys and the view from the window | ${site.name}`;
  const says = [`${st.name} is a station in ${countryWords(st.country)} on ${plural(st.lines.length, 'line')} in ${site.name}${st.journeys.length ? `, with ${plural(st.journeys.length, 'journey')} described from here` : ''}.`];
  if (st.journeys.length) { const far = [...st.journeys].sort((a, b) => b.km - a.km)[0]; says.push(`The longest is to ${far.toName}, ${km(far.km)}, about ${mins(far.minutes)}.`); }
  const body = `<h1>${esc(st.name)}</h1><p class="lede">${esc(says[0])}</p>${says.slice(1).map(s => `<p class="facts">${esc(s)}</p>`).join('')}
${st.ride ? `<a class="ride" href="../../?from=${encodeURIComponent(st.id)}">Start a journey here in ${esc(site.name)}</a>` : ''}
${st.journeys.length ? `<h2>Journeys from here</h2><ul class="plain">${st.journeys.map(j => `<li><a href="../../journeys/${esc(j.slug)}/">${esc(st.name)} to ${esc(j.toName)}</a> <span class="km">${km(j.km)} · ${mins(j.minutes)}</span></li>`).join('')}</ul>` : ''}
${st.arrivals.length ? `<h2>Journeys to here</h2><ul class="plain">${st.arrivals.map(j => `<li><a href="../../journeys/${esc(j.slug)}/">${esc(j.fromName)} to ${esc(st.name)}</a></li>`).join('')}</ul>` : ''}
<h2>Lines</h2><ul class="plain">${st.lines.map(l => `<li><a href="../../lines/${esc(l.id)}/">${esc(l.name)}</a></li>`).join('')}</ul>
<p class="note">At ${st.lat.toFixed(5)}, ${st.lon.toFixed(5)}.</p>`;
  const ld = [{ '@context': 'https://schema.org', '@type': 'TrainStation', name: st.name, geo: { '@type': 'GeoCoordinates', latitude: st.lat, longitude: st.lon } }];
  return page({ path, title, description: says.join(' ').slice(0, 300), body, ld, index: st.indexed, json: 'facts.json',
    crumbs: [[site.name, ''], ['Explore', 'explore/'], [countryShort(st.country), `countries/${st.country.toLowerCase()}/`], [st.name, null]] });
}

/** A hub: a line's or a country's page, or the explore page, listing what's under it. */
export function hubPage({ path, h1, title, lede, sections, crumbs, index = true }) {
  const up = '../'.repeat(path.split('/').filter(Boolean).length);
  const body = `<h1>${esc(h1)}</h1><p class="lede">${esc(lede)}</p>${sections.filter(s => s.items.length).map(s => `<h2>${esc(s.h)}</h2><ul class="plain">${s.items.map(i => `<li><a href="${up}${esc(i.href)}">${esc(i.text)}</a>${i.after ? ` <span class="km">${esc(i.after)}</span>` : ''}</li>`).join('')}</ul>`).join('')}`;
  return page({ path, title, description: lede.slice(0, 300), body, crumbs, index });
}
