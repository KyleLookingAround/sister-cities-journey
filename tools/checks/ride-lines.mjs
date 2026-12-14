// The lines a journey rides beyond the first slice: Neckarsulm to Heilbronn runs abroad, its board at Neckarsulm; the
// lines the route builder built (Stockport to Hazel Grove, a tile set of Greater Manchester's; Béziers to Agde, a region
// of its own, tier 1; Cadolzburg to Nuremberg both ways, Bavaria's open geodata, a diesel unit through Fürth) and the
// skeleton's (tier 0: Stockport to Edinburgh changes onto it, York to Edinburgh starts in a bare region) each plan,
// offer their trains, start with their world in and play to half way. Split from the ride group on 14 December 2026
// with the coordinator's agreement while its owner, skeleton-europe, was away: ride had outgrown its time limit. Its
// pages run side by side, the built lines on one and the skeleton's on the other.
// Covers: @page @sim tools/build-line.mjs tools/build-network.mjs src/sim/skeleton.ts src/data/network/skeleton src/app/network.ts src/boot.ts src/ui/loading.ts index.html

// each journey in turn on one page (after `first`, on the same page): it plans, offers its trains, and its board is
// captioned with its start
async function plays(open, ok, journeys, first) {
  const { ctx, page, errs } = await open({ width: 1280, height: 800 }, { seed: 1 });
  try {
    if (first) await first(ctx, page, errs);
    for (const [from, to, at] of journeys) {
      await ctx.addInitScript(([f, t]) => { window.__from = f; window.__to = t; }, [from, to]);
      await page.reload(); await page.waitForFunction(() => document.documentElement.dataset.sim === 'ready', null, { timeout: 90000 }).catch(() => {});
      const b = await page.evaluate(() => { const j = window.__journey; const n = j.runs().length; j.begin(false); j.pause(true); j.jumpTo(j.duration * 0.5); return { h2: document.querySelector('.start h2')?.textContent, cap: document.querySelector('.start .board .cap')?.textContent, runs: n, steps: j.steps().map(s => s.kind) }; });
      ok(`ride-lines: a line plays, ${from} to ${to}`, b.runs >= 1 && b.steps.includes('rail') && new RegExp(at).test(b.cap ?? ''), JSON.stringify(b));
      ok(`ride-lines: no errors on ${from} to ${to}`, !errs.length, errs.slice(0, 2).join(' | '));
    }
  } finally { await ctx.close(); }
}

export default async function ({ open, ok, side }) {
  await side(
    // abroad: Neckarsulm to Heilbronn, its own region and board, then the route builder's lines
    async () => plays(open, ok, [['stockport', 'hazel-grove', 'Stockport'], ['beziers', 'agde', 'Béziers'], ['cadolzburg', 'nurnberg-hauptbahnhof', 'Cadolzburg'], ['nurnberg-hauptbahnhof', 'cadolzburg', 'N.rnberg']], async (ctx, page, errs) => {
      await ctx.addInitScript(() => { window.__from = 'neckarsulm'; window.__to = 'heilbronn-hbf'; });
      await page.reload(); await page.waitForFunction(() => document.documentElement.dataset.sim === 'ready', null, { timeout: 60000 }).catch(() => {});
      const s = await page.evaluate(() => ({ h2: document.querySelector('.start h2')?.textContent, cap: document.querySelector('.start .board .cap')?.textContent, runs: window.__journey.runs().length }));
      ok('ride-lines: Neckarsulm to Heilbronn runs abroad, its board at Neckarsulm', /Heilbronn/.test(s.h2 ?? '') && /Neckarsulm/.test(s.cap ?? '') && s.runs >= 1, JSON.stringify(s));
      ok('ride-lines: no errors abroad', !errs.length, errs.slice(0, 2).join(' | '));
    }),
    // the skeleton (tier 0): a change onto it, and a start in a bare region
    async () => plays(open, ok, [['stockport', 'edinburgh-waverley', 'Stockport'], ['york', 'edinburgh-waverley', 'York']]),
  );
}
