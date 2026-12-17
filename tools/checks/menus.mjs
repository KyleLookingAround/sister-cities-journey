// The menus: one sheet and one set of rows everywhere. The settings are short labelled sections (Sound, View and
// controls, Display, About) with Your look, riding and Start again at the top and the credits behind a row; Your look is
// a sheet of its own with the figure at the top and the choices grouped (coat, hat, scarf, glasses, bag), opened from the
// settings (Back returns there) and from the outside view; a choice changes the figure and is kept on the device. Every
// sheet has a title its dialog is named by, a Close, Escape and a tap outside go back a step, Tab stays inside it, focus
// goes back to what opened it, and its rows are 44 px or more. Nothing spills sideways at 320 px, and held sideways on a
// short screen the settings and Your look fit the screen.
// Covers: src/ui/sheet.ts src/ui/rows.ts src/ui/sheets.ts src/ui/look.ts src/ui/start.ts src/ui/hud.ts src/ui/whatsnew.ts src/ui/account.ts src/ui/styles/sheets.css src/ui/styles/tokens.css src/main.ts
const PREFS = 'twin-towns-prefs-v1';

/** Runs in the page: the open sheet (one at a time), what it's called, its rows and whether anything spills. */
const OPEN = () => {
  const open = [...document.querySelectorAll('.sheet:not(.gone)')];
  const s = open[0];
  if (!s) return { count: 0 };
  const by = s.getAttribute('aria-labelledby'), title = by ? document.getElementById(by)?.textContent ?? '' : s.getAttribute('aria-label') ?? '';
  const panel = s.querySelector('.sheet-panel') ?? s.firstElementChild, r = panel.getBoundingClientRect();
  const small = [...s.querySelectorAll('.row, .row-link, .btn, .seg button')].filter(e => e.offsetParent !== null).map(e => ({ e, r: e.getBoundingClientRect() }))
    .filter(({ e, r }) => r.height < 43.5 || (e.matches('.btn, .seg button') && r.width < 43.5)).map(({ e, r }) => `${e.getAttribute('aria-label') ?? e.textContent.trim().slice(0, 20)} ${Math.round(r.width)}x${Math.round(r.height)}`);
  const body = s.querySelector('.sheet-body');
  return {
    count: open.length, title, role: s.getAttribute('role'), modal: s.getAttribute('aria-modal'), cls: s.className,
    back: !!s.querySelector('.sheet-back:not([hidden])'), close: !!s.querySelector('.sheet-head .close'),
    inside: r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1,
    spill: body ? body.scrollWidth > body.clientWidth + 1 : false, small,
    sections: [...s.querySelectorAll('.set-label')].map(e => e.textContent),
  };
};

