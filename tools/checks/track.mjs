// The track the same colour near and far: from over the track behind the train, looking back down the line, on a built line (Settle to Carlisle by Horton-in-
// Ribblesdale, where the owner saw the track turn dark brown beyond its near detail) and a skeleton line at tier 0
// (Dublin Heuston to Cork Kent), the track's colour sampled on screen about 50, 150, 250 and 400 m from the camera stays
// within a fifth of its brightness (the step the owner saw was over a third), so the hand-over from the drawn sleepers to the painted bed doesn't show; the
// painted ballast averages its token; and no errors. Screenshots in build/check/.
// Covers: src/render/line/linekit.ts src/render/line/line.ts
import { join } from 'node:path';

const VIEWS = [
  { name: 'Settle to Carlisle by Horton (built)', from: 'settle', to: 'carlisle', at: [54.1489, -2.2925] },
  // (a day, an hour and the weather pinned, so the far samples don't turn on where rain streaks fall or how the light lies;
  // and three tenths of the way, where the line runs straight away from the camera: at half way it curves across the
  // view, its bed under a pixel high past 250 m and the sight lines to it crossing the bushes inside the curve)
  { name: 'Dublin Heuston to Cork Kent (tier 0)', from: 'dublin-heuston', to: 'cork-kent', at: null, t: 0.3, pin: { date: '2026-07-15', when: 'morning', weather: 'clear' } },
];
// (from over the track just behind the train, looking back down the line, 4 m up: 50 m is in the near detail, 150 m
// about where it hands over to the painted bed, 250 and 400 m the painted bed far off; the near one and two of the
// far ones must read, as a far point can fall where the track has curved out of the sim's line or behind a bridge)
const DISTS = [50, 150, 250, 400], SPREAD = 0.2;
// (a sample counts only if it's near grey, as ballast and sleepers are, warm in low sun: one that lands on grass or a tree past a bridge
// the ray didn't see doesn't, and nor would a brown cast, so a far bed gone brown leaves too few to pass)
const GREY = 0.28;

