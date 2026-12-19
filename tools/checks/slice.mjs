// The first slice, Stockport to Manchester Piccadilly and back (docs/reviews/slice-2026-11-30.md), at every time of day
// with the weather choices between them, and on the non-stop express to Stockport: the walk in from the entrance (Stockport's subway, Piccadilly's concourse)
// to the train's platform; the wait there; the ride end to end with the train's stops in order; every named landmark
// of the line drawn both ways along the ride (Stockport Viaduct, the Pyramid, the Town Hall, St Mary's, Hat Works, Mayfield, Beetham
// Tower); the weather and the hour as chosen; arriving, stepping off and walking clear on the far platform; the trees
// in leaf in July and turned in November; the M60, Heaton Lane and the Mersey under the viaduct drawn as road and
// water; Stockport's subway a closed shell the walk starts inside, with nothing of the world seen from it and the
// camera clear of its walls; Heaton Chapel and Levenshulme walked into by their own mapped ways; the train beside a drawn
// platform at every call both ways; staying on the platform after arriving, with the trains on from here; and no errors
// anywhere.
// Covers: tools/line/stopping.mjs src/data/network/network.json tools/osm-to-walkable.mjs src/data/network/places/heaton-chapel.json src/data/network/places/levenshulme.json src/render/line/underpass.ts src/render/world/under.ts src/render/line/landmarks.ts src/render/line/landmark-shapes.ts src/render/buildings.ts src/render/world.ts src/sim/season.ts src/sim/walkin.ts src/sim/journey.ts src/data/network/corridors/stockport-piccadilly.json src/data/network/corridors/piccadilly-stockport.json tools/line/twins.mjs src/main.ts src/ui/onward.ts
const LANDMARKS = ['stockport-viaduct', 'pyramid', 'town-hall', 'st-marys', 'hat-works', 'mayfield', 'beetham'];
const WAYS = [
  { from: 'stockport', to: 'piccadilly', first: 'Stockport', last: 'Manchester Piccadilly', calls: ['Heaton Chapel', 'Levenshulme'] },
  { from: 'piccadilly', to: 'stockport', first: 'Manchester Piccadilly', last: 'Stockport', calls: ['Levenshulme', 'Heaton Chapel'] },
];
// each way at every hour, the weathers spread over them (both ways see each weather)
const RIDES = [...WAYS.flatMap((w, i) => [['morning', 'clear'], ['midday', 'rain'], ['dusk', 'fog'], ['night', i ? 'rain' : 'clear']].map(([when, weather]) => ({ ...w, when, weather }))),
  // and on the non-stop express, whatever the first train is: Avanti's to Euston, Stockport eight minutes on, its sections
  // there built and its landmarks drawn by the time the ride is read (window.__lineWaiting held after a jump, src/page/line.ts)
  { from: 'piccadilly', to: 'stockport', first: 'Manchester Piccadilly', last: 'Stockport', calls: [], when: 'morning', weather: 'clear', at: '09:10', run: 'avanti-west-coast-fast-manchester-piccadilly-london-euston-0917', headsign: 'London Euston' }];

