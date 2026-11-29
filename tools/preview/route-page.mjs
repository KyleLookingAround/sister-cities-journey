// The built page running the route abroad (?route=heilbronn-approach): node tools/preview/route-page.mjs [out dir].
// Serves dist/ (npm run build first), loads the page at phone and desktop sizes, shoots the start screen, then
// starts the journey and shoots the view a minute in. Prints page errors.
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..'), dist = join(root, 'dist'), out = process.argv[2] ?? join(root, 'build/region-shots');
mkdirSync(out, { recursive: true });
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.txt': 'text/plain', '.png': 'image/png' };
const server = createServer((req, res) => {
  let p = normalize(join(dist, decodeURIComponent(new URL(req.url, 'http://x').pathname))); if (!p.startsWith(dist)) { res.writeHead(403); res.end(); return; }
  if (existsSync(p) && statSync(p).isDirectory()) p = join(p, 'index.html');
  if (!existsSync(p)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': MIME[extname(p)] ?? 'application/octet-stream' }); res.end(readFileSync(p));
}).listen(5197);
const exe = process.env.CHROMIUM_PATH ?? (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);
const browser = await chromium.launch({ executablePath: exe, args: ['--use-gl=swiftshader', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
for (const [size, w, h] of [['phone', 390, 844], ['desktop', 1280, 720]]) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  page.on('pageerror', e => console.log('  page error:', e.message));
  page.on('console', m => { if (m.type() === 'error' && !/404/.test(m.text())) console.log('  page:', m.text()); });
  await page.addInitScript(() => { window.__seed = 1; });
  await page.goto('http://localhost:5197/?route=heilbronn-approach');
  await page.waitForSelector('[data-sim="ready"]', { timeout: 300000, state: 'attached' }).catch(() => console.log('  not ready'));
  await page.waitForTimeout(8000);
  await page.screenshot({ path: join(out, `page-start-${size}.png`) });
  await page.getByRole('button', { name: /start/i }).first().click().catch(() => console.log('  no start button'));
  await page.waitForTimeout(40000);
  await page.screenshot({ path: join(out, `page-aboard-${size}.png`) });
  console.log(size, 'done');
  await page.close();
}
await browser.close(); server.close();
