// What's new: a device's very first visit shows no card but marks the newest entry seen; a device that last saw an older
// entry gets the card once, after the start screen is up (its lines, More for the older entries, Close); the next load
// shows nothing; the settings' What's new row opens it any time.
// Covers: src/ui/whatsnew.ts src/app/whatsnew.ts src/data/whats-new.json src/ui/sheets.ts
const KEY = 'window-seat-whatsnew-v1';

export default async function ({ open, ok, side }) {
  await side(
    async () => {
      const { ctx, page, errs } = await open({ width: 1280, height: 800 }, { seed: 1, real: true });
      try {
        const ready = () => page.waitForSelector('html[data-sim="ready"]', { timeout: 180000 });
        const shown = () => page.locator('.sheet.whatsnew:not(.gone)').count();
        await ready(); await page.waitForTimeout(1500);
        const newest = await page.evaluate(k => localStorage.getItem(k), KEY);
        ok('whatsnew: a first visit shows no card and marks the newest seen', await shown() === 0 && !!newest, String(newest));
        await page.evaluate(k => localStorage.setItem(k, '"older"'), KEY);
        await page.reload(); await ready(); await page.waitForTimeout(1500);
        ok('whatsnew: a newer entry shows the card over the start screen', await shown() === 1 && await page.locator('.whatsnew .wn li').count() > 2);
        ok('whatsnew: older entries wait under More', !(await page.locator('.wn-older').isVisible()));
        await page.click('.whatsnew .wn-actions .btn:not(.primary)');
        ok('whatsnew: More shows the older entries', await page.locator('.wn-older').isVisible());
        await page.click('.whatsnew .wn-actions .primary'); await page.waitForTimeout(400);
        ok('whatsnew: Close hides the card and marks it seen', await shown() === 0 && await page.evaluate(k => localStorage.getItem(k), KEY) === newest);
        await page.reload(); await ready(); await page.waitForTimeout(1500);
        ok('whatsnew: it does not show again', await shown() === 0);
        await page.click('.start .go .primary', { timeout: 60000 });
        await page.waitForSelector('.hud:not(.gone)'); await page.click('.hud [aria-label="Settings"]');
        await page.click('[data-row="whatsnew"]'); await page.waitForTimeout(500);
        ok('whatsnew: the settings link opens it', await shown() === 1);
        ok('whatsnew: no page errors', errs.length === 0, errs.join(' | '));
      } finally { await ctx.close(); }
    });
}
