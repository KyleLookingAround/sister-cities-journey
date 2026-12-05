// A journey of several legs ridden to the end (src/sim/legs.ts, Trip): London Euston to Paris Gare du Nord (the walk to
// St Pancras, then the Eurostar) and London Euston to Waterloo (Tube rides with walks out of sight between them), at
// 16x. Each step hands over to the next (the last half minute of each played), every train after a walk leaves (it
// isn't waiting for one that has gone), the walk's card clears once the train is under way, and the arrival card shows;
// and no errors (the shader of the street lamps' pools among them). A shot of each end in build/check/.
// Covers: src/sim/legs.ts src/sim/network.ts src/render/legs.ts src/render/world/lamps.ts
import { join } from 'node:path';

export default async function ({ open, ok, side, out }) {
  const ready = async page => { await page.waitForSelector('html[data-sim="ready"]', { timeout: 120000 }); await page.evaluate(() => window.__view.ready); };
  const ride = async (from, to) => {
    const { ctx, page, errs } = await open({ width: 1280, height: 800 }, { seed: 1 });
    try {
      await ctx.addInitScript(([f, t]) => { window.__from = f; window.__to = t; }, [from, to]);
      await page.reload(); await ready(page);
      const steps = await page.evaluate(() => window.__journey.steps().map(s => s.kind));
      ok(`chain: ${from} to ${to} has its legs`, steps.length > 0, steps.join(' '));
      await page.evaluate(() => { const j = window.__journey; j.begin(false); j.setRate(16); j.pause(false); });
      let stuck = null, cards = [];
      for (let i = 0; i < steps.length; i++) {
        // the last half minute of step i, then on to the next (or the end)
        await page.evaluate(i => window.__journey.jumpToStep(i, -30), i);
        const moved = await page.waitForFunction(i => window.__journey.step > i || window.__journey.phase === 'arrived' || document.querySelector('.sheet:not(.gone) .arrived'), i, { timeout: 90000, polling: 250 }).then(() => true, () => false);
        if (!moved) { stuck = { step: i, kind: steps[i], snap: await page.evaluate(() => { const s = window.__journey.snapshot(); return { phase: s.phase, visible: s.visible, clock: s.clock, step: window.__journey.step }; }) }; break; }
        // a train after a walk: under way within a minute of journey time, the walk's card cleared
        if (steps[i] === 'walk' && steps[i + 1] === 'rail') {
          const going = await page.waitForFunction(() => { const s = window.__journey.snapshot(); return s.v > 0.5 && s.visible; }, null, { timeout: 60000, polling: 250 }).then(() => true, () => false);
          const card = await page.evaluate(() => window.__journey.legs().caption);
          cards.push({ step: i + 1, going, card });
        }
      }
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
  );
}
