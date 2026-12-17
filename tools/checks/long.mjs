// A long line streams within budget: a journey over the longest corridors built (Birmingham New Street to London Euston
// on the West Coast Main Line, else Stockport to Crewe), its rail leg drawn in sections as the train nears them (src/render/line/line.ts) and
// its ground and squares round the camera (src/render/world.ts, src/render/terrain.ts). At points along the leg, on a
// phone on Low and a desktop on High: the frame's draw calls and triangles within the line budget of the perf group, the
// sections of track built at once few for any one leg (the rest not built), the JavaScript heap bounded however far along, and nothing
// left waiting once settled; and a stretch played at speed loads its tiles ahead of the train.
// Covers: src/render/line/line.ts src/render/world.ts src/render/terrain.ts src/render/buildings.ts src/main.ts src/sim/network.ts src/data/network/** src/data/regions/** tools/perf.mjs
import { settle } from '../perf.mjs';

const PREFS_KEY = 'twin-towns-prefs-v1';
// (Birmingham to Euston first: one Avanti over two corridors, 180 km at up to 125 mph)
const JOURNEYS = [['birmingham-new-street', 'london-euston'], ['stockport', 'london-euston'], ['stockport', 'crewe']];
// the moments along the leg (fractions of its run) and the budgets: the busiest station moments of the perf group, with
// room for a long line's own (one section and its neighbours, a world of 4 m tiles between towns)
const AT = [0.2, 0.45, 0.7, 0.93];
const BUDGET = { 'phone-low': [275, 1.1e6], 'desktop-high': [320, 1.5e6] };
const HEAP_MB = { 'phone-low': 700, 'desktop-high': 900 };
// the tiles still on their way once settled (desktop High reaches further, so more are asked for at once)
const PENDING = { 'phone-low': 16, 'desktop-high': 24 };
const SIZES = [['phone-low', { width: 390, height: 844 }, true, 'low'], ['desktop-high', { width: 1440, height: 900 }, false, 'high']];

export default async function ({ open, ok, side, slow }) {
  await side(...SIZES.map(([name, vp, touch, quality]) => async () => {
    const { ctx, page, errs } = await open(vp, { touch, dsf: 1, seed: 1, real: true });
    try {
      await page.evaluate(([k, q]) => localStorage.setItem(k, JSON.stringify({ quality: q })), [PREFS_KEY, quality]);
      // the first of the journeys the network can plan
      let which = null;
      for (const [from, to] of JOURNEYS) {
        await ctx.addInitScript(([f, t]) => { window.__from = f; window.__to = t; }, [from, to]);
        await page.reload(); await page.waitForSelector('html[data-sim="ready"]', { timeout: 120000 });
        const got = await page.evaluate(() => document.querySelector('.start h2')?.textContent ?? '');
        if (new RegExp(to.replace(/-/g, '.'), 'i').test(got)) { which = [from, to, got]; break; }
      }
      ok(`long: ${name} a long journey plans`, !!which, which?.[2] ?? 'none of the long journeys');
      if (!which) return;
      await page.evaluate(() => window.__view.ready);
      const legLen = await page.evaluate(() => { const j = window.__journey; j.begin(false); j.pause(true); const i = j.steps().findIndex(s => s.kind === 'rail'); return { i, end: j.steps()[i].end }; });
      const heaps = [];
      for (const f of AT) {
        await page.evaluate(([i, t]) => { const j = window.__journey; j.outside(false); j.jumpToStep(i, t); }, [legLen.i, legLen.end * f]);
        await page.waitForTimeout(600); await settle(page, 60000, slow); await page.waitForTimeout(1200);
        // (the live heap: collected first, tools/check.mjs launches with gc exposed)
        await page.evaluate(() => { window.gc?.(); window.gc?.(); });
        const r = await page.evaluate(() => ({ ...window.__view.perf(), waiting: window.__lineWaiting ?? 0, world: window.__view.stats().world,
          sections: window.__lineBuilt ?? 0,
          heap: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null }));
        heaps.push(r.heap);
        const [calls, tris] = BUDGET[name], top = r.rows.slice(0, 3).map(x => `${x.key} ${x.calls}/${x.triangles}`).join(', ');
        ok(`long: ${name} ${Math.round(f * 100)}% along within ${calls} calls and ${(tris / 1e6).toFixed(2)}M triangles`, r.info.calls <= calls && r.info.triangles <= tris,
          `${r.info.calls} calls, ${r.info.triangles} triangles; most: ${top}; ${r.sections} sections, heap ${r.heap} MB, world ${JSON.stringify(r.world)}`);
        // (in software GL a few tiles can still be on their way when the settling gives up)
        ok(`long: ${name} ${Math.round(f * 100)}% along, its sections built, few tiles still to come and few sections at once`, r.waiting === 0 && (r.world?.pending ?? 0) <= PENDING[name] && (r.sections === 0 || r.sections <= 8), `${r.sections} sections, ${r.waiting} waiting, ${r.world?.pending} tiles pending`);
      }
      const max = Math.max(...heaps.filter(h => h !== null));
      ok(`long: ${name} the heap stays under ${HEAP_MB[name]} MB along the line`, !Number.isFinite(max) || max <= HEAP_MB[name], heaps.join(', ') + ' MB');
      // at speed: a minute of the run played at 4x, the tiles ahead of the train loading as it goes
      const before = await page.evaluate(([i, t]) => { const j = window.__journey; j.jumpToStep(i, t); j.pause(false); j.setRate(4); return window.__view.stats().world; }, [legLen.i, legLen.end * 0.5]);
      const seen = [];
      for (let k = 0; k < 10; k++) { await page.waitForTimeout(1500); seen.push(await page.evaluate(() => window.__view.stats().world.pending)); }
      await page.evaluate(() => window.__journey.pause(true));
      // (desktop High asks for more at once; the map's tiles for squares with none of the line's own count among them, the
      // tier-0 path, docs/decisions/ADR-2026-11-29-tiers.md; what counts is that it falls)
      const most = name === 'desktop-high' ? 50 : 40;
      ok(`long: ${name} at speed the tiles keep up (pending stays bounded)`, Math.max(...seen) <= most && seen[seen.length - 1] < seen[0] + 1, `${JSON.stringify(before)} then pending ${seen.join(' ')}`);
      ok(`long: ${name} no page errors`, errs.length === 0, errs.slice(0, 3).join(' | '));
    } finally { await ctx.close(); }
  }));
}
