// The journey picker on the start screen: From and To show the journey loaded, the same as the title, whichever
// journey that is (the start screen once showed one journey's title over another's choices); the journey's words come
// from the planner; the From sheet opens on All stations (its tabs Saved, Iconic and All stations) with the search
// focused, every start grouped by country and region, and a chip for each country; a country chip filters the list,
// is remembered, and a station it hides says so when searched for; the search ignores accents and case, keys move
// through the list and the tabs, a station is found by its English name and its names in the other languages there
// (Cologne, Munich, Brussels, Brussel), a station that can't be chosen says why, and Escape closes it changing nothing, focus
// back on the field; Iconic shows only the journeys the network can plan, as cards, searchable by their tags; a From
// that can't reach To opens To from it, and closing that changes nothing either; choosing To loads that journey,
// which then shows its change and the journey left as a recent one, to save; saved journeys are kept on the device,
// renamed, removed and put back, open first on Saved, and load when chosen; the trip panel's Save saves the journey
// loaded; the swap goes where there's a train back (not to Heilbronn, where none starts on the built lines the page starts with); and on a phone (portrait, landscape, 320 px) the sheet fills
// the screen with big enough targets and nothing off its side, on All stations and on Iconic. The Daily journey: a
// card on the start screen and at the top of From, the same journey for a date; tapping it loads it, which it then
// says; riding it three quarters of the way keeps the streak (on the device, by local date) and stamps the journal
// page with the day; the card shows the streak and that it was ridden today; and Solo shows no count of others.
// Covers: src/sim/daily.ts src/ui/journal.ts src/ui/picker.ts src/ui/styles/picker.css src/ui/start.ts src/sim/stations.ts src/data/iconic.json src/app/network.ts src/app/prefs.ts
import { readFileSync } from 'node:fs';
// the iconic journeys by their rating (only a passed one shows: src/app/network.ts), and those of them whose lines are built
// in every page here (the rest plan once the skeleton is in)
const ICONIC = JSON.parse(readFileSync(new URL('../../src/data/iconic.json', import.meta.url), 'utf8')).journeys;
const id = j => `${j.from}>${j.to}`;
const RATINGS = JSON.parse(readFileSync(new URL('../../src/data/ratings.json', import.meta.url), 'utf8')).journeys ?? {};
const passed = j => !!RATINGS[id(j)]?.iconic;
const RATED = { pass: ICONIC.filter(passed).map(id), fail: ICONIC.filter(j => !passed(j)).map(id), viaduct: ICONIC.filter(j => passed(j) && /viaduct/i.test([j.name, j.why, ...j.tags].join(' '))).map(id) };
const PLANS = ['stockport>piccadilly', 'thusis>st-moritz', 'beziers>agde', 'london-st-pancras-international>paris-gare-du-nord', 'levanto>la-spezia-centrale'];
// the ones every page here shows (none until a journey clears the iconic bar: src/data/ratings.json)
const SHOWN = RATED.pass.filter(j => PLANS.includes(j));

