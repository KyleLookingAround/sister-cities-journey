// The ride: the page loads with no errors and draws its first frame; the start screen offers the morning's trains and
// Start dismisses it; the journey runs on the clock (4x moves it four times as fast); Skip moves on to each thing worth
// seeing in turn and the HUD names what's next; seated, the passenger is in the train, and at the end the arrival card
// shows. A phone at 320 px (touch) checks nothing in the HUD overlaps or falls off the screen. Screenshots of a failure
// go to build/check/.
// Covers: @page @sim src/render/train.ts src/render/camera.ts src/render/sky.ts src/render/sound.ts src/data/disruption.json
import { join } from 'node:path';

export default async function ({ open, ok, side, out }) {
  await side(
    async () => {
      const { ctx, page, errs } = await open({ width: 1280, height: 800 }, { seed: 1 });
      try {
        const ready = await page.evaluate(() => document.documentElement.dataset.sim === 'ready');
        ok('ride: the page draws its first frame', ready);
        const runs = await page.evaluate(() => window.__journey.runs());
        ok('ride: the start screen offers the morning\'s trains', runs.length >= 1 && await page.locator('.start .dep').count() === runs.length, JSON.stringify(runs));
        await page.click('.start .go .primary', { timeout: 60000 });
        const begun = await page.waitForFunction(() => window.__journey.phase && document.querySelector('.start.gone'), null, { timeout: 20000, polling: 250 }).then(() => true, () => false);
        ok('ride: Start dismisses the start screen and shows the HUD', begun && await page.locator('.hud:not(.gone)').count() === 1);
        // the clock runs: a second or so of real time moves it on, and 4x four times as fast
        const t0 = await page.evaluate(() => window.__journey.t); await page.waitForTimeout(1500);
        const t1 = await page.evaluate(() => window.__journey.t);
        await page.evaluate(() => window.__journey.setRate(4)); await page.waitForTimeout(1500);
        const t2 = await page.evaluate(() => window.__journey.t);
        ok('ride: the journey runs on the clock, faster at 4x', t1 > t0 && (t2 - t1) > 2.5 * (t1 - t0), `${t0.toFixed(1)} ${t1.toFixed(1)} ${t2.toFixed(1)}`);
        await page.evaluate(() => window.__journey.setRate(1));
        // skip: to the train arriving, then the seat, then each thing worth seeing; the HUD names the next
        const steps = [];
        for (let k = 0; k < 40; k++) {
          const label = (await page.locator('.controls .skip span').textContent())?.trim();
          const before = await page.evaluate(() => window.__journey.t);
          if (await page.locator('.controls .skip').isDisabled()) break;
          await page.evaluate(() => document.querySelector('.controls .skip').click());
          const after = await page.evaluate(() => window.__journey.t);
          steps.push({ label, before, after });
          if (!(after > before)) break;
          if (await page.evaluate(() => window.__journey.phase) === 'arrived') break;
        }
        ok('ride: Skip moves on every time', steps.length > 3 && steps.every(s => s.after > s.before), JSON.stringify(steps.slice(0, 4)));
        ok('ride: the first skip is to the train arriving, the second to the seat', steps[0]?.label === 'Train arrives' && steps[1]?.label === 'Your seat', `${steps[0]?.label}, ${steps[1]?.label}`);
        const names = steps.map(s => s.label);
        ok('ride: Skip reaches each call and the end', ['Heaton Chapel', 'Levenshulme', 'Manchester Piccadilly'].every(n => names.includes(n)), names.join(' | '));
        // seated, in the train; the HUD's next stop
        await page.evaluate(() => { const j = window.__journey; j.jumpToEvent('call:levenshulme', -60); });
        await page.waitForFunction(() => document.querySelector('.where .line1')?.textContent === 'Next: Levenshulme', null, { timeout: 20000, polling: 250 }).catch(() => {});
        const s = await page.evaluate(() => window.__journey.snapshot());
        const line1 = (await page.locator('.where .line1').textContent())?.trim();
        ok('ride: seated in the train, and the HUD shows the next stop', s.phase === 'seated' && s.pax.where === 'train' && line1 === 'Next: Levenshulme', `${s.phase} ${s.pax.where} "${line1}"`);
        // the end
        await page.evaluate(() => { const j = window.__journey; j.jumpTo(j.duration + 2); });
        const card = await page.waitForSelector('.sheet:not(.gone) .arrived', { timeout: 20000 }).then(() => true, () => false);
        const cardText = card ? await page.locator('.arrived .big').textContent() : '';
        ok('ride: the arrival card shows at Piccadilly', card && /Manchester Piccadilly · \d\d:\d\d/.test(cardText ?? ''), cardText);
        ok('ride: no errors on the page', !errs.length, errs.slice(0, 2).join(' | '));
        if (!ready || !begun) await page.screenshot({ path: join(out, 'ride-desktop.png') });
      } finally { await ctx.close(); }
    },
    async () => {
      const { ctx, page, errs } = await open({ width: 320, height: 640 }, { seed: 2, touch: true });
      try {
        await page.evaluate(() => { const j = window.__journey; j.begin(false); j.pause(true); j.jumpToEvent('arrive', -10); });
        await page.waitForTimeout(800);
        const boxes = await page.evaluate(() => [...document.querySelectorAll('.hud .where, .hud .tools .btn, .hud .controls')].filter(e => e.offsetParent).map(e => { const r = e.getBoundingClientRect(); return { c: e.className, x: r.left, y: r.top, r: r.right, b: r.bottom }; }));
        const inside = boxes.every(b => b.x >= 0 && b.y >= 0 && b.r <= 320.5 && b.b <= 640.5);
        const hit = (a, b) => a.x < b.r - 0.5 && b.x < a.r - 0.5 && a.y < b.b - 0.5 && b.y < a.b - 0.5;
        const clash = boxes.some((a, i) => boxes.some((b, k) => k > i && hit(a, b)));
        ok('ride: at 320 px the HUD fits the screen and nothing overlaps', inside && !clash, JSON.stringify(boxes));
        const small = await page.evaluate(() => [...document.querySelectorAll('.hud *')].filter(e => e.offsetParent && e.childNodes.length && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())).map(e => parseFloat(getComputedStyle(e).fontSize)).filter(f => f < 12).length);
        ok('ride: no text under 12 px', small === 0, `${small} too small`);
        const targets = await page.evaluate(() => [...document.querySelectorAll('.hud button')].filter(e => e.offsetParent).map(e => e.getBoundingClientRect()).filter(r => r.height < 38 || r.width < 38).length);
        ok('ride: touch targets are big enough', targets === 0, `${targets} small`);
        ok('ride: no errors on the phone', !errs.length, errs.slice(0, 2).join(' | '));
        if (!inside || clash) await page.screenshot({ path: join(out, 'ride-320.png') });
      } finally { await ctx.close(); }
    },
  );
}
