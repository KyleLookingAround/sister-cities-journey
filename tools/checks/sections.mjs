// A line drawn in sections draws the same whichever order they're built in (src/render/line/line.ts: each section claims its
// tracks and stations the first time it's built, after the sections of the legs before it nearby, and keeps them), on a
// short line (Stockport to Piccadilly, its long neighbours sectioned) and a long one (Bristol Temple Meads to London
// Paddington, 190 km, in sections throughout, its tracks streamed in as the train nears them). At the start screen every
// section within sight of the camera is built (none the train stands in missing: it once showed with no track round the
// train while the sections waited for the rail's level). Each journey is visited at its start, its end, its start, its
// end, its start, its end, its start and its end again: at each end a section the train stands in draws track (where its leg is sectioned; another's there may have none, each
// track drawn once) and the
// end's station is drawn; every section dropped and built again draws the same pieces (its meshes, its pieces of the
// shared blocks, its stations, named landmarks and signals); and throughout, every station has one owner and no station
// or signal is drawn twice (each end's sections compared on its second and third visits: built first before the start screen at
// the rail's level as it was then, or before the ground's cover round them was in, they're built again on their own); at every visit, once the view
// settles, every section within sight is built (the first jump, to Piccadilly right after the start, finds Oxford Road's two short
// legs, each one section, not yet built: they must be by then); and on Stockport to Piccadilly every station, landmark
// and signal has the owner it has with the legs up to 15 km built whole (window.__lineWhole), as before they were
// sectioned. Screenshots of a failure go to build/check/.
// Covers: src/render/line/line.ts src/render/line/stations.ts src/render/line/landmarks.ts src/render/line/lineside.ts src/render/line/shared-kits.ts src/page/line.ts src/page/hooks.ts src/app/network.ts
const JOURNEYS = [['stockport', 'piccadilly'], ['bristol-temple-meads', 'london-paddington']];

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

/** Where the train is: whether the section it stands in (if its leg is sectioned) draws track, and the stations drawn. */
const here = () => {
  let root = null; window.__view.scene().traverse(o => { if (o.userData?.sections) root = o; });
  const { x, z } = window.__view.camera(), inv = window.__view.lineInventory();
  const at = (root?.userData.sections ?? []).filter(s => s.group && x >= s.box[0] - 50 && x <= s.box[2] + 50 && z >= s.box[1] - 50 && z <= s.box[3] + 50);
  const stations = []; window.__view.scene().traverse(o => { if (o.name.startsWith('station:')) stations.push(o.name.slice(8)); });
  return { sections: at.map(s => `${s.leg.id}@${Math.round(s.a)}`), rails: at.map(s => inv[`${s.leg.id}@${Math.round(s.a)}`]?.meshes.rail ?? 0), stations };
};

/** What differs between two inventories of a section, entry by entry. */
const changes = (a, b) => ['meshes', 'kits', 'stations', 'landmarks', 'signals'].flatMap(f => {
  const x = a[f], y = b[f];
  if (Array.isArray(x)) return JSON.stringify(x) === JSON.stringify(y) ? [] : [`${f} ${JSON.stringify(x)} → ${JSON.stringify(y)}`];
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].filter(k => x[k] !== y[k]).map(k => `${f}.${k} ${x[k]} → ${y[k]}`);
}).join(', ');

