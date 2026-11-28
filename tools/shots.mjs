// Screenshots of the built page for a human to look at: node tools/shots.mjs [moment ...] [--size name ...]. Builds
// nothing; run npm run build first. Serves dist/ and writes build/shots/<size>-<moment>.png at phone portrait (390x844),
// phone landscape (844x390), 320 px wide (320x640), tablet (820x1180) and desktop (1440x900), seed 1, at moments of the
// journey (window.__journey jumps there and holds the clock, then the shot waits for the world round the camera):
//   start     the start screen over the platform, with the departures
//   platform  on Stockport's platform as the train runs in
//   alter     a platform alteration announced (forced), on the board and the notice
//   viaduct   seated over the Mersey on Stockport Viaduct, looking out and down into the valley
//   heaton    standing at Heaton Chapel, doors open
//   levenshulme  standing at Levenshulme
//   approach  running in to Manchester Piccadilly
//   arrived   the arrival card
//   pendolino, voyager  the Avanti and CrossCountry trains running in (phone and desktop)
//   inside    seated, looking back down the car (phone and desktop)
// Uses CHROMIUM_PATH when set, and SwiftShader for WebGL.
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), dist = join(root, 'dist'), out = join(root, 'build/shots');
mkdirSync(out, { recursive: true });
const argv = process.argv.slice(2), sizesAsked = [];
for (let k = argv.indexOf('--size'); k >= 0; k = argv.indexOf('--size')) { sizesAsked.push(argv[k + 1]); argv.splice(k, 2); }
const SIZES = [['phone', 390, 844, true], ['phone-landscape', 844, 390, true], ['phone-320', 320, 640, true], ['tablet', 820, 1180, true], ['desktop', 1440, 900, false]]
  .filter(s => !sizesAsked.length || sizesAsked.includes(s[0]));
// each moment: how to get there (in the page), and whether it needs the platform alteration forced
const SHARED = process.env.SHOTS_SHARED === '1';
const MOMENTS = {
  start: { go: 'start' },
  platform: { go: j => j.jumpToEvent('arrive', -16) },
  alter: { alter: true, go: j => { j.jumpTo((j.alteration?.t ?? 10) + 4); } },
  viaduct: { go: j => {
    // over the Mersey, mid-viaduct: turned to the window and looking down past the parapet into the valley
    const e = j.events().find(e => /mersey/i.test(e.name)) ?? j.events().find(e => /viaduct/i.test(e.id) && e.kind === 'feature');
    j.jumpTo(e ? e.t : 200);
    setTimeout(() => { const p = j.snapshot().pax, left = p.v < 0, fwd = Math.abs(p.yaw) < 1.6; j.look((left === fwd ? 1 : -1) * 78, -22); }, 400);
  } },
  heaton: { go: j => j.jumpToEvent('call:heaton-chapel', 8) },
  levenshulme: { go: j => j.jumpToEvent('call:levenshulme', 8) },
  approach: { go: j => j.jumpToEvent('end', -45) },
  arrived: { go: j => j.jumpTo(j.duration + 3), wait: 2500 },
  inside: { only: ['phone', 'desktop'], go: j => { j.jumpToEvent('call:heaton-chapel', -70); setTimeout(() => { const p = j.snapshot().pax, left = p.v < 0, fwd = Math.abs(p.yaw) < 1.6; j.look((left === fwd ? -1 : 1) * 80, -14); }, 400); } },
  pendolino: { only: ['phone', 'desktop'], go: j => { j.choose('avanti-euston'); j.begin(false); j.pause(true); j.jumpToEvent('arrive', -6); } },
  voyager: { only: ['phone', 'desktop'], go: j => { j.choose('crosscountry-bristol'); j.begin(false); j.pause(true); j.jumpToEvent('arrive', -6); } },
};
const moments = argv.length ? argv.filter(m => MOMENTS[m]) : Object.keys(MOMENTS);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.txt': 'text/plain', '.png': 'image/png' };
const base = (readFileSync(join(dist, 'index.html'), 'utf8').match(/src="(\/[^"]*?\/)assets\//) || [, '/'])[1];
const server = createServer((req, res) => {
  try {
    const path = decodeURIComponent(req.url.split('?')[0]);
    if (!path.startsWith(base)) { res.writeHead(404); res.end(); return; }
    const p = join(dist, normalize(path.slice(base.length).replace(/^\/+/, '') || 'index.html'));
    if (!p.startsWith(dist) || !existsSync(p) || !statSync(p).isFile()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream' }); res.end(readFileSync(p));
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}${base}`;
const exe = process.env.CHROMIUM_PATH;
const browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), args: ['--use-gl=swiftshader', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });

/** Wait till the world round the camera has stopped loading (its tile count steady), at most `max` ms. */
async function settle(page, max = 20000) {
  const t0 = Date.now(); let last = -1, steady = 0;
  while (Date.now() - t0 < max) {
    const n = await page.evaluate(() => window.__view?.stats()?.world?.tiles ?? 0).catch(() => 0);
    steady = n === last ? steady + 1 : 0; last = n;
    if (steady >= 3) break;
    await page.waitForTimeout(700);
  }
}

for (const [name, w, h, touch] of SIZES) {
  for (const alter of [false, true]) {
    const list = moments.filter(m => !!MOMENTS[m].alter === alter && (!MOMENTS[m].only || MOMENTS[m].only.includes(name)));
    if (!list.length) continue;
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: touch ? 2 : 1, hasTouch: touch, isMobile: touch });
    // SHOTS_SHARED=1: the page in With others mode, signed out (it makes no request then), shots named shared-*
    await ctx.addInitScript(([a, sh]) => { window.__seed = 1; if (a) window.__alter = true; try { localStorage.clear(); if (sh) localStorage.setItem('twin-towns-mode-v1', '"shared"'); } catch {} }, [alter, SHARED]);
    const page = await ctx.newPage();
    page.on('pageerror', e => console.log(`  page error (${name}): ${e.message}`));
    await page.goto(url);
    await page.waitForSelector('html[data-sim="ready"]', { timeout: 30000 }).catch(() => console.log('  not ready in 30 s'));
    await page.evaluate(() => window.__view?.ready).catch(() => {});
    for (const m of list) {
      const mo = MOMENTS[m];
      if (mo.go === 'start') { await settle(page); await page.waitForTimeout(1200); }
      else {
        await page.evaluate(go => { const j = window.__journey; j.begin(false); j.pause(true); (0, eval)(`(${go})`)(j); }, mo.go.toString());
        await page.waitForTimeout(600); await settle(page); await page.waitForTimeout(mo.wait ?? 1500);
      }
      await page.screenshot({ path: join(out, `${SHARED ? 'shared-' : ''}${name}-${m}.png`) });
      console.log(`${SHARED ? 'shared-' : ''}${name}-${m}.png`);
    }
    await ctx.close();
  }
}
await browser.close(); server.close();
