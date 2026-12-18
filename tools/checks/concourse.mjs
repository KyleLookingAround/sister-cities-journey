// Piccadilly's concourse on the walk in: a sixth of the way along the walk from its entrance, once the world round it
// is in, the concourse is drawn (its floor, walls, barriers and departure boards: the walk's legs/concourse part of the
// frame) and the floor ahead is its pale stone, not the ground's grass showing through it. Counted from the frame
// (window.__view.perf) and the shot's colours, not by eye. (On 17 December the line rebuild in 3a19d825 left the
// floor under the ground: the golden view stk-concourse showed grass, and no check noticed.) Screenshot in build/check/.
// Covers: src/render/line/concourse.ts src/render/traffic/legs.ts src/sim/walkin.ts
import { join } from 'node:path';

export default async function ({ open, ok, out }) {
  const { ctx, page, errs } = await open({ width: 1280, height: 800 }, { seed: 1, walkIn: true });
  try {
    await ctx.addInitScript(() => { window.__from = 'piccadilly'; window.__to = 'stockport'; window.__walkIn = true; window.__when = 'midday'; window.__weather = 'clear'; });
    await page.reload(); await page.waitForSelector('html[data-sim="ready"]', { timeout: 60000 });
    await page.evaluate(() => { const j = window.__journey; j.begin(false); j.pause(true); j.jumpTo(j.walkIn().tPlatform * 0.15); });
    // the world round the walk in: counted, not timed (each half second, until nothing is pending three times running)
    await page.evaluate(async () => { let calm = 0; for (let i = 0; i < 240 && calm < 3; i++) { await new Promise(r => setTimeout(r, 500)); calm = (window.__view.stats().world?.pending ?? 0) === 0 ? calm + 1 : 0; } });
    const part = await page.evaluate(() => window.__view.perf().rows.find(r => r.key === 'legs/concourse') ?? null);
    ok('concourse: Piccadilly\'s concourse is drawn on the walk in', !!part && part.calls >= 4 && part.triangles >= 1000, JSON.stringify(part));
    const shot = await page.screenshot({ path: join(out, 'concourse-piccadilly.png') });
    // the floor ahead: the middle third across, a band low in the frame above the bar of buttons
    const floor = await page.evaluate(async b64 => {
      const img = await new Promise(r => { const i = new Image(); i.onload = () => r(i); i.src = 'data:image/png;base64,' + b64; });
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
      const d = g.getImageData(Math.round(img.width * 0.35), Math.round(img.height * 0.68), Math.round(img.width * 0.3), Math.round(img.height * 0.1)).data;
      let r = 0, gg = 0, bl = 0; for (let q = 0; q < d.length; q += 4) { r += d[q]; gg += d[q + 1]; bl += d[q + 2]; }
      const n = d.length / 4; return { r: r / n | 0, g: gg / n | 0, b: bl / n | 0 };
    }, shot.toString('base64'));
    ok('concourse: the floor ahead is the concourse\'s stone, not grass', !(floor.g > floor.r * 1.12 && floor.g > floor.b * 1.12), JSON.stringify(floor));
    ok('concourse: no errors', !errs.length, errs.slice(0, 2).join(' | '));
  } finally { await ctx.close(); }
}
