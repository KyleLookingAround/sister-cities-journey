// Streaming (docs/DESIGN.md, Loading): the loading screen is short and the same for any journey, however long; the rest
// comes in during the ride, ahead of the train. On a throttled phone-like connection (Fast 3G) a long skeleton journey
// (Plymouth to Inverness, the length of Great Britain) reaches the start screen within a budget, having downloaded only so
// much; the default journey too, without the skeleton's index. Once the journey starts the loading screen never comes
// back: riding at 16x the world streams ahead (the base's chunks for a tiled line, the stretches of rule-made ground
// for a skeleton one). With every terrain chunk and elevation tile failing after the start, the ride carries on to
// the next call: no error, no loading screen, the ground flat by rule where its heights didn't come. A slow load (here
// one held past __slowLoad) or a failed one (the game's code failing to arrive) always offers a way back: Pick another
// journey, which loads the usual one. A returning player's start comes from the device's cache: the same journey again,
// and the one fetched ahead while the first visit sat on the start screen.
// Covers: src/boot.ts src/app/network.ts src/app/retry.ts src/render/world.ts src/render/ahead.ts src/render/terrain.ts src/render/tier0/** src/main.ts vite.config.ts public/sw.js tools/loadtime.mjs
import { FAST3G, again, measure, serve } from '../loadtime.mjs';

const BUDGET = Number(process.env.STREAM_BUDGET_S) || 72;     // s to the start screen on Fast 3G on the reference machine (software WebGL: most of it is the CPU), times the run's SLOW
// (about 1.5 times Plymouth to Inverness's 48 s, 13 December 2026, so a regression shows; it was 90 when that took 118)
const BUDGET_KB = 8000;                                       // kB on the wire before the start screen (all of the journey's lines still, for the sim; their geometry streamed next)

