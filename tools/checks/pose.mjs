// A camera held by chainage (window.__view.poseOn, src/page/hooks.ts), its heights from the rail's own profile: at Box
// Tunnel's west mouth on Paddington to Bristol, a camera 70 m out of the mouth looking into it. Before the world there
// is in, the rail level there isn't known (null), and the hook says so and leaves the camera as it was: the level of the
// nearest rail in once stood in for it, 32.26 m by Bath against the mouth's 45.7 (RailLine.level's reach, 18 December),
// and a picture's camera stood inside the hill. Once it's in, the levels along the cutting run smoothly down from the
// tunnel (no step of more than a metre in 50 m), and the camera stands its height over the rail there, not the ground.
// A camera held beside the line (strip.pose, as poseAt and pose) before the world there is in takes the stand-in for now, says its
// heights aren't known yet (poseKnown, which the golden views and the line strips wait on), and moves to the rail's own
// level once it's in.
// A camera held where a photographer stood (poseFrom, the photo check) stands on the ground there however late that ground
// comes in, and with the train in the tunnel it still sees the world: the tunnel's dark is the passenger's, not a camera's
// out on the hill (21 December: the photo check's Gastein view lay 500 m under the valley, and its Albula view was black).
// Covers: src/page/loop.ts src/page/hooks.ts src/render/terrain.ts src/render/world.ts
export default async function ({ open, ok, slow = 1 }) {
  const { ctx, page, errs } = await open({ width: 640, height: 360 }, { seed: 1 });
  try {
    const base = page.url().split('?')[0];
    await page.goto(`${base}?from=london-paddington&to=bristol-temple-meads`);
    await page.waitForSelector('html[data-sim="ready"]', { timeout: 180000 * slow });
    await page.evaluate(() => window.__view.ready);
    const box = await page.evaluate(() => window.__view.strip.marks().find(m => /Box Tunnel/.test(m.name)) ?? null);
    ok('pose: Box Tunnel is on the line', !!box, JSON.stringify(box));
    if (!box) return;
    const before = await page.evaluate(b => ({ posed: window.__view.poseOn(b.to + 70, 0, 3, b.to), rail: window.__view.railAt(b.to) }), box);
    ok('pose: before the world at the mouth is in, its rail level is unknown and the camera not held', before.posed === false && before.rail === null, JSON.stringify(before));
    // (a camera beside the line 50 m out of the mouth, 3 m over the rail, held before the world there is in)
    const known0 = await page.evaluate(b => { window.__view.strip.pose(b.to + 50, 'right', 4, 3, 60); return window.__view.poseKnown(); }, box);
    ok('pose: a camera held beside the line before the world there is in says its heights aren\'t known yet', known0 === false, String(known0));
    await page.evaluate(b => { const j = window.__journey; j.begin(false); j.pause(true); j.jumpTo(window.__view.strip.timeAt(b.to + 60)); }, box);
    await page.waitForFunction(() => { const w = window.__view?.stats?.()?.world; return w && w.tiles > 0 && !w.pending && !(window.__lineWaiting > 0); }, null, { timeout: 300000 * slow, polling: 1000 });
    const held = await page.evaluate(b => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r({ known: window.__view.poseKnown(), y: window.__view.ground().y, rail: window.__view.railAt(b.to + 50) })))), box);
    ok('pose: once it is in, that camera stands 3 m over the rail\'s own level', held.known === true && held.rail !== null && Math.abs(held.y - held.rail - 3) < 0.05, JSON.stringify(held));
    const levels = await page.evaluate(b => Array.from({ length: 13 }, (_, k) => window.__view.railAt(b.to - 200 + k * 50)), box);
    const steps = levels.slice(1).map((y, k) => (y === null || levels[k] === null ? Infinity : Math.abs(y - levels[k])));
    ok('pose: the rail levels by the mouth are in and run smoothly', levels.every(y => y !== null) && Math.max(...steps) < 1, levels.map(y => y?.toFixed(2)).join(' '));
    const posed = await page.evaluate(b => window.__view.poseOn(b.to + 70, 0, 3, b.to, 0, 4), box);
    const cam = await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(window.__view.ground())))));
    ok('pose: the camera stands 3 m over the rail 70 m out of the mouth', posed && cam.rail !== null && Math.abs(cam.y - cam.rail - 3) < 0.05, JSON.stringify({ posed, ...cam }));
    // (the train under Box Hill, the camera on the hill over it)
    const settled = () => page.waitForFunction(() => { const v = window.__view, w = v.stats().world; return v.poseKnown() && !w.pending && !(window.__lineWaiting > 0); }, null, { timeout: 300000 * slow, polling: 1000 });
    const frames = n => page.evaluate(n => new Promise(r => { const f = () => (n-- > 0 ? requestAnimationFrame(f) : r()); f(); }), n);
    await page.evaluate(b => { window.__view.pose(null); window.__journey.jumpTo(window.__view.strip.timeAt((b.from + b.to) / 2)); }, box);
    await frames(5);
    const inside = await page.evaluate(() => window.__view.tunnel());
    await page.evaluate(() => window.__view.poseFrom(51.4205, -2.223, 1.6, 90));
    await frames(5); await settled(); await frames(5);
    const hill = await page.evaluate(() => ({ ...window.__view.tunnel(), ...window.__view.camera() }));
    ok('pose: a photographer on the hill sees the world while the train is in the tunnel under it', inside.dark > 0.98 && inside.world === false && hill.world === true, JSON.stringify({ inside, hill }));
    // (and one by Swindon, 30 km off, whose ground isn't in when the camera is held)
    await page.evaluate(() => window.__view.poseFrom(51.567, -1.784, 1.6, 90));
    await frames(5); await settled(); await frames(5);
    const far = await page.evaluate(() => { const c = window.__view.camera(); return { y: c.y, ground: c.ground, rail: c.rail }; });
    ok('pose: a photographer 30 km off stands on the ground there once it is in', far.y - far.ground > 1.5 && far.y - far.ground < 5, JSON.stringify(far));
    ok('pose: no errors', !errs.length, errs.slice(0, 2).join(' | '));
  } finally { await ctx.close(); }
}
