// Road traffic (docs/DESIGN.md, Road traffic): on Stockport to Piccadilly, at the viaduct in the morning rush, cars,
// vans and buses are drawn on the streets round the line; the same moment draws the same traffic (it's a function of
// the clock, not chance); on Low there's a third as much; and no errors. And on the Metrolink in the street from
// Piccadilly to St Peter's Square, traffic round the tram but none where the tram is (it waits behind it). And at the
// Kneippallee level crossing on the Rangaubahn, vehicles waiting on both sides while the barriers are down, and cars
// parked in its park-and-ride and at the kerbs; and the same with the line forced to tier 0 (its streets, crossings
// and kerbs from the open map tiles alone). And round the viaduct, vehicles queued at traffic lights and giving way
// at junctions, and none standing in each other where streets cross. And round Stockport at tier 0, the traffic on its
// one-way streets going only their way and the cars at their kerbs facing it. And on the Metrolink, lights where it
// runs through a junction and the other trams never in each other.
// Shots in build/check/.
// Covers: src/render/traffic/roads.ts src/render/traffic/road-junctions.ts src/render/traffic/tram-hold.ts src/render/line/junctions.ts
import { join } from 'node:path';

export default async function ({ open, ok, side, out, slow = 1 }) {
  const ready = async page => { await page.waitForSelector('html[data-sim="ready"]', { timeout: 90000 }); await page.evaluate(() => window.__view.ready); };
  const at = async (page, low) => {
    if (low) { await page.evaluate(() => { const k = 'twin-towns-prefs-v1', p = JSON.parse(localStorage.getItem(k) || '{}'); p.quality = 'low'; localStorage.setItem(k, JSON.stringify(p)); }); await page.reload(); }
    await ready(page);
    await page.evaluate(() => { const j = window.__journey; j.begin(false); j.pause(true); j.jumpToEvent('feature:stockport-viaduct', -5); });
    // (the squares round it streamed in: none still wanted three looks running, or as near as it gets in a bounded
    // wait; then two counts at the same journey time, a few frames apart, taken again until the world held the same
    // tiles for both, counted not timed)
    await page.waitForFunction(() => { const w = window.__view.stats().world; window.__settle = w && w.pending === 0 ? (window.__settle ?? 0) + 1 : 0; return window.__settle >= 3; }, null, { timeout: 40000, polling: 500 }).catch(() => {});
   
    let a = -1, b = -2;
    for (let k = 0; k < 12; k++) {
      const x = await page.evaluate(() => ({ n: window.__view.roads(), w: window.__view.stats().world }));
      await page.evaluate(() => new Promise(r => { let f = 0; const step = () => (++f >= 4 ? r() : requestAnimationFrame(step)); requestAnimationFrame(step); }));
      const y = await page.evaluate(() => ({ n: window.__view.roads(), w: window.__view.stats().world }));
      a = x.n; b = y.n;
      if (x.w.tiles === y.w.tiles && x.w.pending === 0 && y.w.pending === 0) break;
    }
    return { a, b };
  };
  // every level crossing, by rule: while its barriers are down, vehicles wait behind them on both sides of the line
  // (the Kneippallee crossing on the Rangaubahn, whose short pieces of street carry little traffic of their own); and
  // the same line forced to tier 0 (tier 0: its streets, crossings and kerbs from the open map tiles alone, no built
  // squares), by the same rules
  const crossing = async tier => {
    const what = tier === 0 ? ' (tier 0, from the map tiles)' : '';
    const { ctx, page, errs } = await open({ width: 1280, height: 800 }, { seed: 1 });
    // (diagnosis only: the map tiles' answers by host and status, and the failed requests' errors, in the crossing's
    // report, so a provider refusing or rate-limiting the runners shows as such; 13 December 2026 two runs saw 36 and
    // 42 tiles fail and nothing said why)
    const answers = {}, tally = (k) => { answers[k] = (answers[k] ?? 0) + 1; }, tile = u => /\.pbf(\?|$)/.test(u);
    page.on('response', r => { if (tile(r.url())) tally(`${new URL(r.url()).host} ${r.status()}`); });
    page.on('requestfailed', r => { if (tile(r.url())) tally(`${new URL(r.url()).host} ${r.failure()?.errorText ?? 'failed'}`); });
    try {
      await ready(page).catch(() => {});
      await ctx.addInitScript(t => { window.__from = 'cadolzburg'; window.__to = 'nurnberg-hauptbahnhof'; if (t !== null) window.__tier = t; }, tier);
      await page.reload({ waitUntil: 'load' });
      await page.waitForFunction(() => document.documentElement.dataset.sim === 'ready' && window.__journey && window.__from === 'cadolzburg', null, { timeout: 90000, polling: 250 });
      await page.evaluate(() => window.__view.ready);
      // (jumped there held 40 s before the train, the world round it streamed in first: nothing pending three looks
      // running, a bounded wait; then ridden at 4x and the Kneippallee crossing itself looked at every frame until both
      // its sides are queued or the train is past it, by the journey's clock, so a slow machine only takes longer)
      await page.evaluate(() => { const j = window.__journey; j.begin(false); j.pause(true); j.setRate(4); j.jumpTo(j.timeNear(49.450988, 10.943649, -40)); });
      // (at tier 0 the streets come from OpenFreeMap's tiles over the network: settled only once some are in and made
      // into squares, a longer bounded wait)
      await page.waitForFunction(() => { const w = window.__view.stats().world, osm = !w?.osm || (w.osm.tiles > 0 && w.osm.squares > 0); window.__settle = w && w.pending === 0 && osm ? (window.__settle ?? 0) + 1 : 0; return window.__settle >= 3; }, null, { timeout: tier === 0 ? 120000 : 60000, polling: 500 }).catch(() => {});
      // (and the street over the crossing itself in, within 8 m of it, a bounded wait stretched by the runner's slowness:
      // at tier 0 its own tile may come after the others. Never in, it fails as that, not as no vehicles waiting: a slow
      // runner once read the crossing's missing streets as 0 vehicles, and its retry ran the shard past its limit, 18 December)
      await page.waitForFunction(() => window.__view.streetsNear(49.450988, 10.943649, 8) > 0, null, { timeout: (tier === 0 ? 90000 : 30000) * slow, polling: 500 }).catch(() => {});
      const osm = await page.evaluate(() => ({ ...(window.__view.stats().world?.osm ?? {}), streetsNear: window.__view.streetsNear(49.450988, 10.943649, 30), atCrossing: window.__view.streetsNear(49.450988, 10.943649, 8) }));
      osm.answers = answers;
      if (tier === 0 && !(osm.tiles > 0)) { ok(`roads${what}: the map tiles came (none did: ${JSON.stringify(osm)}; the rest of this part needs them)`, false, JSON.stringify(osm)); return; }
      if (!(osm.atCrossing > 0)) { ok(`roads${what}: the streets over the Kneippallee crossing came in (they never arrived within ${Math.round((tier === 0 ? 90 : 30) * slow)} s; the vehicles waiting at it need them)`, false, JSON.stringify(osm)); return; }
      await page.evaluate(() => {
        const j = window.__journey, w = window, end = j.timeNear(49.450988, 10.943649, 10);
        w.__crossLook = { frames: 0, best: null, parked: 0, done: false };
        const look = () => {
          const r = w.__crossLook; if (r.done) return; r.frames++; r.parked = Math.max(r.parked, w.__view.parked());
          const q = w.__view.roadQueues().find(q => Math.hypot((q.lat - 49.450988) * 111000, (q.lon - 10.943649) * 72000) < 25);
          if (q && (!r.best || Math.min(q.a, q.b) > Math.min(r.best.a, r.best.b))) r.best = q;
          if ((r.best && r.best.a >= 2 && r.best.b >= 2) || j.t >= end) r.done = true; else requestAnimationFrame(look);
        };
        j.pause(false); requestAnimationFrame(look);
      });
      await page.waitForFunction(() => window.__crossLook.done, null, { timeout: 180000, polling: 250 }).catch(() => {});
      const cross = await page.evaluate(() => window.__crossLook);
      ok(`roads${what}: at the Kneippallee level crossing with its barriers down, vehicles wait on both sides`, !!cross.best && cross.best.a >= 2 && cross.best.b >= 2, JSON.stringify({ ...cross, osm }));
      // and the park-and-ride by the crossing (a mapped car park) and the kerbs round it have cars parked
      ok(`roads${what}: parked cars round it`, cross.parked >= 20, `${cross.parked} parked`);
      await page.screenshot({ path: join(out, `roads-crossing${tier === 0 ? '-tier0' : ''}.png`) });
      ok(`roads${what}: no errors at the crossing`, !errs.length, errs.slice(0, 3).join(' | '));
    } finally { await ctx.close(); }
  };
  // one-way streets (the map's oneway, at tier 0 from the open map tiles' transportation lines): round Stockport forced
  // to tier 0, every frame of 30 journey seconds looked at, the vehicles on its one-way streets going their way and the
  // cars parked at their kerbs all facing it, from where each stands and its heading alone
  const oneWay = async () => {
    const { ctx, page, errs } = await open({ width: 1280, height: 800 }, { seed: 1 });
    try {
      await ready(page).catch(() => {});
      await ctx.addInitScript(() => { window.__tier = 0; });
      await page.reload({ waitUntil: 'load' });
      await page.waitForFunction(() => document.documentElement.dataset.sim === 'ready' && window.__journey && window.__tier === 0, null, { timeout: 90000, polling: 250 });
      await page.evaluate(() => window.__view.ready);
      await page.evaluate(() => { const j = window.__journey; j.begin(false); j.pause(true); j.jumpToEvent('feature:stockport-viaduct', -5); });
      // (the streets and kerbs round the start are waited for, once more if they're slow; if they still aren't all in, the
      // look goes ahead and its lines say so, as the reason for any it fails)
      const settle = () => page.waitForFunction(() => { const w = window.__view.stats().world, osm = !w?.osm || (w.osm.tiles > 0 && w.osm.squares > 0); window.__settle = w && w.pending === 0 && osm ? (window.__settle ?? 0) + 1 : 0; return window.__settle >= 3; }, null, { timeout: 120000, polling: 500 }).then(() => true, () => false);
      const settled = await settle() || await settle();
      const world = await page.evaluate(() => { const w = window.__view.stats().world; return { pending: w?.pending ?? null, squares: w?.osm?.squares ?? null }; });
      const loaded = settled ? `settled (squares ${world.squares})` : `the world hadn't finished loading (pending ${world.pending}, squares ${world.squares})`;
      await page.evaluate(() => {
        const j = window.__journey, w = window, t0 = j.snapshot().clock; w.__owLook = { frames: 0, streets: 0, most: 0, with: 0, against: 0, parkedWith: 0, parkedAgainst: 0, done: false };
        const look = () => {
          const r = w.__owLook; if (r.done) return; const q = w.__view.oneWay(); r.frames++;
          r.streets = Math.max(r.streets, q.streets); r.most = Math.max(r.most, q.with); r.with += q.with; r.against += q.against; r.parkedWith = Math.max(r.parkedWith, q.parkedWith); r.parkedAgainst += q.parkedAgainst;
          if (j.snapshot().clock >= t0 + 30) { r.done = true; j.pause(true); } else requestAnimationFrame(look);
        };
        j.setRate(1); j.pause(false); requestAnimationFrame(look);
      });
      // (the clock counts at most 0.25 s a frame, src/app/clock.ts, so its 30 journey seconds take 120 frames on any machine,
      // and a slow runner draws this street scene at under one a second: the look is waited for while its frames keep
      // coming, a minute at a time, up to eight minutes, stretched like any wait; it stops early only when none came)
      for (let waited = 0; waited < 480000; waited += 60000) {
        const f0 = await page.evaluate(() => window.__owLook.frames);
        if (await page.waitForFunction(() => window.__owLook.done, null, { timeout: 60000, polling: 500 }).then(() => true, () => false)) break;
        if (await page.evaluate(() => window.__owLook.frames) === f0) break;
      }
      const ow = await page.evaluate(() => window.__owLook);
      // (counted from where each stands, a vehicle of a street meeting or running beside a one-way one can be taken for
      // its own: a few in a hundred are allowed, where one going the wrong way would be half of them)
      ok('roads (tier 0): traffic on the one-way streets goes only their way', ow.done && ow.streets > 0 && ow.most >= 3 && ow.against <= ow.with * 0.02, `${loaded}; ${JSON.stringify(ow)}`);
      // (kerb cars on one-way streets are in view mostly in the opening frames: car parks take most of the parked cars drawn)
      const fewParked = ow.parkedWith >= 3 ? '' : settled ? 'no kerb cars on one-way streets in view; ' : 'too few seen because ';
      ok('roads (tier 0): cars parked at their kerbs face their way', ow.parkedWith >= 3 && ow.parkedAgainst === 0, `${fewParked}${loaded}; ${JSON.stringify(ow)}`);
      ok('roads (tier 0): no errors on the one-way streets', !errs.length, errs.slice(0, 3).join(' | '));
    } finally { await ctx.close(); }
  };
  await side(async () => {
    const { ctx, page, errs } = await open({ width: 1280, height: 800 }, { seed: 1 });
    try {
      const high = await at(page, false);
      ok('roads: cars, vans and buses on the streets round the line in the morning rush', high.a >= 30, JSON.stringify(high));
      ok('roads: the same moment draws the same traffic', high.a === high.b, JSON.stringify(high));
      // parked cars round Stockport: at the kerbs of its residential streets as well as in its car parks, and none on the
      // railway (a car park's mapped outline can reach over the track)
      const pk = await page.evaluate(() => window.__view.parkedStats());
      ok('roads: cars parked at the kerbs and in the car parks, none on the track', pk.kerb >= 20 && pk.lot >= 1 && pk.onTrack === 0, JSON.stringify(pk));
      await page.screenshot({ path: join(out, 'roads-viaduct.png') });
      // the junctions round it (src/render/traffic/road-junctions.ts): vehicles queued at the lights and giving way, and none
      // standing in each other where streets cross (every frame of 20 journey seconds looked at in the page, by its
      // clock, so a slow machine looks at the same stretch)
      await page.evaluate(() => {
        const j = window.__journey, w = window, t0 = j.snapshot().clock; w.__jLook = { frames: 0, red: 0, give: 0, lights: 0, giveWays: 0, clashFrames: 0, done: false };
        const look = () => {
          const r = w.__jLook; if (r.done) return; const q = w.__view.roadJunctions(); r.frames++;
          r.red = Math.max(r.red, q.atRed); r.give = Math.max(r.give, q.givingWay); r.lights = Math.max(r.lights, q.lights); r.giveWays = Math.max(r.giveWays, q.giveWay); if (q.clashes) r.clashFrames++;
          if (j.snapshot().clock >= t0 + 20) { r.done = true; j.pause(true); } else requestAnimationFrame(look);
        };
        j.setRate(1); j.pause(false); requestAnimationFrame(look);
      });
      await page.waitForFunction(() => window.__jLook.done, null, { timeout: 300000, polling: 500 }).catch(() => {});
      const jn = await page.evaluate(() => window.__jLook);
      // (the vehicles waiting at red counted on every street drawn, the lights only within 350 m: the queue is the test)
      ok('roads: vehicles queue at the traffic lights', jn.frames >= 20 && jn.red >= 2, JSON.stringify(jn));
      ok('roads: and give way at the junctions without them', jn.giveWays > 0 && jn.give >= 2, JSON.stringify(jn));
      ok('roads: none drive through each other where streets cross', jn.frames >= 20 && jn.clashFrames <= Math.max(2, jn.frames * 0.05), JSON.stringify(jn));
      const low = await at(page, true);
      ok('roads: on Low there is less of it', low.a > 0 && low.a < high.a * 0.6, JSON.stringify({ high: high.a, low: low.a }));
      ok('roads: no errors', !errs.length, errs.slice(0, 3).join(' | '));
    } finally { await ctx.close(); }
  }, () => crossing(null), () => crossing(0), oneWay, async () => {
    const { ctx, page, errs } = await open({ width: 1280, height: 800 }, { seed: 1 });
    try {
      // (the first page's start finished before the reload, then the tram's journey loaded and its sim ready)
      await ready(page).catch(() => {});
      await ctx.addInitScript(() => { window.__from = 'piccadilly'; window.__to = 'st-peters-square'; });
      await page.reload({ waitUntil: 'load' });
      await page.waitForFunction(() => document.documentElement.dataset.sim === 'ready' && window.__journey && window.__from === 'piccadilly', null, { timeout: 90000, polling: 250 });
      await page.evaluate(() => window.__view.ready);
      // (ridden from the start at 16x: out of Piccadilly and on to Piccadilly Gardens it crosses streets at a slant and
      // runs along them; every frame of the journey's first four minutes counted in the page, by its clock, so a slow
      // machine counts the same stretch and a car passing through the tram for a moment is seen)
      await page.evaluate(() => {
        const j = window.__journey, w = window, t0 = j.snapshot().clock; w.__tramLook = { frames: 0, clashFrames: 0, most: 0, drawn: 0, trams: 0, lights: 0, overlap: 0, done: false };
        const look = () => {
          const r = w.__tramLook, s = j.snapshot(); if (r.done) return;
          r.frames++; const c = w.__view.roadClash(); if (c) { r.clashFrames++; r.most = Math.max(r.most, c); } r.drawn = Math.max(r.drawn, w.__view.roads());
          const h = w.__view.tramHold(); if (h) { r.trams++; r.lights = Math.max(r.lights, h.lights); r.overlap = Math.max(r.overlap, h.overlap); }
          if (s.clock >= t0 + 240 || j.phase === 'arrived') r.done = true; else requestAnimationFrame(look);
        };
        j.begin(false); j.setRate(16); j.pause(false); requestAnimationFrame(look);
      });
      await page.waitForFunction(() => window.__tramLook.done, null, { timeout: 240000, polling: 500 }).catch(() => {});
      const seen = await page.evaluate(() => window.__tramLook);
      ok('roads: traffic round the tram in the street', seen.done && seen.frames >= 20 && seen.drawn > 0, JSON.stringify(seen));
      ok('roads: none of it where the tram is', seen.clashFrames === 0, JSON.stringify(seen));
      // the line's other trams (src/render/traffic/tram-hold.ts): lights where the line runs through a junction, and never one
      // tram standing in another on the track (held behind the one ahead, the one ahead of the passenger's kept ahead)
      ok('roads: the other trams stop at the lights and never run into each other', seen.trams > 0 && seen.lights >= 1 && seen.overlap <= 0.5, JSON.stringify(seen));
      await page.screenshot({ path: join(out, 'roads-tram.png') });
      // the passenger's own tram waits at the street's lights (its journey's waits), and the road's lights there are
      // held red for it, the cross traffic going: jumped to 10 s before its first wait and every frame looked at, by
      // the journey's clock, until 10 s after it
      await page.evaluate(() => {
        const j = window.__journey, w = window, tl = w.__view.tramLights(); w.__redLook = { waits: tl.waits, held: 0, frames: 0, standing: 0, redWhileStanding: 0, done: !tl.first };
        if (!tl.first) return;
        j.pause(true); j.setRate(2); j.jumpTo(tl.first.from - 10);
        const look = () => {
          const r = w.__redLook, s = j.snapshot(), q = w.__view.tramLights(); if (r.done) return;
          r.frames++; r.held = Math.max(r.held, q.sets);
          if (s.t > tl.first.from + 1 && s.t < tl.first.to - 1) { r.standing++; if (q.redNow) r.redWhileStanding++; }
          if (s.t >= tl.first.to + 10) r.done = true; else requestAnimationFrame(look);
        };
        j.pause(false); requestAnimationFrame(look);
      });
      await page.waitForFunction(() => window.__redLook.done, null, { timeout: 180000, polling: 250 }).catch(() => {});
      const red = await page.evaluate(() => window.__redLook);
      ok("roads: the road's lights are red while the passenger's tram waits at them", red.done && red.waits >= 1 && red.held >= 1 && red.standing >= 3 && red.redWhileStanding === red.standing, JSON.stringify(red));
      ok('roads: no errors on the tram', !errs.length, errs.slice(0, 3).join(' | '));
    } finally { await ctx.close(); }
  });
}
