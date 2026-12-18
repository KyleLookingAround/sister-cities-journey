#!/usr/bin/env node
// The rail's gradient, kept to what the line can climb (the rule both terrain builds apply to each leg's rail level, and
// this tool applies again to the levels already built). A rail level read from the ground can jump where the model
// shows something other than the track: the ground under a station's deck (Piccadilly's over the tram stop), a road
// under a viaduct, a bridge deck by a tunnel's mouth. No railway climbs 20% in 10 m, so such a jump is the model's.
//
//  - Each leg's cap from its own line (`capOf`): an adhesion railway 4% (40 in 1000), or more where the line's own
//    sustained gradient, its steepest kilometre, says it climbs harder (1.25 times that: the Bernina's 7%, the
//    Albula's 3.5% under the 4%); a tram 8%, a metro 6%; a rack section (a feature `rack`, OSM's rack=*) and a
//    suspension railway (its level is its car's) not at all; nor a set from a surface model alone (Copernicus), whose
//    build keeps its rail to a railway's gradients its own way (tools/line/terrain.mjs).
//  - A stretch steeper than the cap is spread, not clipped (`capGrade`): the level limited to the cap running forwards
//    and again running back, and the two averaged, so a jump becomes a ramp centred on it at no more than the cap,
//    eased over 50 m; then each stretch that changed is taken straight across from the level where it leaves to where
//    it's back, where that is within the cap (a road under a bridge, a hill over a covered way: out and back, so
//    straight across; a step: one even ramp). A profile within the cap is untouched.
//  - A terminus read at the street under its deck (`atEnds`): a step of more than 3 m within 400 m of a leg's end, the
//    short end stretch at the level of the line beyond it.
//  - Two lines' levels at one place (`reconcile`): where a leg's level had to be spread (more than 1 m from what was
//    read, within 300 m) and another leg runs within 6 m of it, alongside, that needed far less, it takes that leg's
//    level there, eased in over 50 m, then is kept to its cap again: the same railway read twice, once wrongly
//    (Piccadilly's Stockport line read the street under the deck the Airport line reads right).
//
//  - A station's platforms at one level (`decks`): where the legs beside one station's platforms read more than 1.5 m
//    apart, each takes the highest (the deck over arches or a street), eased in over 100 m.
//
//    node tools/line/grade.mjs [--write] [--list] [--set <id>]   re-applies the rule to every set's terrain base
//                                                                (src/data/regions/<set>/terrain/base.json `rail`)
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** An adhesion railway's cap, a tram's and a metro's (rise over run). */
export const GRADE = { rail: 0.04, tram: 0.08, metro: 0.06, sustained: 1.25, most: 0.12 };

/** The cap for a leg: its corridor's mode and features, and its own steepest kilometre (levels every `step` m). Null
 *  where none applies (a rack railway, a suspension railway). */
export function capOf(corridor, ys, step) {
  if (corridor?.mode === 'suspended' || (corridor?.features ?? []).some(f => f.kind === 'rack' || f.rack)) return null;
  const base = corridor?.mode === 'tram' ? GRADE.tram : corridor?.mode === 'metro' ? GRADE.metro : GRADE.rail;
  // (its steepest kilometres, the 90th percentile of every kilometre's climb: one bad jump in the model doesn't count)
  const w = Math.max(1, Math.round(1000 / step)), gs = [];
  for (let k = 0; k + w < ys.length; k += Math.max(1, w >> 2)) gs.push(Math.abs(ys[k + w] - ys[k]) / (w * step));
  gs.sort((a, b) => a - b); const steep = gs.length ? gs[Math.floor(gs.length * 0.9)] : 0;
  return Math.min(GRADE.most, Math.max(base, steep * GRADE.sustained));
}

