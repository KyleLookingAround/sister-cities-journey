// Life on the line: the other trains are timetabled both ways and drawn (a train passes the passenger's, and is drawn
// as it does); the trains the passenger didn't choose stand at their platforms; Stockport's board lists other trains
// among the choices; the weather can be fixed (Rain falls) and the time of day chosen on the start screen moves the departures by whole hours and turns the night on.
// Covers: src/sim/traffic.ts src/sim/weather.ts src/sim/timeofday.ts src/render/traffic.ts src/render/weather.ts src/data/traffic.json src/data/climate.json src/ui/start.ts src/ui/board.ts
export default async function ({ open, ok, side }) {
  await side(
    async () => {
      const { ctx, page, errs } = await open({ width: 1000, height: 700 }, { seed: 1 });
      try {
        const trains = await page.evaluate(() => window.__view.trains());
        ok('life: other trains run both ways', trains.some(t => t.lane.startsWith('U')) && trains.some(t => t.lane.startsWith('D')), JSON.stringify(trains.slice(0, 4)));
        ok('life: Stockport\'s board lists other trains among the choices', await page.locator('.start .dep.other').count() >= 1);
        const ms = await page.evaluate(() => window.__view.meetings());
        ok('life: another train passes the passenger\'s', ms.length >= 1, JSON.stringify(ms.slice(0, 3)));
        // at the moment one passes, it's drawn
        await page.evaluate(m => { const j = window.__journey; j.begin(false); j.pause(true); j.jumpTo(m.t); }, ms[0]);
        const drawn = await page.waitForFunction(() => window.__view.stats().traffic.calls > 0, null, { timeout: 20000, polling: 300 }).then(() => true, () => false);
        ok('life: the passing train is drawn', drawn, JSON.stringify(await page.evaluate(() => window.__view.stats().traffic)));
        // on the platform, the trains not chosen are drawn at theirs (the Avanti calls at platform 3 while the stopper's due)
        await page.evaluate(() => { const j = window.__journey; j.jumpToEvent('arrive', 60); });
        const standing = await page.waitForFunction(() => window.__view.stats().traffic.calls > 0, null, { timeout: 20000, polling: 300 }).then(() => true, () => false);
        ok('life: a train not chosen stands at its platform', standing, JSON.stringify(await page.evaluate(() => ({ t: window.__journey.t, traffic: window.__view.stats().traffic, runs: window.__journey.runs() }))));
        ok('life: no page errors', errs.length === 0, errs.join(' | '));
      } finally { await ctx.close(); }
    },
    async () => {
      const { ctx, page, errs } = await open({ width: 1000, height: 700 }, { seed: 2 });
      try {
        await ctx.addInitScript(() => { window.__weather = 'rain'; window.__when = 'night'; });
        await page.reload(); await page.waitForFunction(() => document.documentElement.dataset.sim === 'ready', null, { timeout: 60000, polling: 250 });
        await page.evaluate(() => { const j = window.__journey; j.begin(false); j.pause(true); j.jumpToEvent('call:heaton-chapel', -60); });
        const w = await page.waitForFunction(() => { const w = window.__view.weather(); return w.night > 0.9 && w.rain > 0.05 ? w : null; }, null, { timeout: 20000, polling: 300 }).then(h => h.jsonValue(), () => null);
        ok('life: Rain at Night falls in the dark', !!w && w.kind === 'rain', JSON.stringify(w));
        ok('life: no page errors in the rain', errs.length === 0, errs.join(' | '));
      } finally { await ctx.close(); }
    },
    async () => {
      const { ctx, page, errs } = await open({ width: 1000, height: 700 }, { seed: 3 });
      try {
        const before = await page.evaluate(() => window.__journey.runs().map(r => r.dep));
        await page.click('.start .sky .btn', { timeout: 30000 });
        await page.click('.sheet:not(.gone) [aria-label="When"] button:nth-child(4)', { timeout: 10000 });
        const after = await page.evaluate(() => window.__journey.runs().map(r => r.dep));
        const h = (s) => Number(s.slice(0, 2));
        ok('life: Dusk moves the departures on by whole hours', before.length && after.length === before.length && after.every((d, i) => (h(d) - h(before[i]) + 24) % 24 === 7 && d.slice(3, 5) === before[i].slice(3, 5)), `${before} -> ${after}`);
        ok('life: no page errors choosing the time', errs.length === 0, errs.join(' | '));
      } finally { await ctx.close(); }
    },
  );
}
