// The walk in through the station at the start: each built station's journey starts at its entrance (Stockport from
// Station Road through the subway, Piccadilly from its concourse over the bridge, Fürth on the platform's end) and
// walks in to the train's platform, the passenger on foot in the world till the walk reaches it and then on the
// platform where they wait, before the train is in; the HUD names the platform and the minutes to walk, and Skip
// says "Platform N" and lands there; the crowd is about on the way in; a forced platform alteration still takes them
// on to the new platform; the setting (Walk in through the station) off starts on the platform, and is kept; and
// nothing errs, at phone sizes too.
// Covers: src/sim/walkin.ts src/sim/walk.ts src/sim/walkable.ts src/sim/journey.ts src/sim/crowd.ts src/render/people/crowd.ts src/render/traffic/legs.ts src/main.ts src/ui/sheets.ts src/app/prefs.ts
const STATIONS = [
  { from: 'stockport', to: 'piccadilly', by: 'walkable', kinds: ['subway', 'stairs'] },
  { from: 'piccadilly', to: 'oxford-road', by: 'walkable', kinds: ['concourse', 'bridge'] },
  { from: 'furth-bayern-hauptbahnhof', to: 'cadolzburg', by: 'platform-end', kinds: ['platform'] },
];

export default async function ({ open, ok, side }) {
  await side(
    ...STATIONS.map(s => async () => {
      const { ctx, page, errs } = await open({ width: 1280, height: 800 }, { seed: 1, walkIn: true });
      try {
        if (s.from !== 'stockport') {
          await ctx.addInitScript(a => { window.__from = a.from; window.__to = a.to; window.__walkIn = true; }, s);
          await page.reload(); await page.waitForSelector('html[data-sim="ready"]', { timeout: 60000 });
        }
        const r = await page.evaluate(() => {
          const j = window.__journey; j.begin(false); j.pause(true);
          const w = j.walkIn(), at0 = j.snapshot().pax, hud0 = j.hud();
          // half way through the walk, and its end
          j.jumpTo(w.tPlatform * 0.5); const mid = j.snapshot().pax, crowd = window.__view.crowd(), hudMid = j.hud();
          j.jumpTo(w.tReady + 0.5); const end = j.snapshot();
          const arrive = j.events().find(e => e.kind === 'arrive');
          return { w, at0, hud0, mid, crowd, hudMid, end: { where: end.pax.where, frame: end.pax.frame, phase: end.phase, visible: end.visible }, arrive: arrive?.t, stop: j.stops()[0] };
        });
        const name = `${s.from}`;
        ok(`walk-in: ${name} starts at the entrance and walks in by its ${s.by === 'walkable' ? 'way through' : 'platform\'s end'}`, r.w && r.w.by === s.by && s.kinds.every(k => r.w.kinds.includes(k)), JSON.stringify(r.w));
        if (s.by === 'walkable') ok(`walk-in: ${name} is on foot in the station first, walking`, r.at0.where === 'world' && r.mid.where === 'world' && r.mid.walking && r.w.length > 30, JSON.stringify(r.mid));
        ok(`walk-in: ${name} reaches the train's platform before the train comes in`, r.end.where === 'platform' && r.end.phase === 'waiting' && r.w.tReady < r.arrive && r.w.platform === `Platform ${r.stop.platform.split(';')[0]}`, `${JSON.stringify(r.end)} ready ${r.w.tReady.toFixed(0)} arrive ${r.arrive?.toFixed(0)} ${r.w.platform}`);
        ok(`walk-in: ${name} is short (under three minutes) and starts a few minutes before the train`, r.w.tReady < 180 && r.arrive - r.w.tReady > 30 && r.arrive < 420, `ready ${r.w.tReady.toFixed(0)} s, train in at ${r.arrive.toFixed(0)} s`);
        ok(`walk-in: ${name} the HUD names the platform and the walk`, new RegExp(`${r.w.platform} · \\d+ min walk`).test(r.hud0.notice) && r.hud0.skip === r.w.platform, `${r.hud0.notice} / ${r.hud0.skip}`);
        if (s.by === 'walkable') ok(`walk-in: ${name} people about on the way in`, r.crowd.visible > 0, JSON.stringify(r.crowd));
        ok(`walk-in: ${name} no errors`, !errs.length, errs.slice(0, 2).join(' | '));
      } finally { await ctx.close(); }
    }),
    // Skip: to the platform first, then to the train arriving
    async () => {
      const { ctx, page, errs } = await open({ width: 390, height: 844 }, { seed: 1, touch: true, walkIn: true });
      try {
        const r = await page.evaluate(async () => {
          const j = window.__journey; j.begin(false); j.pause(true);
          const label = () => document.querySelector('.btn.skip')?.textContent?.trim();
          await new Promise(r => setTimeout(r, 400));
          const first = label(), w = j.walkIn();
          j.skip(); await new Promise(r => setTimeout(r, 300));
          const after = { t: j.t, where: j.snapshot().pax.where, label: label() };
          j.skip(); await new Promise(r => setTimeout(r, 300));
          return { first, w, after, then: { t: j.t, phase: j.phase } };
        });
        ok('walk-in: Skip says "Skip to Platform N" and lands on the platform', /Skip to\s*Platform \d/.test(r.first) && Math.abs(r.after.t - r.w.tReady) < 1 && r.after.where === 'platform', `${r.first} → ${JSON.stringify(r.after)}`);
        ok('walk-in: the next Skip is to the train arriving', /Train arrives/.test(r.after.label) && r.then.t > r.after.t, `${r.after.label} → ${JSON.stringify(r.then)}`);
        // portrait, landscape and 320 px: the HUD's notice and Skip are on screen during the walk
        for (const [w, h] of [[390, 844], [844, 390], [320, 640]]) {
          await page.setViewportSize({ width: w, height: h });
          await page.evaluate(() => { const j = window.__journey; j.jumpTo(5); });
          await page.waitForTimeout(500);
          const m = await page.evaluate(() => { const b = document.querySelector('.btn.skip')?.getBoundingClientRect(); return { b: b && b.left >= 0 && b.right <= innerWidth + 0.5 && b.bottom <= innerHeight + 0.5 && b.width > 0, sx: document.documentElement.scrollWidth <= innerWidth + 1 }; });
          ok(`walk-in: ${w}x${h} Skip on screen, no sideways scroll`, m.b && m.sx, JSON.stringify(m));
        }
        ok('walk-in: phone no errors', !errs.length, errs.slice(0, 2).join(' | '));
      } finally { await ctx.close(); }
    },
    // a platform alteration: the walk in goes to the platform shown, then on to the new one
    async () => {
      const { ctx, page, errs } = await open({ width: 1280, height: 800 }, { seed: 1, walkIn: true });
      try {
        await ctx.addInitScript(() => { window.__alter = true; window.__walkIn = true; });
        await page.reload(); await page.waitForSelector('html[data-sim="ready"]', { timeout: 60000 });
        const r = await page.evaluate(() => {
          const j = window.__journey; j.begin(false); j.pause(true);
          const w = j.walkIn(), a = j.alteration;
          j.jumpTo(w.tReady + 0.2); const shown = j.snapshot().pax;
          j.jumpTo(a.walked + 1); const moved = j.snapshot().pax;
          return { w, a, shown, moved };
        });
        ok('walk-in: altered, it walks in to the platform shown first', r.a && r.w.platform === `Platform ${r.a.from.split(';')[0]}` && r.shown.where === 'platform' && r.a.t > r.w.tPlatform, JSON.stringify({ w: r.w, a: r.a }));
        ok('walk-in: altered, then on to the new platform', r.moved.where === 'platform' && r.moved.frame === 0 && r.a.walked > r.w.tReady, JSON.stringify(r.moved));
        ok('walk-in: altered no errors', !errs.length, errs.slice(0, 2).join(' | '));
      } finally { await ctx.close(); }
    },
    // the setting: off starts on the platform, and it's kept
    async () => {
      const { ctx, page, errs } = await open({ width: 1280, height: 800 }, { seed: 1, real: true });
      try {
        await ctx.addInitScript(() => { delete window.__walkIn; });
        await page.reload(); await page.waitForSelector('html[data-sim="ready"]', { timeout: 60000 });
        const on = await page.evaluate(() => ({ w: window.__journey.walkIn(), pax: window.__journey.snapshot().pax.where }));
        ok('walk-in: on by default', !!on.w && on.pax === 'world', JSON.stringify(on));
        const off = await page.evaluate(async () => {
          const box = document.querySelector('[data-row="walk-in"] input');
          box.checked = false; box.dispatchEvent(new Event('change')); await new Promise(r => setTimeout(r, 300));
          return { checked: box.checked, w: window.__journey.walkIn(), pax: window.__journey.snapshot().pax.where, saved: JSON.parse(localStorage.getItem('twin-towns-prefs-v1')).walkIn };
        });
        ok('walk-in: the setting off starts on the platform, and is saved', !off.checked && off.w === null && off.pax === 'platform' && off.saved === false, JSON.stringify(off));
        await page.reload(); await page.waitForSelector('html[data-sim="ready"]', { timeout: 60000 });
        const kept = await page.evaluate(() => ({ w: window.__journey.walkIn(), checked: document.querySelector('[data-row="walk-in"] input').checked }));
        ok('walk-in: and stays off after a reload', kept.w === null && !kept.checked, JSON.stringify(kept));
        ok('walk-in: setting no errors', !errs.length, errs.slice(0, 2).join(' | '));
      } finally { await ctx.close(); }
    },
  );
}
