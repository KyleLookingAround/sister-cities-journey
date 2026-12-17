// A picture from the ride for each listed journey page, and its Open Graph preview (docs/DESIGN.md, Journey and
// station pages): the Outside view from above the train as it passes the journey's best sight (the landmark with
// most to say about it, else the longest viaduct, else halfway), rendered by the built game, seed 1, Low quality, no
// HUD. Run after the build (the deploy runs it; pipeline's workflow caches --cache):
//
//    node tools/pages/pictures.mjs [--out dist] [--cache build/pictures] [--only <journey id>] [--max <n>] [--budget 12m] [--shard i/n]
//
// Each picture is kept in the cache under its line's data hash (the corridor's file and this tool's version), so a
// line that hasn't changed isn't rendered again, each written there as it's made. Past --budget it stops rendering (a render's
// time short of it, so it never runs over) and places what's made. A render that fails or takes too long is skipped: the page keeps no
// picture and the run goes on; it never fails, so it never blocks the deploy. 1200 x 630 JPEG, about 60 KB.
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';

// the Outside view alongside the train at 70 m: the train, the land and the sky (from above it was all ground; nearer,
// the lineside trees fill it); PICTURE_PRESET and PICTURE_DIST to try others
const VIEW = { preset: process.env.PICTURE_PRESET ?? 'alongside', dist: +(process.env.PICTURE_DIST ?? 70) };
// (keep `const VERSION = <number>` as it is: the pictures and publish workflows read it for their cache key; raising it
// starts the pictures afresh)
const VERSION = 4, W = 1200, H = 630, TIMEOUT = 100000, GIVE_UP = 3;
const root = join(import.meta.dirname, '../..'), args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const dist = join(root, opt('out', 'dist')), cache = join(root, opt('cache', 'build/pictures')), only = opt('only'), max = +opt('max', 1e9);
// --budget 12m (or 600s): stop rendering in time to place what's made, well before the step's own limit
const budget = (b => (b ? parseFloat(b) * (/m$/.test(b) ? 60000 : 1000) : Infinity))(opt('budget')), began = Date.now();
mkdirSync(cache, { recursive: true });
const site = JSON.parse(readFileSync(join(root, 'src/data/site.json'), 'utf8'));

// the listed journeys and what to look at on each
// the iconic journeys (src/data/iconic.json): each gets its picture even before it's listed, first in the queue, and
// at its `hero` where the entry names one (a structure or landmark on the route, by its name as the map gives it)
const ICONIC = new Map((JSON.parse(readFileSync(join(root, 'src/data/iconic.json'), 'utf8')).journeys ?? []).map(x => [`${x.from}-to-${x.to}`, x]));
const jobs = [];
for (const slug of existsSync(join(dist, 'journeys')) ? readdirSync(join(dist, 'journeys')) : []) {
  const f = join(dist, 'journeys', slug, 'facts.json'); if (!existsSync(f)) continue;
  const j = JSON.parse(readFileSync(f, 'utf8')), icon = ICONIC.get(slug); if ((!j.listed && !icon) || (only && slug !== only)) continue;
  const body = join(root, 'src/data/network/corridors', `${j.line.id}.json`);
  const key = createHash('sha1').update(`${VERSION}:${slug}:${icon?.hero ?? ''}:`).update(existsSync(body) ? readFileSync(body) : '').digest('hex').slice(0, 12);
  jobs.push({ slug, j, key, iconic: !!icon, file: join(cache, `${slug}-${key}.jpg`), target: (icon?.hero && heroTarget(j, icon.hero)) || target(j) });
}
/** An iconic journey's hero as the picture's subject: a viaduct at its middle, a tunnel just before its mouth, a
 *  landmark as it's passed; null where the route has nothing of that name (the rule's choice then). */
