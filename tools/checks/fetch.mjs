// The gate for the world built on the device (docs/decisions/ADR-2026-12-06-world-on-device.md, 3): for each measured
// line, its golden moments opened from its built tiles and again drawn on the device (tier 0: OpenFreeMap and the open
// terrain), cache cold, counting what can be counted: the data bytes and requests fetched from every host (the page's
// code left out: the same both ways), and the seconds to settle (the golden tool's own test: nothing pending, no
// stretch waiting on heights, the tile count steady), in the machine's own time scaled by its calibration (`slow`).
// Tier 0 must settle within SETTLE s in calibrated time: 1.25 times the built tiles' time as it was (CI's median built
// Hope Valley over 13 runs on 13 December 2026, about 75 s). It was 1.25 times the built time on the same run, until the
// built world got faster (a line section waiting for the squares under it, 13 December) while tier 0, waiting on its
// heights from the network, didn't: a gate on tier 0 that fails because the built world got faster measures the wrong
// thing. Both times and their ratio are still printed. The bytes gate (no more data than the built
// tiles) isn't met yet: tier 0 fetches about 2.8 times as much (6 December 2026), the open tiles being coarser grained
// than the built squares. For a line with no build (the scale case) that's accepted, held to RATIO as a ceiling, lowered
// whenever a change earns it; retiring a built line's tiles is measured per kilometre over a whole ride instead
// (docs/decisions/ADR-2026-12-06-world-on-device.md, 3). The figures go in the stream's status (docs/streams/world-on-device.md). With no network to the
// open hosts (OpenFreeMap or the AWS terrain answering nothing), the line is reported, not failed: that's the fallback.
// Covers: src/data/terrain/** src/render/tier0/** src/render/world.ts src/render/terrain.ts src/boot.ts tools/checks/fetch.mjs
// `offline`: ridden once with the network, then again with it off: the heights come from the device's cache
// (public/sw.js) alone and the rail is where it was.
// `fallback`: measured a third time with the heights' first source refused (src/data/terrain/heights.json): tier 0 must
// still settle and lay its rail right from the fallback source's tiles.
// `at`: a station and seconds from the train's call or pass there; `rail`: a named point by the line whose rail level, read
// both ways once settled, must agree within RAIL m (the open heights' level against the built tiles'); `sea`: a point
// out to sea whose level is reported.
import HEIGHTS from '../../src/data/terrain/heights.json' with { type: 'json' };
const LINES = [
  { name: 'the Hope Valley', from: 'hazel-grove', to: 'sheffield', at: ['edale', -30], rail: { name: 'Edale station', at: [53.3647, -1.8167] }, fallback: true, offline: true },
  { name: 'Dawlish', from: 'exeter-st-davids', to: 'plymouth', at: ['dawlish', -20], rail: { name: 'Dawlish station', at: [50.5807, -3.4643] }, sea: [50.5770, -3.4500] },
];
const RAIL = 3;   // m; a line's `within` in place of it is a named exception, with its reason beside it
const SETTLE = 94;   // s, calibrated: 1.25 × the built time recorded on 13 December 2026 (about 75 s on CI)
const RATIO = 3;   // the most tier 0 may fetch, as a share of the built tiles' data, until the gate is met
const CODE = /\.(js|css|html|woff2?|svg|webmanifest|png)(\?|$)/;   // the page's own files (its icons too), not the world's data

