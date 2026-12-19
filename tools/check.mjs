// The browser checks on the built page (dist/), run with: npm run check, or node tools/check.mjs <group>, or
// node tools/check.mjs --shard <i>/<n> for the ith of n shards balanced by time (MINUTES in tools/check-plan.mjs), and --changed <commit> (or a..b) for
// only the groups the changes since that commit can break (see COVERS)
// (npm run check also runs the rules, the sim tests and the build first).
// Each file in tools/checks/ is a group named after it: it exports a default async function that gets the helpers below
// and reports through ok(name, pass, info), and its opening comment says what it covers. Add a group by adding a file.
// A group that needs no browser (rules, bot) just doesn't call open().
// dist/ is served over HTTP from here, since a module script won't load from file://, under the base path the build
// used (/ locally, /sister-cities-journey/ in CI, read from dist/index.html). Every page gets the seed in window.__seed, so a
// failure repeats. Exit code 1 if anything fails. Screenshots of failures go to build/check/.
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { cpus } from 'node:os';
import { throttle } from './throttle.mjs';
import { assign, bounded, groups, limits, select, stretch, unitMinutes, units, unitOf } from './check-plan.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), dist = join(root, 'dist'), out = join(root, 'build/check');
mkdirSync(out, { recursive: true });
// the generated data some groups read (coverage), on a runner that only downloaded dist/
if (!existsSync(join(root, 'src/data/coverage.json')) || !existsSync(join(root, 'src/data/whats-new.json'))) (await import('./generate.mjs')).generate();
// --shard i/n runs the ith of n shards (CI runs the groups as parallel jobs this way)
const argv = process.argv.slice(2), shardAt = argv.indexOf('--shard'), shard = shardAt < 0 ? null : argv[shardAt + 1].split('/').map(Number);
const changedAt = argv.indexOf('--changed'), since = changedAt < 0 ? null : argv[changedAt + 1];
const flags = new Set([shardAt, changedAt].filter(i => i >= 0).flatMap(i => [i, i + 1]));
const args = argv.filter((_, i) => !flags.has(i));
const except = args[0] === '--except', named = except ? args.slice(1) : args;
const SAVE_KEY = 'twin-towns-save-v1', PREFS_KEY = 'twin-towns-prefs-v1';
// The groups that measure the look or the cost, or the settings themselves, keep the real settings; every other page a
// group opens draws the cheaper way (open's `real`): the check mode
const REAL = new Set(['perf', 'perf-desktop']);
let running = '';
const REAL_ALL = process.env.CHECK_REAL === '1';   // CHECK_REAL=1: every page with the real settings, to compare
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.map': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
// the base path the page was built for: its assets are under it, so the server mounts dist/ there
const base = (readFileSync(join(dist, 'index.html'), 'utf8').match(/src="(\/[^"]*?\/)assets\//) || [, '/'])[1];
const server = createServer((req, res) => {
  try {
    const path = decodeURIComponent(req.url.split('?')[0]);
    if (!path.startsWith(base)) { res.writeHead(404); res.end(); return; }
    let p = join(dist, normalize(path.slice(base.length).replace(/^\/+/, '') || 'index.html'));
    if (existsSync(p) && statSync(p).isDirectory()) p = join(p, 'index.html');
    if (!p.startsWith(dist) || !existsSync(p) || !statSync(p).isFile()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream' }); res.end(readFileSync(p));
  } catch (e) { res.writeHead(404); res.end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}${base}`;
const exe = process.env.CHROMIUM_PATH;
// one browser, launched on first use (a promise, so two pages opened side by side share it)
// The machine's speed: before the first page, a fixed reference scene (a set amount of script and a fixed mesh drawn in
// software WebGL, calibrate below) is timed, and SLOW is how much longer it took than on the reference machine (REF_MS,
// an unloaded 4-core web session), never under 1; timed again before each unit after the first, the larger of that and
// the start's (stretch, tools/check-plan.mjs), so a runner that slows mid-run gets its stretch. Every wait a group gives a timeout (page.waitForFunction and
// waitForSelector on a page from open, and the group's own limit) is stretched by SLOW, and a group that measures time
// (stream's seconds to the start screen) multiplies its budget by it, so a slow runner gives a slow pass, not a fail.
// What can be counted rather than timed (bytes, requests, steps, draw calls, triangles) never is. CHECK_SLOW=<n> sets
// the factor; CHECK_SLOW=1 for none.
const REF_MS = 900;
let SLOW = Number(process.env.CHECK_SLOW) || 1, calibrationMs = null;
async function calibrate(b) {
  const ctx = await b.newContext({ viewport: { width: 640, height: 400 } }), page = await ctx.newPage();
  try {
    await page.setContent('<canvas width="640" height="400"></canvas>');
    const runs = [];
    for (let k = 0; k < 3; k++) runs.push(await page.evaluate(() => {
      const t0 = performance.now();
      let x = 1; for (let i = 0; i < 2e7; i++) x = (x * 1664525 + 1013904223 + i) % 4294967296;
      const gl = document.querySelector('canvas').getContext('webgl');
      if (gl) {
        const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
        const prog = gl.createProgram();
        gl.attachShader(prog, sh(gl.VERTEX_SHADER, 'attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }'));
        gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, 'precision mediump float; void main() { float v = 0.0; for (int i = 0; i < 24; i++) v += sin(gl_FragCoord.x * 0.01 + float(i)); gl_FragColor = vec4(fract(v), 0.3, 0.6, 1.0); }'));
        gl.linkProgram(prog); gl.useProgram(prog);
        // small triangles scattered over the canvas (about twice its area in all), as a scene's many small parts are
        const n = 60000, pts = new Float32Array(n * 6); let r = 7; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
        for (let i = 0; i < n; i++) { const x = rnd() * 2 - 1, y = rnd() * 2 - 1; for (let k = 0; k < 3; k++) { pts[i * 6 + k * 2] = x + (rnd() - 0.5) * 0.04; pts[i * 6 + k * 2 + 1] = y + (rnd() - 0.5) * 0.04; } }
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, pts, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        const px = new Uint8Array(4);
        for (let f = 0; f < 10; f++) { gl.clear(gl.COLOR_BUFFER_BIT); gl.drawArrays(gl.TRIANGLES, 0, n * 3); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }
      }
      return performance.now() - t0 + (x < 0 ? 1 : 0);
    }));
    const ms = Math.round(runs.sort((a, b) => a - b)[1]);
    if (calibrationMs === null) calibrationMs = ms;
    if (!Number(process.env.CHECK_SLOW)) SLOW = stretch(calibrationMs, ms, REF_MS);
    console.log(`calibration: the reference scene took ${ms} ms${ms !== calibrationMs ? ` (${calibrationMs} at the start)` : ''} (${REF_MS} on the reference machine): timeouts x${SLOW.toFixed(2)}`);
  } catch (e) { console.log('calibration: could not run (' + String(e.message || e).split('\n')[0] + '); timeouts as before'); }
  finally { await ctx.close(); }
}
// stretch a page's waits by SLOW, and by SIDE too (pages side by side share the machine: two loading at once each take
// about twice as long); waitForTimeout (a sleep) also waits for the page to draw a frame for every 100 ms
// asked (window.__frames, counted from open's init script), so on a slow machine a sleep that means "let it draw" lets it
function scale(page) {
  const k = SLOW * SIDE, t = o => o && typeof o === 'object' && o.timeout ? { ...o, timeout: Math.round(o.timeout * k) } : o;
  const wf = page.waitForFunction.bind(page), ws = page.waitForSelector.bind(page), wt = page.waitForTimeout.bind(page);
  page.waitForFunction = (fn, arg, o) => wf(fn, arg, t(o));
  page.waitForSelector = (sel, o) => ws(sel, t(o));
  page.waitForTimeout = async ms => {
    const f0 = await page.evaluate(() => window.__frames ?? -1).catch(() => -1);
    await wt(ms);
    if (f0 >= 0 && ms >= 100) await wf(n => (window.__frames ?? n) >= n, f0 + Math.ceil(ms / 100), { timeout: Math.round(ms * 2 * SLOW) + 5000, polling: 50 }).catch(() => {});
  };
  page.setDefaultTimeout(Math.round(30000 * k));
  // a page that navigates while a check reads it (a reload a group asked for still settling, on a slow runner) loses the
  // read with "Execution context was destroyed": wait for the new page to load and read it once more
  const ev = page.evaluate.bind(page);
  page.evaluate = async (fn, arg) => {
    try { return await ev(fn, arg); }
    catch (e) {
      if (!/Execution context was destroyed|Cannot find context with specified id|navigation/i.test(String(e && e.message))) throw e;
      await page.waitForLoadState('load').catch(() => {});
      return ev(fn, arg);
    }
  };
  return page;
}
// (--expose-gc and precise memory: a group measuring the heap collects first and reads the live heap, not whatever
// garbage this run happens to hold, and unrounded)
const ARGS = ['--use-gl=swiftshader', '--ignore-gpu-blocklist', '--js-flags=--expose-gc', '--enable-precise-memory-info'];
let browser = null; const getBrowser = () => browser || (browser = chromium.launch(exe ? { executablePath: exe, args: ARGS } : { args: ARGS })
  .then(async b => { throttle(b); if (process.env.CHECK_SLOW === undefined || !Number(process.env.CHECK_SLOW)) await calibrate(b); return b; }));
// (CHECK_THROTTLE=<n>: every page's CPU n times slower, tools/throttle.mjs)
const results = []; const ok = (name, pass, info) => { results.push({ group: running, name, pass: !!pass, info: info === undefined ? '' : String(info) }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); };
// (a 429 is a free tile host asking the page to wait: the page asks again, src/render/world.ts, so it's no fault of ours)
const ignorable = m => /fonts\.(googleapis|gstatic)|ERR_TUNNEL|ERR_NAME_NOT_RESOLVED|net::|WebGL|GPU stall|status of 429/.test(m);

// The tiles from the outside hosts (the lines' tiles on Supabase storage, OpenFreeMap's, the elevation tiles) are fetched
// once a run and kept here for every page after, at most EXT_AT_ONCE at a time: the CI shards each loading the same
// tiles for every page otherwise get 429s from the free host, and it's fairer to the hosts. Only whole 200s are kept, up
// to EXT_MAX bytes. CHECK_TILE_CACHE=0 to fetch them as the page would.
const EXTERNAL = /supabase\.co\/storage\/|tiles\.openfreemap\.org|elevation-tiles-prod/, EXT_AT_ONCE = 4, EXT_MAX = 400 * 1024 * 1024;
const extCache = new Map(); let extBytes = 0, extActive = 0; const extWaiting = [];
const extAcquire = () => extActive < EXT_AT_ONCE ? (extActive++, Promise.resolve()) : new Promise(r => extWaiting.push(r));
const extRelease = () => { const next = extWaiting.shift(); if (next) next(); else extActive--; };
async function cacheExternal(ctx) {
  if (process.env.CHECK_TILE_CACHE === '0') return;
  await ctx.route(EXTERNAL, async route => {
    const req = route.request(), u = req.url();
    if (req.method() !== 'GET') return route.fallback();
    let hit = extCache.get(u);
    if (!hit) {
      hit = (async () => { await extAcquire(); try { const r = await route.fetch(); return { status: r.status(), headers: r.headers(), body: await r.body() }; } finally { extRelease(); } })();
      extCache.set(u, hit);
    }
    try {
      const r = await hit;
      if (r.status !== 200 || extBytes + r.body.length > EXT_MAX) extCache.delete(u); else if (!r.kept) { r.kept = true; extBytes += r.body.length; }
      await route.fulfill({ status: r.status, headers: r.headers, body: r.body });
    } catch { extCache.delete(u); await route.abort('failed').catch(() => {}); }
  });
}

// open the built page at a viewport. seed: the game's seed; save: a save's JSON text put in localStorage first; touch: a phone;
// real: the player's real settings rather than the check mode (REAL's groups always); walkIn: start at the station's
// entrance (the walk in) rather than on the platform; date: the day (window.__date), late November unless given, null
// for the journey's own (the best time to visit, or the season chosen);
// steady: the most milliseconds one frame may count for. A software-rendered page under load can take over a second a
// frame, and the view eases by the real time between frames, so one slow frame finishes an ease that a check wants to
// watch. With steady, each frame's time (requestAnimationFrame's argument, also window.__frameT) moves on by at most that
// much, so an ease takes the same number of frames however slow the machine; the page simply runs slower. Wait on what a
// check needs with page.waitForFunction rather than a fixed delay.
async function open(vp = { width: 1280, height: 800 }, { save = null, touch = false, seed = 1, dsf = touch ? 2 : 1, steady = 0, real = REAL_ALL || REAL.has(running), walkIn = false, date = '2026-11-28' } = {}) {
  const b = await getBrowser();
  const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: dsf, hasTouch: touch, isMobile: touch });
  await cacheExternal(ctx);
  // the journey starts on the platform unless a check asks for the walk in through the station (the walk-in group);
  // every page on one fixed day (late November) unless a check asks for the season's (date: null) or another
  await ctx.addInitScript(([seed, walkIn, date]) => { window.__seed = seed; window.__walkIn = walkIn; if (date) window.__date = date; }, [seed, walkIn, date]);
  // frames drawn, for scale's waitForTimeout
  await ctx.addInitScript(() => { window.__frames = 0; const tick = () => { window.__frames++; requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
  // the check mode: no shadows, and one pixel per CSS pixel (the player's own settings, as Low sets them but for the
  // figures), set once per tab before the page reads them, so a group that changes the settings keeps its change
  if (!real) await ctx.addInitScript(k => {
    if (sessionStorage.getItem('checkMode')) return;
    let p = {}; try { p = JSON.parse(localStorage.getItem(k) || '{}') || {}; } catch { /* the defaults */ }
    localStorage.setItem(k, JSON.stringify({ ...p, shadows: false, sharp: false })); sessionStorage.setItem('checkMode', '1');
  }, PREFS_KEY);
  if (steady) await ctx.addInitScript(step => {
    const raf = window.requestAnimationFrame.bind(window); let last = -1;
    window.requestAnimationFrame = cb => raf(now => {
      if (last !== now) { window.__frameT = last < 0 ? now : Math.min(now, window.__frameT + step); last = now; }
      cb(window.__frameT);
    });
  }, steady);
  if (save) await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, s); sessionStorage.setItem('seeded', '1'); } }, [SAVE_KEY, save]);
  const page = scale(await ctx.newPage()); const errs = [];
  page.on('pageerror', e => errs.push(e.message)); page.on('console', c => { if (c.type() === 'error' && !ignorable(c.text())) errs.push(c.text()); });
  await page.goto(url);
  await page.waitForSelector('html[data-sim="ready"]', { timeout: 15000 }).catch(() => {});
  return { ctx, page, errs };
}

// side(...fns): run a group's independent pages side by side, each fn an async block that opens and closes its own
// page; as many at once as the runner has cores for (two from four cores, CHECK_SIDE to set it), in order otherwise.
// A failure in one still lets the others finish before it's thrown.
// A group run as part k of n (tools/check-plan.mjs, PARTS) runs only every nth of them, from the kth.
const SIDE = Number(process.env.CHECK_SIDE) || (cpus().length >= 4 ? 2 : 1);
let part = [1, 1];
// side.all(...fns) runs every one of them whatever the part (a group that shares itself out by `part` on its own).
async function sideBy(queue) {
  const errors = [];
  await Promise.all(Array.from({ length: Math.min(SIDE, queue.length) }, async () => { while (queue.length) { try { await queue.shift()(); } catch (e) { errors.push(e); } } }));
  if (errors.length) throw errors[0];
}
async function side(...fns) { const [k, n] = part; return sideBy(fns.filter((_, i) => i % n === k - 1)); }
side.all = (...fns) => sideBy(fns.slice());
const unknown = named.filter(g => !groups.includes(g.split('#')[0]));
if (unknown.length) { console.log(`no check group "${unknown[0]}"; the groups are ${groups.join(', ')}`); process.exit(1); }
// --changed <commit>: only the groups those changes can break (tools/check-plan.mjs, from each group's Covers: line)
let selected = null;
if (since) { const s = select(since); selected = s.selected; console.log(`--changed since ${since.slice(0, 7)}: ${s.why}${selected ? `; ${selected.size} of ${groups.length} groups (${[...selected].join(', ')})` : ''}`); }
// the groups this run could run, then --shard i/n: the ith of n shares of them, balanced by minutes (tools/check-plan.mjs)
// (a heavy group's parts are shared out as units of their own on CI; run by hand, a group runs whole: `camera#2` runs one part)
const candidates = groups.filter(g => (!selected || selected.has(g)) && (except ? !named.includes(g.split('#')[0]) : !named.length || named.some(n => n.split('#')[0] === g)));
const all = shard ? units(candidates) : candidates.flatMap(g => named.filter(n => n.startsWith(g + '#')).length ? named.filter(n => n.startsWith(g + '#')) : [g]);
const shardOf = shard ? assign(all, shard[1]) : null;
const wanted = u => !shard || shardOf.get(u) === shard[0] - 1;
const ran = [];
// calibrated before the first group, so every group's limit and waits are stretched alike (rules opens no browser)
if (all.some(u => wanted(u) && u !== 'rules')) await getBrowser();
// A unit with a failure runs once more at once (CHECK_RETRY=0 for none): if it then passes, it's flaky, not failed (the
// run is green and the summary names it, with what failed the first time, build/check/results*.json `flaky`); if it
// fails again, its second try's failures stand.
const RETRY = process.env.CHECK_RETRY === '0' ? 0 : 1, flaky = [], slowed = [];
// A second try is stopped before the job is (CHECK_DEADLINE, epoch ms, set by CI's shard job from its own limit; none by
// hand), with DEADLINE_SPARE for the results and the summary: a retried roads part once ran a shard past its 75 minutes,
// so the job was cancelled and nothing it had found was reported (18 December). And it isn't begun at all with less time
// left than its usual minutes on this machine and a fifth again (unitMinutes, stretched by SLOW, RETRY_ROOM): measured
// against its stop-at limit, a stream part with 35 minutes left wasn't given a try it takes 7 in; against twice its
// usual, a roads part with 39 left wasn't given one it takes 24 in (19 December).
const DEADLINE = Number(process.env.CHECK_DEADLINE) || Infinity, DEADLINE_SPARE = 3 * 60000, RETRY_ROOM = 1.2;
async function attempt(u, g, k, n, until = Infinity) {
  running = g; part = [k, n];
  // (limits: slow past soft, stopped at hard, tools/check-plan.mjs). A stopped group's page goes on in the background:
  // its checks stop counting once the attempt is over, so nothing from it lands on the next try's results
  let live = true; const mine = (name, pass, info) => { if (live) ok(name, pass, info); else console.log(`(after the limit, not counted) ${pass ? 'PASS' : 'FAIL'}  ${name}`); };
  // (a second try is stopped by the job's deadline too, `until` ms from now)
  const full = limits(g, n, SLOW), lim = { soft: Math.min(full.soft, until), hard: Math.min(full.hard, until) };
  try { return await bounded(async () => (await import(pathToFileURL(join(root, 'tools/checks', g + '.mjs')).href)).default({ open, ok: mine, side, root, out, url, SAVE_KEY, scale, first: k === 1, part: [k, n], get slow() { return SLOW; }, get browser() { return getBrowser(); } }), lim); }
  catch (e) { const msg = String(e && e.message || e).split('\n')[0].slice(0, 200); ok(`${g}${n > 1 ? ` (part ${k} of ${n})` : ''}: *`, false, 'the group stopped: ' + msg); return null; }
  finally { live = false; }
}
for (const u of all) if (wanted(u)) {
  const [g, k, n] = u.includes('#') ? unitOf(u) : [u, 1, 1];
  // timed again before each unit after the first: a runner that slows mid-run (a noisy neighbour) gets its stretch, never
  // less than at the start (stretch, tools/check-plan.mjs)
  if (browser && ran.length && !Number(process.env.CHECK_SLOW)) await calibrate(await browser);
  const t0 = Date.now(); let from = results.length, tries = 1;
  let done = await attempt(u, g, k, n);
  let failedFirst = results.slice(from).filter(r => !r.pass);
  const left = DEADLINE - Date.now() - DEADLINE_SPARE, need = RETRY_ROOM * unitMinutes(u) * SLOW * 60000;
  if (failedFirst.length && RETRY && need > left) console.log(`-- ${u}: ${failedFirst.length} failed; no second try, too little of the job's time left (${(left / 60000).toFixed(1)} min, a try usually takes ${(need / RETRY_ROOM / 60000).toFixed(1)})`);
  else if (failedFirst.length && RETRY) {
    console.log(`-- ${u}: ${failedFirst.length} failed; running it once more`);
    results.splice(from);
    from = results.length; tries = 2;
    done = await attempt(u, g, k, n, left);
    if (results.slice(from).every(r => r.pass)) flaky.push({ group: g, ...(n > 1 ? { part: `${k}/${n}` } : {}), failed: failedFirst.map(r => ({ name: r.name, info: r.info.slice(0, 300) })) });
  }
  const minutes = (Date.now() - t0) / 60000, mine = results.slice(from);
  // finished past its soft limit with every check passed: slow, a warning, not a failure
  const late = done?.late && mine.every(r => r.pass) ? { group: g, ...(n > 1 ? { part: `${k}/${n}` } : {}), minutes: Math.round(done.ms / 600) / 100, limit: Math.round(limits(g, n, SLOW).soft / 600) / 100, slow: Math.round(SLOW * 100) / 100, checks: mine.length } : null;
  if (late) slowed.push(late);
  ran.push({ group: g, ...(n > 1 ? { part: `${k}/${n}` } : {}), minutes: Math.round(minutes * 100) / 100, passed: mine.filter(r => r.pass).length, failed: mine.filter(r => !r.pass).length, slow: Math.round(SLOW * 100) / 100, ...(tries > 1 ? { tries, flaky: mine.every(r => r.pass) } : {}), ...(late ? { late: true } : {}) });
  console.log(`-- ${u} took ${minutes.toFixed(1)} min${late ? `, slow: past its ${late.limit} min, every check passed` : ''}${tries > 1 ? (mine.every(r => r.pass) ? ', flaky: passed on its second try' : ', failed twice') : ''}`);
}
if (browser) await Promise.race([(await browser).close(), new Promise(r => setTimeout(r, 10000))]);
server.close();
const failed = results.filter(r => !r.pass).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
// what ran, for CI's summary (tools/check-summary.mjs): build/check/results.json, or results-<i>.json for a shard
writeFileSync(join(out, shard ? `results-${shard[0]}.json` : 'results.json'), JSON.stringify({ shard: shard ? shard.join('/') : null, slow: Math.round(SLOW * 100) / 100, calibrationMs, groups: ran, flaky, late: slowed, checks: results }, null, 1) + '\n');
process.exit(failed ? 1 : 0);
