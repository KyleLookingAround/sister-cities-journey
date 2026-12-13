// The sound: the soundscape engine builds and runs offline (tools/sound-bench.mjs) in every scene, Full and Light,
// with no errors, Calm (the default mix) quieter than Full in every scene, every scene within the annoyance budget
// (BUDGET below: loudness, the phone speaker's level, sharpness, how like static, small sounds a minute, periodicity), nothing clipping and a bounded number of nodes, Light about half of Full; and on the page, started
// with the journey, it follows the ride (seated in the carriage, then on the platform), the place and space it reports
// change with it, it starts in Calm on headphones (a desktop), the Sound mix setting switches it to Full and Sound output to Speaker, the Sound detail setting rebuilds it
// as Light, and nothing errs.
// Covers: src/render/sound.ts src/render/soundscape/engine.ts src/render/soundscape/mix.ts src/render/soundscape/noise.ts src/render/soundscape/reverb.ts src/render/soundscape/acoustics.ts src/render/soundscape/packs.ts src/data/soundscape.json src/ui/sheets.ts src/app/prefs.ts public/sound/**
import { bundle, render, SCENES } from '../sound-bench.mjs';
import { analyse } from '../audio-analyse.mjs';
import { readFileSync } from 'node:fs';

/** Every recorded bed and one-shot is levelled to this (EBU R128 integrated loudness, LUFS), within LOUD_TOL
 *  (tools/sound-beds.mjs's two-pass loudnorm): one level, so the mix's gains mean the same for each. */
export const LOUD_TARGET = -20, LOUD_TOL = 1.5;

