// The loading screen: the page paints the game's name before any script (index.html's splash), the screen shows the
// journey and a progress bar that only moves forward through the named stages (the network's files, the game, the
// ground, the world tiles round the start, the line, the first frame), reaches the end and hides over the start screen;
// held at a stage it fits the screen in portrait, landscape and at 320 px; choosing another journey from the start
// screen brings it back with that journey's name; and it rotates the journey's own facts (src/sim/facts.ts), the most
// interesting first, with a few tips among them.
// Covers: @page src/boot.ts src/ui/loading.ts src/ui/styles/loading.css index.html src/app/network.ts src/app/facts.ts src/sim/facts.ts
export default async function ({ open, ok, side }) {
  await side(
    async () => {
      const { ctx, page, errs } = await open({ width: 1280, height: 800 }, { seed: 1 });
      try {
        const done = await page.waitForFunction(() => document.getElementById('loading')?.classList.contains('gone'), null, { timeout: 30000 }).then(() => true, () => false);
        const st = await page.evaluate(() => ({ log: window.__loading?.log ?? [], title: document.querySelector('#loading .ld-journey')?.textContent, name: document.querySelector('#loading .ld-name')?.textContent }));
        const stages = [...new Set(st.log.map(l => l.stage))];
        ok('loading: the screen shows the game and the journey', st.name === 'Window Seat' && st.title === 'Stockport → Manchester Piccadilly', `${st.name} / ${st.title}`);
        ok('loading: it goes through the named stages, to the end', ['files', 'code', 'terrain', 'tiles', 'line', 'frame'].every(s => stages.includes(s)) && st.log.at(-1)?.overall >= 0.999, stages.join(' '));
        ok('loading: the bar only moves forward', st.log.every((l, i) => !i || l.overall >= st.log[i - 1].overall));
        ok('loading: it hides, over the start screen', done && await page.locator('section.start:not(.gone)').count() === 1);
        // the journey's own facts (src/sim/facts.ts), the most interesting first, a tip after every few, each once
        const lines = await page.evaluate(() => window.__loading?.lines?.() ?? []), facts = lines.filter(l => !l.startsWith('Tip:')), tips = lines.length - facts.length;
        ok('loading: it shows the journey\'s own facts first, with a few tips, none twice', facts.length >= 5 && !lines[0]?.startsWith('Tip:') && new Set(lines).size === lines.length && tips > 0 && tips <= Math.ceil(lines.length / 3), `${facts.length} facts, ${tips} tips; first: ${lines[0]}`);
        // another journey from the start screen: the screen comes back, naming it
        await page.evaluate(() => { document.querySelector('.start [data-pick="to"]').click(); document.querySelector('[data-picker] [role="option"][data-id="oxford-road"]').click(); });
        const back = await page.waitForFunction(() => /Oxford Road/.test(document.querySelector('#loading .ld-journey')?.textContent ?? '') && !document.getElementById('loading').classList.contains('gone'), null, { timeout: 30000, polling: 50 }).then(() => true, () => false);
        ok('loading: a different journey brings it back, naming it', back);
        ok('loading: no errors', !errs.length, errs.slice(0, 2).join(' | '));
      } finally { await ctx.close(); }
    },
    ...[['portrait', 390, 844], ['landscape', 844, 390], ['320', 320, 640], ['short landscape', 740, 360]].map(([name, w, h]) => async () => {
      const { ctx, page } = await open({ width: w, height: h }, { seed: 1, touch: true });
      try {
        await page.evaluate(() => window.__loading.hold('tiles', 0.6));
        await page.waitForFunction(() => document.querySelector('.ld-bar')?.getAttribute('aria-valuenow') === '62' && document.querySelector('.ld-lore'), null, { timeout: 30000, polling: 100 }).catch(() => {});
        const m = await page.evaluate(() => {
          const r = e => document.querySelector(e)?.getBoundingClientRect();
          const parts = ['.ld-name', '.ld-journey', '.ld-bar', '.ld-stage', '.ld-lore'].map(s => [s, r(s)]);
          const inside = parts.every(([, b]) => b && b.left >= 0 && b.top >= 0 && b.right <= innerWidth + 0.5 && b.bottom <= innerHeight + 0.5);
          const overlap = parts.some(([, a], i) => parts.some(([, b], j) => j > i && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1));
          return { inside, overlap, now: document.querySelector('.ld-bar').getAttribute('aria-valuenow'), visible: !document.getElementById('loading').classList.contains('gone'), stage: document.querySelector('.ld-stage').textContent, lore: document.querySelector('.ld-lore-text').textContent.length };
        });
        ok(`loading: ${name}: held at the tiles, 62%, everything on screen and apart`, m.visible && m.inside && !m.overlap && m.now === '62' && /streets/.test(m.stage) && m.lore > 10 && !/^Tip$/.test(m.loreName), JSON.stringify(m));
      } finally { await ctx.close(); }
    }),
  );
}
