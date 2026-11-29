// The frame's cost at the journey's heaviest moments stays within budget: draw calls and triangles (the renderer's own
// count, shadow pass included) on a phone on Low (390x844, touch; one pixel per CSS pixel, which changes neither) and a
// desktop on High with its shadows (1440x900), at Stockport's platform as the train runs in, under its canopy, over the
// viaduct, at Levenshulme, looking ahead along the car from the seat (desktop), the CrossCountry running in, and on
// the 192's top deck. The moments are tools/perf.mjs's
// (node tools/perf.mjs prints each part's share); each budget is about 15% over the most seen at that moment over the
// runs in docs/reviews/perf-2026-11-29.md (how much of the world has streamed in moves the figures by about that).
// Stockport's platform (crowd-arrive) allows more since the Hazel Grove line (tools/build-line.mjs) joined there: its
// track, bridges and the squares round Davenport are in view, 290 calls on desktop and 248 on a phone at most seen.
// Since the backbone (tools/build-lines.mjs) the Crewe line and the line out of Piccadilly run through Stockport too,
// each track drawn once (src/render/line.ts, onceOnly) and the lines not ridden keeping their beds nearer in: looking
// south as the Voyager runs in, their junctions are in view, 287 calls on a phone and 327 on desktop at most seen, and
// Stockport's platform 1.31M triangles on desktop.
// A miss names the three costliest parts.
// Covers: src/render/** src/main.ts src/data/world/** src/data/terrain/** src/data/regions/** src/data/network/** src/data/routes/** tools/perf.mjs
import { MOMENTS, measure } from '../perf.mjs';

const PREFS_KEY = 'twin-towns-prefs-v1';
/** [calls, triangles] per moment for each size. */
const BUDGET = {
  'phone-low': { 'crowd-arrive': [255, 1.03e6], 'stk-canopy': [270, 1.1e6], viaduct: [185, 0.95e6], levenshulme: [245, 1.15e6], voyager: [300, 1.1e6], bus: [180, 0.92e6] },
  'desktop-high': { 'crowd-arrive': [305, 1.38e6], 'stk-canopy': [320, 1.38e6], viaduct: [285, 1.28e6], levenshulme: [305, 1.5e6], voyager: [345, 1.55e6], bus: [200, 1.12e6], 'look-forward': [285, 1.5e6] },
};
const SIZES = [
  ['phone-low', { width: 390, height: 844 }, true, 'low'],
  ['desktop-high', { width: 1440, height: 900 }, false, 'high'],
];

export default async function ({ open, ok, side }) {
  await side(...SIZES.map(([name, vp, touch, quality]) => async () => {
    const budget = BUDGET[name], list = Object.keys(budget);
    // the moments that need page flags (the 192) on a page of their own
    for (const way of [null, 'bus']) {
      const here = list.filter(m => (MOMENTS[m].init?.way ?? null) === way);
      if (!here.length) continue;
      const { ctx, page, errs } = await open(vp, { touch, dsf: 1, seed: 1, real: true });
      try {
        await page.evaluate(([k, q]) => localStorage.setItem(k, JSON.stringify({ quality: q })), [PREFS_KEY, quality]);
        if (way) await ctx.addInitScript(w => { window.__way = w; }, way);
        await page.reload();
        await page.waitForSelector('html[data-sim="ready"]', { timeout: 90000 });
        await page.evaluate(() => window.__view.ready);
        for (const m of here) {
          const r = await measure(page, m), [calls, tris] = budget[m];
          const top = r.rows.slice(0, 3).map(x => `${x.key} ${x.calls}/${x.triangles}`).join(', ');
          ok(`perf: ${name} ${m} within ${calls} calls and ${(tris / 1e6).toFixed(2)}M triangles`, r.info.calls <= calls && r.info.triangles <= tris,
            `${r.info.calls} calls, ${r.info.triangles} triangles (shadow ${r.shadow.calls}); most: ${top}`);
        }
        ok(`perf: ${name}${way ? ' ' + way : ''} no page errors`, errs.length === 0, errs.join(' | '));
      } finally { await ctx.close(); }
    }
  }));
}