export default async function ({ open, ok, side, out }) {
  await side(...VIEWS.map(v => async () => {
    const { ctx, page, errs } = await open({ width: 900, height: 900 }, { seed: 1 });
    try {
      await ctx.addInitScript(([f, t, pin]) => { window.__from = f; window.__to = t; if (pin) { window.__date = pin.date; window.__when = pin.when; window.__weather = pin.weather; } }, [v.from, v.to, v.pin ?? null]);
      await page.reload(); await page.waitForFunction(() => document.documentElement.dataset.sim === 'ready', null, { timeout: 180000 }).catch(() => {});
      await page.evaluate(() => window.__view?.ready).catch(() => {});
      await page.evaluate(([at, t]) => { const j = window.__journey; j.begin(false); j.pause(true); j.jumpTo(at ? j.timeNear(at[0], at[1], -40) : j.duration * t); window.__view.poseAhead(-10, 4, 600); }, [v.at, v.t ?? 0.5]);
      const sample = async () => {
        const sets = await page.evaluate(d => window.__view.trackOnScreen(d), DISTS);
        const shot = await page.screenshot({ path: join(out, `track-${v.from}.png`) });
        // each distance's colour: the median brightness of the near-grey points seen there, each a square about 1.2 m of
        // track across on its middle, read from the shot in the page
        return page.evaluate(async ([b64, sets, dists, GREY]) => {
          const img = await new Promise(r => { const i = new Image(); i.onload = () => r(i); i.src = 'data:image/png;base64,' + b64; });
          const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
          const k = img.width / innerWidth;
          return sets.map((pts, i) => {
            const s = pts.map(p => { const rr = Math.round(p.r * k), d = g.getImageData(Math.round(p.x * k) - rr, Math.round(p.y * k) - rr, 2 * rr + 1, 2 * rr + 1).data; let r = 0, gg = 0, b = 0; for (let q = 0; q < d.length; q += 4) { r += d[q]; gg += d[q + 1]; b += d[q + 2]; } const n = d.length / 4; const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b); return { rgb: [r / n | 0, gg / n | 0, b / n | 0], lum: (0.2126 * r + 0.7152 * gg + 0.0722 * b) / n, sat: mx ? (mx - mn) / mx : 0 }; }).filter(x => x.sat < GREY).sort((a, b) => a.lum - b.lum);
            const m = s[Math.floor(s.length / 2)];
            const raw = pts.slice(0, 3).map(p => { const d = g.getImageData(Math.round(p.x * k), Math.round(p.y * k), 1, 1).data; return [Math.round(p.x), Math.round(p.y), d[0], d[1], d[2]]; });
            return { d: dists[i], n: s.length, of: pts.length, raw, rgb: m?.rgb ?? null, lum: m?.lum ?? NaN };
          });
        }, [shot.toString('base64'), sets, DISTS, GREY]);
      };
      // (the world round the camera in: counted in frames, and its tiles no longer behind)
      const settle = async n => { await page.evaluate(() => { window.__frames = 0; }); await page.waitForFunction(n => window.__frames > n && !window.__view.streaming().behind, n, { timeout: 240000, polling: 500 }).catch(() => {}); };
      await settle(200);
      // (posed again now the rail's level round it is in: at tier 0 it streams in after the first pose)
      await page.evaluate(() => window.__view.poseAhead(-10, 4, 600));
      // sampled again, after more frames, while it reads short or apart (a far tile still coming in, the owner's fault
      // stays apart however long it's given)
      let cols = null;
      for (let tries = 0; tries < 3; tries++) {
        await settle(tries ? 240 : 120);
        cols = await sample();
        const g = cols.filter(c => c.n >= 3), l = g.map(c => c.lum);
        if (g.some(c => c.d === DISTS[0]) && g.length >= 3 && (Math.max(...l) - Math.min(...l)) / Math.max(...l) <= SPREAD) break;
      }
      const good = cols.filter(c => c.n >= 3), lums = good.map(c => c.lum), lo = Math.min(...lums), hi = Math.max(...lums);
      ok(`track: ${v.name}, the track sampled near and far`, good.some(c => c.d === DISTS[0]) && good.length >= 3, JSON.stringify(cols));
      ok(`track: ${v.name}, the same colour near and far (within a fifth)`, good.some(c => c.d === DISTS[0]) && good.length >= 3 && (hi - lo) / hi <= SPREAD, JSON.stringify(cols));
      // the painted canvases in the tokens' own colours: loose ballast (a speckle round its colour) averages its token
      // within a few levels, so a slip between linear and sRGB (all of them a shade or two darker) shows here
      const paint = await page.evaluate(() => {
        let tex = null; window.__view.scene().traverse(o => { if (!tex && o.name === 'ballast' && o.material?.map?.image) tex = o.material.map.image; });
        if (!tex) return null;
        const c = document.createElement('canvas'); c.width = tex.width; c.height = tex.height; const g = c.getContext('2d'); g.drawImage(tex, 0, 0);
        const d = g.getImageData(0, 0, c.width, c.height).data; let r = 0, gg = 0, b = 0; for (let q = 0; q < d.length; q += 4) { r += d[q]; gg += d[q + 1]; b += d[q + 2]; }
        const n = d.length / 4, hex = getComputedStyle(document.documentElement).getPropertyValue('--map-ballast').trim().replace('#', '');
        return { avg: [r / n | 0, gg / n | 0, b / n | 0], token: [0, 2, 4].map(k => parseInt(hex.slice(k, k + 2), 16)) };
      });
      ok(`track: ${v.name}, the painted ballast averages its token`, !!paint && paint.avg.every((x, k) => Math.abs(x - paint.token[k]) <= 8), JSON.stringify(paint));
      ok(`track: ${v.name}, no errors`, !errs.length, errs.slice(0, 2).join(' | '));
    } finally { await ctx.close(); }
  }));
}
