// The journey and station pages (docs/DESIGN.md, Journey and station pages): a static page per journey and station,
// hubs per line and country, the same facts as JSON beside each, a sitemap of the pages above the quality bar,
// robots.txt and llms.txt. Run by the build after Vite (tools/build.mjs), into dist/; on its own after a build:
//
//    node tools/pages/build.mjs [--out dist]
//
// The journeys: each service pattern end to end, and from each of its stops to its end and from its start to each
// stop, the ones the data can place on the line. A page is listed in the sitemap only when its content scores above
// the bar (tools/pages/facts.mjs journeyScore); the rest carry noindex. Addresses never change once published: an id
// that's renamed gets a redirect page (REDIRECTS below).
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { loadNetwork, journeyFacts, journeyScore, JOURNEY_BAR, countryOf, countryWords, countryShort, root } from './facts.mjs';
import { journeyPage, stationPage, hubPage, site, journeySentences } from './html.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : d; };
const out = join(root, arg('--out', 'dist'));
/** Old address → new, for an id that's renamed after its page was published (stable addresses). */
const REDIRECTS = {};
/** Where the facts come from, and their licences (in every facts.json). */
const SOURCES = [
  { what: 'track, stations, sights, tunnels and viaducts', source: 'OpenStreetMap contributors', licence: 'ODbL 1.0', url: 'https://www.openstreetmap.org/copyright' },
  { what: 'the rail\'s height', source: 'Copernicus DEM GLO-30 (© DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided under COPERNICUS by the European Union and ESA); Environment Agency LIDAR', licence: 'Copernicus DEM licence; Open Government Licence v3.0' },
  { what: 'times', source: 'the usual pattern, made by rule', licence: null },
];

const N = loadNetwork(), { net } = N;
const slugOf = (a, b) => `${a}-to-${b}`;

// the journeys: for each pair of places, the pattern with the most stops between them
const journeys = new Map();
for (const p of net.patterns) {
  const n = p.calls.length; if (n < 2) continue;
  const pairs = new Set(['0:' + (n - 1)]); for (let k = 1; k < n - 1; k++) { pairs.add(`${k}:${n - 1}`); pairs.add(`0:${k}`); }
  for (const pr of pairs) {
    const [i, j] = pr.split(':').map(Number), a = p.calls[i].place, b = p.calls[j].place, slug = slugOf(a, b);
    const was = journeys.get(slug); if (was && was.stops.length >= j - i + 1) continue;
    const f = journeyFacts(N, p, i, j); if (!f || f.distanceKm < 0.5) continue;
    journeys.set(slug, { ...f, slug });
  }
}
for (const f of journeys.values()) { f.score = journeyScore(f); f.indexed = f.score >= JOURNEY_BAR; }

// the stations: every place a journey starts or ends at, with its lines and journeys
const stations = new Map();
const station = id => {
  if (!stations.has(id)) { const p = net.places[id]; stations.set(id, { id, name: p?.name ?? id, lat: p?.lat ?? 0, lon: p?.lon ?? 0, country: countryOf(p), lines: new Map(), journeys: [], arrivals: [], ride: true }); }
  return stations.get(id);
};
for (const f of journeys.values()) {
  const s = station(f.from), t = station(f.to);
  for (const x of [s, t]) x.lines.set(f.corridor, { id: f.corridor, name: f.line });
  if (f.indexed) { s.journeys.push({ slug: f.slug, toName: f.toName, km: f.distanceKm, minutes: f.minutes }); t.arrivals.push({ slug: f.slug, fromName: f.fromName }); }
}
for (const s of stations.values()) {
  s.lines = [...s.lines.values()].sort((a, b) => a.name.localeCompare(b.name));
  s.journeys.sort((a, b) => a.toName.localeCompare(b.toName)); s.arrivals.sort((a, b) => a.fromName.localeCompare(b.fromName));
  s.score = s.journeys.length + s.arrivals.length + s.lines.length; s.indexed = s.journeys.length + s.arrivals.length >= 2;
}

const write = (path, text) => { const f = join(out, path); mkdirSync(join(f, '..'), { recursive: true }); writeFileSync(f, text); };
for (const d of ['journeys', 'stations', 'lines', 'countries', 'explore']) rmSync(join(out, d), { recursive: true, force: true });

