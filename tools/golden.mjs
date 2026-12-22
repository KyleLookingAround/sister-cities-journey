// The golden views (docs/REVIEW-TOOLS.md): key views of the game rendered the same way every time and compared with their
// references, so a change to the look shows the same day, not hours later by eye.
//   node tools/golden.mjs [id | /pattern/ ...] [--quick] [--accept] [--no-render] [--twice] [--lines [base]] [--max-lines 3] [--jobs 1] [--hi]
// Builds nothing; run npm run build first. The views are tools/golden.json (a journey, a moment, a camera, the date, the
// time of day and the weather, seed 1 unless the view pins one with `seed`, found by tools/weather-seeds.mjs). Each is opened at 640x360 on Low (as phones draw it), the HUD hidden, jumped to its
// moment with the journey held, the world round the camera waited for (nothing pending, the tile count steady: state,
// not sleeps), then the page's clock held and stepped by 1/15 s a frame (window.__frameT, as tools/trailer.mjs does) so
// the eases finish the same way, and screenshotted. Each shot is compared with its reference (tools/golden/<id>.jpg) by
// a block SSIM on the luminance at 320x180 in the browser's own canvas (8 px blocks; a block's change is 1 - SSIM), and
// build/golden/ gets:
//   current/<id>.jpg, ref/<id>.jpg, diff/<id>.jpg   the shot, its reference and the changed blocks in red over it
//   current/<id>.json   where the shot was taken from: the train (its run), the journey's time and the camera; --accept
//                keeps it beside the reference (tools/golden/<id>.json), and a shot taken from elsewhere than its
//                reference (another train, another moment, the camera moved) says so, so a timetable change isn't read
//                as a change to the look
//   index.html   side by side, the most changed first, with each view's change (mean block change, share of the
//                picture changed) and status: changed (5% of the picture or more), slight, same, new (no reference),
//                failed (the page broke, or its moment wasn't found: no shot is taken; a `call:` the run doesn't stop
//                at finds its `pass:` of the place instead)
//   report.json  the same as data, for tools/digest.mjs and CI
//   lines/<corridor>/  with --lines: contact sheets (tools/linestrip.mjs, a frame every km, or about 25 on a longer line,
//                from the seat and from high)
//                of each line whose data or world tiles this branch changes against base (the coordinator's branch, else origin/main),
//                --max-lines at most
// A changed view isn't a failure: the exit code is 0 unless the tool itself breaks. --accept takes the shots made (or,
// with --no-render, those already in build/golden/current) as the new references, when a change is intended, and drops
// references no view names any more. --quick renders only the views marked quick (about a third). --jobs: pages at once.
// --twice renders every view a second time on fresh pages (into twice/) and compares the two shots: any that differ beyond
// noise, or were taken from another place, are unstable, never accepted, and make the exit code 1.
// --hi renders for looking at, not comparing: 1600x900 on High with shadows, as a desktop draws it, into build/golden-hi/
// (GOLDEN_OUT to put them elsewhere). The references are 640x360 on Low, so nothing is compared or accepted.
// --local-tiles serves a hosted set's world squares from data/tiles/<set>/world/ where they're built (a rebuild not yet
// uploaded), and says which views had any. Uses CHROMIUM_PATH when set, and SwiftShader for WebGL. SHOTS_DIST serves another build, GOLDEN_OUT writes elsewhere.
import { chromium } from 'playwright';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { esc, git, pageTokens, root, serveDist } from './review/common.mjs';

const dist = process.env.SHOTS_DIST ?? join(root, 'dist'), hi = process.argv.includes('--hi'), out = process.env.GOLDEN_OUT ?? join(root, hi ? 'build/golden-hi' : 'build/golden'), refDir = join(root, 'tools/golden');
const argv = process.argv.slice(2), has = k => argv.includes('--' + k);
const valueOf = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d; };
const linesBase = has('lines') ? valueOf('lines', git('rev-parse', '--verify', '--quiet', 'origin/ccr-6f60bd2f-tyh2n9') ? 'origin/ccr-6f60bd2f-tyh2n9' : 'origin/main') : null, maxLines = +valueOf('max-lines', 3), jobs = +valueOf('jobs', 1);
const named = argv.filter((a, i) => !a.startsWith('--') && !['--lines', '--max-lines', '--jobs'].includes(argv[i - 1]));
// (GOLDEN_VIEWS: another list of views, for tools/photocheck.mjs's rephotography; it has no references to keep)
const G = JSON.parse(readFileSync(process.env.GOLDEN_VIEWS ?? join(root, 'tools/golden.json'), 'utf8'));
const [W, H] = hi ? [1600, 900] : G.size ?? [640, 360];
if (hi && has('accept')) { console.log('--hi shots are not references: run without --hi to accept'); process.exit(1); }
const pick = v => (!named.length || named.some(n => n.startsWith('/') ? new RegExp(n.slice(1, -1)).test(v.id) : n === v.id)) && (!has('quick') || v.quick);
const views = G.views.filter(pick);
if (!views.length) { console.log('no golden views match'); process.exit(1); }
for (const d of ['current', 'ref', 'diff']) mkdirSync(join(out, d), { recursive: true });
const t0 = Date.now();