export default async function ({ open, ok, side }) {
  const go = async (vp, opts = {}) => {
    const r = await open(vp, { seed: 3, touch: vp.width < 900, ...opts });
    await r.page.waitForFunction(() => document.getElementById('loading')?.classList.contains('gone'), null, { timeout: 120000, polling: 250 }).catch(() => {});
    return r;
  };
  // focus, then click: as a keyboard or a tap that focuses would
  const tap = (page, sel) => page.evaluate(q => { const e = document.querySelector(q); if (!e) throw new Error('no ' + q); e.focus(); e.click(); }, sel);
  const key = (page, k, shift = false) => page.evaluate(([k, shift]) => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: k, shiftKey: shift, bubbles: true, cancelable: true })), [k, shift]);
  const state = page => page.evaluate(OPEN);
  // wait for the sheets' transitions to finish (a loaded machine can take a while over them)
  // (a sheet that's fetched when first asked for, Report a problem's, can come a moment after the tap: wait for one to be
  // open before waiting for it to finish rising, or it's measured half risen)
  const opened = page => page.waitForFunction(() => !!document.querySelector('.sheet:not(.gone)'), null, { timeout: 8000, polling: 100 }).catch(() => {});
  const wait = async page => { await page.waitForTimeout(200); await page.waitForFunction(() => !document.getAnimations().some(a => a.playState === 'running' && a.effect?.target?.closest?.('.sheet')), null, { timeout: 8000, polling: 100 }).catch(() => {}); };

  await side(
    async () => {
      const { ctx, page, errs } = await go({ width: 390, height: 844 });
      try {
        // the seat, from the start screen
        await tap(page, '.start .seat:not(.sky) .btn'); await wait(page);
        let s = await state(page);
        ok('menus: the seat opens as a sheet with its title and a Close', s.count === 1 && s.title === 'Your seat' && s.role === 'dialog' && s.modal === 'true' && s.close, JSON.stringify(s));
        ok('menus: the seat sheet rises from the bottom on an upright phone', /docked/.test(s.cls) && s.inside);
        ok('menus: the seat sheet rows are 44 px or more', s.small.length === 0, s.small.join(', '));
        await key(page, 'Escape'); await wait(page);
        ok('menus: Escape shuts the seat sheet and gives focus back to Change', (await state(page)).count === 0 && await page.evaluate(() => document.activeElement?.closest('.start .seat') !== null));
        // the settings
        await page.evaluate(() => window.__journey.begin(false));
        await page.waitForSelector('.hud:not(.gone)', { timeout: 60000 });
        await tap(page, '.hud [aria-label="Settings"]'); await wait(page);
        s = await state(page);
        ok('menus: the settings are short labelled sections, the most used first', JSON.stringify(s.sections) === JSON.stringify(['Sound', 'View and controls', 'Display', 'About']), JSON.stringify(s.sections));
        ok('menus: the settings start with Your look, Start again and Report a problem (riding with others is switched off)', await page.evaluate(() => { const top = document.querySelector('.for-settings .set'); return !!top?.querySelector('[data-row="look"]') && !top.querySelector('[data-row="riding"]') && !!top.querySelector('[data-row="restart"]') && !!top.querySelector('[data-row="report"]') && !top.querySelector('.set-label'); }));
        ok('menus: the credits wait behind a row, and the look picker is not in the settings', await page.evaluate(() => !document.querySelector('.for-settings .credits-text') && !!document.querySelector('.for-settings [data-row="credits"]') && !document.querySelector('.for-settings [data-look]')));
        ok('menus: the settings rows are 44 px or more', s.small.length === 0, s.small.join(', '));
        ok('menus: the settings use the one row layout and switches', await page.evaluate(() => [...document.querySelectorAll('.for-settings input[type=checkbox]')].every(i => i.classList.contains('switch') && i.getAttribute('role') === 'switch' && i.closest('.row'))));
        // Tab stays inside
        for (let i = 0; i < 40; i++) await page.keyboard.press('Tab');
        ok('menus: Tab stays inside the open sheet', await page.evaluate(() => !!document.activeElement?.closest('.sheet:not(.gone)')));
        // Your look from the settings
        await tap(page, '.for-settings [data-row="look"]'); await wait(page);
        s = await state(page);
        ok('menus: Your look opens over the settings with Back', s.count === 1 && s.title === 'Your look' && s.back && s.close, JSON.stringify(s));
        ok('menus: Your look shows the figure at the top, the choices grouped', await page.evaluate(() => {
          const b = document.querySelector('.for-look .sheet-body'); const first = b?.firstElementChild;
          return first?.matches('.look-view') && !!first.querySelector('svg') && JSON.stringify([...b.querySelectorAll('.look-group > .set-label')].map(e => e.textContent)) === JSON.stringify(['Coat', 'Hat', 'Scarf', 'Glasses', 'Bag']);
        }));
        ok('menus: Your look choices are 44 px or more', s.small.length === 0, s.small.join(', '));
        const before = await page.evaluate(() => document.querySelector('.for-look .look-view').innerHTML);
        const coat = await page.evaluate(k => { const c = JSON.parse(localStorage.getItem(k) || '{}').avatar?.coat ?? 0; const next = (c + 1) % 8; document.querySelector(`.for-look [aria-label="Coat"] button[data-i="${next}"]`).click(); return next; }, PREFS);
        await wait(page);
        ok('menus: a choice changes the figure and is kept on the device', await page.evaluate(([k, coat, before]) => JSON.parse(localStorage.getItem(k) || '{}').avatar?.coat === coat && document.querySelector('.for-look .look-view').innerHTML !== before && document.querySelector(`.for-look [aria-label="Coat"] button[data-i="${coat}"]`).getAttribute('aria-pressed') === 'true', [PREFS, coat, before]));
        await key(page, 'Escape'); await wait(page);
        s = await state(page);
        ok('menus: Escape goes back from Your look to the settings', s.count === 1 && s.title === 'Settings', JSON.stringify(s));
        ok('menus: the settings show the new look', await page.evaluate(() => document.querySelector('.for-settings [data-row="look"] .row-figure svg')?.outerHTML === document.querySelector('.for-look .look-view svg')?.outerHTML));
        // the credits behind their row; Back returns; Close shuts everything and focus goes back to Settings
        await tap(page, '.for-settings [data-row="credits"]'); await wait(page);
        s = await state(page);
        ok('menus: the credits open over the settings with Back', s.count === 1 && s.title === 'Credits' && s.back && await page.evaluate(() => document.querySelector('.for-credits .credits-text p')?.textContent.includes('OpenStreetMap')));
        await tap(page, '.for-credits .sheet-back'); await wait(page);
        ok('menus: Back returns to the settings', (await state(page)).title === 'Settings');
        await tap(page, '.for-settings [data-row="look"]'); await wait(page);
        await tap(page, '.for-look .close'); await wait(page);
        ok('menus: Close shuts the sheet and the settings under it, focus back on Settings', (await state(page)).count === 0 && await page.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Settings'));
        // a tap outside goes back a step too
        await tap(page, '.hud [aria-label="Settings"]'); await wait(page);
        await page.evaluate(() => { const s = document.querySelector('.sheet:not(.gone)'); s.dispatchEvent(new MouseEvent('click', { bubbles: true })); }); await wait(page);
        ok('menus: a tap outside shuts the settings', (await state(page)).count === 0);
        // Your look from the outside view, with no Back
        await page.evaluate(() => window.__journey.outside(true, 'alongside')); await wait(page);
        ok('menus: the outside view offers Your look', await page.evaluate(() => { const b = document.querySelector('.hud .views [aria-label="Your look"]'); return !!b && b.offsetParent !== null; }));
        await tap(page, '.hud .views [aria-label="Your look"]'); await wait(page);
        s = await state(page);
        ok('menus: Your look from outside has Close but no Back', s.count === 1 && s.title === 'Your look' && !s.back && s.close, JSON.stringify(s));
        await key(page, 'Escape'); await wait(page);
        ok('menus: Escape shuts it', (await state(page)).count === 0);
        // every sheet the journey offers: titled, inside the screen, nothing spilling
        for (const [name, how] of [['Journal', () => window.__journey.aboard.journal()], ['Album', () => window.__journey.aboard.album()]]) {
          await page.evaluate(how); await page.waitForTimeout(400); await wait(page);
          s = await state(page);
          ok(`menus: the ${name.toLowerCase()} is the one sheet, titled, with Close`, s.count === 1 && s.title === name && s.close && s.inside && !s.spill, JSON.stringify(s));
          await key(page, 'Escape'); await wait(page);
        }
        ok('menus: no page errors (upright phone)', errs.length === 0, errs.join(' | '));
      } finally { await ctx.close(); }
    },
    async () => {
      // 320 px wide: nothing spills sideways in any menu
      const { ctx, page, errs } = await go({ width: 320, height: 640 });
      try {
        const spills = [];
        for (const sel of ['.start .seat:not(.sky) .btn', '.start .sky .btn', '.start .foot .btn']) {
          if (!await page.evaluate(q => !!document.querySelector(q), sel)) continue;
          await tap(page, sel); await opened(page); await wait(page); const s = await state(page);
          if (!s.count || s.spill || !s.inside || s.small.length) spills.push(`${s.title}: ${JSON.stringify(s)}`);
          await key(page, 'Escape'); await wait(page);
        }
        await page.evaluate(() => window.__journey.begin(false)); await page.waitForSelector('.hud:not(.gone)', { timeout: 60000 });
        await tap(page, '.hud [aria-label="Settings"]'); await wait(page);
        for (const s of [await state(page)]) if (s.spill || !s.inside || s.small.length) spills.push(`${s.title}: ${JSON.stringify(s)}`);
        await tap(page, '.for-settings [data-row="look"]'); await wait(page);
        for (const s of [await state(page)]) if (s.spill || !s.inside || s.small.length) spills.push(`${s.title}: ${JSON.stringify(s)}`);
        ok('menus: at 320 px nothing spills sideways and every target is 44 px', spills.length === 0, spills.join(' | '));
        ok('menus: no page errors (320 px)', errs.length === 0, errs.join(' | '));
      } finally { await ctx.close(); }
    },
    async () => {
      // a short phone held sideways, and a desktop: the settings and Your look fit the screen
      for (const vp of [{ width: 740, height: 340 }, { width: 1440, height: 900 }]) {
        const { ctx, page, errs } = await go(vp);
        try {
          await page.evaluate(() => window.__journey.begin(false)); await page.waitForSelector('.hud:not(.gone)', { timeout: 60000 });
          await tap(page, '.hud [aria-label="Settings"]'); await wait(page);
          const set = await state(page);
          const cols = await page.evaluate(() => getComputedStyle(document.querySelector('.for-settings .sheet-body')).columnCount);
          ok(`menus: ${vp.width}x${vp.height} the settings fit the screen in two columns`, set.inside && !set.spill && cols === '2' && set.small.length === 0, `${cols} ${JSON.stringify(set)}`);
          await tap(page, '.for-settings [data-row="look"]'); await wait(page);
          const look = await state(page);
          ok(`menus: ${vp.width}x${vp.height} Your look fits the screen`, look.inside && !look.spill && look.small.length === 0, JSON.stringify(look));
          ok(`menus: no page errors (${vp.width}x${vp.height})`, errs.length === 0, errs.join(' | '));
        } finally { await ctx.close(); }
      }
    });
}
