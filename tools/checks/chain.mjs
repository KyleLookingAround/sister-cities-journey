// A journey of several legs ridden to the end (src/sim/legs.ts, Trip): London Euston to Paris Gare du Nord (the walk to
// St Pancras, then the Eurostar), London Euston to Waterloo (Tube rides with walks out of sight between them), and from
// Manchester onto a line built in another region's frame (Stockport to Paris), at
// 16x. Each step hands over to the next (the last half minute of each played), every train after a walk leaves (it
// isn't waiting for one that has gone), the walk's card clears once the train is under way, and the arrival card shows;
// and no errors (the shader of the street lamps' pools among them). A shot of each end in build/check/.
// Covers: src/sim/legs.ts src/sim/network.ts src/sim/skeleton.ts src/render/traffic/legs.ts src/render/world/lamps.ts
import { join } from 'node:path';

export default async function ({ open, ok, side, out }) {
  const gone = e => /context was destroyed|navigat|Target closed|frame was detached/i.test(String(e?.message));
  // the page's own state, waited for after every navigation: loaded, its sim ready on the journey asked for (when one
  // is) and the view's first frame done
  const settled = async (page, from, to) => {
    for (let k = 0; ; k++) {
      try { return await settleOnce(page, from, to); } catch (e) { if (!gone(e) || k >= 3) throw e; }
    }
  };
  const settleOnce = async (page, from, to) => {
    await page.waitForLoadState('load');
    await page.waitForFunction(([f, t]) => document.documentElement.dataset.sim === 'ready' && !!window.__journey && !!window.__view && (!f || (window.__from === f && window.__to === t)), [from, to], { timeout: 120000, polling: 250 });
    await page.evaluate(() => window.__view.ready);
  };
  // an evaluate that waits for the page's own state first if it has navigated since it last settled, and once more if
  // a navigation lands under it (before the ride: a second try is safe; under the ride a navigation is a failure)
  const evaluator = (page, from, to) => {
    let moved = false; page.on('framenavigated', f => { if (f === page.mainFrame()) moved = true; });
    return async (fn, arg) => {
      for (let k = 0; ; k++) {
        try { if (moved) { moved = false; await settled(page, from, to); } return await page.evaluate(fn, arg); }
        catch (e) { if (!gone(e) || k >= 2) throw e; moved = true; }
      }
    };
  };
  const ride = async (from, to) => {
    const { ctx, page, errs } = await open({ width: 1280, height: 800 }, { seed: 1 });
    let phase = 'the first page';
    try {
      // the first page settled before the journey's (nothing of its start left to navigate under the next step), then
      // the journey asked for, loaded and settled
      await settled(page, null, null).catch(() => {});
      phase = 'loading the journey';
      await ctx.addInitScript(([f, t]) => { window.__from = f; window.__to = t; }, [from, to]);
      await page.reload({ waitUntil: 'load' }).catch(e => { if (!gone(e)) throw e; });
      await settled(page, from, to);
      const ev = evaluator(page, from, to);
      phase = 'reading its steps';
      const steps = await ev(() => window.__journey.steps().map(s => s.kind));
      ok(`chain: ${from} to ${to} has its legs`, steps.length > 0, steps.join(' '));
      // (a world that failed to build once rode unseen: the train in empty space)
      ok(`chain: ${from} to ${to} builds its world`, await page.evaluate(() => !!window.__view?.stats().world), '');
      // a page that navigates under the ride (it shouldn't) is a failure with its step, not a stopped group
      phase = 'riding';
      let navigated = null; page.on('framenavigated', f => { if (f === page.mainFrame() && !navigated) navigated = f.url(); });
      await page.evaluate(() => { const j = window.__journey; j.begin(false); j.setRate(16); j.pause(false); });
      let stuck = null, cards = [];
      for (let i = 0; i < steps.length; i++) {
        try {
          // the last half minute of step i, then on to the next (or the end)
          if (navigated) { stuck = { step: i, kind: steps[i], navigated }; break; }
          await page.evaluate(i => window.__journey.jumpToStep(i, -30), i);
          const moved = await page.waitForFunction(i => window.__journey.step > i || window.__journey.phase === 'arrived' || document.querySelector('.mini-slot:not([hidden]) .onward'), i, { timeout: 90000, polling: 250 }).then(() => true, () => false);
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
      const arrived = await page.waitForFunction(() => !!document.querySelector('.mini-slot:not([hidden]) .onward'), null, { timeout: 90000, polling: 500 }).then(() => true, () => false);
      ok(`chain: ${from} to ${to}: the arrival card shows`, arrived);
      await page.screenshot({ path: join(out, `chain-${from}-${to}.png`) });
      ok(`chain: no errors from ${from} to ${to}`, !errs.length, errs.slice(0, 3).join(' | '));
    } catch (e) {
      // (a failure with where it happened, not a stopped group)
      ok(`chain: ${from} to ${to} gets through ${phase}`, false, String(e?.message || e).split('\n')[0]);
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
