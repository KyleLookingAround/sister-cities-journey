// The frame's cost at the journey's heaviest moments stays within budget (the phone here, the desktop in perf-desktop): draw calls and triangles (the renderer's own
// count, shadow pass included) on a phone on Low (390x844, touch; one pixel per CSS pixel, which changes neither) and a
// desktop on High with its shadows (1440x900), at Stockport's platform as the train runs in, under its canopy, over the
// viaduct, at Levenshulme, looking ahead along the car from the seat (desktop), the CrossCountry running in, on
// the 192's top deck, where the culture packs' decals are densest (Heaton Chapel cutting and bridge, Stockport's subway),
// and among the spirals above Bergün on the Albula line (the mountains all round: 174 calls and 0.91M
// triangles on a phone, 200 and 1.03M on desktop when added). The moments are tools/perf.mjs's
// (node tools/perf.mjs prints each part's share); each budget is about 15% over the most seen at that moment over the
// runs in docs/reviews/perf-2026-11-29.md (how much of the world has streamed in moves the figures by about that).
// Stockport's platform (crowd-arrive) allows more since the Hazel Grove line (tools/build-line.mjs) joined there: its
// track, bridges and the squares round Davenport are in view, 290 calls on desktop and 248 on a phone at most seen.
// The walk in at the start (down Stockport's subway, across Piccadilly's concourse) was 186 and 181 calls on a phone,
// 224 and 226 on desktop, when added.
// A skeleton line drawn by rule (tier0: Stockport to Hazel Grove as the skeleton import gives it, flat, nearing
// Davenport): 188 calls and 0.82M triangles on a phone, 216 and 0.89M on desktop when added.
// Since the backbone (tools/build-lines.mjs) the Crewe line and the line out of Piccadilly run through Stockport too,
// each track drawn once (src/render/line/line.ts, onceOnly) and the lines not ridden keeping their beds nearer in: looking
// south as the Voyager runs in, their junctions are in view, 287 calls on a phone and 327 on desktop at most seen, and
// Stockport's platform 1.31M triangles on desktop.
// With the map's buildings from OpenFreeMap (tier0-osm; the rule-made towns if the network won't give them): 185 and
// 0.76M on a phone, 212 and 0.92M on desktop. A journey from the tiled line onto it as a skeleton one (tier0-mixed):
// 195 and 1.04M on a phone, 227 and 1.21M on desktop.
// The Albula's 62 km leg is streamed in sections with its fine ground round the camera (src/render/line/line.ts): 228 to
// 232 calls on desktop.
// A miss names the three costliest parts.
// Each moment also prints each renderer system's share of the frame (window.__view.systems(), src/render/system.ts): its ms
// a frame and its draw calls and triangles, for the review; printed, not judged.
// Covers: src/render/** src/main.ts src/data/world/** src/data/terrain/** src/data/regions/** src/data/network/** src/data/routes/** tools/perf.mjs
import { MOMENTS, measure } from '../perf.mjs';

const PREFS_KEY = 'twin-towns-prefs-v1';
/** [calls, triangles] per moment for each size. (Levenshulme on phone-low went to 1.17M triangles on 30 November 2026 for the
 *  garden fences and walls along the terrace backs, about 17k at that view; its calls stay at 229 of 245.) */
const BUDGET = {
  'phone-low': { 'walk-in-subway': [215, 0.85e6], 'walk-in-concourse': [210, 0.87e6], 'crowd-arrive': [255, 1.03e6], 'stk-canopy': [270, 1.1e6], viaduct: [185, 0.95e6], levenshulme: [245, 1.17e6], voyager: [300, 1.1e6], bus: [180, 0.92e6], 'decals-cutting': [235, 1.1e6], 'decals-subway': [170, 0.65e6], albula: [200, 1.05e6], tier0: [215, 0.95e6], 'tier0-osm': [215, 0.95e6], 'tier0-mixed': [225, 1.2e6] },
  // desktop-high levenshulme: 1.58M, measured fully loaded since railIn waits for built squares; the coordinator branch fully loaded was 1.52M on 13 Dec 2026
  'desktop-high': { 'walk-in-subway': [260, 1.05e6], 'walk-in-concourse': [260, 1.07e6], 'crowd-arrive': [305, 1.38e6], 'stk-canopy': [320, 1.38e6], viaduct: [285, 1.28e6], levenshulme: [305, 1.58e6], voyager: [345, 1.55e6], bus: [200, 1.12e6], 'look-forward': [285, 1.5e6], 'decals-cutting': [272, 1.33e6], 'decals-subway': [212, 0.96e6], albula: [240, 1.19e6], tier0: [250, 1.03e6], 'tier0-osm': [250, 1.08e6], 'tier0-mixed': [260, 1.39e6] },
};
const SIZES = [
  ['phone-low', { width: 390, height: 844 }, true, 'low'],
  ['desktop-high', { width: 1440, height: 900 }, false, 'high'],
];

