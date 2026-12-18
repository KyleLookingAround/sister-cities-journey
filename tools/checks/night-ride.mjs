// A sleeper's night at full pace: the Caledonian Sleeper from London Euston (23:00), on a phone, at 16x with the night's
// pace on (up to 20x through the dark, src/sim/pace.ts), the world round the train never empty: no frame, through the
// first 45 minutes of the journey, with no fine ground and no squares drawn (the world's tiles, src/render/world.ts
// stats). The world counts as behind while the ground or a square near the camera is still to come (NEAR_HOLD), so the
// pace eases down until they're in; without it the world went blank twice in the night, 0 tiles drawn and 30 waiting
// (area review, 17 December). And no errors.
// The ride runs as the world keeps up, so its time is the world's building, not the frames': 45 minutes of the journey
// took 8.6 minutes here and 22 to 44 on a two-core runner, one page. So it's ridden in five stretches of 9 minutes, each
// its own page (a part of the group on its own shard, tools/check-plan.mjs; 1.6 to 2.7 minutes each here): the first
// from the start, the others jumped to and ridden on once the world round the train is in. Each frame is counted, not
// sampled on a timer. The pace runs faster than the chosen rate wherever its schedule does (not in the first stretch,
// London's calls and its lit suburbs at real time and the look rate).
// Covers: src/render/world.ts src/app/clock.ts src/sim/pace.ts src/page/loop.ts src/render/tier0/**
const STRETCH = 9 * 60, STRETCHES = 5;   // s of the journey each page rides, and how many: the first 45 minutes

export default async function ({ open, ok, side, slow = 1 }) {
  await side(...Array.from({ length: STRETCHES }, (_, k) => async () => {
    const from = k * STRETCH, to = from + STRETCH, name = `night-ride ${from / 60}-${to / 60} min`;
    const { ctx, page, errs } = await open({ width: 390, height: 844 }, { seed: 1, touch: true });
    try {
      const base = page.url().split('?')[0];
      await page.goto(`${base}?from=london-euston&to=fort-william&at=23:00`);
      await page.waitForSelector('html[data-sim="ready"]', { timeout: 180000 * slow });
      await page.evaluate(() => window.__view.ready);
      // a later stretch: jumped to with the journey held, and ridden from once the world round the train is in (as the
      // first starts with the first view in)
      await page.evaluate(t => { const j = window.__journey; j.begin(false); j.pause(true); if (t) j.jumpTo(t); }, from);
      if (from) await page.waitForFunction(() => { const w = window.__view?.stats?.()?.world; return w && w.tiles > 0 && !w.pending && !(window.__lineWaiting > 0); }, null, { timeout: 300000 * slow, polling: 1000 });
      // (counted in the page every frame from the moment the journey runs)
      await page.evaluate(() => {
        const j = window.__journey; j.setRate(16); j.pause(false);
        const s = window.__night = { frames: 0, blank: 0, first: null, peak: 0, want: 0, on: true };
        const look = () => {
          if (!s.on) return;
          const w = window.__view?.stats?.()?.world, n = j.night();
          if (w) {
            s.frames++; s.peak = Math.max(s.peak, n?.ran ?? 0); s.want = Math.max(s.want, n?.rate ?? 0);
            if (w.tiles === 0) { s.blank++; if (!s.first) s.first = { t: Math.round(j.t), pending: w.pending, waiting: w.waiting, ran: n?.ran ?? null }; }
          }
          requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
      });
      await page.waitForFunction(r => window.__journey.t >= r || window.__journey.phase === 'arrived', to, { timeout: 1500000 * slow, polling: 2000 });
      const s = await page.evaluate(() => { window.__night.on = false; return { ...window.__night, t: Math.round(window.__journey.t) }; });
      const info = `${s.frames} frames from ${from} to ${s.t} s of the journey, the pace up to ${s.peak?.toFixed?.(1) ?? s.peak}x (its schedule ${s.want?.toFixed?.(1) ?? s.want}x); ${s.blank} with no tiles drawn${s.first ? `, the first at ${JSON.stringify(s.first)}` : ''}`;
      ok(`${name}: the night pace ran faster than the chosen rate where its schedule does`, s.want <= 16 || s.peak > 16, info);
      if (k === 1) ok(`${name}: the night pace's schedule runs faster than the chosen rate`, s.want > 16, info);
      ok(`${name}: the world round the train never empty at the night pace`, s.frames > 150 && s.blank === 0, info);
      ok(`${name}: no errors`, !errs.length, errs.slice(0, 2).join(' | '));
    } finally { await ctx.close(); }
  }));
}