export default async function ({ open, ok, side }) {
  const ready = page => page.waitForFunction(() => document.documentElement.dataset.sim === 'ready' && document.getElementById('loading')?.classList.contains('gone') && document.querySelector('section.start:not(.gone)') && document.documentElement.dataset.network === 'in', null, { timeout: 120000, polling: 100 }).catch(() => {});
  const state = page => page.evaluate(() => ({
    title: document.querySelector('.start h2')?.textContent,
    from: document.querySelector('.start [data-pick="from"] b')?.textContent, to: document.querySelector('.start [data-pick="to"] b')?.textContent,
    line: document.querySelector('.start .trip-line')?.textContent, swap: !document.querySelector('.start .trip .swap')?.disabled,
    open: !!document.querySelector('[data-picker]:not(.gone)'), sheet: document.querySelector('[data-picker] h3')?.textContent, sub: document.querySelector('[data-picker] .pk-sub')?.textContent,
    opts: [...document.querySelectorAll('[data-picker] [role="option"]')].map(o => ({ id: o.dataset.id ?? o.dataset.journey, name: o.querySelector('.pk-name').textContent, line: o.querySelector('.pk-line').textContent, off: o.getAttribute('aria-disabled') === 'true' })),
    heads: [...document.querySelectorAll('[data-picker] .pk-head')].map(e => e.textContent), more: [...document.querySelectorAll('[data-picker]:not(.gone) .pk-more')].some(e => !e.hidden), cards: [...document.querySelectorAll('[data-picker] .pk-card')].filter(e => e.offsetParent).length,
    focus: document.activeElement?.matches('[data-picker] input[type=search]') ? 'search' : document.activeElement?.dataset?.pick ?? document.activeElement?.dataset?.tab ?? document.activeElement?.tagName,
    tab: document.querySelector('[data-picker] [role="tab"][aria-selected="true"]')?.dataset.tab ?? null, tabs: [...document.querySelectorAll('[data-picker] [role="tab"]')].map(t => t.textContent),
    chips: [...document.querySelectorAll('[data-picker] .pk-chip')].filter(e => e.offsetParent).map(c => (c.getAttribute('aria-pressed') === 'true' ? '*' : '') + c.textContent),
    rows: [...document.querySelectorAll('[data-picker] .pk-row')].map(r => r.dataset.journey + ':' + (r.querySelector('b')?.textContent ?? r.querySelector('input')?.value)),
    iconic: [...document.querySelectorAll('[data-picker] .pk-cards .pk-card')].map(c => c.dataset.journey),
    save: document.querySelector('.start .trip .save')?.getAttribute('aria-pressed'),
    prefs: JSON.parse(localStorage.getItem('twin-towns-prefs-v1') || '{}'),
    active: document.querySelector('[data-picker] input')?.getAttribute('aria-activedescendant') ?? null,
  }));
  const matches = s => s.title === `${s.from} to ${s.to}`;
  // the page is busy drawing, so act through the page itself (as the other groups do), not by locator
  const click = (page, q) => page.evaluate(q => { const e = document.querySelector(q); if (!e) throw new Error('no ' + q); e.focus(); e.click(); }, q);
  const fill = (page, v) => page.evaluate(v => { const i = document.querySelector('[data-picker] input'); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); }, v);
  await side(
    async () => {
      const { ctx, page, errs } = await open({ width: 1280, height: 800 }, { seed: 1 });
      try {
        await ready(page);
        let s = await state(page);
        ok('picker: From and To show the journey loaded, as the title does', s.from === 'Stockport' && s.to === 'Manchester Piccadilly' && matches(s), JSON.stringify(s));
        ok('picker: the journey in a few words, from the planner', /^About \d+ min · direct$/.test(s.line ?? ''), s.line);
        await click(page, '.start [data-pick="from"]'); await page.waitForTimeout(250);
        s = await state(page);
        ok('picker: From opens on All stations, with the search focused', s.open && s.sheet === 'From' && s.focus === 'search' && s.tab === 'stations' && s.tabs.join() === 'Saved,Iconic,All stations', JSON.stringify({ open: s.open, sheet: s.sheet, focus: s.focus, tab: s.tab, tabs: s.tabs }));
        // (thousands of stations with the skeleton: the journey's own region first, the rest after "Show more")
        ok('picker: every start, grouped by country and region, a chip for each country', ['Stockport', 'Hazel Grove'].every(n => s.opts.some(o => o.name === n))
          && s.heads[0]?.includes('United Kingdom · Greater Manchester') && (s.heads.length > 3 || s.more) && s.opts.find(o => o.name === 'Stockport')?.line.startsWith('To ')
          && s.chips[0] === '*All countries' && ['France', 'Germany', 'Switzerland', 'United Kingdom'].every(c => s.chips.some(x => x.endsWith(c))), JSON.stringify({ heads: s.heads, chips: s.chips }));
        await page.keyboard.type('BEZIE'); s = await state(page);
        ok('picker: the search ignores accents and case', s.opts[0]?.name === 'Béziers', JSON.stringify(s.opts.slice(0, 3)));
        await page.keyboard.press('ArrowDown'); s = await state(page);
        ok('picker: the arrows move through the list', !!s.active && await page.evaluate(id => document.getElementById(id)?.dataset.id, s.active) === 'beziers');
        // by its names in other languages and its town's English name (the skeleton's, tools/build-network.mjs)
        const found = {};
        for (const [q, id] of [['cologne', 'koln-hauptbahnhof'], ['munich', 'munchen-hauptbahnhof'], ['brussels central', 'bruxelles-central-brussel-centraal'], ['brussel centraal', 'bruxelles-central-brussel-centraal']]) { await fill(page, q); s = await state(page); found[q] = s.opts.slice(0, 8).some(o => o.id === id && !o.off); }
        ok('picker: a station found by its English name and its names in other languages', Object.values(found).every(Boolean), JSON.stringify(found));
        // a country chip: the list narrows, the choice is kept, and a station it hides says so
        await fill(page, ''); await click(page, '[data-picker] .pk-chip[data-country="FR"]'); s = await state(page);
        ok('picker: a country chip shows only its stations, and is remembered', s.opts.length > 10 && s.heads.length > 1 && s.heads.every(x => x.includes('France')) && !s.opts.some(o => ['stockport', 'piccadilly'].includes(o.id)) && s.chips.includes('*🇫🇷 France') && JSON.stringify(s.prefs.pickCountries) === '["FR"]', JSON.stringify({ heads: s.heads.slice(0, 4), opts: s.opts.slice(0, 5).map(o => o.id), chips: s.chips, kept: s.prefs.pickCountries }));
        await fill(page, ''); await click(page, '[data-picker] [data-tab="saved"]'); s = await state(page);
        ok('picker: a filter shows as a chip on every tab, so it can be cleared', s.chips.includes('*🇫🇷 France'), JSON.stringify(s.chips));
        await click(page, '[data-picker] [data-tab="stations"]'); await fill(page, 'stockp'); s = await state(page);
        ok('picker: search and filter combine, a hidden station saying why', s.opts.length === 1 && s.opts[0].id === 'stockport' && s.opts[0].off && /filter/.test(s.opts[0].line), JSON.stringify(s.opts));
        await fill(page, ''); await click(page, '[data-picker] .pk-chip[data-country=""]'); s = await state(page);
        ok('picker: All countries clears it', s.chips[0] === '*All countries' && s.opts.length > 10 && JSON.stringify(s.prefs.pickCountries) === '[]');
        // Iconic: the curated journeys the network can plan, as cards
        await click(page, '[data-picker] [data-tab="saved"]'); await page.keyboard.press('ArrowRight'); s = await state(page);
        ok('picker: the arrows move through the tabs', s.tab === 'iconic' && s.focus === 'iconic', JSON.stringify({ tab: s.tab, focus: s.focus }));
        // the curated journeys that plan here and have passed their rating (src/data/iconic.json), and none that failed
        ok('picker: Iconic shows the journeys that plan and passed their rating, as cards, and no failed one', RATED.pass.filter(j => PLANS.includes(j)).every(j => s.iconic.includes(j)) && !RATED.fail.some(j => s.iconic.includes(j)), JSON.stringify(s.iconic));
        await fill(page, 'viaduct'); s = await state(page);
        ok('picker: Iconic searches its names and tags', s.iconic.length >= Math.min(1, RATED.viaduct.filter(j => PLANS.includes(j)).length) && s.iconic.every(j => RATED.viaduct.includes(j)) && RATED.viaduct.filter(j => PLANS.includes(j)).every(j => s.iconic.includes(j)), JSON.stringify(s.iconic));
        await fill(page, ''); await click(page, '[data-picker] [data-tab="stations"]');
        await page.keyboard.press('Escape'); await page.waitForTimeout(250); s = await state(page);
        ok('picker: Escape closes it, nothing changed, focus back on From', !s.open && s.focus === 'from' && s.from === 'Stockport' && matches(s), JSON.stringify(s));
        // a From that can't reach To (the Isle of Wight's line, no train off the island): on to choosing To from it;
        // closing that changes nothing
        const ISLAND = ['ryde-pier-head', 'ryde-esplanade', 'ryde-st-johns-road', 'smallbrook-junction', 'brading', 'sandown', 'lake', 'shanklin'];
        await click(page, '.start [data-pick="from"]'); await fill(page, 'shanklin'); await click(page, '[data-picker] [role="option"][data-id="shanklin"]'); await page.waitForTimeout(150);
        s = await state(page);
        ok('picker: a From that can\'t reach To opens To from it, only what\'s reachable', s.open && s.sheet === 'To' && s.sub === 'From Shanklin' && s.opts.length > 0 && s.opts.some(o => o.id === 'ryde-pier-head') && s.opts.every(o => ISLAND.includes(o.id)), JSON.stringify({ sheet: s.sheet, sub: s.sub, opts: s.opts.map(o => o.id) }));
        await click(page, '[data-picker] [aria-label="Close"]'); await page.waitForTimeout(250); s = await state(page);
        ok('picker: closing it changes nothing', !s.open && s.from === 'Stockport' && s.to === 'Manchester Piccadilly' && matches(s), JSON.stringify(s));
        // To: only the places reachable, the others explained when searched for
        await click(page, '.start [data-pick="to"]'); s = await state(page);
        ok('picker: To offers only what\'s reachable from From', s.sheet === 'To' && s.opts.some(o => o.id === 'oxford-road') && !s.opts.some(o => o.id === 'shanklin' || o.id === 'stockport'), JSON.stringify(s.opts.map(o => o.id)));
        await fill(page, 'shanklin'); s = await state(page);
        ok('picker: a place out of reach says so', s.opts.length === 1 && s.opts[0].off && /No train from Stockport/.test(s.opts[0].line) && s.heads.some(x => /Not reachable from Stockport/.test(x)), JSON.stringify(s));
        await fill(page, 'manchester airport');
        await Promise.all([page.waitForNavigation({ timeout: 60000 }), page.keyboard.press('Enter')]);
        await ready(page); s = await state(page);
        ok('picker: choosing To loads that journey, its change in its words', s.from === 'Stockport' && s.to === 'Manchester Airport' && matches(s) && /1 change at Manchester Piccadilly/.test(s.line ?? ''), JSON.stringify(s));
        ok('picker: the swap where there\'s a train back', s.swap);
        // the journey left is a recent one, to save; saved ones are kept, renamed, removed and put back
        await click(page, '.start [data-pick="from"]'); await click(page, '[data-picker] [data-tab="saved"]'); s = await state(page);
        ok('picker: the journey left is a recent one on Saved', s.heads.includes('Recent journeys') && s.rows.some(r => r.startsWith('stockport>piccadilly')), JSON.stringify({ heads: s.heads, rows: s.rows }));
        await click(page, '[data-picker] .pk-row[data-journey="stockport>piccadilly"] [data-act="save"]'); s = await state(page);
        ok('picker: a recent journey saved, on the device', s.rows[0] === 'stockport>piccadilly:Stockport to Manchester Piccadilly' && s.prefs.saved?.length === 1, JSON.stringify({ rows: s.rows, saved: s.prefs.saved }));
        await click(page, '[data-picker] .pk-row[data-journey="stockport>piccadilly"] [data-act="rename"]');
        await page.evaluate(() => { const i = document.querySelector('[data-picker] .pk-rename'); i.value = 'Into town'; });
        await page.keyboard.press('Enter'); s = await state(page);
        ok('picker: a saved journey renamed', s.rows[0] === 'stockport>piccadilly:Into town' && s.prefs.saved?.[0]?.name === 'Into town' && s.open, JSON.stringify({ rows: s.rows, saved: s.prefs.saved }));
        await click(page, '[data-picker] [aria-label="Close"]'); await click(page, '.start .trip .save'); s = await state(page);
        ok('picker: the trip panel saves the journey loaded', s.save === 'true' && s.prefs.saved?.length === 2 && s.prefs.saved[0].to === 'manchester-airport', JSON.stringify({ save: s.save, saved: s.prefs.saved }));
        await click(page, '.start [data-pick="from"]'); s = await state(page);
        ok('picker: with journeys saved, From opens on them', s.tab === 'saved' && s.focus === 'saved' && s.rows.length === 2, JSON.stringify({ tab: s.tab, focus: s.focus, rows: s.rows }));
        // Undo stays for 8 s of the clock: removed, read and put back in one step, so a slow machine's long reads can't outlast it
        const removed = await page.evaluate(() => {
          document.querySelector('[data-picker] .pk-row[data-journey="stockport>manchester-airport"] [data-act="remove"]')?.click();
          const prefs = JSON.parse(localStorage.getItem('twin-towns-prefs-v1') || '{}'), undo = document.querySelector('[data-picker] .pk-undo');
          const ok = document.querySelectorAll('[data-picker] .pk-row').length === 1 && prefs.saved?.length === 1 && document.querySelector('.start .trip .save')?.getAttribute('aria-pressed') === 'false' && !!undo;
          undo?.click(); return ok;
        });
        s = await state(page);
        ok('picker: a saved journey removed, and put back', removed && s.rows.length === 2 && s.prefs.saved?.length === 2 && s.save === 'true', JSON.stringify({ removed, rows: s.rows }));
        await Promise.all([page.waitForNavigation({ timeout: 60000 }), click(page, '[data-picker] .pk-row[data-journey="stockport>piccadilly"] [data-act="go"]')]);
        await ready(page); s = await state(page);
        ok('picker: a saved journey loads when chosen, still saved', s.from === 'Stockport' && s.to === 'Manchester Piccadilly' && matches(s) && s.save === 'true', JSON.stringify(s));
        ok('picker: no errors', !errs.length, errs.slice(0, 2).join(' | '));
      } finally { await ctx.close(); }
    },
    async () => {
      // abroad: the title and the fields agree, and the swap goes back the other way
      const { ctx, page, errs } = await open({ width: 1280, height: 800 }, { seed: 1 });
      try {
        await page.goto(page.url().replace(/\?.*$/, '') + '?from=beziers&to=agde'); await ready(page);
        let s = await state(page);
        ok('picker: abroad, From and To match the title', s.from === 'Béziers' && s.to === 'Agde' && matches(s) && s.swap, JSON.stringify(s));
        await Promise.all([page.waitForNavigation({ timeout: 60000 }), click(page, '.start .trip .swap')]);
        await ready(page); s = await state(page);
        ok('picker: the swap loads the journey back', s.from === 'Agde' && s.to === 'Béziers' && matches(s), JSON.stringify(s));
        await page.goto(page.url().replace(/\?.*$/, '') + '?from=neckarsulm&to=heilbronn-hbf'); await ready(page); s = await state(page);
        ok('picker: no swap where there\'s no train back', s.to === 'Heilbronn Hauptbahnhof' && !s.swap, JSON.stringify(s));
        ok('picker: abroad, no errors', !errs.length, errs.slice(0, 2).join(' | '));
      } finally { await ctx.close(); }
    },
    async () => {
      // the Daily journey, on a fixed day: its card, loading it, and riding it far enough for the streak
      const { ctx, page, errs } = await open({ width: 1280, height: 800 }, { seed: 1 });
      try {
        await ctx.addInitScript(() => { window.__today = '2026-12-01'; });
        await page.goto(page.url().replace(/\?.*$/, '')); await ready(page);
        // (the card comes with the start screen, from the built network: docs/DESIGN.md, The Daily journey)
        await page.waitForSelector('.start [data-daily]', { timeout: 60000 }).catch(() => {});
        const card = () => page.evaluate(() => { const c = document.querySelector('.start [data-daily]'); return c && { tag: c.tagName, here: c.classList.contains('here'), label: c.querySelector('.label')?.textContent, name: c.querySelector('b')?.textContent, streak: c.querySelector('[data-streak]')?.textContent ?? '', today: /Ridden today/.test(c.textContent), count: !c.querySelector('.daily-count')?.hidden }; });
        let c = await card(); const name = c?.name;
        // (the Daily journey picks from the iconic ones that passed: with none, there's no card)
        if (!SHOWN.length) { ok('picker: no Daily journey card while no iconic journey has passed its rating', !c, JSON.stringify(c)); return; }
        // (the day's pick moves as lines are built: a day whose pick is the default journey would already be on it)
        ok('picker: the Daily journey has a card on the start screen, with no count in Solo', c && (c.tag === 'BUTTON' || c.here) && (c.here ? /^Today's journey · you're on it$/.test(c.label) : c.label === 'Today\'s journey') && !!name && !c.count, JSON.stringify(c));
        await click(page, '.start [data-pick="from"]');
        ok('picker: and at the top of From', await page.evaluate(n => document.querySelector('[data-picker] [data-daily] b')?.textContent === n, name));
        await click(page, '[data-picker] [aria-label="Close"]');
        if (c.tag === 'BUTTON') await Promise.all([page.waitForNavigation({ timeout: 60000 }), click(page, '.start [data-daily]')]);
        await ready(page); c = await card(); let s = await state(page);
        ok('picker: tapping it loads today\'s journey, which the card then says', c?.here && /you're on it/.test(c.label ?? '') && c.name === name && matches(s), JSON.stringify({ c, from: s.from, to: s.to }));
        // two days ridden already, then today's, three quarters of the way and more
        const days = await page.evaluate(() => {
          const day = n => { const d = new Date(Date.now() - n * 86400000); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
          const k = 'twin-towns-prefs-v1', p = JSON.parse(localStorage.getItem(k) || '{}'); p.dailyDays = [day(2), day(1)]; localStorage.setItem(k, JSON.stringify(p)); return [day(2), day(1), day(0)];
        });
        await page.reload(); await ready(page);
        c = await card();
        ok('picker: the card shows the streak so far', c?.streak === '2-day streak' && !c.today, JSON.stringify(c));
        await page.evaluate(() => { const j = window.__journey; j.begin(false); j.pause(true); j.jumpToStep(j.steps().length - 1, -5); });
        await page.waitForTimeout(1500);
        const kept = await page.evaluate(() => ({ days: JSON.parse(localStorage.getItem('twin-towns-prefs-v1') || '{}').dailyDays, pages: (JSON.parse(localStorage.getItem('twin-towns-journal-v1') || '{}').pages ?? []).map(p => p.daily ?? 0) }));
        ok('picker: riding it far enough keeps the streak by local date, and stamps the journal with the day', JSON.stringify(kept.days) === JSON.stringify(days) && kept.pages.includes(3), JSON.stringify({ kept, days }));
        await page.reload(); await ready(page); c = await card();
        ok('picker: the card then says it was ridden today, the streak one more', c?.streak === '3-day streak' && c.today, JSON.stringify(c));
        ok('picker: Daily, no errors', !errs.length, errs.slice(0, 2).join(' | '));
      } finally { await ctx.close(); }
    },
    ...[['portrait', 390, 844], ['landscape', 844, 390], ['320', 320, 640]].map(([name, w, hgt]) => async () => {
      const { ctx, page, errs } = await open({ width: w, height: hgt }, { seed: 1, touch: true });
      try {
        await ready(page);
        const field = await page.evaluate(() => [...document.querySelectorAll('.start [data-pick], .start .trip .swap')].map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }));
        await click(page, '.start [data-pick="from"]'); await page.waitForTimeout(300);
        const m = await page.evaluate(() => {
          const panel = document.querySelector('[data-picker] > .panel').getBoundingClientRect(), scroll = document.querySelector('[data-picker] .pk-scroll');
          const small = [...document.querySelectorAll('[data-picker] [role="option"], [data-picker] button:not([hidden])')].filter(e => e.offsetParent).map(e => e.getBoundingClientRect()).filter(r => r.height < 44 || r.width < 44).length;
          return { rect: [panel.top, panel.bottom, panel.width, innerHeight], fills: panel.top <= 0.5 && panel.bottom >= innerHeight - 0.5 && panel.width >= Math.min(innerWidth, 520) - 1, small, wide: scroll.scrollWidth > scroll.clientWidth + 1, input: getComputedStyle(document.querySelector('[data-picker] input')).fontSize };
        });
        ok(`picker: ${name}: the fields are big enough targets`, field.length === 3 && field.every(([fw, fh]) => fw >= 44 && fh >= 44), JSON.stringify(field));
        ok(`picker: ${name}: the sheet is full height (and full width up to a column), big targets, nothing off its side, no zoom on typing`, m.fills && !m.small && !m.wide && parseFloat(m.input) >= 16, JSON.stringify(m));
        await click(page, '[data-picker] [data-tab="iconic"]'); await page.waitForTimeout(200);
        const ic = await page.evaluate(() => {
          const scroll = document.querySelector('[data-picker] .pk-scroll'), cards = [...document.querySelectorAll('[data-picker] .pk-card')].map(e => e.getBoundingClientRect());
          const small = [...document.querySelectorAll('[data-picker] button')].filter(e => e.offsetParent).map(e => e.getBoundingClientRect()).filter(r => r.height < 44 || r.width < 44).length;
          return { cards: cards.length, small, wide: scroll.scrollWidth > scroll.clientWidth + 1, inside: cards.every(r => r.left >= 0 && r.right <= innerWidth + 0.5) };
        });
        ok(`picker: ${name}: Iconic's cards fit, big enough`, ic.cards >= Math.min(5, SHOWN.length) && !ic.small && !ic.wide && ic.inside, JSON.stringify(ic));
        ok(`picker: ${name}: no errors`, !errs.length, errs.slice(0, 2).join(' | '));
      } finally { await ctx.close(); }
    }),
  );
}