export default async function ({ open, ok, side, slow = 1 }) {
  const measure = async (line, tier, block = null, offline = false) => {
    const { ctx, page, errs } = await open({ width: 640, height: 360 }, { seed: 1, real: true });
    const bytes = {}, reqs = {};
    try {
      await ctx.addInitScript(a => {
        window.__from = a.from; window.__to = a.to; if (a.tier !== null) window.__tier = a.tier;
        try { localStorage.setItem('twin-towns-prefs-v1', JSON.stringify({ quality: 'low', shadows: false, sound: false, hintSeen: true })); } catch { /* the defaults */ }
      }, { from: line.from, to: line.to, tier });
      // (the service worker fetches the tiles it keeps itself, public/sw.js, past the page's routes: none for this run)
      if (block) {
        await ctx.addInitScript(() => { try { Object.defineProperty(navigator.serviceWorker, 'register', { value: () => Promise.reject(new Error('no service worker in this run')) }); } catch { /* none */ } });
        await page.evaluate(async () => { for (const r of await navigator.serviceWorker?.getRegistrations?.() ?? []) await r.unregister(); });
        await ctx.route(block, r => r.abort());
      }
      page.on('response', async r => {
        try {
          const u = new URL(r.url()); if (u.host.startsWith('127.') && CODE.test(u.pathname)) return;
          const n = (await r.body()).length, h = u.host.startsWith('127.') ? 'page' : u.host;
          bytes[h] = (bytes[h] ?? 0) + n; reqs[h] = (reqs[h] ?? 0) + 1;
        } catch { /* a redirect or an aborted request has no body */ }
      });
      // a ride to the moment: reload, wait for the journey, jump, wait for the world to settle
      const ride = async () => {
        await page.reload();
        await page.waitForSelector('html[data-sim="ready"]', { timeout: 120000 * slow });
        await page.evaluate(() => window.__view.ready);
        const found = await page.evaluate(([st, dt]) => { const j = window.__journey; j.begin(false); j.pause(true); const e = j.events().find(x => x.id === `call:${st}` || x.id === `pass:${st}`); j.jumpTo(e ? e.t + dt : j.duration / 2); return !!e; }, line.at);
        const t0 = Date.now(); let last = -1, steady = 0, settled = null;
        while (Date.now() - t0 < 120000 * slow) {
          const s = await page.evaluate(() => { const w = window.__view?.stats?.()?.world; return w ? { tiles: w.tiles, busy: (w.pending ?? 0) + (window.__lineWaiting ?? 0) + (w.stretches?.heights ?? 0) } : null; });
          steady = s && s.tiles === last && !s.busy ? steady + 1 : 0; last = s?.tiles ?? -1;
          if (steady >= 3) { settled = (Date.now() - t0 - 1000) / 1000 / slow; break; }
          await page.waitForTimeout(500);
        }
        return { found, settled };
      };
      // offline: the line ridden once with the network (the service worker controlling the page and keeping its tiles),
      // then again with the network off, from the device's cache alone
      if (offline) { await ride(); await ctx.setOffline(true); }
      const { found, settled } = await ride();
      const world = await page.evaluate(() => window.__view.stats().world);
      // the levels at the named points (the camera put over each, a few frames for it to look)
      // (once the heights' tiles under the point are in, for tier 0, and nothing is waiting, the level read twice the same:
      // a slow network is reported as heights that never arrived, not read as a low rail)
      const level = async (at) => {
        await page.evaluate(([la, lo]) => window.__view.pose([la, lo, 300], [la, lo + 0.001, 300]), at);
        const t1 = Date.now(); let prev = null, same = 0;
        while (Date.now() - t1 < 60000 * slow) {
          const s = await page.evaluate(([la, lo]) => { const w = window.__view.stats().world, d = window.__dem0, g = window.__view.ground(); return { in: !d || d.heightsIn(la, lo), busy: (w.pending ?? 0) + (window.__lineWaiting ?? 0) + (w.stretches?.heights ?? 0), rail: g.rail, ground: g.ground }; }, at);
          same = s.in && !s.busy && prev && Math.abs(prev.rail - s.rail) < 0.01 && Math.abs(prev.ground - s.ground) < 0.01 ? same + 1 : 0; prev = s;
          if (same >= 2) return { rail: s.rail, ground: s.ground, arrived: true };
          await page.waitForTimeout(500);
        }
        return { rail: prev?.rail ?? null, ground: prev?.ground ?? null, arrived: !!prev?.in };
      };
      const rail = await level(line.rail.at), sea = line.sea ? (await level(line.sea)).ground : null;
      const dem = await page.evaluate(() => { const d = window.__dem0; return d ? { tiles: d.tiles, fellBack: d.fellBack, failed: d.failed } : null; });
      return { found, dem, rail: rail.rail, arrived: rail.arrived, sea, settled, kb: Math.round(Object.values(bytes).reduce((a, b) => a + b, 0) / 1024), requests: Object.values(reqs).reduce((a, b) => a + b, 0), hosts: Object.fromEntries(Object.entries(bytes).map(([h, v]) => [h.split('.').slice(0, 2).join('.'), `${Math.round(v / 1024)} KB/${reqs[h]}`])), world, errs: [...errs] };
    } finally { await ctx.close(); }
  };
  await side(...LINES.map(line => async () => {
    const built = await measure(line, null), device = await measure(line, 0);
    const f1 = (v) => (typeof v === 'number' ? v.toFixed(1) : String(v));
    const levels = `${line.rail.name}'s rail ${f1(built.rail)} m built, ${f1(device.rail)} m tier 0${line.sea ? `; the sea ${f1(built.sea)} m built, ${f1(device.sea)} m tier 0` : ''}`;
    console.log(`  fetch: ${line.name}: ${levels}`);
    const info = `built ${built.kb} KB in ${built.requests} requests, settled in ${built.settled?.toFixed(1)} s ${JSON.stringify(built.hosts)}; tier 0 ${device.kb} KB in ${device.requests}, settled in ${device.settled?.toFixed(1) ?? 'never'} s ${JSON.stringify(device.hosts)}`;
    console.log(`  fetch: ${line.name}: ${info}`);
    const offline = !device.world?.osm?.tiles && /flat/.test(device.world?.tier0 ?? '');
    ok(`fetch: ${line.name} the train passes or calls at ${line.at[0]} (the moment measured is there)`, built.found && device.found, info);
    ok(`fetch: ${line.name} the heights under ${line.rail.name} arrived (tier 0), before its rail is read`, offline || device.arrived, `${device.arrived ? "" : `heights never arrived under ${line.rail.name} in time: `}${levels}`);
    if (offline || device.arrived) ok(`fetch: ${line.name} tier 0's rail at ${line.rail.name} within ${line.rail.within ?? RAIL} m of the built tiles'`, typeof built.rail === 'number' && typeof device.rail === 'number' && Math.abs(built.rail - device.rail) <= (line.rail.within ?? RAIL), levels);
    ok(`fetch: ${line.name} built settles`, built.settled !== null, info);
    ok(`fetch: ${line.name} tier 0 settles, within ${SETTLE} s (1.25 times the built time as recorded; now ${device.settled !== null && built.settled ? (device.settled / built.settled).toFixed(2) : '—'} times this run's built)`, device.settled !== null && device.settled <= SETTLE, info);
    if (offline) ok(`fetch: ${line.name} tier 0 had no open tiles here (offline): its bytes not compared`, true, info);
    else ok(`fetch: ${line.name} tier 0 fetches at most ${RATIO} times the built tiles' data (the gate: 1; now ${(device.kb / built.kb).toFixed(2)})`, device.kb <= built.kb * RATIO, info);
    ok(`fetch: ${line.name} no page errors`, !built.errs.length && !device.errs.length, [...built.errs, ...device.errs].slice(0, 2).join(' | '));
    if (line.offline && !offline) {
      const off = await measure(line, 0, null, true);
      const why = `ridden again with the network off: settled in ${off.settled?.toFixed(1) ?? 'never'} s, ${off.dem?.tiles ?? 0} height tiles in, ${off.dem?.failed ?? 0} failed, ${line.rail.name}'s rail ${f1(off.rail)} m (built ${f1(built.rail)} m)`;
      console.log(`  fetch: ${line.name}: ${why}`);
      ok(`fetch: ${line.name} ridden again offline, the heights come from the device's cache`, off.arrived && (off.dem?.tiles ?? 0) > 0 && !off.dem?.failed, why);
      ok(`fetch: ${line.name} offline, the rail at ${line.rail.name} within ${line.rail.within ?? RAIL} m of the built tiles'`, typeof off.rail === 'number' && Math.abs(built.rail - off.rail) <= (line.rail.within ?? RAIL), why);
    }
    if (line.fallback && !offline) {
      // the first source refused: every tile from the fallback, the line still settled and its rail where it was
      const host = new URL(HEIGHTS.sources[HEIGHTS.use].url.replace(/\{[xyz]\}/g, '0')).host, back = await measure(line, 0, `**://${host}/**`);
      const why = `first source (${host}) refused: tier 0 settled in ${back.settled?.toFixed(1) ?? 'never'} s, ${back.dem?.fellBack ?? 0} of ${back.dem?.tiles ?? 0} tiles from the fallback, ${line.rail.name}'s rail ${f1(back.rail)} m (built ${f1(built.rail)} m)`;
      console.log(`  fetch: ${line.name}: ${why}`);
      ok(`fetch: ${line.name} with the heights' first source refused, the fallback's tiles are used and tier 0 settles`, back.settled !== null && (back.dem?.fellBack ?? 0) > 0 && back.dem?.fellBack === back.dem?.tiles, why);
      ok(`fetch: ${line.name} with the fallback, the rail at ${line.rail.name} within ${line.rail.within ?? RAIL} m of the built tiles'`, back.arrived && typeof back.rail === 'number' && Math.abs(built.rail - back.rail) <= (line.rail.within ?? RAIL), why);
    }
  }));
}
