// The sound: the soundscape engine builds and runs offline (tools/sound-bench.mjs) in every scene, Full and Light,
// with no errors, Calm (the default mix) quieter than Full in every scene, nothing clipping and a bounded number of nodes, Light about half of Full; and on the page, started
// with the journey, it follows the ride (seated in the carriage, then on the platform), the place and space it reports
// change with it, it starts in Calm on headphones (a desktop), the Sound mix setting switches it to Full and Sound output to Speaker, the Sound detail setting rebuilds it
// as Light, and nothing errs.
// Covers: src/render/sound.ts src/render/soundscape/engine.ts src/render/soundscape/mix.ts src/render/soundscape/noise.ts src/render/soundscape/reverb.ts src/render/soundscape/acoustics.ts src/render/soundscape/packs.ts src/data/soundscape.json src/ui/sheets.ts src/app/prefs.ts
import { bundle, SCENES } from '../sound-bench.mjs';

const BASE = { place: 'carriage', unit: 'emu', line: 'open', habitat: 'urban', detail: 'full', speed: 0, accel: 0, near: 1, doors: 0, curve: 0, rain: 0, wind: 3, night: 0 };

export default async function ({ open, ok, side, browser }) {
  await side(
    async () => {
      const b = await browser, ctx = await b.newContext(), page = await ctx.newPage(), errs = [];
      page.on('pageerror', e => errs.push(e.message));
      try {
        await page.setContent('<!doctype html><title>bench</title>'); await page.addScriptTag({ content: await bundle() });
        const jobs = [];
        for (const detail of ['full', 'light']) for (const [name, s] of Object.entries(SCENES)) jobs.push({ name: `${name}/${detail}`, listen: { ...BASE, ...s, detail, mode: 'full' }, secs: 3 });
        for (const [name, s] of Object.entries(SCENES)) jobs.push({ name: `${name}/calm`, listen: { ...BASE, ...s, detail: 'full', mode: 'calm' }, secs: 3 });
        const res = await page.evaluate(async (jobs) => {
          // the render, kept in the page: only the numbers come back
          const { Engine, mixFor } = window.__sb, out = [];
          for (const job of jobs) {
            const ctx = new OfflineAudioContext(2, 22050 * job.secs, 22050), errs = [];
            let e; try { e = new Engine(ctx, job.listen.detail); e.out.connect(ctx.destination); } catch (x) { out.push({ name: job.name, errs: [String(x)] }); continue; }
            const m = mixFor(job.listen);
            for (let t = 0; t < job.secs - 0.05; t += 0.05) ctx.suspend(+t.toFixed(3)).then(() => { try { e.set(m, 0.05); e.face(1, 0); } catch (x) { errs.push(String(x)); } ctx.resume(); });
            const buf = await ctx.startRendering();
            let peak = 0, bad = 0, ss = 0;
            for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) { const x = d[i]; if (!Number.isFinite(x)) bad++; else { peak = Math.max(peak, Math.abs(x)); ss += x * x; } } }
            out.push({ name: job.name, built: e.built, peak, rms: Math.sqrt(ss / (2 * buf.length)), bad, errs });
          }
          return out;
        }, jobs);
        const failed = res.filter(r => r.errs.length || r.bad), full = res.filter(r => r.name.endsWith('/full')), light = res.filter(r => r.name.endsWith('/light'));
        ok('sound: the engine builds and runs in every scene, Full and Light, without errors', res.length === jobs.length && !failed.length && !errs.length, JSON.stringify(failed.slice(0, 2)) + errs.slice(0, 1).join(''));
        ok('sound: nothing clips before the master, and every scene makes sound', res.every(r => r.peak < 0.9 && r.rms > 1e-4), JSON.stringify(res.map(r => [r.name, +r.peak.toFixed(2), +r.rms.toFixed(4)]).filter(x => x[1] >= 0.9 || x[2] <= 1e-4)));
        // Calm (the default) quieter than Full in every scene
        const louder = Object.keys(SCENES).filter(n => { const c = res.find(r => r.name === `${n}/calm`), f = res.find(r => r.name === `${n}/full`); return !c || !f || c.rms >= f.rms; });
        ok('sound: Calm, the default mix, is quieter than Full in every scene', !louder.length, louder.join(' '));
        const nf = Math.max(...full.map(r => r.built)), nl = Math.max(...light.map(r => r.built));
        ok('sound: a bounded graph, Light about half of Full', nf <= 140 && nl <= nf * 0.7, `full ${nf} nodes, light ${nl}`);
      } finally { await ctx.close(); }
    },
    async () => {
      const { ctx, page, errs } = await open({ width: 1280, height: 800 }, { seed: 1 });
      try {
        await page.evaluate(() => { const j = window.__journey; j.begin(true); j.jumpToEvent('call:levenshulme', -60); });
        await page.waitForFunction(() => window.__view.heard().updates > 3, null, { timeout: 15000, polling: 200 }).catch(() => {});
        const seated = await page.evaluate(() => window.__view.heard());
        ok('sound: it starts in the Calm mix, on headphones on a desktop', seated.mode === 'calm' && seated.output === 'headphones', `${seated.mode} ${seated.output}`);
        ok('sound: started with the journey, it follows the ride in the carriage', seated.running && seated.updates > 3 && seated.place === 'carriage' && seated.space === 'carriage' && seated.nodes > 40, JSON.stringify({ ...seated, made: undefined }));
        await page.evaluate(() => window.__journey.jumpTo(8));
        await page.waitForFunction(() => /platform|canopy|shed/.test(window.__view.heard().place), null, { timeout: 8000, polling: 200 }).catch(() => {});
        const plat = await page.evaluate(() => window.__view.heard());
        ok('sound: on the platform it hears from the platform, in the platform\'s echo', /platform|canopy|shed/.test(plat.place) && plat.space === plat.place, `${plat.place} ${plat.space}`);
        // Sound detail: Light, from the settings
        await page.evaluate(() => document.querySelector('button[aria-label="Settings"]')?.click());
        const clicked = await page.evaluate(() => { const b = document.querySelector('[aria-label="Sound detail"] [data-d="light"]'); b?.click(); return !!b; });
        await page.waitForFunction(() => window.__view.heard().detail === 'light', null, { timeout: 20000, polling: 100 }).catch(() => {});
        const light = await page.evaluate(() => window.__view.heard());
        const mixed = await page.evaluate(() => { const b = document.querySelector('[aria-label="Sound mix"] [data-m="full"]'); b?.click(); return !!b; });
        await page.waitForFunction(() => window.__view.heard().mode === 'full', null, { timeout: 10000, polling: 100 }).catch(() => {});
        ok('sound: the settings\' Sound mix switches it to Full', mixed && (await page.evaluate(() => window.__view.heard())).mode === 'full');
        const spoke = await page.evaluate(() => { const b = document.querySelector('[aria-label="Sound output"] [data-o="speaker"]'); b?.click(); return !!b; });
        await page.waitForFunction(() => window.__view.heard().output === 'speaker', null, { timeout: 10000, polling: 100 }).catch(() => {});
        ok('sound: the settings\' Sound output switches it to Speaker', spoke && (await page.evaluate(() => window.__view.heard())).output === 'speaker');
        ok('sound: Sound detail Light rebuilds the engine smaller', clicked && light.detail === 'light' && light.nodes < plat.nodes, `${clicked} ${light.detail} ${light.nodes} < ${plat.nodes}`);
        ok('sound: no errors on the page', !errs.length, errs.slice(0, 2).join(' | '));
      } finally { await ctx.close(); }
    },
  );
}
