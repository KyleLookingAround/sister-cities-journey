// What's new: a device's very first visit shows no card but marks the newest entry seen; a device that last saw an older
// entry gets the card once, after the start screen is up (its lines, More for the older entries, Close); the next load
// shows nothing; the settings' What's new row opens it any time.
// Covers: src/ui/whatsnew.ts src/app/whatsnew.ts src/data/whats-new/** tools/whats-new.mjs src/ui/sheets.ts src/ui/sheet.ts
const KEY = 'window-seat-whatsnew-v1';

export default async function ({ open, ok, side }) {
  await side(
    async () => {
      const { ctx, page, errs } = await open({ width: 1280, height: 800 }, { seed: 1, real: true });
      try {
        const ready = () => page.waitForSelector('html[data-sim="ready"]', { timeout: 180000 });
        // the card is decided once the start screen is up: wait for the start screen rather than a fixed delay
        const started = () => page.waitForFunction(() => document.querySelector('section.start:not(.gone)') && document.getElementById('loading')?.classList.contains('gone'), null, { timeout: 120000, polling: 250 }).catch(() => {});
        const tap = sel => page.evaluate(q => { const e = document.querySelector(q); if (!e) throw new Error('no ' + q); e.click(); }, sel);
        const shown = () => page.locator('.sheet.whatsnew:not(.gone)').count();
        await ready(); await started();
        const newest = await page.evaluate(k => localStorage.getItem(k), KEY);
        ok('whatsnew: a first visit shows no card and marks the newest seen', await shown() === 0 && !!newest, String(newest));
        await page.evaluate(k => localStorage.setItem(k, '"older"'), KEY);
        await page.reload(); await ready(); await started();
        ok('whatsnew: a newer entry shows the card over the start screen', await shown() === 1 && await page.locator('.whatsnew .wn li').count() > 2);
        ok('whatsnew: older entries wait under More', !(await page.locator('.wn-older').isVisible()));
        await tap('.whatsnew .wn-actions .btn:not(.primary)');
        ok('whatsnew: More shows the older entries', await page.locator('.wn-older').isVisible());
        await tap('.whatsnew .wn-actions .primary'); await page.waitForFunction(() => !document.querySelector('.sheet.whatsnew:not(.gone)'), null, { timeout: 20000, polling: 100 }).catch(() => {});
        ok('whatsnew: Close hides the card and marks it seen', await shown() === 0 && await page.evaluate(k => localStorage.getItem(k), KEY) === newest);
        await page.reload(); await ready(); await started();
        ok('whatsnew: it does not show again', await shown() === 0);
        await tap('.start .go .primary');
        await page.waitForSelector('.hud:not(.gone)', { timeout: 60000 }); await tap('.hud [aria-label="Settings"]');
        await page.waitForSelector('[data-row="whatsnew"]', { timeout: 30000 }); await tap('[data-row="whatsnew"]');
        await page.waitForFunction(() => document.querySelector('.sheet.whatsnew:not(.gone)'), null, { timeout: 20000, polling: 100 }).catch(() => {});
        ok('whatsnew: the settings link opens it', await shown() === 1);
        ok('whatsnew: no page errors', errs.length === 0, errs.join(' | '));
      } finally { await ctx.close(); }
    });
}
