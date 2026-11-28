// Screenshots of the world on its own, from a window seat's height (tools/preview/world.html), through Vite's dev server:
//    node tools/preview/world-shots.mjs [out dir]     (default build/world-shots/)
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..'), out = process.argv[2] ?? join(root, 'build/world-shots');
mkdirSync(out, { recursive: true });
const views = [
  ['viaduct-north-west', 'lat=53.4118&lon=-2.16775&look=250&down=6'],
  ['viaduct-side', 's=500&side=left&down=8'],
  ['heaton-chapel-right', 's=2600&side=right'],
  ['levenshulme-left', 's=4973&side=left'],
  ['levenshulme-right', 's=4973&side=right'],
  ['longsight-ahead', 's=6500&side=ahead'],
  ['ardwick-ahead', 's=8300&side=ahead&down=1'],
  ['approach-piccadilly-right', 's=9000&side=right'],
  ['approach-piccadilly-ahead', 's=8900&side=ahead&down=1'],
  ['levenshulme-ahead-low', 's=4900&side=ahead&q=low'],
];
const server = await createServer({ root, server: { port: 5199 }, logLevel: 'error' }); await server.listen();
const exe = process.env.CHROMIUM_PATH ?? (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);
const browser = await chromium.launch({ executablePath: exe, args: ['--use-gl=swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log('  page:', m.text()); });
page.on('pageerror', e => console.log('  page error:', e.message));
for (const [name, query] of views) {
  await page.goto(`http://localhost:5199/tools/preview/world.html?${query}`);
  await page.waitForFunction(() => window.__settled, null, { timeout: 120000 }).catch(() => console.log('  not settled'));
  await page.screenshot({ path: join(out, name + '.png') });
  console.log(name, JSON.stringify(await page.evaluate(() => window.__stats)));
}
await browser.close(); await server.close();
