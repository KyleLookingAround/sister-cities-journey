// Looking round: on a desktop, a mouse drag turns the view and it glides on after release, the turn stops at the seat's
// limits, the wheel zooms within limits, the arrow keys, C and V work, the HUD's Window and Ahead buttons swing the
// view, the outside view orbits and zooms and free look keeps the camera where it is while the train drives on, a
// drag that starts on the HUD never turns the camera, and the page never scrolls. On a phone, a pinch zooms, a
// double-tap swings between the window and ahead, tilt adds to the look, and the settings offer the sensitivity, the
// vertical invert and the tilt.
// Covers: @page src/render/view/camera.ts src/render/view/outside.ts src/render/view/look.ts src/ui/hud.ts src/ui/sheets.ts src/app/prefs.ts src/ui/styles/ride.css
export default async function ({ open, ok, side }) {
  // a click that waits for nothing: Playwright's own click waits for the page to be "stable" over several frames, which
  // a software-rendered page under load may never be in time for. It still checks the button is what's under its middle.
  const press = (page, sel) => page.evaluate(sel => {
    const b = document.querySelector(sel), r = b.getBoundingClientRect(), top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    const hit = !!top && b.contains(top); b.click(); return hit;
  }, sel);
  // The page runs on frame time (steady): a frame counts for 40 ms however long it really takes, so on a loaded machine
  // a wait of "1.5 s" is waited out in frames, not in real time, and an ease finishes when it should.
  const frames = page => async ms => { const t = await page.evaluate(() => window.__frameT ?? 0); await page.waitForFunction(t => (window.__frameT ?? 0) >= t, t + ms, { timeout: 120000 }).catch(() => {}); };
  const until = page => (expr, timeout = 90000) => page.waitForFunction(`(() => { const e = window.__journey.eyes; return ${expr}; })()`, null, { timeout }).catch(() => {});
  await side(
    async () => {
      const { ctx, page, errs } = await open({ width: 1280, height: 800 }, { seed: 1, steady: 200 });
      const fr = frames(page), till = until(page);
      try {
        await page.evaluate(() => { const j = window.__journey; j.begin(false); j.pause(true); j.jumpToEvent('call:heaton-chapel', -70); });
        await page.waitForFunction(() => window.__journey.phase === 'seated', null, { timeout: 20000 }).catch(() => {});
        await fr(1600);   // the ease to the seat's natural look
        const get = (what) => page.evaluate(w => window.__journey.eyes[w](), what);
        const move = async (x0, y0, x1, y1, n = 8, hold = 16) => {
          await page.mouse.move(x0, y0); await page.mouse.down();
          for (let i = 1; i <= n; i++) { await page.mouse.move(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n); await page.waitForTimeout(hold); }
        };
        // drag turns the view
        const y0 = (await get('look')).yaw;
        await move(700, 400, 500, 400, 8, 40); await page.mouse.up();
        const y1 = (await get('look')).yaw;
        ok('camera: a drag turns the view', Math.abs(y1 - y0) > 5, `${y0.toFixed(1)} -> ${y1.toFixed(1)}`);
        // inertia: a quick flick keeps turning after release
        await fr(1000);
        // the whole flick runs inside the page on real timers, so a slow round trip can't make the finger "wait" before it lifts, or the speed depend on how busy the page is
        const gl = await page.evaluate(() => {
          const c = document.querySelector('canvas'), P = (type, x) => c.dispatchEvent(new PointerEvent(type, { pointerId: 7, clientX: x, clientY: 400, bubbles: true, pointerType: 'mouse', isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1 }));
          P('pointerdown', 900); for (let i = 1; i <= 8; i++) P('pointermove', 900 - i * 40);   // all within a few ms: a fast flick, however slow the page
          P('pointerup', 580); return window.__journey.eyes.gliding();
        });
        const a = (await get('look')).yaw;
        await fr(400);
        const b = (await get('look')).yaw;
        await till('!e.gliding()');
        ok('camera: a flick glides on after release and then stops', gl && Math.abs(b - a) > 0.5 && !(await get('gliding')), `${a.toFixed(1)} ${b.toFixed(1)} gliding ${gl}`);
        // the seat's limits hold, however hard the drag: the drags made inside the page, all at once, as the flick is (a
        // real mouse's 70 events each waited on the software-rendered page, 12 minutes of the runner's 24, 18 December;
        // the first drag above keeps the real mouse's path covered)
        const drags = (x0, y0, x1, y1, times) => page.evaluate(([x0, y0, x1, y1, times]) => {
          const c = document.querySelector('canvas'), P = (type, x, y) => c.dispatchEvent(new PointerEvent(type, { pointerId: 9, clientX: x, clientY: y, bubbles: true, pointerType: 'mouse', isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1 }));
          for (let k = 0; k < times; k++) { P('pointerdown', x0, y0); for (let i = 1; i <= 6; i++) P('pointermove', x0 + (x1 - x0) * i / 6, y0 + (y1 - y0) * i / 6); P('pointerup', x1, y1); }
        }, [x0, y0, x1, y1, times]);
        await drags(300, 400, 1200, 400, 6);
        await till('!e.gliding()'); await fr(400);
        const lim = await get('limits'), yl = (await get('look')).yaw;
        ok('camera: the turn stops at the seat\'s limits', yl <= lim.yawMax + 0.5 && yl >= lim.yawMin - 0.5 && lim.yawMax < 160 && lim.yawMin > -160, `${yl.toFixed(1)} in ${lim.yawMin.toFixed(0)}..${lim.yawMax.toFixed(0)}`);
        await drags(600, 100, 600, 700, 4);
        await till('!e.gliding()'); await fr(400);
        const pl = await get('limits'), pp = (await get('look')).pitch;
        ok('camera: looking up and down stops at the limits', pp <= pl.pitchMax + 0.5 && pp >= pl.pitchMin - 0.5, `${pp.toFixed(1)} in ${pl.pitchMin.toFixed(0)}..${pl.pitchMax.toFixed(0)}`);
        // wheel zoom
        const f0 = await get('fov');
        await page.mouse.move(640, 400); await page.mouse.wheel(0, -400); await fr(900);
        const f1 = await get('fov');
        await page.mouse.wheel(0, -4000); await fr(900); const f2 = await get('fov');
        await page.mouse.wheel(0, 8000); await fr(900); const f3 = await get('fov');
        ok('camera: the wheel zooms the field of view, within limits', f1 < f0 && f2 >= 29.9 && f2 <= f1 && f3 > f2 && f3 <= 85.1, `${f0.toFixed(0)} ${f1.toFixed(0)} ${f2.toFixed(0)} ${f3.toFixed(0)}`);
        // keys: arrows look, C swings between window and ahead
        const k0 = (await get('look')).yaw;
        await page.keyboard.down('ArrowRight'); await fr(500); await page.keyboard.up('ArrowRight');
        const k1 = (await get('look')).yaw;
        ok('camera: the arrow keys look round', Math.abs(k1 - k0) > 3 || Math.abs(k1 - lim.yawMin) < 2 || Math.abs(k1 - lim.yawMax) < 2, `${k0.toFixed(1)} -> ${k1.toFixed(1)}`);
        await page.keyboard.press('KeyC'); await fr(1000);
        const c1 = await get('look'); await page.keyboard.press('KeyC'); await fr(1000); const c2 = await get('look');
        ok('camera: C swings between the window and ahead', Math.abs(c1.yaw - c2.yaw) > 40 && (Math.abs(c1.yaw) < 3 || Math.abs(c2.yaw) < 3), `${c1.yaw.toFixed(0)} ${c2.yaw.toFixed(0)}`);
        ok('camera: no errors on the page while looking round', !errs.length, errs.slice(0, 2).join(' | '));
      } finally { await ctx.close(); }
    },
    // (the desktop's second page, from the same seat: the HUD and the outside view, side by side with the first)
    async () => {
      const { ctx, page, errs } = await open({ width: 1280, height: 800 }, { seed: 1, steady: 200 });
      const fr = frames(page);
      try {
        await page.evaluate(() => { const j = window.__journey; j.begin(false); j.pause(true); j.jumpToEvent('call:heaton-chapel', -70); });
        await page.waitForFunction(() => window.__journey.phase === 'seated', null, { timeout: 20000 }).catch(() => {});
        await fr(1600);   // the ease to the seat's natural look
        const get = (what) => page.evaluate(w => window.__journey.eyes[w](), what);
        const move = async (x0, y0, x1, y1, n = 8, hold = 16) => {
          await page.mouse.move(x0, y0); await page.mouse.down();
          for (let i = 1; i <= n; i++) { await page.mouse.move(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n); await page.waitForTimeout(hold); }
        };
        // HUD buttons
        const h1 = await press(page, '.looks [data-look="forward"]'); await fr(1000);
        const hf = (await get('look')).yaw;
        const h2 = await press(page, '.looks [data-look="window"]'); await fr(1000);
        const hw = (await get('look')).yaw;
        ok('camera: the Window and Ahead buttons swing the view', h1 && h2 && Math.abs(hf) < 3 && Math.abs(hw) > 50, `${hf.toFixed(0)} ${hw.toFixed(0)}`);
        // a drag that starts on the HUD never turns the camera; one that starts on the canvas keeps going across the HUD
        const m0 = await get('moves'), s0 = await page.locator('.controls').boundingBox();
        await move(s0.x + 20, s0.y + 10, s0.x + 20, s0.y - 200, 6, 10); await page.mouse.up();
        ok('camera: a drag that starts on the HUD does not turn the camera', (await get('moves')) === m0);
        const s1 = await page.locator('.controls').boundingBox();
        await move(400, 300, 400, s1.y + 10, 8, 10); const m1 = await get('moves'); await page.mouse.up();
        ok('camera: a drag from the canvas keeps working across the HUD', m1 > m0);
        // the outside view: V, orbit, zoom, free look
        await page.keyboard.press('KeyV'); await fr(1600);
        const o0 = await get('orbit');
        await move(700, 400, 500, 450, 6, 30); await page.mouse.up(); await fr(600);
        const o1 = await get('orbit');
        ok('camera: V goes outside and a drag orbits', o0.on && Math.abs(o1.rel - o0.rel) > 5, `${o0.rel.toFixed(0)} -> ${o1.rel.toFixed(0)}`);
        await page.mouse.move(900, 300); await page.mouse.wheel(0, -500); await fr(800);
        const o2 = await get('orbit');
        ok('camera: the wheel zooms the orbit, within limits', o2.dist < o1.dist && o2.dist >= 14.9, `${o1.dist.toFixed(0)} -> ${o2.dist.toFixed(0)}`);
        await page.evaluate(() => { const j = window.__journey; j.jumpToEvent('call:heaton-chapel', 20); j.setRate(16); j.pause(false); });
        await fr(1000);
        const followA = (await get('orbit')).focus; await fr(1000); const followB = (await get('orbit')).focus;
        await page.keyboard.press('KeyF'); await fr(500);
        const fr1 = (await get('orbit')); await fr(2500); const fr2 = (await get('orbit'));
        const d = (p, q) => Math.hypot(p[0] - q[0], p[2] - q[2]);
        ok('camera: following keeps up with the train, free look stays put', fr1.free && d(followA, followB) > 10 && d(fr1.focus, fr2.focus) < 0.5, `follow ${d(followA, followB).toFixed(0)} m, free ${d(fr1.focus, fr2.focus).toFixed(2)} m`);
        await page.evaluate(() => window.__journey.pause(true));
        await page.keyboard.press('KeyV'); await fr(500);
        ok('camera: the page never scrolled', await page.evaluate(() => scrollX === 0 && scrollY === 0 && document.documentElement.scrollHeight <= innerHeight + 1));
        ok('camera: no errors on the page', !errs.length, errs.slice(0, 2).join(' | '));
      } finally { await ctx.close(); }
    },
    async () => {
      const { ctx, page, errs } = await open({ width: 390, height: 844 }, { seed: 1, touch: true, steady: 200 });
      const fr = frames(page), till = until(page);
      try {
        await page.evaluate(() => { const j = window.__journey; j.begin(false); j.pause(true); j.jumpToEvent('call:heaton-chapel', -70); });
        await page.waitForFunction(() => window.__journey.phase === 'seated', null, { timeout: 20000 }).catch(() => {});
        await fr(1600);
        const get = (what) => page.evaluate(w => window.__journey.eyes[w](), what);
        const fire = (type, id, x, y) => page.evaluate(([type, id, x, y]) => {
          const c = document.querySelector('canvas');
          c.dispatchEvent(new PointerEvent(type, { pointerId: id, clientX: x, clientY: y, bubbles: true, pointerType: 'touch', isPrimary: id === 1, button: 0 }));
        }, [type, id, x, y]);
        // a pinch zooms
        const z0 = await get('zoomWanted');
        await fire('pointerdown', 1, 150, 400); await fire('pointerdown', 2, 240, 400);
        for (let i = 1; i <= 6; i++) { await fire('pointermove', 1, 150 - i * 12, 400); await fire('pointermove', 2, 240 + i * 12, 400); }
        await fire('pointerup', 1, 78, 400); await fire('pointerup', 2, 312, 400);
        await fr(800);
        const z1 = await get('zoomWanted');
        ok('camera: a pinch zooms in', z1 > z0 * 1.5 && (await get('fov')) < 55, `${z0.toFixed(2)} -> ${z1.toFixed(2)}`);
        // a double-tap swings between the window and ahead
        await page.evaluate(() => window.__journey.eyes.preset('forward')); await fr(1000);
        const dt0 = (await get('seen')).doubleTaps, l0 = (await get('look')).yaw;
        await page.evaluate(() => {   // both taps at once, so a slow page can't make the second too late to count
          const c = document.querySelector('canvas'), P = (type, x, y) => c.dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX: x, clientY: y, bubbles: true, pointerType: 'touch', isPrimary: true, button: 0 }));
          P('pointerdown', 200, 420); P('pointerup', 200, 420); P('pointerdown', 203, 421); P('pointerup', 203, 421);
        });
        await fr(1000);
        const l1 = (await get('look')).yaw;
        ok('camera: a double-tap swings from ahead to the window', (await get('seen')).doubleTaps === dt0 + 1 && Math.abs(l1 - l0) > 50, `${l0.toFixed(0)} -> ${l1.toFixed(0)}`);
        // a swipe across a 390 px phone turns a sensible amount
        const s0 = (await get('look')).yaw;
        await page.evaluate(() => window.__journey.eyes.preset('forward')); await fr(1000);
        const a0 = (await get('look')).yaw;
        await fire('pointerdown', 1, 350, 300); for (let i = 1; i <= 6; i++) { await fire('pointermove', 1, 350 - i * 50, 300); await page.waitForTimeout(40); }
        const a1 = (await get('look')).yaw; await fire('pointerup', 1, 50, 300);
        ok('camera: a swipe across a phone turns it a good way', Math.abs(a1 - a0) > 50 && Math.abs(a1 - a0) < 175, `${s0.toFixed(0)}: ${a0.toFixed(0)} -> ${a1.toFixed(0)}`);
        await till('!e.gliding()'); await fr(400);
        // tilt adds to the look
        await page.evaluate(() => window.__journey.eyes.preset('forward')); await fr(1000);
        await page.evaluate(() => window.__journey.eyes.tilt(0, 90, 0)); await fr(300);
        const t0 = await get('aim'); await page.evaluate(() => window.__journey.eyes.tilt(25, 90, 0)); await fr(900);
        const t1 = await get('aim'), base = (await get('look')).yaw;
        const turned = Math.acos(Math.max(-1, Math.min(1, t0[0] * t1[0] + t0[1] * t1[1] + t0[2] * t1[2]))) * 180 / Math.PI;
        ok('camera: turning the phone adds to where you look', turned > 12 && Math.abs(base) < 3, `${turned.toFixed(0)} degrees`);
        // settings
        await press(page, '.tools [aria-label="Settings"]'); await fr(400);
        const rows = await page.evaluate(() => ({ sens: !!document.querySelector('.sheet input[aria-label="Look sensitivity"]'), inv: !!document.querySelector('.sheet input[aria-label="Invert vertical look"]'), gyro: !!document.querySelector('.sheet input[aria-label="Look by moving the phone"]') }));
        ok('camera: the settings offer sensitivity, invert and tilt', rows.sens && rows.inv && rows.gyro, JSON.stringify(rows));
        await page.evaluate(() => { const i = document.querySelector('.sheet input[aria-label="Look sensitivity"]'); i.value = '2'; i.dispatchEvent(new Event('input', { bubbles: true })); const v = document.querySelector('.sheet input[aria-label="Invert vertical look"]'); v.click(); });
        const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('twin-towns-prefs-v1')));
        ok('camera: sensitivity and invert are kept', saved.lookSens === 2 && saved.lookInvert === true && saved.gyro === false, JSON.stringify([saved.lookSens, saved.lookInvert, saved.gyro]));
        await page.keyboard.press('Escape');
        ok('camera: the page never scrolled', await page.evaluate(() => scrollX === 0 && scrollY === 0));
        ok('camera: no errors on the phone', !errs.length, errs.slice(0, 2).join(' | '));
      } finally { await ctx.close(); }
    },
  );
}
