// Life on the line: the other trains are timetabled both ways and drawn (a train passes the passenger's, and is drawn
// as it does); the trains the passenger didn't choose stand at their platforms; Stockport's board lists other trains
// among the choices; the weather can be fixed (Rain falls) and the time of day chosen on the start screen moves the departures by whole hours and turns the night on;
// and the weather is the place's: on the Albula in January the rain falls as snow and snow lies on the ground and roofs.
// Covers: src/sim/climate.ts src/sim/sun.ts src/render/materials.ts src/render/scene.ts src/sim/traffic.ts src/sim/weather.ts src/sim/timeofday.ts src/render/traffic/traffic.ts src/render/weather.ts src/data/traffic.json src/data/climate.json src/ui/start.ts src/ui/board.ts
export default async function ({ open, ok, side }) {
  await side(
    async () => {
      const { ctx, page, errs } = await open({ width: 1000, height: 700 }, { seed: 1 });
      try {
        const trains = await page.evaluate(() => window.__view.trains());
        ok('life: other trains run both ways', trains.some(t => t.lane.startsWith('U')) && trains.some(t => t.lane.startsWith('D')), JSON.stringify(trains.slice(0, 4)));
        // (the other traffic is behind All departures, off by default: the board lists the journey's own trains first)
        const plain = await page.locator('.start .dep.other').count();
        await page.locator('.start button.all').first().click().catch(() => {});
        const all = await page.waitForFunction(() => document.querySelectorAll('.start .dep.other').length, null, { timeout: 10000 }).then(h => h.jsonValue(), () => 0);
        ok('life: Stockport\'s board lists only the journey\'s trains, and other trains behind All departures', plain === 0 && all >= 1, `${plain} then ${all}`);
        await page.locator('.start button.all').first().click().catch(() => {});
        const ms = await page.evaluate(() => window.__view.meetings());
        ok('life: another train passes the passenger\'s', ms.length >= 1, JSON.stringify(ms.slice(0, 3)));
        // at the moment one passes, it's drawn
        await page.evaluate(m => { const j = window.__journey; j.begin(false); j.pause(true); j.jumpTo(m.t); }, ms[0]);
        const drawn = await page.waitForFunction(() => window.__view.stats().traffic.calls > 0, null, { timeout: 20000, polling: 300 }).then(() => true, () => false);
        ok('life: the passing train is drawn', drawn, JSON.stringify(await page.evaluate(() => window.__view.stats().traffic)));
        // on the platform, the trains not chosen are drawn at theirs (the Avanti calls at platform 3 while the stopper's due)
        // (each is in sight from its own moment, so jump to when the first of them is, and a little on)
        const others = await page.evaluate(() => window.__view.others());
        await page.evaluate(o => { window.__journey.jumpTo(Math.max(0, o.from) + 20); }, others.sort((a, b) => a.from - b.from)[0] ?? { from: 0 });
        const standing = await page.waitForFunction(() => window.__view.stats().traffic.calls > 0, null, { timeout: 60000, polling: 300 }).then(() => true, () => false);
        ok('life: a train not chosen stands at its platform', standing, JSON.stringify(await page.evaluate(() => ({ t: window.__journey.t, traffic: window.__view.stats().traffic, others: window.__view.others(), runs: window.__journey.runs() }))));
        ok('life: no page errors', errs.length === 0, errs.join(' | '));
      } finally { await ctx.close(); }
    },
    async () => {
      const { ctx, page, errs } = await open({ width: 1000, height: 700 }, { seed: 2 });
      try {
        await ctx.addInitScript(() => { window.__weather = 'rain'; window.__when = 'night'; });
        await page.reload(); await page.waitForFunction(() => document.documentElement.dataset.sim === 'ready', null, { timeout: 60000, polling: 250 });
        await page.evaluate(() => { const j = window.__journey; j.begin(false); j.pause(true); j.jumpToEvent('call:heaton-chapel', -60); });
        const w = await page.waitForFunction(() => { const w = window.__view.weather(); return w.night > 0.9 && w.rain > 0.05 ? w : null; }, null, { timeout: 90000, polling: 300 }).then(h => h.jsonValue(), () => null);
        ok('life: Rain at Night falls in the dark', !!w && w.kind === 'rain', JSON.stringify(w));
        ok('life: no page errors in the rain', errs.length === 0, errs.join(' | '));
      } finally { await ctx.close(); }
    },
    async () => {
      const { ctx, page, errs } = await open({ width: 1000, height: 700 }, { seed: 4 });
      try {
        await ctx.addInitScript(() => { window.__weather = 'rain'; window.__from = 'thusis'; window.__to = 'st-moritz'; window.__date = '2027-01-20'; });
        await page.reload(); await page.waitForFunction(() => document.documentElement.dataset.sim === 'ready', null, { timeout: 120000, polling: 250 });
        await page.evaluate(() => { const j = window.__journey; j.begin(false); j.pause(true); j.jumpTo(j.duration * 0.85); });
        const w = await page.waitForFunction(() => { const w = window.__view.weather(); return w.surface > 0.5 && w.snow > 0.5 ? w : null; }, null, { timeout: 60000, polling: 300 }).then(h => h.jsonValue(), () => null);
        ok('life: high on the Albula in January, the rain falls as snow and snow lies', !!w, JSON.stringify(w ?? await page.evaluate(() => window.__view.weather())));
        ok('life: no page errors in the snow', errs.length === 0, errs.join(' | '));
      } finally { await ctx.close(); }
    },
    async () => {
      const { ctx, page, errs } = await open({ width: 1000, height: 700 }, { seed: 3 });
      try {
        const before = await page.evaluate(() => window.__journey.runs().map(r => r.dep));
        // input goes in through the page itself: a click through Playwright waits on the page's animation frames, which a slow software render can starve
        await page.waitForSelector('.start .sky .btn', { state: 'attached', timeout: 60000 });
        await page.evaluate(() => document.querySelector('.start .sky .btn').click());
        await page.waitForSelector('.sheet:not(.gone) [aria-label="When"] button:nth-child(4)', { state: 'attached', timeout: 30000 });
        await page.evaluate(() => document.querySelector('.sheet:not(.gone) [aria-label="When"] button:nth-child(4)').click());
        await page.waitForFunction(b => window.__journey.runs().map(r => r.dep).join() !== b, before.join(), { timeout: 30000, polling: 200 }).catch(() => {});
        const after = await page.evaluate(() => window.__journey.runs().map(r => r.dep));
        const h = (s) => Number(s.slice(0, 2));
        ok('life: Dusk moves the departures on by whole hours', before.length && after.length === before.length && after.every((d, i) => (h(d) - h(before[i]) + 24) % 24 === 7 && d.slice(3, 5) === before[i].slice(3, 5)), `${before} -> ${after}`);
        ok('life: no page errors choosing the time', errs.length === 0, errs.join(' | '));
      } finally { await ctx.close(); }
    },
  );
}
