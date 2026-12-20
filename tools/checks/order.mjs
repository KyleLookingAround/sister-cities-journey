// The ground doesn't depend on the order the tiles come in (at Edale, the Landwasser Viaduct, two of the Albula's stacks, and Preston, PLACES). The Hope Valley at Edale (hazel-grove to sheffield, the
// golden view hope-valley-seat's moment) loaded three times: as the tiles come, with the world squares held back 4 s,
// and with the fine tiles held back 4 s. Each time, once the world is settled (nothing pending three looks running:
// counted, never timed), the ground on a grid round the train is the same as the first time's. With the squares or the
// fine tiles late, a fine tile was once carved against a rail level not in yet, and nothing carved it again: a bank a
// metre deep beside the track, 19 December (area-review). A fine tile is now carved only once the rail beside it is
// in, and one carved before more rail came is carved again, counted in the world's pending (src/render/world.ts). And
// the same squares are drawn each time: after a jump, those within reach of the camera, not those that came in first.
// And every tree within 2.5 km stands on the ground as drawn: a tree took the cutting's lip (heightAt) where the
// coarse blocks, carved only at their vertices, lay lower, and hung up to 8.6 m in the air by the Jura's tunnels, 19
// December (area-review); the trees now stand on the drawn ground and are set on it again as it changes.
// And the rail's level along the train the same: the sleeper's rule-made stretch at Preston, made before the built
// lines' chunk beside it came, kept the elevation model's level, the track and the train 1.3 m low, 20 December
// (area-review: the golden view 8% different from one render to the next); a stretch now waits for the built chunks
// beside it as for its heights (src/render/tier0/stream.ts).
// Covers: src/render/world.ts src/render/tier0/stream.ts src/render/terrain.ts src/render/buildings.ts src/page/hooks.ts src/render/world/walls.ts
const HOLD = 4000, ALONG = [-120, -60, -30, 0, 30, 60, 120], ACROSS = [-40, -25, -15, -8, -4, 4, 8, 15, 25, 40];

// The places, each loaded in the four orders: the Hope Valley at Edale, and the Landwasser Viaduct (its gorge cut by a
// high bridge's rules for a coarse model, which a fine tile carved before the rail came missed: 20 December).
const PLACES = [
  { id: 'Edale', from: 'hazel-grove', to: 'sheffield', at: j => (j.events().find(x => x.id === 'call:edale') ?? j.events().find(x => x.id === 'pass:edale'))?.t + 70 },
  { id: 'the Landwasser', from: 'thusis', to: 'st-moritz', at: j => j.events().find(e => e.kind === 'feature' && /landwasserviadukt/i.test(`${e.id} ${e.name ?? ''}`))?.t + 6 },
  // two of the line's stacks (the Toua's mouth under Albula Viaduct III, the Zuondra's): retaining walls, the same each time
  { id: 'Albula Viaduct III', from: 'thusis', to: 'st-moritz', walls: true, at: j => j.events().find(e => e.kind === 'feature' && /albulaviadukt-iii/i.test(e.id ?? ''))?.t + 2 },
  { id: 'the Zuondra', from: 'thusis', to: 'st-moritz', walls: true, at: j => j.events().find(e => e.kind === 'feature' && /zuondra/i.test(`${e.id} ${e.name ?? ''}`))?.t - 3 },
  // the sleeper at Preston (the golden view caledonian-preston-night): its rule-made stretch beside the built lines' chunks
  { id: 'Preston', from: 'london-euston', to: 'fort-william', depart: '23:00', run: 'caledonian-sleeper', at: j => j.timeNear(53.7566, -2.7077) },
];

export default async function (env) { for (const place of PLACES) await one(env, place); }

