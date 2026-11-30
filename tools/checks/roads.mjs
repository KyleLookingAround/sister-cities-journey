// Road traffic (docs/DESIGN.md, Road traffic): on Stockport to Piccadilly, at the viaduct in the morning rush, cars,
// vans and buses are drawn on the streets round the line; the same moment draws the same traffic (it's a function of
// the clock, not chance); on Low there's a third as much; and no errors. A shot in build/check/.
// Covers: src/render/roads.ts src/render/junctions.ts
import { join } from 'node:path';

export default async function ({ open, ok, side, out }) {
  const ready = async page => { await page.waitForSelector('html[data-sim="ready"]', { timeout: 90000 }); await page.evaluate(() => window.__view.ready); };
  const at = async (page, low) => {
    if (low) { await page.evaluate(() => { const k = 'twin-towns-prefs-v1', p = JSON.parse(localStorage.getItem(k) || '{}'); p.quality = 'low'; localStorage.setItem(k, JSON.stringify(p)); }); await page.reload(); }
    await ready(page);
    await page.evaluate(() => { const j = window.__journey; j.begin(false); j.pause(true); j.jumpToEvent('feature:stockport-viaduct', -5); });
    // (the squares round it streamed in, then two counts a moment apart at the same journey time)
    await page.waitForTimeout(8000);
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
  });
}
