// The main thread's long tasks and the frame times on a phone with its CPU slowed (the background workers' before and
// after, docs/decisions/ADR-2026-12-13-architecture.md, Workers): the built page served from dist/, a phone's screen,
// the CPU 4x slower (CDP), the default journey seeded; it counts the long tasks (over 50 ms, PerformanceObserver) from
// the page's first script to the start screen, then rides at a fast-forward for a while, counting them and the frames'
// times (requestAnimationFrame) as the world streams in.
//   node tools/longtasks.mjs [--rate 8] [--ride 40] [--cpu 4] [--from stockport --to piccadilly] [--at 23:00] [--jump <s>|morning]
//                            [--runs 3] [--workers off] [--governor on] [--dist build/before/dist] [--json out.json]
// (--governor on: the resolution governor on as on a player's phone, window.__governor = true, src/app/governor.ts: the
// pixel ratio it ends on is reported; --jump: ride from that journey time, or a sleeper's morning
// call; --at: the start screen's departure time, as ?at=; --dist: another build, served instead of dist/, to compare)
// (--workers off: every background job inline, window.__workers = false: the before for src/workers/pool.ts)
// Run after `npm run build`. The numbers are the machine's: compare a before and an after on the same one.
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
import { serve } from './loadtime.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const RATE = Number(arg('rate', 8)), RIDE = Number(arg('ride', 40)), CPU = Number(arg('cpu', 4)), RUNS = Number(arg('runs', 3));
const FROM = arg('from'), TO = arg('to'), OUT = arg('json'), WORKERS = arg('workers', 'on') !== 'off', GOVERNOR = arg('governor', 'off') === 'on', JUMP = arg('jump'), AT = arg('at');

const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : 0; };
const sum = xs => xs.reduce((a, b) => a + b, 0);
const round = x => Math.round(x * 10) / 10;

async function once(browser, url) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  await ctx.addInitScript(a => {
    window.__seed = 1; window.__walkIn = false; if (!a.workers) window.__workers = false; if (a.governor) window.__governor = true;
    if (a.from) { const u = new URL(location.href); if (!u.searchParams.has('from')) { u.searchParams.set('from', a.from); u.searchParams.set('to', a.to); if (a.at) u.searchParams.set('at', a.at); history.replaceState(null, '', u); } }
    try { localStorage.clear(); } catch {}
    const w = window;
    w.__long = []; w.__frames = []; w.__phase = 'load';
    new PerformanceObserver(l => { for (const e of l.getEntries()) w.__long.push({ phase: w.__phase, ms: e.duration }); }).observe({ type: 'longtask', buffered: true });
    let last = 0; const tick = t => { if (last && w.__phase === 'ride') w.__frames.push(t - last); last = t; requestAnimationFrame(tick); }; requestAnimationFrame(tick);
  }, { from: FROM, to: TO, workers: WORKERS, governor: GOVERNOR, at: AT });
  const page = await ctx.newPage(), cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
  const t0 = Date.now();
  await page.goto(url);
  await page.waitForSelector('html[data-sim="ready"]', { timeout: 240000 });
  await page.waitForFunction(() => !window.__loading?.shown, null, { timeout: 240000 }).catch(() => null);
  const toStart = Date.now() - t0;
  // (a jump: to the time asked, or the sleeper's morning call less a minute; then the world round it waited for, so
  // the ride is the stretch's, not the jump's)
  if (JUMP) {
    await page.evaluate(jump => { const j = window.__journey; j.begin(false); j.pause(true); j.jumpTo(jump === 'morning' ? Math.max(0, (j.morning() ?? 0) - 60) : +jump); }, JUMP);
    await page.waitForFunction(() => { const w = window.__view?.stats?.()?.world; return w && !w.pending && !(window.__lineWaiting > 0); }, null, { timeout: 600000, polling: 1000 }).catch(() => null);
  }
  const t1 = await page.evaluate(r => { window.__phase = 'ride'; const j = window.__journey; if (!j.started) j.begin(false); j.pause(false); j.setRate(r); return j.t; }, RATE);
  await page.waitForTimeout(RIDE * 1000);
  const got = await page.evaluate(() => ({ long: window.__long, frames: window.__frames, t: window.__journey.t, rung: window.__view.governed?.() ?? null }));
  await ctx.close();
  const of = ph => got.long.filter(l => l.phase === ph).map(l => l.ms);
  return {
    toStart,
    load: { count: of('load').length, totalMs: round(sum(of('load'))), maxMs: round(Math.max(0, ...of('load'))) },
    ride: { count: of('ride').length, totalMs: round(sum(of('ride'))), maxMs: round(Math.max(0, ...of('ride'))), fromS: Math.round(t1), journeyS: Math.round(got.t) },
    rung: got.rung,
    frames: { n: got.frames.length, p50: round(pct(got.frames, 0.5)), p95: round(pct(got.frames, 0.95)), p99: round(pct(got.frames, 0.99)), over50: got.frames.filter(f => f > 50).length },
  };
}

const { server, url } = await serve();
const exe = process.env.CHROMIUM_PATH;
const browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), args: ['--use-gl=swiftshader', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
const runs = [];
for (let i = 0; i < RUNS; i++) { const r = await once(browser, url); runs.push(r); console.log(`run ${i + 1}: ${JSON.stringify(r)}`); }
await browser.close(); server.close();
const med = f => pct(runs.map(f), 0.5);
const summary = {
  cpu: CPU, rate: RATE, workers: WORKERS, governor: GOVERNOR, ride: RIDE, runs: RUNS, journey: FROM ? `${FROM}>${TO}` : 'default', jump: JUMP ?? null,
  toStartMs: med(r => r.toStart),
  load: { count: med(r => r.load.count), totalMs: med(r => r.load.totalMs), maxMs: med(r => r.load.maxMs) },
  ride: { count: med(r => r.ride.count), totalMs: med(r => r.ride.totalMs), maxMs: med(r => r.ride.maxMs) },
  frames: { p50: med(r => r.frames.p50), p95: med(r => r.frames.p95), p99: med(r => r.frames.p99), over50: med(r => r.frames.over50) },
};
console.log(`longtasks (median of ${RUNS}): ${JSON.stringify(summary)}`);
if (OUT) writeFileSync(OUT, JSON.stringify({ summary, runs }, null, 1));