function heroTarget(j, hero) {
  const h = hero.toLowerCase(), named = x => x.name.toLowerCase() === h || x.name.toLowerCase().includes(h);
  const st = (j.structures ?? []).find(named);
  if (st) return st.kind === 'tunnel'
    ? { km: Math.max(0.2, st.km - 0.05), side: 'left', sight: st.name, alt: `The train at the mouth of ${st.name}, ${Math.round(st.km)} km from ${j.from.name}` }
    : { km: st.km + st.length / 2000, side: 'left', sight: st.name, alt: `The train crossing ${st.name}, ${Math.round(st.km)} km from ${j.from.name}` };
  const m = (j.sights ?? []).find(x => x.kind === 'landmark' && named(x));
  return m ? { km: m.km, side: m.side ?? 'left', sight: m.name, alt: `The view from the train as it passes ${m.name}, ${m.km} km from ${j.from.name}` } : null;
}
/** What the picture looks at: the landmark with most to say about it, else the longest viaduct, else halfway. */
function target(j) {
  // (a landmark scores by what the map says of it: its height most, then its arches, tower, age, material; not within a
  // km of either end, nor within 400 m of a stop, where the platform's fence would stand in front of it)
  const score = s => { const d = s.detail ?? {}; return (typeof d.height === 'number' ? Math.min(6, d.height / 8) : 0) + (d.arches ? 3 : 0) + (d.tower ? 2 : 0) + (d.skyline ? 2 : 0) + (d.built ? 1 : 0) + (d.material ? 1 : 0); };
  const nearStop = km => j.stops.some(st => st.km !== null && Math.abs(st.km - km) < 0.4);
  // (and further along counts: journeys from one station share its first sights, so each looks at its own part of the line)
  const start = Math.min(3, j.distanceKm * 0.15), along = s => score(s) + 3 * (s.km / j.distanceKm);
  const marks = j.sights.filter(s => s.kind === 'landmark' && s.side && s.km > start && s.km < j.distanceKm - 1 && !nearStop(s.km)).sort((a, b) => along(b) - along(a) || a.km - b.km);
  const best = marks[0];
  if (best) return { km: best.km, side: best.side, sight: best.name, alt: `The view from the train on the ${best.side} as it passes ${best.name}, ${best.km} km from ${j.from.name}` };
  const v = [...(j.structures ?? [])].filter(s => s.kind === 'viaduct').sort((a, b) => b.length - a.length)[0];
  if (v && !nearStop(v.km)) return { km: v.km + v.length / 2000, side: 'left', sight: v.name, alt: `The view from the train crossing ${v.name}, ${Math.round(v.km)} km from ${j.from.name}` };
  return { km: j.distanceKm / 2, side: 'left', alt: `The view from the train halfway from ${j.from.name} to ${j.to.name}` };
}

// --shard i/n: the ith of n shares of the journeys, by their order (a stable split, so n runs at once each render their
// own and together all; each still skips what's cached)
const shard = (m => (m ? [+m[1], +m[2]] : null))(/^(\d+)\/(\d+)$/.exec(opt('shard', '') ?? ''));
jobs.sort((a, b) => Number(b.iconic) - Number(a.iconic) || a.slug.localeCompare(b.slug));
const mine = shard ? jobs.filter((_, i) => i % shard[1] === shard[0] - 1) : jobs;
const fresh = mine.filter(x => !existsSync(x.file)), todo = fresh.slice(0, max);
console.log(`pictures: ${jobs.length} listed journeys${shard ? `, shard ${shard[0]}/${shard[1]} has ${mine.length}` : ''}, ${mine.length - fresh.length} cached, ${todo.length} to render`);
let made = 0, failed = 0;
if (todo.length) {
  const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webmanifest': 'application/manifest+json', '.bin': 'application/octet-stream' };
  // the base path the site was built for (/sister-cities-journey/ on Pages): its assets are under it, so dist/ is
  // mounted there, as tools/check.mjs does (served at / the page's scripts 404 and it never gets ready)
  const base = (readFileSync(join(dist, 'index.html'), 'utf8').match(/src="(\/[^"]*?\/)assets\//) || [, '/'])[1];
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (!path.startsWith(base)) { res.writeHead(404); return res.end(); }
    let p = normalize(join(dist, path.slice(base.length)));
    if (!p.startsWith(dist)) { res.writeHead(403); return res.end(); }
    if (existsSync(p) && statSync(p).isDirectory()) p = join(p, 'index.html');
    if (!existsSync(p)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[extname(p)] ?? 'application/octet-stream' }); res.end(readFileSync(p));
  });
  await new Promise(r => server.listen(0, r));
  const url = `http://localhost:${server.address().port}${base}`;
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  let inRow = 0;
  for (const x of todo) {
    // (several failing in a row is the set-up, not a line: stop rather than spend the budget on it)
    // (only failures before the page is ready count: that's the set-up; a slow frame on one line never ends the run)
    if (inRow >= GIVE_UP) { console.log(`  stopping: ${GIVE_UP} pages in a row never got ready, so something in the set-up is wrong (see their reasons above)`); break; }
    // (each picture is in the cache the moment it's made; past the budget, stop and place what there is)
    if (Date.now() - began + TIMEOUT > budget) { console.log(`  stopping at the time budget: ${made} made, the rest next time`); break; }
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
    try {
      const stage = { at: 'opening the page' }, t1 = Date.now();
      // (a journey with a clock of its own, a sleeper, opened at it, as its page's ride link opens it)
      await Promise.race([render(ctx, x.j.night || /&at=/.test(x.j.ride ?? '') ? `${url}?at=${encodeURIComponent((x.j.ride.match(/&at=([^&]+)/) ?? [])[1] ?? '')}` : url, x, stage), new Promise((_, no) => setTimeout(() => no(new Error(`timed out after ${TIMEOUT / 1000} s, ${stage.at}`)), TIMEOUT))]);
      made++; inRow = 0; console.log(`  ${x.slug}: ${stage.at.replace(/^taking the picture \(/, '').replace(/\)$/, '')}, made after ${Math.round((Date.now() - t1) / 1000)} s`);
    } catch (e) { failed++; if (/opening the page|waiting for the journey to be ready/.test(e.message) && !/ready after/.test(e.message)) inRow++; else inRow = 0; console.log(`  ${x.slug}: no picture (${e.message.split('\n')[0]}${/screenshot/.test(e.message) ? ', a frame of the view took too long to draw' : ''})`); }
    finally { await ctx.close().catch(() => {}); }
    if ((made + failed) % 20 === 0) console.log(`  ${made + failed}/${todo.length}`);
  }
  await browser.close(); server.close();
}

