// Listen to the page: records the game's real audio output in a headless browser for twelve seconds while riding
// (node tools/audio-tap.mjs ride) or on the platform (… platform) and reports loud 20 ms windows and the envelope,
// written to build/audio-<mode>.json for looking at periodic bursts. Run npm run build first.
import { chromium } from 'playwright';
import { createServer } from 'node:http'; import { readFileSync, existsSync, statSync, writeFileSync } from 'node:fs'; import { join, extname } from 'node:path';
const dist = new URL('../dist', import.meta.url).pathname, T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const srv = createServer((q, r) => { let p = join(dist, decodeURIComponent(q.url.split('?')[0])); if (!existsSync(p) || statSync(p).isDirectory()) p = join(dist, 'index.html'); r.writeHead(200, { 'content-type': T[extname(p)] || 'application/octet-stream' }); r.end(readFileSync(p)); }).listen(0);
await new Promise(r => srv.on('listening', r));
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--autoplay-policy=no-user-gesture-required', '--use-gl=swiftshader', '--ignore-gpu-blocklist'] });
const pg = await b.newPage({ viewport: { width: 640, height: 400 } });
await pg.addInitScript(() => {
  window.__seed = 1;
  const orig = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (dest, ...a) {
    if (dest instanceof AudioDestinationNode) {
      const ctx = dest.context;
      if (!ctx.__tap) { const sp = ctx.createScriptProcessor(4096, 1, 1); window.__rec = []; window.__sr = ctx.sampleRate; sp.onaudioprocess = e => { if (window.__recOn) window.__rec.push(Array.from(e.inputBuffer.getChannelData(0))); }; orig.call(sp, dest); ctx.__tap = sp; }
      orig.call(this, ctx.__tap);
    }
    return orig.call(this, dest, ...a);
  };
});
await pg.goto(`http://127.0.0.1:${srv.address().port}/`);
await pg.waitForFunction(() => window.__journey, null, { timeout: 180000 });
const MODE = process.argv[2] || 'ride';
await pg.evaluate((mode) => { const j = window.__journey; j.begin(true); if (mode === 'ride') { const e = j.events().find(e => /viaduct/i.test(e.name)); j.jumpTo(e ? e.t + 40 : 300); } else j.jumpTo(30); }, MODE);
await pg.waitForTimeout(3000);
await pg.evaluate(() => { window.__rec.length = 0; window.__recOn = true; });
await pg.waitForTimeout(12000);
const { rec, sr, speed } = await pg.evaluate(() => ({ rec: window.__rec.flat(), sr: window.__sr, speed: window.__journey.snapshot().v }));
await b.close(); srv.close();
const W = Math.round(sr * 0.02), env = [];
for (let i = 0; i + W < rec.length; i += W) { let s = 0, pk = 0; for (let k = 0; k < W; k++) { s += rec[i + k] ** 2; pk = Math.max(pk, Math.abs(rec[i + k])); } env.push([Math.sqrt(s / W), pk]); }
const rs = env.map(e => e[0]).sort((a, b) => a - b), med = rs[rs.length >> 1];
const peaks = env.map((e, i) => ({ t: +(i * 0.02).toFixed(2), r: +(e[0] / med).toFixed(1), pk: +e[1].toFixed(2) })).filter(x => x.r > 2.5);
console.log(MODE, 'seconds', (rec.length / sr).toFixed(1), 'speed m/s', speed?.toFixed?.(1), 'median rms', med.toFixed(4), 'overall peak', Math.max(...env.map(e => e[1])).toFixed(2));
console.log('loud 20 ms windows (rms > 2.5× median):', peaks.length, JSON.stringify(peaks.slice(0, 30)));
writeFileSync(new URL(`../build/audio-${MODE}.json`, import.meta.url).pathname, JSON.stringify({ sr, env }));
