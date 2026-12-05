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
    // (the squares round it streamed in: none still wanted, a moment apart; then two counts at the same journey time)
    await page.waitForFunction(() => { const w = window.__view.stats().world; const ok = w && w.pending === 0; window.__settle = ok ? (window.__settle ?? 0) + 1 : 0; return window.__settle >= 6; }, null, { timeout: 90000, polling: 500 });
    const a = await page.evaluate(() => window.__view.roads()); await page.waitForTimeout(500);
    const b = await page.evaluate(() => window.__view.roads());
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
      await ctx.addInitScript(() => { window.__from = 'piccadilly'; window.__to = 'st-peters-square'; });
      await page.reload(); await ready(page);
      // (ridden from the start at 8x: on the way through the city it crosses streets at a slant and runs along them)
      await page.evaluate(() => { const j = window.__journey; j.begin(false); j.setRate(8); j.pause(false); });
      const seen = [];
      for (let k = 0; k < 60; k++) { await page.waitForTimeout(1000); seen.push(await page.evaluate(() => ({ drawn: window.__view.roads(), clash: window.__view.roadClash() }))); }
      ok('roads: traffic round the tram in the street', seen.some(s => s.drawn > 0), JSON.stringify(seen));
      ok('roads: none of it where the tram is', seen.every(s => s.clash === 0), JSON.stringify(seen.filter(s => s.clash)));
      await page.screenshot({ path: join(out, 'roads-tram.png') });
      ok('roads: no errors on the tram', !errs.length, errs.slice(0, 3).join(' | '));
    } finally { await ctx.close(); }
  });
}
