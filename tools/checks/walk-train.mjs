// Walk the train, slice 1 (docs/decisions/ADR-2026-12-18-walk-the-train.md, "your own car"), its done-when: on
// Stockport to Piccadilly, on a phone, the passenger seated in an aisle seat on the left gets up at a tap on a free window
// seat on the right of their car, walks there, and sits by that window as the train crosses Stockport Viaduct, looking
// out over it (the train's middle halfway along it, from the line's named features); then the Stand button gets them up into
// the aisle and Sit puts them in the nearest free seat. The tap is a real touch on the canvas where the seat is drawn (window.__journey.seatOnScreen), not a
// call; what follows is read from the journey (seated, its seat, where they are) and from the camera (beside the right
// side's glass, facing out of it), and the view from the window is kept in build/check/ for the eye. Seeded: the same
// seed gives the same crowd, the same free seats and the same walk. And the guard comes to the seat they sit in now:
// planned again from the move, beside the new seat, not the one they boarded to.
// Covers: src/page/walk-train.ts src/sim/inside.ts src/sim/journey.ts src/sim/guard.ts src/ui/aboard.ts src/page/carriage.ts src/render/view/camera.ts src/ui/hud.ts src/page/hud-words.ts
import { join } from 'node:path';

export default async function ({ open, ok, out, slow = 1 }) {
  const { ctx, page, errs } = await open({ width: 390, height: 844 }, { seed: 1, touch: true });
  try {
    await ctx.addInitScript(k => {
      let p = {}; try { p = JSON.parse(localStorage.getItem(k) || '{}') || {}; } catch { /* the defaults */ }
      localStorage.setItem(k, JSON.stringify({ ...p, seat: { side: 'left', aisle: true, facing: 'forward', table: false, deck: 'upper', best: true }, hintSeen: true, autoHide: false }));
      window.__from = 'stockport'; window.__to = 'piccadilly'; window.__weather = 'clear';
    }, 'twin-towns-prefs-v1');
    // seated, a few seconds after sitting down, the train still in the platform: on the first run offered with a window
    // seat on the right free for the rest of the ride (window seats go first: a quieter hour is tried where the one
    // before has none; seeded, so the same run every time)
    const base = page.url().split('?')[0];
    let run = null;
    for (const at of ['10:30', '06:30', '20:30', '22:30']) {
      await page.goto(`${base}?from=stockport&to=piccadilly&at=${at}`);
      await page.waitForSelector('html[data-sim="ready"]', { timeout: 180000 * slow });
      await page.evaluate(() => window.__view.ready);
      run = await page.evaluate(() => {
        const j = window.__journey;
        for (const r of j.runs()) {
          if (r.cancelled) continue;
          j.choose(r.id); j.begin(false); j.pause(true); j.jumpToEvent('board', 4);
          if (j.freeSeats().some(s => s.byWindow && s.v > 0)) return r.id;
        }
        return null;
      });
      if (run) { run = `${run} (${at})`; break; }
    }
    ok('walk-train: a run with a free window seat on the right', !!run, String(run));
    if (!run) return;
    const first = await page.evaluate(() => window.__journey.seatNow());
    ok('walk-train: seated in an aisle seat on the left to start', !!first && first.aisle && first.v < 0, JSON.stringify(first));
    // looking at the nearest such seat (the look is from the way they face: positive left), the world round the train in
    await page.evaluate(() => {
      const j = window.__journey, p = j.snapshot().pax, me = j.seatNow(), DEG = 180 / Math.PI;
      const s = j.freeSeats().filter(q => q.byWindow && q.v > 0).sort((a, b) => Math.abs(a.u - me.u) - Math.abs(b.u - me.u))[0];
      const du = (s.u - me.u) * (Math.cos(p.yaw) >= 0 ? 1 : -1), dv = s.v - p.v, dist = Math.hypot(du, dv);
      j.look(Math.atan2(-dv, du) * DEG, -Math.atan2(0.75, dist) * DEG);
    });
    await page.evaluate(async () => { let calm = 0; for (let i = 0; i < 240 && calm < 3; i++) { await new Promise(r => setTimeout(r, 500)); calm = (window.__view.stats().world?.pending ?? 0) === 0 ? calm + 1 : 0; } });
    // the free window seats on the right, on the screen: the nearest the middle of it is the one tapped
    const pick = await page.evaluate(() => {
      const j = window.__journey, w = innerWidth, h = innerHeight;
      const on = j.freeSeats().filter(s => s.byWindow && s.v > 0).map(s => ({ ...s, at: j.seatOnScreen(s.i) }))
        .filter(s => s.at && s.at.x > 30 && s.at.x < w - 30 && s.at.y > 120 && s.at.y < h - 160);
      on.sort((a, b) => Math.hypot(a.at.x - w / 2, a.at.y - h / 2) - Math.hypot(b.at.x - w / 2, b.at.y - h / 2));
      return on[0] ?? { none: j.freeSeats().filter(s => s.byWindow && s.v > 0).map(s => ({ i: s.i, u: s.u, at: j.seatOnScreen(s.i) })) };
    });
    ok('walk-train: a free window seat on the right is on the screen', !!pick?.at, JSON.stringify(pick));
    if (!pick?.at) return;
    await page.touchscreen.tap(pick.at.x, pick.at.y);
    const moved = await page.evaluate(() => window.__journey.moved());
    ok('walk-train: a tap on it sets them walking there', moved.length === 1 && moved[0].seat === pick.i, JSON.stringify(moved));
    // a few seconds in: up and walking, standing in the aisle inside the car (the view kept for the eye)
    const walking = await page.evaluate(m => { const j = window.__journey; j.jumpTo(m.t + 4); return { pax: j.snapshot().pax }; }, moved[0]);
    await page.evaluate(async () => { for (let i = 0; i < 6; i++) await new Promise(r => requestAnimationFrame(r)); });
    await page.screenshot({ path: join(out, 'walk-train-aisle.png') });
    ok('walk-train: up and walking, inside the car', walking.pax.walking && !walking.pax.seated && walking.pax.where === 'train' && walking.pax.h > 1.5 && Math.abs(walking.pax.v) < 1.3, JSON.stringify(walking.pax));
    // the guard (src/sim/guard.ts): planned again from the move, they come down the aisle to the seat the passenger
    // sits in now, not the one they boarded to, and stand in the aisle beside it to ask (read from the page's guard, its
    // pose a few frames after jumping to when they're there)
    const guard = await page.evaluate(async ({ m, first }) => {
      const j = window.__journey, frames = async () => { for (let i = 0; i < 4; i++) await new Promise(r => requestAnimationFrame(r)); };
      await frames(); const p = j.aboard.plan; if (!p) return { none: true };
      j.jumpTo(p.tReach + 2); await frames();
      return { tReach: p.tReach, moveEnd: m.t, uRow: p.uRow, pose: j.aboard.guardPose(), now: j.seatNow(), first };
    }, { m: moved[0], first });
    ok('walk-train: the guard comes to the seat they sit in now', !guard.none && guard.pose.phase === 'asking' && guard.pose.visible && guard.now.i === pick.i
      && Math.abs(guard.pose.u - guard.now.u) < 1 && Math.abs(guard.pose.u - guard.first.u) > 1.5, JSON.stringify(guard));
    // on over the viaduct (the walk takes seconds; the timeline is the journey's, so jumped to, not waited for)
    // (the train's middle halfway along the viaduct: its chainage from the line's named features, the time from it)
    await page.evaluate(() => {
      const j = window.__journey, st = window.__view.strip, m = st.marks().find(x => /stockport viaduct/i.test(x.name));
      j.jumpTo(st.timeAt(m && m.from !== undefined ? (m.from + m.to) / 2 : m.s)); j.look(-78, -3);
    });
    await page.evaluate(async () => { let calm = 0; for (let i = 0; i < 240 && calm < 3; i++) { await new Promise(r => setTimeout(r, 500)); calm = (window.__view.stats().world?.pending ?? 0) === 0 ? calm + 1 : 0; } });
    const at = await page.evaluate(() => {
      const j = window.__journey, s = j.snapshot(), now = j.seatNow();
      return { phase: s.phase, pax: s.pax, seat: now, feature: s.feature, caption: s.caption, cam: window.__view.camera() };
    });
    ok('walk-train: over the viaduct, sat in the new seat by the right window', at.pax.seated && at.pax.where === 'train' && at.seat.i === pick.i && at.pax.v > 0.6, JSON.stringify({ phase: at.phase, pax: at.pax, seat: at.seat.i }));
    await page.screenshot({ path: join(out, 'walk-train-viaduct.png') });
    // the Stand button: up into the aisle; then Sit: down in the nearest free seat (the HUD's, src/ui/hud.ts)
    const press = async () => { await page.evaluate(async () => { for (let i = 0; i < 4; i++) await new Promise(r => requestAnimationFrame(r)); }); await page.locator('button[data-stand]').click(); };
    await press();
    const up = await page.evaluate(() => { const j = window.__journey, m = j.moved(), last = m[m.length - 1]; j.jumpTo(last.t + 8); return { last, pax: j.snapshot().pax, label: document.querySelector('button[data-stand]')?.textContent }; });
    ok('walk-train: Stand gets them up into the aisle', 'spot' in up.last && !up.pax.seated && up.pax.h > 1.5, JSON.stringify(up));
    await press();
    const down = await page.evaluate(() => { const j = window.__journey, m = j.moved(), last = m[m.length - 1]; j.jumpTo(last.t + 12); return { last, pax: j.snapshot().pax }; });
    ok('walk-train: Sit puts them in the nearest free seat', 'seat' in down.last && down.pax.seated, JSON.stringify(down));
    ok('walk-train: no errors', !errs.length, errs.slice(0, 2).join(' | '));
  } finally { await ctx.close(); }
}
