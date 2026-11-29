// The Coverage page (coverage.html): it loads with no errors at phone and desktop widths, its map shows every network place
// and every region's line, its cards show the numbers in src/data/coverage.json, the sub-scores open, tapping a region
// zooms the map to it, and it is a page of its own: the game's page doesn't load its script.
// Covers: coverage.html src/coverage.ts src/ui/styles/coverage.css src/data/coverage.json src/data/coverage-map.json src/data/coverage-rubric.json tools/coverage.mjs src/ui/sheets.ts
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export default async function ({ ok, side, root, url, browser }) {
  const cov = JSON.parse(readFileSync(join(root, 'src/data/coverage.json'), 'utf8'));
  const net = JSON.parse(readFileSync(join(root, 'src/data/network/network.json'), 'utf8'));
  const page = async (vp, touch, fn) => {
    const b = await browser, ctx = await b.newContext({ viewport: vp, deviceScaleFactor: touch ? 2 : 1, hasTouch: touch, isMobile: touch }), p = await ctx.newPage(), errs = [];
    p.on('pageerror', e => errs.push(e.message)); p.on('console', c => { if (c.type() === 'error' && !/net::|ERR_/.test(c.text())) errs.push(c.text()); });
    try { await p.goto(url + 'coverage.html'); await p.waitForSelector('.card', { timeout: 30000 }); await fn(p, errs); } finally { await ctx.close(); }
  };
  await side(
    () => page({ width: 1280, height: 800 }, false, async (p, errs) => {
      const names = await p.$$eval('circle.dot', els => els.map(e => e.getAttribute('data-place')));
      ok('coverage: the map has a dot for every network place', JSON.stringify([...names].sort()) === JSON.stringify(Object.keys(net.places).sort()), `${names.length} dots, ${Object.keys(net.places).length} places`);
      ok('coverage: a line for every region', (await p.$$eval('polyline.line', els => els.length)) >= cov.regions.length);
      const countries = await p.$$eval('path.land.built', els => els.length);
      ok('coverage: every country we touch is drawn as built', countries === cov.countries.filter(c => c.status === 'built').length, String(countries));
      for (const r of cov.regions) {
        const shown = await p.$eval(`#r-${r.id} .pct`, e => e.textContent), cats = await p.$$eval(`#r-${r.id} details.cat summary`, els => els.map(e => e.querySelector('span')?.textContent));
        ok(`coverage: ${r.id} shows its numbers`, shown === r.overall + '%' && JSON.stringify(cats) === JSON.stringify(r.categories.map(c => c.score + '%')), `${shown} ${cats}`);
      }
      for (const c of cov.countries.filter(c => c.overall !== undefined)) ok(`coverage: ${c.id} shows its number`, (await p.$eval(`#c-${c.id} .pct`, e => e.textContent)) === c.overall + '%');
      for (const pl of cov.planned) ok(`coverage: ${pl.id} is shown as ${pl.status}`, (await p.$eval(`#r-${pl.id} .badge`, e => e.textContent)).toLowerCase() === pl.status);
      const first = cov.regions[0];
      await p.click(`#r-${first.id} details.cat summary`);
      ok('coverage: a score opens to its parts', await p.$eval(`#r-${first.id} details.cat`, e => e.open) && await p.$$eval(`#r-${first.id} details.cat[open] li`, e => e.length) === first.categories[0].parts.length);
      const before = await p.$eval('svg.map', e => e.getAttribute('viewBox').split(' ').map(Number)[2]);
      await p.click(`.chips button[data-id="${cov.regions[cov.regions.length - 1].id}"]`);
      await p.waitForFunction(w => Number(document.querySelector('svg.map').getAttribute('viewBox').split(' ')[2]) < w / 3, before, { timeout: 10000, polling: 100 }).catch(() => {});
      const after = await p.$eval('svg.map', e => e.getAttribute('viewBox').split(' ').map(Number)[2]);
      ok('coverage: tapping a region zooms the map to it', after < before / 3, `${before.toFixed(2)} -> ${after.toFixed(2)}`);
      ok('coverage: no page errors', errs.length === 0, errs.join(' | '));
    }),
    () => page({ width: 320, height: 640 }, true, async (p, errs) => {
      ok('coverage: 320 px has no sideways scroll', await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
      ok('coverage: 320 px has no page errors', errs.length === 0, errs.join(' | '));
    }),
    async () => {
      const b = await browser, ctx = await b.newContext({ viewport: { width: 1280, height: 800 } }), p = await ctx.newPage(), scripts = [];
      p.on('request', r => { if (/\.js(\?|$)/.test(r.url())) scripts.push(r.url()); });
      try { await p.goto(url); await p.waitForSelector('html[data-sim="ready"]', { timeout: 60000 }).catch(() => {}); } finally { await ctx.close(); }
      ok("coverage: the game's page doesn't load the coverage script", !scripts.some(u => /coverage/i.test(u)), scripts.filter(u => /coverage/i.test(u)).join(' '));
    });
}
