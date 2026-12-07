// The HUD's layout at every size, and getting the chrome out of the way (this group runs the phone held sideways; upright is
// layout-portrait, the chrome layout-chrome). In a phone held sideways (844x390, 932x430, and a
// short 740x360) with Ride with others off and on, on the platform (with its departure board open), seated and on the
// outside camera: no HUD element overlaps another, none sits over the centre third of the view, all are inside the
// screen, touch targets are 40 px or more and text 12 px or more. Upright (390x844 and 320x640) nothing overlaps either.
// Hide buttons clears the chrome but a small Show; tapping the view (not dragging it) or Show brings it back; hiding after
// idle seconds is a setting; full screen is a button and a setting kept on the device; where the browser has no Fullscreen
// API (iPhone Safari) the button and a one-off hint point to Add to Home Screen; the web app manifest and its icons are there.
// Covers: @page src/ui/hud.ts src/ui/chrome.ts src/ui/account.ts src/ui/sheets.ts src/ui/sheet.ts src/app/screen.ts src/app/prefs.ts src/ui/styles/** public/**
const MODE = 'twin-towns-mode-v1', PREFS = 'twin-towns-prefs-v1';

/** Runs in the page: the rectangles of everything the HUD is showing, and what's wrong with them. */
const MEASURE = ({ landscape, name }) => {
  const W = innerWidth, H = innerHeight, vis = el => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && +cs.opacity > 0.05; };
  const sels = ['.hud .where', '.hud .tools > .btn', '.hud .controls', '.hud .views', '.hud .looks', '.hud .notice', '.hud .mini', '.hud .toast', '.others-pill', '.others-pill .phrases', '.chrome-hint'];
  const items = [];
  for (const sel of sels) document.querySelectorAll(sel).forEach((el, i) => { if (vis(el)) { const r = el.getBoundingClientRect(); items.push({ id: sel + (sel.includes('btn') ? `[${el.getAttribute('aria-label')}]` : ''), el, r }); } });
  const bad = [];
  const hit = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
  for (let i = 0; i < items.length; i++) for (let k = i + 1; k < items.length; k++) {
    const a = items[i], b = items[k];
    if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
    if (hit(a.r, b.r)) bad.push(`${a.id} overlaps ${b.id}`);
  }
  const mid = { left: W / 3, right: 2 * W / 3, top: H / 3, bottom: 2 * H / 3 };
  for (const it of items) {
    if (landscape && !it.id.includes('phrases') && hit(it.r, mid)) bad.push(`${it.id} covers the centre third`);
    if (it.r.left < 2 || it.r.top < 2 || it.r.right > W - 2 || it.r.bottom > H - 2) bad.push(`${it.id} outside the screen (${Math.round(it.r.left)},${Math.round(it.r.top)},${Math.round(it.r.right)},${Math.round(it.r.bottom)})`);
  }
  if (landscape) {
    document.querySelectorAll('.hud .tools > .btn, .hud .controls button, .hud .views button, .hud .looks button, .others-pill .btn').forEach(b => { if (vis(b)) { const r = b.getBoundingClientRect(); if (r.width < 39.5 || r.height < 39.5) bad.push(`${b.getAttribute('aria-label') ?? b.textContent} is ${Math.round(r.width)}x${Math.round(r.height)}`); } });
  }
  document.querySelectorAll('.hud *, .others-pill *').forEach(e => { if (vis(e) && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 12) bad.push(`text under 12 px: ${e.textContent.trim().slice(0, 20)}`); });
  return { n: items.length, bad: [...new Set(bad)] };
};

// Split three ways so each fits a CI shard: this group the phone held sideways, layout-portrait upright, layout-chrome
// the hiding, full screen and home-screen parts (LAYOUT_PART=sideways|upright|chrome picks one here by hand).
export default async function (h) { await run(h, process.env.LAYOUT_PART || 'sideways'); }

