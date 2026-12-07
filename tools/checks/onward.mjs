// A journey that goes on (docs/DESIGN.md, R14): the next trains out of a place carry on from it. From Piccadilly at
// 10:30 the trains out are offered soonest first; the address one gives (?from, ?to its last stop, ?at its time, ?run
// the train) loads a journey from Piccadilly whose first train is that very one, leaving at its time; and a page opened
// with nothing asked starts where the traveller last arrived (kept on the device), the picker forgetting it once another
// journey is picked.
// Covers: src/app/network.ts src/app/traveller.ts src/sim/network.ts src/main.ts
export default async function ({ open, ok }) {
  const ready = page => page.waitForFunction(() => document.documentElement.dataset.sim === 'ready' && document.getElementById('loading')?.classList.contains('gone') && document.querySelector('section.start:not(.gone)'), null, { timeout: 120000, polling: 100 });
  const fromShown = page => page.evaluate(() => document.querySelector('.start [data-pick="from"] b')?.textContent ?? '');
  const { ctx, page, errs } = await open({ width: 1280, height: 800 }, { seed: 1 });
  try {
    await ready(page);
    const rows = await page.evaluate(() => window.__onward('piccadilly', 10.5 * 3600, 6, '2026-11-28'));
    ok('onward: the next trains out of Piccadilly, soonest first, each going on', rows.length >= 3 && rows.every((r, k) => !k || r.dep >= rows[k - 1].dep) && rows.every(r => r.to !== 'piccadilly' && r.dep >= 10.5 * 3600), JSON.stringify(rows.map(r => [r.dep, r.headsign, r.to])));
    // a railway one (not a tram's stop in the street), so the start is the station's platform
    const row = rows.find(r => r.platform) ?? rows[0];
    await page.goto(page.url().replace(/\?.*$/, '') + '?' + row.search); await ready(page);
    const got = await page.evaluate(() => ({ runs: window.__journey.runs().map(r => r.id), clock: window.__journey.snapshot().clock }));
    ok('onward: the journey carried on rides the train chosen first', got.runs[0] === row.run, `${row.run} | ${got.runs.join(' ')}`);
    ok('onward: it starts at the clock it was offered at, not the morning', got.clock <= row.dep && got.clock > row.dep - 30 * 60, `${got.clock} for ${row.dep}`);
    ok('onward: and from Piccadilly', /Piccadilly/.test(await fromShown(page)), await fromShown(page));
    // the traveller kept on the device: a page opened with nothing asked starts there
    await page.evaluate(() => localStorage.setItem('window-seat-traveller', JSON.stringify({ v: 1, at: 'hazel-grove', clock: 11 * 3600, date: '2026-11-28', region: 'manchester' })));
    await page.goto(page.url().replace(/\?.*$/, '')); await ready(page);
    ok('onward: opened again, the journey starts where the traveller arrived', /Hazel Grove/.test(await fromShown(page)), await fromShown(page));
    ok('onward: no errors', !errs.length, errs.slice(0, 2).join(' | '));
  } finally { await ctx.close(); }
}
