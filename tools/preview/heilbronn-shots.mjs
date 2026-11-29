// Screenshots of the Heilbronn approach and of Stockport at matching moments, through the same pipeline
// (tools/preview/heilbronn.html) and Vite's dev server, at phone and desktop sizes:
//    node tools/preview/heilbronn-shots.mjs [out dir] [name filter]     (default build/region-shots/)
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..'), out = process.argv[2] ?? join(root, 'build/region-shots');
mkdirSync(out, { recursive: true });
// [moment, region, query]: the same moment on each line
const views = [
  ['1-along-right', 'stockport', 's=2950&side=right'],
  ['1-along-right', 'heilbronn', 's=1700&side=right'],
  ['2-valley', 'stockport', 's=1000&side=right&down=12'],
  ['2-valley', 'heilbronn', 's=5600&side=left&down=4'],
  ['3-approach-ahead', 'stockport', 's=9150&side=ahead&down=1'],
  ['3-approach-ahead', 'heilbronn', 's=5450&side=ahead&down=1'],
  ['4-arriving', 'stockport', 's=9800&side=left&down=2'],
  ['4-arriving', 'heilbronn', 's=5980&side=left&down=2'],
];
const sizes = [['desktop', 1280, 720], ['phone', 390, 844]].filter(([n]) => !process.env.SIZE || n === process.env.SIZE);
// no watching: a tool writing tiles while the shots run would reload the page under them
const server = await createServer({ root, server: { port: 5198, hmr: false, watch: { ignored: ['**/*'] } }, logLevel: 'error' }); await server.listen();
const exe = process.env.CHROMIUM_PATH ?? (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);
const browser = await chromium.launch({ executablePath: exe, args: ['--use-gl=swiftshader', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
for (const [size, w, h] of sizes) {
  for (const [moment, region, query] of views.filter(([m, r]) => !process.argv[3] || `${m}-${r}`.includes(process.argv[3]))) {
    // a fresh page each time: a page reused for the next view kept the last one's flags
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    page.on('console', m => { if ((m.type() === 'error' || process.env.VERBOSE) && !/404/.test(m.text())) console.log('  page:', m.text()); });
    page.on('pageerror', e => console.log('  page error:', e.message));
    await page.goto(`http://localhost:5198/tools/preview/heilbronn.html?region=${region}&${query}&clean=1`);
    await page.waitForFunction(() => window.__settled, null, { timeout: 600000 }).catch(() => console.log('  not settled'));
    const name = `${moment}-${region}-${size}.png`;
    await page.screenshot({ path: join(out, name) });
    console.log(name, JSON.stringify(await page.evaluate(() => window.__stats)));
    await page.close();
  }
}
await browser.close(); await server.close();