/** Levels `ys` (every `step` m) kept to `cap`: spread where steeper, untouched where not. */
export function capGrade(read, step, cap) {
  const n = read.length; if (n < 2 || !cap) return Float64Array.from(read);
  const ys = atEnds(read, step, cap);
  const run = src => {
    const d = cap * step, f = Float64Array.from(src), b = Float64Array.from(src);
    for (let k = 1; k < n; k++) f[k] = Math.min(f[k - 1] + d, Math.max(f[k - 1] - d, src[k]));
    for (let k = n - 2; k >= 0; k--) b[k] = Math.min(b[k + 1] + d, Math.max(b[k + 1] - d, src[k]));
    return Float64Array.from(f, (v, k) => (v + b[k]) / 2);
  };
  const once = run(ys);
  // (eased over 50 m where it changed: a moving average there, kept to the cap again)
  const W = Math.max(1, Math.round(25 / step)), touched = new Uint8Array(n);
  for (let k = 0; k < n; k++) if (Math.abs(once[k] - ys[k]) > 0.01) for (let q = Math.max(0, k - 2 * W); q <= Math.min(n - 1, k + 2 * W); q++) touched[q] = 1;
  const eased = Float64Array.from(once, (v, k) => { if (!touched[k]) return v; let s = 0, c = 0; for (let q = Math.max(0, k - W); q <= Math.min(n - 1, k + W); q++) { s += once[q]; c++; } return s / c; });
  const spread = run(eased);
  // each stretch it changed, straight across from the level where it leaves to where it's back, where that is within the
  // cap: the gentlest way over a road under a bridge read as the rail, a hill over a covered way, or a step
  // (a stretch is every sample it changed, and any gap under 50 m between two: the spread crosses the level read)
  const out = Float64Array.from(spread), ch = k => Math.abs(spread[k] - ys[k]) > 0.05, gap = Math.round(50 / step);
  for (let a = 0; a < n; a++) {
    if (!ch(a)) continue;
    let b = a; for (let q = a + 1; q < n && q <= b + gap; q++) if (ch(q)) b = q;
    const i0 = Math.max(0, a - 1), i1 = Math.min(n - 1, b + 1), y0 = ys[i0], y1 = ys[i1];
    if (i1 > i0 && Math.abs(y1 - y0) <= cap * step * (i1 - i0)) for (let k = i0; k <= i1; k++) out[k] = y0 + (y1 - y0) * (k - i0) / (i1 - i0);
    a = b;
  }
  return out;
}

/** A step of more than END_STEP m within END m of a leg's end (a terminus on a deck read at the street under it, as
 *  Piccadilly's), steeper than the cap: the short end stretch takes the level of the line beyond it. A railway doesn't
 *  drop that far into its terminus over its last few hundred metres. */
const END = 400, END_STEP = 3;
function atEnds(src, step, cap) {
  const ys = Float64Array.from(src), n = ys.length, w = Math.max(1, Math.round(40 / step)), reach = Math.round(END / step);
  for (const dir of [1, -1]) {
    const at = q => (dir > 0 ? q : n - 1 - q);
    for (let q = 0; q + w < Math.min(n, reach); q++) {
      const a = ys[at(q)], b = ys[at(q + w)];
      if (Math.abs(b - a) > END_STEP && Math.abs(b - a) > cap * step * w * 2) {
        // the level beyond the step: where it settles, within 100 m past it
        let k = q + w; while (k + 1 < Math.min(n, q + w + Math.round(100 / step)) && Math.abs(ys[at(k + 1)] - ys[at(k)]) > cap * step) k++;
        for (let r = 0; r < k; r++) ys[at(r)] = ys[at(k)];
        break;
      }
    }
  }
  return ys;
}

/** The legs of one region (each { id, step, pts: [x, z][], ys, raw }), their levels reconciled where one read was
 *  spread and another alongside wasn't, each kept to its cap again. Returns how many samples took another's level. */
export function reconcile(legs) {
  const R = 6, NEED = 1.0, WIN = 300, C = 25, grid = new Map(), key = (i, j) => i * 100003 + j;
  for (const [li, l] of legs.entries()) for (let k = 0; k < l.pts.length; k++) { const [x, z] = l.pts[k], g = key(Math.floor(x / C), Math.floor(z / C)); let a = grid.get(g); if (!a) grid.set(g, a = []); a.push(li, k); }
  // how much each sample's neighbourhood had to be spread
  const need = legs.map(l => { const d = Float64Array.from(l.ys, (v, k) => Math.abs(v - l.raw[k])), w = Math.round(WIN / l.step); return Float64Array.from(d, (_, k) => { let m = 0; for (let q = Math.max(0, k - w); q <= Math.min(d.length - 1, k + w); q++) m = Math.max(m, d[q]); return m; }); });
  let took = 0;
  for (const [li, l] of legs.entries()) {
    const target = new Float64Array(l.ys.length).fill(NaN);
    for (let k = 0; k < l.pts.length; k++) {
      if (need[li][k] <= NEED || l.cap === null) continue;
      const [x, z] = l.pts[k], dir = l.dir(k); let best = null;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const [i, q] of chunk(grid.get(key(Math.floor(x / C) + a, Math.floor(z / C) + b)))) {
        if (i === li) continue; const o = legs[i], [ox, oz] = o.pts[q], d = Math.hypot(ox - x, oz - z); if (d > R) continue;
        const od = o.dir(q); if (Math.abs(dir[0] * od[0] + dir[1] * od[1]) < 0.95) continue;   // alongside, not crossing
        if (need[i][q] > need[li][k] * 0.3) continue;
        if (!best || d < best.d) best = { d, y: o.ys[q] };
      }
      if (best) target[k] = best.y;
    }
    // eased in over 50 m either side of the stretch that took another's level
    const E = Math.round(50 / l.step), out = Float64Array.from(l.ys);
    for (let k = 0; k < out.length; k++) {
      if (Number.isFinite(target[k])) { out[k] = target[k]; took++; continue; }
      let dn = Infinity, yn = 0; for (let q = Math.max(0, k - E); q <= Math.min(out.length - 1, k + E); q++) if (Number.isFinite(target[q]) && Math.abs(q - k) < dn) { dn = Math.abs(q - k); yn = target[q]; }
      if (dn <= E) { const t = dn / E; out[k] = yn * (1 - t) + l.ys[k] * t; }
    }
    l.ys = capGrade(out, l.step, l.cap);
  }
  return took;
}
/** A station's platforms at one level (`decks`): where the legs running beside one station's platforms (within
 *  BESIDE m of an outline) read levels more than DECK m apart there, every one takes the highest, the deck (a station
 *  over arches or a street read at the ground under it: Leeds over the Dark Arches, Piccadilly over its tram stop),
 *  eased in over 100 m and kept to its cap again. `stations`: each { id, polys: [[x, z][]] } in the region's frame.
 *  Returns the stations levelled. */
