// A smoke check of the live site after a publish (.github/workflows/deploy.yml): the published build is this commit
// (version.json beside the page, written by the publish), the page loads with no errors, and the default journey
// starts and moves. One line per check, and the lot to $GITHUB_STEP_SUMMARY; exit 1 if any fails. GitHub Pages can take
// a minute or two to serve a new build, so version.json is asked for again until it matches, for up to five minutes.
//   node tools/smoke.mjs <url> [<commit>]      (the page's address, ending in /)
import { chromium } from 'playwright';
import { appendFileSync } from 'node:fs';

const [url, sha] = process.argv.slice(2);
if (!url) { console.log('usage: node tools/smoke.mjs <url> [<commit>]'); process.exit(2); }
const results = [];
const ok = (name, pass, info = '') => { results.push({ name, pass }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); };

// the build being served
let served = null;
for (const t0 = Date.now(); Date.now() - t0 < 300000;) {
  served = await fetch(new URL('version.json', url) + `?t=${Date.now()}`, { cache: 'no-store' }).then(r => r.ok ? r.json() : null, () => null);
  if (!sha || served?.commit === sha) break;
  await new Promise(r => setTimeout(r, 15000));
}
ok(sha ? `the live site is ${sha.slice(0, 7)}` : 'the live site says which build it is', !!served && (!sha || served.commit === sha), served ? `serving ${String(served.commit).slice(0, 7)}, built ${served.built ?? '?'}` : 'no version.json');

// the page loads and the default journey starts and moves
const b = await chromium.launch({ ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}) });
try {
  const ctx = await b.newContext({ viewport: { width: 844, height: 390 }, serviceWorkers: 'block' }), page = await ctx.newPage(), errs = [];
  page.on('pageerror', e => errs.push(e.message));
  page.on('console', c => { if (c.type() === 'error' && !/429|Failed to load resource/.test(c.text())) errs.push(c.text()); });
  const t0 = Date.now();
  await page.goto(url, { timeout: 120000 });
  const up = await page.waitForSelector('html[data-sim="ready"]', { timeout: 180000 }).then(() => true, () => false);
  ok('the page loads', up, `${((Date.now() - t0) / 1000).toFixed(0)} s to the first frame`);
  const title = await page.evaluate(() => document.querySelector('#loading .ld-journey')?.textContent ?? '').catch(() => '');
  let moved = 0;
  if (up) {
    const s0 = await page.evaluate(() => { const j = window.__journey; j.begin(false); j.setRate(16); return j.t; });
    await page.waitForFunction(t => window.__journey.t > t + 30, s0, { timeout: 120000, polling: 1000 }).catch(() => {});
    moved = (await page.evaluate(() => window.__journey.t)) - s0;
  }
  ok('the default journey starts and moves', moved > 30, `${title.trim() || 'the default journey'}: ${moved.toFixed(0)} s of it`);
  ok('no errors on the page', !errs.length, errs.slice(0, 2).join(' | '));
  await ctx.close();
} finally { await b.close(); }

const failed = results.filter(r => !r.pass);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Live site\n\n${failed.length ? '**Red**' : 'Green'}: ${results.map(r => `${r.pass ? '✓' : '✗'} ${r.name}`).join(' · ')} (${url})\n`);
process.exit(failed.length ? 1 : 0);
