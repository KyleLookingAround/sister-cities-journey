// The night condensed (docs/DESIGN.md, Time control; src/sim/pace.ts, applied by src/app/clock.ts): the Caledonian
// Sleeper from Euston to Fort William on a phone on Low (its When the Night train), through a ramp of the night's pace watched frame by frame: the
// pace runs faster than real between the stops; the journey's time never goes back and no frame moves it on more than
// the rate allows; the train's place along the line stays continuous (no frame's step longer than its speed times the
// time it covers); the rate changes by no more than the ease allows from one frame to the next, the world's falling behind
// included; the world never more than a section behind the train (none it stands in unbuilt); the chip under the clock
// says so; tapping 1× brings real time back within two seconds and keeps it; and no errors. Prints how fast it ran and how
// long the world held it back (phone-low's numbers).
// Covers: src/data/iconic.json src/page/start-screen.ts src/sim/pace.ts src/app/clock.ts src/page/loop.ts src/page/hud-words.ts src/ui/hud.ts src/page/hooks.ts
import { readFileSync } from 'node:fs';
const PREFS_KEY = 'twin-towns-prefs-v1';
/** The named journey's clock, as its card in the iconic list loads it (src/data/iconic.json, `at`). */
const atOf = (from, to) => JSON.parse(readFileSync(new URL('../../src/data/iconic.json', import.meta.url), 'utf8')).journeys.find(j => j.from === from && j.to === to).at;

