// node tools/photocheck.mjs [--view <id>[,<id>]] [--lines <corridor>[,<corridor>] [--every 2000]] [--golden <dir>] [--max 6] [--radius 1500] [--rephoto] [--colour] [--aerial] [--offline]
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
import { spawnSync } from 'node:child_process';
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

async function getText(url) {
  const file = join(cacheDir, createHash('sha1').update(url).digest('hex').slice(0, 16) + '.txt');
  if (existsSync(file)) return readFileSync(file, 'utf8');
  if (has('offline')) return null;
  const wait = last + 1000 - Date.now(); if (wait > 0) await sleep(wait);
  last = Date.now();
  try {
    const res = await fetch(url, { headers: { 'user-agent': 'photo-check/1.0 (a railway scenery review tool)' }, signal: AbortSignal.timeout(30000) });
    if (res.status === 429) { await sleep((+(res.headers.get('retry-after') ?? 0) || 10) * 1000); return null; }
    if (!res.ok) return null;
    const text = await res.text(); writeFileSync(file, text); return text;
  } catch { return null; }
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
const goldenMode = !has('fixed') && !has('seed') && !has('add');
for (const p of goldenMode ? lineIds.flatMap(linePoints) : []) {
  const src = inGeograph(p.at) ? 'Geograph' : 'Panoramax', words = wordsOf(p);
  let cands = src === 'Geograph' ? await geograph(p.at, words) : await panoramax(p.at);
  let photos = rank(cands, p.at, p.bearing, words).slice(0, MAX);
  if (src === 'Panoramax' && photos.length < USABLE) { cands = [...cands, ...await panoramax(p.at, 1500)]; photos = rank(cands, p.at, p.bearing, words).filter((x, i, a) => a.findIndex(q => q.id === x.id) === i).slice(0, MAX); }
  rows.push({ id: p.id, title: p.title, area: p.area, at: p.at, look: Math.round(p.bearing), source: src, words, asked: cands.length, photos });
  console.log(`${p.id}: ${photos.length} of ${cands.length} from ${src}`);
}
for (const v of !goldenMode || (lineIds.length && !only.length) ? [] : views) {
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

// ---- rephotography (--rephoto): our world from where each photographer stood ----
// A Geograph page gives the subject's place (WGS84, and as an OS grid reference), the camera's grid reference and the
// view's direction: the camera is the subject moved by the two references' difference in metres (grid north is within
// a few degrees of true north here, which is nothing over a few hundred metres). A Panoramax photograph is its point
// and its azimuth, where it gives one (not a 360° panorama).
const gridEN = ref => {
  const m = String(ref).replace(/\s+/g, '').toUpperCase().match(/^([A-HJ-Z])([A-HJ-Z])(\d+)$/);
  if (!m || m[3].length % 2) return null;
  let l1 = m[1].charCodeAt(0) - 65, l2 = m[2].charCodeAt(0) - 65; if (l1 > 7) l1--; if (l2 > 7) l2--;
  const e100 = ((l1 - 2) % 5) * 5 + (l2 % 5), n100 = (19 - Math.floor(l1 / 5) * 5) - Math.floor(l2 / 5), k = m[3].length / 2, unit = 10 ** (5 - k);
  return { e: e100 * 1e5 + +m[3].slice(0, k) * unit, n: n100 * 1e5 + +m[3].slice(k) * unit, precision: unit };
};
async function geographCamera(guid) {
  const html = await getText(`https://www.geograph.org.uk/photo/${guid}`);
  if (!html) return null;
  const text = html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
  const subj = text.match(/Subject Location OSGB36: ([A-Z]{2} [\d ]+?) Copy/), cam = text.match(/Camera Location OSGB36: ([A-Z]{2} [\d ]+?) Copy/);
  const dir = text.match(/View Direction [A-Za-z-]+ \(about (\d+) degrees\)/), icbm = html.match(/ICBM" content="([-\d.]+), ([-\d.]+)"/);
  if (!subj || !cam || !dir || !icbm) return null;
  const s = gridEN(subj[1]), c = gridEN(cam[1]);
  if (!s || !c || c.precision > 100) return null;
  const lat = +icbm[1], lon = +icbm[2];
  return { at: [lat + (c.n - s.n) / 111320, lon + (c.e - s.e) / (111320 * Math.cos(rad(lat)))], bearing: +dir[1], precision: c.precision };
}
async function rephotograph(rows) {
  const vs = [], pairs = [];
  for (const r of rows) {
    const v = G.views.find(x => x.id === r.id);
    if (!v || !r.photos.length) continue;
    let n = 0;
    for (const p of r.photos) {
      if (n >= 2) break;
      const cam = p.source === 'Geograph' ? await geographCamera(p.id.split(' ')[1]) : p.azimuth !== null && !p.pano ? { at: p.at, bearing: p.azimuth, precision: 5 } : null;
      if (!cam || distance(cam.at, r.at) > 2500) continue;
      const { id, title, at, camera, quick, ...journey } = v, rid = `${r.id}~${p.id.replace(/[^a-z0-9]+/gi, '-')}`;
      vs.push({ ...journey, id: rid, area: v.area, title: `${title}: from where ${p.id} was taken`, at: { near: cam.at, dt: 0 }, camera: { from: cam.at, up: 1.6, bearing: cam.bearing } });
      pairs.push({ view: r.id, id: rid, photo: p, camera: cam }); n++;
    }
  }
  if (!vs.length) return [];
  const dir = join(out, 'rephoto'), list = join(out, 'rephoto-views.json');
  writeFileSync(list, JSON.stringify({ views: vs }, null, 1));
  console.log(`rephotography: ${vs.length} spots, rendering through tools/golden.mjs`);
  spawnSync(process.execPath, [join(root, 'tools/golden.mjs')], { cwd: root, stdio: 'inherit', env: { ...process.env, GOLDEN_VIEWS: list, GOLDEN_OUT: dir } });
  return pairs.map(q => ({ ...q, render: join(dir, 'current', `${q.id}.jpg`) })).filter(q => existsSync(q.render));
}
// ---- the fixed views (--seed, --fixed): the core of the photo check ----
// tools/photocheck.json holds, for each showcase journey and each control (a line that isn't a showcase, with the same
// kind of place), about 8 views fixed on real photographs: our world rendered from where each photographer stood (a
// Geograph page's camera and view direction; a Panoramax picture's point and azimuth), 1.6 m over the ground, facing the
// same way, beside the photograph. Each is judged by eye and the judgement kept with it: recognisable, partly or not,
// with a note. A journey passes when every one of its views is recognisable.
//   --seed <id> --from <station> --to <station> (--corridor <id> | --around "lat,lon;lat,lon") [--n 8] [--name "..."]
//          [--control-of <id> --kind "..."]: choose the photographs along the line, spread by chainage, and write them
//   --fixed [--journey <id>[,<id>]]: render the fixed views (through tools/golden.mjs) and write the report
const FIXED = join(root, 'tools/photocheck.json');
const fixedData = () => existsSync(FIXED) ? JSON.parse(readFileSync(FIXED, 'utf8')) : { journeys: [] };
const RAIL = /\b(railway|train|viaduct|line|station|track|locomotive|unit|class \d+|sleeper|platform|tunnel|bridge|rail)\b/g;
const nearestOn = (pts, p) => pts.reduce((m, q) => Math.min(m, distance(p, q)), Infinity);
async function seed() {
  const id = opt('seed'), n = +opt('n', 8), from = opt('from'), to = opt('to');
  let pts;
  if (opt('corridor')) { const c = JSON.parse(readFileSync(join(root, 'src/data/network/corridors', `${opt('corridor')}.json`), 'utf8')); pts = (c.paths.main ?? Object.values(c.paths)[0]).track; }
  else pts = opt('around', '').split(';').filter(Boolean).map(s => s.split(',').map(Number));
  if (!id || !from || !to || !pts?.length) { console.log('node tools/photocheck.mjs --seed <id> --from <station> --to <station> (--corridor <id> | --around "lat,lon;...") [--n 8]'); process.exit(1); }
  // chainage along the points, cut into n stretches; a few samples in each
  const ch = [0]; for (let i = 1; i < pts.length; i++) ch.push(ch[i - 1] + distance(pts[i - 1], pts[i]));
  const len = ch.at(-1), at = s => { const i = Math.max(1, ch.findIndex(c => c >= s)); const k = (s - ch[i - 1]) / ((ch[i] - ch[i - 1]) || 1); return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k]; };
  const views = [], used = new Set();
  for (let k = 0; k < n; k++) {
    const samples = pts.length === 1 ? [pts[0]] : [0.25, 0.5, 0.75].map(f => at(len * (k + f) / n));
    let cands = [];
    for (const s of samples) {
      if (inGeograph(s)) cands.push(...await geograph(s, ['railway']));
      else cands.push(...(await panoramax(s, 800)).filter(c => c.azimuth !== null || c.pano));
    }
    cands = cands.filter(c => !used.has(c.id) && nearestOn(pts, c.at) < 250)
      .map(c => ({ ...c, rail: (c.text.match(RAIL) ?? []).length }))
      .sort((a, b) => b.rail - a.rail || String(b.taken).localeCompare(String(a.taken)));
    let chosen = null;
    for (const c of cands.slice(0, 6)) {
      // (a 360° panorama faces wherever we like: towards the line; its picture is cut to that heading in the report)
      const toLine = () => { const q = pts.reduce((m, p) => distance(c.at, p) < distance(c.at, m) ? p : m, pts[0]); return Math.round(bearing(c.at, q)); };
      const cam = c.source === 'Geograph' ? await geographCamera(c.id.split(' ')[1]) : c.pano ? { at: c.at, bearing: toLine(), precision: 5, pano: c.azimuth ?? 0 } : { at: c.at, bearing: Math.round(c.azimuth), precision: 5 };
      if (cam && nearestOn(pts, cam.at) < 300) { chosen = { c, cam }; break; }
    }
    if (!chosen) { console.log(`  stretch ${k + 1} of ${n}: no photograph with a known camera near the line`); continue; }
    used.add(chosen.c.id);
    const { c, cam } = chosen, { d, off, hits, usable, score, text, kind, rail, ...photo } = c;
    views.push({ id: `${id}-${k + 1}`, photo, camera: { from: cam.at.map(v => Math.round(v * 1e6) / 1e6), bearing: cam.bearing, precision: cam.precision, ...(cam.pano !== undefined ? { pano: cam.pano } : {}) }, judged: null });
    console.log(`  stretch ${k + 1}: ${c.id} (${c.title.slice(0, 60)}), facing ${cam.bearing}°`);
  }
  const data = fixedData(), old = data.journeys.find(j => j.id === id);
  // a judgement stays with its photograph
  for (const v of views) { const was = old?.views.find(w => w.photo.id === v.photo.id); if (was?.judged) v.judged = was.judged; }
  const j = { id, name: opt('name', old?.name ?? id), from, to, ...(opt('control-of') ? { controlOf: opt('control-of'), kind: opt('kind', '') } : { showcase: true, kind: opt('kind', old?.kind ?? '') }), views };
  data.journeys = [...data.journeys.filter(x => x.id !== id), j];
  writeFileSync(FIXED, JSON.stringify(data, null, 2) + '\n');
  console.log(`${id}: ${views.length} views written to tools/photocheck.json`);
}
const VERDICT = { recognisable: 'Recognisable', partly: 'Partly', not: 'Not recognisable' };
const passes = j => j.views.length > 0 && j.views.every(v => v.judged?.verdict === 'recognisable');
async function fixed() {
  const data = fixedData(), pick = (opt('journey', '') || '').split(',').filter(Boolean), js = data.journeys.filter(j => !pick.length || pick.includes(j.id));
  const vs = js.flatMap(j => j.views.map(v => ({ id: v.id, area: j.name, title: `${j.name}: ${v.photo.title}`, from: j.from, to: j.to, when: 'midday', at: { near: v.camera.from, dt: -120 }, camera: { from: v.camera.from, up: 1.6, bearing: v.camera.bearing } })));
  const dir = join(out, 'fixed'), list = join(out, 'fixed-views.json');
  if (!has('no-render')) { writeFileSync(list, JSON.stringify({ views: vs }, null, 1)); spawnSync(process.execPath, [join(root, 'tools/golden.mjs')], { cwd: root, stdio: 'inherit', env: { ...process.env, GOLDEN_VIEWS: list, GOLDEN_OUT: dir } }); }
  const rel2 = f => f.replace(out + '/', '');
  // a 360° panorama (equirectangular, its middle facing `pano`): the 90° of it about our heading, as a background cut
  const shot = (v, cls) => { const p = v.photo; if (v.camera.pano === undefined) return `<img${cls ? ` class="${cls}"` : ''} src="${esc(p.img)}" referrerpolicy="no-referrer" loading="lazy" alt="${esc(p.title)}">`;
    const x = (((v.camera.bearing - v.camera.pano + 180) % 360 + 360) % 360) / 360; return `<div${cls ? ` class="${cls} cut"` : ' class="cut"'} role="img" aria-label="${esc(p.title)}" style="background-image:url('${esc(p.img)}');background-size:400% auto;background-position:${(x * 400 - 50) / 3}% 50%"></div>`; };
  const pair = (j, v) => { const r = join(dir, 'current', `${v.id}.jpg`), p = v.photo; return `<div class="pair" id="${v.id}"><figure class="blink">${existsSync(r) ? `<img src="${rel2(r)}" alt="ours">` : '<div class="none">not rendered</div>'}${shot(v, 'photo')}</figure>
<figure><a href="${esc(p.page)}">${shot(v, '')}</a></figure>
<figcaption><b class="v ${v.judged?.verdict ?? 'none'}">${v.judged ? VERDICT[v.judged.verdict] : 'Not judged'}</b> <code>${v.id}</code> ${esc(p.title)}${v.judged?.note ? ` · ${esc(v.judged.note)}` : ''}<br><button type="button">Blink</button> Ours from the photographer's spot two minutes before the train passes (${v.camera.from.map(n => n.toFixed(5)).join(', ')}, to ${v.camera.precision} m), facing ${v.camera.bearing}°, 1.6 m up; the photograph ${p.taken ? `taken ${esc(p.taken)}` : ''}: © ${esc(p.by)}, ${esc(p.id)}, ${p.licenceUrl ? `<a href="${esc(p.licenceUrl)}">${esc(p.licence)}</a>` : esc(p.licence)}</figcaption></div>`; };
  const sec = j => { const c = k => j.views.filter(v => v.judged?.verdict === k).length; return `<section id="${j.id}"><h2>${esc(j.name)} ${j.controlOf ? `<span class="meta">(control for ${esc(j.controlOf)}: ${esc(j.kind)})</span>` : `<span class="meta">(showcase${j.kind ? `: ${esc(j.kind)}` : ''})</span>`}</h2>
<p class="${passes(j) ? 'pass' : 'fail'}">${passes(j) ? 'Passes: every view recognisable' : 'Not yet'} · ${c('recognisable')} recognisable, ${c('partly')} partly, ${c('not')} not, ${j.views.length - c('recognisable') - c('partly') - c('not')} not judged, of ${j.views.length}</p>${j.views.map(v => pair(j, v)).join('\n')}</section>`; };
  const html = `<!doctype html><html lang="en-GB"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Photo check</title>
<style>${pageTokens()}
body{margin:0;padding:var(--s-4);background:var(--bg);color:var(--ink);font:var(--text)/1.45 var(--display)} a{color:var(--accent)} h1{font-size:var(--text-xl);margin:0} h2{font-size:var(--text-lg);margin:var(--s-5) 0 var(--s-1)}
.meta,code{color:var(--soft);font-size:var(--text-sm)} .pass{color:var(--accent)} .fail{color:var(--soft)}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:var(--s-2);background:var(--surface);border-radius:var(--r);padding:var(--s-2);margin:0 0 var(--s-3)} .pair figcaption{grid-column:1/-1;font-size:var(--text-xs);color:var(--soft)}
figure{margin:0;position:relative} figure img,.none,.cut{width:100%;aspect-ratio:16/9;background-repeat:repeat-x;object-fit:cover;display:block;border-radius:var(--r-sm);background:var(--surface-2)} .blink{cursor:pointer} .blink .photo{position:absolute;inset:0;opacity:0} .blink.on .photo{opacity:1}
.v{border-radius:var(--r-sm);padding:0 var(--s-2);background:var(--surface-2)} .v.recognisable{background:var(--accent);color:var(--accent-ink)} button{font:inherit;font-size:var(--text-xs)}
@media (max-width:600px){.pair{grid-template-columns:1fr}}
</style>
<script>addEventListener('click', e => { const p = e.target.closest('.pair'); if (!p) return; const b = p.querySelector('.blink'); if (e.target.matches('button')) { clearInterval(b._t); b._t = b._t ? 0 : setInterval(() => b.classList.toggle('on'), 700); } else if (e.target.closest('.blink')) b.classList.toggle('on'); });</script>
<h1>Photo check</h1><p class="meta">${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC · ${js.length} journeys, ${js.filter(passes).length} passing · each view is our world from where the photographer stood, beside the photograph; click ours or Blink to swap. Judgements live in tools/photocheck.json. The photographs stay with their photographers, linked, never copied into the game.</p>
${js.map(sec).join('\n')}</html>`;
  writeFileSync(join(out, 'index.html'), html);
  writeFileSync(join(out, 'report.json'), JSON.stringify({ made: new Date().toISOString(), journeys: js.map(j => ({ id: j.id, name: j.name, showcase: !!j.showcase, controlOf: j.controlOf ?? null, passes: passes(j), views: j.views.map(v => ({ id: v.id, photo: v.photo.id, verdict: v.judged?.verdict ?? null })) })) }, null, 1));
  console.log(`${js.length} journeys, ${js.filter(passes).length} passing; ${join(out, 'index.html')}`);
}
//   --add <journey> --photo "geograph <n>" [--replace <view id>]: fix a view on a photograph chosen by hand (the hero
//          sight the spread missed), in place of one view or as one more
async function add() {
  const id = opt('add'), pid = opt('photo', ''), data = fixedData(), j = data.journeys.find(x => x.id === id);
  if (!j || !/^geograph \d+$/.test(pid)) { console.log('node tools/photocheck.mjs --add <journey> --photo "geograph <n>" [--replace <view id>]'); process.exit(1); }
  const cam = await geographCamera(pid.split(' ')[1]);
  if (!cam) { console.log(`  ${pid}: its page gives no camera place or direction`); process.exit(1); }
  const item = (await geograph(cam.at, [])).find(c => c.id === pid);
  if (!item) { console.log(`  ${pid}: not among the photographs near its camera`); process.exit(1); }
  const { text, kind, ...photo } = item, rep = opt('replace');
  const v = { id: rep ?? `${id}-${j.views.length + 1}`, photo, camera: { from: cam.at.map(n => Math.round(n * 1e6) / 1e6), bearing: cam.bearing, precision: cam.precision }, judged: null };
  j.views = rep ? j.views.map(w => w.id === rep ? v : w) : [...j.views, v];
  writeFileSync(FIXED, JSON.stringify(data, null, 2) + '\n');
  console.log(`${v.id}: ${pid} (${photo.title}), facing ${cam.bearing}°`);
}
if (has('add')) { await add(); process.exit(0); }
if (has('seed')) { await seed(); process.exit(0); }
if (has('fixed')) { await fixed(); process.exit(0); }

const rephotos = has('rephoto') ? await rephotograph(rows) : [];

// ---- the colour check (--colour): ours against the photographs, by area and season ----
// A rough split, the same for every picture: the sky is the top quarter (the bluest, brightest pixels of it), the
// ground the bottom quarter, the masonry the middle half's warm, earthy pixels (brick, stone: hue 0-45°, some colour,
// not too dark or light). Each band's median hue, saturation and value, ours against the median over the photographs
// of the same area and season. A warning, not a failing check, until the spread shows what a fair threshold is.
async function getBytes(url) {
  const file = join(cacheDir, createHash('sha1').update(url).digest('hex').slice(0, 16) + '.img');
  if (existsSync(file)) return readFileSync(file);
  if (has('offline')) return null;
  const wait = last + 1000 - Date.now(); if (wait > 0) await sleep(wait);
  last = Date.now();
  try { const res = await fetch(url, { headers: { 'user-agent': 'photo-check/1.0 (a railway scenery review tool)' }, signal: AbortSignal.timeout(30000) }); if (!res.ok) return null; const b = Buffer.from(await res.arrayBuffer()); writeFileSync(file, b); return b; } catch { return null; }
}
async function bandsOf(pictures) {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}), page = await browser.newPage();
  const outs = [];
  for (const b of pictures) outs.push(b ? await page.evaluate(async src => {
    const img = new Image(); img.src = src; await img.decode();
    const w = 160, h = Math.max(1, Math.round(img.height * w / img.width)), c = new OffscreenCanvas(w, h), g = c.getContext('2d'); g.drawImage(img, 0, 0, w, h);
    const d = g.getImageData(0, 0, w, h).data, bands = { sky: [], ground: [], masonry: [] };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, r = d[i] / 255, gg = d[i + 1] / 255, bb = d[i + 2] / 255, mx = Math.max(r, gg, bb), mn = Math.min(r, gg, bb), v = mx, s = mx ? (mx - mn) / mx : 0;
      let hu = 0; if (mx > mn) hu = mx === r ? ((gg - bb) / (mx - mn)) % 6 : mx === gg ? (bb - r) / (mx - mn) + 2 : (r - gg) / (mx - mn) + 4; hu = (hu * 60 + 360) % 360;
      const px = [hu, s, v];
      if (y < h / 4) { if (bb >= r && v > 0.35) bands.sky.push(px); }
      else if (y >= h * 3 / 4) bands.ground.push(px);
      else if (hu <= 45 && s > 0.2 && s < 0.75 && v > 0.2 && v < 0.85) bands.masonry.push(px);
    }
    const med = a => { const s = [...a].sort((p, q) => p - q); return s.length ? s[s.length >> 1] : null; };
    const hue = a => { let x = 0, y = 0; for (const p of a) { x += Math.cos(p[0] * Math.PI / 180) * p[1]; y += Math.sin(p[0] * Math.PI / 180) * p[1]; } return a.length ? (Math.atan2(y, x) * 180 / Math.PI + 360) % 360 : null; };
    return Object.fromEntries(Object.entries(bands).map(([k, a]) => [k, a.length < w * h / 50 ? null : { h: Math.round(hue(a)), s: +med(a.map(p => p[1])).toFixed(2), v: +med(a.map(p => p[2])).toFixed(2), n: a.length }]));
  }, `data:image/jpeg;base64,${b.toString('base64')}`).catch(() => null) : null);
  await browser.close();
  return outs;
}
async function colourCheck(rows) {
  const groups = new Map();
  for (const r of rows) {
    if (!r.render || r.photos.length < 2) continue;
    const v = G.views.find(x => x.id === r.id), season = v?.date ? ['winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter'][+v.date.slice(5, 7) - 1] : 'the page\'s date';
    if (/night|dusk|dawn|rain|fog|snow|tunnel|shed|concourse|subway/i.test(`${r.id} ${r.title} ${v?.when ?? ''} ${v?.weather ?? ''}`)) continue; // daylight, open air, clear only
    const key = `${r.area} · ${season}`;
    if (!groups.has(key)) groups.set(key, { area: r.area, season, ours: [], theirs: [] });
    groups.get(key).ours.push(readFileSync(r.render));
    for (const p of r.photos) groups.get(key).theirs.push(await getBytes(p.img));
  }
  const res = [];
  for (const [key, g] of groups) {
    const [ours, theirs] = [await bandsOf(g.ours), await bandsOf(g.theirs)];
    const pool = (list, band) => { const a = list.map(x => x?.[band]).filter(Boolean); if (!a.length) return null; const m = k => { const s = a.map(x => x[k]).sort((p, q) => p - q); return s[s.length >> 1]; }; return { h: m('h'), s: m('s'), v: m('v'), of: a.length }; };
    const row = { key, area: g.area, season: g.season, views: g.ours.length, photos: theirs.filter(Boolean).length, bands: {} };
    for (const band of ['sky', 'ground', 'masonry']) {
      const o = pool(ours, band), p = pool(theirs, band);
      row.bands[band] = { ours: o, photos: p, gap: o && p ? { h: Math.round(turn(o.h, p.h)), s: +(o.s - p.s).toFixed(2), v: +(o.v - p.v).toFixed(2) } : null };
    }
    res.push(row);
    console.log(`colour ${key}: ${Object.entries(row.bands).map(([b, x]) => x.gap ? `${b} hue ${x.gap.h}°, sat ${x.gap.s > 0 ? '+' : ''}${x.gap.s}, value ${x.gap.v > 0 ? '+' : ''}${x.gap.v}` : `${b} -`).join('; ')}`);
  }
  return res;
}
const colours = has('colour') ? await colourCheck(rows) : [];
// a band warns past these (to be set from the spread once seen): hue 25°, saturation 0.15, value 0.15
const WARN = { h: 25, s: 0.15, v: 0.15 }, warns = g => g && (g.h > WARN.h || Math.abs(g.s) > WARN.s || Math.abs(g.v) > WARN.v);

