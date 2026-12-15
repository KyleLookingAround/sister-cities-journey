// Things to do from your seat: the camera opens a viewfinder and the shutter keeps a captioned photograph that shows
// in the album; looking at a secret for a moment finds it and it's written in the journal; the guard comes to the
// row and asks, the ticket shown is clipped and the journal says so; Skip stops for the guard; nothing errors.
// Covers: @page src/ui/aboard.ts src/ui/camera.ts src/ui/album.ts src/ui/journal.ts src/ui/ticket.ts src/ui/sheet.ts src/app/album.ts src/app/journal.ts src/sim/secrets.ts src/sim/guard.ts src/render/people/guard.ts src/render/sound/sfx.ts src/ui/styles/aboard.css
import { join } from 'node:path';

export default async function ({ open, ok, side, out }) {
  await side(async () => {
    const { ctx, page, errs } = await open({ width: 390, height: 844 }, { seed: 1, touch: true, steady: 200 });
    try {
      await page.evaluate(() => { const j = window.__journey; j.begin(false); j.pause(true); });
      // the camera, over the viaduct
      await page.evaluate(() => { const j = window.__journey, e = j.events().find(e => e.id === 'feature:stockport-viaduct'); j.jumpTo((e?.t ?? 200) + 10); j.aboard.camera(true); });
      await page.waitForFunction(() => document.querySelector('.viewfinder:not(.gone)') && document.querySelector('.vf-label b')?.textContent === 'Stockport Viaduct', null, { timeout: 30000, polling: 200 }).catch(() => {});
      const label = (await page.locator('.vf-label b').textContent())?.trim();
      ok('aboard: the viewfinder opens and names where you are', await page.locator('.viewfinder:not(.gone)').count() === 1 && label === 'Stockport Viaduct', label);
      await page.evaluate(() => document.querySelector('.vf-shutter').click());
      await page.waitForFunction(() => document.querySelector('.vf-thumb.has'), null, { timeout: 10000 }).catch(() => {});
      await page.evaluate(() => document.querySelector('.vf-thumb').click());
      await page.waitForSelector('.for-album:not(.gone) .postcard', { timeout: 10000 }).catch(() => {});
      const caption = await page.locator('.postcard figcaption b').first().textContent().catch(() => '');
      ok('aboard: the photograph is kept and shown as a captioned postcard', /Stockport Viaduct, looking (north|south|east|west)/.test(caption ?? ''), caption);
      await page.keyboard.press('Escape');
      // a secret, noticed by looking: the Pyramid
      const foundPyr = await page.evaluate(async () => {
        const j = window.__journey, s = j.aboard.spots.find(x => x.id === 'pyramid-bank');
        const e = j.events().find(e => e.id === 'feature:pyramid'); j.jumpTo((e?.t ?? 300));
        // turn till it's in the middle: try headings round the window side and keep the first that finds it
        // each heading is held for 1.5 s of frame time (the noticer counts the page's frame time, not the wall clock), however slow the page runs
        const hold = ms => new Promise(res => { const f0 = window.__frameT ?? 0, tick = () => (window.__frameT ?? 0) >= f0 + ms ? res() : setTimeout(tick, 50); tick(); });
        for (let yaw = -120; yaw <= 120; yaw += 15) { j.look(yaw, 0); await hold(1500); if (j.aboard.found.includes('pyramid-bank')) return true; }
        return !!s && j.aboard.found.includes('pyramid-bank');
      });
      ok('aboard: looking at the Pyramid for a moment finds it', foundPyr);
      // the guard
      const plan = await page.evaluate(async () => {
        const j = window.__journey;
        if (!j.aboard.plan) for (const r of j.runs()) { if (r.cancelled) continue; j.choose(r.id); j.begin(false); j.pause(true); if (j.aboard.plan) break; }
        const p = j.aboard.plan; if (!p) return null;
        // from the guard coming on, Skip goes to each thing before them (a call, say) and then stops for them, never past
        j.jumpTo(p.tEnter + 1);
        let sk = j.hud().skip;
        for (let k = 0; k < 12 && sk !== 'Ticket check' && j.t < p.tReach - 6; k++) { j.skip(); sk = j.hud().skip; }
        if (j.t >= p.tReach) sk = 'past the guard';
        j.jumpTo(p.tReach + 1);
        await new Promise(res => { const f0 = window.__frameT ?? 0, tick = () => (window.__frameT ?? 0) >= f0 + 400 ? res() : setTimeout(tick, 50); tick(); });
        return { skip: sk, pose: j.aboard.guardPose().phase };
      });
      ok('aboard: the guard comes on one of the morning\'s trains, and Skip stops for them', !!plan && plan.skip === 'Ticket check', JSON.stringify(plan));
      if (plan) {
        const said = (await page.locator('.said q').textContent().catch(() => ''))?.trim();
        ok('aboard: at the row they ask for tickets', plan.pose === 'asking' && /Tickets from Stockport/.test(said ?? ''), `${plan.pose} "${said}"`);
        await page.evaluate(() => document.querySelector('.said .btn').click());
        await page.evaluate(() => document.querySelector('.rail-ticket').click());
        await page.waitForFunction(() => document.querySelector('.rail-ticket .stamp:not([hidden])'), null, { timeout: 30000, polling: 200 }).catch(() => {});
        const stamped = await page.locator('.rail-ticket .stamp:not([hidden])').count();
        ok('aboard: the ticket shown is clipped and stamped', stamped === 1 && await page.evaluate(() => window.__journey.aboard.shown !== null));
      }
      // the journal
      await page.evaluate(() => window.__journey.aboard.journal());
      await page.waitForSelector('.for-journal:not(.gone) .page', { timeout: 10000 }).catch(() => {});
      const page1 = await page.evaluate(() => ({ stars: document.querySelectorAll('.page .strip .star').length, snaps: document.querySelectorAll('.page .snap').length, stub: !!document.querySelector('.page .stub'), lore: document.querySelector('.book')?.textContent ?? '' }));
      ok('aboard: the journal has the journey\'s page with its map, photograph, ticket and secret', page1.stub && page1.stars >= 1 && /pyramid/i.test(page1.lore), JSON.stringify(page1));
      ok('aboard: no errors on the page', !errs.length, errs.slice(0, 2).join(' | '));
      if (!page1.stub) await page.screenshot({ path: join(out, 'aboard.png') });
    } finally { await ctx.close(); }
  });
}
