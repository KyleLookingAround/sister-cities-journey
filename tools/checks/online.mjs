// Riding with friends, which is switched off for players for now (src/app/online.ts, othersOffered). As players get
// it: nothing of it is on the page (no button on the start screen or in the settings, no pill), a device that had it
// chosen rides Solo without an error, and the page makes no request to the backend and doesn't load its client; the
// Daily journey's card shows no count of others. Switched on for a look (?others=1, or window.__others as here): the
// start screen offers "Ride with a friend" and still nothing is asked of the backend. Then two pages ride together
// over a stand-in for the live channels (the pages' messages relayed here; no backend, no account): A makes a party
// and gets a link, B opens the link, types a name and is in A's party on A's train in another seat; the train waits on
// the platform until A starts; then B's journey follows A's clock, faster when A hurries; a wave crosses; B leaves and
// rides Solo. No request reaches the backend in any of it.
// Covers: src/sim/daily.ts src/data/ratings.json src/together.ts src/app/online.ts src/render/people/others.ts src/render/people/** src/render/traffic/** src/sim/journey.ts src/sim/crowd.ts src/sim/day.ts src/sim/units.ts src/data/network/network.json src/ui/account.ts src/ui/friends.ts src/sim/shared.ts supabase/**

import { readFileSync } from 'node:fs';
const MODE = 'twin-towns-mode-v1';
// whether any iconic journey has passed its rating (src/data/ratings.json): the Daily card waits for one
const ANY_ICONIC = Object.values(JSON.parse(readFileSync(new URL('../../src/data/ratings.json', import.meta.url), 'utf8')).journeys ?? {}).some(j => j?.iconic);

