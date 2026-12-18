// The journey and station pages (docs/DESIGN.md, Journey and station pages): a static page per journey and station,
// hubs per line and country, the same facts as JSON beside each, a sitemap of the pages above the quality bar,
// robots.txt and llms.txt. Run by the build after Vite (tools/build.mjs), into dist/; on its own after a build:
//
//    node tools/pages/build.mjs [--out dist]
//
// The journeys: each service pattern end to end, and from each of its stops to its end and from its start to each
// stop, each planned as the game plans it and summed up by src/sim/facts.ts (the loading screen's module too). A page is listed in the sitemap only when its content scores above
// the bar (tools/pages/facts.mjs journeyScore); the rest carry noindex. Addresses never change once published: an id
// that's renamed gets a redirect page (REDIRECTS below).
import { mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { loadNetwork, iconicFacts, loadRatings, ratingsPass, rideScore, journeyScore, JOURNEY_BAR, countryOf, countryWords, root } from './facts.mjs';
import { journeyPage, stationPage, hubPage, site, journeySentences, kit, LANGS, missing, statusOf, setAvailability, lineName } from './html.mjs';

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

const N = await loadNetwork(), { net } = N, RATINGS = loadRatings();
if (!RATINGS) console.log('pages: no line ratings yet (src/data/ratings.json): the ride\'s part of the gate is tools/pages/ride.json alone');
const slugOf = (a, b) => `${a}-to-${b}`;

// the journeys: the pairs of places the patterns join (end to end, and from or to each stop), each owned by the first
// pattern that joins it, each as the game plans it; the planning shared among worker threads (it's the slow part)
const owned = new Set(), jobs = [];
net.patterns.forEach((p, idx) => {
  const n = p.calls.length; if (n < 2) return;
  const pairs = [];
  for (const [i, j] of [[0, n - 1], ...Array.from({ length: Math.max(0, n - 2) }, (_, k) => [[k + 1, n - 1], [0, k + 1]]).flat()]) {
    const a = p.calls[i].place, b = p.calls[j].place, slug = slugOf(a, b); if (a === b || owned.has(slug)) continue; owned.add(slug); pairs.push([a, b]);
  }
  if (pairs.length) jobs.push({ p: idx, pairs });
});
const nWork = Math.max(1, Math.min(4, availableParallelism() - 1, jobs.length)), shares = Array.from({ length: nWork }, () => []);
jobs.forEach((j, i) => shares[i % nWork].push(j));
const done = await Promise.all(shares.map(js => new Promise((ok, fail) => { const w = new Worker(new URL('./journeys-worker.mjs', import.meta.url), { workerData: { jobs: js } }); w.once('message', ok); w.once('error', fail); })));
const journeys = new Map();
for (const f of done.flat().sort((a, b) => a.slug.localeCompare(b.slug))) journeys.set(f.slug, f);
// the iconic journeys (src/data/iconic.json) each have a page, built line or skeleton, planned as its card plans it (a
// sleeper from its evening clock); a skeleton one stays noindex until its lines are rated, by the gate below
const ICONIC = JSON.parse(readFileSync(join(root, 'src/data/iconic.json'), 'utf8')).journeys;
for (const j of ICONIC) {
  const slug = slugOf(j.from, j.to); if (journeys.has(slug) && !j.at) continue;
  const f = await iconicFacts(N, j); if (f) journeys.set(slug, { ...f, slug, iconic: j.name });
}
const placeOf = id => net.places[id] ?? N.extra[id];
// an iconic journey's hero by its display name where its entry gives one (heroName: the map's name stays the sight's)
for (const j of ICONIC) {
  const f = journeys.get(slugOf(j.from, j.to)), h = j.hero?.toLowerCase(); if (!f || !h || !j.heroName) continue;
  for (const x of [...f.structures, ...f.sights]) if (x.name.toLowerCase() === h || x.name.toLowerCase().includes(h)) x.label = j.heroName;
}
// the gate: enough real content, and a ride good enough to send a searcher to (tools/pages/ride.json)
for (const f of journeys.values()) {
  f.score = journeyScore(f); f.ride = rideScore(N, f);
  // area-review's line ratings, once there are any: every line ridden must pass (else the ride score as before)
  f.rated = RATINGS ? ratingsPass(N, RATINGS, f.corridors ?? [f.corridor]) : { pass: true, failing: [] };
  f.indexed = f.score >= JOURNEY_BAR && f.ride.pass && f.rated.pass;
  f.why = [...(f.score < JOURNEY_BAR ? [`thin (content ${f.score} of ${JOURNEY_BAR})`] : []), ...(f.ride.pass ? [] : f.ride.why), ...f.rated.failing.map(c => `line not passing its rating: ${c}`)];
}

// the stations: every place a journey starts or ends at, with its lines and journeys
const stations = new Map();
const station = id => {
  if (!stations.has(id)) { const p = placeOf(id); stations.set(id, { id, name: p?.name ?? id, lat: p?.lat ?? 0, lon: p?.lon ?? 0, country: countryOf(p), lines: new Map(), journeys: [], arrivals: [], ride: true }); }
  return stations.get(id);
};
for (const f of journeys.values()) {
  const s = station(f.from), t = station(f.to);
  // (an iconic journey's every stop too: a skeleton line's stations have no other journey's page to come from)
  for (const x of [s, t, ...(f.iconic ? f.stops.map(st => station(st.id)) : [])]) x.lines.set(f.corridor, { id: f.corridor, name: f.line });
  if (f.indexed) { s.journeys.push({ slug: f.slug, toName: f.toName, km: f.distanceKm, minutes: f.minutes }); t.arrivals.push({ slug: f.slug, fromName: f.fromName }); }
}
for (const s of stations.values()) {
  s.lines = [...s.lines.values()].sort((a, b) => a.name.localeCompare(b.name));
  s.journeys.sort((a, b) => a.toName.localeCompare(b.toName)); s.arrivals.sort((a, b) => a.fromName.localeCompare(b.fromName));
  s.score = s.journeys.length + s.arrivals.length + s.lines.length; s.indexed = s.journeys.length + s.arrivals.length >= 2;
}

const write = (path, text) => { const f = join(out, path); mkdirSync(join(f, '..'), { recursive: true }); writeFileSync(f, text); };
for (const d of ['journeys', 'stations', 'lines', 'countries', 'explore', ...LANGS]) if (d !== 'en') rmSync(join(out, d), { recursive: true, force: true });

// the languages: English for every page, and each place's own (its language tag), where there's a complete strings file
// (tools/pages/strings/); a journey across a border in both. A language's version is listed only where the English one is
const ready = LANGS.filter(c => c === 'en' || missing(c).length === 0);
const langOf = id => (placeOf(id)?.lang ?? 'en-GB').split('-')[0];
const tagOf = id => placeOf(id)?.lang ?? 'en-GB';
const langsFor = ids => ['en', ...[...new Set(ids.map(langOf))].filter(c => c !== 'en' && ready.includes(c)).sort()];
const kitFor = (code, ids) => kit(code, code === 'en' ? 'en-GB' : ids.map(tagOf).find(t => t.startsWith(code + '-')) ?? code);
const listed = [], perLang = {};
// which languages each page is written in, before any is written (the links between them: html.mjs setAvailability)
const byCorridor0 = new Map(); for (const f of journeys.values()) { if (!byCorridor0.has(f.corridor)) byCorridor0.set(f.corridor, new Set()); byCorridor0.get(f.corridor).add(f.country); }
const avail = new Map();
for (const f of journeys.values()) avail.set(`journeys/${f.slug}/`, langsFor([f.from, f.to]));
for (const s of stations.values()) avail.set(`stations/${s.id}/`, langsFor([s.id]));
for (const cid of byCorridor0.keys()) avail.set(`lines/${cid}/`, langsFor((N.bodies[cid].paths.main.stations ?? []).map(x => x.place)));
{ const byC = new Map(); for (const s of stations.values()) { if (!byC.has(s.country)) byC.set(s.country, []); byC.get(s.country).push(s.id); } for (const [cc, ids] of byC) avail.set(`countries/${cc.toLowerCase()}/`, langsFor(ids)); }
setAvailability((code, path) => code === 'en' || path === 'explore/' || (avail.get(path) ?? ['en']).includes(code));
const list = (code, path, on) => { if (!on) return; listed.push(code === 'en' ? path : `${code}/${path}`); perLang[code] = (perLang[code] ?? 0) + 1; };
const depth = (code, path) => '../'.repeat(((code === 'en' ? '' : code + '/') + path).split('/').filter(Boolean).length);

// journey pages in each language, and their facts as JSON beside the English one (the shape: docs/DESIGN.md)
const byCorridor = new Map();
for (const f of journeys.values()) { if (!byCorridor.has(f.corridor)) byCorridor.set(f.corridor, []); byCorridor.get(f.corridor).push(f); }
for (const f of journeys.values()) {
  const rel = (byCorridor.get(f.corridor) ?? []).filter(g => g !== f && g.indexed && (g.from === f.from || g.to === f.to)).slice(0, 8).map(g => ({ slug: g.slug, fromName: g.fromName, toName: g.toName }));
  const langs = langsFor([f.from, f.to]), path = `journeys/${f.slug}/`;
  f.langs = langs;
  for (const code of langs) {
    const html = journeyPage(f, rel, kitFor(code, [f.from, f.to]), langs);
    write(`${code === 'en' ? '' : code + '/'}${path}index.html`, code === 'en' ? html : html.replace('href="facts.json"', `href="${depth(code, path)}${path}facts.json"`));
    list(code, path, f.indexed);
  }
  write(`${path}facts.json`, JSON.stringify(factsJson(f), null, 1));
}
for (const s of stations.values()) {
  const langs = langsFor([s.id]), path = `stations/${s.id}/`;
  for (const code of langs) {
    const html = stationPage(s, kitFor(code, [s.id]), langs);
    write(`${code === 'en' ? '' : code + '/'}${path}index.html`, code === 'en' ? html : html.replace('href="facts.json"', `href="${depth(code, path)}${path}facts.json"`));
    list(code, path, s.indexed);
  }
  write(`${path}facts.json`, JSON.stringify({ shape: 'window-seat/station@1', id: s.id, name: s.name, country: s.country, lat: s.lat, lon: s.lon, lines: s.lines, journeys: s.journeys.map(j => ({ to: j.toName, page: `../../journeys/${j.slug}/`, km: j.km, minutes: j.minutes })), ride: `../../?from=${s.id}`, sources: SOURCES }, null, 1));
}

// hubs: each line, each country, and the explore page, in the languages of their places
const countries = new Map();
for (const [cid, fs] of byCorridor) {
  const body = N.bodies[cid], cc = fs[0].country, order = (body.paths.main.stations ?? []).map(s => s.place), on = fs.filter(f => f.indexed);
  if (!countries.has(cc)) countries.set(cc, { lines: [], stations: new Set() });
  const c = countries.get(cc); c.lines.push({ id: cid, name: body.name, n: on.length });
  for (const id of order) if (stations.get(id)?.country === cc) c.stations.add(id);
  const langs = langsFor(order), path = `lines/${cid}/`;
  for (const code of langs) {
    const L = kitFor(code, order);
    write(`${L.pre}${path}index.html`, hubPage(L, { path, langs, h1: lineName(L, body.name), title: L.t('lineTitle', { line: lineName(L, body.name), site: site.name }),
      lede: L.t('lineLede', { line: lineName(L, body.name), country: L.countryIn(cc), n: order.length, j: on.length }),
      sections: [{ h: L.t('hJourneys'), items: [...on].sort((a, b) => b.distanceKm - a.distanceKm).map(f => ({ href: `journeys/${f.slug}/`, text: L.t('journeyLink', { from: f.fromName, to: f.toName }), after: L.km(f.distanceKm) })) },
        { h: L.t('hStationsInOrder'), items: order.filter(id => stations.has(id)).map(id => ({ href: `stations/${id}/`, text: stations.get(id).name })) }],
      crumbs: [[site.name, ''], [L.t('explore'), 'explore/'], [L.country(cc), `countries/${cc.toLowerCase()}/`], [lineName(L, body.name), null]], index: on.length > 0 && (!RATINGS || ratingsPass(N, RATINGS, [cid]).pass) }));
    list(code, path, on.length > 0 && (!RATINGS || ratingsPass(N, RATINGS, [cid]).pass));
  }
}
// (every station's own country has its page, a line's from over the border included: Salzburg on München's line to Roma)
for (const s of stations.values()) { if (!countries.has(s.country)) countries.set(s.country, { lines: [], stations: new Set() }); countries.get(s.country).stations.add(s.id); }
for (const [cc, c] of countries) {
  const ids = [...c.stations], langs = langsFor(ids), path = `countries/${cc.toLowerCase()}/`;
  c.langs = langs;
  for (const code of langs) {
    const L = kitFor(code, ids);
    write(`${L.pre}${path}index.html`, hubPage(L, { path, langs, h1: L.t('countryH1', { country: L.countryIn(cc) }), title: L.t('countryTitle', { country: L.countryIn(cc), site: site.name }),
      lede: L.t('countryLede', { n: c.lines.length, s: c.stations.size, country: L.countryIn(cc), site: site.name }),
      sections: [{ h: L.t('hLines'), items: c.lines.sort((a, b) => a.name.localeCompare(b.name)).map(l => ({ href: `lines/${l.id}/`, text: lineName(L, l.name), after: L.t('nJourneys', { n: l.n, journeys: L.pl('journeys', l.n) }) })) },
        { h: L.t('hStations'), items: ids.map(id => stations.get(id)).filter(s => s.indexed).sort((a, b) => a.name.localeCompare(b.name)).map(s => ({ href: `stations/${s.id}/`, text: s.name })) }],
      crumbs: [[site.name, ''], [L.t('explore'), 'explore/'], [L.country(cc), null]] }));
    list(code, path, true);
  }
}
for (const code of ready) {
  const ccs = [...countries.keys()].filter(cc => countries.get(cc).langs.includes(code)).sort(); if (!ccs.length) continue;
  const L = kit(code), top = [...journeys.values()].filter(f => f.indexed && f.langs.includes(code)).sort((a, b) => b.score - a.score).slice(0, 24);
  write(`${L.pre}explore/index.html`, hubPage(L, { path: 'explore/', langs: ready.filter(c2 => [...countries.values()].some(x => x.langs.includes(c2))), h1: L.t('exploreH1', { site: site.name }), title: L.t('exploreTitle', { site: site.name }),
    lede: L.t('exploreLede', { site: site.name, what: L.t('what') }),
    sections: [{ h: L.t('hCountries'), items: ccs.map(cc => ({ href: `countries/${cc.toLowerCase()}/`, text: L.country(cc), after: L.t('nLines', { n: countries.get(cc).lines.length, lines: L.pl('lines', countries.get(cc).lines.length) }) })) },
      { h: L.t('hTop'), items: top.map(f => ({ href: `journeys/${f.slug}/`, text: L.t('journeyLink', { from: f.fromName, to: f.toName }), after: L.km(f.distanceKm) })) }],
    crumbs: [[site.name, ''], [L.t('explore'), null]] }));
  list(code, 'explore/', true);
}
for (const [from, to] of Object.entries(REDIRECTS)) write(`${from}/index.html`, `<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0; url=../../${to}/"><link rel="canonical" href="../../${to}/"><a href="../../${to}/">Moved</a>`);

// the sitemap (the pages above the bar, every language), robots.txt and llms.txt
const loc = p => (site.base ? `${site.base}/${p}` : p);
write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${listed.map(p => `<url><loc>${loc(p)}</loc></url>`).join('\n')}\n</urlset>\n`);
write('robots.txt', `# ${site.name}: every crawler, search and AI alike, is welcome to read and cite these pages.\nUser-agent: *\nAllow: /\n${site.base ? `Sitemap: ${site.base}/sitemap.xml\n` : ''}`);
write('llms.txt', `# ${site.name}\n\n> ${site.name} is ${site.what}. It runs in the browser; these pages describe the journeys and stations it covers, from open data.\n\n## Addresses\n\n- A journey: journeys/<from place id>-to-<to place id>/ (its facts as JSON: facts.json beside it)\n- A station: stations/<place id>/ (and facts.json)\n- A line: lines/<line id>/; a country: countries/<two-letter code>/; everything: explore/\n- The same pages in a place's own language under its language code: ${ready.filter(c => c !== 'en').map(c => `${c}/journeys/…`).join(', ')}\n- Ride a journey in the game: ./?from=<place id>&to=<place id> (optionally &when=early|morning|midday|dusk|night or &at=HH:MM, &run=<departure id>, &seed=<number>, &date=YYYY-MM-DD)\n\nAddresses never change once published; a renamed id redirects.\n\n## The facts\n\nDistances and the order of sights are measured along the mapped track. Which side a sight is on is worked out from where it stands and the track, as you face the way the train goes. Heights are the rail's level from a terrain model. Times are the usual pattern, made by rule, not a live timetable. Where a fact is a stand-in, the JSON carries a note. The game itself is in English, with announcements on board in the local language.\n\n## Credits and licence\n\nTrack, stations and sights: © OpenStreetMap contributors, Open Database Licence (ODbL); facts derived from them are shared under the same licence, with attribution. Heights: Copernicus DEM GLO-30 (© DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided under COPERNICUS by the European Union and ESA) and Environment Agency LIDAR (Open Government Licence).\n\n## Pages\n\n- [Explore](explore/)\n${[...countries.keys()].sort().map(cc => `- [Train journeys in ${countryWords(cc)}](countries/${cc.toLowerCase()}/)`).join('\n')}\n`);

const nJ = journeys.size, iJ = [...journeys.values()].filter(f => f.indexed).length, nS = stations.size, iS = [...stations.values()].filter(s => s.indexed).length;
// the report: how many pass by country, and the commonest reasons a page doesn't (build/pages-report.json too, for the digest)
const byCountry = {}, reasons = {};
for (const f of journeys.values()) { const c = (byCountry[f.country] ??= { journeys: 0, listed: 0 }); c.journeys++; if (f.indexed) c.listed++; for (const w of f.why) { const k = w.replace(/ \(content.*\)/, '').slice(0, 80); reasons[k] = (reasons[k] ?? 0) + 1; } }
const byCountryLang = {}; for (const f of journeys.values()) if (f.indexed) for (const c of f.langs) byCountryLang[`${f.country} ${c}`] = (byCountryLang[`${f.country} ${c}`] ?? 0) + 1;
const top3 = Object.entries(reasons).sort((a, b) => b[1] - a[1]).slice(0, 3);
mkdirSync(join(root, 'build'), { recursive: true });
writeFileSync(join(root, 'build/pages-report.json'), JSON.stringify({ bar: { content: JOURNEY_BAR, ride: N.ride.rules.bar }, byCountry, journeysListedByCountryAndLanguage: byCountryLang, perLanguage: perLang, languages: Object.fromEntries(LANGS.map(c => [c, statusOf(c)])), reasons, journeys: [...journeys.values()].map(f => ({ id: f.slug, country: f.country, content: f.score, ride: f.ride.score, listed: f.indexed, why: f.why })) }, null, 1));
console.log(`pages: journeys listed by country and language ${Object.entries(byCountryLang).map(([k, n]) => `${k} ${n}`).join(', ')}`);
console.log(`pages: by country ${Object.entries(byCountry).map(([c, v]) => `${c} ${v.listed}/${v.journeys}`).join(', ')}; commonest reasons not listed: ${top3.map(([k, n]) => `${k} (${n})`).join('; ')}`);
console.log(`pages: ${nJ} journeys (${iJ} above the bar), ${nS} stations (${iS} listed), ${byCorridor.size} lines, ${countries.size} countries; ${listed.length} in the sitemap: ${Object.entries(perLang).map(([c, n]) => `${c} ${n}`).join(', ')}`);
for (const c of LANGS) if (c !== 'en') console.log(`pages: ${c}: ${missing(c).length ? `not published, missing ${missing(c).slice(0, 4).join(', ')}` : statusOf(c)}`);

/** A journey's facts as JSON beside its page (shape window-seat/journey@1, docs/DESIGN.md). */
function factsJson(f) {
  return { shape: 'window-seat/journey@1', id: f.slug, from: { id: f.from, name: f.fromName }, to: { id: f.to, name: f.toName }, line: { id: f.corridor, name: f.line }, country: f.country,
    ...(f.iconic ? { iconic: f.iconic } : {}), ...(f.night ? { night: f.night } : {}), distanceKm: f.distanceKm, minutes: f.minutes, minutesNote: f.minutesEstimated ? 'estimated from the line speeds (the game\'s timetable plays long stretches shorter)' : 'the usual pattern, made by rule, not a live timetable', operator: f.operator, train: f.unit,
    summary: journeySentences(f), summaries: Object.fromEntries((f.langs ?? ['en']).map(c => [c, journeySentences(f, kitFor(c, [f.from, f.to]))])), stops: f.stops, sights: f.sights.map(s => ({ name: s.name, ...(s.label ? { label: s.label } : {}), kind: s.kind, side: s.side, km: s.km, minute: s.minute, ...(s.detail ? { detail: s.detail } : {}), ...(s.note ? { note: s.note } : {}) })),
    structures: f.structures, highest: f.highest && { km: f.highest[0], metres: f.highest[1] }, lowest: f.lowest && { km: f.lowest[0], metres: f.lowest[1] },
    profile: f.profile && { kmAndMetres: f.profile.points, source: f.profile.source }, sunnySide: f.sun, ride: `../../?from=${f.from}&to=${f.to}${f.at ? `&at=${f.at}` : ''}`, score: f.score, rideScore: f.ride.score, listed: f.indexed, notListedBecause: f.why, sources: SOURCES };
}
