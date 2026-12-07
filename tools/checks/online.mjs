// Riding with others, which is switched off for players for now (src/app/online.ts, othersOffered). Always: as
// players get it, nothing of it is on the page (no switch on the start screen or in the settings, no account, no pill),
// a device that had With others chosen rides Solo without an error, and the page makes no request to the backend and
// doesn't load its client; switched on for a look (?others=1, or window.__others as here) the start screen offers
// Solo / With others with Solo chosen and still nothing is asked of the backend; the Daily journey's card shows no
// count of others. With ONLINE_CHECK=1 (it makes real accounts on the
// live backend, so not in every run): two pages make accounts through the sheet, A rides with others, B joins A by
// name and lands on A's departure and train in another seat as near as the car allows, each sees the other, A sees B
// travelling with them, a wave and a set phrase cross, the lead takes the party onto its own clock and back, and moving
// the shared clock on carries both to arrival together; then a solo switch leaves
// the channel. The test accounts and their rows are deleted at the end (and any left from an earlier run at the start).
// Covers: src/sim/daily.ts src/together.ts src/app/online.ts src/render/others.ts src/ui/account.ts src/sim/shared.ts supabase/**
import { query } from '../supabase.mjs';

const MODE = 'twin-towns-mode-v1';
const cleanup = () => query(`delete from auth.users where email like 'tt\\_check\\_%@players.twin-towns.invalid' and raw_app_meta_data->>'app' = 'twin-towns'`);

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
      await page.waitForFunction(() => document.querySelector('.start .together .seg button[aria-pressed]'), null, { timeout: 30000, polling: 200 }).catch(() => {});
      const pressed = await page.locator('.start .together .seg button[aria-pressed="true"]').textContent();
      const loaded = await page.evaluate(() => performance.getEntriesByType('resource').some(e => /module-.*\.js/.test(e.name)));
      ok('online: solo is the default, and the start screen offers Solo / With others', pressed === 'Solo');
      ok('online: solo makes no request to the backend beyond public tiles, and loads no client', hits.length === 0 && !loaded, hits.join(' '));
      const daily = await page.evaluate(() => { const c = document.querySelector('.start [data-daily]'); return c ? { name: c.querySelector('b')?.textContent, count: !c.querySelector('.daily-count')?.hidden } : null; });
      ok('online: solo shows the Daily journey\'s card, with no count of others (and no request for one)', !!daily?.name && !daily.count && hits.length === 0, JSON.stringify(daily));
      ok('online: no errors on the solo page', errs.length === 0, errs.join(' | '));
    } finally { await ctx.close(); }
  }
  if (process.env.ONLINE_CHECK !== '1') { console.log('online: the two-player part runs with ONLINE_CHECK=1'); return; }

  cleanup();
  const pw = 'check-' + Math.random().toString(36).slice(2, 12);   // cosmetic
  const pages = [];
  try {
    // the pages are slow to draw on a busy machine, so the panels are worked through the DOM rather than by pointer
    const tap = (p, sel) => p.page.evaluate(q => { const el = document.querySelector(q); if (!el) throw new Error('no ' + q); el.click(); }, sel);
    const type = (p, sel, v) => p.page.evaluate(([q, x]) => { const el = document.querySelector(q); el.value = x; el.dispatchEvent(new Event('input', { bubbles: true })); }, [sel, v]);
    const submit = (p, sel) => p.page.evaluate(q => document.querySelector(q).requestSubmit(), sel);
    const ready = p => p.page.waitForSelector('html[data-sim="ready"]', { timeout: 180000 });
    const join = async (name, signUp) => {
      const p = await open({ width: 640, height: 480 }, { seed: 1 });
      pages.push(p);
      await p.ctx.addInitScript(() => { window.__others = true; });
      await p.page.evaluate(k => localStorage.setItem(k, '"shared"'), MODE);
      await p.page.reload(); await ready(p);
      await tap(p, '.start .together .btn');
      if (signUp) await tap(p, '.acct-form .btn.link');
      await type(p, '.acct-form input[name=username]', name);
      await type(p, '.acct-form input[name=password]', pw);
      await submit(p, '.acct-form');
      await p.page.waitForFunction(() => window.__together?.status === 'live', null, { timeout: 60000 });
      return p;
    };
    const a = await join('tt_check_a', true);
    const b = await join('tt_check_b', true);
    ok('online: two players make accounts and go live', true);
    // A starts riding; its whereabouts reach the server; B joins A by name (the page reloads onto A's departure)
    await tap(a, '.start .go .primary');
    await a.page.waitForFunction(() => window.__together?.status === 'live' && window.__journey.phase, null, { timeout: 60000, polling: 250 }).catch(() => {});
    await type(b, '.acct-join input', 'TT_CHECK_A');
    const loaded = b.page.waitForEvent('load', { timeout: 60000 });
    await submit(b, '.acct-join');
    await loaded.catch(async e => { throw new Error(`B didn't join A: ${await b.page.locator('.acct-join .acct-err').textContent().catch(() => '?')} (A: ${JSON.stringify(await a.page.evaluate(() => ({ s: window.__together.status, ch: window.__together.channels, run: window.__together.run })))})`); });
    await ready(b);
    await b.page.waitForFunction(() => window.__together?.status === 'live' && window.__together.lead, null, { timeout: 60000 });
    await tap(b, '.start .go .primary');
    // each sees the other, on the same departure and train, in different seats
    const seen = async (p, who) => p.page.waitForFunction(n => (window.__together?.others() ?? []).some(o => o.name === n), who, { timeout: 60000 }).then(() => true, () => false);
    const aSeesB = await seen(a, 'tt_check_b'), bSeesA = await seen(b, 'tt_check_a');
    ok('online: each player sees the other', aSeesB && bSeesA);
    const ta = await a.page.evaluate(() => ({ slot: window.__together.slot, run: window.__journey.run, seat: window.__together.seat }));
    const tb = await b.page.evaluate(() => ({ slot: window.__together.slot, run: window.__journey.run, seat: window.__together.seat, lead: window.__together.lead }));
    ok('online: B joined A\'s departure and train, in another seat', ta.slot === tb.slot && ta.run === tb.run && ta.seat !== tb.seat && tb.lead === 'TT_CHECK_A', JSON.stringify({ ta, tb }));
    // B's seat is the nearest free one to A's, and A sees B travelling with them
    await a.page.waitForFunction(() => window.__together.party().includes('tt_check_b'), null, { timeout: 30000 }).catch(() => {});
    const partyA = await a.page.evaluate(() => window.__together.party());
    ok('online: A sees B travelling with them', partyA.includes('tt_check_b'), JSON.stringify(partyA));
    await a.page.waitForFunction(() => /travelling with you/.test(document.querySelector('.others-pill')?.textContent ?? ''), null, { timeout: 10000 }).catch(() => {});
    const label = await a.page.locator('.others-pill').textContent();
    ok('online: the pill says who is travelling with A', /travelling with you/.test(label ?? ''), label);
    // a wave shows on the other side
    await tap(b, '.others-pill .btn:not(.pill-toggle)');
    const waved = await a.page.waitForFunction(() => window.__together.others().some(o => o.name === 'tt_check_b' && o.saying === 'waves'), null, { timeout: 20000 }).then(() => true, () => false);
    ok('online: a wave reaches the other player', waved);
    await tap(b, '.phrases .btn');
    const said = await a.page.waitForFunction(() => window.__together.others().some(o => o.name === 'tt_check_b' && o.saying === 'Morning'), null, { timeout: 20000 }).then(() => true, () => false);
    ok('online: a set phrase reaches the other player', said);
    // A takes the party onto its own clock: B follows onto the party's channel, and both come back to one departure
    await tap(a, '.acct-in .seg[aria-label="Party clock"] button:last-child');
    const own = await b.page.waitForFunction(() => window.__together.private && window.__together.channels.some(c => c.startsWith('tt:party:')), null, { timeout: 30000 }).then(() => true, () => false);
    ok('online: the lead takes the party onto its own clock, and B follows', own, JSON.stringify(await b.page.evaluate(() => window.__together.channels)));
    await tap(a, '.acct-in .seg[aria-label="Party clock"] button:first-child');
    const back = await b.page.waitForFunction(() => !window.__together.private, null, { timeout: 60000 }).then(() => true, () => false);
    const sa = await a.page.evaluate(() => window.__together.slot), sb = await b.page.evaluate(() => window.__together.slot);
    const st = p => p.page.evaluate(() => ({ e: window.__together.error, s: window.__together.status, ch: window.__together.channels, own: window.__together.private, t: window.__journey.t }));
    ok('online: back on the public clock, the party shares one departure', back && sa === sb, `${sa} ${sb} ${JSON.stringify([await st(a), await st(b)])}`);
    // A's journey carries B: move the shared clock on for both, and both arrive together
    for (const p of [a, b]) await p.page.evaluate(() => window.__together.skew(25 * 60000));
    const arrived = async p => p.page.waitForFunction(() => window.__journey.phase === 'arrived', null, { timeout: 60000 }).then(() => true, () => false);
    const both = (await arrived(a)) && (await arrived(b));
    const tA = await a.page.evaluate(() => window.__journey.t), tB = await b.page.evaluate(() => window.__journey.t);
    ok('online: the shared clock carries both to arrival together', both && Math.abs(tA - tB) < 2, `${tA.toFixed(1)} ${tB.toFixed(1)}`);
    // back to solo: the channel is left
    await Promise.all([b.page.waitForEvent('load', { timeout: 60000 }), tap(b, '.start .together .seg button')]);
    await ready(b);
    const gone = await a.page.waitForFunction(() => !(window.__together?.others() ?? []).some(o => o.name === 'tt_check_b'), null, { timeout: 15000 }).then(() => true, () => false);
    const solo = await b.page.evaluate(k => localStorage.getItem(k) === '"solo"' && !document.body.classList.contains('shared'), MODE);
    ok('online: switching to solo leaves the departure and is remembered', gone && solo);
    for (const p of pages) ok(`online: no errors on a shared page`, p.errs.length === 0, p.errs.join(' | '));
  } finally {
    for (const p of pages) await p.ctx.close().catch(() => {});
    cleanup();
    const left = query(`select count(*)::int as n from auth.users where email like 'tt\\_check\\_%@players.twin-towns.invalid'`)[0]?.n;
    ok('online: the test accounts and their rows are deleted', left === 0, `left ${left}`);
  }
}