export function decks(legs, stations) {
  const BESIDE = 4, DECK = 1.5, out = [];
  const inPoly = (x, z, P) => { let c = false; for (let i = 0, k = P.length - 1; i < P.length; k = i++) { const a = P[i], b = P[k]; if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
  const segD = (x, z, a, b) => { const ex = b[0] - a[0], ez = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez || 1))); return Math.hypot(a[0] + ex * t - x, a[1] + ez * t - z); };
  const near = (x, z, P) => { if (inPoly(x, z, P)) return true; for (let i = 0; i < P.length; i++) if (segD(x, z, P[i], P[(i + 1) % P.length]) < BESIDE) return true; return false; };
  for (const st of stations) {
    const box = st.polys.flat(), x0 = Math.min(...box.map(p => p[0])) - 10, x1 = Math.max(...box.map(p => p[0])) + 10, z0 = Math.min(...box.map(p => p[1])) - 10, z1 = Math.max(...box.map(p => p[1])) + 10;
    const by = [];
    for (const l of legs) {
      // (a railway's legs only, and never inside a tunnel: a tram stop under a station's deck, or a line in tunnel under its
      // platforms, as the Elizabeth line's under Paddington's, stands at its own level)
      if (l.cap === null || l.mode) continue;
      const ks = []; for (let k = 0; k < l.pts.length; k++) { const [x, z] = l.pts[k]; if (x >= x0 && x <= x1 && z >= z0 && z <= z1 && !l.inTunnel(k * l.step) && st.polys.some(P => near(x, z, P))) ks.push(k); }
      if (ks.length >= 3) { const v = ks.map(k => l.ys[k]).sort((a, b) => a - b); by.push({ l, k0: ks[0], k1: ks.at(-1), y: v[v.length >> 1] }); }
    }
    if (by.length < 2) continue;
    const hi = Math.max(...by.map(b => b.y)), lo = Math.min(...by.map(b => b.y)); if (hi - lo <= DECK) continue;
    for (const b of by) {
      const l = b.l, E = Math.round(100 / l.step), ys = Float64Array.from(l.ys);
      for (let k = Math.max(0, b.k0 - E); k <= Math.min(ys.length - 1, b.k1 + E); k++) { const d = k < b.k0 ? b.k0 - k : k > b.k1 ? k - b.k1 : 0, t = d / E; ys[k] = hi * (1 - t) + l.ys[k] * t; }
      l.ys = capGrade(ys, l.step, l.cap);
    }
    out.push({ id: st.id, from: lo, to: hi, legs: by.map(b => `${b.l.id} ${b.y.toFixed(1)}`) });
  }
  return out;
}
function* chunk(a) { if (a) for (let i = 0; i < a.length; i += 2) yield [a[i], a[i + 1]]; }

