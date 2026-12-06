// The Coverage page (coverage.html): it loads with no errors in the dark and light schemes at phone, tablet and desktop
// widths and fits 320 px; the map draws the units of every country that has regions and the stations and lines of
// the countries in view, and every network place is in the files it draws from; the cards show the numbers in
// src/data/coverage.json; a tap on the map opens a built region's card (its score) and a skeleton region's (no score);
// the wheel zooms and a drag pans; the layer toggles and the storage meter work; and it is a page of its own: the
// game's page doesn't load its script.
// Covers: coverage.html src/coverage.ts src/ui/coverage-map.ts src/ui/coverage-types.ts src/ui/styles/coverage.css src/data/network/network.json src/data/coverage-map.json src/data/coverage-map/** src/data/coverage-rubric.json tools/coverage.mjs tools/coverage-shapes.mjs tools/natural-earth.mjs src/ui/sheets.ts
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export default async function ({ ok, side, root, url, browser, scale }) {
  const cov = JSON.parse(readFileSync(join(root, 'src/data/coverage.json'), 'utf8'));
  const net = JSON.parse(readFileSync(join(root, 'src/data/network/network.json'), 'utf8'));
  const layers = {}; const ld = join(root, 'src/data/coverage');
  if (existsSync(ld)) for (const f of readdirSync(ld)) if (f.endsWith('.json')) layers[f.slice(0, -5)] = JSON.parse(readFileSync(join(ld, f), 'utf8'));
  const page = async (vp, touch, scheme, fn) => {
    const b = await browser, ctx = await b.newContext({ viewport: vp, deviceScaleFactor: touch ? 2 : 1, hasTouch: touch, isMobile: touch, colorScheme: scheme }), p = scale(await ctx.newPage()), errs = [];
    p.on('pageerror', e => errs.push(e.message)); p.on('console', c => { if (c.type() === 'error' && !/net::|ERR_/.test(c.text())) errs.push(c.text()); });
    try { await p.goto(url + 'coverage.html'); await p.waitForSelector('.card', { timeout: 30000 }); await fn(p, errs); } finally { await ctx.close(); }
  };
  const shapesWanted = cov.countries.filter(c => c.shapes && c.areas).map(c => c.id).sort();
  const clickArea = async (p, id) => {
    const xy = await p.evaluate(id => { const c = window.__coverage, a = c.data.areas.find(x => x.id === id), r = document.querySelector('canvas.map').getBoundingClientRect(), q = c.map.project(a.lat, a.lon); return { x: r.left + q.x, y: r.top + q.y }; }, id);
    await p.mouse.click(xy.x, xy.y);
  };
  const settle = (p, ms = 700) => p.waitForTimeout(ms);
  await side(
    () => page({ width: 1280, height: 800 }, false, 'dark', async (p, errs) => {
      await p.waitForFunction(w => JSON.stringify(window.__coverage.map.shapesLoaded.sort()) === JSON.stringify(w), shapesWanted, { timeout: 20000, polling: 200 }).catch(() => {});
      const got = await p.evaluate(() => window.__coverage.map.shapesLoaded.sort());
      ok('coverage: the map has the units of every country that has regions', JSON.stringify(got) === JSON.stringify(shapesWanted), `${got.join(',')} of ${shapesWanted.join(',')}`);
      await p.waitForFunction(() => window.__coverage.map.linesLoaded.length > 0, null, { timeout: 20000, polling: 200 }).catch(() => {});
      ok('coverage: the stations and lines of the country in view load', (await p.evaluate(() => window.__coverage.map.linesLoaded)).length > 0 || !Object.keys(layers).length, 'no generated files' );
      // every network place is in the files the map draws from, as a built station or stop
      const built = new Set(Object.values(layers).flatMap(l => { const o = []; for (let i = 0; i < l.stations.length; i += 4) if (l.stations[i + 2] >= 1) o.push(`${l.stations[i]},${l.stations[i + 1]}`); return o; }));
      const missing = Object.entries(net.places).filter(([, pl]) => !built.has(`${Math.round(pl.lat * 1e3) / 1e3},${Math.round(pl.lon * 1e3) / 1e3}`)).map(([id]) => id);
      ok('coverage: every network place is on the map', Object.keys(layers).length === 0 || missing.length === 0, `${missing.length} missing ${missing.slice(0, 4)}`);
      ok('coverage: every built region is on the map', Object.keys(net.regions).every(id => cov.areas.some(a => a.id === id && a.built)));
      // a tap on a built region opens its card, with its score
      const r0 = cov.regions[0];
      await p.evaluate(id => { const c = window.__coverage; c.map.fitArea(c.data.areas.findIndex(a => a.id === id)); }, r0.id); await settle(p);
      await clickArea(p, r0.id); await settle(p, 400);
      const head = await p.$eval('.sel h3', e => e.textContent), pc = await p.$eval('.sel .pct', e => e.textContent).catch(() => null);
      ok('coverage: a tap on a built region opens its card with its score', head === r0.name && pc === r0.overall + '%', `${head} ${pc}`);
      const cats = await p.$$eval('.sel details.cat summary span:not(.sub)', els => els.map(e => e.textContent));
      ok('coverage: the card has its category scores', JSON.stringify(cats.slice(0, 4)) === JSON.stringify(r0.categories.map(c => c.score + '%')), cats.join(','));
      ok('coverage: the card compares built with the skeleton and lists its icons', (await p.$$eval('.sel .against', e => e.length)) >= 2);
      // a skeleton region's card has no score
      const sk = cov.areas.find(a => !a.built && a.stations > 5);
      if (sk) {
        await p.evaluate(id => { const c = window.__coverage; c.map.fitArea(c.data.areas.findIndex(a => a.id === id)); }, sk.id); await settle(p);
        await clickArea(p, sk.id); await settle(p, 400);
        ok('coverage: a skeleton region shows as skeleton only, not as a score', (await p.$eval('.sel h3', e => e.textContent)) === sk.name && (await p.$$eval('.sel .pct', e => e.length)) === 0 && (await p.$eval('.sel .badge', e => e.textContent)) === 'Skeleton only');
      }
      // zoom and pan
      const s0 = await p.evaluate(() => window.__coverage.map.state);
      const box = await p.$eval('canvas.map', e => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
      await p.mouse.move(box.x, box.y); await p.mouse.wheel(0, -300); await settle(p, 200);
      const s1 = await p.evaluate(() => window.__coverage.map.state);
      ok('coverage: the wheel zooms the map', s1.scale > s0.scale * 1.2, `${s0.scale.toFixed(1)} -> ${s1.scale.toFixed(1)}`);
      await p.mouse.move(box.x, box.y); await p.mouse.down(); await p.mouse.move(box.x + 120, box.y + 40, { steps: 6 }); await p.mouse.up(); await settle(p, 100);
      const s2 = await p.evaluate(() => window.__coverage.map.state);
      ok('coverage: a drag pans it', s2.cx < s1.cx - 0.01 / 1 && s2.cy < s1.cy, `${s1.cx.toFixed(2)},${s1.cy.toFixed(2)} -> ${s2.cx.toFixed(2)},${s2.cy.toFixed(2)}`);
      await p.click('.ctl button:has-text("Europe")'); await settle(p, 800);
      ok('coverage: Europe zooms out to the continent', (await p.evaluate(() => window.__coverage.map.state.scale)) < 30);
      // the layers
      await p.click('.layers > summary');
      for (const l of ['built', 'skeleton', 'trams', 'stations']) await p.click(`input[data-layer="${l}"]`);
      ok('coverage: the layer toggles switch off and on', (await p.$$eval('input[data-layer]', e => e.every(x => !x.checked))) && (await p.evaluate(() => window.__coverage.map.toggles.built === false)));
      // the cards and the storage meter
      for (const c of cov.countries.filter(x => x.overall !== undefined)) {
        await p.click(`.index .chips button:has-text("All of ${c.name}")`).catch(async () => { await p.click('.index > summary'); await p.click(`.index .chips button:has-text("All of ${c.name}")`); });
        await settle(p, 200);
        ok(`coverage: ${c.id} shows its number`, (await p.$eval('.sel .pct', e => e.textContent)) === c.overall + '%');
      }
      const stor = await p.evaluate(() => [...document.querySelectorAll('.card')].find(x => x.textContent.includes('Hosted tiles'))?.querySelector('.pct')?.textContent);
      ok('coverage: the storage meter shows the hosted share of the plan', stor === Math.round(cov.storage.bytes / cov.storage.plan * 100) + '%', stor);
      ok('coverage: planned regions are listed as planned', await p.$$eval('section .badge', e => e.length) === cov.planned.length);
      ok('coverage: no page errors', errs.length === 0, errs.join(' | '));
    }),
    () => page({ width: 320, height: 640 }, true, 'dark', async (p, errs) => {
      ok('coverage: 320 px has no sideways scroll', await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
      const fit = await p.$eval('canvas.map', e => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 0.5 && r.width > 200 && r.height > 250; });
      ok('coverage: the map fits at 320 px', fit);
      await p.waitForFunction(() => window.__coverage.map.shapesLoaded.length > 0, null, { timeout: 20000, polling: 200 }).catch(() => {});
      const r0 = cov.regions[0];
      await p.evaluate(id => { const c = window.__coverage; c.map.fitArea(c.data.areas.findIndex(a => a.id === id)); }, r0.id); await settle(p);
      const xy = await p.evaluate(id => { const c = window.__coverage, a = c.data.areas.find(x => x.id === id), r = document.querySelector('canvas.map').getBoundingClientRect(), q = c.map.project(a.lat, a.lon); return { x: r.left + q.x, y: r.top + q.y }; }, r0.id);
      await p.touchscreen.tap(xy.x, xy.y); await settle(p, 400);
      ok('coverage: 320 px: a tap opens the card and a peek bar', (await p.$eval('.sel h3', e => e.textContent)) === r0.name && await p.$eval('.peek', e => !e.hidden));
      ok('coverage: 320 px has no sideways scroll after a tap', await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
      ok('coverage: 320 px has no page errors', errs.length === 0, errs.join(' | '));
    }),
    () => page({ width: 820, height: 1100 }, true, 'light', async (p, errs) => {
      ok('coverage: the light scheme at tablet width has no sideways scroll', await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
      const bg = await p.evaluate(() => getComputedStyle(document.body).backgroundColor);
      ok('coverage: the light scheme has a light page', /rgb\((2[0-9][0-9])/.test(bg), bg);
      ok('coverage: the light scheme has no page errors', errs.length === 0, errs.join(' | '));
    }),
    async () => {
      const b = await browser, ctx = await b.newContext({ viewport: { width: 1280, height: 800 } }), p = await ctx.newPage(), scripts = [];
      p.on('request', r => { if (/\.js(\?|$)/.test(r.url())) scripts.push(r.url()); });
      try { await p.goto(url); await p.waitForSelector('html[data-sim="ready"]', { timeout: 60000 }).catch(() => {}); } finally { await ctx.close(); }
      ok("coverage: the game's page doesn't load the coverage script", !scripts.some(u => /coverage/i.test(u)), scripts.filter(u => /coverage/i.test(u)).join(' '));
    });
}