/** The point s m along a corridor's main track (a structure that has only its chainage, a viaduct or tunnel). */
function alongTrack(c, s) {
  const tr = c.paths?.main?.track ?? Object.values(c.paths ?? {})[0]?.track ?? [];
  const R = 6371000, rad = Math.PI / 180;
  for (let i = 1, run = 0; i < tr.length; i++) {
    const [a0, o0] = tr[i - 1], [a1, o1] = tr[i];
    const d = R * Math.hypot((a1 - a0) * rad, (o1 - o0) * rad * Math.cos(a0 * rad));
    if (run + d >= s) { const k = (s - run) / d; return [a0 + (a1 - a0) * k, o0 + (o1 - o0) * k]; }
    run += d;
  }
  return tr[tr.length - 1];
}

/** A corridor feature's place: its point, else the middle of its line or outline, else its chainage on the track. */
function featureAt(corridor, id) {
  const c = JSON.parse(readFileSync(join(root, 'src/data/network/corridors', corridor + '.json'), 'utf8')), f = c.features.find(x => x.id === id);
  const pts = f?.at ? [[f.at.lat, f.at.lon]] : f?.path ?? f?.outline ?? (f && f.from !== undefined ? [alongTrack(c, (f.from + (f.to ?? f.from)) / 2)] : null);
  if (!pts?.length) throw new Error(`no feature ${id} on ${corridor}`);
  return [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length];
}
/** The view as the page takes it: features by id turned into points. */
function resolve(v) {
  const at = { ...v.at }, camera = { ...v.camera };
  if (at.featurePoint) { at.near = featureAt(...at.featurePoint); delete at.featurePoint; }
  if (Array.isArray(camera.poseAt) && typeof camera.poseAt[0] === 'string') camera.poseAt = featureAt(...camera.poseAt);
  return { ...v, at, camera };
}

