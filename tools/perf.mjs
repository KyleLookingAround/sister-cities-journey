// What the frame costs at the journey's heaviest moments: node tools/perf.mjs [moment ...] [--rows n] [--json file].
// --shots dir also saves a screenshot of each moment there (<size>-<moment>.png), to see what the figures are of.
// Builds nothing; run npm run build first. Serves dist/ and opens the page as a phone on Low (390x844) and a desktop on
// High (1440x900, with shadows), seed 1, jumps to each moment (as tools/shots.mjs does), waits for the world round the
// camera, then prints the renderer's draw calls and triangles and, from window.__view.perf (src/render/perf.ts), the
// parts of the scene that cost the most (top-level group / mesh name: meshes, calls, triangles), the shadow pass apart.
// MOMENTS is shared with the perf check group (tools/checks/perf.mjs). Uses CHROMIUM_PATH when set, and SwiftShader.
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The moments measured: how to get there in the page (j is window.__journey), and page flags to set first. */
export const MOMENTS = {
  'crowd-arrive': { go: j => j.jumpToEvent('arrive', 7) },
  'stk-seat4': { go: j => { j.jumpToEvent('board', 30); setTimeout(() => { const s = j.snapshot(), p = s.pax, fwd = Math.abs(p.yaw) < 1.6, want = (s.doorSide ?? 'left') === 'left'; j.look((want === fwd ? 1 : -1) * 72, -4); }, 400); } },
  'stk-canopy': { go: j => { j.jumpToEvent('arrive', -60); window.__view.pose([53.404956, -2.163353, 2.5], [53.405719, -2.163496, 3.0]); } },
  viaduct: { go: j => { const e = j.events().find(e => /mersey/i.test(e.name)) ?? j.events().find(e => /viaduct/i.test(e.id) && e.kind === 'feature'); j.jumpTo(e ? e.t : 200); } },
  'crowd-heaton': { go: j => { j.jumpToEvent('call:heaton-chapel', 5.5); setTimeout(() => { const s = j.snapshot(), p = s.pax, fwd = Math.abs(p.yaw) < 1.6, want = (s.doorSide ?? 'left') === 'left'; j.look((want === fwd ? 1 : -1) * 48, -8); }, 400); } },
  levenshulme: { go: j => j.jumpToEvent('call:levenshulme', 8) },
  // the culture packs' decals at their densest: Heaton Chapel cutting's walls and its bridge ahead, and Stockport's subway
  'decals-cutting': { go: j => { j.jumpToEvent('call:heaton-chapel', -30); window.__view.pose([53.424794, -2.178393, 2.6], [53.425351, -2.178848, 4]); } },
  'decals-subway': { go: j => { j.jumpToEvent('arrive', -60); window.__view.pose([53.405531, -2.163255, -2.0], [53.405675, -2.162833, -2.1]); } },
  'look-forward': { go: j => { j.jumpToEvent('call:heaton-chapel', -70); setTimeout(() => j.eyes.preset('forward'), 400); } },
  'crowd-full': { go: j => { j.jumpToEvent('end', -60); setTimeout(() => { const p = j.snapshot().pax, left = p.v < 0, fwd = Math.abs(p.yaw) < 1.6; j.look((left === fwd ? -1 : 1) * 22, -9); }, 400); } },
  approach: { go: j => j.jumpToEvent('end', -45) },
  voyager: { go: j => { j.choose('crosscountry-bristol'); j.begin(false); j.pause(true); j.jumpToEvent('arrive', -6); } },
  concourse: { go: j => { const i = j.steps().findIndex(s => s.kind === 'walk'); j.jumpToStep(i, j.steps()[i].end * 0.16); } },
  // the walk in through the station at the start (src/sim/walkin.ts): down Stockport's subway, across Piccadilly's concourse
  'walk-in-subway': { init: { walkIn: true }, go: j => j.jumpTo(j.walkIn().tPlatform * 0.45) },
  'walk-in-concourse': { init: { walkIn: true, from: 'piccadilly', to: 'oxford-road' }, go: j => j.jumpTo(j.walkIn().tPlatform * 0.15) },
  // the Albula line: the spirals above Bergün looking ahead, mountains all round (the far terrain and far trees)
  albula: { init: { from: 'thusis', to: 'st-moritz' }, go: j => { const e = j.events().find(e => e.kind === 'feature' && /rugnux-viadukt/i.test(e.name ?? e.id)); j.jumpTo(e ? e.t - 10 : j.duration * 0.6); setTimeout(() => j.eyes.preset('forward'), 400); } },
  // a skeleton line drawn by rule (tier 0): Stockport to Hazel Grove as the skeleton import would give it, flat (no
  // heights fetched, so the figures don't hang on the network), running past Davenport's town looking out
  tier0: { init: { from: 'stockport', to: 'hazel-grove', tier: 0, dem: 0, osm: 0 }, go: j => j.jumpToEvent('call:davenport', -40) },
  // the same with the map's real buildings, streets and land from OpenFreeMap (when the network allows; the rule-made
  // towns otherwise), and a journey from the tiled line onto the same line treated as a skeleton one
  'tier0-osm': { init: { from: 'stockport', to: 'hazel-grove', tier: 0, dem: 0 }, go: j => j.jumpToEvent('call:davenport', -40) },
  'tier0-mixed': { init: { from: 'stockport', to: 'hazel-grove', tier0: 'stockport-hazel-grove', dem: 0, osm: 0 }, go: j => j.jumpToEvent('call:davenport', -40) },
  bus: { init: { way: 'bus' }, go: j => { const i = j.steps().findIndex(s => s.kind === 'bus'), e = j.steps()[i].events.find(e => e.kind === 'call' && e.t > 900) ?? j.steps()[i].events[3]; j.jumpToStep(i, e.t - 50); } },
};
/** The two ways the page is measured: a phone on Low, a desktop on High with its shadows. */
export const SIZES = [
  { name: 'phone-low', viewport: { width: 390, height: 844 }, touch: true, quality: 'low' },
  { name: 'desktop-high', viewport: { width: 1440, height: 900 }, touch: false, quality: 'high' },
];

