// The listening page: the same scenes as the soundscape was before and as it is now, side by side, for the owner to
// hear on a phone (docs/IDEAS.md, A soundscape you'd leave on). Bundles the engine and the mix twice, from a git ref
// (`before`, main unless given) and from the working tree, renders each scene (before; now in Calm, Calm on a phone's
// speaker, Calm with the recorded beds, and Full) in headless Chromium's
// OfflineAudioContext through the page's compressor and limiter at each version's default volume, and writes one page
// with the sound inside it (WAV, 22 kHz mono) and a loudness strip of each: build/listen/index.html.
//   node tools/listen.mjs [--before <ref>] [--secs <n>] [scene ...]
import { chromium } from 'playwright';
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { SCENES } from './sound-bench.mjs';

const root = new URL('..', import.meta.url).pathname;
const argv = process.argv.slice(2), opt = k => { const i = argv.indexOf(k); return i < 0 ? null : argv.splice(i, 2)[1]; };
const before = opt('--before') ?? 'origin/main', secs = Number(opt('--secs') ?? 5);
// the recorded beds (public/sound/), for the Recorded variant
const BEDS = Object.fromEntries(['carriage', 'rain', 'station'].filter(b => existsSync(join(root, `public/sound/${b}.mp3`))).map(b => [b, readFileSync(join(root, `public/sound/${b}.mp3`)).toString('base64')]));
// the scenes worth hearing, with what each is
const PICK = {
  seated: 'In the carriage at line speed', braking: 'Braking into a station', platform: 'On the platform, waiting',
  rain: 'In the carriage, in the rain', curve: 'Round a tight curve', viaduct: 'Over a viaduct', voyager: 'A diesel pulling away', night: 'A platform at night',
};
const names = argv.length ? argv : Object.keys(PICK);
const BASE = { place: 'carriage', unit: 'emu', line: 'open', habitat: 'urban', detail: 'full', speed: 0, accel: 0, near: 1, doors: 0, curve: 0, rain: 0, wind: 3, night: 0 };

/** The engine and the mix bundled from a directory holding src/render/sound/ (src/render/soundscape/ before 15 December
 *  2026) and src/data/soundscape.json. */