// ---- applied again to the levels already built ----
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '../..'), args = process.argv.slice(2);
  const only = args.includes('--set') ? args[args.indexOf('--set') + 1] : null;
  const corridor = id => { const f = join(root, 'src/data/network/corridors', id + '.json'); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null; };
  // the sets by region (each line's record names its sets), so a region's legs are reconciled together
  const regionOf = new Map(); for (const f of readdirSync(join(root, 'data/lines')).filter(f => f.endsWith('.json'))) { const r = JSON.parse(readFileSync(join(root, 'data/lines', f), 'utf8')); for (const [reg, set] of Object.entries(r.owns?.tileSets ?? {})) regionOf.set(set, reg); }
  const sets = readdirSync(join(root, 'src/data/regions')).filter(s => existsSync(join(root, 'src/data/regions', s, 'terrain/base.json')) && (!only || s === only));
  const byRegion = new Map(); for (const s of sets) { const r = regionOf.get(s) ?? s; if (!byRegion.has(r)) byRegion.set(r, []); byRegion.get(r).push(s); }
  let legsN = 0, spread = 0, tookN = 0; const moved = [], decked = [];
  const net = JSON.parse(readFileSync(join(root, 'src/data/network/network.json'), 'utf8'));
  for (const [region, ss] of byRegion) {
    // (a set from a surface model alone, Copernicus, keeps its rail to a railway's gradients its own way: tools/line/terrain.mjs)
    const bases = ss.map(s => ({ s, f: join(root, 'src/data/regions', s, 'terrain/base.json') })).map(b => ({ ...b, j: JSON.parse(readFileSync(b.f, 'utf8')) })).filter(b => !/^From Copernicus/.test(b.j.note ?? ''));
    const legs = [];
    for (const b of bases) for (const r of b.j.rail ?? []) {
      const n = r.xyz.length / 3, pts = [], raw = new Float64Array(n); for (let k = 0; k < n; k++) { pts.push([r.xyz[k * 3] / 10, r.xyz[k * 3 + 1] / 10]); raw[k] = r.xyz[k * 3 + 2] / 100; }
      const step = r.step ?? 10, cap = capOf(corridor(r.leg), raw, step);
      const dir = k => { const a = pts[Math.max(0, k - 1)], c = pts[Math.min(n - 1, k + 1)], L = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1; return [(c[0] - a[0]) / L, (c[1] - a[1]) / L]; };
      const cor = corridor(r.leg), tun = (cor?.features ?? []).filter(f => f.kind === 'tunnel' && f.to - f.from >= 80);
      legs.push({ id: r.leg, set: b.s, r, step, pts, raw, cap, dir, mode: cor?.mode ?? null, inTunnel: s => tun.some(f => s >= f.from && s <= f.to), ys: cap === null ? Float64Array.from(raw) : capGrade(raw, step, cap) });
    }
    tookN += reconcile(legs);
    // (the region's stations with mapped platforms, in its frame)
    const origin = net.regions[region]?.origin;
    if (origin) {
      const M = 111320, kx = M * Math.cos(origin.lat * Math.PI / 180), xy = ([la, lo]) => [(lo - origin.lon) * kx, (origin.lat - la) * M];   // (src/sim/geo.ts toXZ)
      let X0 = Infinity, X1 = -Infinity, Z0 = Infinity, Z1 = -Infinity; for (const l of legs) for (const [x, z] of l.pts) { if (x < X0) X0 = x; if (x > X1) X1 = x; if (z < Z0) Z0 = z; if (z > Z1) Z1 = z; }
      const sts = Object.entries(net.places).filter(([, p]) => p.lat !== undefined && (([x, z]) => x >= X0 && x <= X1 && z >= Z0 && z <= Z1)(xy([p.lat, p.lon]))).map(([id]) => { const f = join(root, 'src/data/network/places', id + '.json'); if (!existsSync(f)) return null; const pl = JSON.parse(readFileSync(f, 'utf8')); const polys = (pl.platforms ?? []).filter(q => (q.outline?.length ?? 0) > 2).map(q => q.outline.map(xy)); return polys.length ? { id, polys } : null; }).filter(Boolean);
      for (const d of decks(legs, sts)) decked.push(`${d.id} ${d.from.toFixed(1)} to ${d.to.toFixed(1)} m (${d.legs.join(', ')})`);
    }
    for (const l of legs) {
      legsN++; let worst = 0, at = 0, ch = 0; for (let k = 0; k < l.ys.length; k++) { const d = l.ys[k] - l.raw[k]; if (Math.abs(d) > 0.05) ch++; if (Math.abs(d) > Math.abs(worst)) { worst = d; at = k; } }
      if (ch) { spread++; moved.push({ set: l.set, leg: l.id, worst, at: at * l.step, m: ch * l.step, cap: l.cap }); }
      for (let k = 0; k < l.ys.length; k++) l.r.xyz[k * 3 + 2] = Math.round(l.ys[k] * 100);
    }
    if (args.includes('--write')) for (const b of bases) writeFileSync(b.f, JSON.stringify(b.j) + '\n');
  }
  moved.sort((a, b) => Math.abs(b.worst) - Math.abs(a.worst));
  console.log(`${decked.length} stations levelled at one deck${decked.length ? `: ${decked.join('; ')}` : ''}`);
  console.log(`${legsN} legs; ${spread} with their level changed by the gradient rule (${tookN} samples took another leg's level)`);
  for (const m of args.includes('--list') ? moved : moved.slice(0, 12)) console.log(`  ${m.set} ${m.leg}: ${m.m} m changed, most ${m.worst > 0 ? '+' : ''}${m.worst.toFixed(2)} m at ${m.at} m (cap ${m.cap === null ? 'none' : (m.cap * 100).toFixed(1) + '%'})`);
}
