// Frame seams (docs/decisions/ADR-2026-12-06-frame-seams.md): a world disposed of and made again, as at a seam into
// another region's frame, leaves nothing behind. On the first slice (bundled tiles) and London to Paris (streamed
// chunks), the world is made again three times where the train stands; each time, once settled, the renderer's live
// geometries and textures, its shader programs, the frame's draw calls and the JS heap come back to the first world's,
// within a small margin (counted, not timed), and the new world loads with no errors.
// Covers: src/render/world.ts src/render/terrain.ts src/render/buildings.ts src/main.ts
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
  }));
}