// ---- render ----
const results = new Map(), again = new Map();   // id -> { found, settled, ms, errors, t, run, cam }: the shots, and with --twice the second
/** Render every view into build/golden/<dir>/, each group of views on a fresh page. */
async function renderAll(dir, results) {
  const server = await serveDist(dist);
  // each job its own browser: pages in one browser share its one (software) GPU process
  const launch = () => chromium.launch({ ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}), args: ['--use-gl=swiftshader', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
  /** Wait till the world round the camera has loaded: nothing pending or waiting to be built (nor the night's town glow), and the tile count steady
   *  over three looks; at most `max` ms. True if it settled. */
  const settle = async (page, max = 90000) => {
    const s0 = Date.now(); let last = -1, steady = 0;
    while (Date.now() - s0 < max) {
      const s = await page.evaluate(() => {
        const v = window.__view, w = v?.stats?.()?.world; if (!w) return { tiles: 0, busy: 0 };
        return { tiles: w.tiles, busy: (w.pending ?? 0) + (window.__lineWaiting ?? 0) + (w.stretches?.heights ?? 0) + (v.poseKnown?.() === false ? 1 : 0) + (v.stats().sky?.glowDue ? 1 : 0) };
      }).catch(() => null);
      steady = s && s.tiles === last && !s.busy ? steady + 1 : 0; last = s?.tiles ?? -1;
      if (steady >= 3) return true;
      await page.waitForTimeout(500);
    }
    return false;
  };
  /** Move the held clock on by ms and wait till a frame has been drawn with it. */
  const step = (page, ms) => page.evaluate(ms => new Promise(r => { window.__hold += ms; requestAnimationFrame(() => r()); }), ms);
  // the views that start the same (journey, date, light, weather) share a page
  const setupOf = v => JSON.stringify({ from: v.from, to: v.to, way: v.way ?? null, tier: v.tier ?? null, run: v.run ?? null, depart: v.depart ?? null, walkIn: !!v.at?.walkIn, date: v.date ?? '2026-11-28', when: v.when ?? 'midday', weather: v.weather ?? 'clear', seed: v.seed ?? 1 });
  const renderGroup = async (browser, key) => {
    const cfg = JSON.parse(key), group = views.filter(v => setupOf(v) === key).map(resolve);
    console.log(`${cfg.from} → ${cfg.to} (${cfg.date}, ${cfg.when}, ${cfg.weather}${cfg.tier !== null ? `, tier ${cfg.tier}` : ''}): ${group.map(v => v.id).join(', ')}`);
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
    await ctx.addInitScript(a => {
      window.__seed = a.seed; window.__stillLook = true; window.__walkIn = !!a.walkIn; window.__date = a.date; window.__from = a.from; window.__to = a.to; window.__when = a.when; window.__weather = a.weather;
      if (a.way) window.__way = a.way; if (a.tier !== null) window.__tier = a.tier;
      try { localStorage.clear(); localStorage.setItem('twin-towns-prefs-v1', JSON.stringify({ quality: a.hi ? 'high' : 'low', shadows: a.hi, sound: false, hintSeen: true })); } catch {}
      // the clock: real time while a view is set up, then held at window.__hold and moved on only by the tool
      const raf = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = cb => raf(now => { window.__frameT = window.__hold ?? now; cb(window.__frameT); });
      // only the view: no HUD, panels, cards or captions
      addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = 'body > :not(canvas) { visibility: hidden !important; }'; document.head.append(s); });
    }, { ...cfg, hi });
    // --local-tiles: a hosted set's world squares from data/tiles/<set>/world/ where one is built there (a rebuild before
    // its upload: render with and without to see it), the squares served so listed
    const served = new Set();
    if (has('local-tiles')) await ctx.route(/\/window-seat-tiles\/([^/]+)\/world[^/]*\/(-?\d+_-?\d+)\.txt$/, (route, req) => {
      const [, set, key] = req.url().match(/\/window-seat-tiles\/([^/]+)\/world[^/]*\/(-?\d+_-?\d+)\.txt$/), f = join(root, 'data/tiles', set, 'world', key + '.txt');
      if (!existsSync(f)) return route.continue();
      served.add(`${set}/${key}`); return route.fulfill({ body: readFileSync(f), contentType: 'text/plain', headers: { 'access-control-allow-origin': '*' } });
    });
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const opened = Date.now();
    try {
      // (a departure time asked, as the start screen's ?at= gives it: a sleeper's evening run among the board's)
      await page.goto(cfg.depart ? `${server.url}?at=${cfg.depart}` : server.url);
      await page.waitForSelector('html[data-sim="ready"]', { timeout: 120000 });
      await page.evaluate(() => window.__view?.ready);
    } catch (e) { errors.push(`didn't open: ${e.message.split('\n')[0]}`); }
    console.log(`  ${cfg.from} → ${cfg.to} opened in ${((Date.now() - opened) / 1000).toFixed(0)} s`);
    for (const v of group) {
      const v0 = Date.now(), errs0 = errors.length;
      let placed = null;
      try {
        // let the clock run while the view is set up (the eases and the outside camera's move need real frames)
        await page.evaluate(() => { window.__hold = undefined; });
        placed = await page.evaluate(({ at, camera, run }) => {
          const j = window.__journey, view = window.__view;
          view.pose?.(null); j.outside?.(false); j.aboard?.closeAll?.(); j.begin(false); j.pause(true);
          if (run) { const r = j.runs().find(x => new RegExp(run, 'i').test(x.id) && !x.cancelled); if (r) { j.choose(r.id); j.begin(false); j.pause(true); } }
          let found = true, t = null, aboard = null;
          // inside the train at one of its places on board (src/sim/aboard.ts): walked there just after boarding where its
          // car can be walked to (Walk the train), so the moment's jump finds them standing at it
          if (camera.aboard) {
            j.jumpToEvent('board', 20);
            const p = j.onBoard().find(q => q.kind === camera.aboard), spot = p ? j.spots(p.car).find(s => s[camera.aboard]) : null;
            if (!p) return { found: false, t: j.t, duration: j.duration, aboard: 'none' };
            aboard = { car: p.car, from: p.from, to: p.to, walked: !!spot && j.moveTo({ car: p.car, spot: spot.id }) };
          }
          if (at.walkIn !== undefined) j.jumpTo(j.walkIn().tPlatform * at.walkIn);
          else if (at.step) { const i = j.steps().findIndex(s => s.kind === at.step); found = i >= 0; if (found) j.jumpToStep(i, j.steps()[i].end * (at.frac ?? 0)); }
          else {
            // (a call the run makes no stop at: its passing of the same place)
            if (at.event) { const ev = j.events(), e = ev.find(e => e.id === at.event || e.name === at.event) ?? (at.event.startsWith('call:') ? ev.find(e => e.id === 'pass:' + at.event.slice(5)) : undefined); found = !!e; if (e) t = e.t + (at.dt ?? 0); }
            else if (at.feature) { const re = new RegExp(at.feature, 'i'), e = j.events().find(e => e.kind === 'feature' && re.test(`${e.id} ${e.name ?? ''}`)); found = !!e; if (e) t = e.t + (at.dt ?? 0); }
            else if (at.near) t = j.timeNear(at.near[0], at.near[1], at.dt ?? 0);
            else if (at.frac !== undefined) t = j.duration * at.frac;
            else if (at.t !== undefined) t = at.t;
            // (a moment not found is a failure, never a shot of somewhere else: the journey's middle once compared as the view)
          if (!found) return { found, t: j.t, duration: j.duration };
          j.jumpTo(Math.max(0, Math.min(j.duration + 5, t ?? j.duration * 0.5)));
          }
          if (camera.outside) j.outside(true, camera.outside, camera.dist);
          else if (camera.pose) view.pose(camera.pose[0], camera.pose[1]);
          else if (camera.poseAt) view.poseAt(camera.poseAt[0], camera.poseAt[1], camera.along ?? -45, camera.across ?? 0, camera.up ?? 5, camera.lookUp ?? 2);
          return { found, t: j.t, duration: j.duration, run: j.run, aboard };
        }, { at: v.at, camera: v.camera, run: v.run ?? null });
        if (!placed.found) throw new Error(`its moment wasn't found (${JSON.stringify(v.at)}): no shot taken`);
        await page.waitForTimeout(400);
        // at a place on board: walked there, facing across to it (the counter on the aisle's right; camera.look turns
        // from there); else, its car being one they can't walk to (a double-deck train's), a camera held in it, beside
        // the passenger's car, along the place from near one end of it (a few frames first, so the cars are placed)
        if (v.camera.aboard && placed.aboard) {
          const a = placed.aboard, look = v.camera.look ?? [50, -10];
          if (a.walked) await page.evaluate(l => { const j = window.__journey, p = j.snapshot().pax; j.look((-Math.PI / 2 - p.yaw) * 180 / Math.PI + l[0], l[1]); }, look);
          else {
            await page.evaluate(async () => { for (let i = 0; i < 10; i++) await new Promise(r => requestAnimationFrame(r)); });
            await page.evaluate(a => { const v = window.__view, span = a.to - a.from, u = (a.from + a.to) / 2; v.poseXYZ(v.carPoint(a.car, u + span * 0.35, 1.5, -0.3), v.carPoint(a.car, u - span * 0.15, 0.95, 0.55)); }, a);
          }
        }
        // the look from the seat, once the jump has put the passenger there
        if (v.camera.seat || v.camera.forward) await page.evaluate(c => {
          const j = window.__journey;
          if (c.forward) j.eyes.preset('forward');
          else { const p = j.snapshot().pax, left = p.v < 0, fwd = Math.abs(p.yaw) < 1.6; j.look((left === fwd ? 1 : -1) * c.seat[0], c.seat[1]); }
        }, v.camera);
        await page.waitForTimeout(600);
        let settled = await settle(page);
        // by chainage (window.__view.poseOn): the heights from the rail's profile, known once the world round both
        // chainages is in; a camera never held fails the view rather than shooting from wherever it was
        if (v.camera.on) {
          const posed = await page.evaluate(c => {
            const m = window.__view.strip.marks().find(x => new RegExp(c.feature, 'i').test(x.name));
            if (!m) return { found: false };
            const end = c.end === 'from' ? m.from ?? m.s : c.end === 'to' ? m.to ?? m.s : m.s;
            return { found: true, s: end + (c.along ?? 0), look: end + (c.lookAlong ?? 0) };
          }, v.camera.on);
          if (!posed.found) throw new Error(`no feature on the line matches ${v.camera.on.feature}: no shot taken`);
          let held = false;
          for (let k = 0; k < 6 && !held; k++) {
            held = await page.evaluate(([p, c]) => window.__view.poseOn(p.s, c.across ?? 0, c.up ?? 3, p.look, c.lookAcross ?? 0, c.lookUp ?? 3), [posed, v.camera.on]);
            if (!held) settled = await settle(page) && settled;
          }
          if (!held) throw new Error(`the rail's level at chainage ${Math.round(posed.s)} never came in: no shot taken`);
          settled = await settle(page) && settled;
        }
        // from where a photographer stood (window.__view.poseFrom): lat, lon, height over the ground, compass bearing, pitch
        if (v.camera.from) {
          await page.evaluate(c => window.__view.poseFrom(c.from[0], c.from[1], c.up ?? 1.6, c.bearing, c.pitch ?? 0), v.camera);
          settled = await settle(page) && settled;   // (settle waits on poseKnown too)
        }
        // straight down from `height` m over a point (window.__view.poseDown), north up: the aerial check's top-down shot
        let foot = null;
        if (v.camera.down) {
          foot = await page.evaluate(c => window.__view.poseDown(c.down[0], c.down[1], c.height ?? 400), v.camera);
          settled = await settle(page) && settled;
        }
        await page.waitForTimeout(1500);
        // hold the clock and step it: the eases end the same way each time
        await page.evaluate(() => new Promise(r => { window.__hold = window.__frameT; requestAnimationFrame(() => r()); }));
        for (let k = 0; k < 8; k++) await step(page, 1000 / 15);
        const settled2 = await settle(page, 10000);
        await step(page, 1000 / 15);
        // where the shot was taken from: the train, the moment and the camera, kept with the reference to tell a moved shot from a changed look
        // (and where on the map: the camera's lat/lon, for tools/photocheck.mjs to find real photographs taken there)
        const [cam, look, at] = await page.evaluate(() => { const c = window.__view.camera?.(); return c ? [[c.x, c.y, c.z].map(n => Math.round(n * 10) / 10), c.yaw === undefined ? null : [c.yaw, c.pitch].map(n => Math.round(n * 10) / 10), c.lat === undefined ? null : [c.lat, c.lon].map(n => Math.round(n * 1e6) / 1e6)] : [null, null, null]; });
        await page.screenshot({ path: join(out, dir, `${v.id}.jpg`), type: 'jpeg', quality: hi ? 92 : 80, timeout: 180000 });
        if (served.size) console.log(`  ${v.id}: ${served.size} local squares so far (${[...new Set([...served].map(k => k.split('/')[0]))].join(', ')})`);
        results.set(v.id, { found: placed.found, settled: settled && settled2, ms: Date.now() - v0, t: Math.round(placed.t), duration: Math.round(placed.duration), errors: errors.slice(errs0), run: placed.run, at: Math.round(placed.t * 10) / 10, cam });
        writeFileSync(join(out, dir, `${v.id}.json`), JSON.stringify({ run: placed.run, t: Math.round(placed.t * 10) / 10, camera: cam, look, at, ...(foot ? { foot: [foot.halfW, foot.halfH].map(n => Math.round(n * 10) / 10) } : {}) }) + '\n');
        console.log(`  ${v.id}: t ${Math.round(placed.t)} of ${Math.round(placed.duration)}${placed.found ? '' : ' (moment not found)'}${settled ? '' : ' (not settled)'}, ${((Date.now() - v0) / 1000).toFixed(0)} s`);
      } catch (e) {
        results.set(v.id, { found: placed?.found ?? false, settled: false, ms: Date.now() - v0, errors: [...errors.slice(errs0), e.message.split('\n')[0]] });
        console.log(`  ${v.id}: failed: ${e.message.split('\n')[0]}`);
      }
    }
    // a page error before the first view counts against each of its views
    if (errors.length) for (const v of group) { const r = results.get(v.id); if (r && !r.errors.length) r.errors = errors.slice(0, 3); }
    await ctx.close();
  };
  // a few pages at once (each group of views on its own page; the waits are on each page's own state)
  const keys = [...new Set(views.map(setupOf))];
  await Promise.all(Array.from({ length: Math.min(jobs, keys.length) }, async () => { const browser = await launch(); while (keys.length) await renderGroup(browser, keys.shift()); await browser.close(); }));
  server.close();
}
if (!has('no-render')) {
  await renderAll('current', results);
  if (has('twice')) { mkdirSync(join(out, 'twice'), { recursive: true }); await renderAll('twice', again); }
}

