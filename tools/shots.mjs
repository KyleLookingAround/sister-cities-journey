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
//   concourse walking Piccadilly's concourse to platforms 13 and 14 (phone and desktop)
//   connection  the connection gone (forced): the boards and the notice, on the concourse (phone and desktop)
//   oxford    running in to Manchester Oxford Road on the connection (phone and desktop)
//   bus       the 192's top deck front seat on the A6 (phone and desktop)
//   coach     the line blocked (forced): waiting at the rail replacement coach stop as it pulls in (phone and desktop)
// A moment's `init` sets page flags before it loads (window.__way, __blocked, __miss).
//   passing   another train passing the other way, on the viaduct if one does (else the first that passes), seat on the right
//   rain      rain on the window at speed (weather fixed to Rain)
//   dusk      standing at Levenshulme at dusk;  night  running in to Piccadilly at night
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
  concourse: { only: ['phone', 'desktop'], go: j => { const i = j.steps().findIndex(s => s.kind === 'walk'); j.jumpToStep(i, j.steps()[i].end * 0.16); } },
  connection: { only: ['phone', 'desktop'], init: { miss: true }, go: j => { const i = j.steps().findIndex(s => s.kind === 'walk'); j.jumpToStep(i, j.steps()[i].end * 0.2); setTimeout(() => j.look(-25, 10), 300); } },
  oxford: { only: ['phone', 'desktop'], go: j => { const i = j.steps().length - 1; j.jumpToStep(i, 0); j.jumpToEvent('end', -35); } },
  bus: { only: ['phone', 'desktop'], init: { way: 'bus' }, go: j => { const i = j.steps().findIndex(s => s.kind === 'bus'), e = j.steps()[i].events.find(e => e.kind === 'call' && e.t > 900) ?? j.steps()[i].events[3]; j.jumpToStep(i, e.t - 50); } },
  coach: { only: ['phone', 'desktop'], init: { blocked: true }, go: j => { const i = j.steps().findIndex(s => s.kind === 'bus'), e = j.steps()[i].events[0]; j.jumpToStep(i, e.t - 4); setTimeout(() => j.look(-15, -2), 300); } },
  passing: { only: ['phone', 'desktop'], seat: 'right', go: j => {
    const ms = window.__view.meetings(), m = ms.find(m => m.s > 760 && m.s < 1290) ?? ms[0];
    j.jumpTo(m ? m.t - 0.6 : 200);
    setTimeout(() => { const p = j.snapshot().pax, fwd = Math.abs(p.yaw) < 1.6; j.look((fwd ? -1 : 1) * 62, -6); }, 400);
  } },
  rain: { only: ['phone', 'desktop'], weather: 'rain', go: j => { j.jumpToEvent('call:heaton-chapel', -75); setTimeout(() => { const p = j.snapshot().pax, left = p.v < 0, fwd = Math.abs(p.yaw) < 1.6; j.look((left === fwd ? 1 : -1) * 60, -4); }, 400); } },
  dusk: { only: ['phone', 'desktop'], when: 'dusk', go: j => j.jumpToEvent('call:levenshulme', 8) },
  night: { only: ['phone', 'desktop'], when: 'night', go: j => j.jumpToEvent('end', -25) },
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
  // each set of moments that needs the same start (a forced alteration, a time of day, a weather, a seat, page flags) shares a page
  const setup = m => JSON.stringify({ alter: !!MOMENTS[m].alter, when: MOMENTS[m].when ?? null, weather: MOMENTS[m].weather ?? null, seat: MOMENTS[m].seat ?? null, ...(MOMENTS[m].init ?? {}) });
  for (const key of [...new Set(moments.map(setup))]) {
    const cfg = JSON.parse(key);
    const list = moments.filter(m => setup(m) === key && (!MOMENTS[m].only || MOMENTS[m].only.includes(name)));
    if (!list.length) continue;
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: touch ? 2 : 1, hasTouch: touch, isMobile: touch });
    await ctx.addInitScript(a => {
      window.__seed = 1; if (a.alter) window.__alter = true; if (a.when) window.__when = a.when; if (a.weather) window.__weather = a.weather;
      if (a.way) window.__way = a.way; if (a.blocked) window.__blocked = true; if (a.miss) window.__miss = true;
      try { localStorage.clear(); if (a.seat) localStorage.setItem('twin-towns-prefs-v1', JSON.stringify({ seat: { side: a.seat, aisle: false, facing: 'forward', table: true } })); } catch {}
    }, cfg);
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
      await page.screenshot({ path: join(out, `${name}-${m}.png`), timeout: 180000 });
      console.log(`${name}-${m}.png`);
    }
    await ctx.close();
  }
}
await browser.close(); server.close();