export default async function ({ open, ok, side, url }) {
  await side(...RIDES.map(r => async () => {
    const tag = `${r.from} to ${r.to} ${r.run ? 'on the express' : `at ${r.when}`} in ${r.weather}`;
    const { ctx, page, errs } = await open({ width: 390, height: 844 }, { seed: 1, touch: true, walkIn: true, date: '2026-07-15' });
    try {
      await ctx.addInitScript(a => { window.__from = a.from; window.__to = a.to; window.__when = a.when; window.__weather = a.weather; window.__walkIn = true; window.__date = '2026-07-15'; }, r);
      if (r.run) await page.goto(url + `?at=${r.at}&run=${r.run}`); else await page.reload();
      await page.waitForSelector('html[data-sim="ready"]', { timeout: 60000 });
      await page.evaluate(() => window.__view?.ready).catch(() => {});
      const s = await page.evaluate(async () => {
        const j = window.__journey, wait = ms => new Promise(res => setTimeout(res, ms));
        j.begin(false); j.pause(true);
        const w = j.walkIn(), at0 = j.snapshot().pax;
        j.jumpTo(w.tPlatform * 0.5); await wait(200); const mid = j.snapshot().pax;
        j.jumpTo(w.tReady + 1); await wait(200); const ready = j.snapshot();
        const stops = j.stops(), arrive = j.events().find(e => e.kind === 'arrive');
        // the ride: a dozen moments from boarding to the far end, every one in the train's phases in order
        // (the landmarks gathered along it: a line over 3 km is built in sections near the train, src/render/line/line.ts;
        // read once none within sight is still to build, window.__lineWaiting, not after a set time: on a slow runner the
        // sections at Stockport weren't in by the arrival's read, 15 December)
        const phases = [], order = ['waiting', 'arriving', 'boarding', 'seated', 'alighting', 'arrived'], seen = new Set(window.__view.landmarks());
        for (let k = 0; k <= 12; k++) { j.jumpTo(arrive.t + (j.duration - arrive.t) * k / 12); await wait(120); phases.push(j.phase); for (let n = 0; n < 300 && window.__lineWaiting !== 0; n++) await wait(100); window.__view.landmarks().forEach(l => seen.add(l)); }
        const inOrder = phases.every((p, k) => k === 0 || order.indexOf(p) >= order.indexOf(phases[k - 1]));
        // stepping off: where they stood up, and where they are once arrived (walked clear along the platform)
        const end = j.events().find(e => e.kind === 'end'), stand = j.duration - 12;
        j.jumpTo(Math.max(end ? end.t + 2 : stand, stand)); await wait(150); const off0 = j.snapshot();
        j.jumpTo(j.duration + 2); await wait(300); const off1 = j.snapshot();
        const walked = off1.pax.frame === off0.pax.frame ? Math.hypot(off1.pax.u - off0.pax.u, off1.pax.v - off0.pax.v) : 99;
        // and staying on: ten minutes later the clock still runs, they're still on the platform, and the card in the board's
        // corner names where they are and offers the trains on from here (src/ui/onward.ts)
        j.jumpTo(j.duration + 600); await wait(1500);
        const on = { t: j.t, d: j.duration, where: j.snapshot().pax.where, card: !!document.querySelector('.mini-slot:not([hidden]) .onward'), rows: document.querySelectorAll('.onward .dep').length, at: document.querySelector('.onward .ow-at')?.textContent ?? '' };
        return { w, at0: at0.where, mid: { where: mid.where, walking: !!mid.walking }, ready: { where: ready.pax.where, phase: ready.phase }, stops: stops.map(s => s.name), platform: stops[0]?.platform, phases, inOrder,
          arrived: off1.phase, offWhere: off1.pax.where, walked, on, landmarks: [...seen], weather: window.__view.weather(), hud: j.hud(), board: j.announcements().find(a => a.where === 'train')?.text ?? '' };
      });
      ok(`slice: ${tag} walks in from the entrance by the station's way through`, s.w && s.w.by === 'walkable' && s.at0 === 'world' && s.mid.where === 'world', JSON.stringify({ by: s.w?.by, kinds: s.w?.kinds, at0: s.at0 }));
      ok(`slice: ${tag} waits on the train's platform before it comes in`, s.ready.where === 'platform' && s.ready.phase === 'waiting' && s.w.platform === `Platform ${String(s.platform).split(';')[0]}`, `${JSON.stringify(s.ready)} ${s.w?.platform} / ${s.platform}`);
      if (r.headsign) ok(`slice: ${tag} on the express it asked for`, s.board.includes(`to ${r.headsign}`) && s.stops.length === 2, `${s.stops.join(' > ')}: ${s.board.slice(0, 120)}`);
      ok(`slice: ${tag} calls at its stops in order`, s.stops[0] === r.first && s.stops[s.stops.length - 1] === r.last && (s.stops.length === 2 || r.calls.every((c, k) => s.stops.indexOf(c) === k + 1)), s.stops.join(' > '));
      ok(`slice: ${tag} rides through to arrival`, s.inOrder && s.arrived === 'arrived', s.phases.join(' '));
      ok(`slice: ${tag} steps off and walks clear on the platform`, s.walked > 3 && s.offWhere === 'platform', `${s.walked.toFixed(1)} m`);
      ok(`slice: ${tag} stays on the platform after arriving, the station going on, with the trains on from here`, s.on.t > s.on.d + 500 && s.on.where === 'platform' && s.on.card && s.on.rows >= 1 && s.on.at.startsWith(r.last), JSON.stringify(s.on));
      ok(`slice: ${tag} every named landmark drawn`, LANDMARKS.every(l => s.landmarks.includes(l)), `missing ${LANDMARKS.filter(l => !s.landmarks.includes(l)).join(', ') || 'none'}`);
      const kind = s.weather?.kind ?? '';
      ok(`slice: ${tag} the weather as chosen`, r.weather === 'clear' ? !/rain|fog|snow/.test(kind) : new RegExp(r.weather === 'rain' ? 'rain|drizzle|shower|snow' : 'fog|mist').test(kind), kind);
      ok(`slice: ${tag} no errors`, !errs.length, errs.slice(0, 2).join(' | '));
    } finally { await ctx.close(); }
  }),
  // Stockport's subway a closed shell (src/render/line/underpass.ts): the walk starts inside it, the world and the station
  // buildings over it hidden whenever the camera is in it, and the camera never within 0.5 m of a wall
  async () => {
    const { ctx, page, errs } = await open({ width: 390, height: 844 }, { seed: 1, touch: true, walkIn: true, date: '2026-07-15' });
    try {
      await page.evaluate(() => window.__view?.ready).catch(() => {});
      const r = await page.evaluate(async () => {
        const j = window.__journey, wait = ms => new Promise(res => setTimeout(res, ms));
        j.begin(false); j.pause(true);
        const w = j.walkIn(), out = { first: null, inside: 0, seen: [], tight: [] };
        for (let k = 0; k <= 60; k++) {
          const t = Math.max(0.05, w.tPlatform * k / 60); j.jumpTo(t);
          await new Promise(res => requestAnimationFrame(() => requestAnimationFrame(res))); await wait(30);
          const s = window.__view.subway();
          if (k === 0) out.first = s.inside;
          if (!s.inside) continue;
          out.inside++;
          if (s.world || s.over) out.seen.push(t.toFixed(1));
          if (s.clear !== null && s.clear < 0.5) out.tight.push(`${t.toFixed(1)}:${s.clear.toFixed(2)}`);
        }
        return out;
      });
      ok('slice: the walk in at Stockport starts inside the subway', r.first === true && r.inside > 5, JSON.stringify({ first: r.first, inside: r.inside }));
      ok('slice: from inside Stockport\'s subway no world mesh is drawn', r.inside > 5 && !r.seen.length, `seen at ${r.seen.join(', ') || 'none'}`);
      ok('slice: in Stockport\'s subway the camera keeps 0.5 m from the walls', r.inside > 5 && !r.tight.length, r.tight.slice(0, 6).join(' ') || 'clear');
      ok('slice: the subway walk has no errors', !errs.length, errs.slice(0, 2).join(' | '));
    } finally { await ctx.close(); }
  },
  // at every call, both ways, the train stands beside a drawn platform (tools/line/stopping.mjs puts calling trains on the
  // platform roads; every leg's stations are kept, src/main.ts oneSetOfStations): on the first train on the board, whatever
  // it is (an express to Euston calls nowhere between, so its two ends are its calls), and on the train that calls most
  async () => {
    for (const [from, to] of [['stockport', 'piccadilly'], ['piccadilly', 'stockport']]) for (const ride of ['first', 'most']) {
      const { ctx, page, errs } = await open({ width: 390, height: 844 }, { seed: 1, touch: true, date: '2026-07-15' });
      try {
        await ctx.addInitScript(a => { window.__from = a[0]; window.__to = a[1]; }, [from, to]);
        await page.reload(); await page.waitForSelector('html[data-sim="ready"]', { timeout: 60000 });
        await page.evaluate(() => window.__view?.ready).catch(() => {});
        const r = await page.evaluate(async ride => {
          const j = window.__journey, wait = ms => new Promise(res => setTimeout(res, ms));
          let run = j.runs().find(x => !x.cancelled)?.id ?? null;
          if (ride === 'most') {
            let best = null, most = 0;
            for (const run of j.runs()) { if (run.cancelled) continue; j.choose(run.id); if (j.stops().length > most) { most = j.stops().length; best = run.id; } }
            if (best) { j.choose(best); run = best; }
          }
          j.begin(false); j.pause(true);
          const stops = j.stops(), out = {};
          // seated at the first platform, at each call, and standing at the last
          const at = [['board', 1, stops[0]], ...stops.slice(1, -1).map(st => ['call:' + st.id, 6, st]), ['end', 6, stops[stops.length - 1]]];
          for (const [key, off, st] of at) {
            j.jumpToEvent(key, off); let d = Infinity;
            for (let k = 0; k < 20 && d > 12; k++) {
              await wait(500); const c = window.__view.camera();
              // (the least distance in plan to any of the platforms' triangles)
              const seg = (px, pz, ax, az, bx, bz) => { const ex = bx - ax, ez = bz - az, L = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((px - ax) * ex + (pz - az) * ez) / L)); return Math.hypot(ax + ex * t - px, az + ez * t - pz); };
              window.__view.scene().traverse(o => {
                if (!o.isMesh || o.name !== 'platform-top' || !o.geometry) return;
                const a = o.geometry.attributes.position, ix = o.geometry.index, n = ix ? ix.count : a.count, at = k => ix ? ix.getX(k) : k;
                for (let t = 0; t + 2 < n; t += 3) {
                  const p = [0, 1, 2].map(q => [a.getX(at(t + q)), a.getZ(at(t + q))]);
                  const sgn = (u, v, w) => (u[0] - w[0]) * (v[1] - w[1]) - (v[0] - w[0]) * (u[1] - w[1]), P = [c.x, c.z];
                  const d1 = sgn(P, p[0], p[1]), d2 = sgn(P, p[1], p[2]), d3 = sgn(P, p[2], p[0]);
                  if (!((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0))) { d = 0; return; }
                  for (let q = 0; q < 3; q++) d = Math.min(d, seg(c.x, c.z, p[q][0], p[q][1], p[(q + 1) % 3][0], p[(q + 1) % 3][1]));
                }
              });
            }
            out[st.name] = Math.round(d);
          }
          return { run, calls: stops.length - 2, out };
        }, ride);
        const all = Object.values(r.out).every(d => d <= 12), tag = ride === 'first' ? 'the first train' : 'the train that calls most';
        ok(`slice: ${from} to ${to} on ${tag} stands beside a drawn platform at each end and every call`, Object.keys(r.out).length >= 2 && all && (ride === 'first' || r.calls >= 1), `${r.run}: ${JSON.stringify(r.out)}`);
        ok(`slice: ${from} to ${to} on ${tag}, platforms, no errors`, !errs.length, errs.slice(0, 2).join(' | '));
      } finally { await ctx.close(); }
    }
  },
  // the small stations on the way walk in by their own mapped ways too (tools/osm-to-walkable.mjs: their steps and
  // paths from the street, heights from the ground): Heaton Chapel down from Heaton Moor Road, Levenshulme up from
  // the street through its subway; both ways
  async () => {
    for (const [from, to] of [['heaton-chapel', 'stockport'], ['heaton-chapel', 'piccadilly'], ['levenshulme', 'stockport'], ['levenshulme', 'piccadilly']]) {
      const { ctx, page, errs } = await open({ width: 390, height: 844 }, { seed: 1, touch: true, walkIn: true, date: '2026-07-15' });
      try {
        await ctx.addInitScript(a => { window.__from = a[0]; window.__to = a[1]; window.__walkIn = true; }, [from, to]);
        await page.reload(); await page.waitForSelector('html[data-sim="ready"]', { timeout: 60000 });
        const w = await page.evaluate(() => { const j = window.__journey; j.begin(false); j.pause(true); return j.walkIn(); });
        ok(`slice: ${from} to ${to} walks in from an entrance by the station's mapped ways`, w && w.by === 'walkable' && /^Exit/.test(w.from) && w.length > 5, JSON.stringify(w));
        ok(`slice: ${from} to ${to} walk in, no errors`, !errs.length, errs.slice(0, 2).join(' | '));
      } finally { await ctx.close(); }
    }
  },
  // what passes under the viaduct drawn as itself (src/render/world/under.ts): the M60 and Heaton Lane as road
  // surfaces with their paint, the Mersey as level water
  async () => {
    const { ctx, page, errs } = await open({ width: 390, height: 844 }, { seed: 1, touch: true, date: '2026-07-15' });
    try {
      await page.evaluate(() => window.__view?.ready).catch(() => {});
      const r = await page.evaluate(async () => {
        const j = window.__journey; j.begin(false); j.pause(true); j.jumpTo(j.timeNear(53.410662, -2.166847, 0));
        const count = () => { const n = {}; window.__view.scene().traverse(o => { if (/^under-/.test(o.name) && o.geometry) n[o.name] = (n[o.name] ?? 0) + o.geometry.attributes.position.count; }); return n; };
        let n = {}; for (let k = 0; k < 24 && !(n['under-streets'] && n['under-water']); k++) { await new Promise(res => setTimeout(res, 1000)); n = count(); }
        return n;
      });
      ok('slice: the roads and the river under Stockport Viaduct are drawn as road and water', r['under-streets'] > 100 && r['under-water'] > 100, JSON.stringify(r));
      ok('slice: under the viaduct, no errors', !errs.length, errs.slice(0, 2).join(' | '));
    } finally { await ctx.close(); }
  },
  // the trees by the season: in leaf in July, turned or bare in late November (src/sim/season.ts foliage)
  async () => {
    const leaves = async date => {
      const { ctx, page, errs } = await open({ width: 390, height: 844 }, { seed: 1, touch: true, date });
      try {
        await page.evaluate(() => window.__view?.ready).catch(() => {});
        const r = await page.evaluate(async () => {
          const j = window.__journey; j.begin(false); j.pause(true); j.jumpToEvent('call:heaton-chapel', -60);
          // (the world round the new place in: nothing pending three looks running, counted rather than timed)
          for (let calm = 0, k = 0; calm < 3 && k < 240; k++) { await new Promise(res => setTimeout(res, 500)); const w = window.__view?.stats?.()?.world; calm = w && w.tiles > 0 && !w.pending ? calm + 1 : 0; }
          // the broadleaves' crowns near the line: their mean colour's green over red
          let g = 0, rr = 0, n = 0; const scene = window.__view.scene?.();
          (scene ?? { traverse() {} }).traverse(o => { if (o.isInstancedMesh && (o.name === 'trees' || o.name === 'trees-far') && o.instanceColor) { const a = o.instanceColor.array; for (let k = 0; k < a.length; k += 3) { rr += a[k]; g += a[k + 1]; n++; } } });
          return { n, ratio: n ? g / rr : 0 };
        });
        return { ...r, errs };
      } finally { await ctx.close(); }
    };
    const jul = await leaves('2026-07-15'), nov = await leaves('2026-11-28');
    ok('slice: the trees are in leaf in July and turned in late November', jul.n > 10 && nov.n > 10 && jul.ratio > nov.ratio + 0.08 && jul.ratio > 1.1, `July green/red ${jul.ratio.toFixed(2)} (${jul.n}), November ${nov.ratio.toFixed(2)} (${nov.n})`);
    ok('slice: the seasons\' pages have no errors', !jul.errs.length && !nov.errs.length, [...jul.errs, ...nov.errs].slice(0, 2).join(' | '));
  });
}