// ---- compare ----
const browser = await chromium.launch({ ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}) });
const composer = await (await browser.newContext()).newPage();
await composer.setContent('<html><body></body></html>');
/** Block SSIM of two JPEGs (base64) at 320x180 on the luminance, 8 px blocks: the mean SSIM, the mean block change
 *  (1 - SSIM, as a %), the share of blocks changed by more than 0.3 (%), and the diff picture (the shot greyed, the
 *  changed blocks red over it) as a base64 JPEG. */
const compare = (a, b) => composer.evaluate(async ({ a, b, W, H }) => {
  const load = async s => { const im = new Image(); im.src = 'data:image/jpeg;base64,' + s; await im.decode(); return im; };
  const [ia, ib] = await Promise.all([load(a), load(b)]);
  const w = 320, h = 176, B = 8, bx = w / B, by = h / B;
  const lum = im => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.drawImage(im, 0, 0, w, h); const d = g.getImageData(0, 0, w, h).data, L = new Float32Array(w * h); for (let i = 0; i < w * h; i++) L[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]; return L; };
  const A = lum(ia), Bm = lum(ib), C1 = (0.01 * 255) ** 2, C2 = (0.03 * 255) ** 2, ch = new Float32Array(bx * by);
  let sumS = 0, sumC = 0, changed = 0;
  for (let y = 0; y < by; y++) for (let x = 0; x < bx; x++) {
    let ma = 0, mb = 0; for (let j = 0; j < B; j++) for (let i = 0; i < B; i++) { const k = (y * B + j) * w + x * B + i; ma += A[k]; mb += Bm[k]; }
    ma /= B * B; mb /= B * B;
    let va = 0, vb = 0, cv = 0; for (let j = 0; j < B; j++) for (let i = 0; i < B; i++) { const k = (y * B + j) * w + x * B + i, da = A[k] - ma, db = Bm[k] - mb; va += da * da; vb += db * db; cv += da * db; }
    va /= B * B - 1; vb /= B * B - 1; cv /= B * B - 1;
    const s = ((2 * ma * mb + C1) * (2 * cv + C2)) / ((ma * ma + mb * mb + C1) * (va + vb + C2)), c = Math.min(1, Math.max(0, 1 - s));
    ch[y * bx + x] = c; sumS += s; sumC += c; if (c > 0.3) changed++;
  }
  const n = bx * by, out = document.createElement('canvas'); out.width = W; out.height = H;
  const g = out.getContext('2d'); g.filter = 'grayscale(1) brightness(0.55)'; g.drawImage(ib, 0, 0, W, H); g.filter = 'none';
  const sx = W / bx, sy = H / by;
  for (let y = 0; y < by; y++) for (let x = 0; x < bx; x++) { const c = ch[y * bx + x]; if (c < 0.05) continue; g.fillStyle = `rgba(255,${c > 0.3 ? 40 : 170},40,${Math.min(0.85, 0.15 + c * 1.4)})`; g.fillRect(x * sx, y * sy, Math.ceil(sx), Math.ceil(sy)); }
  return { ssim: sumS / n, change: (100 * sumC) / n, area: (100 * changed) / n, diff: out.toDataURL('image/jpeg', 0.8).split(',')[1] };
}, { a, b, W, H });