async function bundleFrom(dir) {
  const at = existsSync(join(dir, 'src/render/sound/engine.ts')) ? 'src/render/sound' : 'src/render/soundscape';
  const r = await build({
    stdin: { contents: `import { Engine } from './${at}/engine.ts'; import { mixFor } from './${at}/mix.ts'; window.__sb = { Engine, mixFor };`, resolveDir: dir, loader: 'ts' },
    bundle: true, format: 'iife', write: false, loader: { '.json': 'json' }, logLevel: 'silent',
  });
  return r.outputFiles[0].text;
}
/** The soundscape's files as they were at a ref, in a scratch directory. */
function checkout(ref) {
  const dir = mkdtempSync(join(tmpdir(), 'listen-'));
  const files = execFileSync('git', ['ls-tree', '-r', '--name-only', ref, 'src/render/sound', 'src/render/soundscape', 'src/data/soundscape.json'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
  for (const f of files) { mkdirSync(join(dir, dirname(f)), { recursive: true }); writeFileSync(join(dir, f), execFileSync('git', ['show', `${ref}:${f}`], { cwd: root })); }
  return dir;
}

/** Render jobs in a page with a bundle: [{ name, listen, volume }] → mono 22 kHz samples. */
async function render(page, code, jobs) {
  await page.setContent('<!doctype html><title>listen</title>'); await page.addScriptTag({ content: code });
  return page.evaluate(async ({ jobs, secs, beds }) => {
    const out = [];
    for (const job of jobs) {
      const sr = 44100, ctx = new OfflineAudioContext(2, sr * secs, sr);
      const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -22; comp.knee.value = 12; comp.ratio.value = 3; comp.attack.value = 0.01; comp.release.value = 0.3;
      const limit = ctx.createDynamicsCompressor(); limit.threshold.value = -4; limit.knee.value = 0; limit.ratio.value = 20; limit.attack.value = 0.002; limit.release.value = 0.1;
      const vol = ctx.createGain(); vol.gain.value = job.volume * job.volume * 0.9;
      comp.connect(limit).connect(vol).connect(ctx.destination);
      const { Engine, mixFor } = window.__sb, e = new Engine(ctx, 'full'); e.out.connect(comp);
      if (job.listen.beds) for (const [name, b64] of Object.entries(beds)) {
        const bin = Uint8Array.from(atob(b64), ch => ch.charCodeAt(0));
        e.bed(name, await ctx.decodeAudioData(bin.buffer));
      }
      const m = mixFor(job.listen), step = 0.05;
      for (let t = 0; t < secs - step; t += step) ctx.suspend(+t.toFixed(3)).then(() => { e.set(m, step); e.face(Math.sin(t * 0.3), -Math.cos(t * 0.3)); ctx.resume(); });
      const buf = await ctx.startRendering(), l = buf.getChannelData(0), r = buf.getChannelData(1), mono = new Float32Array(l.length / 2);
      for (let i = 0; i < mono.length; i++) mono[i] = (l[2 * i] + r[2 * i] + l[2 * i + 1] + r[2 * i + 1]) / 4;
      out.push({ name: job.name, mono: Array.from(mono) });
    }
    return out;
  }, { jobs, secs, beds: BEDS });
}

/** 16-bit mono WAV as a data: URI. */
function wav(mono, sr = 22050) {
  const n = mono.length, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(mono[i] * 32767))), 44 + i * 2);
  return 'data:audio/wav;base64,' + b.toString('base64');
}
/** The loudness over time (dB, 120 steps) and the whole's level. */
function strip(mono) {
  const n = 120, w = Math.floor(mono.length / n), env = [];
  let all = 0;
  for (let k = 0; k < n; k++) { let s = 0; for (let i = k * w; i < (k + 1) * w; i++) s += mono[i] * mono[i]; all += s; env.push(+(10 * Math.log10(s / w + 1e-12)).toFixed(1)); }
  return { env, db: +(10 * Math.log10(all / (n * w) + 1e-12)).toFixed(1) };
}

const oldDir = checkout(before), when = new Date().toISOString().slice(0, 10);
const head = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(), base = execFileSync('git', ['rev-parse', '--short', before], { cwd: root, encoding: 'utf8' }).trim();
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined }), page = await b.newPage();
const listen = n => ({ ...BASE, ...SCENES[n] });
const was = await render(page, await bundleFrom(oldDir), names.map(n => ({ name: n, listen: listen(n), volume: 0.7 })));
const now = await render(page, await bundleFrom(root), names.flatMap(n => [{ name: `${n}/calm`, listen: { ...listen(n), mode: 'calm' }, volume: 0.5 }, { name: `${n}/speaker`, listen: { ...listen(n), mode: 'calm', output: 'speaker' }, volume: 0.5 }, { name: `${n}/recorded`, listen: { ...listen(n), mode: 'calm', beds: true }, volume: 0.5 }, { name: `${n}/full`, listen: { ...listen(n), mode: 'full' }, volume: 0.5 }]));
await b.close(); rmSync(oldDir, { recursive: true, force: true });
const rows = names.map(n => {
  const w = was.find(r => r.name === n).mono, c = now.find(r => r.name === `${n}/calm`).mono, sp = now.find(r => r.name === `${n}/speaker`).mono, rc = now.find(r => r.name === `${n}/recorded`).mono, f = now.find(r => r.name === `${n}/full`).mono;
  return { id: n, what: PICK[n] ?? n, before: { src: wav(w), ...strip(w) }, calm: { src: wav(c), ...strip(c) }, speaker: { src: wav(sp), ...strip(sp) }, recorded: { src: wav(rc), ...strip(rc) }, full: { src: wav(f), ...strip(f) } };
});

