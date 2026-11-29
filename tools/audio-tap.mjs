// Listen to the page: records the game's real audio output in a headless browser and measures it, for finding what
// sounds harsh or periodic without ears. Run npm run build first, then
//   node tools/audio-tap.mjs [scene ...]     scenes: seated, braking, platform, viaduct, rain (all by default; "ride" is
//                                            the old name for viaduct); AUDIO_DIST=<dir> listens to another build
// Blocks of exact silence (the headless audio thread starved by a busy page) are cut out and reported as dropouts.
// Each scene loads the page, starts the journey, puts the passenger there and records ten seconds of both channels.
// For each it reports the level (RMS and peak, dBFS), the crest factor, loud 20 ms windows (over 2.5× the median), the
// spectral balance (share of energy below 200 Hz, 200 Hz–1 kHz, 1–4 kHz and above 4 kHz, and the spectral centroid,
// from averaged Hann-windowed FFTs) and the periodicity (the strongest autocorrelation of the 20 ms envelope between
// 0.15 and 3 s, 0 none to 1 a strict beat, with its lag), and what a phone's speaker would play (300 Hz to 4 kHz): its
// level and its spectral flatness (1 white noise, static; near 0 tones). Written to build/audio-<scene>.json (the envelope too) and
// build/audio-summary.json. AUDIO_SECS sets the length.
import { chromium } from 'playwright';
import { analyse } from './audio-analyse.mjs';
import { createServer } from 'node:http'; import { readFileSync, existsSync, statSync, writeFileSync, mkdirSync } from 'node:fs'; import { join, extname } from 'node:path';
const dist = process.env.AUDIO_DIST || new URL('../dist', import.meta.url).pathname, out = new URL('../build', import.meta.url).pathname, T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
mkdirSync(out, { recursive: true });
const base = (readFileSync(join(dist, 'index.html'), 'utf8').match(/src="(\/[^"]*?\/)assets\//) || [, '/'])[1];
const srv = createServer((q, r) => { let path = decodeURIComponent(q.url.split('?')[0]); if (path.startsWith(base)) path = '/' + path.slice(base.length); let p = join(dist, path); if (!existsSync(p) || statSync(p).isDirectory()) p = join(dist, 'index.html'); r.writeHead(200, { 'content-type': T[extname(p)] || 'application/octet-stream' }); r.end(readFileSync(p)); }).listen(0);
await new Promise(r => srv.on('listening', r));
const SECS = Number(process.env.AUDIO_SECS || 10);
const ALL = ['seated', 'braking', 'platform', 'viaduct', 'rain'];
const scenes = (process.argv.slice(2).length ? process.argv.slice(2) : ALL).map(s => (s === 'ride' ? 'viaduct' : s));
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--autoplay-policy=no-user-gesture-required', '--use-gl=swiftshader', '--ignore-gpu-blocklist'] });

