// A trailer made from the game's own footage: node tools/trailer.mjs [--probe | --record | --edit] [shot ...].
// Builds nothing; run npm run build first. Serves dist/ as tools/shots.mjs does, opens each shot's journey at 1280x720
// (one pixel per CSS pixel) on High with shadows, the HUD hidden, jumps to its moment, lets the world round the camera
// load with the journey held, then steps the page's clock (window.__frameT) by 1/15 s a frame and screenshots each one,
// so a software-rendered page records smooth footage however slowly it draws (each frame shown twice in the 30 fps cut).
//   --probe   two stills a shot (its first frame and its last, jumped to) in build/trailer/probe/, to choose from
//   --record  every frame of each shot in build/trailer/frames/<shot>/ (a shot already recorded is kept unless named)
//   --edit    the cut: title cards from the game's colours (src/ui/styles/tokens.css), the shots in CUT order with short
//             crossfades, H.264 at 1280x720 30 fps to trailer/trailer.mp4, and a contact sheet to trailer/stills.jpg
// Uses CHROMIUM_PATH when set, SwiftShader for WebGL, and ffmpeg for the edit.
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), dist = join(root, 'dist'), work = join(root, 'build/trailer'), outDir = join(root, 'trailer');
const W = 1280, H = 720, FPS = 30, CAP = 15;   // drawn at 15 frames a second (software WebGL is slow), each shown twice
const argv = process.argv.slice(2), mode = argv.find(a => a.startsWith('--'))?.slice(2) ?? 'probe', named = argv.filter(a => !a.startsWith('--'));