async function one({ open, ok, slow = 1 }, place) {
  const grounds = {}, drawn = {}, walls = {}, P = place.id;
  for (const [name, late] of [['on time', null], ['squares late', /\/world[^/]*\/-?\d+_-?\d+\.txt/], ['fine tiles late', /\/terrain\/fine\//], ['rail late', /\/assets\/terrain-[-\d]+_[-\d]+-[\w-]+\.json/]]) {
    const { ctx, page, errs } = await open({ width: 640, height: 360 }, { seed: 1 });
    try {
      // (on Low, as the golden views and phones draw it: the fine tiles' and the squares' reaches are Low's)
      await ctx.addInitScript(() => { try { const k = 'twin-towns-prefs-v1', p = JSON.parse(localStorage.getItem(k) || '{}') || {}; localStorage.setItem(k, JSON.stringify({ ...p, quality: 'low' })); } catch { /* the defaults */ } });
      // (held back, then on to the run's own tile cache: a route added later is asked first)
      if (late) await ctx.route(late, async r => { await new Promise(res => setTimeout(res, HOLD)); await r.fallback(); });
      // (the journey as the golden views open it: from the start, not after another's page)
      await ctx.addInitScript(([from, to]) => { window.__from = from; window.__to = to; window.__when = 'midday'; window.__weather = 'clear'; }, [place.from, place.to]);
      // (a departure asked, as the start screen's ?at= gives it: a sleeper's evening run among the board's)
      await page.goto(page.url().split('?')[0] + (place.depart ? `?at=${place.depart}` : ''));
      await page.waitForSelector('html[data-sim="ready"]', { timeout: 180000 * slow });
      await page.evaluate(() => window.__view.ready);
      const at = await page.evaluate(([f, run]) => {
        const j = window.__journey; j.begin(false); j.pause(true);
        if (run) { const r = j.runs().find(x => new RegExp(run, 'i').test(x.id) && !x.cancelled); if (!r) return null; j.choose(r.id); j.begin(false); j.pause(true); }
        const t = (0, eval)(f)(j); if (!(t >= 0)) return null; j.jumpTo(t); return t;
      }, [place.at.toString(), place.run ?? null]);
      ok(`order (${P}, ${name}): it's on the journey`, at !== null, String(at));
      if (at === null) continue;
      // settled: nothing pending (the fine tiles, the squares, a carve due) and no section waiting, three looks running
      await page.evaluate(() => { window.__calm = 0; });
      await page.waitForFunction(() => {
        const w = window.__view?.stats?.()?.world, calm = !!w && w.tiles > 0 && !w.pending && !(window.__lineWaiting > 0);
        window.__calm = calm ? window.__calm + 1 : 0; return window.__calm >= 3;
      }, null, { timeout: 300000 * slow, polling: 1000 });
      grounds[name] = await page.evaluate(([along, across]) => {
        const s0 = window.__journey.snapshot().s;
        // (and the rail's level along the train: a stretch's level from whatever was in when it was made)
        return [...along.flatMap(a => across.map(c => window.__view.groundAt(s0 + a, c).ground)), ...along.map(a => window.__view.groundAt(s0 + a, 0).rail)];
      }, [ALONG, ACROSS]);
      drawn[name] = await page.evaluate(() => window.__view.squares());
      walls[name] = await page.evaluate(() => window.__view.stats().world.walls ?? 0);
      if (place.walls) ok(`order (${P}, ${name}): retaining walls where the line's formations stack`, walls[name] > 0, `${walls[name]} stretches`);
      // and every tree on the ground as drawn, whichever of the fine tiles and the blocks is drawn under it
      const trees = await page.evaluate(() => window.__view.treesOff(window.__journey.snapshot().s, 2500, 1));
      ok(`order (${P}, ${name}): every tree stands on the ground as drawn (none more than 1 m off it)`, trees.n > 100 && !trees.off.length,
        `${trees.n} trees, ${trees.off.length} off${trees.off.length ? ': ' + trees.off.slice(0, 3).map(t => `${t[2]} m at ${t[0]}, ${t[1]}`).join('; ') : ''}`);
      ok(`order (${P}, ${name}): the ground round the train is in`, grounds[name].every(g => g !== null), `${grounds[name].filter(g => g === null).length} points not in`);
      ok(`order (${P}, ${name}): no errors`, !errs.length, errs.slice(0, 2).join(' | '));
    } finally { await ctx.close(); }
  }
  const first = grounds['on time'];
  for (const name of ['squares late', 'fine tiles late', 'rail late']) {
    const g = grounds[name]; if (!first || !g) continue;
    const d = g.map((y, k) => (y === null || first[k] === null ? Infinity : Math.abs(y - first[k])));
    const worst = Math.max(...d), at = d.indexOf(worst);
    const G = ALONG.length * ACROSS.length;
    ok(`order (${P}, ${name}): the ground and the rail round the train are the same as with the tiles on time`, worst < 0.05,
      `worst ${worst.toFixed(2)} m ${at < G ? `of the ground at ${ALONG[Math.floor(at / ACROSS.length)]} m along, ${ACROSS[at % ACROSS.length]} m across` : `of the rail at ${ALONG[at - G]} m along`}`);
    // and the same squares drawn: after the jump, those within reach of it, whichever came in first
    const a = drawn['on time'] ?? [], b = drawn[name] ?? [], only = [...a.filter(k => !b.includes(k)).map(k => '-' + k), ...b.filter(k => !a.includes(k)).map(k => '+' + k)];
    ok(`order (${P}, ${name}): the same squares drawn as with the tiles on time`, a.length > 0 && !only.length, `${b.length} squares${only.length ? ': ' + only.join(' ') : ''}`);
    if (place.walls) ok(`order (${P}, ${name}): the same retaining walls as with the tiles on time`, walls[name] === walls['on time'], `${walls[name]} stretches, ${walls['on time']} on time`);
  }
}