async function record(scene) {
  const pg = await b.newPage({ viewport: { width: 640, height: 400 } });
  const errs = []; pg.on('pageerror', e => errs.push(String(e)));
  await pg.addInitScript((rain) => {
    window.__seed = 1; if (rain) window.__weather = 'rain';
    // a fixed morning, and rain when asked
    const k = 'twin-towns-prefs-v1'; let p = {}; try { p = JSON.parse(localStorage.getItem(k) || '{}'); } catch { /* none */ }
    localStorage.setItem(k, JSON.stringify({ ...p, sound: true, volume: 0.7, weather: rain ? 'rain' : 'clear', when: 'morning', shadows: false, sharp: true }));
    // everything bound for the speakers goes through one gain per context, which an AudioWorklet records on the audio
    // thread (a ScriptProcessor runs on the busy main thread and repeats buffers when it falls behind)
    const orig = AudioNode.prototype.connect;
    window.__rec = []; window.__recOn = false;
    const src = `class Tap extends AudioWorkletProcessor { constructor() { super(); this.buf = new Float32Array(4096); this.n = 0; }
      process(ins) { const i = ins[0]; if (!i || !i.length) return true; const l = i[0], r = i[1] || l;
        for (let k = 0; k < l.length; k++) { this.buf[this.n++] = (l[k] + r[k]) / 2; if (this.n === 4096) { this.port.postMessage(this.buf.slice()); this.n = 0; } } return true; } }
      registerProcessor('tap', Tap);`;
    AudioNode.prototype.connect = function (dest, ...a) {
      if (dest instanceof AudioDestinationNode) {
        const ctx = dest.context;
        if (!ctx.__tap) {
          const g = ctx.createGain(); orig.call(g, dest); ctx.__tap = g; window.__sr = ctx.sampleRate;
          const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
          ctx.audioWorklet.addModule(url).then(() => {
            const w = new AudioWorkletNode(ctx, 'tap', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 2, channelCountMode: 'explicit' });
            w.port.onmessage = e => { if (window.__recOn) window.__rec.push(e.data); };
            const z = ctx.createGain(); z.gain.value = 0; orig.call(g, w); orig.call(w, z); orig.call(z, dest);
          });
        }
        orig.call(this, ctx.__tap);
        return dest;
      }
      return orig.call(this, dest, ...a);
    };
  }, scene === 'rain');
  await pg.goto(`http://127.0.0.1:${srv.address().port}${base}`);
  await pg.waitForFunction(() => window.__journey, null, { timeout: 180000 });
  const where = await pg.evaluate((scene) => {
    const j = window.__journey; j.begin(true);
    const ev = j.events(), via = ev.find(e => /viaduct/i.test(e.name));
    // the ride, every 2 s: the fastest steady running, and the first braking from speed after it
    const ride = []; for (let t = 0; t < j.duration; t += 2) { j.jumpTo(t); const s = j.snapshot(); if (s.phase === 'seated') ride.push({ t, v: s.v, a: s.a }); }
    const top = ride.filter(r => r.a > -0.05).reduce((m, r) => (r.v > m.v ? r : m), { t: 200, v: 0, a: 0 });
    const brake = ride.find(r => r.t > top.t && r.a < -0.3) ?? top;
    let t = 8;
    if (scene === 'viaduct') t = via ? via.t + 4 : 300;
    else if (scene === 'braking') t = brake.t - 3;
    else if (scene !== 'platform') t = top.t;
    j.jumpTo(t); return t;
  }, scene);
  await pg.waitForTimeout(2500);
  await pg.evaluate(() => { window.__rec.length = 0; window.__recOn = true; });
  const s0 = await pg.evaluate(() => window.__journey.snapshot());
  await pg.waitForTimeout(SECS * 1000);
  const r = await pg.evaluate(() => ({ rec: window.__rec.flatMap(c => Array.from(c)), sr: window.__sr, snap: window.__journey.snapshot(), heard: window.__view.heard(), rain: window.__view.weather().rain }));
  await pg.close();
  return { ...r, s0, where, errs };
}

const summary = {};
for (const scene of scenes) {
  const r = await record(scene);
  // a busy headless page can starve the audio thread, which then renders blocks of exact silence: those are cut out
  // (and counted) so they don't read as the game's own gaps or beat
  const kept = [], B = 128; let dropped = 0;
  for (let i = 0; i < r.rec.length; i += B) { const blk = r.rec.slice(i, i + B); if (blk.every(x => x === 0)) dropped += blk.length; else for (const x of blk) kept.push(x); }
  const a = analyse(kept, r.sr);
  const { env, ...brief } = a;
  summary[scene] = { at: Math.round(r.where), rain: +(r.rain ?? 0).toFixed(2), place: r.heard?.place, speed: +(r.s0.v ?? 0).toFixed(1), accel: +(r.s0.a ?? 0).toFixed(2), phase: r.s0.phase, secs: +(kept.length / r.sr).toFixed(1), dropouts: +(dropped / Math.max(1, r.rec.length)).toFixed(2), ...brief, errors: r.errs.length };
  console.log(scene.padEnd(9), JSON.stringify(summary[scene]));
  writeFileSync(join(out, `audio-${scene}.json`), JSON.stringify({ sr: r.sr, ...summary[scene], env }));
}
writeFileSync(join(out, 'audio-summary.json'), JSON.stringify(summary, null, 1));
await b.close(); srv.close();
