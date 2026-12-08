// The shared store of fetched source data (docs/DATA.md, The raw store): a read-through cache in front of every data
// tool's data/raw/, so a file is fetched from its source once, ever, not once per session (each session's data/raw/
// goes with its container). A tool asks for a file by its path under data/raw/ (rawGet): it's read from data/raw/ if
// there, else from the store, else fetched from its source and saved to both. Only the sources in SOURCES are mirrored,
// each open-licensed (the bucket is public; raw/ATTRIBUTION.txt names each one and its licence), each under its own id
// and version, so a newer version is never mixed with an older one; anything else stays in data/raw/ only.
//
// The store is the public bucket window-seat-tiles, under raw/ only (tools/line/storage.mjs; nothing else in that
// project is touched). Each file is gzipped (a float raster's bytes split into planes first, exactly reversible, as
// noisy floats compress poorly otherwise), read through the public address (no key needed) and written with the
// project's service key (from the Management API through the session's proxy; with none, nothing is written). A file
// over its source's maxKB (under the bucket's 2 MB a file), or one that would take its source past its capMB or raw/
// past BUDGET_MB, is kept locally
// only. (The bucket takes only text/plain, a setting left as it is: the gzipped bytes go up labelled so, and come back
// as they went.) Fetching from a source
// stays the tools' own, sequential and polite with backoff: the store is so we ask sources less, never to get round a
// limit.
//
//    node tools/rawstore.mjs seed [<dir>...] [--dry]   put what data/raw/ (or those folders of it) has that the store
//                                             lacks into it, newest first (and the attribution)
//    node tools/rawstore.mjs size             what raw/ holds, by source
//    node tools/rawstore.mjs pull <dir>       fetch the store's copies of a data/raw/ folder (dtm, canopy-manchester...)
//    node tools/rawstore.mjs trim <id> [--dry] a source down to its share (only under raw/<id>/)
//    node tools/rawstore.mjs bucket            the whole bucket's size (read only), reported past 600 MB
//    node tools/rawstore.mjs forecast [--write] its size, the last 7 days' growth and the days to 750 MB (raw/ full, lines at that rate)
//    node tools/rawstore.mjs shrink            what could go first if it nears the line, largest first (a proposal)
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const RAW = join(root, 'data/raw');
const PREFIX = 'raw/';
/** The most raw/ may hold, MB (compressed): 300 (the coordinator, 7 December 2026, down from the owner's 400 as the bucket
 *  neared its line; held at 251 MB, as seeded, until the line sets' budget is agreed). Each source keeps its own share within it
 *  (capMB), so none crowds the rest; a share that fills for a source dear to fetch again is raised here (and the
 *  coordinator told). The whole bucket (built tiles too) is a separate line, the project holding 1 GB across it and
 *  another app's buckets (the coordinator, 7 December 2026): reported to the coordinator once past REPORT_MB, and raw/
 *  held where it is past HOLD_MB until they answer. */
export const BUDGET_MB = Number(process.env.RAW_STORE_BUDGET_MB) || 300;
export const REPORT_MB = 600, HOLD_MB = 750;
/** `seed` puts nothing more in once raw/ holds this much (the coordinator, 7 December 2026: held as seeded until the line
 *  sets' budget is agreed); a fetch saving what it fetched still goes in, within the shares. */
export const SEED_HOLD_MB = Number(process.env.RAW_STORE_SEED_HOLD_MB) || 255;

/** The sources mirrored, by their folder under data/raw/ (a name, or a prefix ending in -): the store's id and version
 *  for them, the most raw/ keeps of each (capMB: what's dearest to fetch again gets the most, so one source can't take
 *  the whole budget: the EA's chunks, which the service rations, and OSM's boxes, relations and cuts, which its API
 *  does), the largest file kept (KB gzipped), the licence that lets them be passed on and the credit it asks for. */
