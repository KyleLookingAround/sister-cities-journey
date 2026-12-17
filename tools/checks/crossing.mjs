// The first crossing: London St Pancras to Paris Gare du Nord through the Channel Tunnel plans and plays on the
// Eurostar's e320 (its operator's row); its long run is condensed by rule (seams in the dark of the long tunnels, the middle of the
// Channel Tunnel among them, and the train never between a seam's ends; the play is under an hour against the real two
// and a quarter); in a tunnel the bore is drawn round the train, it's dark and the world is put away, and out of it the
// world is back; crossing into France the welcome is said in French then English, after the train is out of the tunnel;
// and once in France the clock in the HUD shows French time, an hour on from London's, said once after the welcome;
// and no errors. Screenshots of a failure go to build/check/.
// Covers: src/sim/condense.ts src/sim/borders.ts src/sim/zones.ts src/data/countries/zones.json src/ui/hud.ts src/render/line/tunnels.ts src/render/line/signs.ts src/data/countries/borders.json src/data/countries/signs.json src/data/network/corridors/london-st-pancras-international-paris-gare-du-nord.json src/data/network/corridors/paris-gare-du-nord-london-st-pancras-international.json src/data/regions/london-paris/** tools/build-line.mjs tools/line/core.mjs
const FROM = 'london-st-pancras-international', TO = 'paris-gare-du-nord';

export default async function ({ open, ok, side }) {
  await side(async () => {
    const { ctx, page, errs } = await open({ width: 1280, height: 800 }, { seed: 1 });
    try {
      await ctx.addInitScript(([f, t]) => { window.__from = f; window.__to = t; }, [FROM, TO]);
      await page.reload(); await page.waitForFunction(() => document.documentElement.dataset.sim === 'ready', null, { timeout: 120000 }).catch(() => {});
      const s = await page.evaluate(() => { const j = window.__journey; return { h2: document.querySelector('.start h2')?.textContent, runs: j.runs().length, unit: j.unit, steps: j.steps().map(x => x.kind) }; });
      ok('crossing: St Pancras to Paris plans and offers its trains', /Paris/.test(s.h2 ?? '') && s.runs >= 1 && s.steps.includes('rail'), JSON.stringify(s));
      ok('crossing: Eurostar\'s fast train on the high-speed line is its own e320, by its operator\'s row', s.unit === 'Class 374 e320', s.unit);
      await page.evaluate(() => { const j = window.__journey; j.begin(false); j.pause(true); });
      const c = await page.evaluate(() => { const j = window.__journey, c = j.condensed(), st = j.stops(); return { seams: c?.seams ?? [], played: (st[st.length - 1].arr - st[0].dep) / 60, events: j.events() }; });
      const channel = c.seams.find(m => m.to - m.from > 30000);
      ok('crossing: the run is condensed, the Channel Tunnel\'s middle left out', !!channel && c.seams.length >= 3, JSON.stringify(c.seams));
      ok('crossing: it plays in under an hour', c.played > 20 && c.played < 60, `${c.played.toFixed(1)} min`);
      // across the Channel Tunnel's seam: never between its ends, dark and in the bore both sides
      const across = await page.evaluate(m => {
        const j = window.__journey, out = [];
        // find when the train's middle reaches the seam, by halving on the snapshot
        let lo = 0, hi = j.duration;
        for (let k = 0; k < 40; k++) { const mid = (lo + hi) / 2; j.jumpTo(mid); if (j.snapshot().s < m.from) lo = mid; else hi = mid; }
        for (const dt of [-6, -2, -0.2, 0.2, 2, 6]) { j.jumpTo(hi + dt); out.push({ dt, s: j.snapshot().s }); }
        return { t: hi, out };
      }, channel);
      ok('crossing: the train is never between a seam\'s ends', across.out.every(x => x.s <= channel.from + 50 || x.s >= channel.to - 50), JSON.stringify(across.out));
      // (held after the jump until the bore's section is attached, then let run: three seconds past the seam the train is
      // only about 240 m from the French portal, about five seconds of the ride, and on a slow machine the section came in
      // after it had left; the line builds its sections and the dark and the world follow the train's place on the real
      // clock, so they come in while the journey's clock is held. 14 December, the coordinator asking: the window was
      // muddying every A/B on this path)
      await page.evaluate(t => { window.__journey.jumpTo(t + 3); }, across.t);
      await page.waitForFunction(() => { const d = window.__view.tunnel(); return d.drawn && d.dark > 0.9 && d.world === false; }, null, { timeout: 60000, polling: 100 }).catch(() => {});
      await page.evaluate(() => { window.__journey.pause(false); });
      const dark = await page.evaluate(() => window.__view.tunnel());
      ok('crossing: in the tunnel the bore is drawn, it\'s dark and the world is put away', dark.drawn && dark.dark > 0.9 && dark.world === false, JSON.stringify(dark));
      // the welcome to France: French then English, once out of the tunnel
      const words = await page.evaluate(() => window.__journey.announcements().filter(a => /France/.test(a.text)));
      ok('crossing: the welcome to France in French then English', words.length >= 2 && words[0].lang === 'fr-FR' && words[1].lang.startsWith('en'), JSON.stringify(words));
      ok('crossing: said after the tunnel', words.length > 0 && words[0].t > across.t, `${words[0]?.t} after ${across.t}`);
      await page.evaluate(t => window.__journey.jumpTo(t), words[0]?.t ?? across.t + 120);
      await page.waitForFunction(() => { const d = window.__view.tunnel(); return d.dark === 0 && d.world === true; }, null, { timeout: 15000, polling: 100 }).catch(() => {});
      const light = await page.evaluate(() => window.__view.tunnel());
      ok('crossing: out of the tunnel the world is back', light.dark === 0 && light.world === true, JSON.stringify(light));
      // the clocks: London's time in the base, France's shown, an hour on, said once in English after the welcome
      const said = await page.evaluate(() => window.__journey.announcements().filter(a => /local time/.test(a.text)));
      ok('crossing: the hour on is said once, after the welcome', said.length === 1 && said[0].t > words[0].t, JSON.stringify(said));
      await page.evaluate(t => window.__journey.jumpTo(t + 30), said[0]?.t ?? words[0]?.t ?? 0);
      // (the HUD's text refreshes on a timer: give it a few refreshes)
      await page.waitForTimeout(1500);
      const clocks = await page.evaluate(() => ({ base: window.__journey.snapshot().clock, shown: document.querySelector('.hud .time')?.textContent ?? '' }));
      const [hh, mm] = clocks.shown.split(':').map(Number), shownS = hh * 3600 + mm * 60, want = (clocks.base + 3600) % 86400;
      ok('crossing: in France the HUD shows French time, an hour on from London\'s', Math.abs(shownS - want) <= 90 || Math.abs(shownS - want) >= 86400 - 90, JSON.stringify(clocks));
      ok('crossing: no errors', !errs.length, errs.slice(0, 2).join(' | '));
    } finally { await ctx.close(); }
  });
}