/** One picture: the ride opened, jumped to the target, the window on its side, the world settled, a JPEG. */
async function render(ctx, url, x, stage) {
  await ctx.addInitScript(a => {
    window.__seed = 1; window.__from = a.from; window.__to = a.to; if (!/[?&]at=/.test(location.search)) window.__when = 'midday'; window.__weather = 'clear'; window.__sw = 0;
    try { localStorage.clear(); localStorage.setItem('twin-towns-prefs-v1', JSON.stringify({ quality: 'low', shadows: false })); } catch { /* none */ }
    addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = '.ui,.sheet,.overheard,.said,.toast,#loading{display:none!important}'; document.head.append(st); });
  }, { from: x.j.from.id, to: x.j.to.id });
  const page = await ctx.newPage(), errs = [], t0 = Date.now();
  page.on('pageerror', e => errs.push(e.message)); page.on('requestfailed', q => errs.push(`failed ${q.url().slice(-60)}`)); page.on('response', q => { if (q.status() >= 400) errs.push(`${q.status()} ${q.url().slice(-60)}`); });
  stage.at = 'opening the page'; await page.goto(url);
  stage.at = 'waiting for the journey to be ready'; Object.defineProperty(stage, 'at', { get: () => `waiting for the journey to be ready${errs.length ? ` (${errs.slice(0, 2).join('; ')})` : ''}`, configurable: true });
  await page.waitForSelector('html[data-sim="ready"]', { timeout: TIMEOUT });
  Object.defineProperty(stage, 'at', { value: 'jumping to the sight', writable: true, configurable: true });
  await page.evaluate(({ km, side, view }) => {
    const j = window.__journey, s = window.__view.strip; j.begin(false); j.pause(true);
    const at = s.range()[0] + km * 1000;
    j.jumpTo(s.timeAt(at));
    // the Outside view (alongside, 70 m), clear of cuttings and platform fences
    j.outside(true, view.preset, view.dist);
  }, { ...x.target, view: VIEW });
  const ready = Date.now() - t0;
  stage.at = `waiting for the world round the camera (ready after ${Math.round(ready / 1000)} s)`;
  // the world round the camera: its tile count steady over a few looks, but never past a deadline (a slow machine's
  // page can be busy for long between frames: each look is given 3 s, and the whole wait 20 s, then the picture is taken)
  const look = () => Promise.race([page.evaluate(() => window.__view?.stats()?.world?.tiles ?? 0), new Promise(ok => setTimeout(() => ok(-1), 3000))]);
  for (let last = -2, steady = 0, until = Date.now() + 20000; steady < 4 && Date.now() < until;) { await page.waitForTimeout(400); const n = await look(); steady = n === last && n >= 0 ? steady + 1 : 0; last = n; }
  await page.waitForTimeout(600);
  stage.at = `taking the picture (ready after ${Math.round(ready / 1000)} s)`;
  writeFileSync(x.file, await page.screenshot({ type: 'jpeg', quality: 72, timeout: 45000 }));
}

