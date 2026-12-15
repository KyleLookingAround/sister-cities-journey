// The other passengers: people wait on Stockport's platform and are drawn; more are aboard once the train has left
// than came in; the carriage near Piccadilly has people drawn in it; the whole frame stays within the draw budget.
// Covers: src/sim/crowd.ts src/data/crowd.json src/render/people/crowd.ts
export default async function ({ open, ok }) {
  const { ctx, page, errs } = await open({ width: 1000, height: 700 }, { seed: 1 });
  try {
    await page.evaluate(() => { const j = window.__journey; j.begin(false); j.pause(true); j.jumpToEvent('arrive', -20); });
    const waiting = await page.waitForFunction(() => { const c = window.__view.crowd(); return c.drawn > 3 ? c : null; }, null, { timeout: 20000, polling: 300 }).then(h => h.jsonValue(), () => null);
    ok('crowd: people wait on the platform and are drawn', !!waiting, JSON.stringify(await page.evaluate(() => window.__view.crowd())));
    const before = await page.evaluate(() => window.__view.crowd().aboard);
    await page.evaluate(() => { const j = window.__journey, s = j.stops()[0]; j.jumpTo(s.dep + 20); });
    const after = await page.evaluate(() => window.__view.crowd().aboard);
    ok('crowd: more aboard after Stockport than arrived', after > before, `${before} -> ${after}`);
    await page.evaluate(() => window.__journey.jumpToEvent('end', -60));
    const inside = await page.waitForFunction(() => { const c = window.__view.crowd(); return c.drawn > 5 ? c : null; }, null, { timeout: 20000, polling: 300 }).then(h => h.jsonValue(), () => null);
    ok('crowd: people drawn in the carriage near Piccadilly', !!inside, JSON.stringify(await page.evaluate(() => window.__view.crowd())));
    await page.waitForFunction(() => window.__view.stats().calls > 0, null, { timeout: 20000, polling: 200 }).catch(() => {});
    const st = await page.evaluate(() => window.__view.stats());
    ok('crowd: the frame stays within the draw budget', st.calls < 320, JSON.stringify({ calls: st.calls, triangles: st.triangles }));
    ok('crowd: no page errors', errs.length === 0, errs.join(' | '));
  } finally { await ctx.close(); }
}
