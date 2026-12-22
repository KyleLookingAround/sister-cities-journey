// Walk the train, slice 1 (docs/decisions/ADR-2026-12-18-walk-the-train.md, "your own car"), its done-when: on
// Stockport to Piccadilly, on a phone, the passenger seated in an aisle seat on the left gets up at a tap on a free window
// seat on the right of their car, walks there, and sits by that window as the train crosses Stockport Viaduct, looking
// out over it (the train's middle halfway along it, from the line's named features); then the Stand button gets them up into
// the aisle and Sit puts them in the nearest free seat. The tap is a real touch on the canvas where the seat is drawn (window.__journey.seatOnScreen), not a
// call; what follows is read from the journey (seated, its seat, where they are) and from the camera (beside the right
// side's glass, facing out of it), and the view from the window is kept in build/check/ for the eye. Seeded: the same
// seed gives the same crowd, the same free seats and the same walk. And the guard comes to the seat they sit in now:
// planned again from the move, beside the new seat, not the one they boarded to.
// Then slice 2, through the train: on a Pendolino, from coach F to the rear cab door's window by the formation strip
// (within half a metre of the model's own door),
// through the gangways; and on two coupled 385s, the join on the strip and no way across it. And on the Caledonian Sleeper
// at Crewe at night, Stand takes them out of the berth by its room's door into the corridor, looking out of its glass at the platform.
// Covers: src/page/walk-train.ts src/sim/inside.ts src/sim/units.ts src/render/traffic/train.ts src/sim/journey.ts src/sim/guard.ts src/ui/aboard.ts src/page/carriage.ts src/render/view/camera.ts src/ui/hud.ts src/page/hud-words.ts src/render/traffic/unit-model.ts
import { join } from 'node:path';