// each listed journey's page, in every language written, gets its picture (alt text from the facts) and its preview
// (the 1200 px JPEG is the Open Graph preview and the fallback; the page itself takes AVIF or WebP at 800 or 1200 px,
// made by sharp from the JPEG once and kept in the cache beside it, so placing a picture is copying files: placing all
// of them used to encode four images each and overran the publish step)
const { default: sharp } = await import('sharp');
const SIZES = [800, 1200], VARIANTS = SIZES.flatMap(w => [[w, 'webp'], [w, 'avif']]);
const variant = (x, w, ext) => x.file.replace(/\.jpg$/, `-${w}.${ext}`);
async function variantsOf(x) {
  for (const [w, ext] of VARIANTS) {
    const f = variant(x, w, ext); if (existsSync(f)) continue;
    const img = sharp(x.file).resize(w); writeFileSync(f, await (ext === 'avif' ? img.avif({ quality: 50 }) : img.webp({ quality: 70 })).toBuffer());
  }
}
let placed = 0, jpegBytes = 0, servedBytes = 0, plain = 0;
for (const x of jobs) {
  if (!existsSync(x.file)) continue;
  try {
    const dir = join(dist, 'journeys', x.slug);
    copyFileSync(x.file, join(dir, 'view.jpg'));
    // (the variants made if they're missing and there's time; past the budget the page takes the JPEG alone, the
    // variants made next run)
    let full = VARIANTS.every(([w, ext]) => existsSync(variant(x, w, ext)));
    if (!full && Date.now() - began < budget - 60000) { await variantsOf(x); full = true; }
    if (full) for (const [w, ext] of VARIANTS) copyFileSync(variant(x, w, ext), join(dir, `view-${w}.${ext}`)); else plain++;
    // (what a phone fetches now, the 800 px AVIF, against the JPEG it fetched before)
    if (full) { jpegBytes += readFileSync(x.file).length; servedBytes += readFileSync(join(dir, 'view-800.avif')).length; }
    // the picture in the journey's facts too (area-review's iconic check: a ride picture of the hero sight)
    { const fj = join(dir, 'facts.json'), j = JSON.parse(readFileSync(fj, 'utf8'));
      j.picture = { src: 'view.jpg', width: W, height: H, alt: x.target.alt, sight: x.target.sight ?? null, km: Math.round(x.target.km * 10) / 10 }; writeFileSync(fj, JSON.stringify(j, null, 1)); }
    for (const lang of ['', ...readdirSync(dist).filter(d => /^[a-z]{2}$/.test(d))]) {
      const f = join(dist, lang, 'journeys', x.slug, 'index.html'); if (!existsSync(f)) continue;
      const at = lang ? `../../../journeys/${x.slug}/` : '', rel = `${at}view.jpg`, abs = site.base ? `${site.base}/journeys/${x.slug}/view.jpg` : rel;
      const set = ext => SIZES.map(w => `${at}view-${w}.${ext} ${w}w`).join(', '), sizes = '(max-width: 720px) 100vw, 720px';
      const img = `<img class="view" src="${rel}" width="${W}" height="${H}" alt="${esc(x.target.alt)}" loading="lazy" decoding="async">`;
      let html = readFileSync(f, 'utf8'); if (html.includes('class="view"')) continue;
      html = html.replace('<meta property="og:locale"', `<meta property="og:image" content="${abs}"><meta property="og:image:width" content="${W}"><meta property="og:image:height" content="${H}"><meta property="og:image:alt" content="${esc(x.target.alt)}"><meta name="twitter:card" content="summary_large_image"><meta property="og:locale"`)
        .replace('<dl class="stats">', `${full ? `<picture><source type="image/avif" srcset="${set('avif')}" sizes="${sizes}"><source type="image/webp" srcset="${set('webp')}" sizes="${sizes}">${img}</picture>` : img}<dl class="stats">`);
      writeFileSync(f, html); placed++;
    }
  } catch (e) { console.log(`  ${x.slug}: not placed (${e.message.split('\n')[0]})`); }
}
if (plain) console.log(`pictures: ${plain} placed as JPEG alone, past the time budget: their AVIF and WebP next run`);
console.log(`pictures: ${made} rendered, ${failed} skipped, ${placed} pages given theirs`);
if (jpegBytes) console.log(`pictures: a phone fetches ${Math.round(servedBytes / 1024)} KB of AVIF for what was ${Math.round(jpegBytes / 1024)} KB of JPEG, ${Math.round((1 - servedBytes / jpegBytes) * 100)}% less`);
function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
