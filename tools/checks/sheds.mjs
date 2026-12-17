// Stations drawn as mapped: at each station here with a train shed in its data (OSM's roof or station outline over its
// tracks, kind 'shed'), the shed is drawn, glass and ribs (London Paddington's 72-point roof over 17 platforms,
// Bristol Temple Meads' curved one, Manchester Piccadilly's four spans, Cork Kent's); and a platform mapped with a
// shelter has its glass shelter (Preda on the Albula, an island and a side platform with the track drawn a metre off);
// and no errors. Screenshots in build/check/.
// Covers: src/sim/seat.ts src/sim/tier0.ts src/render/line/stations.ts
import { join } from 'node:path';

// (each with the least glass that covers it, about half what's drawn: a shed drawn only as a sliver, where an
// irregular outline was full width once, falls short)
const SHEDS = [
  { place: 'london-paddington', from: 'london-paddington', to: 'bristol-temple-meads', at: 'start', min: 1500 },
  { place: 'bristol-temple-meads', from: 'london-paddington', to: 'bristol-temple-meads', at: 'end', min: 750 },
  { place: 'piccadilly', from: 'stockport', to: 'piccadilly', at: 'end', min: 1000 },
  { place: 'cork-kent', from: 'dublin-heuston', to: 'cork-kent', at: 'end', min: 130 },
];
// (Preda's platforms' other glass is 36 triangles; its shelter adds as many again)
const SHELTERS = [{ place: 'preda', from: 'thusis', to: 'st-moritz', call: 'preda', date: '2027-01-20', min: 60 }];

export default async function ({ open, ok, side, out }) {
  // (the triangles of each named mesh under the station's group, null until the group is built)
  const COUNT = ([place, names]) => {
    const out = {}; let g = null; window.__view.scene().traverse(o => { if (o.name === `station:${place}`) g = o; });
    if (!g) return null;
    g.traverse(o => { if (names.includes(o.name) && o.geometry) out[o.name] = (out[o.name] ?? 0) + (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; });
    return out;
  };
  const drawn = async (page, place, names) => page.evaluate(COUNT, [place, names]);
  // waits until the station's first named mesh reaches its least, or 400 frames have passed (the section built round
  // the camera: counted in frames, and done as soon as it's there, as a slow runner draws few frames a second)
  const built = async (page, place, names, min) => {
    await page.evaluate(() => { window.__frames = 0; });
    await page.waitForFunction(([count, place, names, min]) => {
      const out = (0, eval)(`(${count})`)([place, names]);
      return window.__frames > 400 || (!!out && (out[names[0]] ?? 0) >= min);
    }, [COUNT.toString(), place, names, min], { timeout: 240000, polling: 1000 }).catch(() => {});
  };
  await side(...SHEDS.map(s => async () => {
    const { ctx, page, errs } = await open({ width: 900, height: 600 }, { seed: 1 });
    try {
      await ctx.addInitScript(([f, t]) => { window.__from = f; window.__to = t; }, [s.from, s.to]);
      await page.reload(); await page.waitForFunction(() => document.documentElement.dataset.sim === 'ready', null, { timeout: 180000 }).catch(() => {});
      await page.evaluate(() => window.__view?.ready).catch(() => {});
      await page.evaluate(at => { const j = window.__journey; j.begin(false); j.pause(true); j.jumpTo(at === 'end' ? j.duration - 5 : 5); }, s.at);
      await built(page, s.place, ['shed-glass', 'shed-ribs'], s.min);
      const d = await drawn(page, s.place, ['shed-glass', 'shed-ribs']);
      await page.screenshot({ path: join(out, `sheds-${s.place}.png`) });
      ok(`sheds: ${s.place}'s mapped train shed is drawn`, !!d && (d['shed-glass'] ?? 0) >= s.min && (d['shed-ribs'] ?? 0) >= s.min * 10, JSON.stringify(d));
      ok(`sheds: ${s.place}, no errors`, !errs.length, errs.slice(0, 2).join(' | '));
    } finally { await ctx.close(); }
  }), ...SHELTERS.map(s => async () => {
    const { ctx, page, errs } = await open({ width: 900, height: 600 }, { seed: 1, date: s.date });
    try {
      await ctx.addInitScript(([f, t]) => { window.__from = f; window.__to = t; }, [s.from, s.to]);
      await page.reload(); await page.waitForFunction(() => document.documentElement.dataset.sim === 'ready', null, { timeout: 180000 }).catch(() => {});
      await page.evaluate(() => window.__view?.ready).catch(() => {});
      await page.evaluate(id => { const j = window.__journey; j.begin(false); j.pause(true); const e = j.events().find(e => e.id === `call:${id}`) ?? j.events().find(e => e.id.includes(id)); j.jumpTo(e ? e.t + 10 : 0); }, s.call);
      await built(page, s.place, ['glass'], s.min);
      const d = await drawn(page, s.place, ['glass']);
      ok(`sheds: ${s.place}'s mapped platform shelter is drawn`, !!d && (d.glass ?? 0) >= s.min, JSON.stringify(d));
      ok(`sheds: ${s.place}, no errors`, !errs.length, errs.slice(0, 2).join(' | '));
    } finally { await ctx.close(); }
  }));
}
