// A sleeper's night at full pace: the Caledonian Sleeper from London Euston (23:00), on a phone, at 16x with the night's
// pace on (up to 20x through the dark, src/sim/pace.ts), the world round the train never empty: no moment, sampled
// four times a second through the first 45 minutes of the journey, with no fine ground and no squares drawn (the world's
// tiles, src/render/world.ts stats). The world counts as behind while the ground or a square near the camera is still to
// come (NEAR_HOLD), so the pace eases down until they're in; without it the world went blank twice in the night, 0 tiles
// drawn and 30 waiting (area review, 17 December). And no errors.
// Covers: src/render/world.ts src/app/clock.ts src/sim/pace.ts src/page/loop.ts src/render/tier0/**
const RIDE = 45 * 60;   // s of the journey ridden

export default async function ({ open, ok, slow = 1 }) {
  const { ctx, page, errs } = await open({ width: 390, height: 844 }, { seed: 1, touch: true });
  try {
    const base = page.url().split('?')[0];
    await page.goto(`${base}?from=london-euston&to=fort-william&at=23:00`);
    await page.waitForSelector('html[data-sim="ready"]', { timeout: 180000 * slow });
    await page.evaluate(() => window.__view.ready);
    // (counted in the page, four times a second, from the moment the journey starts: the first view is in by then)
    await page.evaluate(() => {
      const j = window.__journey; j.begin(false); j.setRate(16);
      window.__night = { samples: 0, blank: 0, first: null, peak: 0 };
      window.__nightTimer = setInterval(() => {
        const w = window.__view?.stats?.()?.world, n = j.night(); if (!w) return;
        const s = window.__night; s.samples++; s.peak = Math.max(s.peak, n?.ran ?? 0);
        if (w.tiles === 0) { s.blank++; if (!s.first) s.first = { t: Math.round(j.t), pending: w.pending, waiting: w.waiting, ran: n?.ran ?? null }; }
      }, 250);
    });
    await page.waitForFunction(r => window.__journey.t >= r || window.__journey.phase === 'arrived', RIDE, { timeout: 900000 * slow, polling: 2000 });
    const s = await page.evaluate(() => { clearInterval(window.__nightTimer); return { ...window.__night, t: Math.round(window.__journey.t) }; });
    const info = `${s.samples} samples to ${s.t} s of the journey, the pace up to ${s.peak?.toFixed?.(1) ?? s.peak}x; ${s.blank} with no tiles drawn${s.first ? `, the first at ${JSON.stringify(s.first)}` : ''}`;
    ok('night-ride: the night pace ran faster than the chosen rate', s.peak > 16, info);
    ok('night-ride: the world round the train never empty at the night pace', s.samples > 200 && s.blank === 0, info);
    ok('night-ride: no errors', !errs.length, errs.slice(0, 2).join(' | '));
  } finally { await ctx.close(); }
}
