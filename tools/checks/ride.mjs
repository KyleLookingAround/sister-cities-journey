// The ride: the page loads with no errors and draws its first frame; the start screen offers the morning's trains and
// Start dismisses it; the journey runs on the clock (4x moves it four times as fast); Skip moves on to each thing worth
// seeing in turn and the HUD names what's next; seated, the passenger is in the train, and at the end the arrival card
// shows. A phone at 320 px (touch) checks nothing in the HUD overlaps or falls off the screen. The journey: the start
// screen offers From and To over the network's places, Stockport to Manchester Piccadilly by default, its board captioned
// with the start; picking To Manchester Airport loads that journey, which changes at Piccadilly (Oxford Road has its
// real direct trains): across its concourse with the connection's departures on the HUD's board, ending at the airport; Neckarsulm to Heilbronn runs abroad; the lines the route builder built (Stockport to Hazel Grove, Béziers to Agde) and
// the skeleton's (Stockport and York to Edinburgh) plan and play; a blocked
// line takes the rail replacement coach as a short faded transfer that still counts its time. Screenshots of a failure
// go to build/check/.
// Covers: @page @sim tools/build-line.mjs tools/build-network.mjs src/sim/skeleton.ts src/data/network/skeleton src/boot.ts src/render/train.ts src/render/camera.ts src/render/sky.ts src/render/sound.ts src/data/disruption.json src/sim/legs.ts src/sim/bus.ts src/sim/walk.ts src/sim/connections.ts src/render/legs.ts src/render/bus.ts src/render/concourse.ts src/render/walk.ts src/ui/legs.ts src/ui/loading.ts index.html
import { join } from 'node:path';

