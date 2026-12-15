// A line drawn in sections draws the same whichever order they're built in (src/render/line.ts: each section claims its
// tracks and stations the first time it's built, after the sections of the legs before it nearby, and keeps them), on a
// short line (Stockport to Piccadilly, its long neighbours sectioned) and a long one (Bristol Temple Meads to London
// Paddington, 190 km, in sections throughout, its tracks streamed in as the train nears them). Each journey is visited
// at its start, its end, its start and its end again: at each end a section the train stands in draws track (where its leg is sectioned; another's there may have none, each
// track drawn once) and the
// end's station is drawn; every section dropped and built again draws the same pieces (its meshes, its pieces of the
// shared blocks, its stations, named landmarks and signals); and throughout, every station has one owner and no station
// or signal is drawn twice. Screenshots of a failure go to build/check/.
// Covers: src/render/line.ts src/render/stations.ts src/render/landmarks.ts src/render/lineside.ts src/render/shared-kits.ts src/page/line.ts src/page/hooks.ts src/app/network.ts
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
      const idle = () => page.waitForFunction(() => window.__lineWaiting === 0, null, { timeout: 120000, polling: 200 }).catch(() => {});
      await page.evaluate(() => { const j = window.__journey; j.begin(false); j.pause(true); });
      const seen = { start: [], end: [] };
      for (const end of ['start', 'end', 'start', 'end']) {
        await page.evaluate(e => { const j = window.__journey; j.jumpTo(e === 'end' ? j.duration : 0); }, end);
        await page.waitForTimeout(1000); await idle();
        seen[end].push(await page.evaluate(() => window.__view.lineInventory()));
        const h = await page.evaluate(here), want = end === 'end' ? TO : FROM;
        ok(`sections: ${name}, at its ${end} a section where the train is draws track and ${want}'s station is drawn`, (!h.rails.length || h.rails.some(r => r > 0)) && h.stations.includes(want), JSON.stringify(h));
        const t = await page.evaluate(twice);
        ok(`sections: ${name}, at its ${end} every station has one owner and no station or signal is drawn twice`, t.stations > 0 && !t.owned.length && !t.drawn.length, JSON.stringify(t));
      }
      // each end's sections, dropped by the jump to the other end and built again: the same
      for (const end of ['start', 'end']) {
        const [a, b] = seen[end], keys = Object.keys(a).filter(k => b[k]), differ = keys.filter(k => changes(a[k], b[k]) !== '');
        ok(`sections: ${name}, the sections round its ${end} built again draw the same pieces`, keys.length > 0 && !differ.length, `${keys.length} compared; differ: ${differ.map(k => `${k} ${changes(a[k], b[k])}`).join(' | ')}`);
      }
      ok(`sections: ${name}, no page errors`, !errs.length, errs.slice(0, 3).join(' | '));
    } finally { await ctx.close(); }
  });
}
