// How long the page takes to reach the start screen, and how much it downloads before it, for a set of journeys, on
// a throttled phone-like connection and unthrottled (docs/DESIGN.md, Loading). Serves the built page (dist/) gzipped,
// as GitHub Pages does, and counts every response's bytes on the wire (the elevation tiles from the open data
// registry too) up to the moment the start screen is up, then how much more comes in during the first minute of the
// ride at 16x.
//   node tools/loadtime.mjs                 every journey, both connections
//   node tools/loadtime.mjs --fast          unthrottled only
//   node tools/loadtime.mjs --only plymouth one journey (by a word in its from or to)
//   node tools/loadtime.mjs --dist build/before/dist   another build (to compare)
//   node tools/loadtime.mjs --list          the biggest files before the start screen
//   node tools/loadtime.mjs --again         a returning player: the second visit, with the device's cache
//   node tools/loadtime.mjs --again --next  ... to the journey the first visit fetched ahead (the Daily journey)
//   node tools/loadtime.mjs --ride          also ride a minute at 16x and report what streams in then
//   node tools/loadtime.mjs --h1            served over HTTP/1.1, not HTTP/2 (the default, as GitHub Pages serves it,
//                                           over TLS with a throwaway certificate): over HTTP/1.1 a browser opens 6
//                                           connections a host, so a hundred small files queue and a journey's time is
//                                           overstated (by up to 12 s on Fast 3G, 14 December); before then every
//                                           number was HTTP/1.1's
import { chromium } from 'playwright';
import { throttle as throttleCpu } from './throttle.mjs';
import { createServer } from 'node:http';
import { createSecureServer } from 'node:http2';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { gzipSync } from 'node:zlib';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), dist = join(root, args.includes('--dist') ? args[args.indexOf('--dist') + 1] : 'dist'), only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null, ride = args.includes('--ride');
export const JOURNEYS = [
  ['stockport', 'piccadilly'], ['piccadilly', 'london-euston'], ['london-st-pancras-international', 'paris-gare-du-nord'],
  ['thusis', 'st-moritz'], ['cadolzburg', 'nurnberg-hauptbahnhof'], ['plymouth', 'inverness'],
];
// Chrome DevTools' Fast 3G (as Lighthouse's mobile preset had it): 1.6 Mbit/s down, 750 kbit/s up, 150 ms round trip
// (562.5 ms with DevTools' latency factor), so a phone on a middling signal
export const FAST3G = { offline: false, latency: 562.5, downloadThroughput: 1.6e6 / 8 * 0.9, uploadThroughput: 750e3 / 8 * 0.9 };
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.bin': 'application/octet-stream' };
const ZIP = new Set(['.html', '.js', '.css', '.json', '.svg', '.webmanifest']);

/** The built page served from dist/ under its base path, gzipped where Pages would; returns its address. With h2,
 *  over HTTP/2 with a throwaway self-signed certificate (the browser launched with --ignore-certificate-errors, H2_ARGS). */
export const H2_ARGS = ['--ignore-certificate-errors'];
export async function serve({ h2 = false } = {}) {
  const base = (readFileSync(join(dist, 'index.html'), 'utf8').match(/src="(\/[^"]*?\/)assets\//) || [, '/'])[1], zipped = new Map();
  const handler = (req, res) => {
    try {
      const path = decodeURIComponent(req.url.split('?')[0]);
      if (!path.startsWith(base)) { res.writeHead(404); res.end(); return; }
      let p = join(dist, normalize(path.slice(base.length).replace(/^\/+/, '') || 'index.html'));
      if (existsSync(p) && statSync(p).isDirectory()) p = join(p, 'index.html');
      if (!p.startsWith(dist) || !existsSync(p) || !statSync(p).isFile()) { res.writeHead(404); res.end(); return; }
      const ext = extname(p), gz = ZIP.has(ext) && /gzip/.test(req.headers['accept-encoding'] ?? '');
      let body = readFileSync(p);
      if (gz) { if (!zipped.has(p)) zipped.set(p, gzipSync(body)); body = zipped.get(p); }
      res.writeHead(200, { 'content-type': TYPES[ext] || 'application/octet-stream', ...(gz ? { 'content-encoding': 'gzip' } : {}), 'cache-control': 'no-store' });
      res.end(body);
    } catch { res.writeHead(404); res.end(); }
  };
  let server;
  if (h2) {
    const d = mkdtempSync(join(tmpdir(), 'loadtime-')), key = join(d, 'key.pem'), cert = join(d, 'cert.pem');
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=127.0.0.1'], { stdio: 'ignore' });
    server = createSecureServer({ key: readFileSync(key), cert: readFileSync(cert), allowHTTP1: true }, handler);
  } else server = createServer(handler);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { server, url: `${h2 ? 'https' : 'http'}://127.0.0.1:${server.address().port}${base}` };
}

