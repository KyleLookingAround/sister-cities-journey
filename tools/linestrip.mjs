// A whole line in a few pictures a person can read: node tools/linestrip.mjs --from <id> --to <id> [--every 250]
// [--strip-every 100] [--ppm 1] [--row-km 2.5] [--when dusk] [--weather rain] [--date 2026-12-20] [--tier 0]
// [--way direct] [--only sheets|strip] [--out dir]. Builds nothing; run npm run build first. Serves dist/ (or SHOTS_DIST)
// and writes build/strips/<from>-<to>/ (or --out; tools/golden.mjs --lines puts its sheets in its report):
//   sheet-window-NN.jpg, sheet-high-NN.jpg  contact sheets: a frame every --every m (250) from the window seat looking
//                       out and from Outside high, 480 x 270 each, 4 across and 6 down to a page (about 6 km at 250 m),
//                       each labelled with its km, the nearest station or named feature and the side
//   strip-left.jpg, strip-right.jpg  a slit-scan of each side of the line: a fixed camera 4 m beside the track looking
//                       square out, a slice of the view every --strip-every m (100) as wide as that stretch is 40 m out,
//                       joined at --ppm px a metre (1) into one panorama, cut into rows of --row-km (2.5) stacked like
//                       lines of text, with km ticks and the stations and features under each row (a tunnel's stretch dark)
//   index.html          the pages and strips, with their sizes
// The ride is stepped by chainage (window.__view.strip, src/page/hooks.ts: each step jumps the journey to when the train's
// middle is there and waits for the world round the camera), on Low quality, seed 1. Either direction, tier 0 too (it
// is whatever journey the page plans from --from to --to; its first rail leg). Images are composed in the browser's own
// canvas, so it needs nothing beyond Playwright. Uses CHROMIUM_PATH when set, and SwiftShader for WebGL.
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), dist = process.env.SHOTS_DIST ?? join(root, 'dist');
const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const from = opt('from'), to = opt('to');
if (!from || !to) { console.log('node tools/linestrip.mjs --from <id> --to <id> [--every 250] [--strip-every 100] [--ppm 1] [--row-km 2.5] [--when dusk] [--weather rain] [--date YYYY-MM-DD] [--tier 0] [--way <id>] [--only sheets|strip]'); process.exit(1); }
const EVERY = +opt('every', 250), SLICE = +opt('strip-every', 100), PPM = +opt('ppm', 1), ROW_KM = +opt('row-km', 2.5), only = opt('only', '');
const when = opt('when'), weather = opt('weather'), date = opt('date'), tier = opt('tier'), way = opt('way');
const out = opt('out') ?? join(root, 'build/strips', `${from}-${to}`); mkdirSync(out, { recursive: true });
const TW = 480, TH = 270, COLS = 4, ROWS = 6, SW = 320, SH = 180, DREF = 40;

