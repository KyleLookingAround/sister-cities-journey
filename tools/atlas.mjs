// The decal atlas as painted for a journey, for a human to look at: node tools/atlas.mjs [from to ...] [--low]. Builds
// nothing; run npm run build first. Serves dist/, opens each journey (seed 1, the route's date), waits for the line and
// writes the atlas canvas (src/render/art/decals.ts: every poster, piece of graffiti, mural and sign painted for it) to
// build/atlas/<from>-<to>.png, printing how full it is. Pairs default to Stockport to Piccadilly, Cadolzburg to
// Nuremberg, Béziers to Agde and Thusis to St. Moritz. Uses CHROMIUM_PATH when set; ATLAS_DIST serves another build,
// ATLAS_OUT writes elsewhere.
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), dist = process.env.ATLAS_DIST ?? join(root, 'dist'), out = process.env.ATLAS_OUT ?? join(root, 'build/atlas');
mkdirSync(out, { recursive: true });
const argv = process.argv.slice(2), low = argv.includes('--low'), args = argv.filter(a => !a.startsWith('--'));
const pairs = [];
for (let i = 0; i + 1 < args.length; i += 2) pairs.push([args[i], args[i + 1]]);
if (!pairs.length) pairs.push(['stockport', 'piccadilly'], ['cadolzburg', 'nurnberg-hauptbahnhof'], ['beziers', 'agde'], ['thusis', 'st-moritz']);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.txt': 'text/plain', '.png': 'image/png', '.woff2': 'font/woff2' };
const base = (readFileSync(join(dist, 'index.html'), 'utf8').match(/src="(\/[^"]*?\/)assets\//) || [, '/'])[1];
const server = createServer((req, res) => {
  try {
    const path = decodeURIComponent(req.url.split('?')[0]);
    const p = join(dist, normalize(path.slice(base.length).replace(/^\/+/, '') || 'index.html'));
    if (!path.startsWith(base) || !p.startsWith(dist) || !existsSync(p) || !statSync(p).isFile()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream' }); res.end(readFileSync(p));
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const exe = process.env.CHROMIUM_PATH;
const browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), args: ['--use-gl=swiftshader', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
for (const [from, to] of pairs) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(a => { window.__seed = 1; window.__from = a.from; window.__to = a.to; window.__date = '2026-11-28'; try { localStorage.clear(); if (a.low) localStorage.setItem('twin-towns-prefs-v1', JSON.stringify({ quality: 'low' })); } catch {} }, { from, to, low });
  const page = await ctx.newPage();
  page.on('pageerror', e => console.log(`  page error: ${e.message}`));
  await page.goto(`http://127.0.0.1:${server.address().port}${base}`);
  await page.waitForSelector('html[data-sim="ready"]', { timeout: 60000 }).catch(() => console.log('  not ready'));
  await page.evaluate(() => window.__view?.ready).catch(() => {});
  await page.waitForFunction(() => window.__marks?.line !== undefined, null, { timeout: 60000 }).catch(() => console.log('  the line not built'));
  const r = await page.evaluate(() => { const a = window.__decalAtlas; return a ? { url: a.canvas.toDataURL('image/png'), fill: a.fill() } : null; });
  if (r) { const f = join(out, `${from}-${to}${low ? '-low' : ''}.png`); writeFileSync(f, Buffer.from(r.url.split(',')[1], 'base64')); console.log(`${f}: ${(r.fill * 100).toFixed(0)}% full`); }
  await ctx.close();
}
await browser.close(); server.close();