// ---- the aerial check (--aerial): our world square from above beside an open orthophoto ----
// Where an open aerial photograph covers the view (docs/DATA.md: IGN's BD ORTHO, swisstopo's SWISSIMAGE, PDOK's
// Luchtfoto, basemap.at's orthophoto, NRW's DOP; none in Great Britain), our world straight down from 400 m over the
// golden view's camera, north up, beside the photograph of the same ground (the footprint the page reports). It shows
// water past a coastline, buildings off their place and the wrong ground cover. Sources are tried in turn where their
// box holds the point; one that sends back a blank picture (outside its coverage) gives way to the next.
const merc = (lat, lon) => [lon * 20037508.34 / 180, Math.log(Math.tan((90 + lat) * Math.PI / 360)) * 6378137];
const wms = (base, layer, credit, licence) => ({ credit, licence, url: (bb, w, h) => `${base}SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=${layer}&STYLES=&CRS=EPSG:3857&BBOX=${bb.join(',')}&WIDTH=${w}&HEIGHT=${h}&FORMAT=image/jpeg` });
const AERIAL = [
  { box: [45.8, 5.9, 47.85, 10.5], ...wms('https://wms.geo.admin.ch/?', 'ch.swisstopo.swissimage', '© swisstopo (SWISSIMAGE)', 'free use, swisstopo OGD') },
  { box: [50.75, 3.3, 53.6, 7.25], ...wms('https://service.pdok.nl/hwh/luchtfotorgb/wms/v1_0?', 'Actueel_orthoHR', 'Beeldmateriaal.nl, PDOK Luchtfoto', 'CC BY 4.0') },
  { box: [50.3, 5.85, 52.55, 9.5], ...wms('https://www.wms.nrw.de/geobasis/wms_nw_dop?', 'nw_dop_rgb', 'Geobasis NRW (DOP)', 'dl-de/zero-2-0') },
  { box: [46.35, 9.5, 49.05, 17.2], credit: 'basemap.at (orthofoto)', licence: 'CC BY 4.0', tiles: (z, x, y) => `https://mapsneu.wien.gv.at/basemap/bmaporthofoto30cm/normal/google3857/${z}/${y}/${x}.jpeg` },
  { box: [41.3, -5.2, 51.1, 9.6], ...wms('https://data.geopf.fr/wms-r?', 'ORTHOIMAGERY.ORTHOPHOTOS', 'IGN, BD ORTHO', 'Licence Ouverte 2.0') },
];
async function compose(src, bb, w, h) {
  // a tiled source: the 256 px web-mercator tiles under the box at about the picture's scale, drawn and cut in a browser
  const span = bb[2] - bb[0], z = Math.min(19, Math.max(10, Math.round(Math.log2(40075016.68 * w / (256 * span))))), n = 2 ** z, ts = 40075016.68 / n;
  const tx = v => Math.floor((v + 20037508.34) / ts), ty = v => Math.floor((20037508.34 - v) / ts), tiles = [];
  for (let x = tx(bb[0]); x <= tx(bb[2]); x++) for (let y = ty(bb[3]); y <= ty(bb[1]); y++) { const b = await getBytes(src.tiles(z, x, y)); if (b) tiles.push({ x, y, src: `data:image/jpeg;base64,${b.toString('base64')}` }); }
  if (!tiles.length) return null;
  const { chromium } = await import('playwright');
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}), page = await browser.newPage();
  const data = await page.evaluate(async ({ tiles, bb, w, h, ts }) => {
    const c = new OffscreenCanvas(w, h), g = c.getContext('2d'), sx = w / (bb[2] - bb[0]), sy = h / (bb[3] - bb[1]);
    for (const t of tiles) { const img = new Image(); img.src = t.src; await img.decode(); const x0 = t.x * ts - 20037508.34, y0 = 20037508.34 - t.y * ts; g.drawImage(img, (x0 - bb[0]) * sx, (bb[3] - y0) * sy, ts * sx, ts * sy); }
    const blob = await c.convertToBlob({ type: 'image/jpeg', quality: 0.85 }); return [...new Uint8Array(await blob.arrayBuffer())];
  }, { tiles, bb, w, h, ts });
  await browser.close();
  return Buffer.from(data);
}
async function aerial(rows) {
  const vs = [];
  for (const r of rows) {
    const v = G.views.find(x => x.id === r.id);
    if (!v || !r.at || !AERIAL.some(s => r.at[0] > s.box[0] && r.at[0] < s.box[2] && r.at[1] > s.box[1] && r.at[1] < s.box[3])) continue;
    const { id, title, camera, quick, ...journey } = v;
    vs.push({ ...journey, id: `${r.id}~aerial`, title: `${title}: from above`, camera: { down: r.at, height: 400 } });
  }
  if (!vs.length) return [];
  const dir = join(out, 'aerial'), list = join(out, 'aerial-views.json');
  writeFileSync(list, JSON.stringify({ views: vs }, null, 1));
  console.log(`aerial check: ${vs.length} views under an open orthophoto, rendering through tools/golden.mjs`);
  spawnSync(process.execPath, [join(root, 'tools/golden.mjs')], { cwd: root, stdio: 'inherit', env: { ...process.env, GOLDEN_VIEWS: list, GOLDEN_OUT: dir } });
  const res = [];
  for (const v of vs) {
    const placeFile = join(dir, 'current', `${v.id}.json`), render = join(dir, 'current', `${v.id}.jpg`);
    if (!existsSync(placeFile) || !existsSync(render)) continue;
    const place = JSON.parse(readFileSync(placeFile, 'utf8'));
    if (!place.foot) continue;
    const at = v.camera.down, k = 1 / Math.cos(rad(at[0])), [cx, cy] = merc(at[0], at[1]), [hw, hh] = place.foot.map(m => m * k);
    const bb = [cx - hw, cy - hh, cx + hw, cy + hh].map(n => Math.round(n * 10) / 10), w = 800, h = Math.round(800 * hh / hw);
    for (const s of AERIAL.filter(s => at[0] > s.box[0] && at[0] < s.box[2] && at[1] > s.box[1] && at[1] < s.box[3])) {
      const img = s.tiles ? await compose(s, bb, w, h) : await getBytes(s.url(bb, w, h));
      if (!img || img.length < 8000) continue; // blank: outside this source's coverage
      const file = join(out, 'aerial', `${v.id}.photo.jpg`); writeFileSync(file, img);
      res.push({ view: v.id.split('~')[0], render, photo: file, credit: s.credit, licence: s.licence, size: [Math.round(place.foot[0] * 2), Math.round(place.foot[1] * 2)] });
      break;
    }
  }
  return res;
}
const aerials = has('aerial') ? await aerial(rows) : [];