const STATUS_RANK = { failed: 0, changed: 1, new: 2, slight: 3, same: 4, missing: 5 };
/** Two shots of one view from one build count as the same when less than this much of the picture changed (blocks
 *  changed by more than 0.3 of SSIM, %), and the mean change is below this (%): the noise of the people, the road
 *  traffic and the water, measured on the tier 0 views (17 December) at 0% and at most 0.53. */
const TWICE = { share: 0.75, change: 3 };
const readJSON = f => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };
/** How a shot's place differs from another's (each { run, t, camera, look }, written beside the picture): another train, another
 *  moment of the journey, the camera elsewhere or facing another way. Empty when it was taken from the same place. */
const movedFrom = (now, was) => {
  if (!now || !was) return [];
  const out = [];
  if (now.run !== was.run) out.push(`another train (${now.run}, was ${was.run})`);
  else if (Math.abs(now.t - was.t) > 0.5) out.push(`another moment (${Math.round(now.t)} s, was ${Math.round(was.t)} s)`);
  if (now.camera && was.camera) { const d = Math.hypot(...now.camera.map((c, i) => c - was.camera[i])); if (d > 0.5) out.push(`the camera ${d.toFixed(1)} m away`); }
  if (now.look && was.look) { const turn = Math.max(...now.look.map((a, i) => Math.abs(((a - was.look[i] + 540) % 360) - 180))); if (turn > 0.2) out.push(`the camera turned ${turn.toFixed(1)}°`); }
  return out;
};
const rows = [];
for (const v of views) {
  const cur = join(out, 'current', `${v.id}.jpg`), ref = join(refDir, `${v.id}.jpg`), r = results.get(v.id) ?? null;
  const row = { id: v.id, title: v.title, area: v.area, status: 'missing', change: null, share: null, ssim: null, ...(r ? { found: r.found, settled: r.settled, ms: r.ms, t: r.t, errors: r.errors } : {}) };
  if (existsSync(cur) && (r || has('no-render'))) {
    if (existsSync(ref) && !hi) {
      copyFileSync(ref, join(out, 'ref', `${v.id}.jpg`));
      const c = await compare(readFileSync(ref).toString('base64'), readFileSync(cur).toString('base64'));
      writeFileSync(join(out, 'diff', `${v.id}.jpg`), Buffer.from(c.diff, 'base64'));
      Object.assign(row, { change: +c.change.toFixed(2), share: +c.area.toFixed(1), ssim: +c.ssim.toFixed(4) });
      row.status = c.area >= 5 ? 'changed' : c.area >= 0.75 || c.change >= 3 ? 'slight' : 'same';
      // (a reference taken before its place was kept beside it: no word on whether the shot moved)
      const moved = movedFrom(readJSON(join(out, 'current', `${v.id}.json`)), readJSON(join(refDir, `${v.id}.json`)));
      if (moved.length) row.moved = moved;
    } else row.status = 'new';
    // with --twice: the second shot against the first, which should match bar noise
    const second = join(out, 'twice', `${v.id}.jpg`);
    if (has('twice') && again.has(v.id) && existsSync(second)) {
      const c = await compare(readFileSync(cur).toString('base64'), readFileSync(second).toString('base64'));
      const moved = movedFrom(readJSON(join(out, 'twice', `${v.id}.json`)), readJSON(join(out, 'current', `${v.id}.json`)));
      row.twice = { change: +c.change.toFixed(2), share: +c.area.toFixed(1), moved };
      if (moved.length || c.area >= TWICE.share || c.change >= TWICE.change) row.unstable = true;
    }
    if (r && (!r.found || r.errors?.length)) row.status = 'failed';
  } else if (r) row.status = 'failed';   // rendered but no shot: its moment not found, or the page broke
  rows.push(row);
}
rows.sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status] || (b.share ?? 0) - (a.share ?? 0) || (b.change ?? 0) - (a.change ?? 0));
await browser.close();

