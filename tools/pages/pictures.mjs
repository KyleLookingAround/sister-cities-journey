// A picture from the ride for each listed journey page, and its Open Graph preview (docs/DESIGN.md, Journey and
// station pages): the Outside view from above the train as it passes the journey's best sight (the landmark with
// most to say about it, else the longest viaduct, else halfway), rendered by the built game, seed 1, Low quality, no
// HUD. A tunnel's mouth in a deep cutting is pictured from the cutting, by chainage at the rail's own level (CUT). Run after the build (the deploy runs it; pipeline's workflow caches --cache):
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
import { heroTarget, target } from './names.mjs';

// the Outside view alongside the train at 70 m: the train, the land and the sky (from above it was all ground; nearer,
// the lineside trees fill it); PICTURE_PRESET and PICTURE_DIST to try others
const VIEW = { preset: process.env.PICTURE_PRESET ?? 'alongside', dist: +(process.env.PICTURE_DIST ?? 70) };
// (keep `const VERSION = <number>` as it is: the pictures and publish workflows read it for their cache key; raising it
// starts the pictures afresh)
/** A tunnel's mouth counts as in a cutting when the ground `side` m either side of the line, `out` m short of the mouth,
 *  stands `deep` m or more over the rail; the camera then stands `back` m short of it, `across` m to the left, `up` m
 *  over the rail, looking at the mouth `lookUp` m up. */
const CUT = { out: 60, side: 25, deep: 6, back: 110, across: 4.5, up: 3.5, lookUp: 5 };
const VERSION = 4, LONG_DAY = '2027-05-20', W = 1200, H = 630, TIMEOUT = 100000, GIVE_UP = 3;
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
  const t = (icon?.hero && heroTarget(j, icon.hero, icon.heroName ?? null)) || target(j);
  // (a tunnel's mouth on a night train's run, its time of day fixed by its `at`, is taken on a long day's date, as its
  // golden view is: in December the morning at the Apennines is still dim)
  const date = t.mouth && /[?&]at=/.test(j.ride ?? '') ? LONG_DAY : null;
  const key = createHash('sha1').update(`${VERSION}:${slug}:${icon?.hero ?? ''}:${t.mouth ? `mouth ${t.dt} ${JSON.stringify(t.view)} ${JSON.stringify(CUT)}:${date ?? ''}:` : ''}`).update(existsSync(body) ? readFileSync(body) : '').digest('hex').slice(0, 12);
  jobs.push({ slug, j, key, iconic: !!icon, file: join(cache, `${slug}-${key}.jpg`), target: { ...t, date } });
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
      made++; inRow = 0; console.log(`  ${x.slug}: ${stage.at.replace(/^taking the picture \(/, '').replace(/\)$/, '')}, made after ${Math.round((Date.now() - t1) / 1000)} s${stage.how ? `, ${stage.how}` : ''}${stage.where ? `, ${stage.where}` : stage.cut != null ? `, the mouth's cutting ${stage.cut.toFixed(1)} m deep: alongside` : ''}`);
    } catch (e) { failed++; if (/opening the page|waiting for the journey to be ready/.test(e.message) && !/ready after/.test(e.message)) inRow++; else inRow = 0; console.log(`  ${x.slug}: no picture (${e.message.split('\n')[0]}${/screenshot/.test(e.message) ? ', a frame of the view took too long to draw' : ''})`); }
    finally { await ctx.close().catch(() => {}); }
    if ((made + failed) % 20 === 0) console.log(`  ${made + failed}/${todo.length}`);
  }
  await browser.close(); server.close();
}

