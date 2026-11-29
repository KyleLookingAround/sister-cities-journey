// Screenshots of the world on its own, from a window seat's height (tools/preview/world.html), through Vite's dev server:
//    node tools/preview/world-shots.mjs [out dir] [name filter]     (default build/world-shots/, every view)
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..'), out = process.argv[2] ?? join(root, 'build/world-shots');
mkdirSync(out, { recursive: true });
const views = [
  ['viaduct-north-left', 's=1250&side=left&down=10'],
  ['viaduct-mersey-right', 's=1000&side=right&down=12'],
  ['viaduct-mid-west', 's=1000&side=left&down=14'],
  ['viaduct-down-west', 's=950&side=left&down=30&fov=55'],
  ['viaduct-mid-west-low', 's=1000&side=left&down=14&q=low'],
  ['stockport-ahead', 's=650&side=ahead&down=1'],
  ['heaton-chapel-right', 's=2950&side=right'],
  ['levenshulme-left', 's=5396&side=left'],
  ['levenshulme-right', 's=5396&side=right'],
  ['longsight-ahead', 's=6900&side=ahead&down=1'],
  ['ardwick-left', 's=8650&side=left&down=4'],
  ['approach-piccadilly-right', 's=9300&side=right&down=3'],
  ['approach-piccadilly-ahead', 's=9150&side=ahead&down=1'],
  ['levenshulme-ahead-low', 's=5300&side=ahead&q=low&down=1'],
];
const server = await createServer({ root, server: { port: 5199 }, logLevel: 'error' }); await server.listen();
const exe = process.env.CHROMIUM_PATH ?? (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);
const browser = await chromium.launch({ executablePath: exe, args: ['--use-gl=swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log('  page:', m.text()); });
page.on('pageerror', e => console.log('  page error:', e.message));
for (const [name, query] of views.filter(([n]) => !process.argv[3] || n.includes(process.argv[3]))) {
  await page.goto(`http://localhost:5199/tools/preview/world.html?${query}`);
  await page.waitForFunction(() => window.__settled, null, { timeout: 120000 }).catch(() => console.log('  not settled'));
  await page.screenshot({ path: join(out, name + '.png'), timeout: 120000 });
  console.log(name, JSON.stringify(await page.evaluate(() => window.__stats)), JSON.stringify(await page.evaluate(() => window.__breakdown)));
}
await browser.close(); await server.close();