// ---- accept ----
const accepted = [];
if (has('accept')) {
  mkdirSync(refDir, { recursive: true });
  for (const row of rows) {
    const cur = join(out, 'current', `${row.id}.jpg`);
    if (!existsSync(cur) || row.status === 'missing') continue;
    if (row.errors?.length) { console.log(`  not accepting ${row.id}: the page broke (${row.errors[0]})`); continue; }
    if (row.unstable) { console.log(`  not accepting ${row.id}: two shots of it differ`); continue; }
    copyFileSync(cur, join(refDir, `${row.id}.jpg`)); accepted.push(row.id);
    const where = cur.replace(/\.jpg$/, '.json');
    if (existsSync(where)) copyFileSync(where, join(refDir, `${row.id}.json`)); else rmSync(join(refDir, `${row.id}.json`), { force: true });
  }
  // a reference no view names any more goes (only when every view was run)
  if (!named.length && !has('quick') && !process.env.GOLDEN_VIEWS) for (const f of readdirSync(refDir)) if (/\.(jpg|json)$/.test(f) && !G.views.some(v => `${v.id}.jpg` === f || `${v.id}.json` === f)) { rmSync(join(refDir, f)); console.log(`  dropped the reference ${f}`); }
  const total = readdirSync(refDir).reduce((a, f) => a + statSync(join(refDir, f)).size, 0);
  console.log(`accepted ${accepted.length} references into tools/golden/ (${(total / 1e6).toFixed(1)} MB in all)`);
}