export const SOURCES = [
  { dir: 'dtm', id: 'ea-lidar-dtm-1m', version: '1', capMB: 55, maxKB: 1500, licence: 'Open Government Licence v3.0', url: 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/', credit: 'Contains Environment Agency information © Environment Agency and/or database right. LIDAR Composite DTM 1 m.' },
  { dir: 'dsm', id: 'ea-lidar-dsm-1m', version: '1', capMB: 20, maxKB: 1500, licence: 'Open Government Licence v3.0', url: 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/', credit: 'Contains Environment Agency information © Environment Agency and/or database right. LIDAR Composite DSM 1 m (first return).' },
  { dir: 'dsm-last', id: 'ea-lidar-dsm-last-1m', version: '1', capMB: 5, maxKB: 1500, licence: 'Open Government Licence v3.0', url: 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/', credit: 'Contains Environment Agency information © Environment Agency and/or database right. LIDAR Composite DSM 1 m (last return).' },
  { dir: 'bayern-lod2', id: 'bayern-lod2', version: '1', capMB: 5, maxKB: 600, licence: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/', credit: 'Bayerische Vermessungsverwaltung – www.geodaten.bayern.de (LoD2 buildings), as read by tools/line/lod2.mjs.' },
  { dir: 'bounds-', id: 'osm-overpass-bounds', version: '1', capMB: 5, maxKB: 800, licence: 'ODbL 1.0', url: 'https://opendatacommons.org/licenses/odbl/1-0/', credit: '© OpenStreetMap contributors (ODbL). Overpass answers for boundaries, as fetched by tools/line/bounds.mjs.' },
  { dir: 'junctions2-', id: 'osm-overpass-junctions', version: '2', capMB: 15, maxKB: 800, licence: 'ODbL 1.0', url: 'https://opendatacommons.org/licenses/odbl/1-0/', credit: '© OpenStreetMap contributors (ODbL). Overpass answers for bridges, crossings and waterways, as fetched by tools/line/junctions.mjs.' },
  { dir: 'coast-', id: 'osm-overpass-coast', version: '1', capMB: 3, maxKB: 800, licence: 'ODbL 1.0', url: 'https://opendatacommons.org/licenses/odbl/1-0/', credit: '© OpenStreetMap contributors (ODbL). Overpass answers for the coastline, beaches and sea walls, as fetched by tools/line/junctions.mjs.' },
  { dir: 'piers-', id: 'osm-overpass-piers', version: '1', capMB: 2, maxKB: 800, licence: 'ODbL 1.0', url: 'https://opendatacommons.org/licenses/odbl/1-0/', credit: '© OpenStreetMap contributors (ODbL). Overpass answers for piers, as fetched by tools/line/junctions.mjs.' },
  { dir: 'transit', id: 'osm-overpass-transit', version: '1', capMB: 5, maxKB: 1900, licence: 'ODbL 1.0', url: 'https://opendatacommons.org/licenses/odbl/1-0/', credit: '© OpenStreetMap contributors (ODbL). Overpass answers for tram and metro routes, as fetched by tools/build-transit.mjs.' },
  { dir: 'regions', id: 'osm-regions', version: '1', capMB: 5, maxKB: 1900, licence: 'ODbL 1.0', url: 'https://opendatacommons.org/licenses/odbl/1-0/', credit: '© OpenStreetMap contributors (ODbL). Administrative boundaries at one level, simplified to 50 m, cut from the country extracts by tools/line/regions.mjs (for a session with no extract).' },
  { dir: 'osm', id: 'osm-manchester', version: '1', capMB: 10, maxKB: 800, licence: 'ODbL 1.0', url: 'https://opendatacommons.org/licenses/odbl/1-0/', credit: '© OpenStreetMap contributors (ODbL). The main API\'s boxes round Stockport and Manchester.' },
  { dir: 'mapterhorn-terrarium', id: 'mapterhorn-terrarium', version: '1', capMB: 15, maxKB: 1200, licence: 'Open Government Licence v3.0', url: 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/', credit: 'Mapterhorn (mapterhorn.com) terrarium tiles as answered, read where the EA\'s service hasn\'t answered, in England only: there the Environment Agency LIDAR Composite DTM 1 m. Contains Environment Agency information © Environment Agency and/or database right.' },
  { dir: 'osm-', id: 'osm', version: '1', capMB: 150, maxKB: 800, licence: 'ODbL 1.0', url: 'https://opendatacommons.org/licenses/odbl/1-0/', credit: '© OpenStreetMap contributors (ODbL). The main API\'s boxes and relations (an extract\'s square cuts are not kept: they come again from the extract).' },
];
/** Sources the store held once and no longer mirrors (by the rule in docs/DATA.md, The raw store: only what's rationed
 *  or slow to fetch, nothing re-derivable): their files are never read, and `trim <id>` clears them (a share of 0). */
export const RETIRED = [
  { id: 'meta-wri-chm', capMB: 0, why: "the canopy map's tile headers: AWS's open bucket serves them fast and freely", licence: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/', credit: 'Tree canopy heights: Meta and World Resources Institute (WRI), High Resolution Canopy Height Maps (2024), source imagery © 2016 Maxar.' },
  { id: 'meta-wri-chm-squares', capMB: 0, why: 'squares cut from the canopy map: re-derivable from it', licence: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/', credit: 'Tree canopy heights: Meta and World Resources Institute (WRI), High Resolution Canopy Height Maps (2024), source imagery © 2016 Maxar.' },
  { id: 'bayern-dgm1', capMB: 0, why: "Bavaria's DGM1 tiles: its own server serves them freely", licence: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/', credit: 'Bayerische Vermessungsverwaltung – www.geodaten.bayern.de (DGM1).' },
];
/** The source a data/raw/ path belongs to, and its key in the store; null when it isn't mirrored. */
export function storeKey(rel) {
  rel = rel.split(sep).join('/');
  const [dir, ...rest] = rel.split('/'); if (!rest.length) return null;
  // (an extract's square cuts are re-derivable from the extract: not mirrored)
  if (dir.endsWith('-extract')) return null;
  const s = SOURCES.find(x => (x.dir.endsWith('-') ? dir.startsWith(x.dir) && dir.length > x.dir.length : dir === x.dir)); if (!s) return null;
  // (a prefix's folder name is part of the key: canopy-manchester's squares are in Manchester's frame)
  // (the store refuses some characters in a key: a ~, as in an extract's square cut, stands as a !)
  return { source: s, key: `${PREFIX}${s.id}/v${s.version}/${s.dir.endsWith('-') ? dir + '/' : ''}${rest.join('/')}.gz`.replace(/~/g, '!') };
}

// ---- the bytes as stored ----
/** A float raster's bytes in four planes (every first byte, then every second...), so gzip finds the runs. */
const planes = (b, n = 4) => { if (b.length % n) return b; const out = Buffer.alloc(b.length), m = b.length / n; for (let i = 0; i < m; i++) for (let k = 0; k < n; k++) out[k * m + i] = b[i * n + k]; return out; };
const unplanes = (b, n = 4) => { if (b.length % n) return b; const out = Buffer.alloc(b.length), m = b.length / n; for (let i = 0; i < m; i++) for (let k = 0; k < n; k++) out[i * n + k] = b[k * m + i]; return out; };
const floaty = rel => /\.f32$/.test(rel);
export const pack = (rel, b) => gzipSync(floaty(rel) ? planes(b) : b, { level: 9 });
export const unpack = (rel, b) => { const raw = gunzipSync(b); return floaty(rel) ? unplanes(raw) : raw; };

// ---- the bucket ----
let storage = null;
async function bucket() { return (storage ??= await import('./line/storage.mjs')); }
let keyless = false;
/** The service key, or null (then nothing is written; reading needs none). */
async function key() {
  if (keyless) return null;
  try { return (await bucket()).serviceKey(); } catch { keyless = true; console.log('raw store: no service key here, so nothing is written to it'); return null; }
}
/** The store's copy of a key, or null. */
async function download(k) {
  const { PUBLIC } = await bucket();
  for (let tries = 0; tries < 3; tries++) {
    const r = await fetch(`${PUBLIC}/${k}`).catch(() => null);
    if (r?.ok) return Buffer.from(await r.arrayBuffer());
    if (r && (r.status === 400 || r.status === 404)) return null;   // not there (Supabase answers 400 for a missing object)
    await new Promise(res => setTimeout(res, 1000 * 2 ** tries));
  }
  return null;
}
let listed = null;
/** Everything under raw/: key to its size in bytes (listed once a process, kept up to date as files are written). */
export async function listing() {
  if (listed) return listed;
  const { STORAGE, BUCKET } = await bucket(), k = await key(), out = new Map();
  if (!k) return (listed = out);
  const walk = async prefix => {
    for (let offset = 0; ; offset += 1000) {
      const r = await fetch(`${STORAGE}/object/list/${BUCKET}`, { method: 'POST', headers: { Authorization: `Bearer ${k}`, apikey: k, 'content-type': 'application/json' }, body: JSON.stringify({ prefix, limit: 1000, offset }) });
      if (!r.ok) throw new Error(`raw store: listing ${prefix}: ${r.status}`);
      const items = await r.json();
      for (const it of items) { if (it.id === null) await walk(`${prefix}${it.name}/`); else out.set(prefix + it.name, it.metadata?.size ?? 0); }
      if (items.length < 1000) break;
    }
  };
  await walk(PREFIX);
  return (listed = out);
}
/** What raw/ holds of one source, bytes. */
export const usedBy = async id => { let n = 0; for (const [k, v] of await listing()) if (k.startsWith(`${PREFIX}${id}/`)) n += v; return n; };
/** raw/'s size in bytes. */
export const used = async () => [...(await listing()).values()].reduce((s, v) => s + v, 0);
/** The whole bucket's size in bytes and by top folder (read only): looked up once a process and again after every
 *  20 MB written here, the writes since added to it. */
async function walkBucket() {
  const { STORAGE, BUCKET } = await bucket(), k = await key(); let files = 0, bytes = 0, week = 0, rawWeek = 0; const by = new Map(), sub = new Map();
  const since = Date.now() - 7 * 864e5;
  if (!k) return { files, bytes, by, sub, week, rawWeek };
  const walk = async (prefix, top) => {
    for (let offset = 0; ; offset += 1000) {
      const r = await fetch(`${STORAGE}/object/list/${BUCKET}`, { method: 'POST', headers: { Authorization: `Bearer ${k}`, apikey: k, 'content-type': 'application/json' }, body: JSON.stringify({ prefix, limit: 1000, offset }) });
      if (!r.ok) throw new Error(`raw store: listing the bucket: ${r.status}`);
      const items = await r.json();
      for (const it of items) {
        if (it.id === null) await walk(`${prefix}${it.name}/`, top ?? it.name);
        else {
          const n = it.metadata?.size ?? 0, t = top ?? '(top)', two = prefix.split('/').slice(0, 2).join('/') || t;
          files++; bytes += n; by.set(t, (by.get(t) ?? 0) + n); sub.set(two, (sub.get(two) ?? 0) + n);
          if (Date.parse(it.created_at ?? '') > since) { week += n; if (t === 'raw') rawWeek += n; }
        }
      }
      if (items.length < 1000) break;
    }
  };
  await walk('', null);
  return { files, bytes, by, sub, week, rawWeek };
}
/** The whole bucket's size now, and how soon it reaches HOLD_MB: the built line sets at their last 7 days' growth (by
 *  the files' own dates; what was replaced or deleted meanwhile isn't counted, so it's the growth at most), on top of
 *  raw/ filled to its budget (raw/ grows in bursts as sessions seed it, never past BUDGET_MB). For the digest. */
export async function forecast() {
  const { files, bytes, by, week, rawWeek } = await walkBucket(), raw = by.get('raw') ?? 0;
  const linesPerDay = (week - rawWeek) / 7, room = HOLD_MB * 1048576 - (bytes - raw) - Math.max(raw, BUDGET_MB * 1048576);
  return { files, mb: bytes / 1048576, rawMB: raw / 1048576, linesWeekMB: (week - rawWeek) / 1048576, rawWeekMB: rawWeek / 1048576,
    daysToHold: room <= 0 ? 0 : linesPerDay > 0 ? room / linesPerDay : Infinity };
}
let whole = null, since = 0;
export async function bucketBytes() {
  if (!whole || since > 20 * 1048576) { whole = (await walkBucket()).bytes; since = 0; }
  return whole + since;
}
const held = async () => (await bucketBytes()) >= HOLD_MB * 1048576;
let writes = Promise.resolve();
/** Put a file in the store, one write at a time; false when it isn't (no key, too big, or over the budget). */
/** Whether a source's share (or the budget) is full: nothing more of it is packed or sent. */
export async function full(s) { return (await usedBy(s.id)) >= s.capMB * 1048576 || (await used()) >= BUDGET_MB * 1048576 || await held(); }
/** Why the last upload didn't go in: 'share', 'budget', 'held', 'big', 'nokey' or 'refused' (the seed counts them). */
let why = '';
async function upload(rel, bytes, s, k) {
  why = '';
  if (await full(s)) { why = 'share'; return false; }
  const gz = pack(rel, bytes);
  if (gz.length > s.maxKB * 1024) { why = 'big'; return false; }
  const p = writes.then(async () => {
    const sk = await key(); if (!sk) { why = 'nokey'; return false; }
    const all = await listing();
    if (all.has(k)) return true;
    if ((await used()) + gz.length > BUDGET_MB * 1048576) { console.log(`raw store: ${BUDGET_MB} MB budget reached; ${rel} kept locally only`); why = 'budget'; return false; }
    if (await held()) { console.log(`raw store: the whole bucket has passed ${HOLD_MB} MB; raw/ held until the coordinator answers; ${rel} kept locally only`); why = 'held'; return false; }
    if ((await usedBy(s.id)) + gz.length > s.capMB * 1048576) { console.log(`raw store: ${s.id}'s ${s.capMB} MB reached; ${rel} kept locally only`); why = 'share'; return false; }
    const { STORAGE, BUCKET } = await bucket();
    for (let tries = 0; ; tries++) {
      const r = await fetch(`${STORAGE}/object/${BUCKET}/${k}`, { method: 'POST', headers: { Authorization: `Bearer ${sk}`, apikey: sk, 'content-type': 'text/plain', 'x-upsert': 'true', 'cache-control': 'max-age=31536000' }, body: gz }).catch(() => null);
      if (r?.ok) { all.set(k, gz.length); since += gz.length; return true; }
      // (refused outright, as for a key or type the store won't take: no use asking again)
      if (tries >= 3 || (r && r.status >= 400 && r.status < 500 && r.status !== 429)) { console.log(`raw store: couldn't write ${k}: ${r?.status} ${(await r?.text().catch(() => ''))?.slice(0, 100) ?? ''}`); why = 'refused'; return false; }
      await new Promise(res => setTimeout(res, 1500 * (tries + 1)));
    }
  });
  writes = p.catch(() => false);
  return p;
}

// ---- for the tools ----
/** A file under data/raw/ (its path relative to it, as the tool names it): from data/raw/, else the store, else from
 *  `fetcher` (the tool's own polite fetch from the source, returning the bytes, or null when the source has nothing
 *  there), saved to data/raw/ and, for a mirrored source, to the store. With `fresh`, the source is asked again (and the
 *  store's copy replaced). Null when nobody has it. */
export async function rawGet(rel, fetcher, { fresh = false } = {}) {
  const file = join(RAW, rel), sk = storeKey(rel);
  if (!fresh && existsSync(file)) return readFileSync(file);
  if (!fresh && sk) {
    const got = await download(sk.key);
    if (got) { const b = unpack(rel, got); mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, b); return b; }
  }
  if (!fetcher) return null;
  const v = await fetcher(); if (v === null || v === undefined) return null;
  const b = Buffer.isBuffer(v) ? v : typeof v === 'string' ? Buffer.from(v) : Buffer.from(v.buffer, v.byteOffset, v.byteLength);
  mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, b);
  if (sk) { if (fresh) (await listing()).delete(sk.key); await upload(rel, b, sk.source, sk.key); }
  return b;
}
/** Whether a file is in data/raw/, fetching the store's copy there if it has one (for a tool that reads its files
 *  itself, e.g. a folder of cut squares). */
export async function rawPull(rel) { return (await rawGet(rel, null)) !== null; }
/** The files the store has in a data/raw/ folder whose names start with `start` (names only, as under data/raw/). */
export async function storeNames(dirRel, start = '') {
  const sk = storeKey(`${dirRel}/x`); if (!sk) return [];
  const pre = sk.key.slice(0, -'x.gz'.length), out = [], want = pre + start.replace(/~/g, '!');
  for (const k of (await listing()).keys()) if (k.startsWith(want) && k.endsWith('.gz')) out.push(k.slice(pre.length, -3).replace(/!/g, '~'));
  return out;
}
/** Put a file a tool has just written to data/raw/ into the store too (for one written in a tool's own way, e.g. a
 *  square cut from an extract). */
export async function rawKeep(rel) {
  const sk = storeKey(rel), file = join(RAW, rel); if (!sk || !existsSync(file)) return false;
  return upload(rel, readFileSync(file), sk.source, sk.key);
}

// ---- the attribution ----
export function attribution() {
  return ['Window Seat: source data fetched by its tools, kept so each file is fetched from its source once.',
    'Every file here is the source\'s own data as fetched (gzipped; a float raster\'s bytes split into four planes first), under its source\'s licence:', '',
    ...SOURCES.flatMap(s => [`raw/${s.id}/ (data/raw/${s.dir}${s.dir.endsWith('-') ? '<region>' : ''}/)`, `  ${s.credit}`, `  Licence: ${s.licence}, ${s.url}`, '']),
    'No longer kept (any files still here are being cleared):', '',
    ...RETIRED.flatMap(s => [`raw/${s.id}/`, `  ${s.credit}`, `  Licence: ${s.licence}, ${s.url}`, '']),
    'More in docs/DATA.md of https://github.com/KyleLookingAround/sister-cities-journey.'].join('\n') + '\n';
}
async function putAttribution() {
  const sk = await key(); if (!sk) return false;
  const { STORAGE, BUCKET } = await bucket();
  const r = await fetch(`${STORAGE}/object/${BUCKET}/${PREFIX}ATTRIBUTION.txt`, { method: 'POST', headers: { Authorization: `Bearer ${sk}`, apikey: sk, 'content-type': 'text/plain; charset=utf-8', 'x-upsert': 'true' }, body: attribution() });
  return r.ok;
}

// ---- the command ----
const files = dir => { const out = []; const walk = d => { for (const f of readdirSync(d)) { const p = join(d, f), st = statSync(p); if (st.isDirectory()) walk(p); else out.push(p); } }; if (existsSync(dir)) walk(dir); return out; };
const mb = n => `${(n / 1048576).toFixed(1)} MB`;
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [cmd, arg] = process.argv.slice(2), dry = process.argv.includes('--dry');
  if (cmd === 'size') {
    const all = await listing(), by = new Map();
    for (const [k, n] of all) { const id = k.split('/')[1] ?? '?'; const v = by.get(id) ?? [0, 0]; by.set(id, [v[0] + 1, v[1] + n]); }
    for (const [id, [c, n]] of [...by].sort()) { const cap = SOURCES.find(x => x.id === id)?.capMB; console.log(`${id.padEnd(28)} ${String(c).padStart(6)} files  ${mb(n).padStart(10)}${cap ? ` of ${cap} MB` : ''}`); }
    console.log(`raw/ in all: ${all.size} files, ${mb(await used())} of the ${BUDGET_MB} MB budget`);
  } else if (cmd === 'bucket') {
    // the whole bucket's size, read only (the project's storage is 1 GB in all, shared with another app's buckets)
    const { BUCKET } = await bucket(), { files, bytes, by } = await walkBucket();
    console.log(`${BUCKET}: ${files} files, ${mb(bytes)}; largest: ${[...by].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([t, n]) => `${t} ${mb(n)}`).join(', ')}`);
    if (bytes >= REPORT_MB * 1048576) console.log(`raw store: the whole bucket is past ${REPORT_MB} MB: report it to the coordinator${bytes >= HOLD_MB * 1048576 ? `; past ${HOLD_MB} MB raw/ is held until they answer` : ''}`);
  } else if (cmd === 'forecast') {
    const f = await forecast();
    // --write: data/storage.json, the reading the Digest workflow shows where it can't weigh the bucket itself (it has
    // no key: the coordinator's sweep, which has one, pushes it)
    if (process.argv.includes('--write') && f.files) { writeFileSync(join(root, 'data/storage.json'), JSON.stringify({ at: new Date().toISOString(), files: f.files, mb: Math.round(f.mb * 10) / 10, rawMB: Math.round(f.rawMB * 10) / 10, linesWeekMB: Math.round(f.linesWeekMB * 10) / 10, daysToHold: Number.isFinite(f.daysToHold) ? Math.round(f.daysToHold) : null }, null, 1) + '\n'); console.log('wrote data/storage.json'); }
    console.log(`window-seat-tiles: ${mb(f.mb * 1048576)} in ${f.files} files (raw/ ${mb(f.rawMB * 1048576)} of its ${BUDGET_MB} MB); in the last 7 days the line sets grew ${mb(f.linesWeekMB * 1048576)} and raw/ ${mb(f.rawWeekMB * 1048576)}; with raw/ full, ${Number.isFinite(f.daysToHold) ? `about ${Math.round(f.daysToHold)} days` : 'no date'} to ${HOLD_MB} MB at the line sets' rate`);
  } else if (cmd === 'shrink') {
    // a proposal only, read only: what could go first if the bucket nears its line (the owner decides; nothing is deleted)
    const { bytes, by, sub } = await walkBucket(), list = [];
    for (const [t, n] of [...by].sort((a, b) => b[1] - a[1])) {
      if (t === 'raw') continue;
      const parts = [...sub].filter(([k]) => k.startsWith(t + '/')).sort((a, b) => b[1] - a[1]).map(([k, m]) => `${k.slice(t.length + 1)} ${mb(m)}`).join(', ');
      list.push(`${t}: ${mb(n)} (${parts || 'one folder'}); a built line set: built again from raw/ and the sources by its tools, and its page falls back to tier 0 meanwhile`);
    }
    for (const s2 of SOURCES) { const n = await usedBy(s2.id); if (n) list.push(`raw/${s2.id}: ${mb(n)} of its ${s2.capMB} MB share; re-fetchable, but rationed (${s2.credit.split('.')[0]}), so it costs a slow, polite re-fetch`); }
    console.log(`window-seat-tiles: ${mb(bytes)}. What could go first, largest first (a proposal; nothing is deleted without the owner's word):`);
    for (const l of list.slice(0, 20)) console.log(`- ${l}`);
  } else if (cmd === 'seed') {
    // the folders named (all of data/raw/ with none), newest files first (what's in use now), a source passed over
    // once its share is full
    const dirs = process.argv.slice(3).filter(a => !a.startsWith('--')), all = await listing();
    let up = 0, skipped = 0, bytes = 0, there = 0, passed = 0; const fullNow = new Set(), whys = {};
    const list = (dirs.length ? dirs.flatMap(d => files(join(RAW, d))) : files(RAW)).map(f => [f, statSync(f).mtimeMs]).sort((a, b) => b[1] - a[1]).map(x => x[0]);
    for (const f of list) {
      const rel = relative(RAW, f), sk = storeKey(rel); if (!sk) continue;
      if (all.has(sk.key)) { there++; continue; }
      if (!dry && (await used()) >= SEED_HOLD_MB * 1048576) { console.log(`raw store: raw/ holds ${mb(await used())}, the seed's hold (${SEED_HOLD_MB} MB): nothing more is seeded until it's lifted`); break; }
      if (fullNow.has(sk.source.id) || (!dry && await full(sk.source))) { if (!fullNow.has(sk.source.id)) console.log(`raw store: ${sk.source.id}'s ${sk.source.capMB} MB share is full; the rest of it stays local`); fullNow.add(sk.source.id); passed++; continue; }
      if (dry) { const n = pack(rel, readFileSync(f)).length; if (n <= sk.source.maxKB * 1024) { up++; bytes += n; } else { skipped++; whys.big = (whys.big ?? 0) + 1; } continue; }
      if (await upload(rel, readFileSync(f), sk.source, sk.key)) { up++; bytes += all.get(sk.key) ?? 0; }
      // (a share that fills on the way passes over the rest of its source, counted as passed over)
      else if (why === 'share') { fullNow.add(sk.source.id); passed++; console.log(`raw store: ${sk.source.id}'s ${sk.source.capMB} MB share filled; the rest of it stays local`); }
      else { skipped++; whys[why || 'refused'] = (whys[why || 'refused'] ?? 0) + 1; }
    }
    if (!dry) await putAttribution();
    // (the coordinator asks to hear once the whole bucket passes REPORT_MB, and raw/ stops growing past HOLD_MB)
    if (!dry) { whole = null; const b = await bucketBytes(); if (b >= REPORT_MB * 1048576) console.log(`raw store: the whole bucket is ${mb(b)}, past ${REPORT_MB} MB: report it to the coordinator${b >= HOLD_MB * 1048576 ? `; raw/ is held past ${HOLD_MB} MB until they answer` : ''}`); }
    console.log(`raw store: ${dry ? 'would put' : 'put'} ${up} files (${mb(bytes)}), ${there} already there, ${skipped} kept locally only (${Object.entries(whys).map(([k, n]) => `${n} ${({ big: 'over its source\'s largest file, gzipped', budget: 'over the budget', held: 'the bucket past its line', nokey: 'no key here', refused: 'refused by the store' })[k] ?? k}`).join(', ') || 'none'}), ${passed} passed over (shares full); raw/ now ${mb(await used())} of ${BUDGET_MB} MB`);
  } else if (cmd === 'trim' && arg) {
    // one source down to its share: only files under raw/<its id>/ are removed, the newest-named kept
    const s = SOURCES.find(x => x.id === arg) ?? RETIRED.find(x => x.id === arg); if (!s) { console.log(`no source ${arg}`); process.exit(1); }
    const all = await listing(), mine = [...all].filter(([k]) => k.startsWith(`${PREFIX}${s.id}/`)).sort((a, b) => (a[0] < b[0] ? -1 : 1));
    let total = mine.reduce((t, [, n]) => t + n, 0); const gone = [];
    while (total > s.capMB * 1048576 && mine.length) { const [k, n] = mine.pop(); gone.push(k); total -= n; }
    const k = await key(), { STORAGE, BUCKET } = await bucket(); let freed = 0;
    for (let i = 0; i < gone.length; i += 100) {
      const batch = gone.slice(i, i + 100).filter(x => x.startsWith(`${PREFIX}${s.id}/`));
      if (dry) { freed += batch.reduce((t, x) => t + all.get(x), 0); continue; }
      const r = await fetch(`${STORAGE}/object/${BUCKET}`, { method: 'DELETE', headers: { Authorization: `Bearer ${k}`, apikey: k, 'content-type': 'application/json' }, body: JSON.stringify({ prefixes: batch }) });
      if (!r.ok) { console.log(`raw store: removing failed: ${r.status}`); break; }
      for (const x of batch) { freed += all.get(x); all.delete(x); }
    }
    console.log(`raw store: ${dry ? 'would remove' : 'removed'} ${gone.length} files (${mb(freed)}) from raw/${s.id}/; it ${dry ? 'would hold' : 'holds'} ${mb(total)} of its ${s.capMB} MB`);
  } else if (cmd === 'pull' && arg) {
    const all = await listing(); let got = 0;
    for (const k of all.keys()) {
      const s = SOURCES.find(x => k.startsWith(`${PREFIX}${x.id}/v${x.version}/`)); if (!s) continue;
      const rest = k.slice(`${PREFIX}${s.id}/v${s.version}/`.length, -3).replace(/!/g, '~'), rel = s.dir.endsWith('-') ? rest : `${s.dir}/${rest}`;
      if (!rel.startsWith(arg + '/') || existsSync(join(RAW, rel))) continue;
      if (await rawPull(rel)) got++;
    }
    console.log(`raw store: ${got} files into data/raw/${arg}/`);
  } else { console.log('usage: node tools/rawstore.mjs seed [<dir>...] [--dry] | size | bucket | pull <dir> | trim <id> [--dry]'); process.exit(1); }
}
