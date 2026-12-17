// Waking somewhere new (R26 step 4; docs/DESIGN.md, Time control and Across borders): the ÖBB Nightjet from München to
// Roma on a phone on Low, at the border into Italy in the night and at its morning call: the journey's line has its
// borders (Austria, Italy) and the sleeper its morning; over the border the pace runs at real time, and the welcome,
// out of the tunnel it crosses in, is said at real time in Italian, then the train's German; at the morning call the pace runs at real time and it's said in German, then
// in Italian; and no errors. Then the grand sleeper from Paris to Venezia by the Simplon, made by rule, loaded and set. Frames counted, not seconds, so a slow machine still gets there.
// Covers: src/data/iconic.json src/data/network/nights.json src/sim/nights.ts src/sim/sleepers.ts src/sim/borders.ts src/sim/brands.ts src/sim/calls.ts src/sim/dawn.ts src/sim/journey.ts src/sim/pace.ts src/data/countries/announce.json src/data/countries/borders.json src/data/network/brands.json src/data/network/calls.json src/page/hooks.ts src/page/loop.ts
import { readFileSync } from 'node:fs';
const PREFS_KEY = 'twin-towns-prefs-v1';
/** The named journey's clock, as its card in the iconic list loads it (src/data/iconic.json, `at`). */
const atOf = (from, to) => JSON.parse(readFileSync(new URL('../../src/data/iconic.json', import.meta.url), 'utf8')).journeys.find(j => j.from === from && j.to === to).at;