// the look out of the window from the seat (as tools/shots.mjs does it), yaw and pitch in degrees off the window side
const LOOK = (yaw = 70, pitch = -6) => `setTimeout(() => { const p = j.snapshot().pax, left = p.v < 0, fwd = Math.abs(p.yaw) < 1.6; j.look((left === fwd ? 1 : -1) * ${yaw}, ${pitch}); }, 400);`;
const FEATURE = re => `(j.events().find(e => e.kind === 'feature' && ${re}.test(e.name ?? e.id)) ?? { t: j.duration * 0.4 })`;
/** A corridor feature's place: its point, else the middle of its line or outline. */
function featureAt(corridor, id) {
  const c = JSON.parse(readFileSync(join(root, 'src/data/network/corridors', corridor + '.json'), 'utf8')), f = c.features.find(x => x.id === id);
  const pts = f?.at ? [[f.at.lat, f.at.lon]] : f?.path ?? f?.outline;
  return [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length];
}
const STK = { from: 'stockport', to: 'piccadilly' }, ALBULA = { from: 'thusis', to: 'st-moritz' };
/** Each shot: the page's flags (from, to, when, weather, date), what to do there (j is window.__journey), and how long. */
const SHOTS = {
  // the quiet opening: from the window seat over Stockport Viaduct in the morning, looking down into the Mersey valley
  'open-viaduct-seat': { init: { ...STK, when: 'morning' }, secs: 4.5, go: `const e = j.events().find(e => /mersey/i.test(e.name)) ?? { t: 200 }; j.jumpTo(e.t - 3); ${LOOK(72, -12)}` },
  'stk-viaduct-high': { init: { ...STK, when: 'morning' }, secs: 4, go: `const e = j.events().find(e => /mersey/i.test(e.name)) ?? { t: 200 }; j.jumpTo(e.t - 2); j.outside(true, 'high', 170);` },
  'beziers-summer': { init: { from: 'beziers', to: 'agde', date: '2026-07-15', when: 'midday' }, secs: 4, go: `j.jumpTo(j.duration * 0.55); j.outside(true, 'alongside', 55);` },
  'beziers-seat': { init: { from: 'beziers', to: 'agde', date: '2026-07-15', when: 'midday' }, secs: 4, go: `j.jumpTo(j.duration * 0.5); ${LOOK(62, -6)}` },
  'fuerth-outside': { init: { from: 'cadolzburg', to: 'nurnberg-hauptbahnhof', when: 'midday' }, secs: 4, go: `j.jumpTo(j.duration * 0.5); j.outside(true, 'alongside', 55);` },
  'blackpool-tram': { init: { from: 'blackpool-north', to: 'pleasure-beach', when: 'dusk' }, secs: 4, go: `j.jumpTo(j.duration * 0.6); j.outside(true, 'alongside', 40);` },
  'blackpool-tram-seat': { init: { from: 'blackpool-north', to: 'pleasure-beach', when: 'dusk' }, secs: 4, go: `j.jumpTo(j.duration * 0.6); ${LOOK(62, -4)}` },
  'london-bus': { init: { from: 'london-waterloo', to: 'westminster-abbey', when: 'midday' }, secs: 4, go: `j.jumpTo(j.duration * 0.55);` },
  'channel-outside': { init: { from: 'london-st-pancras-international', to: 'paris-gare-du-nord', when: 'midday' }, secs: 4, go: `j.jumpTo(j.duration * 0.7); j.outside(true, 'alongside', 60);` },
  'channel-high': { init: { from: 'london-st-pancras-international', to: 'paris-gare-du-nord', when: 'midday' }, secs: 4, go: `j.jumpTo(j.duration * 0.85); j.outside(true, 'high', 170);` },
  'rain-window': { init: { ...STK, weather: 'rain' }, secs: 4, go: `j.jumpToEvent('call:heaton-chapel', -75); ${LOOK(60, -4)}` },
  // the Albula line in the valley above Thusis, mountains behind, from alongside
  'crossing-ch': { init: { ...ALBULA, when: 'midday' }, secs: 4, go: `j.jumpTo(269); j.outside(true, 'alongside', 30);` },
  // the Rangaubahn's level crossing near Zirndorf (half barriers, the Andreaskreuz): a fixed camera by the road as the train comes through
  'crossing-de': { init: { from: 'cadolzburg', to: 'nurnberg-hauptbahnhof', when: 'midday' }, secs: 4.5, go: () => { const [lat, lon] = featureAt('cadolzburg-nurnberg-hauptbahnhof', 'crossing-6585'); return `const t = j.timeNear(${lat}, ${lon}, -3); j.jumpTo(t - 5); setTimeout(() => window.__view.poseAt(${lat}, ${lon}, -38, -6, 4, 2), 300);`; } },
  'albula-viaduct-outside': { init: { ...ALBULA, date: '2027-01-20', when: 'midday' }, secs: 5, go: `j.jumpTo(${FEATURE('/landwasserviadukt/i')}.t + 3); j.outside(true, 'alongside', 70);` },
  'albula-viaduct-seat': { init: { ...ALBULA, date: '2027-01-20', when: 'midday' }, secs: 4, go: `j.jumpTo(${FEATURE('/landwasserviadukt/i')}.t + 2); ${LOOK(70, -14)}` },
  'albula-spirals-high': { init: { ...ALBULA, date: '2027-01-20', when: 'midday' }, secs: 4.5, go: `j.jumpTo(${FEATURE('/rugnux-viadukt/i')}.t); j.outside(true, 'high', 320);` },
  'albula-spirals-along': { init: { ...ALBULA, date: '2027-01-20', when: 'midday' }, secs: 4.5, go: `j.jumpTo(${FEATURE('/rugnux-viadukt/i')}.t + 25); j.outside(true, 'alongside', 70);` },
  'albula-forward': { init: { ...ALBULA, date: '2027-01-20', when: 'midday' }, secs: 4, go: `j.jumpTo(${FEATURE('/rugnux-viadukt/i')}.t - 12); setTimeout(() => j.eyes.preset('forward'), 400);` },
  'albula-tunnel': { init: { ...ALBULA, date: '2027-01-20', when: 'midday' }, secs: 3.5, go: `j.jumpTo(${FEATURE('/greifenstein-tunnel/i')}.t - 2); setTimeout(() => j.eyes.preset('forward'), 400);` },
  'albula-behind': { init: { ...ALBULA, date: '2027-01-20', when: 'midday' }, secs: 4, go: `j.jumpTo(j.duration * 0.8); j.outside(true, 'chase', 50);` },
  'night-stk-seat': { init: { ...STK, when: 'night' }, secs: 4, go: `j.jumpToEvent('call:levenshulme', -40); ${LOOK(62, -4)}` },
  'night-picc-approach': { init: { ...STK, when: 'night' }, secs: 4.5, go: `j.jumpToEvent('end', -25);` },
  'night-outside': { init: { ...STK, when: 'night' }, secs: 4, go: `j.jumpToEvent('call:levenshulme', -30); j.outside(true, 'alongside', 60);` },
  'night-picc-high': { init: { ...STK, when: 'night' }, secs: 4, go: `j.jumpToEvent('end', -50); j.outside(true, 'high', 170);` },
  'paris-metro': { init: { from: 'paris-gare-du-nord', to: 'chatelet', when: 'night' }, secs: 4, go: `j.jumpTo(j.duration * 0.5); ${LOOK(40, -4)}` },
  'dusk-viaduct-high': { init: { ...STK, when: 'dusk' }, secs: 5, go: `const e = j.events().find(e => /mersey/i.test(e.name)) ?? { t: 200 }; j.jumpTo(e.t - 2); j.outside(true, 'high', 220);` },
  // more to choose from
  'mersey-ferry': { init: { from: 'liverpool-james-street', to: 'seacombe', when: 'dusk' }, secs: 4, go: `j.jumpTo(j.duration * 0.5); j.outside(true, 'alongside', 60);` },
  'mersey-ferry-seat': { init: { from: 'liverpool-james-street', to: 'seacombe', when: 'dusk' }, secs: 4, go: `j.jumpTo(j.duration * 0.5); ${LOOK(62, -4)}` },
  'edale-high': { init: { from: 'hazel-grove', to: 'sheffield', when: 'midday' }, secs: 4.5, go: `j.jumpToEvent('call:edale', -60); j.outside(true, 'high', 220);` },
  'edale-seat': { init: { from: 'hazel-grove', to: 'sheffield', when: 'midday' }, secs: 4, go: `j.jumpToEvent('call:edale', -90); ${LOOK(62, -6)}` },
  'lime-street-night': { init: { from: 'oxford-road', to: 'liverpool-lime-street', when: 'night' }, secs: 4, go: `j.jumpToEvent('end', -30); setTimeout(() => j.eyes.preset('forward'), 400);` },
  'albula-snowfall': { init: { ...ALBULA, date: '2027-01-20', when: 'midday', weather: 'rain' }, secs: 4.5, go: `j.jumpTo(j.duration * 0.8); j.outside(true, 'alongside', 55);` },
  'albula-snowfall-seat': { init: { ...ALBULA, date: '2027-01-20', when: 'midday', weather: 'rain' }, secs: 4, go: `j.jumpTo(j.duration * 0.75); ${LOOK(62, -6)}` },
  'sheffield-tram-dusk': { init: { from: 'sheffield', to: 'university-of-sheffield', when: 'dusk' }, secs: 4, go: `j.jumpTo(j.duration * 0.5); j.outside(true, 'alongside', 40);` },
  'paris-arrive-night': { init: { from: 'london-st-pancras-international', to: 'paris-gare-du-nord', when: 'night' }, secs: 4.5, go: `j.jumpToEvent('end', -40); j.outside(true, 'high', 170);` },
  'blackpool-high-dusk': { init: { from: 'blackpool-north', to: 'pleasure-beach', when: 'dusk' }, secs: 4.5, go: `j.jumpTo(j.duration * 0.5); j.outside(true, 'high', 170);` },
  'picc-dusk-along': { init: { ...STK, when: 'dusk' }, secs: 4.5, go: `j.jumpToEvent('end', -35); j.outside(true, 'alongside', 45);` },
};
/** The cut, in order: a title card ([text lines], seconds) or a shot's name. */
const CUT = [
  ['card', ['Window Seat'], 2.5],
  'open-viaduct-seat', 'stk-viaduct-high',
  ['card', ['Any journey.', 'Anywhere.'], 2],
  'channel-outside', 'beziers-summer', 'crossing-ch',
  ['card', ['Built from real map data'], 2],
  'albula-forward', 'albula-spirals-high',
  'rain-window', 'picc-dusk-along', 'blackpool-tram', 'mersey-ferry',
  ['card', ['After dark'], 1.6],
  'night-stk-seat', 'night-outside', 'lime-street-night', 'night-picc-approach', 'paris-arrive-night', 'night-picc-high',
  ['card', ['Window Seat', 'Any journey. Anywhere.'], 3],
];

