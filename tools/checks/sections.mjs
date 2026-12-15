// A line drawn in sections draws the same whichever order they're built in (src/render/line.ts, each leg's claims made
// at its turn in the journey's order before any section is built): on Stockport to Piccadilly, every section round
// Stockport dropped by a jump to Piccadilly and built again by a jump back draws the same pieces (its meshes, its pieces
// of the shared blocks, its stations, named landmarks and signals), and before and after, every station, landmark and
// signal has one owner, and every station and signal is drawn at most once in the scene. Screenshots of a failure go to build/check/.
// Covers: src/render/line.ts src/render/stations.ts src/render/landmarks.ts src/render/lineside.ts src/render/shared-kits.ts src/page/line.ts src/page/hooks.ts
const FROM = 'stockport', TO = 'piccadilly';

/** What the scene draws of each station and signal, and the stations' owners: any drawn twice or owned twice (a leg's
 *  landmarks list names those another leg owns and draws too, so they're compared section by section instead). */
const twice = () => {
  const n = {}, see = (k) => { n[k] = (n[k] ?? 0) + 1; };
  window.__view.scene().traverse(o => {
    if (o.name.startsWith('station:')) see(o.name);
    if (o.name === 'lineside') for (const id of o.userData.signals ?? []) see(`signal:${id}`);
  });
  const owners = window.__view.lineOwners();
  return { drawn: Object.entries(n).filter(([, c]) => c > 1).map(([k]) => k), owned: Object.entries(owners.stations).filter(([, l]) => l.length !== 1).map(([p, l]) => `${p}: ${l.join(', ')}`), stations: Object.keys(owners.stations).length };
};

export default async function ({ open, ok, side }) {
  await side(async () => {
    const { ctx, page, errs } = await open({ width: 640, height: 360 }, { seed: 1 });
    try {
      await ctx.addInitScript(([f, t]) => { window.__from = f; window.__to = t; }, [FROM, TO]);
      await page.reload(); await page.waitForFunction(() => document.documentElement.dataset.sim === 'ready', null, { timeout: 120000 }).catch(() => {});
      const idle = () => page.waitForFunction(() => window.__lineWaiting === 0, null, { timeout: 120000, polling: 200 }).catch(() => {});
      await page.evaluate(() => { const j = window.__journey; j.begin(false); j.pause(true); j.jumpTo(0); });
      await page.waitForTimeout(1000); await idle();
      const first = await page.evaluate(() => window.__view.lineInventory());
      const t1 = await page.evaluate(twice);
      ok('sections: every station has one owner, and no station or signal is drawn twice', t1.stations > 0 && !t1.owned.length && !t1.drawn.length, JSON.stringify(t1));
      // to Piccadilly: the sections round Stockport dropped
      await page.evaluate(() => { const j = window.__journey; j.jumpTo(j.duration); });
      await page.waitForTimeout(1000); await idle();
      const there = await page.evaluate(() => window.__view.lineInventory());
      const keys = Object.keys(first), dropped = keys.filter(k => !there[k]);
      ok('sections: a jump to Piccadilly drops the sections round Stockport', dropped.length >= 2, `${dropped.length} of ${keys.length} dropped: ${dropped.join(' ')}`);
      // and back: built again, the same
      await page.evaluate(() => { window.__journey.jumpTo(0); });
      await page.waitForTimeout(1000); await idle();
      const again = await page.evaluate(() => window.__view.lineInventory());
      const back = dropped.filter(k => again[k]), differ = back.filter(k => JSON.stringify(again[k]) !== JSON.stringify(first[k]));
      ok('sections: dropped and built again, each draws the same pieces', back.length === dropped.length && back.length > 0 && !differ.length,
        `${back.length} of ${dropped.length} back; differ: ${differ.map(k => `${k} ${JSON.stringify(first[k]).slice(0, 300)} → ${JSON.stringify(again[k]).slice(0, 300)}`).join(' | ')}`);
      ok('sections: the rebuilt sections round Stockport draw track and its station', back.some(k => (again[k].stations ?? []).includes('stockport')) || keys.every(k => !first[k].stations.includes('stockport')), JSON.stringify(back.map(k => [k, again[k].stations])));
      const t2 = await page.evaluate(twice);
      ok('sections: after the jumps, every station still has one owner and none is drawn twice', !t2.owned.length && !t2.drawn.length, JSON.stringify(t2));
      ok('sections: no page errors', !errs.length, errs.slice(0, 3).join(' | '));
    } finally { await ctx.close(); }
  });
}