export default async function ({ open, ok, url }) {
  const { ctx, page, errs } = await open({ width: 390, height: 844 }, { touch: true, seed: 1 });
  try {
    await page.evaluate(k => localStorage.setItem(k, JSON.stringify({ quality: 'low' })), PREFS_KEY);
    await page.goto(url + `?from=munchen-hauptbahnhof&to=roma-termini&at=${atOf('munchen-hauptbahnhof', 'roma-termini')}`);
    await page.waitForSelector('html[data-sim="ready"]', { timeout: 180000 });
    await page.waitForFunction(() => !window.__loading?.shown, null, { timeout: 180000 }).catch(() => {});
    const set = await page.evaluate(() => { const j = window.__journey; j.begin(false); return { stops: j.stops().map(s => s.name), borders: j.borders(), morning: j.morning(), night: !!j.night(0), welcome: j.announcements().find(a => a.where === 'train')?.text ?? '' }; });
    ok('waking: the Nightjet to Roma has its borders, its morning and the night\'s pace', set.stops[0] === 'München Hauptbahnhof' && set.stops.at(-1) === 'Roma Termini' && set.borders.map(b => b.to).join() === 'AT,IT' && set.morning !== null && set.night && set.welcome.startsWith('Willkommen im ÖBB Nightjet'),
      JSON.stringify({ first: set.stops[0], last: set.stops.at(-1), borders: set.borders.map(b => b.to), morning: set.morning, welcome: set.welcome.slice(0, 40) }));
    if (!set.night || set.morning === null || set.borders.length < 2) return;
    // from a moment, the frames until the journey's time is past `until`: the fastest the pace ran, and what was said
    const ride = (from, until) => page.evaluate(async ([from, until]) => {
      const j = window.__journey; window.__said = []; j.jumpTo(from);
      // (the world round it settled first, its squares as well as its line: the page holds the clock while the world is
      // behind, so on a slow machine a ride started early sat held, south of Firenze, past its limit: issue 34)
      await new Promise(done => { const t0 = performance.now(); const wait = () => ((window.__lineWaiting === 0 && !window.__view.streaming().behind) || performance.now() - t0 > 120000 ? done() : setTimeout(wait, 250)); wait(); });
      window.__said = []; j.jumpTo(from);
      // (frames counted, not seconds: each moves the clock a quarter of a second at most, so a slow machine draws as many
      // as it needs, four times what the stretch takes, not counting those the page holds the clock in while the world
      // round it catches up; ten minutes at the very most)
      let fastest = 0, frames = 0, held = 0; const t0 = performance.now(), most = Math.ceil((until - from) / 0.25) * 4;
      await new Promise(done => { const tick = () => { if (window.__lineWaiting || window.__view.streaming().behind) held++; else frames++; fastest = Math.max(fastest, j.night()?.ran ?? 1); if (j.t < until && frames < most && performance.now() - t0 < 600000) requestAnimationFrame(tick); else done(); }; requestAnimationFrame(tick); });
      return { fastest, reached: j.t >= until, frames, held, secs: Math.round((performance.now() - t0) / 1000), said: (window.__said ?? []).map(a => [a.lang, a.text]) };
    }, [from, until]);
    // (the border into Italy is in the Galleria Leila: the welcome comes as the train leaves it, still at real time)
    const into = set.borders[1].t, b = await ride(into - 6, into + 14);
    ok('waking: over the border into Italy at real time', b.reached && b.fastest < 1.05, JSON.stringify({ fastest: +b.fastest.toFixed(2), reached: b.reached }));
    const tw = await page.evaluate(into => window.__journey.announcements().find(a => a.t > into && a.text === 'Siamo ora in Italia. Benvenuti in Italia.')?.t ?? null, into);
    const w = tw === null ? { fastest: 0, reached: false, said: [] } : await ride(tw - 6, tw + 8);
    const it = w.said.findIndex(a => a[1] === 'Siamo ora in Italia. Benvenuti in Italia.'), de = w.said.findIndex(a => a[1] === 'Wir sind jetzt in Italien. Willkommen in Italien.');
    ok('waking: welcomed into Italy at real time, in Italian then German', tw !== null && tw - into < 240 && w.reached && w.fastest < 1.05 && it >= 0 && de > it, JSON.stringify({ after: tw === null ? null : Math.round(tw - into), fastest: +w.fastest.toFixed(2), said: w.said.map(a => a[0] + ': ' + a[1].slice(0, 30)) }));
    const m = await ride(set.morning - 6, set.morning + 16);
    const gm = m.said.findIndex(a => a[0] === 'de-DE' && a[1].startsWith('Guten Morgen. Wir erreichen Roma Termini')), bg = m.said.findIndex(a => a[0] === 'it-IT' && a[1].startsWith('Buongiorno. L\'arrivo a Roma Termini'));
    ok('waking: the morning called at real time, in German then Italian', m.reached && m.fastest < 1.05 && gm >= 0 && bg > gm, JSON.stringify({ fastest: +m.fastest.toFixed(2), reached: m.reached, frames: m.frames, held: m.held, secs: m.secs, said: m.said.map(a => a[0] + ': ' + a[1].slice(0, 30)) }));
    ok('waking: no page errors', !errs.length, errs.slice(0, 2).join(' | '));
    // the grand sleeper, made by rule (src/data/network/nights.json): one train from Paris over four lines to Venezia,
    // its welcome in French, into Switzerland and Italy, and its morning
    await page.goto(url + `?from=gare-de-lyon&to=venezia-santa-lucia&at=${atOf('gare-de-lyon', 'venezia-santa-lucia')}`);
    await page.waitForSelector('html[data-sim="ready"]', { timeout: 180000 });
    await page.waitForFunction(() => !window.__loading?.shown, null, { timeout: 180000 }).catch(() => {});
    const pv = await page.evaluate(() => { const j = window.__journey; j.begin(false); return { stops: j.stops().map(s => s.name), borders: j.borders().map(b => b.to), morning: j.morning(), welcome: j.announcements().find(a => a.where === 'train')?.text ?? '' }; });
    ok('waking: Paris to Venezia by the Simplon, one sleeper over its four lines, in French, into Switzerland and Italy, to the morning', pv.stops[0] === 'Gare de Lyon' && pv.stops.at(-1) === 'Venezia Santa Lucia' && pv.stops.includes('Brig') && pv.borders.join() === 'CH,IT' && pv.morning !== null && pv.welcome.startsWith('Bienvenue à bord de ce train Paris–Venezia Night'),
      JSON.stringify({ stops: pv.stops.length, first: pv.stops[0], last: pv.stops.at(-1), borders: pv.borders, morning: pv.morning, welcome: pv.welcome.slice(0, 50) }));
    ok('waking: no page errors on the way to Venezia', !errs.length, errs.slice(0, 2).join(' | '));
  } finally { await ctx.close(); }
}
