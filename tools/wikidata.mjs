// Facts from Wikidata (CC0) for the landmarks the lines know, linked by the QIDs OpenStreetMap's wikidata tags give
// them (in each landmark's note, tools/build-line.mjs): the year it was built or opened, its height and length, and its
// name in the languages the pages are written in. Fetched here, at build-tool time, into src/data/wikidata.json, never
// by the game or the pages at runtime (docs/DATA.md, Wikidata):
//
//    node tools/wikidata.mjs [--refresh]
//
// It asks the Wikidata Query Service in batches of 80, one at a time with a pause between, under a plain User-Agent with
// no personal details, as its usage policy asks; items already in the file are kept unless --refresh. Wikidata's data
// is CC0 (public domain); it's credited all the same (docs/DATA.md, the credits).
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..'), out = join(root, 'src/data/wikidata.json'), refresh = process.argv.includes('--refresh');
const ENDPOINT = 'https://query.wikidata.org/sparql', UA = 'window-seat-build-tool/1.0 (static site build; data cached, not live)';
const LANGS = ['en', 'de', 'fr', 'it', 'nl', 'cy', 'gd'], BATCH = 80, PAUSE = 1500;

// the QIDs the lines' landmarks carry
const want = new Set();
for (const f of readdirSync(join(root, 'src/data/network/corridors'))) {
  const c = JSON.parse(readFileSync(join(root, 'src/data/network/corridors', f), 'utf8'));
  for (const x of c.features ?? []) for (const m of (x.note ?? '').matchAll(/wikidata (Q\d+)/g)) want.add(m[1]);
}
const had = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : { items: {} };
const items = refresh ? {} : { ...had.items }, todo = [...want].filter(q => !(q in items)).sort();
console.log(`wikidata: ${want.size} QIDs on the lines' landmarks, ${todo.length} to fetch`);

const num = v => (v === undefined ? undefined : Math.round(parseFloat(v) * 10) / 10);
for (let i = 0; i < todo.length; i += BATCH) {
  const ids = todo.slice(i, i + BATCH);
  const query = `SELECT ?item ?built ?opened ?height ?length ?label ?lang WHERE {
    VALUES ?item { ${ids.map(q => `wd:${q}`).join(' ')} }
    OPTIONAL { ?item wdt:P571 ?built } OPTIONAL { ?item wdt:P1619 ?opened }
    OPTIONAL { ?item p:P2048/psn:P2048/wikibase:quantityAmount ?height } OPTIONAL { ?item p:P2043/psn:P2043/wikibase:quantityAmount ?length }
    OPTIONAL { ?item rdfs:label ?label . BIND(LANG(?label) AS ?lang) FILTER(LANG(?label) IN (${LANGS.map(l => `"${l}"`).join(',')})) } }`;
  let res = null;
  for (let attempt = 0; attempt < 3 && !res; attempt++) {
    const r = await fetch(`${ENDPOINT}?query=${encodeURIComponent(query)}`, { headers: { Accept: 'application/sparql-results+json', 'User-Agent': UA } });
    if (r.status === 429 || r.status >= 500) { const wait = (+r.headers.get('retry-after') || 30) * 1000; console.log(`  the service asks to wait ${wait / 1000} s`); await new Promise(ok => setTimeout(ok, wait)); continue; }
    if (!r.ok) { console.log(`  batch ${i / BATCH + 1}: ${r.status}, skipped`); break; }
    res = await r.json();
  }
  for (const q of ids) items[q] ??= {};
  for (const b of res?.results?.bindings ?? []) {
    const q = b.item.value.split('/').pop(), it = items[q];
    const year = s => { const y = s ? parseInt(s.value.replace(/^\+/, ''), 10) : NaN; return Number.isFinite(y) && y > 0 ? y : undefined; };
    const y = year(b.built) ?? year(b.opened); if (y && (!it.year || y < it.year)) it.year = y;
    // (heights and lengths in SI, metres: psn: normalised values)
    const h = num(b.height?.value), l = num(b.length?.value); if (h && !it.height) it.height = h; if (l && !it.length) it.length = l;
    if (b.label && b.lang) (it.names ??= {})[b.lang.value] = b.label.value;
  }
  console.log(`  ${Math.min(i + BATCH, todo.length)}/${todo.length}`);
  await new Promise(ok => setTimeout(ok, PAUSE));
}
// only what's still on a line, in a stable order
const kept = Object.fromEntries([...want].sort().filter(q => q in items).map(q => [q, items[q]]));
writeFileSync(out, JSON.stringify({ note: 'Facts from Wikidata (CC0, public domain), by tools/wikidata.mjs: for each landmark the lines know, linked by the QID in its OpenStreetMap wikidata tag, the year built or opened (P571, else P1619), its height (P2048) and length (P2043) in metres, and its names in the pages\' languages. Fetched at build-tool time, never at runtime.', fetched: new Date().toISOString().slice(0, 10), items: kept }, null, 0).replace(/\},"Q/g, '},\n"Q') + '\n');
const n = k => Object.values(kept).filter(x => x[k]).length;
console.log(`wikidata: ${Object.keys(kept).length} items; ${n('year')} with a year, ${n('height')} a height, ${n('length')} a length, ${n('names')} with names`);
