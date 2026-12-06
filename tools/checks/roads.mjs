// Road traffic (docs/DESIGN.md, Road traffic): on Stockport to Piccadilly, at the viaduct in the morning rush, cars,
// vans and buses are drawn on the streets round the line; the same moment draws the same traffic (it's a function of
// the clock, not chance); on Low there's a third as much; and no errors. And on the Metrolink in the street from
// Piccadilly to St Peter's Square, traffic round the tram but none where the tram is (it waits behind it).
// Shots in build/check/.
// Covers: src/render/roads.ts src/render/junctions.ts
import { join } from 'node:path';

export default async function ({ open, ok, side, out }) {
  const ready = async page => { await page.waitForSelector('html[data-sim="ready"]', { timeout: 90000 }); await page.evaluate(() => window.__view.ready); };
  const at = async (page, low) => {
    if (low) { await page.evaluate(() => { const k = 'twin-towns-prefs-v1', p = JSON.parse(localStorage.getItem(k) || '{}'); p.quality = 'low'; localStorage.setItem(k, JSON.stringify(p)); }); await page.reload(); }
    await ready(page);
    await page.evaluate(() => { const j = window.__journey; j.begin(false); j.pause(true); j.jumpToEvent('feature:stockport-viaduct', -5); });
    // (the squares round it streamed in: none still wanted three looks running, or as near as it gets in a bounded
    // wait; then two counts at the same journey time, a few frames apart, taken again until the world held the same
    // tiles for both, counted not timed)
    await page.waitForFunction(() => { const w = window.__view.stats().world; window.__settle = w && w.pending === 0 ? (window.__settle ?? 0) + 1 : 0; return window.__settle >= 3; }, null, { timeout: 40000, polling: 500 }).catch(() => {});
   
    let a = -1, b = -2;
    for (let k = 0; k < 12; k++) {
      const x = await page.evaluate(() => ({ n: window.__view.roads(), w: window.__view.stats().world }));
      await page.evaluate(() => new Promise(r => { let f = 0; const step = () => (++f >= 4 ? r() : requestAnimationFrame(step)); requestAnimationFrame(step); }));
      const y = await page.evaluate(() => ({ n: window.__view.roads(), w: window.__view.stats().world }));
      a = x.n; b = y.n;
      if (x.w.tiles === y.w.tiles && x.w.pending === 0 && y.w.pending === 0) break;
    }
    return { a, b };
  };
  await side(async () => {
    const { ctx, page, errs } = await open({ width: 1280, height: 800 }, { seed: 1 });
    try {
      const high = await at(page, false);
      ok('roads: cars, vans and buses on the streets round the line in the morning rush', high.a >= 30, JSON.stringify(high));
      ok('roads: the same moment draws the same traffic', high.a === high.b, JSON.stringify(high));
      await page.screenshot({ path: join(out, 'roads-viaduct.png') });
      const low = await at(page, true);
      ok('roads: on Low there is less of it', low.a > 0 && low.a < high.a * 0.6, JSON.stringify({ high: high.a, low: low.a }));
      ok('roads: no errors', !errs.length, errs.slice(0, 3).join(' | '));
    } finally { await ctx.close(); }
  }, async () => {
    const { ctx, page, errs } = await open({ width: 1280, height: 800 }, { seed: 1 });
    try {
      // (the first page's start finished before the reload, then the tram's journey loaded and its sim ready)
      await ready(page).catch(() => {});
      await ctx.addInitScript(() => { window.__from = 'piccadilly'; window.__to = 'st-peters-square'; });
      await page.reload({ waitUntil: 'load' });
      await page.waitForFunction(() => document.documentElement.dataset.sim === 'ready' && window.__journey && window.__from === 'piccadilly', null, { timeout: 90000, polling: 250 });
      await page.evaluate(() => window.__view.ready);
      // (ridden from the start at 16x: out of Piccadilly and on to Piccadilly Gardens it crosses streets at a slant and
      // runs along them; every frame of the journey's first four minutes counted in the page, by its clock, so a slow
      // machine counts the same stretch and a car passing through the tram for a moment is seen)
      await page.evaluate(() => {
        const j = window.__journey, w = window, t0 = j.snapshot().clock; w.__tramLook = { frames: 0, clashFrames: 0, most: 0, drawn: 0, done: false };
        const look = () => {
          const r = w.__tramLook, s = j.snapshot(); if (r.done) return;
          r.frames++; const c = w.__view.roadClash(); if (c) { r.clashFrames++; r.most = Math.max(r.most, c); } r.drawn = Math.max(r.drawn, w.__view.roads());
          if (s.clock >= t0 + 240 || j.phase === 'arrived') r.done = true; else requestAnimationFrame(look);
        };
        j.begin(false); j.setRate(16); j.pause(false); requestAnimationFrame(look);
      });
      await page.waitForFunction(() => window.__tramLook.done, null, { timeout: 240000, polling: 500 }).catch(() => {});
      const seen = await page.evaluate(() => window.__tramLook);
      ok('roads: traffic round the tram in the street', seen.done && seen.frames >= 20 && seen.drawn > 0, JSON.stringify(seen));
      ok('roads: none of it where the tram is', seen.clashFrames === 0, JSON.stringify(seen));
      await page.screenshot({ path: join(out, 'roads-tram.png') });
      ok('roads: no errors on the tram', !errs.length, errs.slice(0, 3).join(' | '));
    } finally { await ctx.close(); }
  });
}