// ---- the lines this branch touches: contact sheets ----
const lines = [];
if (linesBase) {
  const net = JSON.parse(readFileSync(join(root, 'src/data/network/network.json'), 'utf8'));
  const files = [...new Set([...(git('diff', '--name-only', `${linesBase}...HEAD`) ?? '').split('\n'), ...(git('diff', '--name-only', 'HEAD') ?? '').split('\n')].filter(Boolean))];
  if (git('rev-parse', '--verify', '--quiet', linesBase) === null) console.log(`  no ${linesBase} to compare with: no line strips`);
  const ids = new Set();
  for (const f of files) {
    let m;
    if ((m = f.match(/^src\/data\/network\/(?:corridors|tracks)\/([^/]+?)(?:\.[a-z]+)+$/)) && net.corridors[m[1]]) ids.add(m[1]);
    else if ((m = f.match(/^src\/data\/regions\/([^/]+)\//) ?? f.match(/^data\/lines\/([^/_][^/]*)\.json$/))) {
      // a tile set is a line the route builder built (data/lines/<set>.json): the corridors it owns, else one named after it
      const rec = existsSync(join(root, 'data/lines', m[1] + '.json')) ? JSON.parse(readFileSync(join(root, 'data/lines', m[1] + '.json'), 'utf8')) : null;
      const owned = [...(rec?.owns?.corridors ?? []), ...Object.keys(rec?.kept ?? {})].filter(id => net.corridors[id]);
      for (const id of owned.length ? owned : net.corridors[m[1]] ? [m[1]] : []) ids.add(id);
    } else if (/^src\/data\/(world|terrain)\//.test(f)) ids.add('stockport-piccadilly');
  }
  // one way of each line (a line and its twin are the same track)
  const chosen = [];
  for (const id of ids) if (!chosen.includes(net.corridors[id].twin)) chosen.push(id);
  if (chosen.length > maxLines) console.log(`  ${chosen.length} lines touched; strips for the first ${maxLines} (--max-lines): ${chosen.join(', ')}`);
  for (const id of chosen.slice(0, maxLines)) {
    const c = net.corridors[id], st = (c.paths.main ?? Object.values(c.paths)[0]).stations, dir = join(out, 'lines', id);
    console.log(`line strips: ${c.name} (${st[0]} → ${st.at(-1)})`);
    // coarse: a frame a km, or about 25 a view on a longer line (the corridor's track length, from its file)
    let km = 0; try { const cf = JSON.parse(readFileSync(join(root, 'src/data/network/corridors', id + '.json'), 'utf8')), tr = (cf.paths.main ?? Object.values(cf.paths)[0]).track; for (let i = 1; i < tr.length; i++) { const [a, b] = [tr[i - 1], tr[i]], dy = (b[0] - a[0]) * 111.2, dx = (b[1] - a[1]) * 111.2 * Math.cos(a[0] * Math.PI / 180); km += Math.hypot(dx, dy); } } catch {}
    const every = Math.max(1000, Math.ceil(km / 25) * 1000);
    const run = spawnSync(process.execPath, [join(root, 'tools/linestrip.mjs'), '--from', st[0], '--to', st.at(-1), '--every', String(every), '--only', 'sheets', '--out', dir], { cwd: root, stdio: 'inherit', env: process.env });
    const sheets = existsSync(dir) ? readdirSync(dir).filter(f => f.endsWith('.jpg')).sort() : [];
    lines.push({ id, name: c.name, from: st[0], to: st.at(-1), ok: run.status === 0, sheets: sheets.map(f => `lines/${id}/${f}`) });
  }
}

// ---- the report ----
const meta = { made: new Date().toISOString(), commit: git('rev-parse', '--short', 'HEAD'), branch: git('rev-parse', '--abbrev-ref', 'HEAD'), subject: git('log', '-1', '--format=%s'), minutes: +((Date.now() - t0) / 60000).toFixed(1), size: [W, H] };
const counts = Object.fromEntries(Object.keys(STATUS_RANK).map(s => [s, rows.filter(r => r.status === s).length]));
writeFileSync(join(out, 'report.json'), JSON.stringify({ ...meta, counts, accepted, views: rows, lines }, null, 1));
const LABEL = { failed: 'Failed', changed: 'Changed', new: 'New', slight: 'Slight', same: 'Same', missing: 'Not rendered' };
const card = r => {
  const img = (d, cap) => existsSync(join(out, d, `${r.id}.jpg`)) ? `<figure><a href="${d}/${r.id}.jpg"><img src="${d}/${r.id}.jpg" loading="lazy" alt="${esc(cap)}"></a><figcaption>${cap}</figcaption></figure>` : `<figure class="none"><div>no ${cap.toLowerCase()}</div></figure>`;
  const nums = r.change === null ? '' : `<span>${r.share}% of the picture changed</span><span>mean change ${r.change}%</span>`;
  const flags = [r.found === false ? 'moment not found' : '', r.settled === false ? 'world not settled' : '', ...(r.errors ?? []).slice(0, 2).map(e => `page error: ${e}`),
    r.moved ? `taken from elsewhere than its reference: ${r.moved.join(', ')}` : '', r.unstable ? `two shots differ: ${r.twice.share}% of the picture${r.twice.moved.length ? `, ${r.twice.moved.join(', ')}` : ''}` : ''].filter(Boolean);
  return `<article class="${r.status}" id="${r.id}"><header><b class="st">${LABEL[r.status]}</b><h3>${esc(r.title)}</h3><code>${r.id}</code><span class="area">${esc(r.area)}</span>${nums}</header>
${flags.length ? `<p class="flag">${flags.map(esc).join(' · ')}</p>` : ''}<div class="imgs">${img('ref', 'Reference')}${img('current', 'Now')}${img('diff', 'Changed blocks')}</div><p class="meta"><a href="../photocheck/index.html#${r.id}">Real photographs near this view</a> (node tools/photocheck.mjs)</p></article>`;
};
const html = `<!doctype html><html lang="en-GB"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Golden views</title>
<style>${pageTokens()}
body{margin:0;padding:var(--s-4);background:var(--bg);color:var(--ink);font:var(--text)/1.45 var(--display)}
h1{font-size:var(--text-xl);margin:0 0 var(--s-2)} h2{font-size:var(--text-lg);margin:var(--s-5) 0 var(--s-2)} a{color:var(--accent)}
.meta,.area,code{color:var(--soft);font-size:var(--text-sm)} code{font-family:var(--mono)}
.sum{display:flex;flex-wrap:wrap;gap:var(--s-2);margin:var(--s-3) 0;padding:0;list-style:none} .sum li{background:var(--surface);border-radius:var(--r-pill);padding:var(--s-1) var(--s-3)}
article{background:var(--surface);border-radius:var(--r);padding:var(--s-3);margin:0 0 var(--s-3);border-left:4px solid var(--line)}
article.changed,article.failed{border-left-color:var(--accent)} article.same{opacity:.8}
article header{display:flex;flex-wrap:wrap;align-items:baseline;gap:var(--s-1) var(--s-3)} article h3{font-size:var(--text);margin:0}
.st{background:var(--surface-2);border-radius:var(--r-sm);padding:0 var(--s-2);font-size:var(--text-sm)} .changed .st,.failed .st{background:var(--accent);color:var(--accent-ink)}
header span{font-size:var(--text-sm);color:var(--soft)} .flag{color:var(--accent);font-size:var(--text-sm);margin:var(--s-1) 0}
.imgs{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:var(--s-2);margin-top:var(--s-2)}
figure{margin:0} figure img{width:100%;display:block;border-radius:var(--r-sm)} figcaption{font-size:var(--text-xs);color:var(--soft)}
figure.none div{aspect-ratio:16/9;display:grid;place-items:center;background:var(--surface-2);border-radius:var(--r-sm);color:var(--soft);font-size:var(--text-sm)}
.sheets img{width:100%;margin:var(--s-2) 0;border-radius:var(--r-sm)}
</style>
<h1>Golden views</h1>
<p class="meta">${esc(meta.branch)} at ${esc(meta.commit)} (${esc(meta.subject)}) · ${meta.made.slice(0, 16).replace('T', ' ')} UTC · ${meta.minutes} min${accepted.length ? ` · ${accepted.length} taken as the new references` : ''}</p>
<ul class="sum">${Object.entries(counts).filter(([, n]) => n).map(([s, n]) => `<li><a href="#${s}">${n} ${LABEL[s].toLowerCase()}</a></li>`).join('')}</ul>
<p class="meta">A view is compared with its reference block by block (SSIM on the brightness, 8 px blocks at half size). Changed: 5% or more of the picture; slight: a little; a change isn't a fault on its own, only where it isn't meant. Take intended changes with <code>node tools/golden.mjs --accept</code>.</p>
${Object.keys(STATUS_RANK).filter(s => counts[s]).map(s => `<h2 id="${s}">${LABEL[s]} (${counts[s]})</h2>\n${rows.filter(r => r.status === s).map(card).join('\n')}`).join('\n')}
${lines.length ? `<h2 id="lines">Lines this branch changes</h2>${lines.map(l => `<section class="sheets"><h3>${esc(l.name)}</h3>${l.ok ? '' : '<p class="flag">the strip tool failed</p>'}${l.sheets.map(s => `<a href="${s}"><img src="${s}" loading="lazy" alt="${esc(l.name)}"></a>`).join('')}</section>`).join('\n')}` : ''}
</html>`;
writeFileSync(join(out, 'index.html'), html);
console.log(`${Object.entries(counts).filter(([, n]) => n).map(([s, n]) => `${n} ${s}`).join(', ')}; ${join(out, 'index.html')} (${meta.minutes} min)`);
for (const r of rows.filter(r => r.moved)) console.log(`  ${r.id} was taken from elsewhere than its reference: ${r.moved.join(', ')}`);
if (has('twice')) {
  const unstable = rows.filter(r => r.unstable), twice = rows.filter(r => r.twice);
  for (const r of twice) console.log(`  twice ${r.id}: ${r.twice.share}% of the picture, mean ${r.twice.change}%${r.twice.moved.length ? `, ${r.twice.moved.join(', ')}` : ''}${r.unstable ? ' UNSTABLE' : ''}`);
  console.log(unstable.length ? `${unstable.length} of ${twice.length} views differ between two shots: ${unstable.map(r => r.id).join(', ')}` : `all ${twice.length} views shot the same twice`);
  if (unstable.length || twice.length < views.length) process.exitCode = 1;
}