if (mode === 'edit') { edit(); process.exit(0); }

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.txt': 'text/plain', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.bin': 'application/octet-stream' };
const base = (readFileSync(join(dist, 'index.html'), 'utf8').match(/src="(\/[^"]*?\/)assets\//) || [, '/'])[1];
const server = createServer((req, res) => {
  try {
    const path = decodeURIComponent(req.url.split('?')[0]);
    if (!path.startsWith(base)) { res.writeHead(404); res.end(); return; }
    const p = join(dist, normalize(path.slice(base.length).replace(/^\/+/, '') || 'index.html'));
    if (!p.startsWith(dist) || !existsSync(p) || !statSync(p).isFile()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream' }); res.end(readFileSync(p));
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}${base}`;
const exe = process.env.CHROMIUM_PATH;
const browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), args: ['--use-gl=swiftshader', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });

/** Wait till the world round the camera has loaded (nothing pending, the tile count steady), at most `max` ms. */
async function settle(page, max = 90000) {
  const t0 = Date.now(); let last = -1, steady = 0;
  while (Date.now() - t0 < max) {
    const w = await page.evaluate(() => { const s = window.__view?.stats()?.world; return s ? { tiles: s.tiles, pending: (s.pending ?? 0) + (window.__lineWaiting ?? 0) } : null; }).catch(() => null);
    const n = w?.tiles ?? 0;
    steady = n === last && !w?.pending ? steady + 1 : 0; last = n;
    if (steady >= 3) break;
    await page.waitForTimeout(700);
  }
}

/** Open a shot's journey at its moment, held, with the world loaded and the camera's eases finished. */
async function openShot(name) {
  const shot = SHOTS[name];
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  await ctx.addInitScript(a => {
    window.__seed = 1; window.__walkIn = false; window.__date = a.date ?? '2026-11-28';
    if (a.from) window.__from = a.from; if (a.to) window.__to = a.to; if (a.when) window.__when = a.when; window.__weather = a.weather ?? 'clear';
    try { localStorage.clear(); localStorage.setItem('twin-towns-prefs-v1', JSON.stringify({ quality: 'high', shadows: true, sound: false, hintSeen: true })); } catch {}
    // the clock: real time while the shot is set up, then held at window.__hold and moved on only by the recorder
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = cb => raf(now => { window.__frameT = window.__hold ?? now; cb(window.__frameT); });
    // no HUD, panels or cards: only the view
    addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = 'body > :not(canvas) { visibility: hidden !important; }'; document.head.append(s); });
  }, shot.init);
  const page = await ctx.newPage();
  page.on('pageerror', e => console.log(`  page error (${name}): ${e.message}`));
  await page.goto(url);
  await page.waitForSelector('html[data-sim="ready"]', { timeout: 60000 }).catch(() => console.log('  not ready in 60 s'));
  await page.evaluate(() => window.__view?.ready).catch(() => {});
  await page.evaluate(go => { const j = window.__journey; j.begin(false); j.pause(true); j.setRate(1); (0, eval)(`(j => { ${go} })`)(j); }, typeof shot.go === 'function' ? shot.go() : shot.go);
  await page.waitForTimeout(800); await settle(page); await page.waitForTimeout(2500);
  return { ctx, page };
}

/** Move the held clock on by ms and wait till a frame has been drawn with it. */
const step = (page, ms) => page.evaluate(ms => new Promise(r => { window.__hold += ms; requestAnimationFrame(() => r()); }), ms);
const startClock = page => page.evaluate(() => new Promise(r => { window.__hold = window.__frameT; window.__journey.pause(false); requestAnimationFrame(() => requestAnimationFrame(r)); }));

const list = named.length ? named.filter(n => SHOTS[n]) : Object.keys(SHOTS);
for (const name of list) {
  const t0 = Date.now();
  const { ctx, page } = await openShot(name);
  await startClock(page);
  if (mode === 'probe') {
    const dir = join(work, 'probe'); mkdirSync(dir, { recursive: true });
    await page.screenshot({ path: join(dir, `${name}-a.jpg`), quality: 85, timeout: 180000 });
    for (let k = 0; k < 4; k++) await step(page, 1000 / FPS);   // the eases see a few frames
    await page.evaluate(s => { const j = window.__journey; j.jumpTo(j.t + s); }, SHOTS[name].secs);
    await page.waitForTimeout(500); await settle(page, 20000); await step(page, 1000 / FPS);
    await page.screenshot({ path: join(dir, `${name}-b.jpg`), quality: 85, timeout: 180000 });
    const info = await page.evaluate(() => ({ t: Math.round(window.__journey.t), phase: window.__journey.phase, d: Math.round(window.__journey.duration) }));
    console.log(`${name}: t ${info.t} of ${info.d} (${info.phase}), ${Math.round((Date.now() - t0) / 1000)} s`);
  } else if (mode === 'record') {
    const dir = join(work, 'frames', name); rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
    const n = Math.round(SHOTS[name].secs * CAP);
    for (let f = 0; f < n; f++) {
      await page.screenshot({ path: join(dir, `${String(f).padStart(4, '0')}.jpg`), type: 'jpeg', quality: 92, timeout: 180000 });
      await step(page, 1000 / CAP);
      if (f % 15 === 14) await settle(page, 4000);   // a moving train: let tiles coming into view land between frames
    }
    console.log(`${name}: ${n} frames, ${Math.round((Date.now() - t0) / 1000)} s`);
  }
  await ctx.close();
}
await browser.close(); server.close();

/** The cut: cards and shots joined with short crossfades into trailer/trailer.mp4, and a contact sheet. */
function edit() {
  const tokens = readFileSync(join(root, 'src/ui/styles/tokens.css'), 'utf8'), tok = k => tokens.match(new RegExp(`--${k}:\\s*(#[0-9a-fA-F]{6})`))[1];
  const bg = tok('bg'), ink = tok('ink'), accent = tok('accent'), soft = tok('soft');
  const ff = (...a) => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...a], { stdio: 'inherit' });
  const cards = join(work, 'cards'), clips = join(work, 'clips'); mkdirSync(cards, { recursive: true }); mkdirSync(clips, { recursive: true }); mkdirSync(outDir, { recursive: true });
  const font = ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'];
  const esc = s => s.replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/'/g, "\\'").replace(/\./g, '.');
  const XF = 0.5, parts = [];
  CUT.forEach((c, i) => {
    const out = join(clips, `${String(i).padStart(2, '0')}.mp4`);
    if (Array.isArray(c)) {
      // a card: the first line large in ink, the rest in soft, a short accent rule (the game's colours)
      const [, lines, secs] = c, big = lines[0], rest = lines.slice(1);
      const draw = [`drawtext=fontfile=${font[0]}:text='${esc(big)}':fontcolor=${ink}:fontsize=${big.length > 14 ? 54 : 76}:x=(w-text_w)/2:y=(h-text_h)/2-${rest.length ? 40 : 0}`,
        `drawbox=x=(iw-90)/2:y=ih/2+${rest.length ? 20 : 60}:w=90:h=4:color=${accent}:t=fill`,
        ...rest.map((l, k) => `drawtext=fontfile=${font[1]}:text='${esc(l)}':fontcolor=${soft}:fontsize=34:x=(w-text_w)/2:y=h/2+${48 + k * 46}`)];
      ff('-f', 'lavfi', '-i', `color=c=${bg}:s=${W}x${H}:r=${FPS}:d=${secs}`, '-vf', `${draw.join(',')},fade=t=in:st=0:d=0.4,fade=t=out:st=${secs - 0.4}:d=0.4`,
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', out);
      parts.push({ out, secs });
    } else {
      const dir = join(work, 'frames', c);
      if (!existsSync(dir)) { console.log(`  no frames for ${c}, left out`); return; }
      const n = readdirSync(dir).length;
      ff('-framerate', String(CAP), '-i', join(dir, '%04d.jpg'), '-vf', `scale=${W}:${H},fps=${FPS},format=yuv420p`, '-c:v', 'libx264', '-crf', '18', out);
      parts.push({ out, secs: n / CAP, shot: c, dir, n });
    }
  });
  // chain the crossfades
  const inputs = parts.flatMap(p => ['-i', p.out]); let chain = '', last = '[0:v]', t = parts[0].secs;
  for (let k = 1; k < parts.length; k++) {
    const lbl = `[v${k}]`; chain += `${last}[${k}:v]xfade=transition=fade:duration=${XF}:offset=${(t - XF).toFixed(3)}${lbl};`;
    last = lbl; t += parts[k].secs - XF;
  }
  ff(...inputs, '-filter_complex', chain.replace(/;$/, ''), '-map', last, '-c:v', 'libx264', '-preset', 'slow', '-crf', '21', '-pix_fmt', 'yuv420p', '-r', String(FPS), '-movflags', '+faststart', join(outDir, 'trailer.mp4'));
  // the contact sheet: the middle frame of every shot, four across at 320 wide
  const mids = parts.filter(p => p.shot).map(p => join(p.dir, `${String(Math.floor(p.n / 2)).padStart(4, '0')}.jpg`));
  const cols = 4, rows = Math.ceil(mids.length / cols), list = join(work, 'mids.txt');
  writeFileSync(list, mids.map(m => `file '${m}'`).join('\n'));
  ff('-f', 'concat', '-safe', '0', '-i', list, '-vf', `scale=320:180,tile=${cols}x${rows}:padding=4:color=${bg}`, '-frames:v', '1', '-q:v', '3', join(outDir, 'stills.jpg'));
  console.log(`trailer/trailer.mp4: ${t.toFixed(1)} s, ${(statSync(join(outDir, 'trailer.mp4')).size / 1e6).toFixed(1)} MB; trailer/stills.jpg: ${mids.length} shots`);
}
