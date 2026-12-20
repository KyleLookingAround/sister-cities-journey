// node tools/photocheck.mjs [--view <id>[,<id>]] [--lines <corridor>[,<corridor>] [--every 2000]] [--golden <dir>] [--max 6] [--radius 1500] [--offline]
// The photo check: real photographs taken near each golden view, looking the same way, set beside our render, to judge a
// view against the real place and not only against its last reference (docs/REVIEW-TOOLS.md, The photo check).
// Run tools/golden.mjs first: each render's place (build/golden/current/<id>.json) holds the camera's lat/lon and facing,
// and a reference taken since 20 December holds them too. Sources (docs/DATA.md): Geograph for Great Britain and
// Ireland, Panoramax elsewhere; never Wikimedia Commons (it refuses this container). Answers are cached in
// build/photocheck/cache/ and asked for one at a time, a second apart, honouring Retry-After; the photographs stay on
// their hosts (the report links them) and are never committed. Writes build/photocheck/index.html and report.json.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { esc, pageTokens, root } from './review/common.mjs';

const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; }, has = k => args.includes(`--${k}`);
const goldenDir = opt('golden', join(root, 'build/golden')), out = join(root, 'build/photocheck'), cacheDir = join(out, 'cache');
const MAX = +opt('max', 6), RADIUS = +opt('radius', 1500), CONE = 60, USABLE = 3;
const only = (opt('view', '') || '').split(',').filter(Boolean);
mkdirSync(cacheDir, { recursive: true });
const G = JSON.parse(readFileSync(join(root, 'tools/golden.json'), 'utf8'));
const views = G.views.filter(v => !only.length || only.includes(v.id));
if (only.length && views.length < only.length) console.log(`  no golden view named ${only.filter(id => !views.some(v => v.id === id)).join(', ')}`);

// ---- asking politely ----
let last = 0;
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function getJSON(url) {
  const file = join(cacheDir, createHash('sha1').update(url).digest('hex').slice(0, 16) + '.json');
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  if (has('offline')) return null;
  for (let attempt = 0; attempt < 4; attempt++) {
    const wait = last + 1000 - Date.now(); if (wait > 0) await sleep(wait);
    last = Date.now();
    let res;
    try { res = await fetch(url, { headers: { 'user-agent': 'photo-check/1.0 (a railway scenery review tool)', accept: 'application/json' }, signal: AbortSignal.timeout(30000) }); }
    catch (e) { console.log(`  ${new URL(url).host}: ${e.message}`); await sleep(2000 * (attempt + 1)); continue; }
    if (res.status === 429 || res.status === 503) { const s = +(res.headers.get('retry-after') ?? 0) || 5 * (attempt + 1); console.log(`  ${new URL(url).host}: ${res.status}, waiting ${s} s`); await sleep(s * 1000); continue; }
    if (!res.ok) { console.log(`  ${new URL(url).host}: ${res.status}`); return null; }
    const data = await res.json();
    writeFileSync(file, JSON.stringify(data));
    return data;
  }
  return null;
}

