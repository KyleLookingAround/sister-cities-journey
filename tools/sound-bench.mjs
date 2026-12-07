// The soundscape on its own, rendered faster than real time: bundles the engine and the mix (src/render/soundscape/)
// with esbuild, renders scenes in headless Chromium's OfflineAudioContext (the mix set every 50 ms, as on the page,
// through the page's compressor and limiter) and measures each (tools/audio-analyse.mjs), whole and layer by layer.
//   node tools/sound-bench.mjs [scene ...]      scenes below; --layers also measures each layer alone; --light for Light
// For tuning the mix without the game, and for the browser check that the graph builds and runs without errors
// (tools/checks/sound.mjs). Writes build/sound-bench.json.
import { chromium } from 'playwright';
import { build } from 'esbuild';
import { writeFileSync, mkdirSync } from 'node:fs';
import { analyse } from './audio-analyse.mjs';

const root = new URL('..', import.meta.url).pathname;
/** The scenes: what the passenger hears from (src/render/soundscape/mix.ts Listen), over the base below. */
export const SCENES = {
  seated: { place: 'carriage', speed: 20, accel: 0 },
  braking: { place: 'carriage', speed: 14, accel: -0.7 },
  pulling: { place: 'carriage', speed: 6, accel: 0.8 },
  platform: { place: 'platform', speed: 0, near: 0 },
  canopy: { place: 'canopy', speed: 0, near: 0 },
  shed: { place: 'shed', speed: 0, near: 0 },
  viaduct: { place: 'carriage', speed: 20, line: 'viaduct' },
  rain: { place: 'carriage', speed: 20, rain: 1 },
  curve: { place: 'carriage', speed: 9, curve: 1 / 200 },
  voyager: { place: 'carriage', speed: 30, accel: 0.3, unit: 'diesel' },
  pendolino: { place: 'carriage', speed: 50, unit: 'tilt', curve: 1 / 1500 },
  outside: { place: 'outside', speed: 30, near: 0.6 },
  night: { place: 'platform', speed: 0, near: 0, night: 1 },
};
const BASE = { place: 'carriage', unit: 'emu', line: 'open', habitat: 'urban', detail: 'full', speed: 0, accel: 0, near: 1, doors: 0, curve: 0, rain: 0, wind: 3, night: 0 };
const LAYERS = ['rumble', 'roar', 'air', 'motor', 'diesel', 'tilt', 'squeal', 'hollow', 'hvac', 'rainRoof', 'rainHiss', 'wind', 'murmur', 'pa', 'traffic'];

/** Bundle the engine for the page. */
export async function bundle() {
  const r = await build({
    stdin: { contents: `import { Engine } from './src/render/soundscape/engine.ts'; import { mixFor, blankMix } from './src/render/soundscape/mix.ts'; window.__sb = { Engine, mixFor, blankMix };`, resolveDir: root, loader: 'ts' },
    bundle: true, format: 'iife', write: false, loader: { '.json': 'json' }, logLevel: 'silent',
  });
  return r.outputFiles[0].text;
}

/** Render scenes in a page: [{ name, listen, solo?, secs }] → samples and what the engine reported. */
export async function render(page, jobs) {
  return page.evaluate(async (jobs) => {
    const { Engine, mixFor } = window.__sb, out = [];
    for (const job of jobs) {
      const sr = 44100, ctx = new OfflineAudioContext(2, sr * job.secs, sr), errs = [];
      const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -22; comp.knee.value = 12; comp.ratio.value = 3; comp.attack.value = 0.01; comp.release.value = 0.3;
      const limit = ctx.createDynamicsCompressor(); limit.threshold.value = -4; limit.knee.value = 0; limit.ratio.value = 20; limit.attack.value = 0.002; limit.release.value = 0.1;
      const v = job.volume ?? 0.7, vol = ctx.createGain(); vol.gain.value = v * v * 0.9;
      comp.connect(limit).connect(vol).connect(ctx.destination);
      let e;
      try { e = new Engine(ctx, job.listen.detail); e.out.connect(comp); } catch (x) { out.push({ name: job.name, errs: [String(x)] }); continue; }
      const m = mixFor(job.listen);
      if (job.solo) { for (const k of job.layers) if (k !== job.solo) m[k] = 0; for (const r of Object.keys(m.rates)) m.rates[r] = 0; }
      const step = 0.05;
      for (let t = 0; t < job.secs - step; t += step) ctx.suspend(+(t).toFixed(3)).then(() => { try { e.set(m, step); e.face(Math.sin(t * 0.3), -Math.cos(t * 0.3)); } catch (x) { errs.push(String(x)); } ctx.resume(); });
      const t0 = performance.now(), buf = await ctx.startRendering(), ms = performance.now() - t0;
      const l = buf.getChannelData(0), r = buf.getChannelData(1), mono = new Array(l.length);
      for (let i = 0; i < l.length; i++) mono[i] = (l[i] + r[i]) / 2;
      out.push({ name: job.name, sr, mono, built: e.built, made: { ...e.made }, errs, speed: +(job.secs * 1000 / ms).toFixed(1) });
    }
    return out;
  }, jobs);
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const args = process.argv.slice(2), layers = args.includes('--layers'), light = args.includes('--light');
  const names = args.filter(a => !a.startsWith('--')); const scenes = names.length ? names : Object.keys(SCENES);
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  const page = await b.newPage(); page.on('pageerror', e => console.log('page error', String(e)));
  await page.setContent('<!doctype html><title>bench</title>'); await page.addScriptTag({ content: await bundle() });
  const report = {};
  for (const name of scenes) {
    const listen = { ...BASE, ...SCENES[name], ...(light ? { detail: 'light' } : {}) };
    const jobs = [{ name, listen, secs: 12 }];
    if (layers) for (const k of LAYERS) jobs.push({ name: `${name}:${k}`, listen, solo: k, layers: LAYERS, secs: 4 });
    for (const r of await render(page, jobs)) {
      if (!r.mono) { console.log(r.name, 'FAILED', r.errs); continue; }
      const { env, loudAt, ...a } = analyse(r.mono, r.sr);
      if (r.name.includes(':') && a.rmsDb < -70) continue;
      report[r.name] = { ...a, built: r.built, made: r.made, errors: r.errs.length, realtime: r.speed };
      console.log(r.name.padEnd(18), `rms ${a.rmsDb} peak ${a.peakDb} crest ${a.crestDb} phone ${a.phoneDb} flat ${a.flatness} low/mid/up/high ${Object.values(a.bands).join('/')} period ${a.periodicity}@${a.periodS}s loud ${a.loudWindows}`, r.name.includes(':') ? '' : `nodes ${r.built} ×${r.speed} real time, made ${JSON.stringify(r.made)}`);
    }
  }
  mkdirSync(new URL('../build', import.meta.url).pathname, { recursive: true });
  writeFileSync(new URL('../build/sound-bench.json', import.meta.url).pathname, JSON.stringify(report, null, 1));
  await b.close();
}
