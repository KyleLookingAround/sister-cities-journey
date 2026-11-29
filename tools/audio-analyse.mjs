// Measures a recording (mono samples at a sample rate) for tools/audio-tap.mjs and tools/sound-bench.mjs: the level
// (RMS and peak, dBFS) and crest factor; loud 20 ms windows (over 2.5x the median); the spectral balance (shares below
// 200 Hz, 200 Hz-1 kHz, 1-4 kHz, above 4 kHz, the centroid), from averaged Hann-windowed FFTs; what a phone's speaker
// would play (300 Hz to 4 kHz), its level and its spectral flatness (1 white noise, static; near 0 tones); and the
// periodicity, the strongest peak in the autocorrelation of the 20 ms envelope between 0.15 and 3 s, measured above the
// dip before it (0 none, 1 a strict beat), with the modulation depth (the envelope's spread over its mean) to weigh it.
// a radix-2 FFT, in place
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len) { let cr = 1, ci = 0; for (let k = 0; k < len / 2; k++) { const ur = re[i + k], ui = im[i + k], xr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci, xi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr; re[i + k] = ur + xr; im[i + k] = ui + xi; re[i + k + len / 2] = ur - xr; im[i + k + len / 2] = ui - xi; const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t; } }
  }
}
const db = x => (x > 0 ? 20 * Math.log10(x) : -120);

export function analyse(rec, sr) {
  const W = Math.round(sr * 0.02), env = [];
  for (let i = 0; i + W < rec.length; i += W) { let s = 0, pk = 0; for (let k = 0; k < W; k++) { s += rec[i + k] ** 2; pk = Math.max(pk, Math.abs(rec[i + k])); } env.push([Math.sqrt(s / W), pk]); }
  let ss = 0, peak = 0; for (const x of rec) { ss += x * x; peak = Math.max(peak, Math.abs(x)); }
  const rms = Math.sqrt(ss / Math.max(1, rec.length));
  const rs = env.map(e => e[0]).sort((a, b) => a - b), med = rs[rs.length >> 1] || 1e-9;
  const loud = env.map((e, i) => ({ t: +(i * 0.02).toFixed(2), r: +(e[0] / med).toFixed(1) })).filter(x => x.r > 2.5);
  // the spectrum: 4096-point Hann frames, half overlapped
  const N = 4096, bins = new Float64Array(N / 2), hann = Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1)));
  let frames = 0;
  for (let i = 0; i + N <= rec.length; i += N / 2) { const re = new Float64Array(N), im = new Float64Array(N); for (let k = 0; k < N; k++) re[k] = rec[i + k] * hann[k]; fft(re, im); for (let k = 0; k < N / 2; k++) bins[k] += re[k] ** 2 + im[k] ** 2; frames++; }
  const hz = k => k * sr / N; let tot = 0, cen = 0; const band = { low: 0, mid: 0, upper: 0, high: 0 };
  for (let k = 1; k < N / 2; k++) { const e = bins[k], f = hz(k); tot += e; cen += e * f; if (f < 200) band.low += e; else if (f < 1000) band.mid += e; else if (f < 4000) band.upper += e; else band.high += e; }
  for (const k of Object.keys(band)) band[k] = +(band[k] / (tot || 1)).toFixed(3);
  // what a phone's speaker plays (300 Hz to 4 kHz): its level, and how like static it is there (spectral flatness, the
  // geometric over the arithmetic mean of the power: 1 white noise, near 0 tones)
  let ph = 0, lg = 0, nb = 0, all = 0; for (let k = 1; k < N / 2; k++) all += bins[k] / (frames || 1);
  for (let k = 1; k < N / 2; k++) { const f = hz(k); if (f < 300 || f > 4000) continue; const e = bins[k] / (frames || 1); ph += e; lg += Math.log(e + 1e-30); nb++; }
  const phoneDb = db(rms) + 10 * Math.log10((ph / (all || 1)) || 1e-12), flatness = Math.exp(lg / (nb || 1)) / ((ph / (nb || 1)) || 1e-30);
  // periodicity: the envelope's autocorrelation (mean removed) from one window to 3 s; a beat shows as a peak that
  // rises above the dip before it (a smooth envelope only falls away, which isn't a beat), so the score is the
  // highest peak's height over the lowest point between it and half its lag, at lags from 0.15 s
  const e = env.map(x => x[0]), m = e.reduce((a, b) => a + b, 0) / (e.length || 1), d = e.map(x => x - m), v0 = d.reduce((a, b) => a + b * b, 0) || 1e-12;
  const top = Math.min(150, d.length >> 1), r = [1];
  for (let L = 1; L <= top + 1; L++) { let s = 0; for (let i = 0; i + L < d.length; i++) s += d[i] * d[i + L]; r.push(s / v0 * d.length / (d.length - L)); }
  const peaks = [];
  for (let L = 8; L <= top; L++) {
    if (!(r[L] >= r[L - 1] && r[L] >= r[L + 1])) continue;
    let dip = Infinity; for (let k = Math.floor(L / 2); k < L; k++) dip = Math.min(dip, r[k]);
    peaks.push([L, Math.max(0, Math.min(1, r[L], r[L] - dip))]);
  }
  // the beat's own period, not a multiple of it: the first peak nearly as strong as the strongest
  const best = Math.max(0, ...peaks.map(p => p[1])), lag = (peaks.find(p => p[1] >= 0.8 * best) ?? [0])[0];
  const modulation = Math.sqrt(v0 / (d.length || 1)) / (m || 1e-9);
  return {
    rmsDb: +db(rms).toFixed(1), peakDb: +db(peak).toFixed(1), crestDb: +(db(peak) - db(rms)).toFixed(1),
    loudWindows: loud.length, loudAt: loud.slice(0, 12).map(x => x.t),
    bands: band, phoneDb: +phoneDb.toFixed(1), flatness: +flatness.toFixed(2), centroidHz: Math.round(cen / (tot || 1)),
    periodicity: +best.toFixed(2), periodS: +(lag * 0.02).toFixed(2), modulation: +modulation.toFixed(2),
    env,
  };
}