// ---- the geometry ----
const R = 6371000, rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;
const distance = (a, b) => { const dLat = rad(b[0] - a[0]), dLon = rad(b[1] - a[1]), h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
const bearing = (a, b) => { const y = Math.sin(rad(b[1] - a[1])) * Math.cos(rad(b[0])), x = Math.cos(rad(a[0])) * Math.sin(rad(b[0])) - Math.sin(rad(a[0])) * Math.cos(rad(b[0])) * Math.cos(rad(b[1] - a[1])); return (deg(Math.atan2(y, x)) + 360) % 360; };
const turn = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
// the game's yaw is 0 along +z (south), turning toward +x (east) (src/page/hooks.ts): a compass bearing is 180 less it
const compass = yaw => (180 - yaw + 360) % 360;
// Geograph covers Great Britain, Ireland and the islands; not the French coast inside the same box
const inGeograph = ([lat, lon]) => lat > 49.8 && lat < 61 && lon > -11 && lon < 2 && !(lat < 51.2 && lon > 1.45);

// ---- the words a view is about ----
const WORDS = ['viaduct', 'bridge', 'tunnel', 'portal', 'station', 'platform', 'shed', 'roof', 'concourse', 'canopy', 'sea wall', 'sea', 'beach', 'cliff', 'harbour', 'pier',
  'moor', 'loch', 'lake', 'lochan', 'river', 'canal', 'gorge', 'valley', 'glen', 'cutting', 'embankment', 'junction', 'signal', 'depot', 'level crossing', 'crossing',
  'castle', 'cathedral', 'church', 'tower', 'mill', 'quay', 'lagoon', 'mountain', 'hill', 'forest', 'wood', 'railway', 'tram', 'street'];
const wordsOf = v => { const t = `${v.title} ${v.area}`.toLowerCase(); return WORDS.filter(w => new RegExp(`\\b${w}s?\\b`).test(t)); };

// ---- the sources ----
async function geograph(at, words) {
  const near = `${at[0].toFixed(5)},${at[1].toFixed(5)}`, base = 'https://api.geograph.org.uk/syndicator.php?format=JSON&perpage=50&q=';
  const queries = [near, ...words.filter(w => w !== 'railway').slice(0, 3).map(w => `${encodeURIComponent(w)} near ${near}`)];
  const seen = new Map();
  for (const q of queries) {
    const d = await getJSON(base + q.replace(/ /g, '+'));
    for (const it of d?.items ?? []) if (!seen.has(it.guid) && Number.isFinite(+it.lat)) seen.set(it.guid, {
      source: 'Geograph', id: `geograph ${it.guid}`, title: it.title, by: it.author, licence: 'CC BY-SA 2.0', licenceUrl: it.licence,
      page: it.link, img: String(it.thumb).replace('_120x120', ''), at: [+it.lat, +it.long], taken: it.imageTaken, text: `${it.title} ${it.tags ?? ''}`.toLowerCase(),
      // a Geograph point is where the subject is: what matters is whether it lies ahead of our camera
      kind: 'subject',
    });
  }
  return [...seen.values()];
}
async function panoramax(at, m = 400) {
  const dLat = m / 111320, dLon = m / (111320 * Math.cos(rad(at[0])));
  const d = await getJSON(`https://api.panoramax.xyz/api/search?limit=200&bbox=${(at[1] - dLon).toFixed(5)},${(at[0] - dLat).toFixed(5)},${(at[1] + dLon).toFixed(5)},${(at[0] + dLat).toFixed(5)}`);
  return (d?.features ?? []).map(f => {
    const p = f.properties ?? {}, fov = p['pers:interior_orientation']?.field_of_view;
    return { source: 'Panoramax', id: `panoramax ${f.id}`, title: p.datetime ? `taken ${p.datetime.slice(0, 10)}` : '', by: f.providers?.find(x => x.roles?.includes('producer'))?.name ?? p['geovisio:producer'] ?? 'unknown',
      licence: p.license ?? 'see the source', page: `https://api.panoramax.xyz/#focus=pic&pic=${f.id}`, img: f.assets?.thumb?.href ?? p['geovisio:thumbnail'], at: [f.geometry.coordinates[1], f.geometry.coordinates[0]],
      taken: p.datetime?.slice(0, 10), text: '', azimuth: Number.isFinite(p['view:azimuth']) ? p['view:azimuth'] : null, pano: fov === 360,
      // a street-level point is where the photographer stood: what matters is that it faces our way from near our camera
      kind: 'camera', reach: m > 400 ? 800 : 250 };
  }).filter(p => p.img);
}

// ---- choosing ----
function rank(cands, at, look, words) {
  return cands.map(c => {
    const d = distance(at, c.at), hits = words.filter(w => c.text.includes(w)).length;
    let off = null;
    if (c.kind === 'subject' && d > 40) off = turn(bearing(at, c.at), look);
    if (c.kind === 'camera' && c.azimuth !== null && !c.pano) off = turn(c.azimuth, look);
    const reach = c.reach ?? RADIUS;
    const usable = d <= reach && (off === null || off <= CONE);
    // nearer, more in line with the look, and about the same things ranks higher
    const score = d / (c.kind === 'camera' ? 100 : 400) + (off ?? CONE / 2) / CONE - 0.6 * hits;
    return { ...c, d: Math.round(d), off: off === null ? null : Math.round(off), hits, usable, score };
  }).filter(c => c.usable).sort((a, b) => a.score - b.score);
}

const placeOf = id => {
  for (const f of [join(goldenDir, 'current', `${id}.json`), join(root, 'tools/golden', `${id}.json`)]) {
    if (!existsSync(f)) continue;
    const p = JSON.parse(readFileSync(f, 'utf8'));
    if (p.at && p.look) return { ...p, from: f.includes('current') ? 'render' : 'reference' };
  }
  return null;
};
const renderOf = id => [['current', join(goldenDir, 'current', `${id}.jpg`)], ['reference', join(root, 'tools/golden', `${id}.jpg`)]].find(([, f]) => existsSync(f));

// --lines <corridor>[,<corridor>] [--every 2000]: points along a line's track (the same chainage tools/linestrip.mjs steps
// by), each looking square out to the left and the right, with no render of ours (the strips are in build/strips/)
const lineIds = (opt('lines', '') || '').split(',').filter(Boolean), EVERY = +opt('every', 2000);
function linePoints(id) {
  const f = join(root, 'src/data/network/corridors', `${id}.json`);
  if (!existsSync(f)) { console.log(`  no corridor ${id}`); return []; }
  const c = JSON.parse(readFileSync(f, 'utf8')), tr = (c.paths.main ?? Object.values(c.paths)[0]).track, pts = [];
  let km = 0, next = 0;
  for (let i = 1; i < tr.length; i++) {
    const seg = distance(tr[i - 1], tr[i]);
    while (next <= km + seg) {
      const k = (next - km) / (seg || 1), at = [tr[i - 1][0] + (tr[i][0] - tr[i - 1][0]) * k, tr[i - 1][1] + (tr[i][1] - tr[i - 1][1]) * k], ahead = bearing(tr[i - 1], tr[i]);
      for (const [side, b] of [['left', ahead - 90], ['right', ahead + 90]]) pts.push({ id: `${id}-${(next / 1000).toFixed(1)}km-${side}`, title: `${c.name ?? id}, km ${(next / 1000).toFixed(1)}, looking out to the ${side}`, area: c.name ?? id, at, bearing: (b + 360) % 360 });
      next += EVERY;
    }
    km += seg;
  }
  return pts;
}

const rows = [];
for (const p of lineIds.flatMap(linePoints)) {
  const src = inGeograph(p.at) ? 'Geograph' : 'Panoramax', words = wordsOf(p);
  let cands = src === 'Geograph' ? await geograph(p.at, words) : await panoramax(p.at);
  let photos = rank(cands, p.at, p.bearing, words).slice(0, MAX);
  if (src === 'Panoramax' && photos.length < USABLE) { cands = [...cands, ...await panoramax(p.at, 1500)]; photos = rank(cands, p.at, p.bearing, words).filter((x, i, a) => a.findIndex(q => q.id === x.id) === i).slice(0, MAX); }
  rows.push({ id: p.id, title: p.title, area: p.area, at: p.at, look: Math.round(p.bearing), source: src, words, asked: cands.length, photos });
  console.log(`${p.id}: ${photos.length} of ${cands.length} from ${src}`);
}
for (const v of lineIds.length && !only.length ? [] : views) {
  const place = placeOf(v.id), render = renderOf(v.id), words = wordsOf(v);
  if (!place) { rows.push({ id: v.id, title: v.title, area: v.area, note: 'no place on the map yet: run tools/golden.mjs on this build', photos: [] }); continue; }
  const look = compass(place.look[0]), src = inGeograph(place.at) ? 'Geograph' : 'Panoramax';
  let cands = src === 'Geograph' ? await geograph(place.at, words) : await panoramax(place.at);
  let photos = rank(cands, place.at, look, words).slice(0, MAX);
  // street level is thin away from roads: look wider (up to 800 m off, facing our way) before giving up
  if (src === 'Panoramax' && photos.length < USABLE) { cands = [...cands, ...await panoramax(place.at, 1500)]; photos = rank(cands, place.at, look, words).filter((p, i, a) => a.findIndex(q => q.id === p.id) === i).slice(0, MAX); }
  rows.push({ id: v.id, title: v.title, area: v.area, at: place.at, look: Math.round(look), source: src, words, render: render?.[1], renderKind: render?.[0], asked: cands.length, photos });
  console.log(`${v.id}: ${photos.length} of ${cands.length} from ${src}${photos.length < USABLE ? ' (thin)' : ''}`);
}

// ---- the report ----
const rel = f => f ? f.replace(root + '/', '../../') : '';
const ok = rows.filter(r => r.photos.length >= USABLE).length;
const bySource = s => { const rs = rows.filter(r => r.source === s); return { views: rs.length, withThree: rs.filter(r => r.photos.length >= USABLE).length }; };
const summary = { made: new Date().toISOString(), views: rows.length, withThree: ok, geograph: bySource('Geograph'), panoramax: bySource('Panoramax'), noPlace: rows.filter(r => !r.at).length };
writeFileSync(join(out, 'report.json'), JSON.stringify({ ...summary, rows }, null, 1));
const fig = p => `<figure><a href="${esc(p.page)}"><img src="${esc(p.img)}" loading="lazy" referrerpolicy="no-referrer" alt="${esc(p.title)}"></a><figcaption>${esc(p.title)}<br>${p.d} m away${p.off === null ? '' : `, ${p.off}° off the look`}${p.taken ? `, ${esc(p.taken)}` : ''}${p.pano ? ', a 360° panorama' : ''}<br>© ${esc(p.by)}, ${esc(p.id)}, ${p.licenceUrl ? `<a href="${esc(p.licenceUrl)}">${esc(p.licence)}</a>` : esc(p.licence)}</figcaption></figure>`;
const card = r => `<article id="${r.id}" class="${r.photos.length >= USABLE ? 'ok' : 'thin'}"><header><h3>${esc(r.title)}</h3><code>${r.id}</code><span>${esc(r.area)}</span>
${r.at ? `<span>${r.at.map(n => n.toFixed(5)).join(', ')} facing ${r.look}° · ${r.source}: ${r.photos.length} of ${r.asked} near${r.words.length ? ` · about ${esc(r.words.join(', '))}` : ''}</span>` : `<span class="flag">${esc(r.note)}</span>`}</header>
<div class="imgs">${r.render ? `<figure class="ours"><a href="${rel(r.render)}"><img src="${rel(r.render)}" loading="lazy" alt="our view"></a><figcaption>Ours (the ${r.renderKind}) · <a href="../golden/index.html#${r.id}">golden report</a></figcaption></figure>` : ''}${r.photos.map(fig).join('')}</div></article>`;
const html = `<!doctype html><html lang="en-GB"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Photo check</title>
<style>${pageTokens()}
body{margin:0;padding:var(--s-4);background:var(--bg);color:var(--ink);font:var(--text)/1.45 var(--display)} a{color:var(--accent)}
h1{font-size:var(--text-xl);margin:0 0 var(--s-2)} .meta,code,header span{color:var(--soft);font-size:var(--text-sm)} code{font-family:var(--mono)}
article{background:var(--surface);border-radius:var(--r);padding:var(--s-3);margin:0 0 var(--s-3);border-left:4px solid var(--line)} article.thin{opacity:.85}
article header{display:flex;flex-wrap:wrap;align-items:baseline;gap:var(--s-1) var(--s-3)} article h3{font-size:var(--text);margin:0} .flag{color:var(--accent)}
.imgs{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:var(--s-2);margin-top:var(--s-2)}
figure{margin:0} figure img{width:100%;aspect-ratio:4/3;object-fit:cover;display:block;border-radius:var(--r-sm);background:var(--surface-2)} figure.ours img{outline:2px solid var(--accent)}
figcaption{font-size:var(--text-xs);color:var(--soft)}
</style>
<h1>Photo check</h1>
<p class="meta">${summary.made.slice(0, 16).replace('T', ' ')} UTC · ${summary.views} views, ${ok} with at least ${USABLE} usable photographs (Geograph ${summary.geograph.withThree} of ${summary.geograph.views}, Panoramax ${summary.panoramax.withThree} of ${summary.panoramax.views}).
A photograph is usable when it was taken within ${RADIUS} m (Geograph, where the point is the subject, which must lie within ${CONE}° of our look) or within 250 m (800 m where nothing is nearer) facing within ${CONE}° of it (Panoramax, where the point is the photographer). For judging only: each photograph stays with its photographer and licence, linked, never copied into the game.</p>
${rows.map(card).join('\n')}
</html>`;
writeFileSync(join(out, 'index.html'), html);
console.log(`${summary.views} views, ${ok} with at least ${USABLE} usable photographs (Geograph ${summary.geograph.withThree}/${summary.geograph.views}, Panoramax ${summary.panoramax.withThree}/${summary.panoramax.views}${summary.noPlace ? `, ${summary.noPlace} without a place yet` : ''}); ${join(out, 'index.html')}`);