// the phone here; the desktop is its own group (perf-desktop.mjs), so each fits a CI shard
export default async function (h) { await run(h, ['phone-low']); }

const PAGE = 4;
export async function run({ open, ok, side, slow }, names) {
  // a page for each set of page flags (the 192, another journey) at each size, side by side (and shared out as the
  // group's parts on CI, tools/check-plan.mjs PARTS)
  const setup = m => JSON.stringify(MOMENTS[m].init ?? {});
  await side(...SIZES.filter(([name]) => names.includes(name)).flatMap(([name, vp, touch, quality]) => {
    const budget = BUDGET[name], list = Object.keys(budget);
    // (at most PAGE moments a page, so the pages are near even and share out well)
    return [...new Set(list.map(setup))].flatMap(key => { const all = list.filter(m => setup(m) === key); return Array.from({ length: Math.ceil(all.length / PAGE) }, (_, i) => [key, all.slice(i * PAGE, (i + 1) * PAGE)]); }).map(([key, here]) => async () => {
      const init = JSON.parse(key), way = init.way ?? (init.tier0 ? 'tier 0 mixed' : init.tier === 0 ? (init.osm === 0 ? 'tier 0' : 'tier 0 osm') : init.from) ?? (init.walkIn ? 'walk-in' : null);
      const { ctx, page, errs } = await open(vp, { touch, dsf: 1, seed: 1, real: true });
      try {
        await page.evaluate(([k, q]) => localStorage.setItem(k, JSON.stringify({ quality: q })), [PREFS_KEY, quality]);
        if (way || init.walkIn) await ctx.addInitScript(a => { if (a.way) window.__way = a.way; if (a.from) window.__from = a.from; if (a.to) window.__to = a.to; if (a.walkIn) window.__walkIn = true; if (a.tier !== undefined) window.__tier = a.tier; if (a.dem !== undefined) window.__dem = a.dem; if (a.osm !== undefined) window.__osm = a.osm; if (a.tier0) window.__tier0 = a.tier0; }, init);
        await page.reload();
        await page.waitForSelector('html[data-sim="ready"]', { timeout: 90000 });
        await page.evaluate(() => window.__view.ready);
        for (const m of here) {
          const r = await measure(page, m, slow), [calls, tris] = budget[m];
          const top = r.rows.slice(0, 3).map(x => `${x.key} ${x.calls}/${x.triangles}`).join(', ');
          ok(`perf: ${name} ${m} within ${calls} calls and ${(tris / 1e6).toFixed(2)}M triangles`, r.info.calls <= calls && r.info.triangles <= tris,
            `${r.info.calls} calls, ${r.info.triangles} triangles (shadow ${r.shadow.calls}); most: ${top}`);
          // each system's share (src/render/system.ts): ms a frame, calls/triangles; printed, not judged
          const sys = await page.evaluate(() => window.__view.systems?.() ?? null).catch(() => null);
          if (sys) console.log(`perf: ${name} ${m} systems  ${sys.filter(x => x.ms >= 0.05 || x.calls).map(x => `${x.name} ${x.ms} ms ${x.calls}/${Math.round(x.triangles / 1000)}k`).join(', ')}`);
        }
        ok(`perf: ${name}${way ? ' ' + way : ''} no page errors`, errs.length === 0, errs.join(' | '));
      } finally { await ctx.close(); }
    });
  }));
}