/** One picture: the ride opened, jumped to the target, the window on its side, the world settled, a JPEG. */
async function render(ctx, url, x, stage) {
  await ctx.addInitScript(a => {
    // (no walk in: the ride itself from the start, as tools/golden.mjs opens it; a walk to the platform first leaves the
    // skeleton line's stretches round a sight unmade after the jump to it)
    window.__seed = 1; window.__walkIn = false; window.__from = a.from; window.__to = a.to; if (!/[?&]at=/.test(location.search)) window.__when = 'midday'; window.__weather = 'clear'; window.__sw = 0; if (a.date) window.__date = a.date;
    try { localStorage.clear(); localStorage.setItem('twin-towns-prefs-v1', JSON.stringify({ quality: 'low', shadows: false })); } catch { /* none */ }
    addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = '.ui,.sheet,.overheard,.said,.toast,#loading{display:none!important}'; document.head.append(st); });
  }, { from: x.j.from.id, to: x.j.to.id, date: x.target.date ?? null });
  const page = await ctx.newPage(), errs = [], t0 = Date.now();
  page.on('pageerror', e => errs.push(e.message)); page.on('requestfailed', q => errs.push(`failed ${q.url().slice(-60)}`)); page.on('response', q => { if (q.status() >= 400) errs.push(`${q.status()} ${q.url().slice(-60)}`); });
  stage.at = 'opening the page'; await page.goto(url);
  stage.at = 'waiting for the journey to be ready'; Object.defineProperty(stage, 'at', { get: () => `waiting for the journey to be ready${errs.length ? ` (${errs.slice(0, 2).join('; ')})` : ''}`, configurable: true });
  await page.waitForSelector('html[data-sim="ready"]', { timeout: TIMEOUT });
  // (and the view's world made, as tools/golden.mjs waits: jumped to before, a skeleton line's stretches round the sight
  // are never made, the train left standing on the bare ground)
  await page.evaluate(() => window.__view?.ready);
  Object.defineProperty(stage, 'at', { value: 'jumping to the sight', writable: true, configurable: true });
  const mouthAt = await page.evaluate(({ km, sight, mouth, dt, view }) => {
    const j = window.__journey, s = window.__view.strip; j.begin(false); j.pause(true);
    // (a tunnel hero: the moment the train's front reaches its mouth, as the ride's own events have it; else by its km)
    const name = (sight ?? '').toLowerCase(), e = mouth ? j.events().find(e => e.kind === 'feature' && (e.name ?? '').toLowerCase() === name) : null;
    j.jumpTo(e ? e.t + dt : s.timeAt(s.range()[0] + km * 1000));
    // the Outside view (alongside, 70 m), clear of cuttings and platform fences; a tunnel's nearer (names.mjs)
    j.outside(true, view.preset, view.dist);
    // (the mouth the train goes in by: the tunnel's start in the line's chainage)
    return e ? s.marks().find(m => m.kind === 'tunnel' && (m.name ?? '').toLowerCase() === name)?.from ?? null : null;
  }, { ...x.target, view: x.target.view ?? VIEW });
  const ready = Date.now() - t0;
  stage.at = `waiting for the world round the camera (ready after ${Math.round(ready / 1000)} s)`;
  // the world round the camera: its tile count steady over a few looks with nothing still coming (a skeleton line's
  // stretches wait on their heights, and the line on its tracks: as tools/golden.mjs settles), but never past a deadline
  // (a slow machine's page can be busy for long between frames: each look is given 3 s, and the whole wait 30 s, then
  // the picture is taken)
  const look = () => Promise.race([page.evaluate(() => { const w = window.__view?.stats()?.world; return w ? (w.pending ?? 0) + (window.__lineWaiting ?? 0) + (w.stretches?.heights ?? 0) ? -1 : w.tiles : 0; }), new Promise(ok => setTimeout(() => ok(-1), 3000))]);
  for (let last = -2, steady = 0, until = Date.now() + 30000; steady < 4 && Date.now() < until;) { await page.waitForTimeout(400); const n = await look(); steady = n === last && n >= 0 ? steady + 1 : 0; last = n; }
  // a tunnel's mouth in a deep cutting (the ground on both sides CUT.deep m over the rail, CUT.out m short of the mouth):
  // the alongside camera climbs out of it and looks down on the hill, so the camera stands in the cutting instead, by
  // chainage at the rail's own level (window.__view.poseOn), behind the train as it goes in (Box Tunnel, 18 December)
  if (mouthAt !== null) {
    const cut = await page.evaluate(([s, c]) => { const l = window.__view.groundAt(s - c.out, -c.side), r = window.__view.groundAt(s - c.out, c.side); return l.rail === null || l.ground === null || r.ground === null ? null : Math.min(l.ground, r.ground) - l.rail; }, [mouthAt, CUT]);
    stage.cut = cut;
    if (cut !== null && cut >= CUT.deep) {
      stage.at = `holding the camera in the cutting (${cut.toFixed(1)} m deep)`;
      let held = false;
      for (let k = 0; k < 10 && !held; k++) { held = await page.evaluate(([s, c]) => window.__view.poseOn(s - c.back, -c.across, c.up, s, 0, c.lookUp), [mouthAt, CUT]); if (!held) await page.waitForTimeout(500); }
      stage.where = held ? `in the cutting, ${cut.toFixed(1)} m deep` : `the cutting's rail never came in, ${cut.toFixed(1)} m deep`;
    }
  }
  await page.waitForTimeout(600);
  stage.at = `taking the picture (ready after ${Math.round(ready / 1000)} s)`;
  // the canvas copied straight after the page draws a frame (as the game's own camera grabs it, src/ui/camera.ts), not
  // the browser's screenshot: that waits for the compositor, which in software on the publish's machines took past
  // 45 s on the heavier lines (the Nightjet and the West Highland's, 18 December); the screenshot only where the copy
  // fails
  const grabbed = await page.evaluate(({ w, h }) => new Promise(ok => requestAnimationFrame(() => {
    try { const c = document.querySelector('canvas'), o = document.createElement('canvas'); o.width = w; o.height = h; o.getContext('2d').drawImage(c, 0, 0, w, h); ok(o.toDataURL('image/jpeg', 0.72)); } catch { ok(null); }
  })), { w: W, h: H }).catch(() => null);
  const jpeg = grabbed?.startsWith('data:image/jpeg;base64,') && grabbed.length > 20000 ? Buffer.from(grabbed.slice(23), 'base64') : await page.screenshot({ type: 'jpeg', quality: 72, timeout: 45000 });
  stage.how = jpeg === undefined ? '' : grabbed?.startsWith('data:image/jpeg;base64,') && grabbed.length > 20000 ? 'from the canvas' : 'by screenshot';
  writeFileSync(x.file, jpeg);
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