export default async function ({ open, ok, side, out }) {
  await side(
    async () => {
      const { ctx, page, errs } = await open({ width: 1280, height: 800 }, { seed: 1, steady: 200 });
      try {
        const ready = await page.evaluate(() => document.documentElement.dataset.sim === 'ready');
        ok('ride: the page draws its first frame', ready);
        const runs = await page.evaluate(() => window.__journey.runs());
        ok('ride: the start screen offers the morning\'s trains', runs.length >= 1 && await page.locator('.start .dep:not(.other)').count() === runs.length, JSON.stringify(runs));
        await page.evaluate(() => document.querySelector('.start .go .primary').click());
        const begun = await page.waitForFunction(() => window.__journey.phase && document.querySelector('.start.gone'), null, { timeout: 20000, polling: 250 }).then(() => true, () => false);
        ok('ride: Start dismisses the start screen and shows the HUD', begun && await page.locator('.hud:not(.gone)').count() === 1);
        // the clock runs: the journey's time moves on with the page's frame time (not the wall clock, which a loaded machine
        // stretches), and at 4x it moves four times as far for the same frame time
        const sample = () => page.evaluate(() => ({ t: window.__journey.t, f: window.__frameT ?? 0 }));
        const frames = async ms => { const { f } = await sample(); await page.waitForFunction(f => (window.__frameT ?? 0) >= f, f + ms, { timeout: 120000, polling: 100 }).catch(() => {}); };
        const a = await sample(); await frames(1500); const b = await sample();
        await page.evaluate(() => window.__journey.setRate(4));
        const c = await sample(); await frames(1500); const d = await sample();
        const r1 = (b.t - a.t) / Math.max(1, b.f - a.f), r4 = (d.t - c.t) / Math.max(1, d.f - c.f);
        ok('ride: the journey runs on the clock, faster at 4x', r1 > 0 && r4 > 2.5 * r1, `${a.t.toFixed(1)} ${b.t.toFixed(1)} ${d.t.toFixed(1)} per frame second ${(r1 * 1000).toFixed(2)} ${(r4 * 1000).toFixed(2)}`);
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
        const card = await page.waitForFunction(() => !!document.querySelector('.mini-slot:not([hidden]) .onward'), null, { timeout: 90000, polling: 500 }).then(() => true, () => false);
        const cardText = card ? await page.locator('.onward .ow-at').textContent() : '';
        ok('ride: the arrival card shows at Piccadilly', card && /Manchester Piccadilly · \d\d:\d\d/.test(cardText ?? ''), cardText);
        ok('ride: no errors on the page', !errs.length, errs.slice(0, 2).join(' | '));
        if (!ready || !begun) await page.screenshot({ path: join(out, 'ride-desktop.png') });
      } finally { await ctx.close(); }
    },
    async () => {
      const { ctx, page, errs } = await open({ width: 320, height: 640 }, { seed: 2, touch: true });
      try {
        await page.evaluate(() => { const j = window.__journey; j.begin(false); j.pause(true); j.jumpToEvent('arrive', -10); });
        await page.waitForFunction(() => document.querySelector('.hud:not(.gone) .where') && document.querySelector('.hud .where')?.textContent?.trim(), null, { timeout: 20000, polling: 200 }).catch(() => {});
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
    async () => {
      // the journey, and on to the airport (wide enough that the HUD's board shows without opening it)
      const { ctx, page, errs } = await open({ width: 1280, height: 800 }, { seed: 1 });
      try {
        const trip = await page.evaluate(() => { document.querySelector('.start [data-pick="from"]').click(); const starts = [...document.querySelectorAll('[data-picker] [role="option"][data-id]')].map(o => o.querySelector('.pk-name').textContent); document.querySelector('[data-picker] [aria-label="Close"]').click(); return { from: document.querySelector('.start [data-pick="from"] b')?.textContent, to: document.querySelector('.start [data-pick="to"] b')?.textContent,
          starts, cap: document.querySelector('.start .board .cap')?.textContent,
          ways: [...document.querySelectorAll('.start .way-pick .seg button')].map(b => b.textContent.trim()) }; });
        ok('ride: the start screen offers From and To over the network, Stockport to Manchester Piccadilly by train, the board at Stockport',
          trip.from === 'Stockport' && trip.to === 'Manchester Piccadilly' && ['Stockport', 'Heaton Chapel', 'Levenshulme', 'Manchester Piccadilly'].every(n => trip.starts.includes(n)) && /Stockport/.test(trip.cap ?? '') && trip.ways.length === 1 && /Piccadilly/.test(trip.ways[0]), JSON.stringify(trip));
        // (from inside the page: in software GL a frame of the start screen's scene can take seconds, and Playwright's
        // waits for the element give up before the page answers)
        await Promise.all([page.waitForNavigation({ timeout: 120000 }), page.evaluate(() => { document.querySelector('.start [data-pick="to"]').click(); document.querySelector('[data-picker] [role="option"][data-id="manchester-airport"]').click(); })]);
        await page.waitForFunction(() => document.documentElement.dataset.sim === 'ready', null, { timeout: 60000 }).catch(() => {});
        const name = await page.evaluate(() => [document.querySelector('.start h2')?.textContent, [...document.querySelectorAll('.start .way-pick .seg button')].map(b => b.textContent.trim())]);
        ok('ride: To Manchester Airport loads that journey, changing at Piccadilly', /Airport/.test(name[0] ?? '') && /Change at Manchester Piccadilly/.test(name[1].join()), JSON.stringify(name));
        const steps = await page.evaluate(() => { const j = window.__journey; j.begin(false); j.pause(true); return j.steps().map(s => s.kind); });
        ok('ride: on to the airport is the train, the concourse and the connection', JSON.stringify(steps) === '["rail","walk","rail"]', JSON.stringify(steps));
        await page.evaluate(() => window.__journey.jumpToStep(1, 5));
        // (the board waited on, up to 180 s: in CI's software GL the walk-in after a jump took 65 s to show it, near the
        // 90 s it had; raised 14 December, with skeleton-europe away, the coordinator agreeing)
        const b0 = Date.now();
        const board = await page.waitForFunction(() => { const b = document.querySelector('.hud .board.mini'); return b && b.offsetParent && /Piccadilly/.test(b.querySelector('.cap')?.textContent ?? '') && b.querySelectorAll('.dep').length > 0; }, null, { timeout: 180000, polling: 250 }).then(() => true, () => false);
        const mine = await page.locator('.hud .board.mini .dep[aria-current="true"] .dest').first().textContent().catch(() => '');
        const late = board ? '' : await page.evaluate(() => { const b = document.querySelector('.hud .board.mini'); return JSON.stringify({ el: !!b, shown: !!b?.offsetParent, cap: b?.querySelector('.cap')?.textContent ?? null, deps: b?.querySelectorAll('.dep').length ?? 0, step: window.__journey.step, t: window.__journey.t }); });
        ok('ride: crossing the concourse, the HUD\'s board shows the connection\'s departures', board && !!mine, `${mine} in ${((Date.now() - b0) / 1000).toFixed(0)} s ${late}`);
        await page.evaluate(() => { const j = window.__journey; j.jumpToStep(2, 0); j.jumpTo(j.duration + 2); });
        // polled on a timer, not per frame: the frames by the airport can be slow while its tiles load in software GL
        const card = await page.waitForFunction(() => document.querySelector('.mini-slot:not([hidden]) .onward'), null, { timeout: 30000, polling: 250 }).then(() => true, () => false);
        const cardText = card ? await page.evaluate(() => document.querySelector('.mini-slot:not([hidden]) .onward .ow-at')?.textContent ?? '') : '';
        ok('ride: on to the airport ends at the airport', card && /Manchester Airport · \d\d:\d\d/.test(cardText ?? ''), cardText);
        ok('ride: no errors on the way to the airport', !errs.length, errs.slice(0, 2).join(' | '));
      } finally { await ctx.close(); }
    },
    async () => {
      // abroad: Neckarsulm to Heilbronn, its own region and board
      const { ctx, page, errs } = await open({ width: 1280, height: 800 }, { seed: 1 });
      try {
        await ctx.addInitScript(() => { window.__from = 'neckarsulm'; window.__to = 'heilbronn-hbf'; });
        await page.reload(); await page.waitForFunction(() => document.documentElement.dataset.sim === 'ready', null, { timeout: 60000 }).catch(() => {});
        const s = await page.evaluate(() => ({ h2: document.querySelector('.start h2')?.textContent, cap: document.querySelector('.start .board .cap')?.textContent, runs: window.__journey.runs().length }));
        ok('ride: Neckarsulm to Heilbronn runs abroad, its board at Neckarsulm', /Heilbronn/.test(s.h2 ?? '') && /Neckarsulm/.test(s.cap ?? '') && s.runs >= 1, JSON.stringify(s));
        ok('ride: no errors abroad', !errs.length, errs.slice(0, 2).join(' | '));
        // the lines the route builder built: Stockport to Hazel Grove (a tile set of Greater Manchester's) and Béziers to
        // Agde (a region of its own, tier 1) and Cadolzburg to Nuremberg both ways (Bavaria's open geodata, a diesel unit through Fürth): each plans, offers its trains, and starts with its world in
        // and the skeleton (tier 0): Stockport to Edinburgh changes onto it, York to Edinburgh starts in a bare region
        for (const [from, to, at] of [['stockport', 'hazel-grove', 'Stockport'], ['beziers', 'agde', 'Béziers'], ['cadolzburg', 'nurnberg-hauptbahnhof', 'Cadolzburg'], ['nurnberg-hauptbahnhof', 'cadolzburg', 'N.rnberg'], ['stockport', 'edinburgh-waverley', 'Stockport'], ['york', 'edinburgh-waverley', 'York']]) {
          await ctx.addInitScript(([f, t]) => { window.__from = f; window.__to = t; }, [from, to]);
          await page.reload(); await page.waitForFunction(() => document.documentElement.dataset.sim === 'ready', null, { timeout: 90000 }).catch(() => {});
          const b = await page.evaluate(() => { const j = window.__journey; const n = j.runs().length; j.begin(false); j.pause(true); j.jumpTo(j.duration * 0.5); return { h2: document.querySelector('.start h2')?.textContent, cap: document.querySelector('.start .board .cap')?.textContent, runs: n, steps: j.steps().map(s => s.kind) }; });
          ok(`ride: a line plays, ${from} to ${to}`, b.runs >= 1 && b.steps.includes('rail') && new RegExp(at).test(b.cap ?? ''), JSON.stringify(b));
          ok(`ride: no errors on ${from} to ${to}`, !errs.length, errs.slice(0, 2).join(' | '));
        }
      } finally { await ctx.close(); }
    },
    async () => {
      // a blocked line: the rail replacement coach, a short faded transfer
      const { ctx, page, errs } = await open({ width: 390, height: 844 }, { seed: 1, touch: true });
      try {
        await ctx.addInitScript(() => { window.__blocked = true; });
        await page.reload(); await page.waitForFunction(() => document.documentElement.dataset.sim === 'ready', null, { timeout: 60000 }).catch(() => {});
        const notice = (await page.locator('.start .way-notice').textContent().catch(() => ''))?.trim();
        ok('ride: a blocked line says so on the start screen', /No trains between Stockport and Manchester Piccadilly/.test(notice ?? '') && await page.locator('.start .way-notice:not([hidden])').count() === 1, notice);
        const st = await page.evaluate(() => { const j = window.__journey; j.begin(false); j.pause(true); return j.steps(); });
        const coach = st[1];
        ok('ride: the way is the walk to the coach and the coach, cut short', JSON.stringify(st.map(s => s.kind)) === '["walk","bus"]' && !!coach?.cut && coach.cut.to - coach.cut.from > 120, JSON.stringify(st.map(s => [s.kind, s.cut ?? null])));
        if (coach?.cut) {
          const r = await page.evaluate(async c => { const j = window.__journey; j.jumpToStep(1, c.from - 1); j.pause(false); j.setRate(4); await new Promise(res => { const tick = () => j.t >= c.to || j.step !== 1 ? res() : setTimeout(tick, 100); tick(); }); j.pause(true); return { t: j.t, step: j.step, hud: j.hud().line1 }; }, coach.cut);
          const fade = await page.waitForFunction(() => window.__journey.legs().fade > 0.3, null, { timeout: 10000, polling: 100 }).then(() => true, () => false);
          const lg = await page.evaluate(() => window.__journey.legs());
          ok('ride: the coach fades across the road, and the clock still counts the time', r.step === 1 && r.t >= coach.cut.to && fade && /minutes later/.test(lg.caption), JSON.stringify({ ...r, fade: lg.fade, caption: lg.caption }));
        }
        await page.evaluate(() => { const j = window.__journey; j.jumpToStep(1, -0.5); j.pause(false); });
        const card = await page.waitForFunction(() => !!document.querySelector('.mini-slot:not([hidden]) .onward'), null, { timeout: 90000, polling: 500 }).then(() => true, () => false);
        const cardText = card ? await page.locator('.onward .ow-at').textContent() : '';
        ok('ride: the coach arrives at Piccadilly', card && /Manchester Piccadilly/.test(cardText ?? ''), cardText);
        ok('ride: no errors on the replacement coach', !errs.length, errs.slice(0, 2).join(' | '));
      } finally { await ctx.close(); }
    },
  );
}