// ---- serve dist/ ----
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.txt': 'text/plain', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.bin': 'application/octet-stream' };
const server = createServer((req, res) => {
  let p = normalize(join(dist, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  if (!p.startsWith(dist)) { res.writeHead(403); return res.end(); }
  if (existsSync(p) && statSync(p).isDirectory()) p = join(p, 'index.html');
  if (!existsSync(p)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[extname(p)] ?? 'application/octet-stream' }); res.end(readFileSync(p));
});
await new Promise(r => server.listen(0, r));
const url = `http://localhost:${server.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

async function openRide(w, h) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await ctx.addInitScript(a => {
    window.__seed = 1; window.__from = a.from; window.__to = a.to; if (a.when) window.__when = a.when; if (a.weather) window.__weather = a.weather;
    if (a.date) window.__date = a.date; if (a.tier !== null) window.__tier = +a.tier; if (a.way) window.__way = a.way;
    try { localStorage.clear(); localStorage.setItem('twin-towns-prefs-v1', JSON.stringify({ quality: 'low', shadows: false })); } catch {}
    // no HUD, sheets or captions in the pictures
    addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = '.ui,.sheet,.overheard,.said,.toast{display:none!important}'; document.head.append(st); });
  }, { from, to, when, weather, date, tier: tier ?? null, way: way ?? null });
  const page = await ctx.newPage();
  page.on('pageerror', e => console.log(`  page error: ${e.message}`));
  await page.goto(url);
  await page.waitForSelector('html[data-sim="ready"]', { timeout: 120000 });
  await page.evaluate(() => { const j = window.__journey; j.begin(false); j.pause(true); });
  return { ctx, page };
}
/** Wait for the world round the camera: the world's tile count steady over a few looks, and a fixed camera's heights
 *  from the rail's own profile, not the stand-in of rail elsewhere (window.__view.poseKnown), at most `max` ms. */
async function settle(page, max = 4000) {
  const t0 = Date.now(); let last = -1, steady = 0;
  while (Date.now() - t0 < max) {
    const n = await page.evaluate(() => (window.__view?.poseKnown?.() === false ? -1 : window.__view?.stats()?.world?.tiles ?? 0)).catch(() => 0);
    steady = n === last && n >= 0 ? steady + 1 : 0; last = n; if (steady >= 2) break;
    await page.waitForTimeout(250);
  }
}
const lineInfo = page => page.evaluate(() => { const s = window.__view.strip; return { range: s.range(), marks: s.marks(), name: document.title }; });
/** The station or named feature nearest a chainage (within 600 m), else the last station passed. */
function nearest(marks, s) {
  let best = null, bd = 600; for (const m of marks) { const d = Math.abs(m.s - s); if (d < bd) { bd = d; best = m; } }
  if (best) return best.name;
  const passed = marks.filter(m => m.kind === 'station' && m.s <= s).pop(); return passed ? `after ${passed.name}` : '';
}

// ---- compose in a blank page's canvas ----
const composer = await (await browser.newContext({ viewport: { width: 800, height: 600 } })).newPage();
await composer.setContent('<html><body style="margin:0"></body></html>');
/** Draw tiles (base64 PNG, label) into a grid page; returns a JPEG buffer. */
async function sheet(tiles, title) {
  const b64 = await composer.evaluate(async ({ tiles, title, TW, TH, COLS }) => {
    const pad = 8, head = 40, lab = 26, rows = Math.ceil(tiles.length / COLS);
    const c = document.createElement('canvas'); c.width = COLS * (TW + pad) + pad; c.height = head + rows * (TH + lab + pad) + pad;
    const g = c.getContext('2d'); g.fillStyle = '#16181b'; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#f2f2ee'; g.font = 'bold 22px sans-serif'; g.fillText(title, pad, 28);
    for (let i = 0; i < tiles.length; i++) {
      const im = new Image(); im.src = 'data:image/png;base64,' + tiles[i].img; await im.decode();
      const x = pad + (i % COLS) * (TW + pad), y = head + Math.floor(i / COLS) * (TH + lab + pad);
      g.drawImage(im, x, y, TW, TH);
      g.fillStyle = '#f2f2ee'; g.font = '15px sans-serif'; g.fillText(tiles[i].label, x + 2, y + TH + 18, TW - 4);
    }
    return c.toDataURL('image/jpeg', 0.85).split(',')[1];
  }, { tiles, title, TW, TH, COLS });
  return Buffer.from(b64, 'base64');
}
/** Join slices (base64 PNG, metres each) into rows of ROW_KM, ticks and names under each; returns a JPEG buffer. */
async function strip(slices, marks, s0, title) {
  const b64 = await composer.evaluate(async ({ slices, marks, s0, title, PPM, ROW_KM, SH }) => {
    const rowW = Math.round(ROW_KM * 1000 * PPM), band = 62, head = 36, total = slices.reduce((a, x) => a + x.m, 0), rows = Math.max(1, Math.ceil(total / (ROW_KM * 1000)));
    const c = document.createElement('canvas'); c.width = rowW + 20; c.height = head + rows * (SH + band) + 10;
    const g = c.getContext('2d'); g.fillStyle = '#16181b'; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#f2f2ee'; g.font = 'bold 20px sans-serif'; g.fillText(title, 10, 25);
    let m = 0;
    const dark = document.createElement('canvas'); dark.width = 4; dark.height = SH; { const d = dark.getContext('2d'); d.fillStyle = '#0c0d0f'; d.fillRect(0, 0, 4, SH); }
    for (const sl of slices) {
      let im = dark; if (sl.img) { im = new Image(); im.src = 'data:image/png;base64,' + sl.img; await im.decode(); }
      const w = sl.m * PPM; let left = m, drawn = 0;
      // a slice crossing a row's end is split between the rows
      while (drawn < w - 0.01) {
        const r = Math.floor(left / (ROW_KM * 1000)), x0 = (left - r * ROW_KM * 1000) * PPM, room = Math.min(w - drawn, rowW - x0), y = head + r * (SH + band);
        g.drawImage(im, (drawn / w) * im.width, 0, (room / w) * im.width, im.height, 10 + x0, y, room, SH);
        drawn += room; left += room / PPM;
      }
      m += sl.m;
    }
    // km ticks and the names along each row
    g.font = '13px sans-serif';
    for (let r = 0; r < rows; r++) {
      const y = head + r * (SH + band) + SH, a = r * ROW_KM * 1000;
      g.fillStyle = '#9aa0a6';
      for (let k = Math.ceil(a / 500) * 500; k <= a + ROW_KM * 1000; k += 500) { const x = 10 + (k - a) * PPM; g.fillRect(x, y, 1, k % 1000 ? 5 : 10); if (k % 1000 === 0) g.fillText(`${k / 1000} km`, x + 3, y + 14); }
      // stations first, then features, each name on the first of three lines where it fits (one that fits nowhere keeps only its tick)
      const ends = [-1e9, -1e9, -1e9];
      for (const mk of [...marks.filter(m => m.kind === 'station'), ...marks.filter(m => m.kind !== 'station')]) {
        const d = mk.s - s0; if (d < a || d > a + ROW_KM * 1000) continue;
        const x = 10 + (d - a) * PPM, w = g.measureText(mk.name).width;
        g.fillStyle = mk.kind === 'station' ? '#ffd166' : '#8ecae6'; g.fillRect(x, y - SH, 1, SH + 4);
        const row = ends.findIndex(e => e < x); if (row < 0) continue;
        g.fillText(mk.name, x + 3, y + 28 + row * 14); ends[row] = x + w + 8;
      }
    }
    return c.toDataURL('image/jpeg', 0.85).split(',')[1];
  }, { slices, marks, s0, title, PPM, ROW_KM, SH });
  return Buffer.from(b64, 'base64');
}

const t0 = Date.now(), made = [];
let info = null;
// ---- 1. contact sheets ----
if (only !== 'strip') {
  const { ctx, page } = await openRide(TW, TH);
  info = await lineInfo(page);
  const [a, b] = info.range, steps = []; for (let s = a; s <= b; s += EVERY) steps.push(s);
  console.log(`${from} to ${to}: ${((b - a) / 1000).toFixed(1)} km, ${steps.length} frames a view`);
  for (const view of ['window', 'high']) {
    const tiles = [];
    if (view === 'high') { await page.evaluate(() => window.__journey.outside(true, 'high', 170)); await page.waitForTimeout(1500); }
    for (const s of steps) {
      const side = await page.evaluate(({ s, view }) => {
        const j = window.__journey; j.jumpTo(window.__view.strip.timeAt(s));
        const p = j.snapshot().pax, left = p.v < 0, fwd = Math.abs(p.yaw) < 1.6;
        if (view === 'window') j.look((left === fwd ? 1 : -1) * 78, -5);
        return left ? 'left' : 'right';
      }, { s, view });
      await page.waitForTimeout(view === 'high' ? 500 : 250); await settle(page);
      const img = (await page.screenshot({ type: 'png' })).toString('base64');
      if (tiles.length % 10 === 9) console.log(`  ${view} ${tiles.length + 1}/${steps.length}`);
      tiles.push({ img, label: `${((s - a) / 1000).toFixed(2)} km · ${nearest(info.marks, s)} · ${view === 'window' ? `seat, ${side}` : 'high'}` });
    }
    for (let p = 0; p * COLS * ROWS < tiles.length; p++) {
      const part = tiles.slice(p * COLS * ROWS, (p + 1) * COLS * ROWS), file = `sheet-${view}-${String(p + 1).padStart(2, '0')}.jpg`;
      writeFileSync(join(out, file), await sheet(part, `${from} → ${to} · ${view === 'window' ? 'from the seat' : 'Outside high'} · page ${p + 1}`));
      made.push(file); console.log(' ', file);
    }
  }
  await ctx.close();
}
// ---- 2. slit-scan strips ----
if (only !== 'sheets') {
  const { ctx, page } = await openRide(SW, SH);
  info ??= await lineInfo(page);
  const [a, b] = info.range;
  const fov = await page.evaluate(() => window.__journey.eyes.fov());
  const hfov = 2 * Math.atan(Math.tan(fov * Math.PI / 360) * SW / SH), ppmRef = SW / (2 * DREF * Math.tan(hfov / 2));
  const cut = Math.max(2, Math.min(SW, Math.round(SLICE * ppmRef)));
  for (const side of ['left', 'right']) {
    const slices = [];
    // in a tunnel the side camera would sit inside the hill: its stretch is drawn dark, and not rendered
    const bores = info.marks.filter(m => m.kind === 'tunnel' && m.to - m.from > 20);
    for (let s = a; s < b; s += SLICE) {
      if (bores.some(t => s + SLICE / 2 >= t.from && s + SLICE / 2 <= t.to)) { slices.push({ img: null, m: Math.min(SLICE, b - s) }); continue; }
      await page.evaluate(({ s, side }) => { window.__journey.jumpTo(window.__view.strip.timeAt(Math.min(s + 40, window.__view.strip.range()[1]))); window.__view.strip.pose(s, side); }, { s, side });
      // the world streams ahead of the train: wait for it only every 300 m, a frame otherwise
      if (slices.length % Math.max(1, Math.round(300 / SLICE)) === 0) await settle(page, 2500); else await page.waitForTimeout(60);
      // the middle of a camera looking square out: each slice is narrow, so it reads the same either side (the far side's
      // slices run the other way inside themselves, a few metres each, which doesn't show)
      const shot = await page.screenshot({ type: 'png', clip: { x: Math.round((SW - cut) / 2), y: 0, width: cut, height: SH } });
      slices.push({ img: shot.toString('base64'), m: Math.min(SLICE, b - s) });
      if (slices.length % 50 === 0) console.log(`  strip ${side} ${((s - a) / 1000).toFixed(1)}/${((b - a) / 1000).toFixed(1)} km`);
    }
    const file = `strip-${side}.jpg`;
    writeFileSync(join(out, file), await strip(slices, info.marks, a, `${from} → ${to} · ${side} side · ${(SLICE)} m a slice, ${PPM} px a metre`));
    made.push(file); console.log(' ', file);
  }
  await ctx.close();
}
// ---- 3. the index ----
const sizes = made.map(f => [f, statSync(join(out, f)).size]);
const html = `<!doctype html><meta charset="utf-8"><title>${from} to ${to}</title>
<style>body{font:15px system-ui,sans-serif;margin:16px;background:#111;color:#eee}a{color:#8ecae6}img{max-width:100%;display:block;margin:8px 0 24px}</style>
<h1>${from} → ${to}</h1><p>${info ? ((info.range[1] - info.range[0]) / 1000).toFixed(1) + ' km, ' : ''}made ${new Date().toISOString().slice(0, 16)} in ${((Date.now() - t0) / 60000).toFixed(1)} min; ${(sizes.reduce((x, [, n]) => x + n, 0) / 1e6).toFixed(1)} MB in all.</p>
<ul>${sizes.map(([f, n]) => `<li><a href="${f}">${f}</a> (${(n / 1e3).toFixed(0)} kB)</li>`).join('')}</ul>
${sizes.map(([f]) => `<h2>${f}</h2><img src="${f}" loading="lazy">`).join('\n')}`;
writeFileSync(join(out, 'index.html'), html);
console.log(`${out}/index.html (${((Date.now() - t0) / 60000).toFixed(1)} min)`);
await browser.close(); server.close();