/** Wait till the world round the camera has loaded everything it wants there (nothing pending, three looks running,
 *  the tile count steady), at most `max` ms. A slow machine streams slowly: a steady count alone can stop too soon. */
// (max is on the reference machine: a check run passes its SLOW, tools/check.mjs, so a slow one waits as long as it takes)
export async function settle(page, max = 90000, slow = 1) {
  const t0 = Date.now(); max *= slow; let last = -1, steady = 0;
  while (Date.now() - t0 < max) {
    // the world's tiles, and a long leg's sections of track (src/render/line/line.ts) still to build
    const w = await page.evaluate(() => { const s = window.__view?.stats()?.world; return s ? { ...s, pending: (s.pending ?? 0) + (window.__lineWaiting ?? 0) } : null; }).catch(() => null);
    const n = w?.tiles ?? 0;
    steady = n === last && !w?.pending ? steady + 1 : 0; last = n;
    if (steady >= 3) break;
    await page.waitForTimeout(700);
  }
}
/** Go to a moment in an open page and measure it once the world has settled. */
export async function measure(page, name, slow = 1) {
  const mo = MOMENTS[name];
  await page.evaluate(go => { const j = window.__journey; window.__view?.pose?.(null); j.outside(false); j.begin(false); j.pause(true); (0, eval)(`(${go})`)(j); }, mo.go.toString());
  await page.waitForTimeout(600); await settle(page, 90000, slow); await page.waitForTimeout(1500);
  return page.evaluate(() => window.__view.perf());
}

const main = fileURLToPath(import.meta.url) === process.argv[1];
if (main) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..'), dist = join(root, 'dist');
  const argv = process.argv.slice(2);
  const opt = k => { const i = argv.indexOf(k); if (i < 0) return null; const v = argv[i + 1]; argv.splice(i, 2); return v; };
  const nRows = Number(opt('--rows') ?? 8), jsonOut = opt('--json'), onlySize = opt('--size'), shots = opt('--shots');
  if (shots) mkdirSync(shots, { recursive: true });
  const moments = argv.length ? argv.filter(m => MOMENTS[m]) : Object.keys(MOMENTS);
  const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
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
  const all = {};
  for (const size of SIZES.filter(s => !onlySize || s.name === onlySize)) {
    const setup = m => JSON.stringify(MOMENTS[m].init ?? {});
    for (const key of [...new Set(moments.map(setup))]) {
      const init = JSON.parse(key);
      const ctx = await browser.newContext({ viewport: size.viewport, deviceScaleFactor: size.touch ? 2 : 1, hasTouch: size.touch, isMobile: size.touch });
      await ctx.addInitScript(a => { window.__seed = 1; window.__date = '2026-11-28'; window.__walkIn = !!a.walkIn; if (a.way) window.__way = a.way; if (a.from) window.__from = a.from; if (a.to) window.__to = a.to; if (a.tier !== undefined) window.__tier = a.tier; if (a.dem !== undefined) window.__dem = a.dem; if (a.osm !== undefined) window.__osm = a.osm; if (a.tier0) window.__tier0 = a.tier0; try { localStorage.clear(); localStorage.setItem('twin-towns-prefs-v1', JSON.stringify({ quality: a.quality })); } catch {} }, { ...init, quality: size.quality });
      const page = await ctx.newPage();
      page.on('pageerror', e => console.log(`  page error: ${e.message}`));
      await page.goto(url);
      await page.waitForSelector('html[data-sim="ready"]', { timeout: 30000 }).catch(() => console.log('  not ready in 30 s'));
      await page.evaluate(() => window.__view?.ready).catch(() => {});
      for (const m of moments.filter(m => setup(m) === key)) {
        const r = await measure(page, m);
        all[`${size.name} ${m}`] = r;
        if (shots) await page.screenshot({ path: join(shots, `${size.name}-${m}.png`), timeout: 180000 });
        console.log(`\n${size.name} ${m}: calls ${r.info.calls} triangles ${r.info.triangles}  (walked ${r.calls} / ${r.triangles}; shadow ${r.shadow.calls} / ${r.shadow.triangles})`);
        for (const row of r.rows.slice(0, nRows)) console.log(`  ${row.key.padEnd(34)} ${String(row.meshes).padStart(5)} meshes ${String(row.calls).padStart(5)} calls ${String(row.triangles).padStart(9)} tris`);
      }
      await ctx.close();
    }
  }
  if (jsonOut) writeFileSync(jsonOut, JSON.stringify(all, null, 1));
  await browser.close(); server.close();
}