// journey pages, and their facts as JSON (the shape: docs/DESIGN.md)
const byCorridor = new Map();
for (const f of journeys.values()) { if (!byCorridor.has(f.corridor)) byCorridor.set(f.corridor, []); byCorridor.get(f.corridor).push(f); }
for (const f of journeys.values()) {
  const rel = (byCorridor.get(f.corridor) ?? []).filter(g => g !== f && g.indexed && (g.from === f.from || g.to === f.to)).slice(0, 8).map(g => ({ slug: g.slug, title: `${g.fromName} to ${g.toName}` }));
  write(`journeys/${f.slug}/index.html`, journeyPage(f, f.slug, rel));
  write(`journeys/${f.slug}/facts.json`, JSON.stringify(factsJson(f), null, 1));
}
for (const s of stations.values()) {
  write(`stations/${s.id}/index.html`, stationPage(s));
  write(`stations/${s.id}/facts.json`, JSON.stringify({ shape: 'window-seat/station@1', id: s.id, name: s.name, country: s.country, lat: s.lat, lon: s.lon, lines: s.lines, journeys: s.journeys.map(j => ({ to: j.toName, page: `../../journeys/${j.slug}/`, km: j.km, minutes: j.minutes })), ride: `../../?from=${s.id}`, sources: SOURCES }, null, 1));
}

// hubs: each line, each country, and the explore page
const countries = new Map();
for (const [cid, fs] of byCorridor) {
  const body = N.bodies[cid], cc = fs[0].country;
  if (!countries.has(cc)) countries.set(cc, { lines: [], stations: new Set() });
  const c = countries.get(cc); c.lines.push({ id: cid, name: body.name, n: fs.filter(f => f.indexed).length });
  const order = (body.paths.main.stations ?? []).map(s => s.place);
  for (const id of order) if (stations.has(id)) c.stations.add(id);
  write(`lines/${cid}/index.html`, hubPage({ path: `lines/${cid}/`, h1: body.name, title: `${body.name} by train: stations, sights and the view | ${site.name}`,
    lede: `The ${body.name} line in ${countryWords(cc)}: ${order.length} stations and ${fs.filter(f => f.indexed).length} journeys described, each with the sights in order, the side to sit and the height of the line.`,
    sections: [{ h: 'Journeys', items: fs.filter(f => f.indexed).sort((a, b) => b.distanceKm - a.distanceKm).map(f => ({ href: `journeys/${f.slug}/`, text: `${f.fromName} to ${f.toName}`, after: `${f.distanceKm} km` })) },
      { h: 'Stations in order', items: order.filter(id => stations.has(id)).map(id => ({ href: `stations/${id}/`, text: stations.get(id).name })) }],
    crumbs: [[site.name, ''], ['Explore', 'explore/'], [countryShort(cc), `countries/${cc.toLowerCase()}/`], [body.name, null]], index: fs.some(f => f.indexed) }));
}
for (const [cc, c] of countries) {
  const name = countryWords(cc);
  write(`countries/${cc.toLowerCase()}/index.html`, hubPage({ path: `countries/${cc.toLowerCase()}/`, h1: `Train journeys in ${name}`, title: `Train journeys in ${name}: the view from the window | ${site.name}`,
    lede: `${c.lines.length} lines and ${c.stations.size} stations in ${name} you can ride in ${site.name}, with the sights along each and which side to sit.`,
    sections: [{ h: 'Lines', items: c.lines.sort((a, b) => a.name.localeCompare(b.name)).map(l => ({ href: `lines/${l.id}/`, text: l.name, after: `${l.n} journeys` })) },
      { h: 'Stations', items: [...c.stations].map(id => stations.get(id)).filter(s => s.indexed).sort((a, b) => a.name.localeCompare(b.name)).map(s => ({ href: `stations/${s.id}/`, text: s.name })) }],
    crumbs: [[site.name, ''], ['Explore', 'explore/'], [countryShort(cc), null]] }));
}
const top = [...journeys.values()].filter(f => f.indexed).sort((a, b) => b.score - a.score).slice(0, 24);
write('explore/index.html', hubPage({ path: 'explore/', h1: `Train journeys to ride in ${site.name}`, title: `Train journeys by country: the view from the window | ${site.name}`,
  lede: `${site.name} is ${site.what}. Here are the journeys and stations it covers, with the sights along each line in order, which side to sit, and the height of the line.`,
  sections: [{ h: 'Countries', items: [...countries.keys()].sort().map(cc => ({ href: `countries/${cc.toLowerCase()}/`, text: countryShort(cc), after: `${countries.get(cc).lines.length} lines` })) },
    { h: 'Journeys with the most to see', items: top.map(f => ({ href: `journeys/${f.slug}/`, text: `${f.fromName} to ${f.toName}`, after: `${f.distanceKm} km` })) }],
  crumbs: [[site.name, ''], ['Explore', null]] }));