export default async function ({ open, ok, url }) {
  const { ctx, page, errs } = await open({ width: 390, height: 844 }, { touch: true, seed: 1 });
  try {
    await page.evaluate(k => localStorage.setItem(k, JSON.stringify({ quality: 'low' })), PREFS_KEY);
    // the sleeper out of Euston at 23:13: the Caledonian Sleeper as the iconic list names it, at its clock (?at=)
    await page.goto(url + `?from=london-euston&to=fort-william&at=${atOf('london-euston', 'fort-william')}`);
    await page.waitForSelector('html[data-sim="ready"]', { timeout: 180000 });
    await page.waitForFunction(() => !window.__loading?.shown, null, { timeout: 180000 }).catch(() => {});
    // the Night train (src/page/start-screen.ts): the When row offers it on a journey a sleeper serves, chosen here
    const when = await page.evaluate(() => [...document.querySelectorAll('.sky-sheet .seg[aria-label="When"] button')].map(b => `${b.textContent}${b.getAttribute('aria-pressed') === 'true' ? '*' : ''}`));
    ok('night: When offers the Night train, and it\'s the one chosen', when.includes('Night train*') && when.filter(w => w.endsWith('*')).length === 1, when.join(', '));
    // and the journey's words under From and To are the sleeper's, not the day's quickest way (three changes by day)
    const words = await page.evaluate(() => { const j = window.__journey, ev = j.events(), dep = ev.find(e => e.kind === 'arrive')?.t ?? 0; return { line: document.querySelector('.trip-line')?.textContent ?? '', mins: Math.round((j.duration - dep) / 60) }; });
    const m = /^About (\d+) min · direct$/.exec(words.line);
    ok('night: the words under From and To are the sleeper\'s, direct', !!m && Math.abs(+m[1] - words.mins) < 30, JSON.stringify(words));
    const set = await page.evaluate(() => { const j = window.__journey; j.begin(false); const n = j.night(0); return { stops: j.stops().map(s => s.name), n }; });
    ok('night: the sleeper to Fort William has the night\'s pace', set.stops[0] === 'London Euston' && set.stops.at(-1) === 'Fort William' && !!set.n && set.n.peak >= 20, JSON.stringify({ first: set.stops[0], last: set.stops.at(-1), n: set.n }));
    if (!set.n) return;
    // into the night after Preston, a little before the pace next speeds up, and the world round it settled
    const from = await page.evaluate(() => { const j = window.__journey, r = j.night(11000).ramp; j.jumpTo(Math.max(0, r - 4)); return r; });
    await page.waitForFunction(() => window.__lineWaiting === 0 && !window.__view.streaming().behind, null, { timeout: 120000, polling: 250 }).catch(() => {});
    // frame by frame for 16 seconds of the clock's real time (frames counted, each at most a quarter of a second as the clock
    // counts it, so a slow machine draws as many as it needs, up to two and a half minutes): the journey's time, the rate
    // run, the train's place and speed, the chip, and whether a section the train stands in is missing
    const rec = await page.evaluate(async () => {
      const j = window.__journey, out = [];
      const missing = () => {
        let root = null; window.__view.scene().traverse(o => { if (o.userData?.sections) root = o; });
        const { x, z } = window.__view.camera();
        return (root?.userData.sections ?? []).filter(s => !s.group && Math.hypot(Math.max(s.box[0] - x, 0, x - s.box[2]), Math.max(s.box[1] - z, 0, z - s.box[3])) === 0).length;
      };
      await new Promise(done => {
        const t0 = performance.now(); let last = t0, counted = 0;
        const tick = now => {
          counted += Math.min(0.25, (now - last) / 1000); last = now;
          const s = j.snapshot(), n = j.night();
          out.push({ real: now, t: j.t, s: s.s, v: s.v, ran: n?.ran ?? 1, behind: window.__view.streaming().behind, missing: missing(), chip: (document.querySelector('.chip.night:not([hidden])')?.textContent ?? '') });
          if (counted < 16 && now - t0 < 150000) requestAnimationFrame(tick); else done();
        };
        requestAnimationFrame(tick);
      });
      return out;
    });
    let back = 0, jump = 0, step = 0, gaps = 0, worst = 1, held = 0, fast = 0, peak = 1, missing = 0;
    // (the ease: a smootherstep in the log of the rate over 6 real seconds at the most; what a frame's real time allows)
    const slope = dt => Math.exp(Math.log(20) * 1.875 * dt / 6 + Math.log(20) * 1.875 / 360) * 1.02;
    for (let k = 1; k < rec.length; k++) {
      const a = rec[k - 1], b = rec[k], dReal = Math.min(0.25, (b.real - a.real) / 1000), dt = b.t - a.t;
      if (dt < -1e-9) back++;
      if (dt > dReal * 20 * 1.02 + 1e-6) jump++;
      // the train's place: never further than its speed (the faster end's) over the journey time the frame covered
      if (Math.abs(b.s - a.s) > Math.max(a.v, b.v) * Math.max(0, dt) + 0.5) gaps++;
      if (a.ran > 0 && b.ran > 0 && dReal > 0) { const r = Math.max(b.ran / a.ran, a.ran / b.ran); worst = Math.max(worst, r / slope(dReal)); if (r > slope(dReal)) step++; }
      if (b.behind) held += dReal;
      if (b.ran > 1.5) fast += dReal;
      peak = Math.max(peak, b.ran); missing = Math.max(missing, b.missing);
    }
    const chip = rec.find(r => r.chip)?.chip ?? '';
    console.log(`night: phone-low through the ramp from journey second ${Math.round(from)}: ${rec.length} frames, the rate up to ${peak.toFixed(1)}x, ${fast.toFixed(1)} s faster than real (of the clock's 16), the world behind for ${held.toFixed(1)} s`);
    ok('night: through a ramp the pace runs faster than real', peak > 4 && fast > 5, `up to ${peak.toFixed(1)}x, ${fast.toFixed(1)} s faster`);
    ok('night: the journey\'s time never goes back, and no frame moves it on more than the rate allows', back === 0 && jump === 0, `${back} back, ${jump} too far`);
    ok('night: the train\'s place along the line stays continuous', gaps === 0, `${gaps} frames further than the speed allows`);
    ok('night: the rate never steps from one frame to the next', step === 0, `${step} frames past the ease (the worst at ${worst.toFixed(2)} of it)`);
    ok('night: the world never more than a section behind the train', missing === 0, `${missing} sections the train stood in unbuilt`);
    ok('night: the chip under the clock says how fast, and where real time comes back', /^Night ×\d+ · real time /.test(chip), chip);
    // tapping 1×: real time within two seconds, and kept
    await page.evaluate(() => document.querySelector('.controls .seg button')?.click());
    await page.waitForTimeout(2500);
    const after = await page.evaluate(async () => { const j = window.__journey, t0 = j.t, r0 = performance.now(); await new Promise(r => setTimeout(r, 3000)); return { rate: (j.t - t0) / ((performance.now() - r0) / 1000), n: j.night(), chip: !!document.querySelector('.chip.night:not([hidden])') }; });
    ok('night: tapping 1× brings real time back within two seconds, and keeps it', after.rate < 1.2 && !after.chip, JSON.stringify(after));
    ok('night: no page errors', !errs.length, errs.slice(0, 2).join(' | '));
  } finally { await ctx.close(); }
}
