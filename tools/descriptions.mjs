// One-line descriptions of the sights a passenger can tap (docs/decisions/ADR-2026-12-18-go-to-what-you-saw.md, slice 3):
// Wikidata's own descriptions (CC0), fetched here at build-tool time, never at runtime, into a small file per country,
// src/data/descriptions/<cc>.json, in English and the country's languages (docs/DATA.md, Descriptions):
//
//    node tools/descriptions.mjs [--countries GB,FR] [--refresh] [--measure]
//
// A sight is an item of one of the kinds the map's points of interest are (castles, monuments, museums, towers,
// stadiums, piers, peaks, churches and the rest in KINDS), in the country, with at least that kind's number of
// Wikipedia articles (its sitelinks: how widely it's known, which the tap also weighs it by); and every landmark the
// built lines know (by the QID in its note), whatever its kind. A file: { langs, items: { Q…: [sitelinks, desc, …] } },
// a description per language in `langs` order ('' where Wikidata has none). The country is the one with the ISO code,
// or a part of it (the Netherlands, Q55, is a part of the Kingdom of the Netherlands, which has the code NL). It asks the Query Service one query at a
// time with a pause, under a plain User-Agent with no personal details, waiting when the service asks it to; a
// country already written is kept unless --refresh. --measure only prints each file's bytes and the total.
import { readFileSync, readdirSync, writeFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { COUNTRIES, RULES } from './line/countries.mjs';

const root = join(import.meta.dirname, '..'), dir = join(root, 'src/data/descriptions');
const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const ENDPOINT = 'https://query.wikidata.org/sparql', UA = 'window-seat-build-tool/1.0 (static site build; data cached, not live)', PAUSE = 2000;
/** The Europe the skeleton covers (tools/build-network.mjs's first run). */
const EUROPE = 'GB,FR,BE,NL,LU,DE,CH,AT,IT,ES,DK,PT,CZ,PL,SE,NO,IE,FI,SK,HU,SI,HR,GR,RO,BG,RS,EE,LV,LT,UA,ME,MK,AL'.split(',');
/** The kinds of sight (Wikidata classes, their subclasses included) and the fewest sitelinks one needs to be listed:
 *  more for the kinds there are tens of thousands of (a parish church), fewer for the rarer (a pier). */
const KINDS = {
  Q23413: ['castle', 2], Q16560: ['palace', 2], Q4989906: ['monument', 3], Q33506: ['museum', 3], Q12518: ['tower', 2],
  Q39715: ['lighthouse', 2], Q483110: ['stadium', 2], Q863454: ['pier', 1], Q8502: ['mountain', 4], Q16970: ['church', 4],
  Q12280: ['bridge', 3], Q570116: ['tourist attraction', 2],
};
const countries = (arg('--countries') ?? EUROPE.join(',')).split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
const langsOf = cc => [...new Set(['en', COUNTRIES[cc]?.lang, ...(RULES[cc]?.lang ?? []).map(x => x[1])].filter(Boolean).map(l => l.split('-')[0]))];

if (process.argv.includes('--measure')) { measure(); process.exit(0); }
mkdirSync(dir, { recursive: true });

const wait = ms => new Promise(ok => setTimeout(ok, ms));
async function ask(query) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const r = await fetch(ENDPOINT, { method: 'POST', body: new URLSearchParams({ query }), headers: { Accept: 'application/sparql-results+json', 'User-Agent': UA } }).catch(e => ({ ok: false, status: 0, e }));
    if (r.status === 429 || r.status >= 500 || r.status === 0) { const s = +(r.headers?.get('retry-after') ?? 0) || 30 * (attempt + 1); console.log(`  the service ${r.status ? `answers ${r.status}` : 'is unreachable'}; waiting ${s} s`); await wait(s * 1000); continue; }
    if (!r.ok) { console.log(`  ${r.status}: ${(await r.text()).slice(0, 200)}`); return null; }
    return (await r.json()).results.bindings;
  }
  return null;
}

// the landmarks the built lines know, wherever they are
const known = new Set();
const cdir = join(root, 'src/data/network/corridors');
if (existsSync(cdir)) for (const f of readdirSync(cdir)) {
  const c = JSON.parse(readFileSync(join(cdir, f), 'utf8'));
  for (const x of c.features ?? []) for (const m of (x.note ?? '').matchAll(/wikidata (Q\d+)/g)) known.add(m[1]);
}

for (const cc of countries) {
  const file = join(dir, `${cc}.json`);
  if (existsSync(file) && !process.argv.includes('--refresh')) { console.log(`${cc}: kept`); continue; }
  const langs = langsOf(cc), items = {}, inLangs = langs.map(l => `"${l}"`).join(','), counts = {};
  const take = rows => { for (const b of rows ?? []) {
    const q = b.i.value.split('/').pop(), it = (items[q] ??= [+b.s.value, ...langs.map(() => '')]);
    if (b.d) { const k = langs.indexOf(b.d['xml:lang']); if (k >= 0) it[k + 1] = b.d.value; }
  } };
  for (const [cls, [name, least]] of Object.entries(KINDS)) {
    const before = Object.keys(items).length;
    take(await ask(`SELECT ?i ?s ?d WHERE { ?c wdt:P297 "${cc}" . ?k wdt:P361* ?c . ?i wdt:P17 ?k ; wdt:P31/wdt:P279* wd:${cls} ; wikibase:sitelinks ?s . FILTER(?s >= ${least})
      OPTIONAL { ?i schema:description ?d FILTER(LANG(?d) IN (${inLangs})) } }`));
    counts[name] = Object.keys(items).length - before; await wait(PAUSE);
  }
  // the built lines' landmarks in this country, whatever their kind
  const mine = [...known].filter(q => !items[q]);
  for (let i = 0; i < mine.length; i += 200) {
    take(await ask(`SELECT ?i ?s ?d WHERE { VALUES ?i { ${mine.slice(i, i + 200).map(q => `wd:${q}`).join(' ')} } ?c wdt:P297 "${cc}" . ?k wdt:P361* ?c . ?i wdt:P17 ?k ; wikibase:sitelinks ?s .
      OPTIONAL { ?i schema:description ?d FILTER(LANG(?d) IN (${inLangs})) } }`)); await wait(PAUSE);
  }
  // (an item with no description in any of the languages has nothing to say)
  for (const [q, it] of Object.entries(items)) if (it.slice(1).every(d => !d)) delete items[q];
  const sorted = Object.fromEntries(Object.entries(items).sort(([a], [b]) => +a.slice(1) - +b.slice(1)));
  writeFileSync(file, JSON.stringify({ langs, items: sorted }));
  console.log(`${cc}: ${Object.keys(sorted).length} sights in ${langs.join(', ')} (${JSON.stringify(counts)}), ${(statSync(file).size / 1e6).toFixed(2)} MB`);
}
measure();

function measure() {
  let raw = 0, gz = 0; const rows = [];
  for (const cc of countries) {
    const f = join(dir, `${cc}.json`); if (!existsSync(f)) continue;
    const b = readFileSync(f), z = gzipSync(b).length; raw += b.length; gz += z;
    rows.push(`${cc} ${Object.keys(JSON.parse(b).items).length} sights ${(b.length / 1e6).toFixed(2)} MB (${(z / 1e6).toFixed(2)} gzipped)`);
  }
  console.log(rows.join('\n') + `\ntotal ${(raw / 1e6).toFixed(1)} MB, ${(gz / 1e6).toFixed(1)} MB gzipped (the cap for Europe: 20 MB)`);
}