for (const [from, to] of Object.entries(REDIRECTS)) write(`${from}/index.html`, `<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0; url=../../${to}/"><link rel="canonical" href="../../${to}/"><a href="../../${to}/">Moved</a>`);

// the sitemap (the pages above the bar), robots.txt and llms.txt
const listed = ['explore/', ...[...countries.keys()].map(cc => `countries/${cc.toLowerCase()}/`), ...[...byCorridor.keys()].filter(cid => byCorridor.get(cid).some(f => f.indexed)).map(cid => `lines/${cid}/`),
  ...[...journeys.values()].filter(f => f.indexed).map(f => `journeys/${f.slug}/`), ...[...stations.values()].filter(s => s.indexed).map(s => `stations/${s.id}/`)];
const loc = p => (site.base ? `${site.base}/${p}` : p);
write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${listed.map(p => `<url><loc>${loc(p)}</loc></url>`).join('\n')}\n</urlset>\n`);
write('robots.txt', `# ${site.name}: every crawler, search and AI alike, is welcome to read and cite these pages.\nUser-agent: *\nAllow: /\n${site.base ? `Sitemap: ${site.base}/sitemap.xml\n` : 'Sitemap: sitemap.xml\n'}`);
write('llms.txt', `# ${site.name}\n\n> ${site.name} is ${site.what}. It runs in the browser; these pages describe the journeys and stations it covers, from open data.\n\n## Addresses\n\n- A journey: journeys/<from place id>-to-<to place id>/ (its facts as JSON: facts.json beside it)\n- A station: stations/<place id>/ (and facts.json)\n- A line: lines/<line id>/; a country: countries/<two-letter code>/; everything: explore/\n- Ride a journey in the game: ./?from=<place id>&to=<place id> (optionally &when=early|morning|midday|dusk|night, &seed=<number>, &date=YYYY-MM-DD)\n\nAddresses never change once published; a renamed id redirects.\n\n## The facts\n\nDistances and the order of sights are measured along the mapped track. Which side a sight is on is worked out from where it stands and the track, as you face the way the train goes. Heights are the rail's level from a terrain model. Times are the usual pattern, made by rule, not a live timetable. Where a fact is a stand-in, the JSON carries a note.\n\n## Credits and licence\n\nTrack, stations and sights: © OpenStreetMap contributors, Open Database Licence (ODbL); facts derived from them are shared under the same licence, with attribution. Heights: Copernicus DEM GLO-30 (© DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided under COPERNICUS by the European Union and ESA) and Environment Agency LIDAR (Open Government Licence).\n\n## Pages\n\n- [Explore](explore/)\n${[...countries.keys()].sort().map(cc => `- [Train journeys in ${countryWords(cc)}](countries/${cc.toLowerCase()}/)`).join('\n')}\n`);

const nJ = journeys.size, iJ = [...journeys.values()].filter(f => f.indexed).length, nS = stations.size, iS = [...stations.values()].filter(s => s.indexed).length;
console.log(`pages: ${nJ} journeys (${iJ} above the bar), ${nS} stations (${iS} listed), ${byCorridor.size} lines, ${countries.size} countries; ${listed.length} in the sitemap`);

/** A journey's facts as JSON beside its page (shape window-seat/journey@1, docs/DESIGN.md). */
function factsJson(f) {
  return { shape: 'window-seat/journey@1', id: f.slug, from: { id: f.from, name: f.fromName }, to: { id: f.to, name: f.toName }, line: { id: f.corridor, name: f.line }, country: f.country,
    distanceKm: f.distanceKm, minutes: f.minutes, minutesNote: 'the usual pattern, made by rule, not a live timetable', operator: f.operator, train: f.unit,
    summary: journeySentences(f), stops: f.stops, sights: f.sights.map(s => ({ name: s.name, kind: s.kind, side: s.side, km: s.km, ...(s.note ? { note: s.note } : {}) })),
    structures: f.structures, highest: f.highest && { km: f.highest[0], metres: f.highest[1] }, lowest: f.lowest && { km: f.lowest[0], metres: f.lowest[1] },
    profile: f.profile && { kmAndMetres: f.profile.points, source: f.profile.source }, sunnySide: f.sun, ride: `../../?from=${f.from}&to=${f.to}`, score: f.score, listed: f.indexed, sources: SOURCES };
}