export default async function ({ open, ok, out, side, slow = 1 }) {
  await side(async () => {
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
    // (a tap is short: on a slow machine running pages side by side, one can take longer than a tap may, so a second)
    await page.touchscreen.tap(pick.at.x, pick.at.y);
    if (!(await page.evaluate(() => window.__journey.moved().length))) await page.touchscreen.tap(pick.at.x, pick.at.y);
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
      && Math.abs(guard.pose.u - guard.now.u) < 1 && Math.abs(guard.pose.u - guard.now.u) < Math.abs(guard.pose.u - guard.first.u) - 0.5, JSON.stringify(guard));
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
  }, async () => {
    // slice 2, through the train: on a Pendolino from Stockport, stood up in coach F (the sixth of eleven from the rear,
    // the passenger's), the formation strip's Rear walks them through the gangways of five coaches to the rear cab
    // door, facing its window, the line running away behind seen through the cab (the view kept for the eye)
    const { ctx, page, errs } = await open({ width: 390, height: 844 }, { seed: 1, touch: true });
    try {
      await ctx.addInitScript(k => { localStorage.setItem(k, JSON.stringify({ hintSeen: true, autoHide: false })); window.__from = 'stockport'; window.__to = 'piccadilly'; window.__weather = 'clear'; }, 'twin-towns-prefs-v1');
      await page.goto(`${page.url().split('?')[0]}?from=stockport&to=piccadilly&at=10:30`);
      await page.waitForSelector('html[data-sim="ready"]', { timeout: 180000 * slow });
      await page.evaluate(() => window.__view.ready);
      const run = await page.evaluate(() => { const j = window.__journey; const r = j.runs().find(x => /avanti/.test(x.id) && !x.cancelled); if (r) j.choose(r.id); return r?.id ?? null; });
      ok('walk-train: a Pendolino from Stockport', !!run, String(run));
      if (!run) return;
      await page.waitForFunction(() => !!window.__view.model?.(), null, { timeout: 120000 * slow }).catch(() => {});
      await page.evaluate(() => { const j = window.__journey; j.begin(false); j.pause(true); j.jumpToEvent('board', 20); });
      await page.evaluate(async () => { for (let i = 0; i < 6; i++) await new Promise(r => requestAnimationFrame(r)); });
      const start = await page.evaluate(() => ({ car: window.__journey.carNow(), unit: window.__journey.unit }));
      ok('walk-train: in coach F of eleven', start.car === 5, JSON.stringify(start));
      await page.locator('button[data-stand]').click();
      await page.evaluate(() => { const j = window.__journey, m = j.moved(); j.jumpTo(m[m.length - 1].t + 6); });
      await page.evaluate(async () => { for (let i = 0; i < 4; i++) await new Promise(r => requestAnimationFrame(r)); await new Promise(r => setTimeout(r, 1100)); });
      const strip = await page.evaluate(() => [...document.querySelectorAll('.strip button')].map(b => ({ car: b.dataset.car, end: b.dataset.end, off: b.disabled, here: b.getAttribute('aria-current') === 'true' })));
      ok('walk-train: standing, the strip shows the eleven coaches, theirs lit, and the two ends', !!strip && strip.filter(b => b.car !== undefined).length === 11 && strip.find(b => b.here)?.car === '5' && strip.filter(b => b.end).length === 2, JSON.stringify(strip));
      await page.locator('.strip button[data-end="-1"]').click();
      const m = await page.evaluate(() => window.__journey.moved());
      const last = m[m.length - 1];
      ok('walk-train: Rear sets them walking to the rear cab door', !!last && last.car === 0 && 'spot' in last, JSON.stringify(m));
      // half way: in a coach between, in its aisle; then there, facing back, in the rear coach
      const mid = await page.evaluate(t => { const j = window.__journey; j.jumpTo(t); return { car: j.carNow(), pax: j.snapshot().pax }; }, last.t + 30);
      ok('walk-train: on the way, walking through the coaches between', mid.pax.walking && mid.pax.where === 'train' && Math.abs(mid.pax.u) > 30, JSON.stringify(mid));
      await page.evaluate(t => window.__journey.jumpTo(t), last.t + 150);
      await page.evaluate(async () => { let calm = 0; for (let i = 0; i < 240 && calm < 3; i++) { await new Promise(r => setTimeout(r, 500)); calm = (window.__view.stats().world?.pending ?? 0) === 0 ? calm + 1 : 0; } });
      const at = await page.evaluate(() => { const j = window.__journey, p = j.snapshot().pax, w = window.__view.where(); return { car: j.carNow(), pax: p, cam: w.cam, carAt: w.car }; });
      ok('walk-train: at the rear cab door, standing, facing back along the line', at.car === 0 && !at.pax.walking && !at.pax.seated && Math.abs(Math.abs(at.pax.yaw) - Math.PI) < 0.01 && at.pax.u < -120, JSON.stringify(at.pax));
      // the end spot stands at the model's own cab door (src/data/models.json, written as the model is built), not where
      // the sim's default cab would end
      const door = await page.evaluate(() => ({ door: window.__view.cabDoor(0), u: window.__journey.snapshot().pax.u }));
      ok('walk-train: the rear spot stands within 0.5 m of the model\'s cab door', door.door !== null && Math.abs(door.u - door.door) < 0.5 && door.u > door.door, JSON.stringify(door));
      await page.screenshot({ path: join(out, 'walk-train-rear-window.png') });
      ok('walk-train: no errors on the Pendolino', !errs.length, errs.slice(0, 2).join(' | '));
    } finally { await ctx.close(); }
  }, async () => {
    // and on two coupled units (a ScotRail 385 of seven coaches, a four and a three, from Linlithgow): the strip shows
    // the join, the other unit's coaches can't be walked to, and no walk is laid across it
    const { ctx, page, errs } = await open({ width: 390, height: 844 }, { seed: 1, touch: true });
    try {
      await ctx.addInitScript(k => { localStorage.setItem(k, JSON.stringify({ hintSeen: true, autoHide: false })); window.__weather = 'clear'; }, 'twin-towns-prefs-v1');
      let found = null;
      for (const at of ['08:00', '12:00', '17:00']) {
        await page.goto(`${page.url().split('?')[0]}?from=linlithgow&to=edinburgh-waverley&at=${at}`);
        await page.waitForSelector('html[data-sim="ready"]', { timeout: 180000 * slow });
        await page.evaluate(() => window.__view.ready);
        found = await page.evaluate(() => {
          const j = window.__journey;
          for (const r of j.runs()) { if (r.cancelled) continue; j.choose(r.id); if (j.formation().length > 1) return r.id; }
          return null;
        });
        if (found) break;
      }
      ok('walk-train: a train of two coupled units', !!found, String(found));
      if (!found) return;
      await page.evaluate(() => { const j = window.__journey; j.begin(false); j.pause(true); j.jumpToEvent('board', 20); });
      await page.evaluate(async () => { for (let i = 0; i < 6; i++) await new Promise(r => requestAnimationFrame(r)); });
      await page.locator('button[data-stand]').click();
      await page.evaluate(() => { const j = window.__journey, m = j.moved(); j.jumpTo(m[m.length - 1].t + 6); });
      await page.evaluate(async () => { for (let i = 0; i < 4; i++) await new Promise(r => requestAnimationFrame(r)); await new Promise(r => setTimeout(r, 1100)); });
      const r = await page.evaluate(() => {
        const j = window.__journey, units = j.formation(), here = j.carNow();
        let lo = 0; const range = units.map(n => { const a = lo; lo += n; return [a, lo]; }), mine = range.findIndex(([a, b]) => here >= a && here < b);
        const other = range[mine === 0 ? 1 : 0], free = j.freeSeats(other[0]), cells = [...document.querySelectorAll('.strip button[data-car]')];
        return { units, here, joins: document.querySelectorAll('.strip .join').length, otherOff: cells.filter(b => { const k = Number(b.dataset.car); return k >= other[0] && k < other[1]; }).every(b => b.disabled),
          refused: free.length ? !j.moveTo({ car: other[0], seat: free[0].i }) : null, moves: j.moved().length };
      });
      ok('walk-train: two units, the join shown, the other unit\'s coaches not to be walked to', r.units.length === 2 && r.joins === 1 && r.otherOff && r.refused === true, JSON.stringify(r));
      ok('walk-train: no errors on the coupled units', !errs.length, errs.slice(0, 2).join(' | '));
    } finally { await ctx.close(); }
  }, async () => {
    // and on a sleeper at night: the Caledonian from London Euston (23:00) at Crewe, its platform on the corridor's
    // side; from the berth, Stand takes them out of the room by its door into the corridor, and from there they look
    // out of the corridor's glass at the platform they stand at (the view kept for the eye)
    const { ctx, page, errs } = await open({ width: 844, height: 390 }, { seed: 1, touch: true });
    try {
      await ctx.addInitScript(k => { localStorage.setItem(k, JSON.stringify({ hintSeen: true, autoHide: false })); window.__weather = 'clear'; }, 'twin-towns-prefs-v1');
      await page.goto(`${page.url().split('?')[0]}?from=london-euston&to=fort-william&at=23:00`);
      await page.waitForSelector('html[data-sim="ready"]', { timeout: 180000 * slow });
      await page.evaluate(() => window.__view.ready);
      const run = await page.evaluate(() => { const j = window.__journey; const r = j.runs().find(x => /caledonian/.test(x.id) && !x.cancelled); if (r) j.choose(r.id); return r?.id ?? null; });
      ok('walk-train: the Caledonian Sleeper from Euston', !!run, String(run));
      if (!run) return;
      const call = await page.evaluate(() => { const j = window.__journey; j.begin(false); j.pause(true); j.jumpToEvent('call:crewe', 20); return { stop: j.stops().find(s => s.id === 'crewe'), seat: j.seatNow(), unit: j.unit }; });
      ok('walk-train: in a berth at Crewe, its platform on the corridor\'s side', !!call.stop && call.seat.v > 0 && call.stop.side === 'left', JSON.stringify(call));
      await page.evaluate(async () => { for (let i = 0; i < 6; i++) await new Promise(r => requestAnimationFrame(r)); });
      // (the Stand button shows once the panels' words are refreshed, on their timer: a long journey's page can be slow to)
      await page.locator('button[data-stand]').waitFor({ state: 'visible', timeout: 180000 * slow });
      await page.locator('button[data-stand]').click();
      const up = await page.evaluate(() => { const j = window.__journey, m = j.moved(), last = m[m.length - 1]; j.jumpTo(last.t + 10); return { last, pax: j.snapshot().pax, place: j.placeNow() }; });
      ok('walk-train: Stand takes them out of the berth into the corridor', 'spot' in up.last && !up.pax.seated && !up.pax.walking && up.pax.v < -0.7 && up.pax.v > -1.2, JSON.stringify(up));
      // facing the platform's side (the look is from the way they face: positive left), then the rooms' wall behind
      // them: how busy the middle of the view is (the spread of its brightness) tells the glass and the platform past it
      // from a wall
      const calm = () => page.evaluate(async () => { let c = 0; for (let i = 0; i < 240 && c < 3; i++) { await new Promise(r => setTimeout(r, 500)); c = (window.__view.stats().world?.pending ?? 0) === 0 ? c + 1 : 0; } });
      const busy = shot => page.evaluate(async b64 => {
        const img = await new Promise(r => { const i = new Image(); i.onload = () => r(i); i.src = 'data:image/png;base64,' + b64; });
        const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
        const d = g.getImageData(Math.round(img.width * 0.35), Math.round(img.height * 0.3), Math.round(img.width * 0.3), Math.round(img.height * 0.4)).data;
        let a = 0, a2 = 0; const n = d.length / 4;
        for (let q = 0; q < d.length; q += 4) { const y = 0.2126 * d[q] + 0.7152 * d[q + 1] + 0.0722 * d[q + 2]; a += y; a2 += y * y; }
        return Math.round(Math.sqrt(Math.max(0, a2 / n - (a / n) ** 2)) * 10) / 10;
      }, shot.toString('base64'));
      const lookAcross = dir => page.evaluate(d => { const j = window.__journey, p = j.snapshot().pax; j.look((d * Math.PI / 2 - p.yaw) * 180 / Math.PI, -4); }, dir);
      await lookAcross(1); await calm();
      const night = await page.evaluate(() => { const j = window.__journey, s = j.snapshot(), st = j.stops()[s.at]; return { stop: st?.id ?? null, v: s.v, doorSide: s.doorSide, hour: Math.floor((s.clock % 86400) / 3600), pax: s.pax }; });
      const out1 = await page.screenshot({ path: join(out, 'walk-train-sleeper-corridor.png') });
      await lookAcross(-1); await calm();
      const wall = await page.screenshot();
      const seen = { out: await busy(out1), wall: await busy(wall) };
      ok('walk-train: at night, in the corridor at Crewe, the train stood at the platform', night.stop === 'crewe' && night.v === 0 && night.doorSide === 'left' && (night.hour < 5 || night.hour >= 22), JSON.stringify(night));
      ok('walk-train: out of the corridor\'s glass to the platform, not a wall', seen.out > 12 && seen.out > 2 * seen.wall, JSON.stringify(seen));
      ok('walk-train: no errors on the sleeper', !errs.length, errs.slice(0, 2).join(' | '));
    } finally { await ctx.close(); }
  });
}