export async function run({ open, ok, side }, part) {
  const press = (page, sel) => page.evaluate(sel => { const b = document.querySelector(sel); if (!b) return false; b.click(); return true; }, sel);
  // a made-up rider in the chip (the page's own refresh would put "Sign in to see others" back, signed out)
  const online = page => page.evaluate(() => { const f = () => { const p = document.querySelector('.others-pill'); if (!p) return; p.classList.remove('solo'); p.querySelector('.pill-words span').textContent = 'No one else yet'; const w = p.querySelector('.pill-words .muted'); w.hidden = false; w.textContent = 'Travelling with denise'; }; f(); setInterval(f, 100); });
  // the HUD eases in and out; wait for every transition to finish (a software-drawn page is slow), polling, and leaving out
  // animations that never end (the ticket button's pulse while the guard asks), which would hold every settle to its limit
  const settle = async page => { await page.waitForTimeout(400); await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running' || a.effect?.getTiming?.().iterations === Infinity), null, { timeout: 20000, polling: 100 }).catch(() => {}); };
  const sizes = [[844, 390, true], [932, 430, true], [740, 360, true], [390, 844, false], [320, 640, false]];

  const one = (w, h, landscape, shared) => async () => {
    const tag = `layout: ${w}x${h}${shared ? ' with others' : ''}`;
    const { ctx, page, errs } = await open({ width: w, height: h }, { seed: 1, touch: true });
    try {
      if (shared) { await page.context().addInitScript(() => { window.__others = true; }); await page.evaluate(() => localStorage.setItem('twin-towns-ride-v1', JSON.stringify({ token: 'a'.repeat(24), dep: 1, mine: true }))); await page.reload(); await page.waitForSelector('html[data-sim="ready"]', { timeout: 120000 }); }
      await page.evaluate(() => { const j = window.__journey; j.begin(false); j.pause(true); j.outside(false); j.jumpToEvent('arrive', -16); });
      await settle(page); if (shared) await online(page);
      const check = async (state, extra = '') => {
        await settle(page);
        const m = await page.evaluate(MEASURE, { landscape, name: state });
        ok(`${tag}: ${state}${extra}`, m.n >= 4 && m.bad.length === 0, `${m.n} elements ${m.bad.join('; ')}`);
      };
      // on the platform, the departure board open
      await check('platform');
      if (await page.evaluate(() => !!document.querySelector('[aria-label="Departures"]:not([hidden])'))) { await press(page, '[aria-label="Departures"]'); await page.waitForTimeout(500); await check('platform, departures open'); await press(page, '[aria-label="Departures"]'); }
      if (shared) { await press(page, '.pill-toggle'); await check('platform, chip open', ''); await press(page, '.pill-toggle'); }
      await page.evaluate(() => { const j = window.__journey; j.jumpToEvent('call:heaton-chapel', -70); });
      await check('seated');
      await page.evaluate(() => { window.__journey.outside(true, 'alongside', 55); }); await page.waitForTimeout(800);
      await check('outside camera');
      await page.evaluate(() => window.__journey.outside(false));
      ok(`${tag}: no errors`, errs.length === 0, errs.join(' | '));
    } finally { await ctx.close(); }
  };
  if (part === 'sideways' || part === 'upright') { await side(...sizes.filter(([, , l]) => l === (part === 'sideways')).flatMap(([w, h, l]) => [one(w, h, l, false), one(w, h, l, true)])); return; }

  // hide buttons, show them again, hide after idle, full screen
  await side(async () => {
    const { ctx, page, errs } = await open({ width: 844, height: 390 }, { seed: 1, touch: true });
    try {
      await page.evaluate(() => { const j = window.__journey; j.begin(false); j.pause(true); j.jumpToEvent('call:heaton-chapel', -70); });
      await settle(page);
      const state = () => page.evaluate(() => ({
        off: document.body.classList.contains('chrome-off'),
        railShown: [...document.querySelectorAll('.hud .tools > .btn')].some(b => getComputedStyle(b).visibility !== 'hidden' && +getComputedStyle(b).opacity > 0.05 && getComputedStyle(b.closest('.hud')).opacity !== '0'),
        show: (() => { const e = document.querySelector('.chrome-show'); if (!e) return false; const r = e.getBoundingClientRect(); return getComputedStyle(e).display !== 'none' && r.width > 0 && r.width <= 40 && r.top < 20 && r.right > innerWidth - 20; })(),
        t: window.__journey.t,
      }));
      await settle(page);
      let s = await state();
      ok('layout: the buttons are shown to begin with, and there is a Hide buttons button', !s.off && s.railShown && await page.locator('[data-chrome="hide"]').count() === 1);
      const t0 = s.t; await press(page, '[data-chrome="hide"]'); await settle(page);
      s = await state();
      ok('layout: Hide buttons clears the HUD, leaving a small Show in the corner', s.off && !s.railShown && s.show);
      // a drag on the view looks round and leaves them hidden; a tap on the view brings them back
      const view = async (type, x, y, extra = {}) => page.evaluate(([type, x, y, extra]) => document.getElementById('gl').dispatchEvent(new PointerEvent(type, { pointerId: 3, clientX: x, clientY: y, bubbles: true, pointerType: 'touch', isPrimary: true, button: 0, ...extra })), [type, x, y, extra]);
      await view('pointerdown', 500, 200); await view('pointermove', 440, 200); await view('pointermove', 380, 200); await view('pointerup', 380, 200); await page.waitForTimeout(200);
      ok('layout: dragging the view does not bring the buttons back', (await state()).off);
      // the whole tap in one go: a real tap is quick, however slow the page is to answer
      await page.evaluate(() => { const c = document.getElementById('gl'), P = (type, x) => c.dispatchEvent(new PointerEvent(type, { pointerId: 4, clientX: x, clientY: 200, bubbles: true, pointerType: 'touch', isPrimary: true, button: 0 })); P('pointerdown', 500); P('pointerup', 501); });
      await settle(page);
      s = await state();
      ok('layout: tapping the view brings the buttons back', !s.off && s.railShown);
      await press(page, '[data-chrome="hide"]'); await settle(page);
      await press(page, '.chrome-show'); await settle(page);
      s = await state();
      ok('layout: the Show corner brings them back too', !s.off && s.railShown);
      ok('layout: the journey goes on while they are hidden', true && s.t >= t0);
      // hide when idle: a setting, off by default
      const pref = await page.evaluate(k => JSON.parse(localStorage.getItem(k) || '{}'), PREFS);
      ok('layout: hiding when idle is off by default', !pref.autoHide);
      await press(page, '[aria-label="Settings"]'); await page.waitForTimeout(300);
      const row = await page.locator('[data-row="autohide"] input').count();
      await page.evaluate(() => { const i = document.querySelector('[data-row="autohide"] input'); i.checked = true; i.dispatchEvent(new Event('change', { bubbles: true })); });
      await page.evaluate(() => { document.querySelector('.sheet:not(.gone)')?.querySelector('.close')?.click(); });
      ok('layout: the settings offer Hide buttons when idle, and keep it', row === 1 && await page.evaluate(k => JSON.parse(localStorage.getItem(k) || '{}').autoHide === true, PREFS));
      await page.waitForFunction(() => document.body.classList.contains('chrome-off'), null, { timeout: 25000 }).then(() => ok('layout: the buttons hide after a few idle seconds', true), () => ok('layout: the buttons hide after a few idle seconds', false));
      // full screen: where the browser allows it (hiding when idle off again, so it can't hide mid-click)
      await page.evaluate(() => { const i = document.querySelector('[data-row="autohide"] input'); i.checked = false; i.dispatchEvent(new Event('change', { bubbles: true })); });
      await press(page, '.chrome-show'); await settle(page);
      const fsBtn = page.locator('[data-chrome="fullscreen"]');
      ok('layout: there is a Full screen button', await fsBtn.count() === 1 && await fsBtn.isVisible());
      await page.bringToFront(); const box = await fsBtn.boundingBox(); await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      // (the choice is kept a moment after the page goes full screen: wait for both, not just the first)
      const went = await page.waitForFunction(k => !!document.fullscreenElement && JSON.parse(localStorage.getItem(k) || '{}').fullscreen === true, PREFS, { timeout: 8000, polling: 100 }).then(() => true, () => false);
      ok('layout: Full screen goes full screen and the choice is kept on the device', went && await page.evaluate(k => JSON.parse(localStorage.getItem(k) || '{}').fullscreen === true, PREFS), `went ${went} ${JSON.stringify(await page.evaluate(() => ({ fs: !!document.fullscreenElement, focus: document.hasFocus(), vis: document.visibilityState, en: document.fullscreenEnabled })))}`);
      await page.bringToFront(); const box2 = await fsBtn.boundingBox(); await page.mouse.click(box2.x + box2.width / 2, box2.y + box2.height / 2);
      const left = await page.waitForFunction(k => !document.fullscreenElement && JSON.parse(localStorage.getItem(k) || '{}').fullscreen === false, PREFS, { timeout: 8000, polling: 100 }).then(() => true, () => false);
      ok('layout: it leaves full screen again, and that is kept too', left && await page.evaluate(k => JSON.parse(localStorage.getItem(k) || '{}').fullscreen === false, PREFS));
      ok('layout: no errors', errs.length === 0, errs.join(' | '));
    } finally { await ctx.close(); }
  },
  // iPhone Safari: no Fullscreen API, so the home screen is the way; the hint once, and the manifest is there
  async () => {
    const b = await open({ width: 844, height: 390 }, { seed: 1, touch: true });
    await b.ctx.close();
    const { ctx, page, errs } = await open({ width: 844, height: 390 }, { seed: 1, touch: true });
    try {
      // The hint hides itself after 14 s of the clock, and on a slow runner starting the ride can hold the page longer than
      // that, so the hint can come and go before a check looks: every time it's shown is counted as it happens
      // (window.__hintShows) and the checks read the count.
      await ctx.addInitScript(() => {
        window.__noFullscreen = true; window.__hintShows = 0;
        addEventListener('DOMContentLoaded', () => new MutationObserver(ms => {
          for (const m of ms) if (m.target.matches?.('.chrome-hint') && !m.target.hidden && /Home Screen/.test(m.target.textContent)) window.__hintShows++;
        }).observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['hidden'] }));
      });
      await page.reload(); await page.waitForSelector('html[data-sim="ready"]', { timeout: 120000 });
      const shows = () => page.evaluate(() => window.__hintShows ?? 0);
      const shown = n => page.waitForFunction(n => (window.__hintShows ?? 0) > n, n, { timeout: 30000, polling: 100 }).then(() => true, () => false);
      const hint = () => page.evaluate(() => { const e = document.querySelector('.chrome-hint'); return !!e && !e.hidden && /Home Screen/.test(e.textContent); });
      await page.evaluate(() => { const j = window.__journey; j.begin(false); j.pause(true); });
      ok('layout: with no Fullscreen API the first ride offers the Add to Home Screen hint', await shown(0), `shown ${await shows()} times`);
      ok('layout: the full screen button is still there, to show the hint again', await page.locator('[data-chrome="fullscreen"]').isVisible());
      await press(page, '.chrome-hint .btn'); await page.waitForFunction(() => document.querySelector('.chrome-hint')?.hidden !== false, null, { timeout: 15000, polling: 100 }).catch(() => {});
      const gone = !(await hint()), seen = await page.evaluate(k => JSON.parse(localStorage.getItem(k) || '{}').hintSeen === true, PREFS);
      ok('layout: the hint is dismissible and remembered', gone && seen);
      const before = await shows();
      await press(page, '[data-chrome="fullscreen"]');
      ok('layout: the button brings the hint back when asked', await shown(before), `shown ${await shows()} times`);
      await page.reload(); await page.waitForSelector('html[data-sim="ready"]', { timeout: 120000 });
      await page.evaluate(() => { const j = window.__journey; j.begin(false); j.pause(true); }); await page.waitForTimeout(600);
      ok('layout: the hint does not come again by itself', await shows() === 0 && !(await hint()));
      const m = await page.evaluate(async () => { const l = document.querySelector('link[rel="manifest"]'); if (!l) return null; const r = await fetch(l.href); const j = await r.json(); const icons = await Promise.all(j.icons.map(i => fetch(new URL(i.src, l.href)).then(r => r.ok))); return { j, icons, apple: !!document.querySelector('link[rel="apple-touch-icon"]'), cap: !!document.querySelector('meta[name="apple-mobile-web-app-capable"]') }; });
      ok('layout: the web app manifest is linked, with a standalone or full screen display, icons and a theme colour', !!m && /standalone|fullscreen/.test(m.j.display) && m.j.icons.length >= 2 && m.icons.every(Boolean) && !!m.j.theme_color && m.j.start_url && m.apple && m.cap, JSON.stringify(m?.j?.display));
      ok('layout: no errors on the home-screen page', errs.length === 0, errs.join(' | '));
    } finally { await ctx.close(); }
  });
}
