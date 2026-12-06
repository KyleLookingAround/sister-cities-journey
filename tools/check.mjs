// The browser checks on the built page (dist/), run with: npm run check, or node tools/check.mjs <group>, or
// node tools/check.mjs --shard <i>/<n> for the ith of n shards balanced by time (see MINUTES), and --changed <commit> (or a..b) for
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
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { cpus } from 'node:os';
import { execFileSync } from 'node:child_process';
import { throttle } from './throttle.mjs';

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
// an unloaded 4-core web session), never under 1. Every wait a group gives a timeout (page.waitForFunction and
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
    calibrationMs = Math.round(runs.sort((a, b) => a - b)[1]);
    if (!Number(process.env.CHECK_SLOW)) SLOW = Math.min(8, Math.max(1, calibrationMs / REF_MS));
    console.log(`calibration: the reference scene took ${calibrationMs} ms (${REF_MS} on the reference machine): timeouts x${SLOW.toFixed(2)}`);
  } catch (e) { console.log('calibration: could not run (' + String(e.message || e).split('\n')[0] + '); timeouts as written'); }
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
const SIDE = Number(process.env.CHECK_SIDE) || (cpus().length >= 4 ? 2 : 1);
async function side(...fns) {
  const queue = fns.slice(), errors = [];
  await Promise.all(Array.from({ length: Math.min(SIDE, fns.length) }, async () => { while (queue.length) { try { await queue.shift()(); } catch (e) { errors.push(e); } } }));
  if (errors.length) throw errors[0];
}
const groups = readdirSync(join(root, 'tools/checks')).filter(f => f.endsWith('.mjs')).sort().map(f => f.slice(0, -4));
const unknown = named.filter(g => !groups.includes(g));
if (unknown.length) { console.log(`no check group "${unknown[0]}"; the groups are ${groups.join(', ')}`); process.exit(1); }
// Shards are balanced by each group's minutes on a CI runner, heaviest first onto the lightest shard; a group not
// listed counts as UNLISTED minutes (a new group is often a heavy one, and one counted light can sink a shard: roads did)
// until its measured minutes are added from the Check summary.
// Minutes per group on the reference machine (an unloaded 4-core web session, SLOW 1), as the Check workflow's summary
// measures them (its MINUTES, each group's minutes on a CI runner divided by that runner's SLOW); update from it when
// the shards drift out of balance.
const MINUTES = { aboard: 2.2, camera: 20.3, chain: 0.5, coverage: 0.6, crossing: 0.7, crowd: 0.6, europe: 5.1, junctions: 1.7, layout: 8, 'layout-chrome': 3, 'layout-portrait': 5, life: 2.1, loading: 1, long: 10.3, menus: 5.4, online: 0.4, perf: 16, 'perf-desktop': 16, picker: 7.8, ride: 8.6, roads: 3, fetch: 2, rules: 0.1, slice: 5.2, sound: 0.4, start: 3.5, stream: 8.4, tier0: 4.5, transit: 6.1, 'walk-in': 2.1, whatsnew: 2.5 };
const UNLISTED = 8;
const shardOf = new Map(), load = shard ? Array(shard[1]).fill(0) : [];
if (shard) for (const g of [...groups].sort((a, b) => (MINUTES[b] ?? UNLISTED) - (MINUTES[a] ?? UNLISTED) || a.localeCompare(b))) {
  const i = load.indexOf(Math.min(...load)); shardOf.set(g, i); load[i] += MINUTES[g] ?? UNLISTED;
}
// --changed <commit>: only the groups whose opening comment's "Covers:" line matches a file changed since that commit
// (globs, with @page for what every page loads and @sim for the game), plus ALWAYS, plus any group whose own file
// changed. A group with no Covers line always runs, and so does every group when the harness, the packages or the
// workflow changed, or the commit can't be read (then it's a full run).
const ALWAYS = new Set(['ride']);
const SETS = {
  '@page': ['src/main.ts', 'index.html', 'src/ui/**', 'src/app/**', 'src/render/scene.ts', 'src/render/pick.ts', 'src/render/palette.ts', 'vite.config.ts', 'public/**'],
  '@sim': ['src/sim/**', 'src/data/network/**'],
};
const EVERYTHING = ['tools/check.mjs', 'package.json', 'package-lock.json', '.github/workflows/check.yml', 'tools/build.mjs'];
const glob = g => new RegExp('^' + g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '\0').replace(/\*/g, '[^/]*').replace(/\0/g, '.*') + '$');
let selected = null;
if (since) {
  let files = null;
  try { files = execFileSync('git', ['diff', '--name-only', ...(since.includes('..') ? [since] : [since, 'HEAD'])], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean); } catch { console.log(`--changed: can't read ${since}; running every group`); }
  if (files && !files.some(f => EVERYTHING.includes(f))) {
    selected = new Set(groups.filter(g => {
      if (ALWAYS.has(g) || files.includes(`tools/checks/${g}.mjs`)) return true;
      const line = readFileSync(join(root, 'tools/checks', g + '.mjs'), 'utf8').split('\n').find(l => /^\/\/ Covers:/.test(l));
      if (!line) return true;
      const pats = line.replace(/^\/\/ Covers:/, '').trim().split(/\s+/).flatMap(w => SETS[w] ?? [w]).map(glob);
      return files.some(f => pats.some(p => p.test(f)));
    }));
    console.log(`--changed since ${since.slice(0, 7)}: ${files.length} files; ${selected.size} of ${groups.length} groups (${[...selected].join(', ')})`);
  }
}
const wanted = g => (!selected || selected.has(g)) && (!shard || shardOf.get(g) === shard[0] - 1) && (except ? !named.includes(g) : !named.length || named.includes(g));
const ran = [];
// calibrated before the first group, so every group's limit and waits are stretched alike (rules opens no browser)
if (groups.some(g => wanted(g) && g !== 'rules')) await getBrowser();
for (const g of groups) if (wanted(g)) {
  const t0 = Date.now(); running = g;
  // a group that hangs fails by name after LIMIT (three times its minutes, ten at least) rather than holding the shard
  // until the job's own limit, which reports nothing
  const limit = Math.round(Math.max(10, 3 * (MINUTES[g] ?? UNLISTED)) * 60000 * SLOW);
  let timer; const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error(`it took longer than ${limit / 60000} min`)), limit); });
  try { await Promise.race([late, (await import(pathToFileURL(join(root, 'tools/checks', g + '.mjs')).href)).default({ open, ok, side, root, out, url, SAVE_KEY, scale, get slow() { return SLOW; }, get browser() { return getBrowser(); } })]); }
  catch (e) { const msg = String(e && e.message || e).split('\n')[0].slice(0, 200); ok(`${g}: *`, false, 'the group stopped: ' + msg); }
  finally { clearTimeout(timer); }
  const minutes = (Date.now() - t0) / 60000, mine = results.filter(r => r.group === g);
  ran.push({ group: g, minutes: Math.round(minutes * 100) / 100, passed: mine.filter(r => r.pass).length, failed: mine.filter(r => !r.pass).length });
  console.log(`-- ${g} took ${minutes.toFixed(1)} min`);
}
if (browser) await Promise.race([(await browser).close(), new Promise(r => setTimeout(r, 10000))]);
server.close();
const failed = results.filter(r => !r.pass).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
// what ran, for CI's summary (tools/check-summary.mjs): build/check/results.json, or results-<i>.json for a shard
writeFileSync(join(out, shard ? `results-${shard[0]}.json` : 'results.json'), JSON.stringify({ shard: shard ? shard.join('/') : null, slow: Math.round(SLOW * 100) / 100, calibrationMs, groups: ran, checks: results }, null, 1) + '\n');
process.exit(failed ? 1 : 0);