/** One journey's load: ms to the start screen, bytes and requests before it (and after it, riding, with ride). */
export async function measure(browser, url, [from, to], { throttle = null, rideFor = 0, query = '' } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  await ctx.addInitScript(() => { window.__seed = 1; window.__walkIn = false; window.__markRequests = true; localStorage.setItem('twin-towns-prefs-v1', JSON.stringify({ shadows: false, sharp: false })); });
  const page = await ctx.newPage(), cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable'); await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  if (throttle) await cdp.send('Network.emulateNetworkConditions', throttle);
  // a request is the start's if it was asked for before the page's mark of the start screen (main.ts, mark)
  let failed = 0, marked = false; const reqs = new Map(), big = new Map();
  cdp.on('Network.requestWillBeSent', e => { if (/\/mark-start$/.test(e.request.url)) marked = true; else if (!reqs.has(e.requestId)) reqs.set(e.requestId, { before: !marked, bytes: 0 }); big.set(e.requestId, e.request.url.replace(/^.*\//, '')); });
  cdp.on('Network.loadingFinished', e => { const r = reqs.get(e.requestId); if (r) r.bytes = e.encodedDataLength; });
  cdp.on('Network.loadingFailed', () => { failed++; });
  const tally = before => { let b = 0, n = 0; const sizes = []; for (const [id, r] of reqs) if (r.before === before && r.bytes) { b += r.bytes; n++; sizes.push([r.bytes, big.get(id)]); } return { bytes: b, reqs: n, sizes }; };
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  const t0 = Date.now();
  // (the cache on the device off: a service worker's fetches are another target's, uncounted)
  await page.goto(`${url}?from=${from}&to=${to}&sw=0${query}`, { timeout: 0 });
  const up = await page.waitForFunction(() => document.getElementById('loading')?.classList.contains('gone') && document.querySelector('section.start:not(.gone)'), null, { timeout: 600000, polling: 100 }).then(() => true, () => false);
  // the time from the page's own mark (the polling above can lag behind a busy page)
  const at = await page.evaluate(() => window.__marks?.start ?? null), ms = at ?? Date.now() - t0;
  await page.waitForTimeout(1500);   // the start's last responses in
  const pre = tally(true);
  const out = { from, to, ms, up, bytes: pre.bytes, reqs: pre.reqs, failed, errs: errs.slice(0, 2), biggest: pre.sizes.sort((a, b) => b[0] - a[0]).slice(0, 12) };
  if (rideFor) {
    await page.evaluate(() => { document.querySelector('.start [data-act="start"], .start button.go')?.click(); });
    await page.waitForTimeout(500);
    await page.evaluate(() => { const b = [...document.querySelectorAll('[data-rate]')].find(x => x.getAttribute('data-rate') === '16'); b?.click(); });
    let shown = false; const tEnd = Date.now() + rideFor;
    while (Date.now() < tEnd) { shown ||= await page.evaluate(() => !document.getElementById('loading')?.classList.contains('gone')); await page.waitForTimeout(500); }
    const post = tally(false); out.ride = { bytes: post.bytes, reqs: post.reqs, loadingShown: shown };
  }
  await ctx.close();
  return out;
}

/** A returning player's start: a first visit with the device's cache on (public/sw.js), left on the start screen until
 *  its idle prefetching is done, then the page again; ms to the second start screen and the bytes it still fetched from
 *  the network (not from the cache). With `other`, the second visit is to that journey instead (one prefetched). */
// slow: the check run's SLOW (tools/check.mjs), stretching the waits for the first visit's fetching ahead
// settle: ms to wait for the journeys fetched ahead (over the throttled network, which the machine's slowness doesn't
// change: generous, as it's a wait for state that returns as soon as they're in)
export async function again(browser, url, [from, to], { throttle = null, other = null, settle = 240000, slow = 1 } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  await ctx.addInitScript(() => { window.__seed = 1; window.__walkIn = false; window.__markRequests = true; // (a journey ridden before, so there's always one to fetch ahead: on a day whose Daily journey is this one, the Daily gives none)
    if (!localStorage.getItem('twin-towns-prefs-v1')) localStorage.setItem('twin-towns-prefs-v1', JSON.stringify({ shadows: false, sharp: false, recent: [{ from: 'stockport', to: 'hazel-grove' }] })); });
  const page = await ctx.newPage(), cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable'); await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  if (throttle) await cdp.send('Network.emulateNetworkConditions', throttle);
  const startUp = () => page.waitForFunction(() => document.getElementById('loading')?.classList.contains('gone') && document.querySelector('section.start:not(.gone)'), null, { timeout: 600000, polling: 100 }).then(() => true, () => false);
  await page.goto(`${url}?from=${from}&to=${to}`, { timeout: 0 }); await startUp();
  await page.waitForFunction(other => (other !== 'prefetched' || window.__prefetched?.length) && window.__prefetched && navigator.serviceWorker?.controller, other, { timeout: Math.round(settle * slow), polling: 500 }).catch(() => {});
  // the worker's keeping done: what the caches hold, counted, steady three looks running (at most a minute's looks)
  await page.evaluate(async () => {
    const count = async () => { let n = 0; for (const k of await caches.keys()) n += (await (await caches.open(k)).keys()).length; return n; };
    let last = -1, steady = 0;
    for (let k = 0; k < 120 && steady < 3; k++) { const n = await count(); steady = n === last ? steady + 1 : 0; last = n; await new Promise(r => setTimeout(r, 500)); }
  }).catch(() => {});
  let marked = false, bytes = 0, reqs = 0, cached = 0; const seen = new Map();
  cdp.on('Network.requestWillBeSent', e => { if (/\/mark-start$/.test(e.request.url)) marked = true; else if (!marked) seen.set(e.requestId, false); });
  cdp.on('Network.responseReceived', e => { if (seen.has(e.requestId) && e.response.fromServiceWorker) seen.set(e.requestId, true); });
  cdp.on('Network.loadingFinished', e => { if (!seen.has(e.requestId)) return; if (seen.get(e.requestId)) cached++; else { bytes += e.encodedDataLength; reqs++; } });
  // ('prefetched': the first journey the first visit fetched ahead, the Daily journey or the one before)
  const pre = other === 'prefetched' ? await page.evaluate(() => (window.__prefetched || [])[0]?.split('>') ?? null) : other;
  if (other === 'prefetched' && !pre) { await ctx.close(); return { from, to, up: false, ms: null, bytes: 0, reqs: 0, cached: 0, prefetched: false }; }
  const [f2, t2] = pre ?? [from, to];
  await page.goto(`${url}?from=${f2}&to=${t2}`, { timeout: 0 });
  const up = await startUp(), ms = await page.evaluate(() => window.__marks?.start ?? null);
  await page.waitForTimeout(1500);
  await ctx.close();
  return { from: f2, to: t2, up, ms, bytes, reqs, cached, prefetched: true };
}

const kb = b => `${(b / 1024).toFixed(0)} kB`;
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const h2 = !args.includes('--h1'), { server, url } = await serve({ h2 }), exe = process.env.CHROMIUM_PATH;
  const browser = throttleCpu(await chromium.launch({ ...(exe ? { executablePath: exe } : {}), args: ['--use-gl=swiftshader', '--ignore-gpu-blocklist', ...(h2 ? H2_ARGS : [])] }));
  const nets = args.includes('--fast') ? [['unthrottled', null]] : args.includes('--slow') ? [['Fast 3G', FAST3G]] : [['unthrottled', null], ['Fast 3G', FAST3G]];
  if (args.includes('--again')) {
    for (const j of JOURNEYS.filter(j => !only || j.some(x => x.includes(only)))) for (const [name, t] of nets) {
      const r = await again(browser, url, j, { throttle: t, ...(args.includes('--next') ? { other: 'prefetched' } : {}) });
      console.log(`again: ${[r.from, r.to].join(' → ').padEnd(49)} ${name.padEnd(12)} ${r.up && r.ms ? (r.ms / 1000).toFixed(1).padStart(6) + ' s' : '  never'}  ${kb(r.bytes).padStart(9)} from the network (${r.reqs} req), ${r.cached} from the cache`);
    }
    await browser.close(); server.close(); process.exit(0);
  }
  for (const j of JOURNEYS.filter(j => !only || j.some(x => x.includes(only)))) for (const [name, t] of nets) {
    const r = await measure(browser, url, j, { throttle: t, rideFor: ride ? 60000 : 0 }).catch(e => ({ up: false, ms: 0, bytes: 0, reqs: 0, failed: 0, errs: [String(e.message).split('\n')[0]] }));
    console.log(`${j.join(' → ').padEnd(56)} ${name.padEnd(12)} ${r.up ? (r.ms / 1000).toFixed(1).padStart(6) + ' s' : '  never'}  ${kb(r.bytes).padStart(9)}  ${String(r.reqs).padStart(4)} req${r.failed ? `  ${r.failed} failed` : ''}${r.ride ? `  ride: ${kb(r.ride.bytes)} in ${r.ride.reqs} req${r.ride.loadingShown ? ', LOADING SHOWN' : ''}` : ''}${r.errs.length ? '  ' + r.errs.join(' | ') : ''}`);
    if (args.includes('--list')) for (const [n, u] of r.biggest ?? []) console.log(`      ${kb(n).padStart(9)}  ${u}`);
  }
  await browser.close(); server.close();
}
