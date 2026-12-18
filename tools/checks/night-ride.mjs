// A sleeper's night at full pace: the Caledonian Sleeper from London Euston (23:00), on a phone, at 16x with the night's
// pace on (up to 20x through the dark, src/sim/pace.ts), the world round the train never empty: no frame, through the
// first 45 minutes of the journey, with no fine ground and no squares drawn (the world's tiles, src/render/world.ts
// stats). The world counts as behind while the ground or a square near the camera is still to come (NEAR_HOLD), so the
// pace eases down until they're in; without it the world went blank twice in the night, 0 tiles drawn and 30 waiting
// (area review, 17 December). And no errors.
// The ride runs as the world keeps up, so its time is the world's building, not the frames': 45 minutes of the journey
// took 8.6 minutes here and 22 to 44 on a two-core runner, one page. So it's ridden in five stretches of 9 minutes, each
// its own page (a part of the group on its own shard, tools/check-plan.mjs; 1.6 to 2.7 minutes each here): the first
// from the start, the others jumped to and ridden on once the world round the train is in. Each frame is counted, not
// sampled on a timer. The pace runs faster than the chosen rate wherever its schedule does (not in the first stretch,
// London's calls and its lit suburbs at real time and the look rate), as far as the world lets it: on every free frame
// (the world not behind, the schedule over the chosen rate) the pace runs at the schedule's rate or the clock's cap
// (how fast the world lets it run, eased down while it's behind and back up after, src/app/clock.ts), whichever is
// lower (the chosen rate kept meanwhile but not a floor, src/app/clock.ts pacing; outside the pace's hours never under
// it), within FOLLOW. It used to ask for over 16x somewhere in the stretch, and on a
// slow runner the stretch from 9 to 18 minutes held at 16x twice, the cap down for a world that was behind (18 December):
// the runner, not the pace. A pace held under its cap fails wherever the cap is up; too few free frames fails as well,
// rather than passing on nothing.
// Covers: src/render/world.ts src/app/clock.ts src/sim/pace.ts src/page/loop.ts src/render/tier0/**
const STRETCH = 9 * 60, STRETCHES = 5;   // s of the journey each page rides, and how many: the first 45 minutes
/** At least this many free frames (the world not behind, the schedule over the chosen rate) in a stretch whose schedule
 *  runs faster than the chosen rate; the pace within FOLLOW of what it should run at on all but SLIPS of them (a frame
 *  read as the schedule changes pace). */
const FREE_FRAMES = 20, FOLLOW = 0.9, SLIPS = 0.02;
/** The fewest frames a stretch is looked at in: one for every 6 s of its journey on average. A frame counts for at most
 *  a quarter of a real second (src/app/clock.ts MAX_FRAME), so at the pace's most, 20x, it moves at most 5 s on, and a
 *  stretch can't be ridden in fewer than STRETCH / 5 (108) frames however fast or slow the machine; it was 150 flat, and
 *  a machine whose world kept up rode the stretch from 36 to 45 minutes in 149, every one of them drawn (18 December). */
const FRAMES = Math.floor(STRETCH / 6);

export default async function ({ open, ok, side, slow = 1 }) {
  await side(...Array.from({ length: STRETCHES }, (_, k) => async () => {
    const from = k * STRETCH, to = from + STRETCH, name = `night-ride ${from / 60}-${to / 60} min`;
    const { ctx, page, errs } = await open({ width: 390, height: 844 }, { seed: 1, touch: true });
    try {
      const base = page.url().split('?')[0];
      await page.goto(`${base}?from=london-euston&to=fort-william&at=23:00`);
      await page.waitForSelector('html[data-sim="ready"]', { timeout: 180000 * slow });
      await page.evaluate(() => window.__view.ready);
      // a later stretch: jumped to with the journey held, and ridden from once the world round the train is in (as the
      // first starts with the first view in)
      await page.evaluate(t => { const j = window.__journey; j.begin(false); j.pause(true); if (t) j.jumpTo(t); }, from);
      if (from) await page.waitForFunction(() => { const w = window.__view?.stats?.()?.world; return w && w.tiles > 0 && !w.pending && !(window.__lineWaiting > 0); }, null, { timeout: 300000 * slow, polling: 1000 });
      // (counted in the page every frame from the moment the journey runs)
      await page.evaluate(F => {
        const j = window.__journey; j.setRate(16); j.pause(false);
        const s = window.__night = { frames: 0, blank: 0, first: null, peak: 0, want: 0, free: 0, freePeak: 0, behind: 0, slow: 0, up: 0, firstSlow: null, on: true };
        const look = () => {
          if (!s.on) return;
          const w = window.__view?.stats?.()?.world, n = j.night();
          if (w) {
            s.frames++; s.peak = Math.max(s.peak, n?.ran ?? 0); s.want = Math.max(s.want, n?.rate ?? 0);
            // (a free frame: the world not behind and the schedule over the chosen rate; the pace should run at the
            // schedule or the cap, whichever is lower, never under the chosen rate)
            if (n?.behind) s.behind++;
            else if (n && n.rate > 16.5) {
              const should = n.pacing ? Math.min(n.rate, n.cap) : Math.max(j.rate, Math.min(n.rate, n.cap)); s.free++; s.freePeak = Math.max(s.freePeak, n.ran); if (should > 17) s.up++;
              if (n.ran < should * F) { s.slow++; s.firstSlow ??= { t: Math.round(j.t), ran: +n.ran.toFixed(1), rate: +n.rate.toFixed(1), cap: +n.cap.toFixed(1) }; }
            }
            if (w.tiles === 0) { s.blank++; if (!s.first) s.first = { t: Math.round(j.t), pending: w.pending, waiting: w.waiting, ran: n?.ran ?? null }; }
          }
          requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
      }, FOLLOW);
      await page.waitForFunction(r => window.__journey.t >= r || window.__journey.phase === 'arrived', to, { timeout: 1500000 * slow, polling: 2000 });
      const s = await page.evaluate(() => { window.__night.on = false; return { ...window.__night, t: Math.round(window.__journey.t) }; });
      const info = `${s.frames} frames from ${from} to ${s.t} s of the journey, the pace up to ${s.peak?.toFixed?.(1) ?? s.peak}x (its schedule ${s.want?.toFixed?.(1) ?? s.want}x; ${s.free} free frames, ${s.up} with the cap over 17x, the pace up to ${s.freePeak?.toFixed?.(1) ?? s.freePeak}x there, ${s.slow} under what it should run${s.firstSlow ? ` (first ${JSON.stringify(s.firstSlow)})` : ''}; ${s.behind} behind); ${s.blank} with no tiles drawn${s.first ? `, the first at ${JSON.stringify(s.first)}` : ''}`;
      ok(`${name}: the night pace ran as fast as its schedule asked and the world let it`, s.want <= 16 || (s.free >= FREE_FRAMES && s.slow <= Math.max(2, s.free * SLIPS)), info);
      if (k === 1) ok(`${name}: the night pace's schedule runs faster than the chosen rate`, s.want > 16, info);
      ok(`${name}: the world round the train never empty at the night pace`, s.frames >= FRAMES && s.blank === 0, info);
      ok(`${name}: no errors`, !errs.length, errs.slice(0, 2).join(' | '));
    } finally { await ctx.close(); }
  }));
}