export default async function ({ open, ok, side }) {
  for (const [FROM, TO] of JOURNEYS) await side(async () => {
    const { ctx, page, errs } = await open({ width: 640, height: 360 }, { seed: 1 });
    const name = `${FROM} to ${TO}`;
    try {
      await ctx.addInitScript(([f, t]) => { window.__from = f; window.__to = t; }, [FROM, TO]);
      await page.reload(); await page.waitForFunction(() => document.documentElement.dataset.sim === 'ready', null, { timeout: 120000 }).catch(() => {});
      // at the start screen, every section the camera could see is built: none the train stands in missing, none still to come
      await page.waitForFunction(() => !window.__loading?.shown, null, { timeout: 120000 }).catch(() => {});
      const atStart = await page.evaluate(() => {
        let root = null; window.__view.scene().traverse(o => { if (o.userData?.sections) root = o; });
        const { x, z } = window.__view.camera();
        const d = s => Math.hypot(Math.max(s.box[0] - x, 0, x - s.box[2]), Math.max(s.box[1] - z, 0, z - s.box[3]));
        const missing = (root?.userData.sections ?? []).filter(s => !s.group && d(s) === 0).map(s => `${s.leg.id}@${Math.round(s.a)}`);
        return { missing, waiting: window.__lineWaiting ?? null, sections: root?.userData.sections.length ?? 0 };
      });
      ok(`sections: ${name}, at the start screen every section the train stands in is built, and none within sight is still to come`, atStart.sections > 0 && !atStart.missing.length && atStart.waiting === 0, JSON.stringify(atStart));
      const idle = () => page.waitForFunction(() => window.__lineWaiting === 0, null, { timeout: 120000, polling: 200 }).catch(() => {});
      await page.evaluate(() => { const j = window.__journey; j.begin(false); j.pause(true); });
      const seen = { start: [], end: [] };
      for (const end of ['start', 'end', 'start', 'end', 'start', 'end']) {
        await page.evaluate(e => { const j = window.__journey; j.jumpTo(e === 'end' ? j.duration : 0); }, end);
        await page.waitForTimeout(1000); await idle();
        // (every section within sight built once the view settles, a leg built as one section among them: the first
        // jump, to the far end right after the start, finds Oxford Road's two legs at Piccadilly not yet built)
        const sight = await page.evaluate(() => {
          let root = null; window.__view.scene().traverse(o => { if (o.userData?.sections) root = o; });
          const { x, z } = window.__view.camera(), all = root?.userData.sections ?? [];
          const d = s => Math.hypot(Math.max(s.box[0] - x, 0, x - s.box[2]), Math.max(s.box[1] - z, 0, z - s.box[3]));
          const near = all.filter(s => d(s) <= 3000);
          return { near: near.length, missing: near.filter(s => !s.group).map(s => `${s.leg.id}@${Math.round(s.a)}`), whole: near.filter(s => s.whole).map(s => `${s.leg.id}${s.group ? '' : ' (missing)'}`) };
        });
        const wantWhole = FROM === 'stockport' && end === 'end' ? ['piccadilly-oxford-road', 'oxford-road-piccadilly'] : [];
        ok(`sections: ${name}, at its ${end} every section within sight is built once the view settles${wantWhole.length ? ', Oxford Road\'s two legs among them' : ''}`, sight.near > 0 && !sight.missing.length && wantWhole.every(id => sight.whole.includes(id)), JSON.stringify(sight));
        seen[end].push(await page.evaluate(() => window.__view.lineInventory()));
        const h = await page.evaluate(here), want = end === 'end' ? TO : FROM;
        ok(`sections: ${name}, at its ${end} a section where the train is draws track and ${want}'s station is drawn`, (!h.rails.length || h.rails.some(r => r > 0)) && h.stations.includes(want), JSON.stringify(h));
        const t = await page.evaluate(twice);
        ok(`sections: ${name}, at its ${end} every station has one owner and no station or signal is drawn twice`, t.stations > 0 && !t.owned.length && !t.drawn.length, JSON.stringify(t));
      }
      // each end's sections, dropped by the jump to the other end and built again: the same
      for (const end of ['start', 'end']) {
        const [a, b] = seen[end].slice(1), keys = Object.keys(a).filter(k => b[k]), differ = keys.filter(k => changes(a[k], b[k]) !== '');
        ok(`sections: ${name}, the sections round its ${end} built again draw the same pieces`, keys.length > 0 && !differ.length, `${keys.length} compared; differ: ${differ.map(k => `${k} ${changes(a[k], b[k])}`).join(' | ')}`);
      }
      // the owners as when the legs up to 15 km were built whole (every section of them claimed, built or not), after the
      // same jumps both ways (the long legs' sections at each end claimed too)
      if (FROM === 'stockport') {
        const owners = await page.evaluate(() => window.__view.lineOwners(true));
        await ctx.addInitScript(() => { window.__lineWhole = true; });
        await page.reload(); await page.waitForFunction(() => document.documentElement.dataset.sim === 'ready', null, { timeout: 120000 }).catch(() => {});
        await page.waitForFunction(() => !!window.__view?.lineOwners(), null, { timeout: 120000 }).catch(() => {});
        await page.evaluate(() => { const j = window.__journey; j.begin(false); j.pause(true); });
        for (const end of ['end', 'start']) { await page.evaluate(e => { const j = window.__journey; j.jumpTo(e === 'end' ? j.duration : 0); }, end); await page.waitForTimeout(1000); await idle(); }
        const whole = await page.evaluate(() => window.__view.lineOwners(true));
        const diff = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => JSON.stringify(a[k]) !== JSON.stringify(b[k])).map(k => `${k}: ${JSON.stringify(a[k])} → ${JSON.stringify(b[k])}`);
        const d = ['stations', 'landmarks', 'signals'].flatMap(k => diff(whole[k], owners[k]).map(x => `${k} ${x}`));
        ok(`sections: ${name}, every station, landmark and signal has the owner it has with the legs built whole`, !d.length && Object.keys(whole.stations).length > 0, d.slice(0, 8).join(' | '));
      }
      ok(`sections: ${name}, no page errors`, !errs.length, errs.slice(0, 3).join(' | '));
    } finally { await ctx.close(); }
  });
}
