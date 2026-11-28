// Riding with others. Always: a solo page (the default) makes no request to the backend and doesn't load its client,
// and the start screen offers Solo / With others with Solo chosen. With ONLINE_CHECK=1 (it makes real accounts on the
// live backend, so not in every run): two pages make accounts through the sheet, A rides with others, B joins A by
// name and lands on A's departure and train in another seat as near as the car allows, each sees the other, A sees B
// travelling with them, and moving the shared clock on carries both to arrival together; then a solo switch leaves
// the channel. The test accounts and their rows are deleted at the end (and any left from an earlier run at the start).
// Covers: src/together.ts src/app/online.ts src/render/others.ts src/ui/account.ts src/sim/shared.ts supabase/**
import { query } from '../supabase.mjs';

const MODE = 'twin-towns-mode-v1';
const cleanup = () => query(`delete from auth.users where email like 'tt\\_check\\_%@players.twin-towns.invalid' and raw_app_meta_data->>'app' = 'twin-towns'`);

export default async function ({ open, ok }) {
  // solo: nothing leaves the device
  {
    const { ctx, page, errs } = await open({ width: 1280, height: 800 }, { seed: 1 });
    try {
      const hits = [];
      page.on('request', r => { if (/supabase\.co/.test(r.url())) hits.push(r.url()); });
      await page.reload(); await page.waitForSelector('html[data-sim="ready"]', { timeout: 180000 });
      await page.waitForTimeout(1500);
      const pressed = await page.locator('.start .together .seg button[aria-pressed="true"]').textContent();
      const loaded = await page.evaluate(() => performance.getEntriesByType('resource').some(e => /module-.*\.js/.test(e.name)));
      ok('online: solo is the default, and the start screen offers Solo / With others', pressed === 'Solo');
      ok('online: solo makes no request to the backend and loads no client', hits.length === 0 && !loaded, hits.join(' '));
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
    await a.page.waitForTimeout(4000);
    await type(b, '.acct-join input', 'TT_CHECK_A');
    await Promise.all([b.page.waitForEvent('load', { timeout: 60000 }), submit(b, '.acct-join')]);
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
    await a.page.waitForTimeout(2500);
    const partyA = await a.page.evaluate(() => window.__together.party());
    ok('online: A sees B travelling with them', partyA.includes('tt_check_b'), JSON.stringify(partyA));
    const label = await a.page.locator('.others-pill').textContent();
    ok('online: the pill says who is travelling with A', /travelling with you/.test(label ?? ''), label);
    // a wave shows on the other side
    await tap(b, '.others-pill .btn');
    const waved = await a.page.waitForFunction(() => window.__together.others().some(o => o.name === 'tt_check_b' && o.waving), null, { timeout: 20000 }).then(() => true, () => false);
    ok('online: a wave reaches the other player', waved);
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
    const solo = await b.page.evaluate(k => localStorage.getItem(k) === '"solo"' && !window.__together, MODE);
    ok('online: switching to solo leaves the departure and is remembered', gone && solo);
    for (const p of pages) ok(`online: no errors on a shared page`, p.errs.length === 0, p.errs.join(' | '));
  } finally {
    for (const p of pages) await p.ctx.close().catch(() => {});
    cleanup();
    const left = query(`select count(*)::int as n from auth.users where email like 'tt\\_check\\_%@players.twin-towns.invalid'`)[0]?.n;
    ok('online: the test accounts and their rows are deleted', left === 0, `left ${left}`);
  }
}