const esc = s => String(s).replace(/[&<>"']/g, ch => `&#${ch.charCodeAt(0)};`);
const html = `<title>Soundscape before and after</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Figtree:wght@400;600;800&display=swap" rel="stylesheet">
<style>
/* VOICE work: a review the owner listens through on a phone
   IDEA a station departure board: one row per scene, three ways to hear it
   PICTURE each row's loudness strip, before against now, the gap you can see
   COLOUR night board #0f1418, amber #ffb400 for before, calm green #3ccf8e for now; white ground by day
   TYPE Figtree 800 + Figtree
   LAYOUT title and the finding across the top, then the rows full width; on a phone each row stacks */
:root{color-scheme:light dark;--bg:light-dark(#ffffff,#0f1418);--ink:light-dark(#111518,#eef2f4);--soft:light-dark(#5b6670,#9aa7b0);--rule:light-dark(#e3e7ea,#24303a);--was:light-dark(#d98a00,#ffb400);--now:light-dark(#11935f,#3ccf8e);--panel:light-dark(#f5f7f8,#151d23)}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box;min-width:0}
body{background:var(--bg);color:var(--ink);font:16px/1.5 Figtree,system-ui,sans-serif;margin:0;overflow-x:clip}
.band{padding-block:clamp(24px,4vw,48px);padding-left:max(5vw,16px,env(safe-area-inset-left,0px));padding-right:max(5vw,16px,env(safe-area-inset-right,0px));max-width:1240px;margin:0 auto}
h1{font-weight:800;font-size:clamp(32px,5vw,48px);line-height:1.05;letter-spacing:-.02em;margin:0 0 12px}
.lede{font-size:17px;max-width:62ch;margin:0;color:var(--soft)}
.key{display:flex;flex-wrap:wrap;gap:8px 20px;margin-top:16px;font-size:14px}
.key i{display:inline-block;width:12px;height:12px;border-radius:2px;margin-right:6px;vertical-align:-1px}
.rows{display:grid;gap:12px}
.row{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr) minmax(0,1.4fr);gap:16px;align-items:center;padding:14px 16px;border:1px solid var(--rule);border-radius:10px;background:var(--panel)}
.row h2{font-size:18px;font-weight:600;margin:0}
.row .db{font-size:14px;color:var(--soft);white-space:nowrap}
.strip{height:56px;position:relative}.strip svg{position:absolute;inset:0;width:100%;height:100%}
.play{display:grid;grid-template-columns:repeat(auto-fit,minmax(72px,1fr));gap:6px}
.play button{font:600 15px Figtree,system-ui,sans-serif;min-height:44px;border-radius:8px;border:1.5px solid var(--rule);background:var(--bg);color:var(--ink);cursor:pointer}
.play button[data-k=before]{border-color:var(--was)}.play button[data-k=calm],.play button[data-k=speaker],.play button[data-k=recorded],.play button[data-k=full]{border-color:var(--now)}
.play button[aria-pressed=true]{background:var(--ink);color:var(--bg)}
.play button:focus-visible{outline:3px solid var(--now);outline-offset:2px}
footer{font-size:14px;color:var(--soft)}
@media(max-width:760px){.row{grid-template-columns:minmax(0,1fr)}}
</style>
<section class="band">
  <h1>The soundscape, before and after</h1>
  <p class="lede" id="lede"></p>
  <div class="key"><span><i style="background:var(--was)"></i>Before (as it is on the site now)</span><span><i style="background:var(--now)"></i>Calm (the new default)</span><span>Speaker: Calm as a phone's own speaker plays it (the default on phones)</span><span>Recorded: Calm with real recordings under it (being tried)</span><span>Full: every layer, nothing grating</span></div>
</section>
<section class="band" style="padding-top:0"><div class="rows" id="rows"></div></section>
<section class="band" style="padding-top:0"><footer id="foot"></footer></section>
<script>
{
const ROWS = ${JSON.stringify(rows.map(r => ({ id: r.id, what: r.what, before: { env: r.before.env, db: r.before.db }, calm: { env: r.calm.env, db: r.calm.db } })))};
const SRC = ${JSON.stringify(Object.fromEntries(rows.flatMap(r => ['before', 'calm', 'speaker', 'recorded', 'full'].map(k => [`${r.id}/${k}`, r[k].src]))))};
const esc = s => String(s).replace(/[&<>"']/g, ch => '&#' + ch.charCodeAt(0) + ';');
const quieter = ROWS.map(r => r.before.db - r.calm.db), avg = quieter.reduce((a, b) => a + b, 0) / quieter.length;
document.getElementById('lede').textContent = 'The same ' + ROWS.length + ' moments of a journey, each about ${secs} seconds. Calm is on average ' + avg.toFixed(0) + ' dB quieter than before, with no hiss, squeal, hum or rattling. Tap to listen; headphones or a phone speaker both work.';
document.getElementById('foot').textContent = ${JSON.stringify(`Rendered ${when} from the game's own sound engine: before is ${base}, after is ${head}, each at its default volume. Made by tools/listen.mjs.`)};
document.getElementById('rows').innerHTML = ROWS.map(r => '<div class="row"><div><h2>' + esc(r.what) + '</h2><div class="db">' + (r.before.db - r.calm.db).toFixed(0) + ' dB quieter in Calm</div></div><div class="strip" data-id="' + esc(r.id) + '"></div><div class="play">' +
  ['before', 'calm', 'speaker', 'recorded', 'full'].map(k => '<button type="button" data-k="' + k + '" data-id="' + esc(r.id) + '" aria-pressed="false">' + ({ before: 'Before', calm: 'Calm', speaker: 'Speaker', recorded: 'Recorded', full: 'Full' })[k] + '</button>').join('') + '</div></div>').join('');
const player = new Audio(); let on = null;
document.getElementById('rows').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const key = b.dataset.id + '/' + b.dataset.k;
  document.querySelectorAll('.play button').forEach(x => x.setAttribute('aria-pressed', 'false'));
  if (on === key) { player.pause(); on = null; return; }
  player.src = SRC[key]; player.currentTime = 0; player.play().then(() => { b.setAttribute('aria-pressed', 'true'); on = key; }).catch(() => {});
});
player.addEventListener('ended', () => { document.querySelectorAll('.play button').forEach(x => x.setAttribute('aria-pressed', 'false')); on = null; });
const draw = el => {
  const r = ROWS.find(x => x.id === el.dataset.id), W = el.clientWidth, H = el.clientHeight, lo = -80, hi = -10;
  const y = d => H - Math.max(0, Math.min(1, (d - lo) / (hi - lo))) * H;
  const path = env => env.map((d, i) => (i ? 'L' : 'M') + (i / (env.length - 1) * W).toFixed(1) + ' ' + y(d).toFixed(1)).join(' ');
  el.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" aria-label="Loudness over time, before and Calm"><path d="' + path(r.before.env) + ' L' + W + ' ' + H + ' L0 ' + H + 'Z" fill="var(--was)" opacity=".35"/><path d="' + path(r.before.env) + '" fill="none" stroke="var(--was)" stroke-width="1.5"/><path d="' + path(r.calm.env) + ' L' + W + ' ' + H + ' L0 ' + H + 'Z" fill="var(--now)" opacity=".45"/><path d="' + path(r.calm.env) + '" fill="none" stroke="var(--now)" stroke-width="2"/></svg>';
};
const strips = document.querySelectorAll('.strip'), ro = new ResizeObserver(() => strips.forEach(draw));
strips.forEach(s => ro.observe(s));
}
</script>
`;
const out = join(root, 'build/listen'); mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'index.html'), html);
console.log(`listen: ${rows.length} scenes, before ${base} and now ${head}: ${rows.map(r => `${r.id} ${(r.before.db - r.calm.db).toFixed(0)} dB quieter`).join(', ')}; build/listen/index.html (${Math.round(html.length / 1024)} kB)`);