export default async function ({ open, ok, side, browser, url, slow, part = [1, 1] }) {
  // run in two parts (tools/check-plan.mjs PARTS): the times in the first, alone on their shard; the rides in the second
  const [k, n] = part, times = k === 1, rides = n === 1 || k === 2;
  const b = await browser, BUDGET_S = Math.round(BUDGET * slow);
  // the times first, one page at a time with nothing else running (most of a time here is the CPU's), from a server
  // that gzips as GitHub Pages does
  if (times) {
    const { server, url } = await serve();
    const r = await measure(b, url, ['plymouth', 'inverness'], { throttle: FAST3G });
    ok(`stream: Plymouth to Inverness on Fast 3G reaches the start screen within ${BUDGET_S} s`, r.up && r.ms < BUDGET_S * 1000, `${(r.ms / 1000).toFixed(1)} s`);
    ok(`stream: and downloads under ${BUDGET_KB} kB before it`, r.bytes < BUDGET_KB * 1024, `${Math.round(r.bytes / 1024)} kB in ${r.reqs} requests`);
    ok('stream: Plymouth to Inverness loads with no errors', !r.errs.length, r.errs.join(' | '));
    const d = await measure(b, url, ['stockport', 'piccadilly'], { throttle: FAST3G });
    ok(`stream: Stockport to Piccadilly on Fast 3G reaches the start screen within ${BUDGET_S} s`, d.up && d.ms < BUDGET_S * 1000, `${(d.ms / 1000).toFixed(1)} s, ${Math.round(d.bytes / 1024)} kB`);
    // a returning player (the device's cache on): the same journey again comes from the cache, and so does the one
    // fetched ahead while the first visit sat on the start screen (the Daily journey, or the one ridden before)
    const a = await again(b, url, ['stockport', 'piccadilly'], { slow, throttle: FAST3G });
    ok('stream: a second visit on Fast 3G takes its start from the device', a.up && a.bytes < 60 * 1024 && a.cached > 20, `${(a.ms / 1000).toFixed(1)} s, ${Math.round(a.bytes / 1024)} kB from the network, ${a.cached} files from the cache`);
    ok(`stream: and reaches the start screen within ${BUDGET_S} s`, a.up && a.ms < BUDGET_S * 1000, `${(a.ms / 1000).toFixed(1)} s`);
    const n = await again(b, url, ['stockport', 'piccadilly'], { slow, throttle: FAST3G, other: 'prefetched' });
    // (counted: the bytes from the network and the files from the cache, not seconds)
    ok('stream: the journey fetched ahead starts from the device too', n.prefetched && n.up && !(n.from === 'stockport' && n.to === 'piccadilly') && n.bytes < 60 * 1024 && n.cached > 20,
      n.prefetched ? `${n.from} → ${n.to}: ${Math.round(n.bytes / 1024)} kB from the network, ${n.cached} files from the cache` : 'nothing was fetched ahead');
    server.close();
  }
  if (rides) await side.all(
    // riding fast on a long line: never the loading screen after the start; the stretches made ahead
    ...[['a skeleton line', 'plymouth', 'inverness', 'stretches'], ['a tiled line', 'london-st-pancras-international', 'paris-gare-du-nord', 'chunks']].map(([what, from, to, kind]) => async () => {
      const { ctx, page, errs } = await open({ width: 844, height: 390 }, { seed: 1, touch: true });
      try {
        await ctx.addInitScript(([f, t]) => {
          window.__from = f; window.__to = t; window.__sw = 0;
          // the loading screen shown at any moment after the journey starts
          window.__afterStart = 0;
          addEventListener('DOMContentLoaded', () => new MutationObserver(() => { const l = document.getElementById('loading'); if (window.__journey?.started && l && !l.classList.contains('gone')) window.__afterStart++; })
            .observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['class'] }));
        }, [from, to]);
        await page.reload();
        await page.waitForSelector('html[data-sim="ready"]', { timeout: 120000 });
        // (started from the start screen, as a player would: after the loading screen has gone)
        await page.waitForFunction(() => document.getElementById('loading')?.classList.contains('gone'), null, { timeout: 120000 });
        await page.evaluate(() => { const j = window.__journey; j.begin(false); const c = j.events().find(e => e.kind === 'call'); if (c) j.jumpToEvent(c.id, 30); j.setRate(16); });
        const s0 = await page.evaluate(k => window.__view.stats().world?.[k] ?? null, kind);
        let t0 = await page.evaluate(() => window.__journey.t), moved = 0, held = 0;
        for (let k = 0; k < 20; k++) {
          await page.waitForTimeout(1500);
          const st = await page.evaluate(() => ({ t: window.__journey.t, s: window.__view.streaming() }));
          moved += Math.max(0, st.t - t0); t0 = st.t; if (st.s.held) held++;
        }
        const s1 = await page.evaluate(k => window.__view.stats().world?.[k] ?? null, kind);
        const shown = await page.evaluate(() => window.__afterStart);
        ok(`stream: ${what} at 16x: the journey moves on`, moved > 60, `${moved.toFixed(0)} s of the journey${held ? `, held ${held}` : ''}`);
        ok(`stream: ${what} at 16x: the loading screen never comes back`, shown === 0, `${shown}`);
        const why = !s0 || !s1 ? await page.evaluate(() => JSON.stringify({ world: window.__view.stats().world, steps: window.__journey.steps().map(x => x.kind + ':' + x.leg), step: window.__journey.step })) : '';
        ok(`stream: ${what}: more streams in ahead of the train`, !!s0 && !!s1 && (kind === 'chunks' ? s1.in > s0.in : s1.made > s0.made), `${JSON.stringify(s0)} → ${JSON.stringify(s1)} ${why}`);
        ok(`stream: ${what}: no errors`, !errs.length, errs.slice(0, 2).join(' | '));
      } finally { await ctx.close(); }
    }),
    // every chunk and elevation tile failing once the journey has started: it rides on
    async () => {
      const { ctx, page, errs } = await open({ width: 844, height: 390 }, { seed: 1, touch: true });
      try {
        await ctx.addInitScript(() => { window.__from = 'plymouth'; window.__to = 'inverness'; window.__sw = 0; });
        await page.reload();
        await page.waitForSelector('html[data-sim="ready"]', { timeout: 120000 });
        await ctx.route(u => /elevation-tiles-prod|terrain-[-\d_]+.*\.json/.test(u.href), r => r.abort('failed'));
        await page.evaluate(() => { const j = window.__journey; j.begin(false); j.setRate(16); });
        const calls = await page.evaluate(() => window.__journey.events().filter(e => e.kind === 'call').map(e => e.id));
        await page.evaluate(id => window.__journey.jumpToEvent(id, -120), calls[1] ?? calls[0]);
        const t0 = await page.evaluate(() => window.__journey.t);
        // (held at real time while the heights are tried and given up, so it may take a while: longer on a slow machine.
        // open's page already scales its waits by the machine's slowness (tools/check.mjs scale), so `* slow` counts it
        // twice, but without it CI's runners fell short (13 December 2026: t 1996 → 2129 and 2140 of the 150 needed), so
        // the double count isn't shown to be spare in CI. With every download failing the ride was held at real time for
        // good, a failed chunk asked for again and never in (src/render/world.ts, gaveUp); it keeps its rate since, and
        // this wait tightens once CI shows it)
        const w0 = Date.now();
        await page.waitForFunction(t => window.__journey.t > t + 150, t0, { timeout: Math.round(240000 * slow), polling: 500 }).catch(() => {});
        const st = await page.evaluate(() => ({ t: window.__journey.t, loading: !document.getElementById('loading').classList.contains('gone'), w: window.__view.stats().world, gaveUp: window.__gaveUp() }));
        ok('stream: with the downloads failing the ride carries on past the next call', st.t > t0 + 150 && !st.loading, `t ${t0.toFixed(0)} → ${st.t.toFixed(0)} in ${((Date.now() - w0) / 1000).toFixed(0)} s, ${JSON.stringify(st.w?.stretches)}`);
        // (at the rate chosen once the failed chunks are given up: held at real time for good, it took 119 s here, 27 s since,
        // 69 s in CI; held, CI's runners took more than 150)
        const took = (Date.now() - w0) / 1000;
        ok('stream: and at the rate chosen, not held at real time', took < 120 * slow, `${took.toFixed(0)} s for 150 s of the journey at 16x, within ${Math.round(120 * slow)} s`);
        ok('stream: and what was given up is listed, by name', st.gaveUp.length > 0 && st.gaveUp.every(g => g.what && g.tries > 0), JSON.stringify(st.gaveUp.slice(0, 3)));
        ok('stream: and no errors', !errs.length, errs.slice(0, 2).join(' | '));
      } finally { await ctx.close(); }
    },
    // a slow load offers a way back to the usual journey; so does a failed one
    async () => {
      const { ctx, page } = await open({ width: 390, height: 844 }, { seed: 1, touch: true });
      try {
        await ctx.addInitScript(() => { window.__slowLoad = 200; window.__sw = 0; });
        await page.goto(page.url().replace(/\?.*$/, '') + '?from=plymouth&to=inverness');
        const out = await page.waitForFunction(() => { const o = document.querySelector('#loading .ld-out'); return o && !o.hidden && document.querySelector('#loading .ld-out-btn')?.textContent; }, null, { timeout: 60000, polling: 50 }).then(h => h.jsonValue(), () => null);
        ok('stream: a slow load offers a way back', out === 'Pick another journey', String(out));
        if (out) await Promise.all([page.waitForNavigation({ timeout: 60000 }), page.click('#loading .ld-out-btn')]);
        const title = await page.waitForFunction(() => document.querySelector('#loading .ld-journey')?.textContent, null, { timeout: 60000 }).then(h => h.jsonValue(), () => '');
        ok('stream: and it loads the usual journey', /Stockport → Manchester Piccadilly/.test(title) && !/from=/.test(page.url()), `${title} · ${page.url()}`);
      } finally { await ctx.close(); }
    },
    async () => {
      // (a page of its own with no service worker, which would serve the code from its cache past the failure)
      const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
      try {
        await ctx.addInitScript(() => { window.__seed = 1; window.__walkIn = false; });
        // (the game's own code, not the page's entry script, which may share its name: the first asked for)
        let entry = null;
        await ctx.route(u => /\/assets\/main-[^/]*\.js$/.test(u.pathname), r => { if (!entry || entry === r.request().url()) { entry = r.request().url(); return r.continue(); } return r.abort('failed'); });
        const page = await ctx.newPage();
        await page.goto(`${url}?from=thusis&to=st-moritz&sw=0`);
        const out = await page.waitForFunction(() => { const o = document.querySelector('#loading .ld-out'); return o && !o.hidden && document.querySelector('#loading .ld-out-btn')?.textContent; }, null, { timeout: 60000, polling: 100 }).then(h => h.jsonValue(), () => null);
        ok('stream: a failed load offers a way back too', out === 'Pick another journey', String(out));
      } finally { await ctx.close(); }
    },
  );
}
