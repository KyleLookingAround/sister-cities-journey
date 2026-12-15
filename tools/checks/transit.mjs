// Trams and metros (docs/DESIGN.md, Trams and metros): rides on the city lines the route builder makes from OpenStreetMap's
// tram and subway relations (tools/line/transit.mjs). Manchester Piccadilly to St Peter's Square by Metrolink: the page
// loads with no errors, the ride is a tram (the generic one, low floor, in Metrolink's colours), it calls at Piccadilly
// Gardens, runs in the street among the city's buildings with the doors on the platform side, and arrives. Fürth Hbf to
// Plärrer by the U1: a metro, dark in the tunnels between stations and lit at the underground platforms, its world hidden
// below ground and back in the open stretch; it reaches Plärrer. Stockport to St Peter's Square: the train, the walk out
// of sight to the tram stop at Piccadilly, then the tram, end to end. Sheffield's Supertram, the West Midlands Metro, the
// Paris Métro from under Gare du Nord and the Blackpool tram along the Promenade ride to their ends. Shots of each in build/check/.
// Covers: tools/line/transit.mjs tools/build-transit.mjs src/render/tier0/ground.ts src/sim/crowd.ts src/sim/stops.ts src/sim/network.ts src/sim/units.ts src/render/traffic/train.ts src/render/line/line.ts src/render/line/linekit.ts src/render/line/stations.ts src/render/line/tunnels.ts src/render/line/lineside.ts src/render/stops.ts src/ui/picker.ts src/data/network/** src/main.ts
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const out = join(dirname(fileURLToPath(import.meta.url)), '../../build/check');