export default async function ({ open, ok }) {
  // solo: nothing leaves the device
  {
    const { ctx, page, errs } = await open({ width: 1280, height: 800 }, { seed: 1 });
    try {
      const hits = [];
      // public tile files come from the storage bucket (docs/DATA.md); anything else on the backend (auth, presence, functions) must wait for With others
      page.on('request', r => { const u = r.url(); if (/supabase\.co/.test(u) && !/\/storage\/v1\/object\/public\//.test(u)) hits.push(u); });
      // as players get it: a device that chose With others before rides Solo, and none of it is on the page
      await page.evaluate(k => localStorage.setItem(k, '"shared"'), MODE);
      await page.reload(); await page.waitForSelector('html[data-sim="ready"]', { timeout: 180000 });
      const off = await page.evaluate(() => { window.__journey.begin(); document.querySelector('.hud .tools [aria-label="Settings"]').click();
        return { sw: !!document.querySelector('.together, .seg[aria-label="Solo or with others"]'), row: !!document.querySelector('[data-row="riding"], [data-row="account"]'), pill: !!document.querySelector('.others-pill'), sheet: !!document.querySelector('.for-account'), together: !!window.__together, shared: document.body.classList.contains('shared'), count: [...document.querySelectorAll('.daily-count')].some(c => !c.hidden) }; });
      const client = await page.evaluate(() => performance.getEntriesByType('resource').some(e => /module-.*\.js/.test(e.name)));
      ok('online: switched off, nothing of riding with others is on the page, and a device that chose it rides Solo', !off.sw && !off.row && !off.pill && !off.sheet && !off.together && !off.shared && !off.count, JSON.stringify(off));
      ok('online: switched off, the page asks nothing of the backend, loads no client, and has no errors', hits.length === 0 && !client && errs.length === 0, [...hits, ...errs].join(' '));
      // switched on for a look
      await page.evaluate(k => localStorage.removeItem(k), MODE);
      await ctx.addInitScript(() => { window.__others = true; });
      await page.reload(); await page.waitForSelector('html[data-sim="ready"]', { timeout: 180000 });
      await page.waitForFunction(() => document.querySelector('.start [data-friends]'), null, { timeout: 30000, polling: 200 }).catch(() => {});
      const pressed = await page.locator('.start [data-friends]').textContent().catch(() => null);
      const loaded = await page.evaluate(() => performance.getEntriesByType('resource').some(e => /module-.*\.js/.test(e.name)));
      ok('online: switched on, solo is still the default and the start screen offers Ride with a friend', pressed === 'Ride with a friend' && await page.evaluate(() => !window.__together));
      ok('online: solo makes no request to the backend beyond public tiles, and loads no client', hits.length === 0 && !loaded, hits.join(' '));
      const daily = await page.evaluate(() => { const c = document.querySelector('.start [data-daily]'); return c ? { name: c.querySelector('b')?.textContent, count: !c.querySelector('.daily-count')?.hidden } : null; });
      // (the Daily card shows only once an iconic journey has passed its rating: none yet, no card, and still no request)
      ok('online: solo shows the Daily journey\'s card (none while no iconic journey has passed), with no count of others (and no request for one)', (ANY_ICONIC ? !!daily?.name && !daily.count : daily === null) && hits.length === 0, JSON.stringify(daily));
      ok('online: no errors on the solo page', errs.length === 0, errs.join(' | '));
    } finally { await ctx.close(); }
  }

  // ---- two pages ride together over a stand-in (no backend, no account) ----
  const pages = [], hits = [];
  // the stand-in: each page hears the topics it joined; what one sends, this relays to the others
  const wire = async p => {
    p.page.on('request', r => { const u = r.url(); if (/supabase\.co/.test(u) && !/\/storage\/v1\/object\/public\//.test(u)) hits.push(u); });
    await p.ctx.exposeBinding('__relay', async ({ page }, topic, event, payload) => { for (const q of pages) if (q.page !== page) await q.page.evaluate(([t, e, x]) => window.__standInHear?.(t, e, x), [topic, event, payload]).catch(() => {}); });
    await p.ctx.addInitScript(() => {
      window.__others = true;
      const heard = new Map();
      window.__standInHear = (topic, event, payload) => heard.get(topic)?.(event, payload);
      window.__standIn = { join: (topic, hear) => heard.set(topic, hear), leave: topic => heard.delete(topic), send: (topic, event, payload) => { void window.__relay(topic, event, payload); } };
    });
  };
  const tap = (p, sel) => p.page.evaluate(q => { const el = document.querySelector(q); if (!el) throw new Error('no ' + q); el.click(); }, sel);
  const ready = p => p.page.waitForSelector('html[data-sim="ready"]', { timeout: 180000 });
  const name = async (p, n) => {
    await p.page.waitForFunction(() => document.querySelector('.sheet.for-account:not(.gone) input[name=guest]'), null, { timeout: 30000 });
    await p.page.evaluate(x => { const el = document.querySelector('.for-account input[name=guest]'); el.value = x; el.form.requestSubmit(); }, n);
    await p.page.waitForFunction(() => window.__together?.status === 'live', null, { timeout: 30000 });
  };
  const line = p => p.page.evaluate(() => document.querySelector('.start .together .muted')?.textContent ?? '');
  try {
    const a = await open({ width: 640, height: 480 }, { seed: 1 }); pages.push(a); await wire(a);
    await a.page.reload(); await ready(a);
    await Promise.all([a.page.waitForEvent('load', { timeout: 60000 }), tap(a, '.start [data-friends]')]); await ready(a);
    await name(a, 'tt_a');
    const link = await a.page.evaluate(() => document.querySelector('.for-account .ride-link')?.value ?? '');
    ok('online: Ride with a friend makes a party and a link that carries its 24-character token and the journey', /[?&]with=[a-z0-9]{24}(&|$)/.test(link) && /[?&]dep=\d+/.test(link) && /from=stockport/.test(link) && /to=piccadilly/.test(link), link);
    await a.page.evaluate(() => document.querySelector('.sheet:not(.gone) .close')?.click());
    const b = await open({ width: 640, height: 480 }, { seed: 2 }); pages.push(b); await wire(b);
    await b.page.goto(link); await ready(b);
    ok('online: the link opens the same journey, in the party, with the invite gone from the address', await b.page.evaluate(() => !!window.__together?.following && !/with=/.test(location.search)));
    await name(b, 'tt_b');
    // B hears A's clock (held at the platform) and takes A as the lead; A sees B is here
    await b.page.waitForFunction(() => window.__together.lead === 'tt_a', null, { timeout: 30000 }).catch(() => {});
    await a.page.waitForFunction(() => window.__together.party().includes('tt_b'), null, { timeout: 30000 }).catch(() => {});
    const la = await line(a), lb = await line(b);
    ok('online: A is told B is here, and B that they wait for A to start', /tt_b is here/.test(la) && /Waiting for tt_a to start/.test(lb), `${la} | ${lb}`);
    // B starts first: the train waits on the platform until A does
    await tap(b, '.start .go .primary');
    await b.page.waitForTimeout(1500);
    const held = await b.page.evaluate(() => ({ t: window.__journey.t, phase: window.__journey.phase, started: window.__journey.started }));
    ok('online: a friend who starts first waits on the platform for the lead', held.started && held.t === 0, JSON.stringify(held));
    await tap(a, '.start .go .primary');
    const moving = await b.page.waitForFunction(() => window.__journey.t > 2, null, { timeout: 30000 }).then(() => true, () => false);
    const ta = await a.page.evaluate(() => ({ t: window.__journey.t, run: window.__journey.run, seat: window.__together.seat, seed: window.__journey.seed }));
    const tb = await b.page.evaluate(() => ({ t: window.__journey.t, run: window.__journey.run, seat: window.__together.seat, seed: window.__journey.seed }));
    ok('online: when the lead starts, the friend\'s journey runs with theirs: the same morning and train, another seat', moving && ta.run === tb.run && ta.seed === tb.seed && ta.seat !== tb.seat && Math.abs(ta.t - tb.t) < 3, JSON.stringify({ ta, tb }));
    const sees = await a.page.waitForFunction(() => window.__together.others().some(o => o.name === 'tt_b' && o.kind !== 'away'), null, { timeout: 30000 }).then(() => true, () => false);
    ok('online: each sees the other', sees && await b.page.evaluate(() => window.__together.others().some(o => o.name === 'tt_a')));
    await tap(b, '.others-pill [data-wave]');
    ok('online: a wave reaches the other player', await a.page.waitForFunction(() => window.__together.others().some(o => o.name === 'tt_b' && o.saying === 'waves'), null, { timeout: 20000 }).then(() => true, () => false));
    // the lead hurries: the friend keeps up, and both arrive together
    await a.page.evaluate(() => window.__journey.setRate(16));
    const keeps = await b.page.waitForFunction(() => window.__journey.t > 60, null, { timeout: 60000 }).then(() => true, () => false);
    ok('online: when the lead hurries, the friend keeps up', keeps);
    await a.page.evaluate(() => { window.__journey.setRate(1); window.__journey.jumpTo(window.__journey.duration - 15); });
    const arrived = p => p.page.waitForFunction(() => window.__journey.phase === 'arrived', null, { timeout: 240000 }).then(() => true, () => false);
    const both = (await arrived(a)) && (await arrived(b));
    const tA = await a.page.evaluate(() => window.__journey.t), tB = await b.page.evaluate(() => window.__journey.t);
    ok('online: the lead\'s clock carries the party to arrival together, at the lead\'s pace', both && Math.abs(tA - tB) < 20, `${tA.toFixed(1)} ${tB.toFixed(1)}`);
    // B leaves: Solo again, and A no longer sees them
    await tap(b, '.hud .tools [aria-label="Settings"]'); await tap(b, '.sheet [data-row="riding"] .btn');
    await Promise.all([b.page.waitForEvent('load', { timeout: 60000 }), b.page.evaluate(() => [...document.querySelectorAll('.for-account .acct-in .btn')].find(x => /Leave/.test(x.textContent)).click())]);
    await ready(b);
    const gone = await a.page.waitForFunction(() => !(window.__together?.others() ?? []).some(o => o.name === 'tt_b'), null, { timeout: 30000 }).then(() => true, () => false);
    ok('online: leaving the party is Solo again, and the lead no longer sees them', gone && await b.page.evaluate(() => !window.__together && !document.body.classList.contains('shared')));
    ok('online: none of it asked anything of the backend', hits.length === 0, hits.join(' '));
    for (const p of pages) ok('online: no errors on a page riding with a friend', p.errs.length === 0, p.errs.join(' | '));
  } finally { for (const p of pages) await p.ctx.close().catch(() => {}); }
}
