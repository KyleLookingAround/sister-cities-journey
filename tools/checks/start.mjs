// The start screen at every size, so nothing is ever out of reach (a phone once showed it taller than the screen with
// its top cut off and no way to scroll back up): upright at 390x844, 390x664 (a browser's bars showing), 360x640 and
// 320x568, sideways at 844x390 and 740x360, and a desktop. At first the From and To fields and Start journey are fully
// on screen; every control on it can be scrolled into view, inside the screen and not covered by anything else (When
// and weather once sat over Your seat sideways); and nothing runs off its side. The board shows only the trains for the
// journey, the first three with More for the rest, and the station's other trains only behind All departures, which
// is remembered. The day is the best time to visit the destination unless a season is chosen: at 320 px the Season row
// fits, Winter moves the date into winter, and the choice is remembered.
// Covers: src/sim/season.ts src/app/season.ts src/app/prefs.ts src/ui/start.ts src/ui/board.ts src/ui/picker.ts src/ui/styles/ride.css src/ui/styles/picker.css src/ui/styles/account.css src/ui/styles/legs.css src/main.ts
export default async function ({ open, ok, side }) {
  const ready = page => page.waitForFunction(() => document.documentElement.dataset.sim === 'ready' && document.getElementById('loading')?.classList.contains('gone') && document.querySelector('section.start:not(.gone)') && document.documentElement.dataset.network === 'in', null, { timeout: 120000, polling: 100 }).catch(() => {});
  const SIZES = [['390x844', 390, 844, true], ['390x664', 390, 664, true], ['360x640', 360, 640, true], ['320x568', 320, 568, true], ['844x390', 844, 390, true], ['740x360', 740, 360, true], ['1280x800', 1280, 800, false]];
  await side(
    async () => {
      const { ctx, page, errs } = await open({ width: 320, height: 568 }, { seed: 1, touch: true, date: null });
      try {
        await ready(page); await page.waitForTimeout(400);
        const month = () => page.evaluate(() => document.querySelector('.start .when')?.textContent ?? '');
        const before = await month();
        ok('start: the day is the best time to visit (Manchester in July)', /July/.test(before), before);
        await page.evaluate(() => document.querySelector('.start .sky .btn').click());
        await page.waitForSelector('.sheet:not(.gone) [aria-label="Season"] button', { state: 'attached', timeout: 30000 });
        const fit = await page.evaluate(() => { const g = document.querySelector('.sheet:not(.gone) [aria-label="Season"]'), r = g.getBoundingClientRect(); return { n: g.querySelectorAll('button').length, left: r.left, right: r.right, sw: g.scrollWidth, cw: g.clientWidth }; });
        ok('start: the Season row fits at 320 px', fit.n === 5 && fit.left >= 0 && fit.right <= 320.5 && fit.sw <= fit.cw + 1, JSON.stringify(fit));
        await page.evaluate(() => [...document.querySelectorAll('.sheet:not(.gone) [aria-label="Season"] button')].find(b => b.textContent === 'Winter').click());
        await page.waitForFunction(b => document.querySelector('.start .when')?.textContent !== b, before, { timeout: 30000, polling: 200 }).catch(() => {});
        const after = await month();
        ok('start: Winter moves the day into winter', /December|January|February/.test(after), after);
        const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('twin-towns-prefs-v1') ?? '{}').season);
        ok('start: the season is remembered', saved === 'winter', String(saved));
        ok('start: no page errors choosing the season', errs.length === 0, errs.join(' | '));
      } finally { await ctx.close(); }
    },
    ...SIZES.map(([name, w, hgt, touch]) => async () => {
      const { ctx, page, errs } = await open({ width: w, height: hgt }, { seed: 1, touch });
      try {
        await ready(page); await page.waitForTimeout(400);
        const m = await page.evaluate(() => {
          const start = document.querySelector('section.start'), vw = innerWidth, vh = innerHeight;
          const inside = r => r.left >= -0.5 && r.top >= -0.5 && r.right <= vw + 0.5 && r.bottom <= vh + 0.5;
          start.scrollTop = 0;
          const first = ['.start [data-pick="from"]', '.start [data-pick="to"]', '.start .go .primary'].map(q => { const e = document.querySelector(q); return [q, !!e && inside(e.getBoundingClientRect())]; });
          // every control: scrolled into view, inside the screen, and the thing at its middle is itself
          const bad = [];
          const controls = [...start.querySelectorAll('button, select, input, [role="radio"]')].filter(e => e.offsetParent && !e.closest('.sheet') && getComputedStyle(e).visibility !== 'hidden');
          for (const e of controls) {
            e.scrollIntoView({ block: 'center', inline: 'nearest' });
            const r = e.getBoundingClientRect(), x = Math.min(vw - 1, Math.max(0, r.left + r.width / 2)), y = Math.min(vh - 1, Math.max(0, r.top + Math.min(r.height / 2, 20)));
            const hit = document.elementFromPoint(x, y);
            if (!inside(r) || !(hit === e || e.contains(hit))) bad.push(`${(e.textContent || e.getAttribute('aria-label') || e.tagName).trim().slice(0, 24)} ${inside(r) ? 'covered by ' + (hit?.className || hit?.tagName) : 'outside'}`);
          }
          start.scrollTop = 0;
          return { first, bad, controls: controls.length, wide: start.scrollWidth > start.clientWidth + 1 };
        });
        ok(`start: ${name}: From, To and Start journey on screen at first`, m.first.every(([, v]) => v), JSON.stringify(m.first));
        ok(`start: ${name}: every control reachable by scrolling, on screen and uncovered, nothing off the side`, m.controls > 8 && !m.bad.length && !m.wide, JSON.stringify({ n: m.controls, bad: m.bad.slice(0, 4), wide: m.wide }));
        ok(`start: ${name}: no errors`, !errs.length, errs.slice(0, 2).join(' | '));
      } finally { await ctx.close(); }
    }),
    async () => {
      // the board: the journey's trains only, the rest behind All departures (remembered), More beyond three
      const { ctx, page, errs } = await open({ width: 1280, height: 800 }, { seed: 1 });
      try {
        await ready(page);
        const board = () => page.evaluate(() => ({
          trains: [...document.querySelectorAll('.start .board .dep[role="radio"]')].filter(e => !e.hidden).map(e => ({ dest: e.querySelector('.dest')?.textContent, shown: getComputedStyle(e).display !== 'none' })),
          others: [...document.querySelectorAll('.start .board .dep.other')].filter(e => !e.hidden).map(e => e.querySelector('.dest')?.textContent),
          all: document.querySelector('.start .board .all')?.getAttribute('aria-pressed'), more: document.querySelector('.start .board .more-deps:not([hidden])')?.textContent ?? null,
          kept: JSON.parse(localStorage.getItem('twin-towns-prefs-v1') || '{}').allDeps,
        }));
        let b = await board();
        ok('start: the board shows only the trains for the journey', b.trains.length > 0 && b.trains.every(t => t.dest === 'Manchester Piccadilly') && !b.others.length && b.all === 'false', JSON.stringify(b));
        ok('start: at most three until More, which says how many more', b.trains.filter(t => t.shown).length <= 3 && (b.trains.length <= 3 ? b.more === null : b.more === `${b.trains.length - 3} more train${b.trains.length - 3 === 1 ? '' : 's'}`), JSON.stringify(b));
        if (b.more) {
          await page.evaluate(() => document.querySelector('.start .board .more-deps').click()); const o = await board();
          ok('start: More shows the rest', o.trains.every(t => t.shown) && o.more === 'Fewer trains', JSON.stringify(o));
        }
        await page.evaluate(() => document.querySelector('.start .board .all').click()); b = await board();
        ok('start: All departures adds the station\'s other trains, and is remembered', b.others.length > 0 && b.all === 'true' && b.kept === true, JSON.stringify(b));
        await page.reload(); await ready(page); b = await board();
        ok('start: still on after a reload, and off again when pressed', b.all === 'true' && b.others.length > 0 && await page.evaluate(() => { document.querySelector('.start .board .all').click(); return !document.querySelector('.start .board .dep.other'); }), JSON.stringify(b));
        ok('start: board, no errors', !errs.length, errs.slice(0, 2).join(' | '));
      } finally { await ctx.close(); }
    },
  );
}