// ---- the report ----
const rel = f => f ? f.replace(root + '/', '../../') : '';
const ok = rows.filter(r => r.photos.length >= USABLE).length;
const bySource = s => { const rs = rows.filter(r => r.source === s); return { views: rs.length, withThree: rs.filter(r => r.photos.length >= USABLE).length }; };
const summary = { made: new Date().toISOString(), views: rows.length, withThree: ok, geograph: bySource('Geograph'), panoramax: bySource('Panoramax'), noPlace: rows.filter(r => !r.at).length };
writeFileSync(join(out, 'report.json'), JSON.stringify({ ...summary, rows, rephotos: rephotos.map(({ render, ...q }) => q), colours, aerials: aerials.map(({ render, photo, ...q }) => q) }, null, 1));
const fig = p => `<figure><a href="${esc(p.page)}"><img src="${esc(p.img)}" loading="lazy" referrerpolicy="no-referrer" alt="${esc(p.title)}"></a><figcaption>${esc(p.title)}<br>${p.d} m away${p.off === null ? '' : `, ${p.off}° off the look`}${p.taken ? `, ${esc(p.taken)}` : ''}${p.pano ? ', a 360° panorama' : ''}<br>© ${esc(p.by)}, ${esc(p.id)}, ${p.licenceUrl ? `<a href="${esc(p.licenceUrl)}">${esc(p.licence)}</a>` : esc(p.licence)}</figcaption></figure>`;
const card = r => `<article id="${r.id}" class="${r.photos.length >= USABLE ? 'ok' : 'thin'}"><header><h3>${esc(r.title)}</h3><code>${r.id}</code><span>${esc(r.area)}</span>
${r.at ? `<span>${r.at.map(n => n.toFixed(5)).join(', ')} facing ${r.look}° · ${r.source}: ${r.photos.length} of ${r.asked} near${r.words.length ? ` · about ${esc(r.words.join(', '))}` : ''}</span>` : `<span class="flag">${esc(r.note)}</span>`}</header>
<div class="imgs">${r.render ? `<figure class="ours"><a href="${rel(r.render)}"><img src="${rel(r.render)}" loading="lazy" alt="our view"></a><figcaption>Ours (the ${r.renderKind}) · <a href="../golden/index.html#${r.id}">golden report</a></figcaption></figure>` : ''}${r.photos.map(fig).join('')}</div>${aerials.filter(q => q.view === r.id).map(q => `<div class="pair"><figure class="blink"><img src="${rel(q.render)}" alt="ours from above"><img class="photo" src="${rel(q.photo)}" alt="the orthophoto"></figure><figcaption><button type="button">Blink</button> Ours from 400 m straight down, north up, ${q.size[0]} × ${q.size[1]} m; click or Blink to swap with the aerial photograph: ${esc(q.credit)}, ${esc(q.licence)}</figcaption></div>`).join('')}${rephotos.filter(q => q.view === r.id).map(q => `<div class="pair"><figure class="blink"><img src="${rel(q.render)}" alt="ours from the photographer's spot"><img class="photo" src="${esc(q.photo.img)}" referrerpolicy="no-referrer" alt="${esc(q.photo.title)}"></figure><figcaption><button type="button">Blink</button> Ours from where ${esc(q.photo.id)} was taken (${q.camera.at.map(n => n.toFixed(5)).join(', ')}, facing ${q.camera.bearing}°, to ${q.camera.precision} m), 1.6 m up; click or Blink to swap with the photograph. © ${esc(q.photo.by)}, ${esc(q.photo.licence)}</figcaption></div>`).join('')}</article>`;
const html = `<!doctype html><html lang="en-GB"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Photo check</title>
<style>${pageTokens()}
body{margin:0;padding:var(--s-4);background:var(--bg);color:var(--ink);font:var(--text)/1.45 var(--display)} a{color:var(--accent)}
h1{font-size:var(--text-xl);margin:0 0 var(--s-2)} .meta,code,header span{color:var(--soft);font-size:var(--text-sm)} code{font-family:var(--mono)}
article{background:var(--surface);border-radius:var(--r);padding:var(--s-3);margin:0 0 var(--s-3);border-left:4px solid var(--line)} article.thin{opacity:.85}
article header{display:flex;flex-wrap:wrap;align-items:baseline;gap:var(--s-1) var(--s-3)} article h3{font-size:var(--text);margin:0} .flag{color:var(--accent)}
.imgs{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:var(--s-2);margin-top:var(--s-2)}
figure{margin:0} figure img{width:100%;aspect-ratio:4/3;object-fit:cover;display:block;border-radius:var(--r-sm);background:var(--surface-2)} figure.ours img{outline:2px solid var(--accent)}
figcaption{font-size:var(--text-xs);color:var(--soft)}
table{border-collapse:collapse;font-size:var(--text-sm);margin:var(--s-2) 0 var(--s-4)} td,th{padding:var(--s-1) var(--s-2);border-bottom:1px solid var(--line);text-align:left;vertical-align:top} td.warn{color:var(--accent)}
.pair{margin-top:var(--s-3);max-width:720px} .blink{position:relative;cursor:pointer} .blink img{width:100%;aspect-ratio:16/9;object-fit:cover;display:block;border-radius:var(--r-sm)}
.blink .photo{position:absolute;inset:0;height:100%;opacity:0} .blink.on .photo{opacity:1} button{font:inherit;font-size:var(--text-xs)}
</style>
<script>addEventListener('click', e => { const p = e.target.closest('.pair'); if (!p) return; const b = p.querySelector('.blink'); if (e.target.matches('button')) { clearInterval(b._t); b._t = b._t ? 0 : setInterval(() => b.classList.toggle('on'), 700); } else if (e.target.closest('.blink')) b.classList.toggle('on'); });</script>
<h1>Photo check</h1>
<p class="meta">${summary.made.slice(0, 16).replace('T', ' ')} UTC · ${summary.views} views, ${ok} with at least ${USABLE} usable photographs (Geograph ${summary.geograph.withThree} of ${summary.geograph.views}, Panoramax ${summary.panoramax.withThree} of ${summary.panoramax.views}).
A photograph is usable when it was taken within ${RADIUS} m (Geograph, where the point is the subject, which must lie within ${CONE}° of our look) or within 250 m (800 m where nothing is nearer) facing within ${CONE}° of it (Panoramax, where the point is the photographer). For judging only: each photograph stays with its photographer and licence, linked, never copied into the game.</p>
${colours.length ? `<h2>Colour check</h2><p class="meta">Median hue, saturation and value of the sky (top quarter), ground (bottom quarter) and masonry (the middle's warm, earthy pixels): ours from the daylight views against the photographs near them. Gap is ours less theirs. Marked past hue ${WARN.h}°, saturation or value ${WARN.s}: a warning, not a failure.</p><table><tr><th>Area, season</th><th>Views / photos</th><th>Sky</th><th>Ground</th><th>Masonry</th></tr>${colours.map(c => `<tr><td>${esc(c.key)}</td><td>${c.views} / ${c.photos}</td>${['sky', 'ground', 'masonry'].map(b => { const x = c.bands[b]; return `<td class="${warns(x.gap) ? 'warn' : ''}">${x.gap ? `ours ${x.ours.h}° ${x.ours.s} ${x.ours.v} · real ${x.photos.h}° ${x.photos.s} ${x.photos.v}<br>gap ${x.gap.h}°, ${x.gap.s}, ${x.gap.v}` : '-'}</td>`; }).join('')}</tr>`).join('')}</table>` : ''}
${rows.map(card).join('\n')}
</html>`;
writeFileSync(join(out, 'index.html'), html);
console.log(`${summary.views} views, ${ok} with at least ${USABLE} usable photographs (Geograph ${summary.geograph.withThree}/${summary.geograph.views}, Panoramax ${summary.panoramax.withThree}/${summary.panoramax.views}${summary.noPlace ? `, ${summary.noPlace} without a place yet` : ''}); ${join(out, 'index.html')}`);