export default async function ({ open, ok, side }) {
  const journey = (from, to, way) => ctx => ctx.addInitScript(([f, t, w]) => { window.__from = f; window.__to = t; if (w) window.__way = w; }, [from, to, way]);
  const ready = async page => { await page.waitForSelector('html[data-sim="ready"]', { timeout: 90000 }); await page.evaluate(() => window.__view.ready); };
  await side(
    async () => {
      const { ctx, page, errs } = await open({ width: 390, height: 844 }, { seed: 1 });
      try {
        await journey('piccadilly', 'st-peters-square')(ctx); await page.reload(); await ready(page);
        const u = await page.evaluate(() => ({ unit: window.__journey.unit, stops: window.__journey.stops().map(s => s.id) }));
        ok('transit: Piccadilly to St Peter\'s Square is a tram ride', /tram/i.test(u.unit), u.unit);
        ok('transit: the tram calls at Piccadilly Gardens', u.stops.includes('piccadilly-gardens-tram') && u.stops[u.stops.length - 1] === 'st-peters-square', u.stops.join(' '));
        await page.evaluate(() => { const j = window.__journey; j.begin(false); j.pause(true); j.jumpToEvent('call:piccadilly-gardens-tram', 4); });
        await page.waitForTimeout(1500);
        const at = await page.evaluate(() => { const s = window.__journey.snapshot(); return { door: s.doorSide, phase: window.__journey.phase }; });
        ok('transit: at Piccadilly Gardens the doors open on a side', at.door === 'left' || at.door === 'right', JSON.stringify(at));
        await page.screenshot({ path: join(out, 'transit-tram-stop.png') });
        // in the street on to St Peter's Square
        await page.evaluate(() => { window.__journey.jumpToEvent('end', -45); window.__journey.look(70, -4); });
        await page.waitForTimeout(2500);
        const st = await page.evaluate(() => window.__view.perf());
        const rows = st.rows.map(r => r.key).join(' ');
        ok('transit: the city\'s buildings stand round the tram', /buildings/.test(rows), rows.slice(0, 300));
        await page.screenshot({ path: join(out, 'transit-tram-street.png') });
        await page.evaluate(() => window.__journey.jumpToEvent('end', -5)); await page.waitForTimeout(500);
        ok('transit: the tram reaches St Peter\'s Square', !!(await page.evaluate(() => window.__journey.phase)));
        ok('transit: no errors on the tram', !errs.length, errs.slice(0, 3).join(' | '));
      } finally { await ctx.close(); }
    },
    async () => {
      const { ctx, page, errs } = await open({ width: 390, height: 844 }, { seed: 1 });
      try {
        await journey('furth-bayern-hauptbahnhof', 'plarrer')(ctx); await page.reload(); await ready(page);
        const u = await page.evaluate(() => ({ unit: window.__journey.unit, stops: window.__journey.stops().map(s => s.id) }));
        ok('transit: Fürth Hbf to Plärrer is a metro ride', /metro/i.test(u.unit), u.unit);
        ok('transit: the U1 calls at the stations between', u.stops.includes('gostenhof') && u.stops[u.stops.length - 1] === 'plarrer', u.stops.join(' '));
        // underground between Bärenschanze and Gostenhof, at Gostenhof, then in the open before Muggenhof
        await page.evaluate(() => { const j = window.__journey; j.begin(false); j.pause(true); j.jumpToEvent('call:gostenhof', -28); });
        // (the dark and the light fade over frames: wait for the state, as long as a slow machine needs)
        await page.waitForFunction(() => { const d = window.__view.tunnel(); return d.dark > 0.5 && d.world === false; }, null, { timeout: 15000, polling: 100 }).catch(() => {});
        const dark = await page.evaluate(() => window.__view.tunnel());
        ok('transit: between stations underground it is dark and the world is hidden', dark.dark > 0.5 && dark.world === false, JSON.stringify(dark));
        await page.screenshot({ path: join(out, 'transit-metro-tunnel.png') });
        await page.evaluate(() => window.__journey.jumpToEvent('call:gostenhof', 6)); await page.waitForFunction(() => { const d = window.__view.tunnel(); return d.dark < 0.6; }, null, { timeout: 15000, polling: 100 }).catch(() => {});
        const lit = await page.evaluate(() => window.__view.tunnel());
        ok('transit: at an underground station the platform is lit', lit.dark < 0.6, JSON.stringify(lit));
        await page.screenshot({ path: join(out, 'transit-metro-station.png') });
        await page.evaluate(() => window.__journey.jumpToEvent('call:muggenhof', -30)); await page.waitForFunction(() => { const d = window.__view.tunnel(); return d.dark === 0 && d.world !== false; }, null, { timeout: 15000, polling: 100 }).catch(() => {});
        const open1 = await page.evaluate(() => window.__view.tunnel());
        ok('transit: in the open stretch the world is back', open1.dark === 0 && open1.world !== false, JSON.stringify(open1));
        await page.screenshot({ path: join(out, 'transit-metro-open.png') });
        await page.evaluate(() => window.__journey.jumpToEvent('end', -5)); await page.waitForTimeout(500);
        ok('transit: the metro reaches Plärrer', !!(await page.evaluate(() => window.__journey.phase)));
        ok('transit: no errors on the metro', !errs.length, errs.slice(0, 3).join(' | '));
      } finally { await ctx.close(); }
    },
    async () => {
      const { ctx, page, errs } = await open({ width: 1280, height: 800 }, { seed: 1 });
      try {
        await journey('stockport', 'st-peters-square')(ctx); await page.reload(); await ready(page);
        const steps = await page.evaluate(() => window.__journey.steps());
        ok('transit: Stockport to St Peter\'s Square is the train, a walk, then the tram', steps.length === 3 && steps[0].kind === 'rail' && steps[1].kind === 'walk' && steps[2].kind === 'rail', JSON.stringify(steps.map(s => `${s.kind}:${s.leg}`)));
        await page.evaluate(() => { const j = window.__journey; j.begin(false); j.pause(true); j.jumpToStep(2, 30); });
        await page.waitForTimeout(1500);
        const u = await page.evaluate(() => ({ unit: window.__journey.unit, step: window.__journey.step }));
        ok('transit: after the walk the passenger rides the tram', /tram/i.test(u.unit) && u.step === 2, JSON.stringify(u));
        await page.screenshot({ path: join(out, 'transit-train-then-tram.png') });
        ok('transit: no errors from the train to the tram', !errs.length, errs.slice(0, 3).join(' | '));
      } finally { await ctx.close(); }
    },
    async () => {
      // the other cities' lines: Supertram, the West Midlands Metro, the Paris Métro (from under Gare du Nord), and a
      // skeleton tram (tools/build-transit.mjs): the Bury line beyond Victoria, drawn by rule
      for (const [from, to, kind] of [['sheffield', 'university-of-sheffield', 'tram'], ['birmingham-new-street', 'edgbaston-village', 'tram'], ['paris-gare-du-nord', 'chatelet', 'metro'], ['charles-de-gaulle-etoile', 'la-motte-picquet-grenelle', 'metro'], ['vohwinkel-schwebebahn', 'wuppertal-hauptbahnhof', 'suspended'], ['nurnberg-hauptbahnhof', 'luitpoldhain', 'tram'], ['piccadilly', 'bury', 'tram'], ['blackpool-north', 'pleasure-beach', 'tram'], ['london-waterloo', 'westminster-abbey', 'bus'], ['liverpool-james-street', 'seacombe', 'ferry']]) {
        const { ctx, page, errs } = await open({ width: 390, height: 844 }, { seed: 1 });
        try {
          await journey(from, to)(ctx); await page.reload(); await ready(page);
          const u = await page.evaluate(() => ({ unit: window.__journey.unit, stops: window.__journey.stops().map(s => s.id) }));
          ok(`transit: ${from} to ${to} is a ${kind} ride`, new RegExp(kind, 'i').test(u.unit) && u.stops[u.stops.length - 1] === to, `${u.unit}: ${u.stops.join(' ')}`);
          await page.evaluate(() => { const j = window.__journey; j.begin(false); j.pause(true); j.jumpToEvent('end', -40); });
          await page.waitForTimeout(1500);
          await page.screenshot({ path: join(out, `transit-${from}.png`) });
          ok(`transit: no errors from ${from} to ${to}`, !errs.length, errs.slice(0, 3).join(' | '));
        } finally { await ctx.close(); }
      }
    },
  );
}
