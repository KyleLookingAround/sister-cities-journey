// Frame seams (docs/decisions/ADR-2026-12-06-frame-seams.md): a world disposed of and made again, as at a seam into
// another region's frame, leaves nothing behind. On the first slice (bundled tiles) and London to Paris (streamed
// chunks), the world is made again three times where the train stands; each time, once settled, the renderer's live
// geometries and textures, its shader programs, the frame's draw calls and the JS heap come back to the first world's,
// within a small margin (counted, not timed), and the new world loads with no errors. And across a seam (?frames=1):
// on Stockport to Paris, the walk from Euston to St Pancras moves the page into the Channel's frame (a world and a line
// made in it, the clock held till the world is ready), the Eurostar then runs on its line there; back to the first
// train, Manchester's frame again, the renderer's geometries and textures back near the first world's; no errors.
// Covers: src/render/world.ts src/render/terrain.ts src/render/buildings.ts src/main.ts src/app/network.ts
import { settle } from '../perf.mjs';

const JOURNEYS = [['the first slice', 'stockport', 'manchester-piccadilly'], ['London to Paris', 'london-st-pancras-international', 'paris-gare-du-nord']];
const AGAIN = 3;

export default async function ({ open, ok, side, slow }) {
  await side(...JOURNEYS.map(([name, from, to]) => async () => {
    const { ctx, page, errs } = await open({ width: 844, height: 390 }, { seed: 1, touch: true, dsf: 1 });
    try {
      await ctx.addInitScript(([f, t]) => { window.__from = f; window.__to = t; }, [from, to]);
      await page.reload(); await page.waitForSelector('html[data-sim="ready"]', { timeout: 120000 });
      await page.evaluate(() => window.__view.ready);
      await page.evaluate(() => { const j = window.__journey; j.begin(false); j.pause(true); const c = j.events().find(e => e.kind === 'call'); if (c) j.jumpToEvent(c.id, 20); });
      const measure = async () => {
        await page.waitForTimeout(600); await settle(page, 60000, slow); await page.waitForTimeout(800);
        await page.evaluate(() => { window.gc?.(); window.gc?.(); });
        return page.evaluate(() => ({ ...window.__view.memory(), heap: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null }));
      };
      const base = await measure(), seen = [];
      for (let k = 0; k < AGAIN; k++) { await page.evaluate(() => window.__view.remakeWorld()); seen.push(await measure()); }
      const last = seen[seen.length - 1], fmt = m => `${m.geometries} geometries, ${m.textures} textures, ${m.programs} programs, ${m.calls} calls${m.heap !== null ? `, ${m.heap} MB` : ''}`;
      const detail = `first ${fmt(base)}; then ${seen.map(fmt).join(' | ')}`;
      ok(`seams: ${name}, the world made again ${AGAIN} times, its geometries come back to the first world's`, last.geometries <= base.geometries * 1.1 + 20, detail);
      ok(`seams: ${name}, and its textures and shader programs`, last.textures <= base.textures + 4 && last.programs <= base.programs + 2, detail);
      ok(`seams: ${name}, and the frame's draw calls`, last.calls > 0 && Math.abs(last.calls - base.calls) <= base.calls * 0.15 + 10, detail);
      // (no steady growth from one remake to the next: the last no bigger than the first remake's by more than a little)
      ok(`seams: ${name}, and nothing grows from one world to the next`, last.geometries <= seen[0].geometries * 1.05 + 10 && (last.heap === null || base.heap === null || last.heap <= base.heap + 40), detail);
      ok(`seams: ${name}, made again with no errors`, !errs.length, errs.slice(0, 3).join(' | '));
    } finally { await ctx.close(); }
  }), () => across());

  async function across() {
    const { ctx, page, errs } = await open({ width: 844, height: 390 }, { seed: 1, touch: true, dsf: 1 });
    try {
      await ctx.addInitScript(() => { window.__from = 'stockport'; window.__to = 'paris-gare-du-nord'; window.__seams = 1; });
      await page.reload(); await page.waitForSelector('html[data-sim="ready"]', { timeout: 120000 });
      await page.evaluate(() => window.__view.ready);
      const first = await page.evaluate(() => window.__view.frame());
      const steps = await page.evaluate(() => window.__journey.steps().map(s => s.kind));
      const seam = steps.findIndex((k, i) => k === 'walk' && steps.slice(0, i).includes('rail') && steps[i + 1] === 'rail');
      ok('seams: Stockport to Paris with frames, a walk between two trains', seam > 0, steps.join(' '));
      if (seam <= 0) return;
      const settled = () => page.waitForFunction(() => { const f = window.__view.frame(); return !f.swapping && f.lineBuilt; }, null, { timeout: 120000, polling: 250 });
      const base = await page.evaluate(() => window.__view.memory());
      await page.evaluate(i => { const j = window.__journey; j.begin(false); j.pause(true); j.jumpToStep(i, 0); }, seam);
      const during = await page.evaluate(() => window.__view.frame());
      await settled(); await settle(page, 60000, slow);
      const there = await page.evaluate(() => window.__view.frame());
      ok('seams: at the walk to St Pancras, the page moves into the Channel\'s frame', first.id === 'manchester' && during.swapping && there.id === 'channel' && there.origin.lat !== first.origin.lat, `${JSON.stringify(first)} then ${JSON.stringify(there)}`);
      // the Eurostar on its line in the new frame: the camera near the line's track where the train stands
      await page.evaluate(i => { window.__journey.jumpToStep(i + 1, 60); }, seam);
      await settle(page, 60000, slow);
      const rail = await page.evaluate(() => ({ frame: window.__view.frame(), built: window.__lineBuilt ?? 0 }));
      ok('seams: and the Eurostar runs on in it, its line built', rail.frame.id === 'channel' && rail.frame.lineBuilt && rail.built > 0, JSON.stringify(rail));
      await page.evaluate(() => { window.__journey.jumpToStep(0, 60); });
      await settled(); await settle(page, 60000, slow); await page.waitForTimeout(800);
      await page.evaluate(() => { window.gc?.(); window.gc?.(); });
      const back = await page.evaluate(() => ({ ...window.__view.frame(), ...window.__view.memory() }));
      const fmt = m => `${m.geometries} geometries, ${m.textures} textures, ${m.programs} programs`;
      ok('seams: back on the first train, Manchester\'s frame, nothing of the Channel\'s world left', back.id === 'manchester' && back.geometries <= base.geometries * 1.15 + 40 && back.textures <= base.textures + 8, `first ${fmt(base)}; back ${fmt(back)}`);
      ok('seams: across the seam with no errors', !errs.length, errs.slice(0, 3).join(' | '));
    } finally { await ctx.close(); }
  }
}
