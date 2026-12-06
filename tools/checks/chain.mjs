// A journey of several legs ridden to the end (src/sim/legs.ts, Trip): London Euston to Paris Gare du Nord (the walk to
// St Pancras, then the Eurostar), London Euston to Waterloo (Tube rides with walks out of sight between them), and from
// Manchester onto a line built in another region's frame (Stockport to Paris), at
// 16x. Each step hands over to the next (the last half minute of each played), every train after a walk leaves (it
// isn't waiting for one that has gone), the walk's card clears once the train is under way, and the arrival card shows;
// and no errors (the shader of the street lamps' pools among them). A shot of each end in build/check/.
// Covers: src/sim/legs.ts src/sim/network.ts src/sim/skeleton.ts src/render/legs.ts src/render/world/lamps.ts
import { join } from 'node:path';

export default async function ({ open, ok, side, out }) {
  const ready = async page => { await page.waitForSelector('html[data-sim="ready"]', { timeout: 120000 }); await page.evaluate(() => window.__view.ready); };
  // (the journey asked for, loaded: the first page's start finished before the reload, so nothing of it navigates under
  // the next step, then the new page's load and its sim ready on the journey asked for)
  const load = async (page, ctx, from, to) => {
    await ready(page).catch(() => {});
    await ctx.addInitScript(([f, t]) => { window.__from = f; window.__to = t; }, [from, to]);
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(([f, t]) => document.documentElement.dataset.sim === 'ready' && window.__journey && window.__from === f && window.__to === t, [from, to], { timeout: 120000, polling: 250 });
    await page.evaluate(() => window.__view.ready);
  };
  const ride = async (from, to) => {
    const { ctx, page, errs } = await open({ width: 1280, height: 800 }, { seed: 1 });
    try {
      await load(page, ctx, from, to);
      // a page that navigates under the ride (it shouldn't) is a failure with its step, not a stopped group
      let navigated = null; page.on('framenavigated', f => { if (f === page.mainFrame() && !navigated) navigated = f.url(); });
      const steps = await page.evaluate(() => window.__journey.steps().map(s => s.kind));
      ok(`chain: ${from} to ${to} has its legs`, steps.length > 0, steps.join(' '));
      await page.evaluate(() => { const j = window.__journey; j.begin(false); j.setRate(16); j.pause(false); });
      let stuck = null, cards = [];
      for (let i = 0; i < steps.length; i++) {
        try {
          // the last half minute of step i, then on to the next (or the end)
          if (navigated) { stuck = { step: i, kind: steps[i], navigated }; break; }
          await page.evaluate(i => window.__journey.jumpToStep(i, -30), i);
          const moved = await page.waitForFunction(i => window.__journey.step > i || window.__journey.phase === 'arrived' || document.querySelector('.sheet:not(.gone) .arrived'), i, { timeout: 90000, polling: 250 }).then(() => true, () => false);
          if (!moved) { stuck = { step: i, kind: steps[i], snap: await page.evaluate(() => { const s = window.__journey.snapshot(); return { phase: s.phase, visible: s.visible, clock: s.clock, step: window.__journey.step }; }) }; break; }
          // a train after a walk: under way within a minute of journey time, the walk's card cleared
          if (steps[i] === 'walk' && steps[i + 1] === 'rail') {
            // (a train some way off, a real wait at the change, is joined just before it leaves: one that has gone would
            // show as its first call before the step's start, which the chain tests rule out)
            await page.waitForFunction(i => window.__journey.step > i, i, { timeout: 60000, polling: 250 }).catch(() => {});
            await page.evaluate(() => { const j = window.__journey, d = j.stops()[0]?.dep ?? 0; if (Number.isFinite(d) && d - j.t > 60) j.jumpTo(d - 20); });
            const going = await page.waitForFunction(() => { const s = window.__journey.snapshot(); return s.v > 0.5 && s.visible; }, null, { timeout: 60000, polling: 250 }).then(() => true, () => false);
            const card = await page.evaluate(() => window.__journey.legs().caption);
            cards.push({ step: i + 1, going, card });
          }
        } catch (e) {
          if (!/context was destroyed|navigat/i.test(String(e?.message))) throw e;
          navigated ??= 'during a step'; stuck = { step: i, kind: steps[i], navigated }; break;
        }
      }
      ok(`chain: ${from} to ${to}: the page stays on the journey to its end`, !navigated, String(navigated));
      ok(`chain: ${from} to ${to}: every step hands over to the next`, !stuck, JSON.stringify(stuck));
      ok(`chain: ${from} to ${to}: every train after a walk gets going, the walk's card gone`, cards.every(c => c.going && !c.card), JSON.stringify(cards));
      const arrived = await page.waitForFunction(() => !!document.querySelector('.sheet:not(.gone) .arrived'), null, { timeout: 90000, polling: 500 }).then(() => true, () => false);
      ok(`chain: ${from} to ${to}: the arrival card shows`, arrived);
      await page.screenshot({ path: join(out, `chain-${from}-${to}.png`) });
      ok(`chain: no errors from ${from} to ${to}`, !errs.length, errs.slice(0, 3).join(' | '));
    } finally { await ctx.close(); }
  };
  await side(
    () => ride('london-euston', 'paris-gare-du-nord'),
    () => ride('london-euston', 'london-waterloo'),
    // (a line built in another region's frame, measured in Manchester's: the Eurostar; Manchester to Fürth, onto Nuremberg's
    // line, rides end to end in the europe group)
    () => ride('stockport', 'paris-gare-du-nord'),
  );
}
