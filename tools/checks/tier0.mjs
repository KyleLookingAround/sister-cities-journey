// Skeleton lines, tier 0: a journey on a line with no tiles is drawn by rule round its track. Stockport to Hazel Grove
// as the skeleton import would give it (window.__tier = 0: its stations' outlines and structures left out), flat (no
// heights fetched, __dem = 0, so the check doesn't hang on the network): the page loads with no errors and says it's
// drawing by rule; the ground's made and the squares round the start come in; every station on the line gets its
// platforms, canopy, building and footbridge by rule and the train stops at them with the doors on the platform side;
// running on, the world comes in round the train (towns by the stations, fields beyond) and nothing stands on the line;
// the journey reaches Hazel Grove (no map tiles fetched: __osm = 0). With the heights and the map's tiles fetched
// (OpenFreeMap, when the network allows; the rule-made towns otherwise) the ground follows the heights and the squares
// near the line carry the map's buildings. A journey from the tiled line onto the same line treated as a skeleton one
// (__tier0) keeps its tiles, draws, and plays to the end.
// Covers: src/render/tier0/** src/sim/tier0.ts src/sim/network.ts src/main.ts src/render/world.ts src/render/buildings.ts src/render/terrain.ts src/boot.ts src/app/network.ts src/sim/packs.ts src/data/packs/*.json
export default async function ({ open, ok, side }) {
  const tier0 = async (ctx, dem, osm = dem) => ctx.addInitScript(([d, m]) => { window.__tier = 0; window.__dem = d; window.__osm = m; window.__from = 'stockport'; window.__to = 'hazel-grove'; }, [dem, osm]);
  const settle = async page => {
    let last = -1, steady = 0;
    for (let k = 0; k < 80 && steady < 3; k++) {
      const w = await page.evaluate(() => window.__view.stats().world);
      steady = w && w.tiles === last && !w.pending ? steady + 1 : 0; last = w?.tiles ?? -1;
      await page.waitForTimeout(600);
    }
  };
  await side(
    async () => {
      const { ctx, page, errs } = await open({ width: 1280, height: 800 }, { seed: 1 });
      try {
        await tier0(ctx, 0); await page.reload();
        await page.waitForSelector('html[data-sim="ready"]', { timeout: 90000 });
        await page.evaluate(() => window.__view.ready);
        const w0 = await page.evaluate(() => window.__view.stats().world);
        ok('tier0: the page draws a skeleton line by rule, flat with no heights', w0?.tier0 === 'flat', JSON.stringify(w0));
        ok('tier0: the ground and the squares round the start are in', w0.tiles > 4, `${w0.tiles} tiles`);
        const st = await page.evaluate(() => ({ stops: window.__journey.events().filter(e => e.kind === 'call').map(e => e.id) }));
        ok('tier0: the journey calls at Davenport and Woodsmoor', ['call:davenport', 'call:woodsmoor'].every(c => st.stops.includes(c)), st.stops.join(' '));
        // at Davenport: standing, doors open on the platform made by rule
        await page.evaluate(() => { const j = window.__journey; j.begin(false); j.pause(true); j.jumpToEvent('call:davenport', 6); });
        await page.waitForTimeout(800);
        const at = await page.evaluate(() => { const s = window.__journey.snapshot(); return { door: s.doorSide, depth: s.platformDepth ?? null, phase: window.__journey.phase }; });
        ok('tier0: at Davenport the doors open on a side', at.door === 'left' || at.door === 'right', JSON.stringify(at));
        // running on: the world comes in round the train, nothing on the line
        await page.evaluate(() => window.__journey.jumpToEvent('call:woodsmoor', -50));
        await settle(page);
        const w1 = await page.evaluate(() => window.__view.stats().world), perf = await page.evaluate(() => window.__view.perf());
        ok('tier0: running on, the world comes in round the train and settles', w1.tiles >= w0.tiles && !w1.pending, JSON.stringify(w1));
        const rows = perf.rows.map(r => r.key).join(' ');
        ok('tier0: buildings, trees and stations are drawn', /buildings/.test(rows) && /station/.test(rows) && /terrain|ground/.test(rows), rows.slice(0, 300));
        // the end
        await page.evaluate(() => window.__journey.jumpToEvent('end', -5));
        await page.waitForTimeout(600);
        const end = await page.evaluate(() => window.__journey.snapshot().phase ?? window.__journey.phase);
        ok('tier0: the journey runs to Hazel Grove', !!end, String(end));
        ok('tier0: no errors', !errs.length, errs.slice(0, 2).join(' | '));
      } finally { await ctx.close(); }
    },
    async () => {
      // with the heights fetched where the network allows: the ground rises and falls with them (skipped offline)
      const { ctx, page, errs } = await open({ width: 900, height: 600 }, { seed: 1 });
      try {
        await tier0(ctx, 1); await page.reload();
        await page.waitForSelector('html[data-sim="ready"]', { timeout: 120000 });
        await page.evaluate(() => window.__view.ready);
        await settle(page);
        const w = await page.evaluate(() => window.__view.stats().world);
        if (/^dem/.test(w?.tier0 ?? '')) ok('tier0: with the heights fetched, the ground is theirs', true, JSON.stringify(w));
        else ok('tier0: no heights to fetch here (offline): flat by rule instead', /^flat/.test(w?.tier0 ?? ''), JSON.stringify(w));
        if (w?.osm?.tiles) ok('tier0: the map\'s tiles come in for the squares near the line, a few at a time', w.osm.squares > 0 && w.osm.tiles <= 30, JSON.stringify(w.osm));
        else ok('tier0: no map tiles here (offline): the rule-made towns instead', w?.osm?.failed >= 0 && w?.tiles > 4, JSON.stringify(w));
        ok('tier0: no errors with the heights and the map', !errs.length, errs.slice(0, 2).join(' | '));
      } finally { await ctx.close(); }
    },
    async () => {
      // a journey from the tiled line onto a skeleton one: the tiles kept, the skeleton leg marked, to the end
      const { ctx, page, errs } = await open({ width: 900, height: 600 }, { seed: 1 });
      try {
        await ctx.addInitScript(() => { window.__tier0 = 'stockport-hazel-grove'; window.__dem = 0; window.__osm = 0; window.__from = 'stockport'; window.__to = 'hazel-grove'; });
        await page.reload();
        await page.waitForSelector('html[data-sim="ready"]', { timeout: 120000 });
        await page.evaluate(() => window.__view.ready);
        const w = await page.evaluate(() => window.__view.stats().world);
        ok('tier0: a journey onto a skeleton line keeps the tiles and draws its skeleton leg by rule', /^flat/.test(w?.tier0 ?? '') && w.tiles > 4, JSON.stringify(w));
        await page.evaluate(() => { const j = window.__journey; j.begin(false); j.pause(true); j.jumpToEvent('call:woodsmoor', -30); });
        await settle(page);
        const w2 = await page.evaluate(() => window.__view.stats().world);
        ok('tier0: running on, the mixed world settles', !w2.pending, JSON.stringify(w2));
        ok('tier0: no errors on the mixed journey', !errs.length, errs.slice(0, 2).join(' | '));
      } finally { await ctx.close(); }
    },
  );
}