// The annoyance budget (docs/IDEAS.md, A soundscape you'd leave on): every scene rendered through the page's own master
// chain (compressor, limiter, the default volume) and measured (tools/audio-analyse.mjs). Calm, the default, on
// headphones and on a phone's speaker; Full on headphones, looser, held so it can't get worse. Per scene: loudness (RMS,
// dBFS), what a phone's speaker plays (300 Hz to 4 kHz, dBFS), sharpness (the share above 4 kHz), how like static it is
// in the speaker's band (spectral flatness: 1 white noise), small sounds a minute (the mix's rates: what the engine
// draws its random times from), and periodicity (a beat in the envelope). Calm measured 7 December 2026: at most -35.6 dB, -42.5 dB on the
// speaker band, nothing above 4 kHz, flatness 0.23, 18 small sounds a minute, periodicity 0.21 to 0.31 (the small
// sounds' random times make it vary run to run; a real beat measures near 1).
export const BUDGET = {
  calm: { rmsDb: -34, phoneDb: -40, high: 0.01, flatness: 0.3, perMinute: 24, periodicity: 0.4 },
  full: { rmsDb: -28, phoneDb: -33, high: 0.01, flatness: 0.55, perMinute: 48, periodicity: 0.45 },
};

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
    // the annoyance budget, one scene at a time (each render's samples come back to be measured here)
    async () => {
      const b = await browser, ctx = await b.newContext(), page = await ctx.newPage();
      try {
        await page.setContent('<!doctype html><title>budget</title>'); await page.addScriptTag({ content: await bundle() });
        const over = [], secs = 12;
        for (const [mode, output] of [['calm', 'headphones'], ['calm', 'speaker'], ['full', 'headphones']]) for (const [name, sc] of Object.entries(SCENES)) {
          const listen = { ...BASE, ...sc, detail: 'full', mode, output }, lim = BUDGET[mode];
          const [r] = await render(page, [{ name, listen, secs, volume: 0.5 }]);
          if (!r?.mono) { over.push(`${name}/${mode}/${output}: no render`); continue; }
          // small sounds a minute from the mix's own rates (exact, where a 12 s render's count is a random sample)
          const perMinute = await page.evaluate(l => Object.values(window.__sb.mixFor(l).rates).reduce((x, y) => x + y, 0), listen);
          const a = analyse(r.mono, r.sr);
          const m = { rmsDb: a.rmsDb, phoneDb: a.phoneDb, high: a.bands.high, flatness: a.flatness, perMinute, periodicity: a.periodicity };
          const bad = Object.keys(lim).filter(k => m[k] > lim[k]);
          if (bad.length) over.push(`${name}/${mode}/${output}: ` + bad.map(k => `${k} ${+m[k].toFixed(3)} > ${lim[k]}`).join(', '));
        }
        ok('sound: every scene within the annoyance budget (Calm on headphones and a phone speaker, Full on headphones)', !over.length, over.slice(0, 4).join(' | '));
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
        // Recorded sound: on by default, so the beds are fetched once the sound has started, and all three decode
        await page.waitForFunction(() => window.__view.heard().bedsLoaded >= 3, null, { timeout: 20000, polling: 200 }).catch(() => {});
        const bedsOn = await page.evaluate(() => window.__view.heard());
        ok('sound: Recorded sound is on by default and loads all three beds', bedsOn.beds && bedsOn.bedsLoaded === 3, `${bedsOn.beds} ${bedsOn.bedsLoaded}`);
        const bedOff = await page.evaluate(() => { const i = document.querySelector('[data-row="sound-beds"] input'); i?.click(); return !!i; });
        await page.waitForFunction(() => !window.__view.heard().beds, null, { timeout: 5000, polling: 100 }).catch(() => {});
        ok('sound: the settings\' Recorded sound turns them off', bedOff && !(await page.evaluate(() => window.__view.heard())).beds);
        // the recordings' loudness, measured as EBU R128 does: K-weighted (a high shelf and a high-pass), mean square
        // in 400 ms blocks overlapping by 75%, gated at -70 LUFS and again 10 LU under the first mean
        const files = Object.values(JSON.parse(readFileSync(new URL('../../src/data/soundscape.json', import.meta.url), 'utf8')).beds ?? {}).map(b => b.file);
        const loud = await page.evaluate(async files => {
          const out = {};
          for (const f of files) {
            const raw = await (await fetch(f)).arrayBuffer(), dec = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(raw);
            const ctx = new OfflineAudioContext(1, dec.length, dec.sampleRate), src = ctx.createBufferSource(); src.buffer = dec;
            const shelf = ctx.createBiquadFilter(); shelf.type = 'highshelf'; shelf.frequency.value = 1681; shelf.gain.value = 4;
            const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 38; hp.Q.value = 0.5;
            src.connect(shelf).connect(hp).connect(ctx.destination); src.start();
            const k = (await ctx.startRendering()).getChannelData(0), sr = dec.sampleRate, w = Math.round(0.4 * sr), hop = Math.round(0.1 * sr), blocks = [];
            for (let a = 0; a + w <= k.length; a += hop) { let s = 0; for (let i = a; i < a + w; i++) s += k[i] * k[i]; blocks.push(s / w); }
            const lufs = ms => -0.691 + 10 * Math.log10(ms), mean = bs => bs.reduce((x, y) => x + y, 0) / bs.length;
            const abs = blocks.filter(b => lufs(b) > -70), rel = lufs(mean(abs)) - 10;
            out[f] = +lufs(mean(abs.filter(b => lufs(b) > rel))).toFixed(1);
          }
          return out;
        }, files);
        const off = Object.entries(loud).filter(([, v]) => !(Math.abs(v - LOUD_TARGET) <= LOUD_TOL));
        ok(`sound: every recording levelled to ${LOUD_TARGET} LUFS within ${LOUD_TOL}`, files.length > 0 && !off.length, Object.entries(loud).map(([f, v]) => `${f.replace(/^.*\//, '')} ${v}`).join(', '));
        ok('sound: Sound detail Light rebuilds the engine smaller', clicked && light.detail === 'light' && light.nodes < plat.nodes, `${clicked} ${light.detail} ${light.nodes} < ${plat.nodes}`);
        ok('sound: no errors on the page', !errs.length, errs.slice(0, 2).join(' | '));
      } finally { await ctx.close(); }
    },
  );
}
